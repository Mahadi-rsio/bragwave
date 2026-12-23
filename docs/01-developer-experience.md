# 01 • From an existing project to the first upload

Target commands below are interfaces to implement. For local testing install the tarball made by the workspace pack script instead of querying npm for the proposed name.

~~~sh
npm install -D @bragwave/studio
npx bragwave init
npx bragwave dev
~~~

Init locates the workspace or accepts --project, validates Next.js App Router, resolves aliases and detects existing server paths, auth and route collisions. Show the proposed changes first. If multiple apps match, list their actual paths. Respect existing configs. Repeated init on a configured project produces no diff.

Dev prints the actual loopback URL, preferred port 4500, and which local services are available. Support authenticated private port forwarding for Codespaces. Never expose a writable editor on a public port by default.

## First session

1. Open Plugins. Show built-in cards for Better Auth, private storage, PostgreSQL and rate limiting. Each card lists added dependencies, resource requirements and provided operations. Installation selects a pinned plugin. Preview dependency changes before running the project package manager. Show unavailable providers as unavailable.
2. In Resources, reuse a compatible connection or name a new one. Display aliases, environment and readiness. Distinguish configured from tested. Missing values link to setup instructions. Local mode must work without a cloud account.
3. Choose Quick Setup → Private photo upload. Pick a session provider, private storage alias and database. Default to 10 MiB, JPEG/PNG/WebP and 20 requests per authenticated user per minute. Show the editable graph immediately.
4. Use a left node palette, central canvas, selected-node inspector, and bottom diagnostics/test panel. Support keyboard and touch connection via select-output then select-input, undo/redo, zoom-to-error and a narrow-screen list view. Save drafts separately from applied revisions.
5. Show the native Next.js route, SDK method, affected resources, migrations and grouped file changes. Disable Apply on invalid graphs. After Apply, show Use in Your App with a copyable import resolved from the project, request type, expected response and error examples.
6. Test using a signed-in fixture session. Link each trace step to its node and generated symbol. Reopen the project and show drift before rebuilding. Keep secrets, raw files and session cookies out of trace exports.

The UI owns backend configuration only. The following code belongs to the developer or the example fixture. Never insert handlers into arbitrary pages.

~~~ts
import { api } from "@/lib/bragwave/client"

export async function onFileSelected(file: File) {
  const photo = await api.photos.upload({ file })
  return photo.id
}
~~~

Expose the same operations in the CLI. Validate and plan are read-only. Generate applies an approved plan. Test runs fixtures. Deploy defaults to showing a plan. Include useful exit codes and machine-readable diagnostics for CI.
