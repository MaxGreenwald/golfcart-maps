"""Town-page profiles for the regions added around Evolution dealers (Dec 16 2026). Imported by gen_town_pages.py.
Every rule line carries its official source; the same sources are in research/regions/<id>.json."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "research"))
import evolution_regions_setup as S
import evolution_regions_batch4 as B4
P, T, RID = {}, [], {}

# Roads to avoid, one entry per road the town ordinance names (Gary GTM review, Dec 16 2026).
BAN_ROADS = {
 "lakeway": [(n, "No golf carts or NEVs, except to cross", True) for n in (
     "Lakeway Drive (Lakeway Boulevard to Cross Creek)", "Lohmans Spur (RM 620 to Lohmans Crossing)", "Serene Hills Drive",
     "Bee Creek Road", "Flint Rock Road", "SH 71", "RM 620")],
 "katy": [(n, "No golf carts or NEVs", True) for n in (
     "Avenue D", "Highway 90", "Morton Road", "Kingsland Boulevard", "Franz Road (Katyland Drive to Scott Ranch Road)",
     "Katyland Drive", "Katy Hockley Cut-Off", "Katy Hockley Road", "Katy Mills Circle")],
}
# Local rules rows that name banned streets but are not applied as map bans: list the named streets on the guide too.
NAMED_BANS = {
 "tomball": [(n, "No golf carts, except to cross", True) for n in (
     "Tomball Parkway", "SH 249", "Main Street", "FM 2978", "Hufsmith-Kohrville Road", "FM 2920")],
 "beaufortnc": [(n, "No golf carts", False) for n in (
     "Highway 70", "Highway 101", "Live Oak Street north of Cedar Street", "Carraway Drive", "Turner Street north of Pine Street")],
}
DAY = S.DAY

TXLSV = ("LSV roads", "A registered neighborhood electric vehicle may use a road posted 45 mph or less and may not travel faster than 35 mph. This map plans on 35 mph or less.", "Tex. Transp. Code 551.303", S.TX303)
TXGC = ("Golf carts", "Outside a master-planned community or a beach, a golf cart may use a road posted 35 mph or less only in daytime within 5 miles of where it is parked on a golf trip, or where a city or eligible county authorizes it", "Tex. Transp. Code 551.403 and 551.404", S.TX404)
FLGC = ("Golf carts", "Plain golf carts only on roads a city or county has designated and signed for carts", "F.S. 316.212", S.FL212)
FLLSV = ("LSV roads", "Registered, insured LSVs on roads posted 35 mph or less; cross faster roads only at intersections", "F.S. 316.2122", S.FL2122)
CAGC = ("Golf carts", "Golf carts on highways posted 25 mph or less in a business or residence district", "CVC 21716", S.CVC + "21716")
CALSV = ("LSV roads", "LSVs on roads posted 35 mph or less; they may cross faster roads at intersections", "CVC 21260", S.CVC + "21260")
SCGC = ("Golf carts", "Permitted golf carts on secondary roads posted 35 mph or less, in daylight, within 4 miles of the registration address, unless a town ordinance sets other hours or roads", "S.C. Code 56-2-90", S.SC)
SCLSV = ("LSV roads", "A low-speed vehicle may use a highway posted 35 mph or less and may cross a faster highway at an intersection", "S.C. Code 56-2-100", S.SC)
NCLSV = ("LSV roads", "Registered, insured LSVs on roads posted 35 mph or less; may cross faster roads at intersections", "N.C.G.S. 20-121.1", S.NCLSV)
NCGC = ("Golf carts", "Golf carts on public streets only where a town or county ordinance allows them", "N.C.G.S. 160A-300.6", S.NC160)
AZLSV = ("LSV roads", "A neighborhood electric vehicle may not use a highway posted over 35 mph, except to cross at an intersection", "A.R.S. 28-966", S.ARS966)
DELSV = ("LSV roads", "LSVs on roads posted 35 mph or less; not on dual highways outside towns except to cross", "21 Del. C. 2113A", S.DE2113)
DEGC = ("Golf carts", "Golf carts are not allowed on Delaware highways", "Delaware DMV special vehicles", S.DEDMV)
GALSV = ("LSV roads", "LSVs on roads posted 35 mph or less", "O.C.G.A. 40-6-362", S.GA362)
GAGC = ("Golf carts", "Personal transportation vehicles only where a local ordinance allows them", "O.C.G.A. 40-6-331", S.GA331)
LSV_ROW = ("yes", "Roads posted 35 mph or less", "35 mph", "Registered and insured")
RED_FAQ = "No, not on this map yet. {why} Cart paths tagged for golf carts still show."
COVER_FAQ = ("Does this map cover all of {n}?", "No. It covers a box around {n} and the nearby streets. Roads outside the box are not drawn.")

def text3(st, rid, town):
    """Batch 3 (t730u): LSVs follow the state statute; plain golf carts red (no town street list drawn)."""
    name, (lc, lu, ld), (gc, gu, gd), why = S.B3[st]
    cap = S.B3_CAP.get(st, 35)
    cap1 = lambda s: s[0].upper() + s[1:]
    lsv_row = ("yes", f"Roads posted {cap} mph or less", f"{cap} mph", "Registered and insured" + ("; Kansas law allows 40 mph, this map plans on 35" if st == "KS" else ""))
    rules = [("LSV roads", cap1(ld), lc, lu), ("Golf carts", cap1(gd), gc, gu)]
    extra = {"KS": " Kansas law allows LSVs on roads posted up to 40 mph; this map plans on 35.",
             "WA": " Washington keeps them off state highways posted over 30 mph, so numbered routes stay red.",
             "IL": " A town can open streets posted up to 35 mph by ordinance; none is drawn here.",
             "PA": " PennDOT or a town can open roads posted up to 35 mph; none is drawn here.",
             "NJ": " A town, county or NJDOT can open roads posted up to 35 mph; none is drawn here."}.get(st, "")
    if st in ("NY", "PA", "NJ", "NH"):
        a = f"Street-legal LSVs yes, plain golf carts no. In {{n}}, LSVs may use roads posted {cap} mph or less.{extra} {why}"
        gcr = ("no", "Not on public roads", "n/a", gc)
        faq = [("Can I drive a regular golf cart in {n}?", f"No. {why} Cart paths tagged for golf carts still show.")]
    else:
        a = f"Street-legal LSVs yes. Plain golf carts are red here until town rules are drawn. In {{n}}, LSVs may use roads posted {cap} mph or less.{extra} {why}"
        gcr = ("limited", "Only where the town or county allows", "n/a", "Not drawn on this map yet")
        faq = [("Can I drive a regular golf cart in {n}?", RED_FAQ.format(why=why + " The town's own rules are not drawn here."))]
    return a, gcr, lsv_row, rules, faq

# Batch 3 "Roads to avoid" crossing text where the cited statute is narrower than "crossing at intersections OK".
# crossings_ok is False so the page does not append "(crossing at intersections OK)".
B3_CROSS = {"ID": "LSVs may not cross a highway posted over 45 mph",
            "KY": "LSVs cross faster roads only at a signalized intersection"}

WA_BANNED = [("Numbered state and US routes", "No LSVs where posted over 30 mph; this map keeps the whole route red", True),
             ("Roads posted over 35 mph", "LSVs cross only, at an intersection", True)]

def text(st, rid, town):
    if rid in S.BATCH4: return B4.guide(st, rid, town)
    if rid in S.BATCH3: return text3(st, rid, town)
    loc = S.LOCAL.get(rid)
    if st == "TX":
        # Max t743u (Dec 16 2026, "texas yes"): plain golf carts use the same roads as LSVs in every Texas region.
        bans = " Streets the city bans for golf carts and NEVs stay red. Posted signs win." if rid in BAN_ROADS else \
               " Streets the town's code names as off limits are listed below. Posted signs win." if rid in NAMED_BANS else \
               " Posted signs win."
        return ("Street-legal LSVs yes, under Texas law. In {n}, a registered neighborhood electric vehicle may use roads posted 35 mph or less on this map. Plain golf carts use the same roads as LSVs on this map: roads posted 35 mph or less." + bans,
                ("yes", "Same roads as LSVs: roads posted 35 mph or less", "35 mph", "Texas treats golf carts and LSVs the same on this map"), ("yes", "Roads posted 35 mph or less", "35 mph", "Registered and insured; this map plans on 35 mph"),
                [TXLSV, TXGC], [("Can I drive a regular golf cart in {n}?", "Yes. Plain golf carts use the same roads as LSVs on this map: roads posted 35 mph or less." +
                    (" The streets the city bans for golf carts and NEVs, listed below, stay red for both." if rid in BAN_ROADS else
                     " The town's code also names streets where golf carts are not allowed, listed below." if rid in NAMED_BANS else "") +
                    " Posted signs win.")])
    if st == "FL":
        return ("Street-legal LSVs yes. Plain golf carts only on designated streets. In {n}, LSVs may use roads posted 35 mph or less. Florida allows plain golf carts only on streets a city or county has designated and signed, and no designated street list is drawn here yet.",
                ("limited", "Designated streets only", "n/a", "Street list not drawn yet"), LSV_ROW, [FLGC, FLLSV],
                [("Can I drive a regular golf cart in {n}?", "Only on streets the city or county has designated and signed. Those lists are not drawn on this map yet, so plain golf carts show red here.")])
    if st == "CA":
        return ("Yes, with the California caps. In {n}, a golf cart may use a street posted 25 mph or less in a business or residence district, and a street-legal LSV may use a road posted 35 mph or less.",
                ("yes", "Streets posted 25 mph or less", "25 mph", "Business or residence district"), LSV_ROW, [CAGC, CALSV],
                [("Can I take an LSV on a 40 mph road in {n}?", "No. California keeps LSVs on roads posted 35 mph or less. An LSV may cross a faster road at an intersection.")])
    if st == "SC":
        if rid == "yorksc":
            return ("Street-legal LSVs yes, plain golf carts no. In {n}, LSVs may use roads posted 35 mph or less. York City Council voted in August 2026 not to allow golf carts on city streets.",
                    ("no", "Not on city streets", "n/a", "City council vote, August 2026"), LSV_ROW,
                    [SCLSV, SCGC, ("City rule", "York City Council voted in August 2026 not to allow golf carts on city streets", "York City Council vote (local news report)", S.YORK)],
                    [("Can I drive a regular golf cart in {n}?", "Not on city streets. York City Council voted in August 2026 not to allow them.")])
        return ("Yes, under South Carolina law. In {n}, a permitted golf cart may use secondary roads posted 35 mph or less in daylight within 4 miles of its registration address, and an LSV may use roads posted 35 mph or less.",
                ("yes", "Secondary roads posted 35 mph or less", "35 mph", "Daylight, within 4 miles of the registration address"), LSV_ROW, [SCGC, SCLSV],
                [("Do I need a permit for a golf cart in {n}?", "Yes. South Carolina requires a golf cart permit and decal from the DMV, and the 4 mile limit applies.")])
    if st == "NC":
        return ("Street-legal LSVs yes. Plain golf carts are red on this map for now. In {n}, LSVs may use roads posted 35 mph or less. North Carolina allows plain golf carts only by town or county ordinance, and {n}'s rules are not drawn here yet.",
                ("limited", "Only where a town ordinance allows", "n/a", "Not drawn on this map yet"), LSV_ROW, [NCLSV, NCGC],
                [("Can I drive a regular golf cart in {n}?", RED_FAQ.format(why="North Carolina leaves golf carts to town and county ordinances, and those are not drawn here."))])
    if st == "AZ":
        return ("Street-legal LSVs yes. Plain golf carts are red on this map for now. In {n}, a neighborhood electric vehicle may use roads posted 35 mph or less. Town golf cart rules are not drawn here yet.",
                ("limited", "Registered and insured, where the town allows", "n/a", "Not drawn on this map yet"), LSV_ROW, [AZLSV],
                [("Can I drive a regular golf cart in {n}?", RED_FAQ.format(why="Arizona treats a golf cart on a public road as a motor vehicle that must be registered and insured, and the town's own rules are not drawn here."))])
    if st == "AL":
        return ("Street-legal LSVs yes. Plain golf carts only on designated streets. In {n}, state-approved LSVs may use city streets posted 35 mph or less. Foley designates golf cart streets posted 25 mph or less, and that list is not drawn here yet.",
                ("limited", "Designated cart streets only", "25 mph", "Permit sticker; street list not drawn yet"), LSV_ROW,
                [("LSV roads", "State-approved low-speed vehicles may use city streets posted 35 mph or less", "City of Foley (July 2026)", S.FOLEY_LSV),
                 ("Golf carts", "Golf carts only on designated cart streets, signed and posted 25 mph or less", "City of Foley", S.FOLEY_GC)],
                [("Can I drive a regular golf cart in {n}?", "Only on Foley's designated cart streets, with a city permit. That street list is not drawn on this map yet, so plain golf carts show red here.")])
    if st == "DE":
        return ("Street-legal LSVs yes, plain golf carts no. In {n}, LSVs may use roads posted 35 mph or less. Delaware does not allow golf carts on its highways.",
                ("no", "Not on public roads", "n/a", "Delaware DMV"), LSV_ROW, [DELSV, DEGC],
                [("Can I drive a regular golf cart in {n}?", "No. The Delaware DMV says golf carts are not allowed on Delaware highways.")])
    if st == "GA" and rid != "brunswickga":
        return ("Street-legal LSVs yes. Plain golf carts are red on this map for now. In {n}, LSVs may use roads posted 35 mph or less. Georgia leaves golf carts to city and county ordinances, and {n}'s rules are not drawn here yet.",
                ("limited", "Only where the city or county allows", "n/a", "Not drawn on this map yet"), LSV_ROW, [GALSV, GAGC],
                [("Can I drive a regular golf cart in {n}?", RED_FAQ.format(why="Georgia leaves golf carts to local ordinances, and the town's street rules are not drawn here."))])
    if st == "GA":
        return ("Street-legal LSVs yes. Plain golf carts are red on this map for now. In {n}, LSVs may use roads posted 35 mph or less. Brunswick regulates golf carts by city ordinance, and its street rules are not drawn here yet.",
                ("limited", "Only where the city allows", "n/a", "Not drawn on this map yet"), LSV_ROW, [GALSV, GAGC],
                [("Can I drive a regular golf cart in {n}?", RED_FAQ.format(why="Georgia leaves golf carts to local ordinances, and Brunswick's street rules are not drawn here."))])
    raise ValueError(st)

for o in S.build():
    rid, st, slug = o["rid"], o["st"], o["slug"]
    town = o["towns"][0][1]
    a, gc, lsv, rules, faq = text(st, rid, town)
    rules = list(rules)
    if o["loc"] and not any(x[3] == o["loc"][0] for x in rules):
        rules.append(("Local rules", o["loc"][1], f"{town} golf cart rules", o["loc"][0]))
    if rid in S.BATCH4:
        banned = B4.guide_bans(st, rid)
    else:
        banned = list(BAN_ROADS[rid]) if rid in BAN_ROADS else list(WA_BANNED) if (rid in S.BATCH3 and st == "WA") else [(b["label"].split(": ", 1)[-1], "No golf carts or LSVs", True) for b in o["bans"]]
        banned = banned or NAMED_BANS.get(rid, []) + [("Roads posted over 35 mph", "LSVs cross only, at an intersection", True)]
        if rid in S.BATCH3:   # Gary GTM review, Dec 17 2026: "Roads to avoid" follows the state's own LSV cap and crossing rule (guide copy only)
            banned = [(n.replace("Roads posted over 35 mph", f"Roads posted over {S.B3_CAP[st]} mph") if st in S.B3_CAP else n, r_, c) for n, r_, c in banned]
            if st in B3_CROSS:
                banned = [(n, B3_CROSS[st], False) if n == "Roads posted over 35 mph" else (n, r_, c) for n, r_, c in banned]
    P[rid] = dict(q="Can you drive a golf cart in {n}?", a=a, gc=dict(zip(("allowed", "roads", "speed_line", "notes"), gc)),
                  lsv=dict(zip(("allowed", "roads", "speed_line", "notes"), lsv)), rules=rules, banned=banned,
                  faq=list(faq) + [COVER_FAQ], sources=sorted({x[3] for x in rules}), day=B4.DAY if rid in S.BATCH4 else DAY)
    RID[slug] = rid
    for tslug, name, lat, lng in o["towns"]: T.append((slug, tslug, name, st, lat, lng))

# Per-town fixes for multi-town regions (Gary GTM review, Dec 16 2026). The LOCAL note is keyed by region, so a region with
# two towns copied one town's note and label onto the other. gen_town_pages.py calls fix_town() on each generated guide.
def fix_town(t):
    slug = t["slug"]
    loc = [r for r in t["rules"] if r["topic"] == "Local rules"]
    if slug == "weatherford" and loc:   # the Aledo Ledger article is Aledo's source, and no Weatherford golf cart source is on file
        t["rules"] = [r for r in t["rules"] if r["topic"] != "Local rules"]
        t["sources"] = sorted({r["source_url"] for r in t["rules"]})
    elif slug == "aledo" and loc:
        loc[0]["citation"] = "Aledo golf cart rules"
        loc[0]["rule"] = loc[0]["rule"].replace(" No Weatherford golf cart article was found in its code.", "")
    elif slug == "ellenton" and loc:    # the source is Manatee County Ordinance 16-027
        loc[0]["citation"] = "Manatee County golf cart rules"
    elif slug == "largo" and loc:       # Pinellas Park's page is not Largo's source, and no Largo source is on file
        t["rules"] = [r for r in t["rules"] if r["topic"] != "Local rules"]
        t["sources"] = sorted({r["source_url"] for r in t["rules"]})
    elif slug == "mesa":                # Queen Creek police guidance is not Mesa's; no Mesa source is on file
        t["rules"] = [r for r in t["rules"] if r["topic"] != "Local rules"]
        t["sources"] = sorted({r["source_url"] for r in t["rules"]})
    return t

# Wording for guides whose town code allows golf carts on qualifying streets (Max t897u, Gary GTM wording, Dec 16 2026).
# Wording only: the map road data and the plain-cart map setting are unchanged.
# Texas towns left this set on Dec 16 2026 (Max t743u, "texas yes"): their guides now say plain golf carts use the same roads as LSVs.
CODE_ALLOWS = {"chinagrove", "gilbert", "beaufortnc"}
CODE_SENTENCE = "{n}'s code allows golf carts on qualifying streets, but our map doesn't show its cart streets yet, so check posted signs."
_RED_TX = "Plain golf carts are red here for now: Texas lets a city open its streets to golf carts, and {n}'s own golf cart rules are not drawn yet."
_RED_NC = "Plain golf carts are red on this map for now."
_RED_NC_TAIL = "North Carolina allows plain golf carts only by town or county ordinance, and {n}'s rules are not drawn here yet."
_RED_AZ_TAIL = "Town golf cart rules are not drawn here yet."
_fix_town_facts = fix_town

def fix_town(t):
    t = _fix_town_facts(t)
    if t["region"] not in CODE_ALLOWS:
        return t
    a = t["answer_short"]
    n = t["name"]
    red_tx, red_nc_tail = _RED_TX.replace("{n}", n), _RED_NC_TAIL.replace("{n}", n)
    if red_tx in a:
        a = a.replace(red_tx, CODE_SENTENCE).replace('{n}', t['name'])
    elif (_RED_NC + " ") in a:
        a = a.replace(_RED_NC + " ", "", 1)
        if red_nc_tail in a:
            a = a.replace(red_nc_tail, CODE_SENTENCE).replace('{n}', t['name'])
        elif a.endswith(_RED_AZ_TAIL):
            a = a[:-len(_RED_AZ_TAIL)] + CODE_SENTENCE.replace('{n}', t['name'])
    if "red here" in a.lower() or "red on this map" in a.lower() or "{n}" in a:
        raise ValueError("code-allows wording not applied: " + t["slug"])
    t["answer_short"] = a
    hit = 0
    for q in t["faq"]:
        if q["q"].startswith("Can I drive a regular golf cart in ") and q["a"].startswith("No, not on this map yet."):
            q["a"] = CODE_SENTENCE.replace('{n}', t['name']) + " Cart paths tagged for golf carts still show."
            hit += 1
    if hit != 1:
        raise ValueError("code-allows FAQ not applied: " + t["slug"])
    return t
