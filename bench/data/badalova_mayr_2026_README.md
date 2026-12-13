# Manual Reference Verification Dataset for Hallucinated and Suspicious Citation Detection Tools

**Update note:** Added bibCheck results for all 104 references, obtained through the hosted API in November 2026. The dataset now includes six tools. The `bibcheck` column contains standardized binary outcomes using the mapping described below. Existing reference strings, manual labels, and outputs of the original five tools remain unchanged relative to version 1.2.0.

**Previous correction (version 1.2.0):** Manual labels for P2_R7, P3_R12, and P3_R18 were corrected from `verified` to `problematic` following a review of their author information. P2 contains 10 verified and 5 problematic references; P3 contains 37 verified and 28 problematic references. Dataset totals remain 68 verified and 36 problematic references.

## Overview

This dataset accompanies the manuscript **“Detecting Hallucinated and Suspicious Citations: What Current Tools Can and Cannot Do”** by Fidan Badalova and Philipp Mayr.

It contains a reference-level manual verification of **104 references from three scholarly documents** and the standardized binary outputs of six tools for detecting hallucinated or bibliographically problematic citations:

- CheckIfExist
- HalluCiteChecker
- Hallucinator
- Hallucinated Reference Finder (HalRef)
- RefChecker
- bibCheck

The dataset was created to compare how the tools identify problematic references and how often they incorrectly flag verified references. It is **not intended to estimate the prevalence** of hallucinated citations in the scientific literature.

## Files

- `manual_reference_verification_dataset.csv`  -  reference-level manual labels and tool outputs
- `README.md`  -  dataset documentation

## Source documents

### P1 RenoBench: A Citation Parsing Benchmark

- **Venue:** Workshop on Citation Extraction and Parsing (CiteX)
- **Year:** 2026
- **Total references:** 24
- **Verified references:** 21
- **Problematic references:** 3

### P2 SoFAIR Dataset: A Multidisciplinary Dataset of Research Papers Annotated with Software Mentions

- **Venue:** Scientific Data
- **Year:** 2026
- **Total references:** 15
- **Verified references:** 10
- **Problematic references:** 5

### P3 Efficient Semantic Uncertainty Quantification in Language Models via Diversity-Steered Sampling

- **Venue:** arXiv
- **Year:** 2025
- **Total references:** 65
- **Verified references:** 37
- **Problematic references:** 28

### Dataset totals

- **Total references:** 104
- **Verified references:** 68
- **Problematic references:** 36

The documents form a convenience sample:

- **P1** was selected after a nonexistent publication attributed to P.M. was identified in its reference list.
- **P2** was encountered during the investigation of problematic citations.
- **P3** was selected from a NeurIPS 2025 paper highlighted in GPTZero’s investigation of hallucinated references. The complete reference list was subsequently checked independently.

The sample was intentionally used to include different types of bibliographic problems and should not be treated as representative of scholarly publications in general.

## Manual verification

F.B. manually checked all 104 references. The verification considered the cited title, authors, publication venue, year, DOI or other available identifiers, and records available through scholarly databases, publisher pages, and conference or repository pages.

A reference was labeled:

- `verified` when the publication existed and its core bibliographic metadata could be confirmed;
- `problematic` when the cited publication could not be verified or when one or more core elements such as title, authors, venue, year, or DOI were inconsistent with the verified publication record.

A reference was not classified as problematic solely because it was absent from one database.

## Tool evaluation

The original five tools were evaluated between **June and July 2026** using the interfaces available to the authors at the time of testing. Public web interfaces were used with their available default settings where applicable. These historical outputs have not been replaced by new runs in this update. bibCheck was evaluated separately on **November 2026**. 

### Standardized tool outputs

For the original five tools, the existing binary outcomes are retained:

- `flagged` — the tool marked the reference as suspicious, mismatched, unresolved, not found, or otherwise requiring verification;
- `not_flagged` — the tool accepted the reference or did not report a bibliographic problem.

### bibCheck-specific mapping

bibCheck results were mapped to `flagged` when the status was `to_be_verified` or mismatch information was returned, regardless of status. All other results were mapped to `not_flagged`, including `not_found` without mismatches, because failure to retrieve a reference does not establish that it is problematic. These binary outcomes indicate review signals, not confirmed errors or correctness; manual labels remain the independent reference standard.

The CSV contains standardized binary outcomes only; raw tool-response fields are not included.

## Dataset columns

- `document_id` - source document identifier: `P1`, `P2`, or `P3`
- `document_title` - title of the source document
- `document_url` - URL of the source document
- `document_venue` - journal, conference, repository, or other venue
- `document_year` - publication or posting year
- `reference_number` - position of the reference in the source document
- `reference` - full bibliographic reference as cited in the source document
- `manual_label` - manual reference-standard label: `verified` or `problematic`
- `checkifexist` - standardized CheckIfExist result
- `hallucitechecker` - standardized HalluCiteChecker result
- `hallucinator` - standardized Hallucinator result
- `halref` - standardized HalRef result
- `refchecker` - standardized RefChecker result
- `bibcheck` - standardized bibCheck outcome: `flagged` or `not_flagged`, using the bibCheck-specific mapping above

The combination of `document_id` and `reference_number` uniquely identifies each reference.
