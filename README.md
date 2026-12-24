# Crunes Plugins

The official first-party plugin marketplace for Crunes.

## Installation

Add this entire repository as a marketplace:

```bash
crunes marketplace add darkrymit/crunes-plugins
```

Install **global tools** once (available in every directory):

```bash
crunes plugin install crunes-plugins@token -g
```

Install **project plugins** inside a specific repository:

```bash
crunes plugin install crunes-plugins@kb
```

## Global Tools (`-g`)

| Plugin | What it does |
|---|---|
| [`token`](plugins/token) | Estimates token counts (OpenAI & Claude) and checks context budgets for files, directories, or piped `stdin`. |
| [`outline`](plugins/outline) | Structural code outline: collapses function and method bodies while preserving signatures, types, and classes. |
| [`secret`](plugins/secret) | Reads `.env`, `.ini`, `.properties`, `.conf`, and `.json` files with secret values and URL credentials masked. |
| [`session`](plugins/session) | Discovers and reads Claude Code, Antigravity, Codex, and Gemini web chat transcripts as compact Markdown. |
| [`media`](plugins/media) | Downloads, transcribes, packs/unpacks (`.mcf`), and prepares video media and keyframe timelines. |
| [`source`](plugins/source) | Checks whether registered outside sources (channels, git repos, sites, files) moved since last recorded. |
| [`bucket`](plugins/bucket) | Registers folders anywhere on disk (default root `~/.bucket`) and finds them by id, label, or README. |
| [`signal`](plugins/signal) | Named timers that run a command when they expire; cancel by name or prefix from any folder. |
| [`worker`](plugins/worker) | Runs cheap helper workers, one folder each: `~/.worker/workers/<name>/worker.mjs`. |
| [`workspace`](plugins/workspace) | Task-isolated git worktrees (`list`, `new`, `prep`, `remove`) with rollback; project-specific setup runs in an optional local rune named by `vars.setupRune` (default `workspace-setup`). |
| [`usage`](plugins/usage) | How much of each AI subscription is left and when it resets (Codex, Claude and Antigravity), asked through each tool's own program. |
| [`tla`](plugins/tla) | Runs TLC model checking on TLA+ specs and renders counterexamples as Mermaid statecharts. |

## Project Plugins

| Plugin | What it does |
|---|---|
| [`kb`](plugins/kb) | Queries knowledge bundles: what exists, what is in them, and their text. Reads `docs/kb` out of the box; other layouts are configured through `vars.roots`. |
| [`db`](plugins/db) | PostgreSQL and MySQL for your own runes: adds `db` to `@utils`. Needs `crunes plugin trust db`. |
| [`qdev`](plugins/qdev) | Quarkus Dev UI CLI — logs, health, config, flyway, cache, scheduler, endpoints, graphql, openapi, dev-services and datasources. Read-only by default; mutating commands are opted into through `qdev.enable`. |

Each plugin's README documents its commands, vars, and the exact grants it needs.

## License

MIT — [Tamerlan Hurbanov (DarkRymit)](https://github.com/darkrymit)
