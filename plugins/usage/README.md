# Crunes Plugin: usage

Show how much of each AI subscription is left and when it resets, one row per limit.

## Usage

```bash
crunes -p run usage            # all tools
crunes -p run usage codex      # one tool: codex, claude or agy
```

```
| Tool | Limit | Left | Resets (local) |
|---|---|---|---|
| codex | 30-day | 100% | Jan 18, 11:04 PM |
| claude | 5-hour (session) | 60% | Dec 20, 12:40 AM |
| agy | weekly (Gemini Models) | 32% | Dec 19, 11:55 PM |
```

The tools are asked at the same time, each with a 30 s limit. One that is missing or fails gets
a row with a short reason, and the others still print. `unknown` means the tool gave no number,
and `-` that it gave no reset time.

## Sources

| Tool | Asked through | Needs |
|---|---|---|
| `codex` | `codex app-server`, request `account/rateLimits/read` | a ChatGPT sign-in |
| `claude` | `claude -p /usage`, read from its text | a Claude subscription sign-in |
| `agy` | `agy usage --json` | Antigravity CLI 1.5.22 or newer, signed in |

Each program is taken from the `PATH`, then from the folders its installers use, then (Codex and
Claude) from the newest extension in VS Code, VS Code Insiders, VS Code Server, Cursor, Windsurf or
Antigravity. The list is `PLACES` in `src/usage.js`; a new place also needs its grants in
`plugin.json`.

The plugin reads no sign-in files or tokens and opens no connections itself. On Windows it needs Git Bash.

## Permissions

- **`fs.read`, `fs.glob`:** whether a program is in one of the places above
- **`shell.run`:** only the three commands above, from the `PATH` or those places, and `command -v` to look on the `PATH`
