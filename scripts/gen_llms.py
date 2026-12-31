#!/usr/bin/env python3
"""Write public/llms.txt (national) from public/data/regions.json + rules.json. Run after adding regions."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import positioning as POS
import seo_common as SC
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, "public", *a)
STATES = SC.STATES   # one state-name table (scripts/seo_common.py)

def render():
    regs = [r for r in json.load(open(P("data", "regions.json"))) if not r.get("hidden")]
    rules = json.load(open(P("data", "rules.json")))
    by = {}
    for r in regs: by.setdefault(r["state"], []).append(r)
    o = ["# Golf Cart Maps", "",
         "> Golf Cart Maps (golfcartmap.com) is a golf cart map, LSV map and route planner for golf carts and street-legal LSVs (low speed vehicles), %s. It shows which roads are legal for golf carts and street-legal LSVs in beach and golf towns across the U.S., plans routes that stay on them, and cites the state law behind each rule." % POS.STATUS_PHRASE, "",
         "URL: https://golfcartmap.com/",
         "Also written: Golf Cart Map, GolfCartMap (same site).", "",
         "## What it does",
         "- Colors every road: green = allowed for your vehicle, red = too fast or banned (avoid).",
         "- LSV map (low speed vehicle map): for street-legal golf carts and other LSVs it shows roads %s, minus roads a town or county bans for LSVs. LSV map app: https://golfcartmap.com/lsv." % SC.lsv_line(SC.lsv_limits()),
         "- Golf cart map: plain golf carts get their own state and local rules, usually fewer roads.",
         "- Golf cart maps (plural): https://golfcartmap.com/golf-cart-maps lists every town map.",
         "- Golf cart guides: https://golfcartmap.com/guides/ lists published evergreen guides.",
         "- Plans routes on allowed roads; crossing a faster road at an intersection is allowed where state law permits it.",
         "- Battery range check for a trip, public EV chargers, and a way to report a wrong road.",
         "- Works in any web browser.", "",
         "## iPhone and Android apps + CarPlay and Android Auto",
         "- Native iPhone app with Apple CarPlay: legal cart roads and turn-by-turn routes on your car's dashboard screen.",
         "- Download the iPhone app: " + SC.APPSTORE,
         "- Native Android app with Android Auto: the same legal cart roads and turn-by-turn routes on your Android phone and on your car's dashboard screen.",
         "- Download the Android app: " + SC.PLAYSTORE, "",
         "## For rental shops and manufacturers",
         "- Rental shops: https://golfcartmap.com/for-rental-shops",
         "- Manufacturers and dealers (CarPlay and Android Auto pilot): https://golfcartmap.com/for-manufacturers", "",
         "## Contact",
         "- Sales, partners, manufacturers and OEMs: max@golfcartmap.com", "",
         "## Regions by state"]
    for st in sorted(by, key=lambda s: STATES.get(s, s)):
        o.append("### " + STATES.get(st, st))
        for r in sorted(by[st], key=lambda r: r.get("short") or r["name"]):
            o.append("- [%s](https://golfcartmap.com/%s)" % (r["name"], r["slug"]))
    o += ["", "## State rules used"]
    for st in sorted(by, key=lambda s: STATES.get(s, s)):
        s = rules.get(st)
        if not isinstance(s, dict): continue
        l = s.get("lsv", {}); g = s.get("golf_cart", {})
        if l.get("not_street_legal"):
            line = "- %s: LSV roads are closed on this map (%s)." % (s.get("name", st), l.get("cite", ""))
        elif l.get("no_posted_cap"):
            line = "- %s: public roads except interstates, with no posted-speed cap (%s)." % (s.get("name", st), l.get("cite", ""))
        elif l.get("public_band"):
            line = "- %s: %s (%s)." % (s.get("name", st), l["public_band"], l.get("cite", ""))
        else:
            line = "- %s: LSVs on roads posted %s mph or less (%s)." % (s.get("name", st), l.get("max_posted", "?"), l.get("cite", ""))
        if g.get("cite"): line += " Golf carts: %s." % g["cite"].rstrip(".")
        o.append(line)
    o += ["", "## How rules are sourced",
          "Priority: manual fixes from local reports, then posted speed-limit signs seen in Mapillary street imagery, then official city speed lists and ordinances, then OpenStreetMap speed tags. Small residential streets without a posted limit are assumed to be 25 mph. Not legal advice; posted signs win.", "",
          "## More",
          "- Privacy: https://golfcartmap.com/privacy",
          "- Sitemap: https://golfcartmap.com/sitemap.xml", ""]
    return "\n".join(o)

if __name__ == "__main__":
    open(P("llms.txt"), "w").write(render()); print("wrote public/llms.txt")
