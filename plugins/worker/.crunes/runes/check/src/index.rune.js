import { shell, section } from '@utils'

export async function run() {
  const res = await shell.exec('node --test test/worker.test.js', { throw: false, timeout: 120000 })
  if (res.exitCode !== 0) {
    throw new Error(`worker tests failed (exit ${res.exitCode}):\n${res.stderr || res.stdout}`)
  }
  return [
    section.create('worker:check', {
      type: 'markdown',
      content: res.stdout.trim(),
    }),
  ]
}
