---
sessionId: session-261204-114329-syrp
---

# Requirements

### Goal
Replace the tournament analysis page with a very plain local viewer for `val/events_2748743_grid.jsonl.zst`, so the user can inspect the event data itself.

### Scope
- Show parsed JSONL envelopes as simple, readable JSON with basic loading and missing-file/error feedback; avoid adding dashboard styling or analysis features.
- Fetch the exact dataset at runtime from the starter repository's public raw GitHub URL; do not save it to disk or copy it into this project.
- Keep the viewer local to the user/team; do not publicly deploy it or otherwise redistribute compressed or decompressed dataset content.
- Do not inspect `.env.local`, require `GRID_API_KEY`, or copy the data into this project.
- Remove the previous tournament selection, Ascent Operator analysis, and their GRID API integration.

# Technical Design

### Current Implementation
`lib/grid-events.ts` currently reads the dataset from a local sibling checkout using `STL_DATA_DIR`, so it cannot display anything until the user obtains a local copy. The user clarified that the site should fetch the public file at runtime instead. The linked starter repository's README documents one JSON envelope per JSONL line; the existing App Router route handler provides a server-side pattern for exposing decoded batches without saving the compressed file.

### Proposed Changes
Replace the local-file reader with a server-side fetch of the exact known raw GitHub URL, then use a Node-compatible Zstandard decoder and JSONL parsing to return a bounded batch for the existing “Load more” control. Do not write the compressed or decoded dataset to disk; do not accept arbitrary URLs or filesystem paths. Keep the existing minimal `<pre>` viewer and make no GRID API requests.

### Data Flow
```mermaid
graph LR
  Page[Plain JSON viewer] --> Route[Local events route]
  Route --> Fetch[Fetch public raw GitHub file]
  Fetch --> Decoder[Zstd and JSONL decoder]
  Decoder --> Route
  Route --> Page
```

# Testing

### Validation Approach
- Unit-test the JSONL reader and Zstandard decoding with small fixtures; verify missing-file and malformed-data responses are clear and do not reveal local paths.
- With the starter checkout available, confirm the route reads `val/events_2748743_grid.jsonl.zst`, returns envelopes in file order in bounded batches, and supports loading subsequent batches.
- Run the project lint and production build; verify the page works without `GRID_API_KEY` and the old tournament controls/results are gone.

# Delivery Steps

### ✓ Step 1: Add a local Zstandard/JSONL event reader
The app API can return ordered envelopes from the external starter checkout without copying the dataset into this repository.
- Add `lib/grid-events.ts` to resolve the exact `val/events_2748743_grid.jsonl.zst` path from `STL_DATA_DIR`, defaulting to the sibling starter repo.
- Add a server-side Zstandard decoder and JSONL parser that reads envelopes in order and returns bounded batches for an offset/limit request.
- Add `app/api/events/route.ts` following the existing App Router route-handler pattern, with clear missing-file, decode, and parse errors.
- Add `lib/grid-events.test.mjs` with focused tests for parsing, ordering, batching, and error handling using small fixtures.

### ✓ Step 2: Replace the tournament UI with the plain event viewer
The home page displays the selected file's raw event envelopes and no longer depends on GRID API credentials or tournament analysis.
- Replace the tournament selector, scan controls, player filter, and results table in `app/page.tsx` with a basic event list using `<pre>` and a minimal “Load more” control.
- Update the title and description in `app/layout.tsx`; remove unused custom styles from `app/globals.css`.
- Remove `app/api/tournaments/route.ts`, `app/api/ascent-operator/route.ts`, `lib/grid.ts`, and obsolete `lib/grid.test.mjs` coverage.
- Run lint and build, and verify the viewer against the separate starter checkout when it is available; keep all dataset files outside the project repository.

### ! Step 3: Fetch and verify the requested dataset
Make the local viewer fetch and display the exact event file at runtime, without saving a copy.
- Replace the filesystem source in `lib/grid-events.ts` with a fixed fetch to the public raw GitHub URL; do not accept arbitrary URLs or write the data to disk.
- Verify the remote file is accessible, the local route returns parsed events, and the website renders them.