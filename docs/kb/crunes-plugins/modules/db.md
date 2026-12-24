---
type: module
title: db
description: PostgreSQL and MySQL for sandboxed runes as @lib/db, whose native half opens the connections with pinned drivers, names a permission without user or password, and can hold a connection to reading.
tags: [library, database]
resource: libraries/db/
generated: { by: claude-code/claude-opus-5-6 }
---

# db

The first [library](kb:crunes/concepts/library.md). Until crunes 0.15 it was part of crunes. It moved out because its drivers are large, few runes need them, and their security updates had to wait for a release of crunes.

`native/index.js` runs with the user's full access: it opens connections, loads only the driver an address needs, and names the permission. `src/index.js` runs in the sandbox and holds `transaction`, because that calls a function of the rune.

## How reading only is enforced

Never by looking at the SQL: `EXPLAIN ANALYZE DELETE` starts like a read. The database enforces it, with each statement alone in a read-only transaction that is rolled back.

* **One statement at a time**, or `COMMIT; DELETE …` would end the transaction and go on. PostgreSQL refuses a second one in the extended protocol, MySQL in a prepared statement.
* **MySQL needs a read-only session as well.** `TRUNCATE`, `ALTER`, `CREATE` and `RENAME` end the transaction first and then run. The session is set before each query, because a query may set it back.

## What to keep in mind

* **Rows are made plain before they leave.** Drivers return some values as objects of their own, such as an interval of PostgreSQL, and crunes refuses those.
* **The permission never holds user or password**, since it stands in messages and configs.
* **Both clients have an `error` listener.** Without one, a server that hangs up while nothing runs would end crunes itself.
* **The drivers are pinned to exact versions**, because trust covers `native/` alone. The packages they need in turn are not pinned.
