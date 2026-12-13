import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { splitReferenceLines } from '../core/extract';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Extract the reference list from a PDF entirely in the browser. */
export async function referencesFromPdf(file: File): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    // Group text items into visual lines by their baseline; keep the left x so hanging indents survive.
    const rows = new Map<number, { x: number; text: string }[]>();
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5]);
      const x = item.transform[4];
      const row = rows.get(y) ?? [];
      row.push({ x, text: item.str });
      rows.set(y, row);
    }
    // Two-column layouts: read left column top-to-bottom, then right column.
    const width = (page.view[2] ?? 600) as number;
    const ordered = [...rows.entries()].sort((a, b) => b[0] - a[0]);
    const left: string[] = [];
    const right: string[] = [];
    for (const [, items] of ordered) {
      items.sort((a, b) => a.x - b.x);
      const l = items.filter((i) => i.x < width / 2).map((i) => i.text).join(' ').trim();
      const r = items.filter((i) => i.x >= width / 2).map((i) => i.text).join(' ').trim();
      const spansBoth = items.some((i) => i.x < width / 2) && items.some((i) => i.x >= width / 2) && !twoColumn(ordered, width);
      if (spansBoth) left.push(items.map((i) => i.text).join(' ').trim());
      else {
        if (l) left.push(l);
        if (r) right.push(r);
      }
    }
    lines.push(...left, ...right);
  }
  const start = findLastIndex(lines, (l) => /^(\d+\.?\s*)?(references|bibliography|works cited|literature cited)\s*$/i.test(l.trim()));
  if (start < 0) return [];
  let body = lines.slice(start + 1);
  const end = body.findIndex((l) => /^(appendix|appendices|supplementary material|[A-Z]\s+(proofs?|additional|experimental details))\b/i.test(l.trim()));
  if (end > 0) body = body.slice(0, end);
  return splitReferenceLines(body);
}

function twoColumn(rows: [number, { x: number; text: string }[]][], width: number): boolean {
  let right = 0;
  for (const [, items] of rows) if (items.some((i) => i.x >= width / 2)) right++;
  return right > rows.length * 0.3;
}

function findLastIndex<T>(xs: T[], pred: (x: T) => boolean): number {
  for (let i = xs.length - 1; i >= 0; i--) if (pred(xs[i])) return i;
  return -1;
}
