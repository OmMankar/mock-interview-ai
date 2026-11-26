import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Load the PDF.js worker from the bundled npm package (no CDN dependency).
pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export async function extractTextFromPDF(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  let fullText = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    // Keep pdf.js line breaks (hasEOL) so the model sees the document's structure.
    const pageText = content.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('');
    fullText += pageText + '\n\n';
  }
  return normalizeWhitespace(fullText);
}

// Collapse the space/blank-line runs pdf.js leaves behind: same text, fewer tokens.
export function normalizeWhitespace(text) {
  return text
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
