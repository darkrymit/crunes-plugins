import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../src')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')
const localTestShim = path.resolve(__dirname, '../../../../crunes-cli/src/test/index.js')

const { setupCrunesTest } = await import(
  fs.existsSync(localTestShim) ? pathToFileURL(localTestShim).href : '@darkrymit/crunes-cli/test'
)
const { checkSources, recordSources, tiktokPostDate, validateSources } = await import('../src/source.js')

function runCrunes(cwd, args, env = process.env) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cmd = process.execPath
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  const fullArgs = [cli, ...args]
  return execFileSync(cmd, fullArgs, { cwd, env, encoding: 'utf8' })
}

describe('source.js (unit with @utils shim)', () => {
  it('validates schemas and decodes TikTok post dates', () => {
    assert.throws(() => validateSources({}, 'bad.json'), /needs a "sources" array/)
    const ts = BigInt(Math.floor(Date.parse('2026-11-01T00:00:00Z') / 1000)) << 32n
    assert.equal(tiktokPostDate(ts.toString()), '2026-11-01')
  })

  it('sees a change in a binary file, alone and in a folder', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-source-binary-'))
    const env = setupCrunesTest({ cwd: tmp })
    try {
      const sourcesFile = path.join(tmp, 'sources.json')
      const image = path.join(tmp, 'art', 'a.png')
      fs.mkdirSync(path.dirname(image))
      // Neither byte is valid UTF-8, so read as text both files are the same.
      fs.writeFileSync(image, Buffer.from([0x89, 0xff]))
      fs.writeFileSync(
        sourcesFile,
        JSON.stringify({
          sources: [
            { id: 'image', type: 'file', location: 'art/a.png' },
            { id: 'folder', type: 'file', location: 'art' },
          ],
        }),
        'utf8'
      )
      await recordSources(sourcesFile)
      assert.deepEqual((await checkSources(sourcesFile)).map(r => r.status), ['same', 'same'])
      fs.writeFileSync(image, Buffer.from([0x89, 0xfe]))
      assert.deepEqual((await checkSources(sourcesFile)).map(r => r.status), ['moved', 'moved'])
    } finally {
      await env.cleanup()
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('records and checks local file and site sources', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-source-unit-'))
    const env = setupCrunesTest({ cwd: tmp })
    try {
      const targetFile = path.join(tmp, 'notes.txt')
      const sourcesFile = path.join(tmp, 'sources.json')
      fs.writeFileSync(targetFile, 'hello v1\n', 'utf8')
      fs.writeFileSync(
        sourcesFile,
        JSON.stringify({
          sources: [
            { id: 'notes', type: 'file', location: 'notes.txt' },
            { id: 'docs', type: 'site', location: 'https://example.com' },
          ],
        }),
        'utf8'
      )

      const rec = await recordSources(sourcesFile, { now: new Date('2026-11-20T00:00:00Z') })
      assert.equal(rec.length, 2)
      assert.equal(rec[0].status, 'recorded')

      const same = await checkSources(sourcesFile, { now: new Date('2026-11-22T00:00:00Z') })
      assert.deepEqual(
        same.map(r => r.status),
        ['same', 'same']
      )

      fs.writeFileSync(targetFile, 'hello v2\n', 'utf8')
      const moved = await checkSources(sourcesFile, { now: new Date('2026-11-22T00:00:00Z') })
      assert.deepEqual(
        moved.map(r => r.status),
        ['moved', 'same']
      )
    } finally {
      await env.cleanup()
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})

describe('source.rune.js (E2E isolate)', () => {
  it('runs record and check on local file and site sources inside isolated-vm', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-source-iso-'))
    try {
      fs.mkdirSync(path.join(tmp, '.crunes', 'runes'), { recursive: true })
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'source'), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, '.crunes', 'config.json'),
        JSON.stringify({
          format: '1',
          runes: {
            source: {
              run: {
                command: '.crunes/runes/source/index.rune.js',
                permissions: JSON.parse(fs.readFileSync(path.resolve(srcDir, '../.crunes-plugin/plugin.json'), 'utf8')).runes.source.run.permissions,
              },
            },
          },
        }),
        'utf8'
      )

      fs.writeFileSync(path.join(tmp, 'data.txt'), 'alpha\n', 'utf8')
      fs.writeFileSync(
        path.join(tmp, 'sources.json'),
        JSON.stringify({ sources: [{ id: 'data', type: 'file', location: 'data.txt' }] }),
        'utf8'
      )

      const recOut = runCrunes(tmp, ['-p', 'run', 'source', 'record', 'sources.json'])
      assert.match(recOut, /data\s+file\s+recorded/)

      const sameOut = runCrunes(tmp, ['-p', 'run', 'source', 'check', 'sources.json'])
      assert.match(sameOut, /data\s+file\s+same/)

      fs.writeFileSync(path.join(tmp, 'data.txt'), 'beta\n', 'utf8')
      const movedOut = runCrunes(tmp, ['-p', 'run', 'source', 'check', 'sources.json'])
      assert.match(movedOut, /data\s+file\s+moved/)

      // The git commands and the folder walk, on the project folder itself and on one inside it.
      const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd })
      const remote = path.join(tmp, 'remote')
      fs.mkdirSync(path.join(tmp, 'art'))
      fs.writeFileSync(path.join(tmp, 'art', 'a.txt'), 'a')
      git(tmp, 'init', '-q')
      git(tmp, 'commit', '-q', '--allow-empty', '-m', 'one')
      git(tmp, 'clone', '-q', '--bare', '.', remote)
      git(tmp, 'clone', '-q', remote, 'clone')
      fs.writeFileSync(
        path.join(tmp, 'repos.json'),
        JSON.stringify({
          sources: [
            { id: 'here', type: 'git-repo', location: '.' },
            { id: 'clone', type: 'git-repo', location: 'clone' },
            { id: 'art', type: 'file', location: 'art' },
          ],
        }),
        'utf8'
      )
      const repos = runCrunes(tmp, ['-p', 'run', 'source', 'record', 'repos.json'])
      assert.match(repos, /here\s+git-repo\s+recorded\s+\w+ \(local\)/)
      assert.match(repos, /clone\s+git-repo\s+recorded\s+\w+ \(upstream\)/)
      assert.match(repos, /art\s+file\s+recorded/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('runs record and check on tiktok-channel inside isolated-vm without returning a Promise', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-source-tt-'))
    try {
      const binDir = path.join(tmp, 'bin')
      fs.mkdirSync(binDir, { recursive: true })
      const dump = JSON.stringify({ entries: [{ id: '7709748506675645704' }] })
      const dumpPath = path.join(binDir, 'yt-dlp.json').replace(/\\/g, '/')
      fs.writeFileSync(path.join(binDir, 'yt-dlp.json'), dump, 'utf8')
      const sh = path.join(binDir, 'yt-dlp')
      fs.writeFileSync(sh, `#!/bin/sh\ncat "${dumpPath}"\n`, 'utf8')
      fs.chmodSync(sh, 0o755)
      if (process.platform === 'win32') {
        fs.writeFileSync(
          path.join(binDir, 'yt-dlp.cmd'),
          `@echo off\r\ntype "${path.join(binDir, 'yt-dlp.json')}"\r\n`,
          'utf8'
        )
      }

      fs.mkdirSync(path.join(tmp, '.crunes', 'runes'), { recursive: true })
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'source'), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, '.crunes', 'config.json'),
        JSON.stringify({
          format: '1',
          runes: {
            source: {
              run: {
                command: '.crunes/runes/source/index.rune.js',
                permissions: JSON.parse(fs.readFileSync(path.resolve(srcDir, '../.crunes-plugin/plugin.json'), 'utf8')).runes.source.run.permissions,
              },
            },
          },
        }),
        'utf8'
      )

      fs.writeFileSync(
        path.join(tmp, 'sources.json'),
        JSON.stringify({
          sources: [{ id: 'tiktok', type: 'tiktok-channel', location: 'https://www.tiktok.com/@testuser' }],
        }),
        'utf8'
      )

      const pathKey = Object.keys(process.env).find(k => k.toLowerCase() === 'path') || 'PATH'
      const env = { ...process.env, [pathKey]: `${binDir}${path.delimiter}${process.env[pathKey] || ''}` }

      const recOut = runCrunes(tmp, ['-p', 'run', 'source', 'record', 'sources.json'], env)
      assert.match(recOut, /tiktok\s+tiktok-channel\s+recorded/)

      const checkOut = runCrunes(tmp, ['-p', 'run', 'source', 'check', 'sources.json'], env)
      assert.match(checkOut, /tiktok\s+tiktok-channel\s+same/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
