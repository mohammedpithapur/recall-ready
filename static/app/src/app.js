import { invoke, router, view } from '@forge/bridge';

const KINDS = ['supplier', 'lot', 'batch', 'shipment', 'customer'];
const LABELS = { supplier: 'Suppliers', lot: 'Lots', batch: 'Batches', shipment: 'Deliveries', customer: 'Customers' };
const $ = id => document.getElementById(id);
const qty = x => (Math.round(x * 10) / 10).toLocaleString();
let data = null, current = null, pendingForce = false, clearArmed = false;
let issueKey = null, issueProject = null, hasProjects = true; // set when shown as a panel on a Jira ticket

function showError(e) { $('error').textContent = e ? (e.message || String(e)).replace(/^Error: /, '') : ''; }
async function busy(btn, fn) { showError(); btn.disabled = true; try { await fn(); } catch (e) { showError(e); } finally { btn.disabled = btn.id === 'start' ? !hasProjects : false; } }

async function init() {
  try {
    try {
      const ctx = await view.getContext();
      if (ctx && ctx.extension && ctx.extension.type === 'jira:issuePanel' && ctx.extension.issue) {
        issueKey = ctx.extension.issue.key; issueProject = ctx.extension.project && ctx.extension.project.key;
        document.body.classList.add('panel');
      }
    } catch (e) { /* not inside Jira (local preview) */ }
    data = await invoke('getData');
    $('loading').hidden = true;
    render();
    await Promise.all([loadProjects(), issueKey ? Promise.resolve() : loadRecalls()]);
    if (issueKey && data.nodes.length) await detect();
  } catch (e) { $('loading').hidden = true; showError(e); }
}

async function loadProjects() {
  const [projects, chosen] = await Promise.all([invoke('listProjects'), invoke('getProject')]);
  $('project').innerHTML = projects.map(p => `<option value="${esc(p.key)}">${esc(p.name)} (${esc(p.key)})</option>`).join('');
  const prefer = issueProject && projects.some(p => p.key === issueProject) ? issueProject : chosen;
  $('project').value = projects.some(p => p.key === prefer) ? prefer : (projects[0] ? projects[0].key : '');
  $('noProjects').hidden = projects.length > 0;
  hasProjects = projects.length > 0; $('start').disabled = !hasProjects;
}

function render() {
  const has = data && data.nodes.length;
  $('empty').hidden = !!has; $('main').hidden = !has;
  if (!has) return;
  $('items').innerHTML = data.nodes.filter(n => ['supplier', 'lot', 'batch'].includes(n.kind))
    .map(n => `<option value="${esc(n.id)}">${esc(n.name)}</option>`).join('');
  current = null; $('summary').textContent = ''; $('recall').hidden = true; $('customers').hidden = true;
  drawGraph(null);
}

function drawGraph(t) {
  const svg = $('graph');
  const cols = KINDS.map(k => data.nodes.filter(n => n.kind === k));
  const H = Math.max(360, 40 + Math.max(...cols.map(c => c.length)) * 30);
  const W = Math.max(svg.clientWidth || 1000, 760), colW = W / KINDS.length, bw = Math.min(150, colW - 30);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px';
  const hit = new Set(t ? t.nodeIds : []); const pos = new Map(); let out = '';
  cols.forEach((col, ci) => {
    out += `<text class="col" x="${ci * colW + 12}" y="18">${LABELS[KINDS[ci]]}</text>`;
    col.forEach((n, i) => pos.set(n.id, { x: ci * colW + 12, y: 32 + (i + 0.5) * ((H - 40) / col.length) }));
  });
  for (const e of data.edges) {
    const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) continue;
    const h = hit.has(e.from) && hit.has(e.to);
    out += `<path class="edge${h ? ' hit' : ''}" d="M${a.x + bw},${a.y} C${a.x + bw + 30},${a.y} ${b.x - 30},${b.y} ${b.x},${b.y}"><title>${esc(e.from)} → ${esc(e.to)}: ${qty(e.qty)} ${esc(e.unit || '')}</title></path>`;
  }
  for (const n of data.nodes) {
    const p = pos.get(n.id); const cls = t && n.id === t.source.id ? 'src' : hit.has(n.id) ? 'hit' : '';
    const label = n.name.length > 24 ? n.name.slice(0, 23) + '…' : n.name;
    out += `<g class="node ${cls}" transform="translate(${p.x},${p.y - 11})"><title>${esc(n.id)}: ${esc(n.name)}</title><rect width="${bw}" height="22"/><text x="6" y="15">${esc(label)}</text></g>`;
  }
  svg.innerHTML = out;
}

