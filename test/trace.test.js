import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGraph, traceForward, traceBack } from '../src/core/trace.js';
import { recallPlan } from '../src/core/plan.js';
import { bakerySample } from '../src/core/sample.js';

const g = buildGraph(bakerySample());

test('lot 88 reaches exactly the customers of batches 101 and 102', () => {
  const t = traceForward(g, 'LOT-88');
  assert.deepEqual(t.batches.map(b => b.id).sort(), ['B-101', 'B-102']);
  assert.deepEqual(t.customers.map(c => c.id).sort(), ['C-1', 'C-2', 'C-3', 'C-4']);
});

test('exposure follows quantities through mixed batches', () => {
  const t = traceForward(g, 'LOT-88');
  const b101 = t.batches.find(b => b.id === 'B-101');
  assert.equal(b101.exposure, 0.4); // 60 of 150 kg
  const c2 = t.customers.find(c => c.id === 'C-2');
  assert.equal(c2.exposedQty, 36); // 40% of a 90 kg delivery; its other delivery is lot-88 free
});

test('a lot used in no batch affects nobody', () => {
  const g2 = buildGraph({ nodes: [{ id: 'L', kind: 'lot', name: 'L' }], edges: [] });
  assert.equal(traceForward(g2, 'L').customers.length, 0);
});

test('tracing a supplier covers all of its lots', () => {
  const t = traceForward(g, 'SUP-1');
  assert.deepEqual(t.customers.map(c => c.id).sort(), ['C-1', 'C-2', 'C-3', 'C-4', 'C-5']);
});

test('trace back from a customer finds sources; edges must follow the chain', () => {
  const b = traceBack(g, 'C-6');
  assert.deepEqual(b.lots.map(l => l.id), ['LOT-92']);
  assert.throws(() => buildGraph({ nodes: [{ id: 'a', kind: 'lot', name: 'a' }, { id: 'b', kind: 'customer', name: 'b' }], edges: [{ from: 'a', to: 'b', qty: 1 }] }));
});

test('recall plan: one task per affected customer, biggest exposure first, 24h deadline', () => {
  const start = new Date('2026-12-20T10:00:00Z');
  const p = recallPlan(traceForward(g, 'LOT-88'), { startedAt: start });
  assert.equal(p.tasks.length, 4);
  assert.equal(p.deadline, '2026-12-21T10:00:00.000Z');
  for (let i = 1; i < p.tasks.length; i++) assert.ok(p.tasks[i - 1].exposedQty >= p.tasks[i].exposedQty);
  assert.match(p.tasks[0].description, /Delivery/);
});
