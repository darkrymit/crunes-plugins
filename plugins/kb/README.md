# kb

Query knowledge bundles: `list` shows what bundles exist and how they are laid out, `read` returns document text, `broken` audits link health, and `dead` discovers unreferenced (orphaned) files. Bundles are discovered from document frontmatter rather than from configuration, so adding a bundle to a project is a matter of writing an `index.md`, not editing config.

## Install

```bash
crunes -p marketplace add darkrymit/crunes-marketplace
crunes -p plugin install crunes@kb
crunes -p run kb list
```

It brings its own knowledge: `crunes docs list kb` shows recipes and the layout specification.

Out of the box the plugin looks in `docs/kb`. Any other layout needs configuration — see [Configuring roots](#configuring-roots).

## Bundle contract

A bundle root is an `index.md` whose frontmatter carries **`kb_version`**. Its **`kb`** field supplies the bundle id that every ref is built from.

```markdown
---
okf_version: "0.2"
kb_version: "0.2"
kb: core
---
# Core knowledge

The prose before the first ## heading becomes the bundle's summary.
```

kb extends OKF v0.2 (`github.com/GoogleCloudPlatform/open-knowledge-format`). `kb_version` and `kb` are kb's own fields; `okf_version`, `type`, `title`, `description`, `tags`, `resource`, `status` and `verified` are OKF's. The OKF fields are read where present and used to enrich output — `resource` names the source file a document is about, `status` and the trust tier derived from `verified` say how far to rely on it — but **none of them is required**. A document whose frontmatter is missing or does not parse stays listable and readable; it is simply reported as `(untyped)`.

Only `kb_version` gates discovery. A bundle marked with `okf_version` alone is not a kb bundle and will not be found.

## Commands

### `kb list [--brief]`

One section per bundle: its id, its directory, its title and summary, and a tree of every directory carrying an `index.md`. The indented entries in that tree are exactly the refs `read` accepts, and the trailing number is how many documents sit directly in that directory.

`--brief` drops the titles and summaries, keeping ids, paths, counts, and the tree.

Section names are bundle ids, so a single knowledge base is selected with a section filter rather than a flag:

```bash
crunes -p run -s core kb list
```

The filter is a flag of `crunes run`, so it stands before `kb`. An id that no bundle has is an error.

### `kb read <refs...>`

Prints each named document in full, then every document those documents link to, one hop deep, in brief. A brief is the title, description, and `##` headings — enough to decide whether a full read is worth it. To get a linked document in full, pass it as a ref of its own.

Accepted ref forms (with or without `.md` extension):

| Form | Meaning |
|---|---|
| `core/specs/alpha` (or `.md`) | Bundle id and path — what `list` prints, and the canonical form |
| `kb:core/specs/alpha` (or `.md`) | The same, in the form documents use to link to each other |
| `core` | A bundle root, or any directory carrying an `index.md` |
| `/specs/alpha` (or `.md`) | Bundle-absolute; resolves inside the linking document's own bundle |
| `docs/kb/specs/alpha` (or `.md`) | A plain filesystem path, as pasted from a search tool |

If both a document file and a directory index match (such as `modules/lead.md` and `modules/lead/index.md`), the document file is resolved first.

A bundle-absolute ref that matches more than one bundle is reported with the full refs to choose from, ready to paste back:

```
/specs/shared.md — in 2 bundles. Use one of: core/specs/shared.md  extra/specs/shared.md
```

A document with `kb_template: mustache` in its frontmatter is filled in from `values.json` at the root of its bundle. When a value is missing it is shown as written, with the reason above it. See `crunes docs read kb/recipes/values`.

### `kb broken [refs...] [options]`

Audits document links for broken or unresolvable references.

```bash
crunes -p run kb broken --all
crunes -p run kb broken core
crunes -p run kb broken core/specs/lead
crunes -p run kb broken -r core/specs/lead
```

- **`[refs...]`**: Specific document, directory, or bundle references to check from. When omitted, `--all` must be supplied to check all documents across bundles.
- **`--all`**: Check all documents across all bundles.
- **`-r, --recursive`**: Recursively crawls outbound document links until all reachable documents are verified (cycle-safe).
- **`-d, --depth <n>`**: Maximum link hop depth from seed references (default: 1 when refs are given, 0 when verifying with `--all`).
- **`-l, --limit <n>`**: Maximum number of documents visited during crawl (default: 500). When it stops the check early, the output says so.
- **`--brief`**: Output only summary and broken links.

### `kb dead [refs...] [--all]`

Finds unreferenced (orphaned) documents or directories that have no incoming links.

```bash
crunes -p run kb dead --all
crunes -p run kb dead core
crunes -p run kb dead core/specs
```

- **`[refs...]`**: Specific bundle or directory to check within. When omitted, `--all` must be supplied to check all bundles.
- **`--all`**: Audit all bundles.
- **Reporting**: Unreferenced files and directories are reported as warnings (`!`), reserving `✗` for broken links in `kb broken`.

## Configuring roots

The plugin looks in `docs/kb`. Any other layout is configured through the fully-qualified override key, where `roots` replaces that default:

```json
{
  "runes": {
    "crunes@kb:kb": {
      "vars": { "roots": ["docs/kb", "engine/docs/kb"] }
    }
  }
}
```

Write `roots+` instead to keep `docs/kb` and add to it.

**No permissions are needed.** The plugin's own grants are `fs.glob:${vars:roots}/**/*.md` and `fs.read:${vars:roots}/**`, which crunes fills in once for each root. They need crunes 0.15 or later.

**A root of `"."` is the exception.** The plugin searches it as `**/*.md`, so it also needs `"allow+": ["fs.glob:**/*.md"]` in the entry's `run.permissions`.

**A project that declares its own `allow` still replaces the plugin's grants**, and then has to list a pair for every root. Remove that list, or write it as `allow+`.

A root whose grants are missing does not fail the command. It is reported in `list` output as a named problem, so an incomplete allow list looks like this rather than like silence:

```
! could not search:
  engine/docs/kb/**/*.md — 'fs.glob:engine/docs/kb/**/*.md' is not permitted.
```