async function runTrace(itemId) {
  const t0 = performance.now();
  current = await invoke('trace', { itemId });
  const ms = Math.max(1, Math.round(performance.now() - t0));
  const c = current.customers, b = current.batches.length, s = current.shipments.length;
  $('summary').innerHTML = c.length
    ? `<strong>${c.length} customer${c.length > 1 ? 's' : ''}</strong> received ${esc(current.source.name)} through ${b} ${b === 1 ? 'batch' : 'batches'} and ${s} ${s === 1 ? 'delivery' : 'deliveries'}.`
    : `${esc(current.source.name)} did not reach any customer.`;
  $('summary').innerHTML += ` <span class="tag">traced in ${ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s'}</span>`;
  $('customers').hidden = !c.length;
  $('customers').querySelector('tbody').innerHTML = c.map(x => `<tr><td>${esc(x.name)}</td><td>${qty(x.exposedQty)} ${esc(current.source.unit || '')}</td><td>${current.shipments.filter(sh => sh.customerId === x.id).map(sh => esc(sh.name)).join(', ')}</td></tr>`).join('');
  $('recall').hidden = !c.length; $('result').textContent = ''; pendingForce = false; $('start').textContent = 'Start recall';
  drawGraph(current);
}

async function detect() {
  const res = await invoke('detectInIssue', { issueKey });
  const m = res.matches || [];
  $('mentions').hidden = false;
  $('mentions').innerHTML = m.length
    ? `This ticket mentions ${m.map(x => `<button type="button" class="chip" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join(' ')}`
    : '<span class="muted">No lot, supplier or batch from your data is mentioned in this ticket. Type one below.</span>';
  $('mentions').querySelectorAll('[data-id]').forEach(b => b.onclick = () => busy(b, async () => { $('item').value = b.dataset.id; await runTrace(b.dataset.id); }));
  if (m.length) { $('item').value = m[0].id; await runTrace(m[0].id); }
}

$('traceForm').onsubmit = ev => { ev.preventDefault(); busy(ev.submitter || $('traceForm').querySelector('button'), () => runTrace($('item').value)); };

$('loadSample').onclick = () => busy($('loadSample'), async () => { data = await invoke('loadSample'); render(); $('item').value = 'LOT-88'; if (issueKey) await detect(); });

$('start').onclick = () => busy($('start'), async () => {
  const res = await invoke('startRecall', { itemId: current.source.id, projectKey: $('project').value, mock: $('mock').checked, force: pendingForce, alertKey: issueKey, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (res.duplicate) {
    pendingForce = true; $('start').textContent = 'Start again anyway';
    $('result').innerHTML = `<span class="warn">A ${res.existing.mock ? 'mock ' : ''}recall for ${esc(res.existing.sourceName)} is already running (${res.existing.issueKeys.map(linkKey).join(', ')}). Close it under Recalls, or click again to start another.</span>`;
    bindLinks($('result')); return;
  }
  pendingForce = false; $('start').textContent = 'Start recall';
  $('result').innerHTML = `${res.record.mock ? 'Mock recall' : 'Recall'} started: ${res.created.length} tasks due ${new Date(res.plan.deadline).toLocaleString()}: ${res.created.map(c => linkKey(c.key)).join(', ')}`;
  if (issueKey) $('result').innerHTML += `<br><span class="muted">Tasks are linked to ${esc(issueKey)} and a summary comment was added.</span>`;
  bindLinks($('result')); if (!issueKey) await loadRecalls();
});

async function loadRecalls() {
  const list = await invoke('listRecalls');
  $('recalls').innerHTML = list.length ? list.map(r => {
    const p = r.progress; const pct = p.total ? Math.round(p.done / p.total * 100) : 0;
    const state = r.closedAt ? '<span class="tag">closed</span>' : p.done === p.total ? '<span class="tag done">all customers done</span>'
      : p.overdue ? '<span class="tag late">overdue</span>' : `<span class="tag">${p.hoursLeft} h left</span>`;
    return `<div class="recall"><div><strong>${r.mock ? 'Mock recall' : 'Recall'}: ${esc(r.sourceName)}</strong>${state}<br>
      <span class="muted">${p.done} of ${p.total} customers done · started ${new Date(r.startedAt).toLocaleString()} · ${r.issueKeys.map(linkKey).join(', ')}</span></div>
      <div class="row"><button data-report="${esc(r.id)}">Report</button>${r.closedAt ? '' : `<button data-close="${esc(r.id)}">Close</button>`}</div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${pct}% of customers done"><span data-pct="${pct}"></span></div>
      <textarea class="report" id="report-${esc(r.id)}" hidden readonly rows="10"></textarea></div>`;
  }).join('') : '<p class="muted">No recalls started yet.</p>';
  bindLinks($('recalls'));
  $('recalls').querySelectorAll('[data-pct]').forEach(el => { el.style.width = el.dataset.pct + '%'; }); // CSP: no inline style attributes
  $('recalls').querySelectorAll('[data-report]').forEach(b => b.onclick = () => {
    const r = list.find(x => x.id === b.dataset.report); const ta = document.getElementById('report-' + r.id);
    ta.value = reportText(r); ta.hidden = !ta.hidden; if (!ta.hidden) ta.select();
  });
  $('recalls').querySelectorAll('[data-close]').forEach(b => b.onclick = () => busy(b, async () => { await invoke('closeRecall', { id: b.dataset.close }); await loadRecalls(); }));
}
$('refreshRecalls').onclick = () => busy($('refreshRecalls'), loadRecalls);

$('addForm').onsubmit = ev => {
  ev.preventDefault(); const f = new FormData($('addForm'));
  busy($('addForm').querySelector('button'), async () => {
    data = await invoke('addLink', { fromId: f.get('fromId'), toId: f.get('toId'), toKind: f.get('toKind'), toName: f.get('toName'), qty: f.get('qty'), unit: f.get('unit') });
    const keep = current && current.source.id; render(); $('addForm').reset();
    $('dataMsg').textContent = 'Added.'; if (keep) { $('item').value = keep; await runTrace(keep); }
  });
};

async function importFile(input, replace) {
  const file = input.files[0]; if (!file) return;
  const text = await file.text(); input.value = '';
  const res = await invoke('importCsv', { text, replace });
  data = res.data; render();
  $('dataMsg').innerHTML = `Imported ${res.added} rows.` + (res.errors.length ? ` <span class="warn">${res.errors.length} skipped:</span><br>${res.errors.slice(0, 10).map(esc).join('<br>')}` : '');
}
$('csvFile').onchange = () => busy($('exportCsv'), () => importFile($('csvFile'), $('replace').checked));
$('csvFileEmpty').onchange = () => busy($('loadSample'), async () => { await importFile($('csvFileEmpty'), true); $('dataPanel').open = true; });
$('exportCsv').onclick = () => busy($('exportCsv'), async () => { $('csvOut').value = await invoke('exportCsv'); $('csvOut').hidden = false; $('csvOut').select(); });
$('clearData').onclick = () => busy($('clearData'), async () => {
  if (!clearArmed) { clearArmed = true; $('clearData').textContent = 'Click again to remove all data'; setTimeout(() => { clearArmed = false; $('clearData').textContent = 'Remove all data'; }, 5000); return; }
  clearArmed = false; $('clearData').textContent = 'Remove all data';
  data = await invoke('clearData'); render();
});

$('openProjects').onclick = ev => { ev.preventDefault(); router.open('/jira/projects'); };
$('reloadProjects').onclick = ev => { ev.preventDefault(); busy($('reloadProjects'), loadProjects); };

function reportText(r) {
  const p = r.progress;
  return [
    `${r.mock ? 'MOCK RECALL' : 'RECALL'} REPORT: ${r.sourceName}`,
    `Started: ${new Date(r.startedAt).toLocaleString()}   Deadline: ${new Date(r.deadline).toLocaleString()}`,
    `Customers reached: ${p.total}   Notified (task done): ${p.done}   Open: ${p.total - p.done}${p.overdue ? '   OVERDUE' : ''}`,
    r.totalExposedQty != null ? `Quantity traced to customers: ${r.totalExposedQty} ${r.unit || ''}` : '',
    r.alertKey ? `Triggered from: ${r.alertKey}` : '',
    '', 'Customer, quantity, task:',
    ...(r.customers || r.issueKeys.map(k => ({ key: k, name: '', qty: '' }))).map(c => `- ${c.name} ${c.qty !== '' ? `(${Math.round(c.qty * 10) / 10} ${r.unit || ''})` : ''} ${c.key}`),
    '', 'Generated by Recall Ready. Trace is computed from your supply-chain data; review before filing.',
  ].filter((l, i) => l !== '' || i > 4).join('\n');
}

function linkKey(k) { return `<a href="#" data-key="${esc(k)}">${esc(k)}</a>`; }
function bindLinks(el) { el.querySelectorAll('a[data-key]').forEach(a => a.onclick = ev => { ev.preventDefault(); router.open(`/browse/${a.dataset.key}`); }); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]); }
init();
