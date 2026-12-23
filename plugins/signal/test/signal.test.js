import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import {
  isAbandoned,
  listSignals,
  newSignal,
  parseDuration,
  parseSignal,
  replacedBy,
  selectSignals,
  shellQuote,
  sleeperCommand,
} from '../src/signal.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(__dirname, '..')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args, env) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cmd = process.execPath
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  const fullArgs = [cli, ...args]
  return execFileSync(cmd, fullArgs, { cwd, env, encoding: 'utf8' })
}

const timer = (name, token, now = 0) => newSignal({ name, durationMs: 1000, cmd: ['echo', name], now, token })
const names = list => list.map(s => s.name)

describe('signal.js (pure unit)', () => {
  it('parses compound durations and rejects junk', () => {
    assert.equal(parseDuration('1h30m'), 5_400_000)
    assert.equal(parseDuration('90s'), 90_000)
    assert.equal(parseDuration('1.5s'), 1500)
    assert.throws(() => parseDuration('40'), /invalid duration/)
    assert.throws(() => parseDuration('5m junk'), /invalid duration/)
    assert.throws(() => parseDuration(''), /required/)
  })

  it('reads a timer back and treats a damaged file as none', () => {
    assert.equal(parseSignal(JSON.stringify(timer('a', 't1'))).name, 'a')
    for (const bad of ['', '\0'.repeat(200), '{"name":"a"', '{"name":"a"}', 'null']) assert.equal(parseSignal(bad), null)
  })

  it('re-arming replaces older timers of that name, and two at once leave exactly one', () => {
    const all = [timer('a', 't1', 0), timer('a', 't2', 5), timer('b', 't3', 0)]
    assert.deepEqual(replacedBy(all, all[1]).map(s => s.token), ['t1'])
    const twins = [timer('a', 't1', 5), timer('a', 't2', 5)]
    assert.deepEqual(twins.flatMap(s => replacedBy(twins, s)).map(s => s.token), ['t1'])
  })

  it('selects by name or prefix, lists by time, and knows a timer that lost its sleeper', () => {
    const all = [timer('cache/x/20m', 't1', 10), timer('cache/x/10m', 't2'), timer('cache/y/20m', 't3')]
    assert.deepEqual(names(selectSignals(all, { prefix: 'cache/x/' })).sort(), ['cache/x/10m', 'cache/x/20m'])
    assert.deepEqual(names(selectSignals(all, { names: ['cache/y/20m'], prefix: 'cache/x/1' })), ['cache/x/10m', 'cache/y/20m'])
    assert.deepEqual(selectSignals(all, { names: ['missing'] }), [])
    assert.throws(() => selectSignals(all, {}), /names|prefix/)
    assert.deepEqual(names(listSignals(all, { prefix: 'cache/x', now: 0 })), ['cache/x/10m', 'cache/x/20m'])
    assert.equal(isAbandoned(all[1], 2000), false)
    assert.equal(isAbandoned(all[1], 10 * 60_000), true)
  })

  it('requires a command and quotes it for bash', () => {
    assert.throws(() => newSignal({ name: 'a', durationMs: 1, cmd: [], now: 0, token: 't' }), /command is required/)
    assert.equal(shellQuote(['echo', "it's", 'a b']), `'echo' 'it'\\''s' 'a b'`)
    assert.equal(
      sleeperCommand({ scriptPath: 'C:/p q/src/sleeper.mjs', token: 't', durationMs: 2500 }),
      `node "C:/p q/src/sleeper.mjs" t 2500`
    )
  })
})

describe('sleeper.mjs', () => {
  it('exits soon after its timer is cancelled, without firing', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-sleeper-'))
    try {
      const armed = path.join(home, '.signal', 'armed')
      const marker = path.join(home, 'fired')
      fs.mkdirSync(armed, { recursive: true })
      const cmd = [process.execPath, '-e', "require('fs').writeFileSync(process.argv[1],'x')", marker]
      fs.writeFileSync(path.join(armed, 'tok.json'), JSON.stringify({ ...timer('a', 'tok'), cmd }))
      const child = spawn(process.execPath, [path.join(pluginDir, 'src', 'sleeper.mjs'), 'tok', '600000', '50'], {
        env: { ...process.env, HOME: home, USERPROFILE: home },
      })
      await once(child, 'spawn')
      assert.equal(child.exitCode, null)
      fs.rmSync(path.join(armed, 'tok.json'))
      const [code] = await once(child, 'exit')
      assert.equal(code, 0)
      assert.equal(fs.existsSync(marker), false)
    } finally {
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 })
    }
  })
})

