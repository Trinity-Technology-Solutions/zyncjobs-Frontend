import { apiFetch } from '../api/apiFetch';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

export interface ResumeResponse {
  presignedUrl?: string;
  downloadUrl?: string;
  fileName?: string;
  candidateName?: string;
  status?: number;
  error?: string;
}

const MIME_EXT_MAP: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/msword': '.doc',
  'application/rtf': '.rtf',
  'text/html': '.html',
  'text/plain': '.txt',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

/**
 * Normalizes backend resume proxy URLs so relative `/api/...` paths and absolute
 * backend URLs both work through `apiFetch` regardless of environment proxy config.
 */
export function normalizeApiResumeUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  const trimmed = rawUrl.trim();
  const baseNormalized = API_BASE.replace(/\/+$/, '');

  if (trimmed.startsWith(`${baseNormalized}/`)) {
    return trimmed;
  }

  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      if (parsed.pathname.startsWith('/api/')) {
        const subPath = parsed.pathname.slice('/api'.length);
        return `${baseNormalized}${subPath}${parsed.search}`;
      }
      return trimmed;
    }
  } catch {
    return trimmed;
  }

  if (trimmed.startsWith('/api/')) {
    return `${baseNormalized}${trimmed.slice('/api'.length)}`;
  }

  return trimmed;
}

export function isApiResumeProxyUrl(url: string): boolean {
  if (!url) return false;
  const normalized = normalizeApiResumeUrl(url);
  const baseNormalized = API_BASE.replace(/\/+$/, '');
  return normalized.startsWith(`${baseNormalized}/`) || normalized.startsWith('/api/');
}

/**
 * Inspects response header + magic bytes of a fetched Blob to determine true content type.
 */
export async function detectFetchedBlobMimeType(blob: Blob, headerMime = ''): Promise<string> {
  try {
    const headBuf = await blob.slice(0, 64).arrayBuffer();
    const bytes = new Uint8Array(headBuf);
    let offset = 0;
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      offset = 3;
    }
    while (offset < bytes.length && [0x20, 0x09, 0x0a, 0x0d].includes(bytes[offset])) {
      offset += 1;
    }
    let headAscii = '';
    for (let i = offset; i < Math.min(bytes.length, offset + 32); i += 1) {
      headAscii += String.fromCharCode(bytes[i]);
    }
    if (/^%PDF-\d+\.\d+/.test(headAscii)) return 'application/pdf';

    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    ) {
      return 'image/png';
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      bytes.length >= 8 &&
      bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0
    ) {
      return 'application/msword';
    }
    if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    const lowerHead = headAscii.trimStart().toLowerCase();
    if (lowerHead.startsWith('{\\rtf')) return 'application/rtf';
    if (lowerHead.startsWith('<!doctype html') || lowerHead.startsWith('<html')) return 'text/html';
  } catch {
    // fallback to header/blob type below
  }

  const cleanHeader = String(headerMime || '').split(';')[0].trim().toLowerCase();
  if (cleanHeader && cleanHeader !== 'application/octet-stream') return cleanHeader;
  const cleanBlob = String(blob.type || '').split(';')[0].trim().toLowerCase();
  if (cleanBlob && cleanBlob !== 'application/octet-stream') return cleanBlob;
  return 'application/octet-stream';
}

function extractFilenameFromHeaders(headers: Headers): string | null {
  const custom = headers.get('X-Resume-Filename');
  if (custom && custom.trim()) return custom.trim();
  const disp = headers.get('Content-Disposition') || '';
  const match = disp.match(/filename\*?=(?:UTF-8''|"?)([^";\n]+)"?/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1].trim());
    } catch {
      return match[1].trim();
    }
  }
  return null;
}

export const getResumeByApplicationId = async (applicationId: string): Promise<ResumeResponse> => {
  try {
    const res = await apiFetch(`${API_BASE}/applications/${applicationId}/resume`);
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch resume' }));
      return {
        status: res.status,
        error: error.error || error.message || 'Resume not found',
      };
    }
    const data = await res.json();
    return {
      ...data,
      presignedUrl: data.presignedUrl ? normalizeApiResumeUrl(data.presignedUrl) : undefined,
      downloadUrl: data.downloadUrl ? normalizeApiResumeUrl(data.downloadUrl) : undefined,
    };
  } catch (error) {
    console.error('getResumeByApplicationId error:', error);
    return { error: 'Network error while fetching resume' };
  }
};

export const getResumeByEmail = async (email: string): Promise<ResumeResponse> => {
  return {
    presignedUrl: `${API_BASE}/resume/presigned?email=${encodeURIComponent(email)}`,
    downloadUrl: `${API_BASE}/resume/proxy-download?email=${encodeURIComponent(email)}`,
  };
};

export const downloadResumeByApplicationId = async (
  applicationId: string,
  candidateName: string = 'candidate'
): Promise<void> => {
  const res = await apiFetch(`${API_BASE}/resume-viewer/download/${applicationId}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Download failed');
  }
  const blob = await res.blob();
  await triggerDownload(blob, candidateName, res.headers);
};

export const downloadResumeFromUrl = async (
  url: string,
  candidateName: string = 'candidate'
): Promise<void> => {
  const targetUrl = normalizeApiResumeUrl(url);
  const res = isApiResumeProxyUrl(targetUrl)
    ? await apiFetch(targetUrl)
    : await fetch(targetUrl, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Download failed');
  }
  await triggerDownload(await res.blob(), candidateName, res.headers);
};

export const downloadResumeByEmail = async (
  email: string,
  candidateName: string = 'candidate'
): Promise<void> => {
  const url = `${API_BASE}/resume/proxy-download?email=${encodeURIComponent(email)}`;
  const res = await apiFetch(url);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Download failed');
  }
  const blob = await res.blob();
  await triggerDownload(blob, candidateName, res.headers);
};

async function triggerDownload(blob: Blob, candidateName: string, headers?: Headers) {
  const detectedMime = await detectFetchedBlobMimeType(
    blob,
    headers?.get('content-type') || ''
  );
  const finalBlob = new Blob([blob], { type: detectedMime });
  const headerName = headers ? extractFilenameFromHeaders(headers) : null;
  const ext = MIME_EXT_MAP[detectedMime] || '.pdf';
  const safeBase = (candidateName || 'candidate').replace(/[^a-zA-Z0-9_\- ]/g, '').trim().replace(/\s+/g, '_') || 'candidate';

  const blobUrl = URL.createObjectURL(finalBlob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = headerName || `${safeBase}_resume${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}
