import ResolverModule from '@forge/resolver';
import apiModule, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { buildGraph, traceForward } from './core/trace.js';
import { recallPlan } from './core/plan.js';
import { bakerySample } from './core/sample.js';

// CJS packages: the bundler may hand back the module object instead of its default export.
const Resolver = ResolverModule.default || ResolverModule;
const api = apiModule.default || apiModule;

const DATA_KEY = 'recall-ready:data';

async function loadData() { return (await kvs.get(DATA_KEY)) || { nodes: [], edges: [] }; }
async function trace(itemId) {
  const data = await loadData();
  if (!data.nodes.length) throw new Error('No supply chain data yet. Load the sample or import a CSV first.');
  return traceForward(buildGraph(data), String(itemId).trim().toUpperCase());
}

async function createTasks({ plan, projectKey, mock }) {
  const created = [];
  for (const t of plan.tasks) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ fields: {
        project: { key: projectKey },
        issuetype: { name: 'Task' },
        summary: (mock ? '[MOCK] ' : '') + t.summary,
        duedate: t.dueAt.slice(0, 10),
        labels: ['recall-ready', mock ? 'mock-recall' : 'recall', plan.source.id.toLowerCase()],
        description: { type: 'doc', version: 1, content: t.description.split('\n').map(line => ({
          type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) },
      } }),
    });
    if (!res.ok) throw new Error(`Jira refused to create a task (${res.status}): ${await res.text()}`);
    created.push({ ...(await res.json()), customerId: t.customerId });
  }
  return created;
}

const r = new Resolver();
r.define('getData', async () => loadData());
r.define('loadSample', async () => { const d = bakerySample(); await kvs.set(DATA_KEY, d); return d; });
r.define('trace', async ({ payload }) => trace(payload.itemId));
r.define('listProjects', async () => {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50`);
  const body = await res.json();
  return (body.values || []).map(p => ({ key: p.key, name: p.name }));
});
r.define('setProject', async ({ payload }) => { await kvs.set('recall-ready:project', payload.projectKey); return true; });
r.define('getProject', async () => (await kvs.get('recall-ready:project')) || null);
r.define('startRecall', async ({ payload }) => {
  const plan = recallPlan(await trace(payload.itemId), { hoursToNotify: payload.hours || 24 });
  const created = await createTasks({ plan, projectKey: payload.projectKey, mock: !!payload.mock });
  return { plan, created };
});
export const resolver = r.getDefinitions();

// Rovo / MCP actions. They return plain text-friendly JSON for the agent.
export async function traceLotAction(payload) {
  const t = await trace(payload.itemId);
  return {
    source: t.source.name,
    affectedBatches: t.batches.map(b => ({ id: b.id, name: b.name, shareFromSource: b.exposure })),
    affectedCustomers: t.customers.map(c => ({ id: c.id, name: c.name, exposedQty: c.exposedQty })),
    deliveries: t.shipments.map(s => ({ id: s.id, customerId: s.customerId, exposedQty: s.exposedQty })),
  };
}

export async function startRecallAction(payload) {
  const projectKey = payload.projectKey || (await kvs.get('recall-ready:project'));
  if (!projectKey) return { error: 'Open the Recall Ready page once and choose a Jira project for recall tasks.' };
  const plan = recallPlan(await trace(payload.itemId));
  const created = await createTasks({ plan, projectKey, mock: !!payload.mock });
  return { deadline: plan.deadline, tasks: created.map(c => c.key) };
}
