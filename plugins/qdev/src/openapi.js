import { section } from '@utils'
import { devMcpCall } from './transport.js'

export async function runOpenapi(baseUrl) {
  const data = await devMcpCall(baseUrl, 'quarkus-smallrye-openapi_getOpenAPISchema')
  if (typeof data === 'string') return section.create('qdev-openapi', { type: 'code', content: data })
  return section.create('qdev-openapi', { type: 'json', value: data })
}
