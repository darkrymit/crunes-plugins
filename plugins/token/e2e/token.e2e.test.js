import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runCrunes } from '../../../scripts/crunes-under-test.js'

const pluginDir = path.resolve(import.meta.dirname, '..')
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, '.crunes-plugin/plugin.json'), 'utf8'))

describe('token rune, run by crunes', () => {
  it('counts file, warns on budget, sweeps directory, and reads piped stdin', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-token-test-'))
    try {
      fs.mkdirSync(path.join(tmp, '.crunes', 'runes'), { recursive: true })
      fs.cpSync(path.join(pluginDir, 'src'), path.join(tmp, '.crunes', 'runes', 'token'), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, '.crunes', 'config.json'),
        JSON.stringify({
          format: '1',
          runes: {
            token: {
              run: {
                command: '.crunes/runes/token/index.rune.js',
                permissions: manifest.runes.token.run.permissions,
              },
            },
          },
        }),
        'utf8'
      )
      fs.writeFileSync(path.join(tmp, 'sample.txt'), 'Hello world from crunes token test.\nLine two.\n', 'utf8')
      fs.writeFileSync(path.join(tmp, 'sample2.txt'), 'Another sample file for directory sweep.\n', 'utf8')

      const single = runCrunes(tmp, ['-p', 'run', 'token', 'count', 'sample.txt'])
      assert.match(single, /^Target\tOpenAI tokens\tClaude tokens\tChars\tLines\nsample\.txt\t\d+\t\d+\t/m)

      const warned = runCrunes(tmp, ['-p', 'run', 'token', 'count', 'sample.txt', '--warn', '1'])
      assert.match(warned, /sample\.txt exceeds token budget of 1/)

      const dir = runCrunes(tmp, ['-p', 'run', 'token', 'count', '.', '--model', 'claude'])
      assert.match(dir, /^Target\tClaude tokens\tChars\tLines$[\s\S]*^Total \(2 files\)\t\d+\t/m)

      const piped = runCrunes(tmp, ['-p', 'run', 'token', 'count', '-'], 'Hello from piped stdin test stream\n')
      assert.match(piped, /^stdin\t\d+\t\d+\t35\t2$/m)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
