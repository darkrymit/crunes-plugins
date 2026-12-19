import { env, fs, os, rune, section, shell } from '@utils'
import {
  fmtDuration,
  fmtTok,
  formatDigestMarkdown,
  formatInspectMarkdown,
  formatStatMarkdown,
  keepForDigest,
  keepForInspect,
  listSessions,
  parseSession,
  resolveSession,
  searchSessions,
} from './session.js'

function fmtAge(ms) {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDays = Math.floor(diffHr / 24)
  return `${diffDays}d ago`
}

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('list', 'List recent sessions across Claude Code, Antigravity, Codex, and Gemini web chats already fetched with digest <gemini URL> (cached in ~/.crunes/cache/gemini)', c => {
      c.positional('[query]', 'Filter by session id, title, or project')
       .option('-p, --project <name>', 'Filter by project or workspace name')
       .option('-a, --all', 'Show sessions across all projects', false)
       .option('--harness <name>', 'Filter by harness (claude | agy | codex | gemini | pi)')
       .option('--home <dir>', 'Read sessions from this home folder instead of your own, e.g. a sandbox home')
       .option('--subagents', 'Include child subagent sessions', false)
       .option('-s, --sort <by>', 'Sort by: recent | tokens | duration | size', 'recent')
       .option('-n, --limit <number>', 'Maximum sessions to return', '15')
       .option('--fast', 'Skip full-file token counting on uncached sessions', false)
    })
    .command('search', 'Search session transcripts by text or regex', c => {
      c.positional('<query>', 'Search text or /regex/flags')
       .option('-p, --project <name>', 'Filter by project or workspace name')
       .option('-a, --all', 'Search sessions across all projects', false)
       .option('--harness <name>', 'Filter by harness (claude | agy | codex | gemini | pi)')
       .option('--home <dir>', 'Read sessions from this home folder instead of your own, e.g. a sandbox home')
       .option('--subagents', 'Include child subagent sessions', false)
       .option('-n, --limit <number>', 'Maximum matching hits to return', '20')
    })
    .command('digest', 'Transform a session transcript into a Markdown spine', c => {
      c.positional('[id]', 'Session ID, path, latest, or https://gemini.google.com/app/<id>')
       .option('--refresh', 'Refetch a cached Gemini chat through Chrome before reading (a URL always refetches)', false)
       .option('-f, --format <level>', 'Detail level: compact | standard | extended | full', 'compact')
       .option('-t, --tail <turns>', 'Only include the last N turns')
       .option('-p, --project <name>', 'Project filter when resolving latest')
       .option('--harness <name>', 'Harness filter (claude | agy | codex | gemini | pi)')
       .option('--home <dir>', 'Read sessions from this home folder instead of your own, e.g. a sandbox home')
    })
    .command('read', 'Alias for digest', c => {
      c.positional('[id]', 'Session ID, path, latest, or https://gemini.google.com/app/<id>')
       .option('--refresh', 'Refetch a cached Gemini chat through Chrome before reading (a URL always refetches)', false)
       .option('-f, --format <level>', 'Detail level: compact | standard | extended | full', 'compact')
       .option('-t, --tail <turns>', 'Only include the last N turns')
       .option('-p, --project <name>', 'Project filter when resolving latest')
       .option('--harness <name>', 'Harness filter (claude | agy | codex | gemini | pi)')
       .option('--home <dir>', 'Read sessions from this home folder instead of your own, e.g. a sandbox home')
    })
    .command('stat', 'Show token, model, tool, and hot-turn usage for a single session', c => {
      c.positional('[id]', 'Session ID, path, latest, or https://gemini.google.com/app/<id>')
       .option('--refresh', 'Refetch a cached Gemini chat through Chrome before reading (a URL always refetches)', false)
       .option('-p, --project <name>', 'Project filter when resolving latest')
       .option('--harness <name>', 'Harness filter (claude | agy | codex | gemini | pi)')
       .option('--home <dir>', 'Read sessions from this home folder instead of your own, e.g. a sandbox home')
       .option('--json', 'Include structured usage payload', false)
    })
    .command('inspect', 'Inspect step details and outputs', c => {
      c.positional('<id>', 'Session ID, path, or https://gemini.google.com/app/<id>')
       .positional('<steps...>', 'Step indices or ranges (e.g. 14..18)')
       .option('--refresh', 'Refetch a cached Gemini chat through Chrome before reading (a URL always refetches)', false)
       .option('-f, --format <level>', 'Detail level: compact | standard | extended | full', 'extended')
       .option('--harness <name>', 'Harness hint when resolving session ID')
       .option('--home <dir>', 'Read sessions from this home folder instead of your own, e.g. a sandbox home')
    })
    .command('step', 'Alias for inspect', c => {
      c.positional('<id>', 'Session ID, path, or https://gemini.google.com/app/<id>')
       .positional('<steps...>', 'Step indices or ranges (e.g. 14..18)')
       .option('--refresh', 'Refetch a cached Gemini chat through Chrome before reading (a URL always refetches)', false)
       .option('-f, --format <level>', 'Detail level: compact | standard | extended | full', 'extended')
       .option('--harness <name>', 'Harness hint when resolving session ID')
       .option('--home <dir>', 'Read sessions from this home folder instead of your own, e.g. a sandbox home')
    })
}

