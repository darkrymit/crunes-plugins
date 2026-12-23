// Background sleeper for the signal plugin: `node sleeper.mjs <token> <ms> [checkMs]`.
//
// Waits, then fires the timer in ~/.signal/armed/<token>.json. A cancel or a re-arm deletes that
// file; the sleeper looks every checkMs and exits once it is gone, so no cancelled timer keeps a
// process around. Runs as a plain Node process (outside the rune isolate), so it reads the file itself.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseSignal } from './signal.js'

const [token, ms, checkMs = 30_000] = process.argv.slice(2)
const file = path.join(os.homedir(), '.signal', 'armed', `${token}.json`)
const firesAt = Date.now() + Number(ms)

function fire() {
  const sig = parseSignal(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file, { force: true })
  if (!sig) return
  // Shortcut: the command runs as plain argv, no shell features (pipes, &&); upgrade: store a shell flag per signal.
  const win = process.platform === 'win32'
  const child = spawn(sig.cmd[0], sig.cmd.slice(1), { detached: !win, stdio: 'ignore', windowsHide: true })
  if (!win) child.unref()
}

function wait() {
  if (!fs.existsSync(file)) return
  const left = firesAt - Date.now()
  if (left <= 0) fire()
  else setTimeout(wait, Math.min(left, Number(checkMs)))
}

wait()
