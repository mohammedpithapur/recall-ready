// Sample data: a flour recall at a small bakery chain. Lots are mixed into
// batches and batches are split over shipments, so the trace is many-to-many.
export function bakerySample() {
  const n = (id, kind, name, extra = {}) => ({ id, kind, name, ...extra });
  const nodes = [
    n('SUP-1', 'supplier', 'Golden Mill Flour Co.'),
    n('SUP-2', 'supplier', 'Valley Grain Ltd'),
    n('SUP-3', 'supplier', 'Sunrise Seeds'),
    n('LOT-88', 'lot', 'Flour lot 88', { unit: 'kg' }),
    n('LOT-91', 'lot', 'Flour lot 91', { unit: 'kg' }),
    n('LOT-92', 'lot', 'Flour lot 92', { unit: 'kg' }),
    n('LOT-S7', 'lot', 'Sesame lot S7', { unit: 'kg' }),
    n('B-101', 'batch', 'Sourdough batch 101', { unit: 'kg' }),
    n('B-102', 'batch', 'Bagel batch 102', { unit: 'kg' }),
    n('B-103', 'batch', 'Sandwich loaf batch 103', { unit: 'kg' }),
    n('B-104', 'batch', 'Croissant batch 104', { unit: 'kg' }),
    n('C-1', 'customer', 'Corner Cafe', { contact: 'Asha (owner)' }),
    n('C-2', 'customer', 'FreshMart Store 12', { contact: 'Store manager' }),
    n('C-3', 'customer', 'City Hospital Canteen', { contact: 'Catering lead' }),
    n('C-4', 'customer', 'Green School Kitchen', { contact: 'Kitchen head' }),
    n('C-5', 'customer', 'Harbor Hotel', { contact: 'Purchasing' }),
    n('C-6', 'customer', 'Metro Deli', { contact: 'Owner' }),
  ];
  const ships = [
    ['SH-501', 'B-101', 'C-1', 60], ['SH-502', 'B-101', 'C-2', 90],
    ['SH-503', 'B-102', 'C-3', 50], ['SH-504', 'B-102', 'C-4', 70],
    ['SH-505', 'B-103', 'C-2', 120], ['SH-506', 'B-103', 'C-5', 80],
    ['SH-507', 'B-104', 'C-6', 100], ['SH-508', 'B-104', 'C-5', 40],
  ];
  for (const [id, , , qty] of ships) nodes.push(n(id, 'shipment', `Delivery ${id.slice(3)}`, { unit: 'kg' }));
  const e = (from, to, qty) => ({ from, to, qty, unit: 'kg' });
  const edges = [
    e('SUP-1', 'LOT-88', 500), e('SUP-1', 'LOT-91', 500), e('SUP-2', 'LOT-92', 500), e('SUP-3', 'LOT-S7', 50),
    // Lot 88 goes into two batches, mixed with other lots.
    e('LOT-88', 'B-101', 60), e('LOT-91', 'B-101', 90),
    e('LOT-88', 'B-102', 100), e('LOT-S7', 'B-102', 20),
    e('LOT-91', 'B-103', 100), e('LOT-92', 'B-103', 100),
    e('LOT-92', 'B-104', 140),
    ...ships.flatMap(([id, b, c, q]) => [e(b, id, q), e(id, c, q)]),
  ];
  return { nodes, edges };
}
