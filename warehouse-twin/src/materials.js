import * as THREE from 'three';
import { rng } from './util.js';
import { drawLogoMark, LOGO_ASPECT, LOGO_BLUE, LOGO_ORANGE } from './logo.js';
import asphaltUrl from './textures/asphalt.jpg';
import paversUrl from './textures/pavers.jpg';
import concreteUrl from './textures/concrete.jpg';
import grassUrl from './textures/grass.jpg';
import floorUrl from './textures/floor.jpg';
import contSideUrl from './textures/cont_side.jpg';
import contDoorUrl from './textures/cont_door.jpg';
import claddingUrl from './textures/cladding.jpg';
import roofUrl from './textures/roof.jpg';
import renderUrl from './textures/render.jpg';

/**
 * Textures and shared materials.
 * Surface materials use photographic tiles generated with Higgsfield (src/textures, made seamless and
 * tone-matched offline); everything else, and every surface whose image fails to load, is drawn on
 * canvases. All textures use world-metre UVs, so `repeat = 1 / tileSizeInMetres`.
 */

// Real-world size (metres) of one image tile; see README "Textures".
const IMAGE_TILES = {
  asphalt: { url: asphaltUrl, w: 6, h: 6 },
  pavers: { url: paversUrl, w: 1.47, h: 1.68 }, // 7 bricks x 16 courses of 210 x 105 mm
  concrete: { url: concreteUrl, w: 6, h: 6 }, // one slab, saw-cut joints on the edges
  grass: { url: grassUrl, w: 4, h: 4 },
  floor: { url: floorUrl, w: 6, h: 6 }, // joints every 6 m, on the X grid lines
  contSide: { url: contSideUrl, w: 2.78, h: 2.59 }, // 10 corrugations of 278 mm, full container height
  contDoor: { url: contDoorUrl, w: 2.44, h: 2.59 }, // one door end
  cladding: { url: claddingUrl, w: 4, h: 4 }, // composited into the 12 m bay canvas
  roof: { url: roofUrl, w: 3, h: 3 }, // 6 standing seams of 500 mm
  render: { url: renderUrl, w: 3, h: 3 },
};

/** Load the texture images. Resolves with { name: HTMLImageElement | null }; never rejects. */
export function loadTextureImages(timeoutMs = 20000) {
  return Promise.all(
    Object.entries(IMAGE_TILES).map(
      ([k, t]) =>
        new Promise((res) => {
          const im = new Image();
          const timer = setTimeout(() => res([k, null]), timeoutMs);
          im.onload = () => (clearTimeout(timer), res([k, im]));
          im.onerror = () => (clearTimeout(timer), res([k, null]));
          im.src = t.url;
        }),
    ),
  ).then((entries) => Object.fromEntries(entries));
}

const textures = [];

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function tex(c, { tileW = 1, tileH = 1, srgb = true, offX = 0, offY = 0, wrap = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tileW, 1 / tileH);
  t.offset.set(offX, offY);
  t.anisotropy = 4;
  textures.push(t);
  return t;
}

function imageTex(img, { tileW = 1, tileH = 1, offX = 0, offY = 0, wrap = true } = {}) {
  const t = new THREE.Texture(img);
  t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  else t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.repeat.set(1 / tileW, 1 / tileH);
  t.offset.set(offX, offY);
  t.anisotropy = 4;
  t.needsUpdate = true;
  textures.push(t);
  return t;
}

/**
 * Regroup an indexed BoxGeometry into two draw groups: 0 = every face but +z, 1 = the +z end
 * (BoxGeometry stores its faces as +x, -x, +y, -y, +z, -z, 6 indices each). Two draws instead of six.
 */
export function doorEndGroups(g) {
  const idx = g.index.array;
  const f = (i) => Array.from(idx.slice(i * 6, i * 6 + 6));
  g.setIndex([...f(0), ...f(1), ...f(2), ...f(3), ...f(5), ...f(4)]);
  g.clearGroups();
  g.addGroup(0, 30, 0);
  g.addGroup(30, 6, 1);
  return g;
}

export function setAnisotropy(n) {
  for (const t of textures) {
    t.anisotropy = n;
    t.needsUpdate = true;
  }
}

