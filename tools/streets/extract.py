"""Reads the OpenStreetMap file for Iran once and keeps what the map draws: roads, place names,
parks, cemeteries, universities and prisons. Writes roads.npz, areas.npz and points.json."""
import json, sys
from array import array
import numpy as np
import osmium

ROAD = {"motorway": 0, "trunk": 0, "motorway_link": 5, "trunk_link": 5, "primary": 1, "primary_link": 6,
        "secondary": 2, "secondary_link": 7, "tertiary": 3, "tertiary_link": 8,
        "residential": 4, "unclassified": 4, "living_street": 4, "pedestrian": 4}
PLACE = {"city", "town", "suburb", "quarter", "neighbourhood", "village", "square"}

def name_of(tags):
    return tags.get("name:en") or tags.get("int_name") or tags.get("name") or ""

class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.rc, self.ro, self.rk = array("d"), array("L", [0]), array("B")
        self.ac, self.ao, self.ak, self.an = array("d"), array("L", [0]), array("B"), []
        self.points = []
    def node(self, n):
        t = n.tags
        p = t.get("place")
        if p in PLACE:
            name = name_of(t)
            if name:
                self.points.append([p, name, round(n.location.lat, 5), round(n.location.lon, 5), int(t.get("population", "0").replace(",", "").split()[0]) if t.get("population", "").replace(",", "").split()[:1] and t.get("population", "").replace(",", "").split()[0].isdigit() else 0])
        elif t.get("amenity") == "prison":
            name = name_of(t)
            if name:
                self.points.append(["prison", name, round(n.location.lat, 5), round(n.location.lon, 5), 0])
    def way(self, w):
        t = w.tags
        h = t.get("highway")
        if h in ROAD:
            if t.get("area") == "yes":
                return
            k = 0
            for nd in w.nodes:
                if nd.location.valid():
                    self.rc.append(nd.lon); self.rc.append(nd.lat); k += 1
            if k >= 2:
                self.ro.append(len(self.rc) // 2); self.rk.append(ROAD[h])
            else:
                del self.rc[len(self.rc) - 2 * k:]
            return
        kind = None
        if t.get("leisure") == "park": kind = 0
        elif t.get("landuse") == "cemetery" or t.get("amenity") == "grave_yard": kind = 1
        elif t.get("amenity") in ("university", "college"): kind = 2
        elif t.get("amenity") == "prison": kind = 3
        elif t.get("place") == "square" or (h == "pedestrian" and t.get("area") == "yes" and t.get("name")): kind = 4
        elif t.get("leisure") == "stadium": kind = 5
        if kind is None or len(w.nodes) < 4 or w.nodes[0].ref != w.nodes[-1].ref:
            return
        k = 0
        for nd in w.nodes:
            if nd.location.valid():
                self.ac.append(nd.lon); self.ac.append(nd.lat); k += 1
        if k >= 4:
            self.ao.append(len(self.ac) // 2); self.ak.append(kind); self.an.append(name_of(t))
        else:
            del self.ac[len(self.ac) - 2 * k:]

h = H()
h.apply_file(sys.argv[1], locations=True, idx="flex_mem")
np.savez("roads.npz", c=np.frombuffer(h.rc, dtype=np.float64).reshape(-1, 2), o=np.frombuffer(h.ro, dtype=np.uint64 if h.ro.itemsize == 8 else np.uint32), k=np.frombuffer(h.rk, dtype=np.uint8))
np.savez("areas.npz", c=np.frombuffer(h.ac, dtype=np.float64).reshape(-1, 2), o=np.frombuffer(h.ao, dtype=np.uint64 if h.ao.itemsize == 8 else np.uint32), k=np.frombuffer(h.ak, dtype=np.uint8))
json.dump({"points": h.points, "area_names": h.an}, open("points.json", "w"), ensure_ascii=False)
print("roads", len(h.rk), "road points", len(h.rc) // 2, "areas", len(h.ak), "points", len(h.points))
