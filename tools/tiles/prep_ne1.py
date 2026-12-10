"""Fills the 'no data' (pure white) parts of the Natural Earth land-cover image with the nearest land colour,
so that a land pixel next to the coast never picks up white. Writes ne1_filled.npy (uint8, 10800 x 21600 x 3)."""
import numpy as np, cv2
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
src = np.asarray(Image.open("ne1/NE1_HR_LC.tif"))
H, W, _ = src.shape
out = np.lib.format.open_memmap("ne1_filled.npy", mode="w+", dtype=np.uint8, shape=(H, W, 3))
STRIP, PAD, GROW = 900, 80, 14
for y0 in range(0, H, STRIP):
    a0, a1 = max(0, y0 - PAD), min(H, y0 + STRIP + PAD)
    c = src[a0:a1].astype(np.float32)
    v = (src[a0:a1].min(axis=2) < 255).astype(np.float32)
    for _ in range(GROW):
        num = cv2.blur(c * v[..., None], (5, 5))
        den = cv2.blur(v, (5, 5))
        grow = (v == 0) & (den > 0)
        c[grow] = num[grow] / den[grow][:, None]
        v[grow] = 1
    # What is still white lies far from any land: a neutral sand colour, never seen on the map.
    c[v == 0] = (232, 226, 208)
    out[y0:min(H, y0 + STRIP)] = np.clip(c[y0 - a0:y0 - a0 + min(STRIP, H - y0)], 0, 255).astype(np.uint8)
    print(y0, flush=True)
out.flush()