function noise(ctx, w, h, amount, seed, alpha = 0.06, size = 2) {
  const r = rng(seed);
  for (let i = 0; i < amount; i++) {
    const v = r() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`;
    ctx.fillRect(r() * w, r() * h, size, size);
  }
}

function blotches(ctx, w, h, count, seed, rgb, alpha, rMin, rMax) {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const x = r() * w, y = r() * h, rad = rMin + r() * (rMax - rMin);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${rgb},${alpha * r()})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

// -----------------------------------------------------------------------------
// Texture factories
// -----------------------------------------------------------------------------

/** Metal cladding, one 12 m bay x 10.5 m high, with optional translucent strip (970 wide). */
function claddingCanvas(strip, emissive = false, img = null) {
  const W = 1024, H = 512;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  const ppm = W / 12;
  x.fillStyle = emissive ? '#000' : '#f3f4f2';
  x.fillRect(0, 0, W, H);
  if (!emissive && img) {
    // three 4 m tiles per 12 m bay (ribs stay continuous across bays), rows from the bottom
    const tw = W / 3, th = (H / 10.5) * IMAGE_TILES.cladding.h;
    for (let row = 0; row * th < H; row++) for (let col = 0; col < 3; col++) x.drawImage(img, Math.round(col * tw), Math.round(H - (row + 1) * th), Math.ceil(tw), Math.ceil(th));
  } else if (!emissive) {
    const pitch = ppm * 0.333;
    for (let px = 0; px < W; px += pitch) {
      x.fillStyle = 'rgba(120,128,135,0.22)';
      x.fillRect(px, 0, 3, H);
      x.fillStyle = 'rgba(255,255,255,0.8)';
      x.fillRect(px + 3, 0, 2, H);
    }
    noise(x, W, H, 4000, 3, 0.05);
  }
  if (strip) {
    const sw = 0.97 * ppm;
    const y0 = (0.5 / 10.5) * H, y1 = (5.5 / 10.5) * H;
    if (emissive) {
      x.fillStyle = '#fff';
      x.fillRect(W / 2 - sw / 2, y0, sw, y1 - y0);
    } else {
      const g = x.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, '#dfe9ef');
      g.addColorStop(1, '#c9d9e3');
      x.fillStyle = g;
      x.fillRect(W / 2 - sw / 2, y0, sw, y1 - y0);
      x.fillStyle = 'rgba(80,100,115,0.35)';
      for (let k = 0; k < 6; k++) x.fillRect(W / 2 - sw / 2 + (k * sw) / 5, y0, 2, y1 - y0);
    }
  }
  return c;
}

function roofCanvas() {
  const W = 512, H = 512; // 4 m x 4 m
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = '#cfd4d8';
  x.fillRect(0, 0, W, H);
  const ppm = W / 4;
  for (let k = 0; k < 4; k++) {
    const px = k * ppm;
    x.fillStyle = 'rgba(70,80,90,0.28)';
    x.fillRect(px, 0, 6, H);
    x.fillStyle = 'rgba(255,255,255,0.55)';
    x.fillRect(px + 6, 0, 5, H);
    x.fillStyle = 'rgba(70,80,90,0.10)';
    x.fillRect(px + ppm * 0.5, 0, 3, H);
  }
  noise(x, W, H, 3000, 11, 0.04);
  return c;
}

function concreteCanvas(base, joint, seed) {
  const W = 512, H = 512; // one 6 m slab
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, W, H);
  blotches(x, W, H, 40, seed, '90,88,80', 0.08, 20, 90);
  blotches(x, W, H, 30, seed + 1, '255,255,250', 0.07, 20, 80);
  noise(x, W, H, 14000, seed + 2, 0.08);
  x.fillStyle = joint;
  x.fillRect(0, 0, W, 2);
  x.fillRect(0, 0, 2, H);
  return c;
}

function floorCanvas() {
  const W = 1024, H = 1024; // 12 m
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = '#cfcdc7';
  x.fillRect(0, 0, W, H);
  blotches(x, W, H, 70, 21, '140,135,125', 0.1, 40, 180);
  blotches(x, W, H, 50, 22, '255,255,255', 0.12, 30, 160);
  noise(x, W, H, 20000, 23, 0.05);
  x.fillStyle = 'rgba(90,90,90,0.35)';
  x.fillRect(0, 0, W, 2);
  x.fillRect(0, 0, 2, H);
  x.fillRect(0, H / 2, W, 1);
  x.fillRect(W / 2, 0, 1, H);
  return c;
}

function asphaltCanvas() {
  const W = 512, H = 512;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = '#50545a';
  x.fillRect(0, 0, W, H);
  blotches(x, W, H, 40, 31, '30,30,32', 0.15, 20, 90);
  blotches(x, W, H, 30, 32, '120,120,120', 0.08, 20, 90);
  noise(x, W, H, 30000, 33, 0.18, 2);
  return c;
}

function grassCanvas() {
  const W = 512, H = 512;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = '#7b8c5d';
  x.fillRect(0, 0, W, H);
  blotches(x, W, H, 60, 41, '70,90,45', 0.35, 20, 100);
  blotches(x, W, H, 40, 42, '160,160,110', 0.2, 20, 80);
  noise(x, W, H, 30000, 43, 0.12, 2);
  return c;
}

/** One truck parking bay: 4 m wide x 18 m deep, lines on the left and at the back. */
function parkingCanvas() {
  const W = 128, H = 512;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.clearRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,255,255,0.92)';
  x.fillRect(0, 0, 5, H);
  x.fillRect(0, 0, W, 5);
  return c;
}

function containerCanvas() {
  const W = 256, H = 256; // 1.2 m x 1.2 m
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, W, H);
  for (let k = 0; k < 4; k++) {
    const px = (k * W) / 4;
    x.fillStyle = 'rgba(0,0,0,0.22)';
    x.fillRect(px, 0, 10, H);
    x.fillStyle = 'rgba(0,0,0,0.08)';
    x.fillRect(px + 10, 0, 22, H);
  }
  noise(x, W, H, 2000, 51, 0.08);
  return c;
}

function loadCanvas() {
  const W = 512, H = 256;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = '#2a2a2a';
  x.fillRect(0, 0, W, H);
  const gap = 10, lw = (W - gap * 4) / 3;
  const r = rng(61);
  for (let i = 0; i < 3; i++) {
    const x0 = gap + i * (lw + gap);
    const top = 10 + r() * 40;
    // goods (near white, tinted by instance color)
    x.fillStyle = '#f2efe8';
    x.fillRect(x0, top, lw, H * 0.8 - top);
    x.fillStyle = 'rgba(0,0,0,0.12)';
    for (let k = 1; k < 4; k++) x.fillRect(x0, top + ((H * 0.8 - top) * k) / 4, lw, 2);
    for (let k = 1; k < 3; k++) x.fillRect(x0 + (lw * k) / 3, top, 2, H * 0.8 - top);
    // wooden pallet
    x.fillStyle = '#b08a5a';
    x.fillRect(x0, H * 0.8, lw, H * 0.2);
    x.fillStyle = '#3b2c1a';
    x.fillRect(x0 + lw * 0.12, H * 0.86, lw * 0.3, H * 0.1);
    x.fillRect(x0 + lw * 0.58, H * 0.86, lw * 0.3, H * 0.1);
  }
  return c;
}

function shutterCanvas() {
  const W = 128, H = 256; // 1 m x 1 m
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 16) {
    x.fillStyle = 'rgba(0,0,0,0.22)';
    x.fillRect(0, y, W, 3);
    x.fillStyle = 'rgba(255,255,255,0.5)';
    x.fillRect(0, y + 3, W, 2);
  }
  return c;
}

/** Curtain wall: 1.5 m mullion grid, 5 m floor-to-floor. Map (frame dark, panes white). */
function glassCanvas(emissive) {
  const W = 256, H = 768; // 1.5 m x 5 m
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = emissive ? '#ffd9a0' : '#ffffff';
  x.fillRect(0, 0, W, H);
  if (!emissive) {
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(255,255,255,0.0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0.1)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }
  x.fillStyle = emissive ? '#000' : '#2f3740';
  x.fillRect(0, 0, 10, H); // mullion
  x.fillRect(0, 0, W, 46); // slab edge at each floor
  x.fillRect(0, H * 0.55, W, 8); // transom
  return c;
}

function fenceCanvas() {
  const W = 256, H = 256; // 2.5 m x 2.2 m
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.clearRect(0, 0, W, H);
  x.fillStyle = '#5b6168';
  x.fillRect(0, 0, 9, H); // post
  x.fillRect(0, 6, W, 5);
  x.fillRect(0, H - 40, W, 5);
  for (let px = 0; px < W; px += 12) x.fillRect(px, 6, 3, H - 40);
  x.fillStyle = '#9aa0a6';
  x.fillRect(0, H - 36, W, 36); // low plinth
  return c;
}

function glowCanvas() {
  const S = 128;
  const c = canvas(S, S);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,240,210,1)');
  g.addColorStop(0.25, 'rgba(255,210,150,0.55)');
  g.addColorStop(1, 'rgba(255,190,120,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  return c;
}

/**
 * Brand panel: PAD mark, then "PHUOC AN" over "DEPOT" (the words of the supplied logo, set beside
 * the mark so the lockup fits the long facade panels). Transparent background unless given one.
 */
export function logoCanvas(line1, line2, { background = null, dark = false } = {}) {
  const W = 2048, H = 552;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  if (background) {
    x.fillStyle = background;
    x.fillRect(0, 0, W, H);
  }
  const pad = 36, h = 236; // mark height; the two lines of words take the same height
  const mw = h / LOGO_ASPECT;
  const gap = 0.3 * h;
  const tw = W - 2 * pad - mw - gap; // width of "PHUOC AN"
  const top = (H - h) / 2;
  drawLogoMark(x, pad, top, mw);
  // proportions taken from the logo: cap heights 46 % and 38.5 % of the block, "DEPOT" 38 % as wide
  const word = (text, weight, capH, x0, base, width, color) => {
    x.font = `${weight} ${Math.round(capH / 0.72)}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    const w = x.measureText(text).width || 1;
    x.save();
    x.translate(x0, base);
    x.scale(width / w, 1);
    x.fillStyle = color;
    x.textBaseline = 'alphabetic';
    x.fillText(text, 0, 0);
    x.restore();
  };
  const tx = pad + mw + gap;
  word(line1, 900, 0.4615 * h, tx, top + 0.4615 * h, tw, dark ? '#ffffff' : LOGO_BLUE);
  const w2 = 0.379 * tw;
  word(line2, 700, 0.385 * h, tx + (tw - w2) / 2, top + h, w2, LOGO_ORANGE);
  return c;
}

