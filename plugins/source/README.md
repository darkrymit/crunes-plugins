# Crunes Plugin: source

Check whether registered outside sources (`tiktok-channel`, `youtube-channel`, `git-repo`, `site`, `file`) moved since last recorded.

## Usage

```bash
crunes -p run source check sources.json
crunes -p run source record sources.json --id my-repo
crunes -p run source check sources.json --json
```

## Permissions

- **`fs.read` / `fs.glob`:** the project and your home folder (hash files and folders)
- **`fs.write`:** `.json` files there (the sources file)
- **`shell.run`:** `git ls-remote`, `remote` and `rev-parse HEAD`; `yt-dlp`, directly or through `uvx` / `uv run`; `which` / `where.exe` for those programs