async function runHostScan(cmd, opts) {
  try {
    if (!(await fs.exists('@plugin/scripts/scan.mjs'))) return null
    const scriptPath = (await fs.resolve('@plugin/scripts/scan.mjs')).replace(/\\/g, '/')
    const res = await shell.exec(`node "${scriptPath}" ${cmd}`, {
      env: { SESSION_SCAN_OPTS: JSON.stringify(opts) },
      throw: false,
    })
    if (res.exitCode !== 0 || !res.stdout) return null
    const data = JSON.parse(res.stdout)
    return data && data.ok ? data : null
  } catch {
    return null
  }
}

const slashed = dir => dir.replace(/\\/g, '/').replace(/\/+$/, '')

// One spelling per folder, so a folder found twice is read once.
async function folderId(dir) {
  const full = slashed(await fs.resolve(dir))
  return os.platform === 'win32' ? full.toLowerCase() : full
}

// Every Claude config folder: ~/.claude, isolated setups beside it named ~/.claude-<name>, and the one
// CLAUDE_CONFIG_DIR names, which may be anywhere. --home asks for another home instead of this setup, so
// the variable does not apply to it. A denied or failed search leaves ~/.claude alone.
async function findClaudeDirs(home) {
  const base = home || '~'
  let dirs = []
  try {
    const rels = await fs.glob('.claude*/projects', { cwd: base, onlyDirectories: true, dot: true })
    dirs = rels.map(rel => `${base}/${slashed(rel)}`)
  } catch { /* not permitted or no such home */ }
  if (dirs.length === 0) dirs.push(`${base}/.claude/projects`)

  const configDir = home ? null : await env.read('CLAUDE_CONFIG_DIR')
  if (configDir) {
    const own = `${slashed(configDir)}/projects`
    const known = await Promise.all(dirs.map(folderId))
    if (!known.includes(await folderId(own))) dirs.push(own)
  }
  return dirs
}

async function fetchGemini(chatId) {
  const scriptPath = (await fs.resolve('@plugin/scripts/gemini-fetch.mjs')).replace(/\\/g, '/')
  const res = await shell.exec(`node "${scriptPath}" ${chatId.toLowerCase()}`, { throw: false, timeout: 180000 })
  if (res.exitCode !== 0) throw new Error((res.stderr || res.stdout || `gemini-fetch exited ${res.exitCode}`).trim())
  return JSON.parse(res.stdout).path
}

