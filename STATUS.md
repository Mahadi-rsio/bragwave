# Implementation record

The current Studio starter uses Health Check, Text Stats, and Text Transform. Text Transform builds a Next.js route from a two-edge workflow authored in React Flow. Photo Upload is retired from the current catalog. The upload milestones below record the previous prototype.

- [x] A • Packed CLI and v1 private-upload validator
- [ ] B • Generated Next.js upload and typed client. The local fixture is working. Real session and database adapters are pending.
- [ ] C • Visual workflow. Text Transform supports editable connections, dependency preview, and apply. General-purpose wiring and traces are pending.
- [ ] D • Independent Next.js app with real local auth and PostgreSQL. The app builds after uninstalling Studio.
- [ ] E • SaaS features
- [ ] F • Release checks

## First implementation session · 2026-12-23

- Baseline `5b7ad71` with the MVP changes in the working tree.
- Tested on Node.js 24.22.3, pnpm 11.25.0, npm 11.19.1, TypeScript 5.9.3, Next.js 16.5.3, React 19.3.1 and sharp 0.35.6.
- Commands included `pnpm install`, `pnpm build`, `pnpm pack`, `pnpm test`, `node --check studio/studio.js` and `git diff --check`. The test installs the tarball outside the tool repository, checks both App Router layouts, validates an unchanged second init, rejects invalid ports and file conflicts, exercises editor preview and apply over HTTP, and uninstalls Studio before building and running PhotoVault.
- Runtime checks cover signed-out and production-fixture rejection, development sign-in, size enforcement, invalid images, and a successful upload with private bytes and owner metadata. The first production check exposed a hostname mismatch between the browser origin and Next.js's synthesized request URL. The route now uses the request host for direct local serving and supports an explicit origin behind a proxy.
- The journal rolls back handled write failures. Automatic interrupted-write recovery, provider verification, and deployment are pending. No remote writes or provider operations were performed.

Next acceptance test — install a real local Better Auth session and PostgreSQL adapter in PhotoVault, upload with its browser cookie, verify the owner row, sign out, and confirm another upload returns 401.


## Plugin workflow update · 2026-12-23

- Baseline `0d98f00` with local workspace and editor changes.
- React Flow 12.12.1, React 19.3.1, and esbuild 0.28.2 are bundled into the packed editor. The generated app only needs the selected plugins' runtime packages.
- The packed integration test covers discovery from a workspace root, Sharp installation through Photo Upload, Zod preview and installation through Health Check, and both generated routes running after Studio is removed.
- Dependency install currently supports npm and pnpm. Package manager mutations are separate from generated-file rollback. Plugin removal, custom plugin loading, and persistent canvas layout remain pending.
- `TMPDIR=/workspace/scratch pnpm test` passed. A headless Chromium check rendered five upload nodes and four edges, selected Health Check, and displayed the Zod dependency preview.


## Text Stats plugin · 2026-12-23

- Baseline `2ffd6c6` with local changes. Text Stats adds a stateless Next.js route, bounded JSON input, shared Zod contracts, and a typed client. The React Flow node and usage example come from the plugin catalog.
- The packed test selects Text Stats alongside Health Check, checks that Zod is installed once, exercises the generated client, and checks invalid and oversized inputs. A focused compile check generated only Text Stats from a standalone blueprint using the `src/app` layout.
- No external provider is needed and no remote writes were performed.
- `TMPDIR=/workspace/scratch pnpm test` passed after the plugin was registered. Next acceptance test for the upload roadmap remains a browser upload backed by Better Auth and PostgreSQL.

## Connectable Text Transform · 2026-12-23

- Baseline `0402a33` with local changes. React Flow captures a two-edge text workflow. The compiler validates it and emits the selected uppercase or lowercase operation. The starter now uses Health Check and the example home page works with any selection.
- Photo Upload was removed from the built-in catalog, templates, and demo. Older blueprint filenames still load, and existing upload files and package dependencies are retained.
- `TMPDIR=/workspace/scratch pnpm test` passed. The packed test rejects invalid connections, verifies that rewiring changes the generated code, and calls the resulting Next.js route after Studio is removed. Headless Chromium verified mouse and touch drags and previewed the connected workflow.
- No remote writes or external provider actions. The next graph acceptance test is connecting independently reusable nodes across plugins with compatible ports.

## Shared database connector

- Baseline `217f2d4` with local changes. The Database Connector emits one server-only query interface for the provider selected in the blueprint. Database Check and Database Notes declare and share that resource. Studio rejects a missing connector, an unknown provider, and unexpected database settings in the blueprint.
- SQLite uses Node's built-in driver. Neon PostgreSQL uses `@neondatabase/serverless@1.2.2`. Neither Apply nor the generated connector applies schema migrations. Database Notes emits a reviewable SQL file.
- Headless Chromium verified the shared resource, provider setting, and Neon package preview. A focused compile check confirmed that database modules do not enter the generated client.
- A live Neon connection and remote schema remain unverified. The next acceptance test is an authorized Neon sandbox run that applies the notes schema and uses the same generated check, create, and find functions.
- `TMPDIR=/workspace/scratch pnpm test` passed on Node.js 24.22.3 and Next.js 16.5.3. The Neon adapter built in a packed consumer. After switching to SQLite and uninstalling Studio, the production Next.js fixture checked connectivity, inserted and read a record through the shared connector, and confirmed the persisted row directly from SQLite.

## Extension Manager and Function Canvas

