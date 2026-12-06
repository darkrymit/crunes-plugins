# Worker

Register and run named CLI worker profiles stored in `~/.worker/workers.json` with one `.mjs` profile file per worker.

## Usage

```sh
crunes -p run worker new lex
crunes -p run worker list
crunes -p run worker run lex -s auth "Inspect src/auth and summarize"
crunes -p run worker remove lex
```

Each profile (`~/.worker/profiles/<name>.mjs`) exports a default function `({ prompt, session, cwd }) => ({ cmd, args, cwd?, env? })`.

Folder workers need no registering: `~/.worker/workers/<name>/worker.mjs` is found by `list` and `run` (a registered worker of the same name wins), so a tool can install a worker by dropping its folder. Remove one by deleting its folder.
