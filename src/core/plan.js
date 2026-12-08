// Turns a trace into a recall plan: one task per affected customer, a
// deadline, and a notice drafted from a template (no LLM needed).
export function recallPlan(trace, { startedAt = new Date(), hoursToNotify = 24, reason = 'possible contamination' } = {}) {
  const deadline = new Date(startedAt.getTime() + hoursToNotify * 3600 * 1000);
  const tasks = trace.customers
    .sort((a, b) => b.exposedQty - a.exposedQty)
    .map(c => {
      return {
        customerId: c.id,
        summary: `Recall ${trace.source.name}: notify ${c.name}`,
        dueAt: deadline.toISOString(),
        exposedQty: c.exposedQty,
        unit: c.unit || trace.source.unit || '',
        description: noticeText({ trace, customer: c, deadline, reason }),
      };
    });
  return { source: trace.source, startedAt: startedAt.toISOString(), deadline: deadline.toISOString(), tasks };
}

export function noticeText({ trace, customer, deadline, reason }) {
  const shipped = trace.shipments.filter(s => s.customerId === customer.id).map(s => s.name);
  return [
    `Dear ${customer.contact || customer.name},`,
    ``,
    `We are recalling products made with ${trace.source.name} because of ${reason}.`,
    shipped.length ? `Affected deliveries to you: ${shipped.join(', ')}.` : `One or more deliveries to you may be affected.`,
    `Please stop using and set aside these products, and confirm by ${deadline.toUTCString()}.`,
    ``,
    `This notice was prepared with Recall Ready. Review it before sending.`,
  ].join('\n');
}
