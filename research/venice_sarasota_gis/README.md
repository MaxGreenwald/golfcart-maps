# Sarasota County Street GIS extract (Venice, FL)

Official written source for the Venice posted-speed fix (north Pinebrook Road at 40 mph, and the LSV-open eastern mainline of Laurel Road East at 40 or 45 mph).

- Layer: [Sarasota County Street GIS](https://ags3.scgov.net/server/rest/services/Hosted/Street/FeatureServer/0)
- Field: `speedlimit`
- Queried: 2026-11-23
- Records: see `speedlimit_extract.json` (OBJECTID, Street ID, speed, maintenance entity, last update in PT)

Tracy Self, Office Manager, City of Venice Public Works, replied on 2026-11-23 that these are Sarasota County roads and that the speed limit should be posted. She did not give a miles-per-hour figure. The speeds in this extract come from the county Street layer, not from that email.

This extract is the cited source for `research/regions/venice.json` `speed_names`.

## Whole-layer pass (2026-12-01)

`street_speed_extract.json` holds every non-local feature of the same layer inside the Venice bbox plus any feature over 35 (field `speedlimit`, OBJECTID, queried 2026-12-01). `research/regions/venice.json` `gis_lines` applies it to every non-local segment (rules in `research/siesta_sarasota_gis/README.md` and scripts/gis_lines.py). `speed_names` still win where they overlap. Built with `scripts/rebuild_delta.py` because Venice has no committed OSM cache (fetched fresh; 972 segments differ between the before and after builds, all patched, none unmatched). `diff_summary.txt` lists every road.

| | miles |
|---|---|
| Closed to LSVs | 4.44 |
| Opened | 0.38 |
| Source or speed only | 56.9 |
| Assumed (`i`) share of miles | 85.6% to 80.3% |

Closed (all were assumed 25 or OSM-tagged 35): Honore Ave 1.92 mi at 45, Knights Trail Rd 1.07 mi at 45, Border Rd 0.84 mi at 40, Tamiami Trail 0.41 mi (OSM 35, layer 45), Shamrock Dr 0.13 mi at 45, East Venice Ave 0.07 mi (OSM 35, layer 45).
Opened: Jacaranda Blvd 0.38 mi (was assumed 99; layer 35 on 2 or more features).
Settled with the county value, no legal change: Center Rd (open, layer 30/35), south Pinebrook Rd (open, 25/30/35), Albee Farm Rd, North, South (still closed, layer 40), Laurel Rd East secondary (still closed, 40/45).
Kept closed against the layer: East Venice Ave (OSM 45 vs layer 30/35) and N Tamiami Trl (OSM 40 vs layer 35).
Screenshots in `shots/` (`honore_ave`, `knights_border`, `jacaranda`).
