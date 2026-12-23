# Crunes Plugin: bucket

Register folders anywhere on disk (default root `~/.bucket`) and find them by id, label, or README summary.

## Usage

```bash
crunes -p run bucket new notes --label docs --git
crunes -p run bucket register ./existing-folder --id my-proj -l work
crunes -p run bucket where notes
crunes -p run bucket find notes
crunes -p run bucket list
crunes -p run bucket delete notes --yes
```

## Permissions

- **`fs.read` / `fs.write` / `fs.glob`:** everywhere, because a bucket can be any folder on any drive. Writing includes deleting, which only `delete --yes` does.
- **`shell.run`:** the git commands it uses: `init`, `status`, `rev-parse`, `rev-list`, `stash list`, `remote get-url`
