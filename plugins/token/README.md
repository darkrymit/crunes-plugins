# Crunes Plugin: token

Estimate token counts (OpenAI & Claude) and inspect context weight before reading files.

## Usage

```bash
crunes -p run token count package.json
crunes -p run token count src/ --model claude --warn 4000
cat package.json | crunes -p run token count -
```

## Permissions

- **`fs.read` / `fs.glob`:** everywhere, because installed with `-g` it is used from any folder on files in any other. A folder target is listed without `node_modules` and `.git`.

It only reads: it cannot write, run commands or use the network.
