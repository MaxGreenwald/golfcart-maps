#!/usr/bin/env node
// Export road reports from the gcm-reports queue into research/road_reports.json (rule 5: every shop or user report about
// a road becomes a corridor to re-check). Entries are added by report id; entries already in the file are never changed
// or removed, so hand edits and notes survive. Reports that were rejected are skipped.
//
//   node scripts/export_reports.mjs [--prod] [--status pending,accepted,fixed] [--with-contact] [--dry-run] [--file research/road_reports.json]
//   node scripts/export_reports.mjs --from-queue queue.json     (read a saved /queue answer instead of the Worker)
//
// Key: $GCM_REPORTS_REVIEW_KEY, else /home/box/.secrets/gcm_reports_review_key (preview) or ..._prod (--prod).
// The reporter's contact (if they left one) is NOT written unless --with-contact: the file is committed to git.
import { readFileSync, writeFileSync } from 'node:fs';
import { toResearchEntry } from '../lib/reports.js';

export function merge(file, rows, { statuses = ['pending', 'accepted', 'fixed'], withContact = false } = {}) {
  const have = new Set((file.reports || []).map(r => r.id).filter(Boolean));
  const add = rows.filter(r => r && r.id && !have.has(r.id) && statuses.includes(r.status))
    .sort((a, b) => a.ts - b.ts).map(r => toResearchEntry(r, { withContact }));
  return { file: { ...file, reports: [...(file.reports || []), ...add] }, added: add };
}

async function main() {
  const a = process.argv.slice(2), has = f => a.includes(f), val = f => a.includes(f) ? a[a.indexOf(f) + 1] : null;
  const path = val('--file') || new URL('../research/road_reports.json', import.meta.url).pathname;
  let rows;
  if (val('--from-queue')) rows = JSON.parse(readFileSync(val('--from-queue'), 'utf8'));
  else {
    const prod = has('--prod');
    const key = process.env.GCM_REPORTS_REVIEW_KEY || readFileSync('/home/box/.secrets/gcm_reports_review_key' + (prod ? '_prod' : ''), 'utf8').trim();
    const r = await fetch(`https://gcm-reports${prod ? '' : '-preview'}.maxgreenwald-assistant.workers.dev/queue`, { headers: { 'x-review-key': key, 'user-agent': 'gcm-export' } });
    if (!r.ok) { console.error('queue read failed:', r.status); process.exit(1); }
    rows = await r.json();
  }
  const { file, added } = merge(JSON.parse(readFileSync(path, 'utf8')), rows, { statuses: (val('--status') || 'pending,accepted,fixed').split(','), withContact: has('--with-contact') });
  if (!has('--dry-run') && added.length) writeFileSync(path, JSON.stringify(file, null, 1) + '\n');
  console.log(`${added.length} new report(s) ${has('--dry-run') ? 'would be ' : ''}added to ${path}`);
  for (const e of added) console.log(`  ${e.id}  ${e.region || '?'}  ${e.road}  (${e.lat},${e.lon})`);
}
if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) await main();
