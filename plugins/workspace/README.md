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

## Optional Project Setup Hook (`workspace-setup`)

To automate ignored-file copying, port offsets, or DB prep per repo, register a local `workspace-setup` rune in `.crunes/config.json`. `workspace` invokes it in its own isolate via `utils.rune.exec`:

- `workspace-setup setup --slug <slug> --dir <dir> --branch <branch>` (on `new`; any error rolls back the worktree)
- `workspace-setup prep --slug <slug> --dir <dir> --branch <branch>` (on `prep`)
- `workspace-setup teardown --slug <slug> --dir <dir>` (on `remove` and `new` rollback)

The hook rune key defaults to `workspace-setup` via `vars.setupRune` (overridable under `crunes-plugins@workspace:workspace` in `.crunes/config.json`, alongside `rune.run:<custom-key>` in the `run` block's `allow+` permissions).
