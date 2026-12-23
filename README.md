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

Open the exact loopback URL printed by Studio. Select **Text Transform**, then drag or tap the dots to connect **Text input → Uppercase or Lowercase → JSON response**. Connect both edges before choosing **Preview changes → Apply**. The selected path determines which operation Studio writes into the generated Next.js route.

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

New projects store the selection and connections in `.bragwave/blueprint.json`. Studio still reads older `.bragwave/upload.json` files and keeps their supported plugin selections. Photo Upload has been retired from the catalog. Existing upload routes, adapter files, and project dependencies stay on disk. Regeneration updates the public Studio client to expose the current plugins.
