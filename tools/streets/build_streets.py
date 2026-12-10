"""Builds the street levels of data/map/ for Iran from OpenStreetMap.

Use: python3 -I build_streets.py <protests.json> <out folder>

Reads roads.npz, areas.npz and points.json (made by extract.py from the Geofabrik file for Iran) and writes
  <out>/c/<lat>_<lon>.json   squares of 0.5 degree, drawn from zoom level 10 on: motorways down to tertiary roads,
                             parks, cemeteries, universities, and the names of towns, quarters and villages
  <out>/d/<lat>_<lon>.json   squares of 1/16 degree, drawn from zoom level 13 on: the residential streets,
                             only around the places that have protests
  <out>/streets.json         which squares exist; merged into index.json by hand (see README)

Shapes are whole numbers in 1/100000 degree: the first point as it is, then the step to every next point.
A square is named after its south-west corner in 1/10000 degree, for example 355000_510000.json.
© OpenStreetMap contributors, Open Database Licence.
"""
import json
import math
import os
import sys

import re

import numpy as np
import shapely

# Names that only number a district ("ناحیه ۳", "District 3", "Zone 2") say nothing on a map.
NUMBERED = re.compile(r"^(ناحیه|منطقه|محله|District|Zone|Region|Area)\s*[\d۰-۹]+$", re.I)

UNIT = 100000
C_SIZE, D_SIZE = 0.5, 0.0625
C_TOL, D_TOL = 3.6e-5, 2.2e-5          # about 4 m and 2.5 m
NEAR = 7000                              # metres around a place with protests that get the residential streets
# class in the file -> (class on the map, zoom level from which it is drawn)
MAJOR = {0: (0, 10), 5: (0, 11), 1: (1, 10), 6: (1, 11), 2: (2, 11), 7: (2, 12), 3: (3, 12), 8: (3, 12)}
PLACE_ZOOM = {"city": 10, "town": 10, "suburb": 11, "quarter": 12, "neighbourhood": 12, "village": 12, "square": 13, "prison": 12}
PLACE_RANK = {"city": 9, "town": 8, "suburb": 6, "quarter": 5, "prison": 5, "neighbourhood": 4, "village": 3, "square": 2}


def flat(coords):
    pts = np.round(np.asarray(coords)[:, ::-1] * UNIT).astype(np.int64)  # lat, lon
    keep = np.ones(len(pts), bool)
    keep[1:] = np.any(pts[1:] != pts[:-1], axis=1)
    pts = pts[keep]
    if len(pts) < 2:
        return None
    out = np.empty_like(pts)
    out[0] = pts[0]
    out[1:] = pts[1:] - pts[:-1]
    return out.ravel().tolist()


def key_of(iy, ix, size):
    return "%d_%d" % (round(iy * size * 10000), round(ix * size * 10000))


def squares_of(lines, size, tol, extra=None):
    """Cuts the lines into squares. `extra` holds one value per line that is kept with every piece.
    Returns {(iy, ix): [(extra, [pieces])]}."""
    bounds = shapely.bounds(lines)
    ix0 = np.floor(bounds[:, 0] / size).astype(np.int64)
    iy0 = np.floor(bounds[:, 1] / size).astype(np.int64)
    ix1 = np.floor(bounds[:, 2] / size).astype(np.int64)
    iy1 = np.floor(bounds[:, 3] / size).astype(np.int64)
    out = {}
    single = (ix0 == ix1) & (iy0 == iy1)
    for i in np.nonzero(single)[0]:
        out.setdefault((int(iy0[i]), int(ix0[i])), []).append((extra[i], lines[i]))
    for i in np.nonzero(~single)[0]:
        for iy in range(int(iy0[i]), int(iy1[i]) + 1):
            for ix in range(int(ix0[i]), int(ix1[i]) + 1):
                part = shapely.clip_by_rect(lines[i], ix * size, iy * size, (ix + 1) * size, (iy + 1) * size)
                if not part.is_empty:
                    out.setdefault((iy, ix), []).append((extra[i], part))
    return out


def merged(parts, tol):
    """Joins lines that touch end to end, then drops the points that do not change the shape."""
    if not parts:
        return []
    single = [g for p in parts for g in (p.geoms if hasattr(p, "geoms") else [p]) if g.geom_type == "LineString" and not g.is_empty]
    if not single:
        return []
    geom = shapely.line_merge(shapely.multilinestrings(single))
    geom = shapely.simplify(geom, tol, preserve_topology=False)
    out = []
    for g in (geom.geoms if hasattr(geom, "geoms") else [geom]):
        if g.geom_type == "LineString" and not g.is_empty:
            f = flat(g.coords)
            if f:
                out.append(f)
    return out


