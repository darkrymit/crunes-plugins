import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LOCAL_BUILD = path.resolve(import.meta.dirname, '../../crunes-cli/dist/cli.js')

/**
 * The crunes program end-to-end tests drive, chosen by CRUNES_BIN:
 * `local` (default) is the build in the crunes-cli checkout beside this one, `published` is the
 * installed npm package, and anything else is the path to a cli.js. A missing program is an error,
 * never a reason to test a different one.
 */
export function crunesUnderTest(choice = process.env.CRUNES_BIN ?? 'local') {
  if (choice === 'published') {
    try {
      return fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
    } catch {
      throw new Error('CRUNES_BIN=published, but @darkrymit/crunes-cli is not installed here.')
    }
  }
  const cli = choice === 'local' ? LOCAL_BUILD : path.resolve(choice)
  if (fs.existsSync(cli)) return cli
  throw new Error(
    choice === 'local'
      ? `CRUNES_BIN=local, but there is no build at ${cli}. Run \`npm run build\` in crunes-cli, or set CRUNES_BIN.`
      : `CRUNES_BIN must be "local", "published" or the path to a cli.js. Not found: ${cli}`
  )
}

export function runCrunes(cwd, args, input) {
  return execFileSync(process.execPath, [crunesUnderTest(), ...args], { cwd, input, encoding: 'utf8' })
}
