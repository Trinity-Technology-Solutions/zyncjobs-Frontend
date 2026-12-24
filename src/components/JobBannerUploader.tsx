import { resolveJobBannerUrl } from '../utils/jobBannerUrl';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Upload, X, ZoomIn, ZoomOut, Check, AlertCircle, Image as ImageIcon, Trash2, Link } from 'lucide-react';
import { API_ENDPOINTS } from '../config/env';
import { apiFetch } from '../api/apiFetch';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
const MAX_SIZE = 5 * 1024 * 1024;
const ASPECT = 3 / 1;
const OUT_W = 1200;
const OUT_H = Math.round(OUT_W / ASPECT);

interface JobBannerUploaderProps {
  currentBanner?: string;
  onChange: (url: string) => void;
  onRemove: () => void;
}

function JobBannerUploader({ currentBanner, onChange, onRemove }: JobBannerUploaderProps) {
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [showCropper, setShowCropper] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [isUrlBlob, setIsUrlBlob] = useState(false); // true = object URL (needs revoke), false = external URL
  const bannerUrl = resolveJobBannerUrl(currentBanner || '');
  const [failedBanner, setFailedBanner] = useState('');
  const bannerFailed = Boolean(bannerUrl && failedBanner === bannerUrl);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [urlValidating, setUrlValidating] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Revoke object URLs on cleanup
  useEffect(() => {
    return () => {
      if (cropSrc && isUrlBlob) URL.revokeObjectURL(cropSrc);
    };
  }, [cropSrc, isUrlBlob]);

  const validateFile = (file: File): string | null => {
    const ext = '.' + file.name.split('.').pop()?.toLowerCase();
    if (!ALLOWED_TYPES.includes(file.type) || !ALLOWED_EXTENSIONS.includes(ext))
      return 'Only JPG, JPEG, PNG, and WEBP files are allowed';
    if (file.size > MAX_SIZE) return 'File size exceeds 5MB limit';
    if (file.size === 0) return 'File is empty';
    return null;
  };

  const openCropper = (src: string, isBlob: boolean) => {
    setCropSrc(src);
    setIsUrlBlob(isBlob);
    setShowCropper(true);
  };

  const closeCropper = () => {
    setShowCropper(false);
    if (cropSrc && isUrlBlob) {
      URL.revokeObjectURL(cropSrc);
    }
    setCropSrc(null);
    setIsUrlBlob(false);
  };

  const handleFile = (file: File) => {
    setError(null);
    const validationError = validateFile(file);
    if (validationError) { setError(validationError); return; }
    const preview = URL.createObjectURL(file);
    openCropper(preview, true);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    if (e.target) e.target.value = '';
  };

  const handleCropApply = async (croppedBlob: Blob) => {
    setShowCropper(false);
    setUploading(true);
    setError(null);

    // Revoke object URL if it was a file blob
    if (cropSrc && isUrlBlob) {
      URL.revokeObjectURL(cropSrc);
    }
    setCropSrc(null);
    setIsUrlBlob(false);

    try {
      const formData = new FormData();
      formData.append('banner', croppedBlob, 'job-banner.jpg');

      const response = await apiFetch(`${API_ENDPOINTS.JOBS}/upload-banner`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Upload failed');
      }

      const result = await response.json();
      if (result.fileUrl) {
        const url = resolveJobBannerUrl(result.fileUrl);
        const image = new Image();
        image.src = url;
        await image.decode().catch(() => {
          throw new Error('The uploaded banner could not be loaded. Please try another image or select a preset.');
        });
        setFailedBanner('');
        onChange(url);
      } else {
        throw new Error('No URL returned from upload');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = () => {
    setFailedBanner('');
    setUrlInput('');
    setUrlError(null);
    setError(null);
    onRemove();
  };

  // Route URL images through the cropper so they can be adjusted
  const handleUrlApply = async () => {
    const url = urlInput.trim();
    if (!url) { setUrlError('Please enter a URL'); return; }
    try { new URL(url); } catch { setUrlError('Invalid URL format'); return; }
    setUrlError(null);
    setUrlValidating(true);

    // Verify the URL loads as an image
    try {
      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = url;
      });
    } catch {
      setUrlValidating(false);
      setUrlError('Cannot load this URL as an image. Try right-clicking the image → "Copy image address".');
      return;
    }

    setUrlValidating(false);
    setUrlInput('');
    // Open cropper with the external URL directly (no blob revoke needed)
    openCropper(url, false);
  };

  return (
    <div className="space-y-3">
      {error && (
        <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          <AlertCircle size={16} className="shrink-0" />
          {error}
        </div>
      )}

      {uploading && (
        <div className="flex items-center gap-3 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <span className="text-sm text-blue-700">Uploading banner image...</span>
        </div>
      )}

      {/* Banner preview with replace/delete controls */}
      {bannerUrl && !showCropper && !uploading ? (
        <div className="relative rounded-lg overflow-hidden bg-gray-900 group">
          <img
            key={bannerUrl}
            src={bannerUrl}
            onError={() => setFailedBanner(bannerUrl)}
            hidden={bannerFailed}
            alt="Job banner"
            className="w-full h-36 object-cover opacity-80"
          />
          {bannerFailed && <p role="alert" className="flex h-36 items-center px-4 text-sm text-white">Banner unavailable. Replace it or choose a preset.</p>}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-blue-900/40 to-purple-900/30" />
          <div className="absolute top-2 right-2 flex gap-2 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/90 rounded-lg hover:bg-white text-gray-700 text-xs font-medium shadow-sm transition-colors"
              title="Replace banner"
            >
              <Upload size={13} />
              Replace
            </button>
            <button
              type="button"
              onClick={handleRemove}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/90 rounded-lg hover:bg-white text-red-600 text-xs font-medium shadow-sm transition-colors"
              title="Remove banner"
            >
              <Trash2 size={13} />
              Remove
            </button>
          </div>
          <div className="absolute bottom-2 left-2">
            <span className="text-[10px] text-white/70 bg-black/40 px-2 py-0.5 rounded">1200 × 400</span>
          </div>
        </div>
      ) : !showCropper && !uploading ? (
        /* Drop zone — shown when no banner */
        <div
          className={`relative border-2 border-dashed rounded-lg p-6 text-center transition-colors cursor-pointer ${
            dragOver ? 'border-blue-400 bg-blue-50' : 'border-gray-300 hover:border-blue-400 hover:bg-gray-50'
          }`}
          onDrop={handleDrop}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImageIcon className="w-10 h-10 text-gray-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-gray-700 mb-1">Click to upload or drag & drop</p>
          <p className="text-xs text-gray-500">JPG, PNG, or WEBP &middot; Max 5MB</p>
          <p className="text-xs text-gray-400 mt-1">Recommended: 1200 × 400 px</p>
        </div>
      ) : null}

      {/* URL input — always visible so user can paste a URL */}
      {!showCropper && !uploading && (
        <div className="space-y-1.5">
          <div className="flex gap-2 items-start">
            <div className="relative flex-1">
              <Link size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => { setUrlInput(e.target.value); setUrlError(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleUrlApply(); } }}
                placeholder="Or paste an image URL..."
                className={`w-full border rounded-lg pl-8 pr-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                  urlError ? 'border-red-400 bg-red-50' : 'border-gray-300'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={handleUrlApply}
              disabled={!urlInput.trim() || urlValidating}
              className="px-3 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {urlValidating ? 'Checking...' : 'Use URL'}
            </button>
          </div>
          {urlError && <p className="text-xs text-red-600">{urlError}</p>}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp"
        onChange={handleFileInput}
        className="hidden"
      />

      {showCropper && cropSrc && (
        <CropModal
          src={cropSrc}
          onClose={closeCropper}
          onApply={handleCropApply}
        />
      )}
    </div>
  );
}

// ─── Crop Modal ───────────────────────────────────────────────────────────────

interface CropModalProps {
  src: string;
  onClose: () => void;
  onApply: (blob: Blob) => void;
}

function CropModal({ src, onClose, onApply }: CropModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 });
  const [imgLoaded, setImgLoaded] = useState(false);
  const [cropError, setCropError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  const CANVAS_W = 720;
  const CANVAS_H = Math.round(CANVAS_W / ASPECT);

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
      const initZoom = Math.max(CANVAS_W / img.width, CANVAS_H / img.height);
      setZoom(initZoom);
      setOffset({ x: 0, y: 0 });
      setImgLoaded(true);
      setCropError(null);
    };
    img.onerror = () => {
      // Try without crossOrigin for same-origin or permissive URLs
      const img2 = new Image();
      img2.onload = () => {
        imgRef.current = img2;
        const initZoom = Math.max(CANVAS_W / img2.width, CANVAS_H / img2.height);
        setZoom(initZoom);
        setOffset({ x: 0, y: 0 });
        setImgLoaded(true);
        setCropError(null);
      };
      img2.onerror = () => {
        setCropError('Failed to load image for cropping. The URL may be blocked by CORS or is not a valid image.');
        setImgLoaded(false);
      };
      img2.src = src;
    };
    img.src = src;
  }, [src]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    const drawW = img.width * zoom;
    const drawH = img.height * zoom;
    const x = (CANVAS_W - drawW) / 2 + offset.x;
    const y = (CANVAS_H - drawH) / 2 + offset.y;
    ctx.drawImage(img, x, y, drawW, drawH);
  }, [zoom, offset]);

  useEffect(() => {
    if (imgLoaded) draw();
  }, [imgLoaded, draw]);

  const clampOffset = (ox: number, oy: number, z: number) => {
    const img = imgRef.current;
    if (!img) return { x: ox, y: oy };
    const drawW = img.width * z;
    const drawH = img.height * z;
    const maxX = Math.max(0, (drawW - CANVAS_W) / 2);
    const maxY = Math.max(0, (drawH - CANVAS_H) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, ox)),
      y: Math.min(maxY, Math.max(-maxY, oy)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    setOffset(clampOffset(dragStart.current.ox + e.clientX - dragStart.current.x, dragStart.current.oy + e.clientY - dragStart.current.y, zoom));
  };
  const handleMouseUp = () => setDragging(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    setDragging(true);
    dragStart.current = { x: t.clientX, y: t.clientY, ox: offset.x, oy: offset.y };
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (!dragging) return;
    const t = e.touches[0];
    setOffset(clampOffset(dragStart.current.ox + t.clientX - dragStart.current.x, dragStart.current.oy + t.clientY - dragStart.current.y, zoom));
  };

  const changeZoom = (delta: number) => {
    const img = imgRef.current;
    if (!img) return;
    const minZoom = Math.max(CANVAS_W / img.width, CANVAS_H / img.height);
    const newZoom = Math.min(4, Math.max(minZoom, zoom + delta));
    setZoom(newZoom);
    setOffset(prev => clampOffset(prev.x, prev.y, newZoom));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (event: WheelEvent) => {
      if (event.cancelable) event.preventDefault();
      if (event.deltaY !== 0) changeZoom(event.deltaY < 0 ? 0.05 : -0.05);
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  });


  const resetZoom = () => {
    const img = imgRef.current;
    if (!img) return;
    const initZoom = Math.max(CANVAS_W / img.width, CANVAS_H / img.height);
    setZoom(initZoom);
    setOffset({ x: 0, y: 0 });
  };

  const handleApply = async () => {
    const img = imgRef.current;
    if (!img) return;
    setApplying(true);
    const scale = OUT_W / CANVAS_W;
    const offscreen = document.createElement('canvas');
    offscreen.width = OUT_W;
    offscreen.height = OUT_H;
    const ctx = offscreen.getContext('2d')!;
    const drawW = img.width * zoom * scale;
    const drawH = img.height * zoom * scale;
    const x = (OUT_W - drawW) / 2 + offset.x * scale;
    const y = (OUT_H - drawH) / 2 + offset.y * scale;
    ctx.drawImage(img, x, y, drawW, drawH);
    try {
      offscreen.toBlob(blob => {
        if (blob) onApply(blob);
        else setCropError('Unable to crop this image. Try uploading the file directly.');
        setApplying(false);
      }, 'image/jpeg', 0.88);
    } catch {
      setCropError('This image host blocks cropping. Download the image and upload the file directly.');
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[9999] p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Crop Job Banner</h2>
            <p className="text-xs text-gray-500 mt-0.5">Drag to reposition · Scroll or use controls to zoom</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors">
            <X size={20} />
          </button>
        </div>

        {cropError ? (
          <div className="m-6 flex items-start gap-2 p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Cannot load image</p>
              <p className="mt-0.5 text-red-600">{cropError}</p>
              <p className="mt-1 text-red-500 text-xs">Try downloading the image and uploading it directly instead.</p>
            </div>
          </div>
        ) : (
          <>
            {/* Canvas area */}
            <div className="px-6 pt-5 pb-3">
              <div
                className="relative rounded-xl overflow-hidden border-2 border-blue-200 bg-gray-100"
                style={{ width: '100%', aspectRatio: `${ASPECT}` }}
              >
                <canvas
                  ref={canvasRef}
                  width={CANVAS_W}
                  height={CANVAS_H}
                  className="w-full h-full block"
                  style={{ cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none' }}
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={handleMouseUp}
                  onMouseLeave={handleMouseUp}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleMouseUp}
                />
                {!imgLoaded && (
                  <div className="absolute inset-0 flex items-center justify-center bg-gray-100">
                    <div className="animate-spin w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full" />
                  </div>
                )}
              </div>
            </div>

            {/* Zoom controls */}
            <div className="flex items-center justify-center gap-3 px-6 pb-4">
              <button onClick={() => changeZoom(-0.1)} className="p-2 rounded-full border border-gray-200 hover:bg-gray-50 text-gray-600 transition-colors">
                <ZoomOut size={16} />
              </button>
              <input
                type="range" min={0} max={100} step={1}
                value={Math.round(((zoom - 1) / 3) * 100)}
                onChange={e => {
                  const img = imgRef.current;
                  if (!img) return;
                  const minZoom = Math.max(CANVAS_W / img.width, CANVAS_H / img.height);
                  const newZoom = minZoom + (parseInt(e.target.value) / 100) * (4 - minZoom);
                  setZoom(newZoom);
                  setOffset(prev => clampOffset(prev.x, prev.y, newZoom));
                }}
                className="w-40 accent-blue-600"
              />
              <button onClick={() => changeZoom(0.1)} className="p-2 rounded-full border border-gray-200 hover:bg-gray-50 text-gray-600 transition-colors">
                <ZoomIn size={16} />
              </button>
              <button onClick={resetZoom} className="px-3 py-1.5 rounded-full border border-gray-200 hover:bg-gray-50 text-gray-500 text-xs font-medium transition-colors">
                Reset
              </button>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-3 px-6 pb-6 shrink-0">
              <span className="text-[11px] text-gray-400">Output: 1200 × 400 px</span>
              <div className="flex gap-3">
                <button onClick={onClose} className="px-5 py-2.5 border-2 border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors">
                  Cancel
                </button>
                <button
                  onClick={handleApply}
                  disabled={!imgLoaded || applying || !!cropError}
                  className="px-6 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-700 disabled:opacity-60 transition-colors flex items-center gap-2 shadow-sm"
                >
                  {applying ? (
                    <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Processing...</>
                  ) : (
                    <><Check size={16} />Apply Banner</>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default JobBannerUploader;
