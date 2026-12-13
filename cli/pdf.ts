/** Reference extraction from a PDF file in Node/Bun, using the same line grouping as the web app. */
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pageLines, referencesFromLines } from '../src/core/pdflines';

export async function referencesFromPdf(path: string): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)) }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items.flatMap((i) => ('str' in i ? [{ str: i.str, x: i.transform[4], y: i.transform[5] }] : []));
    lines.push(...pageLines(items, page.view[2]));
  }
  return referencesFromLines(lines);
}
