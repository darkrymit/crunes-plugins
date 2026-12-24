---
type: recipe
title: Knowledge that ships with a package
description: "Give a plugin or library pages of its own that crunes docs shows."
tags: [plugin, library, docs, distribute]
---
# Knowledge that ships with a package

The same format works for a plugin or a library: a folder `docs/` in the package, with an `index.md` that has `kb_version`. `crunes docs` shows it wherever the package is turned on. This page is one of those.

Two things differ from the knowledge base of a project:

- **What it is for.** It is for users of the package: recipes, traps, a specification. What the project itself decided stays in the project.
- **Where values come from.** crunes provides them, so a page can name the settings, commands and permissions the project really has. See [knowledge pages](kb:crunes/reference/knowledge-pages.md).

To check it while writing, name its folder as a root:

```json
{ "runes": { "crunes@kb:kb": { "vars": { "roots": ["docs/kb", "plugins/demo/docs"] } } } }
```

`kb read` shows pages with values of crunes as they are written, because only crunes knows those. Read them with `crunes docs read demo/recipes/start`.