// A Gemini web chat URL has no local transcript: the host script fetches it through Chrome into the cache
// and its path takes the id's place. A bare id reads the cached copy unless --refresh asks to refetch it;
// refetching is opt-in because it drives the operator's browser, which may prompt or be away.
async function resolveGeminiId(id, opts = {}) {
  const m = String(id || '').match(/gemini\.google\.com\/(?:u\/\d+\/)?app\/([0-9a-f]+)/i)
  if (m) return fetchGemini(m[1])
  if (!opts.refresh) return id
  const summary = await resolveSession(id || 'latest', { cwd: await fs.resolve('.'), project: opts.project, harness: opts.harness, homeDir: opts.home, claudeDirs: opts.claudeDirs })
  if (summary && summary.harness === 'gemini') return fetchGemini(summary.id)
  if (summary) throw new Error(`--refresh applies only to Gemini web chats; ${summary.shortId} is a ${summary.harness} session, read live from disk`)
  const bare = String(id || '').trim().toLowerCase().replace(/^c_/, '')
  if (/^[0-9a-f]{16}$/.test(bare)) return fetchGemini(bare)
  throw new Error(`session not found: ${id || 'latest'}`)
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const cmd = parsed.$command
  const claudeDirs = await findClaudeDirs(parsed.home)

  if (cmd === 'list') {
    const cwd = await fs.resolve('.')
    const listOpts = {
      cwd,
      project: parsed.project,
      all: Boolean(parsed.all),
      harness: parsed.harness,
      homeDir: parsed.home,
      claudeDirs,
      subagents: Boolean(parsed.subagents),
      sort: parsed.sort || 'recent',
      query: parsed.query,
      limit: Number(parsed.limit) || 15,
      fast: Boolean(parsed.fast),
    }
    const skipped = []
    const host = await runHostScan('list', listOpts)
    const items = host
      ? (skipped.push(...(host.skipped || [])), host.items)
      : await listSessions({
          ...listOpts,
          onSkip: (stub, err) => skipped.push(`${stub.path}: ${err.message}`),
        })

    const skipNote = skipped.map(s => `\n(skipped unreadable transcript ${s})`).join('')
    if (items.length === 0) {
      return [section.create('session', { type: 'markdown', content: `No matching sessions found.${skipNote}`, sessions: [] })]
    }

    const rows = items.map(s => {
      const subPrefix = s.isSubagent ? `[sub<-${(s.parentId || '').slice(0, 6)}] ` : ''
      const title = s.title || s.firstPrompt || ''
      const fetchedMs = s.harness === 'gemini' && s.fetchedAt ? Date.parse(s.fetchedAt) : NaN
      const fetchNote = Number.isNaN(fetchedMs) ? '' : `[fetched ${fmtAge(fetchedMs)}] `
      return [
        s.shortId,
        s.harness,
        s.project || 'unknown',
        fmtAge(s.endedMs || s.mtimeMs),
        fmtDuration(s.durationMs || 0),
        fmtTok(s.usage),
        `${subPrefix}${fetchNote}${title}`,
      ]
    })

    const out = [section.create('session', {
      type: 'table',
      columns: ['ID', 'Harness', 'Project', 'Age', 'Dur', 'Tokens', 'Title'],
      rows,
      sessions: items,
    })]
    if (skipNote) {
      out.push(section.create('session-skipped', { type: 'text', content: skipNote.trim() }))
    }
    return out
  }

  if (cmd === 'search') {
    const cwd = await fs.resolve('.')
    const searchOpts = {
      cwd,
      project: parsed.project,
      all: Boolean(parsed.all),
      harness: parsed.harness,
      homeDir: parsed.home,
      claudeDirs,
      subagents: Boolean(parsed.subagents),
      limit: Number(parsed.limit) || 20,
      query: parsed.query,
    }
    const skipped = []
    const host = await runHostScan('search', searchOpts)
    const hits = host
      ? (skipped.push(...(host.skipped || [])), host.hits)
      : await searchSessions(parsed.query, {
          ...searchOpts,
          onSkip: (s, err) => skipped.push(`${s.path}: ${err.message}`),
        })
    const skipNote = skipped.map(s => `\n(skipped unreadable transcript ${s})`).join('')
    if (hits.length === 0) {
      return [section.create('session', { type: 'markdown', content: `No matching transcript lines found.${skipNote}`, hits: [] })]
    }
    const lines = hits.map(h => {
      const hBadge = h.harness === 'claude' ? 'claude' : h.harness === 'codex' ? 'codex ' : h.harness === 'gemini' ? 'gemini' : h.harness === 'pi' ? 'pi    ' : 'agy   '
      const loc = h.turnNum ? `U/A#${h.turnNum} step #${h.step}` : `step #${h.step}`
      return `${h.shortId}  ${hBadge}  ${(h.project || 'unknown').padEnd(14).slice(0, 14)}  [${loc} · ${h.kind}]  ${h.snippet}`
    })
    return [section.create('session', { type: 'markdown', content: lines.join('\n') + skipNote, hits })]
  }

  if (cmd === 'digest' || cmd === 'read') {
    const sessionData = await parseSession((await resolveGeminiId(parsed.id, { ...parsed, claudeDirs })) || 'latest', {
      cwd: await fs.resolve('.'),
      project: parsed.project,
      harness: parsed.harness,
      homeDir: parsed.home,
      claudeDirs,
      keep: keepForDigest(parsed.format || 'compact'),
    })
    const md = formatDigestMarkdown(sessionData, { format: parsed.format || 'compact', tail: parsed.tail })
    return [section.create('session', { type: 'markdown', content: md })]
  }

  if (cmd === 'stat') {
    const sessionData = await parseSession((await resolveGeminiId(parsed.id, { ...parsed, claudeDirs })) || 'latest', {
      cwd: await fs.resolve('.'),
      project: parsed.project,
      harness: parsed.harness,
      homeDir: parsed.home,
      claudeDirs,
      keep: keepForDigest('compact'),
    })
    const md = formatStatMarkdown(sessionData)
    const payload = { type: 'markdown', content: md }
    if (parsed.json) {
      payload.stat = {
        id: sessionData.meta.id,
        harness: sessionData.meta.harness,
        project: sessionData.meta.project,
        durationMs: sessionData.meta.durationMs,
        usage: sessionData.meta.usage,
        modelUsage: sessionData.meta.modelUsage,
        toolCounts: sessionData.meta.toolCounts,
        compactions: sessionData.meta.compactions.length,
        thinkingTurns: sessionData.meta.thinkingTurns,
      }
    }
    return [section.create('session', payload)]
  }

  if (cmd === 'inspect' || cmd === 'step') {
    const stepSpec = Array.isArray(parsed.steps) ? parsed.steps.join(',') : String(parsed.steps || '')
    const sessionData = await parseSession(await resolveGeminiId(parsed.id, { ...parsed, claudeDirs }), {
      cwd: await fs.resolve('.'),
      harness: parsed.harness,
      homeDir: parsed.home,
      claudeDirs,
      keep: keepForInspect(stepSpec),
    })
    const md = await formatInspectMarkdown(sessionData, stepSpec, { format: parsed.format || 'extended' })
    return [section.create('session', { type: 'markdown', content: md })]
  }

  throw new Error('use one of: list, search, digest, read, stat, inspect, step')
}
