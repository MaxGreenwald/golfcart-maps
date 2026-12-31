"""Hilton Head / Bluffton (hhi): Beaufort County Engineering speed confirmations, Dec 8 2026.

Beaufort County Engineering (Kevin Sullivan), email Dec 8 2026:
- Foreman Hill Road 25 mph, confirmed. Now cited as county-verified (25, 'v').
- Buckingham Plantation Drive 25 mph, confirmed. Now cited as county-verified (25, 'v').
- Bluffton Parkway "toggles back and forth between 45 mph and 35 mph mostly".

Beaufort County Engineering (Kevin Sullivan, AICP, Transportation Planner), email Dec 9 2026, on Bluffton Parkway:
"Coming from HHI. Like 2 miles from 278 it turns to 35 MP and pretty much stays 35 until Buckwalter Parkway..
 Coming from SC 1709, it is 45 mph immediately all the way to Buckwalter Pkwy."
- SC 170 end to the north Buckwalter Parkway junction: 45 mph, closed (red-only citation change).
- South Buckwalter Parkway junction east to about 2 mi from US 278: 35 mph, open for street-legal carts.
- The roughly 2 mi nearest US 278: no speed given, stays closed.
- School Road on Daufuskie Island: no information (outside his area). Left unchanged at 25 mph, noted as unconfirmed.
Config and notes: research/regions/hhi.json (speed_names, unverified)."""
import json, os, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _env import need_node  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HHI = os.path.join(ROOT, "public", "data", "hhi")
CITE = "Beaufort County Engineering (Kevin Sullivan), email Dec 8 2026"

IDX = json.load(open(os.path.join(HHI, "index.json")))
NAMES, SOURCES = IDX["names"], IDX["sources"]
SEGS = [s for t in IDX["meta"]["tiles"] for s in json.load(open(os.path.join(HHI, "tiles", t + ".json")))]
CFG = json.load(open(os.path.join(ROOT, "research", "regions", "hhi.json")))


def named(name):
    return [s for s in SEGS if NAMES[s[0]] == name]


def label(s):
    return SOURCES[s[8]][1] if len(s) > 8 else ""


def daufuskie_school_road():
    # Daufuskie Island is the south-west of the region (around 32.105, -80.878); the other School Road is near -80.73, 32.22.
    return [s for s in named("School Road") if s[7][0][0] < -80.85 and s[7][0][1] < 32.13]


DEC9_BOUNDARY = {(-80.83437, 32.24525), (-80.83444, 32.24514)}   # one node per carriageway, about 2.02 mi from US 278
CITE9 = "Beaufort County Engineering (Kevin Sullivan, AICP, Transportation Planner), email Dec 9 2026"


def bp_zones():
    """Split Bluffton Parkway into Kevin's Dec 9 zones by graph distance from the US 278 end (east end of the parkway).
    A = the western piece (SC 170 to the north Buckwalter Parkway junction), not joined to the eastern piece in our data."""
    import heapq
    bp = named("Bluffton Parkway")
    pos = {}
    adj = {}
    for s in bp:
        pos[s[5]] = tuple(s[7][0]); pos[s[6]] = tuple(s[7][-1])
    bpn = set(pos)
    for s in bp:
        L = _len(s[7]); adj.setdefault(s[5], []).append((s[6], L)); adj.setdefault(s[6], []).append((s[5], L))
    # Cross-overs and intersection connectors (for example across SC 46) join the divided carriageways through other roads.
    oadj = {}
    for s in SEGS:
        if NAMES[s[0]] == "Bluffton Parkway":
            continue
        L = _len(s[7]); oadj.setdefault(s[5], []).append((s[6], L)); oadj.setdefault(s[6], []).append((s[5], L))
    for n in bpn:
        d = {n: 0.0}; pq = [(0.0, n)]
        while pq:
            dd, u = heapq.heappop(pq)
            if dd > d[u]:
                continue
            for v, L in oadj.get(u, []):
                if dd + L <= 150 and dd + L < d.get(v, 1e18):
                    d[v] = dd + L; heapq.heappush(pq, (dd + L, v))
        for v, dd in d.items():
            if v in bpn and v != n:
                adj.setdefault(n, []).append((v, dd))
    east = max(pos, key=lambda n: pos[n][0])
    dist = {east: 0.0}; pq = [(0.0, east)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]:
            continue
        for v, L in adj.get(u, []):
            if d + L < dist.get(v, 1e18):
                dist[v] = d + L; heapq.heappush(pq, (d + L, v))
    boundary = {n for n in pos if (round(pos[n][0], 5), round(pos[n][1], 5)) in DEC9_BOUNDARY}
    assert len(boundary) == 2, boundary
    out = {"A": [], "B": [], "C": []}
    for s in bp:
        a, b = s[5], s[6]
        if a not in dist and b not in dist:
            out["A"].append(s); continue
        if a in boundary or b in boundary:
            other = b if a in boundary else a
            out["B" if dist.get(other, 0) > dist[a if a in boundary else b] + 1 else "C"].append(s); continue
        lo = min(dist[n] for n in (a, b) if n in dist)
        out["B" if lo >= 2.0 * 1609.34 else "C"].append(s)
    return out


