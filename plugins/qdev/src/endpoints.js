import { section } from '@utils'
import { devMcpCall } from './transport.js'

export async function runEndpoints(baseUrl) {
  const data = await devMcpCall(baseUrl, 'devui-endpoints_getAllEndpoints')
  const endpoints = Array.isArray(data) ? data : (data?.endpoints ?? data?.value ?? [])
  if (endpoints.length === 0) {
    return section.create('qdev-endpoints', { type: 'markdown', content: 'No endpoints found.' })
  }
  return section.create('qdev-endpoints', {
    type: 'table',
    columns: ['Method', 'Path', 'Handler'],
    rows: endpoints.map(e => [e.httpMethod ?? e.method ?? '', e.uri ?? e.path ?? e.url ?? '', e.className ?? e.handler ?? '']),
  })
}
