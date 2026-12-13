/** Builds public/benchmark.json (read by the Benchmark tab) and BENCHMARK-table.md from bench/results. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Metrics } from './run';

const here = dirname(fileURLToPath(import.meta.url));
const load = (name: string) => JSON.parse(readFileSync(join(here, 'results', name), 'utf8'));

interface RunSpec {
  file: string;
  id: string;
  label: string;
  note: string;
}

const RUNS: RunSpec[] = [
  {
    file: 'test-raw-b27833c.json',
    id: 'heldout',
    label: 'Held-out test (frozen v0.1)',
    note: 'Document P3 (a NeurIPS 2025 paper). Rules were frozen at commit b27833c after tuning on P1–P2 only, then run once. This is the fair comparison.',
  },
  {
    file: 'test-current.json',
    id: 'test-current',
    label: 'P3 with current engine',
    note: 'Same P3 references after error analysis of the held-out run. Not held-out any more: treat as an optimistic estimate.',
  },
  {
    file: 'dev-current.json',
    id: 'dev-current',
    label: 'Development set (P1–P2)',
    note: 'Documents P1 and P2, used to develop the rules. Optimistic by construction.',
  },
];

const runs = RUNS.filter((r) => existsSync(join(here, 'results', r.file))).map((r) => {
  const d = load(r.file);
  return {
    id: r.id,
    label: r.label,
    note: r.note,
    n: d.n,
    problematic: d.problematic,
    refsentry: d.refsentry.flag_mismatch_or_not_found,
    refsentry_broad: d.refsentry.flag_everything_not_verified,
    tools: d.tools,
  };
});

let synthetic;
if (existsSync(join(here, 'results/synthetic.json'))) {
  const s = load('synthetic.json');
  synthetic = {
    n: s.records,
    note: `${s.records} randomly sampled Crossref records, each cited correctly (control) and with five seeded corruptions. Because the records come from an index RefSentry searches, this is an upper bound on detection, not an independent test. Its first run exposed two bugs (venue text mistaken for a title; a replaced first author tolerated as a typo) that were fixed before the numbers shown, so treat it as a diagnostic.`,
    rows: s.table,
  };
}

let fresh;
if (existsSync(join(here, 'results/gptzero-current.json'))) {
  const g = load('gptzero-current.json');
  const m = g.refsentry.flag_mismatch_or_not_found;
  fresh = {
    n: g.n,
    detected: m.tp,
    rate: m.recall,
    ci: m.recall_ci,
    counts: g.status_counts,
    note: `${g.n} fabricated references that GPTZero verified by hand in accepted NeurIPS 2025 papers, excluding the one paper shared with the dataset above. Run once with the final engine; never used for development.`,
  };
}

const out = { generated: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }), dataset: 'Badalova & Mayr 2026, doi:10.5281/zenodo.24762550 (CC BY 4.0)', runs, synthetic, fresh };
writeFileSync(join(here, '../public/benchmark.json'), JSON.stringify(out));

const pct = (x: number) => `${Math.round(x * 100)}%`;
const ci = (c: [number, number]) => `${pct(c[0])}–${pct(c[1])}`;
const names: Record<string, string> = { checkifexist: 'CheckIfExist', hallucitechecker: 'HalluCiteChecker', hallucinator: 'Hallucinator', halref: 'HalRef', refchecker: 'RefChecker', bibcheck: 'bibCheck' };
let md = '';
for (const r of runs) {
  md += `### ${r.label}\n\n${r.note} (${r.n} references, ${r.problematic} problematic)\n\n| Tool | Caught | Missed | False alarms | Correctly passed | Recall (95% CI) | False-positive rate (95% CI) |\n|---|---|---|---|---|---|---|\n`;
  const table: [string, Metrics][] = [['**RefSentry**', r.refsentry], ...Object.entries(r.tools as Record<string, Metrics>).map(([k, v]): [string, Metrics] => [names[k] ?? k, v])];
  for (const [name, m] of table) {
    md += `| ${name} | ${m.tp} | ${m.fn} | ${m.fp} | ${m.tn} | ${pct(m.recall)} (${ci(m.recall_ci)}) | ${pct(m.false_positive_rate)} (${ci(m.false_positive_rate_ci)}) |\n`;
  }
  md += `\nCounting "Can't check automatically" as a flag too: recall ${pct(r.refsentry_broad.recall)}, false-positive rate ${pct(r.refsentry_broad.false_positive_rate)}.\n\n`;
}
if (synthetic) {
  md += `### Controlled corruptions\n\n${synthetic.note}\n\n| Variant | n | Flagged | Rate (95% CI) |\n|---|---|---|---|\n`;
  for (const t of synthetic.rows) md += `| ${t.type} | ${t.n} | ${t.detected} | ${pct(t.rate)} (${ci(t.ci)}) |\n`;
}
if (fresh) {
  md += `\n### Unseen fabricated references (GPTZero NeurIPS 2025 table)\n\n${fresh.note}\n\n| Flagged | Not found | Metadata mismatch | Can't check automatically | Verified (missed) | Recall (95% CI) |\n|---|---|---|---|---|---|\n| ${fresh.detected}/${fresh.n} | ${fresh.counts.not_found} | ${fresh.counts.mismatch} | ${fresh.counts.unverifiable} | ${fresh.counts.verified} | ${pct(fresh.rate)} (${ci(fresh.ci)}) |\n`;
}
writeFileSync(join(here, 'results/tables.md'), md);
const benchDoc = join(here, '../BENCHMARK.md');
writeFileSync(
  benchDoc,
  readFileSync(benchDoc, 'utf8').replace(/<!-- results:start -->[\s\S]*<!-- results:end -->/, `<!-- results:start -->\n${md.trim()}\n<!-- results:end -->`),
);
console.log(md);
