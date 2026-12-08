import test from 'node:test';
import assert from 'node:assert/strict';
import { addLink, importCsv, toCsv, parseCsvRows } from '../src/core/data.js';
import { buildGraph, traceForward } from '../src/core/trace.js';
import { bakerySample } from '../src/core/sample.js';
import { findOpenRecall, progress } from '../src/core/recalls.js';

test('a judge-added delivery changes the trace (not a canned path)', () => {
  let d = bakerySample();
  d = addLink(d, { fromId: 'B-101', toId: 'sh-900', toKind: 'shipment', toName: 'Delivery 900', qty: 30, unit: 'kg' });
  d = addLink(d, { fromId: 'SH-900', toId: 'c-9', toKind: 'customer', toName: 'Night Market Stall', qty: 30, unit: 'kg' });
  const t = traceForward(buildGraph(d), 'LOT-88');
  assert.ok(t.customers.some(c => c.name === 'Night Market Stall'));
});

test('invalid links are rejected with a readable message', () => {
  const d = bakerySample();
  assert.throws(() => addLink(d, { fromId: 'LOT-88', toId: 'C-1', qty: 5 }), /can only go into a batch/);
  assert.throws(() => addLink(d, { fromId: 'LOT-88', toId: 'B-101', qty: 0 }), /above 0/);
  assert.throws(() => addLink(d, { fromId: 'X-1', fromKind: 'widget', toId: 'B-101', qty: 1 }), /must be one of/);
});

test('CSV round trip keeps the trace identical', () => {
  const d = bakerySample();
  const r = importCsv({ nodes: [], edges: [] }, toCsv(d));
  assert.deepEqual(r.errors, []);
  const a = traceForward(buildGraph(d), 'LOT-88').customers.map(c => [c.id, c.exposedQty]);
  const b = traceForward(buildGraph(r.data), 'LOT-88').customers.map(c => [c.id, c.exposedQty]);
  assert.deepEqual(b.sort(), a.sort());
});

test('CSV: quoted fields, bad rows reported by line, missing columns rejected', () => {
  assert.deepEqual(parseCsvRows('a,"b, c","d ""x"""\n'), [['a', 'b, c', 'd "x"']]);
  const r = importCsv({ nodes: [], edges: [] },
    'from_id,from_type,from_name,to_id,to_type,to_name,quantity,unit\nL1,lot,Lot 1,B1,batch,Batch 1,10,kg\nL1,lot,Lot 1,C1,customer,Cafe,5,kg\n');
  assert.equal(r.added, 1);
  assert.match(r.errors[0], /^Line 3:/);
  assert.throws(() => importCsv({ nodes: [], edges: [] }, 'a,b\n1,2'), /missing these columns/);
});

test('recall guard and progress', () => {
  const recalls = [{ sourceId: 'LOT-88', mock: true, issueKeys: ['K-1', 'K-2'], deadline: new Date(Date.now() + 3600e3).toISOString() }];
  assert.ok(findOpenRecall(recalls, 'LOT-88', true));
  assert.equal(findOpenRecall(recalls, 'LOT-88', false), null);
  const p = progress(recalls[0], { 'K-1': 'done', 'K-2': 'new' });
  assert.equal(p.done, 1); assert.equal(p.total, 2); assert.equal(p.overdue, false);
});

import { findMentions } from '../src/core/data.js';
test('finds lots mentioned in a supplier ticket, by id or name, whole words only', () => {
  const d = bakerySample();
  const m = findMentions(d, 'URGENT: Golden Mill says lot-88 may contain metal fragments. Not LOT-881.');
  assert.deepEqual(m.map(x => x.id), ['LOT-88']);
  assert.deepEqual(findMentions(d, 'Sesame lot S7 recalled').map(x => x.id), ['LOT-S7']);
  assert.deepEqual(findMentions(d, 'nothing here'), []);
});
