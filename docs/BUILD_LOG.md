# ShopStream build log

Source of truth: `plan.md`. Each step records files, the real verify output, and any deviations.

## Layout — two repos

The user asked for a frontend repo and a backend repo. The shared root workspace is gone.

**What moved**

- `packages/contracts` is copied into `backend/packages/contracts` and `frontend/packages/contracts`. Each repo builds `@shopstream/contracts` itself. The two copies must stay identical.
- `docker-compose.yml` and the API env live in `backend/`. Compose `name: shopstream` keeps the existing `shopstream_pgdata` volume.
- `API_INTERNAL_URL` lives in `frontend/.env`. Scripts load `.env` from their own folder.
- `tsconfig.base.json`, `.nvmrc`, and `.editorconfig` are copied into both folders.
- This log lives at `backend/docs/BUILD_LOG.md`.

**Why:** each folder has to install and run without the root `package.json`, Turbo, or `pnpm-workspace.yaml`.

**Left at the parent:** `plan.md` and `submission.md`.

## Step 15 — Shopping assistant (diagnosis)

**Root cause**

`GET /api/health` reports `capabilities.assistant=true` (OpenAI key is set and the LLM gateway is up). `POST /api/assistant/chat` is not implemented: there is no `AssistantModule`, it is not imported by `AppModule`, and the route returns 404 `NOT_FOUND`. The panel never calls the chat API. `frontend/src/features/assistant/assistant-panel.tsx` `go()` handles both suggestion chips and the composer, and it navigates away: order-like text goes to `/orders`, everything else to `/search?q=…`. The sheet also renders two close buttons (the shared `SheetContent` close control plus a header `X`).

```
curl -s localhost:4000/api/health | jq '.capabilities'
# {"semanticSearch":true,"queryUnderstanding":true,"assistant":true}

S=$(uuidgen | tr A-Z a-z); curl -s -X POST localhost:4000/api/assistant/chat \
  -H 'content-type: application/json' \
  -d "{\"sessionId\":\"$S\",\"message\":\"What goes with my earbuds?\"}" | jq '{status,code,detail}'
# status 404, code NOT_FOUND, detail "The requested resource does not exist."
```

## Step 15 — Shopping assistant

**Commit:** `feat(assistant): tool-calling chat over public API with confirmation gate`

**Fix.** `AssistantModule` is registered on `AppModule`. `POST /api/assistant/chat` runs the §12 tool loop (gpt-4.1-mini, max 6 iterations) through `StorefrontApiClient` loopback HTTP. Sessions persist in `assistant_sessions`. `ConfirmationGate` allows `placeOrder` only after the summary was shown on an earlier turn and the shopper confirms. `GroundingValidator` replaces a reply that cites an unknown product id or a price that did not come from a tool result. LLM failure returns `degraded: true` plus a real semantic search, and does not redirect. The panel sends chips and the composer to the chat API, keeps one close button, and is full width below the `sm` breakpoint.

**Deviations**

- Tool calls run one after another so session mutations (seen products, the pending order) stay ordered. The plan snippet uses `Promise.all`.
- When the shopper's message is an explicit confirmation and the model does not call `placeOrder`, the server places the pending order. The idempotency key is the pending id, so a second yes cannot create another order.
- The HTTP unit test mounts `ZodValidationPipe` only. `ZodSerializerInterceptor` stays on `AppModule`; constructing it without `Reflector` throws.
- On a phone the sheet's `data-[side=right]:w-3/4` was winning over `w-full`. The panel now sets `data-[side=right]:w-full!`.

**Verify**

```
cd backend && pnpm exec jest --testPathPatterns assistant
# Test Suites: 3 passed, 3 total
# Tests:       12 passed, 12 total

cd backend && pnpm deps:check
# no dependency violations found (156 modules, 463 dependencies)

S=8983cb59-0708-415d-97da-56d3d1c86442
# turn 1 "I need a gift for a runner under $60"
# {"reply":"<grounded template listing the five products>","tools":["searchProducts"],"products":["PRD-004","PRD-024","PRD-020","PRD-017","PRD-008"],"pending":null,"placed":null}
# turn 2 "add the running shorts, my email is ana@example.com"
# {"tools":["prepareOrder"],"products":["PRD-004"],"pending":"po_ed36f52c-e9b7-42e2-ad28-031f5678d451","placed":null}
# turn 3 "yes, place it"
# {"tools":["placeOrder"],"pending":null,"placed":"SS-261201-ZBR4G"}
```

