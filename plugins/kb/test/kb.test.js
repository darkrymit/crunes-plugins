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

/** The permissions the plugin ships, and that to import its files, which only a rune of a project needs. */
const asProjectRune = manifest => ({ allow: [...manifest.runes.kb.run.permissions.allow, 'fs.read:.crunes/runes/kb/**'] })

describe('kb.rune.js (E2E isolate)', () => {
  it('reads every configured root with the grants the manifest ships', () => {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../crunes.json'), 'utf8'))
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-kb-roots-'))
    try {
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'kb'), { recursive: true })
      const rune = { vars: { roots: ['one', 'two/docs'] }, run: { command: '.crunes/runes/kb/index.rune.js', permissions: asProjectRune(manifest) } }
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

  it('fills in a template from the values of its bundle, and says so when it cannot', () => {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../crunes.json'), 'utf8'))
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-kb-template-'))
    const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true }); fs.writeFileSync(path.join(tmp, file), text) }
    const read = (...refs) => runCrunes(tmp, ['-p', 'run', 'kb', 'read', ...refs])
    try {
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'kb'), { recursive: true })
      write('.crunes/config.json', JSON.stringify({ runes: { kb: { vars: manifest.runes.kb.vars, run: { command: '.crunes/runes/kb/index.rune.js', permissions: asProjectRune(manifest) } } } }))
      write('docs/kb/index.md', '---\nkb: t\nkb_version: "0.2"\n---\n# T\n')
      write('docs/kb/values.json', JSON.stringify({ team: { name: 'A & B' }, services: [{ name: 'web', port: 80 }, { name: 'db', port: 5432 }], beta: false }))
      write('docs/kb/services.md', '---\ntype: spec\nkb_template: mustache\n---\n# {{team.name}}\n\n{{#services}}\n- {{name}} of {{team.name}}: {{port}}\n{{/services}}\n{{#beta}}\n## Beta\n{{/beta}}\n{{^beta}}\n## Done\n{{/beta}}\n')
      write('docs/kb/wrong.md', '---\nkb_template: mustache\n---\n# Wrong\n\n{{#services}}{{colour}}{{/services}}\n')
      write('docs/kb/plain.md', '---\ntype: spec\n---\n# Plain {{team.name}}\n\nSee [services](/services.md).\n')

      const page = read('t/services')
      assert.match(page, /# A & B\n\n- web of A & B: 80\n- db of A & B: 5432\n## Done/)
      assert.doesNotMatch(page, /Beta|\{\{/)
      assert.match(read('t/plain'), /# Plain \{\{team\.name\}\}[\s\S]*## Done/) // the brief of the linked page is filled in too
      assert.match(read('t/wrong'), /! not filled in, shown as written: no value for \{\{colour\}\}[\s\S]*\{\{#services\}\}/)
      write('docs/kb/part.md', '---\nkb_template: mustache\n---\n{{>other}}\n')
      write('docs/kb/none.md', '---\nkb_template: mustache\n---\n{{nothing}}\n')
      write('docs/kb/values.json', JSON.stringify({ team: { name: 'A & B' }, services: [], beta: false, nothing: null }))
      assert.match(read('t/part'), /! not filled in[^\n]*cannot include/)
      assert.match(read('t/none'), /! not filled in[^\n]*no value for \{\{nothing\}\}/)
      fs.rmSync(path.join(tmp, 'docs/kb/values.json'))
      assert.match(read('t/services'), /there is no docs\/kb\/values\.json/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('ships knowledge that has no broken links, and that crunes docs can show', () => {
    const plugin = path.resolve(__dirname, '..')
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-kb-docs-'))
    const env = { ...process.env, CRUNES_STORE: path.join(tmp, 'store'), CRUNES_NO_GLOBAL: '1' }
    const crunes = (...args) => execFileSync(process.execPath, [localCrunesCli, '-p', ...args], { cwd: tmp, encoding: 'utf8', env })
    try {
      fs.mkdirSync(path.join(tmp, '.crunes'), { recursive: true })
      fs.mkdirSync(path.join(tmp, 'store'))
      fs.cpSync(path.join(plugin, 'docs'), path.join(tmp, 'docs/kb'), { recursive: true })
      fs.writeFileSync(path.join(tmp, '.crunes/config.json'), JSON.stringify({ plugins: { 'crunes@kb': true } }))
      fs.writeFileSync(path.join(tmp, 'store/packages.json'), JSON.stringify({ format: '1', plugins: { 'crunes@kb': { version: '0', path: plugin } }, libraries: {} }))

      assert.doesNotMatch(crunes('run', 'kb', 'broken', '--all'), /✗/)
      assert.match(crunes('run', 'kb', 'dead', '--all'), /✓ All/)
      const pages = JSON.parse(crunes('docs', 'read', 'kb/recipes/*', 'kb/specs/*', '--format', 'json'))
      assert.equal(pages.length, 6)
      for (const { reference, title, description } of pages) {
        const [, folder, name] = reference.split('/')
        const index = fs.readFileSync(path.join(plugin, 'docs', folder, 'index.md'), 'utf8').replaceAll('\r\n', '\n')
        assert.ok(index.includes(`* [${title}](/${folder}/${name}.md) - ${description}\n`), `${reference} in its index`)
      }
      assert.match(pages.find(p => p.reference === 'kb/recipes/begin').text, /folders of this project: `docs\/kb`/)
      assert.match(pages.find(p => p.reference === 'kb/recipes/links').text, /kb broken --all/)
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
