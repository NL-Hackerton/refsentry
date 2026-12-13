import './style.css';
import { Http } from './core/http';
import { Sources } from './core/sources';
import { verifyReference } from './core/verify';
import { splitReferences } from './core/extract';
import { bibToReference, parseBibtex } from './core/bibtex';
import type { FieldCheck, Status, VerifyResult } from './core/types';
import { LocalCache } from './ui/cache';
import { EXAMPLES } from './ui/examples';
import { renderBenchmark } from './ui/benchmark';

const MAX_REFS = 200;
const CONCURRENCY = 3;

const STATUS: Record<Status, { label: string; cls: string; hint: string }> = {
  verified: { label: 'Verified', cls: 'ok', hint: 'A registry record matches title, authors and year.' },
  mismatch: { label: 'Metadata mismatch', cls: 'warn', hint: 'The work exists, but something in the citation contradicts the record.' },
  not_found: { label: 'Not found', cls: 'bad', hint: 'No registry knows this work. It may be fabricated — or simply unindexed.' },
  unverifiable: { label: "Can't check automatically", cls: 'grey', hint: 'Web pages, standards, reports and old works need a manual look.' },
};
const FIELD_ICON: Record<FieldCheck['result'], string> = { match: '✓', partial: '≈', mismatch: '✗' };

const cache = new LocalCache();
// Crossref's anonymous pool is shared by everyone; one request at a time, about four per second, keeps it happy.
const http = new Http({ cache, perHost: 2, minIntervalMs: 120, hostLimits: { 'api.crossref.org': { perHost: 1, minIntervalMs: 250 } } });

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
<header class="top">
  <a class="brand" href="#check"><span class="logo" aria-hidden="true">◎</span> RefSentry</a>
  <nav>
    <a href="#check" data-tab="check">Check</a>
    <a href="#benchmark" data-tab="benchmark">Benchmark</a>
    <a href="#how" data-tab="how">How it works</a>
    <a href="https://github.com/NL-Hackerton/refsentry" target="_blank" rel="noopener">GitHub</a>
  </nav>
</header>

<main>
<section id="tab-check" class="tab">
  <div class="hero">
    <h1>Catch fabricated references before your reviewers do.</h1>
    <p class="lede">AI writing tools invent plausible citations, and peer review misses them: GPTZero confirmed
    <a href="https://gptzero.me/news/neurips" target="_blank" rel="noopener"><strong>100</strong> fabricated citations in 53 accepted NeurIPS 2025 papers</a>, and a
    <a href="https://doi.org/10.1016/S0140-6736(26)00603-3" target="_blank" rel="noopener">Lancet audit</a> found one in <strong>277</strong> biomedical papers from early 2026 citing a fabricated reference.
    Paste a bibliography: RefSentry checks every entry against Crossref, DataCite, OpenAlex, Hugging Face and GitHub,
    and shows <em>why</em> each one passes or fails. No account, no install, nothing stored on a server.</p>
  </div>

  <div class="card input">
    <label for="refs" class="sr-only">References</label>
    <textarea id="refs" spellcheck="false" placeholder="Paste references here — one per line, numbered, or separated by blank lines. BibTeX works too."></textarea>
    <div class="row">
      <button id="run" class="primary">Check references</button>
      <label class="file">Upload PDF or .bib<input id="file" type="file" accept=".pdf,.bib,.txt,application/pdf" /></label>
      <span id="status" class="muted" role="status" aria-live="polite"></span>
    </div>
    <div class="examples">
      <span class="muted">Try:</span>
      ${EXAMPLES.map((e) => `<button class="chip" data-example="${e.id}" title="${esc(e.blurb)}">${esc(e.label)}</button>`).join('')}
    </div>
  </div>

  <div id="summary" class="summary" hidden></div>
  <ol id="results" class="results"></ol>
  <div id="export" class="row export" hidden>
    <button id="csv">Download CSV</button>
    <button id="json">Download JSON</button>
  </div>

  <aside class="note">
    <strong>Use with care.</strong> A red flag is a reason to look, not proof of misconduct: real works can be missing
    from public registries (theses, very new papers, non-English venues), and authors make honest typos.
    Open the linked record and decide for yourself.
  </aside>
