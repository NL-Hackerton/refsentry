import type { Identifiers } from './types';
import { repairSpacingAccents } from './text';

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>]+)/gi;
const ARXIV_RE = /(?:arxiv(?:\s*preprint)?\s*(?:abs\/|:|,)\s*(?:arxiv:)?\s*|arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5})(?:v\d+)?/gi;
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
  // "(?!\.\d)" keeps the "2007" of an arXiv ID such as 2007.12061 from counting as a year.
  for (const m of stripped.matchAll(/(?<![\d.])((?:19|20)\d{2})[a-z]?(?![\d])(?!\.\d)/g)) push(Number(m[1]));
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
  // Repair missing spaces after sentence dots ("Ng.Dynamic pooling") so segments split correctly.
  const s = raw.replace(URL_RE, ' ').replace(/(?<=[A-Za-z][a-z])\.(?=[A-Z][a-z])/g, '. ');
  const afterYear = s.match(/\((?:19|20)\d{2}[a-z]?(?:,[^)]*)?\)\.?\s*(.+)/);
  if (afterYear) {
    const cut = cutVenue(afterYear[1]);
    if (cut.length >= 4) return cut;
  }
  // "A. Author, B. Author, and C. Author. Title of the paper. In Venue, 2023." — skip the author segment.
  const segments = s.split(/(?<![A-Z]|\bet al)\.\s+(?=[A-Za-z0-9“"])/).map((x) => x.trim());
  if (segments.length >= 2 && looksLikeAuthors(segments[0])) {
    const title = segments.slice(1).find((x) => x.split(/\s+/).length >= 2 && !/^(In|Proceedings|arXiv|Journal)\b/i.test(x));
    if (title) return cutVenue(title);
  }
  return s.slice(0, 200);
}

function cutVenue(text: string): string {
  return text.split(/\.\s+(?=[A-Z0-9])|\.\s*(?=[Aa]r[Xx]iv|In[: ]|Proc|Advances|Journal)|(?<=\?)\s+(?=[Aa]r[Xx]iv|In[: ]|Proc|Advances|Journal)/)[0].trim();
}

function looksLikeAuthors(segment: string): boolean {
  const words = segment.split(/\s+/).filter(Boolean);
  const namey = words.filter(
    (w) => /^[A-Z\u00C0-\u024F][^\s]*[,.]?$/.test(w) || /^[A-Z]\.$/.test(w) || /\?/.test(w) || /^(and|&|et|al\.?|van|von|de|der|da|del|la|le)$/.test(w),
  ).length;
  const multiple = /,|\band\b|&|et al/.test(segment);
  // A single author is two to four capitalised words ("Augustine Kong").
  return namey / words.length > 0.7 && (multiple || (words.length >= 2 && words.length <= 4));
}

export function hasEtAl(raw: string): boolean {
  return /\bet\s*al\b|&\s*al\b|\.\.\.|…/i.test(raw);
}

/**
 * Split a pasted bibliography into individual references.
 * Handles numbered lists ("[1]", "1."), blank-line separation, and one-reference-per-line input.
 */
export function splitReferences(text: string): string[] {
  const clean = repairSpacingAccents(text.replace(/\r/g, '')).trim();
  if (!clean) return [];
  const bracketed = clean.split(/\n?\s*\[\d{1,3}\]\s+/).map((s) => s.trim()).filter(Boolean);
  if (bracketed.length > 1) return bracketed.map(joinLines);
  const numbered = clean.split(/\n\s*\d{1,3}\.\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
  if (numbered.length > 1) return numbered.map((s) => joinLines(s.replace(/^\d{1,3}\.\s+/, '')));
  const blocks = clean.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (blocks.length > 1) return blocks.map(joinLines);
  return splitReferenceLines(clean.split(/\n/));
}

/**
 * A DOI or URL broken across lines ("…/s41597-" + newline + "022-01328-8") is rejoined without a space.
 * Only hyphen/underscore (and "/" inside a DOI) count as a break: a trailing "." or a URL's final "/" usually ends the reference.
 */
const WRAPPED_ID = /(?:10\.\d{4,9}\/\S*[-_/]|https?:\/\/\S*[-_])$/;

function joinLines(s: string): string {
  return s
    .replace(/(10\.\d{4,9}\/\S*[-_/]|https?:\/\/\S*[-_])\s*\n\s*(?=\S)/g, '$1')
    .replace(/-\n(?=[a-z])/g, '')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

/**
 * Group wrapped lines (copied from a PDF) into references. A new reference starts at a numbered marker,
 * or where the previous line closed a reference (ends with ".", "/", a year, a DOI or URL) and the line opens
 * with an author-like token ("Surname," / "Firstname Surname" / "Seo Yeon Park and" / "A. Surname").
 * Short fragments without a year ("Curran Associates, Inc.") are appended to the previous reference.
 */
export function splitReferenceLines(lines: string[]): string[] {
  const refs: string[] = [];
  let cur = '';
  let numbered = false;
  const flush = () => {
    const r = cur.replace(/\s+/g, ' ').trim();
    if (!numbered && refs.length && r.length < 60 && !/\b(?:1[89]|20)\d{2}\b/.test(r)) refs[refs.length - 1] += ` ${r}`;
    else if (r.length > 20) refs.push(r);
    cur = '';
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const marker = line.match(/^(?:\[\d{1,3}\]|\d{1,3}\.)\s+(.*)$/);
    // A line ending in an initial ("Tom B.") is a wrapped author list, not the end of a reference.
    const closes =
      /(?:[./]|\d{4}[a-z]?\)?\.?|https?:\/\/\S+|10\.\d{4,9}\/\S+)$/.test(cur.trim()) && !/(?:^|[\s,])[A-Z]\.$/.test(cur.trim()) && !WRAPPED_ID.test(cur.trim());
    const opens =
      /^(?:[A-Z\u00C0-\u024F][\w'’\u00C0-\u024F-]+,\s|[A-Z][a-z\u00C0-\u024F'’-]+\s+(?:[A-Z]\.?\s+)*[A-Z][\w'’\u00C0-\u024F-]+[,.]|[A-Z][a-z\u00C0-\u024F'’-]+(?:\s+[A-Z][a-z\u00C0-\u024F'’-]+){1,2}\s+and\s|[A-Z]\.\s*(?:[A-Z]\.\s*)*[A-Z][a-z])/.test(
        line,
      );
    if (marker) {
      flush();
      cur = marker[1];
      numbered = true;
    } else if (!cur || (closes && opens)) {
      flush();
      cur = line;
      numbered = false;
    } else {
      cur = WRAPPED_ID.test(cur) ? cur + line : cur.endsWith('-') && /^[a-z]/.test(line) ? cur.slice(0, -1) + line : `${cur} ${line}`;
    }
  }
  flush();
  return refs;
}
