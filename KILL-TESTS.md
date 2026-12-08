# Kill tests (7 Dec 2026)

Site: mohammedpithapur786.atlassian.net. App: Recall Ready, development environment, version 2.1.0.
Forge CLI 16.1.0 on Node v26.13.0 (CLI warns it supports 22.x/24.x only; deploy and install worked anyway).

## Setup results
- `forge lint`: needed `app.rovo` (tag, description, keywords) under `app:` because the manifest has `rovo:mcp`. Fixed. Now 0 issues.
- Placeholder app id replaced by `forge register` (Developer Space "recall" had to be created first).
- `npm run build:ui` used `mkdir -p`/`cp`, which fail on Windows. Replaced by `tools/build-ui.mjs`.
- Deploy 2.0.0 installed fine but every resolver call failed: `TypeError: out_namespaceObject is not a constructor`.
  Cause: `@forge/resolver` is CommonJS with `exports.default`; with `"type": "module"` the bundler returns the module object as the default import.
  Fix: unwrap `.default` in `src/index.js` for `@forge/resolver` and `@forge/api`. Deployed as 2.1.0.

## A. UI trace and mock recall: PASS
- "Load sample" works; graph renders; tracing LOT-88 shows "4 customers received Flour lot 88 through 2 batches and 4 deliveries".
  Customers and exposed quantities: Corner Cafe 24 kg, FreshMart Store 12 36 kg, City Hospital Canteen 41.7 kg, Green School Kitchen 58.3 kg.
- The site first had **0 Jira projects** (`/rest/api/3/project/search` returned `total: 0`), so the project dropdown was empty.
  With the user's OK, created the project KAN ("My Kanban Space", Kanban template, via Jira's first-space wizard).
- Mock recall into KAN: "Recall started. 4 tasks due 12/8/2026, KAN-1 to KAN-4". Checked through the Jira REST API:
  4 Task issues, summaries "[MOCK] Recall Flour lot 88: notify <customer>", due 2026-12-08, labels lot-88, mock-recall, recall-ready.
- Product gaps found:
  1. Judges install on a nearly empty site (no projects). The app needs a clear empty state and should offer to create a project itself.
  2. The project dropdown first shows blank until a key is pressed, even though "My Kanban Space (KAN)" is listed. Should preselect the first project.
  3. Starting a recall twice would create duplicate tasks (not tested yet; consider a guard).

## B. Rovo agent: BLOCKED (Rovo not visible on this site)
- `/rovo/chat` on the site is a 404. The Jira app switcher lists Home, Jira, Confluence, Jira Service Management, Assets,
  Customer Service Management, Teams, Insights, Administration. No Rovo or Chat entry.
- Atlassian Home sidebar: For you, Your work, Discover, Notifications, Usage, then the product list. No Chat or Rovo item.
  Home "Your apps" shows Jira, Confluence, Analytics, Assets only.
- The user also could not find Rovo. So Rovo seems not enabled on mohammedpithapur786.atlassian.net. Not yet checked: the admin console
  (admin.atlassian.com, Rovo settings / plan). Judges' sites may be the same, which affects the "Best Agents" and MCP bonus plans.
- Testing instructions must keep the line "Requires a Jira Cloud site with Rovo enabled".

## C. Teamwork Graph over Jira work items: PARTIAL (data created; query not run)
- Created the sample supply chain as real Jira work items in KAN via the Jira REST API from the browser session:
  25 Tasks (KAN-5 to KAN-29, bulk create took 9 s), labels `recall-ready-sample` + `rr-<kind>`, summary "<id> <name>".
  27 issue links of type "Relates" (upstream = inward issue, downstream = outward issue), all 201, took 5 s.
  Last link created at 2026-12-07T16:56:44Z (start of the indexing clock).
  Link quantities are not stored on Jira links; quantities will need another home (KVS or issue fields).
- Teamwork Graph facts from Atlassian docs (read 7 Dec 2026):
  - Status is **Preview** (not EAP). Docs say Preview features are available to all users. Whether judges' sites can install it, and Marketplace listing, are not stated.
  - Persisted queries only: raw Cypher is for registering, not for runtime. Register at teamwork-graph.atlassian.com/query-builder
    (must be a contributor on the app), keep the returned `queryKey`, allow about a minute to propagate, then call
    `api.asUser().requestTeamworkGraph(query, { queryKey, queryParams })` with a `customQuery(queryKey, queryParams, first)` GraphQL query.
  - Needs manifest scope `read:graph:issue:jira`, and an **organization admin** must grant it at install.
  - Missing scopes silently return empty results (no error). Community reports of intermittent 403 "User is not permitted to query this organization".
- Still to do: add the scope (needs `forge install --upgrade`), register the query in the Query Builder (a web step the user does), run it, and record the delay until the 25 work items and 27 links appear, plus any 403s or null nodes.

## D. rovo:mcp exposure: NOT RUN
Needs admin settings. Note: the Forge docs list `rovo:mcp` as Preview, so check that judges can install it.
