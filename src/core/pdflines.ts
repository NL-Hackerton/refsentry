import { splitReferenceLines } from './extract';

export interface TextItem {
  str: string;
  x: number;
  y: number;
}

/**
 * Turn one page's positioned text items into reading-order lines. A page counts as two-column when a
 * substantial share of its lines *start* in the right half (single-column lines may still extend past the middle).
 */
export function pageLines(items: TextItem[], width: number): string[] {
  const rows = new Map<number, TextItem[]>();
  for (const it of items) {
    if (!it.str.trim()) continue;
    const key = Math.round(it.y);
    const row = rows.get(key) ?? rows.get(key - 1) ?? rows.get(key + 1) ?? [];
    if (!row.length) rows.set(key, row);
    row.push(it);
  }
  const ordered = [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, r]) => r.sort((a, b) => a.x - b.x));
  const mid = width / 2;
  const startsRight = ordered.filter((r) => r[0].x >= mid * 0.95).length;
  const twoColumn = ordered.length > 0 && startsRight / ordered.length > 0.25;
  const join = (r: TextItem[]) => r.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
  if (!twoColumn) return ordered.map(join).filter(Boolean);
  const left: string[] = [];
  const right: string[] = [];
  for (const r of ordered) {
    const l = join(r.filter((i) => i.x < mid * 0.95));
    const rt = join(r.filter((i) => i.x >= mid * 0.95));
    if (l) left.push(l);
    if (rt) right.push(rt);
  }
  return [...left, ...right];
}

/** Find the last "References" heading and return the references after it, stopping at an appendix heading. */
export function referencesFromLines(lines: string[]): string[] {
  let start = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^(\d+\.?\s*)?(references|bibliography|works cited|literature cited)\s*$/i.test(lines[i].trim())) {
      start = i;
      break;
    }
  }
  if (start < 0) return [];
  let body = lines.slice(start + 1);
  const end = body.findIndex(
    (l) =>
      /^(Appendix|Appendices|Supplementary|Technical Appendices|NeurIPS Paper Checklist)\b/i.test(l.trim()) ||
      /^[A-Z](\.\d+)?\s+(Proofs?|Additional|Experimental|Implementation|Details|Further|Hyperparameters?|Datasets?|Derivations?|Related Work|Limitations|Broader)\b/.test(l.trim()),
  );
  if (end > 0) body = body.slice(0, end);
  // Drop running headers/footers and page numbers that interleave with the list.
  body = body.filter((l) => !/^\d{1,3}$/.test(l.trim()));
  return splitReferenceLines(body);
}
