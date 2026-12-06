"""Builds data/basemap.json, the land, borders and names that the map draws under the protests.

Use: python3 -I tools/build_basemap.py <folder with the Natural Earth files> <data/protests.json> <data/basemap.json>

The folder holds three files from https://github.com/nvkelso/natural-earth-vector (folder geojson), all public domain:
  ne_10m_admin_0_countries_nld.geojson     countries, borders as the Netherlands recognises them
  ne_10m_admin_1_states_provinces.geojson  provinces; only those of Iran are used
  ne_50m_lakes.geojson                     lakes

Countries and the provinces of Iran are simplified together, so a border between two of them stays one line.
Detail is highest in and around Iran and falls off with distance: before simplifying, the map is squeezed
towards Iran (the further away, the more), and afterwards it is stretched back.
Shapes are stored as rings of whole numbers: latitude and longitude in hundredths of a degree,
the first point as it is and every next point as the step from the point before it.
"""
import collections
import json
import sys
import warnings

import geopandas as gpd
import numpy as np
import shapely
from shapely.geometry import MultiPolygon, Point, Polygon
from shapely.ops import unary_union

warnings.filterwarnings("ignore")

TOLERANCE = 0.02       # degrees at Iran, about 2 km; coarser with distance from Iran
SMALL_ISLAND = 0.01    # square degrees at Iran; smaller pieces of land are left out unless a protest lies on them
CENTRE = (53.7, 32.4)  # longitude and latitude of the middle of Iran
REACH = 20.0           # degrees; the distance from Iran at which detail starts to fall off clearly
BIG_LAKE = 0.03        # square degrees at Iran; far from Iran a lake has to be larger to be kept
UNIT = 100


def squeeze(coords):
    """Moves every point towards the middle of Iran: a point at distance r lands at REACH * ln(1 + r / REACH)."""
    v = coords - CENTRE
    r = np.hypot(v[:, 0], v[:, 1])
    scale = np.ones_like(r)
    far = r > 1e-9
    scale[far] = REACH * np.log1p(r[far] / REACH) / r[far]
    return CENTRE + v * scale[:, None]


def stretch(coords):
    """The reverse of squeeze."""
    v = coords - CENTRE
    r = np.hypot(v[:, 0], v[:, 1])
    scale = np.ones_like(r)
    far = r > 1e-9
    scale[far] = REACH * np.expm1(r[far] / REACH) / r[far]
    return CENTRE + v * scale[:, None]


def polygons(geometry):
    if geometry is None or geometry.is_empty:
        return []
    if isinstance(geometry, Polygon):
        return [geometry]
    if isinstance(geometry, MultiPolygon):
        return list(geometry.geoms)
    return [g for g in getattr(geometry, "geoms", []) if isinstance(g, Polygon)]


def ring(coords):
    """Outer ring as whole numbers: first point, then steps. Points that fall on the same number are dropped."""
    out, last = [], None
    for lon, lat in coords:
        point = (round(lat * UNIT), round(lon * UNIT))
        if point == last:
            continue
        out.extend(point if last is None else (point[0] - last[0], point[1] - last[1]))
        last = point
    return out if len(out) >= 8 else None


def rings(geometry):
    found = [ring(p.exterior.coords) for p in polygons(geometry)]
    return [r for r in found if r]


