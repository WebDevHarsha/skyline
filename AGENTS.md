<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project context

- This is a deliberately small Next.js app for looking up VCT players who used the Operator or played Fade in a selected tournament. Avoid reintroducing unrelated starter UI, assets, or styling dependencies without a concrete need.
- The app uses Next.js 16.4.6, React 19.3.0, and TypeScript. Before changing Next.js code, follow the generated guidance above and consult the installed-version documentation under `node_modules/next/dist/docs/`.
- Main pages: `/operator` and `/fade`; `/` links to both. `app/players-by-usage.tsx` contains the shared client UI.
- Server endpoints: `GET /api/tournaments` discovers VCT tournaments; `GET /api/players?tournamentId=<id>&usage=operator|fade` returns matching players. Keep GRID credentials and all GRID requests on the server.
- `lib/grid-players.ts` queries GRID Central Data for VALORANT tournaments and series, then GRID Series State for player usage. Operator matches are based on recorded Operator kills; Fade matches are based on the selected character. Only finished series are counted.
- Series inspection is intentionally bounded (at most 100 series / 20 pages per tournament, with up to three series-state requests in parallel). The response's `truncated` field indicates that the series limit may have prevented a complete scan. Do not present a bounded result as guaranteed exhaustive.
- Put the GRID key in the local, untracked `.env.local` file as `GRID_API_KEY=...`. The server sends it in the `x-api-key` header on GraphQL POST requests; never expose or commit the key.
- Useful checks: `npm test`, `npm run lint`, and `npm run build`. Start locally with `npm run dev`; the app normally serves at `http://localhost:3000`.

## Key files

- `app/operator/page.tsx`, `app/fade/page.tsx`: page entry points.
- `app/players-by-usage.tsx`: shared tournament picker and player list.
- `app/api/tournaments/route.ts`, `app/api/players/route.ts`: server API routes and input/error handling.
- `lib/grid-players.ts`: GRID GraphQL access, tournament/series lookup, matching, caching, and result limits.
- `lib/grid-players.test.mjs`: tests for player extraction and matching.
- `README.md`: local setup and usage.

## GRID resources

- [Getting started overview](https://portal.grid.gg/documentation/api-documentation/getting-started/overview) — API access and general concepts.
- [API documentation](https://docs.grid.gg/public/documentation/api-documentation) and [API reference](https://docs.grid.gg/public/documentation/api-reference).
- [Central Data Feed overview](https://docs.grid.gg/public/documentation/api-documentation/static-data/central-data-feed-api-overview) and [static-data quick start](https://docs.grid.gg/public/documentation/api-documentation/static-data/data-feed-quick-start-guide).
- [In-Game Data quick start](https://docs.grid.gg/public/documentation/api-documentation/in-game-data/live-data-feed-quick-start-guide), [getting data for a series](https://docs.grid.gg/public/documentation/api-documentation/in-game-data/getting-data-for-a-series), and [Series State](https://docs.grid.gg/public/documentation/api-documentation/in-game-data/series-state).
- [GraphQL Playground](https://docs.grid.gg/public/documentation/graphql-playground) for exploring available schemas and queries; access requires an authorized API key.
