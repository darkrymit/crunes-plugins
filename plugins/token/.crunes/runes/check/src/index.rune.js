import { shell, section } from '@utils'

const UNIT = 'node --test test/token.test.js'
const E2E = 'node --test e2e/token.e2e.test.js'

export function args(b) {
  return b.option('--e2e', 'Also run the end-to-end tests', false)
}

export async function run(parsed) {
  const output = []
  for (const command of parsed.e2e ? [UNIT, E2E] : [UNIT]) {
    const res = await shell.exec(command, { throw: false })
    if (res.exitCode !== 0) {
      throw new Error(`token tests failed (exit ${res.exitCode}):\n${res.stderr || res.stdout}`)
    }
    output.push(res.stdout.trim())
  }
  return [
    section.create('token:check', {
      type: 'markdown',
      content: output.join('\n'),
    }),
  ]
}
