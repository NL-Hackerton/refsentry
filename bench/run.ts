/**
 * Reproducible benchmark: runs the same engine used by the web app against the
 * Badalova & Mayr (2026) manually verified reference set and compares with the six tools
 * whose outputs ship with that dataset.
 *
 * Usage: bun bench/run.ts [--split dev|test|all] [--mode raw|parsed] [--no-nonscholarly] [--no-openalex] [--tag name]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Http, type CacheStore } from '../src/core/http';
import { Sources } from '../src/core/sources';
import { verifyReference } from '../src/core/verify';
import type { Status } from '../src/core/types';

const here = dirname(fileURLToPath(import.meta.url));
const TOOLS = ['checkifexist', 'hallucitechecker', 'hallucinator', 'halref', 'refchecker', 'bibcheck'] as const;
const DEV_DOCS = ['P1', 'P2'];
const TEST_DOCS = ['P3'];

export interface Row {
  document_id: string;
  reference_number: string;
  reference: string;
  manual_label: 'verified' | 'problematic';
  [tool: string]: string;
}

export function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f.length)) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])) as Row);
}

/** Wilson score interval for a binomial proportion (95%). */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export interface Confusion {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
}

export interface Metrics extends Confusion {
  recall: number;
  recall_ci: [number, number];
  precision: number;
  precision_ci: [number, number];
  false_positive_rate: number;
  false_positive_rate_ci: [number, number];
  f1: number;
}

export function metrics(c: Confusion): Metrics {
  const recall = c.tp / (c.tp + c.fn || 1);
  const precision = c.tp / (c.tp + c.fp || 1);
  const fpr = c.fp / (c.fp + c.tn || 1);
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    ...c,
    recall,
    recall_ci: wilson(c.tp, c.tp + c.fn),
    precision,
    precision_ci: wilson(c.tp, c.tp + c.fp),
    false_positive_rate: fpr,
    false_positive_rate_ci: wilson(c.fp, c.fp + c.tn),
    f1,
  };
}

function confusion(rows: Row[], flagged: (r: Row) => boolean): Confusion {
  const c: Confusion = { tp: 0, fp: 0, fn: 0, tn: 0 };
  for (const r of rows) {
    const bad = r.manual_label === 'problematic';
    const f = flagged(r);
    if (bad && f) c.tp++;
    else if (!bad && f) c.fp++;
    else if (bad) c.fn++;
    else c.tn++;
  }
  return c;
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
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.data));
  }
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name: string, def: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : def;
  };
  const split = opt('split', 'dev');
  const mode = opt('mode', 'raw') as 'raw' | 'parsed';
  const titleCheck = opt('title', 'reverse') as 'reverse' | 'parsed';
  const nonScholarly = !args.includes('--no-nonscholarly');
  const openAlex = !args.includes('--no-openalex');
  // OpenAlex full-text search spends a per-IP daily budget; off by default so runs do not depend on what is left of it.
  const openAlexSearch = args.includes('--openalex-search');
  const tag = opt('tag', `${split}-${mode}${nonScholarly ? '' : '-nons'}`);

  // "gptzero": 87 fabricated references from GPTZero's NeurIPS 2025 table, disjoint from the Badalova & Mayr documents.
  const gptzero = split === 'gptzero';
  // "unseen-real", "unseen-real-2": reference lists of published papers never used in development, presumed correct;
  // flags are adjudicated by hand afterwards (bench/data/<split>-adjudication.json).
  const unseenReal = split.startsWith('unseen-real');
  const external = gptzero || unseenReal;
  const docs = split === 'dev' ? DEV_DOCS : split === 'test' ? TEST_DOCS : [...DEV_DOCS, ...TEST_DOCS];
  const extFile: { items: { reference: string; document_id?: string; reference_number?: string }[] } = external
    ? JSON.parse(readFileSync(join(here, gptzero ? 'data/gptzero_neurips2025.json' : `data/${split}.json`), 'utf8'))
    : { items: [] };
  const rows: Row[] = external
    ? extFile.items.map((it, i) => ({
        document_id: it.document_id ?? 'GZ',
        reference_number: it.reference_number ?? `R${i + 1}`,
        reference: it.reference,
        manual_label: gptzero ? ('problematic' as const) : ('verified' as const),
      }))
    : parseCsv(readFileSync(join(here, 'data/badalova_mayr_2026.csv'), 'utf8')).filter((r) => docs.includes(r.document_id));

  const cache = new FileCache(join(here, 'cache/http-cache.json'));
  const http = new Http({ cache, perHost: 2, minIntervalMs: 150 });
  const sources = new Sources({ http, mailto: process.env.REFSENTRY_MAILTO });

  const statuses = new Map<Row, Status>();
  const details: unknown[] = [];
  for (const r of rows) {
    const res = await verifyReference(r.reference, { sources, queryMode: mode, titleCheck, nonScholarly, openAlex, openAlexSearch });
    statuses.set(r, res.status);
    details.push({
      id: `${r.document_id}_${r.reference_number}`,
      label: r.manual_label,
      status: res.status,
      summary: res.summary,
      match: res.match ? { source: res.match.source, id: res.match.id, title: res.match.title } : null,
      checks: res.checks,
      source_errors: res.sourceErrors,
    });
    const ok = (res.status === 'mismatch' || res.status === 'not_found') === (r.manual_label === 'problematic');
    console.log(`${ok ? ' ' : 'X'} ${r.document_id}_${r.reference_number.padEnd(4)} ${r.manual_label.padEnd(11)} ${res.status.padEnd(12)} ${res.summary.slice(0, 110)}`);
    cache.flush();
  }

  const strict = confusion(rows, (r) => ['mismatch', 'not_found'].includes(statuses.get(r)!));
  const broad = confusion(rows, (r) => statuses.get(r) !== 'verified');
  const tools: Record<string, Metrics> = external ? {} : Object.fromEntries(TOOLS.map((t) => [t, metrics(confusion(rows, (r) => r[t] === 'flagged'))]));
  const counts = Object.fromEntries(['verified', 'mismatch', 'not_found', 'unverifiable'].map((s) => [s, [...statuses.values()].filter((v) => v === s).length]));

  const out = {
    tag,
    split,
    documents: docs,
    n: rows.length,
    problematic: rows.filter((r) => r.manual_label === 'problematic').length,
    options: { mode, titleCheck, nonScholarly, openAlex, openAlexSearch },
    status_counts: counts,
    refsentry: {
      flag_mismatch_or_not_found: metrics(strict),
      flag_everything_not_verified: metrics(broad),
    },
    tools,
    details,
  };
  mkdirSync(join(here, 'results'), { recursive: true });
  writeFileSync(join(here, `results/${tag}.json`), JSON.stringify(out, null, 2));
  const fmt = (m: Metrics) =>
    `TP ${m.tp} FP ${m.fp} FN ${m.fn} TN ${m.tn} | recall ${(m.recall * 100).toFixed(0)}% precision ${(m.precision * 100).toFixed(0)}% FPR ${(m.false_positive_rate * 100).toFixed(0)}%`;
  console.log(`\n${tag}: n=${out.n} problematic=${out.problematic} ${JSON.stringify(counts)}`);
  console.log(`RefSentry (strict)  ${fmt(out.refsentry.flag_mismatch_or_not_found)}`);
  console.log(`RefSentry (broad)   ${fmt(out.refsentry.flag_everything_not_verified)}`);
  for (const [t, m] of Object.entries(tools)) console.log(`${t.padEnd(19)} ${fmt(m)}`);
}

if (import.meta.main) await main();
