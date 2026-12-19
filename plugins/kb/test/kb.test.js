import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../src')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cmd = process.execPath
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  const fullArgs = [cli, ...args]
  return execFileSync(cmd, fullArgs, { cwd, encoding: 'utf8' })
}

describe('kb.rune.js (E2E isolate)', () => {
  it('reads every configured root with the grants the manifest ships', () => {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.crunes-plugin/plugin.json'), 'utf8'))
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-kb-roots-'))
    try {
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'kb'), { recursive: true })
      const rune = { vars: { roots: ['one', 'two/docs'] }, run: { command: '.crunes/runes/kb/index.rune.js', permissions: manifest.runes.kb.run.permissions } }
      fs.writeFileSync(path.join(tmp, '.crunes', 'config.json'), JSON.stringify({ format: '1', runes: { kb: rune } }), 'utf8')
      for (const root of rune.vars.roots) {
        const id = root.replace('/', '-')
        fs.mkdirSync(path.join(tmp, root), { recursive: true })
        fs.writeFileSync(path.join(tmp, root, 'index.md'), `---\nokf_version: "0.2"\nkb: ${id}\nkb_version: "0.2"\n---\n# Bundle ${id}\n\nText of ${id}.\n`, 'utf8')
      }

      const listOut = runCrunes(tmp, ['-p', 'run', 'kb', 'list'])
      assert.match(listOut, /Bundle one/)
      assert.match(listOut, /Bundle two-docs/)
      assert.doesNotMatch(listOut, /could not search/)
      assert.match(runCrunes(tmp, ['-p', 'run', 'kb', 'read', 'two-docs']), /Text of two-docs/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('lists bundles, reads a document, and checks links', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-kb-test-'))
    try {
      fs.mkdirSync(path.join(tmp, '.crunes', 'runes'), { recursive: true })
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'kb'), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, '.crunes', 'config.json'),
        JSON.stringify({
          format: '1',
          runes: {
            kb: {
              vars: { roots: ['.'] },
              run: {
                command: '.crunes/runes/kb/index.rune.js',
                permissions: { allow: ['fs.glob:**/*.md', 'fs.read:**'] },
              },
            },
          },
        }),
        'utf8'
      )

      const bundleDir = path.join(tmp, 'docs', 'kb', 'sample')
      fs.mkdirSync(path.join(bundleDir, 'notes'), { recursive: true })
      fs.writeFileSync(
        path.join(bundleDir, 'index.md'),
        '---\nokf_version: "0.2"\nkb: sample\nkb_version: "0.2"\n---\n# Sample Bundle\n\nTest bundle.\n\n## Categories\n\n* [notes](/notes/index.md)\n',
        'utf8'
      )
      fs.writeFileSync(
        path.join(bundleDir, 'notes', 'index.md'),
        '# Notes\n\n* [first](/notes/first.md "First") - First note.\n',
        'utf8'
      )
      fs.writeFileSync(
        path.join(bundleDir, 'notes', 'first.md'),
        '---\ntype: note\ntitle: First Note\ndescription: A sample note\ntags: [test]\n---\n# First Note\n\nBody text.\n',
        'utf8'
      )

      const vendored = path.join(tmp, 'pkg', 'node_modules', 'dep', 'kb')
      fs.mkdirSync(vendored, { recursive: true })
      fs.writeFileSync(path.join(vendored, 'index.md'), '---\nkb: vendored\nkb_version: "0.2"\n---\n# Vendored\n', 'utf8')

      const listOut = runCrunes(tmp, ['-p', 'run', 'kb', 'list'])
      assert.match(listOut, /Sample Bundle/)
      assert.match(listOut, /sample\/notes/)
      assert.doesNotMatch(listOut, /vendored/i)

      const indexOut = runCrunes(tmp, ['-p', 'run', 'kb', 'read', 'sample/notes'])
      assert.match(indexOut, /First Note/)

      assert.match(runCrunes(tmp, ['-p', 'run', 'kb', 'read', './docs/kb/sample/notes/first.md']), /Body text\./)

      const readOut = runCrunes(tmp, ['-p', 'run', 'kb', 'read', 'sample/notes/first.md'])
      assert.match(readOut, /Body text\./)

      const brokenOut = runCrunes(tmp, ['-p', 'run', 'kb', 'broken', '--all'])
      assert.match(brokenOut, /All links valid/)

      const partial = runCrunes(tmp, ['-p', 'run', 'kb', 'broken', '--all', '--limit', '1'])
      assert.doesNotMatch(partial, /All links valid/)
      assert.match(partial, /Stopped after 1 document\(s\) \(--limit\)/)

      const deadOut = runCrunes(tmp, ['-p', 'run', 'kb', 'dead', '--all'])
      assert.match(deadOut, /All 2 document\(s\) are referenced/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
