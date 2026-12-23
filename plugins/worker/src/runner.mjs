import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
const rawFile = String(payload.profileFile || '')
const resolved = rawFile.startsWith('~/') || rawFile.startsWith('~\\')
  ? path.join(os.homedir(), rawFile.slice(2))
  : path.resolve(rawFile)

const mod = await import(pathToFileURL(resolved).href)
const build = mod.default
if (typeof build !== 'function') {
  console.error(`worker profile must export a default function: ${resolved}`)
  process.exit(2)
}

const spec = await build({
  prompt: payload.prompt ?? '',
  session: payload.session || undefined,
  cwd: process.cwd(),
})

if (!spec || !spec.cmd) {
  console.error(`worker profile returned invalid spec (missing cmd): ${resolved}`)
  process.exit(2)
}

const opts = {
  cwd: spec.cwd || process.cwd(),
  env: spec.env ? { ...process.env, ...spec.env } : process.env,
  stdio: [spec.input === undefined ? 'ignore' : 'pipe', 'inherit', 'inherit'],
  input: spec.input,
  shell: false,
}

let res = spawnSync(spec.cmd, spec.args ?? [], opts)

if (res.error && res.error.code === 'ENOENT' && process.platform === 'win32') {
  const winQuote = a => (/[\s"&|<>^()%]/.test(a) ? `"${String(a).replace(/"/g, '\\"')}"` : String(a))
  const quotedArgs = (spec.args ?? []).map(winQuote)
  res = spawnSync(spec.cmd, quotedArgs, { ...opts, shell: true })
}

if (res.error) {
  console.error(
    ['E2BIG', 'ENAMETOOLONG'].includes(res.error.code)
      ? `the prompt is too long for an argument of ${spec.cmd}: let ${resolved} return it as "input", which goes to its stdin`
      : res.error.message
  )
  process.exit(1)
}

process.exit(res.status ?? 1)
