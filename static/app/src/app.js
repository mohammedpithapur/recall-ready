import { invoke, router } from '@forge/bridge';

const KINDS = ['supplier', 'lot', 'batch', 'shipment', 'customer'];
const LABELS = { supplier: 'Suppliers', lot: 'Lots', batch: 'Batches', shipment: 'Deliveries', customer: 'Customers' };
const qty = x => (Math.round(x * 10) / 10).toLocaleString();
const $ = id => document.getElementById(id);
let data = null, current = null;

function showError(e) { $('error').textContent = e ? (e.message || String(e)) : ''; }

async function init() {
  try {
    data = await invoke('getData');
    render();
    const [projects, chosen] = await Promise.all([invoke('listProjects'), invoke('getProject')]);
    $('project').innerHTML = projects.map(p => `<option value="${p.key}">${esc(p.name)} (${p.key})</option>`).join('');
    if (chosen) $('project').value = chosen;
  } catch (e) { showError(e); }
}

function render() {
  const has = data && data.nodes.length;
  $('empty').hidden = !!has; $('main').hidden = !has;
  if (!has) return;
  $('items').innerHTML = data.nodes.filter(n => ['supplier', 'lot', 'batch'].includes(n.kind))
    .map(n => `<option value="${n.id}">${esc(n.name)}</option>`).join('');
  drawGraph(null);
}

function drawGraph(t) {
  const svg = $('graph'); const W = svg.clientWidth || 1000, H = 420, colW = W / KINDS.length;
  const hit = new Set(t ? t.nodeIds : []);
  const pos = new Map(); let out = '';
  KINDS.forEach((k, ci) => {
    const col = data.nodes.filter(n => n.kind === k);
    out += `<text class="col" x="${ci * colW + 12}" y="18">${LABELS[k]}</text>`;
    col.forEach((n, i) => pos.set(n.id, { x: ci * colW + 12, y: 32 + (i + 0.5) * ((H - 40) / col.length) }));
  });
  const bw = Math.min(150, colW - 30);
  for (const e of data.edges) {
    const a = pos.get(e.from), b = pos.get(e.to); const h = hit.has(e.from) && hit.has(e.to);
    out += `<path class="edge${h ? ' hit' : ''}" d="M${a.x + bw},${a.y} C${a.x + bw + 30},${a.y} ${b.x - 30},${b.y} ${b.x},${b.y}"/>`;
  }
  for (const n of data.nodes) {
    const p = pos.get(n.id); const cls = t && n.id === t.source.id ? 'src' : hit.has(n.id) ? 'hit' : '';
    out += `<g class="node ${cls}" transform="translate(${p.x},${p.y - 11})"><rect width="${bw}" height="22"/><text x="6" y="15">${esc(n.name)}</text></g>`;
  }
  svg.innerHTML = out;
}

$('loadSample').onclick = async () => { showError(); try { data = await invoke('loadSample'); render(); } catch (e) { showError(e); } };

$('traceForm').onsubmit = async ev => {
  ev.preventDefault(); showError(); $('result').textContent = '';
  try {
    current = await invoke('trace', { itemId: $('item').value });
    const c = current.customers;
    $('summary').innerHTML = c.length
      ? `<strong>${c.length} customer${c.length > 1 ? 's' : ''}</strong> received ${esc(current.source.name)} through ${current.batches.length} ${current.batches.length === 1 ? 'batch' : 'batches'} and ${current.shipments.length} ${current.shipments.length === 1 ? 'delivery' : 'deliveries'}.`
      : `${esc(current.source.name)} did not reach any customer.`;
    $('customers').querySelector('tbody').innerHTML = c.map(x => `<tr><td>${esc(x.name)}</td><td>${qty(x.exposedQty)} ${esc(current.source.unit || '')}</td><td>${current.shipments.filter(s => s.customerId === x.id).map(s => esc(s.name)).join(', ')}</td></tr>`).join('');
    $('recall').hidden = !c.length;
    drawGraph(current);
  } catch (e) { showError(e); }
};

$('start').onclick = async () => {
  showError(); $('start').disabled = true;
  try {
    const projectKey = $('project').value; await invoke('setProject', { projectKey });
    const r = await invoke('startRecall', { itemId: current.source.id, projectKey, mock: $('mock').checked });
    $('result').innerHTML = `Recall started. ${r.created.length} tasks due ${new Date(r.plan.deadline).toLocaleString()}: ` +
      r.created.map(c => `<a href="#" data-key="${c.key}">${c.key}</a>`).join(', ');
    $('result').querySelectorAll('a').forEach(a => a.onclick = ev => { ev.preventDefault(); router.open(`/browse/${a.dataset.key}`); });
  } catch (e) { showError(e); } finally { $('start').disabled = false; }
};

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]); }
init();
