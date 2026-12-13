/**
 * Controlled-corruption benchmark.
 *
 * 1. `bun bench/synth.ts sample` draws random Crossref records (journal and proceedings articles) once and saves
 *    them to bench/data/synthetic-source-records.json, so every later run uses the same records.
 * 2. `bun bench/synth.ts run` formats each record as a citation, applies five corruptions with a seeded RNG, and
 *    reports how often each variant is flagged (Metadata mismatch / Not found).
 *
 * Caveat (also shown in the app): the records come from Crossref, which RefSentry also searches, so this measures
 * detection *given that the true record is indexed*. It is an upper bound, not an independent test set.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Http, type CacheStore } from '../src/core/http';
import { Sources } from '../src/core/sources';
import { verifyReference } from '../src/core/verify';
import { contentTokens } from '../src/core/text';
import { wilson } from './run';

const here = dirname(fileURLToPath(import.meta.url));
const RECORDS = join(here, 'data/synthetic-source-records.json');
const SELECT = 'DOI,title,author,issued,container-title,volume,issue,page,type';

interface Rec {
  doi: string;
  title: string;
  authors: { family: string; given: string }[];
  year: number;
  venue: string;
  volume?: string;
  issue?: string;
  page?: string;
}

interface CrossrefItem {
  DOI: string;
  title?: string[];
  author?: { family?: string; given?: string }[];
  issued?: { 'date-parts'?: number[][] };
  'container-title'?: string[];
  volume?: string;
  issue?: string;
  page?: string;
}

/** Mulberry32: tiny deterministic RNG so corruptions are reproducible. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function sample() {
  const out: Rec[] = [];
  for (const [type, n] of [['journal-article', 70], ['proceedings-article', 40]] as const) {
    const url = `https://api.crossref.org/works?sample=${n}&filter=type:${type},from-pub-date:2005-01-01&select=${SELECT}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    // Crossref response shape as documented for /works; every field is optional and checked below.
    const body: { message?: { items?: CrossrefItem[] } } = await res.json();
    const items = body.message?.items ?? [];
    for (const m of items) {
      const authors = (m.author ?? []).flatMap((a) => (a.family && a.given ? [{ family: a.family, given: a.given }] : []));
      const title = String(m.title?.[0] ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const year = m.issued?.['date-parts']?.[0]?.[0];
      const venue = m['container-title']?.[0];
      // Keep records a human would cite: real title, named authors, Latin script.
      if (!title || contentTokens(title).length < 4 || !authors.length || !year || !venue || /[^\u0000-\u024F\u2010-\u2027]/.test(title + authors.map((a) => a.family).join(''))) continue;
      out.push({ doi: m.DOI, title, authors, year, venue, volume: m.volume, issue: m.issue, page: m.page });
    }
  }
  mkdirSync(dirname(RECORDS), { recursive: true });
  writeFileSync(RECORDS, JSON.stringify({ sampled_at: new Date().toISOString(), source: 'Crossref /works?sample', records: out }, null, 2));
  console.log(`saved ${out.length} records`);
}

function cite(r: Rec, o: Partial<Rec> = {}, doi?: string): string {
  const x = { ...r, ...o };
  const names = x.authors.slice(0, 6).map((a) => `${a.family}, ${a.given.split(/[\s-]+/).map((g) => `${g[0]}.`).join(' ')}`);
  const authorText = x.authors.length > 6 ? `${names.join(', ')}, et al.` : names.length > 1 ? `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}` : names[0];
  const vol = x.volume ? `, ${x.volume}${x.issue ? `(${x.issue})` : ''}` : '';
  const pages = x.page ? `, ${x.page}` : '';
  return `${authorText} (${x.year}). ${x.title}. ${x.venue}${vol}${pages}.${doi ? ` https://doi.org/${doi}` : ''}`;
}

function swapTitleWords(title: string, donors: string[], rand: () => number, k: number): string {
  const words = title.split(' ');
  const idx = words.map((w, i) => [w, i] as const).filter(([w]) => /^[A-Za-z]{5,}$/.test(w)).map(([, i]) => i);
  const pool = [...donors.flatMap((d) => d.toLowerCase().split(' ')).filter((w) => /^[a-z]{5,}$/.test(w)), 'robust', 'adaptive', 'network', 'learning', 'clinical'];
  for (let j = 0; j < k && idx.length; j++) {
    const at = idx.splice(Math.floor(rand() * idx.length), 1)[0];
    let rep = pool[Math.floor(rand() * pool.length)];
    while (rep.toLowerCase() === words[at].toLowerCase()) rep = pool[Math.floor(rand() * pool.length)];
    words[at] = /^[A-Z]/.test(words[at]) ? rep[0].toUpperCase() + rep.slice(1) : rep;
  }
  return words.join(' ');
}

class FileCache implements CacheStore {
  private data: Record<string, unknown>;
  constructor(private readonly path: string) {
    this.data = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  }
  async get(key: string) {
    return this.data[key];
  }
  async set(key: string, value: unknown) {
    this.data[key] = value;
  }
  flush() {
    writeFileSync(this.path, JSON.stringify(this.data));
  }
}

async function run() {
  const { records } = JSON.parse(readFileSync(RECORDS, 'utf8')) as { records: Rec[] };
  const rand = rng(20261214);
  const variants: { type: string; raw: string; doi: string }[] = [];
  records.forEach((r, i) => {
    const other = records[(i + 1 + Math.floor(rand() * (records.length - 1))) % records.length];
    const third = records[(i + 2 + Math.floor(rand() * (records.length - 2))) % records.length];
    variants.push({ type: 'original (control)', raw: cite(r), doi: r.doi });
    variants.push({ type: 'two title words replaced', raw: cite(r, { title: swapTitleWords(r.title, [other.title, third.title], rand, 2) }), doi: r.doi });
    variants.push({ type: 'first author replaced', raw: cite(r, { authors: [other.authors[0], ...r.authors.slice(1)] }), doi: r.doi });
    const shift = [-3, -2, 2, 3][Math.floor(rand() * 4)];
    variants.push({ type: 'year shifted by 2–3', raw: cite(r, { year: r.year + shift }), doi: r.doi });
    variants.push({ type: "another work's DOI attached", raw: cite(r, {}, other.doi), doi: r.doi });
    const half = (t: string, first: boolean) => {
      const w = t.split(' ');
      const m = Math.ceil(w.length / 2);
      return (first ? w.slice(0, m) : w.slice(m)).join(' ');
    };
    variants.push({
      type: 'fully fabricated',
      raw: cite({ ...third, title: `${half(r.title, true)} ${half(other.title, false)}`, authors: [...other.authors.slice(0, 1), ...third.authors.slice(0, 2)], year: 2018 + Math.floor(rand() * 7), volume: undefined, issue: undefined, page: undefined }),
      doi: '',
    });
  });

  const cache = new FileCache(join(here, 'cache/http-cache.json'));
  const sources = new Sources({ http: new Http({ cache, perHost: 3, minIntervalMs: 80 }), mailto: process.env.REFSENTRY_MAILTO });
  const rows: { type: string; raw: string; status: string; summary: string }[] = [];
  let k = 0;
  for (const v of variants) {
    const res = await verifyReference(v.raw, { sources, openAlex: false });
    rows.push({ type: v.type, raw: v.raw, status: res.status, summary: res.summary });
    if (++k % 30 === 0) {
      cache.flush();
      console.log(`${k}/${variants.length}`);
    }
  }
  cache.flush();
  const types = [...new Set(variants.map((v) => v.type))];
  const table = types.map((type) => {
    const rs = rows.filter((r) => r.type === type);
    const detected = rs.filter((r) => r.status === 'mismatch' || r.status === 'not_found').length;
    return { type, n: rs.length, detected, rate: detected / rs.length, ci: wilson(detected, rs.length) };
  });
  mkdirSync(join(here, 'results'), { recursive: true });
  writeFileSync(join(here, 'results/synthetic.json'), JSON.stringify({ records: records.length, table, rows }, null, 2));
  for (const t of table) console.log(`${t.type.padEnd(30)} ${t.detected}/${t.n} flagged (${(t.rate * 100).toFixed(0)}%)`);
}

const cmd = process.argv[2];
if (cmd === 'sample') await sample();
else if (cmd === 'run') await run();
else console.log('usage: bun bench/synth.ts sample|run');
