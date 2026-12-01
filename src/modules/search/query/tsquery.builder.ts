/** OR tsquery. The last token is a prefix. Stopwords are left for the english text config to drop. */
export function buildTsquery(folded: string): string {
  const tokens = folded
    .split(/[^a-z0-9]+/)
    .map((token) => token.replace(/['&|!:*()\\]/g, ''))
    .filter((token) => token.length >= 2);
  if (tokens.length === 0) return '';
  return tokens.map((token, index) => (index === tokens.length - 1 ? `${token}:*` : token)).join(' | ');
}
