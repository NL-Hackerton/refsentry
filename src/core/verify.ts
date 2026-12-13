import type { Candidate, FieldCheck, Identifiers, Status, VerifyResult } from './types';
import { extractIdentifiers, extractYears, guessTitle, hasEtAl } from './extract';
import { containsName, contentTokens, orderedCoverage, tokens } from './text';
import { SourceUnavailableError } from './http';
import type { Sources } from './sources';

export interface VerifyOptions {
  sources: Sources;
  /** Ablation: query with the guessed title instead of the whole reference string. */
  queryMode?: 'raw' | 'parsed';
  /** Ablation: skip Hugging Face / GitHub / web-resource handling. */
  nonScholarly?: boolean;
  /** Use OpenAlex as a fallback search (it has a small anonymous daily budget). */
  openAlex?: boolean;
}

const TITLE_MATCH = 0.9;
const TITLE_CLOSE = 0.7;
const VENUE_CUE = /\b(journal|proceedings|proc\.|conference|transactions|symposium|workshop on|review|letters|annals|lecture notes|in:|in proceedings)\b/i;
const NONSCHOLARLY_CUE = /\b(ansi|niso|iso\s?\d|w3c|rfc\s?\d|standard|website|web page|blog|accessed|retrieved|visited on)\b/i;
const JOURNAL_CUE = /\b(journal|transactions|letters|annals)\b/i;

interface Scored {
  c: Candidate;
  titleCov: number;
  titleRev: number;
  authorsFound: number;
  authorsChecked: number;
  firstAuthorFound: boolean;
  score: number;
  rawTokens: string[];
}

function scoreCandidate(c: Candidate, raw: string, rawTokens: string[], titleGuess: string): Scored {
  const titleCov = orderedCoverage(c.title, raw);
  // The reverse direction is only meaningful when a title could actually be isolated from the citation.
  const isolated = contentTokens(titleGuess).length >= 1 && titleGuess.length < raw.length * 0.75;
  const titleRev = isolated ? orderedCoverage(titleGuess, c.title) : titleCov;
  const authors = c.authors.filter(Boolean);
  const checked = authors.slice(0, 8);
  const found = checked.filter((a) => containsName(rawTokens, a));
  const firstAuthorFound = checked.length > 0 && containsName(rawTokens, checked[0]);
  const authorFrac = checked.length ? found.length / checked.length : 0;
  const score = titleCov * 3 + titleRev + authorFrac * 1.5 + (firstAuthorFound ? 0.5 : 0) + (c.viaIdentifier ? 0.3 : 0);
  return { c, titleCov, titleRev, authorsFound: found.length, authorsChecked: checked.length, firstAuthorFound, score, rawTokens };
}

/** Page range cited in the reference, ignoring years. */
function citedPages(raw: string): [string, string] | null {
  const s = raw.replace(/\b10\.\d{4,9}\/\S+/g, ' ').replace(/https?:\/\/\S+/g, ' ');
  const range = String.raw`(\d{1,5})\s*(?:-|–|—|\?|−)\s*(\d{1,5})\b`;
  const m =
    s.match(new RegExp(String.raw`\bpp?\.\s*` + range)) ??
    s.replace(/\b(19|20)\d{2}\b/g, ' ').match(new RegExp(String.raw`(?:[,:)]\s*)` + range + String.raw`\s*(?:[.,;]|$)`));
  if (!m || Number(m[2]) < Number(m[1])) return null;
  return [m[1], m[2]];
}

/** Volume cited as "67.9 (2015)", "13(1)" or "vol. 13". */
function citedVolume(raw: string): string | null {
  const s = raw.replace(/\b10\.\d{4,9}\/\S+/g, ' ').replace(/arXiv:\S+/gi, ' ').replace(/https?:\/\/\S+/g, ' ');
  const m =
    s.match(/\b(\d{1,4})\.(\d{1,3})\s*\((?:[A-Za-z.]+\s+)?(?:19|20)\d{2}\)/) ??
    s.match(/\b(\d{1,4})\s*\(\d{1,3}\)/) ??
    s.match(/\bvol(?:ume)?\.?\s*(\d{1,4})/i);
  return m ? m[1] : null;
}

