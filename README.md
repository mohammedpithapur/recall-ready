# Recall Ready (Codegeist 2026, work in progress)

"A supplier says lot 88 is contaminated. Who got it?" Recall Ready traces a bad lot, supplier or batch through mixed batches and split deliveries to every customer it reached, with quantities, and starts the recall (or a practice mock recall) as Jira tasks with a deadline and a draft notice.

Status (7 Dec 2026): trace engine, sample data, recall plan, Custom UI, Rovo agent/actions and `rovo:mcp` declared in the manifest. **Not yet deployed**: needs `forge login` on Mohammed's machine.

- `src/core/` pure logic (trace, plan, sample), unit-tested: `npm test`
- `src/index.js` Forge resolver + Rovo/MCP action handlers
- `static/app/src/` Custom UI; `npm run build:ui` bundles it to `static/app/dist/`
- `tools/preview_shots.mjs` local preview with a mocked bridge, screenshots

Deploy (on a machine logged in to Forge): `npm install && npm run build:ui && forge register && forge deploy && forge install`.

AI-assisted development: built with Claude (Anthropic) as a coding assistant.