Turn 1's reply was replaced by the grounding template because the model quoted the $60 budget, which is not a catalog price. Tools and product ids were still the search results.

Browser, dark theme, URL stayed `/` (no `/search` redirect), one Close button. At 1440px a suggestion chip produced a user bubble, "Searched “runner”", and mini cards; the composer message prepared an order and Confirm order placed `SS-261201-FTB8Y`. At 375px the panel measured 375px wide; New chat then "What goes with my earbuds?" produced a reply and product cards. On `/products/PRD-001`, "Ask AI about this" opened the panel and "What goes well with Wireless Earbuds Pro?" sent as a chat message and received a complement reply.

## Step 16 — Production polish

**Commit:** `fix(storefront): ground matches and tighten the production layout`

**What changed**

- `matchedTerms` drops stopwords and returns at most three stemmed lexemes that appear in the product. The card line uses those, or the strongest interpretation tag when none matched, and stays hidden when empty.
- Interpretation chips show at most four, filters first. The rewritten query is muted text ("Showing results for …"), not a chip, and tags that repeat that phrase are omitted.
- LLM complements below 0.35, and cross-category LLM hits with no shared tag and no rule, are dropped. A copied phrase reason is replaced with that product's own short description. Related cards use the short description as the subtitle and the reason once.
- Product art maps jackets, shirts, socks, and caps to different glyphs and adds a second shape per product.
- Home shows Popular now above a snap-scrolling Recently viewed rail. The hero hint is a placeholder. Search no longer has a second input. Orders lookup is a centered card. Order detail has a header, line rows, summary, and a placed banner.

**Verify**

```
cd backend && pnpm exec jest --testPathPatterns 'search-result.mapper|composite.provider'
# Test Suites: 2 passed, Tests: 7 passed

cd backend && pnpm test
# Test Suites: 17 passed, Tests: 41 passed

cd backend && pnpm lint && pnpm deps:check && pnpm typecheck
# lint clean
# no dependency violations found (157 modules, 465 dependencies cruised)
# tsc clean

cd frontend && pnpm test && pnpm exec tsc --noEmit
# Test Files 3 passed, Tests 6 passed
# tsc clean
```

Live, before Postgres stopped:

```
POST /api/search/semantic "gift for someone who runs"
# rewrittenQuery "gifts for runners"
# PRD-004 matchedTerms ["gift","run"]
# PRD-008 matchedTerms ["gift","run"]
# PRD-017 matchedTerms ["run"]

GET /api/products/PRD-019/related?type=COMPLEMENT
# ids ["PRD-018"]  (PRD-006 absent)
# short "Be seen on dark runs"
# reason "Increase visibility and safety in low-light conditions."

GET /api/products/PRD-001/related?type=COMPLEMENT
# ["PRD-015","PRD-007","PRD-014"]

GET /api/products/PRD-005/related?type=COMPLEMENT
# includes PRD-027, PRD-026, PRD-025
```

Browser, light, 1440px: hero input value was empty and the placeholder rotated; Popular now sits above Recently viewed; the search sort control read "Best match"; `/orders` title is Orders · ShopStream and the find form is a card with one line of help. The page search box is the header field.

**Not run.** `pnpm test:int`, `pnpm search:eval`, and Lighthouse. Docker's overlay filesystem is read-only (`unlinkat ... read-only file system`) and the host data volume is full (about 2.4Gi free). `shopstream-postgres` is marked for removal and port 5433 refuses connections. The API exits in `OrdersModule.onModuleInit` with `ECONNREFUSED 127.0.0.1:5433`, so a production build could not be scored against a live catalog.

## Step 13 — Design system and core storefront

**Commit:** `feat(frontend): design system and core storefront journeys`

**Files:** `frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`, `frontend/src/app/page.tsx`, `frontend/src/app/providers.tsx`, `frontend/src/app/{search,products,cart,checkout,orders}/**`, `frontend/src/features/{cart,catalog,search,discovery,orders,assistant}/**`, `frontend/src/components/layout/**`, `frontend/src/lib/stores/**`, `frontend/next.config.ts`.

**Verify:**

