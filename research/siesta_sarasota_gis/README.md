# Siesta Key / Sarasota, FL: Midnight Pass Road LSV ban and Sarasota County Street GIS speeds (2026-12-01)

## Official sources

| What | Source | Used for |
|---|---|---|
| Res. 2014-150, "prohibition of low-speed vehicles on Midnight Pass Road from Vista Hermosa Circle to Sanderling Road" (adopted 4-1) | Sarasota County BCC minutes, https://sarasotacounty.granicus.com/MinutesViewer.php?clip_id=2789&view_id=37 . Verbatim excerpt and page sha256 in `bcc_minutes_2014-08-27_excerpt.txt` | `bans` entry in `research/regions/siesta.json` |
| Res. 2014-149, same stretch lowered 40 to 35 mph | same minutes | confirms the 35 mph layer value starts at the Sanderling Rd end |
| Street centerlines, field `speedlimit` | https://ags3.scgov.net/server/rest/services/Hosted/Street/FeatureServer/0 (queried 2026-12-01) | `gis_lines` in `research/regions/siesta.json`; extract in `street_speed_extract.json` (every non-local feature within about 0.03 degrees of the bbox plus any feature over 35, with OBJECTID) |

Only the minutes were found online; the resolution text itself was not. The ends of the ban are therefore the two junctions named in the title, read from the county's own Street layer: Sanderling Rd meets Midnight Pass Rd at (27.24286, -82.52843) and the Vista Hermosa Cir stem meets it at (27.24804, -82.53216). That is 13 segments, 0.43 mi.

## What changed (`diff_summary.txt` has every road)

Built with `scripts/rebuild_delta.py`, not a plain rebuild. The Siesta OSM cache was re-extracted on Nov 22 and the committed tiles date from Oct 25, so a plain rebuild moves about 4.5 mi open and 4.3 mi closed for reasons unrelated to this change. The tool builds the region twice from the same cache (before and after the config edit) and patches only the segments that differ into the committed tiles. 967 segments differ between the two builds; 964 patched, 0 unmatched, 3 left alone (Stickney Point Rd, West University Pkwy, Washington Blvd: the committed speed or code is not what the cache gives, so the tool does not touch them). All other segments are byte-for-byte as committed.

| | miles |
|---|---|
| Closed to LSVs | 3.15 |
| Opened | 0.25 |
| Source or speed only (no legal change) | 44.9 |
| Assumed (`i`) share of miles | 72.8% to 71.3% |

Closed:
- Midnight Pass Rd, Vista Hermosa Cir to Sanderling Rd: 0.43 mi, ban (99, flag 1), cites Res. 2014-150. Before, this stretch read as OK at an assumed 25.
- Midnight Pass Rd, south of Sanderling Rd (27.227 to 27.243): 1.33 mi, layer posts 40 (was assumed 25).
- Washington Blvd 0.62 mi (layer 45/50; Mapillary read 30/35), Higel Ave 0.35 mi (layer 40; one stretch OSM-tagged 30, rest assumed 25), 17th St 0.24 mi (layer 45, was assumed 25), Kestral Park Way N 0.14 mi (layer 40; OSM tag 20), Bahia Vista St 0.05 mi.

Opened: Southgate Circle 0.23 mi (was assumed 99; layer 35 on 2 or more features) and a 22 m piece of 17th St (no limit of its own; the patched neighbours now give 35 on both sides, so the builder's same-road heal gives it 35, code `n`). The stale allowlist entry for that piece is removed.

Rules (scripts/build_region.py `gis_line_for`, scripts/gis_lines.py): non-local classes only (primary, secondary, tertiary, unclassified); a segment takes a layer speed only when 60% of its sample points sit within 12 m of a layer line running the same way, every matched feature carries the same speed, and the OSM name and layer name share a core word. Over 35 closes. At or under 35 sets the speed. A closed segment opens only when it was assumed (`i`) and 2 or more layer features agree. Mapillary, OSM-tag or Street View evidence over 35 is never overruled by a layer value of 35 or less. Where such evidence and the layer both sit at 35 or less but differ (25 vs 30), the sign-backed value stays. Existing ordinance bans and speed_names win over the layer.

## Not resolved (left as the data had them)

Layer says 30 where independent evidence says over 35. These stay closed, so nothing here opens a road on the county's word alone:
- Gulf of Mexico Dr 30 vs Mapillary 45; Stickney Point Rd 30 vs OSM 45; N Lockwood Ridge Rd 30 vs Mapillary 45; John Ringling Blvd 30 vs OSM 40; Midnight Pass Rd (a 30 mph stretch) vs Mapillary 40. Many Sarasota layer values at 25 and 30 may be defaults rather than posted limits, so they are used to confirm and to close only, never to open a sign-backed road.

Closed on the layer against an OSM tag or Mapillary reading at 35 or less (worth a ground check): Higel Ave 40 vs tag 30, Kestral Park Way N 40 vs tag 20, N Washington Blvd 45/50 vs Mapillary 30/35.

Other: golf-cart mode in Florida is designated-only and Sarasota County has designated no Siesta Key streets, so no golf-cart change. One same-road island (Higel Ave, 192 m at 40 between 25/30 stretches) is on `research/red_island_allowlist.json` as source-confirmed, citing the layer.

Screenshots in `shots/` (LSV mode, before = master, after = this branch): `midnight_pass_ban`, `midnight_pass_south`, `higel_ave`.
