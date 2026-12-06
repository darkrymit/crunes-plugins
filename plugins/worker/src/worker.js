// Pure worker logic for the worker plugin (zero @utils imports).
// A worker is a folder: ~/.worker/workers/<name>/worker.mjs. No registry.

export const WORKERS_DIR = '~/.worker/workers'
export const FOLDER_GLOB = '*/worker.mjs'

export function validateName(name) {
  const clean = String(name ?? '').trim()
  if (!clean) throw new Error('worker name is required')
  if (!/^[a-zA-Z0-9_-]+$/.test(clean)) {
    throw new Error(`invalid worker name "${clean}": use letters, digits, _ or -`)
  }
  return clean
}

export function workerFile(name) {
  return `${WORKERS_DIR}/${validateName(name)}/worker.mjs`
}

// Workers from FOLDER_GLOB matches (relative to WORKERS_DIR); folders with invalid names are skipped.
export function listWorkers(paths) {
  const out = []
  for (const p of paths) {
    const name = String(p).replace(/\\/g, '/').split('/')[0]
    if (!/^[a-zA-Z0-9_-]+$/.test(name)) continue
    out.push({ name, file: `${WORKERS_DIR}/${name}/worker.mjs` })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export function findWorker(paths, name) {
  const clean = validateName(name)
  const found = listWorkers(paths).find(w => w.name === clean)
  if (!found) {
    throw new Error(`unknown worker "${clean}" (run \`crunes -p run worker list\` to see workers)`)
  }
  return found
}

export function starterProfileSource(name) {
  return [
    `// Worker: ${validateName(name)}`,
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
