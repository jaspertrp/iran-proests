"""Last step for the picture maps: writes the index of the terrain tiles and puts the satellite tiles in place.

Use: python3 -I finish.py <out folder>     (the folder build_terrain.py wrote into, holding terrain/)

terrain/index.json and satellite/index.json list the tiles that exist, per zoom level and row,
as runs of columns: {"z": {"6": {"25": [38, 44, 50, 51]}}} means columns 38 to 44 and 50 to 51 of row 25.
The satellite map uses the same tiles as the terrain map (open sea is left out from zoom level 5 on), up to zoom level 8.
"""
import glob
import json
import os
import shutil
import sys

out = sys.argv[1]


def runs(columns):
    result = []
    for x in sorted(columns):
        if result and x == result[-1] + 1:
            result[-1] = x
        else:
            result += [x, x]
    return result


kept = {}
for name in glob.glob(os.path.join(out, "terrain", "kept_*.json")):
    kept.update(json.load(open(name)))
    os.remove(name)
if kept:
    index = {"ext": "webp", "max": 9, "z": {z: {y: runs(xs) for y, xs in sorted(rows.items(), key=lambda kv: int(kv[0]))} for z, rows in sorted(kept.items(), key=lambda kv: int(kv[0]))}}
    json.dump(index, open(os.path.join(out, "terrain", "index.json"), "w"), separators=(",", ":"))
terrain = json.load(open(os.path.join(out, "terrain", "index.json")))
satellite = {"ext": "jpg", "max": 8, "z": {}}
for z, rows in terrain["z"].items():
    if int(z) > 8:
        continue
    keep = {}
    for y, spans in rows.items():
        columns = []
        for i in range(0, len(spans), 2):
            for x in range(spans[i], spans[i + 1] + 1):
                source = "bm/%s/%d/%s.jpg" % (z, x, y)
                if os.path.exists(source):
                    folder = os.path.join(out, "satellite", z, str(x))
                    os.makedirs(folder, exist_ok=True)
                    shutil.copyfile(source, os.path.join(folder, y + ".jpg"))
                    columns.append(x)
        if columns:
            keep[y] = runs(columns)
    satellite["z"][z] = keep
json.dump(satellite, open(os.path.join(out, "satellite", "index.json"), "w"), separators=(",", ":"))
