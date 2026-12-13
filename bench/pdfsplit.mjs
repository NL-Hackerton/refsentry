import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFileSync } from 'node:fs';
import { pageLines, referencesFromLines } from '../src/core/pdflines.ts';
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(process.argv[2])) }).promise;
const lines = [];
for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p);
  const c = await page.getTextContent();
  lines.push(...pageLines(c.items.filter((i) => 'str' in i).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5] })), page.view[2]));
}
const refs = referencesFromLines(lines);
console.log(refs.length);
refs.forEach((r, i) => console.log(i + 1, r.slice(0, 120)));
