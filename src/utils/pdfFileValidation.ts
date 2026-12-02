export const PDF_ACCEPT_ATTRIBUTE = '.pdf,application/pdf';
export const DEFAULT_MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MIN_PDF_BYTES = 50;

const ALLOWED_CLIENT_PDF_MIMES = new Set([
  '',
  'application/pdf',
  'application/x-pdf',
  'application/acrobat',
  'applications/vnd.pdf',
  'text/pdf',
  'text/x-pdf',
  'application/octet-stream',
  'binary/octet-stream',
]);

export interface PdfValidationResult {
  valid: boolean;
  error?: string;
}

export interface PdfValidationOptions {
  maxBytes?: number;
  minBytes?: number;
  maxSizeLabel?: string;
}

function bytesMatch(bytes: Uint8Array, offset: number, expected: number[]): boolean {
  if (bytes.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (bytes[offset + i] !== expected[i]) return false;
  }
  return true;
}

function bytesAscii(bytes: Uint8Array, start: number, end: number): string {
  const slice = bytes.subarray(start, Math.min(end, bytes.length));
  let out = '';
  for (let i = 0; i < slice.length; i += 1) {
    out += String.fromCharCode(slice[i]);
  }
  return out;
}

function stripLeadingBomAndWhitespace(bytes: Uint8Array): Uint8Array {
  let offset = 0;
  if (bytesMatch(bytes, 0, [0xef, 0xbb, 0xbf])) {
    offset = 3;
  }
  while (offset < bytes.length) {
    const b = bytes[offset];
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) {
      offset += 1;
    } else {
      break;
    }
  }
  return bytes.subarray(offset);
}

function detectKnownNonPdfSignature(bytes: Uint8Array): string | null {
  // PNG
  if (bytesMatch(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'PNG image';
  // JPEG
  if (bytesMatch(bytes, 0, [0xff, 0xd8, 0xff])) return 'JPEG image';
  // WEBP
  if (bytesAscii(bytes, 0, 4) === 'RIFF' && bytesAscii(bytes, 8, 12) === 'WEBP') return 'WEBP image';
  // GIF
  const head6 = bytesAscii(bytes, 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'GIF image';
  // BMP
  if (bytesMatch(bytes, 0, [0x42, 0x4d])) return 'BMP image';
  // Legacy Word DOC (OLE2)
  if (bytesMatch(bytes, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'DOC document';
  // ZIP / DOCX
  if (
    bytesMatch(bytes, 0, [0x50, 0x4b, 0x03, 0x04]) ||
    bytesMatch(bytes, 0, [0x50, 0x4b, 0x05, 0x06])
  ) {
    return 'DOCX / ZIP archive';
  }
  const headText = bytesAscii(stripLeadingBomAndWhitespace(bytes), 0, 64).trimStart().toLowerCase();
  if (headText.startsWith('{\\rtf')) return 'RTF document';
  if (headText.startsWith('<!doctype html') || headText.startsWith('<html')) return 'HTML document';
  if (headText.startsWith('<svg')) return 'SVG image';
  return null;
}

/**
 * Validates that a Blob/File is a non-empty, genuine PDF file within size limits.
 * Checks extension, MIME type, magic bytes (`%PDF-`), non-PDF signatures, and trailer (`%%EOF`).
 */
export async function validatePdfFile(
  file: Blob | File | null | undefined,
  options: PdfValidationOptions = {}
): Promise<PdfValidationResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_PDF_BYTES;
  const minBytes = options.minBytes ?? MIN_PDF_BYTES;
  const maxLabel = options.maxSizeLabel ?? `${Math.max(1, Math.round(maxBytes / (1024 * 1024)))}MB`;

  if (!file) {
    return { valid: false, error: 'Please select a PDF file to upload.' };
  }

  if (file.size === 0 || file.size < minBytes) {
    return {
      valid: false,
      error: 'The uploaded resume file is empty or corrupted. Please upload a valid PDF file.',
    };
  }

  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `File size exceeds the maximum allowed limit of ${maxLabel}.`,
    };
  }

  const fileName = 'name' in file ? String(file.name || '').trim() : '';
  if (fileName && !fileName.toLowerCase().endsWith('.pdf')) {
    return {
      valid: false,
      error: 'Only PDF files are accepted. Please upload a .pdf file (DOC, DOCX, JPG, PNG, and WEBP are not supported).',
    };
  }

  const cleanMime = String(file.type || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_CLIENT_PDF_MIMES.has(cleanMime)) {
    return {
      valid: false,
      error: 'Only PDF files are accepted. Please select a valid PDF document.',
    };
  }

  try {
    const headBuffer = await file.slice(0, 1024).arrayBuffer();
    const headBytes = new Uint8Array(headBuffer);

    const nonPdfKind = detectKnownNonPdfSignature(headBytes);
    if (nonPdfKind) {
      return {
        valid: false,
        error: `Invalid file content (${nonPdfKind} detected). Only genuine PDF files are allowed.`,
      };
    }

    const trimmed = stripLeadingBomAndWhitespace(headBytes);
    const pdfPrefix = bytesAscii(trimmed, 0, 12);
    if (!/^%PDF-\d+\.\d+/.test(pdfPrefix)) {
      return {
        valid: false,
        error: 'Unable to read the uploaded file. Please upload a valid PDF document.',
      };
    }

    const tailStart = Math.max(0, file.size - 4096);
    const tailBuffer = await file.slice(tailStart, file.size).arrayBuffer();
    const tailText = bytesAscii(new Uint8Array(tailBuffer), 0, 4096);
    if (!tailText.includes('%%EOF')) {
      return {
        valid: false,
        error: 'The uploaded PDF file appears corrupted or incomplete. Please upload a valid PDF document.',
      };
    }
  } catch {
    return {
      valid: false,
      error: 'Unable to read the selected file. Please upload a valid PDF document.',
    };
  }

  return { valid: true };
}
