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

/** Tolerates single-character damage (encoding loss such as "Krger" for "Kruger") on long tokens. */
export function fuzzyTokenEq(a: string, b: string): boolean {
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

/** Does the folded reference contain this family name as a whole word (with tolerance for damaged characters)? */
export function containsName(haystackTokens: string[], familyName: string): boolean {
  const parts = tokens(familyName).filter((p) => p.length > 1);
  if (parts.length === 0) return false;
  // Every part of a compound surname must be present ("van der Berg" -> "berg" is enough when particles are short).
  const significant = parts.filter((p) => p.length > 3);
  const check = significant.length ? significant : parts;
  return check.every((p) => haystackTokens.some((t) => t === p || fuzzyTokenEq(t, p) || damagedEq(t, p) || truncatedEq(t, p)));
}

/** "Szepesv ri" for "Szepesvári": a long leading fragment of the name survived the damage. */
function truncatedEq(token: string, name: string): boolean {
  return token.length >= 5 && name.startsWith(token) && token.length >= name.length * 0.6;
}

/**
 * Reference strings in the wild often lose non-ASCII letters ("Krger" for "Krüger", "Marci?czuk").
 * Accept a match when the token equals the name with its non-ASCII letters removed.
 */
function damagedEq(token: string, name: string): boolean {
  if (token.length < 3) return false;
  const stripped = name.replace(/[^a-z]/g, '');
  return stripped.length > 3 && (token === stripped || editDistance(token, stripped, 2) <= Math.min(2, Math.floor(stripped.length / 4)));
}

export function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
