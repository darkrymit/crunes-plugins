// Pure parsing and formatting for the usage plugin. No @utils imports.

export function claudeToolLabel(dir) {
  const base = String(dir ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)
  if (!base || base === '.claude') return 'claude'
  const suffix = base.startsWith('.claude-') ? base.slice('.claude-'.length) : base
  return suffix ? `claude (${suffix})` : 'claude'
}

const EDITORS = ['.vscode', '.vscode-insiders', '.vscode-server', '.cursor', '.windsurf', '.antigravity', '.antigravity-ide']
export const EXTENSION_ROOTS = EDITORS.map(name => `~/${name}/extensions`)

// Where each tool may be when it is not on the PATH: its installers' folders, then editor extensions.
export const PLACES = {
  codex: {
    files: ['~/.local/bin/codex', '/opt/homebrew/bin/codex', '/usr/local/bin/codex'],
    extension: 'openai.chatgpt-*/bin/*/codex*',
  },
  claude: {
    files: ['~/.local/bin/claude', '~/.local/bin/claude.exe', '~/.claude/local/claude', '/opt/homebrew/bin/claude', '/usr/local/bin/claude'],
    extension: 'anthropic.claude-code-*/resources/native-binary/claude*',
  },
  agy: {
    files: ['~/AppData/Local/agy/bin/agy.exe', '~/.local/bin/agy'],
    extension: null,
  },
}

const CLAUDE_LINE = /^(Current [^:]+):\s*(\d+(?:\.\d+)?)% used(?:\s*·\s*resets (.+))?$/
const CLAUDE_RESET = /^([A-Za-z]{3,})\s+(\d{1,2}),\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(([^)]+)\)$/i
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
const OVER_PACE_POINTS = 10
const MIN_PACE_PERCENT = 10 // earlier in a window, pace is too noisy to show
function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

// The tool's program in the newest extension, comparing version parts as numbers.
// Other programs beside it (codex-command-runner.exe) are not the tool.
export function pickNewest(paths, tool) {
  let best = null
  for (const path of paths) {
    const parts = path.split(/[\\/]/)
    const file = parts.at(-1)
    if (file !== tool && file !== `${tool}.exe`) continue
    const m = parts.map(p => /^[a-z-]+\.[a-z-]+-(\d+(?:\.\d+)*)(?:-|$)/.exec(p)).find(Boolean)
    if (!m) continue
    const version = m[1].split('.').map(Number)
    if (!best || compareVersions(version, best.version) > 0) best = { path, version }
  }
  return best ? best.path : null
}

// Sources report percent USED; the plugin shows percent LEFT.
export function leftPercent(usedPercent) {
  if (typeof usedPercent !== 'number' || !Number.isFinite(usedPercent)) return null
  return Math.min(100, Math.max(0, 100 - usedPercent))
}

export function windowLabel(minutes) {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return 'limit'
  if (minutes === 300) return '5-hour'
  if (minutes === 10080) return 'weekly'
  if (minutes % 1440 === 0) return `${minutes / 1440}-day`
  if (minutes % 60 === 0) return `${minutes / 60}-hour`
  return `${minutes}-min`
}

// reply: the JSON-RPC response to account/rateLimits/read.
export function parseCodex(reply) {
  if (reply.error) throw new Error(`codex error: ${reply.error.message ?? 'unknown'}`)
  const limits = reply.result?.rateLimits
  if (!limits) throw new Error('no rate limits in answer')
  const entries = [limits.primary, limits.secondary]
    .filter(w => w && typeof w === 'object')
    .map(w => ({
      limit: windowLabel(w.windowDurationMins),
      left: leftPercent(w.usedPercent),
      resetsAt: typeof w.resetsAt === 'number' ? w.resetsAt * 1000 : null,
      windowMs: typeof w.windowDurationMins === 'number' ? w.windowDurationMins * 60000 : null,
    }))
  if (entries.length === 0) throw new Error('no limit windows in answer')
  return entries
}

const AGY_WINDOWS = { weekly: 'weekly', '5h': '5-hour' }
const AGY_WINDOW_MS = { weekly: 7 * DAY_MS, '5h': 5 * HOUR_MS }

// text: stdout of `agy usage --json`. It reports the fraction LEFT.
export function parseAgy(text) {
  let answer
  try {
    answer = JSON.parse(text)
  } catch {
    throw new Error('no usage in answer')
  }
  const entries = (answer?.command?.data?.groups ?? []).flatMap(group => (group.buckets ?? []).map(b => {
    const resetsAt = Date.parse(b.reset_time ?? '')
    return {
      limit: `${AGY_WINDOWS[b.window] ?? b.window ?? b.name ?? 'limit'} (${group.name})`,
      left: typeof b.remaining_fraction === 'number' ? leftPercent(100 - b.remaining_fraction * 100) : null,
      resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
      windowMs: AGY_WINDOW_MS[b.window] ?? null,
    }
  }))
  if (entries.length === 0) throw new Error('no usage in answer')
  return entries
}

