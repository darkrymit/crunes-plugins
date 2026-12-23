import { fs, rune, section, shell } from '@utils'
import { maskConfig, parseWantedKeys } from './mask.js'
import { keyNames, keyStatus, parseEnv, scrub } from './env.js'

const RUN_TIMEOUT_MS = 600000

// A path through `..` is checked as written and refused even inside the project; its full form is not.
const plain = p => (p.split(/[\\/]/).includes('..') ? fs.resolve(p) : p)

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('read', 'Print a config or env file with secret values masked', c => {
      c.positional('<file>', 'Target config or env file')
       .option('-k, --key <name>', 'Only this key')
       .option('--keys <names>', 'Only these comma-separated keys')
    })
    .command('check', 'Say whether keys of an env file are set, empty or missing', c => {
      c.positional('<file>', 'Target env file')
       .option('-k, --key <name>', 'Key to check')
       .option('--keys <names>', 'Comma-separated keys to check')
    })
    .command('run', 'Run a command with only the named keys of an env file loaded', c => {
      c.positional('<file>', 'Target env file')
       .positional('<command>', 'Command to run, quoted as one argument')
       .option('-k, --key <name>', 'Key to load')
       .option('--keys <names>', 'Comma-separated keys to load')
    })
}

async function readTarget(target) {
  try {
    return await fs.read(await plain(target))
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new Error(`no such file: ${target}`)
    }
    throw err
  }
}

async function runWithKeys(env, names, command, target) {
  const unusable = names.filter(name => keyStatus(env, name) !== 'set')
  if (unusable.length > 0) {
    throw new Error(`not set in ${target}: ${unusable.join(', ')}`)
  }
  const loaded = Object.fromEntries(names.map(name => [name, env.get(name)]))
  const res = await shell.exec(command, { env: loaded, throw: false, timeout: RUN_TIMEOUT_MS })
  const output = scrub([res.stdout, res.stderr].filter(Boolean).join('\n'), Object.values(loaded))
  if (res.exitCode !== 0) {
    throw new Error(`command exited with code ${res.exitCode}${output ? `:\n${output}` : ''}`)
  }
  return output || '(no output)'
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help || !parsed.$command ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const target = parsed.file ?? parsed._?.[0]
  if (!target) {
    throw new Error(`file is required. Usage: crunes -p run secret ${parsed.$command} <file>`)
  }

  if (parsed.$command === 'read') {
    const masked = maskConfig(await readTarget(target), target, parseWantedKeys(parsed.key, parsed.keys))
    return [section.create('secret', { type: 'code', content: masked, lang: target.split('.').pop(), file: target })]
  }

  const names = keyNames(parsed.key, parsed.keys)
  if (names.length === 0) {
    throw new Error(`name the keys with --key <name> or --keys <names>`)
  }
  if (parsed.$command === 'run' && !parsed.command) {
    throw new Error('command is required. Usage: crunes -p run secret run <file> --key <name> "<command>"')
  }

  const env = parseEnv(await readTarget(target))
  const content =
    parsed.$command === 'check'
      ? names.map(name => `${name}: ${keyStatus(env, name)}`).join('\n')
      : await runWithKeys(env, names, parsed.command, target)
  return [section.create('secret', { type: 'text', content, file: target })]
}
