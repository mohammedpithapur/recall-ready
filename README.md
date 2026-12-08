# Recall Ready

**"A supplier says lot 88 is contaminated. Who got it?"**

Recall Ready is a Forge app for Jira. It traces a bad lot, supplier or batch through mixed batches and split deliveries to every customer it reached, with the exact quantity each one received, and starts the recall (or a practice **mock recall**) as Jira tasks with a deadline and a draft notice. A Rovo agent and an MCP tool answer the same question in chat.

Built for Codegeist 2026 (Apps for Specialized Industries): quality and food-safety teams at food producers, bakeries, pharma and manufacturing companies.

![Trace of lot 88](docs/screenshots/3-traced.png)

## What it does
- **Trace** any lot, supplier or batch forward. Lots are mixed into batches and batches are split over deliveries (many-to-many), so exposure is carried by quantity: if a 150 kg batch contains 60 kg of lot 88, each delivery from it is 40% lot 88.
- **Start a recall or mock recall**: one Jira task per affected customer, due within 24 hours, with a notice draft. Starting the same recall twice is blocked unless you confirm.
- **Track progress**: each recall shows customers done vs open (from the tasks' Jira status), hours left, overdue, and a copyable **recall report** for auditors.
- **Start from the ticket**: on any Jira ticket that mentions a lot, supplier or batch (for example a supplier alert), the **Recall Ready panel** traces it and starts the recall there. The tasks are linked to the ticket and a summary comment is added, so the whole response is traceable in Jira.
- **Your own data**: load the sample, import a CSV export from your ERP, or add a movement by hand. Export as CSV. Remove all data in one click.
- **Rovo agent** "Recall Ready": "Who received flour lot 88?", "Start a mock recall for lot 88" (it asks before creating tasks).
- **MCP**: the `trace-lot` tool is exposed through Atlassian's MCP server (`rovo:mcp`) for AI assistants your admin allows.

The trace and checks are deterministic code, unit-tested. The app makes no LLM calls of its own.

## Try it (judges)
Requires a **Jira Cloud site with Rovo enabled** (for the agent and MCP parts) and at least one Jira project.
1. Install with the installation link and accept the permissions.
2. Jira → **Apps → Recall Ready** → **Load sample: flour recall at a bakery chain**.
3. **Trace** `LOT-88`: 4 customers (Corner Cafe, FreshMart Store 12, City Hospital Canteen, Green School Kitchen).
4. Pick a project, keep **Mock recall** ticked, **Start recall**: 4 tasks labelled `mock-recall`.
5. Open **Supply chain data**, add a delivery from `B-101` to a new customer and trace again: the new customer appears. Or import [samples/bakery-flour-recall.csv](samples/bakery-flour-recall.csv).
6. Create a ticket "Supplier alert: flour lot LOT-88 may be contaminated", open it, **Apps → Recall Ready**: the panel finds Flour lot 88. Start a mock recall there: the tasks are linked to the ticket and a comment lists them.
7. Rovo chat → agent **Recall Ready** → "Who received flour lot 88?", then "Start a mock recall for lot 88". (If the app has no data yet, the agent offers to load the sample.)
8. MCP (optional): an org admin must allow the app's MCP tools under Atlassian Administration → Connected apps; then the `trace-lot` tool is available to MCP clients at `https://mcp.atlassian.com/forge/<appId>`.
9. Clean up: **Remove all data**, and delete the `mock-recall` tasks.

## CSV format
One row per movement, top to bottom of the chain (supplier → lot → batch → shipment → customer):
```
from_id,from_type,from_name,to_id,to_type,to_name,quantity,unit
SUP-1,supplier,Golden Mill Flour Co.,LOT-88,lot,Flour lot 88,500,kg
LOT-88,lot,Flour lot 88,B-101,batch,Sourdough batch 101,60,kg
```
Bad rows are skipped and reported with their line number.

## How it is built
| Part | Where |
|---|---|
| Trace engine, recall plan, CSV import, recall guard (pure, unit-tested) | `src/core/` |
| Forge resolver, Rovo/MCP action handlers, Jira REST calls | `src/index.js` |
| Custom UI (vanilla JS + SVG, bundled with esbuild) | `static/app/src/` |
| Forge modules: `jira:globalPage`, `rovo:agent`, `action`, `rovo:mcp`, `function` | `manifest.yml` |

Data is stored in Forge storage (KVS) on Atlassian; recall tasks are normal Jira work items. No data leaves Atlassian. Scopes: `read:jira-work`, `write:jira-work`, `storage:app`.

## Develop and deploy
Needs Node.js 22 or 24 and the Forge CLI (`npm install -g @forge/cli@latest`, then `forge login`).
```
npm install
npm test            # 12 unit tests
npm run deploy      # tests, builds the UI, forge deploy
forge install       # first time only; add --upgrade after permission changes
npm run shots       # optional: local preview screenshots with a mocked bridge (needs Chrome; set CHROME=path)
```
For a site with Rovo, use a Forge demo site: `forge site provision`, then `npm run deploy` and `forge install --demo-site`.

**Before submitting:** judges' installation links install the **production** environment. Run `npm test && npm run build:ui && forge deploy -e production`, turn on sharing in the Developer Console (Distribution → Start sharing), and test the link on a second, empty site.

## AI-assisted development
Built with Claude (Anthropic) as a coding assistant. All sample data is synthetic; company names are made up.