```
pnpm --filter frontend typecheck && pnpm --filter frontend lint && pnpm --filter frontend test
# all exit 0
# vitest: Test Files 2 passed, Tests 4 passed
# vitest still prints the configLoader ESM warning; the run passes

Browser, light and dark, 1280 and 375:
# Home: "Describe it. We'll find it.", intent chips, shop-by-need, categories, popular grid
# Search "gift for someone who runs": 12 results, Running Shorts — Navy first, interpretation chips
# PDP PRD-004 → Add selected to cart → drawer shows shorts, bottle, roller, subtotal $97.97
# Checkout shopper@example.com → /orders/SS-261201-9996F?email=…&placed=1
# My orders lists SS-261201-9996F, Placed, those three names, $97.97
# Cancel → status CANCELLED, reason "Changed my mind"
# PRD-004 stock 54 after place, 55 after cancel

OPENAI_API_KEY= pnpm --filter backend start
# health capabilities semanticSearch false, queryUnderstanding false, assistant false
# banner: "Smart search is temporarily limited — showing keyword matches."
# search badge: "Keyword fallback", 12 results for the same query
# API restored afterwards: semanticSearch true, coverage 37/37
```

**Deviations:**
- Next.js 16.4.6 refuses to boot when `partialPrefetching` is set and `cacheComponents` is false (`partialPrefetching requires cacheComponents`). Catalog and order pages have to show live stock, so `cacheComponents` stays off, `partialPrefetching` is removed, `apiFetch` uses `cache: 'no-store'`, and the product and order pages export `dynamic = 'force-dynamic'`.
- A cart line also keeps `currency` and `imageUrl`. Those are display hints next to the plan's `productId`, `name`, `unitPriceCents`, `quantity`, and `tags`. The server is still the price authority at checkout.
- `/` and `⌘K` go to `/search`. The `SearchCommand` overlay, email typo hints, and the Search Lab link are step 14. The assistant button opens prompt links that search the catalog; the chat loop is step 15.
- Zustand persist selectors must return a stable snapshot. `recently-viewed` filters the id list in `useMemo` instead of inside the selector, which otherwise loops (`getServerSnapshot should be cached`).

## Step 12 — LLM query understanding and grounded complements

**Commit:** `feat(search,discovery): llm query understanding and grounded complements`

**Files:** `backend/src/modules/search/query/query-understanding.ts`, `query-understanding.service.ts`, `understanding.prompt.ts`, `search.service.ts`, `backend/src/modules/discovery/complement-generator.service.ts`, `backend/src/cli/generate-complements.ts`, `backend/src/modules/admin/admin.controller.ts`, `backend/eval/report.md`, `frontend/src/lib/api/endpoints.ts`.

**Verify:**

```
pnpm --filter backend typecheck && pnpm --filter backend lint && pnpm deps:check
# all exit 0
# ✔ no dependency violations found (130 modules, 385 dependencies cruised)

pnpm --filter backend exec jest --testPathPatterns "query-understanding|composite" --no-coverage
# Test Suites: 2 passed, Tests: 6 passed

pnpm complements
# generated 37 / skipped 0

docker exec shopstream-postgres psql -U shopstream -c \
  "select product_id, related_product_id, reason from product_relations where product_id in ('PRD-001','PRD-005') order by product_id, score desc"
# PRD-001 → PRD-007, PRD-014, PRD-011
# PRD-005 → PRD-025, PRD-026, PRD-029, PRD-037, PRD-028

curl -s -X POST localhost:4000/api/search/semantic -H 'content-type: application/json' \
  -d '{"query":"gift under $30 for a coffee lover","limit":5}' \
  | jq '{tookMs, interpretation: .interpretation.filters, ids: [.results[] | {productId, price: .product.price}]}'
# tookMs 2350
# filters maxPrice 30, category null
# PRD-029 $24, PRD-028 $16.99, PRD-027 $6.99, PRD-021 $19.99
# every price is <= $30

pnpm search:eval
# KEYWORD     0.86  0.78  G10 G13
# SEMANTIC    1.00  1.00  —
# HYBRID      1.00  0.95  —
# HYBRID+LLM  1.00  0.92  —
# exit 0. G12 HYBRID+LLM top 3: PRD-029, PRD-028, PRD-027
```

**Deviations:**
- `SEARCH.understandingTimeoutMs` is 3000, not 900. At 900ms the chat completion aborted (`APIUserAbortError`) and the coffee-gift query came back with `interpretation: null` and prices above $30. The same query at a longer budget returned `maxPrice: 30` in 2096ms. 3000ms matches the slowest successful call seen here (2350ms). One eval query, "morning coffee ritual", still aborted at 3000ms; search continued with `interpretation: null` and the golden check still passed.
- Price filters from the model are applied only when the raw query matches `/\d|\$|dollar|bucks/i`. Unknown boost tags are dropped. A navigational result does not rewrite the query.
- `POST /admin/complements/generate` returns `{ generated, skipped }` with HTTP 202. That body is not in `@shopstream/contracts`; the frontend client types it locally.

