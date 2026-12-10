"""Builds the tiles of the terrain map: land-cover colours with shaded relief.

Use: python3 -I build_terrain.py <wanted.json> <out folder>            all tiles
     python3 -I build_terrain.py preview <z> <x0> <y0> <x1> <y1> <png>  one picture of a block of tiles

Sources, all open:
  el/<z>/<x>/<y>.png   elevation, "terrarium" terrain tiles (Mapzen / AWS open data)
  ne1_filled.npy       Natural Earth I land-cover colours (prep_ne1.py)
  ../ne/ne_10m_land.geojson, ../ne/ne_10m_lakes.geojson   land and lakes, Natural Earth
"""
import json
import math
import os
import sys

import cv2
import geopandas as gpd
import numpy as np
import shapely
from PIL import Image

T = 256
NE = np.load("ne1_filled.npy", mmap_mode="r")
NH, NW = NE.shape[:2]
LIGHT_AZ, LIGHT_ALT = math.radians(315), math.radians(45)
SHALLOW = np.array([200, 217, 232], np.float32)
DEEP = np.array([158, 186, 213], np.float32)
LAKE = np.array([196, 214, 230], np.float32)

_land = gpd.read_file("../ne/ne_10m_land.geojson")
_lakes = gpd.read_file("../ne/ne_10m_lakes.geojson")
LAND = [g for geom in _land.geometry for g in (geom.geoms if hasattr(geom, "geoms") else [geom])]
LAKES = [(float(z), g) for z, geom in zip(_lakes.min_zoom, _lakes.geometry) for g in (geom.geoms if hasattr(geom, "geoms") else [geom])]
_simple = {}


def shapes(z):
    """Land and lakes simplified to half a pixel at this zoom level, with a search tree for each."""
    if z not in _simple:
        tol = 360.0 / (T * 2 ** z) / 2
        land = [g for g in shapely.simplify(np.array(LAND, dtype=object), tol, preserve_topology=False) if not g.is_empty]
        lakes = [g for mz, g in LAKES if mz <= z + 1.5]
        lakes = [g for g in shapely.simplify(np.array(lakes, dtype=object), tol, preserve_topology=False) if not g.is_empty] if lakes else []
        _simple[z] = (land, shapely.STRtree(land), lakes, shapely.STRtree(lakes) if lakes else None)
    return _simple[z]


def lonlat_of(z, x, y):
    """Longitude and latitude of the centre of every pixel of a tile."""
    n = T * 2 ** z
    px = x * T + np.arange(T) + 0.5
    py = y * T + np.arange(T) + 0.5
    lon = px / n * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * py / n))))
    return lon, lat


