// Failed route searches (event route_failed, lib/analytics.js): where searches find no route, and why.
// Same install exclusion as /stats (internal, test, simulator and denylisted installs are left out).
// Reads only the route_failed rows in the day window (ev_event_day index), so cost grows with failures, not with all events.
// Cells are the 0.01 degree start/end the app sent; nothing finer is ever stored.
import { denylistJson } from './analytics_exclude.js';
import { KEEP_SQL } from './analytics_store.js';

export const MAX_ROWS = 20000;

export function computeFailedSearches(q, { days = 30, now = Date.now(), extraIids, top = 20 } = {}) {
  const n = Math.min(400, Math.max(1, Math.floor(Number(days) || 30)));
  const since = new Date(now - (n - 1) * 864e5).toISOString().slice(0, 10);
  const rows = q(`WITH excluded(iid) AS (
      SELECT iid FROM excluded_iids
      UNION SELECT value FROM json_each(?)
    ) SELECT day, town, json_extract(props,'$.reason') reason, json_extract(props,'$.from') f, json_extract(props,'$.to') t
      FROM events INDEXED BY ev_event_day WHERE event='route_failed' AND day>=? AND ${KEEP_SQL} LIMIT ?`,
    denylistJson(extraIids), since, MAX_ROWS);
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  const day = new Map(), reason = new Map(), town = new Map(), pair = new Map(), townReason = new Map();
  for (const r of rows) {
    bump(day, r.day); bump(reason, r.reason || 'unknown'); bump(town, r.town || '(none)');
    bump(townReason, (r.town || '(none)') + '|' + (r.reason || 'unknown'));
    if (r.f && r.t) bump(pair, r.f + ' > ' + r.t);
  }
  const list = (m, key) => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([k, c]) => ({ [key]: k, n: c }));
  return {
    days: n, generated: new Date(now).toISOString(), timezone: 'UTC days', filter: 'internal-test-excluded',
    total: rows.length, truncated: rows.length >= MAX_ROWS,
    by_reason: list(reason, 'reason'),
    by_town: list(town, 'town').map(x => ({ town: x.town, failed: x.n, no_legal_route: townReason.get(x.town + '|no_legal_route') || 0 })),
    top_routes: list(pair, 'route').slice(0, top).map(x => { const [from, to] = x.route.split(' > '); return { from, to, n: x.n } }),
    daily: [...day].sort((a, b) => b[0].localeCompare(a[0])).map(([d, c]) => ({ day: d, failed: c })),
  };
}
