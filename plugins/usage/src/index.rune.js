import { env, fs, os, rune, section, shell } from '@utils'
import { EXTENSION_ROOTS, PLACES, claudeToolLabel, formatTable, parseAgy, parseClaude, parseCodex, pickNewest } from './usage.js'

const TIMEOUT_MS = 30000
const CLIENT = { name: 'crunes-usage', title: 'crunes usage', version: '1.0.0' }

function failure(tool, reason) {
  return { tool, limit: '-', left: null, resetsAt: null, note: reason }
}

// The command that starts a tool: from the PATH, else from a folder it is known to install to.
async function locate(tool) {
  const onPath = await shell.exec(`command -v ${tool}`, { throw: false })
  if (onPath.exitCode === 0) return tool
  const { files, extension } = PLACES[tool]
  for (const file of files) if (await fs.exists(file)) return file
  if (extension) {
    const found = await Promise.all(EXTENSION_ROOTS.map(async root => {
      if (!(await fs.exists(root))) return []
      return (await fs.glob(extension, { cwd: root })).map(path => `${root}/${path}`)
    }))
    const newest = pickNewest(found.flat(), tool)
    if (newest) return newest
  }
  throw new Error('not installed')
}

// Runs a tool that prints its usage and exits.
async function ask(command, env = {}) {
  try {
    return await shell.exec(command, { throw: false, timeout: TIMEOUT_MS, env })
  } catch (err) {
    throw /timed out/.test(err.message) ? new Error('did not answer within 30 s') : err
  }
}

// Starts `codex app-server`, asks for rate limits, and always stops the process.
async function askCodex(command) {
  const session = shell.spawn(command)
  const stop = () => {
    try {
      session.kill()
    } catch {
      // already stopped
    }
  }
  let timedOut = false
  let timer = null
  try {
    const reader = session.stdout.getReader()
    const writer = session.stdin.getWriter()
    session.open()
    timer = setTimeout(() => {
      timedOut = true
      stop()
    }, TIMEOUT_MS)
    const send = msg => writer.write(JSON.stringify(msg) + '\n')
    await send({ id: 1, method: 'initialize', params: { clientInfo: CLIENT } })
    let buf = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error(timedOut ? 'did not answer within 30 s' : 'stopped before answering')
      buf += value
      let nl
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (!line) continue
        let msg
        try {
          msg = JSON.parse(line)
        } catch {
          continue
        }
        if (msg.id === 1) {
          await send({ method: 'initialized' })
          await send({ id: 2, method: 'account/rateLimits/read', params: {} })
        } else if (msg.id === 2) {
          return msg
        }
      }
    }
  } finally {
    clearTimeout(timer)
    stop()
  }
}

async function codexRows() {
  return parseCodex(await askCodex(`${await locate('codex')} app-server`))
}

const slashed = dir => dir.replace(/\\/g, '/').replace(/\/+$/, '')

// One spelling per folder, so a folder found twice is read once.
async function folderId(dir) {
  const full = slashed(await fs.resolve(dir))
  return os.platform === 'win32' ? full.toLowerCase() : full
}

// Shortcut: globs ~/.claude* + CLAUDE_CONFIG_DIR only; upgrade: non-standard dirs -> explicit config list.
// Every Claude config folder: ~/.claude, isolated setups beside it named ~/.claude-<name>, and
// CLAUDE_CONFIG_DIR when set. A denied or failed search falls back to the default folder (null).
async function findClaudeDirs() {
  let dirs = []
  try {
    const rels = await fs.glob('.claude*', { cwd: '~', onlyDirectories: true, dot: true })
    dirs = rels.map(rel => `~/${slashed(rel)}`)
  } catch { /* not permitted */ }

  const configDir = await env.read('CLAUDE_CONFIG_DIR')
  if (configDir) {
    const own = slashed(configDir)
    const known = await Promise.all(dirs.map(folderId))
    if (!known.includes(await folderId(own))) dirs.push(own)
  }
  return dirs.length ? dirs : [null]
}

async function claudeRowsForDir(claudeBin, dir) {
  const tool = claudeToolLabel(dir)
  // An empty CLAUDECODE lets it start inside a Claude Code session. MSYS_NO_PATHCONV stops Git Bash
  // from rewriting "/usage" into a Windows path.
  const extraEnv = { CLAUDECODE: '', MSYS_NO_PATHCONV: '1' }
  if (dir) extraEnv.CLAUDE_CONFIG_DIR = await fs.resolve(dir)
  try {
    const res = await ask(`${claudeBin} -p /usage --no-session-persistence`, extraEnv)
    if (res.exitCode !== 0) throw new Error(`failed (exit ${res.exitCode}); is it signed in?`)
    return parseClaude(res.stdout, Date.now()).map(row => ({ tool, ...row }))
  } catch (err) {
    return [failure(tool, err.message)]
  }
}

async function claudeRows() {
  const [claudeBin, dirs] = await Promise.all([locate('claude'), findClaudeDirs()])
  const groups = await Promise.all(dirs.map(dir => claudeRowsForDir(claudeBin, dir)))
  return groups.flat()
}

async function agyRows() {
  const res = await ask(`${await locate('agy')} usage --json`)
  if (res.exitCode !== 0) throw new Error(`failed (exit ${res.exitCode}); needs agy 1.5.22 or newer, signed in`)
  return parseAgy(res.stdout)
}

const TOOLS = { codex: codexRows, claude: claudeRows, agy: agyRows }

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .positional('[tool]', 'codex, claude or agy (default: all)')
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const tool = parsed.tool ?? parsed._?.[0] ?? null
  if (tool && !TOOLS[tool]) throw new Error(`unknown tool "${tool}". Use codex, claude or agy`)
  const names = tool ? [tool] : Object.keys(TOOLS)
  // Each tool runs at the same time; one failure becomes its own row.
  const groups = await Promise.all(names.map(async n => {
    try {
      return (await TOOLS[n]()).map(row => ({ tool: n, ...row }))
    } catch (err) {
      return [failure(n, err.message)]
    }
  }))
  return [section.create('usage', { type: 'markdown', content: formatTable(groups.flat()) })]
}