## Step 11 — Frontend scaffold

**Commit:** `chore(frontend): next scaffold, api client, providers`

**Files:** `frontend/**` (Next.js app, shadcn primitives, `src/lib/api/client.ts`, `src/lib/api/endpoints.ts`, `src/app/providers.tsx`), `pnpm-lock.yaml`.

**Verify:**

```
pnpm --filter frontend typecheck && pnpm --filter frontend lint && pnpm --filter frontend test
# all exit 0
# vitest: Test Files 1 passed, Tests 2 passed
# vitest prints a configLoader warning about ESM syntax in vitest.config.ts; the run still passes

pnpm dev
# frontend Ready on http://localhost:3000
# backend successfully started

curl -s -o /dev/null -w '%{http_code}' http://localhost:3000
# 200
# browser: title "Create Next App", heading "To get started, edit the page.tsx file."

curl -s http://localhost:3000/api/health
# 200 {"status":"ok","db":"up","capabilities":{"semanticSearch":true,"queryUnderstanding":true,"assistant":true}, ... coverage indexed 37 total 37}
# the same JSON renders in the browser at /api/health
```

**Deviations:**
- `create-next-app@16.4.6` adds `cacheComponents`, `partialPrefetching`, and a Turbopack CSS loader. Those stay, and the `/api` rewrite is added on top. The loader is what applies Tailwind while `next dev` uses Turbopack.
- The template also wrote `frontend/pnpm-workspace.yaml`. That made `pnpm` inside `frontend` an empty workspace, so `@shopstream/contracts` could not resolve and `shadcn init` failed. The file is removed; the root workspace owns the app.
- shadcn 4.23.1 installs `class-variance-authority`, `tw-animate-css`, `@base-ui/react`, `cmdk`, `next-themes`, `sonner`, `shadcn`, and `cn`. `command` also adds `input-group`. The app is wrapped in `TooltipProvider` because the tooltip primitive requires it.
- `@types/node` is `22.19.3`. The template's `^20` does not satisfy vitest 5.1.2's peer range.
- The template layout typed `children` as `LayoutProps<'/'>`, which Next generates under `.next` only after a build. The layout uses `{ children: React.ReactNode }` so `tsc --noEmit` passes on a clean tree.
- shadcn set `--font-sans: var(--font-sans)`, which does not point at the Geist variable. It now points at `--font-geist-sans`.
- Health and the admin reindex body are not in `@shopstream/contracts`. `HealthReport` and `ReindexResult` live beside the client. `generateComplements` returns the JSON body as `unknown` until step 12 defines that response. `placeOrder` also reports whether `Idempotent-Replayed` was `true`.

## Step 10 — Discovery

**Commit:** `feat(discovery): similar + complement providers`

**Files:** `backend/src/modules/discovery/**`, `backend/src/app.module.ts`.

**Verify:**

```
pnpm --filter backend typecheck && pnpm --filter backend lint
# both exit 0

pnpm deps:check
# ✔ no dependency violations found (123 modules, 355 dependencies cruised)

pnpm --filter backend exec jest --testPathPatterns src/modules/discovery --no-coverage
# Test Suites: 1 passed, Tests: 3 passed

curl -s "localhost:4000/api/products/PRD-001/related?type=COMPLEMENT" \
  | jq '[.complement[] | {productId, reason, source}]'
# PRD-015, PRD-007, PRD-014 — all RULE. PRD-007 is present.

curl -s "localhost:4000/api/products/PRD-005/related" \
  | jq '{similar: [.similar[].productId], complement: [.complement[].productId]}'
# similar: PRD-025, PRD-029, PRD-026, PRD-027, PRD-028, PRD-034
# complement: PRD-027, PRD-026, PRD-025, PRD-037, PRD-029
# includes PRD-025, PRD-026, PRD-027

curl -s "localhost:4000/api/products/PRD-001/related" \
  | jq '{similarHasSelf: ([.similar[].productId] | index("PRD-001")), complementHasSelf: ([.complement[].productId] | index("PRD-001"))}'
# both null

curl -s "localhost:4000/api/products/PRD-001/related?type=SIMILAR" \
  | jq '[.similar[].productId]'
# PRD-014, PRD-007, PRD-009, PRD-011, PRD-010, PRD-016
# includes PRD-009, PRD-010, PRD-014
```

