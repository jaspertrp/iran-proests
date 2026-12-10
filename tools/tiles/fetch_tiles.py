"""Downloads the source tiles for the satellite and terrain maps into ./bm and ./el.
Use: python3 -I fetch_tiles.py <protests.json>"""
import json, math, os, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
import requests

BM = "https://s3.amazonaws.com/com.modestmaps.bluemarble/{z}-r{y}-c{x}.jpg"
EL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
IRAN = (43.5, 24.0, 64.0, 40.5)  # west, south, east, north

def tile_of(lat, lon, z):
    n = 2 ** z
    x = int((lon + 180) / 360 * n)
    s = math.sin(math.radians(max(-85.05, min(85.05, lat))))
    y = int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)
    return min(n - 1, max(0, x)), min(n - 1, max(0, y))

def box(z, bounds=IRAN, ring=0):
    x0, y1 = tile_of(bounds[1], bounds[0], z)
    x1, y0 = tile_of(bounds[3], bounds[2], z)
    n = 2 ** z
    return {(x, y) for x in range(max(0, x0 - ring), min(n, x1 + ring + 1)) for y in range(max(0, y0 - ring), min(n, y1 + ring + 1))}

def wanted(protests):
    rows = json.load(open(protests))["rows"]
    places = {(round(r[2], 2), round(r[3], 2)) for r in rows if r[2] is not None and r[3] is not None}
    out = {z: {(x, y) for x in range(2 ** z) for y in range(2 ** z)} for z in range(7)}
    z7 = set(box(7))
    for lat, lon in places:
        x, y = tile_of(lat, lon, 7)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if 0 <= y + dy < 128:
                    z7.add(((x + dx) % 128, y + dy))
    out[7] = z7
    out[8] = box(8)
    out[9] = box(9)
    return out

def ring(tiles, z):
    n = 2 ** z
    return {((x + dx) % n, y + dy) for x, y in tiles for dx in (-1, 0, 1) for dy in (-1, 0, 1) if 0 <= y + dy < n}

local = threading.local()
def get(job):
    url, path = job
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return 0
    s = getattr(local, "s", None)
    if s is None:
        s = local.s = requests.Session()
    for attempt in range(5):
        try:
            r = s.get(url, timeout=60)
            if r.status_code == 200:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path + ".part", "wb") as f:
                    f.write(r.content)
                os.replace(path + ".part", path)
                return len(r.content)
            if r.status_code in (403, 404):
                return -1
        except Exception:
            pass
        time.sleep(1 + attempt * 2)
    return -2

if __name__ == "__main__":
    want = wanted(sys.argv[1])
    json.dump({str(z): sorted(v) for z, v in want.items()}, open("wanted.json", "w"))
    jobs = []
    for z, tiles in want.items():
        if z <= 8:
            jobs += [(BM.format(z=z, x=x, y=y), "bm/%d/%d/%d.jpg" % (z, x, y)) for x, y in tiles]
        need = ring(tiles, z) if z >= 7 else tiles
        jobs += [(EL.format(z=z, x=x, y=y), "el/%d/%d/%d.png" % (z, x, y)) for x, y in need]
    print("jobs", len(jobs), {z: len(v) for z, v in want.items()}, flush=True)
    done = bad = size = 0
    t0 = time.time()
    with ThreadPoolExecutor(8) as pool:
        for n in pool.map(get, jobs):
            done += 1
            if n < 0: bad += 1
            else: size += n
            if done % 500 == 0:
                print(done, "of", len(jobs), "| failed", bad, "| %.0f MB" % (size / 1e6), "| %.0f s" % (time.time() - t0), flush=True)
    print("finished", done, "failed", bad, "%.0f MB" % (size / 1e6), flush=True)
