import { fs, rune, section, stdin } from '@utils'
import { estimateTokens, formatNumber, tokenTable } from './estimate.js'

// A path through `..` is checked as written and refused even inside the project; its full form is not.
const plain = p => (p.split(/[\\/]/).includes('..') ? fs.resolve(p) : p)

async function collectFiles(target) {
  let st
  try {
    st = await fs.stat(await plain(target))
  } catch (err) {
    if (err && err.code === 'ENOENT') return []
    throw err
  }

  if (st.isFile) return [target]

  if (st.isDirectory) {
    const matched = await fs.glob('**/*', {
      cwd: await plain(target),
      ignore: ['**/node_modules/**', '**/.git/**'],
    })
    const prefix = target.replace(/[/\\]+$/, '')
    return matched.map(m => (prefix === '.' ? m : `${prefix}/${m}`))
  }

  return []
}

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('count', 'Count tokens for target files, directories, or piped stdin', c => {
      c.positional('[targets...]', 'Files, directories, or - for piped stdin')
       .option('-m, --model <model>', 'Target model estimation (claude, openai, both)')
       .option('-w, --warn <tokens>', 'Warn if Claude token count exceeds threshold')
    })
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const targets = parsed.targets ?? parsed._ ?? []
  const model = parsed.model || 'both'
  const warnLimit = parsed.warn != null ? parseInt(parsed.warn, 10) : null

  if (targets.length === 0 || (targets.length === 1 && targets[0] === '-')) {
    if (stdin.isTTY && targets.length === 0) {
      throw new Error('no target file provided and stdin is a TTY. Usage: crunes -p run token count <files...> or cat file | crunes -p run token count -')
    }
    const content = await stdin.read()
    if (content == null) {
      throw new Error('stdin is a TTY; pipe input or pass target files')
    }
    const stats = estimateTokens(content)
    const overBudget = Boolean(warnLimit && stats.claude > warnLimit)
    const warnings = overBudget
      ? [`stdin exceeds token budget of ${formatNumber(warnLimit)} (Claude: ~${formatNumber(stats.claude)})`]
      : []
    return tokenSections([{ target: 'stdin', ...stats, overBudget }], { count: 1, ...stats }, warnings, model)
  }

  const allFiles = []
  const warnings = []

  for (const t of targets) {
    const found = await collectFiles(t)
    if (found.length === 0) {
      warnings.push(`target not found or empty: ${t}`)
    } else {
      allFiles.push(...found)
    }
  }

  if (allFiles.length === 0) {
    throw new Error('no matching files found')
  }

  const results = []
  let totalChars = 0
  let totalWords = 0
  let totalLines = 0
  let totalOpenai = 0
  let totalClaude = 0

  for (const file of allFiles) {
    const content = await fs.read(await plain(file))
    const stats = estimateTokens(content)
    const overBudget = Boolean(warnLimit && stats.claude > warnLimit)

    results.push({ target: file, ...stats, overBudget })

    if (overBudget) {
      warnings.push(`${file} exceeds token budget of ${formatNumber(warnLimit)} (Claude: ~${formatNumber(stats.claude)})`)
    }

    totalChars += stats.chars
    totalWords += stats.words
    totalLines += stats.lines
    totalOpenai += stats.openai
    totalClaude += stats.claude
  }

  const summary = {
    count: results.length,
    chars: totalChars,
    words: totalWords,
    lines: totalLines,
    openai: totalOpenai,
    claude: totalClaude,
  }

  return tokenSections(results, summary, warnings, model)
}

function tokenSections(files, summary, warnings, model) {
  const out = [section.create('token', { ...tokenTable(files, summary, model), files, summary, warnings })]
  if (warnings.length > 0) out.push(section.create('token-warnings', { type: 'list', items: warnings }))
  return out
}
