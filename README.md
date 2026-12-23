# Bragwave

Bragwave Studio is a local-first tool that generates Next.js Route Handlers, runtime schemas, and browser-safe TypeScript clients from visual blueprints.

Start with [START-HERE.md](START-HERE.md) and check [STATUS.md](STATUS.md) for the first acceptance test.

- [Product brief](Bragwave-Studio-V3-Master-Prompt.md)
- [Developer experience](docs/01-developer-experience.md)
- [Compiler architecture](docs/02-compiler.md)
- [Plugin SDK](docs/03-plugin-sdk.md)
- [Archived PhotoVault runtime design](docs/04-photovault.md)

## Run the Studio example

Use Node.js 22 or newer and pnpm 11 for Studio. The example in `examples/photovault` uses its own npm lockfile.

```sh
pnpm install --frozen-lockfile
pnpm pack
cd examples/photovault
npm ci
npm install --no-save ../../bragwave-studio-0.1.0.tgz
npx bragwave init
npx bragwave dev
```

Open the exact loopback URL printed by Studio.

1. In **Extension Manager**, click **Add Text Schema**. Keep the input field named `text`, set its maximum length, and click **Save settings**. **Preview schema** shows the Zod code before saving.
2. In **Functions**, add **Text input**, **Validate Text**, **Uppercase** or **Lowercase**, and **JSON response**. In **Validate Text settings**, choose the saved schema output.
3. In **Canvas**, connect the four nodes in that order. Use **Generate Code → Preview changes → Apply** to write the route, schema, and client. On a phone, use the Extensions, Functions, and Canvas tabs to move between panels.

- **Health Check** generates `GET /api/bragwave/health` and the typed `api.health.check()` client.
- **Text Stats** generates `POST /api/bragwave/text-stats` and the typed `api.textStats.analyze({ text })` client.
- **Text Transform** generates `POST /api/bragwave/text-transform` and the typed `api.textTransform.run({ text })` client.

Start Next.js in another terminal from `examples/photovault`.

```sh
npm run dev -- --hostname 127.0.0.1
```

```sh
curl -sS http://127.0.0.1:3000/api/bragwave/text-transform \
  -H 'Content-Type: application/json' \
  -d '{"text":"Hello world"}'
```

The uppercase path returns `{"text":"HELLO WORLD"}`. The lowercase path returns `{"text":"hello world"}`. The generated routes run independently after Studio is stopped or removed. Run `pnpm test` from the repository root to exercise a packed installation and production build.

New projects store extension instances, function settings, typed edges, and layout in the version 2 `.bragwave/blueprint.json`. Studio stores the draft in the current browser until Apply writes it to the workspace. Studio still reads older blueprints, including `.bragwave/upload.json`, and converts the existing text operation into an editable v2 draft. Photo Upload has been retired from the catalog. Existing upload routes, adapter files, and project dependencies stay on disk. Regeneration updates the public Studio client to expose the current plugins.

## Extension author contract

Import the TypeScript contract with `import type { ExtensionManifest } from '@bragwave/studio/extensions'`. A manifest declares a version, fields, preview actions, and typed outputs. Studio renders the declared controls and resolves Function references by extension instance ID and output ID. The bundled Text Schema extension publishes a `text-input-schema` output. Studio can install and run only its bundled extensions in this release.

## Shared Database Connector

Open **Existing integrations**, select **Database Connector**, and choose a provider before applying. Select **Database Check** or **Database Notes** to see how separate plugins use the same connector. Both operations use the same server-only module and exported `query` function. The connector emits no public API.

| Provider | Set in the Next.js server environment |
| --- | --- |
| SQLite | `BRAGWAVE_SQLITE_PATH` points to a writable SQLite file. Requires Node.js 22.13 or newer. |
| Neon PostgreSQL | `DATABASE_URL` contains your Neon connection string. Studio installs `@neondatabase/serverless` when needed. |

Apply previews the selected driver and dependencies. The blueprint records only the provider. If you select **Database Notes**, review and apply the generated `.bragwave/sql/notes.sql` to your chosen database before calling Notes. Studio never connects to a database or runs SQL during Apply.

Import the shared query API from a Next.js server module. Query structure stays in trusted code, and interpolated data is sent as bound parameters.

```ts
import { query } from './lib/bragwave/server/database'

const [record] = await query`SELECT id, title FROM bragwave_notes WHERE id = ${noteId}`
```

A built-in plugin declares `requires: 'database'` and imports that same module. The compiler checks the resource requirement before generation. SQL must work with the selected provider. The connector shares access and parameter binding across drivers. Schema design, migrations, authentication, and permission checks belong to the consuming app.
