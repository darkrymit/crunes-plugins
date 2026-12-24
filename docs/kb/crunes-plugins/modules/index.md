# Modules

One page per plugin: what it does and the boundary it keeps.

## Documents

* [bucket](/modules/bucket.md) - Global isolate registry for folders anywhere on disk (default root `~/.bucket`), searchable by id, label, or README.
* [db](/modules/db.md) - PostgreSQL and MySQL for sandboxed runes as @lib/db, whose native half opens the connections with pinned drivers, names a permission without user or password, and can hold a connection to reading.
* [kb](/modules/kb.md) - Reads OKF knowledge bundles — what exists, what is in them and their text — from roots that must be configured rather than discovered, because a grant matches the pattern a rune passes and not the paths it resolves.
* [media](/modules/media.md) - Global isolate pipeline for downloading video media, extracting keyframes, transcribing speech, and packing `.mcf` archives.
* [outline](/modules/outline.md) - Global structural code outliner that collapses function/method bodies for brace languages and Python, with piped `stdin` support.
* [qdev](/modules/qdev.md) - Quarkus Dev UI access over HTTP and a JSON-RPC websocket, observation-only until a project opts into named commands, with five controls governing what resolved configuration may reveal.
* [secret](/modules/secret.md) - Global masked config reader for `.env`, `.ini`, `.properties`, `.conf`, and `.json` files that scrubs secret values and inline URL credentials.
* [session](/modules/session.md) - Global isolate reader for Claude Code and Antigravity session transcripts with `list`, `digest`, and `inspect` lenses.
* [source](/modules/source.md) - Global isolate tracker for checking whether registered channels, git repos, sites, or files moved since recorded.
* [token](/modules/token.md) - Global token counter (OpenAI & Claude) for files, directories, and piped `stdin`, with budget warnings via `--warn`.
