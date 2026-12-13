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