- Working tree builds on the existing shared database prototype. New blueprints use version 2. Studio opens supported version 1 blueprints as editable drafts and writes the upgrade only on Apply.
- Text Schema is bundled and uses Studio-rendered text, number, and switch controls. Its saved output is selected in Validate Text settings. The compiler validates one typed function chain and emits the Zod schema, route, and client. Canvas-only moves leave generated files unchanged.
- Headless Chromium verified schema settings save, mouse and touch wiring, draft reload, and code preview. Studio also rejects stale on-disk blueprints during preview and apply.
- PostgreSQL schema introspection, Drizzle generation, migrations, and third-party extension installation are outside this release. No external services or remote writes were performed.
- `TMPDIR=/workspace/scratch pnpm test` passed on Node.js 24.22.3 and Next.js 16.5.3. The packed fixture exercised legacy migration, invalid bindings and edges, coordinate-only diffs, the generated typed client, input limits, and Next.js runtime after Studio removal. The existing SQLite/Neon build regression checks also passed. The next acceptance test is using one PostgreSQL table model in both Insert Row and Find Row workflows.

## Mobile canvas interaction

- Baseline `79cd8b2`. Node selection previously switched mobile layouts to Functions, which hid the graph. Selection now keeps the Canvas active and places the inspector directly below it on phones. The mobile tabs stay accessible while scrolling.
- An empty canvas offers a connected Text Transform starter. It reuses an existing Text Schema when available. The case operation can be switched in place, preserving the node ID and edges.
- A headless Chromium check at 412 CSS pixels used touch press and release to select a node. It verified that the canvas retained all four nodes, confirmed the inspector stayed on Canvas, switched case without changing the three edges, generated a preview, and reloaded the saved draft.
- No remote writes. Next mobile acceptance test is a physical-device session that edits an existing schema binding and applies the resulting preview.
- A second mobile Chromium check covered adding nodes in the Functions tab, returning to Canvas, and dragging all three edges. Canvas refits after React Flow measures a resized or newly visible viewport.
- `TMPDIR=/workspace/scratch pnpm test` passed with the viewport fix in place.

## Studio dashboard and extension tabs

- Baseline `79cd8b2`, including the local mobile canvas fix. Rebuilt the editor with strict TypeScript, React 19.3.1, shadcn/ui registry components, Tailwind CSS 4.3.5, and Zustand 5.1.1. React Flow remains the workflow canvas.
- Workflow, Extensions, and Changes have separate dashboard views. The catalog lists Text Schema and Database Connector. Each opens in its own editor tab and saves its configuration explicitly. Database Check and Database Notes remain standalone server functions. Generated blueprint and runtime formats are unchanged.
- `TMPDIR=/workspace/scratch pnpm test` passed for the packed CLI, the two database adapter builds, and the generated Next.js endpoints. The TypeScript and asset build also passed after the final tab and field-renderer adjustments.
- No remote writes or live database operations. Next UI acceptance test is review and apply from a real phone using an existing workspace.
- Headless Chromium at desktop and phone widths verified the extension catalog, opening independent tabs, settings retained across tabs, saving the database and schema draft, node selection without hiding the canvas, preview, and draft reload. `pnpm install --frozen-lockfile` passed.

## Database workflow and schema removal

- Baseline `a59cba8`. Database Connector exposes a read-only connection check and an Add database step shortcut. Save Text to Database consumes validated text, emits reviewable SQL, and shares the SQLite or Neon connector. The generated write route requires a server-configured bearer token.
- The Extensions editor can remove an unused schema. The code plan removes only unmodified schema files recorded by Studio. Bound schemas and locally edited generated files are protected.
- `TMPDIR=/workspace/scratch pnpm test` passed. The packed fixture checked a real SQLite connection, generated the Neon build, applied deletion with an edit-conflict check, and proved authorized validated text persisted in SQLite. Invalid input and unauthorized requests produced no rows.
- `pnpm build` passed after the final UI adjustments. Live Neon remains unverified. Studio did not run external migrations or push changes.

## Global SQLite and function tabs

- Baseline `e42d5c2`. Replaced the old Extension and workflow interface with Functions, Globals, and DB Table. New function tabs show one shared SQLite resource. Data and Query use typed ports for named values and the database binding.
- DB Table previews additive CREATE TABLE SQL. The explicit Create table action preserves existing tables. Test executes queries in a rolled-back SQLite transaction and reports each data/query result. Normal generated calls commit successful work.
- Generated functions live in `[src/]lib/bragwave/functions` and share a SQLite helper. They use a separate generation manifest. The previous blueprint, generated files, and data remain available, including through the legacy CLI.
- Direct Node SQLite checks verified bind parameters, single-statement enforcement, Test rollback, and normal commit. Headless Chromium on a phone-sized viewport created a table, opened a function tab, wired SQLite, tested a query, and applied a generated TypeScript file.
- No remote writes or external migrations. The next acceptance test is creating and running a data-bound function on a physical phone.
- `TMPDIR=/workspace/scratch pnpm test` passed on Node.js 24.22.3 and Next.js 16.5.3. The packed fixture verified two generated functions share one SQLite helper, committed a row through the generated Next.js fixture after Studio removal, and read it through the second function.

## Node definition pipeline

- Baseline `03c863c`. Bundled nodes declare controls, input and output ports, validation, and build behavior through `defineNode`. A shared settings panel renders the controls below the canvas. Add node lists Data, SQL Query, Select, Insert, and Delete. Initial positions use available grid slots.
- The packed integration suite passed with structured insert, select, and guarded delete tested against SQLite through Studio, including missing values and invalid delete conditions. Headless Chromium on a phone viewport verified the dropdown, Select settings controls, database connection, Test, and TypeScript generation.
- `pnpm build` passed after unifying Data output handling, and a focused compile check verified that boolean values bind correctly in the shared pipeline. No remote writes. The next acceptance test is registering an additional bundled node without changing Studio's settings renderer.
