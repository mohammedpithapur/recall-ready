// Editing and importing supply-chain data. Pure functions, unit-tested.
import { KINDS, buildGraph } from './trace.js';

export const CSV_HEADER = 'from_id,from_type,from_name,to_id,to_type,to_name,quantity,unit';

const norm = id => String(id || '').trim().toUpperCase();

// Adds one "goes into" link (and its two items if new). Returns new data;
// throws a readable error if the link is invalid.
export function addLink(data, { fromId, fromKind, fromName, toId, toKind, toName, qty, unit }) {
  const nodes = data.nodes.map(n => ({ ...n }));
  const edges = data.edges.map(e => ({ ...e }));
  const upsert = (id, kind, name) => {
    id = norm(id); kind = String(kind || '').trim().toLowerCase();
    if (!id) throw new Error('Every item needs an id, for example LOT-88.');
    const found = nodes.find(n => n.id === id);
    if (found) {
      if (kind && found.kind !== kind) throw new Error(`${id} is already a ${found.kind}, not a ${kind}.`);
      if (name && !found.name) found.name = name;
      return found;
    }
    if (!KINDS.includes(kind)) throw new Error(`Type of ${id} must be one of: ${KINDS.join(', ')}.`);
    const n = { id, kind, name: String(name || id).trim(), ...(unit ? { unit } : {}) };
    nodes.push(n); return n;
  };
  const a = upsert(fromId, fromKind, fromName), b = upsert(toId, toKind, toName);
  if (KINDS.indexOf(b.kind) !== KINDS.indexOf(a.kind) + 1) {
    throw new Error(`A ${a.kind} can only go into a ${KINDS[KINDS.indexOf(a.kind) + 1] || '(nothing)'}, not a ${b.kind}.`);
  }
  const q = Number(qty);
  if (!(q > 0)) throw new Error(`Quantity from ${a.id} to ${b.id} must be a number above 0.`);
  const existing = edges.find(e => e.from === a.id && e.to === b.id);
  if (existing) { existing.qty = q; existing.unit = unit || existing.unit; }
  else edges.push({ from: a.id, to: b.id, qty: q, unit: unit || '' });
  const next = { nodes, edges };
  buildGraph(next); // final consistency check
  return next;
}

// Minimal CSV parser (handles quoted fields with commas and "" escapes).
export function parseCsvRows(text) {
  const rows = []; let row = [], cur = '', q = false;
  const s = String(text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

// Imports a CSV of links into existing data. Returns { data, added, errors }.
// Rows with errors are skipped and reported with their line number.
export function importCsv(data, text) {
  const rows = parseCsvRows(text);
  if (!rows.length) throw new Error('The CSV is empty.');
  const header = rows[0].map(h => h.trim().toLowerCase());
  const need = CSV_HEADER.split(',');
  const missing = need.filter(h => h !== 'unit' && !header.includes(h));
  if (missing.length) throw new Error(`The CSV is missing these columns: ${missing.join(', ')}. Expected: ${CSV_HEADER}`);
  const col = name => header.indexOf(name);
  let cur = data, added = 0; const errors = [];
  rows.slice(1).forEach((r, i) => {
    const get = name => (col(name) >= 0 ? (r[col(name)] || '').trim() : '');
    try {
      cur = addLink(cur, { fromId: get('from_id'), fromKind: get('from_type'), fromName: get('from_name'),
        toId: get('to_id'), toKind: get('to_type'), toName: get('to_name'), qty: get('quantity'), unit: get('unit') });
      added++;
    } catch (e) { errors.push(`Line ${i + 2}: ${e.message}`); }
  });
  return { data: cur, added, errors };
}

export function toCsv(data) {
  const byId = new Map(data.nodes.map(n => [n.id, n]));
  const cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  return [CSV_HEADER, ...data.edges.map(e => {
    const a = byId.get(e.from), b = byId.get(e.to);
    return [a.id, a.kind, a.name, b.id, b.kind, b.name, e.qty, e.unit || ''].map(cell).join(',');
  })].join('\n');
}

// Finds lots, suppliers and batches mentioned in free text (for example a Jira ticket from a supplier),
// by id (whole word) or by full name. Case-insensitive.
export function findMentions(data, text) {
  const T = String(text || '').toUpperCase();
  const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return data.nodes.filter(n => ['supplier', 'lot', 'batch'].includes(n.kind))
    .filter(n => new RegExp(`(^|[^A-Z0-9-])${esc(n.id)}([^A-Z0-9-]|$)`).test(T) || T.includes(n.name.toUpperCase()))
    .map(n => ({ id: n.id, name: n.name, kind: n.kind }));
}