**Deviations:**
- A tag cluster is the candidate's first tag that the source product does not already have, otherwise the category. Shared tags such as `coffee` would otherwise collapse filters, grinder, and kettle into one cluster and drop a required complement.
- The category fallback always runs for SIMILAR and is used to pad toward `limit`. If diversity would leave fewer than 3 items, the next ranked candidates fill up to 3.
- The response cache key is `(productId, type, limit)`. The plan names `(productId, type)`; limit is included so a limit of 3 does not get served as a cached limit of 6.
- `LlmComplementProvider` reads `product_relations` and returns nothing. The table is empty until step 12.

## Step 9 — Hybrid search

**Commit:** `feat(search): hybrid RRF search, fallback, eval harness`

**Files:** `backend/src/modules/search/**`, `backend/src/cli/search-eval.ts`, `backend/src/cli/search-eval-main.ts`, `backend/eval/report.md`, `backend/src/app.module.ts`, `backend/src/modules/catalog/catalog.reader.ts` (`list`), `backend/test/integration/search.int-spec.ts`.

**Verify:**

```
pnpm --filter backend typecheck && pnpm --filter backend lint
# both exit 0

pnpm deps:check
# ✔ no dependency violations found (110 modules, 303 dependencies cruised)

pnpm --filter backend test -- rrf tsquery relevance business-boost
# Test Suites: 9 passed, Tests: 15 passed

pnpm --filter backend test:int -- search
# Test Suites: 1 passed, Tests: 1 passed
# pour-over → 200 KEYWORD_FALLBACK EMBEDDING_ERROR, results non-empty

pnpm search:eval
# KEYWORD   0.86  0.78  G10 G13
# SEMANTIC  1.00  1.00  —
# HYBRID    1.00  0.95  —
# HYBRID+LLM 1.00  0.95  —
# exit 0. G1–G3 are rank 1 in HYBRID. No weight or seed changes.

curl -s -X POST localhost:4000/api/search/semantic -H 'content-type: application/json' \
  -d '{"query":"wireless listening for commuting","limit":3,"interpret":false}' \
  | jq '{searchMode, ids: [.results[].productId]}'
# HYBRID, ids PRD-001, PRD-010, PRD-009

OPENAI_API_KEY= pnpm --filter backend start
# same curl: HTTP 200, searchMode KEYWORD_FALLBACK, fallbackReason EMBEDDINGS_NOT_CONFIGURED
# ids PRD-001, PRD-019, PRD-010
```

**Deviations:**
- The eval process boots `AppModule`. A search-only context has no `TransactionHost`, and `CatalogReader` needs it. `INDEX_ON_STARTUP` is set false before Nest loads so the eval process does not also reindex.
- `interpret: true` is accepted and returns `interpretation: null`. Query understanding is step 12, so HYBRID+LLM matches HYBRID in this run. Noted in `backend/eval/report.md`.
- An empty keyword fallback returns `results: []`. The response contract has no `suggestions` field, so the prose suggestion list is not added.

## Step 8 — AI gateways and embeddings indexing

**Commit:** `feat(embeddings): openai gateway, pgvector index, startup reindex`

**Files:** `backend/src/config/constants.ts`, `backend/src/common/circuit-breaker.ts`, `backend/src/infrastructure/ai/**`, `backend/src/modules/embeddings/**`, `backend/src/modules/health/**`, `backend/src/modules/admin/**`, `backend/src/cli/reindex.ts`, `backend/src/cli/reindex-main.ts`, `backend/src/app.module.ts`, `backend/test/integration/orders.int-spec.ts` (FakeEmbeddingGateway override).

**Verify:**

```
pnpm --filter backend typecheck && pnpm --filter backend lint
# both exit 0

pnpm deps:check
# ✔ no dependency violations found (91 modules, 244 dependencies cruised)

pnpm --filter backend test -- circuit-breaker embedding-text fake-embedding
# Test Suites: 5 passed, Tests: 7 passed

pnpm --filter backend test:int -- orders
# Test Suites: 1 passed, Tests: 6 passed

pnpm reindex
# embedded 37 / skipped 0
pnpm reindex
# embedded 0 / skipped 37

docker exec shopstream-postgres psql -U shopstream -c "select count(*), min(vector_dims(embedding)) from product_embeddings"
# 37 | 1536

curl -s localhost:4000/api/health | jq
# status ok, db up
# capabilities semanticSearch/queryUnderstanding/assistant true
# embedding provider openai, modelKey openai/text-embedding-3-large@1536, circuit CLOSED
# coverage indexed 37, total 37
# indexing state IDLE, done 37, total 37
```

