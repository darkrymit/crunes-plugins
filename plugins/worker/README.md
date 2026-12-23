# Worker

Run cheap helper workers, typically on a local model. A worker is a folder: `~/.worker/workers/<name>/worker.mjs`. There is no registry: dropping a folder installs a worker, deleting it removes one.

## Usage

```sh
crunes -p run worker new lex
crunes -p run worker list
crunes -p run worker run lex -s auth "Inspect src/auth and summarize"
crunes -p run worker run lex - < brief.md
```

`new` scaffolds the folder with a starter `worker.mjs` that runs Pi on Ollama; `--model <model>` picks the model (default `qwen4:35b-a3b`), and the worker's own `worker.mjs` owns it after that. Each `worker.mjs` exports a default function `({ prompt, session, cwd }) => ({ cmd, args, cwd?, env?, input? })`, where `input` goes to the command's stdin, for prompts too long for an argument; files it needs (a persona, notes) can sit next to it in the same folder.

## Permissions

- **`fs.read` / `fs.write` / `fs.glob`:** `~/.worker/workers` (the worker folders)
- **`shell.run`:** only the plugin's own `src/runner.mjs`

The runner is a plain Node process outside the sandbox: it starts whatever command a `worker.mjs` returns. The permissions limit the plugin, not the workers you install.
