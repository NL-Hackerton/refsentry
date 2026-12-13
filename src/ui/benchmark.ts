interface Metric {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  recall: number;
  recall_ci: [number, number];
  precision: number;
  false_positive_rate: number;
  false_positive_rate_ci: [number, number];
  f1: number;
}

interface Run {
  id: string;
  label: string;
  note: string;
  n: number;
  problematic: number;
  refsentry: Metric;
  refsentry_broad: Metric;
  tools: Record<string, Metric>;
}

interface Summary {
  generated: string;
  dataset: string;
  runs: Run[];
  synthetic?: { n: number; note: string; rows: { type: string; n: number; detected: number; rate: number; ci: [number, number] }[] };
  fresh?: { n: number; detected: number; rate: number; ci: [number, number]; note: string; counts: Record<string, number> };
  unseenReal?: { note: string; adjudication: string; rows: { label: string; n: number; flagged: number; rate: number; ci: [number, number]; counts: Record<string, number> }[] };
  ablation?: { variant: string; change: string; m: Metric }[];
}

const TOOL_NAMES: Record<string, string> = {
  checkifexist: 'CheckIfExist',
  hallucitechecker: 'HalluCiteChecker',
  hallucinator: 'Hallucinator',
  halref: 'HalRef',
  refchecker: 'RefChecker',
  bibcheck: 'bibCheck',
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let loaded: Promise<Summary> | null = null;

export async function renderBenchmark(root: HTMLElement): Promise<void> {
  if (root.dataset.ready) return;
  root.innerHTML = '<p class="muted">Loading benchmark…</p>';
  // Revalidate on every visit: results are regenerated whenever the benchmark is re-run.
  loaded ??= fetch(`${import.meta.env.BASE_URL}benchmark.json`, { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json() as Promise<Summary>;
  });
  let data: Summary;
  try {
    data = await loaded;
  } catch (err) {
    loaded = null;
    root.innerHTML = `<p class="muted">Could not load the benchmark (${esc(err instanceof Error ? err.message : err)}). It is also in BENCHMARK.md in the repository.</p>`;
    return;
  }
  root.dataset.ready = '1';
  root.innerHTML = `
    <h2>Benchmark</h2>
    <p class="takeaway"><strong>In short:</strong> on the held-out document, the frozen first version caught 25 of 28 problematic references (89%; RefChecker and Hallucinator caught 26–27) and wrongly flagged 13 of 37 correct ones (35%; the tools with equal or higher recall flagged 17–24). The intervals overlap, so the difference is not established on one document. Later versions do better on the same data, which is no longer held-out; the unseen GPTZero set and the ablation below are the checks on that.</p>
    <p>Same engine as this page, run from Node on the public, manually verified dataset of
    <a href="https://doi.org/10.5281/zenodo.24762550" target="_blank" rel="noopener">Badalova &amp; Mayr (2026)</a>
    (104 references, 36 problematic), which also ships the outputs of six existing checkers. Lower false-positive
    rate means fewer real references wrongly flagged. Whiskers are Wilson 95% intervals; with samples this small,
    overlapping intervals mean the difference is not established.</p>
    <div class="runs">${data.runs.map((r, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-run="${i}">${esc(r.label)}</button>`).join('')}</div>
    <div id="bench-run"></div>
    ${data.fresh ? `<h3>Unseen fabricated references</h3><p>${esc(data.fresh.note)}</p><p class="big"><b>${data.fresh.detected} of ${data.fresh.n}</b> flagged (${pct(data.fresh.rate)}, 95% CI ${pct(data.fresh.ci[0])}–${pct(data.fresh.ci[1])}); ${data.fresh.counts.unverifiable ?? 0} marked “Can’t check automatically”, ${data.fresh.counts.verified ?? 0} passed as verified.</p>` : ''}
    ${data.unseenReal ? renderUnseenReal(data.unseenReal) : ''}
    ${data.ablation ? renderAblation(data.ablation) : ''}
    ${data.synthetic ? renderSynthetic(data.synthetic) : ''}
    <p class="muted small">Generated ${esc(data.generated)}. Reproduce with <code>npm run bench</code>; raw per-reference results are in the repository.</p>`;
  const show = (i: number) => {
    root.querySelectorAll('[data-run]').forEach((b) => b.classList.toggle('on', Number((b as HTMLElement).dataset.run) === i));
    (root.querySelector('#bench-run') as HTMLElement).innerHTML = renderRun(data.runs[i]);
  };
  root.querySelectorAll<HTMLButtonElement>('[data-run]').forEach((b) => b.addEventListener('click', () => show(Number(b.dataset.run))));
  show(0);
}

function renderRun(run: Run): string {
  const rows = [['RefSentry', run.refsentry, true] as const, ...Object.entries(run.tools).map(([k, m]) => [TOOL_NAMES[k] ?? k, m, false] as const)];
  const W = 760;
  const rowH = 46;
  const left = 150;
  const scale = (x: number) => left + x * (W - left - 60);
  const bars = rows
    .map(([name, m, ours], i) => {
      const y = 50 + i * rowH;
      const bar = (v: number, ci: [number, number], dy: number, cls: string) =>
        `<rect x="${left}" y="${y + dy}" width="${scale(v) - left}" height="14" class="${cls}${ours ? ' ours' : ''}" rx="3"/>
         <line x1="${scale(ci[0])}" x2="${scale(ci[1])}" y1="${y + dy + 7}" y2="${y + dy + 7}" class="ci"/>
         <text x="${scale(Math.max(v, ci[1])) + 6}" y="${y + dy + 12}" class="val">${pct(v)}</text>`;
      return `<text x="${left - 10}" y="${y + 18}" text-anchor="end" class="${ours ? 'name ours' : 'name'}">${esc(name)}</text>
        ${bar(m.recall, m.recall_ci, 0, 'recall')}${bar(m.false_positive_rate, m.false_positive_rate_ci, 16, 'fpr')}`;
    })
    .join('');
  const table = rows
    .map(([name, m, ours]) => `<tr class="${ours ? 'ours' : ''}"><td>${esc(name)}</td><td>${m.tp}</td><td>${m.fn}</td><td>${m.fp}</td><td>${m.tn}</td><td>${pct(m.recall)}</td><td>${pct(m.false_positive_rate)}</td><td>${pct(m.precision)}</td></tr>`)
    .join('');
  return `
    <p>${esc(run.note)} <span class="muted">(${run.n} references, ${run.problematic} problematic)</span></p>
    <svg class="chart" viewBox="0 0 ${W} ${60 + rows.length * rowH}" role="img" aria-label="Recall and false-positive rate per tool">
      <g class="legend"><rect x="${left}" y="4" width="12" height="12" class="recall"/><text x="${left + 18}" y="14">Problematic references caught (recall) — higher is better</text>
      <rect x="${left}" y="24" width="12" height="12" class="fpr"/><text x="${left + 18}" y="34">Real references wrongly flagged (false-positive rate) — lower is better</text></g>
      ${bars}
    </svg>
    <table class="metrics"><thead><tr><th>Tool</th><th>Caught</th><th>Missed</th><th>False alarms</th><th>Correctly passed</th><th>Recall</th><th>False-positive rate</th><th>Precision</th></tr></thead><tbody>${table}</tbody></table>
    <p class="muted small">RefSentry counts “Metadata mismatch” and “Not found” as flags. Counting “Can’t check automatically” as a flag too gives recall ${pct(run.refsentry_broad.recall)} and false-positive rate ${pct(run.refsentry_broad.false_positive_rate)}.</p>`;
}

function renderSynthetic(s: NonNullable<Summary['synthetic']>): string {
  return `<h3>Controlled corruptions</h3><p>${esc(s.note)}</p>
    <table class="metrics"><thead><tr><th>Corruption</th><th>n</th><th>Flagged</th><th>Rate (95% CI)</th></tr></thead><tbody>
    ${s.rows.map((r) => `<tr><td>${esc(r.type)}</td><td>${r.n}</td><td>${r.detected}</td><td>${pct(r.rate)} (${pct(r.ci[0])}–${pct(r.ci[1])})</td></tr>`).join('')}
    </tbody></table>`;
}

function renderUnseenReal(u: NonNullable<Summary['unseenReal']>): string {
  return `<h3>Unseen correct references</h3>
    <p>${esc(u.note)} ${esc(u.adjudication)}</p>
    <table class="metrics"><thead><tr><th>Run</th><th>References</th><th>Flagged (all false alarms)</th><th>False-alarm rate (95% CI)</th></tr></thead><tbody>
    ${u.rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${r.n}</td><td>${r.flagged}</td><td>${pct(r.rate)} (${pct(r.ci[0])}–${pct(r.ci[1])})</td></tr>`).join('')}
    </tbody></table>`;
}

function renderAblation(rows: NonNullable<Summary['ablation']>): string {
  return `<h3>What each component contributes</h3>
    <p>All 104 references, one component switched off at a time. These references were used during development, so compare rows with each other rather than reading them as unbiased accuracy.</p>
    <table class="metrics"><thead><tr><th>Variant</th><th>Change</th><th>Caught</th><th>False alarms</th><th>False-positive rate (95% CI)</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(r.variant)}</td><td>${esc(r.change)}</td><td>${r.m.tp}/${r.m.tp + r.m.fn}</td><td>${r.m.fp}/${r.m.fp + r.m.tn}</td><td>${pct(r.m.false_positive_rate)} (${pct(r.m.false_positive_rate_ci[0])}–${pct(r.m.false_positive_rate_ci[1])})</td></tr>`).join('')}
    </tbody></table>`;
}