</section>

<section id="tab-benchmark" class="tab" hidden></section>

<section id="tab-how" class="tab" hidden>
  <h2>How it works</h2>
  <figure class="diagram">
    <svg viewBox="0 0 880 170" role="img" aria-label="Pipeline: reference text, identifier lookup and whole-string search, reverse verification, verdict with evidence">
      <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
      <g font-size="14" fill="currentColor">
        <rect x="10" y="55" width="150" height="60" rx="10" class="box"/><text x="85" y="80" text-anchor="middle">Reference text</text><text x="85" y="100" text-anchor="middle" class="small">paste · BibTeX · PDF</text>
        <rect x="210" y="10" width="200" height="60" rx="10" class="box"/><text x="310" y="35" text-anchor="middle">Identifier lookup</text><text x="310" y="55" text-anchor="middle" class="small">DOI · arXiv · HF · GitHub</text>
        <rect x="210" y="100" width="200" height="60" rx="10" class="box"/><text x="310" y="125" text-anchor="middle">Whole-string search</text><text x="310" y="145" text-anchor="middle" class="small">Crossref · OpenAlex</text>
        <rect x="460" y="55" width="190" height="60" rx="10" class="box accent"/><text x="555" y="80" text-anchor="middle">Reverse verification</text><text x="555" y="100" text-anchor="middle" class="small">is the record inside the citation?</text>
        <rect x="700" y="55" width="170" height="60" rx="10" class="box"/><text x="785" y="80" text-anchor="middle">Verdict + evidence</text><text x="785" y="100" text-anchor="middle" class="small">title · authors · year · pages</text>
        <path d="M160 85 L205 42" stroke="currentColor" fill="none" marker-end="url(#arr)"/>
        <path d="M160 85 L205 128" stroke="currentColor" fill="none" marker-end="url(#arr)"/>
        <path d="M410 40 L455 80" stroke="currentColor" fill="none" marker-end="url(#arr)"/>
        <path d="M410 130 L455 90" stroke="currentColor" fill="none" marker-end="url(#arr)"/>
        <path d="M650 85 L695 85" stroke="currentColor" fill="none" marker-end="url(#arr)"/>
      </g>
    </svg>
  </figure>
  <div class="cols">
    <div>
      <h3>Reverse verification</h3>
      <p>RefSentry sends the <em>whole</em> citation to bibliographic search, then turns the question around: for each
      candidate record, do its title, author list, year, volume and page range actually appear in the citation? The
      decision never rests on how well a citation was parsed into fields.</p>
      <h3>Sources checked where they live</h3>
      <p>Models, datasets and repositories are looked up on Hugging Face and GitHub, and web pages, standards and
      reports are set aside for a manual look. In the ablation this halves the false alarms.</p>
      <h3>Identifiers are cross-examined</h3>
      <p>A DOI or arXiv ID is resolved directly. If it exists but belongs to a different paper, or is a template
      like <code>arXiv:2305.XXXX</code>, that is reported as such — a common signature of generated text.</p>
    </div>
    <div>
      <h3>Four honest verdicts</h3>
      <ul class="legend">
        ${(Object.keys(STATUS) as Status[]).map((s) => `<li><span class="badge ${STATUS[s].cls}">${STATUS[s].label}</span> ${STATUS[s].hint}</li>`).join('')}
      </ul>
      <h3>Private by design</h3>
      <p>Everything runs in your browser. Only individual reference strings are sent to public scholarly APIs;
      your manuscript is never uploaded. Answers are cached locally for a week.</p>
    </div>
  </div>
</section>
</main>

<footer class="foot">
  <span>RefSentry · MIT licensed · built for FRONTIER//26</span>
  <span>Metadata: Crossref, DataCite, OpenAlex (CC0), Hugging Face, GitHub. Benchmark data: Badalova &amp; Mayr 2026, CC BY 4.0.</span>
