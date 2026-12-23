export const WORKSPACES_DIR = 'toolkit/workspaces'
export const DEFAULT_SETUP_RUNE = 'workspace-setup'

export function validateSlug(slug) {
  if (!slug || typeof slug !== 'string') {
    throw new Error('Workspace slug is required.')
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug) || slug.includes('..')) {
    throw new Error(`Invalid workspace slug "${slug}". Use letters, numbers, ".", "_", or "-".`)
  }
  return slug
}

export function parseWorktreeList(porcelain, workspacesDir = WORKSPACES_DIR) {
  const rows = []
  const marker = `/${workspacesDir}/`
  for (const block of String(porcelain || '').split(/\r?\n\r?\n/)) {
    const wt = block.match(/^worktree (.+)$/m)?.[1]
    if (!wt) continue
    const norm = wt.replace(/\\/g, '/')
    if (!norm.includes(marker)) continue
    const branch = block.match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? '(detached)'
    const slug = norm.split('/').pop()
    const head = block.match(/^HEAD (\S+)$/m)?.[1]
    rows.push({ worktree: wt, branch, slug, head, missing: /^prunable/m.test(block) })
  }
  return rows
}

export function resolveSetupRune(val) {
  return typeof val === 'string' && val.trim() ? val.trim() : DEFAULT_SETUP_RUNE
}

export function buildWorkspaceNote({ slug, branch, baseRef, dir, note }) {
  return [
    `# ${slug}`,
    `- branch: ${branch} (from ${baseRef})`,
    `- dir: ${dir}`,
    `- note: ${note || 'ready'}`,
    '',
  ].join('\n')
}