function fieldChecks(s: Scored, raw: string, years: number[], etAl: boolean): FieldCheck[] {
  const c = s.c;
  const checks: FieldCheck[] = [];
  checks.push({
    field: 'title',
    result: s.titleCov >= TITLE_MATCH && s.titleRev >= 0.6 ? 'match' : s.titleCov >= TITLE_CLOSE ? 'partial' : 'mismatch',
    detail: `${Math.round(s.titleCov * 100)}% of the record title appears in the citation: “${c.title}”`,
  });

  if (s.authorsChecked > 0 && c.source !== 'huggingface' && c.source !== 'github') {
    const total = c.authors.length;
    let result: FieldCheck['result'];
    if (!s.firstAuthorFound && s.authorsFound === 0) result = 'mismatch';
    else if (etAl || total > 8) result = s.firstAuthorFound ? 'match' : 'partial';
    else result = s.authorsFound === s.authorsChecked ? 'match' : 'mismatch';
    const missing = c.authors.slice(0, 8).filter((a) => !containsName(s.rawTokens, a));
    checks.push({
      field: 'authors',
      result,
      detail:
        result === 'match'
          ? `Record authors found in the citation (${s.authorsFound}/${s.authorsChecked} checked).`
          : `Record lists ${total} author(s); not found in the citation: ${missing.slice(0, 4).join(', ') || '—'}.`,
    });
  }

  if (years.length && c.year) {
    const known = new Set([c.year, ...(c.altYears ?? [])]);
    const diff = Math.min(...years.slice(0, 2).flatMap((y) => [...known].map((k) => Math.abs(k - y))));
    checks.push({
      field: 'year',
      result: diff === 0 ? 'match' : diff === 1 ? 'partial' : 'mismatch',
      detail: diff === 0 ? `Year ${c.year} matches.` : `Citation says ${years[0]}, record says ${[...known].join('/')}.`,
    });
  }

  const pages = citedPages(raw);
  if (pages && c.firstPage && /^\d+$/.test(c.firstPage)) {
    const ok = pages[0] === c.firstPage && (!c.lastPage || pages[1] === c.lastPage);
    checks.push({
      field: 'pages',
      result: ok ? 'match' : pages[0] === c.firstPage ? 'partial' : 'mismatch',
      detail: ok ? `Pages ${c.firstPage}–${c.lastPage ?? '?'} match.` : `Citation pages ${pages[0]}–${pages[1]}, record pages ${c.firstPage}–${c.lastPage ?? '?'}.`,
    });
  }

  const vol = citedVolume(raw);
  if (vol && c.volume && /^\d+$/.test(c.volume)) {
    checks.push({
      field: 'volume',
      result: vol === c.volume ? 'match' : 'mismatch',
      detail: vol === c.volume ? `Volume ${vol} matches.` : `Citation volume ${vol}, record volume ${c.volume}.`,
    });
  }

  if (c.venue && VENUE_CUE.test(raw) && !/arxiv|ssrn|biorxiv|zenodo|preprint/i.test(c.venue + ' ' + (c.type ?? ''))) {
    const best = Math.max(...c.venue.split(' / ').map((v) => orderedCoverage(v, raw)));
    // Proceedings are cited under many names (series, event, publisher); only a journal claim is a hard conflict.
    const journalClaim = JOURNAL_CUE.test(raw.replace(c.title, ' '));
    if (best < 0.34 && journalClaim) {
      checks.push({ field: 'venue', result: 'mismatch', detail: `Record was published in “${c.venue}”, which the citation does not mention.` });
    } else {
      checks.push({ field: 'venue', result: best >= 0.75 ? 'match' : 'partial', detail: `Record venue: “${c.venue}”.` });
    }
  }
  return checks;
}

function looksNonScholarly(raw: string, ids: Identifiers): boolean {
  const otherUrls = ids.urls.filter((u) => !/doi\.org|arxiv\.org/i.test(u));
  return (otherUrls.length > 0 && ids.dois.length === 0) || NONSCHOLARLY_CUE.test(raw);
}

