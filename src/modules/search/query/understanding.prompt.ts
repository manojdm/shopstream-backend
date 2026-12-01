export function understandingPrompt(tags: string[]): string {
  return [
    "You convert a shopper's search query for an online store into retrieval hints.",
    'Categories: ELECTRONICS, APPAREL, HOME. Known tags: ' + tags.join(', ') + '.',
    '- rewrittenQuery: a short, descriptive catalog-style phrase of what the shopper wants (product types + use), or null if the query is already a specific product name or SKU.',
    '- hardFilters: ONLY numeric price limits or a category the shopper stated explicitly ("under $30", "apparel only"). Otherwise null. Prices in dollars.',
    '- softBoosts: categories/tags (from the known lists only) that likely match the intent.',
    '- isNavigational: true if the query looks like a SKU or an exact product name.',
    'Never invent product names.',
  ].join('\n');
}
