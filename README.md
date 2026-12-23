# Bragwave Studio

Bragwave Studio builds server-side TypeScript functions in a Next.js App Router project. Its React Flow editor connects prebuilt nodes to a shared SQLite database.

## Run Studio

Use Node.js 22.13 or newer and pnpm 11. From the repository root, run:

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

## Build a database function

1. In **Globals**, set the project-relative SQLite database file. The default is `.bragwave/studio.sqlite`.
2. Open **DB Table** to define columns. Click **Preview SQL**, then **Create table**. The table creator adds tables and preserves existing tables and their rows.
3. In **Functions**, enter a name such as `save-item` and click **Create function**. A new tab opens with the shared **SQLite** node.
4. From **Add node**, choose **Data** and **SQL Query**. Data accepts strings, numbers, and booleans. For example, set `name` to the string `Example`, connect the Data output to Query's **Values** port, and connect SQLite to Query's **Database** port.
5. Enter the query. You can also add a **Select**, **Insert**, or **Delete** node to build SQL from table, column, and condition settings. Delete requires a condition bound to an input value. A SQL Query takes a single `SELECT`, `INSERT`, `UPDATE`, or `DELETE` statement. Bind Data fields with names such as `$name`. SQLite stores booleans as integers.

   ```sql
   INSERT INTO items (name) VALUES ($name) RETURNING name;
   ```

6. **Test** runs the function against the shared SQLite file and displays node results. It rolls back the transaction, including writes. **Generate TypeScript → Apply files** writes the selected function and its shared helper. Use **Save** to keep a draft without generating code.

Call a generated function on the server. A normal call commits successful changes.

```ts
import { run } from './lib/bragwave/functions/save-item'

const results = run()
```

Regenerate any function after changing the global SQLite path to update the shared helper. The SQLite file and credentials stay on the server. The generated module runs with Node's SQLite driver even after Studio is removed.

## Existing projects

Studio stores the new workspace in `.bragwave/functions.json` and tracks its generated files separately. The previous Extension and workflow UI has been retired. Existing blueprints, generated files, and database data stay on disk. The CLI retains compatibility with the previous blueprint format.

Run `pnpm test` to test the packed CLI and a generated Next.js app.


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
