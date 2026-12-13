/** Builds public/benchmark.json (read by the Benchmark tab) and BENCHMARK-table.md from bench/results. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { metrics, type Metrics } from './run';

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
    file: 'heldout-v0.1.json',
    id: 'heldout',
    label: 'Held-out test (frozen v0.1)',
    note: 'Document P3 (a NeurIPS 2025 paper). Rules were tuned on P1–P2 only, frozen at tag v0.1-frozen, then run once on P3. This is the fair comparison.',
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


// Ablations on all 104 references. Every variant except "full engine" runs without the OpenAlex fallback, so each
// variant is compared with "no OpenAlex fallback" and differs from it in exactly one switch.
interface AblationRow {
  variant: string;
  change: string;
  m: Metrics;
}
const ABLATIONS: [string, string, string][] = [
  ['ablation-raw.json', 'Crossref + DataCite only (no OpenAlex fallback)', 'reference point for the rows below'],
  ['ablation-parsed.json', 'query Crossref with the extracted title only', 'instead of the whole citation string'],
  ['ablation-parsefirst.json', 'parse-first: extracted title only, compared with record title', 'instead of reverse verification against the whole citation'],
  ['ablation-nons.json', 'no model/code/web-resource handling', 'Hugging Face, GitHub and "can\'t check" rules switched off'],
];
let ablation: AblationRow[] | undefined;
if (ABLATIONS.every(([f]) => existsSync(join(here, 'results', f))) && existsSync(join(here, 'results/dev-current.json')) && existsSync(join(here, 'results/test-current.json'))) {
  const dev = load('dev-current.json').refsentry.flag_mismatch_or_not_found as Metrics;
  const test = load('test-current.json').refsentry.flag_mismatch_or_not_found as Metrics;
  ablation = [
    { variant: 'Full engine (with OpenAlex fallback)', change: 'P1–P3 combined, current engine', m: metrics({ tp: dev.tp + test.tp, fp: dev.fp + test.fp, fn: dev.fn + test.fn, tn: dev.tn + test.tn }) },
    ...ABLATIONS.map(([f, variant, change]) => ({ variant, change, m: load(f).refsentry.flag_mismatch_or_not_found as Metrics })),
  ];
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
    note: `${g.n} fabricated references that GPTZero verified by hand in accepted NeurIPS 2025 papers, excluding the one paper shared with the dataset above. Never used for development; the result has not changed across engine versions since its first run.`,
  };
}
// Correct references from published papers never used in development (bench/data/unseen-real*.json). Each set's
// first run is the unseen result; its flags were adjudicated by hand and motivated fixes, so re-runs are not unseen.
const UNSEEN_SETS: [string, string][] = [
  ['unseen-real', 'Set 1: two published papers (Badalova & Mayr 2026; Tian et al., EMNLP 2023)'],
  ['unseen-real-2', 'Set 2: three arXiv preprints from December 2026 (digital libraries, machine learning, statistics)'],
];
let unseenReal;
if (UNSEEN_SETS.every(([s]) => existsSync(join(here, `results/${s}-firstrun.json`)) && existsSync(join(here, `results/${s}-current.json`)))) {
  const row = (file: string, label: string) => {
    const r = load(file);
    const m = r.refsentry.flag_mismatch_or_not_found;
    return { label, n: r.n, flagged: m.fp, rate: m.false_positive_rate, ci: m.false_positive_rate_ci, counts: r.status_counts };
  };
  const summaries = UNSEEN_SETS.map(([s, label]) => `${label.split(':')[0]}. ${JSON.parse(readFileSync(join(here, `data/${s}-adjudication.json`), 'utf8')).summary}`);
  unseenReal = {
    note: 'Complete reference lists of published papers that were never used in development, extracted from their PDFs with the app\'s own PDF code. Every flag was checked by hand; none of the flagged references was actually wrong.',
    rows: UNSEEN_SETS.flatMap(([s, label]) => [row(`${s}-firstrun.json`, `${label} — first run (unseen)`), row(`${s}-current.json`, `${label} — after the fixes it motivated (not unseen)`)]),
    adjudication: summaries.join(' '),
  };
}

const out = { generated: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }), dataset: 'Badalova & Mayr 2026, doi:10.5281/zenodo.24762550 (CC BY 4.0)', runs, synthetic, fresh, unseenReal, ablation };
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
if (unseenReal) {
  md += `\n### Unseen correct references (published papers)\n\n${unseenReal.note} ${unseenReal.adjudication}\n\n| Run | References | Flagged (all false alarms) | False-alarm rate (95% CI) | Can't check automatically |\n|---|---|---|---|---|\n`;
  for (const r of unseenReal.rows) md += `| ${r.label} | ${r.n} | ${r.flagged} | ${pct(r.rate)} (${ci(r.ci)}) | ${r.counts.unverifiable} |\n`;
}
if (ablation) {
  md += `\n### Ablation (all 104 references)\n\nEach variant switches off one component. The rows below the reference point run without the OpenAlex fallback, like the reference point itself. P1–P2 were used for development and P3 for error analysis, so these are comparisons between variants, not unbiased estimates.\n\n| Variant | Change | Caught | False alarms | Recall | False-positive rate (95% CI) |\n|---|---|---|---|---|---|\n`;
  for (const a of ablation) md += `| ${a.variant} | ${a.change} | ${a.m.tp}/${a.m.tp + a.m.fn} | ${a.m.fp}/${a.m.fp + a.m.tn} | ${pct(a.m.recall)} | ${pct(a.m.false_positive_rate)} (${ci(a.m.false_positive_rate_ci)}) |\n`;
}
writeFileSync(join(here, 'results/tables.md'), md);
const benchDoc = join(here, '../BENCHMARK.md');
writeFileSync(
  benchDoc,
  readFileSync(benchDoc, 'utf8').replace(/<!-- results:start -->[\s\S]*<!-- results:end -->/, `<!-- results:start -->\n${md.trim()}\n<!-- results:end -->`),
);
console.log(md);
