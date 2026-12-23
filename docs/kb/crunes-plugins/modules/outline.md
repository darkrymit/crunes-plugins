---
type: module
title: outline
description: Global structural code outliner that collapses function/method bodies for brace languages and Python, with piped stdin support.
tags: [plugin, global, outline]
resource: plugins/outline/
---

# outline

Collapses function and method bodies (`{ /* ... */ }` for brace languages, `...` for Python) while preserving signatures, types, classes, and annotations. Strips comments and imports by default.

## Usage

Installed globally with `-g` (`crunes plugin install crunes-plugins@outline -g`), so it runs in any directory.

- `crunes -p run outline show <files...>` — outline one or more source files
- `crunes -p run outline show <folder>` — outline every supported code file under it, headed by path, without `node_modules` and `.git`; no size limit, so aim it at one module
- `cat file.js | crunes -p run outline show -` — outline piped `stdin` via `@utils` `stdin`
- `-c, --comments` — preserve comments and docstrings
- `-i, --imports` — preserve import statements

## Permissions

Declares `fs.read` everywhere, since a global tool is run from one folder on files in another, and `fs.glob` everywhere for one pattern that names the supported file types (folder targets). The rune has to ask for the very string the manifest grants, so a new file type goes into `EXT_MAP`, the rune and the manifest; a test compares the three. A project that restates `allow` must include that grant, or folders are refused. Piped `stdin` uses `@utils` `stdin` with no extra grant.
