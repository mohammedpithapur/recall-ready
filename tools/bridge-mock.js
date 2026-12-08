// Local preview only: stands in for @forge/bridge so the UI runs in a plain browser.
import { buildGraph, traceForward } from '../src/core/trace.js';
import { recallPlan } from '../src/core/plan.js';
import { bakerySample } from '../src/core/sample.js';
let data = { nodes: [], edges: [] }; let n = 0;
const h = {
  getData: () => data, loadSample: () => (data = bakerySample()),
  trace: p => traceForward(buildGraph(data), String(p.itemId).trim().toUpperCase()),
  listProjects: () => [{ key: 'QA', name: 'Quality' }], getProject: () => 'QA', setProject: () => true,
  startRecall: p => { const plan = recallPlan(h.trace(p)); return { plan, created: plan.tasks.map(() => ({ key: `QA-${++n}` })) }; },
};
export const invoke = async (name, payload) => h[name](payload || {});
export const router = { open: () => {} };
