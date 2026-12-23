import { fs, shell, section, md, rune, vars } from '@utils'
import {
  WORKSPACES_DIR,
  DEFAULT_SETUP_RUNE,
  validateSlug,
  parseWorktreeList,
  resolveSetupRune,
  buildWorkspaceNote,
} from './workspace.js'

export function args(b) {
  return b
    .option('-h, --help', 'Show help')
    .command('list', 'List active workspaces, branch state, and notes')
    .command('new', 'Create a worktree and run optional setupRune hook', c => {
      c.positional('<slug>', 'Workspace folder and default branch slug')
        .positional('[branch]', 'Target branch name (defaults to <slug>)')
        .option('--from <ref>', 'Base ref when creating a new branch')
    })
    .command('prep', 'Re-run optional setupRune hook on an existing workspace', c => {
      c.positional('<slug>', 'Workspace slug to sync')
    })
    .command('remove', 'Teardown and remove a workspace', c => {
      c.positional('<slug>', 'Workspace slug to remove')
        .option('--force', 'Remove even if uncommitted changes exist', false)
    })
}

export async function run(parsed) {
  const stop = typeof rune.guard === 'function' ? rune.guard(parsed) : (parsed.help ? rune.helpSection(parsed.$command) : null)
  if (stop) return stop
  const cmd = parsed.$command || 'list'
  if (cmd === 'list') return runList()
  if (cmd === 'new') return runNew(parsed.slug, parsed.branch || parsed.slug, parsed.from)
  if (cmd === 'prep') return runPrep(parsed.slug)
  if (cmd === 'remove') return runRemove(parsed.slug, Boolean(parsed.force))
}

async function resolveBaseRef(fromRef) {
  if (fromRef) return fromRef
  const { stdout: originHead } = await shell.exec('git symbolic-ref --short refs/remotes/origin/HEAD', { throw: false, trim: true })
  if (originHead) return originHead
  for (const candidate of ['main', 'master']) {
    const { exitCode } = await shell.exec(`git show-ref --verify --quiet "refs/heads/${candidate}"`, { throw: false })
    if (exitCode === 0) return candidate
  }
  return 'HEAD'
}

async function getSetupRune() {
  const raw = await vars.read('setupRune', DEFAULT_SETUP_RUNE)
  return resolveSetupRune(raw)
}

async function hasLocalRune(runeKey) {
  for (const cfgPath of ['.crunes/config.json', '.crunes/config.local.json']) {
    if (!await fs.exists(cfgPath)) continue
    try {
      const cfg = JSON.parse(await fs.read(cfgPath))
      if (cfg?.runes && Object.prototype.hasOwnProperty.call(cfg.runes, runeKey)) return true
    } catch {
      // ignore malformed config; doctor/runner handles it
    }
  }
  return false
}

async function runList() {
  const { stdout } = await shell.exec('git worktree list --porcelain', { trim: true })
  const items = parseWorktreeList(stdout)
  const rows = []
  for (const item of items) {
    const { stdout: st } = await shell.exec(`git -C "${item.worktree}" status --porcelain`, { throw: false, trim: true })
    let note = ''
    const notePath = `${WORKSPACES_DIR}/${item.slug}.md`
    if (await fs.exists(notePath)) {
      const noteLine = (await fs.read(notePath)).split(/\r?\n/).find(l => l.startsWith('- note:')) ?? ''
      note = noteLine.replace(/^- note:\s*/, '')
    }
    rows.push([md.code(item.slug), md.code(item.branch), st ? 'dirty' : 'clean', note])
  }
  const content = rows.length ? md.table(['Slug', 'Branch', 'State', 'Note'], rows) : '_No active workspaces._'
  return section.create('workspaces', { type: 'markdown', content }, { title: 'Workspaces' })
}