/** Roof brand mark: the logo painted across both roof slopes (transparent background). */
function roofMarkCanvas() {
  const W = 2048, H = Math.round(2048 * LOGO_ASPECT);
  const c = canvas(W, H);
  drawLogoMark(c.getContext('2d'), 0, 0, W);
  return c;
}

/** Walking paths through the NW park (like the master plan curves). */
function parkCanvas(grassImg = null) {
  const W = 1024, H = 1024;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  if (grassImg) {
    // the park is about 140 m across: a 4 m grass tile is about 30 px here
    const t = canvas(30, 30);
    t.getContext('2d').drawImage(grassImg, 0, 0, 30, 30);
    x.fillStyle = x.createPattern(t, 'repeat');
    x.fillRect(0, 0, W, H);
  } else x.drawImage(grassCanvas(), 0, 0, W, H);
  x.strokeStyle = '#d9d6cc';
  x.lineCap = 'round';
  const arcs = [
    [W * 0.9, H * 1.05, W * 0.75],
    [W * 0.9, H * 1.05, W * 0.52],
    [W * 0.15, H * 0.2, W * 0.45],
    [W * 0.55, H * 0.35, W * 0.25],
  ];
  x.lineWidth = 14;
  for (const [cx, cy, r] of arcs) {
    x.beginPath();
    x.arc(cx, cy, r, 0, Math.PI * 2);
    x.stroke();
  }
  x.lineWidth = 10;
  x.beginPath();
  x.moveTo(0, H * 0.7);
  x.bezierCurveTo(W * 0.35, H * 0.55, W * 0.5, H * 0.9, W, H * 0.62);
  x.stroke();
  x.beginPath();
  x.moveTo(W * 0.3, 0);
  x.bezierCurveTo(W * 0.4, H * 0.4, W * 0.2, H * 0.7, W * 0.35, H);
  x.stroke();
  return c;
}

