"""Held-back Evolution dealer towns (Max, Dec 17 2026, replied yes to mapping them without guessing which roads are legal).

Montana: MCA 61-8-378, roads posted 25 mph or less, low-speed restricted license.
Wyoming: W.S. 31-5-124, multipurpose vehicle, public roads except interstates, no posted-speed cap.
Mississippi: Miss. Code 63-32-3, only streets a town designates. Street rules that were read are applied.
  A town with no street list stays closed.
Alabama: no statewide LSV right (Ala. Code 11-73-2 is Class 2 cities only). These towns have no street list, so they stay closed.
Tennessee: Tenn. Code Ann. 55-8-185, state highways posted 45 mph or less and county roads. City streets stay closed.
Arkansas: Ark. Code 14-54-1410 needs a city ordinance for golf carts. No LSV road statute was found. Roads stay closed.
"""
DAY = "2026-12-17"
MT = "https://mca.legmt.gov/bills/mca/title_0610/chapter_0080/part_0030/section_0780/0610-0080-0030-0780.html"
WY124 = "https://law.justia.com/codes/wyoming/title-31/chapter-5/article-1/section-31-5-124/"
WY102 = "https://law.justia.com/codes/wyoming/title-31/chapter-5/article-1/section-31-5-102/"
MS32 = "https://law.justia.com/codes/mississippi/title-63/chapter-32/section-63-32-3/"
BILOXI = "https://biloxi.ms.us/golfcarts/"
HATTIES = "https://www.hattiesburgms.com/cityclerk/golfcarts/"
POPLAR = "https://library.municode.com/ms/poplarville/codes/code_of_ordinances?nodeId=COOR_CH44TRVE"
PASS = "https://pass-christian.com/golf-cart-map-and-low-speed-vehicles-map/"
BAY = "https://www.baystlouis-ms.gov/police/page/golf-carts"
AL173 = "https://law.justia.com/codes/alabama/title-11/title-2/chapter-73/section-11-73-2/"
AUBURN = "https://openline.auburnalabama.org/article/9856/Reminder%20of%20regulations%20for%20low-speed%20vehicles%20in%20Auburn"
TN185 = "https://law.justia.com/codes/tennessee/title-55/chapter-8/part-1/section-55-8-185/"
AR1410 = "https://law.justia.com/codes/arkansas/title-14/subtitle-3/chapter-54/subchapter-14/section-14-54-1410/"
AR614 = "https://law.justia.com/codes/arkansas/title-27/subtitle-2/chapter-14/subchapter-6/section-27-14-614/"
# Numbered state, US, and county routes. Interstates are skipped so they are not opened.
TN_REFS = r"(^|;) ?((US|U\.S\.|SR|TN|State Route|State Highway)[- ]?[0-9]+[A-Z]?|(CR|County Road|County Hwy|County Highway)[- ]?[0-9]+[A-Z]?)($|;| )"
TN_SKIP = r"(^|;) ?I[- ]?[0-9]+|Parkway"
# State and federal highways, including interstates. Miss. Code 63-32-3 allows a crossing, not travel along them.
MS_HWY = r"(^|;) ?((US|U\.S\.|MS|SR|I|Interstate|Hwy|Highway)[- ]?[0-9]+[A-Z]?)($|;| )"
INTERSTATE = r"(^|;) ?I[- ]?[0-9]+[A-Z]?($|;| )"
# Map ceiling for Wyoming. The statute has no posted-speed cap. 75 stays under the router's ban speed of 99,
# and interstate refs are banned by name. A non-interstate road posted 75 mph or less stays open.
WY_CAP = 75

def closed(note, cite, url):
    return {"not_street_legal": True, "max_posted": 0, "cross": False, "note": note, "cite": cite, "url": url}

def both_closed(note, cite, url):
    return {"golf_cart": closed(note, cite, url), "lsv": closed(note, cite, url)}

def speed_rule(cap, note, cite, url):
    o = {"not_street_legal": False, "designated_only": False, "max_posted": cap, "cross": True, "note": note, "cite": cite, "url": url}
    return {"golf_cart": dict(o), "lsv": dict(o)}

