"""Galveston road fixes from Mark Searcy (Mark's Karts), call with Max Dec 8 2026.

Source in every changed label: "Mark Searcy, Mark's Karts, call with Max Dec 8 2026". Each fix is also checked against the
City of Galveston Code (research/galveston_ordinance/) and the label says where the city text agrees or disagrees.

1. Galveston has no separate LSV rule: golf carts and LSVs use the same roads (region.rule.carts_same_as_lsv, roadrule.js modeRule).
2. 45th Street is legal (30 mph city default, Sec. 34-56).
3. West end: 7 Mile, and 7 1/2 and 8 Mile south of FM 3005, are legal. The stretches the city code lists at 45 mph
   (7 1/2 Mile and 8 Mile to Termini Road, 9 and 10 Mile north of Stewart Road, Sec. 34-59(b)) are green too, per Max t672u
   ("trust mark, whatever he says update").
4. Stewart Road is red from 85th St west to the cross street 0.58 mi east of 99th St and green on both sides of that stretch.
"""
import glob, json, math, os, re, shutil, subprocess, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _env import need_node  # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
MARK = "Mark Searcy, Mark's Karts, call with Max Dec 8 2026"


def J(p):
    return json.load(open(os.path.join(ROOT, p)))


IDX = J("public/data/galveston/index.json")
NAMES, SOURCES = IDX["names"], IDX["sources"]
SEGS = [s for f in sorted(glob.glob(os.path.join(ROOT, "public/data/galveston/tiles/*.json"))) for s in json.load(open(f))]
REGS = J("public/data/regions.json")
CFG = J("research/regions/galveston.json")
CAP = J("public/data/rules.json")["TX"]["lsv"]["max_posted"]


def name(s):
    return NAMES[s[0]]


def label(s):
    return SOURCES[s[8]][1] if len(s) > 8 else ""


def legal(s):
    """Mirror of public/roadrule.js cls() for the LSV rule in Texas (0/1 allowed, 3 forbidden)."""
    if s[3] == "c":
        return True
    if len(s) > 9 and s[9] == 1 and re.match("motorway|trunk|primary", s[1]):
        return False
    return s[2] is not None and s[2] <= CAP


def miles(s):
    return sum(math.hypot((b[0] - a[0]) * math.cos(math.radians(a[1])) * 69.17, (b[1] - a[1]) * 69.17) for a, b in zip(s[7], s[7][1:]))


def mid_lon(s):
    return (s[7][0][0] + s[7][-1][0]) / 2


def pick(rx, **k):
    out = [s for s in SEGS if re.search(rx, name(s))
           and k.get("lon_min", -180) < mid_lon(s) < k.get("lon_max", 180)
           and k.get("lat_min", -90) < (s[7][0][1] + s[7][-1][1]) / 2 < k.get("lat_max", 90)]
    assert out, rx
    return out


