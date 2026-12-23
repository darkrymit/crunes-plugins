# Crunes Plugin: source

Check whether registered outside sources (`tiktok-channel`, `youtube-channel`, `git-repo`, `site`, `file`) moved since last recorded.

## Usage

```bash
crunes -p run source check sources.json
crunes -p run source record sources.json --id my-repo
crunes -p run source check sources.json --json
```

## Permissions

- **`fs.read` / `fs.glob`:** everywhere (hash the files and folders you register, wherever they are)
- **`fs.write`:** `.json` files in the current folder and your home folder, so `record` needs a sources file with that ending
- **`shell.run`:** `git ls-remote`, `remote` and `rev-parse HEAD`; `yt-dlp`, directly or through `uvx` / `uv run`; `which` / `where.exe` for those programs
