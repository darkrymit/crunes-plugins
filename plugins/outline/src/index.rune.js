import { fs, rune, section, stdin } from '@utils'
import { outlineSource } from './outline.js'

// Every key of EXT_MAP. Spelled out because crunes.json has to grant this very string.
const CODE_FILES = '**/*.{c,cjs,cpp,cs,go,h,java,js,jsx,kt,mjs,py,rs,scala,ts,tsx}'

// A path through `..` is checked as written and refused even inside the project; its full form is not.
const plain = p => (p.split(/[\\/]/).includes('..') ? fs.resolve(p) : p)

async function listCodeFiles(dir) {
  const matched = await fs.glob(CODE_FILES, { cwd: await plain(dir), ignore: ['**/node_modules/**', '**/.git/**'] })
  const prefix = dir.replace(/[/\\]+$/, '')
  return matched
    .sort()
    .map(m => (prefix === '.' ? m : `${prefix}/${m}`))
}

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('show', 'Print structural code outline for files or piped stdin', c => {
      c.positional('[targets...]', 'Files, folders, or - for piped stdin')
       .option('-c, --comments', 'Preserve comments and docstrings (default: false)', false)
       .option('-i, --imports', 'Preserve import statements (default: false)', false)
    })
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const targets = parsed.targets ?? parsed._ ?? []
  const options = {
    comments: Boolean(parsed.comments),
    imports: Boolean(parsed.imports),
  }

  if (targets.length === 0 || (targets.length === 1 && targets[0] === '-')) {
    if (stdin.isTTY && targets.length === 0) {
      throw new Error('no target file provided and stdin is a TTY. Usage: crunes -p run outline show <files or folders...> or cat file | crunes -p run outline show -')
    }
    const content = await stdin.read()
    if (content == null) {
      throw new Error('stdin is a TTY; pipe input or pass target files')
    }
    const outlined = outlineSource(content, '', options)
    return [
      section.create('outline', {
        type: 'code',
        content: outlined,
        files: [{ target: 'stdin', lines: outlined ? outlined.split('\n').length : 0 }],
        warnings: [],
      }),
    ]
  }

  const paths = []
  const warnings = []
  let hasFolder = false

  for (const target of targets) {
    let st
    try {
      st = await fs.stat(await plain(target))
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        warnings.push(`target not found: ${target}`)
        continue
      }
      throw err
    }

    if (st.isDirectory) {
      hasFolder = true
      let found
      try {
        found = await listCodeFiles(target)
      } catch (err) {
        // A project whose own `allow` lacks the listing grant still gets the files it named.
        warnings.push(`skipping folder ${target}: ${err.message}`)
        continue
      }
      if (found.length === 0) warnings.push(`no supported code files in: ${target}`)
      paths.push(...found)
    } else {
      paths.push(target)
    }
  }

  const outBlocks = []
  const files = []

  for (const target of paths) {
    const content = await fs.read(await plain(target))
    const outlined = outlineSource(content, target, options)
    files.push({ target, lines: outlined ? outlined.split('\n').length : 0 })
    if (targets.length > 1 || hasFolder) {
      outBlocks.push(`// ${target}\n${outlined}`)
    } else {
      outBlocks.push(outlined)
    }
  }

  if (files.length === 0 && warnings.length > 0) {
    throw new Error(warnings.join('\n'))
  }

  const out = [section.create('outline', {
    type: 'code',
    content: outBlocks.join('\n\n'),
    ...(files.length === 1 && { lang: files[0].target.split('.').pop() }),
    files,
    warnings,
  })]
  if (warnings.length > 0) out.push(section.create('outline-warnings', { type: 'list', items: warnings }))
  return out
}
