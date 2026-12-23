# Gotchas

Non-obvious traps in writing and configuring plugins, each with its evidence.

## Documents

* [A plain allow replaces the plugin's grants](/gotchas/allow-replaces.md) - A project that writes a plain allow for a plugin rune discards the manifest's list rather than adding to it, and a plain deny does the same, so adding one entry is written allow+ or deny+.
