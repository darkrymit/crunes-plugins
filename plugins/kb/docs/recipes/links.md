---
type: recipe
title: Link and check
description: "Link documents so that links last, and find broken ones and documents nobody links to."
tags: [broken, dead, orphan, audit, ci]
kb_template: mustache
---
# Link and check

## Write links that last

- In the same knowledge base, from its root: `[Orders](/specs/orders.md)`. It still works after the linking document has moved.
- To another one, by its name: `[Orders](kb:core/specs/orders.md)`. A path into another repository breaks where that repository is not there.
- To source code: name the file in `resource:` in the front matter.

{{#rune.kb.commands.broken}}
## Find broken links

```bash
crunes run kb broken --all
crunes run kb broken -r core/specs/orders
```

The first looks at everything, the second follows the links from one document. ✗ is a link to nothing. ! is one that cannot be decided here, such as a link to a knowledge base that is not in this project.

{{/rune.kb.commands.broken}}
{{#rune.kb.commands.dead}}
## Find documents nobody links to

```bash
crunes run kb dead --all
```

A reader comes by way of indexes and links, so a document without either is not found. Add its line to the index of its folder, or remove it.

{{/rune.kb.commands.dead}}
## After a move

Search for the old path, change the links and the line in the index together with the move, then check again.
