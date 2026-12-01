import { Inject, Injectable } from '@nestjs/common';
import type { FallbackReason, SearchMode, ServedMode } from '@shopstream/contracts';
import { DRIZZLE, type Db } from '../../infrastructure/database/database.module';
import { searchEvents } from '../../infrastructure/database/schema';

export interface SearchEventInput {
  query: string;
  normalizedQuery: string;
  requestedMode: SearchMode;
  servedMode: ServedMode;
  fallbackReason: FallbackReason | null;
  filters: Record<string, unknown>;
  resultIds: string[];
  topSimilarity: number | null;
  latencyMs: number;
  sessionId?: string;
}

@Injectable()
export class SearchEventsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async insert(event: SearchEventInput): Promise<void> {
    await this.db.insert(searchEvents).values({
      query: event.query,
      normalizedQuery: event.normalizedQuery,
      requestedMode: event.requestedMode,
      servedMode: event.servedMode,
      fallbackReason: event.fallbackReason,
      filters: event.filters,
      resultIds: event.resultIds,
      topSimilarity: event.topSimilarity,
      latencyMs: event.latencyMs,
      sessionId: event.sessionId ?? null,
    });
  }
}
