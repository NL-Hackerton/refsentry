# RefSentry

**Catch fabricated references before your reviewers do.** RefSentry checks every entry of a bibliography against Crossref, DataCite, OpenAlex, Hugging Face and GitHub — in your browser, with no account and no install — and shows, field by field, why each reference passes or fails.

- **Live demo:** https://nl-hackerton.github.io/refsentry/
- **Demo video (1:54):** https://youtu.be/PNkfnI_U3Jw
- **Benchmark:** [BENCHMARK.md](BENCHMARK.md) · in-app "Benchmark" tab

## The problem

Large language models write plausible references that do not exist, or attach real DOIs and real authors to the wrong paper. These citations now reach the published record:

- GPTZero confirmed 100 fabricated citations in 53 papers accepted at NeurIPS 2025, each paper having passed three or more reviewers ([GPTZero, 2026-01-21](https://gptzero.me/news/neurips)).
- An audit of 2.5 million biomedical papers found the share of papers citing a fabricated reference rising from 1 in 2,828 (2023) to 1 in 277 (first seven weeks of 2026) ([Topaz et al., *The Lancet* 2026](https://doi.org/10.1016/S0140-6736(26)00603-3); [CIDRAP summary](https://www.cidrap.umn.edu/anti-science/review-uncovers-rising-rate-fake-references-published-biomedical-papers)).
- ACL 2026 found citations to non-existent literature in more than 100 accepted papers and desk-rejected them ([ACL statement](https://2026.aclweb.org/acl_statement/)); arXiv announced that researchers who use hallucinated references face a ban ([Nature, 2026](https://www.nature.com/articles/d41586-026-01595-5)).

A 2026 comparison of six checkers on manually verified data found that the tools catching the most problems also flagged about half of the *correct* references, and listed inaccurate PDF extraction, API restrictions and the need to configure components such as GROBID or LLM-based extractors as common practical limitations ([Badalova & Mayr 2026](https://arxiv.org/abs/2607.22693)). A checker that cries wolf on every second real reference is not used.

**Who it is for:** a student before submitting a thesis chapter, a researcher before submitting a paper, a reviewer or area chair checking a suspicious bibliography, and librarians or instructors who are asked "is this source real?".

## What it does

1. Paste references (any style, numbered or not), upload a `.bib` file, or upload a PDF — the reference section is found and split in the browser.
2. Each reference gets one of four verdicts with evidence:

| Verdict | Meaning |
|---|---|
| **Verified** | A registry record matches title, authors and year (and pages/volume when given). |
| **Metadata mismatch** | The work exists, but the citation contradicts it: wrong co-authors, swapped first names, wrong year, pages, volume, journal, or a DOI that belongs to another paper. |
| **Not found** | No registry knows the work, or it uses a placeholder identifier such as `arXiv:2305.XXXX`. |
| **Can't check automatically** | Web pages, standards, technical reports, theses and pre-1990 works that registries index poorly. Shown so they can be checked by hand instead of being called fake. |

<p>Table 1. Verdicts</p>

3. Every verdict links to the matched (or closest) record. Results can be exported as CSV or JSON.

## How it compares

Inputs and sources of the six checkers are taken from Table 2 of Badalova & Mayr (2026); the last column is the held-out paper P3 of their dataset (28 problematic, 37 correct references), with RefSentry frozen before the run.

| Tool | Input | Sources | P3: problems caught · correct refs flagged |
|---|---|---|---|
| CheckIfExist | PDF/DOCX, single reference, BibTeX, text | Crossref, Semantic Scholar, OpenAlex | 25/28 · 17/37 |
| HalluCiteChecker | PDF | Local ACL Anthology, arXiv and DBLP databases | 18/28 · 0/37 |
| Hallucinator | PDF | Crossref, Semantic Scholar, OpenAlex, arXiv, DBLP, PubMed, Europe PMC, ACL Anthology, DOI resolver and others | 26/28 · 17/37 |
| Hallucinated Reference Finder | ACL-style PDF or bib file | Semantic Scholar, Crossref, DBLP, OpenAlex | 21/28 · 24/37 |
| RefChecker | arXiv IDs, PDF, LaTeX, BibTeX, text | Semantic Scholar, OpenAlex, Crossref, DBLP, ACL Anthology; LLM-assisted web search | 27/28 · 24/37 |
| bibCheck | Reference strings (JSON API), PDF | Crossref, DataCite, Problematic Paper Screener | 10/28 · 7/37 |
| **RefSentry** | Text in any style, BibTeX, PDF — in the browser or on the command line | Crossref, DataCite, OpenAlex, **Hugging Face, GitHub** | 25/28 · 13/37 |

<p>Table 2. Existing checkers and RefSentry</p>

What is different: models, datasets and code are checked where they live (none of the six lists Hugging Face or GitHub as a source); web pages, standards, reports and old works get their own "can't check automatically" verdict instead of being called fake; each verdict shows the field-by-field evidence; and nothing needs installing — the manuscript stays in the browser.

## How it works

```mermaid
flowchart LR
  A[Reference text<br/>paste · BibTeX · PDF] --> B[Identifier lookup<br/>DOI · arXiv · Hugging Face · GitHub]
  A --> C[Whole-string search<br/>Crossref · OpenAlex]
  B --> D[Reverse verification<br/>is the record inside the citation?]
  C --> D
  D --> E[Verdict + per-field evidence]
```

- **Whole-string search, reverse verification.** RefSentry sends the whole citation string to Crossref's bibliographic search (OpenAlex as a fallback) and then asks the reverse question for each candidate record: do *its* title, author surnames, year, volume and page range appear in the citation? A title must also match in the other direction, so a real title padded with invented words does not pass. This avoids depending on a citation parser for the final decision; the [ablation](BENCHMARK.md) shows that on this dataset the choice between whole-string and title-only comparison changes little (false-positive rate 13% vs 15%), while checking non-scholarly sources at their origin halves the false alarms (28% → 13%) and the OpenAlex fallback cuts them further (13% → 3%). These references were used during development, so the ablation compares components rather than measuring accuracy.
- **No per-visitor quota surprises.** The OpenAlex fallback uses its autocomplete and record-by-ID endpoints, which do not count against OpenAlex's small anonymous daily budget; full-text search is only a last resort.
- **Identifiers are cross-examined.** DOIs and arXiv IDs are resolved directly (Crossref, then DataCite). A resolvable DOI whose record has a different title is reported as pointing to a different work; an unregistered DOI is reported as such.
- **Authors are checked as people, not strings.** When a citation writes out first names or initials, they are compared with the record ("Weizhu Liu" cited for "Xiaodong Liu" is a mismatch). With "et al.", only the names actually written out are expected; one part of a compound surname ("Chawla" for "Singh Chawla") is enough.
- **Non-scholarly sources are checked where they live.** Hugging Face models and datasets and GitHub repositories are looked up through their own APIs; other web pages are marked for manual checking rather than flagged.
- **Polite and resilient.** Per-host request queues, exponential back-off on 429/5xx, a circuit breaker that pauses a source whose quota is exhausted, a 7-day local cache with a per-result "cached" tag, and a "could not reach source" state with a Retry button that is never reported as "not found".

The engine (`src/core/`) is plain TypeScript with no DOM dependency; the web app and the benchmark run exactly the same code.

## Results

Full tables, intervals and failure analysis: [BENCHMARK.md](BENCHMARK.md).

| Test | What it measures | Result |
|---|---|---|
| Held-out paper (NeurIPS 2025, 65 refs), rules frozen before the run ([`v0.1-frozen`](https://github.com/NL-Hackerton/refsentry/tree/v0.1-frozen)) | Fair comparison with six published checkers on the same manually verified data | Caught 25/28 problematic (89%), wrongly flagged 13/37 correct (35%). Checkers with equal or higher recall flagged 17–24 correct ones. Intervals overlap: not a proven difference on one paper |
| 87 fabricated references from GPTZero's NeurIPS 2025 table, never seen during development | Recall on unseen hallucinations | 85/87 flagged (98%); the other 2 marked "Can't check automatically"; none passed as verified |
| Complete reference lists of five papers never seen during development (two published papers; three December 2026 arXiv preprints), extracted from their PDFs | False alarms on unseen correct references | First runs: 6/52 (12%) and 31/209 (15%) wrongly flagged; about half came from PDF extraction (appendix text, merged references, detached accents). After the fixes they motivated: 2/56 (4%) and 12/207 (6%), no longer unseen |
| Same 104 references, current engine (not held-out) | Optimistic estimate after error analysis | 34/36 caught, 2/68 false alarms (3%) |
| 95 random Crossref records × 5 controlled corruptions | Detection per corruption type (upper bound) | 1% of correct citations flagged; 95–100% of title, first-author, DOI and fabrication corruptions flagged; 74% of 2–3 year shifts |

<p>Table 3. Evaluation summary</p>

## Privacy

Everything runs client-side on a static page. Only individual reference strings are sent to public scholarly APIs (Crossref, DataCite, OpenAlex, Hugging Face, GitHub); uploaded PDFs and pasted manuscripts are never uploaded anywhere. Answers are cached in the browser's local storage for seven days.

## Command line and CI

The same engine runs from the command line, for a pre-submission check or in continuous integration:

```bash
bun cli/refsentry.ts paper/references.bib     # also .txt (any style), .pdf, or - for stdin
bun cli/refsentry.ts paper.pdf --json > refs.json
```

It exits with 1 when any reference is "Metadata mismatch" or "Not found" (`--strict` also counts "Can't check automatically"), 0 otherwise, and 2 on a usage error. Answers are cached for seven days in `~/.cache/refsentry/`. In a GitHub workflow of a LaTeX repository:

```yaml
- uses: oven-sh/setup-bun@v2
- run: git clone --depth 1 https://github.com/NL-Hackerton/refsentry /tmp/refsentry && (cd /tmp/refsentry && bun install)
- run: bun /tmp/refsentry/cli/refsentry.ts references.bib
```

This repository's own [CI](.github/workflows/ci.yml) runs the unit tests and the command line on [`examples/references.bib`](examples/references.bib) (two real entries and one with a placeholder arXiv ID, which must be reported).

## Run it locally

```bash
npm install
npm run dev          # web app at http://localhost:5173
npm test             # unit tests (offline, bun)
npm run check -- refs.bib   # command-line check (bun)
npm run bench        # benchmark on the Badalova & Mayr dataset (needs network)
npm run build        # static build in dist/
```

Requires Node 20+ and [Bun](https://bun.sh) for tests and benchmarks.

## Limitations

- Coverage is bounded by the registries: unindexed workshop papers, very new papers and many non-English venues can be reported as "Not found". The verdict is a prompt to look, not proof of misconduct.
- OpenAlex full-text search has a small anonymous daily budget per IP address. RefSentry uses it only as a last resort after the free autocomplete lookup; when it is exhausted, the verdict rests on Crossref, DataCite and OpenAlex autocomplete. GitHub's anonymous API allows 60 lookups per hour per IP.
- RefSentry checks that a reference exists and is described correctly. It does not check whether the cited work supports the sentence that cites it.
- The benchmark is small (104 manually verified references); see [BENCHMARK.md](BENCHMARK.md) for confidence intervals and failure analysis.

## Roadmap

- Browser extension that checks the reference list of the page you are reading (OpenReview, arXiv HTML, journal sites).
- Publish the command line to npm (`npx refsentry paper.bib`) and a GitHub Action that annotates pull requests to LaTeX repositories.
- Batch mode for program committees: one CSV report per submission.
- Claim support: compare the citing sentence with the cited abstract, once a labelled evaluation set exists.

## Acknowledgements and third-party resources

| Resource | Use | License / terms |
|---|---|---|
| [Crossref REST API](https://api.crossref.org) | DOI lookup, bibliographic search | Metadata CC0 |
| [DataCite REST API](https://support.datacite.org/docs/api) | DOI lookup (Zenodo, arXiv DOIs) | Metadata CC0 |
| [OpenAlex API](https://openalex.org) | Fallback search | Data CC0 |
| [Hugging Face Hub API](https://huggingface.co/docs/hub/api), [GitHub REST API](https://docs.github.com/rest) | Model, dataset and repository lookup | Service terms |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | In-browser PDF text extraction | Apache-2.0 |
| [Vite](https://vite.dev), [TypeScript](https://www.typescriptlang.org) | Build | MIT, Apache-2.0 |
| Badalova & Mayr (2026), *Manual Reference Verification Dataset*, [doi:10.5281/zenodo.24762550](https://doi.org/10.5281/zenodo.24762550) | Benchmark data and the outputs of six existing tools | CC BY 4.0 |
| GPTZero, [NeurIPS 2025 hallucination table](https://gptzero.me/news/neurips) | Additional unseen fabricated references for evaluation | Quoted for evaluation with attribution |
| Reference lists of five papers: Badalova & Mayr (arXiv:2607.22693), Tian et al. (EMNLP 2023), arXiv 2612.12966, 2612.17303, 2612.17321 | Unseen correct references for evaluation (`bench/data/unseen-real*.json`) | Quoted for evaluation with attribution |

<p>Table 4. Third-party resources</p>

Existing checkers (RefChecker, Hallucinator, Hallucinated Reference Finder, CheckIfExist, HalluCiteChecker, bibCheck) were studied as references for verdict categories; no code was copied.

**AI assistance disclosure.** Code and documentation were written with the help of an AI coding assistant (Anthropic Claude) under the author's direction; all benchmark numbers come from the scripts in `bench/` and can be reproduced. RefSentry itself does not use a generative model to make decisions: every verdict is traceable to registry records.

## License

MIT — see [LICENSE](LICENSE).
