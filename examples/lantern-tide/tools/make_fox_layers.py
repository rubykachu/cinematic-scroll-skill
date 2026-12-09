"""Cut the generated fox out of its dark studio background and derive a pseudo-depth map.

Input : public/character/<name>-source.png   (photo-real fox, near-black background)
Output: public/character/fox-leap-cutout.png   (RGBA, soft edge, background colour removed)
        public/character/fox-leap-depth.png    (grey, bright = near the camera)

The background is neutral and below ~30 in every channel, while fur is warm (red well above blue) or brighter,
so the matte combines a brightness key with a warmth key, drops specks, fills holes and feathers the edge.
Depth is a blurred distance-from-silhouette-edge, tilted so the head side and the lit body read as nearer:
good enough for pointer parallax and for the refraction shader to treat the body as a bulging surface.
Run with:  python tools/make_fox_layers.py [name] [--mirror]
`name` is the file prefix (default fox-leap; reads <name>-source.png, writes <name>-cutout.png and <name>-depth.png). `--key=N` sets where the brightness key starts (default 34; use about 20 for dark fins). `--mirror` flips
the picture so the head is on the left, which the depth tilt and the idle body wave assume.
"""
import os
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DIR = os.path.join(ROOT, 'public', 'character')

args = [a for a in sys.argv[1:] if not a.startswith('--')]
NAME = args[0] if args else 'fox-leap'
src = Image.open(os.path.join(DIR, f'{NAME}-source.png')).convert('RGB')
if '--mirror' in sys.argv:
    src = src.transpose(Image.FLIP_LEFT_RIGHT)
rgb = np.asarray(src).astype(np.float32)
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
KEY = next((float(a.split('=')[1]) for a in sys.argv if a.startswith('--key=')), 34.0)   # brightness where the matte starts; lower keeps dark fins
bright = np.clip((rgb.max(2) - KEY) / 26, 0, 1)
warm = np.clip(((r - b) - 8) / 12, 0, 1)
score = np.maximum(bright, warm)

core = score > 0.5
core = ndi.binary_opening(core, iterations=1)
labels, n = ndi.label(core)
if n:
    sizes = ndi.sum(core, labels, range(1, n + 1))
    keep = np.isin(labels, 1 + np.flatnonzero(sizes > 400))
else:
    keep = core
keep = ndi.binary_closing(keep, iterations=3)
keep = ndi.binary_fill_holes(keep)
alpha = ndi.gaussian_filter(keep.astype(np.float32), 1.3)
alpha = np.clip((alpha - 0.15) / 0.7, 0, 1)
# Hair strands outside the hard mask keep a little of their own score so the fur edge stays soft.
fringe = ndi.binary_dilation(keep, iterations=6) & ~keep
alpha = np.maximum(alpha, np.where(fringe, score * 0.8, 0))

# Remove the background contribution from semi-transparent pixels (un-premultiply against the near-black key).
bg = np.array([9.0, 9.0, 8.0], dtype=np.float32)
a3 = np.maximum(alpha[..., None], 1e-3)
colour = np.clip((rgb - bg * (1 - a3)) / a3, 0, 255)
out = np.dstack([colour, alpha * 255]).astype(np.uint8)
Image.fromarray(out, 'RGBA').save(os.path.join(DIR, f'{NAME}-cutout.png'), optimize=True)

dist = ndi.distance_transform_edt(keep)
dist = ndi.gaussian_filter(dist, 6)
depth = dist / max(dist.max(), 1)
h, w = depth.shape
xs = np.linspace(0, 1, w)[None, :]
depth = depth * (0.75 + 0.25 * (1 - xs))     # head side (left) nearer
depth = np.where(keep, 0.15 + 0.85 * depth, 0)
Image.fromarray((np.clip(depth, 0, 1) * 255).astype(np.uint8), 'L').save(os.path.join(DIR, f'{NAME}-depth.png'), optimize=True)
print('cutout coverage', round(float(keep.mean()), 3))
