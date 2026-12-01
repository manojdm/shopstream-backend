import { createHash } from 'crypto';
import type { CircuitState } from '../../../common/circuit-breaker';
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL_KEY } from '../../../config/constants';
import type { EmbeddingGateway } from './embedding.gateway';

/** Deterministic vectors for tests. Similar wording lands in nearby directions. Never registered in AiModule. */
export class FakeEmbeddingGateway implements EmbeddingGateway {
  readonly modelKey = EMBEDDING_MODEL_KEY;

  dimensions(): number {
    return EMBEDDING_DIMENSIONS;
  }

  isAvailable(): boolean {
    return true;
  }

  circuitState(): CircuitState {
    return 'CLOSED';
  }

  embedText(text: string): Promise<number[]> {
    return Promise.resolve(this.vector(text));
  }

  embedBatch(texts: string[]): Promise<number[][]> {
    return Promise.resolve(texts.map((text) => this.vector(text)));
  }

  private vector(text: string): number[] {
    const dims = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
    const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    for (const word of words) {
      const digest = createHash('sha256').update(word).digest();
      for (let offset = 0; offset + 1 < digest.length; offset += 2) {
        const high = digest[offset] ?? 0;
        const low = digest[offset + 1] ?? 0;
        const bucket = ((high << 8) | low) % EMBEDDING_DIMENSIONS;
        const sign = high & 1 ? 1 : -1;
        dims[bucket] = (dims[bucket] ?? 0) + sign;
      }
    }
    let sum = 0;
    for (const value of dims) sum += value * value;
    const norm = Math.sqrt(sum);
    if (norm === 0) {
      dims[0] = 1;
      return dims;
    }
    return dims.map((value) => value / norm);
  }
}