def mask_of(z, x, y, geoms, tree):
    """Share of every pixel covered by the shapes, 0 to 1 (drawn at double size, then halved)."""
    S = 2
    n = T * 2 ** z
    west, east = x * T / n * 360 - 180, (x + 1) * T / n * 360 - 180
    north = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y * T / n))))
    south = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) * T / n))))
    pad_lon, pad_lat = (east - west) * 0.02, (north - south) * 0.02
    box = (west - pad_lon, south - pad_lat, east + pad_lon, north + pad_lat)
    img = np.zeros((T * S, T * S), np.uint8)
    if tree is None:
        return img[::S, ::S].astype(np.float32)
    for i in tree.query(shapely.box(*box), predicate="intersects"):
        part = shapely.clip_by_rect(geoms[i], *box)
        for poly in (part.geoms if hasattr(part, "geoms") else [part]):
            if poly.is_empty or poly.geom_type != "Polygon":
                continue
            rings = []
            for ring in [poly.exterior] + list(poly.interiors):
                c = np.asarray(ring.coords)
                gx = ((c[:, 0] + 180) / 360 * n - x * T) * S
                s = np.sin(np.radians(np.clip(c[:, 1], -85.05, 85.05)))
                gy = ((0.5 - np.log((1 + s) / (1 - s)) / (4 * math.pi)) * n - y * T) * S
                rings.append(np.round(np.stack([gx, gy], axis=1) * 16).astype(np.int32))
            cv2.fillPoly(img, rings, 255, shift=4)
    return cv2.resize(img, (T, T), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def elev_tile(z, x, y):
    p = "el/%d/%d/%d.png" % (z, x, y)
    if not os.path.exists(p):
        return None
    a = np.asarray(Image.open(p).convert("RGB")).astype(np.float32)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def elev_block(z, x, y, pad):
    """Elevation of a tile with a margin of `pad` pixels from its neighbours (edge repeated where one is missing)."""
    n = 2 ** z
    centre = elev_tile(z, x, y)
    if centre is None:
        return None
    big = cv2.copyMakeBorder(centre, T, T, T, T, cv2.BORDER_REPLICATE)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if (dx or dy) and 0 <= y + dy < n:
                e = elev_tile(z, (x + dx) % n, y + dy)
                if e is not None:
                    big[(dy + 1) * T:(dy + 2) * T, (dx + 1) * T:(dx + 2) * T] = e
    return big[T - pad:2 * T + pad, T - pad:2 * T + pad]


def shade_of(elev, z, lat, pad):
    """Hill shading, 1 on flat ground, below 1 in shadow and above 1 on lit slopes."""
    k = 2.6 * 2 ** ((9 - z) * 0.5)  # relief is exaggerated more when zoomed out, as the slopes flatten
    res = 40075016.686 * np.cos(np.radians(lat)) / (T * 2 ** z)  # metres per pixel, per row
    res = np.pad(res, pad, mode="edge")[:, None]
    # Two scales: the fine relief and, weaker, the broad forms of the ranges.
    out = 0
    for sigma, weight in ((0.8, 0.65), (3.0, 0.35)):
        e = cv2.GaussianBlur(elev, (0, 0), sigma)
        de = (e[1:-1, 2:] - e[1:-1, :-2]) / (2 * res[1:-1]) * k
        dn = (e[:-2, 1:-1] - e[2:, 1:-1]) / (2 * res[1:-1]) * k
        norm = np.sqrt(de * de + dn * dn + 1)
        lx, ly, lz = math.cos(LIGHT_ALT) * math.sin(LIGHT_AZ), math.cos(LIGHT_ALT) * math.cos(LIGHT_AZ), math.sin(LIGHT_ALT)
        s = (-de * lx - dn * ly + lz) / norm / lz
        out = out + weight * s
    return out[pad - 1:-(pad - 1), pad - 1:-(pad - 1)]


def colours_of(z, lon, lat):
    """Land-cover colour of every pixel, from the Natural Earth image (plain latitude and longitude grid)."""
    sx = ((lon + 180) / 360 * NW - 0.5).astype(np.float32)
    sy = ((90 - lat) / 180 * NH - 0.5).astype(np.float32)
    x0, x1 = int(max(0, math.floor(sx.min()) - 2)), int(min(NW, math.ceil(sx.max()) + 3))
    y0, y1 = int(max(0, math.floor(sy.min()) - 2)), int(min(NH, math.ceil(sy.max()) + 3))
    crop = np.ascontiguousarray(NE[y0:y1, x0:x1]).astype(np.float32)
    shrink = (x1 - x0) / T
    if shrink > 1.5:  # zoomed out: average first, so that a pixel is the mean of what it covers
        crop = cv2.GaussianBlur(crop, (0, 0), shrink / 2.5)
    mx, my = np.meshgrid(sx - x0, sy - y0)
    return cv2.remap(crop, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def tile(z, x, y):
    """One tile as an RGB array, and whether it holds any land."""
    pad = 12
    elev = elev_block(z, x, y, pad)
    lon, lat = lonlat_of(z, x, y)
    land_shapes, land_tree, lake_shapes, lake_tree = shapes(z)
    land = mask_of(z, x, y, land_shapes, land_tree)
    lake = mask_of(z, x, y, lake_shapes, lake_tree) if lake_tree is not None else np.zeros((T, T), np.float32)
    lake = np.minimum(lake, land)
    if elev is None:
        elev = np.zeros((T + 2 * pad, T + 2 * pad), np.float32)
    shade = shade_of(elev, z, lat, pad)
    core = elev[pad:-pad, pad:-pad]
    base = colours_of(z, lon, lat)
    grey = base.mean(axis=2, keepdims=True)
    base = (grey + (base - grey) * 1.15) * 0.955  # a little more colour and a little darker than the pale original
    dark = np.clip(1 - shade, 0, 1)[..., None]
    lit = np.clip(shade - 1, 0, 0.42)[..., None] / 0.42
    ground = base * (1 - 0.62 * dark) + (255 - base) * 0.30 * lit
    depth = np.clip(-core / 6000, 0, 1)[..., None] ** 0.55
    sea = SHALLOW + (DEEP - SHALLOW) * depth
    sea = sea * (1 - 0.22 * dark) + (255 - sea) * 0.10 * lit
    out = sea * (1 - land[..., None]) + ground * land[..., None]
    out = out * (1 - lake[..., None]) + LAKE * lake[..., None]
    return np.clip(out, 0, 255).astype(np.uint8), bool(land.max() > 0.02)


if __name__ == "__main__":
    if sys.argv[1] == "preview":
        z, x0, y0, x1, y1 = map(int, sys.argv[2:7])
        sheet = np.zeros(((y1 - y0 + 1) * T, (x1 - x0 + 1) * T, 3), np.uint8)
        for yy in range(y0, y1 + 1):
            for xx in range(x0, x1 + 1):
                sheet[(yy - y0) * T:(yy - y0 + 1) * T, (xx - x0) * T:(xx - x0 + 1) * T] = tile(z, xx, yy)[0]
        Image.fromarray(sheet).save(sys.argv[7])
        sys.exit()
    want = json.load(open(sys.argv[1]))
    target = sys.argv[2]
    only = set(sys.argv[3].split(",")) if len(sys.argv) > 3 else None
    kept = {}
    for zs in sorted(want, key=int):
        z = int(zs)
        if only and zs not in only:
            continue
        rows = {}
        for x, y in sorted(want[zs]):
            if z >= 5:
                land_shapes, land_tree, _, _ = shapes(z)
                if mask_of(z, x, y, land_shapes, land_tree).max() <= 0.02:
                    continue  # open sea: the map enlarges the tile of a lower zoom level instead
            rgb, has_land = tile(z, x, y)
            path = os.path.join(target, zs, str(x))
            os.makedirs(path, exist_ok=True)
            Image.fromarray(rgb).save(os.path.join(path, "%d.webp" % y), "WEBP", quality=82, method=6)
            rows.setdefault(y, []).append(x)
        kept[zs] = rows
        print("zoom", z, "tiles", sum(len(v) for v in rows.values()), flush=True)
        json.dump(kept, open(os.path.join(target, "kept_%s.json" % zs), "w"))
