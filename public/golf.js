// Golf course helpers: one free sample course per town, unlock checks, and map ids.
(function (root) {
  const CONFIRMED = { allowed: 1, fleet_only: 1, private_members_only: 1 };

  function confirmed(course) {
    return !!(course && CONFIRMED[course.personal_cart_policy]);
  }

  function mappedIds(maps) {
    if (!maps || typeof maps !== 'object') return [];
    if (Array.isArray(maps.mapped)) return maps.mapped.filter(id => typeof id === 'string');
    const courses = maps.courses;
    if (!courses || typeof courses !== 'object' || Array.isArray(courses)) return [];
    return Object.keys(courses);
  }

  function ringPts(ring) {
    if (!Array.isArray(ring) || !ring.length) return [];
    if (Array.isArray(ring[0])) return ring.filter(p => Array.isArray(p) && p.length >= 2);
    const out = [];
    for (let i = 0; i + 1 < ring.length; i += 2) out.push([+ring[i], +ring[i + 1]]);
    return out;
  }

  function holeInfo(hole) {
    if (Array.isArray(hole)) return { n: hole[0], par: hole[1] || null, pts: ringPts(hole[2] || []) };
    if (hole && typeof hole === 'object') return { n: hole.n, par: hole.par || null, pts: ringPts(hole.pts || []) };
    return null;
  }

  function hasGeometry(feat) {
    if (!feat || typeof feat !== 'object') return false;
    return !!(
      (feat.holes && feat.holes.length) || (feat.h && feat.h.length) ||
      (feat.greens && feat.greens.length) || (feat.g && feat.g.length) ||
      (feat.fairways && feat.fairways.length) || (feat.f && feat.f.length) ||
      (feat.paths && feat.paths.length) || (feat.p && feat.p.length)
    );
  }

  function courseFeat(feat) {
    if (!feat) return null;
    return {
      bbox: feat.bbox || feat.b || null,
      holes: (feat.holes || feat.h || []).map(holeInfo).filter(Boolean),
      greens: (feat.greens || feat.g || []).map(ringPts),
      fairways: (feat.fairways || feat.f || []).map(ringPts),
      paths: (feat.paths || feat.p || []).map(ringPts),
    };
  }

  function sampleId(courses, mapped) {
    const list = (courses || []).filter(c => c && c.id);
    if (!list.length) return null;
    const mappedSet = new Set(mapped || []);
    let best = list[0];
    let bestScore = -1;
    for (const course of list) {
      const score = (confirmed(course) ? 2 : 0) + (mappedSet.has(course.id) ? 1 : 0);
      if (score > bestScore) {
        best = course;
        bestScore = score;
      }
    }
    return best.id;
  }

  function courseOpen(course, sample, mapOpen) {
    if (mapOpen) return true;
    return !!(course && sample && course.id === sample);
  }

  function mapOpenNow() {
    try { return !!(root.PAY && root.PAY.mapOpen && root.PAY.mapOpen()); } catch (_) { return false; }
  }

  const api = { confirmed, mappedIds, hasGeometry, sampleId, courseOpen, mapOpenNow, ringPts, holeInfo, courseFeat };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GCMGolf = api;
})(typeof window !== 'undefined' ? window : globalThis);