describe('signal.rune.js (E2E isolate + real background jobs)', () => {
  it('fires a timer once, skips a cancelled one, and fires a re-armed one once', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-signal-test-'))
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
            'local@signal': {
              version: '1.0.0',
              path: pluginDir,
              cacheDir: pluginDir,
              local: true,
              installedAt: new Date().toISOString(),
              consentedPermissions: { signal: manifest.runes.signal.run.permissions },
            },
          },
        }),
        'utf8'
      )
      fs.writeFileSync(
        path.join(workDir, '.crunes', 'config.json'),
        JSON.stringify({ format: '1', plugins: { 'local@signal': true } }),
        'utf8'
      )
      const env = { ...process.env, CRUNES_STORE: storeDir, HOME: homeDir, USERPROFILE: homeDir }
      const node = process.execPath.replace(/\\/g, '/')
      const marker = name => path.join(tmp, `${name.replace(/\//g, '-')}.marker`).replace(/\\/g, '/')
      const appendCmd = name => ['--', node, '-e', "require('fs').appendFileSync(process.argv[1],'x')", marker(name)]
      const set = (name, dur) => runCrunes(workDir, ['-p', 'run', 'signal', 'set', name, '--in', dur, ...appendCmd(name)], env)
      const read = name => (fs.existsSync(marker(name)) ? fs.readFileSync(marker(name), 'utf8') : '')

      assert.throws(
        () => runCrunes(workDir, ['-p', 'run', 'signal', 'set', 't/missing', '--in', '8s', '--', 'no-such-command-here', 'a'], env),
        /command not found: no-such-command-here/
      )
      assert.match(runCrunes(workDir, ['-p', 'run', 'signal', 'list'], env), /no armed signals/)

      assert.match(set('t/fires', '8s'), /armed t\/fires/)
      set('t/cancelled', '8s')
      set('t/rearmed', '8s')
      set('t/rearmed', '10s')
      assert.match(runCrunes(workDir, ['-p', 'run', 'signal', 'cancel', '--prefix', 't/cancel'], env), /cancelled 1 signal\b/)
      assert.match(runCrunes(workDir, ['-p', 'run', 'signal', 'list'], env), /t\/fires[\s\S]*t\/rearmed/)

      // A file full of NUL bytes is what a power cut leaves behind; the other timers must not care.
      const armed = path.join(homeDir, '.signal', 'armed')
      fs.writeFileSync(path.join(armed, 'damaged.json'), '\0'.repeat(4890))
      const cli = fs.existsSync(localCrunesCli) ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
      const together = args => promisify(execFile)(process.execPath, [cli, '-p', 'run', 'signal', ...args], { cwd: workDir, env })
      await Promise.all([1, 2, 3, 4].map(i => together(['set', `p/${i}`, '--in', '1h', '--', 'echo', 'x'])))
      const json = runCrunes(workDir, ['-p', 'run', 'signal', 'list', 'p/', '--json'], env)
      assert.equal(JSON.parse(json.slice(json.indexOf('['), json.lastIndexOf(']') + 1)).length, 4)
      assert.equal(fs.existsSync(path.join(armed, 'damaged.json')), false)
      await Promise.all([together(['cancel', '--prefix', 'p/1']), together(['cancel', 'p/2', 'p/3', 'p/4'])])
      assert.match(runCrunes(workDir, ['-p', 'run', 'signal', 'list', 'p/'], env), /no armed signals/)

      const deadline = Date.now() + 60_000
      while (Date.now() < deadline && !(read('t/fires') && read('t/rearmed'))) {
        await new Promise(r => setTimeout(r, 500))
      }
      // Let the orphaned first t/rearmed sleeper and the cancelled one wake and (not) fire.
      await new Promise(r => setTimeout(r, 5000))

      assert.equal(read('t/fires'), 'x', 'fired exactly once')
      assert.equal(read('t/rearmed'), 'x', 're-armed signal fired exactly once')
      assert.equal(read('t/cancelled'), '', 'cancelled signal never fired')
      assert.match(runCrunes(workDir, ['-p', 'run', 'signal', 'list'], env), /no armed signals/)
    } finally {
      // Windows refuses to delete a folder a stray sleeper still holds; that must not mask the assertion above.
      try {
        fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
      } catch (e) {
        if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e
      }
    }
  })
})
