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

## JSON values node

- Added the bundled JSON node to the function canvas through the existing node catalog. Its default example is `{"name":"Example"}`. It uses the shared textarea settings and Values output port to connect to SQL Query, Select, Insert, and Delete. JSON is limited to a flat object with up to 32 identifier-named string, finite number, or boolean values.
- `pnpm build`, `node --check tests/packed.mjs`, and `git diff --check` passed on Node.js 26.15.1 and pnpm 11.25.0. A focused Node integration check started the actual `dist/cli.js dev` server against a temporary consumer, rejected seven invalid JSON inputs through the plan endpoint, tested a bound SQLite insert and rollback, applied generated TypeScript, compiled it with the workspace TypeScript compiler, and executed the generated function to verify a committed row.
- The packed fixture now uses JSON for its generated insert and retains the existing structured Data node checks. No new runtime dependencies or remote provider actions.
- `npm_config_offline=true pnpm test` reached the pack step, where npm 12.2.3 returns a package-keyed JSON object. The test now accepts that format and the earlier array format. Retrying with `npm_config_offline=true npm_config_ignore_scripts=true node tests/packed.mjs` reached consumer installation but failed with ENOTCACHED for undici-types 6.21.0. The complete packed Next.js gate remains pending, along with the physical-device UI check. Next acceptance test — run `pnpm test` in an environment with the fixture dependencies available and confirm JSON-backed writes after Studio removal.
- Reinstalled in the existing PhotoVault workspace from `bragwave-studio-json-e070f7c7.tgz` using `pnpm -C examples/photovault add -D --offline file:../../bragwave-studio-json-e070f7c7.tgz`. Verified the installed catalog includes JSON, its prepare function returns typed values, the installed editor bundle contains the JSON settings, and `examples/photovault/node_modules/.bin/bragwave validate --project examples/photovault` passes. The existing consumer blueprint was preserved.

## Connected JSON values and Drizzle queries

- JSON accepts one object or database Rows output. Incoming object fields merge with the JSON textarea and Extra fields editor, in that order. Connected row arrays appear as the `rows` property. The output can feed another JSON or database Values port. Nested JSON values and null are accepted in the textarea. Existing flat JSON nodes with no fields setting still load. Graph execution follows dependencies, rejects cycles, and ignores canvas positions. JSON-only functions can run without a database.
- Function generation emits ordered named calls to a shared runtime, using Drizzle ORM 1.0.0-rc.6's native Node SQLite driver and parameterized SQL. Named placeholders are bound through Drizzle, including JSON-serialized nested values. The existing single-statement guard, rolled-back Test transaction and normal commit remain. Earlier generated functions retain the shared helper's original signature. The Apply plan includes the direct Drizzle runtime dependency so generated apps can run after Studio is removed.
- Node.js 26.15.1, pnpm 11.25.0, TypeScript 5.9.3, Drizzle 1.0.0-rc.6. The official Node SQLite integration is currently documented under Drizzle's release-candidate version. The driver uses StatementSync.setReturnArrays, which requires Node 22.16 or later on the 22.x line. TypeScript's dependency declaration check is skipped because the RC's declarations reference missing internal builder names; Studio source remains strictly checked.
- `pnpm build`, `node --check tests/packed.mjs`, and `git diff --check` passed. A focused actual CLI run on port 4512 covered Data -> JSON -> Insert -> JSON -> SQL Query -> JSON, nested values, quote-safe SQL bindings, cycle rejection, missing-dependency preview, Test rollback, Apply, generated TypeScript checking, and execution of the generated function with a committed row. A JSON-only test with a nonexistent database file also passed. The optional CLI `--port` lets the packed test run separately from an existing Studio session.
- Packed and installed `bragwave-studio-flow-cffa8f39.tgz` in PhotoVault using `pnpm -C examples/photovault add -D --offline file:../../bragwave-studio-flow-cffa8f39.tgz`, then installed the direct runtime dependency with `pnpm -C examples/photovault add --offline --save-exact drizzle-orm@1.0.0-rc.6`. Installed catalog and JSON merge verified, and installed CLI validation passed. Existing consumer graph and generated files were preserved.
- Repacked as `bragwave-studio-flow-52a7c2df.tgz` and installed with `pnpm -C examples/photovault add -D file:../../bragwave-studio-flow-52a7c2df.tgz`. Verified the installed engine requirement, JSON input metadata, and HTTP responses for the editor bundle and existing PhotoVault graph on port 4512. The offline reinstall needed uncached pnpm metadata. The online retry passed pnpm's supply-chain policy check. Function Apply saves the Drizzle prerelease exactly so later Apply operations reuse it.
- The default packed gate reached Next.js production builds after passing the packed CLI and JSON/Drizzle workflow checks. Turbopack reported no native bindings on Android ARM64. The fixture now uses Next.js's Webpack fallback on Android. After the production Studio build and successful prepack, `npm_config_prefer_offline=true npm_config_fetch_retries=0 npm_config_fetch_timeout=30000 npm_config_ignore_scripts=true node tests/packed.mjs` passed on Android ARM64. Both Next.js production builds and the HTTP/SQLite assertions after Studio removal passed. Physical-device canvas interaction and live provider validation remain pending. Next acceptance test is wiring Query -> JSON -> Query in the PhotoVault browser session, adding an extra field, and applying the preview.

