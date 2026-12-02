#!/usr/bin/env python3
"""Download an official ArcGIS line layer inside a region bbox and write the compact extract scripts/gis_lines.py reads.
usage: gis_lines_extract.py <layer url> <out.json> --bbox S,W,N,E --speed FIELD --name FIELD --id FIELD
           [--where SQL] [--keep-class FIELD=REGEX,...] [--keep-over 35] [--date FIELD]
--keep-class / --keep-over thin the file: a feature is kept when its class matches OR its speed is over --keep-over
(local streets at or under the limit are not worth storing). Speeds must be whole numbers 5..80; others are dropped and counted."""
import json, sys, re, argparse, urllib.request, urllib.parse, datetime, time
ap = argparse.ArgumentParser()
ap.add_argument("url"); ap.add_argument("out"); ap.add_argument("--bbox", required=True); ap.add_argument("--speed", required=True)
ap.add_argument("--name", required=True); ap.add_argument("--id", required=True); ap.add_argument("--where", default="1=1")
ap.add_argument("--keep-class", default=""); ap.add_argument("--keep-over", type=int, default=35); ap.add_argument("--date", default="")
a = ap.parse_args()
S, W, N, E = map(float, a.bbox.split(","))
feats, off = [], 0
while True:
    q = dict(where=a.where, outFields="*", outSR=4326, f="geojson", resultOffset=off, resultRecordCount=1000, geometry=f"{W},{S},{E},{N}",
             geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects")
    for t in range(4):
        try: d = json.load(urllib.request.urlopen(urllib.request.Request(a.url + "/query?" + urllib.parse.urlencode(q), headers={"User-Agent": "Mozilla/5.0"}), timeout=180)); break
        except Exception as e: print("retry", e); time.sleep(3)
    if "error" in d: sys.exit(str(d["error"]))
    fs = d.get("features", []); feats += fs; off += len(fs)
    if not fs or not (d.get("exceededTransferLimit") or d.get("properties", {}).get("exceededTransferLimit")): break
keep = [x.split("=", 1) for x in a.keep_class.split(",") if x]
out, nospeed, kept_class, kept_over = [], 0, 0, 0
for f in feats:
    p = f["properties"]; g = f.get("geometry")
    if not g: continue
    try: v = int(p.get(a.speed))
    except (TypeError, ValueError): nospeed += 1; continue
    if not 5 <= v <= 80 or v % 5: nospeed += 1; continue
    byclass = any(re.search(rx, str(p.get(k) or "")) for k, rx in keep)
    if not (byclass or v > a.keep_over): continue
    kept_class += byclass; kept_over += (not byclass)
    parts = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
    upd = ""
    if a.date and p.get(a.date):
        try: upd = datetime.datetime.fromtimestamp(p[a.date] / 1000, datetime.timezone.utc).strftime("%Y-%m-%d")
        except Exception: upd = str(p[a.date])
    for pt in parts:
        out.append({"id": p.get(a.id), "name": (p.get(a.name) or "").strip(), "mph": v, "date": upd, "coords": [[round(x, 6), round(y, 6)] for x, y in (c[:2] for c in pt)]})
json.dump({"source": a.url, "queried": datetime.date.today().isoformat(), "bbox_sw_ne": [S, W, N, E], "speed_field": a.speed, "where": a.where,
           "layer_features_in_bbox": len(feats), "dropped_no_usable_speed": nospeed, "kept_by_class": kept_class, "kept_over": kept_over,
           "features": out}, open(a.out, "w"), separators=(",", ":"))
print(a.out, "layer features", len(feats), "kept", len(out), "no usable speed", nospeed)
