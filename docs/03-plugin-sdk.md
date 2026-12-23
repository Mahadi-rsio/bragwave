# 03 • Plugin and blueprint contract

Use `fixtures/upload.json` as the first compiler input. Create it during implementation if absent. It describes the native Next.js upload workflow as data. Implement a versioned runtime validator and derive TypeScript types from it. A graph uses stable node IDs, plugin-qualified kinds, ordered control edges represented by a steps list for linear flows, and explicit input references. The editor expands steps into control edges. For branching, add a versioned explicit edge format and a migration. Never infer order from node position.

## Plugin author interface

~~~ts
type NodeSpec = {
  kind: string
  title: string
  target: "http" | "event" | "service"
  inputs: Record<string, string>
  outputs: Record<string, string>
  settingsSchema: Record<string, unknown>
  requires: string[]
  errors: string[]
  emitterId: string
}
type PluginSpec = {
  id: string
  version: string
  studioApi: 1
  dependencies: Record<string, string>
  nodes: NodeSpec[]
}
~~~

Keep schemas serializable. Map emitterId to a trusted compiler implementation that contributes imports, typed calls, files and required server resources. Never evaluate code from a graph. An action is internal unless explicitly exposed by a trigger. Validate dependencies before selecting a provider. Display permission and resource changes. Detect incompatible versions and block removal while active nodes reference a plugin.

| Kind | Outputs or effects |
|---|---|
| auth.session | userId from verified session or 401 |
| limit.user | consume per-user allowance or 429 |
| image.validate | checked image including detected type and byte length |
| storage.put | private key generated on server, associated owner |
| db.photo | persist row and return public Photo receipt |
| http.respond | serialize only declared fields |

A resource alias resolves to a server adapter, never to a credential embedded in graph JSON. request.file refers to a bounded multipart part. s.userId means the userId output of node s. Validate references with a strict grammar. Custom code nodes may reference an exported, typed project function through an approved path. Keep the file developer-owned and type-check the adapter. For the first release require a rebuild after plugin changes.

## Integration tests for a new plugin

Prove an install, configuration error, successful compile, generated app build, runtime response, update diff and removal with preserved user files. A plugin without an emitter or runtime test cannot be shown as ready.