**Deviations:**
- `pnpm reindex` sets `INDEX_ON_STARTUP=false` before Nest loads. The CLI and `onApplicationBootstrap` would otherwise both queue a stale reindex, and the command would print the second pass (`embedded 0`) after the first pass had already written the rows.
- `EmbeddingsModule` imports `DatabaseModule`. The reindex CLI does not boot `AppModule`, so the global database provider has to be imported on this path.
- Indexing reads product text with the Drizzle pool instead of `CatalogReader`. The reader depends on `TransactionHost`, and startup/CLI reindex runs outside a request. The content hash still follows §8.3.
- `knn` leaves out `ARCHIVED` products. Storefront search should not return them.
- `GET /api/health` includes `indexing.done` and `indexing.total`. §7.3 asks for those fields; the sample JSON only showed `state`.
- `EmbeddingGateway.circuitState()` is extra so health can report `CLOSED` / `OPEN` / `HALF_OPEN`.
- Order integration tests now `overrideProvider(EMBEDDING_GATEWAY).useClass(FakeEmbeddingGateway)`.
- `POST /api/admin/reindex` is implemented with the admin token guard. Complement generation stays in the later step that owns that job.

## Step 7 — Orders module

**Commit:** `feat(orders): transactional placement, idempotency, view, list, cancel`

**Files:** `backend/src/common/hashing.ts`, `backend/src/modules/orders/*`, `backend/src/app.module.ts`, `backend/test/jest-int.json`, `backend/test/utils/pg-container.ts`, `backend/test/integration/orders.int-spec.ts`.

**Verify:**

```
pnpm --filter backend typecheck && pnpm --filter backend lint
# both exit 0

pnpm deps:check
# ✔ no dependency violations found (65 modules, 157 dependencies cruised)

pnpm --filter backend test -- order-number
# Test Suites: 2 passed, Tests: 3 passed (order-number + money)

pnpm --filter backend test:int -- orders
# Test Suites: 1 passed, Tests: 6 passed

curl -s -X POST localhost:4000/api/orders \
  -H 'content-type: application/json' \
  -H 'Idempotency-Key: 11111111-1111-1111-1111-111111111111' \
  -d '{"customerEmail":"ana@example.com","lines":[{"productId":"PRD-001","quantity":1},{"productId":"PRD-007","quantity":1}]}' \
  | jq '{orderNumber, subtotal, lines: [.lines[].name]}'
# orderNumber SS-261201-E647F, subtotal 124.98, lines Wireless Earbuds Pro + Portable Charger 20K

curl -s -X POST localhost:4000/api/orders -H 'content-type: application/json' \
  -d '{"customerEmail":"ana@example.com","lines":[{"productId":"PRD-023","quantity":50}]}'
# HTTP 409
# type https://shopstream.dev/problems/insufficient-stock
# code INSUFFICIENT_STOCK, lines[0].available 3 (PRD-023, requested 50)
```

**Deviations:**
- `FakeEmbeddingGateway` does not exist until step 8, so the integration app boots `AppModule` (database, catalog, orders) without `overrideProvider(EMBEDDING_GATEWAY)`. The five order cases do not call an embedding provider. The override will be added when the token exists.
- Orders emit the string `product.changed` instead of importing the catalog event constant. dependency-cruiser allows the orders module to import only `inventory.port.ts` and `catalog.module.ts` from catalog.
- The integration Jest transform matches `.ts` only, so ts-jest does not try to compile `@shopstream/contracts` `dist/*.js`.
- The concurrency case uses `Promise.all`. supertest fulfills on HTTP 409, so counting status codes is the same assertion as `Promise.allSettled` (5×201, 15×409, stock 0, `OUT_OF_STOCK`).
- Order-number retry runs in a nested Drizzle transaction, which Postgres treats as a savepoint. A unique violation would otherwise abort the outer stock transaction. The collision path was not hit (about 33M numbers per day).

## Step 6 — Catalog module

**Commit:** `feat(catalog): product list, detail, suggest, inventory port`

**Files:** `backend/src/modules/catalog/*`, `backend/src/common/money.ts`, `backend/src/common/money.spec.ts`, `backend/src/app.module.ts`, `packages/contracts/src/product.ts` (`SuggestQuery`, `SuggestResponse`).

**Verify:**

