# Crunes Plugin: outline

Structural code outline: collapse function and method bodies while preserving signatures, types, classes, and annotations. Strips comments and imports by default.

## Usage

```bash
crunes -p run outline show src/index.js
crunes -p run outline show src/index.js --comments --imports
crunes -p run outline show src/auth
cat src/index.js | crunes -p run outline show -
```

A folder prints every supported code file under it, each headed by its path, without `node_modules` and `.git`. There is no size limit, so point it at one module rather than a whole repository.

## Permissions

- **`fs.read`:** `.`, `**` (read target files and directory stats)
- **`fs.glob`:** `**/*` for the supported code file types only (list the code files of a folder target)
