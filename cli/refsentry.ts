#!/usr/bin/env bun
/**
 * Command-line checker for CI and local use; runs the same engine as the web app.
 *
 * Usage: bun cli/refsentry.ts <refs.bib | refs.txt | paper.pdf | -> [--json] [--strict] [--no-cache]
 *
 * Exit codes: 0 no problems found, 1 at least one reference is "Metadata mismatch" or "Not found"
 * (with --strict also "Can't check automatically"), 2 usage or input error.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { Http, type CacheStore } from '../src/core/http';
import { Sources } from '../src/core/sources';
import { verifyReference } from '../src/core/verify';
import { splitReferences } from '../src/core/extract';
import { bibToReference, parseBibtex } from '../src/core/bibtex';
import type { Status, VerifyResult } from '../src/core/types';
import { referencesFromPdf } from './pdf';

const LABEL: Record<Status, string> = {
  verified: 'Verified',
  mismatch: 'Metadata mismatch',
  not_found: 'Not found',
  unverifiable: "Can't check automatically",
};
const WEEK_MS = 7 * 24 * 3600 * 1000;

/** JSON-file cache with the web app's 7-day lifetime. */
class FileCache implements CacheStore {
  private readonly data: Record<string, { t: number; v: unknown }>;
  constructor(private readonly path: string) {
    this.data = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  }
  async get(key: string) {
    const hit = this.data[key];
    return hit && Date.now() - hit.t < WEEK_MS ? hit.v : undefined;
  }
  async set(key: string, value: unknown) {
    this.data[key] = { t: Date.now(), v: value };
  }
  save() {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.data));
  }
}

async function readReferences(input: string): Promise<string[]> {
  if (input.toLowerCase().endsWith('.pdf')) return referencesFromPdf(input);
  const text = input === '-' ? readFileSync(0, 'utf8') : readFileSync(input, 'utf8');
  if (/@\w+\s*[{(]/.test(text)) {
    const entries = parseBibtex(text);
    if (entries.length) return entries.map(bibToReference);
  }
  return splitReferences(text);
}

/** Runs tasks with at most `limit` in flight, keeping input order in the result. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const input = args.find((a) => !a.startsWith('--'));
  if (!input || args.includes('--help')) {
    console.error('Usage: refsentry <refs.bib | refs.txt | paper.pdf | -> [--json] [--strict] [--no-cache]');
    return 2;
  }
  if (input !== '-' && !existsSync(input)) {
    console.error(`refsentry: no such file: ${input}`);
    return 2;
  }
  const strict = args.includes('--strict');
  const cache = args.includes('--no-cache') ? undefined : new FileCache(join(homedir(), '.cache', 'refsentry', 'http-cache.json'));
  const http = new Http({ cache, perHost: 2, minIntervalMs: 120, hostLimits: { 'api.crossref.org': { perHost: 1, minIntervalMs: 250 } } });
  const sources = new Sources({ http });

  const refs = await readReferences(input);
  if (refs.length === 0) {
    console.error('refsentry: no references found in the input');
    return 2;
  }
  let done = 0;
  const progress = !args.includes('--json') && process.stderr.isTTY;
  const results = await pool(refs, 4, async (raw): Promise<VerifyResult> => {
    const res = await verifyReference(raw, { sources });
    if (progress) process.stderr.write(`\rchecked ${++done}/${refs.length}`);
    return res;
  });
  if (progress) process.stderr.write('\n');
  cache?.save();

  const flagged = (s: Status) => s === 'mismatch' || s === 'not_found' || (strict && s === 'unverifiable');
  if (args.includes('--json')) {
    console.log(JSON.stringify(results.map((r) => ({ reference: r.raw, status: r.status, summary: r.summary, match: r.match?.url ?? null, checks: r.checks })), null, 2));
  } else {
    results.forEach((r, i) => {
      console.log(`${String(i + 1).padStart(3)}. [${LABEL[r.status]}] ${r.raw.slice(0, 110)}${r.raw.length > 110 ? '…' : ''}`);
      if (r.status !== 'verified') console.log(`     ${r.summary}${r.match?.url ? ` (${r.match.url})` : ''}`);
    });
    const count = (s: Status) => results.filter((r) => r.status === s).length;
    console.log(`\n${results.length} references: ${count('verified')} verified, ${count('mismatch')} metadata mismatch, ${count('not_found')} not found, ${count('unverifiable')} can't check automatically.`);
  }
  return results.some((r) => flagged(r.status)) ? 1 : 0;
}

process.exitCode = await main();