def main(protests, target):
    roads = np.load("roads.npz")
    coords, offs, kinds = roads["c"], roads["o"].astype(np.int64), roads["k"]
    counts = np.diff(offs)
    index = np.repeat(np.arange(len(counts)), counts)
    lines = shapely.linestrings(coords, indices=index)
    print("ways", len(lines), flush=True)
    listing = {"c": [], "d": []}

    # ---- level c: the larger roads ----
    major = np.isin(kinds, list(MAJOR))
    cut = squares_of(lines[major], C_SIZE, C_TOL, extra=[MAJOR[int(k)] for k in kinds[major]])
    cells = {}
    for (iy, ix), items in cut.items():
        groups = {}
        for extra, geom in items:
            groups.setdefault(extra, []).append(geom)
        rows = []
        for (cls, zoom), parts in sorted(groups.items()):
            rows += [[cls, zoom, f] for f in merged(parts, C_TOL)]
        if rows:
            cells.setdefault((iy, ix), {})["roads"] = rows
    print("level c squares with roads", len(cells), flush=True)

    # names of places, and landmarks
    extra = json.load(open("points.json"))
    seen = set()
    for kind, name, lat, lon, pop in extra["points"]:
        name = name.strip()
        if not name or len(name) > 40 or NUMBERED.match(name) or (kind, name, round(lat, 2), round(lon, 2)) in seen:
            continue
        seen.add((kind, name, round(lat, 2), round(lon, 2)))
        cell = cells.setdefault((math.floor(lat / C_SIZE), math.floor(lon / C_SIZE)), {})
        cell.setdefault("towns", []).append([name, lat, lon, PLACE_ZOOM[kind], PLACE_RANK[kind] * 10000000 + min(pop, 9999999)])
    areas = np.load("areas.npz")
    ac, ao, ak = areas["c"], areas["o"].astype(np.int64), areas["k"]
    names = extra["area_names"]
    for i in range(len(ak)):
        ring = ac[ao[i]:ao[i + 1]]
        if len(ring) < 4:
            continue
        poly = shapely.Polygon(ring)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty or poly.geom_type != "Polygon":
            continue
        lat = poly.centroid.y
        metres2 = poly.area * (111320 ** 2) * math.cos(math.radians(lat))
        kind = int(ak[i])
        if metres2 < (25000 if kind == 0 else 15000 if kind in (1, 2) else 0):
            continue
        cell = cells.setdefault((math.floor(lat / C_SIZE), math.floor(poly.centroid.x / C_SIZE)), {})
        if kind in (0, 1, 2):
            f = flat(shapely.simplify(poly, C_TOL * 1.5).exterior.coords)
            if f:
                cell.setdefault("grounds", []).append([kind, f])
        name = names[i].strip()
        if name and len(name) <= 46 and kind != 0:
            spot = poly.representative_point()
            cell.setdefault("towns", []).append([name, round(spot.y, 5), round(spot.x, 5), 12 if metres2 > 60000 or kind == 3 else 13, 20000000 if kind in (2, 3) else 10000000, "l"])
    for (iy, ix), cell in cells.items():
        if "towns" in cell:
            cell["towns"].sort(key=lambda t: -t[4])
        key = key_of(iy, ix, C_SIZE)
        os.makedirs(os.path.join(target, "c"), exist_ok=True)
        json.dump(cell, open(os.path.join(target, "c", key + ".json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        listing["c"].append(key)
    print("level c squares", len(listing["c"]), flush=True)

    if len(sys.argv) > 3 and sys.argv[3] == "c":
        return
    # ---- level d: residential streets around the places with protests ----
    rows = json.load(open(protests))["rows"]
    want = set()
    for lat, lon in {(round(r[2], 3), round(r[3], 3)) for r in rows if r[2] is not None and 24 < r[2] < 40.5 and 43.5 < r[3] < 64}:
        dlat = NEAR / 111320
        dlon = NEAR / (111320 * math.cos(math.radians(lat)))
        for iy in range(math.floor((lat - dlat) / D_SIZE), math.floor((lat + dlat) / D_SIZE) + 1):
            for ix in range(math.floor((lon - dlon) / D_SIZE), math.floor((lon + dlon) / D_SIZE) + 1):
                want.add((iy, ix))
    minor = kinds == 4
    cut = squares_of(lines[minor], D_SIZE, D_TOL, extra=[0] * int(minor.sum()))
    os.makedirs(os.path.join(target, "d"), exist_ok=True)
    for (iy, ix), items in cut.items():
        if (iy, ix) not in want:
            continue
        streets = merged([g for _, g in items], D_TOL)
        if not streets:
            continue
        key = key_of(iy, ix, D_SIZE)
        json.dump({"streets": streets}, open(os.path.join(target, "d", key + ".json"), "w"), separators=(",", ":"))
        listing["d"].append(key)
    print("level d squares", len(listing["d"]), "of", len(want), "wanted", flush=True)
    json.dump({"c": {"size": C_SIZE, "zoom": 10, "unit": UNIT, "cells": sorted(listing["c"])},
               "d": {"size": D_SIZE, "zoom": 13, "unit": UNIT, "cells": sorted(listing["d"])}},
              open(os.path.join(target, "streets.json"), "w"), separators=(",", ":"))


if __name__ == "__main__":
    main(*sys.argv[1:3])
