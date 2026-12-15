---
"@fluentic/style": patch
---

Match custom style factories by resolved file with `importSources.file` and optional `root`. File matches take precedence over `source`, which still supports strings, globs and regular expressions. Custom checks now receive the importer path and a lazily resolved file path.
