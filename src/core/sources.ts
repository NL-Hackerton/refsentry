import type { Candidate } from './types';
import { Http, type JsonResponse } from './http';
import { escapeRe } from './text';

const CROSSREF = 'https://api.crossref.org';
const OPENALEX = 'https://api.openalex.org';
const DATACITE = 'https://api.datacite.org';
const CROSSREF_SELECT = 'DOI,title,author,editor,issued,container-title,volume,issue,page,type,published-print,published-online';

export interface SourceConfig {
  http: Http;
  /** Contact address for Crossref's polite pool. */
  mailto?: string;
}

type Json = Record<string, any>;

function familyFromDisplay(name: string): string {
  // "Atanassova, Iana" (OpenAlex raw names) vs "Iana Atanassova".
  if (name.includes(',')) return name.split(',')[0].trim();
  const parts = name.replace(/,?\s+(Jr\.?|Sr\.?|II|III|IV)$/i, '').trim().split(/\s+/);
  return parts[parts.length - 1] ?? name;
}

function decodeEntities(s: string): string {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function yearOf(dateParts: Json | undefined): number | undefined {
  const y = dateParts?.['date-parts']?.[0]?.[0];
  return typeof y === 'number' ? y : undefined;
}

function persons(list: { family: string; given: string }[]): { authors: string[]; given: string[] } {
  return { authors: list.map((p) => p.family), given: list.map((p) => p.given) };
}

function crossrefToCandidate(m: Json, viaIdentifier: boolean): Candidate {
  const [firstPage, lastPage] = String(m.page ?? '').split(/[-–]/);
  const years = [yearOf(m.issued), yearOf(m['published-print']), yearOf(m['published-online'])].filter(
    (y): y is number => y !== undefined,
  );
  const people: Json[] = (m.author?.length ? m.author : m.editor) ?? [];
  return {
    source: 'crossref',
    id: String(m.DOI).toLowerCase(),
    url: `https://doi.org/${m.DOI}`,
    title: decodeEntities([m.title?.[0], m.subtitle?.[0]].filter(Boolean).join(': ')),
    // Organisation authors ("FORCE11 Working Group") are often omitted in citations; only persons are checked.
    ...persons(people.filter((a) => a.family).map((a) => ({ family: a.family, given: a.given ?? '' }))),
    year: years[0],
    altYears: [...new Set(years)],
    venue: (m['container-title'] ?? []).join(' / ') || undefined,
    volume: m.volume,
    issue: m.issue,
    firstPage: firstPage || undefined,
    lastPage: lastPage || undefined,
    doi: String(m.DOI).toLowerCase(),
    type: m.type,
    viaIdentifier,
  };
}

function openalexToCandidate(w: Json, viaIdentifier: boolean): Candidate {
  const doi = w.doi ? String(w.doi).replace(/^https?:\/\/doi\.org\//i, '').toLowerCase() : undefined;
  return {
    source: 'openalex',
    id: String(w.id).replace('https://openalex.org/', ''),
    url: doi ? `https://doi.org/${doi}` : `https://openalex.org/${String(w.id).replace('https://openalex.org/', '')}`,
    title: decodeEntities(w.display_name ?? w.title ?? ''),
    ...persons(
      (w.authorships ?? []).map((a: Json) => {
        const display = String(a.author?.display_name ?? a.raw_author_name ?? '');
        const family = familyFromDisplay(a.raw_author_name ?? display);
        return { family, given: display.replace(new RegExp(`\\s*${escapeRe(family)}\\s*$`), '').trim() };
      }),
    ),
    year: w.publication_year ?? undefined,
    venue: w.primary_location?.source?.display_name ?? undefined,
    volume: w.biblio?.volume ?? undefined,
    issue: w.biblio?.issue ?? undefined,
    firstPage: w.biblio?.first_page ?? undefined,
    lastPage: w.biblio?.last_page ?? undefined,
    doi,
    type: w.type,
    viaIdentifier,
  };
}

function dataciteToCandidate(d: Json): Candidate {
  const a = d.attributes ?? {};
  const doi = String(a.doi ?? d.id).toLowerCase();
  return {
    source: 'datacite',
    id: doi,
    url: `https://doi.org/${doi}`,
    title: decodeEntities(a.titles?.[0]?.title ?? ''),
    ...persons(
      (a.creators ?? [])
        .filter((c: Json) => c.nameType !== 'Organizational')
        .map((c: Json) => ({ family: c.familyName ?? familyFromDisplay(String(c.name ?? '')), given: c.givenName ?? '' })),
    ),
    year: a.publicationYear ? Number(a.publicationYear) : undefined,
    venue: a.container?.title ?? a.publisher?.name ?? a.publisher ?? undefined,
    doi,
    type: a.types?.resourceTypeGeneral,
    viaIdentifier: true,
  };
}

export class Sources {
  private readonly cfg: SourceConfig;
  /** Requests made through this instance, split by whether the cache answered them. */
  readonly stats = { network: 0, cached: 0 };
  constructor(cfg: SourceConfig) {
    this.cfg = cfg;
  }

  private async get(url: string): Promise<JsonResponse> {
    const res = await this.cfg.http.getJson(url);
    if (res.cached) this.stats.cached++;
    else this.stats.network++;
    return res;
  }

  private mail(): string {
    return this.cfg.mailto ? `&mailto=${encodeURIComponent(this.cfg.mailto)}` : '';
  }

  /** Resolve a DOI through Crossref, then DataCite. Returns null when neither registry knows it. */
  async byDoi(doi: string): Promise<Candidate | null> {
    const enc = encodeURIComponent(doi);
    const cr = await this.get(`${CROSSREF}/works/${enc}?${this.mail().slice(1)}`);
    if (cr.status === 200) return crossrefToCandidate((cr.body as Json).message, true);
    const dc = await this.get(`${DATACITE}/dois/${enc}`);
    if (dc.status === 200) return dataciteToCandidate((dc.body as Json).data);
    return null;
  }

  async byArxiv(id: string): Promise<Candidate | null> {
    return this.byDoi(`10.48550/arxiv.${id}`);
  }

  async searchCrossref(query: string, rows = 5): Promise<Candidate[]> {
    const q = encodeURIComponent(query.slice(0, 600));
    const res = await this.get(
      `${CROSSREF}/works?query.bibliographic=${q}&rows=${rows}&select=${CROSSREF_SELECT}${this.mail()}`,
    );
    if (res.status !== 200) return [];
    return ((res.body as Json).message?.items ?? []).map((m: Json) => crossrefToCandidate(m, false));
  }

  async searchOpenAlex(query: string, rows = 5): Promise<Candidate[]> {
    // OpenAlex search ignores punctuation; strip characters that break its query parser.
    const q = encodeURIComponent(query.replace(/[:,()"“”?!|&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300));
    const res = await this.get(
      `${OPENALEX}/works?search=${q}&per-page=${rows}&select=id,doi,display_name,publication_year,authorships,primary_location,biblio,type`,
    );
    if (res.status !== 200) return [];
    return ((res.body as Json).results ?? []).map((w: Json) => openalexToCandidate(w, false));
  }

  /**
   * Title lookup through OpenAlex autocomplete, then full records by ID. Both endpoints are free of OpenAlex's
   * per-IP daily budget (unlike full-text search), so this path keeps working for every visitor.
   */
  async lookupOpenAlexTitle(title: string, rows = 3): Promise<Candidate[]> {
    // Autocomplete needs real apostrophes ("don't"); encoding-damaged ones arrive as "?" between letters.
    const q = encodeURIComponent(title.replace(/(?<=\w)\?(?=\w)/g, "'").replace(/[“”"?]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200));
    if (!q) return [];
    const res = await this.get(`${OPENALEX}/autocomplete/works?q=${q}`);
    if (res.status !== 200) return [];
    const ids: string[] = ((res.body as Json).results ?? [])
      .slice(0, rows)
      .map((r: Json) => String(r.id ?? '').replace('https://openalex.org/', ''))
      .filter((id: string) => /^W\d+$/.test(id));
    const out: Candidate[] = [];
    for (const id of ids) {
      const w = await this.get(`${OPENALEX}/works/${id}?select=id,doi,display_name,publication_year,authorships,primary_location,biblio,type`);
      if (w.status === 200) out.push(openalexToCandidate(w.body as Json, false));
    }
    return out;
  }

  async huggingface(repo: string): Promise<Candidate | null> {
    const [kind, rest] = repo.startsWith('datasets/') || repo.startsWith('spaces/')
      ? [repo.split('/')[0], repo.split('/').slice(1).join('/')]
      : ['models', repo];
    const res = await this.get(`https://huggingface.co/api/${kind}/${rest}`);
    if (res.status !== 200) return null;
    const b = res.body as Json;
    const created = b.createdAt ? new Date(b.createdAt).getUTCFullYear() : undefined;
    return {
      source: 'huggingface',
      id: `${kind}/${b.id ?? rest}`,
      url: `https://huggingface.co/${kind === 'models' ? '' : `${kind}/`}${b.id ?? rest}`,
      title: String(b.id ?? rest),
      authors: [String(b.author ?? rest.split('/')[0])],
      year: created,
      type: kind.replace(/s$/, ''),
      viaIdentifier: true,
    };
  }

  async github(repo: string): Promise<Candidate | null> {
    const res = await this.get(`https://api.github.com/repos/${repo}`);
    if (res.status !== 200) return null;
    const b = res.body as Json;
    return {
      source: 'github',
      id: String(b.full_name),
      url: `https://github.com/${String(b.full_name)}`,
      title: [b.full_name, b.description].filter(Boolean).join(' — '),
      authors: [String(b.owner?.login ?? '')],
      year: b.created_at ? new Date(b.created_at).getUTCFullYear() : undefined,
      type: 'software',
      viaIdentifier: true,
    };
  }
}