def _len(c):
    import math
    return sum(math.hypot((c[k + 1][0] - c[k][0]) * 111320 * math.cos(math.radians(c[k][1])), (c[k + 1][1] - c[k][1]) * 110540)
               for k in range(len(c) - 1))


class BeaufortSpeedsDec8(unittest.TestCase):
    def test_foreman_hill_confirmed_25(self):
        segs = named("Foreman Hill Road")
        self.assertTrue(segs)
        self.assertEqual({(s[2], s[3]) for s in segs}, {(25, "v")})
        for s in segs:
            self.assertIn(CITE, label(s))

    def test_buckingham_plantation_confirmed_25(self):
        segs = named("Buckingham Plantation Drive")
        self.assertTrue(segs)
        self.assertEqual({(s[2], s[3]) for s in segs}, {(25, "v")})
        for s in segs:
            self.assertIn(CITE, label(s))

    def test_bluffton_parkway_dec9_zones(self):
        # Beaufort County Engineering (Kevin Sullivan, AICP, Transportation Planner), email Dec 9 2026:
        # "Coming from HHI. Like 2 miles from 278 it turns to 35 MP and pretty much stays 35 until Buckwalter Parkway..
        #  Coming from SC 1709, it is 45 mph immediately all the way to Buckwalter Pkwy."
        # A: SC 170 end to the north Buckwalter Parkway junction: 45, closed.
        # B: south Buckwalter Parkway junction east to the nodes about 2.02 mi from US 278: 35, open (street-legal carts).
        # C: the roughly 2 mi nearest US 278: no speed from him, stays closed (45 or unknown).
        zones = bp_zones()
        self.assertEqual(len(zones["A"]), 24)
        for s in zones["A"]:
            self.assertEqual((s[2], s[3]), (45, "v"))
            self.assertIn(CITE9, label(s))
        self.assertEqual(len(zones["B"]), 60)
        for s in zones["B"]:
            self.assertEqual((s[2], s[3]), (35, "v"))
            self.assertIn(CITE9, label(s))
        self.assertGreater(len(zones["C"]), 10)
        for s in zones["C"]:
            self.assertIn(s[2], (45, 99))
            self.assertNotIn(CITE9, label(s))
        notes = [n for n in CFG.get("unverified", []) if n.startswith("Bluffton Parkway:")]
        self.assertEqual(len(notes), 1)
        self.assertIn(CITE9, notes[0])
        self.assertIn("SC 1709", notes[0])

    def test_daufuskie_school_road_unchanged_and_noted(self):
        segs = daufuskie_school_road()
        self.assertTrue(segs)
        self.assertEqual({s[2] for s in segs}, {25})
        notes = [n for n in CFG.get("unverified", []) if "School Road on Daufuskie Island" in n]
        self.assertEqual(len(notes), 1)
        self.assertIn(CITE, notes[0])

    def test_no_em_dash_in_new_notes(self):
        text = json.dumps(CFG, ensure_ascii=False) + json.dumps(SOURCES, ensure_ascii=False)
        self.assertNotIn("\u2014", text)


class BeaufortRouteChecks(unittest.TestCase):
    @need_node(sqlite=False)
    def test_node_route_checks(self):
        # Runs tests/hhi_bluffton_parkway_routes.test.mjs (cross streets still cross Bluffton Parkway).
        import subprocess
        r = subprocess.run(["node", "--test", os.path.join(ROOT, "tests", "hhi_bluffton_parkway_routes.test.mjs")],
                           capture_output=True, text=True, timeout=180)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
