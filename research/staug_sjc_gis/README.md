# St. Augustine, FL: county sign inventory and ordinance scrub (Dec 1 2026)

Trigger: St. Augustine was the busiest region after San Diego with about 73.6% of road miles assumed (inferred 25 mph, no source).
Approved by Max (t633s3535, recs 3 and 4 of the map quality report).

## GIS layers checked (St. Johns County and City of St. Augustine)

| Layer | URL | Speed field? | Result |
|---|---|---|---|
| **SJC Public Works TrafficSign (SignPlate)** | https://maps.sjcpw.us/pwags/rest/services/Open_Data/TrafficSign/MapServer/0 | `SIGNTEXT` on MUTCD `R2-1` (Speed Limit) signs; 44,890 signs countywide, 1,447 R2-1 in the region bbox, 1,415 with a readable limit | **Used.** One official posted-speed fact per sign. |
| SJC CountyMaintainedRoads (WMAS) | https://services.arcgis.com/EzsazWbpzy8Fv5VV/arcgis/rest/services/CountyMaintainedRoads_wmas/FeatureServer/0 | `SPEEDLIMIT`, but only 46 of 8,175 roads have a value (all subdivision streets) | Not usable |
| SJC GIS Road | https://www.gis.sjcfl.us/portal_sjcgis/rest/services/Hosted/Road/FeatureServer/0 | none (class, maintenance only) | Not usable |
| City of St. Augustine City Roads | https://services.arcgis.com/2HXAtOKdBRSMj8is/arcgis/rest/services/RoadCenterlineCity/FeatureServer/0 | none (class only) | Not usable |
| FDOT Maximum Speed Limit TDA | https://services1.arcgis.com/O1JpcwDW8sjYuddV/arcgis/rest/services/Maximum_Speed_Limit_TDA/FeatureServer/0 | `SPEED`, state roads only | Already applied through `cache/staug_dot.json` (110 lines, same count on Dec 1) |
| FHWA 2022 speed limit study | geo.dot.gov Hosted/FHWA__2022_Speed_Limit_Study_Results__All_States | NHS only | Already applied (16 lines) |

Note: a web search first surfaced https://webmaps.sjcounty.net/.../SJCNM_RoadMap/MapServer/24 "Posted Speed Limits". That is San Juan County, **New Mexico**. It was not used.

## Ordinances read (text in research/staug_ordinance/, PDF sha256 below)

| Text | What it says | Effect here |
|---|---|---|
| St. Johns County Ord. 2018-42 Sec. 6.B | Golf carts only on a Designated County Road, which must be posted 25 mph or less (Sec. 5.A.i) | Not modeled: no public list or map of Designated County Roads exists. Florida golf-cart mode stays designated-only. |
| Ord. 2018-42 Sec. 6.D (unchanged by Ord. 2024-7) | An LSV may use a County Road posted 35 mph or less that is not a Prohibited County Road, and may cross a faster road at an intersection | The LSV rule behind every closure and opening below. No public list of Prohibited County Roads exists. |
| Ord. 2024-7 | Amends Sec. 6 A, G to P (age, equipment, multi-use path 15 mph); not D | None |
| City of St. Augustine Ord. 2019-02 | Amends Code Ch. 24 (sidewalks, shared mobility devices, restricted vehicles). **Contains no golf cart street designation and no street speed rule.** | The earlier region note cited a third-party summary (golfcartsearch) for "designated Historic District streets and 25 mph roads". The official text does not say that. Note corrected in `research/regions/staug.json`; nothing modeled from it. |

PDF sha256: ORD2018-42.pdf `46521ac43e5dea3e0f108996c97a955a4f8d7ec3217827a818aee8461fdca97b`, ORD2024-7.pdf `0f621450e71ab179d58101d433c0b97786a6c083386255f7c3b9163269d78356`, ord2019-02.pdf (ordinancewatch.com copy) `8accdd0191a56557be52e2a33d5e2c8bde41b126a89bfb8fe91332ec60de110a`.
Sources: https://stjohnsclerk.com/minrec/OrdinanceBooks/2018/ORD2018-42.pdf, https://stjohnsclerk.com/minrec/OrdinanceBooks/2024/ORD2024-7.pdf, https://www.ordinancewatch.com/files/82613/LocalGovernment126588.pdf

## Method (new `gis_signs` setting in scripts/build_region.py, used only by staug)

- `speed_signs_extract.json` holds every R2-1 sign in the bbox (id, parsed mph, position, raw text). 32 had no readable limit and are listed under `unparsed`.
- A sign belongs to the one nearest OSM way within 15 m. A way takes a speed only when its signs do not straddle 35 mph (all equal: that speed; all at or under 35: the highest; all over 35: the lowest). A way whose signs straddle 35 is decided per segment from the signs nearest each segment.
- Opening a road that was closed needs 2 or more agreeing signs. Closing needs one.
- Official FDOT/FHWA lines, bans, overrides and Street View checks still win. Mapillary loses to the county signs.
- The label on each segment names the layer, the sign ids and the speed read.

## What changed (diff_summary.txt, from `scripts/region_diff.py staug`)

- Assumed share of road miles 73.6% to 47.3%. About 181 miles now read from official signs, most unchanged at 25 mph but now sourced (Shores Blvd 30 mph, Kings Estate Rd and Dobbs Rd 35 mph, and so on).
- Legal-state changes (LSV, cap 35):

| Road | Change | Miles | Signs (layer ids) | Rule |
|---|---|---|---|---|
| Rolling Hills Drive | closed (was assumed 25, signs read 40) | 0.48 | SN0114430, SN0114434, SN0114435 (40 mph). SN0116057 reads 35 on one piece, left open. | Ord. 2018-42 Sec. 6.D, F.S. 316.2122 |
| Four Mile Road | closed (was Mapillary 35) | 0.24 | SN0020782 (45 mph) | same |
| Lewis Speedway | 0.05 closed, 0.14 opened (was Mapillary) | 0.19 | 45 mph: SN0016113, SN0020117, SN0023350, SN0023352. 35 mph: SN0017228, SN0017232, SN0019610, SN0023210, SN0023273 | same |
| Avenue A | opened (was Mapillary 45) | 1.17 | SN0015746, SN0015748, SN0015838, SN0016853 (35 mph, four signs) | same |
| **Total** | **closed 0.77 mi, opened 1.31 mi** | | | |

## Left alone and why

- CR 214 (1.34 mi, closed): a single 35 mph sign (SN0023627). One sign does not open a primary-class road.
- Old Moultrie Road: signs read 35 and 40. Legality is unchanged: a lone 35 mph sign does not open a stretch Mapillary reads at 40.
- Wildwood Drive: signs read 25 and 40 on one way and the FDOT-sourced 40 stands. Needs a person to look.
- Sides of Rolling Hills Drive with no sign inside 15 m stay assumed (0.57 mi). That is the first thing to check by hand.
- Golf cart mode: nothing modeled, because neither the county nor the city publishes designated streets.
- Signs do not say direction or exact start and end of a zone. A way is only as precise as the signs near it.

## Before and after (LSV mode)

shots/rolling_hills_dr_{before,after}.jpg, shots/four_mile_rd_*.jpg, shots/avenue_a_*.jpg, shots/lewis_speedway_*.jpg.
