import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const tmpDir = path.join(rootDir, 'node_modules', '.tmp-resume-tests');
mkdirSync(tmpDir, { recursive: true });

async function loadTsModule(relPath, stubApiFetch = '') {
  const entry = path.join(rootDir, relPath);
  const outFile = path.join(tmpDir, path.basename(relPath, '.ts') + '.mjs');
  const plugins = stubApiFetch
    ? [
        {
          name: 'stub-api-fetch',
          setup(build) {
            build.onResolve({ filter: /^\.\.\/api\/apiFetch$/ }, () => ({
              path: 'stub-api-fetch',
              namespace: 'stub',
            }));
            build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
              contents: stubApiFetch,
              loader: 'js',
            }));
          },
        },
      ]
    : [];

  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile: outFile,
    define: {
      'import.meta.env.VITE_API_URL': '"/api"',
    },
    plugins,
  });
  return import(`file://${outFile.replace(/\\/g, '/')}?t=${Date.now()}`);
}

const VALID_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
  'latin1'
);

test('validatePdfFile validates genuine PDFs and rejects DOC/DOCX/images/renamed/corrupted/empty files', async () => {
  const { validatePdfFile } = await loadTsModule('src/utils/pdfFileValidation.ts');

  const validFile = new File([VALID_PDF_BYTES], 'candidate_resume.pdf', { type: 'application/pdf' });
  assert.equal((await validatePdfFile(validFile)).valid, true);

  // Oversized file
  const oversized = new File([VALID_PDF_BYTES, Buffer.alloc(6 * 1024 * 1024)], 'big.pdf', { type: 'application/pdf' });
  const bigRes = await validatePdfFile(oversized, { maxBytes: 5 * 1024 * 1024 });
  assert.equal(bigRes.valid, false);
  assert.match(bigRes.error, /5MB/);

  // Empty file
  const emptyFile = new File([], 'empty.pdf', { type: 'application/pdf' });
  assert.equal((await validatePdfFile(emptyFile)).valid, false);

  // Non-PDF extensions
  const docx = new File([Buffer.from('PK\x03\x04word/')], 'resume.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  assert.equal((await validatePdfFile(docx)).valid, false);

  const doc = new File([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...Array(60).fill(0)])], 'resume.doc', {
    type: 'application/msword',
  });
  assert.equal((await validatePdfFile(doc)).valid, false);

  const png = new File([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(60).fill(0)])], 'pic.png', {
    type: 'image/png',
  });
  assert.equal((await validatePdfFile(png)).valid, false);

  const jpg = new File([Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(60).fill(0)])], 'pic.jpg', { type: 'image/jpeg' });
  assert.equal((await validatePdfFile(jpg)).valid, false);

  const webp = new File([Buffer.from('RIFF\x24\x00\x00\x00WEBP' + '0'.repeat(60))], 'pic.webp', { type: 'image/webp' });
  assert.equal((await validatePdfFile(webp)).valid, false);

  // Non-PDF renamed to .pdf with application/pdf MIME
  const renamedPng = new File([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(60).fill(0)])], 'fake.pdf', {
    type: 'application/pdf',
  });
  const renamedRes = await validatePdfFile(renamedPng);
  assert.equal(renamedRes.valid, false);
  assert.match(renamedRes.error, /PNG image/i);

  const renamedDocx = new File([Buffer.from('PK\x03\x04' + 'x'.repeat(80))], 'fake_docx.pdf', {
    type: 'application/pdf',
  });
  assert.equal((await validatePdfFile(renamedDocx)).valid, false);

  // Corrupted PDF missing %%EOF
  const truncatedPdf = new File([Buffer.from('%PDF-1.4\n1 0 obj\n' + 'x'.repeat(80))], 'broken.pdf', {
    type: 'application/pdf',
  });
  assert.equal((await validatePdfFile(truncatedPdf)).valid, false);
});

test('resumeService normalizes API proxy URLs and detects true MIME types on fetched blobs', async () => {
  const {
    normalizeApiResumeUrl,
    isApiResumeProxyUrl,
    detectFetchedBlobMimeType,
  } = await loadTsModule(
    'src/services/resumeService.ts',
    'export async function apiFetch(u) { return new Response(u); }'
  );

  assert.equal(
    normalizeApiResumeUrl('http://localhost:5000/api/resume-viewer/view/app-123'),
    '/api/resume-viewer/view/app-123'
  );
  assert.equal(
    normalizeApiResumeUrl('/api/resume/presigned?email=a%40b.com'),
    '/api/resume/presigned?email=a%40b.com'
  );
  assert.equal(isApiResumeProxyUrl('http://localhost:5000/api/resume-viewer/view/app-123'), true);
  assert.equal(isApiResumeProxyUrl('https://s3.amazonaws.com/bucket/resumes/a.pdf'), false);

  // Blob served with generic application/octet-stream header but genuine %PDF- content
  const pdfBlob = new Blob([VALID_PDF_BYTES], { type: 'application/octet-stream' });
  assert.equal(await detectFetchedBlobMimeType(pdfBlob, 'application/octet-stream'), 'application/pdf');

  // Legacy DOCX blob served with octet-stream header
  const docxBlob = new Blob([Buffer.from([0x50, 0x4b, 0x03, 0x04, ...Array(32).fill(0)])], {
    type: 'application/octet-stream',
  });
  assert.equal(
    await detectFetchedBlobMimeType(docxBlob, 'application/octet-stream'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
});

test.after(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});