AL_NOTE = "Alabama gives no statewide right to drive an LSV or a plain golf cart on a public road. Ala. Code 11-73-2 lets a Class 2 municipality authorize LSVs by ordinance. No local street list is on file for this town, so roads stay closed."
AL_CITE = "Ala. Code 11-73-2: a Class 2 municipality may authorize low-speed vehicles by ordinance. It is not a statewide right, and no street list is on file here."
AR_NOTE = "No Arkansas statute was found that lets an LSV use public roads. Ark. Code 14-54-1410 lets a city authorize golf carts by ordinance, and no street list is drawn, so roads stay closed."
AR_LSV = "Ark. Code 27-14-614 defines a low-speed vehicle only to exclude it from an electric-vehicle fee. It does not say which roads an LSV may use. No operating statute was found, so LSV roads stay closed."
AR_GC = "Ark. Code 14-54-1410: a city may authorize golf carts on city streets by ordinance, not on a street that is also a federal or state highway or a county road. No street list is drawn, so plain golf carts stay red."
MS_CLOSED = "Miss. Code 63-32-3 lets a town authorize golf carts and low-speed vehicles only on streets it designates. No street list is on file here, so roads stay closed."
MS_CITE = "Miss. Code 63-32-3: golf carts and low-speed vehicles only on public roads a municipality designates by ordinance, not along a state or federal highway except to cross."
MT_LSV = "MCA 61-8-378: a low-speed electric vehicle may be operated only by a driver with a low-speed restricted driver's license, and only on a highway posted 25 mph or less. It may not cross a highway posted over 45 mph."
MT_GC = "MCA 61-8-378 also allows a golf cart on a highway posted 25 mph or less when the driver has a low-speed restricted driver's license. No town street list is drawn, so plain golf carts stay red on this map."
WY_CITE = "W.S. 31-5-124 and 31-5-102: a golf cart used away from a golf course is a multipurpose vehicle. It may use public streets and highways except interstates. The statute sets no posted-speed cap."
TN_LSV = "Tenn. Code Ann. 55-8-185: a registered low-speed vehicle may use a state highway posted 45 mph or less or a county road, and may not use an interstate or a controlled-access highway. The statute does not name city streets."
TN_GC = "Tenn. Code Ann. 55-8-185 covers low-speed vehicles and other utility terrain vehicles. It does not open city streets to a plain golf cart. Plain golf carts stay red until a city street list is drawn."
TN_BAND = "state highways posted 45 mph or less and county roads"

# Towns whose ordinance states a speed rule. Roads over that speed stay red. State and federal highways are banned by name.
OPEN_MS = {
 "biloxi": (25, BILOXI, "City of Biloxi: golf carts and low-speed vehicles only on city streets posted 25 mph or less, not on US 90, Pass Road, Popp's Ferry Road, Shriners Boulevard, Old Highway 67, or a state or interstate highway.",
            [r"^(Beach Boulevard|Beach Blvd|Pass Road|Pass Rd|Popp's Ferry Road|Popps Ferry Road|Shriners Boulevard|Shriners Blvd|Old Highway 67|Old Hwy\.? 67)$"]),
 "hattiesburg": (30, HATTIES, "City of Hattiesburg Ordinance 3316: golf carts and low-speed vehicles only on public roads posted 30 mph or less, not on the streets the Traffic Committee listed and not on an MDOT highway or interstate.",
                 [r"^(?:(?:East|West|North|South|E|W|N|S)\.?\s+)?(?:Beverly Hills (?:Dr|Drive)|Bouie (?:St|Street)|Broadway (?:Dr|Drive)|Campbell (?:Dr|Drive)|Campbell (?:Lp|Loop)|Hardy (?:St|Street)|Edwards (?:St|Street)|Golf Course (?:Rd|Road)|Hall (?:Ave|Avenue)|King (?:Rd|Road)|Lincoln (?:Rd|Road)|38th (?:Ave|Avenue)|Oak Grove (?:Rd|Road)|Old (?:Hwy|Highway)\.? 11|Old (?:Hwy|Highway)\.? 42|Pinehills (?:Dr|Drive)|28th (?:Ave|Avenue)|40th (?:Ave|Avenue)|Veterans Memorial (?:Dr|Drive)|4th (?:St|Street)|7th (?:St|Street)|Westover (?:Dr|Drive))$",
                  r"^(?:West|W)\.?\s+Pine (?:St|Street)$"]),
 "poplarville": (25, POPLAR, "Poplarville Code Sec. 44-51 and 44-52: golf carts and low-speed vehicles only on public roads posted 25 mph or less, not on US 11, MS 53, or MS 26. Main Street is closed on this map at all hours because the ordinance closes a stretch of it on weekday daytime.",
                 [r"^(?:(?:North|South|N|S)\.?\s+)?Main Street$"]),
}
# Searched Dec 17 2026. No street list that can be drawn.
CLOSED_MS = {
 "baystlouis": (BAY, "The Bay St. Louis police page says golf carts may be used in most residential areas. It does not name the streets, so roads stay closed."),
 "passchristian": (PASS, "Pass Christian published a golf cart map image. The red streets on that image are not transcribed here, so roads stay closed rather than guessed."),
 "byram": (MS32, "No Byram golf cart or LSV street list was found."),
 "tupelo": (MS32, "No Tupelo golf cart or LSV street list was found."),
}
AL_LOCAL = {
 "auburnal": (AUBURN, "Auburn's police reminder says a standard golf cart is prohibited on city streets. It does not list streets an LSV may use, so roads stay closed."),
}
ASSUME = "Untagged residential, service and unclassified roads are assumed 25 mph. A road posted above the cap would show as legal until a sign or a DOT speed is added. A posted sign still wins."
BOX = "This box is drawn around the dealer, not the city limits, so it can include roads outside the town. A county or town can still ban a specific road."

