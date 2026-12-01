import type { CircuitState } from '../../../common/circuit-breaker';

export const EMBEDDING_GATEWAY = Symbol('EMBEDDING_GATEWAY');

export interface EmbeddingGateway {
  readonly modelKey: string;
  dimensions(): number;
  embedText(text: string, opts?: { signal?: AbortSignal }): Promise<number[]>;
  embedBatch(texts: string[], opts?: { signal?: AbortSignal }): Promise<number[][]>;
  isAvailable(): boolean;
  circuitState(): CircuitState;
}
