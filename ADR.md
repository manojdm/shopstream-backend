# Architecture Decision Records — ShopStream

Each record follows **Context → Options → Decision → Tradeoffs**, plus **Evidence** (what we measured or tested) and **Revisit when** (what would make us change it). Numbers come from [`backend/eval/report.md`](backend/eval/report.md), the integration tests, and [`backend/docs/BUILD_LOG.md`](backend/docs/BUILD_LOG.md).

| # | Decision | Brief depth question |
|---|---|---|
| [ADR-1](#adr-1--where-embeddings-live) | Embeddings live in a pgvector side table next to the catalog | ADR #1, SRCH-2 |
| [ADR-2](#adr-2--semantic-vs-keyword-vs-hybrid-ranking) | Hybrid retrieval fused with weighted Reciprocal Rank Fusion | ADR #2, SRCH-1, bonus +5 |
| [ADR-3](#adr-3--embedding-model) | `text-embedding-3-large` shortened to 1536 dimensions | ADR #1 |
| [ADR-4](#adr-4--llm-assisted-query-understanding) | The LLM shapes retrieval; it never generates results | ADR #2 |
| [ADR-5](#adr-5--similar-vs-complement) | Similar = vectors; complement = rules + offline, grounded LLM | ADR #3, DISC-1 |
| [ADR-6](#adr-6--order-placement-boundary) | One transaction, conditional atomic decrement, idempotency keys | ADR #4, ORD-1 |
| [ADR-7](#adr-7--shopping-assistant-architecture) | Assistant tools call the public HTTP API; a server-side gate confirms orders | ADR #5, CHAT-1 |
| [ADR-8](#adr-8--stack-boundaries-and-deliberate-exclusions) | Modular monolith, shared contracts, and what we left out on purpose | ADR #6 |

Status of all records: **Accepted** · 2026-12-01.

---

## ADR-1 — Where embeddings live

**Context.** Every active product needs a vector built from its text, and search has to combine that vector with keyword relevance, category/price/stock filters and product data. The catalog changes (stock every order, text occasionally). Vectors have to stay in step with the text, and reviewers must be able to run everything locally in minutes.

**Options.**

| Option | For | Against |
|---|---|---|
| A. `embedding` column on `products` | Simplest | Ties the table to one model; changing models means rewriting the hot table; every catalog write touches a ~6 KB vector |
| **B. Side table `product_embeddings(product_id, model_key, embedding vector(1536), content_hash)` in the same Postgres** | Vectors, full-text, filters and stock in **one SQL round-trip**; product and its vector share one database (no dual-write drift); model-tagged rows; HNSW index | Postgres does vector work alongside OLTP |
| C. Qdrant / dedicated vector DB | Excellent at 10M+ vectors, rich payload filtering | A second store to keep in sync (outbox/CDC); filters on price/stock duplicated; another container for reviewers |
| D. In-memory index | Zero infra | Lost on restart; no SQL filtering; doesn't scale across instances |

**Decision.** **B.** Postgres 17 + pgvector, HNSW cosine index (`m=16, ef_construction=64`), keyed by `(product_id, model_key)`. Every query filters `model_key = 'openai/text-embedding-3-large@1536'`, so vectors from different models can never be mixed.

Reindex strategy:
- **Change detection:** `content_hash = sha256(model_key + embedding text)`. Re-indexing re-embeds only products whose hash differs. Measured: first run `embedded 37 / skipped 0`, second run `embedded 0 / skipped 37`.
- **Triggers:** background run at startup (the server is ready immediately; `/api/health` shows progress and coverage), a `product.changed` domain event after every committed stock or text change, `POST /api/admin/reindex`, and `pnpm reindex [--full]`.
- **Embedding drift (SRCH-2):** vectors from two models live in different spaces, so cosine scores between them are meaningless. Because every row records its `model_key` and every query filters on it, a model change can't silently corrupt results. It shows up as missing coverage instead. The migration path is blue/green: add a column and HNSW index for the new model, backfill while search keeps reading the old one, switch the constant, then drop the old column. The hash includes the model key, so the backfill touches every product. Partial coverage during a migration degrades gracefully: products without a vector still compete through the keyword lists of the hybrid query (ADR-2).

**Tradeoffs.** We accept Postgres doing ANN work next to transactions; at hundreds of SKUs kNN takes milliseconds, and the planner may even prefer an exact scan. We give up Qdrant's native sparse+dense hybrid and payload indexes. The `VectorIndex` port (`upsert`, `knnByVector`, `knnByProduct`, `coverage`) is the only thing search and discovery see, so swapping the store means writing one adapter.

**Evidence.** `/api/health` reports `coverage: { indexed: 37, total: 37 }`, the model key and circuit state. `\d product_embeddings` shows the HNSW index.

**Revisit when** the catalog passes ~5M vectors, or vector traffic starts to hurt order-write latency. At that point move to a dedicated store behind the same port, fed by an outbox.

---

## ADR-2 — Semantic vs keyword vs hybrid ranking

**Context.** Shoppers describe intent ("something to keep my phone alive on a trip"). Keyword search fails on that kind of phrasing and on typos. Pure vectors are weak on exact identifiers (SKUs, model numbers) and can't say *why* something matched. The brief also requires that an embedding outage degrades search instead of breaking it.

**Options.**
1. Keyword only (`ILIKE` / full-text): explainable, but misses intent.
2. Semantic only: best recall on intent, but opaque, and has nothing to fall back on.
3. Hybrid with score blending (normalize cosine and `ts_rank`, take a weighted sum): the two scales are incomparable, and min-max normalization is unstable on small result sets.
4. **Hybrid with weighted Reciprocal Rank Fusion (RRF).** Fuses *ranks*, so it is scale-free; the standard approach in production hybrid search.

**Decision.** **Option 4, as the default mode (`HYBRID`).** A single SQL statement produces up to four ranked candidate lists (50 candidates each), all under the same hard filters (category, price, stock, not archived):

| List | Source | Weight |
|---|---|---|
| `vec_raw` | kNN on the raw query embedding | 0.70 (0.45 when a rewrite exists) |
| `vec_rw` | kNN on the LLM-rewritten query (ADR-4) | 0.25 |
| `fts` | Postgres full-text: name A > tags B > short description C > description D, **OR**-semantics tsquery (`gift \| someone \| run:*`) so natural sentences still match | 0.25 |
| `trigram` | `pg_trgm` similarity on the name (typos) | 0.05 |

`fused(d) = Σ w_list / (60 + rank_list(d))`, followed by:
- **boosts:** out of stock × 0.80, so it stays visible but below buyable equivalents; LLM soft category × 1.10; soft tag × 1.05.
- **relevance floor:** drop vector-only hits with cosine below `max(0.18, top − 0.22)`, so nonsense queries don't return the whole catalog. Keyword matches are never dropped.
- **exact pin:** an exact SKU or exact name match is placed at rank 1.

Each result exposes its `match` metadata: semantic similarity and rank, keyword rank and stemmed `matchedTerms`, and the boosts applied. The UI uses it to explain the match.

When each mode runs:
- `HYBRID`: the default.
- `SEMANTIC` / `KEYWORD`: on request (used by `/api/search/compare` and the eval).
- `KEYWORD_FALLBACK`: chosen by the server when the embedding call fails. The response is flagged with `fallbackReason`:
  - `EMBEDDINGS_NOT_CONFIGURED`: no API key;
  - `EMBEDDING_TIMEOUT`: the call exceeded 2.5 s;
  - `EMBEDDING_ERROR`: the provider returned an error;
  - `CIRCUIT_OPEN`: after 3 consecutive failures the breaker fails fast for 20 s.

**Evidence (SRCH-1: proving semantic beats keyword).** `pnpm search:eval`, 14 golden queries:

| Mode | Hit@3 | MRR@10 | Fails |
|---|---|---|---|
| KEYWORD | 0.86 | 0.78 | `earbudz` → nothing; `sore legs after a long run` → foam roller at rank 8 |
| SEMANTIC | 1.00 | 1.00 | — |
| **HYBRID** | **1.00** | **0.95** | — (`sore legs…` → rank 3) |

The classic storefront box the brief compares against (`GET /products?q=`, substring on name/tags) is weaker still: for *sore legs after a long run* it returns nothing. `POST /api/search/compare` shows all three side by side for any query. Fallback is covered by `search.int-spec.ts` (failing gateway → HTTP 200, `KEYWORD_FALLBACK`, non-empty results).

**Tradeoffs, honestly.** On this 14-query set, semantic-only scores a higher MRR than hybrid (1.00 vs 0.95). The whole gap is one query: keyword noise moves the foam roller from rank 1 to rank 3 for *sore legs after a long run*. We still default to hybrid, because:
1. **Identifiers.** Embeddings tokenize SKUs and model numbers poorly. On a real catalog, exact-token matching is what makes "SKU-ELEC-002" or "20000mAh" work.
2. **Explainability.** `matchedTerms` tells the shopper (and support) why a result is there.
3. **One code path for degradation.** The fallback is the same keyword lists the hybrid query already runs every request, so it's tested on every search, not only during outages.
4. **Partial index coverage** (ADR-1) degrades to keyword instead of hiding products.

With 14 queries, one rank change moves MRR by 0.05, so we treat the gap as noise to watch rather than a verdict. The weights live in one reviewed constants file, and `search:eval` fails the run if a brief query leaves the hybrid top 3.

**Revisit when** zero-result or low-click queries in `search_events` (logged on every search: mode, fallback reason, results, latency) show keyword noise hurting real traffic. Then lower `fts` toward 0.15, or add a learned re-ranker.

---

## ADR-3 — Embedding model

**Context.** The product is judged on vague-intent queries. Catalog and query text are short. pgvector's HNSW index supports up to 2000 dimensions for `vector`.

**Options.** `text-embedding-3-small` (1536-d); **`text-embedding-3-large` shortened to 1536-d**; `-large` at its full 3072-d; a local model (e.g. via Ollama).

**Decision.** **`text-embedding-3-large` with `dimensions: 1536`.** It is OpenAI's strongest embedding model. Its Matryoshka training means shortening to 1536 keeps most of the quality while staying under the HNSW limit, and halves storage compared with 3072. The model, dimensions and model key are compile-time constants, not env vars, because the column type `vector(1536)` and the eval baseline depend on them.

What we embed: name, category, short description, description, `Good for: <tags>`, and attributes. Price and stock are left out: they change too often and work better as filters and boosts.

**Tradeoffs.**
- **Cost:** about 6× `-small` per token, which is irrelevant here (37 products × ~120 tokens to index; ~10 tokens per query, and repeat queries hit a 500-entry LRU cache).
- **Latency:** an OpenAI round-trip on uncached queries (150–350 ms), bounded by the 2.5 s timeout and the circuit breaker.
- **Vendor dependency:** mitigated by the `EmbeddingGateway` interface, the keyword fallback, and the model-keyed storage (ADR-1).
- **Rejected:** 3072-d needs `halfvec` and shows no gain at this scale; a local model would add infrastructure for reviewers.

**Evidence.** SEMANTIC mode: Hit@3 1.00 and MRR@10 1.00 on all 14 golden queries, including the typo `earbudz` and paraphrases with no word overlap (`keep my phone alive on a long trip` → Portable Charger at rank 1).

**Revisit when** the catalog grows past where 1536-d HNSW recall holds (`ef_search` tuning first), or multimodal search (image → products) arrives. That needs a second model key, which the schema already allows.

---

## ADR-4 — LLM-assisted query understanding

**Context.** Some intent is structured: "gift **under $30** for a coffee lover" has a hard budget that no embedding will enforce. Vague queries also benefit from a catalog-style restatement. The rubric penalizes "search-time-only LLM guessing", so the LLM must not *produce* results.

**Options.**
1. No LLM: misses budgets and categories stated in words.
2. LLM generates or re-ranks the results: high latency, non-deterministic, can invent products.
3. **LLM produces retrieval hints only** (a rewrite, hard filters, soft boosts), validated in code; retrieval stays over indexed embeddings.

**Decision.** **Option 3.** `gpt-4.1-mini` with a strict JSON schema returns `{ rewrittenQuery, hardFilters{minPrice,maxPrice,category}, softBoosts{categories,tags}, isNavigational }`. It runs **in parallel** with the raw-query embedding, results are LRU-cached per normalized query, and code-side guards apply:
- price filters are accepted only if the raw query contains a digit, `$`, "dollar" or "bucks";
- tags not in the catalog's tag set are dropped;
- navigational queries (SKUs, exact names) aren't rewritten;
- any error or timeout → `interpretation: null` and search continues.

The rewrite becomes a second vector list in the RRF (ADR-2), so it adds to the raw query instead of replacing it. The UI shows the interpretation as removable chips; removing one re-runs the search without it.

**Tradeoffs.**
- **Latency.** We planned a 900 ms budget, but measured completions at up to 2.35 s. At 900 ms the coffee-gift query aborted and returned items over $30, so the budget is **3 s**. The understanding step therefore dominates uncached latency. Caching makes repeats instant, and a failed or slow call never blocks results.
- **Ranking cost.** HYBRID+LLM MRR is 0.92 vs 0.95 without it: the rewrite of *USB hub but smaller* pulls the 7-port hub to #1 above the pocket adapter (#2, still top 3).
- **What we get for it:** budgets and categories stated in words become enforced filters. G12 returns only products ≤ $30 (mug pair $24, beans $16.99, filters $6.99).

**Revisit when** latency matters more than structured intent. Next steps would be skipping the rewrite when the query already names a product type, or running the LLM only when the query contains price or category words.

---

## ADR-5 — Similar vs complement

**Context (DISC-1).** *Similar* items are alternatives (earbuds → other earbuds). *Complements* are used together and come from a different product type (earbuds → a power bank). Nearest neighbours in embedding space are, by construction, alternatives, so vectors alone can't produce complements. The brief also asks for a seam where personalization and recently viewed items plug in later without touching order APIs.

**Options.**

| Strategy | Cost | Latency | Testability | Quality |
|---|---|---|---|---|
| Vectors only | free (stored vectors) | ~ms | high | right for similar, **wrong** for complements |
| Rules (tag/category map) | free | ~ms | deterministic | precise but narrow |
| LLM at request time | per view | seconds | poor | broad, can hallucinate |
| **Rules + LLM generated offline and resolved to real products** | one batch run | ~ms (DB read) | deterministic at runtime | broad and grounded |
| Co-purchase ("bought together") | free | ~ms | data-dependent | best signal, but needs order history |

**Decision.**
- **SIMILAR:**
  - kNN on the product's *stored* vector (no API call); same category scores ×1.0, other categories ×0.85;
  - padded by a category fallback (tag overlap + price proximity) so there are always at least 3 items;
  - reasons are written from shared tags.
- **COMPLEMENT:** two sources combined.
  1. **Rules:** 14 seeded `complement_rules`, e.g. `audio → power` "Keeps your earbuds charged on the go", `coffee → filters/grinder/kettle`, `running → hydration/recovery`.
  2. **Offline LLM, grounded:** `pnpm complements:generate` asks the LLM for 3–5 *complementary needs* as search phrases ("portable power bank for phones and earbuds"). Each phrase is **embedded and resolved through the vector index to real products**, so the LLM can never invent a product. Results go into `product_relations` and are regenerated only when the source product's content hash changes.
- **Quality guards:**
  - **substitute penalty:** a same-category candidate's score is scaled by `1 − 0.5·similarity`; above 0.80 similarity it is treated as a substitute and excluded;
  - LLM complements below 0.35 are dropped;
  - cross-category LLM hits need a shared tag or a matching rule;
  - diversity: at most a few items per "tag cluster", so filters, grinder and kettle don't collapse into one slot.
- **Merging:** a `CompositeRelatedItemsProvider` runs every provider registered under one multi-provider token, merges duplicates (reason priority **LLM > co-purchase > rule > vector > category**), excludes the product itself and archived items, scales out-of-stock items by × 0.7, and caches responses for 5 minutes, cleared on `product.changed`.
- **Co-purchase** is already registered: it reads order co-occurrence through `OrderInsightsPort` (pairs seen in ≥ 2 orders) and starts contributing "Often bought together" as order history builds up.

**Tradeoffs.** Rules need curation. The offline LLM job needs a re-run when the catalog changes (cheap, and hash-gated). Precomputing means a brand-new product has rule and vector relations immediately but LLM complements only after the next run. In exchange, product pages never wait on an LLM, results are deterministic at runtime, and every suggestion is a real product.

**Evidence.** The eval run also checks discovery and fails on a regression:
- PRD-001 (earbuds) complements include **PRD-007** (Portable Charger, as in brief Addendum A);
- PRD-005 (pour-over) complements include the kettle, grinder or filters;
- PRD-019 (rain shell) complements exclude the desk lamp, a cross-category false positive caught and fixed during the build.

Live: PRD-001 SIMILAR → ear tips, charger, studio headphones, travel adapter, shower speaker (same-category neighbours) — note the charger appears under both lists, which is acceptable: it is genuinely related *and* complementary. Unit tests: `composite.provider.spec.ts`.

**Revisit when** order volume makes co-purchase significant. Raise its weight, then move to embeddings learned from baskets.

**Sprint 2 seam.** `RelatedItemsContext` already carries `sessionId` and `recentlyViewed`. Personalized or recently-viewed providers are new classes registered on the token: no change to orders, search or the endpoint.

---

## ADR-6 — Order placement boundary

**Context.** Placing an order must validate lines, take stock, snapshot prices and persist the order and its lines. It must be all-or-nothing, never oversell under concurrency, and survive double-clicks and network retries (ORD-1). Stock belongs to `catalog`; orders belong to `orders`.

**Options.**
1. Read stock, check in code, then write: race condition, oversells under concurrency.
2. `SELECT … FOR UPDATE`, then update: correct, but more round-trips, and lock ordering is easy to get wrong.
3. **Conditional atomic `UPDATE … WHERE stock_level >= qty AND status = 'ACTIVE' RETURNING …`** inside one transaction.
4. A reservation table with TTLs: needed for multi-step checkout, overkill for one-shot placement.

**Decision.** **Option 3, inside a single `@Transactional()` service method** (`nestjs-cls` carries the transaction, so `catalog`'s repository joins it without a `tx` parameter leaking through APIs). Orders reach stock only through `InventoryPort`, which dependency-cruiser enforces.

```
BEGIN
  claim Idempotency-Key           INSERT … ON CONFLICT DO NOTHING (if the header is present)
  merge duplicate lines, sort by productId     ← one lock order for everyone: no deadlocks
  for each line: UPDATE products SET stock = stock − q,
                   status = CASE WHEN stock − q = 0 THEN 'OUT_OF_STOCK' ELSE status END
                 WHERE id = $1 AND status = 'ACTIVE' AND stock >= q
                 RETURNING sku, name, image_url, price_cents      ← snapshot from the locked row
  any line failed → collect ALL failures → 409 INSUFFICIENT_STOCK with lines[{requested, available}] → ROLLBACK
  subtotal in integer cents; optional expectedSubtotalCents mismatch → 409 PRICE_CHANGED
  INSERT order (+ order number, retried on collision inside a savepoint) and lines
  attach order to the idempotency key
COMMIT → emit product.changed (reindex, invalidate related cache) and order.placed
```

Defence in depth: `CHECK (stock_level >= 0)` on the table means even a future bug can't store negative stock.

**Double-submit (ORD-1): both layers.**
- **UI:** the button is disabled while the request is pending, and checkout generates one `Idempotency-Key` per cart signature. A retry after a timeout reuses it; editing the cart makes a new one.
- **Server:** `request_hash = sha256(canonical JSON of email + merged lines + source)`.
  - Same key and same body → `200` with the **original** order and `Idempotent-Replayed: true`.
  - Same key, different body → `422 IDEMPOTENCY_KEY_REUSED`.
  - Two requests in flight with the same key: the second blocks on the first's uncommitted key row, then replays its order. If the first rolled back (e.g. a 409), the second proceeds normally.

**View and history.**
- `GET /orders/:ref` accepts the internal UUID or the public order number (`SS-YYMMDD-XXXXX`, Crockford base32: readable aloud, no I/L/O/U). The UI uses the **order number + email**: that's what shoppers see, and a wrong email returns 404 so order numbers can't be probed.
- Lines keep SKU, name, image and unit price snapshots, plus the live `currentProduct` price, so price history stays visible after catalog edits.
- Cancellation (`PLACED → CANCELLED`) locks the order and restocks in one transaction. A second cancel returns 200 unchanged.

**Tradeoffs.** One statement per line keeps the code simple and the 409 complete. A single `UPDATE … FROM (VALUES …)` would save round-trips for 50-line carts. Integer cents everywhere means mapping at the API edge (`priceCents` is authoritative; `price` is for display). We don't reserve stock during checkout; the cart shows stale prices and stock as notices before submit, and the server stays the authority.

**Evidence.** `backend/test/integration/orders.int-spec.ts`, against a real pgvector Postgres via Testcontainers:
- **concurrency:** 20 parallel buyers on 5 units → exactly 5 × 201 and 15 × 409, stock 0, status `OUT_OF_STOCK`;
- **no partial commit:** a valid line plus a short line → 409, the valid line's stock untouched, no order rows;
- **price snapshot:** a price change after ordering leaves the line's price unchanged;
- **idempotency:** replay works and a different body is rejected; two concurrent same-key requests create one order;
- **cancel:** restocks, and a second cancel is a no-op.

**Revisit when** checkout becomes multi-step (payment). Then add `stock_reservations` with a TTL behind the same `InventoryPort.reserve/release`.

---

## ADR-7 — Shopping assistant architecture

**Context.** The assistant must search, inspect, relate and order *through the same APIs as the UI*. The brief scores duplicated business logic as a negative. It must never place an order without explicit confirmation and never state a price or product it didn't get from a tool (CHAT-1). LLM failures must not leave the shopper empty-handed.

**Options.**
1. Tools call domain services in-process: fast, but bypasses validation, error mapping, idempotency and rate limits, and invites drift.
2. **Tools call the public HTTP API over loopback:** literally the same contract the UI uses.
3. A separate assistant service: cleanest isolation, but more deployment for no gain today.

On confirmation: (a) instruct the model in the prompt; (b) **enforce it in server code.**

**Decision.** **Option 2 + (b).**
- **Tools:** `StorefrontApiClient` (typed with `@shopstream/contracts`, 5 s timeout) calls `/api/*`:
  - `searchProducts` → `POST /search/semantic`
  - `getProduct` → `GET /products/:id`
  - `getRelated` → `GET /products/:id/related`
  - `prepareOrder` → live `GET /products/:id` per line; creates a *pending order* in the session, no side effects
  - `placeOrder` → `POST /orders` with `source: ASSISTANT`, `expectedSubtotalCents` from the summary the shopper saw, and `Idempotency-Key` = the pending-order id
  - `getOrder`, `listMyOrders` → the orders endpoints

  The assistant module has **no imports from any domain module**; dependency-cruiser rule `assistant-no-domain` fails the build otherwise. API errors (e.g. 409 stock) go back to the model as structured tool results so it can suggest alternatives.
- **Tool loop:** `gpt-4.1-mini` with tool calling, at most 6 iterations. Tools run **one after another**, not in parallel, so changes to session state (seen products, the pending order) stay ordered.
- **`ConfirmationGate`** (server-side, unit-tested) allows `placeOrder` only if all of these hold:
  1. the id matches the session's pending order and it is awaiting confirmation;
  2. the summary was shown on an **earlier** turn, so the model can't prepare and place in one turn;
  3. the shopper confirmed **this** turn, by the UI *Confirm order* button or an explicit "yes / place it / go ahead", rejected if it contains "wait", "don't", "change"…;
  4. an email is present.

  Changing the order ("make it 2") creates a new pending order, which needs a new confirmation. Because the idempotency key is the pending id, a double "yes" can't create two orders. If the shopper explicitly confirms but the model forgets to call the tool, the server places the pending order itself, through the same gate and API.
- **`GroundingValidator`:** any `PRD-…` id not seen in this session's tool results, or any `$` amount not equal to a live tool price, causes the reply to be replaced with a safe template built from tool data. Product cards, the pending-order card and the placed-order card are rendered from **tool results**, never from model text. Product descriptions are passed as data, not instructions.
- **Session memory:** `assistant_sessions` in Postgres; last 20 turns; 2 h TTL; scoped to the client-generated session id. Nothing is remembered across sessions.
- **Failure:** LLM error or timeout → `degraded: true`, a short apology, and a **real** semantic search on the shopper's message, so they still see actual products. No key → the UI hides the assistant (`/api/health` capabilities) and the API returns `503 ASSISTANT_UNAVAILABLE`. Rate limit: 20 requests/min.

**Tradeoffs.** Loopback HTTP adds ~1–3 ms per tool call and requires `SELF_API_BASE_URL`. The grounding check is conservative: it once replaced a good reply because the model repeated the shopper's "$60" budget, which isn't a catalog price. We accept false positives over a single invented price. Running tools one at a time costs a little latency on multi-search turns.

**Evidence.** Live three-turn run:
1. "gift for a runner under $60" → `searchProducts` → PRD-004, -024, -020, -017, -008;
2. "add the running shorts, my email is ana@example.com" → `prepareOrder` → pending `po_…`;
3. "yes, place it" → `placeOrder` → `SS-261201-ZBR4G`.

Unit tests: `confirmation.gate.spec.ts` (including same-turn prepare+place and "yes but wait"), `grounding.validator.spec.ts`, `assistant.chat.spec.ts`. `pnpm deps:check` is clean.

**Revisit when** the assistant needs streaming (move to SSE on the same orchestrator) or its own scaling, at which point option 3 is just a deploy change, since it already speaks HTTP.

---

## ADR-8 — Stack, boundaries and deliberate exclusions

**Context.** One engineer, a fixed time box, and a rubric that rewards search quality and correct transactions over polish. The code still has to show where Sprint 2/3 plug in.

**Decision.**

| Concern | Choice | Why |
|---|---|---|
| Shape | **Modular monolith** (catalog, embeddings, search, discovery, orders, assistant, admin, health) | One deploy and one database. Boundaries are enforced by `dependency-cruiser`, not convention: catalog is a leaf; orders → catalog only via `InventoryPort`; discovery → orders only via `OrderInsightsPort`; controllers call only their own module; no cross-module repositories; no cycles. Any module can be extracted along an existing port. |
| API | NestJS 11, Express | Standard modules and DI. Nest 12 is out, but `nestjs-zod` supports only ≤ 11, so we pinned rather than drop shared validation. |
| Data | PostgreSQL 17 + pgvector, Drizzle ORM | SQL-first: the hybrid query is one hand-written, typed statement. Native `vector` column type. Migrations are plain SQL. |
| Contracts | `packages/contracts`, zod 4, linked into both apps | One schema validates requests (`nestjs-zod`), generates Swagger, and types the frontend client. API/UI drift becomes a compile error. |
| Errors | RFC 9457 problem+json with stable `code` + `traceId` | The UI switches on `code`, never on message text. Unknown errors become 500 `INTERNAL_ERROR` with no stack in the body. |
| Frontend | Next.js 16 App Router, Tailwind 4, shadcn/ui, TanStack Query, zustand, nuqs | Server components for product and order pages. Search state lives in the URL (shareable, back-button safe). **Caching is off on purpose** (`no-store`, `force-dynamic` on product and order pages) because stock must be live. |
| Repo layout | `backend/` and `frontend/` are separate pnpm projects, both linking `packages/contracts` | Each app installs, builds and deploys alone (the submission asks for `/backend` + `/frontend`). The cost is three `pnpm install`s instead of one; the README quick start covers it. |

**Deliberate exclusions, and the seam left for each.**

| Excluded | Why | Seam |
|---|---|---|
| Auth / accounts | Out of scope for this sprint | Email is the identity; the UI looks orders up by number + email and the API returns 404 on a mismatched email. A JWT guard can replace it without changing order APIs. |
| Payments, tax, shipping | Out of scope | `order_status` extends to `PAYMENT_PENDING`/`PAID`; the idempotency table already takes a `scope` (e.g. `stripe.webhook` deduplication). |
| Server-side carts | Client cart (persisted locally) is enough | Server is authoritative: prices and stock are re-checked at placement, stale-price and stock notices show before submit. |
| Stock reservations during checkout | Single-step checkout | `InventoryPort.reserve/release` → `stock_reservations` with a TTL. |
| Admin merchandising | Separate challenge (StockPulse) | `product.changed` event → automatic reindex and cache invalidation; a `version` column is already on `products` for optimistic locking in admin edits. |
| Learned ranking | Not enough traffic data yet | `search_events` logs every query, served mode, results and latency. |

**Tradeoffs.** A monolith shares one database and one failure domain; the enforced boundaries are what keep it splittable. Pinning versions slightly behind latest favours a stack that works together over novelty. No CI pipeline is committed yet: the quality gates are scripts (`pnpm typecheck`, `lint`, `test`, `test:int`, `deps:check`, `search:eval`), so wiring them into CI is configuration, not code.
