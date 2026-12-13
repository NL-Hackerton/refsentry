import { describe, expect, test } from 'bun:test';
import { Http } from '../src/core/http';
import { Sources } from '../src/core/sources';
import { verifyReference } from '../src/core/verify';
import { extractIdentifiers, guessTitle, splitReferences } from '../src/core/extract';
import { bibToReference, parseBibtex } from '../src/core/bibtex';
import type { Candidate } from '../src/core/types';
import { repairSpacingAccents } from '../src/core/text';
import { referencesFromLines } from '../src/core/pdflines';

/** Offline registry: identifier lookups and searches answer from fixed records. */
class FakeSources extends Sources {
  constructor(private readonly byId: Record<string, Candidate>, private readonly hits: Candidate[] = []) {
    super({ http: new Http({ fetchImpl: () => Promise.reject(new Error('network disabled in tests')) }) });
  }
  override async byDoi(doi: string) {
    return this.byId[doi.toLowerCase()] ?? null;
  }
  override async searchCrossref() {
    return this.hits;
  }
  override async searchOpenAlex() {
    return [];
  }
  override async lookupOpenAlexTitle() {
    return [];
  }
  override async huggingface() {
    return null;
  }
  override async github() {
    return null;
  }
}

const deberta: Candidate = {
  source: 'crossref',
  id: '10.1000/deberta',
  url: 'https://doi.org/10.1000/deberta',
  title: 'DeBERTa: Decoding-enhanced BERT with Disentangled Attention',
  authors: ['He', 'Liu', 'Gao', 'Chen'],
  given: ['Pengcheng', 'Xiaodong', 'Jianfeng', 'Weizhu'],
  year: 2021,
  venue: 'International Conference on Learning Representations',
};

describe('verifyReference', () => {
  test('a faithful citation is verified', async () => {
    const r = await verifyReference(
      'Pengcheng He, Xiaodong Liu, Jianfeng Gao, and Weizhu Chen. Deberta: Decoding-enhanced bert with disentangled attention. In International Conference on Learning Representations (ICLR), 2021',
      { sources: new FakeSources({}, [deberta]) },
    );
    expect(r.status).toBe('verified');
  });

  test('a swapped first name on a real author is a metadata mismatch', async () => {
    const r = await verifyReference(
      'Pengcheng He, Weizhu Liu, Jianfeng Gao, and Weizhu Chen. Deberta: Decoding-enhanced bert with disentangled attention. In ICLR, 2021',
      { sources: new FakeSources({}, [deberta]) },
    );
    expect(r.status).toBe('mismatch');
    expect(r.checks.find((c) => c.field === 'authors')?.result).not.toBe('match');
  });

  test('a DOI that belongs to another work is reported as such', async () => {
    const other: Candidate = { ...deberta, id: '10.1000/other', doi: '10.1000/other', title: 'Recognizing the value of software: a software citation guide', viaIdentifier: true };
    const r = await verifyReference('Daina Bouquin et al. “Credit Lost: Two decades of software citation in astronomy”. In: F1000Research 9 (2020). doi: 10.1000/other', {
      sources: new FakeSources({ '10.1000/other': other }),
    });
    expect(r.status).toBe('mismatch');
    expect(r.summary).toContain('different work');
  });

  test('an unregistered DOI with no matching record is not found', async () => {
    const r = await verifyReference('A. Author and B. Writer. A study that does not exist at all. Journal of Nothing 3(2), 2021. doi: 10.9999/fake.123', {
      sources: new FakeSources({}),
    });
    expect(r.status).toBe('not_found');
  });

  test('placeholder arXiv identifiers are called out', async () => {
    const r = await verifyReference('Nuo Lou and et al. Dsp: Diffusion-based span prediction for masked text modeling. arXiv preprint arXiv:2305.XXXX, 2023', {
      sources: new FakeSources({}),
    });
    expect(r.status).toBe('not_found');
    expect(r.summary).toContain('placeholder');
  });

  test('citing a later version of a preprint is not a year error', async () => {
    const preprint: Candidate = {
      source: 'datacite', id: '10.48550/arxiv.1610.02424', url: 'https://doi.org/10.48550/arxiv.1610.02424', doi: '10.48550/arxiv.1610.02424',
      title: 'Diverse Beam Search: Decoding Diverse Solutions from Neural Sequence Models', authors: ['Vijayakumar', 'Cogswell'], given: ['Ashwin K', 'Michael'],
      year: 2016, venue: 'arXiv', viaIdentifier: true,
    };
    const r = await verifyReference('Ashwin K Vijayakumar and Michael Cogswell. Diverse beam search: Decoding diverse solutions from neural sequence models. arXiv, 1610.02424, 2018', {
      sources: new FakeSources({ '10.48550/arxiv.1610.02424': preprint }),
    });
    expect(r.status).toBe('verified');
  });

  test('an unindexed web page is not labelled as fabricated', async () => {
    const r = await verifyReference('CiteX. (2026). CiteX: Workshop on Citation Extraction and Parsing. https://sites.google.com/view/citex/start', {
      sources: new FakeSources({}),
    });
    expect(r.status).toBe('unverifiable');
  });
});

