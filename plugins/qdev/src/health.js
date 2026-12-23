import { section } from '@utils'
import { devMcpCall } from './transport.js'

export async function runHealth(baseUrl) {
  const data = await devMcpCall(baseUrl, 'quarkus-smallrye-health_getHealth')
  const overall = data?.status ?? 'UNKNOWN'
  const checks = data?.payload?.checks ?? []
  const degraded = (overall === 'DOWN' || overall === 'OUT_OF_SERVICE') ? '**[DEGRADED]** ' : ''
  const status = section.create('qdev-health', { type: 'markdown', content: `${degraded}Status: ${overall}` })
  if (checks.length === 0) return status
  return [status, section.create('qdev-health-checks', {
    type: 'table',
    columns: ['Status', 'Check'],
    rows: checks.map(c => [c.status?.string ?? c.status ?? 'UNKNOWN', c.name?.string ?? c.name ?? '']),
  })]
}