function paintCanvas(seed) {
  const W = 256, H = 256;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, W, H);
  blotches(x, W, H, 20, seed, '0,0,0', 0.05, 10, 50);
  noise(x, W, H, 6000, seed + 1, 0.06);
  return c;
}

// -----------------------------------------------------------------------------
// Materials
// -----------------------------------------------------------------------------

/** @param {Record<string, HTMLImageElement|null>} img  result of loadTextureImages(), or {} for all-procedural */
export function createMaterials(img = {}) {
  const I = (k, opts = {}) => imageTex(img[k], { tileW: IMAGE_TILES[k].w, tileH: IMAGE_TILES[k].h, ...opts });
  const paving = img.concrete ? I('concrete') : tex(concreteCanvas('#bdbbb4', 'rgba(80,80,78,0.55)', 71), { tileW: 6, tileH: 6 });
  const T = {
    claddingStrips: tex(claddingCanvas(true, false, img.cladding), { tileW: 12, tileH: 10.5, offX: 0.5, offY: -5 / 10.5 }),
    claddingStripsE: tex(claddingCanvas(true, true), { tileW: 12, tileH: 10.5, offX: 0.5, offY: -5 / 10.5 }),
    claddingPlain: tex(claddingCanvas(false, false, img.cladding), { tileW: 12, tileH: 10.5, offY: -5 / 10.5 }),
    roof: img.roof ? I('roof') : tex(roofCanvas(), { tileW: 4, tileH: 4 }),
    paving,
    pavers: img.pavers ? I('pavers') : paving,
    floor: img.floor ? I('floor') : tex(floorCanvas(), { tileW: 12, tileH: 12, offX: 0.5, offY: 0.5 }),
    asphalt: img.asphalt ? I('asphalt') : tex(asphaltCanvas(), { tileW: 9, tileH: 9 }),
    grass: img.grass ? I('grass') : tex(grassCanvas(), { tileW: 14, tileH: 14 }),
    parking: tex(parkingCanvas(), { tileW: 4, tileH: 18 }),
    container: img.contSide ? I('contSide') : tex(containerCanvas(), { tileW: 1.2, tileH: 1.2 }),
    // door end: one image across the 2.44 m wide end face (UV x runs -1.22..1.22)
    contDoor: img.contDoor ? I('contDoor', { offX: 0.5, wrap: false }) : null,
    load: tex(loadCanvas(), { wrap: false }),
    shutter: tex(shutterCanvas(), { tileW: 1, tileH: 1 }),
    glass: tex(glassCanvas(false), { tileW: 1.5, tileH: 5 }),
    glassE: tex(glassCanvas(true), { tileW: 1.5, tileH: 5 }),
    fence: tex(fenceCanvas(), { tileW: 2.5, tileH: 2.2 }),
    glow: tex(glowCanvas(), { wrap: false }),
    park: tex(parkCanvas(img.grass), { wrap: false }),
    roofMark: tex(roofMarkCanvas(), { wrap: false }),
    paint: img.render ? I('render') : tex(paintCanvas(81), { tileW: 3, tileH: 3 }),
  };

  const std = (o) => new THREE.MeshStandardMaterial(o);

  const M = {
    T,
    // ground and site
    grass: std({ map: T.grass, roughness: 0.95 }),
    park: std({ map: T.park, roughness: 0.95 }),
    paving: std({ map: T.paving, roughness: 0.88 }),
    pavers: std({ map: T.pavers, roughness: 0.9 }),
    asphalt: std({ map: T.asphalt, roughness: 0.9 }),
    sidewalk: std({ map: T.paving, color: '#d8d4ca', roughness: 0.9 }),
    curb: std({ color: '#d9d9d4', roughness: 0.8 }),
    parking: std({ map: T.parking, transparent: true, depthWrite: false, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }),
    marking: std({ color: '#f4f4ee', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }),
    markingYellow: std({ color: '#f2c230', roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }),
    fence: std({ map: T.fence, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.3, transparent: false }),
    boundary: new THREE.LineBasicMaterial({ color: '#e0312b', transparent: true, opacity: 0.9 }),

    // building (shared, theme-independent)
    floor: std({ map: T.floor, roughness: 0.32, metalness: 0.0, envMapIntensity: 0.9 }),
    interior: std({ color: '#e9ebea', map: T.claddingPlain, roughness: 0.7 }),
    rc: std({ color: '#c7c6c1', map: T.paint, roughness: 0.85 }),
    firewall: std({ color: '#d7d6d1', map: T.paint, roughness: 0.85 }),
    roofUnder: std({ color: '#eef0ef', roughness: 0.8, side: THREE.DoubleSide }),
    steel: std({ color: '#6c7682', roughness: 0.5, metalness: 0.6 }),
    column: std({ color: '#8b96a3', roughness: 0.5, metalness: 0.5 }),
    trim: std({ color: '#e6e8e8', roughness: 0.4, metalness: 0.5 }),
    skylight: std({ color: '#f7fbff', roughness: 0.2, metalness: 0.0, transparent: true, opacity: 0.8, emissive: '#fff2d6', emissiveIntensity: 0.08, depthWrite: false, side: THREE.DoubleSide }),
    lamp: std({ color: '#f5f5f0', emissive: '#fff4dc', emissiveIntensity: 0.4, roughness: 0.4 }),
    dark: std({ color: '#2a2d31', roughness: 0.7 }),
    rubber: std({ color: '#1c1d1f', roughness: 0.9 }),
    yellowBlack: std({ color: '#f2c230', roughness: 0.6 }),
    leveler: std({ color: '#7d858d', roughness: 0.5, metalness: 0.6 }),
    ancWall: std({ color: '#f1f0ec', map: T.paint, roughness: 0.8 }),
    ancRoof: std({ color: '#9aa3ab', roughness: 0.6, metalness: 0.3 }),
    ancAccent: std({ color: '#e2622b', roughness: 0.6 }),
    window: std({ color: '#5f86a8', roughness: 0.15, metalness: 0.6, emissive: '#ffd49a', emissiveIntensity: 0 }),
    substation: std({ color: '#b8bec4', roughness: 0.5, metalness: 0.5 }),
    tankSlab: std({ color: '#b3b6b4', map: T.paint, roughness: 0.9 }),

    // racks
    rackUpright: std({ color: '#2d63b5', roughness: 0.45, metalness: 0.45 }),
    rackBeam: std({ color: '#ec7a22', roughness: 0.45, metalness: 0.35 }),
    rackLoad: std({ map: T.load, roughness: 0.85 }),

    // vehicles & containers
    container: std({ map: T.container, roughness: 0.6, metalness: 0.25 }),
    containerDoor: T.contDoor ? std({ map: T.contDoor, roughness: 0.6, metalness: 0.25 }) : null,
    cab: std({ roughness: 0.35, metalness: 0.4 }),
    chassis: std({ color: '#26282b', roughness: 0.7, metalness: 0.3 }),
    reachBody: std({ color: '#b3262b', roughness: 0.45, metalness: 0.3 }),
    reachBoom: std({ color: '#2a2d32', roughness: 0.5, metalness: 0.45 }),
    reachCab: std({ color: '#d9dcde', roughness: 0.45, metalness: 0.3 }),
    evScreen: std({ color: '#1f7a3a', emissive: '#48e07a', emissiveIntensity: 0.6, roughness: 0.3 }),
    tyre: std({ color: '#141414', roughness: 0.95 }),
    windshield: std({ color: '#1f2a33', roughness: 0.1, metalness: 0.8 }),
    headlight: std({ color: '#fdfdf5', emissive: '#fff6d8', emissiveIntensity: 0.2 }),
    taillight: std({ color: '#b3121b', emissive: '#ff2a2a', emissiveIntensity: 0.2 }),

    // landscape
    trunk: std({ color: '#6b5139', roughness: 0.9 }),
    leaves: std({ roughness: 0.85, flatShading: true }),
    hedge: std({ color: '#4c7a36', roughness: 0.9 }),
    pole: std({ color: '#8a9096', roughness: 0.5, metalness: 0.6 }),
    glowPoints: new THREE.PointsMaterial({ map: T.glow, size: 12, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }),
  };
  // Container boxes prepared with doorEndGroups(): group 0 = body, group 1 = cargo doors (+z end).
  // Merged parts without groups use M.container.
  M.containerBox = M.containerDoor ? [M.container, M.containerDoor] : M.container;
  return M;
}

