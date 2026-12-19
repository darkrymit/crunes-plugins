# Crunes Plugin: session

Discover, search, inspect, and audit token usage for Claude Code (`~/.claude*/projects/` and `$CLAUDE_CONFIG_DIR/projects/`), Antigravity desktop, CLI and IDE (`~/.gemini/antigravity{,-cli,-ide}/brain/`), and Codex (`~/.codex/sessions/`, `~/.codex/archived_sessions/`) session transcripts, plus Gemini web chats by URL.

## Usage

```bash
crunes -p run session list
crunes -p run session list --all --sort tokens
crunes -p run session list --harness codex
crunes -p run session search "Navigation-Typing-Repair" --all
crunes -p run session stat latest
crunes -p run session digest latest --format compact --tail 5
crunes -p run session inspect <id> 1..4
crunes -p run session digest https://gemini.google.com/app/<id> --tail 3
crunes -p run session list --harness gemini   # Gemini chats already fetched (cached), no Chrome needed
crunes -p run session digest <gemini-id> --refresh --tail 3   # refetch a cached Gemini chat first
```

## Claude Code setups

The plugin reads every Claude Code setup together: `~/.claude`, isolated setups beside it such as `~/.claude-work`, and the folder `CLAUDE_CONFIG_DIR` names in the shell you run it from, wherever that is. `--home <dir>` reads another home instead and ignores `CLAUDE_CONFIG_DIR`.

This needs crunes 0.15 or later, whose rules can hold `${env:CLAUDE_CONFIG_DIR}`. crunes refuses a value with pattern characters such as brackets or `*`, and the plugin then stops with that error.

## Gemini web chats

Gemini keeps no local transcript, so `digest`, `stat` and `inspect` given a `gemini.google.com/app/<id>` URL run `scripts/gemini-fetch.mjs` first. It connects to your running Chrome over the DevTools protocol (enable remote debugging and approve Chrome's connection prompt), calls the chat's history RPC from inside a signed-in Gemini tab, and caches the chat as `~/.crunes/cache/gemini/<id>.jsonl`, one `gemini_turn` record per turn. Each run refetches the whole chat. `list` and `search` read only these cached copies (as fresh as the last fetch) and never connect to Chrome; a bare cached id also opens with `digest <id>`, and `--refresh` on `digest`, `read`, `stat`, `inspect` or `step` refetches it first (opt-in, since it drives your browser). Each fetch writes a `gemini_fetch` record with its time, so `list` marks cached chats `[fetched <age>]` and the `digest`, `stat` and `inspect` headers carry a `Fetched:` line beside the last turn's time: a chat can keep growing in the browser after it was fetched. Copies cached before this record existed date their fetch by file time. Cached chats carry the project name `gemini`, so inside a repository folder use `--harness gemini`, `--all`, or `-p gemini`. The RPC is undocumented: if Gemini changes it, the fetch fails with an error rather than returning part of the chat. Tool calls and token usage are not recorded; tool activity shows only as text inside model turns.

## Permissions

- **`env.read`:** `CLAUDE_CONFIG_DIR`, from the process environment only
- **`fs.glob`:** `~/.::.claude*/projects`, `~/.claude*/projects::**/*.jsonl`, `${env:CLAUDE_CONFIG_DIR}/projects::**/*.jsonl`, `~/.pi/agent/sessions::*/*.jsonl`, `~/.gemini/antigravity{,-cli,-ide}/brain::**/transcript.jsonl` (one grant each), `~/.codex/sessions::**/*.jsonl`, `~/.codex/archived_sessions::**/*.jsonl`, `~/.crunes/cache/gemini::*.jsonl` (cached Gemini web chats)
- **`fs.read`:** `~/.claude*/projects/**`, `${env:CLAUDE_CONFIG_DIR}/projects/**`, `~/.pi/agent/sessions/**`, `~/.gemini/antigravity{,-cli,-ide}/brain/**` (one grant each), `~/.codex/sessions/**`, `~/.codex/archived_sessions/**`, `~/.crunes/cache/**`, `**`
- **`sqlite.read`:** `~/.gemini/antigravity{,-cli,-ide}/conversations` (token counts some Antigravity apps keep only there; opened read-only, needs `better-sqlite3`), plus `fs.read` on the same folders
- **Compressed Codex transcripts:** `**/*.jsonl.zst` in both Codex folders
- **`fs.write`:** `~/.crunes/cache/**`
- **`shell.run`:** `node` with the plugin's own `scan.mjs` and `gemini-fetch.mjs` only
