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
