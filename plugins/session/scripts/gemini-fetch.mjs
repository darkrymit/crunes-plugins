// Host script: downloads a Gemini web chat through the operator's logged-in Chrome (CDP) and caches it as JSONL.
// Usage: node gemini-fetch.mjs <chat URL | chat id>
// Prints {"ok":true,"path":...,"turns":N} on success; exits 1 with a message otherwise.
//
// Gemini keeps no local transcript, and its chat page renders text only for turns near the viewport, so the page
// DOM cannot yield a full history. Instead this calls the page's own history RPC (batchexecute `hNvQHb`) from inside
// a gemini.google.com tab, paging with the cursor each response returns. The RPC is undocumented: any shape change
// fails loudly here rather than returning a partial chat.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ORIGIN = 'https://gemini.google.com'
const PAGE_SIZE = 10
const MAX_PAGES = 500
const CONNECT_TIMEOUT_MS = 60000

export function parseChatId(input) {
  const s = String(input || '').trim()
  const m = s.match(/gemini\.google\.com\/(?:u\/\d+\/)?app\/([0-9a-f]+)/i) || s.match(/^(?:c_)?([0-9a-f]{12,})$/i)
  return m ? m[1].toLowerCase() : null
}

// Parses one batchexecute response body for hNvQHb into turns (newest first, as sent) and the next-page cursor.
export function parseHistoryPage(body) {
  const frames = []
  for (const line of String(body).split('\n')) {
    const t = line.trim()
    if (t.startsWith('[')) frames.push(JSON.parse(t))
  }
  const wrb = frames.flat().find((x) => Array.isArray(x) && x[0] === 'wrb.fr' && x[1] === 'hNvQHb')
  if (!wrb) throw new Error('history response holds no hNvQHb frame')
  if (typeof wrb[2] !== 'string') throw new Error(`history RPC returned no data: ${JSON.stringify(wrb).slice(0, 200)}`)
  const inner = JSON.parse(wrb[2])
  if (!Array.isArray(inner) || !Array.isArray(inner[0])) throw new Error('history payload has no turn list')
  const turns = inner[0].map((t, i) => {
    const responseId = t?.[0]?.[1]
    // A turn Gemini produced without a user prompt carries an empty user-part list.
    const userParts = t?.[2]?.[0]
    // Files sent without text: the text is null and the file names sit deeper in the same list.
    const files = userParts?.[0] === null && Array.isArray(userParts[4])
      ? userParts[4].flatMap((g) => (Array.isArray(g?.[4]) ? g[4] : [])).map((f) => f?.[2]).filter((n) => typeof n === 'string')
      : []
    const user = Array.isArray(userParts) && userParts.length === 0 ? ''
      : files.length ? files.map((n) => `[file: ${n}]`).join(' ') : userParts?.[0]
    const model = t?.[3]?.[0]?.[0]?.[1]?.[0]
    const ts = t?.[4]
    if (typeof responseId !== 'string' || typeof user !== 'string' || typeof model !== 'string') {
      throw new Error(`unexpected turn shape at page index ${i}: ${JSON.stringify(t).slice(0, 200)}`)
    }
    const timestamp = Array.isArray(ts) && typeof ts[0] === 'number'
      ? new Date(ts[0] * 1000 + Math.floor((ts[1] || 0) / 1e6)).toISOString()
      : null
    // Optional parts, absent on plain chat turns, so a missing one is not an error: the [command, output] pairs
    // Gemini ran in this turn, and the "Run Command" card asking to run the next one (title, then description,
    // code and Cwd in one text).
    const commands = (Array.isArray(t?.[3]?.[4]) ? t[3][4] : [])
      .map((s) => s?.[12]?.[12])
      .filter((p) => Array.isArray(p) && typeof p[0] === 'string')
      .map(([command, output]) => ({ command, output: typeof output === 'string' ? output : '' }))
    const c = t?.[3]?.[0]?.[0]?.[12]?.[34]?.[0]?.[1]?.['154']
    const card = typeof c?.[1] === 'string' ? { title: c[1], detail: String(c?.[11]?.[0]?.[2] || '') } : null
    return { responseId, user, model, timestamp, commands, card }
  })
  const cursor = typeof inner[1] === 'string' && inner[1] ? inner[1] : null
  return { turns, cursor }
}

function devToolsEndpoint() {
  if (process.env.CDP_WS_ENDPOINT) return process.env.CDP_WS_ENDPOINT
  const home = os.homedir()
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const candidates = [
    process.env.CHROME_DEVTOOLS_PORT_FILE,
    process.env.CHROME_USER_DATA_DIR && path.join(process.env.CHROME_USER_DATA_DIR, 'DevToolsActivePort'),
    ...(process.platform === 'win32'
      ? ['Google/Chrome', 'Google/Chrome Beta', 'Chromium', 'BraveSoftware/Brave-Browser', 'Microsoft/Edge']
          .map((d) => path.join(local, d, 'User Data', 'DevToolsActivePort'))
      : process.platform === 'darwin'
        ? ['Google/Chrome', 'Google/Chrome Beta', 'Chromium', 'BraveSoftware/Brave-Browser', 'Microsoft Edge']
            .map((d) => path.join(home, 'Library', 'Application Support', d, 'DevToolsActivePort'))
        : ['google-chrome', 'chromium', 'google-chrome-beta', 'BraveSoftware/Brave-Browser', 'microsoft-edge']
            .map((d) => path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), d, 'DevToolsActivePort'))),
  ].filter(Boolean)
  const file = candidates.find((p) => fs.existsSync(p))
  if (!file) throw new Error('DevToolsActivePort not found: start Chrome with remote debugging enabled (chrome://inspect/#remote-debugging or --remote-debugging-port=9222)')
  const [port, wsPath] = fs.readFileSync(file, 'utf8').trim().split('\n').map((s) => s.trim())
  return `ws://127.0.0.1:${port}${wsPath}`
}

