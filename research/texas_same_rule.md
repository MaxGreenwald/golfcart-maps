# Texas: golf carts follow the LSV rule (Max t674u and t675u)

Rule: in every Texas region golf cart mode is the LSV rule, roads posted 35 mph or less (`rules.json` TX `carts_same_as_lsv`, mechanism in `public/roadrule.js`).
A road a town bans for golf carts only (Rockport Code Sec. 98-133(a), Surfside Beach Code Sec. 46-171) stays red in golf cart mode.

Basis: Max t674u ("make sure we carve out special rules for texas") and t675u ("golf carts and lsvs are all allowed"). Source: Mark Searcy (Mark's Karts, Galveston), call with Max on Dec 8 2026:
"Galveston doesn't have an LSV law. It's the same as golf carts." Law: Tex. Transp. Code 551.303 (a neighborhood electric vehicle may use a street posted 45 mph or less and may not go faster than 35 mph)
and 551.403, 551.404 (golf carts, posted 35 mph or less). 551.304 is a separate limited-operation section, not the 45 mph rule. The 35 mph cap fits both laws, so it stays.

## Roads that change color in golf cart mode, compared with master

Counts are unique road segments in the committed tiles, from `node scripts/texas_same_rule_impact.js --before <master roadrule.js>`. Nothing turns red anywhere,
and the default LSV view changes nowhere. Galveston's number is the rule change only; #154 changes Galveston road data separately.

| Region | Status | Segments | Road miles | Red to green (segments) | Red to green (miles) | Green to red | Roads at 36 to 45 mph, not opened |
|---|---|---|---|---|---|---|---|
| Port Aransas, TX | live | 3769 | 235.27 | 270 | 10.88 | 0 | 50 (2.59 mi) |
| Galveston, TX | live | 12948 | 833.22 | 1486 | 107.23 | 0 | 123 (15.55 mi) |
| South Padre Island, TX | live | 2202 | 104.65 | 872 | 41.79 | 0 | 5 (0.35 mi) |
| Rockport / Fulton, TX | live | 3742 | 321.19 | 92 | 10.35 | 0 | 84 (6.13 mi) |
| Bolivar Peninsula, TX | live | 2098 | 287.27 | 187 | 20.36 | 0 | 36 (5.1 mi) |
| North Padre & Mustang Island, TX | beta | 1383 | 98.58 | 223 | 15.28 | 0 | 0 (0 mi) |
| Horseshoe Bay, TX | beta | 2024 | 165.71 | 293 | 21.39 | 0 | 1 (0.53 mi) |
| Surfside Beach, TX | beta | 753 | 90.71 | 30 | 1.86 | 0 | 41 (4.25 mi) |
| Total | | | | 3453 | 229.14 | 0 | |
