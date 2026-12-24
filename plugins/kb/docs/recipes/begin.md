---
type: recipe
title: Begin a knowledge base
description: "From an empty folder to a first document that kb finds."
tags: [create, new, start, bundle, setup, roots]
kb_template: mustache
---
# Begin a knowledge base

`kb` looks in these folders of this project: {{#rune.kb.vars.roots}}`{{.}}` {{/rune.kb.vars.roots}}

## 1. Make it known

A knowledge base is a folder whose `index.md` says so. `kb` is its name, which every reference starts with.

`docs/kb/core/index.md`:

```md
---
okf_version: "0.2"
kb_version: "0.2"
kb: core
---
# Core knowledge

What this project is and how it works.

* [Specifications](/specs/) - What others rely on.
```

## 2. Write a document

One document answers one question. Its description is one sentence, because it is what a reader sees before deciding to open it.

`docs/kb/core/specs/orders.md`:

```md
---
type: spec
title: Orders
description: What an order holds and which states it goes through.
---
# Orders

An order is open, paid or cancelled.
```

`docs/kb/core/specs/index.md`:

```md
# Specifications

What others rely on.

* [Orders](/specs/orders.md) - What an order holds and which states it goes through.
```

## 3. Look at it

```bash
crunes run kb list
crunes run kb read core/specs/orders
```

## Somewhere else than here

The folders are a setting of the project, and the permissions of the rune follow it:

```bash
crunes config set 'runes.crunes@kb:kb.vars.roots' '["docs/kb", "engine/docs/kb"]'
```

Which folder a document belongs in, and what the other fields mean, is in the [specification](/specs/knowledge-base.md).
