# Bragwave Studio

Bragwave Studio generates JSON APIs for Next.js App Router projects. Its React Flow editor connects a validated HTTP request to a JSON response, optionally through PostgreSQL.

## Run Studio

Use Node.js 22.16 or newer and pnpm 11. From the repository root, run:

```sh
pnpm install --frozen-lockfile
pnpm pack
cd examples/photovault
npm ci
npm install --no-save ../../bragwave-studio-0.1.0.tgz
npx bragwave init
npx bragwave dev
```

Open the loopback URL printed by Studio.

## Build a JSON API

1. In **APIs**, enter a lowercase route name such as `save-item` and click **Create API**. Studio starts with separate HttpRequest and HttpResponse nodes for `POST /api/save-item`. Connect their handles for an echo API. Select a line or either node and click **Disconnect** to remove the connection.
2. Select **HttpRequest** to edit the schema below the canvas. Add strings, integers, numbers, booleans or nested objects. Mark fields required, nullable or arrays. Set string formats, trimming and length limits or numeric bounds. Expand **Zod schema** for the generated validation code. Unknown keys are rejected.
3. Drag the divider to resize the bottom panel, or focus it and press Up or Down. Choose **Test** from the action menu, edit the request body and press the main **Test** button. Check the **Results** tab. Select **HttpResponse** to choose 200, 201 or 202. Direct connections return the validated object. Insert returns the selected columns as a JSON object. Queries return an object containing `rows`.
4. Choose **Generate** from the action menu, click the main button and review the highlighted code before **Apply files**. Studio writes `app/api/save-item/route.ts` and `lib/bragwave/apis/save-item.ts` under the app root or `src/`. **Save** stores the draft. The generated handler accepts up to 8 KiB of JSON and returns HTTP 400 for invalid JSON or schema violations, 413 for oversized bodies and 415 for unsupported content types.

For an API without database access, import the generated client from your app.

```ts
import { post } from './lib/bragwave/apis/save-item'

const result = await post({ name: 'Example' })
```

## Connect PostgreSQL

1. Open **Globals** and paste a PostgreSQL connection URL, including a direct or pooled Neon URL. **Test connection** checks the entered URL or, with the field empty, the current configuration. **Save connection** tests the URL and updates `DATABASE_URL` in the project's `.env.local` file. Studio reads the saved value on the next request. Restart Next.js to reload it. A server environment variable or `.env.development.local` takes precedence. Keep local env files out of version control. For remote hosts the shared PostgreSQL runtime verifies TLS certificates by default, including for `sslmode=require`.
2. Open **DB Table** to define columns. Click **Preview SQL**, then **Create table**. The table creator adds tables and preserves existing tables and their rows.
3. Add one **SQL Query** between HttpRequest and HttpResponse. Connect PostgreSQL to **Database**, the validated object to **Values**, and **Rows** to the response body.
4. For an insert, choose **Insert** with just the two HTTP nodes on the canvas. Studio connects the request, PostgreSQL and response automatically. Select a table from the saved connection. Under **Insert fields**, pair each column with a request field, such as `db_name → name`. Leave defaulted columns blank to use the database defaults. Under **Return**, check the columns to include in the JSON response. An empty selection returns `{}`. Refresh the table list after changing the schema.
5. Enter the query. You can also add a **Select** or **Delete** node to build SQL from table, column, and condition settings. Delete requires a condition bound to an input value. A SQL Query takes a single `SELECT`, `INSERT`, `UPDATE`, or `DELETE` statement. Bind request fields with names such as `$name`. Use PostgreSQL booleans and cast JSON inputs with `$rows::jsonb` when needed.

   ```sql
   INSERT INTO items (name) VALUES ($name) RETURNING name;
   ```

5. **Test** rolls back PostgreSQL writes. **Run & save** commits successful transactions. Use a development database because sequences and external side effects can survive rollback.
6. Set `BRAGWAVE_DATABASE_WRITE_TOKEN` on the Next.js server. Database-backed routes require an `Authorization: Bearer <token>` header. Keep the token on the server. The generated route uses Drizzle ORM and Postgres.js and runs after Studio is removed.

## Existing projects

Studio stores API drafts in `.bragwave/apis.json` and tracks generated files in `.bragwave/api-files.json`. On first load it can prefill simple Data → database → JSON workflows as API drafts. Review the request fields and response before applying. Legacy function files and blueprints remain available in their original locations.

Set `BRAGWAVE_TEST_DATABASE_URL` to a disposable PostgreSQL database with permission to create schemas, then run `pnpm test` to test the packed CLI and generated Next.js app. The suite creates and drops a unique schema.


## Define a node

Bundled nodes use the same contract as the package's TypeScript export `@bragwave/studio/nodes`. Define its controls, typed connection ports, defaults, validation and a build function. Studio owns the canvas component and settings window.

```ts
import { defineNode } from '@bragwave/studio/nodes'

export const sampleData = defineNode({
  title: 'Sample Data',
  category: 'data',
  inputs: [],
  output: { id: 'data', label: 'Values', type: 'object' },
  controls: [{ id: 'message', type: 'text', label: 'Message' }],
  defaults: { message: 'Hello' },
  validate(settings): settings is { message: string } {
    return typeof settings === 'object' && settings !== null &&
      'message' in settings && typeof settings.message === 'string'
  },
  build: ({ message }) => ({ object: { message } }),
})
```

Register bundled definitions in `src/nodes.ts`. The catalog populates **Add node**, the ports drive connection validation, and the control declarations render settings. Test and Generate use the same validated build result. Database operations return a SQL statement and bound values. The current runtime supports bundled nodes.
