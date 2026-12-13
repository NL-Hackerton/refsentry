import type { Identifiers } from './types';

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>]+)/gi;
const ARXIV_RE = /(?:arxiv(?:\s*preprint)?\s*(?:abs\/|:)\s*|arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5})(?:v\d+)?/gi;
const URL_RE = /\bhttps?:\/\/[^\s<>"]+/gi;

function trimTrailing(s: string): string {
  return s.replace(/[.,;:)\]}>'"]+$/, '');
}

export function extractIdentifiers(raw: string): Identifiers {
  const dois = new Set<string>();
  const arxiv = new Set<string>();
  const urls: string[] = [];
  const huggingface = new Set<string>();
  const github = new Set<string>();

  for (const m of raw.matchAll(URL_RE)) {
    const url = trimTrailing(m[0]);
    urls.push(url);
    const hf = url.match(/huggingface\.co\/(?:(datasets|spaces)\/)?([\w.-]+\/[\w.-]+)/i);
    if (hf) huggingface.add((hf[1] ? `${hf[1].toLowerCase()}/` : '') + hf[2]);
    const gh = url.match(/github\.com\/([\w.-]+\/[\w.-]+)/i);
    if (gh) github.add(gh[1].replace(/\.git$/, ''));
  }
  for (const m of raw.matchAll(DOI_RE)) {
    let doi = trimTrailing(m[1]);
    // arXiv DOIs are handled as arXiv identifiers as well.
    const ax = doi.match(/^10\.48550\/arxiv\.(\d{4}\.\d{4,5})/i);
    if (ax) arxiv.add(ax[1]);
    doi = doi.replace(/\/+$/, '');
    dois.add(doi.toLowerCase());
  }
  for (const m of raw.matchAll(ARXIV_RE)) arxiv.add(m[1]);
  return { dois: [...dois], arxiv: [...arxiv], urls, huggingface: [...huggingface], github: [...github] };
}

/** Publication years mentioned in the reference, most likely first ("(2023)" beats a bare 2023 inside a title). */
export function extractYears(raw: string): number[] {
  const stripped = raw.replace(URL_RE, ' ').replace(DOI_RE, ' ').replace(/\(visited on [^)]*\)/gi, ' ');
  const out: number[] = [];
  const push = (y: number) => {
    if (y >= 1900 && y <= 2030 && !out.includes(y)) out.push(y);
  };
  for (const m of stripped.matchAll(/\((?:[A-Za-z.]+\s+)?((?:19|20)\d{2})[a-z]?(?:,[^)]*)?\)/g)) push(Number(m[1]));
  for (const m of stripped.matchAll(/(?<![\d.])((?:19|20)\d{2})[a-z]?(?![\d])/g)) push(Number(m[1]));
  return out;
}

/**
 * Best-effort title guess used ONLY to build search queries. Verification never trusts it:
 * a candidate is accepted when its own title is found inside the raw reference.
 */
export function guessTitle(raw: string): string {
  const quoted =
    raw.match(/[“"]([^“”"]{12,300})[”"]/) ??
    // Encoding-damaged quotes often arrive as "?" (e.g. `Oleksy. ?Inforex ? a Collaborative ...?. In:`).
    raw.match(/(?:^|[.,]\s)\?((?:[^?]| \? ){12,300}?)\?(?=[.,]?(?:\s|$))/);
  if (quoted) return quoted[1];
  const s = raw.replace(URL_RE, ' ');
  const afterYear = s.match(/\((?:19|20)\d{2}[a-z]?(?:,[^)]*)?\)\.?\s*(.+)/);
  if (afterYear) {
    const rest = afterYear[1];
    const cut = rest.split(/\.\s+(?=[A-Z])|\. In[: ]|\.\s*(?:arXiv|Proceedings|In )/)[0];
    if (cut.length >= 4) return cut;
  }
  // "A. Author, B. Author, and C. Author. Title of the paper. In Venue, 2023." — skip the author segment.
  const segments = s.split(/(?<![A-Z]|\bet al)\.\s+(?=[A-Z0-9“"])/).map((x) => x.trim());
  if (segments.length >= 2 && looksLikeAuthors(segments[0])) {
    const title = segments.slice(1).find((x) => x.split(/\s+/).length >= 2 && !/^(In|Proceedings|arXiv|Journal)\b/.test(x));
    if (title) return title;
  }
  return s.slice(0, 200);
}

function looksLikeAuthors(segment: string): boolean {
  const words = segment.split(/\s+/);
  const capitalised = words.filter((w) => /^[A-Z][a-zA-Z'’-]*[,.]?$|^[A-Z]\.$/.test(w) || /^(and|&|et|al\.?)$/.test(w)).length;
  return /,|\band\b|&|et al/.test(segment) && capitalised / words.length > 0.7;
}

export function hasEtAl(raw: string): boolean {
  return /\bet\s*al\b|&\s*al\b|\.\.\.|…/i.test(raw);
}

/**
 * Split a pasted bibliography into individual references.
 * Handles numbered lists ("[1]", "1."), blank-line separation, and one-reference-per-line input.
 */
export function splitReferences(text: string): string[] {
  const clean = text.replace(/\r/g, '').trim();
  if (!clean) return [];
  const bracketed = clean.split(/\n?\s*\[\d{1,3}\]\s+/).map((s) => s.trim()).filter(Boolean);
  if (bracketed.length > 1) return bracketed.map(joinLines);
  const numbered = clean.split(/\n\s*\d{1,3}\.\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
  if (numbered.length > 1) return numbered.map((s) => joinLines(s.replace(/^\d{1,3}\.\s+/, '')));
  const blocks = clean.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (blocks.length > 1) return blocks.map(joinLines);
  return clean.split(/\n/).map((s) => s.trim()).filter((s) => s.length > 20);
}

function joinLines(s: string): string {
  return s.replace(/-\n(?=[a-z])/g, '').replace(/\s*\n\s*/g, ' ').trim();
}
