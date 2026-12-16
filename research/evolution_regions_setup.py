#!/usr/bin/env python3
"""Regions around Evolution Electric Vehicles dealers that the map did not cover (Max, Dec 16 2026, t719u:
"Also we should add any regions around their dealers we dont have"; batch 2, t730u: "Yes keep going to the remaining
deal towns and states next"). Dealer list: Evolution's public dealer locator.
Idempotent upsert into public/data/regions.json, research/regions/<id>.json, research/access_sources.json,
research/validation_baseline.json and content/region_resources.json. Town pages: scripts/towns_evo.py.

Rule for this batch (Max t562u: never mark a road legal without an official source):
- Street-legal LSVs follow the state LSV statute (roads posted 35 mph or less; Texas 551.303 is planned at 35).
- Plain golf carts follow state law only where the statute itself allows them without a local act:
  California (CVC 21716) and South Carolina (S.C. Code 56-2-90). Florida stays designated-only (F.S. 316.212).
- Where a golf cart network needs a local act (Texas 551.404, North Carolina 160A-300.6, Arizona, Alabama, Georgia),
  plain golf carts stay red here until that town's ordinance, street list and city limits are drawn. For Texas this
  sets rule.carts_same_as_lsv = false (public/roadrule.js), so golf cart mode does not borrow the LSV map.
- Town ordinances found in the Dec 16 search are recorded (access_sources, enforcement notes). Road bans they name
  are applied as bans (Lakeway, Katy). Street lists that open roads to golf carts are not digitized yet.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..")
sys.path.insert(0, HERE)
from evolution_regions_table import NEW, BATCH2
def J(p): return json.load(open(os.path.join(ROOT, p)))
def W(p, d, indent=1):
    fp = os.path.join(ROOT, p)
    os.makedirs(os.path.dirname(fp), exist_ok=True)
    json.dump(d, open(fp, "w"), indent=indent, ensure_ascii=False)
    open(fp, "a").write("\n")
DAY = "2026-12-16"

TX303 = "https://statutes.capitol.texas.gov/GetStatute.aspx?Code=TN&Value=551.303"
TX403 = "https://statutes.capitol.texas.gov/GetStatute.aspx?Code=TN&Value=551.403"
TX404 = "https://statutes.capitol.texas.gov/GetStatute.aspx?Code=TN&Value=551.404"
FL212 = "https://www.flsenate.gov/Laws/Statutes/2025/316.212"
FL2122 = "https://www.flsenate.gov/Laws/Statutes/2025/316.2122"
CVC = "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=VEH&sectionNum="
NCLSV = "https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_20/GS_20-121.1.html"
NC160 = "https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_160A/GS_160A-300.6.html"
NC153 = "https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_153A/GS_153A-245.html"
SC = "https://www.scstatehouse.gov/code/t56c002.php"
ARS966 = "https://www.azleg.gov/ars/28/00966.htm"
DE2113 = "https://delcode.delaware.gov/title21/c021/sc01/index.html"
DEDMV = "https://dmv.de.gov/VehicleServices/specialvehicles/index.shtml?dc=ve_reg_golf"
GA362 = "https://law.justia.com/codes/georgia/title-40/chapter-6/article-13/part-1/section-40-6-362/"
GA331 = "https://law.justia.com/codes/georgia/title-40/chapter-6/article-13/part-1/section-40-6-331/"
FOLEY_LSV = "https://cityoffoley.org/foley-lowers-speed-limit-on-irwin-street-to-improve-access-for-low-speed-vehicles/"
FOLEY_GC = "https://cityoffoley.org/foley-expands-use-of-golf-carts/"
LAKEWAY = "https://www.lakeway-tx.gov/2033/Golf-Cart-Use"
KATY = "https://communityimpact.com/katy-fulshear/government/city-of-katy-implements-golf-cart-regulations/"
BRUNSWICK = "https://www.brunswickga.org/ordinance/ordiance-1090-chapter-14-amendment-certain-vehicles-streets"
YORK = "https://justmelaniew.com/2026/08/21/york-city-council-says-no-to-golf-carts-on-city-streets-utvs-will-be-allowed-but-with-registration-process/"

def src(label, url): return {"label": label, "url": url}
# What the Dec 16 search found for each town: (official url, what it says) or None (no town golf cart ordinance found).
LOCAL = {
 "weatherford": ("https://aledoledger.com/news/aledo-golf-cart-ordinance-what-the-adopted-rules-say-2026-o-24-bicycles-e-bikes-2026-o-25/", "Aledo adopted a golf cart ordinance in 2026 (Ord. 2026-O-24, as reported by the Aledo Ledger). No Weatherford golf cart article was found in its code."),
 "roanoke": ("https://www.roanoketexas.gov/315/Golf-Cart-Permit", "Roanoke's golf cart ordinance (2015) allows permitted golf carts on city streets posted 35 mph or less."),
 "celinatx": ("https://ecode360.com/39806979", "Celina's code has a golf cart section (Sec. 12.03.001)."),
 "littleelm": ("https://mcclibraryfunctions.azurewebsites.us/api/ordinanceDownload/13870/535713/pdf", "Little Elm's ordinance adds Chapter 98, Article VIII, operation of golf carts on public streets."),
 "collinsville": ("https://ecode360.com/37502188", "Collinsville's code covers golf carts and neighborhood electric vehicles with a city permit. A local news report also describes a council vote against golf carts."),
 "sanantonion": ("https://library.municode.com/tx/san_antonio/codes/code_of_ordinances?nodeId=PTIICO_CH19MOVETR", "San Antonio City Code Chapter 19 covers motor vehicles. The city allowed neighborhood electric vehicles on streets posted 35 mph or less in 2013."),
 "sanantonios": ("https://library.municode.com/tx/san_antonio/codes/code_of_ordinances?nodeId=PTIICO_CH19MOVETR", "San Antonio City Code Chapter 19 covers motor vehicles. The city allowed neighborhood electric vehicles on streets posted 35 mph or less in 2013."),
 "sanantoniow": ("https://library.municode.com/tx/san_antonio/codes/code_of_ordinances?nodeId=PTIICO_CH19MOVETR", "San Antonio City Code Chapter 19 covers motor vehicles. The city allowed neighborhood electric vehicles on streets posted 35 mph or less in 2013."),
 "lakeway": (LAKEWAY, "Lakeway allows golf carts, NEVs and similar vehicles in daylight on streets posted 35 mph or less, except Lakeway Drive (Lakeway Boulevard to Cross Creek), Lohmans Spur (RM 620 to Lohmans Crossing), Serene Hills Drive, Bee Creek Road, Flint Rock Road, SH 71 and RM 620."),
 "georgetowntx": ("https://library.municode.com/TX/Georgetown/codes/code_of_ordinances?nodeId=COOR_TIT10VETR", "Georgetown limits golf carts to daytime trips to or from a golf course, or to a platted master-planned community."),
 "kyle": ("https://ecode360.com/45541577", "Kyle allows registered golf carts on city streets posted 35 mph or less with no more than two lanes each way, not state highways."),
 "newbraunfels": ("https://newbraunfels.gov/3229/Golf-Carts", "New Braunfels allows golf carts only on designated streets shown on the city's map, in daylight."),
 "montgomerytx": ("https://www.montgomerytexas.gov/210/Golf-Carts-Information-and-Permits", "Montgomery registers and permits golf carts inside the city limits."),
 "magnolia": ("https://ecode360.com/40121768", "Magnolia's code allows golf carts on city streets posted 35 mph or less."),
 "tomball": ("https://library.municode.com/TX/Tomball/codes/Code_of_Ordinances?nodeId=PTIICOOR_CH44TRVE", "Tomball Code Chapter 44, Article IX (Ord. 2022-03) allows golf carts on streets posted 35 mph or less, never on Tomball Parkway, SH 249, Main Street, FM 2978, Hufsmith-Kohrville Road or FM 2920 except to cross."),
 "katy": (KATY, "Katy's April 2026 ordinance allows golf carts and NEVs in daylight on public roads except Avenue D, Highway 90, Morton Road, Kingsland Boulevard, Franz Road (Katyland Drive to Scott Ranch Road), Katyland Drive, Katy Hockley Cut-Off, Katy Hockley Road and Katy Mills Circle."),
 "wellington": ("https://www.wellingtonfl.gov/1059/Golf-Cart-Guidelines", "Wellington allows golf carts only on designated village roads posted 25 mph or less, shown on the village golf cart map."),
 "stuart": ("https://library.municode.com/fl/stuart/codes/code_of_ordinances?nodeId=PTIICOOR_CH40TRVE_ARTIIIMOVE_DIV4GOCA", "Stuart Code Chapter 40, Article III, Division 4 allows golf carts on city streets except a list of named streets."),
 "pinellaspark": ("https://www.pinellaspark.gov/847/Golf-Cart-Community", "Pinellas Park allows golf carts on streets under city jurisdiction, not county or state roads. Largo has not designated streets."),
 "bradenton": ("https://records.manateeclerk.com/BoardRecords/Browse/Ordinances/2016/16-027.pdf", "Manatee County Ordinance 16-027 covers golf carts on designated county roads."),
 "landolakes": ("https://www.pascocountyfl.gov/services/planning_and_development/golf_cart_regulations.php", "Pasco County opens roads to golf carts only by county designation."),
 "palmbay": ("https://codelibrary.amlegal.com/codes/palmbay/latest/palmbay_fl/0-0-0-64753", "Palm Bay allows golf carts only inside approved golf cart communities, on designated streets."),
 "charlotte": ("https://www.charlottenc.gov/files/assets/police/v/1/documents/pvhdocs/geninfo_non-pvhtranspo.pdf", "Charlotte-Mecklenburg Police guidance: Charlotte has no golf cart ordinance, so golf carts may only cross streets."),
 "chinagrove": ("https://www.chinagrovenc.gov/community/residents/golf_cart_low_speed_vehicle.php", "China Grove allows permitted golf carts on town streets posted 35 mph or less."),
 "beaufortnc": ("https://beaufortnc.civicpluswebopen.com/media/13296", "Beaufort registers golf carts (Code Secs. 73.04 and 73.05) and keeps them off Highway 70, Highway 101, Live Oak Street north of Cedar Street, Carraway Drive and Turner Street north of Pine Street."),
 "yorksc": (YORK, "York City Council voted in August 2026 not to allow golf carts on city streets."),
 "longbeach": ("https://library.municode.com/ca/long_beach/codes/municipal_code?nodeId=TIT10VETR_CH10.70GOCACRZO", "Long Beach Municipal Code Chapter 10.70 sets golf cart crossing zones."),
 "groverbeach": ("https://codelibrary.amlegal.com/codes/groverbeachca/latest/groverbeach_ca/0-0-0-3048", "Grover Beach's traffic code recognizes golf carts under CVC 21115 and 21115.1. No city golf cart transportation plan was found."),
 "gilbert": ("https://www.gilbertaz.gov/departments/police/community-engagement/transportation-devices-and-rules", "Gilbert police: a registered, insured golf cart with a licensed driver may use streets posted 35 mph or less."),
 "queencreek": ("https://www.queencreekaz.gov/government/police-department/motorized-devices", "Queen Creek police: a golf cart on a public street is a motor vehicle; it needs a licensed driver, registration and insurance."),
 "foley": (FOLEY_GC, "Foley designates golf cart streets by ordinance (signed, posted 25 mph or less). The city says state-approved LSVs may use streets posted 35 mph or less."),
 "bridgecity": ("https://library.municode.com/tx/bridge_city/codes/code_of_ordinances?nodeId=PTIICOOR_CH16STSI", "Bridge City Code Chapter 16, Article V allows golf carts in daylight on city streets posted 35 mph or less, never on state highways except to cross."),
 "brunswickga": (BRUNSWICK, "Brunswick adopted Ordinance 1090 (April 15, 2026), amending Chapter 14 on certain vehicles on city streets."),
}
# Town ordinance bans this batch applies (both vehicles; the ordinances cover NEVs too). A named segment is banned end to end (stricter).
BANS = {
 "lakeway": [{"names": r"^(Lakeway Drive|Lohmans Spur|Serene Hills Drive|Bee Creek Road|Flint Rock Road|Ranch Road 620|RM 620|FM 620|South RM 620|North RM 620)$|(^|;)(SH|TX) ?71($|;)|(^|;)RM ?620($|;)", "url": LAKEWAY,
              "label": "City of Lakeway golf cart rules: no golf carts or NEVs on Lakeway Drive (Lakeway Boulevard to Cross Creek), Lohmans Spur (RM 620 to Lohmans Crossing), Serene Hills Drive, Bee Creek Road, Flint Rock Road, SH 71 or RM 620, except to cross"}],
 "katy": [{"names": r"^(Avenue D|Morton Road|Kingsland Boulevard|Franz Road|Katyland Drive|Katy Hockley Cut-Off|Katy-Hockley Cut Off Road|Katy Hockley Road|Katy-Hockley Road|Katy Mills Circle)$|(^|;)US ?90( Alternate)?($|;)", "url": KATY,
           "label": "City of Katy golf cart ordinance (April 2026), as reported: no golf carts or NEVs on Avenue D, Highway 90, Morton Road, Kingsland Boulevard, Franz Road (Katyland Drive to Scott Ranch Road), Katyland Drive, Katy Hockley Cut-Off, Katy Hockley Road or Katy Mills Circle"}],
}

NOT_FOUND = "No town golf cart or LSV ordinance was found in the Dec 16 search. "
# Batch 2 (t730u): the search was screened by result titles and snippets, and town codes were not read in full.
NOT_FOUND2 = "The Dec 16 search results (titles and snippets) did not show a town golf cart ordinance or LSV road ban; town codes were not read in full. "
SEARCH2 = {}

def cart_red(note, cite, url, desig=False):
    o = {"not_street_legal": True, "max_posted": 0, "cross": False} if not desig else {"designated_only": True, "max_posted": 25, "cross": True}
    o.update(note=note, cite=cite, url=url)
    return o

def profile(rid, st, town):
    """(region rule or None, enforcement sources, state-law text, unverified lines) for one new region."""
    loc = LOCAL.get(rid)
    if st == "TX":
        note = (f"Texas lets a city or county open its streets to golf carts (Tex. Transp. Code 551.404). {town}'s own golf cart rules and city limits are not drawn on this map yet, so plain golf carts stay red here. The narrow state allowance (daytime, within 5 miles of where the cart is parked, to or from a golf course) is not drawn.")
        rule = {"carts_same_as_lsv": False,
                "golf_cart": cart_red(note, "Tex. Transp. Code 551.403 and 551.404: outside a master-planned community or a beach, a golf cart may use a road posted 35 mph or less only in daytime within 5 miles of where it is parked on a golf trip, or where a city or eligible county authorizes it.", TX404)}
        enf = [src("Tex. Transp. Code 551.303", TX303), src("Tex. Transp. Code 551.403", TX403), src("Tex. Transp. Code 551.404", TX404)]
        law = "Tex. Transp. Code 551.303 (a registered neighborhood electric vehicle on roads posted 45 mph or less, never faster than 35; this map plans on 35 mph or less) and 551.403 and 551.404 (golf carts need a city or county authorization for a street network)."
        law_url = TX303
    elif st == "FL":
        rule = None
        enf = [src("F.S. 316.2122", FL2122), src("F.S. 316.212", FL212)]
        law = "F.S. 316.2122 (LSVs on roads posted 35 mph or less) and F.S. 316.212 (golf carts only on roads a city or county has designated and signed)."
        law_url = FL2122
    elif st == "CA":
        rule = None
        enf = [src("CVC 21260", CVC + "21260"), src("CVC 21716", CVC + "21716")]
        law = "CVC 21260 (LSVs on roads posted 35 mph or less) and CVC 21716 (golf carts on highways posted 25 mph or less in a business or residence district)."
        law_url = CVC + "21716"
    elif st == "SC":
        rule = None
        if rid == "yorksc":
            rule = {"golf_cart": cart_red("York City Council voted in August 2026 not to allow golf carts on city streets, so plain golf carts stay red here.", "York City Council vote, August 2026: golf carts not allowed on York city streets (local news report).", YORK)}
        enf = [src("S.C. Code 56-2-100 and 56-2-90", SC)]
        law = "S.C. Code 56-2-100 (LSVs on highways posted 35 mph or less) and 56-2-90 (permitted golf carts on secondary highways posted 35 mph or less, in daylight, within 4 miles of the registration address)."
        law_url = SC
    elif st == "NC":
        note = f"North Carolina allows plain golf carts on streets only where a town or county ordinance allows them. {town}'s rules are not drawn on this map yet, so plain golf carts stay red here."
        rule = {"golf_cart": cart_red(note, "N.C.G.S. 160A-300.6 and 153A-245: golf carts on public streets only where a town or county ordinance allows them.", NC160)}
        enf = [src("N.C.G.S. 20-121.1", NCLSV), src("N.C.G.S. 160A-300.6", NC160), src("N.C.G.S. 153A-245", NC153)]
        law = "N.C.G.S. 20-121.1 (LSVs on roads posted 35 mph or less) and 160A-300.6 / 153A-245 (golf carts only by town or county ordinance)."
        law_url = NCLSV
    elif st == "AZ":
        note = f"Arizona treats a golf cart on a public road as a motor vehicle that must be registered and insured. {town}'s own golf cart rules are not drawn on this map yet, so plain golf carts stay red here."
        rule = {"golf_cart": cart_red(note, "A.R.S. 28-966 covers neighborhood electric vehicles (35 mph or less). No street network for plain golf carts is on file for this town.", ARS966)}
        enf = [src("A.R.S. 28-966", ARS966)]
        law = "A.R.S. 28-966 (a neighborhood electric vehicle may not use a highway posted over 35 mph, except to cross)."
        law_url = ARS966
    elif st == "AL":
        rule = {"golf_cart": cart_red("Foley allows golf carts only on designated, signed streets posted 25 mph or less. That street list is not drawn on this map yet, so plain golf carts stay red here except tagged cart paths.", "City of Foley: golf carts only on designated cart streets, which must be signed and posted 25 mph or less.", FOLEY_GC, desig=True),
                "lsv": {"max_posted": 35, "cross": True, "cite": "City of Foley (July 2026): state-approved low-speed vehicles may use city streets posted 35 mph or less under Alabama law.", "url": FOLEY_LSV}}
        enf = [src("City of Foley golf cart streets", FOLEY_GC), src("City of Foley LSV rule", FOLEY_LSV)]
        law = ""; law_url = FOLEY_LSV
    elif st == "DE":
        rule = None
        enf = [src("21 Del. C. 2113A", DE2113), src("Delaware DMV special vehicles", DEDMV)]
        law = "21 Del. C. 2113A (LSVs on roads posted 35 mph or less; not on dual highways outside towns except to cross). Delaware DMV: golf carts are not allowed on Delaware highways."
        law_url = DE2113
    elif st == "GA" and rid != "brunswickga":
        rule = {"golf_cart": cart_red(f"Georgia allows personal transportation vehicles (golf carts) on streets only where a city or county ordinance allows them. {town}'s own rules are not drawn on this map yet, so plain golf carts stay red here.", "O.C.G.A. 40-6-331: personal transportation vehicles only where a local ordinance allows them.", GA331)}
        enf = [src("O.C.G.A. 40-6-362", GA362), src("O.C.G.A. 40-6-331", GA331)]
        law = "O.C.G.A. 40-6-362 (LSVs on roads posted 35 mph or less) and 40-6-331 (PTVs only by local ordinance)."
        law_url = GA362
    elif st == "GA":
        rule = {"golf_cart": cart_red("Brunswick regulates golf carts by city ordinance (Ord. 1090, 2026). Its street rules are not drawn on this map yet, so plain golf carts stay red here.", "O.C.G.A. 40-6-331: personal transportation vehicles only where a local ordinance allows them. Brunswick Ordinance 1090 (2026) amends Chapter 14 on certain vehicles on city streets.", BRUNSWICK)}
        enf = [src("O.C.G.A. 40-6-362", GA362), src("O.C.G.A. 40-6-331", GA331), src("Brunswick Ordinance 1090", BRUNSWICK)]
        law = "O.C.G.A. 40-6-362 (LSVs on roads posted 35 mph or less) and 40-6-331 (PTVs only by local ordinance)."
        law_url = GA362
    if loc and not any(e["url"] == loc[0] for e in enf): enf.append(src(f"{town} local golf cart rules", loc[0]))
    unv = ["Untagged residential, service and unclassified roads are assumed 25 mph. A road posted above the cap would show as legal until a sign or a DOT speed is added. A posted sign still wins.",
           "This box is drawn around the town, not its city limits, so it can include unincorporated county roads. A county or town can still ban LSVs from a specific road."]
    if loc: unv.insert(0, loc[1] + " Street lists that open roads to golf carts are not drawn yet.")
    return rule, enf, law, law_url, unv

def bbox_of(r):
    pins, fixed = r[5], r[6]
    if fixed: return list(fixed)
    ys = [p[0] for p in pins]; xs = [p[1] for p in pins]
    m, mx = (0.04, 0.045) if len(pins) == 1 else (0.03, 0.035)
    return [round(min(ys) - m, 3), round(min(xs) - mx, 3), round(max(ys) + m, 3), round(max(xs) + mx, 3)]

def rect(s, w, n, e): return [[w, s], [e, s], [e, n], [w, n], [w, s]]
def overlap(a, b): return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]

def build():
    out = []
    for r in NEW:
        rid, short, st, slug, towns = r[:5]
        town = towns[0][1]
        rule, enf, law, law_url, unv = profile(rid, st, town)
        bb = bbox_of(r)
        names = " and ".join(t[1] for t in towns)
        reg = {"id": rid, "name": f"{short}, {st}" if not short.endswith(f", {st}") else short, "short": short.split(",")[0], "state": st,
               "center": [round((bb[0] + bb[2]) / 2, 4), round((bb[1] + bb[3]) / 2, 4)], "zoom": 13, "bbox": bb,
               "cover": f"{names} and the streets around them only, not the whole metro area. Pick another city in the menu above.", "slug": slug}
        if rule: reg["rule"] = rule
        bans = BANS.get(rid, [])
        cfg = {"poly": rect(*bb), "bans": bans, "unverified": unv,
               "sources": [f'{x["label"]} {x["url"]}' for x in enf] + ["OpenStreetMap", "FHWA HPMS speed limits"],
               "enforcement": {"checked": DAY, "result": "bans_applied" if bans else "none_found", "sources": enf,
                               "note": (LOCAL[rid][1] + " " if rid in LOCAL else SEARCH2.get(rid, NOT_FOUND2 if rid in BATCH2 else NOT_FOUND)) +
                                       ("Its named road bans are applied for golf carts and LSVs. " if bans else "No town road ban for LSVs was found. ") +
                                       "Posted signs do not lift a ban. A golf cart street list that is not digitized stays red for plain golf carts."},
               "status": f"Added (evolution dealers, {DAY})"}
        if rid in LOCAL:
            acc = {"kind": "town golf cart rules (street list not digitized)", "url": LOCAL[rid][0], "label": LOCAL[rid][1],
                   "applied": ("research/regions/%s.json bans; " % rid if bans else "") + "plain golf carts kept to the state rule or red; LSVs follow the state LSV statute"}
            acc_kind = "regions"
        else:
            acc = {"text": "state law, no local ordinance found", "law": law, "law_url": law_url,
                   "searched": (f"Web search '{town} {st} golf cart ordinance' on {DAY} (batch 2: result titles and snippets screened, town codes not read in full)." if rid in BATCH2 else f"Web search '{town} {st} golf cart ordinance city streets' on {DAY} and the town code results it returned.") + " No town golf cart ordinance was found."}
            acc_kind = "state_law"
        lead = {"TX": "Texas's neighborhood electric vehicle statute", "FL": "Florida's LSV statute", "CA": "California's LSV and golf cart statutes",
                "SC": "South Carolina's LSV and golf cart statutes", "NC": "North Carolina's LSV statute", "AZ": "Arizona's NEV statute",
                "AL": "Foley's published LSV rule", "DE": "Delaware's LSV statute", "GA": "Georgia's LSV statute"}[st]
        res = [{"lead": f"{lead} is the road rule used for {town}.", "name": enf[0]["label"] + ("" if len(enf[0]["label"].split()) >= 3 else ", official state law text"), "url": enf[0]["url"]}]
        out.append(dict(region=reg, cfg=cfg, acc=acc, acc_kind=acc_kind, res=res, towns=towns, st=st, rid=rid, slug=slug, loc=LOCAL.get(rid), bans=bans))
    return out

def check(regs, out):
    live = [x for x in regs if x["id"] not in {o["rid"] for o in out}]
    bad = []
    for o in out:
        b = o["region"]["bbox"]
        for x in live:
            if overlap(b, x["bbox"]): bad.append((o["rid"], x["id"]))
        for p in next(r for r in NEW if r[0] == o["rid"])[5]:
            if not (b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3]): bad.append((o["rid"], "dealer outside"))
    for i, a in enumerate(out):
        for c in out[i + 1:]:
            if overlap(a["region"]["bbox"], c["region"]["bbox"]): bad.append((a["rid"], c["rid"]))
    ids = [x["id"] for x in live] + [o["rid"] for o in out]; slugs = [x["slug"] for x in live] + [o["slug"] for o in out]
    if len(set(ids)) != len(ids) or len(set(slugs)) != len(slugs): bad.append(("duplicate id or slug", ""))
    if bad: sys.exit("evolution regions: " + ", ".join(f"{a}/{b}" for a, b in bad))

def main():
    regs = J("public/data/regions.json"); out = build(); check(regs, out)
    ids = {o["rid"] for o in out}; old = {x["id"]: x for x in regs}
    regs = [x for x in regs if x["id"] not in ids]
    for o in out:
        e = o["region"]
        if o["rid"] in old and old[o["rid"]].get("beta"): e["beta"] = True
        regs.append(e)
    W("public/data/regions.json", regs)
    for o in out: W(f"research/regions/{o['rid']}.json", o["cfg"])
    acc = J("research/access_sources.json")
    for o in out:
        acc["regions"].pop(o["rid"], None); acc["state_law"].pop(o["rid"], None)
        acc[o["acc_kind"]][o["rid"]] = o["acc"]
    W("research/access_sources.json", acc)
    vb = J("research/validation_baseline.json")
    for o in out: vb["red_islands"].setdefault(o["rid"], 0)
    W("research/validation_baseline.json", vb)
    rr = J("content/region_resources.json")
    for o in out: rr[o["slug"]] = o["res"]
    W("content/region_resources.json", rr)
    print(len(regs), "regions total;", len(out), "evolution regions upserted")

if __name__ == "__main__":
    main()
