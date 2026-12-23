import { fs, rune, section, shell, stdin } from '@utils'
import {
  DEFAULT_MODEL,
  FOLDER_GLOB,
  WORKERS_DIR,
  findWorker,
  listWorkers,
  runnerCommand,
  starterProfileSource,
  validateModel,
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
       .option('-m, --model <model>', 'Model the starter worker.mjs runs on', DEFAULT_MODEL)
    })
    .command('list', 'List workers in ~/.worker/workers', c => {
      c.option('--json', 'Print JSON', false)
    })
    .command('run', 'Run a worker with a prompt', c => {
      c.positional('<name>', 'Worker name')
       .positional('<prompt>', 'Prompt to pass to the worker, or - to read it from a pipe')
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
    const model = validateModel(parsed.model ?? DEFAULT_MODEL)
    await fs.write(file, starterProfileSource(name, model))
    return out('new', `created ${name} on ${model} -> ${file}`, { worker: { name, file, model } })
  }

  if (cmd === 'list') {
    const workers = listWorkers(await folderPaths())
    if (parsed.json) return [section.create('worker:list', { type: 'json', value: workers })]
    if (workers.length === 0) return out('list', 'no workers', { workers })
    return [section.create('worker:list', { type: 'table', columns: ['Name', 'File'], rows: workers.map(w => [w.name, w.file]), workers })]
  }

  if (cmd === 'run') {
    const entry = findWorker(await folderPaths(), parsed.name)
    const scriptPath = `${CRUNES_PLUGIN_ROOT}/src/runner.mjs`.replace(/\\/g, '/')
    const prompt = parsed.prompt === '-' ? await stdin.read() : parsed.prompt
    if (!prompt?.trim()) throw new Error('no prompt: pass it as text, or pipe it in with -')
    const res = await shell.exec(runnerCommand(scriptPath), {
      throw: false,
      timeout: 1800000,
      stdin: JSON.stringify({ profileFile: entry.file, prompt, session: parsed.session }),
    })
    const stdout = (res.stdout || '').trim()
    const stderr = (res.stderr || '').trim()
    if (res.exitCode !== 0) {
      throw new Error(`worker "${entry.name}" exited with code ${res.exitCode}${stderr ? `: ${stderr}` : stdout ? `: ${stdout}` : ''}`)
    }
    return out('run', stdout || '(no output)', { worker: entry.name, exitCode: res.exitCode })
  }

  return rune.helpSection()
}
