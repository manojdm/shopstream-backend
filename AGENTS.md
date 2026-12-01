# ShopStream API

This folder is the backend repo. Open it as the workspace root.

## Run

```bash
pnpm install
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

The API listens on port 4000. Postgres is `pgvector/pgvector:pg17` on host port 5433. Compose project name is `shopstream`, so the existing `shopstream_pgdata` volume is reused. Copy `.env.example` to `.env` and set `OPENAI_API_KEY` for semantic search and the assistant. An empty key is valid; search then falls back to keywords.

## Layout

- `src/` is the NestJS app. Catalog, embeddings, search, discovery, orders, and health live here.
- `@shopstream/contracts` is the sibling `../packages/contracts` package, linked into this app. Run `pnpm install` there once so its build can resolve `zod`. Scripts build it before `dev`, `build`, and `typecheck`. Do not copy it into this repo. `tsconfig.json` maps `zod` to this app's copy so Nest can emit declarations for the linked package.
- `docker-compose.yml` starts Postgres. `docs/BUILD_LOG.md` is the build record.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm deps:check
```

`pnpm test:int` needs Docker. Do not print `OPENAI_API_KEY`.

The storefront is the sibling `frontend` repo. It calls this API over HTTP. Both apps link the same `../packages/contracts` package. Approved layout exception: these stay separate pnpm workspaces. `plan.md` still describes one root workspace; do not merge them back unless asked.