async function runNew(rawSlug, branch, fromRef) {
  const slug = validateSlug(rawSlug)
  const dir = `${WORKSPACES_DIR}/${slug}`
  if (await fs.exists(dir)) throw new Error(`Workspace already exists: ${dir}`)

  const { exitCode } = await shell.exec(`git show-ref --verify --quiet "refs/heads/${branch}"`, { throw: false })
  const baseRef = exitCode === 0 ? branch : await resolveBaseRef(fromRef)
  const wtCmd = exitCode === 0
    ? `git worktree add "${dir}" "${branch}"`
    : `git worktree add -b "${branch}" "${dir}" "${baseRef}"`
  await shell.exec(wtCmd)

  const setupRune = await getSetupRune()
  try {
    let hookOut = ''
    if (await hasLocalRune(setupRune)) {
      const res = await rune.exec(setupRune, ['setup', '--slug', slug, '--dir', dir, '--branch', branch])
      if (!res.ok) {
        throw new Error(res.stderr || `${setupRune} exited with code ${res.exitCode}`)
      }
      hookOut = (res.stdout || '').trim()
    }

    const note = hookOut ? `${setupRune} ok` : 'git worktree ready'
    await fs.write(`${WORKSPACES_DIR}/${slug}.md`, buildWorkspaceNote({ slug, branch, baseRef, dir, note }))

    const bullets = [`Created ${md.code(dir)} on ${md.code(branch)} (base: ${md.code(baseRef)})`]
    if (hookOut) bullets.push(`${md.code(setupRune)}: ${hookOut}`)
    return section.create('workspace-new', { type: 'markdown', content: md.ul(bullets) }, { title: `Workspace: ${slug}` })
  } catch (err) {
    if (await hasLocalRune(setupRune)) {
      await rune.exec(setupRune, ['teardown', '--slug', slug, '--dir', dir]).catch(() => {})
    }
    await shell.exec(`git worktree remove --force "${dir}"`, { throw: false })
    if (await fs.exists(`${WORKSPACES_DIR}/${slug}.md`)) await fs.remove(`${WORKSPACES_DIR}/${slug}.md`)
    throw new Error(`Workspace setup failed and rolled back ${dir}: ${err.message}`)
  }
}

async function runPrep(rawSlug) {
  const slug = validateSlug(rawSlug)
  const dir = `${WORKSPACES_DIR}/${slug}`
  if (!await fs.exists(dir)) throw new Error(`Workspace not found: ${dir}`)

  const { stdout: branch } = await shell.exec(`git -C "${dir}" rev-parse --abbrev-ref HEAD`, { throw: false, trim: true })
  const setupRune = await getSetupRune()
  if (!await hasLocalRune(setupRune)) {
    return section.create('workspace-prep', {
      type: 'markdown',
      content: `No local ${md.code(setupRune)} rune configured; nothing to sync for ${md.code(dir)}.`,
    }, { title: `Prep: ${slug}` })
  }

  const res = await rune.exec(setupRune, ['prep', '--slug', slug, '--dir', dir, '--branch', branch || slug])
  if (!res.ok) {
    throw new Error(res.stderr || `${setupRune} prep exited with code ${res.exitCode}`)
  }
  const hookOut = (res.stdout || '').trim() || 'ok'
  return section.create('workspace-prep', {
    type: 'markdown',
    content: `Ran ${md.code(setupRune)} prep on ${md.code(dir)}: ${hookOut}`,
  }, { title: `Prep: ${slug}` })
}

async function runRemove(rawSlug, force) {
  const slug = validateSlug(rawSlug)
  const dir = `${WORKSPACES_DIR}/${slug}`
  if (!await fs.exists(dir)) throw new Error(`Workspace not found: ${dir}`)

  const { stdout: st } = await shell.exec(`git -C "${dir}" status --porcelain`, { trim: true })
  if (st && !force) throw new Error(`Workspace ${slug} has uncommitted changes; pass --force only with approval.`)

  const { stdout: loose } = await shell.exec(`git -C "${dir}" rev-list --count HEAD --not --branches --tags --remotes`, { trim: true })
  if (Number(loose) > 0 && !force) {
    throw new Error(`Workspace ${slug} has ${loose} commit(s) on no branch; pass --force only with approval.`)
  }

  const setupRune = await getSetupRune()
  if (await hasLocalRune(setupRune)) {
    const res = await rune.exec(setupRune, ['teardown', '--slug', slug, '--dir', dir])
    if (!res.ok && !force) {
      throw new Error(res.stderr || `${setupRune} teardown exited with code ${res.exitCode}`)
    }
  }

  await shell.exec(`git worktree remove ${force ? '--force ' : ''}"${dir}"`)
  if (await fs.exists(`${WORKSPACES_DIR}/${slug}.md`)) await fs.remove(`${WORKSPACES_DIR}/${slug}.md`)

  return section.create('workspace-remove', { type: 'markdown', content: `Removed workspace ${md.code(slug)}.` }, { title: `Removed: ${slug}` })
}
