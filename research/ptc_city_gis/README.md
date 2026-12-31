# Peachtree City: cart path pieces from the City's GIS (2026-12-12)

Credit: **City of Peachtree City GIS**, "Cart Paths" layer (the public cart path map).
Source: https://gis.peachtree-city.org/arcgis/rest/services/Public_Services/PeachtreeCityGolfCartPath/MapServer/3 (public ArcGIS REST layer, no sign-in).
Retrieved: 2026-12-12 (PT). The layer holds 1,564 features, 118.64 mi, last edited Oct 21 to Nov 30, 2026.
License: the layer and its service page state none. It is used with credit to the city; the city was not asked first.
Navigate PTC, the city's own app, was not used and nothing was taken from it.

## What was added
`extract.json` holds the 18 pieces (0.63 mi of city line; 0.86 mi once the ends are joined to the network). `select_pieces.py` makes it:
public features only (`rules.py`: Type Path, Park, Bridge or Tunnel, PRIVATE not Yes), and only runs of 8 m or more that sit more than 15 m from
every cart path already in the tiles. Left out on purpose: parking lot connectors, walking paths (mostly the Peachtree Athletic Complex fields),
road crossings, road entrances and exits, and private paths.
`scripts/add_gis_paths.py ptc research/ptc_city_gis/extract.json` adds them to `public/data/ptc` as cart paths (code c, 20 mph like the other
cart paths), with the city source on each segment so the road popup links to it. The ends are joined to the network: to a node within 15 m, or by splitting
a cart path (15 m) or a street (8 m) at the nearest point. Splits keep the same points, speed, code and flags; the router needs a shared node to join two segments. Four ends stay loose
(the Public Works lot, the dog park, Meade Field and Presidio Park).

Not touched: the 2.3 mi inside the city limits that we have and the city layer does not, and everything outside the city.

To refresh: `python3 research/ptc_city_gis/select_pieces.py` (downloads the layer; add `--layer file.geojson` to use a saved copy), then `scripts/add_gis_paths.py`.
A rebuild of ptc from OSM drops the pieces, so run the second step again after any rebuild.
