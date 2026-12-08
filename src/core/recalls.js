// Recall records: guard against starting the same recall twice, and summarise progress.
export function findOpenRecall(recalls, sourceId, mock) {
  return recalls.find(r => r.sourceId === sourceId && !!r.mock === !!mock && !r.closedAt) || null;
}

export function progress(recall, statuses) {
  // statuses: { [issueKey]: 'new' | 'indeterminate' | 'done' } (Jira status categories)
  const total = recall.issueKeys.length;
  const done = recall.issueKeys.filter(k => statuses[k] === 'done').length;
  const missing = recall.issueKeys.filter(k => !(k in statuses)).length;
  const msLeft = new Date(recall.deadline).getTime() - Date.now();
  return { total, done, missing, overdue: msLeft < 0 && done < total, hoursLeft: Math.round(msLeft / 36e5 * 10) / 10 };
}
