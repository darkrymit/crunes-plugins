import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXT_MAP, outlineBrace, outlinePython, outlineSource } from '../src/outline.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '../src')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args, input) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cmd = process.execPath
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  const fullArgs = [cli, ...args]
  return execFileSync(cmd, fullArgs, { cwd, input, encoding: 'utf8' })
}

describe('outlineSource (pure unit)', () => {
  it('collapses brace function/method bodies and strips imports & comments by default', () => {
    const js = [
      "import { x } from 'y'",
      '// top comment',
      'export class Greeter {',
      '  /* doc */',
      '  greet(name) {',
      '    const msg = "hello " + name',
      '    return msg',
      '  }',
      '}',
    ].join('\n')

    const out = outlineSource(js, 'greeter.js')
    assert.ok(!out.includes("import { x }"))
    assert.ok(!out.includes('// top comment'))
    assert.ok(!out.includes('/* doc */'))
    assert.ok(out.includes('export class Greeter {'))
    assert.ok(out.includes('greet(name) { /* ... */ }'))
    assert.ok(!out.includes('const msg'))
  })

  it('preserves comments and imports when requested', () => {
    const js = [
      "import { x } from 'y'",
      '// top comment',
      'function add(a, b) {',
      '  return a + b',
      '}',
    ].join('\n')

    const out = outlineBrace(js, { comments: true, imports: true })
    assert.ok(out.includes("import { x } from 'y'"))
    assert.ok(out.includes('// top comment'))
    assert.ok(out.includes('function add(a, b) { /* ... */ }'))
    assert.ok(!out.includes('return a + b'))
  })

  // A literal read wrongly swallows the rest of the file without any error, so each case checks the next function.
  const after = 'function after() {\n  return 1\n}\n'
  const bodies = {
    'a regex with a quote': String.raw`return x.replace(/['"]/g, '')`,
    'a regex with a backtick': 'return /`/.test(x)',
    'a regex with a brace': String.raw`return /^\{/.test(x)`,
    'a regex with a slash inside a class': String.raw`return x.split(/[/{]/)`,
    'a regex after return and =>': String.raw`return x.filter(y => /"/.test(y))`,
    'a string ending in an escaped backslash': String.raw`return x === '\\' ? '{' : x`,
    'a template ending in an escaped backslash': 'return `${x}\\\\`',
    'a template nested in a template': "return x.map(a => `'${a.replace(/'/g, `'{`)}'`)",
    'a nested template spanning lines': 'return `<ul>${x.map(y => {\n    return `<li>{${y}</li>`\n  })}</ul>`',
    'a division': 'return x / 2 + "{" + x / 3',
    'a string continued on the next line': 'return "a \\\n { b"',
  }
  for (const [name, body] of Object.entries(bodies)) {
    it(`keeps the function after ${name}`, () => {
      const out = outlineSource(`function first(x) {\n  ${body}\n}\n${after}`, 'a.js')
      assert.equal(out, 'function first(x) { /* ... */ }\nfunction after() { /* ... */ }')
    })
  }

  const signatures = {
    'destructured parameters': 'export function first(all, { prefix, now }) {',
    'destructured parameters with nested defaults': "async function first({ a = { b: ')' }, c = [1] } = {}) {",
    'destructured parameters over several lines': 'export function first({\n  a, // not a }) {\n  b = {},\n}) {',
    'typed destructured parameters': 'function first({ a, b }: { a: string; b: number }): string {',
    'an async arrow with destructured parameters': 'const first = async ({ a, b }) => {',
  }
  for (const [name, head] of Object.entries(signatures)) {
    it(`keeps the whole signature for ${name}`, () => {
      const out = outlineSource(`${head}\n  if (a) {\n    return { a }\n  }\n  return 2\n}\n${after}`, 'a.ts')
      assert.equal(out, `${head} /* ... */ }\nfunction after() { /* ... */ }`)
    })
  }

  it('keeps a constructor signature and the method after it', () => {
    const js = 'class A {\n  constructor(x, { y, z } = {}) {\n    this.y = { y }\n  }\n  next() {\n    return 1\n  }\n}'
    assert.equal(
      outlineSource(js, 'a.js'),
      'class A {\n  constructor(x, { y, z } = {}) { /* ... */ }\n  next() { /* ... */ }\n}'
    )
  })

  it('still collapses function expressions chosen by a ternary', () => {
    const js = `var pick = ok ? (function (o) {\n  o.x = 1\n}) : (function (o) {\n  o.y = 2\n})\n${after}`
    const out = outlineSource(js, 'a.js')
    assert.ok(!out.includes('o.x'))
    assert.ok(out.includes('function after() { /* ... */ }'))
  })

  it('still collapses an object passed to a call', () => {
    const js = 'class A {\n  field = make({\n    secret: 1,\n  })\n  next() {\n    return 1\n  }\n}'
    const out = outlineSource(js, 'a.js')
    assert.ok(!out.includes('secret'))
    assert.ok(out.includes('next() { /* ... */ }'))
  })

  it('keeps the method after a Java text block', () => {
    const java = [
      'class A {',
      '  String first() {',
      '    return """',
      '      { "it\'s": "open"',
      '      """;',
      '  }',
      '  String after() {',
      '    return "";',
      '  }',
      '}',
    ].join('\n')
    assert.equal(
      outlineSource(java, 'A.java'),
      'class A {\n  String first() { /* ... */ }\n  String after() { /* ... */ }\n}'
    )
  })

  it('does not read JSX closing tags as a regex', () => {
    const jsx = `function first() {\n  return <p>{a}<br /> {b}</p>\n}\n${after}`
    assert.equal(outlineSource(jsx, 'a.jsx'), 'function first() { /* ... */ }\nfunction after() { /* ... */ }')
  })

  it('collapses Python function bodies into ellipsis', () => {
    const py = [
      'import os',
      '# helper comment',
      'class Service:',
      '    def run(self, x):',
      '        """Run it."""',
      '        y = x + 1',
      '        return y',
    ].join('\n')

    const out = outlineSource(py, 'service.py')
    assert.ok(!out.includes('import os'))
    assert.ok(!out.includes('# helper comment'))
    assert.ok(out.includes('class Service:'))
    assert.ok(out.includes('    def run(self, x):'))
    assert.ok(out.includes('        ...'))
    assert.ok(!out.includes('y = x + 1'))
  })
})

