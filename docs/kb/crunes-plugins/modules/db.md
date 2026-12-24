---
type: module
title: db
description: PostgreSQL and MySQL for sandboxed runes as an extension of @utils, whose host half opens the connections with pinned drivers and names a permission without user or password.
tags: [plugin, extension, database]
resource: plugins/db/
generated: { by: claude-code/claude-opus-5-6 }
---

# db

The first extension: it has no runes and adds `db` to `@utils`. Until crunes 0.15 it was part of crunes. It moved out because its drivers are large, few runes need them, and their security updates had to wait for a release of crunes. What an extension is stands in [the plugin concept](kb:crunes/concepts/plugin.md).

## Two halves

`extension/host.js` runs with the user's full access: it opens connections, loads only the driver an address needs, and names the permission. `extension/sandbox.js` holds `transaction`, because that calls a function of the rune, and a function cannot leave the sandbox.

## What to keep in mind

* **Rows are made plain before they leave.** Drivers return some values as objects of their own, such as an interval of PostgreSQL, and crunes refuses those.
* **The permission never holds user or password**, since it stands in messages and configs.
* **Both clients have an `error` listener.** Without one, a server that hangs up while nothing runs would end crunes itself.
* **The drivers are pinned to exact versions.** `crunes plugin trust` shows `host.js` alone, so a new driver has to come as a new version of the plugin. The packages they need in turn are not pinned.