class SameRule(unittest.TestCase):
    NODE = shutil.which("node")

    def test_region_flag_is_galveston_only(self):
        self.assertEqual([r["id"] for r in REGS if (r.get("rule") or {}).get("carts_same_as_lsv")], ["galveston"])
        rule = next(r for r in REGS if r["id"] == "galveston")["rule"]
        self.assertIn("Sec. 34-202", rule["cite"])
        self.assertIn("galvestontx.gov", rule["url"])
        self.assertNotIn("\u2014", rule["cite"])

    @need_node(sqlite=False)
    def test_golf_cart_and_lsv_classify_every_galveston_segment_the_same(self):
        js = """
const R=require(process.argv[1]),fs=require('fs');
const rules=JSON.parse(fs.readFileSync(process.argv[2])),regs=JSON.parse(fs.readFileSync(process.argv[3])),segs=JSON.parse(fs.readFileSync(0));
const g=regs.find(r=>r.id==='galveston');
const cart=R.modeRule(rules,g,'golf_cart'),lsv=R.modeRule(rules,g,'lsv');
const bad=[];let red=0;
segs.forEach((s,i)=>{const a=R.cls(s,cart),b=R.cls(s,lsv);if(a!==b)bad.push(i);if(a===3)red++});
// a town outside Texas keeps the 25 mph golf cart cap, so the switch still matters there (all of Texas is same-rule since carts_same_as_lsv on TX)
const sp=regs.find(r=>r.id==='myrtle'),spCart=R.modeRule(rules,sp,'golf_cart').max_posted;
console.log(JSON.stringify({bad:bad.length,red,total:segs.length,cart:cart.max_posted,lsv:lsv.max_posted,veh:[cart.veh,lsv.veh],spCart}));
"""
        r = subprocess.run([self.NODE, "-e", js, os.path.join(ROOT, "public/roadrule.js"), os.path.join(ROOT, "public/data/rules.json"),
                            os.path.join(ROOT, "public/data/regions.json")], input=json.dumps(SEGS), capture_output=True, text=True, check=True)
        o = json.loads(r.stdout)
        self.assertEqual(o["bad"], 0)
        self.assertEqual((o["cart"], o["lsv"]), (35, 35))
        self.assertEqual(o["veh"], ["golf_cart", "lsv"])
        self.assertGreater(o["total"], 13000)
        self.assertGreater(o["red"], 1000)
        self.assertEqual(o["spCart"], 25)

    def test_no_cart_only_ban_flags_in_galveston(self):
        self.assertEqual([s for s in SEGS if len(s) > 9 and s[9] == 4], [])
        self.assertNotIn("cart_only_bans", CFG)


class FortyFifthStreet(unittest.TestCase):
    def test_every_45th_street_piece_is_green_and_sourced(self):
        s = pick(r"^45th Street$")
        self.assertGreater(sum(map(miles, s)), 1.5)
        self.assertEqual([(x[2], x[3]) for x in s if not legal(x)], [])
        self.assertTrue(all((x[2], x[3]) == (30, "v") for x in s))
        for x in s:
            self.assertIn("Sec. 34-56", label(x))
            self.assertIn(MARK, label(x))


class WestEnd(unittest.TestCase):
    def test_7_mile_road_green(self):
        s = pick(r"^7 Mile Road$")
        self.assertGreater(sum(map(miles, s)), 0.3)
        self.assertEqual([x for x in s if not legal(x)], [])
        self.assertTrue(all(x[3] == "v" and MARK in label(x) for x in s))

    def test_half_mile_and_8_mile_south_of_fm3005_green(self):
        for rx, lat_max in ((r"^7 \u00bd Mile Road$", 29.2399), (r"^8 Mile Road$", 29.2376)):
            s = pick(rx, lat_max=lat_max)
            self.assertEqual([x for x in s if not legal(x)], [], rx)
            self.assertTrue(all((x[2], x[3]) == (30, "v") and MARK in label(x) for x in s), rx)

    def test_stretches_the_city_code_lists_at_45_are_green_per_mark(self):
        """Max t672u (Dec 8 2026): "trust mark, whatever he says update". 7 1/2, 8, 9 and 10 Mile Rd north stretches are green."""
        cases = ((r"^7 \u00bd Mile Road$", 29.2399, 90, "34-59(b)(7)"), (r"^8 Mile Road$", 29.2376, 29.2412, "34-59(b)(8)"))
        for rx, lat_min, lat_max, sec in cases:
            s = [x for x in pick(rx, lat_min=lat_min, lat_max=lat_max) if x[1] == "tertiary" and mid_lon(x) > -94.8885 and (x[7][0][1] + x[7][-1][1]) / 2 < 29.2412]
            self.assertTrue(s, rx)
            self.assertEqual([x for x in s if not legal(x)], [], rx)
            for x in s:
                self.assertIn(sec, label(x))
                self.assertIn("Source: " + MARK, label(x))
                self.assertIn("Max t672u", label(x))
        for rx, lat_min, sec in ((r"^9 Mile Road$", 29.2332, "34-59(b)(9)"), (r"^10 Mile Road$", 29.2277, "34-59(b)(10)")):
            s = pick(rx, lat_min=lat_min)
            self.assertTrue(s, rx)
            self.assertEqual([x for x in s if not legal(x)], [], rx)
            self.assertTrue(all(x[2] == 30 and sec in label(x) and "Source: " + MARK in label(x) and "Max t672u" in label(x) for x in s), rx)

    def test_no_red_side_street_on_the_west_end_beyond_the_listed_roads(self):
        """Every red road west of 99th St is FM 3005, Park Road 66, the toll bridge, a link ramp, or one of the 45 mph Mile Road stretches above."""
        allowed = re.compile(r"Termini|San Luis Pass|^Seawall Boulevard$|^Park Road 66$|^(7 \u00bd|8|9|10|13) Mile Road$|^$")
        bad = {name(s) for s in SEGS if mid_lon(s) < -94.866 and (s[7][0][1] + s[7][-1][1]) / 2 < 29.265 and not legal(s) and not allowed.search(name(s))}
        self.assertEqual(bad, set())


