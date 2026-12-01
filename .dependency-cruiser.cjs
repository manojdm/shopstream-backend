const mod = (m) => `^src/modules/${m}/`;
const catalogPublicApi =
  'catalog\\.module\\.ts$|catalog\\.reader\\.ts$|inventory\\.port\\.ts$|events/product-changed\\.event\\.ts$';

module.exports = {
  forbidden: [
    {
      name: 'assistant-no-domain',
      severity: 'error',
      from: { path: mod('assistant') },
      to: { path: '^src/modules/(catalog|search|discovery|orders|embeddings)/' },
    },
    {
      name: 'orders-only-inventory-port',
      severity: 'error',
      from: { path: mod('orders') },
      to: { path: mod('catalog'), pathNot: 'inventory\\.port\\.ts$|catalog\\.module\\.ts$' },
    },
    {
      name: 'catalog-is-leaf',
      severity: 'error',
      from: { path: mod('catalog') },
      to: { path: '^src/modules/(?!catalog/)' },
    },
    {
      name: 'embeddings-catalog-public-api',
      severity: 'error',
      from: { path: mod('embeddings') },
      to: { path: mod('catalog'), pathNot: catalogPublicApi },
    },
    {
      name: 'discovery-catalog-public-api',
      severity: 'error',
      from: { path: mod('discovery') },
      to: { path: mod('catalog'), pathNot: catalogPublicApi },
    },
    {
      name: 'discovery-orders-insights-only',
      severity: 'error',
      from: { path: mod('discovery') },
      to: { path: mod('orders'), pathNot: 'order-insights\\.port\\.ts$|orders\\.module\\.ts$' },
    },
    {
      name: 'controller-own-module-only',
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/.*\\.controller\\.ts$' },
      to: { path: '^src/modules/', pathNot: '^src/modules/$1/' },
    },
    {
      name: 'no-cross-module-repositories',
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/' },
      to: { path: '^src/modules/([^/]+)/.*\\.repository\\.ts$', pathNot: '^src/modules/$1/' },
    },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
  ],
  options: { tsConfig: { fileName: 'tsconfig.json' }, doNotFollow: { path: 'node_modules' } },
};