describe('extraction', () => {
  test('identifiers: DOI, arXiv in several spellings, Hugging Face and GitHub', () => {
    const ids = extractIdentifiers('x doi: 10.1038/s41597-023-02208-w. arXiv, 1610.02424 https://huggingface.co/org/model https://github.com/a/b.');
    expect(ids.dois).toEqual(['10.1038/s41597-023-02208-w']);
    expect(ids.arxiv).toEqual(['1610.02424']);
    expect(ids.huggingface).toEqual(['org/model']);
    expect(ids.github).toEqual(['a/b']);
  });

  test('title guess skips the author list in "Authors. Title. Venue" style', () => {
    expect(guessTitle('Ari Holtzman, Jan Buys, and Yejin Choi. The curious case of neural text degeneration. arXiv preprint arXiv:1904.09751, 2019')).toBe(
      'The curious case of neural text degeneration',
    );
  });

  test('wrapped lines from a PDF are regrouped into references', () => {
    const text = 'Kuhn, L., Gal, Y., & Farquhar, S. (2023). Semantic uncertainty: Linguistic\ninvariances for uncertainty estimation. In ICLR.\nWilliams, A., Nangia, N., & Bowman, S. R. (2018). A broad-coverage challenge\ncorpus for sentence understanding. In NAACL.';
    expect(splitReferences(text)).toHaveLength(2);
  });

  test('numbered bibliographies split on their markers', () => {
    expect(splitReferences('[1] A. B. First paper title here. 2020.\n[2] C. D. Second paper title here. 2021.')).toHaveLength(2);
  });

  test('BibTeX entries become plain references with their DOI', () => {
    const [e] = parseBibtex('@article{k, author={He, Pengcheng and Liu, Xiaodong}, title={{DeBERTa}: Decoding-enhanced {BERT}}, journal={J}, year={2021}, doi={10.1000/x}}');
    const ref = bibToReference(e);
    expect(ref).toContain('DeBERTa: Decoding-enhanced BERT');
    expect(ref).toContain('https://doi.org/10.1000/x');
  });
});

describe('http resilience', () => {
  test('a daily-quota 429 stops retries, pauses the host, and the reference is not called fabricated', async () => {
    let calls = 0;
    const http = new Http({
      retries: 3,
      fetchImpl: async () => {
        calls++;
        return new Response('quota', { status: 429, headers: { 'retry-after': '3600' } });
      },
    });
    const sources = new Sources({ http });
    const r = await verifyReference('A. Author. A paper that may or may not exist. In Proceedings of Something, 2024.', { sources });
    expect(r.status).toBe('unverifiable');
    expect(r.sourceErrors.length).toBeGreaterThan(0);
    // One request per endpoint family before its breaker opens: Crossref search, OpenAlex autocomplete, OpenAlex search.
    expect(calls).toBeLessThanOrEqual(3);
    http.resetBreaker();
    await expect(http.getJson('https://api.crossref.org/works?query=x')).rejects.toThrow('quota');
  });
});

