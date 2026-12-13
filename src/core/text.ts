const STOPWORDS: Record<string, true> = Object.fromEntries(
  [
    'a', 'an', 'the', 'of', 'and', 'or', 'for', 'in', 'on', 'to', 'with', 'by', 'from', 'at', 'as', 'is', 'are',
    'via', 'into', 'its', 'their', 'using', 'de', 'la', 'le', 'et', 'des', 'und', 'der', 'die',
  ].map((w) => [w, true as const]),
);

/** Lower-case ASCII folding; keeps letters/digits, everything else becomes a space. */
export function fold(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokens(s: string): string[] {
  const f = fold(s);
  return f ? f.split(' ') : [];
}

export function contentTokens(s: string): string[] {
  return tokens(s).filter((t) => !STOPWORDS[t]);
}

/**
 * Fraction of the candidate title's content tokens that appear, in order, inside the reference string.
 * Order-aware so that a reference reusing the same words in a different title does not score high.
 */
export function orderedCoverage(candidateTitle: string, haystack: string): number {
  const need = contentTokens(candidateTitle);
  if (need.length === 0) return 0;
  const hay = tokens(haystack);
  // Longest common subsequence between needed tokens and haystack tokens (haystack is short: <= a few hundred tokens).
  const n = need.length;
  const m = hay.length;
  let prev = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    const cur = new Array<number>(m + 1).fill(0);
    for (let j = 1; j <= m; j++) {
      cur[j] = need[i - 1] === hay[j - 1] || fuzzyTokenEq(need[i - 1], hay[j - 1])
        ? prev[j - 1] + 1
        : Math.max(prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[m] / n;
}

/** Tolerates single-character damage (encoding loss, typos) when comparing long title words. */
function fuzzyTokenEq(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 6 || b.length < 6) return false;
  return editDistance(a, b, 1) <= 1;
}

export function editDistance(a: string, b: string, cap = Infinity): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = dp[0];
    dp[0] = i;
    let rowMin = dp[0];
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
      rowMin = Math.min(rowMin, dp[j]);
    }
    if (rowMin > cap) return cap + 1;
  }
  return dp[b.length];
}

/**
 * Does the citation (as folded tokens) contain this family name as a whole word?
 * Exact match on the folded name, plus two tolerances that apply only to names with non-ASCII letters, because
 * those are what encodings damage: "Krger"/"Marciczuk" (letters dropped) and "Szepesv ri" (cut at the damaged letter).
 * A generic edit-distance match is limited to long names so that "when" never counts as "Chen".
 */
export function containsName(haystackTokens: string[], familyName: string): boolean {
  const words = familyName.split(/[\s'’-]+/).filter(Boolean);
  const parts = words.map((w) => ({ folded: fold(w).replace(/\s+/g, ''), original: w.toLowerCase() })).filter((p) => p.folded.length > 1);
  if (parts.length === 0) return false;
  // Particles are ignored ("van der Berg" -> "berg"). When a compound surname has several significant parts, one is
  // enough: citations often keep only one of them ("Singh Chawla" cited as "Chawla", "García Márquez" as "García").
  const significant = parts.filter((p) => p.folded.length > 3);
  const has = (p: { folded: string; original: string }) => haystackTokens.some((t) => nameTokenEq(t, p.folded, p.original));
  return significant.length > 1 ? significant.some(has) : (significant.length ? significant : parts).every(has);
}

function nameTokenEq(token: string, folded: string, original: string): boolean {
  if (token === folded) return true;
  if (token.length >= 7 && folded.length >= 7 && editDistance(token, folded, 1) <= 1) return true;
  const firstNonAscii = original.search(/[^\x00-\x7f]/);
  if (firstNonAscii < 0) return false;
  const stripped = original.replace(/[^a-z]/g, '');
  if (stripped.length >= 3 && (token === stripped || (token.length >= 5 && editDistance(token, stripped, 1) <= 1))) return true;
  const prefix = folded.slice(0, firstNonAscii);
  return prefix.length >= 5 && token === prefix;
}

// PDF text layers often emit TeX accents as separate spacing characters ("Gl¨ anzel", "Franc ¸ois", "Marˇ cenko").
const ACCENT_BEFORE: Record<string, string> = {
  '¨': '\u0308', '`': '\u0300', '´': '\u0301', 'ˆ': '\u0302', '˜': '\u0303', 'ˇ': '\u030C',
  '˚': '\u030A', '¯': '\u0304', '˘': '\u0306', '˙': '\u0307', '˝': '\u030B',
};
const ACCENT_AFTER: Record<string, string> = { '¸': '\u0327', '˛': '\u0328' };

/** Reattach spacing accents to their letter inside a word ("Gl¨ anzel" -> "Glänzel", "Franc ¸ois" -> "François"). */
export function repairSpacingAccents(s: string): string {
  return s
    .replace(/([A-Za-z]) ?([¨`´ˆ˜ˇ˚¯˘˙˝]) ?([a-z])/g, (_, before: string, accent: string, letter: string) => before + (letter + ACCENT_BEFORE[accent]).normalize('NFC'))
    .replace(/([A-Za-z]) ?([¸˛]) ?(?=[a-z])/g, (_, letter: string, accent: string) => (letter + ACCENT_AFTER[accent]).normalize('NFC'));
}

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
