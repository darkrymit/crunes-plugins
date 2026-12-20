# Crunes Plugin: secret

Read config and env files (`.env`, `.ini`, `.properties`, `.conf`, `.json`, `.yml`) with secret values and embedded URL credentials masked, check which keys of an env file are set, and run a command with chosen keys loaded, without showing a value.

## Usage

```bash
crunes -p run secret read .env
crunes -p run secret read .env --key DATABASE_URL
crunes -p run secret read config.json --keys port,apiKey
crunes -p run secret check .env --keys STRIPE_KEY,SENTRY_DSN
crunes -p run secret run .env --key STRIPE_KEY "node scripts/list-customers.js"
```

- **`check`** prints `set`, `empty` or `missing` for each key.
- **`run`** adds only the named keys to the command's environment and replaces their values with `***` in what it prints. It does nothing when a named key is not set. Quote the command with single quotes when it uses `$STRIPE_KEY` itself, so your own shell does not expand it first.

`check` and `run` read env-style files (`NAME=value`), not JSON.

## Limits of `run`

- Output is printed when the command ends, after at most 10 minutes, so it suits scripts and API calls, not dev servers.
- Only the exact value is replaced: a command that prints it encoded or cut up still shows it. Values under 4 characters are left as they are.
- The command runs in the folder crunes runs in, and file redirects (`> out.txt`) are not permitted.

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
- **`shell.run`:** `*`, for `run` only, which starts whatever command it is given

`read` and `check` only read.
