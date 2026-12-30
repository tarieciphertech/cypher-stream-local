# Cypher Stream Development Guide

## Package manager

This repository is a pnpm workspace. Run commands with pnpm; the root preinstall script intentionally rejects npm/yarn installs.

## Frontend

```bash
pnpm --filter @workspace/cypher-stream typecheck
pnpm --filter @workspace/cypher-stream build
```

Development server:

```bash
pnpm --filter @workspace/cypher-stream dev
```

## Workspace checks

```bash
pnpm typecheck
pnpm build
```

The root build performs TypeScript checks before recursively building workspace packages.

## Environment

Copy `artifacts/cypher-stream/.env.example` to the local environment used by the frontend tooling and set values appropriate for the environment.

`VITE_API_URL` is optional. Empty means the frontend calls the same-origin API paths already used by the prototype.

## Phase 1 workflow

For each refactor:

1. Identify the current behaviour that must be preserved.
2. Move one responsibility at a time.
3. Keep route URLs stable unless the route change is explicitly part of the phase.
4. Type-check the affected workspace.
5. Build the affected workspace.
6. Only then remove confirmed dead code.

## Catalogue and metadata

The public catalogue is database-backed. `artifacts/cypher-stream/src/data.ts` contains TypeScript view types only; it is not a source of title records. The media scanner creates or matches catalogue records from files discovered under `MEDIA_ROOT`, and the public API only exposes published titles whose local video sources are present and readable.

Optional metadata enrichment reads existing, media-backed catalogue records and looks them up against TMDB. It does not seed titles or invent catalogue entries. Configure `DATABASE_URL`, `MEDIA_ROOT`, and `TMDB_API_KEY` in the process environment before running it:

```bash
pnpm --filter @workspace/scripts enrich:catalog:dry
pnpm --filter @workspace/scripts enrich:catalog
```

The dry run does not write database changes or download artwork. Existing curated metadata is preserved; provider metadata fills fields that are currently empty.

Existing databases that previously ran the prototype seed migration can apply the guarded cleanup once, after taking a database backup:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0003_remove_unbacked_prototype_titles.sql
```

The cleanup targets only the known prototype IDs and preserves records with media assets, seasons, or user viewing activity. It is not run automatically by the application.

## Generated API code

Files under `lib/api-client-react/src/generated/` are generated from the API specification. Update the API spec and generation process instead of hand-editing generated operations.
