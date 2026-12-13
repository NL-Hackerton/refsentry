export interface BibEntry {
  key: string;
  type: string;
  fields: Record<string, string>;
}

/** Minimal BibTeX reader: handles nested braces and quoted values, ignores @comment/@string/@preamble. */
export function parseBibtex(src: string): BibEntry[] {
  const entries: BibEntry[] = [];
  let i = 0;
  while ((i = src.indexOf('@', i)) !== -1) {
    const head = src.slice(i).match(/^@(\w+)\s*[{(]\s*([^,\s]*)\s*,/);
    if (!head) {
      i++;
      continue;
    }
    const type = head[1].toLowerCase();
    let j = i + head[0].length;
    const fields: Record<string, string> = {};
    while (j < src.length) {
      const m = src.slice(j).match(/^\s*([\w-]+)\s*=\s*/);
      if (!m) break;
      j += m[0].length;
      const [value, next] = readValue(src, j);
      fields[m[1].toLowerCase()] = clean(value);
      j = next;
      const sep = src.slice(j).match(/^\s*,?/);
      j += sep ? sep[0].length : 0;
      if (/^\s*[})]/.test(src.slice(j))) break;
    }
    // Entries without author or title (stray "@handle (" in plain text, truncated pastes) carry nothing to check.
    if (!['comment', 'string', 'preamble'].includes(type) && (fields.title || fields.author)) entries.push({ key: head[2], type, fields });
    i = Math.max(j, i + 1);
  }
  return entries;
}

function readValue(src: string, start: number): [string, number] {
  const ch = src[start];
  if (ch === '{') {
    let depth = 0;
    for (let k = start; k < src.length; k++) {
      if (src[k] === '{') depth++;
      else if (src[k] === '}' && --depth === 0) return [src.slice(start + 1, k), k + 1];
    }
    return [src.slice(start + 1), src.length];
  }
  if (ch === '"') {
    const end = src.indexOf('"', start + 1);
    if (end < 0) return [src.slice(start + 1), src.length];
    return [src.slice(start + 1, end), end + 1];
  }
  const m = src.slice(start).match(/^[^,}\n]+/);
  return [m ? m[0] : '', start + (m ? m[0].length : 0)];
}

function clean(v: string): string {
  return v
    .replace(/\\["'`^~=.]\{?(\w)\}?/g, '$1')
    .replace(/\\(?:emph|textit|textbf|mathrm)\{([^}]*)\}/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\\&/g, '&')
    .replace(/~/g, ' ')
    .replace(/--/g, '–')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Render one entry as a plain APA-like reference string that the verifier understands. */
export function bibToReference(e: BibEntry): string {
  const f = e.fields;
  const authors = (f.author ?? f.editor ?? '')
    .split(/\s+and\s+/i)
    .filter(Boolean)
    .map((a) => a.trim())
    .join(', ');
  const parts = [
    authors && `${authors}.`,
    f.year && `(${f.year}).`,
    f.title && `${f.title}.`,
    (f.journal || f.booktitle) && `${f.journal ?? `In ${f.booktitle}`}${f.volume ? `, ${f.volume}` : ''}${f.number ? `(${f.number})` : ''}${f.pages ? `, pp. ${f.pages}` : ''}.`,
    f.publisher && !f.journal && `${f.publisher}.`,
    f.doi && `https://doi.org/${f.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}`,
    !f.doi && f.eprint && /arxiv/i.test(f.archiveprefix ?? f.eprinttype ?? '') && `arXiv:${f.eprint}`,
    !f.doi && f.url && f.url,
  ];
  return parts.filter(Boolean).join(' ');
}
