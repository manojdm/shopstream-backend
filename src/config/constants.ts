export const EMBEDDING_MODEL = 'text-embedding-3-large' as const;
export const EMBEDDING_DIMENSIONS = 1536 as const;
export const EMBEDDING_MODEL_KEY = `openai/${EMBEDDING_MODEL}@${EMBEDDING_DIMENSIONS}`;
export const LLM_MODEL = 'gpt-4.1-mini' as const;
export const SEARCH = {
  rrfK: 60,
  candidates: 50,
  weights: { vecRawOnly: 0.7, vecRaw: 0.45, vecRewrite: 0.25, fts: 0.25, trigram: 0.05 },
  boosts: { outOfStock: 0.8, softCategory: 1.1, softTag: 1.05 },
  floor: { absolute: 0.18, belowTop: 0.22 },
  embeddingTimeoutMs: 2500,
  understandingTimeoutMs: 3000,
} as const;
export const ASSISTANT = { maxToolIterations: 6, sessionTtlMinutes: 120, historyTurns: 20 } as const;