async function connect(endpoint) {
  const ws = new WebSocket(endpoint)
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Chrome did not accept the connection within ${CONNECT_TIMEOUT_MS / 1000}s; approve the remote debugging prompt in Chrome`)), CONNECT_TIMEOUT_MS)
    ws.onopen = () => { clearTimeout(timer); resolve() }
    ws.onerror = () => { clearTimeout(timer); reject(new Error(`cannot connect to Chrome at ${endpoint}`)) }
  })
  let nextId = 1
  const pending = new Map()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    const p = msg.id && pending.get(msg.id)
    if (!p) return
    pending.delete(msg.id)
    msg.error ? p.reject(new Error(`${p.method}: ${msg.error.message}`)) : p.resolve(msg.result)
  }
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject, method })
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
  })
  return { send, close: () => ws.close() }
}

async function evaluate(send, sessionId, expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)
  if (r.exceptionDetails) throw new Error(`page evaluate failed: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`)
  return r.result.value
}

// Runs inside the gemini.google.com page: one history RPC call with the page's own session tokens.
const FETCH_PAGE = (chatId, pageSize, cursor) => `(async () => {
  const w = window.WIZ_global_data || {}
  if (!w.SNlM0e) throw new Error('Gemini page has no session token (not signed in, or page not loaded)')
  const args = JSON.stringify(['c_${chatId}', ${pageSize}, ${JSON.stringify(cursor)}, 1, [1], [4], null, 1])
  const params = new URLSearchParams({ rpcids: 'hNvQHb', 'source-path': '/app/${chatId}', bl: w.cfb2h || '', 'f.sid': w.FdrFJe || '', hl: 'en', _reqid: String(Math.floor(Math.random() * 900000) + 100000), rt: 'c' })
  const body = new URLSearchParams({ 'f.req': JSON.stringify([[['hNvQHb', args, null, 'generic']]]), at: w.SNlM0e })
  const res = await fetch('/_/BardChatUi/data/batchexecute?' + params, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'X-Same-Domain': '1' }, body })
  if (!res.ok) throw new Error('history RPC HTTP ' + res.status)
  return res.text()
})()`

async function fetchChat(chatId) {
  const { send, close } = await connect(devToolsEndpoint())
  try {
    const { targetInfos } = await send('Target.getTargets')
    const pages = targetInfos.filter((t) => t.type === 'page' && t.url.startsWith(ORIGIN))
    let target = pages.find((t) => t.url.includes(`/app/${chatId}`)) || pages[0]
    let opened = false
    if (!target) {
      const { targetId } = await send('Target.createTarget', { url: `${ORIGIN}/app/${chatId}`, background: true })
      target = { targetId }
      opened = true
    }
    const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })
    if (opened) {
      for (let i = 0; i < 30; i++) {
        if (await evaluate(send, sessionId, `!!(window.WIZ_global_data && window.WIZ_global_data.SNlM0e)`)) break
        await new Promise((r) => setTimeout(r, 500))
      }
    }

    const seen = new Set()
    const newestFirst = []
    let cursor = null
    for (let page = 0; page < MAX_PAGES; page++) {
      const { turns, cursor: next } = parseHistoryPage(await evaluate(send, sessionId, FETCH_PAGE(chatId, PAGE_SIZE, cursor)))
      for (const t of turns) {
        if (seen.has(t.responseId)) continue
        seen.add(t.responseId)
        newestFirst.push(t)
      }
      if (!next || turns.length === 0) return newestFirst.reverse()
      cursor = next
    }
    throw new Error(`chat ${chatId} exceeds ${MAX_PAGES} pages; refusing to return a partial history`)
  } finally {
    close()
  }
}

async function main() {
  const chatId = parseChatId(process.argv[2])
  if (!chatId) throw new Error('usage: gemini-fetch.mjs <https://gemini.google.com/app/<id> | <id>>')
  const turns = await fetchChat(chatId)
  if (turns.length === 0) throw new Error(`chat ${chatId} returned no turns`)
  const dir = path.join(os.homedir(), '.crunes', 'cache', 'gemini')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${chatId}.jsonl`)
  // The fetch record says when this copy was taken: a chat can keep growing in the browser after it.
  const lines = [
    JSON.stringify({ type: 'gemini_fetch', chatId, fetchedAt: new Date().toISOString() }),
    ...turns.map((t) => JSON.stringify({ type: 'gemini_turn', chatId, ...t })),
  ]
  fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8')
  process.stdout.write(JSON.stringify({ ok: true, path: file, turns: turns.length }))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(() => process.exit(0), (e) => {
    process.stderr.write(`gemini-fetch: ${e.message}\n`)
    process.exit(1)
  })
}
