# Crunes Library: db

PostgreSQL and MySQL for sandboxed runes: `import { db } from '@lib/db'`.

## Install

Needs crunes 0.15 or newer.

```bash
crunes marketplace add darkrymit/crunes-marketplace
crunes library install crunes@db
```

The database drivers need Node, so `native/index.js` runs outside the sandbox, with your full access. crunes shows it and asks once, and again when it changes; without a terminal, trust it with `crunes library trust db`. Trust does not cover the drivers themselves: `pg` and `mysql2` are pinned to exact versions, but not the packages they need in turn.

## Usage

```js
import { db } from '@lib/db'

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

## Reading only

```js
const client = await db.connect(address, { readOnly: true })
```

Such a client has `query`, `get` and `close`, and needs a `db.read` permission instead of `db.connect`. The database itself refuses changes to its data and structure: each query runs alone, in a read-only transaction. So `EXPLAIN ANALYZE DELETE …` or a second statement behind a semicolon fails too.

It does not hold back functions that act outside the data, such as `pg_terminate_backend`, or a stored procedure of MySQL that turns the protection off. The rights of the database user do that.

## Permissions

A rune needs `db.connect:<protocol>:<host>:<port>/<database>`, or `db.read:…` for reading only:

```json
"permissions": { "allow": ["db.connect:postgres:localhost:5432/shop"] }
```

`*` matches anything. The port is always there, also when the address leaves it out: 5432 for PostgreSQL, 3306 for MySQL. User and password are never part of it.

## MySQL 8 without TLS

A server on your own computer may refuse with *Server requested authentication using caching_sha2_password*. Add `?allowPublicKeyRetrieval=true` to the address, for a server you reach over a network you trust only.
