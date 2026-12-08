import ResolverModule from '@forge/resolver';
import apiModule, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { buildGraph, traceForward } from './core/trace.js';
import { recallPlan } from './core/plan.js';
import { bakerySample } from './core/sample.js';
import { addLink, importCsv, toCsv, findMentions } from './core/data.js';
import { findOpenRecall, progress } from './core/recalls.js';

// CJS packages: the bundler may hand back the module object instead of its default export.
const Resolver = ResolverModule.default || ResolverModule;
const api = apiModule.default || apiModule;

const DATA_KEY = 'recall-ready:data';
const PROJECT_KEY = 'recall-ready:project';
const RECALLS_KEY = 'recall-ready:recalls';

async function loadData() { return (await kvs.get(DATA_KEY)) || { nodes: [], edges: [] }; }
const MAX_DATA_BYTES = 200 * 1024; // Forge KVS values are size-limited; stay well under it.
async function saveData(d) {
  if (JSON.stringify(d).length > MAX_DATA_BYTES) {
    throw new Error('That is more data than this version can store (about 1,500 movements). Import a smaller CSV, for example one site or one month.');
  }
  await kvs.set(DATA_KEY, d); return d;
}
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

// Pick an issue type the project actually has: "Task" if present, else the first standard type.
async function pickIssueType(projectKey) {
  try {
    const body = await jira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
    const types = (body.issueTypes || body.values || []).filter(t => !t.subtask);
    const task = types.find(t => /^task$/i.test(t.name)) || types[0];
    return task ? { id: task.id } : { name: 'Task' };
  } catch (e) { return { name: 'Task' }; }
}

function adf(text) {
  return { type: 'doc', version: 1, content: text.split('\n').map(line => ({
    type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) };
}

async function bulkCreate(issueUpdates) {
  const body = await jira(route`/rest/api/3/issue/bulk`, { method: 'POST', body: JSON.stringify({ issueUpdates }) });
  return { issues: body.issues || [], errors: body.errors || [] };
}

async function createTasks({ plan, projectKey, mock }) {
  const issuetype = await pickIssueType(projectKey);
  const fieldsFor = (t, { withDue, withLabels }) => ({
    project: { key: projectKey }, issuetype,
    summary: ((mock ? '[MOCK] ' : '') + t.summary).slice(0, 250),
    ...(withDue ? { duedate: t.dueAt.slice(0, 10) } : {}),
    ...(withLabels ? { labels: ['recall-ready', mock ? 'mock-recall' : 'recall', plan.source.id.toLowerCase().replace(/[^a-z0-9_-]/g, '-')] } : {}),
    description: adf(`Due: ${new Date(t.dueAt).toUTCString()}\n\n${t.description}`),
  });
  const created = [];
  for (let i = 0; i < plan.tasks.length; i += 50) { // Jira bulk create takes at most 50 issues
    const chunk = plan.tasks.slice(i, i + 50);
    let res = await bulkCreate(chunk.map(t => ({ fields: fieldsFor(t, { withDue: true, withLabels: true }) })));
    if (!res.issues.length && res.errors.length) {
      // Some projects hide the due date or labels field on the create screen. Retry without them.
      res = await bulkCreate(chunk.map(t => ({ fields: fieldsFor(t, { withDue: false, withLabels: false }) })));
    }
    if (res.errors.length && !res.issues.length) {
      const first = res.errors[0].elementErrors || {};
      throw new Error(`Jira could not create the tasks in ${projectKey}: ${JSON.stringify(first.errors || first.errorMessages || res.errors[0])}`);
    }
    res.issues.forEach((is, n) => created.push({ key: is.key, customerId: chunk[n].customerId }));
  }
  return created;
}

// Ties a recall to the ticket that triggered it: links every task and leaves a comment, so the
// whole response is traceable from the supplier alert in Jira.
async function linkToAlert(alertKey, plan, created, mock) {
  for (const c of created) {
    try {
      await jira(route`/rest/api/3/issueLink`, { method: 'POST', body: JSON.stringify({
        type: { name: 'Relates' }, inwardIssue: { key: alertKey }, outwardIssue: { key: c.key } }) });
    } catch (e) { /* link type missing: the comment below still records the tasks */ }
  }
  const names = plan.tasks.map((t, i) => `- ${created[i] ? created[i].key : '?'}: ${t.summary.replace(/^Recall .*?: notify /, '')} (${Math.round(t.exposedQty * 10) / 10} ${t.unit})`).join('\n');
  await jira(route`/rest/api/3/issue/${alertKey}/comment`, { method: 'POST', body: JSON.stringify({ body: adf(
    `Recall Ready started a ${mock ? 'mock recall' : 'recall'} for ${plan.source.name}.\n${created.length} customers to notify by ${new Date(plan.deadline).toUTCString()}:\n${names}`) }) });
}

// Finds supply-chain ids or names mentioned in a Jira issue (summary + description text).
async function detectInIssue(issueKey) {
  const data = await loadData();
  if (!data.nodes.length) return { matches: [], hasData: false };
  const is = await jira(route`/rest/api/3/issue/${issueKey}?fields=summary,description`);
  const flat = n => !n ? '' : typeof n === 'string' ? n : n.text ? n.text : (n.content || []).map(flat).join(' ');
  const text = `${is.fields.summary || ''} ${flat(is.fields.description)}`.toUpperCase();
  const matches = findMentions(data, text);
  return { matches, hasData: true, summary: is.fields.summary };
}

async function startRecall({ itemId, projectKey, mock, force, alertKey }) {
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
  if (alertKey) { try { await linkToAlert(alertKey, plan, created, !!mock); } catch (e) { /* tasks exist; linking is best effort */ } }
  const record = { id: `${t.source.id}-${Date.now()}`, sourceId: t.source.id, sourceName: t.source.name, mock: !!mock,
    projectKey, alertKey: alertKey || null, startedAt: plan.startedAt, deadline: plan.deadline, issueKeys: created.map(c => c.key) };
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
r.define('detectInIssue', async ({ payload, context }) => detectInIssue(payload.issueKey || (context.extension.issue && context.extension.issue.key)));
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

export async function loadSampleAction() {
  try {
    const existing = await loadData();
    if (existing.nodes.length) return { message: 'Supply chain data already exists, so nothing was changed.', items: existing.nodes.length };
    const d = await saveData(bakerySample());
    return { message: 'Loaded the sample: a flour recall at a bakery chain. Try tracing LOT-88.', lots: d.nodes.filter(n => n.kind === 'lot').map(n => n.id) };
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
