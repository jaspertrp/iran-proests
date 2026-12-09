"""Builds data/map/, the detailed map that is drawn from zoom level 5 on.

Use: python3 -I tools/build_detail.py <folder with the Natural Earth files> <data/map>

The folder holds these files from https://github.com/nvkelso/natural-earth-vector (folder geojson), all public domain:
  ne_10m_admin_0_countries_nld.geojson     land and borders, borders as the Netherlands recognises them
  ne_10m_admin_1_states_provinces.geojson  provinces; only those of Iran are used
  ne_10m_lakes.geojson                     lakes
  ne_10m_urban_areas.geojson               built-up areas
  ne_10m_rivers_lake_centerlines.geojson   rivers
  ne_10m_roads.geojson                     main roads
  ne_10m_railroads.geojson                 railways
  ne_10m_populated_places.geojson          cities and towns

The world is cut into squares, and every square is one file, so the browser loads only the squares in view.
There are two sets: "a" for zoom levels 5 to 7 (squares of 10 degrees, less detail, only the larger roads,
rivers and towns) and "b" from zoom level 8 on (squares of 5 degrees, all detail).
data/map/index.json lists the squares that have something in them.

Every feature carries the zoom level from which it is drawn (Natural Earth's own min_zoom where it has one).
Shapes are stored as whole numbers: latitude and longitude in thousandths of a degree,
the first point as it is and every next point as the step from the point before it.
"""
import json
import math
import os
import sys
import warnings

import geopandas as gpd
import shapely
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon
from shapely.ops import unary_union

warnings.filterwarnings("ignore")

UNIT = 1000
LEVELS = {
    # name: (size of a square in degrees, simplify tolerance in degrees, highest min_zoom kept)
    "a": (10, 0.006, 7.1),
    "b": (5, 0.0012, 99),
}
MARGIN = 0.05  # shapes reach a little into the next square, so no seam shows where two squares meet


def polygons(geometry):
    if geometry is None or geometry.is_empty:
        return []
    if isinstance(geometry, Polygon):
        return [geometry]
    return [g for g in getattr(geometry, "geoms", []) if isinstance(g, Polygon)]


def lines(geometry):
    if geometry is None or geometry.is_empty:
        return []
    if isinstance(geometry, LineString):
        return [geometry]
    if isinstance(geometry, MultiLineString):
        return list(geometry.geoms)
    out = []
    for g in getattr(geometry, "geoms", []):
        out.extend(lines(g))
    return out


def flat(coords):
    out, last = [], None
    for lon, lat in coords:
        point = (round(lat * UNIT), round(lon * UNIT))
        if point == last:
            continue
        out.extend(point if last is None else (point[0] - last[0], point[1] - last[1]))
        last = point
    return out


def poly_out(polygon):
    rings = [flat(polygon.exterior.coords)] + [flat(r.coords) for r in polygon.interiors]
    rings = [r for r in rings if len(r) >= 8]
    return rings if rings and len(rings[0]) >= 8 else None


def line_out(line):
    f = flat(line.coords)
    return f if len(f) >= 4 else None


def road_class(row):
    kind = row["type"]
    if kind in ("Major Highway", "Beltway") or row["expressway"] == 1:
        return 0
    if kind == "Secondary Highway":
        return 1
    return 2


def place_zoom(rank):
    return 3 if rank <= 2 else 5 if rank <= 4 else 6 if rank <= 6 else 7 if rank <= 7 else 8


def rail_zoom(rank):
    return 5 if rank <= 4 else 6 if rank <= 6 else 7 if rank <= 7 else 8


