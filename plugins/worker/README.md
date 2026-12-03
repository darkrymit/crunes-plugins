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