</footer>`;

// ---------- tabs ----------
function showTab() {
  const known = ['check', 'benchmark', 'how'];
  const hash = location.hash.replace('#', '');
  const tab = known.includes(hash) ? hash : 'check';
  for (const id of ['check', 'benchmark', 'how']) {
    ($(`#tab-${id}`) as HTMLElement).hidden = id !== tab;
    document.querySelector(`nav a[data-tab="${id}"]`)?.classList.toggle('active', id === tab);
  }
  if (tab === 'benchmark') void renderBenchmark($('#tab-benchmark'));
}
window.addEventListener('hashchange', showTab);
showTab();

// ---------- input ----------
const textarea = $<HTMLTextAreaElement>('#refs');
for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-example]')) {
  btn.addEventListener('click', () => {
    if (running) return;
    const ex = EXAMPLES.find((e) => e.id === btn.dataset.example)!;
    textarea.value = ex.text;
    void run();
  });
}

$<HTMLInputElement>('#file').addEventListener('change', async (ev) => {
  const file = (ev.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (running) {
    $('#status').textContent = 'A check is still running; upload again when it has finished.';
    return;
  }
  const status = $('#status');
  try {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      status.textContent = 'Reading PDF…';
      // Lazy chunk: pdf.js is ~1 MB and only needed when a PDF is uploaded; keeps first paint fast for judges.
      const { referencesFromPdf } = await import('./ui/pdf');
      const refs = await referencesFromPdf(file);
      if (!refs.length) {
        status.textContent = 'No "References" section found in this PDF. Paste the list instead.';
        return;
      }
      textarea.value = refs.join('\n\n');
    } else {
      textarea.value = await file.text();
    }
    void run();
  } catch (err) {
    status.textContent = `Could not read the file: ${err instanceof Error ? err.message : String(err)}`;
  }
});

$('#run').addEventListener('click', () => void run());