class StewartRoad(unittest.TestCase):
    EAST_OF_STRETCH = -94.8499      # 85th St and Stewart Rd is -94.85009
    WEST_OF_STRETCH = -94.85619     # cross street 0.577 mi east of 99th St (-94.86567)

    def stretch(self):
        return [s for s in pick(r"^Stewart Road$", lat_min=29.25, lat_max=29.258) if self.WEST_OF_STRETCH <= mid_lon(s) <= self.EAST_OF_STRETCH]

    def test_red_from_85th_west_to_half_mile_east_of_99th(self):
        s = self.stretch()
        self.assertTrue(s)
        self.assertEqual([x for x in s if legal(x)], [])
        self.assertAlmostEqual(sum(map(miles, s)), 0.41, delta=0.03)
        for x in s:
            self.assertEqual((x[2], x[3]), (45, "v"))
            self.assertIn("34-59(b)(5)", label(x))
            self.assertIn(MARK, label(x))
        self.assertAlmostEqual(min(p[0] for x in s for p in x[7]), self.WEST_OF_STRETCH, delta=0.0002)
        self.assertAlmostEqual(max(p[0] for x in s for p in x[7]), -94.85009, delta=0.0002)

    def test_green_on_both_sides(self):
        east = pick(r"^Stewart Road$", lat_min=29.2545, lat_max=29.2780, lon_min=self.EAST_OF_STRETCH, lon_max=-94.8305)
        west = pick(r"^Stewart Road$", lat_min=29.2, lat_max=29.2545, lon_max=self.WEST_OF_STRETCH - 0.0001)
        for side, s in (("east", east), ("west", west)):
            self.assertGreater(sum(map(miles, s)), 0.5, side)
            self.assertEqual([(x[2], x[3], mid_lon(x)) for x in s if not legal(x)], [], side)
        self.assertGreater(max(sum(map(miles, [x])) for x in west), 0.5)   # the 0.58 mi block just west of the stretch is one green segment

    def test_config_has_one_segment_speed_with_the_call_cited(self):
        ss = CFG["segment_speeds"]
        self.assertEqual(len(ss), 1)
        self.assertIn(MARK, ss[0]["label"])
        self.assertIn("galvestontx.gov", ss[0]["url"])
        self.assertNotIn("\u2014", ss[0]["label"])


class ConfigLabels(unittest.TestCase):
    def test_every_mark_label_cites_a_section_and_has_no_em_dash(self):
        mark = [o for k in ("speed_names", "overrides", "segment_speeds") for o in CFG[k] if "Mark Searcy" in o["label"]]
        self.assertEqual(len(mark), 1 + 4 + 2 + 2 + 1 + 2)   # + 9 and 10 Mile north stretches (Max t672u)
        for o in mark:
            self.assertRegex(o["label"], r"Sec\. 34-\d+")
            self.assertIn(MARK, o["label"])
            self.assertIn("galvestontx.gov", o["url"])
            self.assertNotIn("\u2014", o["label"])
            self.assertRegex(o["label"], r"Agrees with|Disagrees with|disagrees about|Source: Mark Searcy")


if __name__ == "__main__":
    unittest.main()
