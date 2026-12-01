import type { Product, SearchResult } from '@shopstream/contracts';
import { toProductCard } from '../catalog/product.mapper';
import { displayScore, type Fused } from './ranking/rrf.fusion';

export function toSearchResult(
  rank: number,
  fused: number,
  maximum: number,
  labels: string[],
  product: Product,
  row: Fused,
  folded: string,
): SearchResult {
  const semanticRank = row.rnkRaw ?? row.rnkRw;
  const similarity = row.simRaw ?? row.simRw;
  const keywordRank = row.rnkKw ?? row.rnkTg;
  const keywordScore = row.kwScore ?? row.tgScore;
  return {
    productId: product.id,
    rank,
    score: displayScore(fused, maximum),
    name: product.name,
    product: toProductCard(product),
    match: {
      semantic: semanticRank !== null && similarity !== null ? { similarity, rank: semanticRank } : null,
      keyword:
        keywordRank !== null && keywordScore !== null
          ? { score: keywordScore, rank: keywordRank, matchedTerms: matchedTerms(folded, product) }
          : null,
      boosts: labels,
    },
  };
}

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'for',
  'who',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'with',
  'my',
  'me',
  'someone',
  'something',
  'that',
  'this',
  'it',
  'is',
  'are',
  'under',
  'over',
  'but',
  'from',
  'at',
  'by',
  'your',
  'their',
  'was',
  'be',
  'as',
  'if',
  'so',
  'not',
  'no',
  'do',
  'into',
  'than',
  'what',
  'when',
  'where',
  'which',
  'how',
]);

/** Stemmed lexemes from the query that also appear, stemmed, in the product. Stopwords never qualify. */
export function matchedTerms(folded: string, product: Product): string[] {
  const haystack = stemsOf(
    `${product.name} ${product.tags.join(' ')} ${product.shortDescription} ${product.description}`,
  );
  const seen: string[] = [];
  for (const token of folded.toLowerCase().split(/[^a-z0-9]+/)) {
    if (token.length < 2 || STOPWORDS.has(token)) continue;
    const lexeme = stem(token);
    if (!haystack.has(lexeme) || seen.includes(lexeme)) continue;
    seen.push(lexeme);
    if (seen.length === 3) break;
  }
  return seen;
}

function stemsOf(text: string): Set<string> {
  const stems = new Set<string>();
  for (const token of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (token.length < 2 || STOPWORDS.has(token)) continue;
    stems.add(stem(token));
  }
  return stems;
}

function stem(token: string): string {
  let word = token;
  if (word.length > 5 && word.endsWith('ing')) word = word.slice(0, -3);
  else if (word.length > 4 && word.endsWith('ers')) word = word.slice(0, -1);
  else if (word.length > 3 && word.endsWith('es') && !word.endsWith('ss')) word = word.slice(0, -2);
  else if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) word = word.slice(0, -1);
  if (word.length > 3 && word.at(-1) === word.at(-2)) word = word.slice(0, -1);
  return word;
}
