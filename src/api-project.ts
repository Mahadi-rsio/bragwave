import { databaseNode, type FunctionGraph } from './function-project.js'
import { nodeCatalog } from './nodes.js'
import { requestSchema, validateRequest } from './request-schema.js'
import { runWorkflow, type Trace } from './postgres-functions.js'

export function compileApi(graph: FunctionGraph) {
  const request = graph.nodes.find(node => node.kind === 'httpRequest')
  const response = graph.nodes.find(node => node.kind === 'httpResponse')
  if (!request || !response) throw new Error('Connect HttpRequest and HttpResponse.')
  const schema = requestSchema(request.fields)
  const source = (id: string) => graph.links.find(link => link.target === id && link.input === 'data')?.source
  const output = source(response.id)
  if (!output) throw new Error('Connect a JSON object or database rows to HttpResponse.')
  const node = graph.nodes.find(node => node.id === output)
  if (!node || graph.nodes.length !== (node === request ? 2 : 3)) {
    throw new Error('Connect all nodes to the response. Use one database operation per API.')
  }
  let query: { id: string; sql: string; input: boolean; returning?: string[] } | undefined
  if (node !== request) {
    if (!graph.links.some(link => link.source === databaseNode && link.target === node.id)) {
      throw new Error(node.id + ' needs a PostgreSQL connection.')
    }
    const input = source(node.id)
    const definition = nodeCatalog[node.kind]
    if (!input && definition.inputs.some(port => port.id === 'data' && port.required)) {
      throw new Error(node.id + ' needs values from HttpRequest.')
    }
    const fields = Object.fromEntries(request.fields.map(field => [field.name, null]))
    const result = input ? definition.prepare(node, fields) : definition.template(node)
    if (!('sql' in result)) throw new Error('Use a database node between HttpRequest and HttpResponse.')
    query = { id: node.id, sql: result.sql, input: Boolean(input) }
    if (node.kind === 'insert' && 'mappings' in node) query.returning = node.returning
  }
  return { request, response, schema, query }
}

export async function testApi(graph: FunctionGraph, input: unknown, mode: 'test' | 'run', url?: string) {
  const { request, response, schema, query: step } = compileApi(graph)
  const data = validateRequest(schema.schema, input)
  const traces: Trace[] = [{ id: request.id, rows: [data] }]
  let body: Record<string, unknown> = data
  if (step) {
    const queryTraces = await runWorkflow(url, mode, true, async ({ query }) => {
      const rows = await query(step.id, step.sql, step.input ? data : undefined)
      body = step.returning ? rows[0] ?? {} : { rows }
    })
    traces.push(...queryTraces)
    if (traces.some(trace => trace.error)) return { traces }
  }
  traces.push({ id: response.id, rows: [body] })
  return { traces, response: { status: response.status, body } }
}
