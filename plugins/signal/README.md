# Crunes Plugin: signal

Named timers that run a command when they expire. Built for hook-driven reminders such as prompt-cache expiry warnings: arm on one event, cancel on the next, from any folder.

## Usage

```bash
crunes -p run signal set cache/claude/abc/20m --in 40m -- node notify.js "Cache expires in 20m"
crunes -p run signal cancel --prefix cache/claude/abc/
crunes -p run signal cancel cache/claude/abc/20m
crunes -p run signal list cache/ --json
```

Setting an existing name re-arms it; the previous timer will not fire.

## How it works

Each armed timer is one file, `~/.signal/armed/<token>.json`, with one background process: `node src/sleeper.mjs <token> <ms>`. When the delay is over, the process fires the stored command and deletes the file. `cancel` and re-arm delete the file, so they work from any folder; the process looks for its file every 30 seconds and exits once it is gone.

Because timers do not share a file, commands that run at the same moment cannot undo each other, and a damaged file costs one timer. Timers do not survive a restart: their files are cleared away by the next command.

`set` refuses a command that is not found, since a failed start would go unseen later.

The fired command runs directly as a detached process with a hidden window, with the stored arguments as plain argv. Shell features such as pipes and `&&` are not interpreted; wrap them yourself, e.g. `-- bash -c '...'`.

## Permissions

- **`fs.glob` / `fs.read` / `fs.write`:** `~/.signal/armed` (one file per armed timer)
- **`shell.job.start` / `shell.run`:** only the plugin's own `src/sleeper.mjs`, and `command -v` to look a command up

The sleeper is a plain Node process outside the sandbox: it starts the command you gave to `set`. The permissions limit the plugin, not the commands you arm.
