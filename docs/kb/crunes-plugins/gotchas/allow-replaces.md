---
type: gotcha
title: A plain allow replaces the plugin's grants
description: A project that writes a plain allow for a plugin rune discards the manifest's list rather than adding to it, and a plain deny does the same, so adding one entry is written allow+ or deny+.
tags: [permissions, plugin, configuration]
---

# A plain allow replaces the plugin's grants

A plugin's manifest declares the permissions its runes need, and the user consents to them at install. The moment a project writes its own `allow` for that rune, **the manifest's list is gone** — replaced, not extended.

```json
{
  "runes": {
    "crunes-plugins@qdev:qdev": {
      "run": { "permissions": { "allow": ["shell.job.write"] } }
    }
  }
}
```

That config does not add one permission to `qdev`. It leaves `qdev` with *only* that one, and every command that worked before stops working.

To add an entry, write `allow+`:

```json
"permissions": { "allow+": ["shell.job.write"] }
```

`crunes config allow crunes-plugins@qdev:qdev 'shell.job.write'` writes that. `allow-` removes an entry the plugin ships. Both need crunes 0.15; before it, the whole list had to be restated.

## `deny` follows the same rule

A plain `deny` replaces the denies beneath it, so writing one to forbid one thing more lifts what the plugin or the global config had forbidden. Write `deny+`. A list a project does not mention at all is inherited, so `allow+` alone leaves every `deny` in force.

The rule for every layer is in the [permission concept](kb:crunes/concepts/permission.md).

## Why a plain list replaces

Union is the more forgiving default and it cannot express the thing that matters: **a project restricting a plugin.** With additive semantics alone, a project could only ever widen what a plugin asked for, and narrowing a plugin you half-trust would be impossible.

## How it presents

It does not present as a configuration error. The config is valid, the rune runs, and one operation fails with a permission message naming a scope that looks like it should have been covered. The natural reading is *the grant is wrong*; the actual cause is *the other grants are missing*. `crunes doctor` reports a plain list that hides a plugin's grants.
