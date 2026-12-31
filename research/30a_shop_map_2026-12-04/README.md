# 30A shop map (South Walton Golf Cart Rentals, Dec 4 2026)

Source (untrusted shop data): emailed Dec 4 2026 by South Walton Golf Cart Rentals: "The red areas are neighborhoods that do not allow street legal carts on property or on there roads." Google My Map `mid=1MhmjGNBHnBapMGvZk_m8kWItwvVQySs` ("Cannot Rent Areas"). KML export saved here as `south_walton_cannot_rent_areas.kml` (fetched Dec 4 2026, 64 placemarks).

What the map is: a list of places where this one shop cannot rent. Its own notes say so ("Cannot Rent", "Only homeowners can rent", "Exclusive vendor agreement w/ 30a Gulf Carts"). Many of these communities allow owner carts or one approved vendor, so the shop map alone is not an LSV road ban. The popup text says so for each tier.

## How it is modeled

Same format as the Sheriff LSV map bans in `research/regions/30a.json` "bans": a `per_segment` ban gives each road segment inside the area code `v`, speed 99, so it is blocked for LSVs and golf carts and a posted sign never lifts it. New in `scripts/build_region.py`: a ban may carry `poly` (a `research/city_limits/sw_*.json` file, segment midpoint inside) and `not_names` (public roads that stay open: county highways, CR 30A, US and state roads, Scenic Gulf Dr). Cart paths are not touched. Each ban has a `tier`:

| tier | label starts with | popup |
|---|---|---|
| official_ban | `Community rule: ` | Avoid: LSVs not allowed here (community rule) |
| official_rental | `Community rule, rentals only: ` | Avoid: outside rental LSVs not allowed here (community rule) |
| shop_only | `Shop map only (South Walton Golf Cart Rentals, Dec 4 2026): ` | Avoid: a rental shop's map says LSVs aren't allowed here (shop map only, not confirmed) |

Roads already banned from the Sheriff map (Alys, Seacrest, Rosemary named streets) keep their Sheriff source. Edge gaps exist where a road segment's midpoint falls just outside the shop's polygon (for example a 12 m stub of Sea Garden St).

## Areas (red = fill FF5252 or A52714 in the KML)

`areas.json` has the machine-readable version (polygon file, label, URL, shop note). Segment and mile counts are what flipped from open to blocked.

