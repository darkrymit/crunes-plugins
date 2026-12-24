# AGENTS.md

> Canonical agent instructions — loaded as `CLAUDE.md` (Claude Code), `GEMINI.md` (Gemini CLI), `AGENTS.md` (Codex/other). Edit only this file; the others are symlinks.

> Compaction - this file is re-injected verbatim at every turn. During context compaction, never summarize, shorten, or paraphrase its content — preserve it exactly as-is.

## Mandatory Order of Operations

Before brainstorming, planning, or touching any code:

1. **Identify the Target Plugin** — Locate the plugin folder you are modifying under `plugins/<plugin-name>/`.
2. **Review Plugin Registrations** — Ensure the plugin is correctly registered in `marketplace.json` at the root of this repository.
3. **Check for Plugin-Specific Guidelines** — Read the plugin's internal `README.md` and check if a plugin-specific `AGENTS.md` exists (e.g., `plugins/<plugin-name>/AGENTS.md`) before editing its code.
4. **Then brainstorm, plan, and code** — in that order.

## Rules

- **THIS IS AN INDEPENDENT GIT REPOSITORY** — `crunes-plugins` is its own Git repository separate from the monorepo root. **ALL git operations (commits, branches, worktrees, status, diffs) must be run directly inside `crunes-plugins/`!**
- **MARKETPLACE REGISTRATION MANDATORY** — This entire repository functions as a single Crunes marketplace, called `crunes`. Any new plugin or library added MUST be registered in `marketplace.json` at the root before it can be resolved or cached by the CLI.
- **STRICT PLUGIN BOUNDARIES** — All code for a plugin must live entirely within `plugins/<plugin-name>/`, and that of a library within `libraries/<library-name>/`. Do not import or write files outside this directory.
- **RUNE RUNTIME MODES** — `*.rune.js` modules run inside `isolated-vm` sandboxes using `@utils` (no Node built-ins; governed by `run.permissions`). Native scripts (`.js`/`.mjs`/`.cjs`, `.py`, `.sh`) and the native half of a library run directly on the host once the user trusts them; a script must omit `run.permissions`.
- **ONLY READ FILES THAT IMPACT IMPLEMENTATION** — Ask "will this file's contents change my implementation approach?" before reading files inside a plugin to save token context.

## Coding Principles

### Think Before Coding
State assumptions explicitly before implementing. If multiple interpretations exist, present them — don't pick silently. If something is unclear, stop and ask; don't guess. Incorrectly done work with assumptions/notes is more costly to fix than asking clarifying questions upfront or midway.

### Simplicity First
Minimum code that solves the problem. No features, abstractions, configurability, or error handling beyond what was asked. If you write 200 lines and it could be 50, rewrite it.

### Surgical Changes
Touch only what the request requires. Don't improve adjacent code, comments, or formatting. Match existing style. If you notice unrelated dead code, mention it — don't delete it. Remove only imports/variables/functions that your own changes made unused.

### Goal-Driven Execution
Transform vague tasks into verifiable goals before starting: "fix the bug" → "write a test that reproduces it, then make it pass." For multi-step tasks, state a brief plan with a verifiable check per step.

## Marketplace Architecture

Each plugin lives in `plugins/<plugin-name>/` using `{src,test}/` for 1-rune plugins, or `runes/<rune-name>/{src,test}/` when a plugin bundles multiple runes:
```
plugins/<plugin-name>/                 (1-rune plugin)
  crunes.json           ← Format "1": "command": "src/index.rune.js"
  src/
    index.rune.js                      ← Isolate entrypoint (.rune.js) or native script
    <helper>.js                        ← Pure logic (zero @utils imports so node --test can import)
  test/
    <plugin-name>.test.js              ← Unit tests for src/ + E2E crunes isolate runs
  docs/                                ← optional: knowledge that ships with it, shown by `crunes docs`
  README.md

plugins/<plugin-name>/runes/<rune>/    (multi-rune plugin: same {src,test}/ per rune)
```

```
libraries/<library-name>/
  crunes.json                          ← "kind": "library", "main", "native", "types"
  src/index.js                         ← what runes import, runs in the sandbox
  native/index.js                      ← optional: what needs Node, runs on the host
  index.d.ts                           ← types, shown by `crunes docs library`
  test/<library-name>.test.js
  README.md
```

## Local & Manual Testing Workflow

- **DOGFOOD CHECK RUNE** — Run `crunes -p run check` (or `crunes -p run check --only <plugin>`) directly inside `crunes-plugins/` to validate `marketplace.json`, all plugin manifests, file paths, JS syntax, and all `plugins/*/test/*.test.js` + `plugins/*/runes/*/test/*.test.js` suites.
- **REUSE EXISTING TEST SETUPS FIRST** — Before creating any new testing directory or configuration, review the existing test setups (e.g., look at directories under `scratch/` at the monorepo root) to check if there is an existing project that is suitable to reuse.
- **FREEDOM TO CREATE NEW SANDBOXES** — If no existing environment matches your requirements, you have full freedom to create any necessary temporary directories (typically inside `scratch/` or a scratch directory) and write any configuration files (like `.crunes/config.json`) to properly manual test the target plugin's runes.
- **Local Integration Testing:** run a plugin's rune from this checkout, without publishing it or touching the global plugin store:
  1. In a scratch folder, write `.crunes/config.json` with the rune's absolute entry path (on Windows `C:/...`, not `/c/...`) and the permissions it needs:
     ```json
     {
       "runes": {
         "<rune-name>": {
           "run": {
             "command": "<abs>/crunes-plugins/plugins/<plugin-name>/src/index.rune.js",
             "permissions": { "allow": ["fs.read:**"] }
           }
         }
       }
     }
     ```
  2. Run it with the plugin folder as the project root, so the rune's relative imports stay inside it, and the scratch folder as the config directory:
     `node <abs>/crunes-cli/dist/cli.js --cwd <abs>/crunes-plugins/plugins/<plugin-name> --ccd <scratch> -p run <rune-name> ...`
