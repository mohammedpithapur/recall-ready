// Recall Ready trace engine. Pure functions, no Atlassian calls, so it can be
// unit-tested and reused by the Jira UI, the Rovo actions and the MCP tool.
//
// Graph model (directed "goes into" edges, each with a quantity):
//   supplier -> lot -> batch -> shipment -> customer
// A lot can feed several batches; a batch can mix several lots (many-to-many).
// A batch can be split across several shipments; a shipment goes to one customer.

export const KINDS = ['supplier', 'lot', 'batch', 'shipment', 'customer'];

export function buildGraph({ nodes, edges }) {
  const byId = new Map();
  for (const n of nodes) {
    if (!n.id || !KINDS.includes(n.kind)) throw new Error(`Bad node: ${JSON.stringify(n)}`);
    if (byId.has(n.id)) throw new Error(`Duplicate node id: ${n.id}`);
    byId.set(n.id, { ...n });
  }
  const out = new Map(); const inc = new Map();
  for (const id of byId.keys()) { out.set(id, []); inc.set(id, []); }
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) throw new Error(`Edge to unknown node: ${e.from} -> ${e.to}`);
    const from = byId.get(e.from), to = byId.get(e.to);
    if (KINDS.indexOf(to.kind) !== KINDS.indexOf(from.kind) + 1) {
      throw new Error(`Edge must go one step down the chain: ${from.kind} -> ${to.kind}`);
    }
    const edge = { from: e.from, to: e.to, qty: Number(e.qty ?? 0), unit: e.unit || '' };
    out.get(e.from).push(edge); inc.get(e.to).push(edge);
  }
  return { byId, out, inc };
}

// Fraction of a node's input that came from the traced source, propagated by
// quantity. A batch made of 40 kg of lot 88 and 60 kg of lot 91 is 40% lot 88;
// every shipment from that batch then carries 40% exposure.
export function traceForward(graph, sourceId) {
  const src = graph.byId.get(sourceId);
  if (!src) throw new Error(`Unknown id: ${sourceId}`);
  const exposure = new Map([[sourceId, 1]]);
  const exposedQty = new Map();
  const paths = new Map([[sourceId, [[sourceId]]]]);
  // Process in chain order so every parent is final before its children.
  const order = [...graph.byId.values()]
    .filter(n => KINDS.indexOf(n.kind) >= KINDS.indexOf(src.kind))
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  for (const n of order) {
    if (n.id === sourceId) continue;
    const ins = graph.inc.get(n.id);
    const total = ins.reduce((s, e) => s + e.qty, 0);
    let fromSource = 0; const ps = [];
    for (const e of ins) {
      const f = exposure.get(e.from) || 0;
      if (f > 0) {
        fromSource += e.qty * f;
        for (const p of paths.get(e.from) || []) ps.push([...p, n.id]);
      }
    }
    if (fromSource > 0) {
      exposure.set(n.id, total > 0 ? fromSource / total : 1);
      exposedQty.set(n.id, fromSource);
      paths.set(n.id, ps.slice(0, 20));
    }
  }
  const customerOf = id => (graph.out.get(id).find(e => graph.byId.get(e.to).kind === 'customer') || {}).to;
  const affected = kind => [...exposure.keys()]
    .map(id => graph.byId.get(id))
    .filter(n => n.kind === kind && n.id !== sourceId)
    .map(n => ({ ...n, exposure: round(exposure.get(n.id)), exposedQty: round(exposedQty.get(n.id)), paths: paths.get(n.id),
      ...(kind === 'shipment' ? { customerId: customerOf(n.id) } : {}) }));
  return {
    source: src,
    batches: affected('batch'),
    shipments: affected('shipment'),
    customers: affected('customer'),
    nodeIds: [...exposure.keys()],
  };
}

// Reverse trace: from a customer complaint or a failed unit back to its
// sources, then forward again to find "sister" items. Used by Warranty Desk.
export function traceBack(graph, id) {
  if (!graph.byId.has(id)) throw new Error(`Unknown id: ${id}`);
  const seen = new Set([id]); const stack = [id];
  while (stack.length) {
    const cur = stack.pop();
    for (const e of graph.inc.get(cur)) if (!seen.has(e.from)) { seen.add(e.from); stack.push(e.from); }
  }
  const pick = kind => [...seen].map(x => graph.byId.get(x)).filter(n => n.kind === kind);
  return { lots: pick('lot'), batches: pick('batch'), suppliers: pick('supplier'), nodeIds: [...seen] };
}

function round(x) { return Math.round(x * 1000) / 1000; }
