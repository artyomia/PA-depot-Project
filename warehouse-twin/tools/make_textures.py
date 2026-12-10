"""Turn the raw AI images into seamless, tone-matched texture tiles for the twin.

Usage: python3 tools/make_textures.py <folder with the raw 1024 px PNGs> src/textures
Raw images: asphalt, pavers, concrete, grass, floor, cont_side, cont_door, cladding, roof, render (.png),
generated with Higgsfield (gpt_image_2_6) from the prompts in tools/texture_prompts.md.
Needs Pillow and numpy. Prints the measured tile sizes (copy them to IMAGE_TILES in src/materials.js).
"""
import sys, json, numpy as np
from PIL import Image

RAW, OUT = sys.argv[1], sys.argv[2]

def load(n):
    return np.asarray(Image.open(f'{RAW}/{n}.png').convert('RGB')).astype(np.float64) / 255

def fine_period(sig, p0):
    """Fit the period from autocorrelation peaks near multiples of p0 (sub-pixel)."""
    s = sig - sig.mean()
    ac = np.correlate(s, s, 'full')[len(s) - 1:]
    xs, ms = [], []
    for k in range(1, int((len(s) * 0.6) // p0) + 1):
        c = int(round(k * p0)); w = max(3, int(p0 * 0.2))
        lo, hi = max(1, c - w), min(len(ac) - 2, c + w)
        i = lo + int(np.argmax(ac[lo:hi]))
        # parabolic refinement
        y0, y1, y2 = ac[i - 1], ac[i], ac[i + 1]
        d = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) if (y0 - 2 * y1 + y2) != 0 else 0
        xs.append(k); ms.append(i + d)
    k = np.array(xs); m = np.array(ms)
    return float((k * m).sum() / (k * k).sum())

def crop_periods(a, px=None, py=None, nx_even=False, ny_even=False):
    h, w = a.shape[:2]
    cw, chh = w, h
    if px:
        n = int(w // px)
        if nx_even and n % 2: n -= 1
        cw = int(round(n * px))
    if py:
        n = int(h // py)
        if ny_even and n % 2: n -= 1
        chh = int(round(n * py))
    return a[:chh, :cw]

def seamless(a, axes='xy', frac=0.5):
    """Blend with a half-shifted copy: edges come from the shifted copy (continuous when tiled)."""
    h, w = a.shape[:2]
    r = a
    if 'x' in axes: r = np.roll(r, w // 2, axis=1)
    if 'y' in axes: r = np.roll(r, h // 2, axis=0)
    def ramp(n):
        t = np.abs(np.linspace(-1, 1, n))  # 0 centre, 1 edge
        e = np.clip((t - (1 - frac)) / frac, 0, 1)  # 0 inside, 1 at edge
        return e * e * (3 - 2 * e)
    wx = ramp(w)[None, :] if 'x' in axes else np.zeros((1, w))
    wy = ramp(h)[:, None] if 'y' in axes else np.zeros((h, 1))
    m = np.maximum(wx, wy)[..., None]
    return a * (1 - m) + r * m

def tone(a, mean=None, desat=0.0, target_rgb=None, contrast=1.0):
    g = a.mean(axis=2, keepdims=True)
    a = a * (1 - desat) + g * desat
    if contrast != 1.0:
        mu = a.mean(axis=(0, 1), keepdims=True)
        a = mu + (a - mu) * contrast
    if target_rgb is not None:
        a = a * (np.array(target_rgb) / a.mean(axis=(0, 1)))
    elif mean is not None:
        a = a * (mean / a.mean())
    return np.clip(a, 0, 1)

def joints(a, rgb=(0.32, 0.32, 0.31), px=3, alpha=0.75):
    a = a.copy()
    for sl in (np.s_[:px, :], np.s_[:, :px]):
        a[sl] = a[sl] * (1 - alpha) + np.array(rgb) * alpha
    return a

def save(a, name, size, q=85):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    im = im.resize((size, size), Image.LANCZOS)
    im.save(f'{OUT}/{name}.jpg', quality=q, optimize=True, progressive=True)

info = {}
# --- ground ---------------------------------------------------------------
a = seamless(load('asphalt'), frac=0.35); a = tone(a, mean=0.30, desat=0.6, contrast=1.15)
save(a, 'asphalt', 1024); info['asphalt'] = {'tile_m': 6}

a = load('concrete'); a = seamless(a, frac=0.35); a = tone(a, mean=0.70, desat=0.7)
a = joints(a, alpha=0.6); save(a, 'concrete', 1024); info['concrete'] = {'tile_m': 6}

a = load('floor'); a = seamless(a, frac=0.35); a = tone(a, mean=0.76, desat=0.75)
a = joints(a, rgb=(0.38, 0.38, 0.37), px=2, alpha=0.7); save(a, 'floor', 1024); info['floor'] = {'tile_m': 6}

a = load('grass'); a = seamless(a, frac=0.35)
a = tone(a, desat=0.55, contrast=0.85, target_rgb=(0.40, 0.50, 0.27)); save(a, 'grass', 1024); info['grass'] = {'tile_m': 4}

# pavers: column-mean period = half a brick, row period = one course (stretcher bond repeats every 2)
a = load('pavers'); L = a.mean(axis=2)
px = fine_period(L.mean(axis=0), 64); py = fine_period(L.mean(axis=1), 57)
a = crop_periods(a, px * 2, py, ny_even=True)
nb = round(a.shape[1] / (px * 2)); nr = round(a.shape[0] / py)
a = tone(a, mean=0.70, desat=0.6)
save(a, 'pavers', 1024)
info['pavers'] = {'bricks_x': nb, 'rows_y': nr, 'tile_w_m': round(nb * 0.21, 3), 'tile_h_m': round(nr * 0.105, 3), 'px': px, 'py': py, 'crop': a.shape[:2]}

# --- ribbed metal: crop whole ribs horizontally, blend vertically ----------
def ribbed(name, p0, mean, desat, size, pitch_m, contrast=1.0):
    a = load(name); px = fine_period(a.mean(axis=2).mean(axis=0), p0)
    a = crop_periods(a, px); n = round(a.shape[1] / px)
    a = seamless(a, axes='y', frac=0.3); a = tone(a, mean=mean, desat=desat, contrast=contrast)
    save(a, name, size)
    info[name] = {'ribs': n, 'px': px, 'tile_w_m': round(n * pitch_m, 3)}

ribbed('cont_side', 93, 0.88, 1.0, 512, 0.278, contrast=1.9)   # ISO container side corrugation pitch about 278 mm
ribbed('cladding', 85, 0.88, 0.9, 512, 0.333)    # trapezoidal wall sheet rib pitch about 333 mm
ribbed('roof', 168, 0.82, 0.5, 512, 0.5)         # standing seam pitch about 500 mm

# --- container doors (one image per end, no tiling) -------------------------
a = load('cont_door'); a = tone(a, mean=0.84, desat=1.0, contrast=1.3); save(a, 'cont_door', 512)

# --- painted render (tinted by material colours) ----------------------------
a = load('render'); a = seamless(a, frac=0.35); a = tone(a, mean=0.93, desat=0.85, contrast=0.8)
save(a, 'render', 512); info['render'] = {'tile_m': 3}

print(json.dumps(info, indent=1, default=float))