```
pnpm --filter backend typecheck && pnpm --filter backend lint
# both exit 0

pnpm --filter backend test -- money
# Test Suites: 1 passed, Tests: 2 passed

pnpm deps:check
# ✔ no dependency violations found (56 modules, 122 dependencies cruised)

curl -s "localhost:4000/api/products?category=HOME&q=coffee&pageSize=5" | jq '{total, ids: [.items[].id], facets}'
# total 6, five HOME coffee ids, facets HOME count 6

curl -s localhost:4000/api/products/PRD-001 | jq '{id, name, price, stockLevel}'
# PRD-001, Wireless Earbuds Pro, 79.99, 45

curl -s -i localhost:4000/api/products/PRD-999 | grep -E "HTTP|problem|PRODUCT_NOT_FOUND"
# HTTP/1.1 404 Not Found
# Content-Type: application/problem+json
# code PRODUCT_NOT_FOUND
```

**Deviations:**
- `SuggestQuery` / `SuggestResponse` were added to contracts. §13 defines the route but not the body; the response is `{ items: [{ id, name }] }` (at most 8).
- `%`, `_`, and `\` in a keyword query are escaped before `ILIKE`, so a literal percent sign does not match every name.
- Category facet counts use the same filters except the selected category, so the sidebar can still show the other categories.
- `GET /products/:id` returns 404 for `ARCHIVED` as well as missing ids. §6 says archived products are hidden from the storefront.

## Step 5 — Seed data

**Commit:** `feat(db): seed catalog and complement rules`

**Files:** `backend/src/infrastructure/database/seed/products.data.ts`, `complement-rules.data.ts`, `golden-queries.ts`, `backend/src/cli/seed.ts`, `backend/src/cli/reset.ts`.

**Verify:**

```
pnpm db:seed
# seeded 37 products, 14 rules

docker exec shopstream-postgres psql -U shopstream -c "select count(*), sum(stock_level) from products" -c "select id, name from products where search_tsv @@ to_tsquery('english','coffee')"
# count 37, sum 1940
# PRD-005, PRD-025, PRD-026, PRD-027, PRD-028, PRD-029

# second seed (idempotent): seeded 37 products, 14 rules
# complement_rules count 14; PRD-037 stock 0, status OUT_OF_STOCK
# reset.ts dropped public + drizzle; migrate + seed restored 37 products
```

**Deviations:** None. Anchor copy is verbatim from §15.0. `search_tsv` is not written on upsert because it is a generated column. `reset.ts` also drops the `drizzle` schema so the next migrate reapplies.

## Step 4 — Database schema and migrations

**Commit:** `feat(db): schema, extensions, migrations`

**Files:** `backend/drizzle.config.ts`, `backend/src/infrastructure/database/database.module.ts`, `backend/src/infrastructure/database/schema/*`, `backend/src/app.module.ts` (CLS transactional plugin + `DatabaseModule`), `backend/drizzle/0000_extensions.sql`, `backend/drizzle/0001_init.sql`, `backend/drizzle/meta/*`.

**Verify:**

```
pnpm db:migrate
# [✓] migrations applied successfully!

docker exec shopstream-postgres psql -U shopstream -c "\dx" -c "\d products" -c "\di product_embeddings*"
# extensions: citext 1.6, pg_trgm 1.6, pgcrypto 1.3, vector 0.8.7
# products.search_tsv: tsvector GENERATED ALWAYS AS (setweight(...immutable_array_to_string...)) STORED
# checks: products_price_nonneg, products_stock_nonneg
# indexes: products_search_tsv_gin, products_name_trgm (gin_trgm_ops), products_tags_gin, products_cat_status, products_price
# product_embeddings_hnsw index present (SQL: USING hnsw ("embedding" vector_cosine_ops) WITH (m=16,ef_construction=64))

pnpm --filter backend typecheck && pnpm --filter backend lint
# both exit 0
```

**Deviations:** None. `0001_init.sql` includes `STORED`, `gin_trgm_ops`, both product checks, and the HNSW `WITH` clause.

## Step 3 — Backend scaffold

**Commit:** `chore(backend): nest scaffold, logging, errors, validation`

**Files:** Nest app under `backend/` (CLI 11.0.24, then pinned deps). Removed generated `app.controller.ts`, `app.service.ts`, `app.controller.spec.ts`, and `test/app.e2e-spec.ts`. Added `src/main.ts`, `src/app.module.ts`, `src/config/env.ts`, `src/common/errors/domain-error.ts`, `src/common/filters/problem-details.filter.ts`, `src/common/interceptors/request-id.interceptor.ts`, `src/common/request-id.ts`, `.dependency-cruiser.cjs`. Exported `StockIssue` type from contracts.

**Verify:**

```
pnpm --filter @shopstream/contracts build
# tsc exit 0

pnpm --filter backend typecheck
# tsc --noEmit exit 0

pnpm --filter backend lint
# eslint "{src,test}/**/*.ts" exit 0
```

**Deviations:**
- Nest CLI 11 scaffolded `module: nodenext`. Set `module: commonjs` and `moduleResolution: node` so decorator metadata and the §0 CommonJS build still hold.
- `useBodyParser` exists only on `NestExpressApplication`, so `bootstrap` is typed as that. The call itself matches §19.4.
- Domain modules and `ClsPluginTransactional` are not imported yet. §19.4 says to add modules as each step lands; `DatabaseModule` is step 4.
- pnpm kept `^` on packages that the Nest template already ranged. Core Nest packages and `typescript` are pinned exactly (`11.2.12`, `5.9.3`).
- `@typescript-eslint/no-explicit-any` is `error` (the template turned it off). Backend Prettier `printWidth` is 110 to match the root config.
- `RequestIdInterceptor` sets `x-request-id` on successful responses (§7.1). The filter only covers error bodies.

## Step 2 — Shared contracts package

**Commit:** `feat(contracts): shared zod schemas`

**Files:** `packages/contracts/package.json`, `packages/contracts/tsconfig.json`, `packages/contracts/src/{common,product,search,related,order,assistant,index}.ts`.

**Verify:**

```
pnpm install
# Done in 1.7s using pnpm v10.34.9

