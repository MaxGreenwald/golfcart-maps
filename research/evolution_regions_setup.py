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
- Where a golf cart network needs a local act (North Carolina 160A-300.6, Arizona, Alabama, Georgia),
  plain golf carts stay red here until that town's ordinance, street list and city limits are drawn.
- Texas (Max t743u, Dec 16 2026, "texas yes"): plain golf carts use the same roads as LSVs in every Texas region
  (rules.json TX.carts_same_as_lsv), so Texas regions get no rule.carts_same_as_lsv = false.
- Town ordinances found in the Dec 16 search are recorded (access_sources, enforcement notes). Road bans they name
  are applied as bans (Lakeway, Katy). Street lists that open roads to golf carts are not digitized yet.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..")
sys.path.insert(0, HERE)
from evolution_regions_table import NEW, BATCH2, BATCH3, BATCH4
import evolution_regions_batch4 as B4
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

# Batch 3 (t730u, Dec 16 2026): states whose LSV statute was read in full (/workspace/gcm/notes/eeg54-batch3.md).
# Per state: name, LSV (cite, url, what it says), golf carts (cite, url, what it says), why plain golf carts stay red.
# LSV caps come from the state entry in public/data/rules.json (IL 30, PA 25, NJ 25, KS planned at 35 though its statute says 40).
# Plain golf carts stay red in every batch 3 region (same as GA, NC, AZ): no town street list is drawn.
B3 = {
 "LA": ("Louisiana", ("La. R.S. 32:300.1", "https://legis.la.gov/Legis/Law.aspx?d=181445", "LSVs on roads posted 35 mph or less; they may cross faster roads"),
        ("La. R.S. 32:299.4", "https://legis.la.gov/Legis/Law.aspx?d=962468", "golf carts only on parish roads or town streets the parish or town designates and signs"),
        "Louisiana allows plain golf carts only on parish roads or town streets the parish or town has designated and signed."),
 "MO": ("Missouri", ("RSMo 304.029", "https://revisor.mo.gov/main/OneSection.aspx?section=304.029", "LSVs on roads posted 35 mph or less; they may cross faster roads"),
        ("RSMo 304.034", "https://revisor.mo.gov/main/OneSection.aspx?section=304.034", "golf carts only where a city allows them by ordinance or resolution, never on state or federal highways except to cross"),
        "Missouri allows plain golf carts on streets only where a city allows them by ordinance or resolution."),
 "MN": ("Minnesota", ("Minn. Stat. 169.224", "https://www.revisor.mn.gov/statutes/cite/169.224", "neighborhood electric vehicles not on streets posted over 35 mph, except to cross"),
        ("Minn. Stat. 169.045", "https://www.revisor.mn.gov/statutes/cite/169.045", "motorized golf carts only on roads a county, city or town designates by ordinance, with a permit"),
        "Minnesota allows plain golf carts only on roads a county, city or town has designated by ordinance, with a permit."),
 "IN": ("Indiana", ("IC 9-21-5-8.5", "https://iga.in.gov/ic/2026/Title_9/Article_21/Chapter_5.pdf", "LSVs not on highways with a speed limit over 35 mph"),
        ("IC 9-21-8-57", "https://law.justia.com/codes/indiana/title-9/article-21/chapter-8/section-9-21-8-57/", "golf carts not on highways unless a local ordinance allows them"),
        "Indiana allows plain golf carts on streets only where a local ordinance allows them."),
 "OK": ("Oklahoma", ("47 O.S. 11-805.1", "https://law.justia.com/codes/oklahoma/title-47/section-47-11-805-1/", "LSVs not on streets posted over 35 mph; they may cross faster streets"),
        ("47 O.S. 11-1116", "https://law.justia.com/codes/oklahoma/title-47/section-47-11-1116/", "golf carts only where a city ordinance allows them, or on county roads posted 25 mph or less that the county approves and signs"),
        "Oklahoma allows plain golf carts on streets only where a city ordinance allows them, or on county roads the county has approved and signed."),
 "VA": ("Virginia", ("Va. Code 46.2-908.3", "https://law.lis.virginia.gov/vacode/title46.2/chapter8/section46.2-908.3/", "LSVs on highways posted 35 mph or less; they may cross faster highways"),
        ("Va. Code 46.2-916.2", "https://law.lis.virginia.gov/vacode/title46.2/chapter8/section46.2-916.2/", "golf carts only on highways a county, city or town designates by ordinance"),
        "Virginia allows plain golf carts only on highways a county, city or town has designated by ordinance."),
 "WA": ("Washington", ("RCW 46.61.725", "https://app.leg.wa.gov/RCW/default.aspx?cite=46.61.725", "neighborhood electric vehicles on roads posted 35 mph or less, but not on state highways where they are posted over 30 mph"),
        ("RCW 46.08.175", "https://app.leg.wa.gov/RCW/default.aspx?cite=46.08.175", "golf carts only inside a golf cart zone a city or county creates, on streets posted 25 mph or less"),
        "Washington allows plain golf carts only inside a golf cart zone a city or county has created."),
 "NE": ("Nebraska", ("Neb. Rev. Stat. 60-6,380", "https://nebraskalegislature.gov/laws/statutes.php?statute=60-6,380", "LSVs on roads posted 35 mph or less; they may cross faster roads"),
        ("Neb. Rev. Stat. 60-6,381", "https://nebraskalegislature.gov/laws/statutes.php?statute=60-6,381", "golf car vehicles only where a city, village or county ordinance allows them, in daylight, on streets posted 35 mph or less"),
        "Nebraska allows plain golf carts on streets only where a city, village or county ordinance allows them."),
 "NY": ("New York", ("N.Y. VTL 2262", "https://www.nysenate.gov/legislation/laws/VAT/2262", "LSVs not on highways with a speed limit over 35 mph; they may cross where the road meets one posted 35 mph or less"),
        ("NY DMV unregistered vehicles", "https://dmv.ny.gov/registration/electric-scooters-and-bicycles-and-other-unregistered-vehicles", "a golf cart cannot be registered or driven on New York streets"),
        "The New York DMV says a golf cart cannot be registered or driven on public streets."),
 "OH": ("Ohio", ("ORC 4511.214", "https://codes.ohio.gov/ohio-revised-code/section-4511.214", "LSVs not on streets posted over 35 mph; they may cross faster streets"),
        ("ORC 4511.215", "https://codes.ohio.gov/ohio-revised-code/section-4511.215", "under-speed vehicles such as golf carts only where the local authority allows them, on streets posted 35 mph or less"),
        "Ohio allows plain golf carts on streets only where the local authority allows them."),
 "NM": ("New Mexico", ("NMSA 66-3-1103", "https://law.justia.com/codes/new-mexico/chapter-66/article-3/part-12/section-66-3-1103/", "registered neighborhood electric cars on roads posted 35 mph or less; they may cross faster roads"),
        ("NMSA 66-3-1103", "https://law.justia.com/codes/new-mexico/chapter-66/article-3/part-12/section-66-3-1103/", "covers neighborhood electric cars only; no state law opens streets to plain golf carts"),
        "New Mexico has no state law that opens streets to plain golf carts, so only local rules could."),
 "NV": ("Nevada", ("NRS 484B.637", "https://www.leg.state.nv.us/nrs/NRS-484B.html", "registered LSVs on highways posted 35 mph or less; faster highways only to cross"),
        ("NRS 482.210", "https://www.leg.state.nv.us/Division/Legal/LaWLibrary/NRS/NRS-482.html", "golf carts only on highways a city or county designates, with a permit"),
        "Nevada allows plain golf carts only on highways a city or county has designated, with a permit."),
 "OR": ("Oregon", ("ORS 811.512", "https://www.oregonlegislature.gov/bills_laws/ors/ors811.html", "LSVs not on highways posted over 35 mph unless a city or county ordinance allows it"),
        ("ORS 810.070", "https://www.oregonlegislature.gov/bills_laws/ors/ors810.html", "golf carts only on highways a road authority designates by ordinance, next to a golf course in a qualifying development"),
        "Oregon allows plain golf carts only on highways a road authority has designated by ordinance."),
 "SD": ("South Dakota", ("SDCL 32-25-27", "https://sdlegislature.gov/Statutes/32-25-27", "LSVs not on highways posted over 35 mph"),
        ("SDCL 32-14-15.1", "https://sdlegislature.gov/Statutes/32-14-15.1", "golf carts on town streets where a town or township ordinance allows them; on a state or county highway only where it is posted 25 mph or less"),
        "South Dakota leaves town streets to town and township ordinances."),
 "CO": ("Colorado", ("C.R.S. 42-4-109.5", "https://leg.colorado.gov/sites/default/files/images/olls/crs2024-title-42.pdf", "LSVs on roads posted 35 mph or less; they may cross faster roads"),
        ("C.R.S. 42-4-111(1)(bb)", "https://leg.colorado.gov/sites/default/files/images/olls/crs2024-title-42.pdf", "golf cars only where a local authority allows them, not on state highways except to cross"),
        "Colorado allows plain golf carts on streets only where a local authority allows them."),
 "KY": ("Kentucky", ("KRS 189.282", "https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=6359", "LSVs on roads posted 35 mph or less; they cross faster roads only at a signalized intersection"),
        ("KRS 189.286", "https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=50004", "golf carts only on roads a local ordinance names, with a permit and inspection"),
        "Kentucky allows plain golf carts only on roads a local ordinance names, with a permit."),
 "ND": ("North Dakota", ("N.D.C.C. 39-29.1-07", "https://ndlegis.gov/cencode/t39c29-1.pdf", "LSVs not on highways posted over 35 mph; they may cross to reach a road posted 35 mph or less"),
        ("N.D.C.C. 40-05-22", "https://ndlegis.gov/cencode/t40c05.pdf", "golf carts only on city streets a city ordinance allows, not at night"),
        "North Dakota allows plain golf carts only on city streets a city ordinance allows."),
 "NH": ("New Hampshire", ("RSA 265:158", "https://www.gc.nh.gov/rsa/html/XXI/265/265-158.htm", "neighborhood electric vehicles only on ways posted 35 mph or less; they may cross faster ways"),
        ("RSA 265:158", "https://www.gc.nh.gov/rsa/html/XXI/265/265-158.htm", "covers neighborhood electric vehicles only; no state law opens streets to plain golf carts"),
        "New Hampshire has no state law that opens streets to plain golf carts."),
 "UT": ("Utah", ("Utah Code 41-6a-1508", "https://le.utah.gov/xcode/Title41/Chapter6a/41-6a-S1508.html", "LSVs not on highways posted over 35 mph, except to cross"),
        ("Utah Code 41-6a-1510", "https://le.utah.gov/xcode/Title41/Chapter6a/41-6a-S1510.html", "golf carts not on highways unless the city allows them by ordinance on named highways"),
        "Utah allows plain golf carts only on highways a city has named by ordinance."),
 "ID": ("Idaho", ("Idaho Code 49-663", "https://legislature.idaho.gov/statutesrules/idstat/title49/t49ch6/sect49-663/", "neighborhood electric vehicles not on highways posted over 35 mph, and they may not cross a highway posted over 45 mph"),
        ("Idaho Code 49-663", "https://legislature.idaho.gov/statutesrules/idstat/title49/t49ch6/sect49-663/", "covers neighborhood electric vehicles only; no state law opens streets to plain golf carts"),
        "Idaho has no state law that opens streets to plain golf carts, so only local rules could."),
 "MI": ("Michigan", ("MCL 257.660(8)", "https://www.legislature.mi.gov/Laws/MCL?objectName=MCL-257-660", "LSVs not on streets with a speed limit over 35 mph, except to cross"),
        ("MCL 257.657a", "https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-257-657a", "golf carts only where a city, village or township allows them by resolution, not on state trunk lines except to cross"),
        "Michigan allows plain golf carts only where a city, village or township has adopted a resolution."),
 "IL": ("Illinois", ("625 ILCS 5/11-1426.2", "https://www.ilga.gov/documents/legislation/ilcs/documents/062500050K11-1426.2.htm", "LSVs on streets posted 30 mph or less; a town may open streets posted 31 to 35 mph by ordinance with signs"),
        ("625 ILCS 5/11-1426.1", "https://www.ilga.gov/documents/legislation/ilcs/documents/062500050K11-1426.1.htm", "golf carts only where a local ordinance or resolution allows them, on streets posted 35 mph or less"),
        "Illinois allows plain golf carts on streets only where a town ordinance or resolution allows them."),
 "PA": ("Pennsylvania", ("75 Pa.C.S. 3593", "https://www.legis.state.pa.us/WU01/LI/LI/CT/HTM/75/00.035.093.000..HTM", "LSVs on roads posted 25 mph or less; 26 to 35 mph only where PennDOT or a local ordinance allows it"),
        ("75 Pa.C.S. 77A01", "https://www.legis.state.pa.us/WU01/LI/LI/CT/HTM/75/00.077A001.000..HTM", "golf carts not on highways except golf course crossings and direct crossings"),
        "Pennsylvania does not allow plain golf carts on highways except to cross."),
 "NJ": ("New Jersey", ("N.J.S.A. 39:4-31.1", "https://www.nj.gov/mvc/vehicletopics/lowspeed.htm", "LSVs on roads posted 25 mph or less; 26 to 35 mph only by local ordinance or NJDOT order"),
        ("NJ MVC low-speed vehicles", "https://www.nj.gov/mvc/vehicletopics/lowspeed.htm", "only titled, registered LSVs; plain golf carts are not street-legal"),
        "New Jersey allows only titled, registered LSVs on public roads, not plain golf carts."),
 "KS": ("Kansas", ("K.S.A. 8-15,101", "https://www.ksrevisor.gov/statutes/chapters/ch08/008_015_0101.html", "LSVs on roads posted 40 mph or less; this map plans on 35 mph or less"),
        ("K.S.A. 8-15,108", "https://www.ksrevisor.gov/statutes/chapters/ch08/008_015_0108.html", "golf carts not on state or federal highways, inside a city only where the city allows them, and never on roads posted over 30 mph"),
        "Kansas allows plain golf carts inside a city only where the city allows them."),
}
B3_CAP = {"IL": 30, "PA": 25, "NJ": 25}   # LSV cap on this map; every other batch 3 state is 35 (Kansas planned at 35)
B3_UNV = {
 "WA": "RCW 46.61.725 keeps neighborhood electric vehicles off state highways where they are posted over 30 mph. This map bans every numbered state, US and interstate route in the box end to end, which is stricter than the statute.",
 "KS": "Kansas lets LSVs use roads posted up to 40 mph (K.S.A. 8-15,101). This map plans on 35 mph or less.",
 "IL": "An Illinois town may open streets posted 31 to 35 mph to LSVs by ordinance with signs. No such ordinance is drawn, so this map uses the 30 mph default.",
 "PA": "PennDOT (state roads) or a local ordinance (local roads) may open roads posted 26 to 35 mph to LSVs. None is drawn, so this map uses the 25 mph default.",
 "NJ": "A town, county or NJDOT may open roads posted 26 to 35 mph to LSVs. None is drawn, so this map uses the 25 mph default.",
 "SD": "SDCL 32-14-15.1 lets golf carts use a state or county highway posted 25 mph or less. That allowance is not drawn; plain golf carts stay red here.",
 "OR": "ORS 811.512 lets a city or county ordinance open roads over 35 mph to LSVs. None is drawn, so this map uses the 35 mph limit.",
}
# Washington: numbered state routes (RCW 47.17 lists the state highways, including US and interstate routes) banned end to end.
WA_STATE_HWY = r"(^|;) ?(SR|WA|US|I) ?-?[0-9]+[A-Z]?($|;| )"
NOT_FOUND3 = ("Batch 3 (Dec 16 2026): web search results (titles and snippets) were screened for a town LSV road ban, and none showed; "
              "town codes were not read in full. A town golf cart ordinance may exist; plain golf carts stay red here until its street list is drawn. ")

