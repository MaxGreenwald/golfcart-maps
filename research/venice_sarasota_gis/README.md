# Sarasota County Street GIS extract (Venice, FL)

Official written source for the Venice posted-speed fix (north Pinebrook Road at 40 mph, and the LSV-open eastern mainline of Laurel Road East at 40 or 45 mph).

- Layer: [Sarasota County Street GIS](https://ags3.scgov.net/server/rest/services/Hosted/Street/FeatureServer/0)
- Field: `speedlimit`
- Queried: 2026-11-23
- Records: see `speedlimit_extract.json` (OBJECTID, Street ID, speed, maintenance entity, last update in PT)

Tracy Self, Office Manager, City of Venice Public Works, replied on 2026-11-23 that these are Sarasota County roads and that the speed limit should be posted. She did not give a miles-per-hour figure. The speeds in this extract come from the county Street layer, not from that email.

This extract is the cited source for `research/regions/venice.json` `speed_names`.

## Whole-layer pass (2026-12-01)

`street_speed_extract.json` holds every non-local feature of the same layer within about 0.03 degrees of the Venice bbox (so ways that run past the bbox edge are covered) plus any feature over 35 (field `speedlimit`, OBJECTID, queried 2026-12-01). `research/regions/venice.json` `gis_lines` applies it to every non-local segment (rules in `research/siesta_sarasota_gis/README.md` and scripts/gis_lines.py). `speed_names` still win where they overlap. `diff_summary.txt` lists every road.

Built with `scripts/rebuild_delta.py --also-drifted "Sarasota County GIS Street"` because Venice has no committed OSM cache (fetched fresh) and the committed tiles were built without Mapillary (0 Mapillary segments; the Mapillary API has since returned 295 signs for the bbox). 979 segments differ between the before and after builds; 978 patched, 1 left alone (US 41 By-Pass, a drifted segment the patch would have opened). 397 of those patches are on segments whose committed speed or code differs from a fresh build only because of that drift; each cites the county layer and none opens a road.

| | miles |
|---|---|
| Closed to LSVs | 8.73 |
| Opened | 1.32 |
| Source or speed only | 56.64 |
| Assumed (`i`) share of miles | 85.6% to 79.4% |

Closed (were assumed 25 or OSM-tagged 35): Knights Trail Rd 4.61 mi at 45 (3.5 mi of that is one OSM way that runs north from the Venice bbox edge at 27.155 to 27.193, so most of it lies outside the live Venice area), Honore Ave 1.92 mi at 45, Border Rd 1.59 mi at 40, Tamiami Trail 0.41 mi (OSM 35, layer 45), Shamrock Dr 0.13 mi at 45, East Venice Ave 0.07 mi (OSM 35, layer 45).
Opened: Jacaranda Blvd 1.32 mi (was assumed 99 on a primary; layer 35 on 2 or more features). Choice for Max: the rule opens a closed assumed segment on 2+ agreeing county features; a stricter rule would never open a primary-class road from the layer alone.
Settled with the county value, no legal change: Center Rd (open, layer 30/35), south Pinebrook Rd (open, 25/30/35), Albee Farm Rd, North, South (still closed, layer 40), Laurel Rd East secondary (still closed, 40/45).
Kept closed against the layer: East Venice Ave (OSM 45 vs layer 30/35) and N Tamiami Trl (OSM or Mapillary 40 vs layer 35).
Screenshots in `shots/` (`honore_ave`, `knights_border`, `jacaranda`).
