import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { pageLines, referencesFromLines, type TextItem } from '../core/pdflines';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Extract the reference list from a PDF entirely in the browser. */
export async function referencesFromPdf(file: File): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: TextItem[] = [];
    for (const it of content.items) if ('str' in it) items.push({ str: it.str, x: it.transform[4], y: it.transform[5] });
    lines.push(...pageLines(items, page.view[2]));
  }
  return referencesFromLines(lines);
}