def profile3(rid, st, town):
    name, (lc, lu, ld), (gc, gu, gd), why = B3[st]
    note = f"{why} {town}'s own golf cart rules are not drawn on this map yet, so plain golf carts stay red here."
    rule = {"golf_cart": cart_red(note, f"{gc}: {gd}.", gu)}
    enf = [src(lc, lu)] + ([src(gc, gu)] if gu != lu or gc != lc else [])
    law = f"{lc} ({ld}) and {gc} ({gd})." if gc != lc else f"{lc} ({ld})."
    unv = ["Untagged residential, service and unclassified roads are assumed 25 mph. A road posted above the cap would show as legal until a sign or a DOT speed is added. A posted sign still wins.",
           "This box is drawn around the town, not its city limits, so it can include unincorporated county roads. A county or town can still ban LSVs from a specific road."]
    if st in B3_UNV: unv.append(B3_UNV[st])
    return rule, enf, law, lu, unv

BANS3 = {}   # filled below for Washington regions

def cart_red(note, cite, url, desig=False):
    o = {"not_street_legal": True, "max_posted": 0, "cross": False} if not desig else {"designated_only": True, "max_posted": 25, "cross": True}
    o.update(note=note, cite=cite, url=url)
    return o

def profile(rid, st, town):
    """(region rule or None, enforcement sources, state-law text, law url, unverified lines) for one new region."""
    loc = LOCAL.get(rid)
    if rid in BATCH4:
        rule, enf, law, law_url, unv, _extra = B4.profile(rid, st, town)
        return rule, enf, law, law_url, unv
    if rid in BATCH3: return profile3(rid, st, town)
    if st == "TX":
        # Max t743u (Dec 16 2026, "texas yes"): every Texas region follows the state flag rules.json TX.carts_same_as_lsv,
        # so plain golf carts use the same roads as LSVs. No region rule, like Port Aransas and Rockport.
        rule = None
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
        bans = list(BANS.get(rid, []))
        if rid in BATCH4:
            _rule, _enf, _law, _url, _unv, extra = B4.profile(rid, st, town)
            bans += extra.get("bans", [])
        if rid in BATCH3 and st == "WA":
            bans = [{"names": WA_STATE_HWY, "url": B3["WA"][1][1], "label": "RCW 46.61.725: no neighborhood electric vehicles on state highways (RCW 47.17) where posted over 30 mph; this map bans the whole numbered route"}]
        if rid in BATCH4:
            enf_note = law + " " + ("Named bans from that source are applied. " if bans else "No street list is drawn, so roads stay closed. ") + "Posted signs do not lift a ban."
        else:
            enf_note = (LOCAL[rid][1] + " " if rid in LOCAL else NOT_FOUND3 if rid in BATCH3 else SEARCH2.get(rid, NOT_FOUND2 if rid in BATCH2 else NOT_FOUND)) + \
                       (("The state LSV statute's state highway rule is applied as a ban on numbered routes. No town road ban for LSVs was found. " if rid in BATCH3 else "Its named road bans are applied for golf carts and LSVs. ") if bans else "No town road ban for LSVs was found. ") + \
                       "Posted signs do not lift a ban. A golf cart street list that is not digitized stays red for plain golf carts."
        cfg = {"poly": rect(*bb), "bans": bans, "unverified": unv,
               "sources": [f'{x["label"]} {x["url"]}' for x in enf] + ["OpenStreetMap", "FHWA HPMS speed limits"],
               "enforcement": {"checked": B4.DAY if rid in BATCH4 else DAY, "result": "bans_applied" if bans else "none_found", "sources": enf,
                               "note": enf_note},
               "status": f"Added (evolution dealers, {B4.DAY if rid in BATCH4 else DAY})"}
        if rid in BATCH4:
            _rule, _enf, _law, _url, _unv, extra = B4.profile(rid, st, town)
            if extra.get("designate_refs"): cfg["designate_refs"] = extra["designate_refs"]
            if extra.get("designate_max"): cfg["designate_max"] = extra["designate_max"]
        if rid in BATCH4 and rid in B4.OPEN_IDS:
            acc = {"kind": "ordinance road list", "url": law_url, "label": law,
                   "applied": "research/regions/%s.json bans and the posted-speed cap" % rid}
            acc_kind = "regions"
        elif rid in BATCH4:
            acc = {"text": "state law, no local ordinance found", "law": law, "law_url": law_url,
                   "searched": f"State statute and the town's golf cart pages checked on {B4.DAY}. A road is open only where that source says so."}
            acc_kind = "state_law"
        elif rid in LOCAL:
            acc = {"kind": "town golf cart rules (street list not digitized)", "url": LOCAL[rid][0], "label": LOCAL[rid][1],
                   "applied": ("research/regions/%s.json bans; " % rid if bans else "") + "plain golf carts kept to the state rule or red; LSVs follow the state LSV statute"}
            acc_kind = "regions"
        else:
            if rid in BATCH3:
                acc = {"text": "state law, no local ordinance found", "law": law, "law_url": law_url,
                       "searched": f"Web search '{town} {B3[st][0]} golf cart ordinance low speed vehicle city streets' on {DAY} (batch 3: result titles and snippets screened for a town LSV road ban, town codes not read in full). No town LSV road ban showed. Plain golf carts stay red."}
            else:
                acc = {"text": "state law, no local ordinance found", "law": law, "law_url": law_url,
                       "searched": (f"Web search '{town} {st} golf cart ordinance' on {DAY} (batch 2: result titles and snippets screened, town codes not read in full)." if rid in BATCH2 else f"Web search '{town} {st} golf cart ordinance city streets' on {DAY} and the town code results it returned.") + " No town golf cart ordinance was found."}
            acc_kind = "state_law"
        if rid in BATCH4:
            lead = {"MT": "Montana's low-speed vehicle statute", "WY": "Wyoming's multipurpose vehicle statute",
                    "MS": "Mississippi's municipal golf cart and LSV statute" if rid not in B4.OPEN_IDS else f"{town}'s golf cart ordinance",
                    "AL": "Alabama's Class 2 low-speed vehicle statute",
                    "TN": "Tennessee's utility terrain vehicle statute",
                    "AR": "Arkansas's municipal golf cart statute"}[st]
        elif rid in BATCH3:
            lead = f"{B3[st][0]}'s LSV statute"
        else:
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

FAIRHOPE_DEALER = (30.571776, -87.8965)  # about 0.8 miles north of the old box

def extend_fairhope(regs):
    """Hold the Fairhope dealer that sits just north of the existing box. Rules and bans stay as they are."""
    for r in regs:
        if r["id"] != "fairhope": continue
        s, w, n, e = r["bbox"]
        n2 = round(max(n, FAIRHOPE_DEALER[0] + 0.008), 3)
        if n2 == n: return
        r["bbox"] = [s, w, n2, e]
        cfg = J("research/regions/fairhope.json")
        cfg["poly"] = rect(s, w, n2, e)
        cfg["unverified"] = list(cfg.get("unverified") or []) + [
            "The box was extended north on 2026-12-17 so the dealer on the north side is inside it. The Safe Streets rule is unchanged."]
        W("research/regions/fairhope.json", cfg)
        return

def main():
    regs = J("public/data/regions.json"); out = build(); check(regs, out)
    ids = {o["rid"] for o in out}; old = {x["id"]: x for x in regs}
    regs = [x for x in regs if x["id"] not in ids]
    for o in out:
        e = o["region"]
        if o["rid"] in old and old[o["rid"]].get("beta"): e["beta"] = True
        regs.append(e)
    extend_fairhope(regs)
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
