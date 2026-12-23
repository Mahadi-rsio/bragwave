# 02 • Architecture and compilation

| Boundary | Responsibility |
|---|---|
| apps/studio | React and React Flow editor. Sends typed commands to the local server |
| packages/cli | Project discovery, loopback server, commands, pack and future deployment planning |
| packages/contracts | Versioned graph, plugin descriptors, API types and diagnostic schemas |
| packages/compiler | Pure validation, graph normalization, code emission and source mapping |
| packages/workspace | Filesystem plans, conflicts, atomic file replacement and rollback journal |
| plugins | Trusted build-time contributions with separate runtime templates |
| examples/photovault | Independent Next.js consumer installed from a packed CLI |

Package the editor assets and built-ins with the CLI. Verify the packed artifact outside the monorepo to catch accidentally hoisted dependencies.

## Consumer layout

- .bragwave/blueprints/*.json stores versioned graph intent. plugins.lock.json pins plugin versions. project.json records paths and aliases. source-map.json maps node IDs to symbols, hashes and dependency IDs. Keep secret values and ephemeral trace stores out of version control.
- `[src/]app/api/photos/upload/route.ts` is the generated Next.js Route Handler. `[src/]lib/bragwave/server/generated/` holds server-only workflows and adapters. Keep custom extensions developer-owned. Detect route collisions before generation. Review database migrations separately and preserve applied migrations.
- [src/]lib/bragwave/ contains the generated client, public contracts and typed errors. Respect the detected alias. The browser entry must have no transitive server imports.

## Compilation procedure

1. Parse JSON with explicit schema versions. Limit document size, reject unknown versions and preview migrations. Resolve unique plugin IDs from the lock. Normalize endpoint and SDK names and reject collisions.
2. Resolve typed data, control and resource connections. Every required port must have a source. A producer must run on every path reaching its consumer. For the first version allow one HTTP trigger and an acyclic graph with explicit success response and declared error exits. Event consumers are separate entry points. Treat loops as unsupported.
3. Derive a public operation contract, then generate matching server validation, request serializer, response parser, error union and usage example. Emit static imports and ordinary TypeScript functions. Avoid string evaluation and emitting unescaped identifiers. Format deterministically. Never use layout, random IDs or wall clock time to order code.
4. Generate a node index with stable IDs, file, exported symbol, tests, upstream and downstream IDs. A layout-only edit changes zero TypeScript files. Regenerate dependents only when their inputs change.
5. Stage a diff with original hashes. Canonicalize paths inside the selected root, reject traversal and escaping symlinks. Check hashes again before apply. Preserve developer edits on conflict. Offer compare, export patch or move logic to a custom extension. Never silently adopt edits as new baselines.
6. Journal file operations, validate staged types, apply with rollback for interrupted writes and promote the new manifest last. Track package installation and migrations separately because external side effects cannot be rolled back by file replacement. Remove only unchanged, manifest-owned obsolete files after preview.

Diagnostics must identify graph, node, port, reason and repair. Example — UPLOAD_OWNER_MISSING at persist.ownerId. Connect the verified session user ID. Never infer owner from client input.