describe('review regressions', () => {
  test('an unterminated quoted BibTeX value does not hang', () => {
    const entries = parseBibtex('@article{k, author = {Doe, Jane}, title = "An unterminated title');
    expect(entries).toHaveLength(1);
  });

  test('a common word is not mistaken for a surname ("when" vs Chen)', async () => {
    const rec: Candidate = { ...deberta, id: '10.1000/when', title: 'When do neural networks generalize to unseen compositions', authors: ['Chen', 'Hall'], given: ['Wei', 'Anna'] };
    const r = await verifyReference('John Smith and Mary Jones. When do neural networks generalize to unseen compositions? All results. 2021.', {
      sources: new FakeSources({}, [rec]),
    });
    expect(r.status).not.toBe('verified');
  });

  test('a real repository link appended to an invented paper does not verify it', async () => {
    class WithRepo extends FakeSources {
      override async github() {
        return { source: 'github' as const, id: 'pytorch/pytorch', url: 'https://github.com/pytorch/pytorch', title: 'pytorch/pytorch', authors: ['pytorch'], viaIdentifier: true };
      }
    }
    const r = await verifyReference('Jane Doe. A study that does not exist at all. Journal of Nothing 3(2), 2021. Code: https://github.com/pytorch/pytorch', {
      sources: new WithRepo({}),
    });
    expect(r.status).not.toBe('verified');
  });

  test('a DOI broken across two lines is rejoined', () => {
    const [ref] = splitReferences('Schindler, D. (2022). SoMeSci. Scientific Data. https://doi.org/10.1038/s41597-\n022-01328-8');
    expect(extractIdentifiers(ref).dois).toEqual(['10.1038/s41597-022-01328-8']);
  });
});

describe('unseen-set regressions', () => {
  test('PDF lines: a name with three words, a URL broken by a space, and a publisher fragment', () => {
    const refs = splitReferences(
      [
        'Yaniv Ovadia and Jasper Snoek. 2019. Can you trust your model’s uncertainty? In NeurIPS, Red Hook, NY, USA.',
        'Curran Associates, Inc.',
        'Seo Yeon Park and Cornelia Caragea. 2022. On the calibration of pre-trained language models. In ACL.',
        'Jurgens, D. (2026). ACL statement on hallucinated references. https://2026.aclweb.org/acl statement/',
        'Lee, S., & Kim, Y. (2026). Reflens: End-to-end citation verification. AAAI.',
      ].join('\n'),
    );
    expect(refs).toHaveLength(4);
    expect(refs[0]).toEndWith('Curran Associates, Inc.');
  });

  test('a title ending in "?" is separated from "In Proceedings"', () => {
    expect(guessTitle('Adam Roberts, Colin Raffel, and Noam Shazeer. 2020. How much knowledge can you pack into the parameters of a language model? In Proceedings of EMNLP, pages 5418–5426.')).toBe(
      'How much knowledge can you pack into the parameters of a language model?',
    );
  });

  test('one part of a compound surname is enough ("Singh Chawla" cited as "Chawla")', async () => {
    const news: Candidate = { source: 'crossref', id: '10.1000/news', url: 'https://doi.org/10.1000/news', title: 'Researchers who use hallucinated references to face arXiv ban', authors: ['Singh Chawla'], given: ['Dalmeet'], year: 2026 };
    const r = await verifyReference('Chawla, D. S. (2026). Researchers who use hallucinated references to face arXiv ban. Nature.', { sources: new FakeSources({}, [news]) });
    expect(r.status).toBe('verified');
  });

  test('spacing accents from PDF text layers are reattached', () => {
    expect(repairSpacingAccents('Wolfgang Gl¨ anzel, Franc ¸ois Petitjean, Aky ¨ urek, Marˇ cenko')).toBe('Wolfgang Glänzel, François Petitjean, Akyürek, Marčenko');
  });

  test('a year inside the record title is not read as the publication year', async () => {
    const rec: Candidate = { source: 'crossref', id: '10.1000/qss', url: 'https://doi.org/10.1000/qss', title: 'Research coauthorship 1900–2020: Continuous, universal, and ongoing expansion', authors: ['Thelwall', 'Maflahi'], given: ['Mike', 'Nabeil'], year: 2022 };
    const r = await verifyReference('Mike Thelwall and Nabeil Maflahi. Research coauthorship 1900–2020: Continuous, universal, and ongoing expansion. Quantitative Science Studies, 3(2):331–344, 2022.', { sources: new FakeSources({}, [rec]) });
    expect(r.status).toBe('verified');
  });

  test('a lettered appendix heading ends the reference list', () => {
    const refs = referencesFromLines(['References', 'Mundlak, Y. (1978). On the pooling of time series and cross section data. Econometrica, 46(1):69–85.', 'A Analysis plan and changes', '(1) The plan’s primary contrast, the median across datasets.']);
    expect(refs).toHaveLength(1);
  });
});