/** Title found in both directions (record title inside the citation, and the cited title inside the record title). */
function isTitleMatch(s: Scored): boolean {
  return s.titleCov >= TITLE_MATCH && s.titleRev >= 0.6;
}

/** The record names persons, and none of them appear in the citation. */
function authorConflict(s: Scored): boolean {
  return s.authorsChecked > 0 && s.authorsFound === 0 && s.c.source !== 'huggingface' && s.c.source !== 'github';
}

export async function verifyReference(raw: string, opts: VerifyOptions): Promise<VerifyResult> {
  const { sources } = opts;
  const nonScholarly = opts.nonScholarly ?? true;
  const ids = extractIdentifiers(raw);
  const years = extractYears(raw);
  // Encoding damage turns "Marcińczuk" into "Marci?czuk"; also index the string with in-word "?" removed.
  const rawTokens = [...new Set([...tokens(raw), ...tokens(raw.replace(/(?<=\w)\?(?=\w)/g, ''))])];
  const titleGuess = guessTitle(raw);
  const etAl = hasEtAl(raw) || /\s\?\s+[A-Z][a-z]+,/.test(raw);
  const sourceErrors: string[] = [];
  const pool: Candidate[] = [];
  const unresolvedDois: string[] = [];

  const guard = async <T>(p: Promise<T>): Promise<T | null> => {
    try {
      return await p;
    } catch (err) {
      if (err instanceof SourceUnavailableError) {
        sourceErrors.push(err.message);
        return null;
      }
      throw err;
    }
  };

  // 1. Identifier lookups.
  const arxivDois = new Set(ids.arxiv.map((a) => `10.48550/arxiv.${a}`));
  for (const doi of ids.dois) {
    const c = await guard(sources.byDoi(doi));
    if (c) pool.push(c);
    else if (!sourceErrors.length) unresolvedDois.push(doi);
  }
  for (const ax of ids.arxiv) {
    if (ids.dois.includes(`10.48550/arxiv.${ax}`)) continue;
    const c = await guard(sources.byArxiv(ax));
    if (c) pool.push(c);
  }
  if (nonScholarly) {
    for (const hf of ids.huggingface) {
      const c = await guard(sources.huggingface(hf));
      if (c) pool.push(c);
    }
    for (const gh of ids.github) {
      const c = await guard(sources.github(gh));
      if (c) pool.push(c);
    }
  }

  // 2. Bibliographic search with the whole reference string (or the guessed title, for the ablation).
  const query = opts.queryMode === 'parsed' ? titleGuess : raw.replace(/https?:\/\/\S+/g, ' ');
  pool.push(...((await guard(sources.searchCrossref(query))) ?? []));
  let scored = rank(pool, raw, rawTokens, titleGuess);
  const confirmed = () => scored.some((s) => isTitleMatch(s) && !authorConflict(s));
  if ((opts.openAlex ?? true) && !confirmed()) {
    pool.push(...((await guard(sources.searchOpenAlex(titleGuess))) ?? []));
    scored = rank(pool, raw, rawTokens, titleGuess);
  }

  const result = (status: Status, summary: string, checks: FieldCheck[] = [], match?: Candidate): VerifyResult => ({
    raw,
    status,
    summary,
    checks,
    match,
    considered: scored.slice(0, 5).map((s) => s.c),
    identifiers: ids,
    sourceErrors,
  });

  const best = scored[0];

  // Software / model references resolved through their own registries.
  const registry = scored.find((s) => s.c.source === 'huggingface' || s.c.source === 'github');
  if (registry && (!best || best.titleCov < TITLE_MATCH || best === registry)) {
    return result('verified', `Found on ${registry.c.source === 'github' ? 'GitHub' : 'Hugging Face'}: ${registry.c.id}.`, [
      { field: 'identifier', result: 'match', detail: `${registry.c.url} exists.` },
    ], registry.c);
  }

  // DOI that resolves to a different work, or does not resolve at all.
  for (const s of scored) {
    if (!s.c.viaIdentifier || !s.c.doi || arxivDois.has(s.c.doi)) continue;
    if (s.titleCov < 0.5 && contentTokens(titleGuess).length >= 3) {
      const alt = scored.find((o) => o !== s && o.titleCov >= TITLE_MATCH);
      return result(
        'mismatch',
        `The DOI ${s.c.doi} belongs to a different work (“${s.c.title}”).` + (alt ? ` The cited title matches ${alt.c.url}.` : ''),
        [{ field: 'identifier', result: 'mismatch', detail: `DOI resolves to “${s.c.title}” (${s.c.year ?? 'n.d.'}).` }],
        alt?.c ?? s.c,
      );
    }
  }
  if (unresolvedDois.length && !sourceErrors.length) {
    const alt = best && best.titleCov >= TITLE_MATCH ? best : undefined;
    return result(
      alt ? 'mismatch' : 'not_found',
      alt
        ? `DOI ${unresolvedDois[0]} is not registered; the cited work exists as ${alt.c.url}.`
        : `DOI ${unresolvedDois[0]} is not registered with Crossref or DataCite, and no matching record was found.`,
      [{ field: 'identifier', result: 'mismatch', detail: `DOI ${unresolvedDois[0]} does not resolve.` }],
      alt?.c,
    );
  }

  // Among records whose title matches, prefer the version (journal, proceedings, preprint) the citation agrees with best.
  const titleMatches = scored.filter(isTitleMatch);
  const goods = titleMatches
    .filter((s) => !authorConflict(s))
    .slice(0, 4)
    .map((s) => ({ s, checks: fieldChecks(s, raw, years, etAl) }))
    .map((g) => ({ ...g, bad: g.checks.filter((c) => c.result === 'mismatch') }))
    .sort((a, b) => a.bad.length - b.bad.length);
  if (goods[0]) {
    const { s: good, checks, bad } = goods[0];
    const where = good.c.source === 'crossref' ? 'Crossref' : good.c.source === 'openalex' ? 'OpenAlex' : 'DataCite';
    if (bad.length === 0) return result('verified', `Matches ${where} record ${good.c.url}.`, checks, good.c);
    return result('mismatch', `The work exists, but the citation's ${bad.map((b) => b.field).join(', ')} ${bad.length > 1 ? 'do' : 'does'} not match the record.`, checks, good.c);
  }
  // Same (long, specific) title but none of the record's authors: likely misattributed.
  const conflict = titleMatches.find((s) => contentTokens(s.c.title).length >= 6);
  if (conflict) {
    return result('mismatch', `A work with this title exists, but none of its authors appear in the citation.`, fieldChecks(conflict, raw, years, etAl), conflict.c);
  }

  if (sourceErrors.length && (!best || best.titleCov < TITLE_CLOSE)) {
    return result('unverifiable', `Could not reach ${sourceErrors.length} source(s); try again later.`);
  }

  if (nonScholarly && looksNonScholarly(raw, ids)) {
    return result('unverifiable', 'Looks like a web page, standard, or other non-indexed resource; check the link by hand.');
  }

  if (best && best.titleCov >= TITLE_CLOSE && best.firstAuthorFound) {
    const checks = fieldChecks(best, raw, years, etAl);
    return result('mismatch', `Closest record has a different title: “${best.c.title}”.`, checks, best.c);
  }

  return result('not_found', 'No matching record in Crossref, DataCite or OpenAlex. The reference may be fabricated.', best ? fieldChecks(best, raw, years, etAl) : []);
}

function rank(pool: Candidate[], raw: string, rawTokens: string[], titleGuess: string): Scored[] {
  const seen = new Set<string>();
  const out: Scored[] = [];
  for (const c of pool) {
    const key = `${c.source}:${c.id}`;
    if (seen.has(key) || !c.title) continue;
    seen.add(key);
    out.push(scoreCandidate(c, raw, rawTokens, titleGuess));
  }
  return out.sort((a, b) => b.score - a.score);
}
