// Pure timer logic for the signal plugin: no @utils imports so node --test can load it.
//
// Every armed timer is a file of its own, ~/.signal/armed/<token>.json, so commands that run at
// the same moment never overwrite each other and a damaged file costs one timer, not all. Its
// sleeper (src/sleeper.mjs) fires it only while that file exists: a cancel or a re-arm deletes
// the file, and the sleeper notices and exits. Nothing is ever killed: jobs are filed per project
// folder, so a cancel run from another folder could not reach them.

export const ARMED_DIR = '~/.signal/armed'

// A timer this late lost its sleeper, as after a restart.
const ABANDONED_MS = 5 * 60_000

const UNIT_MS = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

export function parseDuration(input) {
  const raw = String(input ?? '').trim()
  if (!raw) throw new Error('duration is required (e.g. 40m, 1h30m, 90s)')
  const tokenRe = /(\d+(?:\.\d+)?)(ms|s|m|h|d)/gi
  let total = 0
  let matched = 0
  let match
  while ((match = tokenRe.exec(raw)) !== null) {
    if (match.index !== matched) break
    matched += match[0].length
    total += parseFloat(match[1]) * UNIT_MS[match[2].toLowerCase()]
  }
  if (matched !== raw.length || total <= 0) {
    throw new Error(`invalid duration: "${raw}" (expected e.g. 40m, 1h30m, 90s)`)
  }
  return Math.round(total)
}

export function newToken(random = Math.random) {
  return random().toString(36).slice(2, 10) + random().toString(36).slice(2, 10)
}

export function newSignal({ name, durationMs, cmd, now, token }) {
  const clean = String(name ?? '').trim()
  if (!clean) throw new Error('signal name is required')
  if (!Array.isArray(cmd) || cmd.length === 0) throw new Error('command is required: set <name> --in <dur> -- <cmd...>')
  return { name: clean, token, durationMs, cmd, createdAt: now, firesAt: now + durationMs }
}

/** The timer a file holds, or null when the file is damaged. */
export function parseSignal(text) {
  try {
    const sig = JSON.parse(text)
    return sig && sig.name && sig.token && Array.isArray(sig.cmd) ? sig : null
  } catch {
    return null
  }
}

export function isAbandoned(sig, now) {
  return now - sig.firesAt > ABANDONED_MS
}

/** The timers `sig` takes over from; of two armed at once under one name, exactly one stays. */
export function replacedBy(all, sig) {
  return all.filter(
    s =>
      s.name === sig.name &&
      s.token !== sig.token &&
      (s.createdAt < sig.createdAt || (s.createdAt === sig.createdAt && s.token < sig.token))
  )
}

export function selectSignals(all, { names = [], prefix } = {}) {
  if (names.length === 0 && !prefix) throw new Error('provide signal <names...> or --prefix <prefix>')
  return all.filter(s => names.includes(s.name) || (prefix && s.name.startsWith(prefix)))
}

export function listSignals(all, { prefix, now }) {
  return all
    .filter(s => !prefix || s.name.startsWith(prefix))
    .map(s => ({ ...s, remainingMs: Math.max(0, s.firesAt - now) }))
    .sort((a, b) => a.firesAt - b.firesAt || a.name.localeCompare(b.name))
}

// Display only: the stored argv joined with POSIX single quotes for `list`.
export function shellQuote(argv) {
  return argv.map(a => `'${String(a).replace(/'/g, `'\\''`)}'`).join(' ')
}

// Double quotes work in cmd.exe, bash and sh alike; only the script path can hold spaces,
// the token and milliseconds are alphanumeric.
export function sleeperCommand({ scriptPath, token, durationMs }) {
  return `node "${scriptPath}" ${token} ${durationMs}`
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}
