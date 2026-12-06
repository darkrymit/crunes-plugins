import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  allWorkers,
  defaultProfilePath,
  emptyRegistry,
  findWorker,
  folderWorkers,
  getWorker,
  listWorkers,
  parseRegistry,
  registerWorker,
  removeWorker,
  runnerCommand,
  starterProfileSource,
} from '../src/worker.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(__dirname, '..')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args, env) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  return execFileSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' })
}

describe('worker.js (pure unit)', () => {
  it('registers, lists, gets, and removes workers', () => {
    const reg = emptyRegistry()
    const lex = registerWorker(reg, { name: 'lex' })
    assert.equal(lex.file, '~/.worker/profiles/lex.mjs')
    registerWorker(reg, { name: 'rex', file: '~/.worker/profiles/rex.mjs' })
    assert.throws(() => registerWorker(reg, { name: 'lex' }), /already exists/)
    assert.throws(() => registerWorker(reg, { name: '../bad' }), /invalid worker name/)
    assert.deepEqual(listWorkers(reg).map(w => w.name), ['lex', 'rex'])
    assert.equal(getWorker(reg, 'rex').name, 'rex')
    assert.throws(() => getWorker(reg, 'missing'), /unknown worker/)
    assert.equal(removeWorker(reg, { name: 'lex' }).name, 'lex')
    assert.equal(removeWorker(reg, { name: 'lex' }), null)
    assert.deepEqual(listWorkers(reg).map(w => w.name), ['rex'])
  })

  it('finds folder workers and lets a registered name win', () => {
    assert.deepEqual(folderWorkers(['dex/worker.mjs', 'mal\\worker.mjs', 'bad name/worker.mjs']), [
      { name: 'dex', file: '~/.worker/workers/dex/worker.mjs', source: 'folder' },
      { name: 'mal', file: '~/.worker/workers/mal/worker.mjs', source: 'folder' },
    ])
    const reg = emptyRegistry()
    registerWorker(reg, { name: 'mal', file: '~/.worker/profiles/mal.mjs' })
    const all = allWorkers(reg, ['dex/worker.mjs', 'mal/worker.mjs'])
    assert.deepEqual(all.map(w => [w.name, w.source, w.file]), [
      ['dex', 'folder', '~/.worker/workers/dex/worker.mjs'],
      ['mal', 'registry', '~/.worker/profiles/mal.mjs'],
    ])
    assert.equal(findWorker(reg, ['dex/worker.mjs'], 'dex').source, 'folder')
    assert.throws(() => findWorker(reg, [], 'dex'), /unknown worker "dex"/)
  })

  it('parses empty or valid registries and encodes payloads safely', () => {
    assert.deepEqual(parseRegistry(''), emptyRegistry())
    assert.equal(defaultProfilePath('mal'), '~/.worker/profiles/mal.mjs')
    assert.match(starterProfileSource('lex'), /export default function/)
    const cmd = runnerCommand({
      scriptPath: 'C:/p q/src/runner.mjs',
      profileFile: '~/.worker/profiles/lex.mjs',
      prompt: 'line1\n"quotes" $HOME %PATH% українська',
      session: 'auth',
    })
    assert.match(cmd, /^node "C:\/p q\/src\/runner\.mjs" [0-9a-f]+$/)
    const hex = cmd.split(' ').pop()
    const decoded = JSON.parse(Buffer.from(hex, 'hex').toString('utf8'))
    assert.equal(decoded.prompt, 'line1\n"quotes" $HOME %PATH% українська')
    assert.equal(decoded.session, 'auth')
  })
})

describe('worker.rune.js (E2E isolate)', () => {
  it('scaffolds, lists, runs a profile with prompt & session, and removes it', () => {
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

      assert.match(runW(['new', 'mock']), /registered mock -> ~\/\.worker\/profiles\/mock\.mjs/)
      assert.match(runW(['list']), /mock\s+ok\s+~\/\.worker\/profiles\/mock\.mjs/)

      const profilePath = path.join(homeDir, '.worker', 'profiles', 'mock.mjs')
      fs.writeFileSync(
        profilePath,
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

      const out = runW(['run', 'mock', '-s', 's1', 'hello \"worker\"\nline2'])
      const jsonLine = out.split(/\r?\n/).find(l => l.startsWith('{'))
      assert.ok(jsonLine, `expected JSON line in: ${out}`)
      assert.deepEqual(JSON.parse(jsonLine), { prompt: 'hello \"worker\"\nline2', session: 's1' })

      assert.match(runW(['remove', 'mock']), /removed mock/)
      assert.match(runW(['list']), /no registered workers/)

      // A folder worker runs without registering, and remove points at its folder.
      const folderDir = path.join(homeDir, '.worker', 'workers', 'folded')
      fs.mkdirSync(folderDir, { recursive: true })
      fs.copyFileSync(profilePath, path.join(folderDir, 'worker.mjs'))
      assert.match(runW(['list']), /folded\s+ok\s+~\/\.worker\/workers\/folded\/worker\.mjs\s+\(folder\)/)
      const folded = runW(['run', 'folded', 'from a folder'])
      const foldedLine = folded.split(/\r?\n/).find(l => l.startsWith('{'))
      assert.deepEqual(JSON.parse(foldedLine), { prompt: 'from a folder', session: 'none' })
      assert.match(runW(['remove', 'folded']), /folded is a folder worker: delete ~\/\.worker\/workers\/folded\/ to remove it/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
    }
  })
})
