import { fs, rune, section, shell } from '@utils'
import {
  FOLDER_GLOB,
  WORKERS_DIR,
  findWorker,
  listWorkers,
  runnerCommand,
  starterProfileSource,
  validateName,
  workerFile,
} from './worker.js'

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
    .command('new', 'Scaffold a worker folder with a starter worker.mjs', c => {
      c.positional('<name>', 'Worker name (e.g. lex, rex)')
    })
    .command('list', 'List workers in ~/.worker/workers', c => {
      c.option('--json', 'Print JSON', false)
    })
    .command('run', 'Run a worker with a prompt', c => {
      c.positional('<name>', 'Worker name')
       .positional('<prompt>', 'Prompt to pass to the worker')
       .option('-s, --session <id>', 'Session ID to resume or create')
    })
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const cmd = parsed.$command

  if (cmd === 'new') {
    const name = validateName(parsed.name)
    const file = workerFile(name)
    if (await fs.exists(file)) throw new Error(`worker "${name}" already exists (${file})`)
    await fs.mkdir(`${WORKERS_DIR}/${name}`)
    await fs.write(file, starterProfileSource(name))
    return out('new', `created ${name} -> ${file}`, { worker: { name, file } })
  }

  if (cmd === 'list') {
    const workers = listWorkers(await folderPaths())
    if (parsed.json) return out('list', JSON.stringify(workers, null, 2), { workers })
    const lines = workers.map(w => `${w.name}  ${w.file}`)
    return out('list', lines.join('\n') || 'no workers', { workers })
  }

  if (cmd === 'run') {
    const entry = findWorker(await folderPaths(), parsed.name)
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

  return rune.helpSection()
}
