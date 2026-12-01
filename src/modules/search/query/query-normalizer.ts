export interface NormalizedQuery {
  display: string;
  folded: string;
}

/** NFKC, trimmed, collapsed whitespace, plus a lowercase copy for retrieval. */
export function normalizeQuery(input: string): NormalizedQuery {
  const display = input.normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, 200);
  return { display, folded: display.toLowerCase() };
}
