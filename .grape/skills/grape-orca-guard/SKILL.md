---
name: grape-orca-guard
description: Mandatory guardrails for developing, modifying, and verifying the grape-orca Orca v2 plugin.
---

# grape-orca Development Guardrails

1. **Zero `node_modules` and zero symlinks**: Never create `node_modules/` or any symlink inside `grape-orca/`. `orca plugin validate` rejects symlinks in plugin content.
2. **Strict `JsonValue` IPC**: Both `orca.plugin.request` inputs (`src/panel.ts` `rpc()`) and `orca.panels.handle` return values (`src/worker.ts` `handlePanel()`) must never contain `undefined` object properties or non-JSON values.
3. **Mandatory verification after edits**:
   ```bash
   orca plugin validate . --json
   orca plugin check . --json
   orca plugin test . --json
   ```
4. **UI tokens**: Use `--orca-*` theme CSS variables and keep light/dark mode contrast `>= 4.5:1`.
