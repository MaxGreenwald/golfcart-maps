// Turn-by-turn guidance from a routed leg (router.js routePair -> runs with OSM street names).
// Pure geometry, no paid APIs: maneuvers come from the bearing change where the street name changes.
// Used by the renter page (public/p.js). Node tests load it with require.
(function (root) {
  const R = 6371000, rad = Math.PI / 180;
  const OFF_ROUTE_M = 35, ARRIVE_M = 25;
  const MATCH_BACK_M = 40, MATCH_AHEAD_M = 250;   // route matching window around your progress (t453u)
  // A turn is done once you are past it on the new road (Max t451u: it gave the next direction before he turned):
  // PAST_M along and heading within TURN_HEADING_DEG of the new road, or SURE_M along without a usable course.
  const PAST_M = 5, SURE_M = 20, TURN_HEADING_DEG = 35;
  function hav(a, b) { // [lat, lon]
    const dl = (b[0] - a[0]) * rad, dn = (b[1] - a[1]) * rad;
    const x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dn / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function bearing(a, b) {
    const y = Math.sin((b[1] - a[1]) * rad) * Math.cos(b[0] * rad);
    const x = Math.cos(a[0] * rad) * Math.sin(b[0] * rad) - Math.sin(a[0] * rad) * Math.cos(b[0] * rad) * Math.cos((b[1] - a[1]) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }
  // Point `d` metres back (dir -1) or ahead (dir +1) of index i along pts.
  function probe(pts, i, dir, d) {
    let acc = 0, j = i;
    while (j + dir >= 0 && j + dir < pts.length) {
      acc += hav(pts[j], pts[j + dir]); j += dir;
      if (acc >= d) break;
    }
    return pts[j];
  }
  function turnType(delta) { // delta in (-180, 180], + is right
    const a = Math.abs(delta), side = delta > 0 ? 'right' : 'left';
    if (a < 25) return { type: 'straight', mod: 'straight' };
    if (a < 50) return { type: 'slight', mod: 'slight ' + side };
    if (a < 140) return { type: 'turn', mod: side };
    return { type: 'sharp', mod: 'sharp ' + side };
  }
  const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  // Normalize pure-numeric GIS path IDs (e.g. Peachtree City "1510", "1401") to "Cart path"
  // while preserving real numbered highways like "US 1", "SR 5A", "GA 74", or "Highway 54 West".
  function cleanName(raw) {
    const s = (raw || '').trim();
    if (!s) return '';
    if (/^\d+$/.test(s) || /^cart\s*path$/i.test(s)) return 'Cart path';
    return s;
  }
  const isPathName = n => !n || n === 'Cart path';
  // runs: [{name, points:[[lat,lon],...]}]; dest: label of the stop.
  // opts.continuing: a reroute while driving that starts the way you are going, so the first step reads
  // "Continue on X" instead of a compass "Head ..." (Max t433u).
  function buildSteps(runs, dest, opts) {
    const pts = [], cum = [], steps = [];
    const merged = [];
    for (const r of runs || []) {
      if (!r.points || !r.points.length) continue;
      const nm = cleanName(r.name);
      const g = merged[merged.length - 1];
      if (g && g.name === nm) g.points.push(...r.points); else merged.push({ name: nm, points: r.points.slice() });
    }
    const groups = splitPathBends(splitReversals(merged));
    const starts = [];
    for (const g of groups) {
      starts.push(pts.length ? pts.length - 1 : 0);
      for (const p of g.points) {
        const last = pts[pts.length - 1];
        if (last && Math.abs(last[0] - p[0]) < 1e-7 && Math.abs(last[1] - p[1]) < 1e-7) continue;
        cum.push(last ? cum[cum.length - 1] + hav(last, p) : 0);
        pts.push(p);
      }
    }
    if (pts.length < 2) return { pts, cum, steps, total: 0 };
    const b0 = bearing(pts[0], probe(pts, 0, 1, 20));
    steps.push({ kind: 'depart', mod: 'straight', name: groups[0].name, at: 0, ll: pts[0],
      text: opts && opts.continuing ? (groups[0].name ? `Continue on ${groups[0].name}` : 'Continue straight')
        : `Head ${COMPASS[Math.round(b0 / 45) % 8]}` + (groups[0].name ? ` on ${groups[0].name}` : '') });
    for (let k = 1; k < groups.length; k++) {
      const i = starts[k];
      const bin = bearing(probe(pts, i, -1, 15), pts[i]);
      const bout = bearing(pts[i], probe(pts, i, 1, 15));
      const delta = ((bout - bin + 540) % 360) - 180;
      const uturn = Math.abs(delta) >= 150;
      const t = uturn ? { type: 'uturn', mod: 'uturn' } : turnType(delta);
      const name = groups[k].name, prevName = groups[k - 1].name;
      // An unnamed connector or consecutive cart-path segment straight ahead is not worth a prompt.
      if (t.type === 'straight' && (!name || !prevName || (name === 'Cart path' && prevName === 'Cart path'))) continue;
      const samePath = name === prevName && isPathName(name);
      const verb = t.type === 'uturn' ? 'Make a U-turn onto' : t.type === 'straight' ? 'Continue onto' : `Turn ${t.mod} onto`;
      const text = t.type === 'uturn'
        ? (name && !samePath ? `Make a U-turn onto ${name}` : 'Make a U-turn')
        : (name && !samePath ? `${verb} ${name}` : `Turn ${t.mod}`);
      steps.push({ kind: t.type === 'uturn' ? 'uturn' : t.type === 'straight' ? 'continue' : 'turn', mod: t.mod, name, at: cum[i], ll: pts[i], outBrg: bout, inBrg: bin, turn: uturn ? (delta < 0 ? -180 : 180) : Math.round(delta), text });
    }
    const total = cum[cum.length - 1];
    steps.push({ kind: 'arrive', mod: 'arrive', name: dest || '', at: total, ll: pts[pts.length - 1],
      text: dest ? `Arrive at ${dest}` : 'Arrive at the stop' });
    steps.forEach((s, i) => { s.len = (steps[i + 1] ? steps[i + 1].at : total) - s.at; });
    return { pts, cum, steps, total };
  }
  // Snap [lat,lon] onto the route. Returns {along, off} in metres.
  // near: metres along the route where the last fix matched (t453u). Only the stretch from MATCH_BACK_M behind
  // to MATCH_AHEAD_M ahead of it counts, so a later part of the route that runs past you (a loop around the
  // block back up your road) is not mistaken for "on route". Omit near to search the whole line.
  function project(route, ll, near, ahead) {
    const { pts, cum } = route;
    const kx = Math.cos(ll[0] * rad);
    // ahead (optional) widens the window past MATCH_AHEAD_M; the extra also widens it behind (a GPS jump back).
    const extra = Number.isFinite(ahead) ? Math.max(0, ahead - MATCH_AHEAD_M) : 0;
    const lo = Number.isFinite(near) ? near - MATCH_BACK_M - extra : -Infinity, hi = Number.isFinite(near) ? near + MATCH_AHEAD_M + extra : Infinity;
    let best = { along: Number.isFinite(near) ? near : 0, off: Infinity };
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] < lo || cum[i - 1] > hi) continue;
      const ax = (pts[i - 1][1] - ll[1]) * kx, ay = pts[i - 1][0] - ll[0];
      const bx = (pts[i][1] - ll[1]) * kx, by = pts[i][0] - ll[0];
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      let t = L2 ? -(ax * dx + ay * dy) / L2 : 0;
      t = Math.max(0, Math.min(1, t));
      // Clamp to the window inside long segments too (the loop's return leg is one long line).
      const seg = cum[i] - cum[i - 1];
      if (seg > 0) t = Math.max((lo - cum[i - 1]) / seg, Math.min((hi - cum[i - 1]) / seg, t, 1), 0);
      const ex = ax + t * dx, ey = ay + t * dy, d = Math.sqrt(ex * ex + ey * ey) * 111320;
      const along = cum[i - 1] + t * seg;
      // Two parts of the route equally close (a road driven twice): keep the one nearest the last match.
      if (d < best.off - 0.5 || (d <= best.off + 0.5 && Number.isFinite(near) && Math.abs(along - near) < Math.abs(best.along - near)))
        best = { along, off: d };
    }
    return best;
  }
  function fmtDist(m) {
    const ft = m * 3.281;
    if (ft < 30) return 'Now';
    if (ft < 1000) return Math.max(50, Math.round(ft / 50) * 50) + ' ft';
    const mi = m / 1609.34;
    return (mi < 10 ? mi.toFixed(1) : Math.round(mi)) + ' mi';
  }
  function phrase(step, m) {
    const d = fmtDist(m);
    const t = step.text.charAt(0).toLowerCase() + step.text.slice(1);
    return d === 'Now' ? step.text : `In ${d}, ${t}`;
  }
  const angDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  // A reversal on one street (down a dead end and back) is one name, so it used to vanish into
  // "Continue". Split it so the rider gets a U-turn step (Calle del Oro / Del Oro Court, build 43).
  function splitReversals(groups) {
    const out = [];
    for (const g of groups) {
      const p = g.points;
      let start = 0, prev = null;
      for (let i = 1; i < p.length; i++) {
        if (hav(p[i - 1], p[i]) < 8) continue;
        const b = bearing(p[i - 1], p[i]);
        if (prev != null && angDiff(prev, b) >= 150) {
          const chunk = p.slice(start, i);
          if (chunk.length >= 2) out.push({ name: g.name, points: chunk });
          start = i - 1;
        }
        prev = b;
      }
      const rest = p.slice(start);
      if (rest.length >= 2) out.push({ name: g.name, points: rest });
      else if (rest.length === 1 && out.length && out[out.length - 1].name === g.name) out[out.length - 1].points.push(rest[0]);
    }
    return out;
  }
  // Sharp bends (>=50 deg) inside a merged Cart path or unnamed run would otherwise be swallowed
  // because the path name did not change. Split at the bend peak so buildSteps emits a turn prompt.
  const PATH_BEND_DEG = 50, PATH_BEND_SPACING_M = 40;
  function splitPathBends(groups) {
    const out = [];
    for (const g of groups) {
      if (!isPathName(g.name) || g.points.length < 3) { out.push(g); continue; }
      const p = g.points;
      const cum = [0];
      for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + hav(p[i - 1], p[i]));
      const splits = [];
      let lastSplitAt = -Infinity;
      for (let i = 1; i < p.length - 1; i++) {
        if (cum[i] < 15 || cum[p.length - 1] - cum[i] < 15) continue;
        if (cum[i] - lastSplitAt < PATH_BEND_SPACING_M) continue;
        const bin = bearing(probe(p, i, -1, 15), p[i]);
        const bout = bearing(p[i], probe(p, i, 1, 15));
        const delta = Math.abs(((bout - bin + 540) % 360) - 180);
        if (delta < PATH_BEND_DEG || delta >= 150) continue;
        // Pick the sharpest vertex within a local 15 m window so the split lands on the corner.
        let bestI = i, bestD = delta;
        for (let j = i + 1; j < p.length - 1 && cum[j] - cum[i] <= 15; j++) {
          const dj = Math.abs(((bearing(p[j], probe(p, j, 1, 15)) - bearing(probe(p, j, -1, 15), p[j]) + 540) % 360) - 180);
          if (dj > bestD && dj < 150) { bestD = dj; bestI = j; }
        }
        splits.push(bestI);
        lastSplitAt = cum[bestI];
        i = bestI;
      }
      if (!splits.length) { out.push(g); continue; }
      let start = 0;
      for (const idx of splits) {
        const chunk = p.slice(start, idx + 1);
        if (chunk.length >= 2) out.push({ name: g.name, points: chunk });
        start = idx;
      }
      const rest = p.slice(start);
      if (rest.length >= 2) out.push({ name: g.name, points: rest });
    }
    return out;
  }
  // fix: {course, speed} from the GPS (optional). Before t451u a step counted as done 8 m BEFORE its turn.
  function passed(s, along, fix) {
    if (along < s.at + PAST_M) return false;
    if (along >= s.at + SURE_M || s.outBrg == null) return true;
    const c = fix && fix.course, v = fix && fix.speed;
    if (!Number.isFinite(c) || c < 0 || (Number.isFinite(v) && v < 1)) return false;
    return angDiff(c, s.outBrg) <= TURN_HEADING_DEG;
  }
  // State for one live position. offCount carries across fixes (2 off fixes in a row = reroute).
  function status(route, ll, prev, fix) {
    // Off the route, keep the last matched point (where you left it) instead of jumping to wherever is nearest.
    const near = prev && Number.isFinite(prev.matched) ? prev.matched : undefined;
    // The window ahead also grows by how far you moved since the last fix (a GPS gap, a fast stretch):
    // you cannot have advanced along the route much more than you travelled.
    const moved = prev && prev.ll ? hav(prev.ll, ll) : 0;
    const pr = project(route, ll, near, MATCH_AHEAD_M + 2 * moved);
    const matched = pr.off <= OFF_ROUTE_M ? pr.along : (near != null ? near : pr.along);
    const offCount = pr.off > OFF_ROUTE_M ? ((prev && prev.offCount) || 0) + 1 : 0;
    const remaining = Math.max(0, route.total - pr.along);
    const arrived = remaining < ARRIVE_M && pr.off < OFF_ROUTE_M + 15;
    let idx = route.steps.findIndex((s, i) => i > 0 && (s.kind === 'arrive' || !passed(s, pr.along, fix)));
    if (idx < 0) idx = route.steps.length - 1;
    const next = route.steps[idx];
    const toNext = Math.max(0, next.at - pr.along);
    return { ll, along: pr.along, matched, off: pr.off, offCount, offRoute: offCount >= 2, arrived, idx, next, toNext, remaining,
      text: arrived ? route.steps[route.steps.length - 1].text : phrase(next, toNext) };
  }
  // 25 ft in any direction from where guidance started (or the first fix after that).
  const ENGAGE_M = 25 * 0.3048;
  function pastEngage(origin, ll) {
    return !!(origin && ll && Number.isFinite(origin[0]) && Number.isFinite(ll[0]) && hav(origin, ll) > ENGAGE_M);
  }
  const api = { OFF_ROUTE_M, MATCH_BACK_M, MATCH_AHEAD_M, ARRIVE_M, ENGAGE_M, PAST_M, SURE_M, TURN_HEADING_DEG, cleanName, passed, pastEngage, hav, bearing, turnType, buildSteps, project, status, fmtDist, phrase };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.GCMNav = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