it('a folder is searched, and may be searched, for exactly the supported file types', () => {
  const pattern = `**/*.{${Object.keys(EXT_MAP).map(e => e.slice(1)).sort().join(',')}}`
  const { allow } = JSON.parse(fs.readFileSync(path.resolve(srcDir, '../.crunes-plugin/plugin.json'), 'utf8')).runes.outline.run.permissions
  assert.ok(allow.includes(`fs.glob:**::${pattern}`), `plugin.json does not grant ${pattern}`)
  assert.ok(fs.readFileSync(path.join(srcDir, 'index.rune.js'), 'utf8').includes(`'${pattern}'`), `the rune does not ask for ${pattern}`)
})

describe('outline.rune.js (E2E isolate)', () => {
  it('outlines files with flags and reads piped stdin', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-outline-test-'))
    try {
      fs.mkdirSync(path.join(tmp, '.crunes', 'runes'), { recursive: true })
      fs.cpSync(srcDir, path.join(tmp, '.crunes', 'runes', 'outline'), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, '.crunes', 'config.json'),
        JSON.stringify({
          format: '1',
          runes: {
            outline: {
              run: {
                command: '.crunes/runes/outline/index.rune.js',
                permissions: JSON.parse(fs.readFileSync(path.resolve(srcDir, '../.crunes-plugin/plugin.json'), 'utf8')).runes.outline.run.permissions,
              },
            },
          },
        }),
        'utf8'
      )
      fs.writeFileSync(
        path.join(tmp, 'app.js'),
        "import { foo } from './foo.js'\n// note\nfunction main() {\n  return foo()\n}\n",
        'utf8'
      )
      fs.writeFileSync(
        path.join(tmp, 'worker.py'),
        'def work():\n    return 42\n',
        'utf8'
      )

      const jsOut = runCrunes(tmp, ['-p', 'run', 'outline', 'show', 'app.js'])
      assert.match(jsOut, /function main\(\) \{ \/\* \.\.\. \*\/ \}/)
      assert.doesNotMatch(jsOut, /import \{ foo \}/)
      assert.doesNotMatch(jsOut, /return foo\(\)/)

      const withFlags = runCrunes(tmp, ['-p', 'run', 'outline', 'show', 'app.js', '-c', '-i'])
      assert.match(withFlags, /import \{ foo \}/)
      assert.match(withFlags, /\/\/ note/)

      const pyOut = runCrunes(tmp, ['-p', 'run', 'outline', 'show', 'worker.py'])
      assert.match(pyOut, /def work\(\):/)
      assert.match(pyOut, /\.\.\./)

      const tree = {
        'mod/b.js': 'function b() {\n  return 1\n}\n',
        'mod/a/deep.py': 'def deep():\n    return 1\n',
        'mod/notes.md': '# notes\n',
        'mod/node_modules/x/x.js': 'function vendored() {}\n',
        'mod/pkg/node_modules/y/y.js': 'function nestedVendored() {}\n',
        'docs/readme.md': '# docs\n',
      }
      for (const [file, text] of Object.entries(tree)) {
        fs.mkdirSync(path.join(tmp, path.dirname(file)), { recursive: true })
        fs.writeFileSync(path.join(tmp, file), text, 'utf8')
      }
      const folder = runCrunes(tmp, ['-p', 'run', 'outline', 'show', 'mod/', 'docs'])
      assert.ok(folder.indexOf('// mod/a/deep.py') !== -1 && folder.indexOf('// mod/a/deep.py') < folder.indexOf('// mod/b.js'))
      assert.match(folder, /function b\(\) \{ \/\* \.\.\. \*\/ \}/)
      assert.doesNotMatch(folder, /notes|endored/)
      assert.match(folder, /^- no supported code files in: docs$/m)
      assert.match(runCrunes(tmp, ['-p', 'run', 'outline', 'show', '.']), /^\/\/ mod\/b\.js$/m)

      // Installed with -g it serves any folder, so a place outside the current one has to work too.
      const far = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-far-'))
      try {
        fs.writeFileSync(path.join(far, 'far.js'), 'function distant() {\n  return 1\n}\n')
        assert.match(runCrunes(tmp, ['-p', 'run', 'outline', 'show', path.join(far, 'far.js')]), /function distant\(\)/)
        assert.match(runCrunes(tmp, ['-p', 'run', 'outline', 'show', far]), /function distant\(\)/)
      } finally {
        fs.rmSync(far, { recursive: true, force: true })
      }

      const inside = runCrunes(tmp, ['-p', 'run', 'outline', 'show', 'docs/../app.js'])
      assert.match(inside, /function main\(\)/)

      // A project with a list of its own from before folders worked still gets its files.
      const configFile = path.join(tmp, '.crunes', 'config.json')
      const config = JSON.parse(fs.readFileSync(configFile, 'utf8'))
      config.runes.outline.run.permissions = { allow: ['fs.read:.', 'fs.read:**'] }
      fs.writeFileSync(configFile, JSON.stringify(config))
      const mixed = runCrunes(tmp, ['-p', 'run', 'outline', 'show', 'app.js', 'mod'])
      assert.match(mixed, /function main\(\)/)
      assert.match(mixed, /^- skipping folder mod: .*not permitted/m)
      assert.throws(() => runCrunes(tmp, ['-p', 'run', 'outline', 'show', 'mod']), /not permitted/)

      const piped = runCrunes(tmp, ['-p', 'run', 'outline', 'show', '-'], 'function hi() {\n  return 1\n}\n')
      assert.match(piped, /function hi\(\) \{ \/\* \.\.\. \*\/ \}/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
