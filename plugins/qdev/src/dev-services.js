import { section } from '@utils'
import { devMcpCall } from './transport.js'

export async function runDevServices(baseUrl) {
  const data = await devMcpCall(baseUrl, 'devui-dev-services_getDevServices')
  const services = Array.isArray(data) ? data : (data?.devServices ?? data?.services ?? [])
  if (services.length === 0) {
    return section.create('qdev-dev-services', { type: 'markdown', content: 'No dev services running.' })
  }
  return section.create('qdev-dev-services', {
    type: 'table',
    columns: ['Name', 'Type', 'Config'],
    rows: services.map(s => {
      const config = s.config ?? s.connectionDetails
      return [s.name ?? s.serviceName ?? '?', s.type ?? '', config ? JSON.stringify(config) : '']
    }),
  })
}
