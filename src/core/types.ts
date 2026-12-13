export type Status = 'verified' | 'mismatch' | 'not_found' | 'unverifiable';

export type SourceName = 'crossref' | 'openalex' | 'datacite' | 'huggingface' | 'github';

export interface Candidate {
  source: SourceName;
  /** Stable identifier inside the source (DOI, OpenAlex id, repo name, ...). */
  id: string;
  url: string;
  title: string;
  /** Family names (or organisation names) in citation order. */
  authors: string[];
  /** Given names aligned with `authors` (empty string when unknown). */
  given?: string[];
  year?: number;
  /** Other years the same work is known under (online-first, preprint, ...). */
  altYears?: number[];
  venue?: string;
  volume?: string;
  issue?: string;
  firstPage?: string;
  lastPage?: string;
  doi?: string;
  type?: string;
  /** Present when the identifier lookup found the record (as opposed to search). */
  viaIdentifier?: boolean;
}

export type FieldName = 'title' | 'authors' | 'year' | 'venue' | 'pages' | 'volume' | 'identifier';

export interface FieldCheck {
  field: FieldName;
  result: 'match' | 'partial' | 'mismatch';
  detail: string;
}

export interface Identifiers {
  dois: string[];
  arxiv: string[];
  urls: string[];
  huggingface: string[];
  github: string[];
}

export interface VerifyResult {
  raw: string;
  status: Status;
  /** One-sentence explanation shown to the user. */
  summary: string;
  checks: FieldCheck[];
  match?: Candidate;
  /** Records that were considered, best first. */
  considered: Candidate[];
  identifiers: Identifiers;
  /** Sources that failed (network error, rate limit); used to soften verdicts. */
  sourceErrors: string[];
}