function toReferences(text: string): string[] {
  if (/@\w+\s*[{(]/.test(text)) {
    const entries = parseBibtex(text);
    if (entries.length) return entries.map(bibToReference);
  }
  return splitReferences(text);
}

// ---------- verification ----------
let results: VerifyResult[] = [];
let fromCache: boolean[] = [];
let running = false;
/** Incremented per run so that a late Retry from an earlier run cannot overwrite the current report. */
let generation = 0;

/** Check one reference with its own Sources view (shared HTTP client and cache) so cache use can be reported per item. */
async function checkOne(raw: string, i: number, gen: number): Promise<void> {
  const sources = new Sources({ http });
  let res: VerifyResult;
  try {
    res = await verifyReference(raw, { sources });
  } catch (err) {
    res = {
      raw, status: 'unverifiable', summary: `Check failed: ${err instanceof Error ? err.message : String(err)}`,
      checks: [], considered: [], identifiers: { dois: [], arxiv: [], urls: [], huggingface: [], github: [] }, sourceErrors: ['internal'],
    };
  }
  if (gen !== generation) return;
  results[i] = res;
  fromCache[i] = sources.stats.network === 0 && sources.stats.cached > 0;
  const card = document.getElementById(`ref-${i}`);
  if (card) card.outerHTML = renderResult(res, i);
  renderSummary();
}

async function run() {
  if (running) return;
  const refs = toReferences(textarea.value);
  const status = $('#status');
  const list = $('#results');
  if (!refs.length) {
    status.textContent = 'Paste at least one reference.';
    return;
  }
  running = true;
  const gen = ++generation;
  $<HTMLButtonElement>('#run').disabled = true;
  try {
    const capped = refs.slice(0, MAX_REFS);
    results = new Array(capped.length);
    fromCache = new Array(capped.length).fill(false);
    list.innerHTML = capped.map((r, i) => `<li class="ref pending" id="ref-${i}"><div class="raw">${esc(r)}</div><div class="verdict"><span class="badge grey">Checking…</span></div></li>`).join('');
    $('#summary').hidden = true;
    $('#export').hidden = true;
    const started = performance.now();
    let done = 0;
    const queue = capped.map((r, i) => [r, i] as const);
    const worker = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        await checkOne(item[0], item[1], gen);
        done++;
        status.textContent = `Checked ${done} of ${capped.length}…`;
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    const paused = results.filter((r) => r.sourceErrors.length).length;
    status.textContent =
      `Done: ${capped.length} reference${capped.length === 1 ? '' : 's'} in ${secs}s.` +
      (refs.length > MAX_REFS ? ` Only the first ${MAX_REFS} were checked.` : '') +
      (paused ? ` ${paused} could not reach every source — use “Retry” on those cards.` : '');
    $('#export').hidden = false;
  } catch (err) {
    status.textContent = `Something went wrong: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    running = false;
    $<HTMLButtonElement>('#run').disabled = false;
  }
}

$('#results').addEventListener('click', (ev) => {
  const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-retry]');
  if (!btn) return;
  const i = Number(btn.dataset.retry);
  btn.disabled = true;
  btn.textContent = 'Retrying…';
  http.resetBreaker();
  void checkOne(results[i].raw, i, generation);
});

function renderSummary() {
  const counts: Record<Status, number> = { verified: 0, mismatch: 0, not_found: 0, unverifiable: 0 };
  for (const r of results) if (r) counts[r.status]++;
  const el = $('#summary');
  el.hidden = false;
  el.innerHTML = (Object.keys(STATUS) as Status[])
    .map((s) => `<div class="count ${STATUS[s].cls}"><b>${counts[s]}</b><span>${STATUS[s].label}</span></div>`)
    .join('');
}

function renderResult(r: VerifyResult, i: number): string {
  const st = STATUS[r.status];
  const checks = r.checks
    .map((c) => `<li class="fc ${c.result}" title="${esc(c.detail)}"><span aria-hidden="true">${FIELD_ICON[c.result]}</span> ${c.field}<span class="detail">${esc(c.detail)}</span></li>`)
    .join('');
  const closest = !r.match && r.status === 'not_found' && r.checks.some((c) => c.field === 'title') ? r.considered[0] : undefined;
  const link = r.match
    ? `<a href="${esc(r.match.url)}" target="_blank" rel="noopener">Open matched record ↗</a>`
    : closest
      ? `<span class="muted">Closest record compared above:</span> <a href="${esc(closest.url)}" target="_blank" rel="noopener">${esc(closest.title)} ↗</a>`
      : '';
  const errs = r.sourceErrors.length
    ? `<div class="muted small">Unreachable: ${esc(r.sourceErrors.join('; '))} <button class="retry" data-retry="${i}">Retry</button></div>`
    : '';
  const cached = fromCache[i] ? '<span class="tag" title="Answered from this browser’s 7-day cache">cached</span>' : '';
  return `<li class="ref ${st.cls}" id="ref-${i}">
    <div class="raw">${esc(r.raw)}</div>
    <div class="verdict"><span class="badge ${st.cls}" title="${esc(st.hint)}">${st.label}</span> <span>${esc(r.summary)}</span>${cached}</div>
    ${checks ? `<ul class="fields">${checks}</ul>` : ''}
    <div class="links">${link}</div>${errs}
  </li>`;
}

// ---------- export ----------
function download(name: string, body: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

$('#csv').addEventListener('click', () => {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [['n', 'status', 'summary', 'reference', 'matched_url', 'checks'].join(',')];
  results.forEach((r, i) =>
    lines.push([i + 1, r.status, q(r.summary), q(r.raw), q(r.match?.url ?? ''), q(r.checks.map((c) => `${c.field}:${c.result}`).join(' '))].join(',')),
  );
  download('refsentry-report.csv', lines.join('\n'), 'text/csv');
});
$('#json').addEventListener('click', () => download('refsentry-report.json', JSON.stringify(results, null, 2), 'application/json'));
