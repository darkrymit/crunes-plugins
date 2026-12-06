// Pure registry and command-building logic for the worker plugin (zero @utils imports).

export const REGISTRY_DIR = '~/.worker'
export const PROFILES_DIR = '~/.worker/profiles'
export const REGISTRY = '~/.worker/workers.json'
// Folder workers: ~/.worker/workers/<name>/worker.mjs, found without registering.
export const WORKERS_DIR = '~/.worker/workers'
export const FOLDER_GLOB = '*/worker.mjs'

export function emptyRegistry() {
  return { format: '1', workers: {} }
}

export function parseRegistry(text) {
  if (!text || !String(text).trim()) return emptyRegistry()
  const data = JSON.parse(text)
  return {
    format: '1',
    workers: data && typeof data.workers === 'object' && data.workers ? data.workers : {},
  }
}

export function validateName(name) {
  const clean = String(name ?? '').trim()
  if (!clean) throw new Error('worker name is required')
  if (!/^[a-zA-Z0-9_-]+$/.test(clean)) {
    throw new Error(`invalid worker name "${clean}": use letters, digits, _ or -`)
  }
  return clean
}

export function defaultProfilePath(name) {
  return `${PROFILES_DIR}/${validateName(name)}.mjs`
}

export function registerWorker(reg, { name, file }) {
  const clean = validateName(name)
  if (reg.workers[clean]) {
    throw new Error(`worker "${clean}" already exists (${reg.workers[clean].file})`)
  }
  const target = String(file ?? '').trim() || defaultProfilePath(clean)
  const entry = { name: clean, file: target }
  reg.workers[clean] = entry
  return entry
}

export function getWorker(reg, name) {
  const clean = validateName(name)
  const entry = reg.workers[clean]
  if (!entry) {
    throw new Error(`unknown worker "${clean}" (run \`crunes -p run worker list\` to see registered workers)`)
  }
  return entry
}

export function removeWorker(reg, { name }) {
  const clean = validateName(name)
  const entry = reg.workers[clean] || null
  if (entry) delete reg.workers[clean]
  return entry
}

export function listWorkers(reg) {
  return Object.values(reg.workers).sort((a, b) => a.name.localeCompare(b.name))
}

// Folder workers from FOLDER_GLOB matches (relative to WORKERS_DIR); names that are not valid are skipped.
export function folderWorkers(paths) {
  const out = []
  for (const p of paths) {
    const name = String(p).replace(/\\/g, '/').split('/')[0]
    if (!/^[a-zA-Z0-9_-]+$/.test(name)) continue
    out.push({ name, file: `${WORKERS_DIR}/${name}/worker.mjs`, source: 'folder' })
  }
  return out
}

// Registry and folder workers together; a registered name wins over a folder of the same name.
export function allWorkers(reg, folderPaths = []) {
  const byName = new Map()
  for (const w of folderWorkers(folderPaths)) byName.set(w.name, w)
  for (const w of listWorkers(reg)) byName.set(w.name, { ...w, source: 'registry' })
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function findWorker(reg, folderPaths, name) {
  const clean = validateName(name)
  const found = allWorkers(reg, folderPaths).find(w => w.name === clean)
  if (!found) {
    throw new Error(`unknown worker "${clean}" (run \`crunes -p run worker list\` to see workers)`)
  }
  return found
}

export function starterProfileSource(name) {
  return [
    `// Worker profile: ${validateName(name)}`,
    'export default function ({ prompt, session }) {',
    '  const args = [',
    "    '-p',",
    "    ...(session ? ['--session-id', session] : ['--no-session']),",
    "    '--provider', 'ollama',",
    "    '--model', 'qwen3.6:35b-a3b-coding-t',",
    '    prompt,',
    '  ]',
    "  return { cmd: 'pi', args }",
    '}',
    '',
  ].join('\n')
}

export function encodePayload(obj) {
  const utf8 = unescape(encodeURIComponent(JSON.stringify(obj)))
  let hex = ''
  for (let i = 0; i < utf8.length; i++) {
    hex += utf8.charCodeAt(i).toString(16).padStart(2, '0')
  }
  return hex
}

export function runnerCommand({ scriptPath, profileFile, prompt, session }) {
  const hex = encodePayload({ profileFile, prompt, session: session || undefined })
  return `node "${scriptPath}" ${hex}`
}
