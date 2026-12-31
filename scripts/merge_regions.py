#!/usr/bin/env python3
"""Build one region from the committed data of others: public/data/<new>/ from public/data/<src>/ ...
usage: merge_regions.py <new_id> <src_id> [<src_id> ...]

For an area view that spans regions already built and checked (Grand Strand = myrtle + pawleys). Nothing is
re-derived from OSM, so every road keeps exactly the speed, source code, ban flag and source it has in its own
region (bans included). The new region's bbox comes from public/data/regions.json.
- names/sources: merged lists, indexes remapped.
- node ids: remapped so a node at the same point in two regions becomes one node (the router joins regions there).
  A point that holds two different nodes inside one region keeps them apart.
- a segment held by two regions (a way that crosses their shared edge) is kept once, from the region whose bbox
  holds its middle point (first listed wins a tie).
- segments whose middle point is outside the new bbox are dropped. Tiles keep the source tile key (same 0.1 deg grid).
Rerun after any source region changes; the output is a pure function of the sources.
GCM_OUT_DIR=<dir> writes elsewhere (tests/test_grand_strand.py checks the committed copy is current)."""
import glob, json, os, sys
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
D = os.path.join(ROOT, "public/data")


def inb(b, la, lo): return b[0] <= la <= b[2] and b[1] <= lo <= b[3]


def merge(new, srcs):
    regs = json.load(open(os.path.join(D, "regions.json")))
    R = {r["id"]: r for r in regs}; bbox = R[new]["bbox"]
    names, nidx, sources, sidx, nodes = [], {}, [], {}, {}
    tiles, seen = {}, {}
    stats, ways, gen = {}, 0, []
    def ni(n):
        if n not in nidx: nidx[n] = len(names); names.append(n)
        return nidx[n]
    def si(x):
        x = tuple(x)
        if x not in sidx: sidx[x] = len(sources); sources.append(list(x))
        return sidx[x]
    for rid in srcs:
        ix = json.load(open(os.path.join(D, rid, "index.json"))); rb = R[rid]["bbox"]
        for k, v in ix["meta"].get("stats", {}).items(): stats[k] = stats.get(k, 0) + v
        ways += ix["meta"].get("ways", 0); gen.append(ix["meta"].get("generated", ""))
        segs = [(os.path.basename(f)[:-5], s) for f in sorted(glob.glob(os.path.join(D, rid, "tiles", "*.json"))) for s in json.load(open(f))]
        ids_at = {}
        for _, s in segs:
            for nid, p in ((s[5], s[7][0]), (s[6], s[7][-1])): ids_at.setdefault(tuple(p), set()).add(nid)
        def node(nid, p):
            key = tuple(p) if len(ids_at[tuple(p)]) == 1 else (rid, nid)
            if key not in nodes: nodes[key] = len(nodes)
            return nodes[key]
        for tk, s in segs:
            mid = s[7][len(s[7]) // 2]
            if not inb(bbox, mid[1], mid[0]): continue
            name = ix["names"][s[0]]
            key = (name, tuple(s[7][0]), tuple(s[7][-1]), len(s[7]))
            own = inb(rb, mid[1], mid[0])
            if key in seen and (seen[key][2] or not own): continue
            t = list(s); t[0] = ni(name); t[5] = node(s[5], s[7][0]); t[6] = node(s[6], s[7][-1])
            if len(t) > 8 and t[8] >= 0: t[8] = si(ix["sources"][t[8]])
            if len(t) > 10: t[10] = si(ix["sources"][t[10]])
            if key in seen:
                otk, oi, _ = seen[key]; tiles[otk][oi] = None
            tiles.setdefault(tk, []).append(t); seen[key] = (tk, len(tiles[tk]) - 1, own)
    out = os.environ.get("GCM_OUT_DIR") or os.path.join(D, new); os.makedirs(os.path.join(out, "tiles"), exist_ok=True)
    for f in glob.glob(os.path.join(out, "tiles", "*.json")): os.remove(f)
    nseg = 0
    for tk, ss in tiles.items():
        ss = [s for s in ss if s is not None]
        if not ss: continue
        nseg += len(ss)
        with open(os.path.join(out, "tiles", tk + ".json"), "w") as fh: json.dump(ss, fh, separators=(",", ":"))
    tks = sorted(os.path.basename(f)[:-5] for f in glob.glob(os.path.join(out, "tiles", "*.json")))
    S, W, N, E = bbox
    meta = {"bbox": bbox, "generated": max(gen), "ways": ways, "segments": nseg, "stats": stats,
            "poly": [[W, N], [E, N], [E, S], [W, S]], "region": new, "unverified": [], "merged_from": list(srcs),
            "changes": {}, "dot_conflicts": [], "xnodes": [], "crossings": [], "tileSize": 0.1, "tiles": tks}
    for rid in srcs: meta["unverified"] += json.load(open(os.path.join(D, rid, "index.json")))["meta"].get("unverified", [])
    with open(os.path.join(out, "index.json"), "w") as fh: json.dump({"meta": meta, "names": names, "sources": sources}, fh, separators=(",", ":"))
    pois, pk = [], set()
    for rid in srcs:
        for p in json.load(open(os.path.join(D, rid, "pois.json"))):
            k = (p[0], round(p[2], 4), round(p[3], 4))
            if k in pk or not inb(bbox, p[3], p[2]): continue
            pk.add(k); pois.append(p)
    with open(os.path.join(out, "pois.json"), "w") as fh: json.dump(pois, fh, separators=(",", ":"))
    return nseg, len(tks), len(nodes)


if __name__ == "__main__":
    print("segments %d tiles %d nodes %d" % merge(sys.argv[1], sys.argv[2:]))