def src(label, url):
    return {"label": label, "url": url}

def hwy_ban(rx, url, label):
    return {"names": rx, "url": url, "label": label}

def profile(rid, st, town):
    """(rule, enforcement sources, law text, law url, unverified lines)."""
    extra = {}
    if st == "MT":
        rule = {"golf_cart": closed("Plain golf carts stay red on this map. " + MT_GC, MT_GC, MT),
                "lsv": {"max_posted": 25, "cross": True, "who": "a driver with a low-speed restricted license",
                        "note": "Only a driver with a low-speed restricted driver's license. Do not cross a road posted over 45 mph.",
                        "cite": MT_LSV, "url": MT}}
        enf = [src("MCA 61-8-378", MT)]
        law, url = MT_LSV, MT
        unv = [ASSUME, BOX, "The statute forbids crossing a road posted over 45 mph. The router allows a crossing of a faster road at an intersection, so a crossing of a road posted over 45 mph can still be offered. The road itself stays red."]
    elif st == "WY":
        wy = {"not_street_legal": False, "max_posted": WY_CAP, "cross": True, "no_posted_cap": True,
              "note": "No posted-speed cap in the statute. Interstates are banned by name. This map's ceiling is 75 mph so a ban stored as 99 mph stays red.",
              "cite": WY_CITE, "url": WY124}
        rule = {"carts_same_as_lsv": True, "golf_cart": dict(wy), "lsv": dict(wy, who="a golf cart used as a multipurpose vehicle, or an LSV mapped the same way")}
        enf = [src("W.S. 31-5-124", WY124), src("W.S. 31-5-102", WY102)]
        law, url = WY_CITE, WY124
        unv = [ASSUME, BOX, "Wyoming sets no posted-speed cap for a multipurpose vehicle. Interstates stay red. A public road posted 75 mph or less stays open."]
        extra["bans"] = [hwy_ban(INTERSTATE, WY124, "W.S. 31-5-124: no multipurpose vehicle on an interstate highway")]
    elif st == "MS" and rid in OPEN_MS:
        cap, u, note, names = OPEN_MS[rid]
        cite = note
        rule = speed_rule(cap, note, cite, u)
        bans = [hwy_ban(n, u, note) for n in names]
        bans.append(hwy_ban(MS_HWY, MS32, "Miss. Code 63-32-3: no golf cart or low-speed vehicle along a state or federal highway except to cross"))
        enf = [src(town + " golf cart rules", u), src("Miss. Code 63-32-3", MS32)]
        law, url = cite, u
        unv = [ASSUME, BOX, "Streets the ordinance names as prohibited are banned end to end. A state or federal highway is banned end to end even when its posted speed is within the cap."]
        extra["bans"] = bans
    elif st == "MS":
        u, found = CLOSED_MS[rid]
        rule = both_closed(MS_CLOSED + " " + found, MS_CITE, MS32)
        enf = [src("Miss. Code 63-32-3", MS32)] + ([src(town + " golf cart page", u)] if u != MS32 else [])
        law, url = MS_CITE + " " + found, MS32
        unv = [found, BOX]
    elif st == "AL":
        rule = both_closed(AL_NOTE, AL_CITE, AL173)
        enf = [src("Ala. Code 11-73-2", AL173)]
        law, url = AL_CITE, AL173
        unv = [BOX, "Gulf Shores and Foley stay on their own local rules. This town has no street list of that kind."]
        if rid in AL_LOCAL:
            u, found = AL_LOCAL[rid]
            enf.append(src(town + " LSV reminder", u))
            unv.insert(0, found)
            law = found + " " + law
    elif st == "TN":
        rule = {"golf_cart": closed("Plain golf carts stay red. " + TN_GC, TN_GC, TN185),
                "lsv": {"designated_only": True, "max_posted": 45, "cross": True, "public_band": TN_BAND,
                        "note": "Only a state highway posted 45 mph or less, or a county road, when this map has its route number. City streets stay closed. A county road posted over 45 mph stays closed on this map.",
                        "cite": TN_LSV, "url": TN185}}
        enf = [src("Tenn. Code Ann. 55-8-185", TN185)]
        law, url = TN_LSV, TN185
        unv = ["A state or US highway, or a county road, opens only when its route number is on the road and the posted speed is 45 mph or less. A road with no route number stays closed, including a city street and a county road that is not numbered on this map. A state highway with no posted speed stays closed. Interstates and roads tagged controlled-access (expressway) stay closed.",
               BOX]
        extra["bans"] = [hwy_ban(INTERSTATE, TN185, "Tenn. Code Ann. 55-8-185: no utility terrain vehicle on an interstate highway")]
        extra["designate_refs"] = {"refs": TN_REFS, "skip": TN_SKIP, "url": TN185,
                                    "label": "Tenn. Code Ann. 55-8-185: state highways posted 45 mph or less and numbered county roads"}
        extra["designate_max"] = 45
    elif st == "AR":
        rule = {"golf_cart": closed(AR_NOTE, AR_GC, AR1410), "lsv": closed(AR_NOTE, AR_LSV, AR614)}
        enf = [src("Ark. Code 14-54-1410", AR1410), src("Ark. Code 27-14-614", AR614)]
        law, url = AR_NOTE, AR1410
        unv = [BOX, "Ark. Code 27-14-614 defines a low-speed vehicle and does not grant a road right. No operating statute was found."]
    else:
        raise ValueError(rid)
    extra.setdefault("bans", [])
    return rule, enf, law, url, unv, extra

