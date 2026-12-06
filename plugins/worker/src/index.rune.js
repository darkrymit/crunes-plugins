import { fs, rune, section, shell } from '@utils'
import {
  FOLDER_GLOB,
  PROFILES_DIR,
  REGISTRY,
  REGISTRY_DIR,
  WORKERS_DIR,
  allWorkers,
  defaultProfilePath,
  findWorker,
  parseRegistry,
  registerWorker,
  removeWorker,
  runnerCommand,
  starterProfileSource,
} from './worker.js'

async function withRegistry(fn) {
  const text = (await fs.exists(REGISTRY)) ? await fs.read(REGISTRY) : ''
  const reg = parseRegistry(text)
  const before = JSON.stringify(reg)
  const result = await fn(reg)
  if (JSON.stringify(reg) !== before) {
    await fs.mkdir(REGISTRY_DIR)
    await fs.write(REGISTRY, JSON.stringify(reg, null, 2))
  }
  return result
}

async function folderPaths() {
  if (!(await fs.exists(WORKERS_DIR))) return []
  return fs.glob(FOLDER_GLOB, { cwd: WORKERS_DIR })
}

function out(key, content, data = {}) {
  return [section.create(`worker:${key}`, { type: 'markdown', content, ...data })]
}

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('new', 'Register a new worker profile', c => {
      c.positional('<name>', 'Worker name (e.g. lex, rex)')
       .option('--from <file>', 'Path to an existing .mjs profile')
    })
    .command('list', 'List registered workers', c => {
      c.option('--json', 'Print JSON', false)
    })
    .command('run', 'Run a worker with a prompt', c => {
      c.positional('<name>', 'Worker name')
       .positional('<prompt>', 'Prompt to pass to the worker')
       .option('-s, --session <id>', 'Session ID to resume or create')
    })
    .command('remove', 'Unregister a worker', c => {
      c.positional('<name>', 'Worker name')
    })
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const cmd = parsed.$command

  if (cmd === 'new') {
    const file = parsed.from ? String(parsed.from) : defaultProfilePath(parsed.name)
    if (parsed.from && !(await fs.exists(file))) {
      throw new Error(`profile file not found: ${file}`)
    }
    const entry = await withRegistry(async reg => registerWorker(reg, { name: parsed.name, file }))
    if (!parsed.from && !(await fs.exists(entry.file))) {
      await fs.mkdir(PROFILES_DIR)
      await fs.write(entry.file, starterProfileSource(entry.name))
    }
    return out('new', `registered ${entry.name} -> ${entry.file}`, { worker: entry })
  }

  if (cmd === 'list') {
    const paths = await folderPaths()
    const rows = await withRegistry(async reg => allWorkers(reg, paths))
    const checked = []
    for (const w of rows) {
      checked.push({ ...w, exists: await fs.exists(w.file) })
    }
    if (parsed.json) return out('list', JSON.stringify(checked, null, 2), { workers: checked })
    const lines = checked.map(w => `${w.name}  ${w.exists ? 'ok' : 'missing'}  ${w.file}${w.source === 'folder' ? '  (folder)' : ''}`)
    return out('list', lines.join('\n') || 'no registered workers', { workers: checked })
  }

  if (cmd === 'run') {
    const paths = await folderPaths()
    const entry = await withRegistry(async reg => findWorker(reg, paths, parsed.name))
    if (!(await fs.exists(entry.file))) {
      throw new Error(`worker "${entry.name}" profile missing: ${entry.file}`)
    }
    const scriptPath = `${CRUNES_PLUGIN_ROOT}/src/runner.mjs`.replace(/\\/g, '/')
    const cmdStr = runnerCommand({
      scriptPath,
      profileFile: entry.file,
      prompt: parsed.prompt,
      session: parsed.session,
    })
    const res = await shell.exec(cmdStr, { throw: false, timeout: 1800000 })
    const stdout = (res.stdout || '').trim()
    const stderr = (res.stderr || '').trim()
    if (res.exitCode !== 0) {
      throw new Error(`worker "${entry.name}" exited with code ${res.exitCode}${stderr ? `: ${stderr}` : stdout ? `: ${stdout}` : ''}`)
    }
    return out('run', stdout || '(no output)', { worker: entry.name, exitCode: res.exitCode })
  }

  if (cmd === 'remove') {
    const removed = await withRegistry(async reg => removeWorker(reg, { name: parsed.name }))
    if (!removed) {
      const folder = allWorkers({ workers: {} }, await folderPaths()).find(w => w.name === parsed.name)
      if (folder) return out('remove', `${folder.name} is a folder worker: delete ${WORKERS_DIR}/${folder.name}/ to remove it`, { removed: null })
      return out('remove', `not found: ${parsed.name}`, { removed: null })
    }
    return out('remove', `removed ${removed.name} (profile kept at ${removed.file})`, { removed })
  }

  return rune.helpSection()
}
