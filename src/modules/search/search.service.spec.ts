jest.mock('./retrieval/exact-match.retriever', () => ({ ExactMatchRetriever: class ExactMatchRetriever {} }));
jest.mock('./retrieval/hybrid.repository', () => ({ HybridRepository: class HybridRepository {} }));
jest.mock('./search-events.repository', () => ({ SearchEventsRepository: class SearchEventsRepository {} }));
jest.mock('./query/query-understanding.service', () => ({
  QueryUnderstandingService: class QueryUnderstandingService {},
}));
jest.mock('../catalog/catalog.reader', () => ({ CatalogReader: class CatalogReader {} }));

import type { ProductCard, SemanticSearchRequest, SemanticSearchResponse } from '@shopstream/contracts';
import type { EmbeddingGateway } from '../../infrastructure/ai/embedding/embedding.gateway';
import type { CatalogReader } from '../catalog/catalog.reader';
import type { ExactMatchRetriever } from './retrieval/exact-match.retriever';
import type { HybridRepository } from './retrieval/hybrid.repository';
import type { QueryUnderstandingService } from './query/query-understanding.service';
import { SearchService } from './search.service';
import type { SearchEventsRepository } from './search-events.repository';

const card: ProductCard = {
  id: 'PRD-001',
  sku: 'SKU-001',
  name: 'Headphones',
  shortDescription: 'Over ear',
  category: 'ELECTRONICS',
  price: 49.99,
  priceCents: 4999,
  currency: 'USD',
  stockLevel: 4,
  status: 'ACTIVE',
  imageUrl: null,
  tags: ['audio'],
};

function response(mode: SemanticSearchResponse['searchMode']): SemanticSearchResponse {
  return {
    query: 'headphones',
    searchMode: mode,
    fallbackReason: null,
    interpretation: null,
    results: [],
    tookMs: 1,
  };
}

describe('SearchService.compare', () => {
  const request: SemanticSearchRequest = {
    query: 'headphones',
    limit: 5,
    mode: 'KEYWORD',
    filters: { category: 'ELECTRONICS', minPrice: 10, maxPrice: 80, inStockOnly: true },
    interpret: true,
  };

  it('lists keyword cards and runs semantic and hybrid search without interpretation', async () => {
    const list = jest.fn().mockResolvedValue({
      items: [card],
      page: 1,
      pageSize: 5,
      total: 1,
      totalPages: 1,
      facets: { categories: [] },
    });
    const service = new SearchService(
      {} as EmbeddingGateway,
      {} as HybridRepository,
      {} as ExactMatchRetriever,
      { list } as unknown as CatalogReader,
      {} as SearchEventsRepository,
      {} as QueryUnderstandingService,
    );
    const search = jest
      .spyOn(service, 'search')
      .mockImplementation((body) => Promise.resolve(response(body.mode)));

    const compared = await service.compare(request);

    expect(list).toHaveBeenCalledWith({
      q: 'headphones',
      page: 1,
      pageSize: 5,
      sort: 'relevance',
      category: 'ELECTRONICS',
      minPrice: 10,
      maxPrice: 80,
      inStock: true,
    });
    expect(search).toHaveBeenCalledWith({ ...request, mode: 'SEMANTIC', interpret: false });
    expect(search).toHaveBeenCalledWith({ ...request, mode: 'HYBRID', interpret: false });
    expect(compared.keyword).toEqual([card]);
    expect(compared.semantic.searchMode).toBe('SEMANTIC');
    expect(compared.hybrid.searchMode).toBe('HYBRID');
  });
});
