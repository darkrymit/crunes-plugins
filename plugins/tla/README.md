# Crunes Plugin: tla

Run TLC model checking on TLA+ specifications and render the state space (or counterexamples) as Mermaid `stateDiagram-v2` charts, with optional `--view` mapping.

## Usage

```bash
crunes -p run tla doctor
crunes -p run tla install
crunes -p run tla check ./Spec.tla --config ./Spec.cfg --view ./view.js
```

The verdict covers every state, however many there are. A state graph above 10 MB (some thousand states) is not drawn; a violation then shows only the steps that led to it.

## Permissions

- **`fs.read`:** `**` and absolute paths (`.tla`/`.cfg`/`.dot`/view files anywhere), `~/.tla/**`, `~/.local/share/tla/**` (locate `tla2tools.jar`)
- **`fs.write`:** `~/.tla` (install `tla2tools.jar`)
- **`shell.run`:** `java` with TLC only, `tlc`, `curl` from the TLA+ releases on GitHub only, `which` / `where.exe` for those programs