## Live PostgreSQL workflows

- PostgreSQL is the shared function database and the default blueprint database provider. Explicit legacy SQLite and Neon connector selections remain available for existing blueprints. Version 1 function graphs load as version 2 with PostgreSQL links. The server reads DATABASE_URL from the environment or project env files. Globals tests the connection, DB Table creates PostgreSQL tables, and Test executes the unsaved graph in a real transaction with per-node results and errors. Test rolls back writes. Generated run() is asynchronous and commits successful transactions. Data-only and JSON-only flows need no connection.
- Local matrix on Android ARM64 — Node.js 26.15.1, pnpm 11.25.0, npm 12.2.3, TypeScript 5.9.3, PostgreSQL 18.7, postgres 4.3.0, Drizzle ORM 1.0.0-rc.6. Installed PostgreSQL via apt-get install -y postgresql, initialized a local cluster with initdb, and created separate photovault and bragwave_tests databases. The local server listens on 127.0.0.1:55432. PhotoVault's ignored .env.local contains the connection URL. The original SQLite file had one empty items table. Recreated that schema in PostgreSQL and preserved the original file.
- The original CLI rejected the postgres provider. After pnpm build, the actual dev API on port 4515 connected, created the table, ran the existing list workflow, and returned the inserted Example row. A separate psql count confirmed zero rows after Test. The first packed run exposed double-encoded JSON arrays. Binding nested values via client.json fixed the JSONB lookup. Direct runtime checks verified quoted parameters, literal and comment handling, error code 42P01, the 100-row limit and JSON-only execution.
- Reinstalled the packed Studio with npm install --offline --ignore-scripts --no-fund --no-audit -D ../../bragwave-studio-pg-verified.tgz in PhotoVault and applied the updated list function. Verified the installed editor and Test API on port 4501. Bundled the generated function with esbuild and verified a committed row in a disposable PostgreSQL schema. pnpm install --offline --lockfile-only --ignore-scripts, node --check tests/packed.mjs and git diff --check passed.
- PhotoVault node_modules/.bin/tsc --noEmit --incremental false passed. The packed suite initially inherited the installed example's driver and failed the dependency preview assertion. The fixture now removes both drivers before testing dependency installation. With BRAGWAVE_TEST_DATABASE_URL set to the local bragwave_tests database, npm_config_offline=true npm_config_ignore_scripts=true npm_config_fetch_retries=0 npm_config_fetch_timeout=30000 node tests/packed.mjs passed. The test created and removed a unique schema, verified PostgreSQL JSON bindings, failure rollback, legacy graph loading, connection errors, and both Next.js Webpack production builds. HTTP endpoint checks passed after Studio removal, including committed PostgreSQL writes.
- Next acceptance test — use the physical-device browser on port 4501 to connect a SQL Query to JSON, click Test, and inspect the returned rows and the failed-query trace. Remote provider validation remains pending. Tests roll back transactional writes, but PostgreSQL sequences and external effects can persist. The local PostgreSQL server must be running when using PhotoVault.

## Run and save from Studio

- **Run & save** sends the current draft to the authenticated function-project/run endpoint. The shared PostgreSQL runtime reports every node and commits on success, or rolls back the whole transaction on a failed query. **Test** still rolls back. The generated function keeps its normal commit behavior. Neither Studio action saves draft files.
- A focused CLI HTTP check on port 4515 initially returned 404 for run. After pnpm build, the same check passed against the workspace and the installed package. In a disposable schema, Test left zero rows, Run & save committed one, and a subsequent failed run left one. PhotoVault's own items table still had zero rows. Reinstalled with npm install --offline --ignore-scripts --no-fund --no-audit -D ../../bragwave-studio-run.tgz in examples/photovault. node --check tests/packed.mjs and git diff --check passed.
- The older Studio process on port 4500 needs a restart to load the new API. Next acceptance test — save any open draft, restart Studio, click Run & save on the list flow, then use a Select node to read the saved row. Physical-device canvas and remote providers remain unverified.
- The full packed CLI suite passed with BRAGWAVE_TEST_DATABASE_URL targeting bragwave_tests and npm_config_offline=true npm_config_ignore_scripts=true npm_config_fetch_retries=0 npm_config_fetch_timeout=30000 node tests/packed.mjs. It verified token rejection, committed rows visible to a separate read, rollback after a later node failed, both Next.js production builds and HTTP queries after Studio removal.

