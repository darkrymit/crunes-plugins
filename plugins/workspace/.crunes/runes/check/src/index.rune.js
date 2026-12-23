import { shell, section } from '@utils'

export async function run() {
  const res = await shell.exec('node --test test/workspace.test.js', { throw: false, timeout: 120000 })
  if (res.exitCode !== 0) {
    throw new Error(`workspace tests failed (exit ${res.exitCode}):\n${res.stderr || res.stdout}`)
  }
  return [
    section.create('workspace:check', {
      type: 'markdown',
      content: res.stdout.trim(),
    }),
  ]
}
