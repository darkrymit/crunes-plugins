---
type: spec
title: Knowledge base layout
description: "The files, front matter, folders, links and indexes of a knowledge base, with the reason for each rule and what may differ in a project."
tags: [okf, standard, layout, categories, front matter]
---
# Knowledge base layout

The whole standard in one place, version 0.2. It stands on OKF v0.2, the Open Knowledge Format published at `github.com/GoogleCloudPlatform/open-knowledge-format`, and adds what `kb` needs. Each rule says where it comes from:

- **OKF**: from that format, restated here.
- **KB**: added by this layout.

MUST, SHOULD and MAY say how strictly a rule binds. A reader accepts a knowledge base that ignores every KB rule; the rules are for those who write one. Where this document is silent, OKF governs.

A project MAY differ. It then writes down only its differences, in a document of its own that links here, so that nobody has to compare two complete standards.

## Structure

**OKF.** A knowledge base, called a bundle, is a tree of Markdown files. Two names are reserved in every folder and are never documents: `index.md` and `log.md`. Every other `.md` file is a document.

**KB.** A bundle lives at `docs/kb/<bundle-id>/` or directly in `docs/kb/`, and in a package in `docs/`.

**KB.** Every folder with documents or folders in it SHOULD have an `index.md`. A folder is made with its first document, never ahead of use: an empty one promises something that is not there.

```text
docs/kb/<bundle-id>/
├── index.md              root: okf_version, kb, kb_version
├── specs/                a category
│   ├── index.md
│   └── wire-format.md    type: spec
└── auth/                 a topic, any name
    ├── index.md
    └── decisions/        a category below a topic
        ├── index.md
        └── sessions.md   type: decision
```

## Front matter

```yaml
---
type: <kind>                  # OKF: required
title: <a title for people>   # OKF: recommended
description: <one sentence>   # KB: required
tags: [<word>, <word>]        # OKF: optional
resource: <url or path>       # OKF: optional, what the document is about
kb_template: mustache         # KB: optional, see Values
---
```

**OKF.** `type` is free: a reader treats one it does not know as an ordinary document. A writer MAY add keys, and a reader keeps those it does not know.

**KB.** `type` SHOULD be the singular of the nearest category folder: a document in `auth/specs/` is a `spec`.

**KB.** `description` MUST be there, and be one sentence. It is all a reader sees before opening the document, so it says what the document answers and not that it exists.

**KB.** The keys of this layout start with `kb`, so that they cannot meet a key of OKF or of another tool.

**KB.** The body SHOULD begin with a heading equal to `title`, because some tools show the body alone. Its parts are `##` headings, which a reader can open one by one.

## Trust

**OKF.** All of these are optional. A document without them is valid and counts as unverified.

```yaml
status: stable                # draft, stable or deprecated; stable when absent
sources:
  - { id: <key>, resource: <url or path>, title: <label> }
generated: { by: <who> }      # who last changed the content
verified:                     # who checked it, and when
  - { by: <who>, at: 2026-10-19T14:00:00Z }
```

**OKF.** `<who>` is `human:<id>` for a person, `process:<id>` for an automatic job, and `<producer>/<version>` for a tool or an AI. A document checked by a person is human-reviewed, one checked only by others machine-confirmed. That is a signal, not a lock.

**KB.** These fields record what happened. Write them when a document is written or checked, and leave out what nobody recorded: a guessed check is worse than none.

**OKF.** A deprecated document stays where it is, and its text says what replaced it. Links to it still work, and the history stays readable.

## Categories

**KB.** Folders and types share these names. Each is told apart by the question it answers. Use those you need, at any depth; a project MAY add one when it writes down its question.

| Folder | Question | Not to be confused with |
|---|---|---|
| `guides/` | How do I get from nothing to a working thing? | A flow shows what the system does, a guide what a person does |
| `recipes/` | How do I do this one thing well? | A guide teaches from the start, a recipe helps someone in the middle of work |
| `vision/` | What is this meant to be, and why this shape? | A decision records one moment, a vision is kept current |
| `specs/` | What can others rely on? | A module describes the inside, a spec what it owes the outside |
| `modules/` | Which part does what, and where does it end? | A flow crosses modules over time |
| `flows/` | What happens from start to end? | A spec binds everyone, a flow describes one implementation |
| `patterns/` | Which rule does all code follow? | A decision says why, a pattern says what to do |
| `concepts/` | What are the things in this domain? | A glossary entry is a paragraph and a link |
| `decisions/` | Why this and not that? | Never rewritten; a new one replaces it |
| `gotchas/` | What will bite you? | A pattern is the habit that avoids it |
| `glossary/` | What does this word mean? | |

When two fit, ask in this order. Do several parties owe it? Then it is a spec, however it is written. Is it a sequence, or a border? A sequence is a flow, a border a module. Is it kept current, or left standing? Kept current is a vision, left standing a decision. A document that answers two of these differently is two documents.

## How big a document is

**KB.** A document of its own suits a thing with its own name and life, a rule for the whole system, a complete process, a contract, a decision between options, or a trap that was met. A detail of one thing, one step of a process or one option of a command is a `##` section there. A word that needs one paragraph goes to the glossary.

Before adding a document, look for the one that already covers it. Two documents about the same thing disagree sooner or later.

## Links

**OKF.** Links are ordinary Markdown links, from the root of the bundle (`/specs/x.md`) or relative (`../specs/x.md`). A reader tolerates a link to something not written yet.

**KB.** From the root SHOULD be preferred, because it survives moving the document that links.

**KB.** A link into another bundle is `kb:<bundle-id>/specs/x.md`, with the `kb` name from its root index. It names a document, never a path into another repository: a name can be searched for, a wrong path only looks right.

**KB.** A link asserts something, and the sentence around it says what.

## Indexes

**OKF.** An `index.md` lists what its folder holds, one line for each: a link, a dash and a short description. It has no front matter, except at the root.

**KB.** An index lists one level: its own documents and folders. It begins with a heading and one paragraph that says what the folder holds. A line for a document repeats its `description` word for word, and one for a folder repeats that folder's paragraph. The fact then lives in one place, and a check can find the line that was forgotten.

**KB.** The root index declares the bundle:

```markdown
---
okf_version: "0.2"
kb: core
kb_version: "0.2"
---
# <title>

<What this bundle is about.>

* [Specifications](/specs/) - <the paragraph of specs/index.md>
```

`kb_version` is what makes `kb` and `crunes docs` see it, and says which version of this layout it follows. `kb` is its name in references. A bundle marked with `okf_version` alone is not found.

## History

**OKF.** `log.md` is reserved for a dated history. **KB.** Leave it out where version control keeps the history.

## Values

**KB.** A document with `kb_template: mustache` is a Mustache template, filled in when it is read. For a project the values stand in `values.json` at the root of the bundle; for a package crunes provides them. A name without a value is an error the reader sees, never an empty place.

**KB.** A total that a tool can count SHOULD be such a value or not be there. Delete the number and read the sentence again: when it still makes its point, the number was not needed.

## Diagrams

**KB.** Draw them as fenced `mermaid` blocks, whose changes can be reviewed. Everything a diagram shows is also said in the text, for readers who cannot see it.

## Versions

**OKF.** A minor version adds, a major one may remove. A reader that does not know a version reads as well as it can.

**KB.** `kb_version` changes when a bundle in the old layout would be read wrongly by the new rules. In `0.1` the root index listed every document and category folders were one level deep. `0.2` is this document.
