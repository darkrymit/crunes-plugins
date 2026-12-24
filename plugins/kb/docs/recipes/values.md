---
type: recipe
title: Pages with values
description: "Write a fact once in a JSON file and use it in many pages."
tags: [template, mustache, variables, json]
---
# Pages with values

A number or name that stands in several documents gets old in one of them first. Put it into `values.json` at the root of the knowledge base:

```json
{ "services": [{ "name": "web", "port": 80 }, { "name": "db", "port": 5432 }], "beta": false }
```

A document that has `kb_template: mustache` in its front matter is filled in from it when it is read:

```md
---
type: spec
title: Ports
description: Which service listens where.
kb_template: mustache
---
# Ports

{{#services}}
- {{name}}: {{port}}
{{/services}}
{{#beta}}
This is still a trial.
{{/beta}}
```

`{{name}}` is replaced by its value. `{{#name}}` repeats a part for each entry of a list, or leaves it out when the value is empty or false, and `{{^name}}` is the opposite.

## When a value is missing

The document is shown as it is written, with the reason above it. Nothing is ever left out silently.

## When not to

On GitHub and in editors these pages show their braces. Keep decisions, concepts and everything else that lasts as plain text, and use this for facts that change. Commit `values.json`, and do not write secrets into it.