# Region id -> LSV max_posted after not_street_legal zeroes it. Open Mississippi towns keep their cap.
def caps(ids_states):
    out = {}
    for rid, st in ids_states:
        rule, *_ = profile(rid, st, rid)
        lsv = rule["lsv"]
        out[rid] = 0 if lsv.get("not_street_legal") else lsv["max_posted"]
    return out

OPEN_IDS = set(OPEN_MS)

def guide(st, rid, town):
    """Town-guide fields: answer, golf cart row, lsv row, rule rows, faq."""
    cap1 = lambda s: s[0].upper() + s[1:]
    if st == "MT":
        return ("Street-legal LSVs yes, on roads posted 25 mph or less, and only with a low-speed restricted driver's license. In {n}, plain golf carts stay red on this map.",
                ("limited", "Not drawn on this map", "25 mph", "Low-speed restricted license, statute only"),
                ("yes", "Roads posted 25 mph or less", "25 mph", "Low-speed restricted driver's license"),
                [("LSV roads", cap1(MT_LSV), "MCA 61-8-378", MT), ("Golf carts", cap1(MT_GC), "MCA 61-8-378", MT)],
                [("Can I drive a regular golf cart in {n}?", "Not on this map. Montana allows a golf cart on a road posted 25 mph or less only when the driver has a low-speed restricted license, and no town street list is drawn here.")])
    if st == "WY":
        return ("Yes. In {n}, a golf cart used away from a golf course is a multipurpose vehicle. It may use public roads except interstates. The statute sets no posted-speed cap. An LSV is mapped the same way because Wyoming has no separate LSV road statute.",
                ("yes", "Public roads except interstates", "No posted cap", "Multipurpose vehicle, licensed driver"),
                ("yes", "Public roads except interstates", "No posted cap", "No separate LSV statute, mapped as a multipurpose vehicle"),
                [("Multipurpose vehicle", cap1(WY_CITE), "W.S. 31-5-124", WY124),
                 ("Golf cart definition", "A golf cart on the way to, from, or on a golf course is not a multipurpose vehicle. This map shows the away-from-the-course case.", "W.S. 31-5-102", WY102)],
                [("Can I take a golf cart on the interstate in {n}?", "No. Wyoming bars a multipurpose vehicle from interstate highways.")])
    if st == "MS" and rid in OPEN_MS:
        cap, u, note, _ = OPEN_MS[rid]
        return (f"Yes, on the streets {town} designates. In {{n}}, golf carts and low-speed vehicles may use roads posted {cap} mph or less. State and federal highways stay red except to cross. Named prohibited streets stay red.",
                ("yes", f"Roads posted {cap} mph or less, except banned streets", f"{cap} mph", "City registration"),
                ("yes", f"Same streets as golf carts, posted {cap} mph or less", f"{cap} mph", "City registration"),
                [("Town rule", note, town + " golf cart rules", u), ("State rule", cap1(MS_CITE), "Miss. Code 63-32-3", MS32)],
                [("Can I drive a golf cart on a state highway in {n}?", "No. You may cross a state or federal highway. You may not drive along it.")])
    if st == "MS":
        u, found = CLOSED_MS[rid]
        rows = [("State rule", cap1(MS_CITE), "Miss. Code 63-32-3", MS32)]
        if u != MS32: rows.append(("Town page", found, town + " golf cart page", u))
        return ("Roads are closed on this map. In {n}, Mississippi allows golf carts and low-speed vehicles only on streets the town designates, and that street list is not drawn here.",
                ("no", "Not drawn on this map", "n/a", "No street list on file"),
                ("no", "Not drawn on this map", "n/a", "No street list on file"),
                rows,
                [("Can I drive a regular golf cart in {n}?", "Not on this map. " + found)])
    if st == "AL":
        rows = [("State rule", AL_CITE, "Ala. Code 11-73-2", AL173)]
        extra = ""
        if rid in AL_LOCAL:
            u, found = AL_LOCAL[rid]
            rows.append(("City reminder", found, town + " police reminder", u))
            extra = " " + found
        return ("Roads are closed on this map. Alabama gives {n} no statewide right to drive an LSV or a plain golf cart, and no local street list is on file." + extra,
                ("no", "Not on public roads", "n/a", "No street list on file"),
                ("no", "Not on public roads", "n/a", "No local LSV street list"),
                rows,
                [("Can I drive a golf cart in {n}?", "Not on this map. A local ordinance and a street list would be required, and none is drawn here.")])
    if st == "TN":
        return ("Street-legal LSVs only on state highways posted 45 mph or less and on county roads. In {n}, city streets stay closed. Plain golf carts stay red.",
                ("no", "Not on city streets", "n/a", "No city street list on file"),
                ("limited", "State highways posted 45 mph or less, and county roads", "45 mph", "Registered and insured. City streets stay closed"),
                [("LSV roads", cap1(TN_LSV), "Tenn. Code Ann. 55-8-185", TN185), ("Golf carts", cap1(TN_GC), "Tenn. Code Ann. 55-8-185", TN185)],
                [("Can I drive an LSV on a city street in {n}?", "Not on this map. The statute names state highways and county roads. It does not name city streets, and no city rule opening them is drawn here.")])
    if st == "AR":
        return ("Roads are closed on this map. In {n}, no Arkansas statute was found that lets an LSV use public roads, and a plain golf cart needs a city ordinance that is not drawn here.",
                ("no", "Not on public roads", "n/a", "City ordinance required, none drawn"),
                ("no", "Not on public roads", "n/a", "No LSV road statute found"),
                [("Golf carts", AR_GC, "Ark. Code 14-54-1410", AR1410), ("Low-speed vehicles", AR_LSV, "Ark. Code 27-14-614", AR614)],
                [("Can I drive a golf cart in {n}?", "Not on this map. Arkansas leaves golf carts to a city ordinance, and no street list is drawn here.")])
    raise ValueError(st)

def guide_bans(st, rid):
    if st == "MT":
        return [("Roads posted over 25 mph", "Not for an LSV. Do not cross a road posted over 45 mph", False)]
    if st == "WY":
        return [("Interstate highways", "No multipurpose vehicles", False)]
    if st == "TN":
        return [("City streets", "The statute does not name them, so they stay closed", False),
                ("Interstate highways", "Closed", False),
                ("State highways posted over 45 mph", "Closed. A county road posted over 45 mph also stays closed on this map", False)]
    if st == "MS" and rid in OPEN_MS:
        cap = OPEN_MS[rid][0]
        return [("State and federal highways", "Cross only, do not drive along them", True),
                ("Streets the city prohibits", "Closed", False),
                (f"Roads posted over {cap} mph", "Closed", True)]
    if st == "AR":
        return [("Public roads", "Closed until an LSV road statute or a city golf cart street list is drawn", False)]
    return [("Public roads", "Closed on this map until an official street list is drawn", False)]
