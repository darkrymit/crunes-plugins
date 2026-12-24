# Crunes Plugin: usage

Show how much of each AI subscription is left and when it resets, one row per limit.

## Usage

```bash
crunes -p run usage            # all tools
crunes -p run usage codex      # one tool: codex, claude or agy
```

```
Tool    Limit                   Spent %  Pace %  Left %  Resets (local)    Note
──────  ──────────────────────  ───────  ──────  ──────  ────────────────  ───────────
codex   30-day                  0        45      100     Jan 18, 11:04 PM
claude  5-hour (session)        40       10      60      Dec 20, 12:40 AM  ⚠ over pace
agy     weekly (Gemini Models)  68       70      32      Dec 19, 11:55 PM
```

`Spent` is the share of the limit used. `Pace` is what you would have spent by now with even use,
which is the share of the window already passed. The note marks a spend more than 10 points over pace.
`Pace` is empty when the window length or reset time is unknown, and during the first 10% of a window
(too early to mean anything), when nothing is noted either.

The tools are asked at the same time, each with a 30 s limit. One that is missing or fails gets
a row with a short reason in `Note`, and the others still print. An empty cell means the tool did not say.

In a pipe the columns are separated by tabs. `crunes run --format json usage` gives the percentages as
numbers, and `null` for what is unknown. The table needs crunes 0.15 or later.

## Sources

| Tool | Asked through | Needs |
|---|---|---|
| `codex` | `codex app-server`, request `account/rateLimits/read` | a ChatGPT sign-in |
| `claude` | `claude -p /usage`, read from its text | a Claude subscription sign-in |
| `agy` | `agy usage --json` | Antigravity CLI 1.5.22 or newer, signed in |

Each program is taken from the `PATH`, then from the folders its installers use, then (Codex and
Claude) from the newest extension in VS Code, VS Code Insiders, VS Code Server, Cursor, Windsurf or
Antigravity. The list is `PLACES` in `src/usage.js`; a new place also needs its grants in
`crunes.json`.

The plugin reads no sign-in files or tokens and opens no connections itself. On Windows it needs Git Bash.

## Permissions

- **`fs.read`, `fs.glob`:** whether a program is in one of the places above, and which `~/.claude*` folders exist
- **`env.read`:** `CLAUDE_CONFIG_DIR`
- **`shell.run`:** only the three commands above, from the `PATH` or those places, and `command -v` to look on the `PATH`
