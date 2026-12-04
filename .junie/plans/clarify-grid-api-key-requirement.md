---
sessionId: session-261204-114329-syrp
---

# Requirements

### Goal
Replace the tournament analysis page with a very plain local viewer for `val/events_2748743_grid.jsonl.zst`, so the user can inspect the event data itself.

### Scope
- Show parsed JSONL envelopes as simple, readable JSON with basic loading and missing-file/error feedback; avoid adding dashboard styling or analysis features.
- Read the dataset from the separate GRID starter repository, defaulting to `../stl-hackathon-2026-grid-starter` and allowing `STL_DATA_DIR` to point to a different checkout location.
- Keep the viewer local to the user/team; do not publicly deploy it or otherwise redistribute compressed or decompressed dataset content.
- Do not inspect `.env.local`, require `GRID_API_KEY`, or copy the data into this project.
- Remove the previous tournament selection, Ascent Operator analysis, and their GRID API integration.

# Technical Design

### Current Implementation
`app/page.tsx` currently fetches `/api/tournaments` and `/api/ascent-operator` to display tournament-scoped Operator results. Those route handlers in `app/api/tournaments/route.ts` and `app/api/ascent-operator/route.ts` use the server-side `GRID_API_KEY` flow in `lib/grid.ts`. `lib/grid.ts` handles GRID API requests and ZIP/JSONL parsing, but does not decode the requested Zstandard (`.zst`) file. The named dataset is not present in the local project tree. The linked starter repository's README documents one JSON envelope per JSONL line and requires keeping data files outside the app repository; the existing App Router route handlers provide a server-side API pattern to follow.

### Proposed Changes
Add a server-side reader for the exact known dataset path, using `STL_DATA_DIR` (with the sibling starter checkout as its default), a Node-compatible Zstandard decoder, and JSONL parsing. Return a bounded batch of envelopes with an offset for a simple “Load more” control; the route must not accept arbitrary filesystem paths or expose local paths in errors. Replace `app/page.tsx` with a minimal viewer that renders each envelope in a plain `<pre>` block, and update page metadata and remove the current custom page styling. Retire the obsolete tournament routes, `lib/grid.ts`, and its old tests. Keep all dataset content external to this repository and make no GRID network requests.

### Data Flow
```mermaid
graph LR
  Page[Plain JSON viewer] --> Route[Local events route]
  Route --> Reader[Read sibling data file]
  Reader --> Decoder[Zstd and JSONL decoder]
  Decoder --> Route
  Route --> Page
```

# Testing

### Validation Approach
- Unit-test the JSONL reader and Zstandard decoding with small fixtures; verify missing-file and malformed-data responses are clear and do not reveal local paths.
- With the starter checkout available, confirm the route reads `val/events_2748743_grid.jsonl.zst`, returns envelopes in file order in bounded batches, and supports loading subsequent batches.
- Run the project lint and production build; verify the page works without `GRID_API_KEY` and the old tournament controls/results are gone.

# Delivery Steps

### * Step 1: Add a local Zstandard/JSONL event reader
The app API can return ordered envelopes from the external starter checkout without copying the dataset into this repository.
- Add `lib/grid-events.ts` to resolve the exact `val/events_2748743_grid.jsonl.zst` path from `STL_DATA_DIR`, defaulting to the sibling starter repo.
- Add a server-side Zstandard decoder and JSONL parser that reads envelopes in order and returns bounded batches for an offset/limit request.
- Add `app/api/events/route.ts` following the existing App Router route-handler pattern, with clear missing-file, decode, and parse errors.
- Add `lib/grid-events.test.mjs` with focused tests for parsing, ordering, batching, and error handling using small fixtures.

### Step 2: Replace the tournament UI with the plain event viewer
The home page displays the selected file's raw event envelopes and no longer depends on GRID API credentials or tournament analysis.
- Replace the tournament selector, scan controls, player filter, and results table in `app/page.tsx` with a basic event list using `<pre>` and a minimal “Load more” control.
- Update the title and description in `app/layout.tsx`; remove unused custom styles from `app/globals.css`.
- Remove `app/api/tournaments/route.ts`, `app/api/ascent-operator/route.ts`, `lib/grid.ts`, and obsolete `lib/grid.test.mjs` coverage.
- Run lint and build, and verify the viewer against the separate starter checkout when it is available; keep all dataset files outside the project repository.