def main(folder, protests_path, target):
    countries = gpd.read_file(folder + "/ne_10m_admin_0_countries_nld.geojson")
    provinces = gpd.read_file(folder + "/ne_10m_admin_1_states_provinces.geojson")
    provinces = provinces[provinces.adm0_a3 == "IRN"].reset_index(drop=True)
    lakes = gpd.read_file(folder + "/ne_50m_lakes.geojson")
    with open(protests_path, encoding="utf-8") as f:
        data = json.load(f)
    strings = data["strings"]
    # Where the protests are: used to keep small islands that have one, and to give shapes the names the data uses.
    inside, abroad = collections.defaultdict(collections.Counter), collections.defaultdict(collections.Counter)
    for r in data["rows"]:
        if r[2] is None:
            continue
        cell = (round(r[2], 2), round(r[3], 2))
        if r[4] in (1, 5):
            abroad[cell][strings[r[9]]] += 1
        else:
            inside[cell][strings[r[8]]] += 1
    dots = shapely.points([(lon, lat) for lat, lon in list(inside) + list(abroad)])
    dot_tree = shapely.STRtree(dots)

    iran = unary_union(list(provinces.geometry))
    countries = countries[(countries.ADM0_A3 != "IRN") & (countries.ADM0_A3 != "ATA")].reset_index(drop=True)

    # Countries: nothing of Iran in them (two islands in the Gulf are in both sets), and no small islands without a protest.
    shapes, kept_names = [], []
    dropped = 0
    for _, country in countries.iterrows():
        geometry = country.geometry
        if geometry.intersects(iran):
            geometry = geometry.difference(iran.buffer(1e-7))
        parts = sorted(polygons(geometry), key=lambda p: p.area, reverse=True)
        keep = []
        for i, part in enumerate(parts):
            if i == 0 or shapely.transform(part, squeeze).area >= SMALL_ISLAND or len(dot_tree.query(part.buffer(0.03), predicate="intersects")):
                keep.append(part)
            else:
                dropped += 1
        if keep:
            shapes.append(MultiPolygon(keep) if len(keep) > 1 else keep[0])
            kept_names.append(country)
    originals = shapes + list(provinces.geometry)
    n_countries = len(shapes)
    before = int(shapely.get_num_coordinates(shapes + list(provinces.geometry)).sum())
    squeezed = shapely.transform(np.array(shapes + list(provinces.geometry), dtype=object), squeeze)
    simple = shapely.transform(shapely.coverage_simplify(squeezed, TOLERANCE), stretch)
    simple = [shapely.make_valid(g) for g in simple]
    after = int(shapely.get_num_coordinates(simple).sum())
    simple_countries, simple_provinces = simple[:n_countries], simple[n_countries:]

    # Names: a shape gets the name that the protests inside it use most.
    def name_from(shape, counters, cells):
        votes = collections.Counter()
        for i in dot_tree.query(shape, predicate="intersects"):
            lon, lat = shapely.get_x(dots[i]), shapely.get_y(dots[i])
            cell = (round(float(lat), 2), round(float(lon), 2))
            if cell in counters:
                votes.update(counters[cell])
        votes.pop("", None)
        return votes.most_common(1)[0][0] if votes else ""

    province_out = []
    for shape, original, (_, province) in zip(simple_provinces, originals[n_countries:], provinces.iterrows()):
        name = name_from(original, inside, inside) or province["name"]
        at = shape.centroid if shape.contains(shape.centroid) else shape.representative_point()
        province_out.append({"name": name, "at": [round(at.y, 2), round(at.x, 2)], "rings": rings(shape)})
    outline = unary_union(simple_provinces)

    labels, seen = [], set()
    for original, country in zip(originals[:n_countries], kept_names):
        name = name_from(original, abroad, abroad)
        if name and name not in seen:
            seen.add(name)
            labels.append([name, round(float(country.LABEL_Y), 2), round(float(country.LABEL_X), 2)])
    in_data = {strings[r[9]] for r in data["rows"] if r[4] in (1, 5)} - {""}

    lake_rings = []
    for geometry in lakes.geometry:
        for part in polygons(geometry):
            squeezed_lake = shapely.transform(part, squeeze)
            if squeezed_lake.area >= BIG_LAKE:
                lake_rings.extend(rings(shapely.transform(squeezed_lake.simplify(TOLERANCE), stretch)))

    out = {
        "source": "Natural Earth, public domain: 1:10m countries (borders as the Netherlands recognises them), 1:10m provinces of Iran, 1:50m lakes",
        "unit": UNIT,
        "land": [r for shape in simple_countries for r in rings(shape)],
        "provinces": province_out,
        "iran": rings(outline),
        "lakes": lake_rings,
        "labels": sorted(labels),
    }
    with open(target, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("countries", n_countries, "| small islands left out", dropped, "| points", before, "->", after,
          "| land rings", len(out["land"]), "| lakes", len(lake_rings), "| country names", len(labels), "of", len(in_data))
    missing = sorted(in_data - seen)
    if missing:
        print("countries in the data without a name on the map:", missing)
    print("provinces:", ", ".join(sorted(p["name"] for p in province_out)))


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
