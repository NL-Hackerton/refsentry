# Benchmark

All numbers on this page are produced by the scripts in `bench/` with the same engine the web app uses. Per-reference outputs are in `bench/results/*.json`.

## Data

- **Badalova & Mayr (2026)**, *Manual Reference Verification Dataset for Hallucinated and Suspicious Citation Detection Tools*, Zenodo, [doi:10.5281/zenodo.24762550](https://doi.org/10.5281/zenodo.24762550), CC BY 4.0. 104 references from three documents, each manually labelled `verified` (68) or `problematic` (36), together with the binary outputs of six tools: CheckIfExist, HalluCiteChecker, Hallucinator, Hallucinated Reference Finder (HalRef), RefChecker and bibCheck. The paper describing it is [arXiv:2607.22693](https://arxiv.org/abs/2607.22693). File: `bench/data/badalova_mayr_2026.csv` (SHA-256 `27e9e9da5a729fb78484f8848dab8dc4a2b20d8ec0a953a44067e5ab57285da8`).
- **GPTZero NeurIPS 2025 table** (`bench/data/gptzero_neurips2025.json`): fabricated references that GPTZero verified by hand in accepted NeurIPS 2025 papers ([source](https://gptzero.me/news/neurips)). The 13 rows from the paper that is also document P3 above were removed, leaving 87 references never seen during development. Every item is problematic, so this set measures recall only.
- **Unseen correct references** (`bench/data/unseen-real.json`): the complete reference lists of two published papers never used during development — Badalova & Mayr (2026, [arXiv:2607.22693v3](https://arxiv.org/abs/2607.22693v3)) and Tian et al. (EMNLP 2023, [ACL Anthology 2023.emnlp-main.330](https://aclanthology.org/2023.emnlp-main.330)) — extracted from their PDFs with `bench/pdfsplit.mjs`, the same code path as the app's PDF upload. The references are presumed correct; every one RefSentry flags is checked by hand (`bench/data/unseen-real-adjudication.json`). This set measures false alarms only, including errors from PDF extraction.
- **Unseen correct references, set 2** (`bench/data/unseen-real-2.json`): the complete reference lists of three arXiv preprints from December 2026 — [2612.12966](https://arxiv.org/abs/2612.12966v1) (co-authorship, cs.DL), [2612.17303](https://arxiv.org/abs/2612.17303v1) (knowledge tracing, cs.LG) and [2612.17321](https://arxiv.org/abs/2612.17321v1) (survival analysis, statistics) — chosen from the newest listings after the set 1 fixes and handled the same way.
- **Controlled corruptions** (`bench/synth.ts`): randomly sampled Crossref records, each cited correctly (control) and with five seeded corruptions. The sampled records are frozen in `bench/data/synthetic-source-records.json`.

## Protocol

1. Rules were developed on documents **P1–P2** (39 references) only.
2. The engine was frozen (tag [`v0.1-frozen`](https://github.com/NL-Hackerton/refsentry/tree/v0.1-frozen)) and run **once** on document **P3** (65 references, a NeurIPS 2025 paper). This held-out run is the fair comparison with the six tools and is reported first. Its per-reference output is `bench/results/heldout-v0.1.json`; to reproduce: `git checkout v0.1-frozen && bun bench/run.ts --split test` (registries change over time, so a few answers may differ).
3. The P3 errors were then analysed and the engine improved. Numbers on P3 after that point are **not held-out** and are labelled as such.
4. The GPTZero set is run once with the final engine, as an unseen check of recall. Its result file is `bench/results/gptzero-current.json`; if that file is absent, the run has not been made yet and no result is claimed.
5. The two unseen papers were run once (`bench/results/unseen-real-firstrun.json`, extraction in `bench/data/unseen-real-firstrun-extraction.json`). That run is the unseen result. Its flags were adjudicated, the causes fixed, and the papers run again; the second run is labelled as not unseen.
6. Set 2 was extracted and committed before its first run (`bench/results/unseen-real-2-firstrun.json`, extraction in `bench/data/unseen-real-2-firstrun-extraction.json`); the same rules as for set 1 apply.

A reference counts as **flagged** when RefSentry returns *Metadata mismatch* or *Not found*. *Can't check automatically* is reported separately, and every table also gives the result when it is counted as a flag. Intervals are Wilson 95% score intervals.

Sources used by the benchmark runs: Crossref, DataCite, Hugging Face, GitHub, and OpenAlex autocomplete and record lookups. OpenAlex full-text search, which the web app tries as a last resort, draws on a per-IP daily budget, so it is switched off in the benchmark (`--openalex-search` turns it on) to keep results independent of how much budget is left. The frozen v0.1 run predates this switch and used full-text search instead of autocomplete.

### Threats to validity

- **One held-out document.** P3 has 65 references (28 problematic). The dataset authors chose their three documents as a convenience sample that includes known hallucinations; their README says it "should not be treated as representative". Differences within overlapping intervals are not evidence of superiority.
- **The other tools were not re-run.** Their outputs come from the dataset (evaluated June–July 2026, bibCheck in November 2026) and are binary flags; RefSentry was run live in December 2026 against registries that have changed since. A tool's "flagged" may also be defined slightly differently from RefSentry's.
- **Author familiarity.** After the held-out run, P3's errors were read and fixed; every later number on P3 is optimistic.
- **Synthetic data is circular.** Corruptions are built from Crossref records that RefSentry searches, so detection there is an upper bound.
- **Live services.** Answers depend on Crossref, DataCite and OpenAlex at run time. The HTTP responses used for the published runs are committed in `bench/cache/http-cache.json` (as of 2026-12-14), so re-running the scripts replays them exactly; delete the file to query the live services again.

## Results

<!-- results:start -->
### Held-out test (frozen v0.1)

Document P3 (a NeurIPS 2025 paper). Rules were tuned on P1–P2 only, frozen at tag v0.1-frozen, then run once on P3. This is the fair comparison. (65 references, 28 problematic)

| Tool | Caught | Missed | False alarms | Correctly passed | Recall (95% CI) | False-positive rate (95% CI) |
|---|---|---|---|---|---|---|
| **RefSentry** | 25 | 3 | 13 | 24 | 89% (73%–96%) | 35% (22%–51%) |
| CheckIfExist | 25 | 3 | 17 | 20 | 89% (73%–96%) | 46% (31%–62%) |
| HalluCiteChecker | 18 | 10 | 0 | 37 | 64% (46%–79%) | 0% (0%–9%) |
| Hallucinator | 26 | 2 | 17 | 20 | 93% (77%–98%) | 46% (31%–62%) |
| HalRef | 21 | 7 | 24 | 13 | 75% (57%–87%) | 65% (49%–78%) |
| RefChecker | 27 | 1 | 24 | 13 | 96% (82%–99%) | 65% (49%–78%) |
| bibCheck | 10 | 18 | 7 | 30 | 36% (21%–54%) | 19% (9%–34%) |

Counting "Can't check automatically" as a flag too: recall 89%, false-positive rate 38%.

### P3 with current engine

Same P3 references after error analysis of the held-out run. Not held-out any more: treat as an optimistic estimate. (65 references, 28 problematic)

| Tool | Caught | Missed | False alarms | Correctly passed | Recall (95% CI) | False-positive rate (95% CI) |
|---|---|---|---|---|---|---|
| **RefSentry** | 28 | 0 | 1 | 36 | 100% (88%–100%) | 3% (0%–14%) |
| CheckIfExist | 25 | 3 | 17 | 20 | 89% (73%–96%) | 46% (31%–62%) |
| HalluCiteChecker | 18 | 10 | 0 | 37 | 64% (46%–79%) | 0% (0%–9%) |
| Hallucinator | 26 | 2 | 17 | 20 | 93% (77%–98%) | 46% (31%–62%) |
| HalRef | 21 | 7 | 24 | 13 | 75% (57%–87%) | 65% (49%–78%) |
| RefChecker | 27 | 1 | 24 | 13 | 96% (82%–99%) | 65% (49%–78%) |
| bibCheck | 10 | 18 | 7 | 30 | 36% (21%–54%) | 19% (9%–34%) |

Counting "Can't check automatically" as a flag too: recall 100%, false-positive rate 11%.

### Development set (P1–P2)

Documents P1 and P2, used to develop the rules. Optimistic by construction. (39 references, 8 problematic)

| Tool | Caught | Missed | False alarms | Correctly passed | Recall (95% CI) | False-positive rate (95% CI) |
|---|---|---|---|---|---|---|
| **RefSentry** | 6 | 2 | 1 | 30 | 75% (41%–93%) | 3% (1%–16%) |
| CheckIfExist | 6 | 2 | 17 | 14 | 75% (41%–93%) | 55% (38%–71%) |
| HalluCiteChecker | 0 | 8 | 20 | 11 | 0% (0%–32%) | 65% (47%–79%) |
| Hallucinator | 4 | 4 | 10 | 21 | 50% (22%–78%) | 32% (19%–50%) |
| HalRef | 6 | 2 | 26 | 5 | 75% (41%–93%) | 84% (67%–93%) |
| RefChecker | 7 | 1 | 10 | 21 | 88% (53%–98%) | 32% (19%–50%) |
| bibCheck | 5 | 3 | 10 | 21 | 63% (31%–86%) | 32% (19%–50%) |

Counting "Can't check automatically" as a flag too: recall 75%, false-positive rate 19%.

### Controlled corruptions

95 randomly sampled Crossref records, each cited correctly (control) and with five seeded corruptions. Because the records come from an index RefSentry searches, this is an upper bound on detection, not an independent test. Its first run exposed two bugs (venue text mistaken for a title; a replaced first author tolerated as a typo) that were fixed before the numbers shown, so treat it as a diagnostic.

| Variant | n | Flagged | Rate (95% CI) |
|---|---|---|---|
| original (control) | 95 | 1 | 1% (0%–6%) |
| two title words replaced | 95 | 90 | 95% (88%–98%) |
| first author replaced | 95 | 91 | 96% (90%–98%) |
| year shifted by 2–3 | 95 | 70 | 74% (64%–81%) |
| another work's DOI attached | 95 | 95 | 100% (96%–100%) |
| fully fabricated | 95 | 94 | 99% (94%–100%) |

### Unseen fabricated references (GPTZero NeurIPS 2025 table)

87 fabricated references that GPTZero verified by hand in accepted NeurIPS 2025 papers, excluding the one paper shared with the dataset above. Never used for development; the result has not changed across engine versions since its first run.

| Flagged | Not found | Metadata mismatch | Can't check automatically | Verified (missed) | Recall (95% CI) |
|---|---|---|---|---|---|
| 85/87 | 60 | 25 | 2 | 0 | 98% (92%–99%) |

### Unseen correct references (published papers)

Complete reference lists of published papers that were never used in development, extracted from their PDFs with the app's own PDF code. Every flag was checked by hand; none of the flagged references was actually wrong. Set 1. First run: 6 of 52 references flagged, all false alarms; 3 came from PDF extraction (merged or split references), 3 from verification (a compound surname, a title ending in "?", a title that changed between preprint and publication). After fixing the first five, the same papers extract to 56 references and 2 are flagged. Set 2. First run: 31 of 209 extracted references flagged, all false alarms. 13 came from PDF extraction (appendix text read as references, merged references), 3 from accents that the PDF text layer detaches from their letters, and 15 from verification (5 edition or version years, 2 years inside titles, 2 repository records, 2 title boundaries, 2 wrong records, 2 works not found). After fixing the extraction, the accents, years inside titles and repository records, the same papers extract to 207 references and 12 are flagged.

| Run | References | Flagged (all false alarms) | False-alarm rate (95% CI) | Can't check automatically |
|---|---|---|---|---|
| Set 1: two published papers (Badalova & Mayr 2026; Tian et al., EMNLP 2023) — first run (unseen) | 52 | 6 | 12% (5%–23%) | 4 |
| Set 1: two published papers (Badalova & Mayr 2026; Tian et al., EMNLP 2023) — after the fixes it motivated (not unseen) | 56 | 2 | 4% (1%–12%) | 4 |
| Set 2: three arXiv preprints from December 2026 (digital libraries, machine learning, statistics) — first run (unseen) | 209 | 31 | 15% (11%–20%) | 1 |
| Set 2: three arXiv preprints from December 2026 (digital libraries, machine learning, statistics) — after the fixes it motivated (not unseen) | 207 | 12 | 6% (3%–10%) | 1 |

### Ablation (all 104 references)

Each variant switches off one component. The rows below the reference point run without the OpenAlex fallback, like the reference point itself. P1–P2 were used for development and P3 for error analysis, so these are comparisons between variants, not unbiased estimates.

| Variant | Change | Caught | False alarms | Recall | False-positive rate (95% CI) |
|---|---|---|---|---|---|
| Full engine (with OpenAlex fallback) | P1–P3 combined, current engine | 34/36 | 2/68 | 94% | 3% (1%–10%) |
| Crossref + DataCite only (no OpenAlex fallback) | reference point for the rows below | 35/36 | 9/68 | 97% | 13% (7%–23%) |
| query Crossref with the extracted title only | instead of the whole citation string | 35/36 | 9/68 | 97% | 13% (7%–23%) |
| parse-first: extracted title only, compared with record title | instead of reverse verification against the whole citation | 35/36 | 10/68 | 97% | 15% (8%–25%) |
| no model/code/web-resource handling | Hugging Face, GitHub and "can't check" rules switched off | 35/36 | 19/68 | 97% | 28% (19%–40%) |
<!-- results:end -->

## Failure analysis of the held-out run (v0.1)

The frozen engine wrongly flagged 13 of 37 correct P3 references and missed 3 of 28 problematic ones. Causes, in order of frequency:

| Cause | Count | Example | Change made afterwards |
|---|---|---|---|
| Title not isolated in "Authors. Title. arXiv preprint …" style, so the record title failed the reverse check | 4 | "The curious case of neural text degeneration. arXiv preprint arXiv:1904.09751" | Split on sentence boundaries before venue cues such as "arXiv", "In", "Proceedings" |
| Author names damaged by encoding ("Gy”rgy", "Szepesv ri") or written with a hyphenated given name | 2 | Abbasi Yadkori et al., 2024 | Tolerate truncated surnames; one missing surname in a list of four or more is a warning, not a mismatch |
| Work not found in Crossref/OpenAlex (ICML, NeurIPS 2011, 1968 journal) | 4 | "Experts don't cheat", ICML 2024 | Pre-1990 works and technical reports are reported as *Can't check automatically*; the rest remain open |
| Cited title differs slightly from the record (word dropped, "knowledgebase" vs "Knowledge-Base") | 2 | TriviaQA, ACL 2017 | Allow one missing word in titles of eight or more content words; compare hyphenated and joined forms |
| Preprint year earlier than the cited version | 1 | Diverse Beam Search (arXiv 2016, cited 2018) | A later year than an arXiv record is a warning only |
| Missed: real paper with a wrong co-author first name | 1 | "Weizhu Liu" for Xiaodong Liu (DeBERTa) | Compare written first names and initials with the record |
| Missed: real paper with fabricated co-authors after the first few | 2 | OPT, LLaMA | With "et al.", require every written-out author to be in the record |

<p>Table 1. Errors of the frozen engine on P3 and the resulting changes</p>

Remaining known weaknesses: papers indexed by neither Crossref nor OpenAlex (some workshop and older conference papers) are reported as *Not found*; a sibling paper with a similar title by the same authors can be reported as *Metadata mismatch*; author mistakes hidden behind "et al." cannot be seen.

## Failure analysis of the unseen correct references

### Set 1 (two published papers)

All 6 references flagged in the first run were correct references, so all 6 are false alarms:

| Cause | Count | Example | Change made afterwards |
|---|---|---|---|
| PDF extraction merged two references | 2 | a URL broken by a space ("acl statement/"); a next reference starting with a three-word name ("Seo Yeon Park and") | A line ending in "/" can end a reference; "First Middle Last and" opens one; initials without a period ("Paul F Christiano") are recognised |
| PDF extraction split a publisher line off a reference | 1 | "Curran Associates, Inc." | Short un-numbered fragments without a year are appended to the previous reference |
| Compound surname cited with one part | 1 | "Chawla, D. S." for the record's "Singh Chawla" | One significant part of a compound surname is enough |
| Title ending in "?" not separated from the venue | 1 | "…parameters of a language model? In Proceedings…" | A title can end at "?" before "In", "Proceedings", "arXiv" |
| Citation uses the preprint title, record has the published title | 1 | Zhou et al., "Navigating the grey area" (EMNLP 2023) | Not fixed; still flagged in the second run |

<p>Table 2. False alarms on unseen set 1 and the resulting changes</p>

The fixed extraction also separated three other references that the first run had merged into their neighbours without raising a flag, which is why the same papers now yield 56 references instead of 52. In the second run the remaining false alarms are the preprint-title case and one of those three, an unpublished manuscript ("Ms., UIUC") that no registry indexes.

### Set 2 (three December 2026 arXiv preprints)

The three preprints were taken from the newest arXiv listings in cs.DL and cs.LG after the set 1 fixes were finished, frozen in the repository (`bench/data/unseen-real-2-firstrun-extraction.json`) and run once. All 31 flags were false alarms; per-reference causes are in `bench/data/unseen-real-2-adjudication.json`.

| Cause | Count | Example | Change made afterwards |
|---|---|---|---|
| Appendix text after the reference list read as references or appended to the last one | 10 | "A Analysis plan and changes", "C Power-tuning" | A lettered section heading after a finished reference ends the list |
| References merged because the next one starts with a detached accent | 3 | "B ¨ ohm, S.", "G´ elard, M." | Accents emitted as separate characters are reattached to their letter ("Böhm") before splitting |
| Author names with a detached accent | 3 | "Gl¨ anzel", "Ganc ¸arski", "Aky ¨ urek" | Same accent repair (the last one is still not found by the searches) |
| Edition, reprint or dataset-version year | 5 | 1984 book matched to its 2017 reprint; PhysioNet dataset version 3.1 | Not fixed |
| Year inside the title read as the publication year | 2 | "Research coauthorship 1900–2020" | Years that occur in the record's own title are ignored |
| Record is a repository copy | 2 | HAL deposit of a JMLR paper | Repository and institutional venues (HAL, eScholarship, Zenodo, CRAN …) are not compared with the cited venue |
| Title boundary | 2 | "What is research collaboration? Research Policy"; record title prefixed "Abstract LB174:" | Not fixed |
| Wrong record of the same title | 2 | an R package record for a JMLR paper | Not fixed |
| Work not found | 2 | a 2024 arXiv preprint; a KDD Cup data set | Not fixed |

<p>Table 3. False alarms on unseen set 2 and the resulting changes</p>

After these changes the same preprints extract to 207 references (the appendix fragments are gone) and 12 are flagged: 10 from causes marked "Not fixed" (one of the two wrong records now passes), the accent-repaired "Akyürek" reference that the searches still do not find, and a title whose hyphenation differs from the record ("postprediction" vs "post-prediction").
