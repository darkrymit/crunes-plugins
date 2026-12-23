import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  validateSlug,
  parseWorktreeList,
  resolveSetupRune,
  buildWorkspaceNote,
} from '../src/workspace.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const marketplaceRoot = path.resolve(__dirname, '../../..')
const localCrunesCli = path.resolve(__dirname, '../../../../crunes-cli/dist/cli.js')

function runCrunes(cwd, args, env = process.env) {
  const useLocal = fs.existsSync(localCrunesCli)
  const cli = useLocal ? localCrunesCli : fileURLToPath(import.meta.resolve('@darkrymit/crunes-cli'))
  return execFileSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' })
}

describe('workspace.js (pure unit)', () => {
  it('validates slugs and rejects traversal', () => {
    assert.equal(validateSlug('feat-1_a.b'), 'feat-1_a.b')
    assert.throws(() => validateSlug(''), /required/)
    assert.throws(() => validateSlug('../escape'), /Invalid/)
    assert.throws(() => validateSlug('a/b'), /Invalid/)
  })

  it('parses git worktree list --porcelain for toolkit/workspaces', () => {
    const out = [
      'worktree /repo',
      'HEAD abc',
      'branch refs/heads/main',
      '',
      'worktree /repo/toolkit/workspaces/feat-1',
      'HEAD def',
      'branch refs/heads/feat-1',
    ].join('\n')
    const items = parseWorktreeList(out)
    assert.equal(items.length, 1)
    assert.deepEqual(items[0], { worktree: '/repo/toolkit/workspaces/feat-1', branch: 'feat-1', slug: 'feat-1', head: 'def', missing: false })
  })

  it('resolves setupRune with default fallback and builds workspace note', () => {
    assert.equal(resolveSetupRune(undefined), 'workspace-setup')
    assert.equal(resolveSetupRune('  custom-setup '), 'custom-setup')
    const note = buildWorkspaceNote({ slug: 's1', branch: 's1', baseRef: 'main', dir: 'toolkit/workspaces/s1', note: 'ok' })
    assert.match(note, /^# s1/m)
  })
})

describe('workspace rune (E2E with workspace-setup hook)', () => {
  it('creates via hook, preps, rolls back on hook failure, blocks dirty remove, and tears down', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-ws-'))
    const storeDir = path.join(tmp, '.store')
    const repo = path.join(tmp, 'repo')
    fs.mkdirSync(storeDir, { recursive: true })
    fs.mkdirSync(repo, { recursive: true })
    const env = { ...process.env, CRUNES_NO_GLOBAL: '1', CRUNES_STORE: storeDir }

    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: repo })
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo })
      execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo })
      fs.writeFileSync(path.join(repo, '.gitignore'), 'toolkit/\n.env\n')
      fs.writeFileSync(path.join(repo, 'README.md'), '# test\n')
      fs.mkdirSync(path.join(repo, '.crunes', 'runes', 'workspace-setup'), { recursive: true })

      fs.writeFileSync(path.join(repo, '.crunes', 'runes', 'workspace-setup', 'index.rune.js'), [
        "import { fs, section } from '@utils'",
        'export function args(b) {',
        '  return b',
        "    .command('setup', 'Setup', c => c.option('--slug <slug>').option('--dir <dir>').option('--branch <branch>'))",
        "    .command('prep', 'Prep', c => c.option('--slug <slug>').option('--dir <dir>').option('--branch <branch>'))",
        "    .command('teardown', 'Teardown', c => c.option('--slug <slug>').option('--dir <dir>'))",
        '}',
        'export async function run(p) {',
        "  if (p.slug === 'fail-me' && p.$command === 'setup') throw new Error('boom')",
        "  if (p.$command === 'setup' || p.$command === 'prep') {",
        "    if (await fs.exists('.env')) await fs.copy('.env', `${p.dir}/.env`)",
        "    return section.create('hook', { type: 'markdown', content: `${p.$command} ${p.slug}` })",
        '  }',
        "  return section.create('hook', { type: 'markdown', content: `teardown ${p.slug}` })",
        '}',
      ].join('\n'))

      fs.writeFileSync(path.join(repo, '.crunes', 'config.json'), JSON.stringify({
        runes: {
          'workspace-setup': {
            run: {
              command: '.crunes/runes/workspace-setup/index.rune.js',
              permissions: { allow: ['fs.read:**', 'fs.write:toolkit/workspaces/**'] },
            },
          },
        },
      }, null, 2))

      execFileSync('git', ['add', '.gitignore', 'README.md', '.crunes/config.json', '.crunes/runes/workspace-setup/index.rune.js'], { cwd: repo })
      execFileSync('git', ['commit', '-m', 'init'], { cwd: repo })

      runCrunes(repo, ['-p', '-y', 'marketplace', 'add', marketplaceRoot], env)
      runCrunes(repo, ['-p', '-y', 'plugin', 'install', 'crunes-plugins@workspace'], env)

      fs.writeFileSync(path.join(repo, '.env'), 'PORT=3000\n')

      const listEmpty = runCrunes(repo, ['-p', 'run', 'workspace', 'list'], env)
      assert.match(listEmpty, /No active workspaces/)

      // Rollback when setup hook throws
      assert.throws(() => runCrunes(repo, ['-p', 'run', 'workspace', 'new', 'fail-me'], env))
      assert.equal(fs.existsSync(path.join(repo, 'toolkit', 'workspaces', 'fail-me')), false)

      // Success path + prep + dirty block + remove
      const created = runCrunes(repo, ['-p', 'run', 'workspace', 'new', 'task-1'], env)
      assert.match(created, /toolkit\/workspaces\/task-1/)
      assert.match(created, /`workspace-setup`: setup task-1/)
      const wtDir = path.join(repo, 'toolkit', 'workspaces', 'task-1')
      assert.equal(fs.readFileSync(path.join(wtDir, '.env'), 'utf8'), 'PORT=3000\n')

      fs.writeFileSync(path.join(repo, '.env'), 'PORT=4000\n')
      const prepped = runCrunes(repo, ['-p', 'run', 'workspace', 'prep', 'task-1'], env)
      assert.match(prepped, /prep task-1/)
      assert.equal(fs.readFileSync(path.join(wtDir, '.env'), 'utf8'), 'PORT=4000\n')

      fs.writeFileSync(path.join(wtDir, 'dirty.txt'), 'x')
      assert.throws(() => runCrunes(repo, ['-p', 'run', 'workspace', 'remove', 'task-1'], env))
      fs.unlinkSync(path.join(wtDir, 'dirty.txt'))

      // A commit on no branch goes with the worktree, so it blocks the removal too.
      execFileSync('git', ['checkout', '-q', '--detach'], { cwd: wtDir })
      execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'loose'], { cwd: wtDir })
      assert.throws(() => runCrunes(repo, ['-p', 'run', 'workspace', 'remove', 'task-1'], env), /1 commit\(s\) on no branch/)
      assert.ok(fs.existsSync(wtDir))
      execFileSync('git', ['checkout', '-q', 'task-1'], { cwd: wtDir })

      // Deleted by hand: listed as such, not creatable over, and removable, which frees the branch.
      runCrunes(repo, ['-p', 'run', 'workspace', 'new', 'gone'], env)
      fs.rmSync(path.join(repo, 'toolkit', 'workspaces', 'gone'), { recursive: true })
      assert.match(runCrunes(repo, ['-p', 'run', 'workspace', 'list'], env), /`gone` \| `gone` \| missing/)
      assert.throws(() => runCrunes(repo, ['-p', 'run', 'workspace', 'new', 'gone'], env), /workspace remove gone/)
      assert.throws(() => runCrunes(repo, ['-p', 'run', 'workspace', 'prep', 'gone'], env), /workspace remove gone/)
      assert.match(runCrunes(repo, ['-p', 'run', 'workspace', 'remove', 'gone'], env), /Removed workspace/)
      assert.match(runCrunes(repo, ['-p', 'run', 'workspace', 'new', 'gone'], env), /toolkit\/workspaces\/gone/)
      runCrunes(repo, ['-p', 'run', 'workspace', 'remove', 'gone'], env)

      // Git's own reason reaches the caller.
      assert.throws(() => runCrunes(repo, ['-p', 'run', 'workspace', 'new', 'x', '--from', 'nope'], env), /invalid reference: nope/)

      const removed = runCrunes(repo, ['-p', 'run', 'workspace', 'remove', 'task-1'], env)
      assert.match(removed, /Removed workspace/)
      assert.equal(fs.existsSync(wtDir), false)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('works from the root of a repository only, and keeps its folder out of git status', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crunes-ws-global-'))
    const repo = path.join(tmp, 'repo')
    const sub = path.join(repo, 'sub')
    fs.mkdirSync(sub, { recursive: true })
    const env = { ...process.env, CRUNES_STORE: path.join(tmp, '.store') }
    const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
    const ws = (cwd, ...args) => runCrunes(cwd, ['-p', 'run', 'workspace', ...args], env)
    try {
      git('init', '-q', '-b', 'main')
      git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init')
      runCrunes(repo, ['-p', '-y', 'marketplace', 'add', marketplaceRoot], env)
      runCrunes(repo, ['-p', '-y', 'plugin', 'install', '-g', 'crunes-plugins@workspace'], env)

      assert.throws(() => ws(sub, 'new', 'task'), /repository root/)
      assert.equal(fs.existsSync(path.join(sub, 'toolkit')), false)

      assert.match(ws(repo, 'new', 'task'), /toolkit\/workspaces\/task/)
      assert.doesNotMatch(git('status', '--porcelain'), /toolkit/)
      ws(repo, 'new', 'task-2')

      // A branch that exists only on the remote is continued, not started again from main.
      git('clone', '-q', '--bare', '.', path.join(tmp, 'remote'))
      git('remote', 'add', 'origin', path.join(tmp, 'remote'))
      const tip = git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'remote work').trim()
      git('push', '-q', 'origin', `${tip}:refs/heads/feat/theirs`)
      git('fetch', '-q', 'origin')
      assert.match(ws(repo, 'new', 'theirs', 'feat/theirs'), /origin\/feat\/theirs/)
      assert.equal(git('rev-parse', 'feat/theirs').trim(), tip)

      const inside = path.join(repo, 'toolkit', 'workspaces', 'task')
      assert.throws(() => ws(inside, 'new', 'nested'), /inside the workspace/)
      assert.throws(() => ws(sub, 'remove', 'task'), /toolkit\/workspaces\/task[\s\S]*run it from/)
      assert.match(ws(sub, 'list'), /`task-2`/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
    }
  })
})