// Offset in ms of a time zone at the given instant (zone wall clock minus UTC).
function zoneOffsetMs(ms, tz) {
  const parts = {}
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })
  for (const p of fmt.formatToParts(new Date(ms))) parts[p.type] = p.value
  const wallAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  return wallAsUtc - Math.floor(ms / 1000) * 1000
}

function zonedToEpoch(year, p, tz) {
  const wall = Date.UTC(year, p.month, p.day, p.hour, p.minute)
  const first = wall - zoneOffsetMs(wall, tz)
  return wall - zoneOffsetMs(first, tz)
}

// "Dec 20, 12:40am (Europe/Kyiv)" has no year: pick the year nearest to now.
export function parseClaudeReset(text, now) {
  const m = CLAUDE_RESET.exec(String(text).trim())
  if (!m) return null
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase())
  if (month < 0) return null
  const p = {
    month,
    day: Number(m[2]),
    hour: (Number(m[3]) % 12) + (m[5].toLowerCase() === 'pm' ? 12 : 0),
    minute: Number(m[4] ?? 0),
  }
  const year = new Date(now).getUTCFullYear()
  try {
    const candidates = [year - 1, year, year + 1].map(y => zonedToEpoch(y, p, m[6]))
    return candidates.reduce((best, t) => (Math.abs(t - now) < Math.abs(best - now) ? t : best))
  } catch {
    return null // unknown time zone name
  }
}

function claudeWindowMs(name) {
  const scope = name.replace(/^Current\s+/i, '').trim()
  if (scope === 'session') return 5 * HOUR_MS
  if (scope.startsWith('week')) return 7 * DAY_MS
  return null
}

function claudeLimitLabel(name) {
  const scope = name.replace(/^Current\s+/i, '').trim()
  if (scope === 'session') return '5-hour (session)'
  if (scope.startsWith('week')) return scope.replace(/^week/, 'weekly')
  return scope
}

// text: stdout of `claude -p "/usage"`.
export function parseClaude(text, now) {
  const entries = []
  for (const line of String(text).split(/\r?\n/)) {
    const m = CLAUDE_LINE.exec(line.trim())
    if (!m) continue
    entries.push({
      limit: claudeLimitLabel(m[1]),
      left: leftPercent(Number(m[2])),
      resetsAt: parseClaudeReset(m[3], now),
      windowMs: claudeWindowMs(m[1]),
    })
  }
  if (entries.length === 0) throw new Error('no plan limits in answer')
  return entries
}

export function formatReset(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '-'
  return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// Share of the window already passed, 0-100: what the spend would be with even use. Null when unknown.
export function pacePercent(windowMs, resetsAt, now) {
  if (![windowMs, resetsAt, now].every(Number.isFinite) || windowMs <= 0) return null
  return Math.min(100, Math.max(0, (1 - (resetsAt - now) / windowMs) * 100))
}

// row: { tool, limit, left, resetsAt, windowMs, note }. A note replaces the reset column (used for failures).
// Spent is percent used; Pace is the spend with even use so far, shown once 10% of the window has passed;
// ⚠ marks a spend over Pace by more than 10 points.
export function formatTable(rows, now = Date.now()) {
  const lines = ['| Tool | Limit | Spent | Pace | Left | Resets (local) |', '|---|---|---|---|---|---|']
  for (const r of rows) {
    const known = typeof r.left === 'number'
    const spent = known ? 100 - r.left : null
    const rawPace = pacePercent(r.windowMs, r.resetsAt, now)
    const pace = rawPace !== null && rawPace >= MIN_PACE_PERCENT ? rawPace : null
    const spentCell = known ? `${Math.round(spent)}%` : 'unknown'
    const paceCell = pace === null ? '-' : `${Math.round(pace)}%${known && spent - pace > OVER_PACE_POINTS ? ' ⚠' : ''}`
    const left = known ? `${Math.round(r.left)}%` : 'unknown'
    const last = r.note ? r.note.replace(/\|/g, '/') : formatReset(r.resetsAt)
    lines.push(`| ${r.tool} | ${r.limit ?? '-'} | ${spentCell} | ${paceCell} | ${left} | ${last} |`)
  }
  return lines.join('\n')
}
