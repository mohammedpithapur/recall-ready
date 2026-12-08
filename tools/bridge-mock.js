// Local preview only: stands in for @forge/bridge so the UI runs in a plain browser.
import { buildGraph, traceForward } from '../src/core/trace.js';
import { recallPlan } from '../src/core/plan.js';
import { bakerySample } from '../src/core/sample.js';
import { addLink, importCsv, toCsv, findMentions } from '../src/core/data.js';
import { findOpenRecall, progress } from '../src/core/recalls.js';
let data = { nodes: [], edges: [] }; let n = 0; let recalls = []; const status = {};
const h = {
  getData: () => data, loadSample: () => (data = bakerySample()), clearData: () => (data = { nodes: [], edges: [] }),
  addLink: p => (data = addLink(data, p)), importCsv: p => { const r = importCsv(p.replace ? { nodes: [], edges: [] } : data, p.text); data = r.data; return r; },
  exportCsv: () => toCsv(data),
  trace: p => traceForward(buildGraph(data), String(p.itemId).trim().toUpperCase()),
  listProjects: () => [{ key: 'QA', name: 'Quality' }], getProject: () => null, setProject: () => true,
  startRecall: p => {
    const t = h.trace(p); const open = findOpenRecall(recalls, t.source.id, p.mock);
    if (open && !p.force) return { duplicate: true, existing: open };
    const plan = recallPlan(t); const created = plan.tasks.map(() => ({ key: `QA-${++n}` }));
    created.forEach((c, i) => { status[c.key] = i === 0 ? 'done' : 'new'; });
    const record = { id: 'r' + n, sourceId: t.source.id, sourceName: t.source.name, mock: !!p.mock, startedAt: plan.startedAt, deadline: plan.deadline, issueKeys: created.map(c => c.key), unit: 'kg', totalExposedQty: 160, customers: created.map((c, i) => ({ key: c.key, name: plan.tasks[i].summary.replace(/^Recall .*?: notify /, ''), qty: plan.tasks[i].exposedQty })) };
    recalls.unshift(record); return { plan, created, record };
  },
  detectInIssue: () => ({ hasData: true, matches: findMentions(data, 'Supplier alert: Golden Mill reports possible metal fragments in flour lot LOT-88'), summary: 'Supplier alert' }),
  listRecalls: () => recalls.map(r => ({ ...r, progress: progress(r, status) })),
  closeRecall: p => { recalls = recalls.map(r => r.id === p.id ? { ...r, closedAt: new Date().toISOString() } : r); return true; },
};
export const invoke = async (name, payload) => h[name](payload || {});
export const router = { open: () => {} };
const panel = typeof location !== 'undefined' && location.search.includes('panel');
if (panel) data = bakerySample();
export const view = { getContext: async () => panel ? { extension: { type: 'jira:issuePanel', issue: { key: 'QA-42' }, project: { key: 'QA' } } } : { extension: { type: 'jira:globalPage' } } };
