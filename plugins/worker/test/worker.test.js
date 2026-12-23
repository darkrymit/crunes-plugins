import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_MODEL,
  findWorker,
  listWorkers,
  runnerCommand,
  starterProfileSource,
  validateName,
  workerFile,
} from '../src/worker.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(__dirname, '..')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args, env, input) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  return execFileSync(process.execPath, [cli, ...args], { cwd, env, input, encoding: 'utf8' })
}

describe('worker.js (pure unit)', () => {
  it('lists and finds folder workers, skipping invalid folder names', () => {
    assert.deepEqual(listWorkers(['rex/worker.mjs', 'lex\\worker.mjs', 'bad name/worker.mjs']), [
      { name: 'lex', file: '~/.worker/workers/lex/worker.mjs' },
      { name: 'rex', file: '~/.worker/workers/rex/worker.mjs' },
    ])
    assert.equal(findWorker(['lex/worker.mjs'], 'lex').file, '~/.worker/workers/lex/worker.mjs')
    assert.throws(() => findWorker([], 'lex'), /unknown worker "lex"/)
    assert.throws(() => validateName('../bad'), /invalid worker name/)
    assert.equal(workerFile('mal'), '~/.worker/workers/mal/worker.mjs')
  })

  it('scaffolds a starter profile', () => {
    assert.match(starterProfileSource('lex'), /export default function/)
    assert.match(starterProfileSource('lex'), new RegExp(`'--model', '${DEFAULT_MODEL}'`))
    assert.equal(DEFAULT_MODEL, 'qwen4:35b-a3b')
    assert.match(starterProfileSource('lex', 'llama3.2:3b'), /'--model', 'llama3\.2:3b'/)
    assert.throws(() => starterProfileSource('lex', "x', evil"), /invalid model/)
    assert.equal(runnerCommand('C:/p q/src/runner.mjs'), 'node "C:/p q/src/runner.mjs"')
  })
})

describe('worker.rune.js (E2E isolate)', () => {
  it('scaffolds, lists and runs a folder worker with prompt & session', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-worker-test-'))
    try {
      const storeDir = path.join(tmp, 'store')
      const homeDir = path.join(tmp, 'home')
      const workDir = path.join(tmp, 'work')
      fs.mkdirSync(storeDir, { recursive: true })
      fs.mkdirSync(homeDir, { recursive: true })
      fs.mkdirSync(path.join(workDir, '.crunes'), { recursive: true })
      const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, '.crunes-plugin', 'plugin.json'), 'utf8'))
      fs.writeFileSync(
        path.join(storeDir, 'plugins.json'),
        JSON.stringify({
          format: '1',
          plugins: {
            'local@worker': {
              version: '1.0.0',
              path: pluginDir,
              cacheDir: pluginDir,
              local: true,
              installedAt: new Date().toISOString(),
              consentedPermissions: { worker: manifest.runes.worker.run.permissions },
            },
          },
        }),
        'utf8'
      )
      fs.writeFileSync(
        path.join(workDir, '.crunes', 'config.json'),
        JSON.stringify({ format: '1', plugins: { 'local@worker': true } }),
        'utf8'
      )
      const env = { ...process.env, CRUNES_STORE: storeDir, HOME: homeDir, USERPROFILE: homeDir }
      const runW = args => runCrunes(workDir, ['-p', 'run', 'worker', ...args], env)

      assert.match(runW(['list']), /no workers/)
      assert.match(runW(['new', 'mock']), /created mock on qwen4:35b-a3b -> ~\/\.worker\/workers\/mock\/worker\.mjs/)
      assert.match(runW(['new', 'other', '--model', 'llama3.2:3b']), /created other on llama3\.2:3b -> /)
      assert.match(runW(['list']), /mock\s+~\/\.worker\/workers\/mock\/worker\.mjs/)

      // A worker dropped in as a folder runs as-is.
      fs.writeFileSync(
        path.join(homeDir, '.worker', 'workers', 'mock', 'worker.mjs'),
        [
          'export default function ({ prompt, session }) {',
          '  return {',
          '    cmd: process.execPath,',
          "    args: ['-e', 'console.log(JSON.stringify({ prompt: process.argv[1], session: process.argv[2] }))', prompt, session || 'none'],",
          '  }',
          '}',
          '',
        ].join('\n'),
        'utf8'
      )
      const out = runW(['run', 'mock', '-s', 's1', 'hello "worker"\nline2 $HOME %PATH% українська'])
      const jsonLine = out.split(/\r?\n/).find(l => l.startsWith('{'))
      assert.ok(jsonLine, `expected JSON line in: ${out}`)
      assert.deepEqual(JSON.parse(jsonLine), { prompt: 'hello "worker"\nline2 $HOME %PATH% українська', session: 's1' })

      // A prompt from a pipe, longer than one argument of a process may be; the worker takes it on its own stdin.
      fs.writeFileSync(
        path.join(homeDir, '.worker', 'workers', 'mock', 'worker.mjs'),
        "export default ({ prompt }) => ({ cmd: process.execPath, args: ['-e', 'process.stdin.on(\"data\", d => (globalThis.n = (globalThis.n ?? 0) + d.length)).on(\"end\", () => console.log(\"got \" + globalThis.n))'], input: prompt })\n",
        'utf8'
      )
      assert.match(runCrunes(workDir, ['-p', 'run', 'worker', 'run', 'mock', '-'], env, 'x'.repeat(200_000)), /got 200000/)
      assert.throws(() => runCrunes(workDir, ['-p', 'run', 'worker', 'run', 'mock', '-'], env, ''), /no prompt/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
    }
  })
})