/** Per-warehouse themed materials (so F1 and F2 can be highlighted independently). */
export function createThemeMaterials(T, theme) {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  return {
    rcBase: std({ color: theme.accentDark, map: T.paint, roughness: 0.8 }),
    brick: std({ color: theme.light, map: T.paint, roughness: 0.85 }),
    cladding: std({ color: '#ffffff', map: T.claddingStrips, emissiveMap: T.claddingStripsE, emissive: '#ffe2b0', emissiveIntensity: 0, roughness: 0.5, metalness: 0.2 }),
    gable: std({ color: '#ffffff', map: T.claddingPlain, roughness: 0.5, metalness: 0.2 }),
    accent: std({ color: theme.accent, roughness: 0.5, metalness: 0.1 }),
    accentPanel: std({ color: theme.accent, map: T.claddingPlain, roughness: 0.5, metalness: 0.2 }),
    roof: std({ color: '#dde2e7', map: T.roof, roughness: 0.5, metalness: 0.45 }),
    door: std({ color: theme.door, map: T.shutter, roughness: 0.5, metalness: 0.4 }),
    glass: std({ color: theme.glass, map: T.glass, emissiveMap: T.glassE, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.08, metalness: 0.85 }),
    acp: std({ color: theme.accent, roughness: 0.42, metalness: 0.12 }),
  };
}