## Remote PostgreSQL and Neon

- Globals accepts direct and pooled PostgreSQL URLs. Test connection uses the entered URL or the active server configuration. Save connection verifies connectivity and atomically updates DATABASE_URL in the project's .env.local with mode 0600. Studio reads the file on each request. Restart Next.js to reload it. A server override or .env.development.local takes precedence. The shared runtime verifies remote TLS certificates by default, including for sslmode=require.
- The initial CLI POST to database/save returned 404. After pnpm build, the authenticated save and test requests succeeded against the supplied Neon pool with channel binding required. Installed the packed Studio in PhotoVault with npm install --offline --ignore-scripts --no-fund --no-audit -D ../../bragwave-studio-neon.tgz and restarted pnpm -C examples/photovault exec bragwave dev. A read-only SQL Query through function-project/test on port 4500 returned neondb and confirmed public.items is absent. Applied the shared generated runtime for list. PhotoVault node_modules/.bin/tsc --noEmit --incremental false, node --check tests/packed.mjs and git diff --check passed.
- Next acceptance test — in the physical-device browser, open Globals and test the saved connection. Create the items table with name TEXT NOT NULL in DB Table before exercising the list Insert flow. Remote writes and browser interaction remain unverified.
- Full gate passed with BRAGWAVE_TEST_DATABASE_URL targeting local bragwave_tests and npm_config_offline=true npm_config_ignore_scripts=true npm_config_fetch_retries=0 npm_config_fetch_timeout=30000 node tests/packed.mjs. Verified token rejection, file permissions, preservation of unrelated settings and failed-login validation, both Next.js builds, and endpoint checks after Studio removal.

## Next.js JSON APIs

- Studio now creates POST API drafts in .bragwave/apis.json. Each starts with HttpRequest and HttpResponse. The inspector below the canvas builds strict Zod schemas, including nested objects, arrays, required and nullable fields, formats, trimming, and bounds. The test body starts from a generated example. Simple legacy workflows can prefill drafts. Existing function files remain available.
- Generate route previews the Next.js handler and a typed contract. The generated handler uses the existing bounded JSON reader. Direct responses return validated input and have a browser client. One optional PostgreSQL operation can return rows. Those routes require the server's BRAGWAVE_DATABASE_WRITE_TOKEN as a bearer token. Studio Test rolls back database writes.
- The initial GET /api/api-project returned 404. After pnpm add zod@4.6.7 --save-exact --ignore-scripts and pnpm build, the focused CLI test passed for trimming and wrong-type rejection. Installed the packed CLI in PhotoVault with npm install --offline --ignore-scripts --no-fund --no-audit -D ../../bragwave-studio-api.tgz. Started pnpm -C examples/photovault exec bragwave dev on port 4500. Verified the list draft conversion, an example with nested email, tags and an integer minimum, and the Next.js route plan through the installed CLI. No route was applied to PhotoVault.
- The initial packed suite reached the new API tests, then failed the legacy Drizzle install assertion. Moved the database API apply after the legacy dependency preview. Used a disposable PostgreSQL 18.7 instance in the Termux temporary directory for the suite. No remote writes.
- Next acceptance test — on a physical device create an API, edit nested fields, test valid and invalid JSON, apply the route and call it through Next.js. Browser interaction and Neon writes are pending.
- Full gate passed with npm_config_offline=true npm_config_ignore_scripts=true npm_config_fetch_retries=0 npm_config_fetch_timeout=30000 node --env-file=/data/data/com.termux/files/usr/tmp/bw-pg/test.env tests/packed.mjs. Verified two Next.js production builds, real HTTP requests with Studio removed, typed client, invalid JSON, invalid schema, unauthorized requests, and committed PostgreSQL inserts. Studio rollback, route collisions and layout-only changes passed. PhotoVault node_modules/.bin/tsc --noEmit --incremental false, node --check tests/packed.mjs, React server rendering of the schema panel and git diff --check passed.

## Insert mapping and connections