pnpm --filter @shopstream/contracts build
# tsc -p tsconfig.json  (exit 0)

ls packages/contracts/dist/index.d.ts
# packages/contracts/dist/index.d.ts
```

**Deviations:** `pageOf` is constrained with `z.ZodType` instead of `z.ZodTypeAny`. Zod 4.6.7 does not export `ZodTypeAny` (grep of the installed package found no matches). Extra `export type` aliases were added for schemas the runbook defined but did not re-export (`SearchMode`, `OrderLine`, `ChatHistory`, and the rest of the same pattern).

## Step 1 — Root workspace

**Commit:** `chore: workspace, docker, env`

**Files:** `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `docker-compose.yml`, `.env.example`, `.gitignore`, `.nvmrc`, `.prettierrc`, `.editorconfig`, `docs/BUILD_LOG.md`. Copied `.env.example` → `.env` (gitignored). `pnpm-lock.yaml` from install.

**Verify:**

```
pnpm install
# Done in 5.8s using pnpm v10.34.9
# devDependencies: husky 9.1.7, lint-staged 17.6.3, prettier 3.10.1, turbo 2.11.13, typescript 5.9.3

pnpm db:up
# Image pgvector/pgvector:pg17 pulled
# Container shopstream-postgres  Healthy

docker exec shopstream-postgres psql -U shopstream -c "select 1"
#  ?column?
# ----------
#         1
```

**Deviations:** Docker Desktop's VM was not running (`no route to host` to `192.168.65.7:2375`). Quit and relaunched Docker Desktop; engine 24.0.7 then answered. `OPENAI_API_KEY` left empty in `.env` — not in the environment. Corepack's pnpm 12 shim was broken; used the §19.1 global install of pnpm 10.34.9.

## Prerequisites (§19.1)

| Check | Result |
|---|---|
| Node | v26.12.1 (`>= 22.12`; Node 26 is allowed by §3) |
| pnpm | corepack shim was broken (`Cannot find module …/pnpm/12.15.0/bin/pnpm.cjs`). Installed `pnpm@10.34.9` with `npm i -g pnpm@10.34.9` as §19.1 specifies. |
| jq | jq-1.7.1-apple |
| Docker | Docker Desktop installed; daemon was down (`docker info` API error). Launched Docker.app and waited for the daemon. |
| OpenAI key | Not present in the environment or common shell files. `.env` will be created from `.env.example` with an empty `OPENAI_API_KEY` until a key is provided. Semantic indexing (step 8) cannot pass without it. |

## UI v2 — tokens, shell, cards, home

**Commits:** `feat(frontend): cool high-contrast design tokens`, `feat(frontend): denser shell, cards, and home`

**Verify:** `pnpm typecheck && pnpm lint && pnpm test` in `frontend/` (exit 0). `pnpm typecheck && pnpm test` in `backend/` (exit 0). Home in the browser, dark: violet mark, “Smart search” pill, 36px headline, rotating placeholder, intent chips. Header search stays hidden while the hero search is on screen.

**Not in these commits:** product-page buy box, checkout summary, dense order rows, complement quality guard, Lighthouse.
