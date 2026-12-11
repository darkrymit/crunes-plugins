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

// Runs git and, unlike a plain shell error, passes on the reason git gave.
async function git(args) {
  const { stdout, stderr, exitCode } = await shell.exec(`git ${args}`, { throw: false, trim: true })
  if (exitCode !== 0) throw new Error(`git ${args}\n${stderr.trim()}`)
  return stdout
}

async function findWorkspace(slug) {
  return parseWorktreeList(await git('worktree list --porcelain')).find(w => w.slug === slug)
}

function folderGone(slug) {
  return new Error(`The folder of workspace ${slug} was deleted, but git still holds it. Clear it with: crunes -p run workspace remove ${slug}`)
}

/** What a hook printed: the text of its sections, else its plain output. */
function hookText(res) {
  const text = (res.sections ?? []).map(s => s?.data?.content).filter(c => typeof c === 'string').join('\n').trim()
  return text || (res.stdout || '').trim()
}

/** The error for a slug with no folder here: it may exist under another folder of the repository. */
function notFound(slug, entry) {
  if (!entry) return new Error(`Workspace not found: ${WORKSPACES_DIR}/${slug}`)
  if (entry.missing) return folderGone(slug)
  const base = entry.worktree.replace(/\\/g, '/').split(`/${WORKSPACES_DIR}/`)[0]
  return new Error(`Workspace ${slug} is at ${entry.worktree}; run it from ${base}`)
}

// Paths are relative to the current folder, so elsewhere a workspace would land out of reach of the root.
// A subfolder with a config of its own is a project, and keeps its workspaces beside it.
async function assertPlace() {
  const top = await git('rev-parse --show-toplevel')
  if (top.includes(`/${WORKSPACES_DIR}/`)) {
    throw new Error(`This is inside the workspace ${top}; run it from ${top.split(`/${WORKSPACES_DIR}/`)[0]}`)
  }
  if ((await git('rev-parse --show-prefix')) && !(await fs.exists('.crunes/config.json'))) {
    throw new Error(`Run it from the repository root: cd "${top}"`)
  }
}

/** Keeps workspaces out of `git status` with an ignore file in their own folder, which also covers itself. */
async function hideFromStatus() {
  const file = `${WORKSPACES_DIR}/.gitignore`
  if (!(await fs.exists(file))) await fs.write(file, '*\n')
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
  const items = parseWorktreeList(await git('worktree list --porcelain'))
  const rows = []
  for (const item of items) {
    const { stdout: st } = await shell.exec(`git -C "${item.worktree}" status --porcelain`, { throw: false, trim: true })
    let note = ''
    const notePath = `${WORKSPACES_DIR}/${item.slug}.md`
    if (await fs.exists(notePath)) {
      const noteLine = (await fs.read(notePath)).split(/\r?\n/).find(l => l.startsWith('- note:')) ?? ''
      note = noteLine.replace(/^- note:\s*/, '')
    }
    rows.push([md.code(item.slug), md.code(item.branch), item.missing ? 'missing' : st ? 'dirty' : 'clean', note])
  }
  if (!rows.length) {
    return section.create('workspaces', { type: 'markdown', content: '_No active workspaces._' }, { title: 'Workspaces' })
  }
  return section.create('workspaces', { type: 'table', columns: ['Slug', 'Branch', 'State', 'Note'], rows }, { title: 'Workspaces' })
}

async function runNew(rawSlug, branch, fromRef) {
  const slug = validateSlug(rawSlug)
  const dir = `${WORKSPACES_DIR}/${slug}`
  await assertPlace()
  if (await fs.exists(dir)) throw new Error(`Workspace already exists: ${dir}`)
  if ((await findWorkspace(slug))?.missing) throw folderGone(slug)

  const { exitCode } = await shell.exec(`git show-ref --verify --quiet "refs/heads/${branch}"`, { throw: false })
  // A branch that only the remote has is continued from there; starting it from main would hide its commits.
  const remote = `origin/${branch}`
  const onRemote = exitCode !== 0 && !fromRef && (await shell.exec(`git show-ref --verify --quiet "refs/remotes/${remote}"`, { throw: false })).exitCode === 0
  const baseRef = exitCode === 0 ? branch : onRemote ? remote : await resolveBaseRef(fromRef)
  const wtCmd = exitCode === 0
    ? `worktree add "${dir}" "${branch}"`
    : `worktree add -b "${branch}" "${dir}" "${baseRef}"`
  await git(wtCmd)
  await hideFromStatus()

  const setupRune = await getSetupRune()
  try {
    let hookOut = ''
    if (await hasLocalRune(setupRune)) {
      const res = await rune.exec(setupRune, ['setup', '--slug', slug, '--dir', dir, '--branch', branch])
      if (!res.ok) {
        throw new Error(res.stderr || `${setupRune} exited with code ${res.exitCode}`)
      }
      hookOut = hookText(res)
    }

    const note = hookOut ? `${setupRune} ok` : 'git worktree ready'
    await fs.write(`${WORKSPACES_DIR}/${slug}.md`, buildWorkspaceNote({ slug, branch, baseRef, dir, note }))

    const bullets = [`Created ${md.code(dir)} on ${md.code(branch)} (base: ${md.code(baseRef)})`]
    if (hookOut) bullets.push(`${md.code(setupRune)}: ${hookOut}`)
    return section.create('workspace-new', { type: 'list', items: bullets }, { title: `Workspace: ${slug}` })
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
  if (!await fs.exists(dir)) throw notFound(slug, await findWorkspace(slug))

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
  const hookOut = hookText(res) || 'ok'
  return section.create('workspace-prep', {
    type: 'markdown',
    content: `Ran ${md.code(setupRune)} prep on ${md.code(dir)}: ${hookOut}`,
  }, { title: `Prep: ${slug}` })
}

async function runRemove(rawSlug, force) {
  const slug = validateSlug(rawSlug)
  const dir = `${WORKSPACES_DIR}/${slug}`
  const entry = await findWorkspace(slug)
  // With its folder deleted by hand there is nothing left to check but the commits, only git's record to clear.
  const missing = !await fs.exists(dir)
  if (missing && !entry?.missing) throw notFound(slug, entry)

  const st = missing ? '' : await git(`-C "${dir}" status --porcelain`)
  if (st && !force) throw new Error(`Workspace ${slug} has uncommitted changes; pass --force only with approval.`)

  const head = missing ? entry.head : await git(`-C "${dir}" rev-parse HEAD`)
  const loose = await git(`rev-list --count ${head} --not --branches --tags --remotes`)
  if (Number(loose) > 0 && !force) {
    throw new Error(`Workspace ${slug} has ${loose} commit(s) on no branch; pass --force only with approval.`)
  }

  const setupRune = await getSetupRune()
  if (await hasLocalRune(setupRune)) {
    const res = await rune.exec(setupRune, ['teardown', '--slug', slug, '--dir', dir])
    if (!res.ok && !force && !missing) {
      throw new Error(res.stderr || `${setupRune} teardown exited with code ${res.exitCode}`)
    }
  }

  await git(`worktree remove ${force ? '--force ' : ''}"${missing ? entry.worktree : dir}"`)
  if (await fs.exists(`${WORKSPACES_DIR}/${slug}.md`)) await fs.remove(`${WORKSPACES_DIR}/${slug}.md`)

  return section.create('workspace-remove', { type: 'markdown', content: `Removed workspace ${md.code(slug)}.` }, { title: `Removed: ${slug}` })
}
