/**
 * Reads the text of an uploaded document so that its rules can be taken from it:
 *   PDF (text layer) · Word .docx · Excel .xlsx / .csv · plain text · JPG / PNG (read by OCR on this computer).
 * Old binary formats (.doc, .xls, .ppt) and OpenDocument files are not read: save them as .docx / .xlsx first.
 *
 * Nothing leaves this computer. Returns one string per page (one string for non-PDF files).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { extractText, getDocumentProxy } from 'unpdf';
import readXlsxFile from 'read-excel-file/node';
import { createRequire } from 'node:module';
import { db, UPLOAD_DIR } from './db.ts';

const require = createRequire(import.meta.url);

/* ------------------------------ ZIP (for .docx) ------------------------------ */

/** Returns the bytes of one named entry of a ZIP archive (stored or deflated). */
function zipEntry(buf: Buffer, wanted: string): Buffer | null {
  // End of central directory record: search backwards for its signature.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    if (name === wanted) {
      const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
      const data = buf.subarray(start, start + compSize);
      return method === 8 ? inflateRawSync(data) : Buffer.from(data);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const xmlText = (x: string) =>
  x
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n');

function docxText(buf: Buffer): string {
  const xml = zipEntry(buf, 'word/document.xml');
  if (!xml) throw new Error('This Word file could not be read. Save it again as .docx and upload again.');
  return xmlText(xml.toString('utf8'));
}

/* ------------------------------ OCR (for images) ------------------------------ */

type Worker = { recognize: (img: Buffer) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> };
let ocrWorker: Promise<Worker> | null = null;

/** One OCR worker, started on first use with the English language data bundled in node_modules. */
async function ocr(img: Buffer): Promise<string> {
  if (!ocrWorker) {
    ocrWorker = (async () => {
      const { createWorker } = await import('tesseract.js');
      const langDir = join(require.resolve('@tesseract.js-data/eng/package.json'), '..', '4.0.0_best_int');
      return (await createWorker('eng', 1, { langPath: langDir, gzip: true })) as unknown as Worker;
    })();
    ocrWorker.catch(() => { ocrWorker = null; });
  }
  const w = await ocrWorker;
  const { data } = await w.recognize(img);
  return data.text;
}

/* ------------------------------ Reading ------------------------------ */

async function pdfPages(path: string): Promise<string[]> {
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(path)));
  const { text } = await extractText(pdf, { mergePages: false });
  return text as string[];
}

async function xlsxText(path: string): Promise<string> {
  const sheets = await readXlsxFile(path); // every sheet, as rows of cells
  const out: string[] = [];
  for (const { sheet, data } of sheets) {
    out.push(`[${sheet}]`);
    for (const row of data) {
      const cells = row.map((c) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c).trim()));
      if (!cells.some(Boolean)) continue;
      // A row that starts with its rule number ("1", "2.1") reads as "1. text", so each row becomes one rule.
      const first = cells[0];
      out.push(/^\d+(\.\d+)*\.?$/.test(first) ? `${first.replace(/\.?$/, '.')} ${cells.slice(1).filter(Boolean).join(' ')}` : cells.join(' | '));
    }
  }
  return out.join('\n');
}

const UNSUPPORTED: Record<string, string> = {
  doc: 'Old Word (.doc) files cannot be read. Save it as .docx and upload again.',
  xls: 'Old Excel (.xls) files cannot be read. Save it as .xlsx and upload again.',
  ppt: 'PowerPoint files cannot be read. Save the rules as a PDF, Word or text file.',
  pptx: 'PowerPoint files cannot be read. Save the rules as a PDF, Word or text file.',
  odt: 'OpenDocument files cannot be read. Save it as PDF or .docx and upload again.',
  ods: 'OpenDocument files cannot be read. Save it as .xlsx and upload again.',
};

/** The text of an uploaded file, one string per page. */
export async function readDocumentPages(fileId: string): Promise<string[]> {
  const meta = db.prepare('SELECT name, mime FROM uploads WHERE id = ?').get(fileId) as { name: string; mime: string } | undefined;
  if (!meta) throw new Error('The policy document could not be found. Upload it again.');
  const path = join(UPLOAD_DIR, fileId);
  const ext = (/\.([A-Za-z0-9]{1,5})$/.exec(meta.name)?.[1] ?? '').toLowerCase();
  const mime = meta.mime;
  if (UNSUPPORTED[ext]) throw new Error(UNSUPPORTED[ext]);
  if (mime === 'application/pdf' || ext === 'pdf') return pdfPages(path);
  if (ext === 'docx' || mime.includes('wordprocessingml')) return [docxText(readFileSync(path))];
  if (ext === 'xlsx' || ext === 'csv' || mime.includes('spreadsheetml') || mime === 'text/csv') {
    if (ext === 'csv' || mime === 'text/csv') return [readFileSync(path, 'utf8')];
    return [await xlsxText(path)];
  }
  if (ext === 'txt' || mime === 'text/plain') return [readFileSync(path, 'utf8')];
  if (mime === 'image/jpeg' || mime === 'image/png') return [await ocr(readFileSync(path))];
  throw new Error('Use a PDF, Word (.docx), Excel (.xlsx), text file, or a JPG / PNG photo of the policy.');
}
