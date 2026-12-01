import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { NestFactory } from '@nestjs/core';
import type { SearchMode, SemanticSearchResponse } from '@shopstream/contracts';
import { GOLDEN_QUERIES, type GoldenQuery } from '../infrastructure/database/seed/golden-queries';
import { AppModule } from '../app.module';
import { RelatedService } from '../modules/discovery/related.service';
import { SearchService } from '../modules/search/search.service';

interface ModeRun {
  label: string;
  mode: SearchMode;
  interpret: boolean;
}

const MODES: ModeRun[] = [
  { label: 'KEYWORD', mode: 'KEYWORD', interpret: false },
  { label: 'SEMANTIC', mode: 'SEMANTIC', interpret: false },
  { label: 'HYBRID', mode: 'HYBRID', interpret: false },
  { label: 'HYBRID+LLM', mode: 'HYBRID', interpret: true },
];

interface QueryResult {
  id: string;
  pass: boolean;
  rank: number | null;
  top: string[];
}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const search = app.get(SearchService);
    const tables: string[] = [];
    let hybridAnchorsFailed = false;
    console.log('mode            Hit@3   MRR@10   failing');
    for (const mode of MODES) {
      const results: QueryResult[] = [];
      for (const query of GOLDEN_QUERIES) {
        const response = await search.search({
          query: query.query,
          limit: 10,
          mode: mode.mode,
          filters: { inStockOnly: false },
          interpret: mode.interpret,
        });
        results.push(judge(query, response));
      }
      const hits = results.filter((result) => result.pass).length;
      const hit = hits / results.length;
      const mrr =
        results.reduce(
          (sum, result) => sum + (result.rank !== null && result.rank <= 10 ? 1 / result.rank : 0),
          0,
        ) / results.length;
      const failing = results.filter((result) => !result.pass).map((result) => result.id);
      console.log(
        `${mode.label.padEnd(15)} ${hit.toFixed(2).padStart(6)}  ${mrr.toFixed(2).padStart(7)}   ${failing.join(' ') || '—'}`,
      );
      tables.push(renderMode(mode.label, hit, mrr, failing, results));
      if (
        mode.label === 'HYBRID' &&
        results.some((result) => !result.pass && ['G1', 'G2', 'G3'].includes(result.id))
      ) {
        hybridAnchorsFailed = true;
      }
    }
    const report = [
      '# Search evaluation',
      '',
      'HYBRID+LLM applies query understanding: a rewritten phrase is embedded beside the raw query, and explicit price or category limits become hard filters.',
      '',
      ...tables,
      '## Tuning log',
      '',
      'No weight or seed-description changes in this run.',
      '',
    ].join('\n');
    const reportPath = path.join(__dirname, '../../eval/report.md');
    mkdirSync(path.dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, report);
    const discoveryFailed = await discoveryChecks(app.get(RelatedService));
    if (hybridAnchorsFailed || discoveryFailed) process.exitCode = 1;
  } finally {
    await app.close();
  }
}

async function discoveryChecks(related: RelatedService): Promise<boolean> {
  const checks: Array<{ id: string; forbid?: string[]; requireAny?: string[] }> = [
    { id: 'PRD-019', forbid: ['PRD-006'] },
    { id: 'PRD-001', requireAny: ['PRD-007'] },
    { id: 'PRD-005', requireAny: ['PRD-025', 'PRD-026', 'PRD-027'] },
  ];
  let failed = false;
  for (const check of checks) {
    const response = await related.forProduct(check.id, { type: 'COMPLEMENT', limit: 6 });
    const ids = (response.complement ?? []).map((item) => item.productId);
    const forbidden = (check.forbid ?? []).filter((id) => ids.includes(id));
    const missing = check.requireAny && !check.requireAny.some((id) => ids.includes(id));
    const pass = forbidden.length === 0 && !missing;
    console.log(`discovery ${check.id} ${pass ? 'pass' : 'fail'}  ${ids.join(' ') || '—'}`);
    if (!pass) failed = true;
  }
  return failed;
}

function judge(query: GoldenQuery, response: SemanticSearchResponse): QueryResult {
  const ids = response.results.map((result) => result.productId);
  const hitIndex = ids.findIndex((id) => query.expectAnyInTop3.includes(id));
  const rank = hitIndex === -1 ? null : hitIndex + 1;
  const bestExpected = rank ?? Number.POSITIVE_INFINITY;
  const outranked = (query.mustNotOutrank ?? []).some((id) => {
    const index = ids.indexOf(id);
    return index !== -1 && index < bestExpected - 1;
  });
  const rank1Ok = query.expectRank1 ? ids[0] === query.expectRank1 : true;
  return {
    id: query.id,
    pass: rank !== null && rank <= 3 && !outranked && rank1Ok,
    rank,
    top: ids.slice(0, 3),
  };
}

function renderMode(
  label: string,
  hit: number,
  mrr: number,
  failing: string[],
  results: QueryResult[],
): string {
  const lines = [
    `## ${label}`,
    '',
    `Hit@3 ${hit.toFixed(2)} · MRR@10 ${mrr.toFixed(2)} · failing ${failing.join(', ') || 'none'}`,
    '',
    '| query | pass | best rank | top 3 |',
    '| --- | --- | --- | --- |',
    ...results.map(
      (result) =>
        `| ${result.id} | ${result.pass ? 'yes' : 'no'} | ${result.rank ?? '—'} | ${result.top.join(', ') || '—'} |`,
    ),
    '',
  ];
  return lines.join('\n');
}

void main();
