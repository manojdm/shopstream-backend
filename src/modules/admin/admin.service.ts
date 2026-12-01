import { Injectable } from '@nestjs/common';
import type { ComplementGenerateResult, ReindexResult } from '@shopstream/contracts';
import { ComplementGeneratorService } from '../discovery/complement-generator.service';
import { IndexingService } from '../embeddings/indexing.service';

@Injectable()
export class AdminService {
  constructor(
    private readonly indexing: IndexingService,
    private readonly complements: ComplementGeneratorService,
  ) {}

  reindex(full: boolean): Promise<ReindexResult> {
    return this.indexing.reindex({ onlyStale: !full });
  }

  generateComplements(): Promise<ComplementGenerateResult> {
    return this.complements.generate();
  }
}
