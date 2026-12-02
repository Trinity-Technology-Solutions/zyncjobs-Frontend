import React, { useState, useEffect, useRef } from 'react';
import { X, Download, ExternalLink, RefreshCw, FileWarning } from 'lucide-react';
import { apiFetch } from '../api/apiFetch';
import {
  getResumeByApplicationId,
  getResumeByEmail,
  downloadResumeByApplicationId,
  downloadResumeFromUrl,
  normalizeApiResumeUrl,
  isApiResumeProxyUrl,
  detectFetchedBlobMimeType,
} from '../services/resumeService';

type PreviewKind = 'pdf' | 'image' | 'html' | 'unsupported';

function inferMimeType(url: string): string {
  const ext = url.split('?')[0].toLowerCase();
  if (ext.endsWith('.pdf')) return 'application/pdf';
  if (ext.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext.endsWith('.doc')) return 'application/msword';
  if (ext.endsWith('.png')) return 'image/png';
  if (ext.endsWith('.jpg') || ext.endsWith('.jpeg')) return 'image/jpeg';
  if (ext.endsWith('.webp')) return 'image/webp';
  if (ext.endsWith('.html') || ext.endsWith('.htm')) return 'text/html';
  if (ext.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

function classifyPreviewKind(mimeType: string): PreviewKind {
  const clean = mimeType.split(';')[0].trim().toLowerCase();
  if (clean === 'application/pdf') return 'pdf';
  if (clean.startsWith('image/')) return 'image';
  if (clean === 'text/html' || clean === 'text/plain') return 'html';
  return 'unsupported';
}

interface ResumeModalProps {
  applicationId: string | null;
  isOpen: boolean;
  onClose: () => void;
  resumeUrl?: string;
  candidateName?: string;
  candidateEmail?: string;
}

const ResumeModal: React.FC<ResumeModalProps> = ({
  applicationId,
  isOpen,
  onClose,
  resumeUrl: directResumeUrl,
  candidateName: directCandidateName,
  candidateEmail,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [previewKind, setPreviewKind] = useState<PreviewKind>('pdf');
  const [detectedMime, setDetectedMime] = useState<string>('');
  const [presignedUrl, setPresignedUrl] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [candidateName, setCandidateName] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prevBlobUrl = useRef<string | null>(null);

  const revokeCurrentBlob = () => {
    if (prevBlobUrl.current && prevBlobUrl.current.startsWith('blob:')) {
      URL.revokeObjectURL(prevBlobUrl.current);
      prevBlobUrl.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    revokeCurrentBlob();
    setBlobUrl(null);
    setPreviewKind('pdf');
    setDetectedMime('');
    setPresignedUrl(null);
    setDownloadUrl(null);
    setError(null);
    setCandidateName(directCandidateName || '');
    void fetchAndRenderResume();
  }, [isOpen, applicationId, candidateEmail, directResumeUrl]);

  useEffect(() => {
    return () => {
      revokeCurrentBlob();
    };
  }, []);

  const fetchAndRenderResume = async () => {
    setLoading(true);
    setError(null);

    try {
      let rawUrl: string | null = null;
      let resolvedDownloadUrl: string | null = null;
      let accessDeniedError: string | null = null;

      // Step 1: Resolve authorized proxy view URL by applicationId
      if (applicationId) {
        const result = await getResumeByApplicationId(applicationId);
        if (result.presignedUrl) {
          rawUrl = result.presignedUrl;
          resolvedDownloadUrl = result.downloadUrl || null;
          if (result.candidateName) setCandidateName(prev => prev || result.candidateName!);
        } else if (result.status === 401 || result.status === 403) {
          accessDeniedError = result.error || 'You do not have permission to view this resume.';
        }
      }

      if (accessDeniedError) {
        setError(accessDeniedError);
        return;
      }

      // Step 2: Authenticated email proxy stream (preferred over raw external URL)
      if (!rawUrl && candidateEmail) {
        const result = await getResumeByEmail(candidateEmail);
        if (result.presignedUrl) {
          rawUrl = result.presignedUrl;
          resolvedDownloadUrl = result.downloadUrl || null;
        }
      }

      // Step 3: Direct non-placeholder URL fallback when neither applicationId nor email proxy applies
      if (!rawUrl && directResumeUrl && directResumeUrl !== 'resume_from_quick_apply') {
        rawUrl = normalizeApiResumeUrl(directResumeUrl);
      }

      if (!rawUrl) {
        setError('Resume not found. The candidate may not have uploaded a resume yet.');
        return;
      }

      const targetUrl = normalizeApiResumeUrl(rawUrl);
      setPresignedUrl(targetUrl);
      setDownloadUrl(resolvedDownloadUrl ? normalizeApiResumeUrl(resolvedDownloadUrl) : targetUrl);

      const res = isApiResumeProxyUrl(targetUrl)
        ? await apiFetch(targetUrl)
        : await fetch(targetUrl, { mode: 'cors', credentials: 'omit' });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setError(errBody.error || errBody.message || 'Unable to load resume preview.');
        return;
      }

      const rawBlob = await res.blob();
      if (!rawBlob || rawBlob.size === 0) {
        setError('The stored resume file is empty or unavailable.');
        return;
      }

      const headerType = res.headers.get('content-type') || '';
      const inferred = inferMimeType(targetUrl);
      const mimeType = await detectFetchedBlobMimeType(
        rawBlob,
        headerType && headerType !== 'application/octet-stream' ? headerType : inferred
      );

      setDetectedMime(mimeType);
      const kind = classifyPreviewKind(mimeType);
      setPreviewKind(kind);

      const typedBlob = new Blob([rawBlob], { type: mimeType });
      const nextBlobUrl = URL.createObjectURL(typedBlob);
      revokeCurrentBlob();
      prevBlobUrl.current = nextBlobUrl;
      setBlobUrl(nextBlobUrl);
    } catch {
      setError('Failed to load resume. Please try downloading it instead.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async () => {
    const target = downloadUrl || presignedUrl;
    if (!target) return;
    setDownloading(true);
    try {
      if (applicationId) {
        await downloadResumeByApplicationId(applicationId, candidateName || 'candidate');
      } else {
        await downloadResumeFromUrl(target, candidateName || 'candidate');
      }
    } catch {
      setError('Download failed. Please check your permissions or try again.');
    } finally {
      setDownloading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-4xl flex flex-col"
        style={{ maxHeight: '92vh' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 flex-shrink-0">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              {candidateName ? `Resume — ${candidateName}` : 'Resume Viewer'}
            </h2>
            {candidateEmail && (
              <p className="text-xs text-gray-400 mt-0.5">{candidateEmail}</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-hidden p-4 min-h-0">
          {loading && (
            <div className="flex flex-col items-center justify-center h-64 gap-3 text-gray-500">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
              <p className="text-sm">Loading resume...</p>
            </div>
          )}

          {!loading && error && (
            <div className="flex flex-col items-center justify-center h-64 gap-3 bg-red-50 rounded-xl p-6 border border-red-100">
              <span className="text-5xl">📄</span>
              <p className="font-medium text-red-700 text-center">{error}</p>
              <button
                onClick={fetchAndRenderResume}
                className="flex items-center gap-2 text-sm text-blue-600 border border-blue-300 px-4 py-2 rounded-lg hover:bg-blue-50 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                Retry
              </button>
            </div>
          )}

          {!loading && !error && blobUrl && previewKind === 'pdf' && (
            <iframe
              key={blobUrl}
              src={`${blobUrl}#view=FitH`}
              title={`Resume - ${candidateName || 'Candidate'}`}
              className="w-full rounded-lg border border-gray-200 bg-gray-50"
              style={{ height: 'calc(92vh - 170px)', minHeight: '480px' }}
            />
          )}

          {!loading && !error && blobUrl && previewKind === 'image' && (
            <div className="flex items-center justify-center bg-gray-50 rounded-lg border border-gray-200 p-4 overflow-auto" style={{ height: 'calc(92vh - 170px)', minHeight: '480px' }}>
              <img
                src={blobUrl}
                alt={`Resume - ${candidateName || 'Candidate'}`}
                className="max-w-full max-h-full object-contain"
              />
            </div>
          )}

          {!loading && !error && blobUrl && previewKind === 'html' && (
            <iframe
              key={blobUrl}
              src={blobUrl}
              sandbox=""
              title={`Resume - ${candidateName || 'Candidate'}`}
              className="w-full rounded-lg border border-gray-200 bg-white"
              style={{ height: 'calc(92vh - 170px)', minHeight: '480px' }}
            />
          )}

          {!loading && !error && blobUrl && previewKind === 'unsupported' && (
            <div className="flex flex-col items-center justify-center h-64 gap-3 bg-amber-50 rounded-xl p-6 border border-amber-200">
              <FileWarning className="w-10 h-10 text-amber-600" />
              <p className="font-semibold text-gray-800 text-center">
                Inline preview is only available for PDF resumes
              </p>
              <p className="text-sm text-gray-600 text-center max-w-md">
                This candidate&apos;s stored resume appears to be a legacy non-PDF document
                {detectedMime ? ` (${detectedMime})` : ''}. Use the Download button below to view it safely.
              </p>
            </div>
          )}

          {!loading && !error && !blobUrl && (
            <div className="flex flex-col items-center justify-center h-64 gap-2 bg-gray-50 rounded-xl p-6 border border-gray-100">
              <span className="text-5xl">📄</span>
              <p className="font-medium text-gray-700">No resume available</p>
              <p className="text-sm text-gray-500 text-center">
                {candidateName ? `${candidateName} has` : 'This candidate has'} not uploaded a resume yet.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-3 px-6 py-4 border-t border-gray-200 justify-end flex-shrink-0">
          {presignedUrl && (
            <>
              {blobUrl && previewKind !== 'unsupported' && (
                <button
                  onClick={() => window.open(blobUrl, '_blank', 'noopener,noreferrer')}
                  className="flex items-center gap-2 border border-gray-300 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-50 transition-colors text-sm"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open in new tab
                </button>
              )}

              <button
                onClick={handleDownload}
                disabled={downloading}
                className="flex items-center gap-2 bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {downloading ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {downloading ? 'Downloading...' : 'Download'}
              </button>
            </>
          )}
          <button
            onClick={onClose}
            className="border border-gray-300 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-50 transition-colors text-sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default ResumeModal;