| # | Area (KML name) | Shop note | Official source and quote | Tier | Segments / miles |
|---|---|---|---|---|---|
| 7 | Rosemary Beach | Cannot rent unless handicap approval from Rosemary | https://rosemarybeach.com/faq/ : "Effective March 1, 2014, the Rosemary Beach Property Owners Association placed a ban on all golf carts, all-terrain vehicles (ATV's), low-speed vehicles (LSV's), motor scooters or similar off street vehicles within the community." | official_ban | 37 / 1.1 (plus the named streets already banned under the Sheriff map) |
| 9 | Alys Beach | Cannot rent | https://www.readkong.com/page/new-owner-information-alys-beach-4426398 (copy of the ABNA new owner information): "Golf carts and low-speed vehicles (LSVs) are no longer allowed at Alys Beach." Not checked against alysbeach.com directly. | official_ban | 103 / 3.9 |
| 8 | Seacrest Beach | Cannot Rent | https://seacrestbeachcommunity.com/association/community-rules-abridged/ : "Effective January 1st, 2022, golf carts, low-speed vehicles (LSVs), Mokes, ... are prohibited within Seacrest Beach. Notwithstanding the foregoing prohibition, golf carts and LSVs may be operated within Seacrest Beach by: a) Seacrest Beach homeowners and b) association staff". Streets are also red on the Sheriff map (Oct 21 audit). | official_ban (owners excepted) | 87 / 2.9 |
| 13 | Adagio Condos | Golf Carts are not allowed on our property per Adagio HOA rules | https://adagioassociation.communitysite.com/p/Complete-Rules : "No golf carts or ATVs are allowed even if licensed as 'street legal' vehicles with license plates." | official_ban | 3 / 0.02 |
| 1, 2 | Watercolor (2 polygons) | Can only rent on weeks not sold out... Drop at WC Publix | https://www.mywatercolorcommunity.com/DocumentCenter/View/209/Low-Speed-Vehicles--Electric-Bicycles-Policy-PDF (July 30 2020 amendment, read as a scan): the Association "prohibits the operation of Low Speed Vehicles ... and Golf Carts ... on the private roads of the Watercolor community unless registered and operated in accordance with the rules". The HOA LSV page (https://fl-wcca.civicplus.com/320, search excerpt) says "The Electric Cart Company is the exclusive cart operator for WaterColor." Owner carts are allowed. | official_rental | 369 / 16.1 |
| 5 | Watersound (west polygon, Tumblehome, Sextant, Moon lanes = Watersound West Beach) | Only homeowners can rent | https://watersoundwb.org/download-documents.php?conn=&docdate=2025-06-26&id=859&size=170316&tm=0 (Rules Renters 2025): "RENTAL GOLF CARTS ARE NOT PERMITTED IN WEST BEACH." "Only owner owned golf carts, which are registered and display a West Beach decal, are permitted." | official_rental | 49 / 2.2 |
| 6 | Prominence | Exclusive vendor agreement w/ 30a Gulf Carts | https://prom30a.com/Prominence-LSV-Policy.pdf : "The POA has contracted an exclusive vendor for short-term LSV rentals. No other vendor is permitted." | official_rental | 92 / 3.9 |
| 15, 16 | Sandestin Resort (2 polygons) | Cannot Rent | https://www.sandestinowners.com/download/12/security/5909/golf-cart-policy-rev22_app-1-22-2026 (Rev. 22, Jan 22 2026): "Rental golf carts on the Property are prohibited, except for no more than 12 carts owned by Baytowne Marina for the use of short-term (less than six months) boat slip occupants." Owner and long-term lease carts are allowed. | official_rental | 650 / 33.0 |
| 22 | Carillon Beach (Bay County, Panama City Beach) | Cannot Rent. Vendor is Coastal Cars & Carts | https://carillonbeach.com/wp-content/media/Carillon_Beach_Golf_Cart_Policy_2022.pdf : "Only companies which have been approved by the Association and have entered into a contract with the Association may rent Golf Carts/LSVs for use on Carillon Beach property." | official_rental | 62 / 3.1 |
| 0 | Gulf Trace | Cannot Rent | none found. The HOA rules summary (https://gulftracehoa.com/wp-content/uploads/2026/03/GTHOA-Rules-and-Regs-v4.pdf) only says "Golf carts may be parked in the garage but not on the driveway or street." A competing shop says owner carts only. | shop_only | 12 / 0.9 |
| 4 | Watersound (east polygon, Compass Point Way, Boat Wright Way = Watersound Beach) | Only homeowners can rent | none found (HOA page not located). Realtor and rival shop pages say rental carts are not allowed behind the gates. | shop_only | 81 / 3.4 |
| 3 | North and South Ryan | Cannot Rent | none found | shop_only | 5 / 0.3 |
| 10 | The View 30a | Cannot Rent | none found | shop_only | 4 / 0.1 |
| 11 | Amalfi | Cannot Rent | none found. Rival shop lists say gas-only carts are allowed. | shop_only | 12 / 0.5 |
| 25 | The Preserve at Grayton | Cannot Rent not even with owner approval per HOA | none found (HOA documents are with Community Management Associates). A property manager says only the cart included with the home is allowed. | shop_only | 14 / 1.0 |
| 17 | Destiny by the Sea (Destin) | Cannot Rent | none found. Rival shop says rental carts are prohibited. | shop_only | 5 / 0.3 |
| 18, 27 | No Access to Scenic 98 (2 polygons) | Cannot Rent | none found. Not a community rule; reads as "no legal access to the beach side". | shop_only | 136 / 7.9 |
| 21 | Grand Caribbean (Destin) | Cannot Rent | none found. Rival shop lists say gas-only. | shop_only | 1 / 0.1 |
| 19, 20, 29 | Maravilla, Crystal Villas, Mediterranea (Destin / Miramar) | Cannot Rent | none found. 30A region has no road segments inside these polygons (the Destin region holds those roads). A rival shop says Mediterranea allows rental LSVs, which conflicts with the shop map. | shop_only (no effect) | 0 |

Not applied: 14 "Conditional Renting" (dark red, only one parking space, no roads inside), the point "Drop Off for Water Color", yellow areas (Cassine Garden(s) "Must be Gas Cart", Blue Mountain Village "Requires Golf Cart Parking sticker", Gulf View Condo "Maybe can't rent", "Gas Only" polygon) and the unnamed line. Those are conditions, not bans.

Totals: 1,722 segments (80.6 mi) flip from open to blocked; LSV-open miles in the 30A region go from 696.0 to 615.3. By tier: official_ban 230 segments / 7.9 mi, official_rental 1,222 / 58.3 mi, shop_only 270 / 14.5 mi.

## Splitting the decision

Commits are split by tier so Max can drop one. Official sources for the rental-only tier say outside rentals are barred, not that every LSV is barred, so the map is conservative for an owner's own LSV there.
