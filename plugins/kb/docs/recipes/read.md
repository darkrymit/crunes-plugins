---
type: recipe
title: Read a knowledge base
description: "Find the one document that answers a question, without reading the rest."
tags: [find, search, navigate, context]
---
# Read a knowledge base

## From the top

```bash
crunes run kb list
crunes run kb read core
crunes run kb read core/specs core/specs/orders
```

`list` shows the knowledge bases and their folders. Reading a folder gives its index, one line for each document. Go down one index at a time and open only what fits the question; several references go into one call.

## What comes with a document

After the documents you named come those they link to, one step away and in brief: title, description and headings. To get one of them whole, name it too.

The first line says how far to trust it: `unverified`, `machine-confirmed` or `human-reviewed`, and `deprecated` when something replaced it. `resource` names the source file it is about. When document and code disagree, the code is right and the document needs an update.

## From a search

Plain search tools work, because these are plain files. A path from them, with a line number behind it or not, is a reference too: `crunes run kb read docs/kb/core/specs/orders.md:12`.

## Only one knowledge base

`crunes run -s core kb list` prints one of them. `-s` stands before `kb`, because it belongs to crunes.
