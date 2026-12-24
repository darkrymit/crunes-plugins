# Crunes Plugin: db

PostgreSQL and MySQL for sandboxed runes. It has no runes of its own: it is an extension, which adds `db` to `@utils`.

## Install

Needs crunes 0.15 or newer.

```bash
crunes marketplace add darkrymit/crunes-plugins
crunes plugin install crunes-plugins@db
crunes plugin trust db
```

The database drivers need Node, so `extension/host.js` runs outside the sandbox, with your full access. That is why crunes shows you the file and asks once, and again when it changes. Trust does not cover the drivers themselves; `pg` and `mysql2` are pinned to exact versions, but not the packages they need in turn.

## Usage

```js
import { db } from '@utils'

export async function run() {
  const client = await db.connect('postgres://me:password@localhost:5432/shop')
  const orders = await client.query('SELECT id, total FROM orders WHERE total > $1', [100])
  await client.transaction(async tx => {
    await tx.exec('UPDATE stock SET count = count - 1 WHERE id = $1', [7])
    await tx.exec('INSERT INTO sales (item) VALUES ($1)', [7])
  })
  return `${orders.length} large orders`
}
```

| Function | Gives |
|---|---|
| `db.connect(address)` | A client. Addresses start with `postgres`, `postgresql`, `mysql` or `mysql2` |
| `client.query(sql, params?)` | All rows |
| `client.get(sql, params?)` | The first row, or `null` |
| `client.exec(sql, params?)` | `{ changes }`, the number of rows affected |
| `client.transaction(fn)` | What `fn` returned, after a commit. When `fn` throws, everything is rolled back |
| `client.close()` | Nothing. crunes also does it when the rune ends |

Placeholders are `$1`, `$2` in PostgreSQL and `?` in MySQL. A failed query throws an error with the `code` of the database, such as `42P01` for a missing table.

## Permissions

A rune needs `db.connect:<protocol>:<host>:<port>/<database>`:

```json
"permissions": { "allow": ["db.connect:postgres:localhost:5432/shop"] }
```

`*` matches anything. The port is always there, also when the address leaves it out: 5432 for PostgreSQL, 3306 for MySQL. User and password are never part of it.

## MySQL 8 without TLS

A server on your own computer may refuse with *Server requested authentication using caching_sha2_password*. Add `?allowPublicKeyRetrieval=true` to the address, for a server you reach over a network you trust only.
