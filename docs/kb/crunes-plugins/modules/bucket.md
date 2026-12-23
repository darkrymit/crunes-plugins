---
type: module
title: bucket
description: Global isolate registry for folders anywhere on disk (default root ~/.bucket), searchable by id, label, or README.
tags: [plugin, global, bucket]
resource: plugins/bucket/
---

# bucket

Indexes folders anywhere on disk in `~/.bucket/buckets.json` (with `~/.bucket` as the default root for `new`) and extracts README titles and summaries on read.

## Usage

Installed globally with `-g` (`crunes plugin install crunes-plugins@bucket -g`).

- `crunes -p run bucket new <id> [--in <dir>] [--git] [-l <label>]` — create and register a bucket
- `crunes -p run bucket register <dir> [--id <id>] [-l <label>]` — index an existing folder
- `crunes -p run bucket where <name>` / `find <words...>` / `list` — resolve or search buckets
- `crunes -p run bucket info <id>` / `rename <id> <newId>` / `deregister <id>` / `delete <id> --yes`

`delete` refuses while any git repository in the folder, nested ones included, has uncommitted changes, stashes, or commits on no remote, and when git cannot read it. Ignored files are not counted, and a folder without git is deleted on `--yes`.
- `crunes -p run bucket label <add|rm|list>` — manage bucket labels

## Permissions

Declares `fs.read`, `fs.write` and `fs.glob` everywhere, because a bucket can be any folder, and `shell.run` for the git commands it uses. Deleting a folder is checked as `fs.write`.
