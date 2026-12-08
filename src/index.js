import ResolverModule from '@forge/resolver';
import apiModule, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { buildGraph, traceForward } from './core/trace.js';
import { recallPlan } from './core/plan.js';
import { bakerySample } from './core/sample.js';
import { addLink, importCsv, toCsv } from './core/data.js';
import { findOpenRecall, progress } from './core/recalls.js';

// CJS packages: the bundler may hand back the module object instead of its default export.
const Resolver = ResolverModule.default || ResolverModule;
const api = apiModule.default || apiModule;

const DATA_KEY = 'recall-ready:data';
const PROJECT_KEY = 'recall-ready:project';
const RECALLS_KEY = 'recall-ready:recalls';

async function loadData() { return (await kvs.get(DATA_KEY)) || { nodes: [], edges: [] }; }
async function saveData(d) { await kvs.set(DATA_KEY, d); return d; }
async function loadRecalls() { return (await kvs.get(RECALLS_KEY)) || []; }

async function trace(itemId) {
  const data = await loadData();
  if (!data.nodes.length) throw new Error('No supply chain data yet. Load the sample or import a CSV first.');
  const id = String(itemId || '').trim().toUpperCase();
  if (!data.nodes.some(n => n.id === id)) {
    const hint = data.nodes.filter(n => n.kind === 'lot').slice(0, 5).map(n => n.id).join(', ');
    throw new Error(`No lot, supplier or batch with id "${id}". Try one of: ${hint}.`);
  }
  return traceForward(buildGraph(data), id);
}

async function jira(path, opts = {}) {
  const res = await api.asUser().requestJira(path, { headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, ...opts });
  const text = await res.text();
  if (!res.ok) throw new Error(`Jira returned ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function createTasks({ plan, projectKey, mock }) {
  const issueUpdates = plan.tasks.map(t => ({ fields: {
    project: { key: projectKey },
    issuetype: { name: 'Task' },
    summary: (mock ? '[MOCK] ' : '') + t.summary,
    duedate: t.dueAt.slice(0, 10),
    labels: ['recall-ready', mock ? 'mock-recall' : 'recall', plan.source.id.toLowerCase()],
    description: { type: 'doc', version: 1, content: t.description.split('\n').map(line => ({
      type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) },
  } }));
  const body = await jira(route`/rest/api/3/issue/bulk`, { method: 'POST', body: JSON.stringify({ issueUpdates }) });
  if (body.errors && body.errors.length) {
    const first = body.errors[0].elementErrors || {};
    throw new Error(`Jira could not create the tasks: ${JSON.stringify(first.errors || first.errorMessages || body.errors[0])}`);
  }
  return body.issues.map((i, n) => ({ key: i.key, customerId: plan.tasks[n].customerId }));
}

async function startRecall({ itemId, projectKey, mock, force }) {
  if (!projectKey) throw new Error('Choose a Jira project for the recall tasks first.');
  const t = await trace(itemId);
  if (!t.customers.length) throw new Error(`${t.source.name} did not reach any customer, so there is nothing to recall.`);
  const recalls = await loadRecalls();
  const open = findOpenRecall(recalls, t.source.id, mock);
  if (open && !force) {
    return { duplicate: true, existing: open };
  }
  const plan = recallPlan(t, { hoursToNotify: 24 });
  const created = await createTasks({ plan, projectKey, mock: !!mock });
  const record = { id: `${t.source.id}-${Date.now()}`, sourceId: t.source.id, sourceName: t.source.name, mock: !!mock,
    projectKey, startedAt: plan.startedAt, deadline: plan.deadline, issueKeys: created.map(c => c.key) };
  await kvs.set(RECALLS_KEY, [record, ...recalls].slice(0, 50));
  return { plan, created, record };
}

async function recallsWithProgress() {
  const recalls = await loadRecalls();
  const keys = [...new Set(recalls.flatMap(r => r.issueKeys))];
  const statuses = {};
  for (let i = 0; i < keys.length; i += 100) {
    const jql = `key in (${keys.slice(i, i + 100).join(',')})`;
    try {
      const body = await jira(route`/rest/api/3/search/jql`, { method: 'POST', body: JSON.stringify({ jql, fields: ['status'], maxResults: 100 }) });
      for (const is of body.issues || []) statuses[is.key] = is.fields.status.statusCategory.key;
    } catch (e) { /* deleted issues or no permission: counted as missing */ }
  }
  return recalls.map(r => ({ ...r, progress: progress(r, statuses) }));
}

const r = new Resolver();
r.define('getData', async () => loadData());
r.define('loadSample', async () => saveData(bakerySample()));
r.define('clearData', async () => saveData({ nodes: [], edges: [] }));
r.define('addLink', async ({ payload }) => saveData(addLink(await loadData(), payload)));
r.define('importCsv', async ({ payload }) => {
  const res = importCsv(payload.replace ? { nodes: [], edges: [] } : await loadData(), payload.text);
  await saveData(res.data);
  return res;
});
r.define('exportCsv', async () => toCsv(await loadData()));
r.define('trace', async ({ payload }) => trace(payload.itemId));
r.define('listProjects', async () => {
  const body = await jira(route`/rest/api/3/project/search?maxResults=100&orderBy=name`);
  return (body.values || []).map(p => ({ key: p.key, name: p.name }));
});
r.define('setProject', async ({ payload }) => { await kvs.set(PROJECT_KEY, payload.projectKey); return true; });
r.define('getProject', async () => (await kvs.get(PROJECT_KEY)) || null);
r.define('startRecall', async ({ payload }) => {
  await kvs.set(PROJECT_KEY, payload.projectKey);
  return startRecall(payload);
});
r.define('listRecalls', async () => recallsWithProgress());
r.define('closeRecall', async ({ payload }) => {
  const recalls = (await loadRecalls()).map(x => x.id === payload.id ? { ...x, closedAt: new Date().toISOString() } : x);
  await kvs.set(RECALLS_KEY, recalls); return true;
});
export const resolver = r.getDefinitions();

// Rovo / MCP actions. Return plain JSON the agent can read; never throw raw errors.
export async function traceLotAction(payload) {
  try {
    const t = await trace(payload.itemId);
    return {
      source: t.source.name,
      affectedBatches: t.batches.map(b => ({ id: b.id, name: b.name, shareFromSource: b.exposure })),
      affectedCustomers: t.customers.map(c => ({ id: c.id, name: c.name, exposedQty: c.exposedQty, unit: t.source.unit || '' })),
      deliveries: t.shipments.map(s => ({ id: s.id, customerId: s.customerId, exposedQty: s.exposedQty })),
    };
  } catch (e) { return { error: e.message }; }
}

export async function startRecallAction(payload) {
  try {
    const projectKey = payload.projectKey || (await kvs.get(PROJECT_KEY));
    if (!projectKey) return { error: 'Open the Recall Ready page in Jira once and choose a project for recall tasks.' };
    const res = await startRecall({ itemId: payload.itemId, projectKey, mock: payload.mock !== false });
    if (res.duplicate) return { alreadyStarted: true, tasks: res.existing.issueKeys, deadline: res.existing.deadline,
      message: 'This recall is already running. Close it on the Recall Ready page to start a new one.' };
    return { deadline: res.plan.deadline, mock: res.record.mock, tasks: res.created.map(c => c.key) };
  } catch (e) { return { error: e.message }; }
}
