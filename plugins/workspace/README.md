# workspace

Manage task-isolated git worktrees under `toolkit/workspaces/<slug>/` with an optional repo-local `workspace-setup` rune hook.

## Install

```bash
crunes -p plugin install -g crunes-plugins@workspace
```

## Commands

```bash
crunes -p run workspace list
crunes -p run workspace new <slug> [branch] [--from <ref>]
crunes -p run workspace prep <slug>
crunes -p run workspace remove <slug> [--force]
```

`new`, `prep` and `remove` run from the repository root, or from a subfolder with its own `.crunes/config.json`; `list` works anywhere in the repository. The first `new` puts a `.gitignore` into `toolkit/workspaces/`, so the folder stays out of `git status`. A workspace whose folder was deleted by hand is listed as `missing`; `remove` clears it.

## Permissions

- **`shell.run`:** the git commands it uses: `worktree list/add/remove`, `status`, and lookups (`rev-parse`, `rev-list`, `show-ref`, `symbolic-ref`). No push, reset or checkout.
- **`fs.write`:** `toolkit/workspaces/**`; **`fs.read`:** `**`
- **`rune.run`:** `workspace-setup`, your own hook, which runs with the permissions you give it

## Optional Project Setup Hook (`workspace-setup`)

To automate ignored-file copying, port offsets, or DB prep per repo, register a local `workspace-setup` rune in `.crunes/config.json`. `workspace` invokes it in its own isolate via `utils.rune.exec`:

- `workspace-setup setup --slug <slug> --dir <dir> --branch <branch>` (on `new`; any error rolls back the worktree)
- `workspace-setup prep --slug <slug> --dir <dir> --branch <branch>` (on `prep`)
- `workspace-setup teardown --slug <slug> --dir <dir>` (on `remove` and `new` rollback)

The hook rune key defaults to `workspace-setup` via `vars.setupRune` (overridable under `crunes-plugins@workspace:workspace` in `.crunes/config.json`, alongside a `run.permissions.allow` list with `rune.run:<custom-key>`). That list replaces the plugin's own, so copy the rest of it from `.crunes-plugin/plugin.json` too.
