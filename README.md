# Bragwave

Bragwave Studio is a design for a local-first tool that generates backend code in existing Next.js App Router projects. The first implementation target is a private photo upload using a native Next.js Route Handler and a browser-safe TypeScript client. Hono and Cloudflare Workers are deferred.

Start with [START-HERE.md](START-HERE.md) and check [STATUS.md](STATUS.md) for the first acceptance test.

- [Product brief](Bragwave-Studio-V3-Master-Prompt.md)
- [Developer experience](docs/01-developer-experience.md)
- [Compiler architecture](docs/02-compiler.md)
- [Plugin SDK](docs/03-plugin-sdk.md)
- [PhotoVault runtime contract](docs/04-photovault.md)

## Run the first working slice

Use Node.js 22 or newer and pnpm 11 for Studio. PhotoVault uses its own npm lockfile.

```sh
pnpm install --frozen-lockfile
pnpm test
```

The test packs Studio, installs it into a disposable PhotoVault project outside the repository, generates the upload route, removes Studio, and builds and exercises PhotoVault.

To try the editor and fixture locally, run from the repository root.

```sh
pnpm pack
cd examples/photovault
npm ci
npm install --no-save ../../bragwave-studio-0.1.0.tgz
npx bragwave init
npx bragwave dev
```

Open the loopback URL printed by Studio, preview and apply the generated changes. The upload size is editable. The CLI equivalent is `npx bragwave plan` followed by `npx bragwave generate --apply`.

Start PhotoVault in a second terminal from `examples/photovault`.

```sh
PHOTOVAULT_TEST_TOKEN=local-demo npm run dev -- --hostname 127.0.0.1
```

Open the PhotoVault URL, sign in with `local-demo`, and upload a JPEG, PNG, or WebP. The fixture writes private objects and owner metadata under `.photovault-data/`. Stop Studio and try another upload to see the generated app run independently. The fixture only accepts its test session in Next.js development mode.

For an existing project, the generated route expects a developer-owned `[src/]lib/bragwave/server/resources.ts` adapter. PhotoVault demonstrates the interface for session lookup, image decoding, private writes, metadata persistence, and cleanup. Behind a trusted proxy, set `BRAGWAVE_UPLOAD_ORIGIN` to the app's public origin so the generated route can check browser writes.

The current editor supports the fixed upload workflow and file-size changes. Better Auth, PostgreSQL, editable wiring, runtime traces, and provider integrations are pending.
