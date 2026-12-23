import { fs, rune, section, shell } from '@utils'
import {
  ARMED_DIR,
  formatDuration,
  isAbandoned,
  listSignals,
  newSignal,
  newToken,
  parseDuration,
  parseSignal,
  replacedBy,
  selectSignals,
  shellQuote,
  sleeperCommand,
} from './signal.js'

const fileOf = token => `${ARMED_DIR}/${token}.json`

/** Every armed timer; files that are damaged or whose sleeper is gone are cleared away. */
async function readArmed(now) {
  await fs.mkdir(ARMED_DIR)
  const armed = []
  for (const file of await fs.glob('*.json', { cwd: ARMED_DIR })) {
    const path = `${ARMED_DIR}/${file}`
    const text = await fs.read(path, { throw: false })
    if (text === null) continue
    const sig = parseSignal(text)
    if (sig && !isAbandoned(sig, now)) armed.push(sig)
    else await fs.remove(path)
  }
  return armed
}

async function removeAll(signals) {
  for (const s of signals) await fs.remove(fileOf(s.token))
}

// A command that cannot start would fail unseen when the timer fires, so it is looked up while someone is watching.
async function assertCommand(name) {
  const known = async cmd => (await shell.exec(`command -v ${shellQuote([cmd])}`, { throw: false })).exitCode === 0
  // `node`, which every timer needs, tells a missing command from a shell that has no `command -v`.
  if (!(await known(name)) && (await known('node'))) throw new Error(`command not found: ${name}. Nothing was armed`)
}

function asArray(val) {
  if (val === undefined || val === null) return []
  return Array.isArray(val) ? val.map(String) : [String(val)]
}

function out(key, content, data = {}) {
  return [section.create(`signal:${key}`, { type: 'markdown', content, ...data })]
}

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('set', 'Arm or re-arm a named timer that runs a command when it expires', c => {
      c.positional('<name>', 'Signal name (use / to group, e.g. cache/claude/abc/20m)')
       .positional('[cmd...]', 'Command to run on fire, after --')
       .option('--in <duration>', 'Delay before firing (e.g. 40m, 1h30m, 90s)')
    })
    .command('cancel', 'Cancel signals by name or prefix (idempotent)', c => {
      c.positional('[names...]', 'Signal names')
       .option('--prefix <prefix>', 'Cancel every signal whose name starts with prefix')
    })
    .command('list', 'List armed signals', c => {
      c.positional('[prefix]', 'Only names starting with prefix')
       .option('--json', 'Print JSON', false)
    })
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const cmd = parsed.$command

  const now = Date.now()

  if (cmd === 'set') {
    if (!parsed.in) throw new Error('--in <duration> is required')
    const durationMs = parseDuration(parsed.in)
    const sig = newSignal({ name: parsed.name, durationMs, cmd: asArray(parsed.cmd), now, token: newToken() })
    await assertCommand(sig.cmd[0])
    await fs.mkdir(ARMED_DIR)
    // Written under another name first, so a crash or a reader never meets half a file.
    const partial = `${ARMED_DIR}/${sig.token}.tmp`
    await fs.write(partial, JSON.stringify(sig, null, 2))
    await fs.move(partial, fileOf(sig.token))
    await removeAll(replacedBy(await readArmed(now), sig))
    const scriptPath = `${CRUNES_PLUGIN_ROOT}/src/sleeper.mjs`.replace(/\\/g, '/')
    await shell.job.start(sleeperCommand({ scriptPath, token: sig.token, durationMs }))
    return out('set', `armed ${sig.name} for ${formatDuration(durationMs)}`, { signal: sig })
  }

  if (cmd === 'cancel') {
    const hits = selectSignals(await readArmed(now), { names: asArray(parsed.names), prefix: parsed.prefix })
    await removeAll(hits)
    return out('cancel', `cancelled ${hits.length} signal${hits.length === 1 ? '' : 's'}`, { cancelled: hits.map(s => s.name) })
  }

  if (cmd === 'list') {
    const rows = listSignals(await readArmed(now), { prefix: parsed.prefix, now })
    if (parsed.json) return [section.create('signal:list', { type: 'json', value: rows })]
    if (rows.length === 0) return out('list', 'no armed signals', { signals: rows })
    return [section.create('signal:list', {
      type: 'table',
      columns: ['Name', 'Fires in', 'Command'],
      rows: rows.map(s => [s.name, formatDuration(s.remainingMs), shellQuote(s.cmd)]),
      signals: rows,
    })]
  }

  return rune.helpSection()
}