- New API drafts start with separate request and response nodes. Adding Insert to a two-node API wires HttpRequest, PostgreSQL and HttpResponse. Select a connection or either endpoint to disconnect it. The Insert inspector loads live table metadata through authenticated POST /api/database/tables. It shows writable columns, request field choices, and a separate return selection. Mapped inserts use bound values and explicit projections. An empty return selection produces an empty object. Legacy column-list workflows retain their previous behavior.
- The initial CLI metadata request returned 404. After pnpm exec tsc and pnpm build, the focused local CLI check passed for metadata, a trimmed name mapped to db_name, a generated id, an omitted private column, an empty return selection and rollback. Repacked with npm pack --json --ignore-scripts and installed in PhotoVault with npm install --offline --ignore-scripts --no-fund --no-audit -D ../../bragwave-studio-insert.tgz. Restarted pnpm -C examples/photovault exec bragwave dev on port 4500.
- The installed Studio listed 16 writable tables on Neon. Created a uniquely named test table, ran two POST /api/api-project/test requests against Neon, confirmed the selected JSON and empty object, verified zero rows and dropped the test table. React server rendering and event handler checks exercised the Insert wiring, live table choices, mapping, return selection and disconnect. PhotoVault node_modules/.bin/tsc --noEmit --incremental false, node --check tests/packed.mjs and git diff --check passed.
- The first packed run failed with 409 on the invalid mapping fixture because the echo API had already saved the draft. Corrected the base revision and added a disconnected input case.
- Next acceptance test — in the device browser, add Insert, pick a Neon table, map a request field, select return columns, disconnect and reconnect the Values handle, and run Test. Browser interaction remains pending.
- Full gate passed with npm_config_offline=true npm_config_ignore_scripts=true npm_config_fetch_retries=0 npm_config_fetch_timeout=30000 node --env-file=/data/data/com.termux/files/usr/tmp/bw-pg/test.env tests/packed.mjs. Verified metadata access control, invalid mapping diagnostics, both Next.js builds and a committed HTTP insert after Studio removal. The response included only id and db_name, and PostgreSQL retained the private column default.

## PhotoVault Neon connection

- Saved the cloudisy database URL through POST /api/database/save in the ignored .env.local. POST /api/database/test and SELECT current_database() confirmed cloudisy. Restarted Studio with node ./node_modules/@bragwave/studio/dist/cli.js dev after a metadata timeout. POST /api/database/tables returned 200 with no tables, matching the information_schema count. Next check — refresh Insert after the first table is created.

## Responsive API editor

- The API editor shows its own tabs and a back button, with a split action control for Save, Generate, Test and database Run & save. The bottom panel has a pointer and keyboard resize handle and separate settings, test, results and code views. Node settings use Radix Dropdown Menu. CodeMirror renders read-only Zod, SQL, JSON and generated files with copy controls.
- Installed @radix-ui/react-dropdown-menu 2.3.1, @uiw/react-codemirror 4.25.15 and the CodeMirror JavaScript, JSON and SQL language packages with pnpm add -D --save-exact --ignore-scripts. pnpm exec tsc -p studio/tsconfig.json, pnpm build, node --check tests/packed.mjs, PhotoVault node_modules/.bin/tsc --noEmit --incremental false and git diff --check passed.
- The initial DOM check found navigation in the old editor. After the update, the test timed out while inspecting a heading in a hidden view. Scoped the check to the active editor. The served bundle passed jsdom interaction checks at 390 and 1280 pixels for navigation, pointer and keyboard resize, action selection, test request editing view, Zod schema and generated previews. Repacked with npm pack --json --ignore-scripts and installed PhotoVault with npm install --offline --ignore-scripts --no-fund --no-audit -D ../../bragwave-studio-ui.tgz. Restarted node ./node_modules/@bragwave/studio/dist/cli.js dev on port 4500 and repeated the 390-pixel check.
- The initial packed run failed the wrong-password case because the disposable PostgreSQL instance used trust authentication. Enabled SCRAM for loopback connections and reran the suite.
- Next acceptance test — on a physical phone, drag the panel, rotate to landscape, select an Insert field, preview generated code and check scrolling and touch targets. The DOM checks exercise interaction handlers without browser layout.
- Full packed gate passed with npm_config_offline=true npm_config_ignore_scripts=true npm_config_fetch_retries=0 npm_config_fetch_timeout=30000 node --env-file=/data/data/com.termux/files/usr/tmp/bw-pg/test.env tests/packed.mjs. Verified both Next.js production builds and HTTP endpoints after Studio removal. Stopped the disposable PostgreSQL instance.

## Code preview styles under CSP

- Baseline `f7fc6f6` after pulling `main`. CodeMirror was inserting layout and token styles without a nonce, so Studio's content security policy blocked them. Each Studio HTML response now issues a style nonce and passes it to CodeMirror. The policy still rejects unapproved inline styles.
- `pnpm build` passed. Chromium reproduced the original sans-serif text, collapsed whitespace, stacked gutter, and single token color. After the fix, desktop and mobile checks confirmed monospace text, preserved indentation, line-number gutters, and distinct TypeScript and JSON token colors. SQL preview also passed on mobile.
- The packed test checks that the HTML metadata and policy nonce match and that the nonce changes on reload. No remote writes.
- `pnpm test` passed with Node.js 24.22.3 and disposable PostgreSQL 17 with password authentication. The initial trust-auth fixture could not validate the existing wrong-password test. The browser follow-up is a refresh from a newly packed build on a physical phone.