def main(folder, target):
    read = lambda name: gpd.read_file(os.path.join(folder, name + ".geojson"))
    countries = read("ne_10m_admin_0_countries_nld")
    countries = countries[countries.ADM0_A3 != "ATA"].reset_index(drop=True)
    provinces = read("ne_10m_admin_1_states_provinces")
    provinces = provinces[provinces.adm0_a3 == "IRN"].reset_index(drop=True)
    iran = unary_union(list(provinces.geometry))
    shapes = [g.difference(iran.buffer(1e-7)) if code != "IRN" and g.intersects(iran) else g
              for code, g in zip(countries.ADM0_A3, countries.geometry)]
    shapes = [g for code, g in zip(countries.ADM0_A3, shapes) if code != "IRN"] + [iran]
    land = unary_union(shapes)
    coast = land.boundary
    print("land and coast ready")
    borders = unary_union([g.boundary for g in shapes]).difference(coast.buffer(1e-6))
    province_lines = unary_union([g.boundary for g in provinces.geometry]).difference(iran.boundary.buffer(1e-6))
    iran_line = iran.boundary
    print("borders ready")

    lakes = read("ne_10m_lakes")
    urban = read("ne_10m_urban_areas")
    rivers = read("ne_10m_rivers_lake_centerlines")
    roads = read("ne_10m_roads")
    roads = roads[roads.featurecla == "Road"]
    rail = read("ne_10m_railroads")
    places = read("ne_10m_populated_places")

    feats = {
        "land": [(0, g) for g in polygons(land)],
        "iran": [(0, g) for g in polygons(iran)],
        "lakes": [(float(z), g) for z, g in zip(lakes.min_zoom, lakes.geometry)],
        "urban": [(float(z), g) for z, g in zip(urban.min_zoom, urban.geometry)],
        "borders": [(0, g) for g in lines(borders)],
        "prov": [(0, g) for g in lines(province_lines)],
        "iranline": [(0, g) for g in lines(iran_line)],
        "rivers": [(float(z), g) for z, g in zip(rivers.min_zoom, rivers.geometry)],
        "roads": [(float(z), g, road_class(r)) for z, g, (_, r) in zip(roads.min_zoom, roads.geometry, roads.iterrows())],
        "rail": [(rail_zoom(int(s)), g) for s, g in zip(rail.scalerank, rail.geometry)],
    }
    polygon_layers = {"land", "iran", "lakes", "urban"}
    town_list = []
    for _, p in places.iterrows():
        if p.FEATURECLA in ("Scientific station", "Meteorological Station", "Historic place"):
            continue
        name = p.NAME_EN if isinstance(p.NAME_EN, str) and p.NAME_EN else p.NAME
        town_list.append((place_zoom(int(p.SCALERANK)), name, float(p.LATITUDE), float(p.LONGITUDE), int(max(p.POP_MAX, 0))))

    os.makedirs(target, exist_ok=True)
    index = {}
    for level, (size, tolerance, top) in LEVELS.items():
        os.makedirs(os.path.join(target, level), exist_ok=True)
        # Simplify every feature once for this level; tiny polygons that would be less than a pixel are left out.
        ready = {}
        for layer, items in feats.items():
            kept = []
            for item in items:
                if item[0] > top:
                    continue
                g = item[1]
                if layer in polygon_layers and g.area < tolerance * tolerance * 4:
                    continue
                g = g.simplify(tolerance, preserve_topology=layer in polygon_layers)
                if g.is_empty:
                    continue
                kept.append((item[0], g) + tuple(item[2:]))
            tree = shapely.STRtree([k[1] for k in kept]) if kept else None
            ready[layer] = (kept, tree)
        keys = []
        total = 0
        for lat0 in range(-60, 85, size):
            for lon0 in range(-180, 180, size):
                box = shapely.box(lon0 - MARGIN, lat0 - MARGIN, lon0 + size + MARGIN, lat0 + size + MARGIN)
                chunk = {}
                for layer, (kept, tree) in ready.items():
                    if tree is None:
                        continue
                    out = []
                    for i in tree.query(box, predicate="intersects"):
                        item = kept[i]
                        part = shapely.clip_by_rect(item[1], *box.bounds)
                        if layer in polygon_layers:
                            for poly in polygons(part):
                                enc = poly_out(poly)
                                if enc:
                                    out.append(enc if layer in ("land", "iran") else [round(item[0], 1), enc])
                        else:
                            for line in lines(part):
                                enc = line_out(line)
                                if not enc:
                                    continue
                                if layer == "roads":
                                    out.append([item[2], round(item[0], 1), enc])
                                elif layer in ("rivers", "rail"):
                                    out.append([round(item[0], 1), enc])
                                else:
                                    out.append(enc)
                    if out:
                        chunk[layer] = out
                towns = [[name, round(lat, 3), round(lon, 3), z, pop] for z, name, lat, lon, pop in town_list
                         if z <= top and lat0 <= lat < lat0 + size and lon0 <= lon < lon0 + size]
                if towns:
                    chunk["towns"] = sorted(towns, key=lambda t: -t[4])
                if not chunk:
                    continue
                key = "%d_%d" % (lat0, lon0)
                with open(os.path.join(target, level, key + ".json"), "w", encoding="utf-8") as f:
                    text = json.dumps(chunk, ensure_ascii=False, separators=(",", ":"))
                    f.write(text)
                total += len(text)
                keys.append(key)
        index[level] = {"size": size, "zoom": 5 if level == "a" else 8, "cells": keys}
        print("level", level, "| squares", len(keys), "| size %.1f MB" % (total / 1e6))
    index["unit"] = UNIT
    index["source"] = "Natural Earth, public domain: 1:10m land, borders (as the Netherlands recognises them), provinces of Iran, lakes, built-up areas, rivers, roads, railways and populated places"
    with open(os.path.join(target, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, separators=(",", ":"))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
