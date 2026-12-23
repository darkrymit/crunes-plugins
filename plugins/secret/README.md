# Crunes Plugin: secret

Read config and env files (`.env`, `.ini`, `.properties`, `.conf`, `.json`, `.yml`) with secret values and embedded URL credentials masked.

## Usage

```bash
crunes -p run secret read .env
crunes -p run secret read .env --key DATABASE_URL
crunes -p run secret read config.json --keys port,apiKey
```

## What is masked

- Values whose name looks sensitive (`password`, `token`, `*_KEY`, …), in live and commented-out assignments, over all the lines they span.
- Everything nested under such a name in JSON and YAML, and the `value` beside a `name` such as `API_KEY`.
- Such names inside a longer value: URL parameters, connection strings, `--password x` (also as list entries), embedded JSON.
- `Bearer` and `Basic` credentials, the `data` of a Kubernetes Secret, `secrets = { … }` blocks, and values that follow a name after a space, as in `.netrc`, `redis.conf` and a Dockerfile `ENV`.
- Known token shapes (`sk-…`, `ghp_…`, `AIza…`, `eyJ…`, …), under any name and in comments.
- Credentials inside URLs, with or without a user name, and private key blocks.

The shapes are a list: an unknown kind of token under an innocent name is still printed. When in doubt a value is hidden, so harmless text under a name like `auth` or `session` is masked too.

## Permissions

- **`fs.read`:** everywhere, because installed with `-g` it is used from any folder on files in any other

It only reads: it cannot write, run commands or use the network.
