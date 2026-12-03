'use strict';
/* =====================================================================
   CATACLYSM — a physics-driven, fully destructible 2D brawler
   ===================================================================== */

// ---------------------------------------------------------------- utils
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const val = (v, c) => (Array.isArray(v) ? v[0] + v[1] * c : v || 0);

// -------------------------------------------------------------- settings
const pct = v => Math.round(v * 100) + '%';
const SETTINGS_DEF = [
  { sec: 'COMBAT', k: 'damage', label: 'Hit damage', min: 0, max: 2, step: 0.05, def: 1, fmt: pct },
  { sec: 'COMBAT', k: 'knockback', label: 'Knockback / launch', min: 0, max: 2, step: 0.05, def: 1, fmt: pct },
  { sec: 'COMBAT', k: 'momentum', label: 'Momentum effect', min: 0, max: 2, step: 0.05, def: 1, fmt: v => v < 0.01 ? 'Off' : pct(v) },
  { sec: 'COMBAT', k: 'health', label: 'Health (next round)', min: 1000, max: 11000, step: 100, def: 6000, fmt: v => String(Math.round(v)) },
  { sec: 'DESTRUCTION', k: 'integrity', label: 'Building strength', min: 0.35, max: 1.65, step: 0.05, def: 1, fmt: pct },
  { sec: 'DESTRUCTION', k: 'destruction', label: 'Destruction strength', min: 0, max: 2, step: 0.05, def: 1, fmt: pct },
  { sec: 'DESTRUCTION', k: 'envDamage', label: 'Environment damage', min: 0, max: 2, step: 0.05, def: 1, fmt: pct },
  { sec: 'GAME FEEL', k: 'speed', label: 'Game speed', min: 0.5, max: 1.5, step: 0.05, def: 1, fmt: pct },
  { sec: 'GAME FEEL', k: 'slowmo', label: 'Slow-motion', min: 0, max: 2, step: 0.05, def: 1, fmt: v => v < 0.01 ? 'Off' : pct(v) },
  { sec: 'GAME FEEL', k: 'hitstop', label: 'Hit-pause', min: 0, max: 2, step: 0.05, def: 1, fmt: v => v < 0.01 ? 'Off' : pct(v) },
  { sec: 'GAME FEEL', k: 'shake', label: 'Screen shake', min: 0, max: 2, step: 0.05, def: 1, fmt: v => v < 0.01 ? 'Off' : pct(v) },
  { sec: 'GENERAL', k: 'boostToggle', label: 'Boost (Shift)', min: 0, max: 1, step: 1, def: 1, fmt: v => v < 0.5 ? 'Hold' : 'Tap to toggle' },
  { sec: 'GENERAL', k: 'camFollow', label: 'Camera', min: 0, max: 1, step: 1, def: 0, fmt: v => v < 0.5 ? 'Both fighters' : 'Follow me' },
  { sec: 'GENERAL', k: 'cpu', label: 'CPU difficulty', min: 0.3, max: 1.7, step: 0.05, def: 1, fmt: v => v < 0.6 ? 'Easy' : v < 1.15 ? 'Normal' : v < 1.5 ? 'Hard' : 'Brutal' },
  { sec: 'GENERAL', k: 'civs', label: 'Civilians', min: 0, max: 100, step: 5, def: 50, fmt: v => v < 1 ? 'None' : String(Math.round(v)) },
  { sec: 'GENERAL', k: 'gore', label: 'Blood & gore', min: 0, max: 1, step: 1, def: 1, fmt: v => v < 0.5 ? 'Off' : 'On' },
  { sec: 'GENERAL', k: 'music', label: 'Music', min: 0, max: 1.4, step: 0.05, def: 0.7, fmt: v => v < 0.01 ? 'Off' : pct(v) },
  { sec: 'GENERAL', k: 'volume', label: 'Volume', min: 0, max: 2, step: 0.05, def: 1, fmt: v => v < 0.01 ? 'Muted' : pct(v) }
];
const SET = {};
for (const d of SETTINGS_DEF) SET[d.k] = d.def;
try {
  const saved = JSON.parse(localStorage.getItem('cataclysm-settings') || '{}');
  if ((saved._v || 1) < 2) { delete saved.slowmo; delete saved.hitstop; } // v2: these went back to 100%
  if ((saved._v || 1) < 4) { for (const k of ['destruction', 'envDamage', 'knockback', 'momentum']) delete saved[k]; } // v4: rebased onto the tuned defaults
  if ((saved._v || 1) < 5) delete saved.health; // v5: 6000 health by default
  if ((saved._v || 1) < 6 && typeof saved.integrity === 'number') saved.integrity /= 1.4; // v6: building strength rebased (same strength, now reads 100%)
  if ((saved._v || 1) < 7) { delete saved.integrity; delete saved.slowmo; delete saved.hitstop; } // v7: new tuned defaults for these
  if ((saved._v || 1) < 8) { delete saved.integrity; delete saved.speed; delete saved.civs; } // v8: building strength / game speed / civilians tuned
  for (const d of SETTINGS_DEF) if (typeof saved[d.k] === 'number') SET[d.k] = Math.min(d.max, Math.max(d.min, saved[d.k]));
} catch (e) { /* no storage available */ }
// what each slider's 100% actually means (the tuned defaults; the sliders scale from there)
const DESTRUCTION_BASE = 0.9, ENV_DAMAGE_BASE = 0.9, KNOCKBACK_BASE = 3, MOMENTUM_BASE = 3, INTEGRITY_BASE = 1.47, SPEED_BASE = 0.9, SLOWMO_BASE = 0.75, HITSTOP_BASE = 0.75;
function saveSettings() { try { localStorage.setItem('cataclysm-settings', JSON.stringify(Object.assign({ _v: 8 }, SET))); } catch (e) { } }

// --------------------------------------------------------------- canvas
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let VW = 960, VH = 540;

// ---------------------------------------------------------------- tuning
const CELL = 4, GW = 3008, GH = 1700;
const OVER_H = 1300;                       // the bottom of the overworld: hell's crust starts here
const HELL_CRUST = OVER_H - 4, HELL_CEIL = OVER_H + 12, HELL_ANCHOR = GH - 48; // crust rows, start of the cavern band, anchored deep floor // width is a multiple of the 16-cell occupancy blocks so they wrap cleanly
const GROUND_ROW = 805;            // where the surface sits; everything below is earth, rock and caves
const DEEP_ROW = GROUND_ROW + 60;  // below this, rock counts as solidly anchored (keeps structure checks fast) // tall world: room for skyscrapers and sky-high fights
const WORLD_W = GW * CELL, WORLD_H = GH * CELL;
// the map wraps around: grid columns and world x are taken modulo the world width
const WX = x => (x >= 0 && x < GW) ? x : (x % GW + GW) % GW; // fast path: almost every lookup is already in range
const nearX = (x, ref) => x + Math.round((ref - x) / WORLD_W) * WORLD_W; // the copy of x closest to ref
const G = 0.55;          // gravity (px/frame^2)
const WALK = 5.8;
const SPRINT = 9.5;      // after a ground dash, keep holding the direction
const JUMP = 13.2;
const DASH = 17;
const PLOW = 10;         // speed above which a launched body smashes through terrain
const LAUNCH = 11;       // knockback speed that turns hitstun into a full ragdoll launch
const MAXP = 4200;       // particle cap
const MAX_BODIES = 110;  // rigid debris bodies cap
const BUF = 11;          // input buffer frames
const HOLD = 9;          // frames an attack key must be held before it turns into a charge
const WALLRUN = 55;      // frames of wall-running per airtime
const FH = 26;           // storey height in cells (~1.7x a fighter, like a real 3m floor)
const SMASH_SPEED = 7;   // moving faster than this smashes furniture you pass through

// ------------------------------------------------------------- materials
const AIR = 0, DIRT = 1, GRASS = 2, STONE = 3, BRICK = 4, CONCRETE = 5,
      GLASS = 6, METAL = 7, WOOD = 8, BEDROCK = 9, CRYSTAL = 10, BONE = 11, CAR_R = 12, CAR_B = 13, CAR_Y = 14, CAR_W = 15,
      HELLSTONE = 16, OBSIDIAN = 17, HELLCRUST = 18, REBAR = 19;
const CAR_PAINTS = [12, 13, 14, 15];
const MATS = [
  { hp: 0, c: [0, 0, 0], v: 0 },
  { hp: 1.0, c: [112, 80, 52], v: 16 },   // dirt
  { hp: 0.8, c: [86, 150, 64], v: 18 },   // grass
  { hp: 2.2, c: [120, 120, 132], v: 14 }, // stone
  { hp: 1.6, c: [158, 74, 56], v: 14 },   // brick
  { hp: 1.9, c: [168, 164, 156], v: 10 }, // concrete
  { hp: 0.2, c: [160, 215, 240], v: 12, a: 140 }, // glass
  { hp: 4.5, c: [112, 124, 140], v: 6 },  // metal (steel)
  { hp: 0.7, c: [146, 102, 58], v: 14 },  // wood
  { hp: Infinity, c: [38, 34, 44], v: 8 }, // bedrock
  { hp: 0.9, c: [158, 118, 236], v: 26, a: 235 }, // crystal
  { hp: 1.3, c: [222, 210, 180], v: 12 }, // fossil bone
  { hp: 3.2, c: [178, 38, 34], v: 8 },     // car paint: red
  { hp: 3.2, c: [40, 82, 168], v: 8 },     // blue
  { hp: 3.2, c: [222, 176, 36], v: 8 },    // yellow
  { hp: 3.2, c: [214, 216, 220], v: 6 },   // white
  { hp: 2.0, c: [104, 36, 30], v: 16 },    // hellstone
  { hp: 2.8, c: [38, 26, 44], v: 8 },      // obsidian
  { hp: 9.0, c: [56, 22, 24], v: 12 },     // the crust between the world and hell: only a monstrous blow gets through
  { hp: 2.4, c: [122, 70, 48], v: 10 }     // rebar: the rusty steel left sticking out of smashed concrete
];
const DUSTCOL = [null, '140,110,80', '120,140,90', '170,168,165', '175,115,95', '180,176,170', '210,230,240', '150,150,160', '165,135,95', null, '200,170,255', '225,215,190', null, null, null, null, '140,60,50', '70,50,80', '90,40,40', null];

// Interior decoration palette (back walls + furniture): no collision, but breakable
const DECO = [
  null,
  [92, 80, 70], [64, 72, 88], [70, 84, 72], [92, 68, 72],   // 1-4 wallpapers
  [92, 58, 34], [150, 108, 64],                              // 5 dark wood, 6 light wood
  [150, 48, 52], [52, 78, 140], [62, 110, 70],               // 7-9 fabrics
  [120, 126, 134], [24, 28, 36], [120, 200, 255],            // 10 metal, 11 screen, 12 screen glow
  [60, 140, 60], [170, 90, 60], [225, 225, 215],             // 13 plant, 14 pot, 15 paper
  [255, 220, 140], [170, 50, 50], [200, 170, 60], [50, 140, 140], // 16 lamp, 17-19 books
  [210, 212, 215], [120, 180, 230], [44, 36, 32],            // 20 appliance, 21 water, 22 baseboard
  [180, 140, 60], [90, 120, 160],                            // 23 frame, 24 art
  [64, 132, 52], [104, 170, 70],                             // 25-26 grass tufts
  [50, 46, 48],                                              // 27 ruined inner wall (exposed concrete)
  [196, 192, 176], [62, 60, 58], [40, 90, 170], [84, 92, 80], // 28 station tile, 29 tunnel wall, 30 sign blue, 31 bunker paint
  [255, 120, 40], [74, 26, 28]                               // 32 hellfire window glow, 33 hell interior
];
const D_GRASS1 = 25, D_GRASS2 = 26, D_RUIN = 27, D_TILE = 28, D_TUNNEL = 29, D_SIGN = 30, D_BUNKER = 31, D_HELLGLOW = 32, D_HELLWALL = 33;
// smashing a back wall exposes the ruined structure behind it; only big blasts clear that too
function ruinBack(i, power) {
  if (back[i] === D_RUIN) { if (power >= 3) back[i] = 0; }
  else if (back[i] >= D_GRASS1 && back[i] <= D_GRASS2) back[i] = 0;
  else { back[i] = D_RUIN; dshade[i] = ((i * 2654435761) >>> 28) - 10 + (((i * 40503) >>> 7) % 3 === 0 ? -12 : 0); }
}
const D_WOOD_D = 5, D_WOOD_L = 6, D_RED = 7, D_BLUE = 8, D_GREEN = 9, D_METAL = 10, D_SCREEN = 11, D_GLOW = 12,
      D_PLANT = 13, D_POT = 14, D_PAPER = 15, D_LAMP = 16, D_BOOK1 = 17, D_BOOK2 = 18, D_BOOK3 = 19,
      D_APPL = 20, D_WATER = 21, D_BASE = 22, D_FRAME = 23, D_ART = 24;

// ------------------------------------------------------------------ grid
const N = GW * GH;
const grid = new Uint8Array(N);
const shade = new Int8Array(N);
const dmg = new Uint8Array(N);     // accumulated cracking / weakening per cell
const loose = new Uint8Array(N);   // settled rubble: solid to stand on, but fighters can wade through it
const back = new Uint8Array(N);    // interior back wall layer
const prop = new Uint8Array(N);    // furniture layer
const dshade = new Int8Array(N);
const stain = new Uint8Array(N);   // blood soaked into terrain / walls
const visited = new Uint8Array(N);
const queue = new Int32Array(N);
const tCanvas = document.createElement('canvas');
tCanvas.width = GW; tCanvas.height = GH;
const tctx = tCanvas.getContext('2d');
const tImg = tctx.createImageData(GW, GH);
const tData = tImg.data;
const dCanvas = document.createElement('canvas');
dCanvas.width = GW; dCanvas.height = GH;
const dctx = dCanvas.getContext('2d');
const dImg = dctx.createImageData(GW, GH);
const dData = dImg.data;
let terrainDirty = true, decoDirty = true, structDirty = false, lastStruct = 0;
let surf = new Int16Array(GW);
let bedrockList = [];
let spawnCols = [200, 440];
let underPath = null;
let structs = [];

let tDY0 = 1e9, tDY1 = -1, dDY0 = 1e9, dDY1 = -1, wDY0 = 1e9, wDY1 = -1;
const BS = 16, BW = Math.ceil(GW / BS), BH = Math.ceil(GH / BS);
const blkS = new Uint8Array(BW * BH), blkW = new Uint8Array(BW * BH), blkD = new Uint8Array(BW * BH).fill(1);
function blkCalc(b) {
  const bx = (b % BW) * BS, by = ((b / BW) | 0) * BS, x1 = Math.min(GW, bx + BS), y1 = Math.min(GH, by + BS);
  let so = 0, wa = 0;
  for (let y = by; y < y1 && !(so && wa); y++) { const r = y * GW; for (let x = bx; x < x1; x++) { if (grid[r + x]) so = 1; if (water[r + x]) wa = 1; } }
  blkS[b] = so; blkW[b] = wa; blkD[b] = 0;
}
// is there anything solid (or, with wet = true, any water) inside this pixel box?
function areaHas(x0, y0, x1, y1, wet) {
  if (!wet && y1 >= WORLD_H) return true; // the bottom of the world is a wall
  if (y1 < 0) return false;
  const bx0 = Math.floor(x0 / CELL / BS), bx1 = Math.floor(x1 / CELL / BS);
  const by0 = Math.max(0, Math.floor(y0 / CELL / BS)), by1 = Math.min(BH - 1, Math.floor(y1 / CELL / BS));
  for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) {
    const b = by * BW + ((bx >= 0 && bx < BW) ? bx : (bx % BW + BW) % BW); if (blkD[b]) blkCalc(b);
    if (wet ? blkW[b] : blkS[b]) return true;
  }
  return false;
}
let chX0 = 1e9, chX1 = -1;
function paint(i) {
  const m = grid[i], o = i * 4, ry = (i / GW) | 0, cx = i - ry * GW;
  blkD[((ry / BS) | 0) * BW + ((cx / BS) | 0)] = 1;
  if (cx < chX0) chX0 = cx; if (cx > chX1) chX1 = cx;
  if (ry < tDY0) tDY0 = ry; if (ry > tDY1) tDY1 = ry;
  if (!m) { tData[o + 3] = 0; return; }
  const M = MATS[m], s = shade[i] - (dmg[i] >> 3); // stressed material darkens before it gives way
  tData[o] = M.c[0] + s; tData[o + 1] = M.c[1] + s; tData[o + 2] = M.c[2] + s;
  tData[o + 3] = M.a || 255;
  if (stain[i]) { const k = stain[i] / 255; tData[o] = tData[o] * (1 - k) + 105 * k; tData[o + 1] = tData[o + 1] * (1 - k) + 6 * k; tData[o + 2] = tData[o + 2] * (1 - k) + 10 * k; }
}
const propShade = i => ((i * 7919) % 11) - 5;
function paintDeco(i) {
  const o = i * 4, p = prop[i], ry = (i / GW) | 0;
  if (ry < dDY0) dDY0 = ry; if (ry > dDY1) dDY1 = ry;
  if (p) { const c = DECO[p], s = propShade(i); dData[o] = c[0] + s; dData[o + 1] = c[1] + s; dData[o + 2] = c[2] + s; dData[o + 3] = 255; return; }
  const b = back[i];
  if (b) { const c = DECO[b], s = dshade[i]; dData[o] = c[0] + s; dData[o + 1] = c[1] + s; dData[o + 2] = c[2] + s; dData[o + 3] = 255;
    if (stain[i]) { const k = stain[i] / 255; dData[o] = dData[o] * (1 - k) + 105 * k; dData[o + 1] = dData[o + 1] * (1 - k) + 6 * k; dData[o + 2] = dData[o + 2] * (1 - k) + 10 * k; }
    return; }
  dData[o + 3] = 0;
}
function setCell(x, y, m, s) {
  if (y < 0 || y >= GH) return;
  x = WX(x);
  const i = y * GW + x;
  if (water[i]) displaceWater(i);
  grid[i] = m; shade[i] = s; dmg[i] = 0; loose[i] = 0; paint(i); terrainDirty = true;
}
function solidPt(x, y) {
  if (y >= WORLD_H) return true;
  if (y < 0) return false;
  return grid[((y / CELL) | 0) * GW + WX(Math.floor(x / CELL))] !== 0;
}
function rectCount(x0, y0, x1, y1, m) {
  const gx0 = Math.floor(x0 / CELL), gx1 = Math.floor((x1 - 0.01) / CELL);
  const gy0 = Math.max(0, Math.floor(y0 / CELL)), gy1 = Math.min(GH - 1, Math.floor((y1 - 0.01) / CELL));
  let n = 0;
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) if (grid[y * GW + WX(x)] === m) n++;
  return n;
}
function rectHas(x0, y0, x1, y1, m) {
  const gx0 = Math.floor(x0 / CELL), gx1 = Math.floor((x1 - 0.01) / CELL);
  const gy0 = Math.max(0, Math.floor(y0 / CELL)), gy1 = Math.min(GH - 1, Math.floor((y1 - 0.01) / CELL));
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) if (grid[y * GW + WX(x)] === m) return true;
  return false;
}
function rectSolid(x0, y0, x1, y1) {
  const gx0 = Math.floor(x0 / CELL), gx1 = Math.floor((x1 - 0.01) / CELL);
  let gy0 = Math.floor(y0 / CELL); const gy1 = Math.floor((y1 - 0.01) / CELL);
  if (gy1 >= GH) return true;
  if (gy1 < 0) return false;
  if (gy0 < 0) gy0 = 0;
  for (let y = gy0; y <= gy1; y++) {
    const r = y * GW;
    for (let x = gx0; x <= gx1; x++) if (grid[r + WX(x)]) return true;
  }
  return false;
}

// --------------------------------------------------------- level generation
function shadeFor(m, x, y) {
  let s = (Math.random() - 0.5) * MATS[m].v;
  switch (m) {
    case BRICK: { const row = Math.floor(y / 3); if (y % 3 === 0 || (x + (row % 2) * 3) % 6 === 0) s -= 40; break; }
    case CONCRETE: if (y % 10 === 0) s -= 18; if (x % 14 === 0) s -= 10; break;
    case STONE: { // sedimentary bands that undulate gently, darker the deeper you go, the odd fissure
      const d = Math.max(0, y - surf[x]);
      const band = Math.floor((y + Math.sin(x * 0.03) * 4 + Math.sin(x * 0.009 + 1) * 8) / 4);
      s += STRATA[((band % 9) + 9) % 9] - Math.min(45, d * 0.4) + Math.sin(x * 0.4 + y * 0.2) * 3;
      if (Math.random() < 0.015) s -= 22;
      break;
    }
    case DIRT: { // topsoil darkens with depth, with a few light pebbles
      const d = Math.max(0, y - surf[x]);
      s += -d * 1.6 + (Math.random() < 0.05 ? 22 : 0) + Math.sin(x * 0.7) * 2;
      break;
    }
    case WOOD: if (x % 3 === 0) s -= 22; break;
    case METAL: { // riveted steel plates with dark seams and a brushed sheen
      const px = ((x % 10) + 10) % 10, py = ((y % 8) + 8) % 8;
      if (px === 0 || py === 0) s -= 34;
      else if ((px === 1 || px === 9) && (py === 1 || py === 7)) s += 38;
      else s += (4 - py) * 3 + Math.sin(y * 1.9 + x * 0.15) * 4;
      break;
    }
    case GLASS: if ((x - y) % 7 === 0) s += 30; break;
    case GRASS: s += (y - surf[x] <= 0 ? 14 : -10); break;
  }
  return clamp(Math.round(s), -120, 120);
}
const STRATA = [0, -10, 6, -4, 12, -14, 3, -8, 8];
function setRaw(x, y, m) {
  if (x < 0 || y < 0 || x >= GW || y >= GH) return;
  const i = y * GW + x;
  if (grid[i] === BEDROCK) return;
  grid[i] = m; shade[i] = shadeFor(m, x, y);
}
function setBack(x, y, c, s) {
  if (x < 0 || y < 0 || x >= GW || y >= GH) return;
  const i = y * GW + x; back[i] = c; dshade[i] = s;
}
function P(x, y, c) { // place a furniture pixel
  if (x < 0 || y < 0 || x >= GW || y >= GH) return;
  prop[y * GW + x] = c;
}
function PR(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) P(x + i, y + j, c); }
function minSurf(x0, w) { let g = GH; for (let x = x0; x < x0 + w; x++) g = Math.min(g, surf[clamp(x, 0, GW - 1)]); return g; }
function maxSurf(x0, w) { let g = 0; for (let x = x0; x < x0 + w; x++) g = Math.max(g, surf[clamp(x, 0, GW - 1)]); return g; }
function foundation(x0, w, g) {
  for (let x = x0; x < x0 + w; x++) for (let y = g; y < surf[x] + 2; y++) setRaw(x, y, CONCRETE);
}

// ---- furniture (x = left, yb = floor row the item stands on, i.e. lowest air row)
const FURN = {
  desk(x, yb) {
    PR(x, yb - 7, 14, 2, D_WOOD_L); PR(x, yb - 5, 1, 6, D_WOOD_D); PR(x + 13, yb - 5, 1, 6, D_WOOD_D); PR(x + 9, yb - 5, 4, 4, D_WOOD_D);
    PR(x + 3, yb - 13, 6, 5, D_SCREEN); PR(x + 4, yb - 12, 4, 3, D_GLOW); P(x + 6, yb - 8, D_METAL);
    PR(x + 10, yb - 8, 3, 1, D_PAPER);
    return 14;
  },
  chair(x, yb) { PR(x, yb - 10, 1, 7, D_METAL); PR(x, yb - 4, 5, 1, D_BLUE); PR(x + 2, yb - 3, 1, 3, D_METAL); PR(x, yb, 5, 1, D_METAL); return 5; },
  couch(x, yb) {
    const c = [D_RED, D_BLUE, D_GREEN][(Math.random() * 3) | 0];
    PR(x, yb - 9, 16, 4, c); PR(x, yb - 5, 16, 4, c); PR(x, yb - 7, 2, 3, c); PR(x + 14, yb - 7, 2, 3, c);
    PR(x + 1, yb - 1, 1, 2, D_WOOD_D); PR(x + 14, yb - 1, 1, 2, D_WOOD_D); return 16;
  },
  shelf(x, yb) {
    PR(x, yb - 20, 1, 21, D_WOOD_D); PR(x + 8, yb - 20, 1, 21, D_WOOD_D);
    for (let s = 0; s < 4; s++) {
      const sy = yb - s * 5;
      PR(x, sy, 9, 1, D_WOOD_D);
      for (let b = 1; b < 8; b++) if (Math.random() < 0.8) PR(x + b, sy - (2 + ((Math.random() * 2) | 0)), 1, 3, [D_BOOK1, D_BOOK2, D_BOOK3][(Math.random() * 3) | 0]);
    }
    PR(x, yb - 20, 9, 1, D_WOOD_D); return 9;
  },
  cabinet(x, yb) { PR(x, yb - 11, 6, 12, D_METAL); for (let k = 0; k < 3; k++) PR(x + 1, yb - 9 + k * 4, 4, 1, D_SCREEN); return 6; },
  plant(x, yb) {
    PR(x + 1, yb - 3, 4, 4, D_POT);
    for (let j = 0; j < 9; j++) for (let i = -1; i < 7; i++) if (Math.hypot(i - 2.5, j - 4) < 4 - Math.random()) P(x + i, yb - 4 - j, D_PLANT);
    return 6;
  },
  fridge(x, yb) { PR(x, yb - 18, 8, 19, D_APPL); PR(x, yb - 11, 8, 1, D_METAL); PR(x + 6, yb - 16, 1, 4, D_METAL); PR(x + 6, yb - 8, 1, 5, D_METAL); return 8; },
  tv(x, yb) { PR(x, yb - 4, 14, 5, D_WOOD_D); PR(x + 1, yb - 12, 12, 7, D_SCREEN); PR(x + 2, yb - 11, 10, 5, D_GLOW); return 14; },
  lamp(x, yb) { PR(x, yb, 3, 1, D_METAL); PR(x + 1, yb - 13, 1, 13, D_METAL); PR(x - 1, yb - 17, 5, 4, D_LAMP); return 4; },
  cooler(x, yb) { PR(x, yb - 7, 4, 8, D_APPL); PR(x, yb - 12, 4, 5, D_WATER); return 4; },
  table(x, yb) { PR(x, yb - 7, 14, 2, D_WOOD_L); PR(x + 1, yb - 5, 1, 6, D_WOOD_D); PR(x + 12, yb - 5, 1, 6, D_WOOD_D); if (Math.random() < 0.6) PR(x + 4, yb - 8, 3, 1, D_PAPER); return 14; },
  bed(x, yb) { PR(x, yb - 4, 20, 2, D_PAPER); PR(x, yb - 2, 20, 3, D_WOOD_D); PR(x, yb - 9, 2, 10, D_WOOD_D); PR(x + 2, yb - 6, 4, 2, D_APPL); PR(x + 8, yb - 5, 12, 1, D_RED); return 20; }
};
const OFFICE = ['desk', 'chair', 'desk', 'chair', 'cabinet', 'plant', 'cooler', 'shelf', 'table'];
const HOME = ['couch', 'tv', 'shelf', 'plant', 'lamp', 'fridge', 'bed', 'table', 'chair'];

function furnishRoom(x0, x1, yb, ch, style, paper) {
  // back wall with wallpaper stripes + baseboard
  for (let y = yb - ch + 1; y <= yb; y++) for (let x = x0; x < x1; x++) {
    const s = (x % 7 === 0 ? -6 : 0) + ((Math.random() * 6) | 0) - 3 - Math.max(0, (yb - y) - ch + 6);
    setBack(x, y, y >= yb - 1 ? D_BASE : paper, s);
  }
  // ceiling lights + pictures
  for (let x = x0 + 6; x < x1 - 6; x += 18 + ((Math.random() * 6) | 0)) { PR(x, yb - ch + 1, 1, 1, D_METAL); PR(x - 2, yb - ch + 2, 5, 1, D_LAMP); }
  if (Math.random() < 0.7) { const px = Math.floor(rand(x0 + 4, x1 - 10)); PR(px, yb - 15, 7, 5, D_FRAME); PR(px + 1, yb - 14, 5, 3, D_ART); }
  // furniture
  const list = style === 'office' ? OFFICE : HOME;
  let x = x0 + 2 + ((Math.random() * 4) | 0);
  while (x < x1 - 4) {
    const name = list[(Math.random() * list.length) | 0];
    const need = { desk: 14, chair: 5, couch: 16, shelf: 9, cabinet: 6, plant: 6, fridge: 8, tv: 14, lamp: 4, cooler: 4, table: 14, bed: 20 }[name];
    if (x + need > x1 - 2) { x += 3; continue; }
    x += FURN[name](x, yb) + 2 + ((Math.random() * 6) | 0);
  }
}

function building(x0, w, floors, mat) {
  const g = minSurf(x0, w);
  foundation(x0, w, g);
  const h = floors * FH + 3, top = g - h, wt = 3, SW = 36; // SW = stair run (9 steps x 4 cells)
  const doorL = Math.random() < 0.5, stairFlip = Math.random() < 0.5;
  const style = Math.random() < 0.5 ? 'office' : 'home';
  const paper = 1 + ((Math.random() * 4) | 0);
  const stairs = []; // per floor: { s0, right }
  for (let k = 0; k < floors - 1; k++) {
    const right = (k % 2 === 0) !== stairFlip;
    stairs.push({ right, s0: right ? w - wt - SW - 2 : wt + 2 });
  }
  for (let y = top; y < g; y++) {
    const ly = g - 1 - y, fl = ly % FH, k = Math.floor(ly / FH);
    for (let x = x0; x < x0 + w; x++) {
      const lx = x - x0, wall = lx < wt || lx >= w - wt;
      let m = 0;
      if (y < top + 3) m = CONCRETE;                                       // roof
      else if (fl >= FH - 3 && k < floors) {                                // floor slab above storey k
        m = CONCRETE;
        const st = stairs[k];
        if (st && !wall) {                                                  // stairwell opening
          const j = st.right ? lx - st.s0 : st.s0 + SW - 1 - lx;
          if (j >= 7 && j < SW + 3) m = 0;
        }
      }
      else if (wall) {
        const inner = lx === wt - 1 || lx === w - wt;
        const door = k === 0 && fl < 19 && (doorL ? lx < wt : lx >= w - wt);
        if (door) m = GLASS;
        else if (inner) m = METAL;                                          // steel frame column
        else m = (fl >= 8 && fl <= 19) ? GLASS : mat;                       // windows at a realistic height
      }
      if (m) setRaw(x, y, m);
    }
  }
  // stairs: solid concrete steps you can just walk up
  for (let k = 0; k < stairs.length; k++) {
    const st = stairs[k], yb = g - 1 - k * FH;
    for (let j = 0; j < SW; j++) {
      const stepH = Math.round((Math.floor(j / 4) + 1) * FH / 9);
      const x = x0 + (st.right ? st.s0 + j : st.s0 + SW - 1 - j);
      for (let d = 0; d < stepH; d++) setRaw(x, yb - d, CONCRETE);
    }
  }
  // interiors
  for (let k = 0; k < floors; k++) {
    const yb = g - 1 - k * FH, ch = k === floors - 1 ? FH : FH - 3;
    const st = stairs[k];
    const ix0 = x0 + wt, ix1 = x0 + w - wt;
    if (!st) furnishRoom(ix0, ix1, yb, ch, style, paper);
    else if (st.right) { furnishRoom(ix0, x0 + st.s0 - 1, yb, ch, style, paper); backOnly(x0 + st.s0 - 1, ix1, yb, ch, paper); }
    else { furnishRoom(x0 + st.s0 + SW + 1, ix1, yb, ch, style, paper); backOnly(ix0, x0 + st.s0 + SW + 1, yb, ch, paper); }
  }
  if (Math.random() < 0.5) { // antenna
    const ax = x0 + Math.floor(rand(5, w - 5));
    for (let y = top - Math.floor(rand(10, 26)); y < top; y++) setRaw(ax, y, METAL);
  } else if (Math.random() < 0.7) { // water tank
    const tx = x0 + Math.floor(rand(4, w - 16));
    for (let y = top - 6; y < top; y++) { setRaw(tx + 1, y, METAL); setRaw(tx + 10, y, METAL); }
    for (let y = top - 15; y < top - 6; y++) for (let x = tx; x < tx + 12; x++) { if (x === tx || x === tx + 11 || y === top - 7) setRaw(x, y, WOOD); else if (y > top - 14) pendingWater.push([x, y]); }
  }
  structs.push({ x0, x1: x0 + w, top: top - 28, base: g });
}
function backOnly(x0, x1, yb, ch, paper) {
  for (let y = yb - ch + 1; y <= yb; y++) for (let x = x0; x < x1; x++) setBack(x, y, paper, ((Math.random() * 6) | 0) - 3 - (x % 7 === 0 ? 6 : 0));
}
function rockFormation(x0, w, h) {
  const cx = x0 + w / 2, base = surf[Math.floor(cx)];
  const blobs = [];
  for (let k = 0; k < 7; k++) blobs.push([cx + rand(-w / 3, w / 3), base - rand(0, h * 0.75), rand(w * 0.18, w * 0.42)]);
  for (let x = x0; x < x0 + w; x++) for (let y = base - h - 10; y < surf[x] + 3; y++) {
    for (const b of blobs) { if ((x - b[0]) ** 2 + (y - b[1]) ** 2 < b[2] * b[2]) { setRaw(x, y, STONE); break; } }
  }
  if (w > 30 && Math.random() < 0.6) { // arch
    const r = rand(6, 9);
    for (let x = Math.floor(cx - r); x <= cx + r; x++) for (let y = Math.floor(base - 2.2 * r); y < base; y++)
      if ((x - cx) ** 2 / (r * r) + ((y - base) ** 2) / (4.8 * r * r) < 1) { const i = y * GW + x; if (grid[i] !== BEDROCK) grid[i] = 0; }
  }
  structs.push({ x0, x1: x0 + w, top: Math.max(0, Math.floor(base - h * 1.5 - 12)), base: maxSurf(x0, w) });
}
function shed(x0, w) {
  const g = minSurf(x0, w);
  foundation(x0, w, g);
  const h = Math.floor(rand(23, 28));
  const doorL = Math.random() < 0.5;
  for (let y = g - h; y < g; y++) {
    const ly = g - 1 - y;
    for (let x = x0; x < x0 + w; x++) {
      const lx = x - x0;
      if (y < g - h + 2) setRaw(x, y, WOOD);
      else if (lx < 2 || lx >= w - 2) {
        const door = ly < 18 && (doorL ? lx < 2 : lx >= w - 2);
        setRaw(x, y, door ? GLASS : (ly >= 8 && ly <= 16 ? GLASS : WOOD));
      }
    }
  }
  for (let r = 0; r <= w / 2; r++) {
    const y = g - h - 1 - r;
    for (let x = x0 - 2 + r; x <= x0 + w + 1 - r; x++) setRaw(x, y, WOOD);
  }
  furnishRoom(x0 + 2, x0 + w - 2, g - 1, h - 2, 'home', 1);
  structs.push({ x0: x0 - 2, x1: x0 + w + 2, top: g - h - 3 - Math.ceil(w / 2), base: g });
}
function tower(x0, w, h) {
  const g = minSurf(x0, w);
  foundation(x0, w, g);
  const top = g - h, sec = 12;
  for (let y = top; y < g; y++) { setRaw(x0, y, METAL); setRaw(x0 + 1, y, METAL); setRaw(x0 + w - 2, y, METAL); setRaw(x0 + w - 1, y, METAL); }
  for (let y0 = g - sec; y0 > top; y0 -= sec) {
    for (let x = x0; x < x0 + w; x++) setRaw(x, y0, METAL);
    for (let t = 0; t < w; t++) {
      const yy = y0 + Math.round(t * (sec - 1) / (w - 1));
      const yy2 = y0 + sec - 1 - Math.round(t * (sec - 1) / (w - 1));
      setRaw(x0 + t, yy, METAL); setRaw(x0 + t, yy2, METAL);
    }
  }
  for (let y = top - 3; y < top; y++) for (let x = x0 - 3; x < x0 + w + 3; x++) setRaw(x, y, METAL);
  setRaw(x0 + (w >> 1), top - 4, GLASS); setRaw(x0 + (w >> 1), top - 5, GLASS);
  structs.push({ x0: x0 - 3, x1: x0 + w + 3, top: top - 6, base: g });
}
// a sleek glass-and-steel skyscraper that steps back as it rises
function glassTower(x0, w) {
  const g = minSurf(x0, w);
  foundation(x0, w, g);
  let tx0 = x0, tw = w, y = g;
  const tiers = 2 + ((Math.random() * 2) | 0);
  for (let t = 0; t < tiers; t++) {
    const floors = Math.min(5 + ((Math.random() * 7) | 0), Math.floor((y - 60) / FH));
    if (floors < 2) break;
    const yTop = y - floors * FH;
    for (let yy = yTop; yy < y; yy++) {
      const ly = y - 1 - yy, fl = ly % FH, k = Math.floor(ly / FH);
      for (let x = tx0; x < tx0 + tw; x++) {
        const lx = x - tx0, edge = lx < 2 || lx >= tw - 2;
        let m = 0;
        if (fl >= FH - 3) {
          m = CONCRETE;
          const hx = Math.floor(tw / 2) + (k % 2 ? -12 : 3); // a gap to jump up through
          if ((k < floors - 1 || t === tiers - 1 && false) && lx >= hx && lx < hx + 9 && !edge) m = 0;
        }
        else if (edge) m = lx === 0 || lx === tw - 1 ? METAL : GLASS; // curtain wall
        if (m) setRaw(x, yy, m);
      }
    }
    for (let k = 0; k < floors; k++) furnishRoom(tx0 + 2, tx0 + tw - 2, y - 1 - k * FH, FH - 3, 'office', 3);
    y = yTop;
    const shrink = Math.floor(tw * rand(0.12, 0.22));
    if (tw - shrink * 2 < 50) break;
    tx0 += shrink; tw -= shrink * 2;
  }
  const sx = tx0 + (tw >> 1); // spire
  for (let yy = Math.max(2, y - Math.floor(rand(40, 90))); yy < y; yy++) { setRaw(sx, yy, METAL); if (yy > y - 14) { setRaw(sx - 1, yy, METAL); setRaw(sx + 1, yy, METAL); } }
  structs.push({ x0, x1: x0 + w, top: y - 44, base: g });
}
// a brick factory hall with a sawtooth roof and a tall smokestack
function factory(x0, w) {
  const g = minSurf(x0, w);
  foundation(x0, w, g);
  const h = 30 + ((Math.random() * 8) | 0), top = g - h;
  for (let y = top; y < g; y++) for (let x = x0; x < x0 + w; x++) {
    const lx = x - x0, ly = g - 1 - y, wall = lx < 3 || lx >= w - 3;
    let m = 0;
    if (y < top + 2) m = METAL;
    else if (wall) m = ly >= 10 && ly <= 22 && (lx === 1 || lx === w - 2) ? GLASS : BRICK;
    if (m) setRaw(x, y, m);
  }
  for (let sx = x0; sx + 12 <= x0 + w; sx += 12) for (let j = 0; j < 12; j++) { // sawtooth skylights
    const hh = Math.round(j * 0.75);
    for (let d = 1; d <= hh; d++) setRaw(sx + j, top - d, j === 11 ? GLASS : METAL);
  }
  backOnly(x0 + 3, x0 + w - 3, g - 1, h - 2, 4);
  for (let x = x0 + 8; x < x0 + w - 14; x += 18 + ((Math.random() * 10) | 0)) { // machinery: big steel tanks and crates
    if (Math.random() < 0.5) { for (let y = g - 12; y < g; y++) for (let xx = x; xx < x + 8; xx++) setRaw(xx, y, METAL); }
    else for (let y = g - 7; y < g; y++) for (let xx = x; xx < x + 7; xx++) setRaw(xx, y, WOOD);
  }
  const cx = Math.random() < 0.5 ? x0 + 4 : x0 + w - 12, ch = Math.floor(rand(50, 95)); // the smokestack
  for (let y = top - ch; y < top; y++) for (let x = cx; x < cx + 8; x++) { const lx = x - cx; if (lx < 2 || lx > 5 || y < top - ch + 2) setRaw(x, y, BRICK); }
  structs.push({ x0, x1: x0 + w, top: top - ch - 6, base: g });
}
// a wooden water tower on steel legs, full to the brim
function waterTower(x0) {
  const w = 18, g = minSurf(x0, w), legH = Math.floor(rand(30, 55)), tankH = 16, top = g - legH - tankH;
  foundation(x0, w, g);
  for (let y = g - legH; y < g; y++) {
    for (const lx of [1, 2, w - 3, w - 2]) setRaw(x0 + lx, y, METAL);
    const t = ((g - y) % 14) / 13; const bx = Math.round(2 + t * (w - 5)); setRaw(x0 + bx, y, METAL); setRaw(x0 + w - 1 - bx, y, METAL); // cross bracing
  }
  for (let y = top; y < g - legH; y++) for (let x = x0; x < x0 + w; x++) {
    const lx = x - x0, wall = lx === 0 || lx === w - 1 || y === g - legH - 1;
    if (wall) setRaw(x, y, WOOD); else if (y > top + 2) pendingWater.push([x, y]);
  }
  for (let r = 0; r < w / 2; r++) for (let x = x0 + r; x < x0 + w - r; x++) setRaw(x, top - 1 - r, METAL); // cone roof
  structs.push({ x0, x1: x0 + w, top: top - w / 2 - 4, base: g });
}
// a tree: wooden trunk, leafy canopy
function tree(x0) {
  const g = surf[x0], th = Math.floor(rand(16, 30)), cr = rand(6, 11);
  for (let y = g - th; y < g; y++) { setRaw(x0, y, WOOD); setRaw(x0 + 1, y, WOOD); }
  for (let k = 0; k < 3; k++) {
    const bx = x0 + rand(-cr * 0.5, cr * 0.5), by = g - th - rand(0, cr * 0.6), br = cr * rand(0.6, 1);
    for (let y = Math.floor(by - br); y <= by + br; y++) for (let x = Math.floor(bx - br); x <= bx + br; x++)
      if ((x - bx) ** 2 + (y - by) ** 2 < br * br && Math.random() < 0.92 && !grid[y * GW + x]) { setRaw(x, y, GRASS); shade[y * GW + x] = (rand(-14, 10) | 0); }
  }
}
// an old building that has already half fallen down
function ruin(x0, w) {
  building(x0, w, 2 + ((Math.random() * 3) | 0), BRICK);
  const s = structs[structs.length - 1], fromL = Math.random() < 0.5, g = s.base;
  const top = s.top + 28;
  for (let x = x0; x < x0 + w; x++) {
    const t = fromL ? (x0 + w - x) / w : (x - x0) / w; // jagged diagonal break
    const cut = top + Math.floor((g - top) * 0.75 * t * t + rand(0, 3));
    for (let y = top - 30; y < cut; y++) if (y >= 0) { const i = y * GW + x; if (grid[i] !== BEDROCK) grid[i] = 0; back[i] = 0; prop[i] = 0; }
  }
  for (let k = 0; k < 6; k++) { // rubble piles
    const rx = x0 + Math.floor(rand(-6, w + 6)), rr = rand(2, 5);
    for (let y = Math.floor(g - rr); y < g; y++) for (let x = Math.floor(rx - rr * 1.6); x < rx + rr * 1.6; x++) if (x > 3 && x < GW - 4 && !grid[y * GW + x] && Math.random() < 0.8) setRaw(x, y, Math.random() < 0.6 ? BRICK : CONCRETE);
  }
}
// a street lamp
function streetLamp(x) {
  const g = surf[x], h = 18;
  for (let y = g - h; y < g; y++) setRaw(x, y, METAL);
  const d = Math.random() < 0.5 ? 1 : -1;
  for (let k = 1; k <= 3; k++) setRaw(x + d * k, g - h, METAL);
  P(x + d * 3, g - h + 1, D_LAMP); P(x + d * 3 - d, g - h + 1, D_LAMP);
}
function fillSide(a, b) {
  // the city: skyscrapers, glass towers and office blocks shoulder to shoulder along asphalt streets
  for (let x = a; x < b; x++) { const g = surf[x]; for (let y = g; y < g + 2; y++) { setRaw(x, y, CONCRETE); shade[y * GW + x] = -48 + ((Math.random() * 6) | 0); } }
  let x = a + Math.floor(rand(0, 8));
  while (x < b - 20) {
    const r = Math.random(), room = b - x; let w = 0;
    if (r < 0.34 && room > 130) { w = Math.floor(rand(120, Math.min(190, room))); glassTower(x, w); }                                                         // glass skyscraper
    else if (r < 0.64 && room > 130) { w = Math.floor(rand(125, Math.min(200, room))); building(x, w, 12 + ((Math.random() * 14) | 0), Math.random() < 0.2 ? METAL : Math.random() < 0.5 ? BRICK : CONCRETE); } // high-rise
    else if (r < 0.88 && room > 85) { w = Math.floor(rand(85, Math.min(140, room))); building(x, w, 4 + ((Math.random() * 6) | 0), Math.random() < 0.15 ? METAL : Math.random() < 0.6 ? BRICK : CONCRETE); } // mid-rise
    else if (r < 0.93 && room > 30) { w = Math.floor(rand(18, 26)); tower(x, w, Math.floor(rand(220, 420))); }                                               // radio mast
    else if (room > 24) { // a little plaza: street trees and lamps
      w = Math.floor(rand(40, 80)); if (w > room) w = room;
      for (let k = x + 3; k < x + w - 3; k += Math.floor(rand(9, 14))) Math.random() < 0.6 ? tree(k) : streetLamp(k);
    }
    if (!w) break;
    x += w + (Math.random() < 0.25 ? Math.floor(rand(50, 85)) : Math.floor(rand(8, 22))); // alleys, and now and then a proper street
    if (x < b - 10 && Math.random() < 0.45) streetLamp(x - 3);
  }
}
let pendingWater = [], lakeInfo = null, mountainInfo = null;
// pines on the slopes and a fire lookout on the summit
function pine(x0) {
  const g = surf[x0], th = Math.floor(rand(30, 55)), w = rand(9, 14);
  for (let y = g - th; y < g; y++) { setRaw(x0, y, WOOD); setRaw(x0 + 1, y, WOOD); }
  for (let y = g - th - 10; y < g - 8; y++) { // tiered conifer canopy
    const t = (y - (g - th - 10)) / (th + 2), half = w * (0.15 + 0.85 * t) * (0.75 + 0.25 * Math.abs(Math.sin(t * 9)));
    for (let x = Math.floor(x0 + 1 - half); x <= x0 + half; x++) if (!grid[y * GW + x] && Math.random() < 0.94) { setRaw(x, y, GRASS); shade[y * GW + x] = (rand(-38, -16) | 0); }
  }
}
function fireLookout(cx) {
  const g = Math.min(surf[cx - 20], surf[cx + 20], surf[cx]), legH = Math.floor(rand(85, 110)), CW = 46, CH = 26;
  const x0 = cx - (CW >> 1), floor = g - legH, top = floor - CH;
  foundation(x0 - 4, CW + 8, g);
  for (let y = floor; y < g; y++) { // splayed timber legs with cross bracing
    const t = (y - floor) / legH, sp = Math.round(t * 10);
    for (const lx of [2 - sp, 3 - sp, CW - 4 + sp, CW - 3 + sp]) setRaw(x0 + lx, y, WOOD);
    if ((g - y) % 22 < 2) for (let x = x0 + 2 - sp; x <= x0 + CW - 3 + sp; x++) setRaw(x, y, WOOD);
    const k = ((g - y) % 22) / 21, bx = Math.round(2 - sp + k * (CW - 5 + 2 * sp)); setRaw(x0 + bx, y, METAL); setRaw(x0 + CW - 1 - bx, y, METAL);
  }
  for (let y = top; y < floor + 2; y++) for (let x = x0 - 3; x < x0 + CW + 3; x++) { // the cab: wooden walls, a band of windows, a deck
    const lx = x - x0, ly = y - top;
    let m = 0;
    if (y >= floor) m = WOOD;
    else if (lx < 2 || lx >= CW - 2) m = ly > 6 && ly < 18 ? GLASS : WOOD;
    if (m && (lx >= 0 && lx < CW || y >= floor)) setRaw(x, y, m);
  }
  for (let x = x0 - 3; x < x0 + CW + 3; x++) setRaw(x, floor - 7, WOOD), (x === x0 - 3 || x === x0 + CW + 2) && [1, 2, 3, 4, 5, 6].forEach(d => setRaw(x, floor - d, WOOD)); // railing
  for (let r = 0; r < CW / 2 + 4; r++) for (let x = x0 - 4 + r; x < x0 + CW + 4 - r; x++) setRaw(x, top - 1 - Math.floor(r * 0.55), METAL); // pyramid roof
  backOnly(x0 + 2, x0 + CW - 2, floor - 1, CH - 1, 1);
  FURN.table(x0 + 8, floor - 1); FURN.chair(x0 + 24, floor - 1); FURN.lamp(x0 + 34, floor - 1);
  PR(x0 + 14, floor - 16, 12, 6, D_ART); // a map on the wall
  structs.push({ x0: x0 - 16, x1: x0 + CW + 16, top: top - 32, base: g });
}
function dressMountain(m) {
  if (!m) return;
  for (let x = m.x0 + 20; x < m.x1 - 20; x += Math.floor(rand(10, 24))) {
    if (Math.abs(x - m.peak) < 45) continue;
    const slope = Math.abs(surf[x + 3] - surf[x - 3]);
    if (slope < 14 && Math.random() < 0.8) pine(x);
  }
  fireLookout(m.peak);
}
function carveCave(cx, cy, rx, ry, pool) {
  caveList.push({ cx, cy, rx, ry });
  for (let y = Math.floor(cy - ry - 2); y <= cy + ry + 2; y++) for (let x = Math.floor(cx - rx - 2); x <= cx + rx + 2; x++) {
    if (x < 4 || x >= GW - 4 || y <= GROUND_ROW + 20 || y >= OVER_H - 6) continue;
    const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + Math.sin(x * 0.4 + y * 0.3) * 0.12;
    if (e > 1) continue;
    const i = y * GW + x;
    if (grid[i] === BEDROCK) continue;
    grid[i] = 0;
    if (pool && y > cy + ry * 0.35) pendingWater.push([x, y]); // an underground pool
  }
}
let lakeLife = { weeds: [], fish: [] };
function makeLake(x0, L) {
  let lvl = 0;
  const bed = new Array(L);
  for (const x of [x0, x0 + L - 1]) lvl = Math.max(lvl, surf[x]);
  lvl += 2; // water surface a little below the lower bank
  for (let x = x0; x < x0 + L; x++) {
    const t = (x - x0) / (L - 1), depth = Math.round(4 + 54 * Math.pow(Math.sin(Math.PI * t), 0.6));
    const bottom = Math.max(surf[x], lvl) + depth;
    for (let y = surf[x] - 2; y < bottom; y++) { const i = y * GW + x; if (grid[i] !== BEDROCK) grid[i] = 0; }
    for (let y = bottom; y < bottom + 3; y++) setRaw(x, y, DIRT); // a soft lakebed
    for (let y = lvl; y < bottom; y++) pendingWater.push([x, y]);
    bed[x - x0] = bottom;
  }
  lakeInfo = { x0, x1: x0 + L, level: lvl };
  lakeLife = { weeds: [], fish: [] };
  for (let k = 0; k < Math.floor(L / 26); k++) { // boulders resting on the bed
    const rx = x0 + 14 + Math.floor(Math.random() * (L - 28)), by = bed[rx - x0], r = rand(2, 6);
    if (by - lvl < r * 2 + 4) continue;
    for (let dy = -Math.ceil(r); dy <= 1; dy++) for (let dx = -Math.ceil(r * 1.3); dx <= Math.ceil(r * 1.3); dx++)
      if ((dx / 1.3) ** 2 + dy * dy <= r * r) setRaw(rx + dx, by - 1 + dy + Math.round(r * 0.35), STONE);
  }
  for (let x = x0 + 6; x < x0 + L - 6; x += Math.floor(rand(3, 9))) { // seaweed clumps
    const by = bed[x - x0], room = by - lvl - 3;
    if (room < 6 || grid[(by - 1) * GW + x] || Math.random() < 0.3) continue;
    const n = 1 + ((Math.random() * 3) | 0);
    for (let j = 0; j < n; j++) lakeLife.weeds.push({ x: x * CELL + 0.5 + j * 1.4, y: by * CELL, n: Math.min(room - 2, Math.floor(rand(4, 16))), ph: rand(0, 6.28), col: Math.random() < 0.5 ? '52,120,60' : '74,140,70', bend: 0 });
  }
  for (let k = 0; k < Math.floor(L / 26); k++) { // fish
    const fx = x0 + 10 + Math.random() * (L - 20), by = bed[Math.floor(fx) - x0];
    if (by - lvl < 8) continue;
    const dir = Math.random() < 0.5 ? -1 : 1;
    lakeLife.fish.push({ x: fx * CELL, y: rand(lvl + 3, by - 3) * CELL, vx: dir * 0.6, vy: 0, tx: dir * rand(0.4, 1), ty: 0, turnT: rand(30, 200), scared: 0, dry: 0,
      len: rand(7, 13), col: ['200,205,215', '230,140,60', '120,150,170', '210,190,90'][(Math.random() * 4) | 0] });
  }
}
function genLevel() {
  water.fill(0); wstill.fill(0); waterCount = 0; waterList = []; pendingWater = []; lakeInfo = null; lakeLife = { weeds: [], fish: [] };
  grid.fill(0); shade.fill(0); dmg.fill(0); back.fill(0); prop.fill(0); dshade.fill(0); loose.fill(0); stain.fill(0); caveList = []; fires.clear(); rubbleActive.clear();
  structs = [];
  const base = GROUND_ROW;
  const p1 = rand(0, 6.28), p2 = rand(0, 6.28), amp = rand(4, 10);
  const hills = [];
  for (let k = 0; k < 4; k++) { const hx = rand(60, GW - 60); if (Math.abs(hx - GW / 2) > 200) hills.push([hx, rand(90, 180), rand(5, 14)]); }
  // a big mountain at the far end of the map from the lake
  const lakeLeft = Math.random() < 0.5, MW = Math.floor(rand(520, 600)), MH = rand(440, 540);
  const mx0 = lakeLeft ? GW - MW - 70 : 70, mPeak = mx0 + (lakeLeft ? MW * rand(0.42, 0.55) : MW * rand(0.45, 0.58));
  const r1 = rand(0, 6.28), r2 = rand(0, 6.28);
  mountainInfo = { x0: mx0, x1: mx0 + MW, peak: Math.round(mPeak) };
  for (let x = 0; x < GW; x++) {
    let hgt = 0; for (const [hx, hw, ha] of hills) { const dh = ((x - hx) % GW + GW * 1.5) % GW - GW / 2; hgt += ha * Math.exp(-((dh / hw) ** 2)); }
    if (x >= mx0 && x < mx0 + MW) { // jagged ridgelines falling away from a summit
      const t = (x - mPeak) / (x < mPeak ? mPeak - mx0 : mx0 + MW - mPeak), u = 1 - Math.min(1, Math.abs(t));
      const edge = Math.min(1, Math.min(x - mx0, mx0 + MW - x) / 40); // blend into the ground at the foot
      hgt += MH * Math.pow(u, 1.35) * (1 + Math.sin(x * 0.045 + r1) * 0.06 + Math.sin(x * 0.13 + r2) * 0.025) * (0.4 + 0.6 * edge) + Math.sin(x * 0.31) * 3 * u;
    }
    surf[x] = Math.round(base + Math.sin(x * (6.2832 * 5 / GW) + p1) * amp + Math.sin(x * (6.2832 * 21 / GW) + p2) * 2.5 - hgt); // periodic: the two ends meet
  }
  for (let x = 0; x < GW; x++) {
    const dd = 12 + Math.round(Math.sin(x * (6.2832 * 24 / GW) + p2) * 4 + Math.random() * 1.5);
    for (let y = surf[x]; y < GH; y++) {
      const d = y - surf[x];
      let m = d < 2 ? GRASS : d < dd ? DIRT : STONE;
      if (Math.abs(d - dd) < 2 && d >= 2 && Math.random() < 0.45) m = m === DIRT ? STONE : DIRT; // ragged soil/rock boundary
      setRaw(x, y, m);
    }
  }
  for (let x = 0; x < GW; x++) { const t = GH - 4 - Math.round(Math.random() * 1.5); for (let y = t; y < GH; y++) setRaw(x, y, BEDROCK); }

  const s1 = Math.round(GW / 2 - 92), s2 = Math.round(GW / 2 + 92);
  spawnCols = [s1, s2];
  // caves riddle the deep rock; some hold pools of water
  for (let k = 0; k < 21; k++) carveCave(rand(40, GW - 40), rand(GROUND_ROW + 60, OVER_H - 40), rand(18, 64), rand(9, 26), Math.random() < 0.35);
  const cw = 64 + Math.floor(rand(0, 20));
  building(Math.round(GW / 2 - cw / 2), cw, 2 + Math.floor(rand(0, 2)), Math.random() < 0.5 ? BRICK : CONCRETE);
  // a big lake on one side of the map (with a boat on it, added each round)
  const L = Math.floor(rand(400, 470));
  if (lakeLeft) {
    const lx = Math.floor(rand(90, s1 - 60 - L));
    makeLake(lx, L);
    fillSide(8, lx - 10); fillSide(lx + L + 80, s1 - 12); fillSide(s2 + 12, mx0 + 30);
    buildLakeside(-1);
  } else {
    const lx = Math.floor(rand(s2 + 60, GW - 90 - L));
    makeLake(lx, L);
    fillSide(mx0 + MW - 30, s1 - 12); fillSide(s2 + 12, lx - 80); fillSide(lx + L + 10, GW - 8);
    buildLakeside(1);
  }
  dressMountain(mountainInfo);
  buildUnderground();
  genHell();

  bedrockList = [];
  for (let i = 0; i < N; i++) if (grid[i] === BEDROCK) bedrockList.push(i);
  anchoredPass();
  for (let i = 0; i < N; i++) {
    if (grid[i] && !visited[i]) grid[i] = 0;
    if (grid[i]) prop[i] = 0; // furniture never overlaps solid
  }
  // grass tufts on open ground (no collision; trampled by anything fast)
  for (let x = 3; x < GW - 3; x++) {
    const y = surf[x] - 1;
    if (y < 1 || grid[(y + 1) * GW + x] !== GRASS || grid[y * GW + x] || Math.random() > 0.55) continue;
    const h = 1 + ((Math.random() * 3) | 0);
    for (let k = 0; k < h; k++) prop[(y - k) * GW + x] = k === h - 1 ? D_GRASS2 : D_GRASS1;
  }
  for (let i = 0; i < N; i++) { paint(i); paintDeco(i); paintWater(i); }
  for (const [x, y] of pendingWater) addWater(x, y);
  for (const i of waterList) water[i] = 2;
  waterList = [];
  waterDirty = true;
  for (const s of structs) { s.x0 = clamp(s.x0, 0, GW); s.x1 = clamp(s.x1, 0, GW); s.top = clamp(s.top, 0, GH - 1); initStruct(s); }
  terrainDirty = true; decoDirty = true; structDirty = false;

  underPath = new Path2D();
  underPath.moveTo(0, WORLD_H);
  for (let x = 0; x < GW; x++) underPath.lineTo(x * CELL, surf[x] * CELL + 8);
  underPath.lineTo(WORLD_W, WORLD_H);
  underPath.closePath();
}

// ------------------------------------------------------ structural integrity
function anchoredPass() {
  visited.fill(0, 0, DEEP_ROW * GW); visited.fill(1, DEEP_ROW * GW, HELL_CEIL * GW); visited.fill(0, HELL_CEIL * GW, HELL_ANCHOR * GW); visited.fill(1, HELL_ANCHOR * GW);
  let qh = 0, qt = 0;
  for (let x = 0; x < GW; x++) { const i = DEEP_ROW * GW + x; if (grid[i]) queue[qt++] = i; } // the deep rock holds everything up
  for (let x = 0; x < GW; x++) { const a = (HELL_CEIL - 1) * GW + x, b = HELL_ANCHOR * GW + x; if (grid[a]) queue[qt++] = a; if (grid[b]) queue[qt++] = b; } // hell hangs from the crust / stands on the deep floor
  for (const i of bedrockList) if (i < DEEP_ROW * GW) { visited[i] = 1; queue[qt++] = i; }
  while (qh < qt) {
    const i = queue[qh++], x = i % GW; let n;
    if (x > 0 && grid[n = i - 1] && !visited[n]) { visited[n] = 1; queue[qt++] = n; }
    if (x < GW - 1 && grid[n = i + 1] && !visited[n]) { visited[n] = 1; queue[qt++] = n; }
    if (i >= GW && grid[n = i - GW] && !visited[n]) { visited[n] = 1; queue[qt++] = n; }
    if (i < N - GW && grid[n = i + GW] && !visited[n]) { visited[n] = 1; queue[qt++] = n; }
  }
}
// Each generated structure remembers how much load-bearing material each row had.
// When a row loses roughly half of it, the structure groans, then everything above breaks off.
function rowCount(s, y) {
  let c = 0; const r = y * GW;
  for (let x = s.x0; x < s.x1; x++) {
    if (y >= groundAt(x, y)) continue;
    const m = grid[r + x];
    if (m && m !== GLASS) c += dmg[r + x] > 190 ? 0.7 : 1; // badly cracked material carries a bit less
  }
  return c;
}
let hellFloor = null;
const groundAt = (x, y) => y >= HELL_CRUST && hellFloor ? hellFloor[x] : surf[x];
function initStruct(s) {
  s.init = new Float32Array(Math.max(0, s.base - s.top));
  for (let y = s.top; y < s.base; y++) s.init[y - s.top] = rowCount(s, y);
  s.alive = s.base - s.top >= 4;
  s.pending = null;
}
let collapses = 0;
function checkStructs() {
  const a = chX0 - 2, b = chX1 + 2; chX0 = 1e9; chX1 = -1;
  for (const s of structs) {
    if (!s.alive || s.pending || s.x1 < a || s.x0 > b) continue;
    // judge a whole storey's height at a time (not single rows): a hole you smash through is just a hole;
    // the storey gives way once, on average over its height, most of what holds it up is gone
    const thr = clamp(0.4 / (SET.integrity * INTEGRITY_BASE), 0.08, 0.85), W = Math.min(FH, Math.max(4, s.base - s.top - 3));
    const ratios = []; let sum = 0, lost = 0, lostQ = [];
    for (let y = s.base - 1; y >= s.top + 3; y--) {
      const i0 = s.init[y - s.top];
      let r = 1, l = 0;
      if (i0 >= 2) { const c = rowCount(s, y); r = Math.min(1, c / i0); l = Math.max(0, i0 - c); }
      ratios.push(r); lostQ.push(l); sum += r; lost += l;
      if (ratios.length > W) { sum -= ratios[ratios.length - 1 - W]; lost -= lostQ[lostQ.length - 1 - W]; }
      if (ratios.length >= W && sum / W < thr && lost >= 3 * W) {
        s.pending = { y: y + (W >> 1), t: (46 + rand(0, 26)) | 0, t0: 0 };
        envSfx((s.x0 + s.x1) / 2 * CELL, y * CELL, () => Sfx.creak());
        break;
      }
    }
  }
}
function updatePending() {
  for (const s of structs) {
    const p = s.pending;
    if (!p) continue;
    p.t--; p.t0++;
    const cx = (s.x0 + s.x1) / 2 * CELL, urgency = clamp(p.t0 / 60, 0, 1);
    if (p.t0 % 9 === 1) { // cracks racing across the failing floor
      const gx = Math.floor(rand(s.x0, s.x1));
      crackWalk(gx, p.y + rand(-3, 3), Math.random() < 0.5 ? rand(-0.4, 0.4) : Math.PI + rand(-0.4, 0.4), 10 + 14 * urgency, 0, true);
      terrainDirty = true;
    }
    if (p.t0 % 22 === 1) envSfx(cx, p.y * CELL, () => Sfx.creak()); // groaning, more and more often
    if (p.t0 % 13 === 5 && Math.random() < 0.6) shatterGlass(rand(s.x0, s.x1) * CELL, p.y * CELL - rand(0, 80), 40);
    if (frame % 2 === 0 && Math.random() < 0.4 + urgency * 0.6) addDust(rand(s.x0, s.x1) * CELL, p.y * CELL + rand(-20, 20), rand(-0.6, 0.6), rand(0.4, 2), rand(5, 10), rand(40, 70), '170,160,150'); // dust sifting down
    if (frame % 2 === 0) {
      const gx = Math.floor(rand(s.x0, s.x1)), i = p.y * GW + gx;
      addDust(gx * CELL, p.y * CELL, rand(-1, 1), rand(0, 1.2), rand(6, 14), rand(30, 60), '160,150,140');
      if (grid[i] && grid[i] !== BEDROCK && Math.random() < 0.5) {
        spawnDebris(gx * CELL + 2, p.y * CELL + 2, grid[i], shade[i], rand(-1, 1), rand(0, 1));
        grid[i] = 0; paint(i); terrainDirty = true;
      }
    }
    shakeAt(0.6 + urgency * 1.6, cx, p.y * CELL);
    if (p.t <= 0) { s.pending = null; collapseStruct(s, p.y); }
  }
}
function collapseStruct(s, yf) { return envSfx((s.x0 + s.x1) / 2 * CELL, yf * CELL, () => collapseStructAt(s, yf)); }
function collapseStructAt(s, yf) {
  musicHeat += 0.7; rollKick(0.015);
  for (const fi of fighters) if (!fi.ultUsed && Math.abs(nearX((s.x0 + s.x1) / 2 * CELL, fi.x) - fi.x) < 900) { const was = fi.ult || 0; fi.ult = Math.min(100, was + 3); if (was < 100 && fi.ult >= 100) ultReadyFx(fi); }
  { // a dust wave rolls out along the street from the base of the building
    const gy = s.base * CELL - 8, w = (s.x1 - s.x0) * CELL;
    for (let k = 0; k < 16; k++) { const sd = k % 2 ? 1 : -1; addHaze((s.x0 + s.x1) / 2 * CELL + sd * rand(0, w * 0.6), gy - rand(0, 40), sd * rand(1.5, 4.5), -rand(0, 0.25), rand(36, 70), rand(380, 620), '168,156,140'); }
  }
  civAlarm((s.x0 + s.x1) / 2 * CELL, yf * CELL, 900);
  roundStats.collapses++;
  collapses++;
  let L = 0, R = 0;
  const mid = (s.x0 + s.x1) / 2;
  for (let y = yf; y < Math.min(s.base, yf + 4); y++) for (let x = s.x0; x < s.x1; x++) {
    const m = grid[y * GW + x];
    if (m && m !== GLASS && y < groundAt(x, y)) { if (x < mid) L++; else R++; }
  }
  const tilt = L > R * 1.3 + 1 ? 1 : R > L * 1.3 + 1 ? -1 : (Math.random() < 0.5 ? -1 : 1) * 0.3;
  // crumble the failing band
  for (let y = Math.max(0, yf - 2); y <= yf + 1; y++) for (let x = s.x0; x < s.x1; x++) {
    if (y >= groundAt(x, y)) continue;
    const i = y * GW + x, m = grid[i];
    if (prop[i] || back[i]) { if (Math.random() < 0.3) spawnDecoDebris(x * CELL + 2, y * CELL + 2, prop[i] || back[i], rand(-2, 2), rand(-1, 1)); prop[i] = 0; back[i] = 0; paintDeco(i); decoDirty = true; }
    if (!m || m === BEDROCK) continue;
    if (Math.random() < 0.6) spawnDebris(x * CELL + 2, y * CELL + 2, m, shade[i], rand(-2, 2), rand(-2, 0), false, CELL * rand(1, 2));
    grid[i] = 0; paint(i);
  }
  // everything above the band (walls, floors, furniture) becomes one rigid body
  const cells = [];
  for (let y = s.top; y < yf - 2; y++) for (let x = s.x0; x < s.x1; x++) {
    if (y >= groundAt(x, y)) continue;
    const i = y * GW + x, m = grid[i];
    if (m && m !== BEDROCK) { cells.push([x, y, m, shade[i]]); grid[i] = 0; dmg[i] = 0; paint(i); }
  }
  // back walls and furniture don't ride along as one painted slab: they shatter into
  // loose chunks that tumble out separately (furniture in smaller, denser pieces)
  const decos = [];
  for (let ty = s.top; ty < yf - 2; ty += 3) for (let tx = s.x0; tx < s.x1; tx += 3) {
    let pc = 0, bc = 0;
    const keep = Math.random() < 0.75;
    for (let y = ty; y < Math.min(ty + 3, yf - 2); y++) for (let x = tx; x < Math.min(tx + 3, s.x1); x++) {
      const i = y * GW + x;
      if (!back[i] && !prop[i]) continue;
      if (keep && cells.length >= 10) decos.push([x, y, back[i], prop[i], dshade[i]]);
      else if (prop[i]) pc = prop[i]; else if (back[i]) bc = back[i];
      back[i] = 0; prop[i] = 0; paintDeco(i);
    }
    const c = pc || bc;
    if (!c || (!pc && Math.random() < 0.45)) continue;
    const px = (tx + 1.5) * CELL, py = (ty + 1.5) * CELL;
    spawnDecoDebris(px, py, c, tilt * rand(0, 2.5) + rand(-1.6, 1.6), rand(-1.5, 1.2));
    const p = parts[parts.length - 1];
    if (p && p.x === px && p.y === py) { p.s = CELL * (pc ? rand(1.2, 2.2) : rand(2, 3.4)); p.life = rand(160, 320); }
  }
  if (cells.length >= 10) { const top = makeBodyCells(cells, tilt * (Math.abs(tilt) === 1 ? 1.3 : 0.4), 0, tilt * (Math.abs(tilt) === 1 ? 0.016 : 0.006), 0, decos.length ? decos : null); top.cd = 0; top.toppling = Math.abs(tilt) === 1; }
  else for (const c of cells) spawnDebris(c[0] * CELL + 2, c[1] * CELL + 2, c[2], c[3], rand(-1, 1), 0);
  const by = yf * CELL;
  for (let k = 0; k < 22; k++) addDust(rand(s.x0, s.x1) * CELL, by + rand(-8, 8), rand(-4, 4), rand(-1, 0.5), rand(20, 46), rand(100, 180), '150,140,130');
  shatterGlass((s.x0 + s.x1) / 2 * CELL, by, (s.x1 - s.x0) * CELL * 0.8);
  for (let k = 0; k < 10; k++) smokeBurst(rand(s.x0, s.x1) * CELL, by, 1, 10, rand(-20, 20), 0, 34);
  shakeAt(8, (s.x0 + s.x1) / 2 * CELL, yf * CELL); Sfx.crumble(1); Sfx.boom(0.5); Sfx.rumble(0.7);
  s.top = yf + 2;
  initStruct(s);
  terrainDirty = true; decoDirty = true; structDirty = true;
}
function checkStructure() {
  structDirty = false; lastStruct = frame;
  checkStructs();
  anchoredPass();
  // two plain scans (the overworld, then hell's cavern band), each handing loose regions to floodRegion.
  // Kept as small simple loops on purpose: one big loop that jumped its own counter made the JIT thrash (multi-second freezes)
  scanLoose(0, DEEP_ROW * GW);
  scanLoose(HELL_CEIL * GW, HELL_ANCHOR * GW);
}
function scanLoose(a, b) {
  for (let s = a; s < b; s++) if (grid[s] && !visited[s]) floodRegion(s);
}
function floodRegion(s) {
  {
    let qh = 0, qt = 0;
    visited[s] = 2; queue[qt++] = s;
    while (qh < qt) {
      const i = queue[qh++], x = i % GW; let n;
      if (x > 0 && grid[n = i - 1] && !visited[n]) { visited[n] = 2; queue[qt++] = n; }
      if (x < GW - 1 && grid[n = i + 1] && !visited[n]) { visited[n] = 2; queue[qt++] = n; }
      if (i >= GW && grid[n = i - GW] && !visited[n]) { visited[n] = 2; queue[qt++] = n; }
      if (i < N - GW && grid[n = i + GW] && !visited[n]) { visited[n] = 2; queue[qt++] = n; }
    }
    if (qt < 10) {
      for (let k = 0; k < qt; k++) {
        const i = queue[k];
        if (Math.random() < 0.7) spawnDebris((i % GW) * CELL + 2, ((i / GW) | 0) * CELL + 2, grid[i], shade[i], rand(-1, 1), rand(-1, 0));
        grid[i] = 0; paint(i);
      }
      terrainDirty = true;
    } else {
      const cells = new Array(qt), rowMin = new Map(), rowMax = new Map();
      for (let k = 0; k < qt; k++) {
        const i = queue[k], x = i % GW, y = (i / GW) | 0;
        cells[k] = [x, y, grid[i], shade[i]]; grid[i] = 0; dmg[i] = 0; paint(i);
        if (!(rowMin.get(y) <= x)) rowMin.set(y, x); if (!(rowMax.get(y) >= x)) rowMax.set(y, x);
      }
      const decos = [];
      for (const [y, x0] of rowMin) {
        const x1 = rowMax.get(y);
        if (x1 - x0 > 400) continue;
        for (let x = x0 + 1; x < x1; x++) {
          const i = y * GW + x;
          if ((back[i] || prop[i]) && y < groundAt(x, y)) { decos.push([x, y, back[i], prop[i], dshade[i]]); back[i] = 0; prop[i] = 0; paintDeco(i); }
        }
      }
      if (decos.length) decoDirty = true;
      makeBodyCells(cells, 0, 0, rand(-0.002, 0.002), 0, decos.length ? decos : null).cd = 0;
      terrainDirty = true;
      if (qt > 300) envSfx((queue[0] % GW) * CELL, ((queue[0] / GW) | 0) * CELL, () => Sfx.crumble(0.7));
    }
  }
}

// ------------------------------------------------- rigid falling debris bodies
// Detached pieces of the world become rigid bodies that fall, tip, rotate, crush
// whatever they land on, crack apart into smaller pieces on hard impacts, and
// finally settle back into the terrain grid as rubble.
const bodies = [];
function makeBodyCells(cells, vx, vy, av, gen, decos) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const all = decos ? cells.concat(decos) : cells;
  for (const c of all) { if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0]; if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1]; }
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h), sh = new Int8Array(w * h);
  let sx = 0, sy = 0;
  for (const c of cells) {
    const li = (c[1] - y0) * w + (c[0] - x0);
    data[li] = c[2]; sh[li] = c[3];
    sx += (c[0] - x0) * CELL + 2; sy += (c[1] - y0) * CELL + 2;
  }
  const n = cells.length;
  const b = { w, h, data, sh, bk: null, pr: null, dsh: null, ox: sx / n, oy: sy / n, a: 0, vx, vy, av, rest: 0, age: 0, hit: [false, false], cd: 6, gen: gen || 0, slowed: false };
  if (decos && decos.length) {
    b.bk = new Uint8Array(w * h); b.pr = new Uint8Array(w * h); b.dsh = new Int8Array(w * h);
    for (const d of decos) { const li = (d[1] - y0) * w + (d[0] - x0); b.bk[li] = d[2]; b.pr[li] = d[3]; b.dsh[li] = d[4]; }
  }
  b.x = x0 * CELL + b.ox; b.y = y0 * CELL + b.oy;
  let gl = 0; for (const c of cells) if (c[2] === GLASS) gl++; b.glassy = gl > cells.length * 0.55;
  rebuildBody(b);
  bodies.push(b);
  return b;
}
function rebuildBody(b) {
  const { w, h, data, sh, bk, pr, dsh } = b;
  const edge = []; let n = 0, I = 0, rad = 0;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c2 = cv.getContext('2d');
  const im = c2.createImageData(w, h), d = im.data;
  for (let ly = 0; ly < h; ly++) for (let lx = 0; lx < w; lx++) {
    const li = ly * w + lx, m = data[li], o = li * 4;
    if (!m) {
      if (pr && pr[li]) { const c = DECO[pr[li]]; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; }
      else if (bk && bk[li]) { const c = DECO[bk[li]], s = dsh[li]; d[o] = c[0] + s; d[o + 1] = c[1] + s; d[o + 2] = c[2] + s; d[o + 3] = 255; }
      continue;
    }
    n++;
    const M = MATS[m], s = sh[li];
    d[o] = M.c[0] + s; d[o + 1] = M.c[1] + s; d[o + 2] = M.c[2] + s; d[o + 3] = M.a || 255;
    const qx = lx * CELL + 2 - b.ox, qy = ly * CELL + 2 - b.oy, r2 = qx * qx + qy * qy;
    I += r2 + CELL * CELL / 6; if (r2 > rad) rad = r2;
    if (lx === 0 || ly === 0 || lx === w - 1 || ly === h - 1 || !data[li - 1] || !data[li + 1] || !data[li - w] || !data[li + w]) edge.push(li);
  }
  c2.putImageData(im, 0, 0);
  b.cv = cv; b.edge = edge; b.M = n; b.I = Math.max(1, I); b.rad = Math.sqrt(rad) + CELL;
  b.frag = n < 120;
  let wood = 0; for (let li = 0; li < w * h; li++) if (data[li] === WOOD) wood++;
  b.woody = n > 0 && wood / n > 0.5;
}
// split a vehicle's cells into n sections along its length (car bodies, fuselage segments, train cars)
function assignSections(b, n) {
  b.vehicle = true; b.sec = new Uint8Array(b.w * b.h);
  for (let li = 0; li < b.w * b.h; li++) b.sec[li] = Math.min(n - 1, Math.floor((li % b.w) / b.w * n));
}
// push the skin in where it was hit: cells near the impact shove inward along the blow, compressing
// and darkening (creased) instead of flying off; glass in the dent shatters, loose interior spills out
function crumpleBody(b, px, py, dx, dy, e) {
  if (b.M <= 0 || e < 3) return;
  const cos = Math.cos(b.a), sin = Math.sin(b.a), rx = px - b.x, ry = py - b.y;
  const lx = (rx * cos + ry * sin + b.ox) / CELL - 0.5, ly = (-rx * sin + ry * cos + b.oy) / CELL - 0.5;
  let ldx = dx * cos + dy * sin, ldy = -dx * sin + dy * cos; const dl = Math.hypot(ldx, ldy) || 1; ldx /= dl; ldy /= dl;
  const R = clamp(2 + e * 0.22, 2.5, 9), depth = clamp(e * 0.14, 1, 5);
  const list = [];
  for (let y = Math.max(0, Math.floor(ly - R)); y <= Math.min(b.h - 1, ly + R); y++) for (let x = Math.max(0, Math.floor(lx - R)); x <= Math.min(b.w - 1, lx + R); x++) {
    const d = Math.hypot(x - lx, y - ly); if (d > R) continue;
    const li = y * b.w + x;
    if (b.pr && (b.pr[li] || b.bk[li]) && !b.data[li] && Math.random() < 0.5) { // the interior spills out of the dent
      const qx = x * CELL + 2 - b.ox, qy = y * CELL + 2 - b.oy;
      spawnDecoDebris(b.x + qx * cos - qy * sin, b.y + qx * sin + qy * cos, b.pr[li] || b.bk[li], b.vx + ldx * 3 + rand(-2, 2), b.vy + ldy * 3 - rand(0, 2));
      b.pr[li] = 0; b.bk[li] = 0;
    }
    if (b.data[li]) list.push([li, x, y, d]);
  }
  list.sort((p, q) => (q[1] * ldx + q[2] * ldy) - (p[1] * ldx + p[2] * ldy)); // deepest first, so cells have somewhere to go
  let glass = 0;
  for (const [li, x, y, d] of list) {
    const m = b.data[li];
    if (m === GLASS) { glass++; const qx = x * CELL + 2 - b.ox, qy = y * CELL + 2 - b.oy; if (Math.random() < 0.6) spawnDebris(b.x + qx * cos - qy * sin, b.y + qx * sin + qy * cos, GLASS, 0, b.vx + ldx * rand(2, 6) + rand(-2, 2), b.vy + ldy * rand(2, 6) - rand(0, 3)); b.data[li] = 0; continue; }
    const k = Math.round(depth * (1 - d / R)); if (k < 1) { b.sh[li] = clamp(b.sh[li] - 6, -120, 120); continue; }
    const tx = Math.round(x + ldx * k), ty = Math.round(y + ldy * k);
    if (tx < 0 || ty < 0 || tx >= b.w || ty >= b.h) continue;
    const ti = ty * b.w + tx;
    if (!b.data[ti]) { b.data[ti] = m; b.sh[ti] = clamp(b.sh[li] - 16 + (rand(-6, 6) | 0), -120, 120); if (b.sec) b.sec[ti] = b.sec[li]; b.data[li] = 0; if (b.pr) { b.pr[ti] = 0; b.bk[ti] = 0; } }
    else if (Math.random() < 0.35) b.data[li] = 0; // squashed flat into the panel behind it
    else b.sh[li] = clamp(b.sh[li] - 10, -120, 120);
  }
  if (glass) Sfx.glass();
  if (b.car) { if (e > 8) stopCar(b); b.car.dmg += e; if (b.car.dmg > 55 && !b.car.burn && !b.car.boomed) igniteCar(b, Math.floor(rand(90, 160))); }
  for (let i = 0; i < Math.min(16, 3 + e * 0.4); i++) addSpark(px, py, -ldx * rand(1, 4) + rand(-4, 4) + b.vx * 0.5, -ldy * rand(1, 4) - rand(0, 3) + b.vy * 0.5, rand(8, 18), '255,210,140');
  envSfx(px, py, () => Sfx.metal(clamp(e / 35, 0.2, 1)));
  rebuildBody(b);
}
// tear a vehicle apart along its seams instead of along random lines: a moderate hit rips off the
// section it landed on, a massive one breaks every section loose
function splitVehicle(b, px, py, imp) {
  if (!b.sec) return splitBody(b, px, py, imp);
  if (b.M <= 0) return;
  const cos = Math.cos(b.a), sin = Math.sin(b.a), hit = bodyLocal(b, px, py, cos, sin);
  const groups = new Map();
  for (let li = 0; li < b.w * b.h; li++) {
    if (!b.data[li] && !(b.pr && (b.pr[li] || b.bk[li]))) continue;
    const sc = b.sec[li]; if (!groups.has(sc)) groups.set(sc, []); groups.get(sc).push(li);
  }
  const secs = [...groups.keys()].sort((a, c) => a - c);
  if (secs.length < 2) { crumpleBody(b, px, py, b.vx || 1, b.vy, imp); return; }
  let s0 = hit >= 0 ? b.sec[hit] : secs[secs.length >> 1]; if (!groups.has(s0)) s0 = secs[secs.length >> 1];
  let parts;
  if (imp > 22) parts = secs.map(k => groups.get(k));
  else parts = [secs.filter(k => k < s0), [s0], secs.filter(k => k > s0)].filter(g => g.length).map(g => g.flatMap(k => groups.get(k)));
  if (parts.length < 2) { crumpleBody(b, px, py, b.vx || 1, b.vy, imp); return; }
  // the seams: sparks, shredded glass and stuff falling out of the torn ends
  for (let li = 0; li < b.w * b.h; li++) {
    const x = li % b.w; if (x === 0 || b.sec[li] === b.sec[li - 1]) continue;
    const qx = x * CELL + 2 - b.ox, qy = ((li / b.w) | 0) * CELL + 2 - b.oy, X = b.x + qx * cos - qy * sin, Y = b.y + qx * sin + qy * cos;
    if (Math.random() < 0.25) addSpark(X, Y, b.vx + rand(-5, 5), b.vy + rand(-5, 2), rand(10, 22), '255,200,120');
    if (b.data[li] === GLASS) { spawnDebris(X, Y, GLASS, 0, b.vx + rand(-3, 3), b.vy - rand(0, 3)); b.data[li] = 0; }
    if (b.pr && (b.pr[li] || b.bk[li]) && Math.random() < 0.4) spawnDecoDebris(X, Y, b.pr[li] || b.bk[li], b.vx + rand(-3, 3), b.vy + rand(-1, 2));
  }
  const n0 = bodies.length;
  for (const g of parts) makeSubBody(b, g, Math.max(4, imp * 0.6), cos, sin);
  for (let k = n0; k < bodies.length; k++) { bodies[k].wreck = b.wreck; bodies[k].crashing = b.crashing; }
  b.M = 0;
  envSfx(px, py, () => { Sfx.metal(1); Sfx.crumble(0.6); }); shakeAt(8, px, py);
}
// ============================================================ body vs body
// Falling slabs, rubble, cars, wrecks and train cars collide with each other: they stack, shove, glance off
// and smash into each other instead of passing through. Moving vehicles (trains, flying planes, cars in
// traffic) are treated as unstoppable; anything that hits them hard enough wrecks them.
const kinematic = b => !!(b.train || b.fly || (b.car && b.car.drive));
// is there body material at this world point?
function bodySolidAt(b, x, y, cos, sin) { const li = bodyLocal(b, x, y, cos, sin); return li >= 0 && b.data[li] !== 0; }
function collideBodies() {
  const list = [];
  for (const b of bodies) if (b.M > 0 && !b.held && !(b.car && b.car.drive && carHidden(b))) list.push(b);
  if (list.length < 2) return;
  list.sort((p, q) => (p.x - p.rad) - (q.x - q.rad)); // sweep along x
  for (let i = 0; i < list.length; i++) {
    const A = list[i], ax1 = A.x + A.rad;
    for (let j = i + 1; j < list.length; j++) {
      const B = list[j];
      if (B.x - B.rad > ax1) break;
      if (Math.abs(A.y - B.y) > A.rad + B.rad) continue;
      if (A.age < 8 && B.age < 8) continue;         // freshly split siblings: let them drift apart first
      if (kinematic(A) && kinematic(B)) continue;
      if (A.M <= 0 || B.M <= 0) continue;
      if (A.rest > 2 && B.rest > 2 && Math.abs(A.vx) + Math.abs(A.vy) + Math.abs(B.vx) + Math.abs(B.vy) < 0.8) { A.onBody = Math.max(A.onBody || 0, 1); B.onBody = Math.max(B.onBody || 0, 1); continue; } // both at rest against each other
      collidePair(A, B);
    }
  }
}
function collidePair(A, B) {
  // probe the smaller body's outline against the bigger body's actual shape
  const S = A.M <= B.M ? A : B, L = S === A ? B : A;
  const cs = Math.cos(S.a), sn = Math.sin(S.a), cl = Math.cos(L.a), sl = Math.sin(L.a);
  const E = S.edge; if (!E || !E.length) return;
  const stride = Math.max(1, Math.ceil(E.length / 56));
  let cnt = 0, px = 0, py = 0, nx = 0, ny = 0;
  for (let k = 0; k < E.length; k += stride) {
    const li = E[k], qx = (li % S.w) * CELL + 2 - S.ox, qy = ((li / S.w) | 0) * CELL + 2 - S.oy;
    const X = S.x + qx * cs - qy * sn, Y = S.y + qx * sn + qy * cs;
    if (!bodySolidAt(L, X, Y, cl, sl)) continue;
    cnt++; px += X; py += Y;
    // surface normal of the big body here: from its material toward open space
    nx += (bodySolidAt(L, X - CELL, Y, cl, sl) ? 1 : 0) - (bodySolidAt(L, X + CELL, Y, cl, sl) ? 1 : 0);
    ny += (bodySolidAt(L, X, Y - CELL, cl, sl) ? 1 : 0) - (bodySolidAt(L, X, Y + CELL, cl, sl) ? 1 : 0);
  }
  if (!cnt) return;
  px /= cnt; py /= cnt;
  let nl = Math.hypot(nx, ny);
  if (nl < 0.01) { nx = S.x - L.x; ny = S.y - L.y; nl = Math.hypot(nx, ny) || 1; } // buried deep: push straight apart
  nx /= nl; ny /= nl; // points from L toward S
  const kS = kinematic(S), kL = kinematic(L);
  const iMS = kS ? 0 : 1 / S.M, iML = kL ? 0 : 1 / L.M, iIS = kS ? 0 : 1 / S.I, iIL = kL ? 0 : 1 / L.I, iSum = iMS + iML;
  if (iSum <= 0) return;
  // positional correction: separate them, the lighter one moving more
  const depth = Math.min(5, 0.6 + cnt * stride * 0.06);
  S.x += nx * depth * iMS / iSum; S.y += ny * depth * iMS / iSum;
  L.x -= nx * depth * iML / iSum; L.y -= ny * depth * iML / iSum;
  // support: whichever one is on top is being held up
  if (ny < -0.55) S.onBody = 3; else if (ny > 0.55) L.onBody = 3;
  // impulse at the contact point
  const rSx = px - S.x, rSy = py - S.y, rLx = px - L.x, rLy = py - L.y;
  const vSx = S.vx - S.av * rSy, vSy = S.vy + S.av * rSx, vLx = L.vx - L.av * rLy, vLy = L.vy + L.av * rLx;
  const rvx = vSx - vLx, rvy = vSy - vLy, vn = rvx * nx + rvy * ny;
  if (vn >= 0) return; // already separating
  const rnS = rSx * ny - rSy * nx, rnL = rLx * ny - rLy * nx;
  const j = -(1 + 0.1) * vn / (iSum + rnS * rnS * iIS + rnL * rnL * iIL);
  S.vx += j * nx * iMS; S.vy += j * ny * iMS; S.av += rnS * j * iIS;
  L.vx -= j * nx * iML; L.vy -= j * ny * iML; L.av -= rnL * j * iIL;
  // friction
  const tx = -ny, ty = nx, vt = rvx * tx + rvy * ty, rtS = rSx * ty - rSy * tx, rtL = rLx * ty - rLy * tx;
  const jt = clamp(-vt / (iSum + rtS * rtS * iIS + rtL * rtL * iIL), -0.5 * j, 0.5 * j);
  S.vx += jt * tx * iMS; S.vy += jt * ty * iMS; S.av += rtS * jt * iIS;
  L.vx -= jt * tx * iML; L.vy -= jt * ty * iML; L.av -= rtL * jt * iIL;
  S.av = clamp(S.av, -0.15, 0.15); L.av = clamp(L.av, -0.15, 0.15);
  if (-vn > 1) { S.rest = Math.min(S.rest, 4); L.rest = Math.min(L.rest, 4); } // only a real knock un-rests them; resting pressure between stacked chunks must not, or they never settle
  if (-vn > 4.5) bodyClash(S, L, px, py, nx, ny, -vn);
}
// two chunks smashing into each other: both get chipped (metal dents), big ones crack apart, vehicles get wrecked
function bodyClash(S, L, px, py, nx, ny, imp) {
  if (S.clashT > frame - 6 && L.clashT > frame - 6) return; S.clashT = L.clashT = frame;
  const e = imp * Math.sqrt(Math.min(S.M, L.M)) * 0.08; // impact energy ~ closing speed x the lighter mass
  for (const [b, sx, sy] of [[S, nx, ny], [L, -nx, -ny]]) {
    if (b.M <= 0) continue;
    if (b.car && b.car.drive) stopCar(b);
    if (b.fly && imp > 8) crashAircraft(b, b.plane === 0 ? 'MAYDAY!' : null);
    if (b.vehicle) crumpleBody(b, px, py, sx, sy, Math.min(30, imp * 1.4));
    else if (!b.train) crumbleBody(b, px, py, clamp(2 + e * 0.6, 3, 22), b.vx * 0.5 + sx * imp * 0.3, b.vy * 0.5 + sy * imp * 0.3 - 1);
  }
  // a hard enough hit splits the bigger pieces along fresh fractures
  for (const b of [S, L]) if (b.M > 260 && b.gen < 3 && !b.train && imp > 9 + b.gen * 3 && !kinematic(b)) { if (b.vehicle) splitVehicle(b, px, py, imp); else splitBody(b, px, py, imp); }
  for (let k = 0; k < Math.min(10, 2 + e * 0.3); k++) addDust(px + rand(-10, 10), py + rand(-10, 10), rand(-3, 3), rand(-2, 1), rand(8, 18), rand(40, 80), '160,150,140');
  if (imp > 7) shakeAt(clamp(e * 0.15, 1, 10), px, py);
  envSfx(px, py, () => withGain(clamp(0.2 + e / 60, 0.2, 1.2), () => { if (S.vehicle || L.vehicle) Sfx.metal(clamp(imp / 20, 0.2, 1)); else Sfx.rock(clamp(e / 40, 0.15, 1)); if (e > 30) Sfx.thud(clamp(e / 120, 0.2, 1)); }));
}
function bodyLocal(b, px, py, cos, sin) {
  const dx = px - b.x, dy = py - b.y;
  const qx = dx * cos + dy * sin, qy = -dx * sin + dy * cos;
  const lx = Math.floor((qx + b.ox) / CELL), ly = Math.floor((qy + b.oy) / CELL);
  if (lx < 0 || ly < 0 || lx >= b.w || ly >= b.h) return -1;
  return ly * b.w + lx;
}
function bodyContacts(b) {
  if (!areaHas(b.x - b.rad, b.y - b.rad, b.x + b.rad, b.y + b.rad)) return null; // nothing anywhere near it
  const cos = Math.cos(b.a), sin = Math.sin(b.a);
  let cnt = 0, sx = 0, sy = 0, nx = 0, ny = 0, x0 = Infinity, x1 = -Infinity;
  for (const li of b.edge) {
    const lx = li % b.w, ly = (li / b.w) | 0;
    const qx = lx * CELL + 2 - b.ox, qy = ly * CELL + 2 - b.oy;
    const px = b.x + qx * cos - qy * sin, py = b.y + qx * sin + qy * cos;
    if (solidPt(px, py)) {
      cnt++; sx += px; sy += py;
      if (px < x0) x0 = px; if (px > x1) x1 = px;
      nx += (solidPt(px - CELL, py) ? 1 : 0) - (solidPt(px + CELL, py) ? 1 : 0);
      ny += (solidPt(px, py - CELL) ? 1 : 0) - (solidPt(px, py + CELL) ? 1 : 0);
    }
  }
  if (!cnt) return null;
  const l = Math.hypot(nx, ny);
  if (l < 0.01) { nx = 0; ny = -1; } else { nx /= l; ny /= l; }
  return { n: cnt, px: sx / cnt, py: sy / cnt, nx, ny, x0, x1 };
}
function resolveContact(b, c) {
  const rx = c.px - b.x, ry = c.py - b.y;
  const vpx = b.vx - b.av * ry, vpy = b.vy + b.av * rx;
  const vn = vpx * c.nx + vpy * c.ny;
  if (vn >= 0) return;
  const rn = rx * c.ny - ry * c.nx;
  const j = -(1 + 0.12) * vn / (1 / b.M + rn * rn / b.I);
  b.vx += j * c.nx / b.M; b.vy += j * c.ny / b.M; b.av += rn * j / b.I;
  const tx = -c.ny, ty = c.nx;
  const vt = (b.vx - b.av * ry) * tx + (b.vy + b.av * rx) * ty;
  const rt = rx * ty - ry * tx;
  const jt = clamp(-vt / (1 / b.M + rt * rt / b.I), -0.6 * j, 0.6 * j);
  b.vx += jt * tx / b.M; b.vy += jt * ty / b.M; b.av += rt * jt / b.I;
  b.av *= 0.92; // rolling resistance: rubble topples and slides, it doesn't roll like a wheel
  if (-vn > 4) bodyImpact(b, c, -vn);
}
function crumbleBody(b, px, py, rad, vx, vy) {
  const cos = Math.cos(b.a), sin = Math.sin(b.a);
  let n = 0;
  for (let y = py - rad; y <= py + rad; y += CELL) for (let x = px - rad; x <= px + rad; x += CELL) {
    if ((x - px) ** 2 + (y - py) ** 2 > rad * rad) continue;
    const li = bodyLocal(b, x, y, cos, sin);
    if (li < 0) continue;
    if (b.data[li]) {
      if (Math.random() < 0.6) spawnDebris(x, y, b.data[li], b.sh[li], vx + rand(-3, 3), vy - rand(0, 4), false, CELL * rand(1, 2.3));
      b.data[li] = 0; n++;
    }
    if (b.pr && (b.pr[li] || b.bk[li])) {
      if (Math.random() < 0.3) spawnDecoDebris(x, y, b.pr[li] || b.bk[li], vx + rand(-3, 3), vy - rand(0, 3));
      b.pr[li] = 0; b.bk[li] = 0; n++;
    }
  }
  if (n) rebuildBody(b);
  return n;
}
function bodyImpact(b, c, imp) { if (b.cd > 0) return; return envSfx(c.px, c.py, () => withGain(clamp(0.2 + Math.sqrt(b.M) * imp / 700, 0.2, 1.3), () => bodyImpactAt(b, c, imp))); }
function bodyImpactAt(b, c, imp) {
  if (b.glassy && imp > 2) { // a falling pane of glass bursts into shards
    crumbleBody(b, b.x, b.y, b.rad + 10, b.vx * 0.4, -imp * 0.5);
    for (let k = 0; k < 14; k++) addSpark(c.px + rand(-20, 20), c.py - rand(0, 8), rand(-6, 6), -rand(1, 7), rand(10, 20), '220,240,255');
    envSfx(c.px, c.py, () => Sfx.glass()); b.M = 0; return;
  }
  // pancaking: a big slab of building landing on the floors below crushes them in turn, storey by storey
  if (b.M > 600 && imp > 3 && !b.frag) {
    const gx = WX(Math.floor(c.px / CELL)), gy = Math.floor(c.py / CELL);
    for (const st of structs) {
      if (!st.alive || st.pending || gx < st.x0 || gx >= st.x1 || gy < st.top || gy >= st.base - 4) continue;
      if (b.w < (st.x1 - st.x0) * 0.35) continue; // only something roughly as wide as the building
      st.pending = { y: Math.min(st.base - 3, gy + Math.round(FH * 0.7)), t: 6 + (Math.random() * 6 | 0), t0: 30 };
      addShockwave(c.px, c.py, 300, 0.6);
      for (let k = 0; k < 10; k++) { const sd = k % 2 ? 1 : -1; addHaze(c.px + sd * rand(0, (st.x1 - st.x0) * CELL * 0.5), c.py, sd * rand(2, 5), -rand(0, 0.6), rand(24, 44), rand(200, 340), '170,158,142'); }
      envSfx(c.px, c.py, () => { Sfx.boom(0.7); Sfx.crumble(1); });
      break;
    }
  }
  if (b.frag) { // small chunks: chip and clatter, don't dig
    b.cd = 4;
    if (imp > 7 && Math.random() < 0.5) crumbleBody(b, c.px, c.py, 5, b.vx * 0.4, -imp * 0.2);
    if (imp > 5) { addDust(c.px, c.py, rand(-1, 1), -rand(0, 1), rand(4, 9), 25, '170,160,150'); Sfx.tick(); }
    return;
  }
  b.cd = 3;
  const m = b.M, sm = Math.sqrt(m);
  const r = clamp(3 + imp * 1.3 + sm * 0.12, 5, 44);
  const pow = 0.5 + imp * 0.13 + sm * 0.012;
  const sev = clamp(sm * imp / 600, 0, 1.5); // impact severity ~ momentum: big AND fast
  if (sev > 0.25) groundSlam(b, c, imp, sev);
  else carve(c.px, c.py, r, pow, { debris: 0.3, out: 2 + imp * 0.3, vy: -imp * 0.3, frag: 0.3 });
  if (b.vehicle) crumpleBody(b, c.px, c.py, c.nx, c.ny, imp * 1.6);
  else crumbleBody(b, c.px, c.py, r * 0.75, b.vx * 0.5, -imp * 0.3);
  const nd = Math.min(14, 2 + (sm * imp * 0.02) | 0);
  for (let k = 0; k < nd; k++) addDust(c.px + rand(-r, r), c.py - rand(0, 10), rand(-4, 4) * (1 + imp * 0.05), rand(-2, 0), rand(14, 34), rand(60, 130), '155,142,128');
  shakeAt(clamp(sm * imp * 0.012, 1, 18), c.px, c.py);
  if (imp > 7 && m > 300) {
    Sfx.thud(clamp(m / 3000, 0.3, 1));
    shatterGlass(c.px, c.py, r * 2.5 + sm * 0.6);
    const near = fighters.some(f => Math.hypot(f.x - c.px, f.y - c.py) < 700);
    if (near && m > 1500 && imp > 10) { hitstop = Math.max(hitstop, 3); camKick = Math.max(camKick, 0.05); }
    if (m > 1500 && imp > 6) addShockwave(c.px, c.py, 260 + Math.min(300, m / 20), 0.7);
    if (near && m > 1500 && imp > 9 && !b.slowed && game.roundState === 'fight') { b.slowed = true; slowmo = Math.max(slowmo, 20); }
    if (m > 1500) Sfx.rumble(clamp(m / 4000, 0.3, 1));
    smokeBurst(c.px, c.py - 10, Math.min(8, 2 + (sm * 0.1) | 0), r, b.vx, -4, 30);
    for (let k = 0; k < 10; k++) { const s = k % 2 ? 1 : -1; addDust(c.px, c.py - 6, s * rand(4, 9), rand(-0.6, 0), rand(16, 28), rand(50, 90), '170,155,140'); }
  } else Sfx.crumble(clamp(m / 2000, 0.15, 0.8));
  // hard impacts crack big pieces apart
  if (b.vehicle) { if (b.M >= 150 && b.gen < 3 && imp > 9 + b.gen * 3 && b.age > 4) splitVehicle(b, c.px, c.py, imp * 1.3); }
  else if (b.M >= 150 && b.gen < 3 && imp > 5 + b.gen * 2.5 && b.age > 4) splitBody(b, c.px, c.py, imp);
}
// A heavy piece of building slamming down hard: it craters the ground along its whole landing edge,
// throws earth and rock up and out, splits fissures through the ground, and the shockwave staggers fighters.
function groundSlam(b, c, imp, sev) {
  const R = clamp(10 + sev * 30, 10, 52), pow = 1.2 + sev * 1.6;
  const span = Math.max(0, c.x1 - c.x0), n = clamp(Math.ceil(span / (R * 1.1)), 1, 6);
  for (let k = 0; k < n; k++) {
    const x = n === 1 ? c.px : c.x0 + span * (k + 0.5) / n;
    carve(x + rand(-6, 6), c.py + 4, R * rand(0.8, 1.1), pow,
      { push: [b.vx * 0.3, -(4 + imp * 0.6)], debris: 0.5, out: 4 + imp * 0.4, frag: 0.5, settle: 0.85, cracks: false });
  }
  // fissures through the ground, soft soil included, mostly running out sideways and down
  const nf = 2 + Math.round(sev * 4);
  for (let k = 0; k < nf; k++) {
    const side = k % 2 ? 1 : -1, a = side > 0 ? rand(-0.15, 0.9) : Math.PI - rand(-0.15, 0.9);
    const sx = (k % 2 ? c.x1 : c.x0) + side * R * 0.6;
    crackWalk(sx / CELL, (c.py + R * 0.4) / CELL, a, 12 + sev * 40, 0, true);
  }
  terrainDirty = true;
  // rolling shockwave along the ground
  const nd = 14 + (sev * 22) | 0;
  for (let k = 0; k < nd; k++) {
    const s = k % 2 ? 1 : -1;
    addDust((s > 0 ? c.x1 : c.x0), c.py - rand(0, 12), s * rand(3, 8 + 7 * sev), -rand(0, 0.8), rand(16, 30 + 12 * sev), rand(60, 110), '170,155,140');
  }
  smokeBurst(c.px, c.py - 20, 4 + (sev * 6) | 0, Math.max(30, span * 0.5), 0, -4, 34);
  addRing(c.px, c.py, R, R * 4 + span * 0.5, 22, '255,235,210', 3 + 3 * sev);
  shatterGlass(c.px, c.py, 140 + 220 * sev + span * 0.5);
  shakeAt(Math.min(20, 8 + sev * 10), c.px, c.py); { let d = Infinity; for (const f of fighters) d = Math.min(d, Math.hypot(f.x - c.px, f.y - c.py)); if (d < 700) camKick = Math.max(camKick, 0.04 * sev); }
  if (sev > 0.8) hitstop = Math.max(hitstop, 3);
  Sfx.boom(Math.min(1, 0.5 + sev * 0.4)); Sfx.rumble(Math.min(1, sev));
  // the ground shakes fighters off their feet
  const reach = 140 + 220 * sev + span * 0.5;
  for (const f of fighters) {
    if (!f.onGround || f.state === 'launched' || f.state === 'down' || f.ko) continue;
    const d = Math.abs(f.x - c.px);
    if (d > reach || Math.abs(f.y - c.py) > 160) continue;
    const k = 1 - d / reach;
    f.vy = Math.min(f.vy, -(3 + 6 * sev) * k - 1); f.onGround = false;
    if (d < 60 + 90 * sev && f.state !== 'dodge') { // close: staggered and hurt
      hurtEnv(f, 10 * sev * k + 3);
      if (!f.ko) { f.state = 'hitstun'; f.stun = 14 + (12 * sev) | 0; f.t = 0; f.atk = null; f.flashT = 4; }
      f.vx += Math.sign(f.x - c.px || 1) * 5 * k * sev;
    }
  }
}
function splitBody(b, px, py, imp) {
  const cos = Math.cos(b.a), sin = Math.sin(b.a);
  const dx = px - b.x, dy = py - b.y;
  const cqx = dx * cos + dy * sin, cqy = -dx * sin + dy * cos;
  const nl = b.M > 4000 ? 3 : b.M > 1200 ? 2 : 1;
  const lines = [];
  for (let l = 0; l < nl; l++) { const t = rand(0.15, 0.75); lines.push([cqx * t + rand(-8, 8), cqy * t + rand(-8, 8), rand(0, Math.PI)]); }
  const groups = new Map(), gap = [];
  for (let li = 0; li < b.w * b.h; li++) {
    if (!b.data[li] && !(b.pr && (b.pr[li] || b.bk[li]))) continue;
    const qx = (li % b.w) * CELL + 2 - b.ox, qy = ((li / b.w) | 0) * CELL + 2 - b.oy;
    let key = 0, near = false;
    for (let j = 0; j < nl; j++) {
      const [lx0, ly0, ang] = lines[j];
      const s = (qx - lx0) * Math.sin(ang) - (qy - ly0) * Math.cos(ang);
      if (Math.abs(s) < CELL * 0.9) near = true;
      if (s > 0) key |= 1 << j;
    }
    if (near) { gap.push(li); continue; }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(li);
  }
  if (groups.size < 2) return;
  for (const li of gap) {
    if (!b.data[li] || Math.random() > 0.6) continue;
    const qx = (li % b.w) * CELL + 2 - b.ox, qy = ((li / b.w) | 0) * CELL + 2 - b.oy;
    spawnDebris(b.x + qx * cos - qy * sin, b.y + qx * sin + qy * cos, b.data[li], b.sh[li], b.vx + rand(-2, 2), b.vy - rand(0, 3), false, CELL * rand(1, 2));
  }
  for (const g of groups.values()) makeSubBody(b, g, imp, cos, sin);
  b.M = 0;
  Sfx.crumble(1); shakeAt(6, b.x, b.y);
}
function makeSubBody(b, lis, imp, cos, sin) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, solid = 0, sx = 0, sy = 0;
  for (const li of lis) {
    const lx = li % b.w, ly = (li / b.w) | 0;
    if (lx < x0) x0 = lx; if (lx > x1) x1 = lx; if (ly < y0) y0 = ly; if (ly > y1) y1 = ly;
    if (b.data[li]) { solid++; sx += lx * CELL + 2; sy += ly * CELL + 2; }
  }
  if (solid < 10) {
    for (const li of lis) if (b.data[li] && Math.random() < 0.7) {
      const qx = (li % b.w) * CELL + 2 - b.ox, qy = ((li / b.w) | 0) * CELL + 2 - b.oy;
      spawnDebris(b.x + qx * cos - qy * sin, b.y + qx * sin + qy * cos, b.data[li], b.sh[li], b.vx + rand(-2, 2), b.vy - rand(0, 2));
    }
    return;
  }
  sx /= solid; sy /= solid;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8Array(w * h), sh = new Int8Array(w * h);
  const bk = b.pr ? new Uint8Array(w * h) : null, pr = b.pr ? new Uint8Array(w * h) : null, dsh = b.pr ? new Int8Array(w * h) : null;
  const sec = b.sec ? new Uint8Array(w * h) : null;
  for (const li of lis) {
    const nli = (((li / b.w) | 0) - y0) * w + ((li % b.w) - x0);
    data[nli] = b.data[li]; sh[nli] = b.sh[li];
    if (pr) { pr[nli] = b.pr[li]; bk[nli] = b.bk[li]; dsh[nli] = b.dsh[li]; }
    if (sec) sec[nli] = b.sec[li];
  }
  const qx = sx - b.ox, qy = sy - b.oy;
  const X = b.x + qx * cos - qy * sin, Y = b.y + qx * sin + qy * cos;
  const ex = X - b.x, ey = Y - b.y, el = Math.hypot(ex, ey) || 1;
  const sep = rand(0.8, 2.2) * Math.min(1.5, imp / 8);
  const nb = {
    w, h, data, sh, bk, pr, dsh, ox: sx - x0 * CELL, oy: sy - y0 * CELL, a: b.a, x: X, y: Y,
    vx: b.vx - b.av * ey + ex / el * sep, vy: b.vy + b.av * ex + ey / el * sep - rand(0, 1),
    av: b.av + rand(-0.02, 0.02), rest: 0, age: 0, hit: [b.hit[0], b.hit[1]], cd: 8, gen: b.gen + 1, slowed: b.slowed,
    sec, vehicle: b.vehicle, carPaint: b.carPaint, thrownBy: b.thrownBy // pieces of a thrown thing still count as thrown
  };
  rebuildBody(nb);
  bodies.push(nb);
}
function bodyVsFighter(b, f) {
  if (b.car && b.car.drive && carHidden(b)) return;
  if (b.isBoat && Math.hypot(f.vx, f.vy) < 8) return; // you can wade past the boat; you only smash it at speed
  const cx = f.x, cy = f.y - f.h / 2;
  if (Math.abs(cx - b.x) > b.rad + 40 || Math.abs(cy - b.y) > b.rad + 40) return;
  const cos = Math.cos(b.a), sin = Math.sin(b.a);
  let hit = 0;
  for (let y = f.y - f.h + 2; y < f.y; y += CELL) for (let x = f.x - f.w / 2 + 2; x < f.x + f.w / 2; x += CELL) {
    const li = bodyLocal(b, x, y, cos, sin);
    if (li < 0 || !b.data[li]) continue;
    if (b.vehicle) { hit++; continue; } // metal: handled below (it dents rather than vanishes)
    if (Math.random() < 0.5) spawnDebris(x, y, b.data[li], b.sh[li], b.vx + rand(-4, 4), b.vy * rand(0.2, 0.6));
    b.data[li] = 0; hit++;
  }
  if (!hit) return;
  if (b.isBoat || b.boatPiece) {
    const fsp = Math.hypot(f.vx, f.vy);
    f.vx *= 0.9; f.vy *= 0.9;
    rebuildBody(b);
    crumbleBody(b, f.x, f.y - 30, clamp(8 + fsp * 0.7, 10, 50), f.vx * 0.5, f.vy * 0.4 - 2);
    for (let k = 0; k < 14; k++) spawnDecoDebris(f.x + rand(-20, 20), f.y - rand(0, 50), D_WOOD_L, f.vx * rand(0.3, 0.8) + rand(-3, 3), f.vy * rand(0.2, 0.5) - rand(2, 6));
    if (b.inWater) splashWater(f.x, f.y, 30 + fsp, f.vx * 0.3, -6 - fsp * 0.2, 40);
    if (b.M > 120 && fsp > 15 && !b.hit[f.idx]) { b.hit[f.idx] = true; breakBoat(b, f.x, f.y - 30, fsp * 0.4); }
    envSfx(f.x, f.y, () => { Sfx.crumble(clamp(fsp / 30, 0.3, 1)); });
    if (b.M <= 0) return;
  }
  if (b.train && Math.hypot(f.vx, f.vy) > 22) { derailTrain(b, 'DERAILED!'); splitVehicle(b, f.x, f.y - 30, 12); if (b.M <= 0) return; }
  if (b.plane != null || b.wreck || b.train || b.vehicle) {
    const fsp = Math.hypot(f.vx - b.vx, f.vy - b.vy);
    f.vx *= 0.97; f.vy *= 0.97;
    rebuildBody(b);
    if (b.vehicle && fsp > 5 && frame - (b.dentT || -99) > 3) { // dent it, and at speed punch through with the edges peeled back
      b.dentT = frame;
      crumpleBody(b, f.x, f.y - 30, f.vx - b.vx, f.vy - b.vy, fsp);
      if (fsp > 15) crumbleBody(b, f.x, f.y - 30, clamp(6 + fsp * 0.35, 8, 26), f.vx * 0.3, f.vy * 0.3 - 1);
    } else if (!b.vehicle && fsp > 8) crumbleBody(b, f.x, f.y - 30, clamp(10 + fsp * 0.6, 12, 60), f.vx * 0.45, f.vy * 0.45 - 1); // tear a hole on the way through
    if (b.fly && hit > 3 && fsp > 12) {
      if (fsp > 24 && b.M > 500) { breakAircraft(b, f.x, f.y - 30, fsp * 0.35, b.plane === 0 ? 'MAYDAY!' : 'GOING DOWN!'); return; }
      crashAircraft(b, b.plane === 0 ? 'MAYDAY!' : 'GOING DOWN!');
    }
    if (b.M <= 0) return;
  }
  rebuildBody(b);
  const rx = cx - b.x, ry = cy - b.y;
  const vx = b.vx - b.av * ry, vy = b.vy + b.av * rx, sp = Math.hypot(vx, vy);
  if (!b.hit[f.idx] && sp > 3 && f.state !== 'down' && isGuarding(f)) {
    b.hit[f.idx] = true;
    crumbleBody(b, f.x, f.y - 40, 14, vx * 0.3 - (b.x - f.x) * 0.02, vy * 0.3 - 4); // shattered against your guard
    hurtEnv(f, clamp(Math.sqrt(b.M) * sp * 0.01, 1, 8));
    f.vx += vx * 0.35; f.vy = Math.max(f.vy, vy * 0.25); f.guardPush = Math.max(f.guardPush || 0, 18);
    addRing(f.x, f.y - 40, 10, 110, 14, f.skin.aura, 5); addFlash(f.x, f.y - 40, 120, 8, f.skin.aura);
    addText('BRACED!', f.x, f.y - 100, f.skin.aura); addShake(8); Sfx.block(0.8); Sfx.boom(0.5);
    return;
  }
  if (!b.hit[f.idx] && sp > 3 && f.state !== 'down') {
    b.hit[f.idx] = true;
    // crushing damage scales with the falling piece's weight x speed: a chunk stings, a building section is brutal
    if (b.thrownBy != null && b.thrownBy !== f.idx) { // a slab hurled by IWA
      const t = fighters[b.thrownBy];
      applyHit(t, f, { dmg: 60 + Math.min(60, Math.sqrt(b.M) * 2), kbx: vx * 1.1, kby: vy * 0.9 - 6, hs: 9, stun: 30, gb: true, proj: true }, f.x, f.y - 30);
      addText('CRUSHED', f.x, f.y - 90, t.skin.aura);
      return;
    }
    const dmgv = clamp(4 + Math.sqrt(b.M) * sp * 0.07, 4, 70);
    if (f.crushArmor > 0) { hurtEnv(f, dmgv * 0.25); f.vx += vx * 0.15; return; } // just crushed: more rubble only chips you
    envLaunch(f, vx * 0.9, vy * 0.9 + 3, dmgv);
    f.crushArmor = 150;
    if (dmgv > 35) {
      hitFx(f.x, f.y - 30, clamp(dmgv / 250, 0.5, 1), Math.sign(vx) || 1, '255,190,140');
      addText('CRUSHED', f.x, f.y - 90, '255,130,90');
      if (dmgv > 50 && game.roundState === 'fight') slowmo = Math.max(slowmo, 45);
    }
  }
}
function settleBody(b) {
  const cos = Math.cos(b.a), sin = Math.sin(b.a);
  const cs = [[-b.ox, -b.oy], [b.w * CELL - b.ox, -b.oy], [-b.ox, b.h * CELL - b.oy], [b.w * CELL - b.ox, b.h * CELL - b.oy]];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [qx, qy] of cs) {
    const px = b.x + qx * cos - qy * sin, py = b.y + qx * sin + qy * cos;
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  const gx0 = Math.floor(x0 / CELL), gx1 = Math.floor(x1 / CELL);
  const gy0 = Math.max(0, Math.floor(y0 / CELL)), gy1 = Math.min(GH - 1, Math.floor(y1 / CELL));
  for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
    const li = bodyLocal(b, gx * CELL + 2, gy * CELL + 2, cos, sin);
    if (li < 0) continue;
    const i = gy * GW + WX(gx);
    if (b.data[li]) { if (!grid[i]) { if (water[i]) displaceWater(i); grid[i] = b.data[li]; shade[i] = clamp(b.sh[li] - 6, -120, 120); dmg[i] = 60; loose[i] = 1; rubbleActive.add(i); paint(i); prop[i] = 0; } }
    else if (b.pr && !grid[i]) {
      if (b.pr[li] && !prop[i]) prop[i] = b.pr[li];
      if (b.bk[li] && !back[i]) { back[i] = b.bk[li]; dshade[i] = b.dsh[li] - 10; }
      paintDeco(i);
    }
  }
  if (b.M > 200) for (let k = 0; k < 6; k++) addDust(rand(x0, x1), y1 - rand(0, 10), rand(-2, 2), rand(-1, 0), rand(16, 30), rand(60, 100), '150,140,130');
  terrainDirty = true; decoDirty = true; structDirty = true;
}
// a big enough hit snaps a boat into pieces that each float (or sink) on their own
function breakBoat(b, px, py, imp) {
  if (b.M <= 0) return;
  const n0 = bodies.length;
  splitBody(b, px, py, imp);
  for (let k = n0; k < bodies.length; k++) { const q = bodies[k]; q.boatPiece = true; q.av += rand(-0.03, 0.03); q.vy -= rand(1, 3); }
  b.boatPiece = true;
  for (let i = 0; i < 26; i++) spawnDecoDebris(px + rand(-30, 30), py + rand(-20, 20), Math.random() < 0.5 ? D_WOOD_L : D_WOOD_D, rand(-7, 7), rand(-9, -2));
  envSfx(px, py, () => { Sfx.crumble(1); Sfx.boom(0.4); });
}
const wetAt = (x, y) => { const gx = WX(Math.floor(x / CELL)), gy = (y / CELL) | 0; if (gy < 0 || gy >= GH) return false; const i = gy * GW + gx; return !!water[i] && !grid[i]; };
// Everything near the action keeps plain coordinates; anything that has drifted more than half a world
// from the camera (always far off-screen) is moved round by one world width.
function shiftFighter(f, d) {
  f.x += d; if (f.jx != null) f.jx += d;
  const seen = new Set(), mv = (a, both) => { if (!a || seen.has(a)) return; seen.add(a); a[0] += d; if (both && a.length > 2) a[2] += d; };
  if (f.joints) for (const k in f.joints) mv(f.joints[k]);
  if (f.rag) { for (const k in f.rag.p) mv(f.rag.p[k]); for (const k in f.rag.q) mv(f.rag.q[k]); }
  for (const tr of f.trail || []) for (const k in tr.j) mv(tr.j[k]);
  for (const r of f.ribbon || []) mv(r);
  for (const b of f.band || []) mv(b, true);
}
function wrapWorld() {
  const W = WORLD_W;
  if (cam.x >= W || cam.x < 0) { // the camera has gone round: bring the whole scene round with it
    const d = cam.x >= W ? -W : W;
    cam.x += d;
    for (const f of fighters) shiftFighter(f, d);
    for (const b of bodies) b.x += d;
  }
  const lo = cam.x - W / 2, fix = x => x < lo ? W : x >= lo + W ? -W : 0;
  if (fighters.length === 2) { // the two fighters are always the short way round from each other
    const [a, b] = fighters, d0 = fix(a.x); if (d0) shiftFighter(a, d0);
    const d1 = a.x - b.x > W / 2 ? W : b.x - a.x > W / 2 ? -W : 0; if (d1) shiftFighter(b, d1);
  } else for (const f of fighters) { const d = fix(f.x); if (d) shiftFighter(f, d); }
  for (const b of bodies) { const d = fix(b.x); if (d) b.x += d; }
  for (const p of parts) { const d = fix(p.x); if (d) p.x += d; }
  for (const p of projs) { const d = fix(p.x); if (d) p.x += d; }
  for (const t of texts) { const d = fix(t.x); if (d) t.x += d; }
  for (const R of ruptures) { const d = fix(R.x); if (d) R.x += d; }
  for (const H of hazards) { const d = fix(H.x); if (d) { H.x += d; if (H.pts) for (const pt of H.pts) pt[0] += d; if (H.gx != null) H.gx += d / CELL; } }
  for (const c of civs) { const d = fix(c.x); if (d) { c.x += d; if (c.pts) for (const p of c.pts) { p.x += d; p.px += d; } } else if (c.pts) { const d2 = fix(c.pts[2].x); if (d2) for (const p of c.pts) { p.x += d2; p.px += d2; } } }
  for (const b of blood) { const d = fix(b.x); if (d) b.x += d; }
  for (const q of lakeLife.fish) { const d = fix(q.x); if (d) q.x += d; }
}
const fires = new Map(); // burning cell -> frames left
const flammable = i => grid[i] === WOOD || (!grid[i] && (prop[i] > 0 || (back[i] > 0 && back[i] !== D_RUIN && back[i] !== D_TUNNEL && back[i] !== D_TILE)));
function ignite(i, life) { if (i < 0 || i >= N || fires.size > 900 || fires.has(i) || !flammable(i) || water[i]) return; fires.set(i, life || (70 + Math.random() * 130) | 0); }
function igniteArea(x, y, r, chance) {
  const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL), R = Math.ceil(r / CELL);
  for (let yy = gy - R; yy <= gy + R; yy++) for (let xx = gx - R; xx <= gx + R; xx++) if (yy > 0 && yy < GH && Math.random() < chance && (xx - gx) ** 2 + (yy - gy) ** 2 <= R * R) ignite(yy * GW + WX(xx));
}
const SPREAD = [1, -1, -GW, GW, -GW + 1, -GW - 1, -GW * 2];
function updateFires() {
  if (!fires.size) return;
  let burnt = false;
  for (const [i, t] of fires) {
    if (water[i] || water[i - GW] || !flammable(i)) { fires.delete(i); if (water[i] || water[i - GW]) addDust((i % GW) * CELL, ((i / GW) | 0) * CELL, rand(-0.5, 0.5), -rand(0.5, 1.5), rand(6, 12), 50, '230,235,240'); continue; }
    const x = (i % GW) * CELL + 2, y = ((i / GW) | 0) * CELL + 2;
    if (Math.random() < 0.16) addAura(x + rand(-2, 2), y, rand(-0.4, 0.4), -rand(0.6, 2.2), rand(14, 28), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(3, 7));
    if (Math.random() < 0.012) addHaze(x, y - 10, rand(-0.3, 0.3), -rand(0.4, 1.1), rand(10, 20), rand(160, 260), '46,40,40'); // smoke going up
    if (Math.random() < 0.06) ignite(i + SPREAD[(Math.random() * SPREAD.length) | 0]);
    if (t <= 1) { // burnt out
      if (grid[i] === WOOD) { grid[i] = 0; paint(i); terrainDirty = true; structDirty = true; burnt = true; }
      else { if (prop[i]) prop[i] = 0; else if (back[i]) { back[i] = D_RUIN; dshade[i] = -34; } paintDeco(i); decoDirty = true; }
      fires.delete(i);
    } else fires.set(i, t - 1);
  }
  if (burnt) { const xs = [...fires.keys()].map(i => i % GW); if (xs.length) { chX0 = Math.min(chX0, Math.min(...xs)); chX1 = Math.max(chX1, Math.max(...xs)); } }
  if (frame % 8 === 0) for (const fi of fighters) { // standing in a fire sets you alight
    const gx = Math.floor(fi.x / CELL), gy = Math.floor((fi.y - 20) / CELL);
    for (let dy = -6; dy <= 4; dy += 2) for (let dx = -3; dx <= 3; dx += 3) if (fires.has((gy + dy) * GW + WX(gx + dx))) { fi.burn = Math.max(fi.burn || 0, 70); dy = 9; break; }
    if ((fi.burn > 0 || fi.heat > 0.5) && Math.random() < 0.5) igniteArea(fi.x, fi.y - 30, 18, 0.06); // ...and you set things alight
  }
  if (frame % 30 === 0) for (const c of civs) if (c.alive && fires.has(Math.floor((c.y - 10) / CELL) * GW + WX(Math.floor(c.x / CELL)))) killCiv(c, 0, -3, 12);
  if (frame % 50 === 0 && fires.size > 25) { const any = fires.keys().next().value; envSfx((any % GW) * CELL, ((any / GW) | 0) * CELL, () => Sfx.fire()); }
}
function addShockwave(x, y, maxR, strength) {
  if (hazards.filter(h => h.type === 'shock').length > 5) return;
  const glass = [], R = Math.ceil(maxR / CELL), gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
  for (let yy = Math.max(0, gy - R); yy <= Math.min(GH - 1, gy + R); yy++) for (let xx = gx - R; xx <= gx + R; xx++) {
    const i = yy * GW + WX(xx); if (grid[i] !== GLASS) continue;
    const d = Math.hypot(xx - gx, yy - gy) * CELL; if (d <= maxR) glass.push([i, d, xx, yy]);
  }
  glass.sort((p, q) => p[1] - q[1]);
  hazards.push({ type: 'shock', owner: fighters[0], x, y, r: 0, maxR, strength, glass, gi: 0, t: 0, dur: 9999 });
}
function updateLakeLife() {
  const L = lakeLife;
  const cab = lakeInfo && lakeInfo.cabin;
  if (cab && frame % 9 === 0 && solidPt(cab.chim, cab.chimY + 4)) addDust(cab.chim + rand(-3, 3), cab.chimY - 2, rand(-0.3, 0.6), -rand(0.4, 0.9), rand(10, 18), rand(120, 200), '190,190,195');
  // seaweed: torn loose if the bed under it is gone, the water drained, or something tore through it
  if (frame % 20 === 0) for (let k = L.weeds.length - 1; k >= 0; k--) {
    const w = L.weeds[k];
    if (!solidPt(w.x, w.y + 2) || !wetAt(w.x, w.y - 3)) { for (let j = 0; j < 3; j++) spawnDecoDebris(w.x, w.y - rand(0, w.n * 5), D_PLANT, rand(-1, 1), rand(-2, 0)); L.weeds.splice(k, 1); }
  }
  for (const w of L.weeds) {
    w.bend *= 0.95;
    for (const f of fighters) {
      const dx = nearX(w.x, f.x) - f.x, dy = (w.y - w.n * 2.5) - (f.y - 30);
      if (Math.abs(dx) < 50 && Math.abs(dy) < w.n * 3 + 40) {
        const sp = Math.hypot(f.vx, f.vy);
        w.bend += clamp(f.vx * 0.04, -0.3, 0.3); w.bend = clamp(w.bend, -2, 2);
        if (sp > 14 && Math.random() < 0.3) { w.n = Math.max(0, w.n - 3); for (let j = 0; j < 2; j++) spawnDecoDebris(w.x, w.y - w.n * 5, D_PLANT, f.vx * 0.3, rand(-2, 0)); }
      }
    }
  }
  for (let k = L.weeds.length - 1; k >= 0; k--) if (L.weeds[k].n < 2) L.weeds.splice(k, 1);
  // fish: wander, school loosely, dart away from anything big and fast; flop about if stranded
  for (let k = L.fish.length - 1; k >= 0; k--) {
    const f = L.fish[k];
    if (wetAt(f.x, f.y)) {
      f.dry = 0;
      for (const p of fighters) {
        const dx = f.x - p.x, dy = f.y - (p.y - 30), d = Math.hypot(dx, dy) || 1;
        if (d < 170) { f.vx += dx / d * 0.35; f.vy += dy / d * 0.2; f.scared = 50; }
      }
      if (--f.turnT <= 0) { f.turnT = rand(60, 260); f.tx = (Math.random() < 0.7 ? Math.sign(f.tx) || 1 : -Math.sign(f.tx) || 1) * rand(0.3, 1); f.ty = rand(-0.25, 0.25); }
      const sp = f.scared > 0 ? 3 : 1;
      f.vx += (f.tx * sp - f.vx) * 0.04; f.vy += (f.ty - f.vy) * 0.05;
      if (f.scared > 0) f.scared--;
      const lim = f.scared > 0 ? 5 : 1.6; f.vx = clamp(f.vx, -lim, lim); f.vy = clamp(f.vy, -lim * 0.6, lim * 0.6);
      // feel ahead: turn back from rock, banks and the surface
      const ax = f.x + Math.sign(f.vx) * (f.len + 6);
      if (!wetAt(ax, f.y)) { f.vx = -f.vx * 0.7; f.tx = -f.tx; }
      if (!wetAt(f.x, f.y - 8)) f.vy = Math.abs(f.vy) * 0.5 + 0.1;
      if (!wetAt(f.x, f.y + 8)) f.vy = -Math.abs(f.vy) * 0.5 - 0.1;
      f.x += f.vx; f.y += f.vy;
    } else { // out of the water: fall, then flop around
      f.dry++;
      f.vy = Math.min(f.vy + G, 12); f.vx *= 0.98;
      if (solidPt(f.x, f.y + f.vy + 2)) {
        f.vy = 0; f.vx *= 0.6;
        if (f.dry < 700 && Math.random() < 0.06) { f.vy = -rand(2, 4.5); f.vx = rand(-1.5, 1.5); }
        while (solidPt(f.x, f.y + 1) && f.y > 0) f.y -= 1;
      }
      f.x += f.vx; f.y += f.vy;
      if (f.dry > 1400 || f.y > WORLD_H) L.fish.splice(k, 1);
    }
  }
}
function drawLakeLife(z) {
  const L = lakeLife; if (!L.weeds.length && !L.fish.length) return;
  const hw = VW / 2 / z + 60, hh = VH / 2 / z + 60, t = frame / 60;
  ctx.save(); ctx.lineCap = 'round';
  for (const w of L.weeds) {
    const wx = nearX(w.x, cam.x);
    if (Math.abs(wx - cam.x) > hw || Math.abs(w.y - cam.y) > hh + 100) continue;
    ctx.strokeStyle = `rgb(${w.col})`; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(wx, w.y);
    let x = wx, y = w.y;
    for (let i = 1; i <= w.n; i++) {
      const sway = Math.sin(t * 1.4 + w.ph + i * 0.45) * 0.35 + w.bend * 0.5;
      x += Math.sin(sway) * 5 * (i / w.n + 0.3); y -= 5;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (const f of L.fish) {
    if (Math.abs(f.x - cam.x) > hw || Math.abs(f.y - cam.y) > hh) continue;
    const d = f.vx < 0 ? -1 : 1, l = f.len, wag = Math.sin(t * (f.scared > 0 ? 30 : 9) + f.x * 0.1) * (f.dry ? 4 : 2);
    ctx.fillStyle = `rgb(${f.col})`;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, l / 2, l / 5 + 1, f.dry ? Math.sin(t * 9) * 0.6 : 0, 0, 6.2832); ctx.fill();
    ctx.beginPath(); ctx.moveTo(f.x - d * l * 0.4, f.y); ctx.lineTo(f.x - d * l * 0.8, f.y - l / 4 + wag); ctx.lineTo(f.x - d * l * 0.8, f.y + l / 4 + wag); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#111'; ctx.fillRect(f.x + d * l * 0.28 - 1, f.y - 1.5, 2, 2);
  }
  ctx.restore();
}
// ============================================================ civilians
// Ordinary people going about their day on the streets, rooftops and office floors.
// They panic and run when a fight gets close, and anything big enough kills them:
// fighters flying past, falling wreckage, blasts, long falls. Dead ones become ragdolls
// that bleed, stain what they land on, and can come apart on hard enough hits.
let civs = [], blood = [];
const CIV_SHIRTS = ['196,64,60', '62,108,196', '226,196,80', '80,156,92', '232,232,228', '146,92,178', '226,128,52', '74,74,86', '60,170,180'];
const CIV_PANTS = ['44,52,78', '60,60,64', '110,90,64', '30,30,34', '86,96,120'];
const CIV_SKINS = ['242,206,172', '222,172,132', '176,124,88', '122,82,56'];
const CIV_HAIR = ['30,24,20', '86,56,30', '200,170,90', '120,120,120', '20,20,24'];
// ragdoll joints: 0 head, 1 neck, 2 pelvis, 3/4 left elbow/hand, 5/6 right elbow/hand, 7/8 left knee/foot, 9/10 right knee/foot
const CIV_LINKS = [[0, 1, 'skin'], [1, 2, 'shirt'], [1, 3, 'shirt'], [3, 4, 'skin'], [1, 5, 'shirt'], [5, 6, 'skin'], [2, 7, 'pants'], [7, 8, 'pants'], [2, 9, 'pants'], [9, 10, 'pants']];
const CIV_CUTS = [0, 2, 4, 6, 8]; // links that can be severed: head, arms, legs
const pick = a => a[(Math.random() * a.length) | 0];
function spawnCivs() {
  civs = []; blood = [];
  for (let tries = 0; civs.length < Math.round(SET.civs * 0.3) && tries < 400; tries++) {
    const gx = Math.floor(rand(0, GW)), spots = [];
    for (let y = HELL_CEIL + 20; y < GH - 8; y++) {
      const i = y * GW + gx; if (!grid[i] || grid[i - GW] || water[i - GW] || water[i]) continue;
      let ok = true; for (let k = 2; k <= 15; k++) if (grid[i - k * GW] || water[i - k * GW]) { ok = false; break; }
      if (ok) spots.push(y);
    }
    if (!spots.length) continue;
    civs.push({ x: gx * CELL + 2, y: pick(spots) * CELL, vx: 0, vy: 0, dir: Math.random() < 0.5 ? -1 : 1, h: rand(57, 66), speed: rand(0.4, 0.8),
      ph: rand(0, 6.28), fear: 0, idleT: rand(60, 400), idle: false, onGround: true, alive: true, hell: true,
      shirt: pick(['60,20,20', '40,30,30', '90,30,20', '30,22,26']), pants: pick(['30,20,20', '50,40,36']), skin: pick(['196,72,58', '160,50,44', '210,96,70']), hair: pick(['20,10,10', '60,20,10']) });
  }
  const dk = lakeInfo && lakeInfo.dock;
  if (dk && SET.civs >= 1) for (const k of [0, 1]) {
    const x = (dk.end - dk.out * k * 22) * CELL + 2;
    civs.push({ x, y: dk.y * CELL, vx: 0, vy: 0, dir: dk.out, h: rand(58, 64), speed: 0.6, ph: 0, fear: 0, idleT: 1e9, idle: true, onGround: true, alive: true,
      shirt: pick(['70,110,60', '170,60,40', '200,170,90']), pants: pick(CIV_PANTS), skin: pick(CIV_SKINS), hair: pick(CIV_HAIR), fisher: { ph: rand(0, 6), bite: 0 }, hat: true });
  }
  const n = Math.round(SET.civs);
  for (let tries = 0, base = civs.length; civs.length - base < n && tries < n * 60; tries++) { // the city's own 40, on top of hell's
    const gx = 30 + ((Math.random() * (GW - 60)) | 0);
    if (spawnCols.some(c => Math.abs(gx - WX(c)) < 40) || !cityCol(gx)) continue; // city folk: not up the mountain or in the lake
    const spots = [];
    for (let y = 40; y < GH - 8; y++) {
      const i = y * GW + gx;
      if (y >= DEEP_ROW && (y >= HELL_CRUST || back[(y - 5) * GW + gx] !== D_TILE)) continue;
      if (!grid[i] || grid[i] === GLASS || grid[i - GW] || water[i - GW]) continue;
      let ok = true;
      for (let k = 2; k <= 15; k++) if (grid[i - k * GW] || water[i - k * GW]) { ok = false; break; }
      if (ok) spots.push(y);
    }
    if (!spots.length) continue;
    const y = pick(spots);
    civs.push({ x: gx * CELL + 2, y: y * CELL, vx: 0, vy: 0, dir: Math.random() < 0.5 ? -1 : 1, h: rand(57, 66), speed: rand(0.5, 1.0),
      ph: rand(0, 6.28), fear: 0, idleT: rand(60, 400), idle: false, onGround: true, alive: true,
      shirt: pick(CIV_SHIRTS), pants: pick(CIV_PANTS), skin: pick(CIV_SKINS), hair: pick(CIV_HAIR) });
  }
}
// where each joint is for a standing / walking / panicking civilian
function civPose(c) {
  const h = c.h, x = c.x, y = c.y, run = c.fear > 0, moving = Math.abs(c.vx) > 0.15;
  const amp = !moving ? 0 : run ? 0.75 : 0.42, aL = Math.sin(c.ph) * amp, aR = -aL;
  const lean = run ? c.dir * h * 0.06 : 0;
  const hip = [x, y - h * 0.47], neck = [x + lean, y - h * 0.8], head = [x + lean * 1.3, y - h * 0.9];
  const th = h * 0.24, sh = h * 0.24, up = h * 0.17, fo = h * 0.16;
  const leg = a => { const k = [hip[0] + Math.sin(a) * th, hip[1] + Math.cos(a) * th]; return [k, [k[0] + Math.sin(a * 0.4 - 0.05 * c.dir) * sh, k[1] + Math.cos(a * 0.4) * sh]]; };
  let arm;
  if (run) arm = (side, k) => { const A = side * (Math.PI * 0.82 + Math.sin(c.ph * 2 + k) * 0.25); const e = [neck[0] + Math.sin(A) * up, neck[1] + 2 + Math.cos(A) * up]; return [e, [e[0] + Math.sin(A * 0.95) * fo, e[1] + Math.cos(A * 0.95) * fo]]; };
  else arm = (side, k) => { const A = (k ? aL : aR) * 0.8 + side * 0.08; const e = [neck[0] + Math.sin(A) * up, neck[1] + 2 + Math.cos(A) * up]; return [e, [e[0] + Math.sin(A + 0.25 * c.dir) * fo, e[1] + Math.cos(A + 0.25 * c.dir) * fo]]; };
  const [eL, hL] = arm(-1, 0), [eR, hR] = arm(1, 1), [kL, fL] = leg(aL), [kR, fR] = leg(aR);
  return [head, neck, hip, eL, hL, eR, hR, kL, fL, kR, fR];
}
const civBlocked = (x, y, h) => { for (let yy = y - 6; yy > y - h + 4; yy -= 8) if (solidPt(x, yy)) return true; return false; };
function civAlarm(x, y, r) { for (const c of civs) if (c.alive && Math.abs(c.x - x) < r && Math.abs(c.y - y) < r) { c.fear = Math.max(c.fear, 360); c.dir = c.x < x ? -1 : 1; } }
function bleed(x, y, vx, vy, n) {
  if (SET.gore < 0.5) return;
  for (let k = 0; k < n && blood.length < 2600; k++) blood.push({ x, y, vx: vx + rand(-3, 3), vy: vy + rand(-4, 1.5), r: Math.random() < 0.2 ? 2 : 1 });
}
// a big hit: blood sprays out of the victim along the blow in a cone, a fine red mist hangs for a moment,
// and whatever wall or floor is right behind them gets splattered
function bloodSpray(x, y, dx, dy, power) {
  if (SET.gore < 0.5) return;
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const n = Math.round(clamp(power * 0.18, 6, 110)), sp = clamp(3 + power * 0.012, 4, 16);
  for (let k = 0; k < n && blood.length < 2600; k++) {
    const a = rand(-0.55, 0.55), v = sp * rand(0.35, 1.15), c = Math.cos(a), sn = Math.sin(a);
    const ux = dx * c - dy * sn, uy = dx * sn + dy * c;
    blood.push({ x: x + rand(-4, 4), y: y + rand(-4, 4), vx: ux * v, vy: uy * v - rand(0, 2), r: Math.random() < 0.3 ? 2 : 1 });
  }
  for (let k = 0; k < Math.min(8, 2 + power / 120); k++) addDust(x + rand(-6, 6), y + rand(-6, 6), dx * rand(1, 3) + rand(-1, 1), dy * rand(1, 3) + rand(-1, 0.5), rand(6, 14), rand(18, 34), '140,10,16');
  splatter(x, y, dx, dy, power);
}
// cast along the blow: the first wall / floor (or back wall) within reach gets a splash pattern
function splatter(x, y, dx, dy, power) {
  const reach = clamp(10 + power * 0.06, 12, 60); // cells
  for (let d = 2; d < reach; d++) {
    const gx = WX(Math.floor((x + dx * d * CELL) / CELL)), gy = Math.floor((y + dy * d * CELL) / CELL);
    if (gy < 0 || gy >= GH) return;
    const i = gy * GW + gx;
    if (grid[i] || (back[i] && d > 4 && !prop[i])) {
      const R = clamp(2 + power / 90, 2, 7) * (1 - d / reach * 0.5), solid = !!grid[i];
      for (let k = 0; k < R * R * 3; k++) {
        const a = Math.random() * 6.283, r = R * Math.sqrt(Math.random()) * (Math.random() < 0.15 ? 1.8 : 1); // a blob with flung droplets
        const qx = WX(gx + Math.round(Math.cos(a) * r - dx * (solid ? 1 : 0))), qy = gy + Math.round(Math.sin(a) * r - dy * (solid ? 1 : 0));
        if (qy < 0 || qy >= GH) continue;
        const q = qy * GW + qx, add = 70 + (r < R * 0.6 ? 90 : 0);
        if (grid[q]) { stain[q] = Math.min(235, stain[q] + add); paint(q); terrainDirty = true; }
        else if (back[q] && !prop[q]) { stain[q] = Math.min(225, stain[q] + add); paintDeco(q); decoDirty = true; }
      }
      // runs: a few drips crawl down from the splash
      if (solid || back[i]) for (let k = 0; k < Math.min(5, 1 + power / 150); k++) drips.push({ x: gx + Math.round(rand(-R, R)), y: gy, n: Math.round(rand(3, 6 + power / 60)), t: Math.round(rand(0, 20)) });
      return;
    }
  }
}
let drips = [];
function updateDrips() {
  for (let k = drips.length - 1; k >= 0; k--) {
    const d = drips[k];
    if (d.t-- > 0) continue;
    d.t = 4;
    d.y++; d.n--;
    const x = WX(d.x), i = d.y * GW + x;
    if (d.n <= 0 || d.y >= GH) { drips.splice(k, 1); continue; }
    if (grid[i]) { stain[i] = Math.min(235, stain[i] + 60); paint(i); terrainDirty = true; }
    else if (back[i] && !prop[i]) { stain[i] = Math.min(225, stain[i] + 70); paintDeco(i); decoDirty = true; }
    else { drips.splice(k, 1); bleed(x * CELL + 2, d.y * CELL, 0, 0.5, 1); }
  }
}
// turn a living civilian into a ragdoll; sev decides how violently (and whether limbs come off)
function killCiv(c, vx, vy, sev) {
  if (!c.alive) return;
  c.alive = false; roundStats.civs++;
  const P = civPose(c);
  c.pts = P.map(([x, y]) => ({ x, y, px: x - vx - rand(-1, 1), py: y - vy - rand(-1, 1) }));
  c.len = CIV_LINKS.map(([a, b]) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]));
  c.cut = CIV_LINKS.map(() => false);
  c.bleeds = []; c.sleep = 0;
  // spin: the top half goes one way, the feet the other
  const spin = clamp(vx * 0.08, -1.5, 1.5);
  c.pts[0].px += spin; c.pts[1].px += spin * 0.6; c.pts[8].px -= spin; c.pts[10].px -= spin;
  const cx = c.x, cy = c.y - c.h * 0.5;
  bleed(cx, cy, vx * 0.4, vy * 0.4, Math.round(clamp(sev * 1.2, 8, 60)));
  c.bleeds.push({ i: 2, t: 120 });
  if (sev > 22) dismember(c, Math.min(5, 1 + Math.floor((sev - 22) / 10)), vx, vy);
  envSfx(cx, cy, () => Sfx.splat(clamp(sev / 40, 0.2, 1)));
}
function dismember(c, n, vx, vy) {
  if (SET.gore < 0.5 || !c.pts) return;
  const left = CIV_CUTS.filter(k => !c.cut[k]);
  for (let j = 0; j < n && left.length; j++) {
    const k = left.splice((Math.random() * left.length) | 0, 1)[0];
    c.cut[k] = true;
    const [a, b] = CIV_LINKS[k], body = k === 0 ? b : a, part = k === 0 ? a : b;
    const fly = c.pts[part], ex = rand(-4, 4), ey = rand(1, 5);
    fly.px -= vx * 0.3 + ex; fly.py -= vy * 0.3 - ey; // the limb (or head) flies off
    if (k > 0) { const q = c.pts[CIV_LINKS[k + 1][1]]; q.px -= vx * 0.3 + ex; q.py -= vy * 0.3 - ey; } // its hand / foot goes with it
    const pb = c.pts[body];
    bleed(pb.x, pb.y, vx * 0.3, vy * 0.3 - 2, 18);
    c.bleeds.push({ i: body, t: 200 }, { i: part, t: 90 });
  }
}
// something hit an already-dead body: shove it, and on a big hit, tear it apart further
function hitCorpse(c, vx, vy, sev, x, y) {
  c.sleep = 0;
  for (const p of c.pts) { const d = Math.hypot(p.x - x, p.y - y); if (d < 60) { const k = 1 - d / 60; p.px -= vx * k; p.py -= vy * k; } }
  if (sev > 26) dismember(c, 1 + Math.floor((sev - 26) / 14), vx, vy);
  if (sev > 10) bleed(c.pts[2].x, c.pts[2].y, vx * 0.3, vy * 0.3, Math.round(sev * 0.4));
}
function civBlast(cx, cy, r, power, vx, vy) {
  civAlarm(cx, cy, r * 8 + 200);
  const R = r * 1.4 + 20;
  for (const c of civs) {
    const x = c.alive ? c.x : c.pts[2].x, y = c.alive ? c.y - c.h * 0.5 : c.pts[2].y;
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
    if (d > R) continue;
    const k = (1 - d / R) * Math.min(4, power), ux = dx / (d || 1), uy = dy / (d || 1);
    const ivx = ux * k * 7 + vx * 0.4, ivy = uy * k * 7 + vy * 0.4 - k * 3, sev = k * 14;
    if (c.alive) { if (sev > 4) killCiv(c, ivx, ivy, sev); }
    else hitCorpse(c, ivx, ivy, sev, cx, cy);
  }
}
function updateCivs() {
  fighterBleed();
  updateDrips();
  const loud = fighters.filter(f => f.state !== 'free' || Math.hypot(f.vx, f.vy) > 7);
  for (const c of civs) {
    if (c.alive) updateLivingCiv(c, loud); else updateRagdoll(c);
  }
  // blood drops: fall, soak into whatever they hit, smear onto walls they fly past
  let soaked = false;
  for (let k = blood.length - 1; k >= 0; k--) {
    const b = blood[k];
    b.vy = Math.min(b.vy + G * 0.8, 16); b.vx *= 0.99;
    const nx = b.x + b.vx, ny = b.y + b.vy, gx = (nx / CELL) | 0, gy = (ny / CELL) | 0;
    if (gy >= GH) { blood.splice(k, 1); continue; }
    if (gy < 0) { b.x = nx; b.y = ny; continue; }
    const i = gy * GW + WX(gx);
    if (water[i]) { blood.splice(k, 1); continue; }
    if (grid[i]) {
      const j = ((b.y / CELL) | 0) * GW + WX((b.x / CELL) | 0);
      for (const q of [i, i - GW, j]) if (q >= 0 && q < N && grid[q]) { stain[q] = Math.min(235, stain[q] + 70); paint(q); }
      if (b.r > 1 && Math.abs(b.vx) + Math.abs(b.vy) > 9) for (const q of [i - 1, i + 1, i - GW - 1, i - GW + 1]) if (q >= 0 && q < N && grid[q]) { stain[q] = Math.min(235, stain[q] + 45); paint(q); }
      if (Math.random() < 0.5 && gx + 1 < GW && grid[i + 1]) { stain[i + 1] = Math.min(235, stain[i + 1] + 40); paint(i + 1); }
      soaked = true; blood.splice(k, 1); continue;
    }
    if (back[i] && !prop[i] && Math.random() < 0.05) { stain[i] = Math.min(220, stain[i] + 80); paintDeco(i); decoDirty = true; blood.splice(k, 1); continue; }
    b.x = nx; b.y = ny;
  }
  if (soaked) terrainDirty = true;
}
function updateLivingCiv(c, loud) {
  // fear: a fight nearby sends everyone running away from it
  let near = null, nd = 1e9;
  for (const f of fighters) { const d = Math.hypot(f.x - c.x, f.y - c.y); if (d < nd) { nd = d; near = f; } }
  if (near && nd < 380 && loud.length) { c.fear = Math.max(c.fear, 240); c.dir = c.x < near.x ? -1 : 1; }
  if (c.fear > 0) c.fear--;
  const run = c.fear > 0;
  if (c.fisher && run) c.fisher = null; // drops the rod and legs it
  if (c.fisher) { c.idle = true; c.dir = lakeInfo.dock.out; c.idleT = 1e9; }
  if (!run && --c.idleT <= 0) { c.idle = Math.random() < 0.35; if (!c.idle && Math.random() < 0.5) c.dir = -c.dir; c.idleT = rand(80, 420); }
  // killed by anything big and fast
  for (const f of fighters) {
    if (Math.abs(f.x - c.x) > 26 || f.y < c.y - c.h - 4 || f.y - f.h > c.y + 2) continue;
    const sp = Math.hypot(f.vx, f.vy), att = f.state === 'attack' || f.state === 'rush' || f.state === 'dash' || f.state === 'launched' || f.state === 'pursue';
    if (sp > 10 || (att && sp > 4)) { killCiv(c, f.vx * 0.9, f.vy * 0.9 - 3, sp * 1.3); return; }
  }
  for (const p of projs) if (Math.abs(p.x - c.x) < (p.r || 10) + 12 && p.y > c.y - c.h - (p.r || 10) && p.y < c.y + (p.r || 10)) { killCiv(c, (p.vx || 0) * 0.6, (p.vy || 0) * 0.6 - 4, 30); return; }
  for (const b of bodies) {
    if (b.M < 6 || Math.abs(b.x - c.x) > b.rad + 12 || Math.abs(b.y - (c.y - c.h / 2)) > b.rad + c.h / 2 + 8) continue;
    if (b.car && b.car.drive && carHidden(b)) continue;
    const sp = Math.hypot(b.vx, b.vy) + Math.abs(b.av) * b.rad;
    if (sp < 2.2) continue;
    const cos = Math.cos(b.a), sin = Math.sin(b.a);
    for (const yy of [c.y - 6, c.y - c.h * 0.5, c.y - c.h + 6]) {
      const li = bodyLocal(b, c.x, yy, cos, sin);
      if (li >= 0 && b.data[li]) { killCiv(c, b.vx * 1.1, b.vy * 1.1, Math.sqrt(b.M) * sp * 0.25); return; }
    }
  }
  if (solidPt(c.x, c.y - c.h * 0.55) && solidPt(c.x, c.y - c.h + 4)) { killCiv(c, 0, 0, 14); return; } // buried / crushed in place
  // walking
  const inWater = wetAt(c.x, c.y - c.h * 0.4);
  if (inWater && c.y > HELL_CEIL * CELL) { killCiv(c, 0, -8, 18); return; }
  const target = c.idle && !run ? 0 : c.dir * (run ? 3.2 : c.speed) * (inWater ? 0.4 : 1);
  if (c.onGround || inWater) c.vx += (target - c.vx) * 0.2;
  c.ph += Math.abs(c.vx) * 0.11;
  if (inWater) { c.vy = c.vy * 0.85 + (wetAt(c.x, c.y - c.h * 0.8) ? -0.6 : 0.3); }
  else c.vy = Math.min(c.vy + G, 22);
  let nx = c.x + c.vx;
  if (civBlocked(nx + Math.sign(c.vx) * 5, c.y, c.h)) {
    let up = 1; while (up <= 3 && civBlocked(nx + Math.sign(c.vx) * 5, c.y - up * CELL, c.h)) up++;
    if (up <= 3 && (c.onGround || inWater)) c.y -= up * CELL;
    else { nx = c.x; c.vx = 0; if (!run || Math.random() < 0.02) c.dir = -c.dir; }
  }
  // calm people don't walk off ledges or into the lake, and don't wander off up the mountain
  if (!run && c.onGround && !inWater && !c.fisher && !c.hell && !cityCol(WX(Math.floor((nx + c.dir * 10) / CELL)))) { c.dir = -c.dir; c.vx = 0; nx = c.x; }
  if (!run && c.onGround && !inWater) {
    const ax = nx + c.dir * 10;
    let drop = 0; while (drop < 10 && !solidPt(ax, c.y + 2 + drop * CELL)) drop++;
    if (drop >= 10 || wetAt(ax, c.y + 2)) { c.dir = -c.dir; c.vx = 0; nx = c.x; }
  }
  c.x = nx;
  let ny = c.y + c.vy;
  if (c.vy >= 0 && solidPt(c.x, ny)) {
    if (c.vy > 17) { c.y = ny - 2; killCiv(c, c.vx, -c.vy * 0.2, c.vy * 1.2); return; } // a long fall
    while (solidPt(c.x, ny - 1) && ny > c.y - 12) ny -= 1;
    c.vy = 0; c.onGround = true;
  } else {
    if (c.vy < 0 && solidPt(c.x, ny - c.h)) { c.vy = 0; ny = c.y; }
    c.onGround = solidPt(c.x, ny + 2);
  }
  c.y = ny;
  if (c.y > WORLD_H) c.y = WORLD_H - 10;
}
function updateRagdoll(c) {
  for (const bl of c.bleeds) if (bl.t > 0) { bl.t--; if (Math.random() < 0.35) { const p = c.pts[bl.i]; bleed(p.x, p.y, (p.x - p.px) * 0.5, (p.y - p.py) * 0.5 - 0.5, 1); } }
  // a sleeping body wakes when the ground goes or something hits it
  if (c.sleep > 60) {
    if (frame % 20 === 0 && !solidPt(c.pts[2].x, c.pts[2].y + 6) && !solidPt(c.pts[8].x, c.pts[8].y + 4)) c.sleep = 0;
    else { civHits(c); return; }
  }
  let moving = 0;
  for (const p of c.pts) {
    let vx = (p.x - p.px) * 0.99, vy = (p.y - p.py) * 0.99 + G;
    if (wetAt(p.x, p.y)) { vx *= 0.9; vy = vy * 0.85 - G * 1.05; } // bodies float
    vx = clamp(vx, -40, 40); vy = clamp(vy, -40, 40);
    let nx = p.x + vx, ny = p.y + vy;
    if (solidPt(nx, p.y)) { nx = p.x; vx *= -0.3; }
    if (solidPt(nx, ny)) { ny = p.y; vy *= -0.25; vx *= 0.6; }
    p.x = nx; p.y = ny; p.px = nx - vx; p.py = ny - vy;
    moving = Math.max(moving, Math.abs(vx) + Math.abs(vy));
  }
  for (let it = 0; it < 3; it++) for (let k = 0; k < CIV_LINKS.length; k++) {
    if (c.cut[k]) continue;
    const a = c.pts[CIV_LINKS[k][0]], b = c.pts[CIV_LINKS[k][1]];
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, diff = (d - c.len[k]) / d * 0.5;
    a.x += dx * diff; a.y += dy * diff; b.x -= dx * diff; b.y -= dy * diff;
  }
  c.sleep = moving < 0.9 ? c.sleep + 1 : 0;
  if (c.pts[2].y > WORLD_H) for (const p of c.pts) { p.y = WORLD_H - 10; p.py = p.y; }
  civHits(c);
}
// dead bodies still get knocked around by fighters and wreckage
function civHits(c) {
  const P = c.pts[2];
  if (c.thrownBy != null) {
    const sp = Math.hypot(P.x - P.px, P.y - P.py), t = fighters[c.thrownBy];
    for (const fi of fighters) if (fi.idx !== c.thrownBy && sp > 8 && canHit(fi) && Math.abs(fi.x - P.x) < 30 && P.y > fi.y - fi.h - 10 && P.y < fi.y + 10) { applyHit(t, fi, { dmg: 40, kbx: (P.x - P.px) * 0.8, kby: (P.y - P.py) * 0.6 - 4, hs: 6, stun: 24, proj: true }, P.x, P.y); c.thrownBy = null; addText('HUMAN MISSILE', P.x, P.y - 60, '255,200,140'); }
    if (sp < 3) c.thrownBy = null;
  }
  for (const f of fighters) {
    const sp = Math.hypot(f.vx, f.vy);
    if (sp > 4 && Math.abs(f.x - P.x) < 30 && P.y > f.y - f.h - 10 && P.y < f.y + 10) hitCorpse(c, f.vx * 0.8, f.vy * 0.8 - 2, sp, f.x, f.y - 30);
  }
  if (frame % 2) return;
  for (const b of bodies) {
    if (b.M < 6 || Math.abs(b.x - P.x) > b.rad + 10 || Math.abs(b.y - P.y) > b.rad + 10) continue;
    const sp = Math.hypot(b.vx, b.vy) + Math.abs(b.av) * b.rad;
    if (sp < 3) continue;
    const li = bodyLocal(b, P.x, P.y, Math.cos(b.a), Math.sin(b.a));
    if (li >= 0 && b.data[li]) { hitCorpse(c, b.vx, b.vy, Math.sqrt(b.M) * sp * 0.2, P.x, P.y); break; }
  }
}
function drawCivBody(P, c, outline) {
  const sc = c.h / 62, O = outline ? 2.6 : 0, cut = k => c.cut && c.cut[k];
  const col = v => outline ? '#14111a' : `rgb(${v})`;
  const seg = (a, b, w, v) => { ctx.strokeStyle = col(v); ctx.lineWidth = w * sc + O; ctx.beginPath(); ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); ctx.stroke(); };
  const sleeve = c.shirt, dark = v => v.split(',').map(n => Math.round(n * 0.78)).join(',');
  // far arm and leg in a slightly darker shade, then the torso, then the near limbs
  if (!cut(2)) { seg(1, 3, 4.6, dark(sleeve)); seg(3, 4, 3.8, dark(c.skin)); } else seg(3, 4, 3.8, dark(c.skin));
  if (!cut(6)) { seg(2, 7, 6, dark(c.pants)); } seg(7, 8, 5.2, dark(c.pants));
  // torso: shoulders a bit wider than the hips
  const [nx, ny] = P[1], [hx, hy] = P[2], dx = nx - hx, dy = ny - hy, l = Math.hypot(dx, dy) || 1, px = -dy / l, py = dx / l;
  const sw = 6.2 * sc + O / 2, hw = 5 * sc + O / 2;
  ctx.fillStyle = col(c.shirt);
  ctx.beginPath(); ctx.moveTo(nx + px * sw, ny + py * sw); ctx.lineTo(nx - px * sw, ny - py * sw); ctx.lineTo(hx - px * hw, hy - py * hw); ctx.lineTo(hx + px * hw, hy + py * hw); ctx.closePath(); ctx.fill();
  if (!outline) { ctx.strokeStyle = `rgb(${c.pants})`; ctx.lineWidth = 2.4 * sc; ctx.beginPath(); ctx.moveTo(hx - px * hw, hy - py * hw); ctx.lineTo(hx + px * hw, hy + py * hw); ctx.stroke(); } // waistband
  if (!cut(0)) seg(0, 1, 3.2, c.skin);
  if (!cut(8)) { seg(2, 9, 6, c.pants); } seg(9, 10, 5.2, c.pants);
  if (!cut(4)) { seg(1, 5, 4.6, sleeve); } seg(5, 6, 3.8, c.skin);
  // shoes
  for (const k of [8, 10]) { ctx.fillStyle = outline ? '#14111a' : '#2a2420'; ctx.beginPath(); ctx.arc(P[k][0], P[k][1], 2.8 * sc + O / 2, 0, 6.2832); ctx.fill(); }
  // head
  const hr = 6.6 * sc, [qx, qy] = P[0];
  ctx.fillStyle = col(c.skin); ctx.beginPath(); ctx.arc(qx, qy, hr + O / 2, 0, 6.2832); ctx.fill();
  if (!outline) { ctx.fillStyle = `rgb(${c.hair})`; ctx.beginPath(); ctx.arc(qx, qy - 0.6, hr, Math.PI * 1.02, Math.PI * 1.98); ctx.fill(); }
}
function drawCivs(z) {
  const hw = VW / 2 / z + 80, hh = VH / 2 / z + 80;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const c of civs) {
    const P = c.alive ? civPose(c) : c.pts.map(p => [p.x, p.y]);
    if (Math.abs(P[2][0] - cam.x) > hw + 200 || Math.abs(P[2][1] - cam.y) > hh + 200) continue;
    drawCivBody(P, c, true); drawCivBody(P, c, false);
    if (c.alive && c.hat) { const [hx, hy] = P[0], r = c.h * 0.085; ctx.fillStyle = 'rgb(200,180,120)'; ctx.fillRect(hx - r * 1.9, hy - r * 0.9, r * 3.8, 2); ctx.fillRect(hx - r, hy - r * 1.9, r * 2, r); }
    if (c.alive && c.fisher) {
      const [hx, hy] = P[6], d = c.dir, t = frame / 60, F = c.fisher;
      const tipX = hx + d * 46, tipY = hy - 34 + Math.sin(t * 1.3 + F.ph) * 2;
      ctx.strokeStyle = 'rgb(90,60,30)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(hx - d * 6, hy + 4); ctx.lineTo(tipX, tipY); ctx.stroke();
      const wy = lakeInfo.level * CELL + 2, bx = tipX + d * 34, by = wy + Math.sin(t * 2 + F.ph) * 1.5 + (Math.sin(t * 0.7 + F.ph) > 0.93 ? 4 : 0);
      ctx.strokeStyle = 'rgba(230,230,230,0.6)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.quadraticCurveTo(tipX + d * 20, (tipY + by) / 2 + 12, bx, by); ctx.stroke();
      ctx.fillStyle = '#e23'; ctx.beginPath(); ctx.arc(bx, by, 2.4, 0, 6.2832); ctx.fill();
    }
    if (c.cut && SET.gore >= 0.5) { // stumps
      ctx.fillStyle = 'rgb(150,14,20)';
      for (let k = 0; k < CIV_LINKS.length; k++) if (c.cut[k]) for (const j of CIV_LINKS[k].slice(0, 2)) { ctx.beginPath(); ctx.arc(P[j][0], P[j][1], 2.8, 0, 6.2832); ctx.fill(); }
    }
  }
  ctx.fillStyle = 'rgb(150,12,18)';
  for (const b of blood) if (Math.abs(b.x - cam.x) < hw && Math.abs(b.y - cam.y) < hh) ctx.fillRect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
  ctx.restore();
}
// ---------- fighters show the beating they've taken: bruises first, then cuts, then blood everywhere
function drawWounds(f) {
  const hurt = clamp(1 - f.hp / f.maxHp, 0, 1);
  if (hurt < 0.15 || !f.joints) return;
  const J = f.joints, gore = SET.gore >= 0.5, fc = f.facing;
  const along = (a, b, t, off) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [a[0] + dx * t - dy / l * off * fc, a[1] + dy * t + dx / l * off * fc]; };
  const blot = (p, r, col, rot = 0.4) => { ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(p[0], p[1], r, r * 0.72, rot, 0, 6.2832); ctx.fill(); };
  const line = (a, b, w, col) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
  const bruise = a => `rgba(84,36,84,${a})`, red = a => `rgba(150,8,16,${a})`;
  const hd = J.head;
  ctx.save(); ctx.lineCap = 'round';
  // bruising
  blot(along(J.hip, J.sh, 0.72, 4), 4, bruise(Math.min(0.55, (hurt - 0.15) * 2.5)));
  if (hurt > 0.3) blot([hd[0] + fc * 2, hd[1] + 2.8], 2.8, bruise(0.6));
  if (hurt > 0.35) blot(along(J.hip, J.sh, 0.32, -5), 4.5, bruise(0.5));
  if (hurt > 0.45) blot(along(J.kF, J.fF, 0.35, 0), 3, bruise(0.55));
  if (hurt > 0.55) blot([hd[0] + fc * 3.6, hd[1] - 1], 2.3, 'rgba(36,16,36,0.8)'); // black eye
  if (gore) {
    if (hurt > 0.4) { // split brow, blood running down the face
      line([hd[0] - fc, hd[1] - 5], [hd[0] + fc * 4, hd[1] - 3.4], 1.6, red(0.95));
      line([hd[0] + fc * 3, hd[1] - 3.5], [hd[0] + fc * 3.3, hd[1] + 2 + (hurt - 0.4) * 12], 1.5, red(0.85));
    }
    if (hurt > 0.5) { // gash across the chest, bleeding down
      const p = along(J.hip, J.sh, 0.62, 2);
      line([p[0] - 3.5, p[1] - 2], [p[0] + 3.5, p[1] + 2], 2.2, red(0.95));
      line(p, [p[0] + 0.5, p[1] + 5 + (hurt - 0.5) * 26], 1.7, red(0.75));
    }
    if (hurt > 0.6) { blot(along(J.eF, J.hF, 0.5, 0), 2.5, red(0.85)); blot(along(J.kF, J.fF, 0.25, 0), 2.7, red(0.8)); blot([hd[0] - fc * 2, hd[1] + 3.5], 2.2, red(0.7)); }
    if (hurt > 0.72) { blot(along(J.hip, J.sh, 0.2, 3), 5.5, red(0.55)); blot(along(J.hip, J.kB, 0.45, 0), 3.2, red(0.7)); blot(along(J.sh, J.eB, 0.5, 0), 3, red(0.8)); }
    if (hurt > 0.85) { blot(along(J.hip, J.sh, 0.85, -3), 6, red(0.6)); blot([hd[0], hd[1] - 3], 4.5, red(0.55)); blot(along(J.kB, J.fB, 0.5, 0), 3, red(0.8)); }
  }
  ctx.restore();
}
// badly hurt fighters drip blood (more when they're moving fast)
function fighterBleed() {
  if (SET.gore < 0.5) return;
  for (const f of fighters) {
    const hurt = 1 - f.hp / f.maxHp;
    if (hurt < 0.35 || f.hp <= 0 || !f.joints) continue;
    const sp = Math.hypot(f.vx, f.vy);
    if (Math.random() < (hurt - 0.35) * 0.55 * (1 + sp * 0.08)) {
      const p = Math.random() < 0.5 ? f.joints.head : f.joints.sh;
      bleed(p[0] + rand(-3, 3), p[1] + rand(0, 6), f.vx * 0.6, f.vy * 0.6, 1 + (hurt > 0.6 && Math.random() < 0.4 ? 1 : 0));
    }
    // nearly dead: the wound pulses out in spurts
    if (hurt > 0.7 && (f.spurtT = (f.spurtT || 0) - 1) <= 0) {
      f.spurtT = Math.round(rand(26, 60) * (1.3 - hurt * 0.5));
      const p = f.joints.sh, dir = Math.random() < 0.5 ? -1 : 1;
      for (let k = 0; k < 3 + Math.round(hurt * 6) && blood.length < 2600; k++) blood.push({ x: p[0], y: p[1] + 4, vx: f.vx * 0.6 + dir * rand(1.5, 4), vy: f.vy * 0.6 - rand(1.5, 4.5), r: Math.random() < 0.4 ? 2 : 1 });
    }
  }
}
// ============================================================ underground
// A metro line runs under the whole map (with two stations and stairs up to the street),
// some caves glitter with crystals, sealed gas pockets wait to be cracked open, water mains
// run under the streets, and somewhere deep down there's an old bunker and a T-rex.
let caveList = [], subway = null, crystals = [], gasPockets = [], fossilFound = false, trainT = 600, trainDir = 1;
function stampDisk(cx, cy, r, m) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.3) setRaw(x, y, m); }
function stampLine(x0, y0, x1, y1, w, m) { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); for (let k = 0; k <= n; k++) stampDisk(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, w / 2, m); }
const ugClear = (x, y) => { if (x < 0 || x >= GW || y < 0 || y >= GH) return; const i = y * GW + x; grid[i] = 0; prop[i] = 0; };
const ugBack = (x, y, d, sh = 0) => { if (x < 0 || x >= GW || y < 0 || y >= GH) return; const i = y * GW + x; back[i] = d; dshade[i] = sh; };
const cityCol = x => !(lakeInfo && x > lakeInfo.x0 - 40 && x < lakeInfo.x1 + 40) && !(mountainInfo && x > mountainInfo.x0 - 40 && x < mountainInfo.x1 + 40);
function buildUnderground() {
  crystals = []; gasPockets = []; fossilFound = false; trainT = Math.floor(rand(300, 700)); trainDir = Math.random() < 0.5 ? 1 : -1;
  const rail = GROUND_ROW + 118, top = rail - 34;
  subway = { rail, top, stations: [] };
  // --- the tunnel: concrete lining, a steel rail, grimy walls with lamps and cables
  for (let x = 0; x < GW; x++) {
    for (let y = top; y < rail; y++) { ugClear(x, y); ugBack(x, y, D_TUNNEL, ((x * 7 + y * 3) % 9) - 4); }
    for (let y = top - 3; y < top; y++) setRaw(x, y, CONCRETE);
    setRaw(x, rail, METAL); for (let y = rail + 1; y < rail + 4; y++) setRaw(x, y, CONCRETE); // one unbroken loop of track
    ugBack(x, top + 6, D_METAL, -20);
    if (x % 48 < 3) for (let y = top + 1; y < top + 3; y++) ugBack(x, y, D_LAMP);
  }
  // --- stations: a tall tiled hall with a hanging mezzanine above the tracks and stairs up to the street
  const SW = 100;
  for (let tries = 0; tries < 300 && subway.stations.length < 2; tries++) {
    const sx = Math.floor(rand(60, GW - SW - 260));
    // the hall is deep underground; only the street exit (where the stairs come up) needs open ground
    const ex0 = sx + SW - 18 + 2 * (rail - 36 - surf[sx + SW]);
    let ok = ex0 < GW - 30 && !subway.stations.some(t => Math.abs(sx - t) < SW + 260);
    for (let x = sx - 10; x < ex0 + 10 && ok; x++) if (!cityCol(x)) ok = false;
    for (let x = ex0 - 44; x < ex0 + 10 && ok; x++) if (spawnCols.some(c => Math.abs(x - c) < 30)) ok = false;
    if (!ok) continue;
    subway.stations.push(sx);
    const htop = rail - 62, mz = rail - 36;
    for (let x = sx; x < sx + SW; x++) {
      for (let y = htop; y < rail; y++) { ugClear(x, y); ugBack(x, y, D_TILE, ((x + y) % 6 === 0 ? -14 : 0) + ((x % 12 === 0 || y % 8 === 0) ? -8 : 0)); }
      for (let y = htop - 3; y < htop; y++) setRaw(x, y, CONCRETE);
      if (x >= sx + 14 && x < sx + SW - 14) for (let y = mz; y < mz + 3; y++) setRaw(x, y, CONCRETE);       // mezzanine
      if (x >= sx + 14 && x < sx + SW - 14 && (x - sx) % 18 === 0) for (let y = htop; y < mz; y++) setRaw(x, y, METAL); // hangers
      if ((x - sx) % 24 < 3) for (let y = htop + 1; y < htop + 3; y++) ugBack(x, y, D_LAMP);
    }
    for (const wx of [sx - 3, sx - 2, sx - 1, sx + SW, sx + SW + 1, sx + SW + 2]) for (let y = htop - 3; y < top; y++) setRaw(wx, y, CONCRETE); // hall end walls
    for (let x = sx + 36; x < sx + 64; x++) for (let y = rail - 31; y < rail - 25; y++) ugBack(x, y, D_SIGN, (y === rail - 28 && x > sx + 39 && x < sx + 61) ? 120 : 0); // station sign
    for (let x = sx + 20; x < sx + SW - 20; x += 22) for (let k = 0; k < 9; k++) { prop[(mz - 1) * GW + x + k] = D_WOOD_D; if (k === 0 || k === 8) prop[(mz - 2) * GW + x + k] = D_METAL; } // benches
    // stairs: a tiled passage climbing up and right to a street entrance with a steel canopy
    const x0 = sx + SW - 18;
    let fy = mz, x = x0;
    while (x < GW - 4 && fy > surf[x] - 1) {
      for (let y = fy - 18; y < fy; y++) { ugClear(x, y); if (y > surf[x]) ugBack(x, y, D_TILE, (y % 6 === 0 ? -10 : 0)); }
      for (let y = fy; y < fy + 3; y++) setRaw(x, y, CONCRETE);
      if ((x - x0) % 2 === 1) fy--;
      x++;
    }
    for (let y = fy - 18; y < surf[x]; y++) ugClear(x, y);
    const ex = x;
    let open = true; for (let k = -18; k < 4; k++) if (grid[(surf[ex] - 24) * GW + ex + k] || grid[(surf[ex] - 30) * GW + ex + k]) open = false;
    if (open) for (let k = -4; k < 22; k++) for (let y = surf[ex] - 22; y < surf[ex] - 20; y++) setRaw(ex - 18 + k, y, METAL); // canopy
    if (open) for (const px of [ex - 18, ex + 2]) for (let y = surf[ex] - 20; y < surf[px] + 1; y++) setRaw(px, y, METAL);
    if (open) for (let k = 0; k < 14; k++) for (let y = surf[ex] - 27; y < surf[ex] - 22; y++) ugBack(ex - 14 + k, y, D_SIGN, y === surf[ex] - 25 && k > 2 && k < 11 ? 120 : 0);
  }
  // --- water mains under the streets: steel pipes full of water, capped at the ends
  const PY = GROUND_ROW + 22;
  let run = [];
  const flushPipe = () => {
    if (run.length >= 80) {
      for (const x of run) {
        for (const y of [PY - 4, PY - 3, PY + 3, PY + 4]) setRaw(x, y, METAL);
        for (let y = PY - 2; y <= PY + 2; y++) { ugClear(x, y); pendingWater.push([x, y]); }
      }
      for (const x of [run[0] - 1, run[0] - 2, run[run.length - 1] + 1, run[run.length - 1] + 2]) for (let y = PY - 4; y <= PY + 4; y++) setRaw(x, y, METAL);
    }
    run = [];
  };
  for (let x = 10; x < GW - 10; x++) {
    const ok = cityCol(x) && surf[x] < PY - 7 && !subway.stations.some(t => x > t - 12 && x < t + 220);
    if (ok) run.push(x); else flushPipe();
  }
  flushPipe();
  // --- the bunker: thick concrete, a steel door, and someone's end-of-the-world supplies
  for (let tries = 0; tries < 60; tries++) {
    const bx = Math.floor(rand(80, GW - 160)), by = rail + 34, BW = 64, BH = 26;
    if (!cityCol(bx) || !cityCol(bx + BW)) continue;
    for (let y = by - 4; y < by + BH + 4; y++) for (let x = bx - 4; x < bx + BW + 4; x++) {
      const wall = y < by || y >= by + BH || x < bx || x >= bx + BW;
      if (wall) setRaw(x, y, x >= bx + BW && y >= by + BH - 18 && y < by + BH ? METAL : CONCRETE);
      else { ugClear(x, y); ugBack(x, y, D_BUNKER, (y - by) % 7 === 0 ? -10 : 0); }
    }
    const F = by + BH - 1, P = (x, y, d) => { prop[y * GW + x] = d; };
    for (let x = bx + 3; x < bx + 17; x++) { P(x, F - 3, D_RED); P(x, F - 9, D_RED); } for (const x of [bx + 3, bx + 16]) for (let y = F - 10; y <= F; y++) P(x, y, D_METAL); // bunk beds
    for (let x = bx + 24; x < bx + 40; x++) for (const y of [F - 6, F - 12, F - 18]) { P(x, y, D_WOOD_D); if ((x * 3) % 4 === 0) { P(x, y - 1, [D_RED, D_GREEN, D_METAL, D_APPL][x % 4]); P(x, y - 2, [D_RED, D_GREEN, D_METAL, D_APPL][x % 4]); } } // shelves of cans
    for (let x = bx + 46; x < bx + 58; x++) P(x, F - 5, D_WOOD_L); for (const x of [bx + 47, bx + 57]) for (let y = F - 4; y <= F; y++) P(x, y, D_WOOD_L); // table
    P(bx + 50, F - 6, D_METAL); P(bx + 51, F - 6, D_METAL); P(bx + 52, F - 6, D_GLOW); // radio
    for (let x = bx + 46; x < bx + 58; x++) for (let y = by + 4; y < by + 11; y++) P(x, y, (x + y) % 5 === 0 ? D_GREEN : D_PAPER); // map on the wall
    P(bx + 30, by + 1, D_LAMP); P(bx + 31, by + 1, D_LAMP);
    subway.bunker = { x: bx, y: by };
    break;
  }
  // --- a T-rex, deep in the rock
  for (let tries = 0; tries < 60; tries++) {
    const X = Math.floor(rand(120, GW - 120)), Y = OVER_H - 70;
    if (subway.bunker && Math.abs(X - subway.bunker.x - 32) < 140) continue;
    const spine = [[X - 62, Y + 8], [X - 40, Y + 4], [X - 18, Y + 1], [X, Y], [X + 16, Y - 2], [X + 30, Y - 6], [X + 38, Y - 13], [X + 42, Y - 18]];
    for (let j = 0; j < spine.length - 1; j++) { // beaded vertebrae, tapering down the tail
      const [ax, ay] = spine[j], [bx2, by2] = spine[j + 1], n = Math.ceil(Math.hypot(bx2 - ax, by2 - ay) / 3);
      for (let k = 0; k < n; k++) { const t = k / n, w = j < 2 ? 1 + j * 0.6 + t * 0.6 : 2.6; stampDisk(ax + (bx2 - ax) * t, ay + (by2 - ay) * t, w * 0.75, BONE); }
    }
    for (let k = 0; k < 7; k++) { const rx = X + 4 + k * 4, ry = Y - 1 - k * 0.6, l = 13 + Math.sin(k * 0.6) * 4; stampLine(rx, ry, rx - 3, ry + l * 0.6, 1.4, BONE); stampLine(rx - 3, ry + l * 0.6, rx + 1, ry + l, 1.2, BONE); } // ribs
    stampDisk(X, Y + 3, 4, BONE); stampLine(X - 5, Y, X + 6, Y + 1, 3, BONE); // pelvis
    for (const o of [0, -4]) { stampLine(X + o, Y + 4, X + 6 + o, Y + 18, 3.4, BONE); stampLine(X + 6 + o, Y + 18, X - 2 + o, Y + 30, 2.4, BONE); stampLine(X - 2 + o, Y + 30, X + 8 + o, Y + 31, 1.8, BONE); } // legs
    stampLine(X + 28, Y + 2, X + 32, Y + 8, 1.4, BONE); stampLine(X + 32, Y + 8, X + 35, Y + 7, 1.2, BONE); // tiny arms
    for (let y = -7; y <= 7; y++) for (let x = -12; x <= 12; x++) if ((x / 12) ** 2 + (y / 7) ** 2 <= 1 && !(y > 2 && y < 4)) setRaw(X + 52 + x, Y - 18 + y, BONE); // skull + jaw
    stampDisk(X + 56, Y - 21, 2.2, STONE); stampDisk(X + 48, Y - 20, 1.6, STONE); // eye socket, skull opening
    for (let x = -10; x <= 11; x += 2) setRaw(X + 52 + x, Y - 15, BONE); // teeth
    subway.fossil = { x: X, y: Y };
    break;
  }
  // --- crystals: clusters of glowing spikes in some of the caves
  for (const cv of caveList) {
    if (Math.random() > 0.45 || cv.cy < GROUND_ROW + 50) continue;
    const tint = Math.random() < 0.5 ? '170,120,255' : '90,200,255';
    for (let c = 0; c < 3 + ((Math.random() * 4) | 0); c++) {
      const ang = rand(0, 6.28), dx = Math.cos(ang), dy = Math.sin(ang);
      let px = cv.cx, py = cv.cy, k = 0;
      while (k++ < 120 && !solidPt(px * CELL, py * CELL)) { px += dx; py += dy; }
      if (k >= 120) continue;
      const bx = Math.round(px - dx), by = Math.round(py - dy), idx = [];
      for (let sp = 0; sp < 3 + ((Math.random() * 4) | 0); sp++) {
        const a = Math.atan2(-dy, -dx) + rand(-0.6, 0.6), L = rand(4, 12), w0 = rand(1.6, 2.6);
        for (let t = 0; t < L; t += 0.5) {
          const w = w0 * (1 - t / L) + 0.4, cxp = bx + Math.cos(a) * t, cyp = by + Math.sin(a) * t;
          for (let yy = Math.floor(cyp - w); yy <= cyp + w; yy++) for (let xx = Math.floor(cxp - w); xx <= cxp + w; xx++) {
            if (xx < 3 || xx >= GW - 3 || yy < 0 || yy >= GH || (xx - cxp) ** 2 + (yy - cyp) ** 2 > w * w) continue;
            const i = yy * GW + xx; if ((grid[i] && grid[i] !== CRYSTAL) || back[i] || (yy >= top - 4 && yy <= rail + 4)) continue;
            if (!grid[i]) { grid[i] = CRYSTAL; shade[i] = Math.round(((xx + yy) % 3 === 0 ? 26 : -8) + t * 2 + rand(-6, 6)); idx.push(i); }
          }
        }
      }
      if (idx.length) crystals.push({ x: bx * CELL, y: by * CELL, idx, n0: idx.length, left: 1, tint });
    }
  }
  // --- gas pockets: sealed hollows of glowing gas in solid rock that go off when cracked
  for (let tries = 0; tries < 200 && gasPockets.length < 8; tries++) {
    const x = Math.floor(rand(60, GW - 60)), y = Math.floor(Math.random() < 0.5 ? rand(GROUND_ROW + 40, top - 14) : rand(rail + 16, OVER_H - 30)), r = rand(5, 10);
    let ok = true;
    for (let yy = Math.floor(y - r - 4); yy <= y + r + 4 && ok; yy++) for (let xx = Math.floor(x - r * 1.4 - 4); xx <= x + r * 1.4 + 4; xx++) { const m = grid[yy * GW + xx]; if (m !== STONE && m !== DIRT) { ok = false; break; } }
    if (!ok || gasPockets.some(p => Math.hypot(p.gx - x, p.gy - y) < 60)) continue;
    const rim = [];
    for (let yy = Math.floor(y - r - 2); yy <= y + r + 2; yy++) for (let xx = Math.floor(x - r * 1.4 - 2); xx <= x + r * 1.4 + 2; xx++) {
      const e = ((xx - x) / (r * 1.4)) ** 2 + ((yy - y) / r) ** 2;
      if (e <= 1) ugClear(xx, yy);
      else if (e <= 1.45) rim.push(yy * GW + xx);
    }
    gasPockets.push({ gx: x, gy: y, x: x * CELL, y: y * CELL, r: r * CELL, rim, fuse: -1, ph: rand(0, 6) });
  }
}
function spawnTrain(dir) {
  const rail = subway.rail, cells = [], decos = [], CAR = 112, gap = 5, L = CAR * 2 + gap, cg = Math.round(cam.x / CELL), x0 = cg + Math.round(GW / 2) - Math.round(L / 2) + (dir > 0 ? -400 : 400);
  for (let car = 0; car < 2; car++) {
    const cx0 = car * (CAR + gap);
    for (let lx = 0; lx < CAR; lx++) for (let ly = 0; ly < 29; ly++) {
      const gx = x0 + cx0 + lx, gy = rail - 29 + ly, nose = (dir > 0 ? car === 1 && lx > CAR - 8 : car === 0 && lx < 8);
      const edgeX = dir > 0 ? CAR - 1 - lx : lx, cut = nose && ly < 8 - edgeX; // rounded nose
      if (cut) continue;
      if (ly >= 26) { if ((lx % 28 > 4 && lx % 28 < 12)) cells.push([gx, gy, METAL, -50]); continue; }   // bogies / wheels
      const shell = ly < 2 || ly > 22 || lx < 1 || lx > CAR - 2;
      const win = ly >= 7 && ly <= 14 && lx % 16 > 3 && lx % 16 < 14 && !(lx % 37 < 8);
      const door = lx % 37 < 8 && ly >= 4 && ly <= 22;
      if (shell) cells.push([gx, gy, METAL, ly === 19 || ly === 20 ? -30 : 18]);
      else if (win) cells.push([gx, gy, GLASS, 10]);
      else if (door && (lx % 37 === 0 || lx % 37 === 7 || ly === 4)) cells.push([gx, gy, METAL, -8]);
      else if (ly === 19 || ly === 20) cells.push([gx, gy, METAL, -30]);           // coloured stripe band
      else if (ly > 2 && ly < 7 || ly > 14) cells.push([gx, gy, METAL, 22]);         // body panels
      else decos.push([gx, gy, 20, (lx % 16 === 4 && ly > 7) ? D_METAL : ly === 15 ? D_BLUE : 0, -20]); // interior: poles, seat backs
    }
  }
  const b = makeBodyCells(cells, 0, 0, 0, 0, decos);
  b.cd = 0; b.train = { vx: dir * 9.5, y: b.y, M0: b.M, half: L * CELL / 2, honked: false };
  assignSections(b, 4);

}
function derailTrain(b, why) {
  if (!b.train) return;
  b.vx = b.train.vx; b.train = null; b.wreck = true; b.av = rand(-0.004, 0.004); b.vy -= 1;
  addText(why, b.x, b.y - 80, '255,200,120');
  for (let i = 0; i < 30; i++) addSpark(b.x + rand(-100, 100), b.y + 50, rand(-6, 6) + b.vx * 0.5, rand(-6, -1), rand(14, 26), '255,200,120');
  envSfx(b.x, b.y, () => { Sfx.metal(1); Sfx.boom(0.5); });
}
function updateUnderground() {
  if (cam.y + 600 > HELL_CEIL * CELL && frame % 2 === 0) { // embers drifting up through hell
    const z = cam.z || 1;
    addAura(cam.x + rand(-1, 1) * VW / 2 / z, Math.max(HELL_CEIL * CELL, cam.y + rand(-0.5, 0.6) * VH / z), rand(-0.6, 0.6), -rand(0.6, 2.2), rand(60, 120), Math.random() < 0.6 ? '255,140,40' : '255,80,20', rand(1.5, 3.5));
  }
  if (!subway) return;
  if (--trainT <= 0) { trainT = Math.floor(rand(1100, 2000)); if (!bodies.some(b => b.train)) { spawnTrain(trainDir); trainDir = -trainDir; } }
  if (frame % 30 === 0) for (const c of crystals) { let n = 0; for (const i of c.idx) if (grid[i] === CRYSTAL) n++; c.left = n / c.n0; }
  for (const p of gasPockets) {
    if (p.fuse < 0 && frame % 6 === 0) { for (const i of p.rim) if (!grid[i]) { p.fuse = 14; envSfx(p.x, p.y, () => Sfx.whoosh(0.6)); break; } }
    if (p.fuse > 0) { // hissing out of the crack for a moment, then it goes up
      for (let k = 0; k < 3; k++) addDust(p.x + rand(-p.r, p.r), p.y + rand(-p.r, p.r) * 0.6, rand(-2, 2), rand(-3, -0.5), rand(10, 20), 30, '200,220,120');
      if (--p.fuse === 0) gasBlast(p);
    }
  }
  for (let k = gasPockets.length - 1; k >= 0; k--) if (gasPockets[k].fuse === 0) gasPockets.splice(k, 1);
}
function gasBlast(p) {
  const R = p.r * 3.4;
  p.x = nearX(p.x, cam.x);
  carve(p.x, p.y, R, 3.4, { debris: 0.6, out: 9, frag: 0.5, settle: 0.6, scorch: true });
  addFlash(p.x, p.y, R * 3.5, 16, '255,200,90'); impactFx(p.x, p.y, 1, R);
  for (let i = 0; i < 70; i++) { const a = rand(0, 6.28), v = rand(3, 15); addAura(p.x, p.y, Math.cos(a) * v, Math.sin(a) * v - 2, rand(24, 46), Math.random() < 0.5 ? '255,180,60' : '255,90,30', rand(8, 18)); }
  smokeBurst(p.x, p.y, 12, R * 0.7, 0, -3, 46);
  shakeAt(16, p.x, p.y); camKick = Math.max(camKick, 0.08);
  envSfx(p.x, p.y, () => { Sfx.boom(1); Sfx.rumble(0.8); });
  for (const f of fighters) { const qx = nearX(p.x, f.x), d = Math.hypot(f.x - qx, f.y - 30 - p.y); if (d < R * 2 && !f.ko) envLaunch(f, Math.sign(f.x - qx || 1) * 15 * (1 - d / (R * 2.2)), -12, 14); }
  addText('GAS POCKET!', p.x, p.y - 60, '230,240,140'); addShockwave(p.x, p.y, 480, 1); igniteArea(p.x, p.y, R * 0.8, 0.1);
}
// crystal glow and gas haze, drawn just over the terrain
function drawUnderglow(z) {
  if (cam.y + VH / 2 / z > HELL_CEIL * CELL) { // lava throws its light up into the cavern
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const q of hellLakes) {
      const cx = nearX((q.x0 + q.x1) / 2 * CELL, cam.x), w = (q.x1 - q.x0) * CELL, y = q.lvl * CELL;
      if (Math.abs(cx - cam.x) > VW / z + w) continue;
      const g = ctx.createRadialGradient(cx, y, 10, cx, y, w * 0.9);
      g.addColorStop(0, `rgba(255,110,30,${0.32 + Math.sin(frame * 0.05 + q.x0) * 0.04})`); g.addColorStop(1, 'rgba(255,60,10,0)');
      ctx.fillStyle = g; ctx.fillRect(cx - w, y - w * 0.9, w * 2, w * 1.1);
    }
    ctx.restore();
  }
  if (!crystals.length && !gasPockets.length) return;
  const hw = VW / 2 / z + 200, hh = VH / 2 / z + 200, t = frame / 60;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const c of crystals) {
    const cx = nearX(c.x, cam.x);
    if (c.left <= 0.02 || Math.abs(cx - cam.x) > hw || Math.abs(c.y - cam.y) > hh) continue;
    const R = 40 + Math.sqrt(c.n0) * 6, a = 0.32 * c.left * (0.8 + Math.sin(t * 1.3 + c.x) * 0.2);
    const g = ctx.createRadialGradient(cx, c.y, 2, cx, c.y, R);
    g.addColorStop(0, `rgba(${c.tint},${a})`); g.addColorStop(1, `rgba(${c.tint},0)`);
    ctx.fillStyle = g; ctx.fillRect(cx - R, c.y - R, R * 2, R * 2);
  }
  for (const p of gasPockets) {
    const px = nearX(p.x, cam.x);
    if (Math.abs(px - cam.x) > hw || Math.abs(p.y - cam.y) > hh) continue;
    const a = 0.22 + Math.sin(t * 2 + p.ph) * 0.06 + (p.fuse > 0 ? 0.3 : 0);
    const g = ctx.createRadialGradient(px, p.y, 2, px, p.y, p.r * 1.5);
    g.addColorStop(0, `rgba(190,230,90,${a})`); g.addColorStop(1, 'rgba(190,230,90,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(px, p.y, p.r * 1.5, p.r * 1.05, 0, 0, 6.2832); ctx.fill();
  }
  ctx.restore();
}
function drawHeadlights(z) {
  for (const b of bodies) {
    if (!b.train) continue;
    const d = Math.sign(b.train.vx), nx = b.x + d * b.train.half, ny = b.y + 10, L = 520;
    if (Math.abs(nx - cam.x) > VW / z + L) continue;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(nx, ny, nx + d * L, ny);
    g.addColorStop(0, 'rgba(255,240,190,0.38)'); g.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(nx, ny - 14); ctx.lineTo(nx + d * L, ny - 70); ctx.lineTo(nx + d * L, ny + 40); ctx.lineTo(nx, ny + 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,250,220,0.9)'; ctx.beginPath(); ctx.arc(nx, ny - 4, 5, 0, 6.2832); ctx.fill();
    ctx.restore();
  }
}
// side = +1: the city is on the lake's left bank (dock runs right, out over the water); -1: mirror image
function buildLakeside(side) {
  const L = lakeInfo, lvl = L.level, bank = side > 0 ? L.x0 : L.x1 - 1, out = side; // out: direction from the bank over the water
  // --- the dock: plank deck a little above the water on posts driven into the lakebed
  const deck = lvl - 4, len = 64, xs = [];
  for (let k = -6; k < len; k++) xs.push(bank + out * k);
  for (const x of xs) {
    for (let y = deck - 1; y < deck + 1; y++) setRaw(x, y, WOOD);
    for (let y = deck - 30; y < deck - 1; y++) if (grid[y * GW + x] && y < surf[x]) grid[y * GW + x] = 0; // nothing blocking the deck
  }
  for (let k = 0; k < len; k += 10) { const x = bank + out * k; for (let y = deck + 1; y < GH - 10 && !(grid[y * GW + x] && y > lvl + 2); y++) { setRaw(x, y, WOOD); setRaw(x + out, y, WOOD); } }
  for (const k of [len - 1, len - 2]) for (let y = deck - 8; y < deck - 1; y++) setRaw(bank + out * k, y, WOOD); // end post
  L.dock = { x0: Math.min(bank, bank + out * len), x1: Math.max(bank, bank + out * len), y: deck - 1, end: bank + out * (len - 6), out };
  // --- a little wooden cabin on the bank, sitting on a levelled pad
  const W = 44, H = 26, cx0 = side > 0 ? bank - 8 - W : bank + 8, cx1 = cx0 + W;
  let floor = 0; for (let x = cx0; x < cx1; x++) floor = Math.max(floor, surf[x]);
  floor = Math.min(floor, lvl - 2);
  for (let x = cx0 - 3; x < cx1 + 3; x++) {
    for (let y = floor - H - 30; y < floor; y++) if (y >= 0) { grid[y * GW + x] = 0; back[y * GW + x] = 0; prop[y * GW + x] = 0; }
    for (let y = floor; y < Math.max(floor, surf[x]) + 8; y++) setRaw(x, y, y < floor + 2 ? GRASS : DIRT);
    surf[x] = floor;
  }
  const top = floor - H;
  for (let y = top; y < floor; y++) for (let x = cx0; x < cx1; x++) {
    const wall = x < cx0 + 2 || x >= cx1 - 2 || y < top + 2;
    const door = (side > 0 ? x >= cx1 - 2 : x < cx0 + 2) && y >= floor - 15;           // door faces the dock
    const win = y >= top + 7 && y < top + 14 && ((x >= cx0 + 9 && x < cx0 + 18) || (x >= cx1 - 18 && x < cx1 - 9));
    const i = y * GW + x;
    if (wall && !door) { grid[i] = WOOD; shade[i] = (y % 3 === 0 ? -24 : 6) + (rand(-6, 6) | 0); }           // log walls
    else if (win && y < top + 14 && (x === cx0 + 9 || x === cx1 - 10 || y === top + 7)) { grid[i] = WOOD; shade[i] = -30; }
    else { back[i] = D_WOOD_L; dshade[i] = (y % 3 === 0 ? -14 : 0); if (win) { grid[i] = GLASS; shade[i] = 0; } }
  }
  for (let r = 0; r < W / 2 + 4; r++) for (let x = cx0 - 4 + r; x < cx1 + 4 - r; x++) { const y = top - 1 - Math.floor(r * 0.6), i = y * GW + x; grid[i] = WOOD; shade[i] = -36 + ((x + r) % 4 === 0 ? -10 : 0); } // pitched roof
  for (let y = top - 18; y < top - 4; y++) for (let x = cx0 + 8; x < cx0 + 13; x++) setRaw(x, y, BRICK); // chimney
  const P = (x, y, d) => { prop[y * GW + x] = d; };
  const F = floor - 1;
  for (let x = cx0 + 4; x < cx0 + 14; x++) { P(x, F - 3, D_RED); P(x, F - 2, D_RED); } for (let y = F - 4; y <= F; y++) P(cx0 + 4, y, D_WOOD_D); // bed
  for (let x = cx0 + 19; x < cx0 + 27; x++) P(x, F - 5, D_WOOD_D); for (const x of [cx0 + 20, cx0 + 26]) for (let y = F - 4; y <= F; y++) P(x, y, D_WOOD_D); // table
  P(cx0 + 23, F - 6, D_LAMP); P(cx0 + 22, F - 6, D_POT);
  for (let x = cx1 - 12; x < cx1 - 5; x++) for (let y = F - 8; y <= F; y++) P(x, y, y === F - 8 ? D_METAL : D_APPL); // stove
  for (let y = F - 14; y < F - 8; y++) P(cx1 - 9, y, D_METAL); // stove pipe
  for (let x = cx0 + 15; x < cx0 + 18; x++) for (let y = F - 16; y < F - 11; y++) P(x, y, D_ART); // a painting of a fish, probably
  L.cabin = { x0: cx0, x1: cx1, chim: (cx0 + 10.5) * CELL, chimY: (top - 18) * CELL };
}
// ============================================================ traffic
// Cars cruise the streets (drawn in front of the buildings, like the near lane of a road). Anything that
// hits one hard knocks it out of traffic and it becomes a real wreck; enough damage and it catches fire
// and blows up, which can set off the cars around it.
function carCells(dir, paint) {
  const cells = [], decos = [], L = 36;
  const put = (x, y, m, sh) => cells.push([dir > 0 ? x : L - 1 - x, y, m, sh]);
  const deco = (x, y, bk, pr) => decos.push([dir > 0 ? x : L - 1 - x, y, bk, pr, 0]);
  const wheels = [8, 27];
  for (let y = 5; y < 11; y++) for (let x = 0; x < L; x++) {
    if (y >= 8 && wheels.some(w => Math.hypot(x - w, y - 11.5) < 4)) continue; // wheel arches
    if ((x === 0 || x === L - 1) && y < 7) continue;
    const bumper = (x <= 1 || x >= L - 2) && y >= 8;
    put(x, y, bumper ? METAL : paint, bumper ? -40 : (y === 5 ? 16 : y === 9 ? -18 : 0) + (x % 9 === 0 ? -6 : 0));
  }
  for (let y = 1; y < 5; y++) { // cabin: sloped screens, roof, pillars and windows
    const x0 = Math.round(8 + (5 - y) * 1.0), x1 = Math.round(27 - (5 - y) * 1.5);
    for (let x = x0; x <= x1; x++) {
      const pillar = x <= x0 + 0 || x >= x1 || (x >= 17 && x <= 18), roof = y === 1;
      if (roof || pillar) put(x, y, paint, roof ? 14 : -6);
      else { put(x, y, GLASS, 8); if (y >= 3 && (x === 12 || x === 13 || x === 20 || x === 21)) deco(x, y, 0, D_RED); }
    }
  }
  for (const w of wheels) for (let y = 8; y < 15; y++) for (let x = w - 4; x <= w + 4; x++) {
    const d = Math.hypot(x - w, y - 11.5); if (d < 3.3) put(x, y, METAL, d < 1.2 ? 30 : -62); // tyres + hubs
  }
  deco(L - 1, 6, 0, D_LAMP); deco(0, 6, 0, D_RED); // headlight, tail light
  return { cells, decos };
}
function spawnCar(gx, dir) {
  const { cells, decos } = carCells(dir, CAR_PAINTS[(Math.random() * 4) | 0]);
  const g = surf[WX(gx + 18)];
  for (const c of cells) { c[0] += gx; c[1] += g - 15; } for (const d of decos) { d[0] += gx; d[1] += g - 15; }
  const b = makeBodyCells(cells, 0, 0, 0, 0, decos);
  assignSections(b, 3);
  b.cd = 0; b.car = { drive: true, vx: dir * rand(3.2, 5.5), off: (15 * CELL) - b.oy, M0: b.M, dmg: 0, burn: 0 };
  return b;
}
const flatHere = gx => Math.abs(surf[WX(gx + 20)] - surf[WX(gx)]) < 4 && Math.abs(surf[WX(gx + 40)] - surf[WX(gx + 20)]) < 4;
function carSpot(far) {
  for (let t = 0; t < 80; t++) {
    const gx = Math.floor(rand(0, GW));
    if (!cityCol(WX(gx)) || !cityCol(WX(gx + 40)) || !flatHere(gx) || water[(surf[WX(gx + 18)] - 1) * GW + WX(gx + 18)]) continue;
    if (spawnCols.some(c => Math.abs(WX(c) - gx) < 60)) continue;
    if (far && fighters.some(fi => Math.abs(nearX(gx * CELL, fi.x) - fi.x) < 1100)) continue; // don't pop in on screen
    return gx;
  }
  return -1;
}
function spawnTraffic() { for (let k = 0; k < 7; k++) { const gx = carSpot(false); if (gx >= 0) spawnCar(gx, Math.random() < 0.5 ? 1 : -1); } }
function updateTraffic() {
  if (frame % 90 !== 0) return;
  if (bodies.filter(b => b.car && b.car.drive).length < 6) { const gx = carSpot(true); if (gx >= 0) spawnCar(gx, Math.random() < 0.5 ? 1 : -1); }
}
// flip a body left-to-right (a car turning round)
function mirrorBody(b) {
  const w = b.w, flip = a => { if (!a) return; for (let y = 0; y < b.h; y++) { const r = y * w; for (let x = 0; x < w >> 1; x++) { const t = a[r + x]; a[r + x] = a[r + w - 1 - x]; a[r + w - 1 - x] = t; } } };
  flip(b.data); flip(b.sh); flip(b.bk); flip(b.pr); flip(b.dsh); flip(b.sec);
  b.ox = w * CELL - b.ox; rebuildBody(b);
}
// is a car hidden behind a building right now? (anything built, or any interior, where it's driving)
function carHidden(b) {
  for (const k of [-0.35, 0, 0.35]) { const x = b.x + k * b.w * CELL, y = b.y - 4, i = ((y / CELL) | 0) * GW + WX(Math.floor(x / CELL)); if (grid[i] || back[i]) return true; }
  return false;
}
function stopCar(b) {
  if (!b.car || !b.car.drive) return;
  if (carHidden(b)) { b.M = 0; return; } // knocked out of traffic while hidden behind a building: it's just gone
  b.car.drive = false; b.vx = b.car.vx * 0.9; b.av = rand(-0.01, 0.01);
}
function igniteCar(b, fuse) { if (!b.car || b.car.boomed) return; b.car.burn = b.car.burn > 0 ? Math.min(b.car.burn, fuse) : fuse; stopCar(b); }
function carBoom(b) {
  const C = b.car; if (!C || C.boomed) return;
  musicHeat += 0.5;
  C.boomed = true; C.burn = 0;
  const px = b.x, py = b.y;
  carve(px, py + 8, 58, 2.6, { debris: 0.6, out: 8, frag: 0.5, settle: 0.6, scorch: true, push: [0, -6] });
  for (let i = 0; i < 70; i++) { const a = rand(0, 6.28), v = rand(3, 15); addAura(px, py, Math.cos(a) * v, Math.sin(a) * v - 3, rand(24, 46), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(8, 18)); }
  addFlash(px, py, 300, 14, '255,170,70'); addRing(px, py, 10, 220, 22, '255,220,160', 6); smokeBurst(px, py, 10, 50, 0, -4, 46); addShockwave(px, py, 420, 0.8);
  igniteArea(px, py, 70, 0.14); rollKick(0.02);
  shakeAt(14, px, py); camKick = Math.max(camKick, 0.06); envSfx(px, py, () => { Sfx.boom(0.9); Sfx.metal(0.8); });
  for (const fi of fighters) { const qx = nearX(px, fi.x), d = Math.hypot(fi.x - qx, fi.y - 30 - py); if (d < 170 && !fi.ko) envLaunch(fi, Math.sign(fi.x - qx || 1) * 14 * (1.2 - d / 170), -12, 12); }
  for (const o of bodies) { // the blast throws everything nearby, and sets other cars burning: chain reactions
    if (o === b || o.M <= 0 || o.held) continue;
    const d = Math.hypot(o.x - px, o.y - py); if (d > 220) continue;
    const k = (1 - d / 220) * 12 / Math.sqrt(Math.max(1, o.M / 300));
    o.vx += (o.x - px) / (d || 1) * k; o.vy += (o.y - py) / (d || 1) * k - 3; o.av += rand(-0.05, 0.05); o.rest = 0;
    if (o.car) { igniteCar(o, Math.floor(rand(12, 40))); if (o.vehicle) crumpleBody(o, px, py, o.x - px, o.y - py, 18 * (1 - d / 220) + 4); }
  }
  // the wreck itself: blown up into the air, crumpled and charred
  crumpleBody(b, px, py + 14, 0, -1, 24);
  for (let i = 0; i < b.sh.length; i++) if (b.data[i]) b.sh[i] = clamp(b.sh[i] - 45, -120, 120);
  rebuildBody(b);
  b.vy -= 9; b.vx *= 0.4; b.av += rand(-0.12, 0.12); b.rest = 0;
  addText('BOOM', px, py - 60, '255,200,120');
}
// ============================================================ grab & throw
// F with nobody to chase grabs the nearest loose thing (car, rubble, wreckage, a person); next to a wall
// or standing on the ground with nothing loose, it rips a chunk right out. F again (or click) throws it.
const HOLD_MAX = 4500;
function grabbable(f) {
  const hx = f.x + f.facing * 16, hy = f.y - 34;
  for (const b of bodies) {
    if (b.M <= 0 || b.M > HOLD_MAX || b.train || b.fly || b.isBoat || b.held || b.crashing || (b.car && b.car.drive && carHidden(b))) continue;
    if (Math.abs(b.x - hx) < b.rad + 40 && Math.abs(b.y - hy) < b.rad + 50) return true;
  }
  return civs.some(c => { const P = c.alive ? [c.x, c.y - c.h / 2] : [c.pts[2].x, c.pts[2].y]; return Math.abs(P[0] - hx) < 46 && Math.abs(P[1] - hy) < 50; });
}
function tryGrab(f) {
  const hx = f.x + f.facing * 16, hy = f.y - 34;
  let best = null, bd = 1e9;
  for (const b of bodies) {
    if (b.M <= 0 || b.M > HOLD_MAX || b.train || b.fly || b.isBoat || b.held || b.crashing || (b.car && b.car.drive && carHidden(b))) continue;
    if (Math.abs(b.x - hx) > b.rad + 50 || Math.abs(b.y - hy) > b.rad + 60) continue;
    const cs = Math.cos(b.a), sn = Math.sin(b.a); let touch = false;
    for (const [ox, oy] of [[0, 0], [f.facing * 22, 0], [f.facing * 44, 0], [0, 28], [f.facing * 22, 28], [0, -24], [f.facing * 30, -16], [-f.facing * 10, 10]]) { const li = bodyLocal(b, hx + ox, hy + oy, cs, sn); if (li >= 0 && b.data[li]) { touch = true; break; } }
    if (!touch) continue;
    const d = Math.hypot(b.x - hx, b.y - hy); if (d < bd) { bd = d; best = b; }
  }
  if (best) return startHold(f, 'body', best);
  for (const c of civs) { const P = c.alive ? [c.x, c.y - c.h / 2] : [c.pts[2].x, c.pts[2].y]; if (Math.abs(P[0] - hx) < 46 && Math.abs(P[1] - hy) < 50) { if (c.alive) killCiv(c, 0, -2, 0); return startHold(f, 'civ', c); } }
  // nothing loose: tear a chunk out of the wall in front, or the ground underfoot
  for (const [tx, ty] of [[f.x + f.facing * 30, f.y - 30], [f.x + f.facing * 26, f.y - 8], [f.x, f.y + 22]]) {
    if (!solidPt(tx, ty)) continue;
    const gx = Math.floor(tx / CELL), gy = Math.floor(ty / CELL), R = 7, cells = [];
    for (let y = gy - R; y <= gy + R; y++) for (let x = gx - R; x <= gx + R; x++) {
      if (y < 0 || y >= GH || Math.hypot(x - gx, y - gy) > R * (0.75 + Math.random() * 0.35)) continue;
      const i = y * GW + WX(x), m = grid[i]; if (!m || m === BEDROCK) continue;
      cells.push([x, y, m, shade[i]]); grid[i] = 0; dmg[i] = 0; paint(i); wakeAround(i);
    }
    if (cells.length < 12) continue;
    terrainDirty = true; structDirty = true;
    const b = makeBodyCells(cells, 0, 0, 0, 0, null); b.cd = 0;
    crackBurst(tx, ty, 30, 1.6);
    for (let k = 0; k < 16; k++) addDust(tx + rand(-24, 24), ty + rand(-24, 24), rand(-3, 3), -rand(0, 3), rand(10, 20), rand(40, 80), '170,155,140');
    shakeAt(6, tx, ty); Sfx.rock(0.9); Sfx.crumble(0.5);
    return startHold(f, 'body', b);
  }
}
function startHold(f, kind, obj) {
  f.held = { kind, obj };
  if (kind === 'body') { obj.held = f; if (obj.car) stopCar(obj); }
  else obj.held = f;
  addRing(f.x, f.y - 60, 6, 50, 10, '255,255,255', 3); Sfx.thud(0.35);
}
function heldMass(f) { return !f.held ? 0 : f.held.kind === 'body' ? f.held.obj.M : 60; }
function dropHeld(f) { const H = f.held; if (!H) return; H.obj.held = null; f.held = null; }
function updateHeld(f) {
  const H = f.held; if (!H) return;
  if (f.ko || f.state === 'hitstun' || f.state === 'launched' || f.state === 'down' || f.state === 'pursue') { dropHeld(f); return; }
  const o = H.obj;
  if (H.kind === 'body') {
    if (o.M <= 0 || !bodies.includes(o)) { f.held = null; return; }
    const tx = f.x, ty = f.y - 70 - Math.min(o.rad, 90) * 0.7;
    o.x += (tx - o.x) * 0.45; o.y += (ty - o.y) * 0.45; o.vx = f.vx; o.vy = f.vy; o.av = 0; o.a *= 0.85; o.rest = 0; o.cd = 6;
    const M = o.M; if (M > 600 && f.onGround) f.vx *= 1 - Math.min(0.12, M / 40000); // heavy things slow you down
  } else {
    const tx = f.x, ty = f.y - 76; const P = o.pts[2];
    const dx = tx - P.x, dy = ty - P.y; for (const p of o.pts) { p.x += dx * 0.5; p.y += dy * 0.5; p.px = p.x - f.vx; p.py = p.y - f.vy; }
    o.sleep = 0;
  }
}
function throwHeld(f) {
  const H = f.held; if (!H) return;
  // aim from where the thing actually is (over your head) to the cursor, or at the opponent
  const ox = H.kind === 'body' ? H.obj.x : H.obj.pts[2].x, oy = H.kind === 'body' ? H.obj.y : H.obj.pts[2].y;
  const o2 = other(f), tx = f.inp.aimX != null ? f.inp.aimX : o2.x, ty = f.inp.aimY != null ? f.inp.aimY : o2.y - 30;
  let dx = tx - ox, dy = ty - oy; const dist = Math.hypot(dx, dy) || 1;
  dy -= Math.min(160, dist * 0.12); // lead it a little so gravity carries it onto the target
  const l = Math.hypot(dx, dy) || 1; let ux = dx / l, uy = dy / l;
  if (Math.abs(ux) > 0.05) f.facing = ux > 0 ? 1 : -1;
  const M = heldMass(f), sp = clamp(52 / Math.sqrt(Math.max(1, M / 80)), 10, 40);
  if (H.kind === 'body') {
    const b = H.obj; b.held = null;
    b.vx = ux * sp + f.vx * 0.5; b.vy = uy * sp + f.vy * 0.3 - 2; b.av = rand(0.04, 0.14) * (Math.sign(ux) || 1);
    b.thrownBy = f.idx; b.hit = [false, false]; b.rest = 0; b.cd = 0;
  } else {
    const c = H.obj; c.held = null; c.thrownBy = f.idx; c.sleep = 0;
    for (const p of c.pts) { p.px = p.x - ux * sp - rand(-1, 1); p.py = p.y - uy * sp - rand(-1, 1); }
  }
  f.held = null;
  f.vx -= ux * Math.min(6, M / 500); if (!f.onGround) f.vy -= uy * Math.min(4, M / 800);
  addRing(f.x + ux * 30, f.y - 70, 6, 60 + Math.min(80, M / 30), 12, '255,255,255', 3); addShake(3 + Math.min(8, M / 600));
  Sfx.whoosh(1); if (M > 1000) Sfx.boom(0.3);
  startAttack(f, 'blastRec');
}
let hellLakes = [];
function genHell() {
  hellLakes = [];
  const p1 = rand(0, 6.28), p2 = rand(0, 6.28), p3 = rand(0, 6.28);
  const hf = new Int16Array(GW), hc = new Int16Array(GW); hellFloor = hf;
  for (let x = 0; x < GW; x++) {
    hf[x] = Math.round(GH - 96 + Math.sin(x * (6.2832 * 7 / GW) + p1) * 10 + Math.sin(x * (6.2832 * 23 / GW) + p2) * 4);
    hc[x] = Math.round(HELL_CEIL + 14 + Math.sin(x * (6.2832 * 11 / GW) + p3) * 4);
  }
  for (let x = 0; x < GW; x++) for (let y = HELL_CRUST; y < GH - 4; y++) {
    const i = y * GW + x;
    const crustEnd = HELL_CEIL + Math.round(Math.sin(x * 0.31) * 1.2);
    const m = y < crustEnd ? HELLCRUST : y < hc[x] ? HELLSTONE : y < hf[x] ? 0 : HELLSTONE;
    grid[i] = m; shade[i] = m ? Math.round(rand(-12, 12) - (m === HELLSTONE && y > hf[x] ? Math.min(40, (y - hf[x]) * 0.5) : 0)) : 0;
    back[i] = 0; prop[i] = 0; dshade[i] = 0;
  }
  // stalactites dripping from the cavern roof, a few stalagmites
  for (let k = 0; k < 90; k++) {
    const x = Math.floor(rand(0, GW)), L = rand(8, 44), w0 = rand(2, 5);
    for (let t = 0; t < L; t++) { const w = w0 * (1 - t / L); for (let dx = -Math.ceil(w); dx <= w; dx++) { const y = hc[x] + t, i = y * GW + WX(x + dx); grid[i] = HELLSTONE; shade[i] = Math.round(rand(-8, 8) - t * 0.4); } }
  }
  for (let k = 0; k < 40; k++) {
    const x = Math.floor(rand(0, GW)), L = rand(6, 22), w0 = rand(2, 4);
    for (let t = 0; t < L; t++) { const w = w0 * (1 - t / L); for (let dx = -Math.ceil(w); dx <= w; dx++) { const y = hf[WX(x)] - 1 - t, i = y * GW + WX(x + dx); grid[i] = HELLSTONE; shade[i] = Math.round(rand(-10, 6)); } }
  }
  // lava lakes
  for (let tries = 0; tries < 40 && hellLakes.length < 5; tries++) {
    const L = Math.floor(rand(70, 150)), x0 = Math.floor(rand(0, GW - L));
    if (hellLakes.some(q => x0 < q.x1 + 120 && x0 + L > q.x0 - 120)) continue;
    let lvl = Math.max(hf[x0], hf[x0 + L - 1]) + 1;
    for (let x = x0; x < x0 + L; x++) {
      const t = (x - x0) / (L - 1), d = Math.round(4 + 14 * Math.pow(Math.sin(Math.PI * t), 0.7)), bottom = Math.max(hf[x], lvl) + d;
      for (let y = hf[x] - 30; y < bottom; y++) { const i = y * GW + x; grid[i] = 0; }
      for (let y = lvl; y < bottom; y++) pendingWater.push([x, y]);
    }
    hellLakes.push({ x0, x1: x0 + L, lvl });
  }
  // the city of the damned: black towers with fire behind every window, spires and horns on top
  let x = Math.floor(rand(0, 40));
  while (x < GW - 60) {
    const w = Math.floor(rand(22, 46));
    if (hellLakes.some(q => x < q.x1 + 10 && x + w > q.x0 - 10)) { x += 30; continue; }
    let f0 = GH; for (let k = 0; k < w; k++) f0 = Math.min(f0, hf[x + k]);
    let topRoom = 1e9; for (let k = 0; k < w; k++) topRoom = Math.min(topRoom, hc[x + k]);
    const h = Math.floor(Math.min(rand(50, 230), f0 - topRoom - 50)), floors = Math.max(2, Math.floor(h / FH)), H = floors * FH, top = f0 - H;
    if (h < 40) { x += w + 20; continue; }
    for (let k = 0; k < w; k++) for (let y = f0; y < hf[x + k] + 2; y++) { const i = y * GW + x + k; grid[i] = OBSIDIAN; shade[i] = -10; } // foundation onto the uneven floor
    for (let y = top; y < f0; y++) for (let k = 0; k < w; k++) {
      const i = y * GW + x + k, wall = k < 2 || k >= w - 2, floor = (f0 - y) % FH < 2 && y < f0 - 1 || y < top + 2;
      if (wall || floor) { grid[i] = OBSIDIAN; shade[i] = Math.round((k + y) % 7 === 0 ? 10 : rand(-6, 4)); }
      else {
        const ry = (f0 - y) % FH, win = ry > 9 && ry < 19 && (k - 4) % 9 < 5 && k > 3 && k < w - 4;
        back[i] = win ? D_HELLGLOW : D_HELLWALL; dshade[i] = win ? Math.round(rand(-30, 10)) : ((y % 5 === 0) ? -12 : 0);
      }
    }
    const sw = w, sh = Math.floor(w * rand(0.7, 1.4)); // spire
    for (let r = 0; r < sh; r++) { const half = (sw / 2) * (1 - r / sh); for (let k = Math.floor(w / 2 - half); k <= w / 2 + half; k++) { const i = (top - 1 - r) * GW + x + k; grid[i] = OBSIDIAN; shade[i] = Math.round(rand(-8, 8) + (k < w / 2 ? -10 : 6)); } }
    for (const side of [0, 1]) for (let t = 0; t < 14; t++) { const hx = side ? x + w - 1 + Math.round(t * 0.35) : x - Math.round(t * 0.35), i = (top - 1 - t) * GW + WX(hx); grid[i] = OBSIDIAN; shade[i] = -20; } // horns
    for (let fl = 0; fl < floors; fl++) { const y = f0 - fl * FH - 3; for (const k of [5, w - 6]) if (k > 2 && k < w - 3) { prop[y * GW + x + k] = D_HELLGLOW; prop[(y - 1) * GW + x + k] = D_HELLGLOW; } } // braziers
    structs.push({ x0: x - 1, x1: x + w + 1, top: top - sh - 16, base: f0 }); // so it cracks and topples floor by floor like the city's
    x += w + Math.floor(rand(8, 40));
  }
}
function spawnBoat() {
  if (!lakeInfo) return;
  const W = lakeInfo.x1 - lakeInfo.x0, deck = lakeInfo.level - 3;
  // --- the cruiser: planked hull with a raised bow, deck cargo, a cabin you can see into, mast and sail
  {
    const L = 96, x0 = Math.floor(lakeInfo.x0 + W * 0.42 - L / 2), cells = [], decos = [];
    const put = (x, y, m, sh) => cells.push([x0 + x, deck + y, m, sh | 0]);
    const deco = (x, y, bk, pr, sh) => decos.push([x0 + x, deck + y, bk, pr, sh | 0]);
    for (let x = 0; x < L; x++) {
      const t = x / (L - 1), d = 1 + Math.round(9 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.55));
      const bow = x > L - 16 ? Math.round((x - (L - 16)) * 0.3) : 0; // bow sweeps up
      for (let y = -bow; y <= d; y++) {
        const stripe = y === 3 ? -34 : y === 4 ? 8 : 0;        // painted waterline band
        put(x, y, WOOD, (y <= 0 ? 16 : y === d ? -26 : (y % 2 ? -8 : 2)) + stripe + (rand(-5, 5) | 0));
      }
    }
    for (let x = 3; x < L - 16; x++) if (x % 7 === 0) for (let y = -4; y < 0; y++) put(x, y, METAL, -6); // railing posts
    for (let x = 3; x < L - 16; x++) if (x < 26 || x > 60) put(x, -4, METAL, 6);                         // top rail
    for (const [bx, w, h] of [[6, 7, 7], [13, 6, 5], [8, 5, 4]]) {                                      // stacked crates
      const by = bx === 8 ? -12 : -1;
      for (let y = by - h + 1; y <= by; y++) for (let x = bx; x < bx + w; x++) {
        const edge = x === bx || x === bx + w - 1 || y === by || y === by - h + 1;
        put(x, y, WOOD, edge ? -20 : (x + y) % 3 === 0 ? -2 : 10);
      }
    }
    const cx0 = 30, cx1 = 58, ctop = -15;                                                                  // the cabin
    for (let y = ctop; y < 0; y++) for (let x = cx0; x <= cx1; x++) {
      if (y === ctop) put(x, y, WOOD, -18);
      else if (x === cx0 || x === cx1) put(x, y, WOOD, -10);
      else if (y >= -11 && y <= -7 && ((x >= 34 && x <= 39) || (x >= 46 && x <= 52))) put(x, y, GLASS, 0);
      else deco(x, y, 2, 0, -8);
    }
    for (let x = cx0 - 2; x <= cx1 + 2; x++) put(x, ctop - 1, WOOD, -28);                                 // roof overhang
    for (let y = -3; y < 0; y++) for (let x = 41; x < 45; x++) deco(x, y, 2, D_WOOD_D, 0);               // table
    deco(42, -4, 2, D_LAMP, 0); deco(55, -2, 2, D_RED, 0); deco(55, -3, 2, D_RED, 0); deco(54, -2, 2, D_RED, 0); // lamp, seat
    for (const [lx, ly] of [[33, -4], [34, -5], [35, -4], [34, -3]]) deco(lx, ly, 2, D_RED, 0);           // life ring
    for (let y = -44; y < 0; y++) { put(70, y, WOOD, -14); if (y > -40) put(71, y, WOOD, -4); }           // mast
    for (let x = 64; x < 88; x++) put(x, -8, WOOD, -20);                                                   // boom
    for (let y = -40; y < -8; y++) for (let x = 72; x < 72 + Math.min(16, Math.round((y + 41) * 0.5)); x++) deco(x, y, 0, D_PAPER, 0); // sail
    for (let y = -44; y < -40; y++) for (let x = 72; x < 78; x++) deco(x, y, 0, D_RED, 0);               // pennant
    const b = makeBodyCells(cells, 0, 0, 0, 0, decos);
    b.cd = 0; b.isBoat = true;
  }
  // --- a little rowboat further out
  {
    const L = 26, x0 = Math.floor(lakeInfo.x0 + W * 0.78 - L / 2), cells = [];
    for (let x = 0; x < L; x++) {
      const t = x / (L - 1), d = 1 + Math.round(3 * Math.pow(Math.sin(Math.PI * t), 0.5)), lip = x < 2 || x > L - 3 ? -1 : 0;
      for (let y = lip; y <= d; y++) cells.push([x0 + x, deck + 1 + y, WOOD, (y <= lip ? 14 : y === d ? -24 : -4) + (rand(-5, 5) | 0)]);
    }
    for (let x = 9; x < 17; x++) cells.push([x0 + x, deck, WOOD, 20]); // bench
    for (let k = 0; k < 9; k++) cells.push([x0 + 5 + k, deck - 2 - Math.round(k * 0.45), WOOD, -12]); // an oar
    const b = makeBodyCells(cells, 0, 0, 0, 0, null);
    b.cd = 0; b.isBoat = true;
  }
}
// water holds things up: wood floats (and rights itself), stone sinks slowly
function buoyancy(b) {
  if (!b.inWater && (frame + (b.age | 0)) % 4 !== 0) return; // dry bodies only need checking now and then
  if (!waterCount || !areaHas(b.x - b.rad, b.y - b.rad, b.x + b.rad, b.y + b.rad, true)) { b.inWater = false; return; }
  const cos = Math.cos(b.a), sin = Math.sin(b.a), step = Math.max(1, (b.M / 70) | 0);
  let sub = 0, tot = 0, sx = 0, k = 0;
  for (let li = 0; li < b.w * b.h; li++) {
    if (!b.data[li] || (k++ % step)) continue;
    tot++;
    const qx = (li % b.w) * CELL + 2 - b.ox, qy = ((li / b.w) | 0) * CELL + 2 - b.oy;
    const px = b.x + qx * cos - qy * sin, py = b.y + qx * sin + qy * cos, gx = (px / CELL) | 0, gy = (py / CELL) | 0;
    if (gy >= 0 && gy < GH && water[gy * GW + WX(gx)]) { sub++; sx += px; }
  }
  b.inWater = sub > 0;
  if (!sub) return;
  const fr = sub / tot, lift = G * 0.85 * fr * (b.woody ? 2.3 : 0.5);
  b.vy -= lift; b.vx *= 0.97; b.vy *= 0.93; b.av *= 0.9;
  b.av -= (sx / sub - b.x) * lift * 0.0006; // the lift acts where it's submerged: tips it back upright
  b.rest = 0;
}
// ---- things flying through the sky: a jetliner up high and little prop planes. Smash into them.
const sky = { t: [600, 200, 300], n: [0, 0, 0] };
function aircraftCells(kind, dir) {
  const cells = [], decos = [], put = (x, y, m, sh) => cells.push([dir > 0 ? x : -x, y, m, sh | 0]);
  const deco = (x, y, bk, pr, sh) => decos.push([dir > 0 ? x : -x, y, bk, pr, sh | 0]);
  if (kind === 0) { // a 38m airliner: hollow cabin with seats and windows, swept tail, wing and engine
    const L = 318, R = 17;
    const prof = lx => {
      let top = -R, bot = R;
      if (lx > L - 38) { const t = (lx - (L - 38)) / 38, h = Math.sqrt(Math.max(0, 1 - t * t)); top = -Math.round(R * h); bot = Math.round(R * Math.min(1, h * 1.15)); } // rounded nose
      if (lx < 80) bot = R - Math.round((80 - lx) * 0.2);                // tail cone sweeps up
      if (lx < 24) top = -R + Math.round((24 - lx) * 0.25);
      return [top, bot];
    };
    for (let lx = 0; lx <= L; lx++) {
      const [top, bot] = prof(lx);
      for (let y = top; y <= bot; y++) {
        const skin = y <= top + 1 || y >= bot - 1 || lx < 6 || lx > L - 30;
        if (skin) {
          let m = METAL, sh = 34;
          if (lx > L - 30 && lx < L - 10 && y > top + 1 && y < top + 8) m = GLASS;  // cockpit windscreen
          if (y >= bot - 1) sh = 8;                                                    // darker belly
          put(lx, y, m, sh + (Math.random() * 6 | 0));
        } else if (y === bot - 2 && lx > 30 && lx < L - 34) put(lx, y, METAL, -10);   // cabin floor
        else {
          let bk = D_APPL, pr = 0;
          if (y >= -6 && y <= -3 && lx % 7 < 2 && lx > 34 && lx < L - 36) bk = D_WATER;     // windows
          else if (y === 1 || y === 2) bk = D_BLUE;                                      // livery stripe on the cabin wall
          if (lx > 36 && lx < L - 38 && lx % 8 < 3 && y > bot - 9 && y < bot - 2) pr = D_BLUE; // seats
          if (lx > 36 && lx < L - 38 && lx % 8 === 0 && y > bot - 13 && y <= bot - 9) pr = D_BLUE; // seat backs
          deco(lx, y, bk, pr, -8);
        }
      }
    }
    for (let lx = 4; lx < 64; lx++) { // tail fin, leading edge swept back
      const h = lx < 26 ? 52 : Math.round(52 * (64 - lx) / 38), top = prof(lx)[0];
      for (let y = top - 1; y > top - 1 - h; y--) put(lx, y, METAL, (lx + y) % 9 === 0 ? 10 : 28);
    }
    for (let lx = -8; lx < 40; lx++) for (let y = -3; y <= -1; y++) put(lx, y + prof(Math.max(0, lx))[0] + 8, METAL, 14); // horizontal stabiliser
    for (let lx = 118; lx < 222; lx++) for (let y = 0; y < 3; y++) put(lx, R - 4 + y + Math.round((lx - 118) * 0.03), METAL, 0); // wing root
    for (let lx = 128; lx < 176; lx++) for (let y = R + 4; y < R + 23; y++) { // engine nacelle with a dark intake
      const intake = lx > 171 && y > R + 6 && y < R + 21;
      put(lx, y, METAL, intake ? -70 : (y === R + 4 || y === R + 22 ? 0 : 22));
    }
    for (let y = R; y < R + 4; y++) for (let lx = 146; lx < 160; lx++) put(lx, y, METAL, 4); // pylon
  } else if (false) {
    const L = 120;
    for (let lx = 0; lx < L; lx++) {
      let top = -5, bot = 5;
      if (lx > L - 12) { const t = (L - lx) / 12; top = -Math.round(5 * Math.sqrt(t)); bot = Math.round(5 * Math.sqrt(t)); } // rounded nose
      if (lx < 22) bot = 5 - Math.round((22 - lx) * 0.32);                                                                    // tail upsweep
      for (let y = top; y <= bot; y++) {
        let m = METAL, sh = 40;
        if (y === -2 && lx > 16 && lx < L - 14 && lx % 3 === 0) m = GLASS;                                                    // cabin windows
        if (lx > L - 10 && y < 0 && y > top) m = GLASS;                                                                         // cockpit
        if (y === 1 || y === 2) sh = lx % 2 ? -30 : -26;                                                                        // livery stripe
        put(lx, y, m, sh + (Math.random() * 6 | 0));
      }
    }
    for (let lx = 2; lx < 18; lx++) for (let y = -6; y > -6 - Math.min(16, (18 - lx) * 1.2); y--) put(lx, y, METAL, -20);   // tail fin
    for (let lx = 0; lx < 16; lx++) put(lx, -1, METAL, -40);                                                                    // stabilizer
    for (let lx = 48; lx < 82; lx++) { put(lx, 2, METAL, -45); put(lx, 3, METAL, -45); }                                       // wing root
    for (let lx = 56; lx < 70; lx++) for (let y = 6; y < 10; y++) put(lx, y, METAL, y === 6 || lx === 69 ? -50 : -15);      // engine
  } else if (kind === 1) { // an 8m high-wing prop plane
    const L = 68;
    for (let lx = 0; lx < L; lx++) {
      const top = lx < 26 ? -2 - Math.round(lx * 0.12) : -6, bot = lx < 26 ? 2 + Math.round(lx * 0.12) : lx > L - 8 ? 4 : 6;
      for (let y = top; y <= bot; y++) put(lx, y, lx > 38 && lx < 54 && y < 0 && y > top ? GLASS : (y === 1 ? METAL : BRICK), y === 1 ? 30 : 10);
    }
    for (let lx = 0; lx < 14; lx++) for (let y = -3; y > -3 - (14 - lx); y--) put(lx, y, BRICK, -10);       // tail fin
    for (let lx = -4; lx < 16; lx++) put(lx, -1, METAL, 10);                                                    // stabiliser
    for (let lx = 34; lx < 50; lx++) for (let y = -9; y <= -7; y++) put(lx, y, METAL, 24);                     // high wing
    for (let k = 0; k < 7; k++) put(44 + k, -6 + k, METAL, -20);                                               // wing strut
    for (let y = 7; y < 11; y++) { put(30, y, METAL, -30); put(52, y, METAL, -30); }                           // landing gear
    for (let y = -8; y <= 8; y++) put(L, y, METAL, -40);                                                        // propeller
  } else { // a 58m blimp: a thin skin over a hollow envelope, tail fins and a gondola slung underneath
    const L = 480, H = 60;
    for (let lx = 0; lx < L; lx++) {
      const hh = hh0(lx);
      for (let y = -hh; y <= hh; y++) {
        if (Math.abs(y) >= hh - 1 || lx < 2 || lx > L - 3) put(lx, y, METAL, 36 + (y > 0 ? -10 : 0));
        else deco(lx, y, Math.abs(y) < 4 ? D_BLUE : D_APPL, 0, -18 + (lx % 24 === 0 ? -10 : 0)); // the envelope's insides, with ribs
      }
    }
    for (let lx = 8; lx < 70; lx++) { const f = Math.round((70 - lx) * 0.55); // fins
      for (let y = hh0(lx); y < hh0(lx) + f; y++) put(lx, y, METAL, -24); for (let y = -hh0(lx); y > -hh0(lx) - f; y--) put(lx, y, METAL, -24); }
    for (let lx = 200; lx < 300; lx++) for (let y = H; y < H + 24; y++) { // gondola
      const edge = lx === 200 || lx === 299 || y === H + 23 || y === H;
      if (edge) put(lx, y, METAL, 0);
      else if (y > H + 5 && y < H + 13 && lx % 9 < 6) put(lx, y, GLASS, 0);
      else deco(lx, y, D_APPL, 0, -6);
    }
    function hh0(lx) { const t = (lx - L / 2) / (L / 2); return Math.round(H * Math.pow(Math.max(0, 1 - t * t), 0.6)); }
  }
  return { cells, decos };
}
function spawnAircraft(kind) {
  const dir = Math.random() < 0.5 ? 1 : -1;
  const above = kind === 0 ? rand(5800, 7200) : kind === 1 ? rand(3800, 4600) : rand(4600, 5600); // height above the street
  const { cells, decos } = aircraftCells(kind, dir);
  let mn = 1e9, mx = -1e9; for (const c of cells) { if (c[0] < mn) mn = c[0]; if (c[0] > mx) mx = c[0]; }
  const cg = Math.round(cam.x / CELL), gx = dir > 0 ? cg - Math.round(GW * 0.42) - mx : cg + Math.round(GW * 0.42) - mn, gy = Math.round((GROUND_ROW * CELL - above) / CELL);
  for (const c of cells) { c[0] += gx; c[1] += gy; }
  for (const d of decos) { d[0] += gx; d[1] += gy; }
  const b = makeBodyCells(cells, 0, 0, 0, 0, decos);
  const sp = kind === 0 ? 9 : kind === 1 ? 6 : 1.4;
  b.fly = { vx: dir * sp, y: b.y, M0: b.M, kind }; b.plane = kind; b.vx = dir * sp; b.cd = 0;
  assignSections(b, kind === 0 ? 6 : 3);
}
function boostFx(f) {
  const on = f.inp.boost && !f.ko && f.state !== 'launched' && f.state !== 'down' && f.state !== 'hitstun';
  f.boostVis = clamp((f.boostVis || 0) + (on ? 0.15 : -0.12), 0, 1);
  if (!on) return;
  if (!f.prev.boost) { // the moment you power up
    addRing(f.x, f.y - 30, 10, 70, 12, f.skin.aura, 4); addRing(f.x, f.y, 6, 50, 10, '255,255,255', 2);
    for (let k = 0; k < 10; k++) addDust(f.x + rand(-20, 20), f.y - 2, rand(-4, 4), -rand(0.5, 2), rand(8, 14), 30, '200,190,175');
    Sfx.whoosh(0.45);
  }
  const sp = Math.hypot(f.vx, f.vy);
  for (let k = 0; k < 2; k++) { // flames licking up around the body
    const side = Math.random() < 0.5 ? -1 : 1;
    addAura(f.x + side * rand(6, 16), f.y - rand(4, 60), -f.vx * 0.3 + side * rand(0, 0.6), -rand(1.5, 3.5) - f.vy * 0.2, rand(12, 20), Math.random() < 0.3 ? '255,255,255' : f.skin.aura, rand(5, 9));
  }
  if (sp > 6 && frame % 2 === 0) addStreak(f.x - Math.sign(f.vx) * 18, f.y - rand(10, 55), -f.vx / (sp || 1), -f.vy / (sp || 1), 18 + sp);
}
function updateSkyTraffic() {
  if (game.mode !== 'play') return;
  const live = [0, 0, 0]; for (const b of bodies) if (b.plane != null) live[b.plane]++;
  const max = [1, 2, 0], gap = [[900, 1800], [500, 1100], [1500, 2600]]; // no blimp (kind 2): it never felt right
  for (let k = 0; k < 3; k++) if (live[k] < max[k] && --sky.t[k] <= 0) { sky.t[k] = Math.floor(rand(gap[k][0], gap[k][1])); if (bodies.length < MAX_BODIES - 4) spawnAircraft(k); }
}
// a hard enough hit breaks an aircraft into several burning pieces that each fall on their own
function breakAircraft(b, px, py, imp, why) {
  if (b.M <= 0) return;
  if (b.fly) crashAircraft(b, why);
  const n0 = bodies.length;
  b.wreck = true;
  splitVehicle(b, px, py, imp);
  for (let k = n0; k < bodies.length; k++) { const q = bodies[k]; if (q.M > 120) { q.crashing = true; q.wreck = true; q.av += rand(-0.02, 0.02); } }
  for (let i = 0; i < 40; i++) addAura(px + rand(-30, 30), py + rand(-20, 20), rand(-5, 5), rand(-5, 3), rand(24, 44), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(8, 18));
  envSfx(px, py, () => Sfx.boom(0.8));
}
function crashAircraft(b, why) { if (!b.fly) return; return envSfx(b.x, b.y, () => crashAircraftAt(b, why)); }
const diveVoices = [];
function updateDiveSounds() {
  for (const b of bodies) if (b.crashing && b.plane != null && !b.diveV && diveVoices.length < 2 && !paused) { const h = Sfx.dive(); if (h) { b.diveV = h; diveVoices.push(b); } }
  for (let k = diveVoices.length - 1; k >= 0; k--) {
    const b = diveVoices[k];
    if (!b.crashing || b.M <= 0 || !bodies.includes(b) || paused) { Sfx.humStop(b.diveV); b.diveV = null; diveVoices.splice(k, 1); continue; }
    let d = Infinity; for (const f of fighters) d = Math.min(d, Math.hypot(nearX(b.x, f.x) - f.x, b.y - f.y));
    const near = clamp(1.25 - d / 2200, 0.08, 1), sp = Math.hypot(b.vx, b.vy);
    Sfx.diveSet(b.diveV, 240 + 950 * Math.exp(-b.age / 220) + sp * 6, (0.02 + Math.min(0.05, sp * 0.0018)) * near);
  }
}
function stopDiveSounds() { for (const b of diveVoices) { Sfx.humStop(b.diveV); b.diveV = null; } diveVoices.length = 0; }
function crashAircraftAt(b, why) {
  roundStats.planes++;
  b.fly = null; b.crashing = true; b.av = rand(-0.012, 0.012) + (b.vx > 0 ? 0.006 : -0.006);
  addFlash(b.x, b.y, 200, 14, '255,180,80'); shakeAt(6, b.x, b.y); envSfx(b.x, b.y, () => Sfx.engineBlow());
  for (let i = 0; i < 30; i++) addAura(b.x + rand(-40, 40), b.y + rand(-15, 15), rand(-3, 3), rand(-4, 1), rand(20, 40), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(6, 14));
  if (why) addText(why, b.x, b.y - 60, '255,200,120');
}
function updateBodies() {
  if (bodies.length > MAX_BODIES * 1.5 && frame % 10 === 0) { // too many rigid chunks: the smallest crumble into plain debris
    const small = bodies.filter(b => !b.fly && !b.isBoat && !b.crashing && !b.car && !b.held && b.M < 400).sort((a, b) => a.M - b.M);
    for (let k = 0; k < Math.min(small.length, bodies.length - MAX_BODIES * 1.3); k++) { const b = small[k]; crumbleBody(b, b.x, b.y, b.rad + 8, b.vx, b.vy); b.M = 0; }
  }
  for (let k = bodies.length - 1; k >= 0; k--) {
    const b = bodies[k];
    if (b.M <= 0) { bodies.splice(k, 1); continue; }
    b.age++; if (b.cd > 0) b.cd--;
    buoyancy(b);
    if (b.held) { if (!b.held.held || b.held.held.obj !== b) b.held = null; else continue; }
    if (b.thrownBy != null && b.age % 10 === 0 && Math.hypot(b.vx, b.vy) < 2) b.thrownBy = null;
    if (b.car) { // traffic: on fire it burns down and blows; driving it follows the road
      const C = b.car;
      if (C.burn > 0) {
        if (frame % 2 === 0) { addAura(b.x + rand(-30, 30), b.y - rand(0, 20), rand(-1, 1), -rand(1, 4), rand(18, 32), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(6, 12)); addDust(b.x + rand(-20, 20), b.y - 20, rand(-0.5, 0.5), -rand(1, 2.5), rand(14, 26), rand(80, 140), '40,36,36'); }
        if (--C.burn <= 0) carBoom(b);
      } else if (C.boomed && frame % 6 === 0) addDust(b.x + rand(-20, 20), b.y - 16, rand(-0.4, 0.4), -rand(0.6, 1.6), rand(12, 22), rand(80, 160), '45,42,42');
    }
    if (b.car && b.car.drive) {
      const C = b.car, d = Math.sign(C.vx), gx = WX(Math.floor(b.x / CELL)), ah = WX(Math.floor((b.x + d * (b.w * CELL / 2 + 24)) / CELL));
      const roadAt = x => { for (let y = surf[x] - 1; y <= surf[x] + 5; y++) if (grid[y * GW + x]) return true; return false; };
      if (C.turnT > 0) C.turnT--;
      const blocked = !cityCol(ah) || Math.abs(surf[ah] - surf[gx]) > 6 || water[(surf[ah] - 1) * GW + ah];
      if (blocked && !(C.turnT > 0)) { mirrorBody(b); C.vx = -C.vx; C.turnT = 120; }
      const wait = blocked && C.turnT > 0; // blocked both ways: sit tight instead of shuffling back and forth
      if (!roadAt(WX(gx - 9)) && !roadAt(WX(gx + 9))) { stopCar(b); if (b.M <= 0) { bodies.splice(k, 1); continue; } } // the road's been blown away: down it goes
      if (b.car.drive) { b.vx = wait ? 0 : C.vx; b.vy = (surf[gx] * CELL - C.off - b.y) * 0.3; b.av = 0; }
      if (b.car.drive) { const sl = Math.atan2((surf[WX(gx + 8)] - surf[WX(gx - 8)]) * CELL, 16 * CELL); b.a += (sl - b.a) * 0.2; }
    } else
    if (b.train) { // on the rails: constant speed, plowing rubble off the track ahead
      const T = b.train;
      b.vx = T.vx; b.vy = (T.y - b.y) * 0.3; b.av = 0; b.a *= 0.8;
      const nose = b.x + Math.sign(T.vx) * (T.half + 2);
      if (frame % 2 === 0) carveRect(Math.min(nose, nose + T.vx * 3), (subway.rail - 33) * CELL, Math.max(nose, nose + T.vx * 3), subway.rail * CELL - 1, 3.2, 0.6, T.vx * 1.6, -2);
      if (!T.honked) for (const f of fighters) if (Math.sign(f.x - nose) === Math.sign(T.vx) && Math.abs(f.x - nose) < 900 && Math.abs(f.y - subway.rail * CELL) < 160) { T.honked = true; envSfx(nose, b.y, () => Sfx.horn(1)); }
      if (frame % 2 === 1) { // something the plow couldn't clear (a steel wreck on the line)
        const ax = nose + Math.sign(T.vx) * 3;
        for (const yy of [6, 14, 22]) if (solidPt(ax, (subway.rail - yy) * CELL)) { derailTrain(b, 'TRAIN WRECK!'); break; }
      }
      if (b.train && b.M < T.M0 * 0.8) derailTrain(b, 'DERAILED!');
    } else
    if (b.fly) { // cruising: holds its altitude and speed until something wrecks it
      b.vx = b.fly.vx; b.vy = (b.fly.y + Math.sin(b.age * 0.015) * 8 - b.y) * 0.05; b.av = 0; b.a *= 0.9;
      if (b.M < b.fly.M0 * 0.88) crashAircraft(b, b.plane === 0 ? 'MAYDAY!' : null);
      if (b.fly && (b.fly.dist = (b.fly.dist || 0) + Math.abs(b.fly.vx)) > WORLD_W * 0.85) { bodies.splice(k, 1); continue; } // flown on past us
    } else {
    b.vy = Math.min(b.vy + G * 0.85, b.crashing ? 40 : 26); b.vx *= 0.998; b.av = clamp(b.av * 0.996, -0.15, 0.15);
    }
    if (b.crashing && !b.meteor && b.M > 40 && b.age % 18 === 0 && Math.random() < 0.7 && b.edge.length) {
      const li = b.edge[(Math.random() * b.edge.length) | 0], cs = Math.cos(b.a), sn = Math.sin(b.a);
      const qx = (li % b.w) * CELL + 2 - b.ox, qy = ((li / b.w) | 0) * CELL + 2 - b.oy;
      crumbleBody(b, b.x + qx * cs - qy * sn, b.y + qx * sn + qy * cs, b.vehicle ? rand(4, 8) : rand(8, 18), b.vx * 0.6 + rand(-3, 3), b.vy * 0.5 - rand(1, 4));
    }
    if (b.crashing && b.M > 900 && !b.fly && !b.meteor && Math.random() < 0.01) { breakAircraft(b, b.x + rand(-b.rad, b.rad) * 0.4, b.y, 8); if (b.M <= 0) { bodies.splice(k, 1); continue; } }
    if (b.crashing && frame % 2 === 0) { // trailing fire and black smoke all the way down
      addAura(b.x + rand(-b.rad, b.rad) * 0.3, b.y + rand(-10, 10), rand(-1, 1), rand(-2, 0), rand(18, 30), Math.random() < 0.5 ? '255,150,40' : '255,80,20', rand(8, 16));
      addDust(b.x + rand(-b.rad, b.rad) * 0.3, b.y, -b.vx * 0.2 + rand(-1, 1), -rand(0.5, 2), rand(20, 40), rand(80, 140), '45,40,40');
    }
    const sp = Math.hypot(b.vx, b.vy) + Math.abs(b.av) * b.rad;
    const n = clamp(Math.ceil(sp / 3), 1, 12);
    let contact = false;
    const offWorld = false, xBefore = b.x, yBefore = b.y;
    for (let s = 0; s < n; s++) {
      const ox = b.x, oy = b.y, oa = b.a;
      b.x += b.vx / n; b.y += b.vy / n; b.a += b.av / n;
      const c = offWorld || b.train || (b.car && b.car.drive) || b.held ? null : bodyContacts(b);
      if (c && b.fly) crashAircraft(b, 'CRASH!'); // flew into a tower
      if (c && b.train) derailTrain(b, 'TRAIN WRECK!'); // hit something it couldn't plow through
      if (c && b.meteor && ((b.meteor.gy !== -Infinity && b.y < b.meteor.gy - 90) || b.age < 10)) { // still above its target: it ploughs straight through
        carve(c.px, c.py, 80, 5.2, { push: [b.vx * 0.5, b.vy * 0.5], debris: 0.5, out: 6, frag: 0.5, scorch: true, cracks: false });
        continue;
      }
      if (c && b.meteor) { // SKYFALL lands
        const H = b.meteor, R = 150; b.meteor = null; b.crashing = false;
        carve(c.px, c.py, R, 5.2, { debris: 0.6, out: 10, frag: 0.6, settle: 0.7, scorch: true, push: [b.vx * 0.4, -10] });
        for (let k = 0; k < 6; k++) crackWalk(c.px / CELL, c.py / CELL, rand(0, 6.28), 30, 0, true);
        for (let i = 0; i < 90; i++) { const a = rand(0, 6.28), v = rand(4, 18); addAura(c.px, c.py, Math.cos(a) * v, Math.sin(a) * v - 4, rand(28, 50), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(10, 22)); }
        addShockwave(c.px, c.py, 720, 1); igniteArea(c.px, c.py, 200, 0.08); smokeBurst(c.px, c.py, 16, 120, 0, -5, 60);
        addFlash(c.px, c.py, 800, 20, '255,170,80'); flashA = Math.max(flashA, 0.6); impactT = Math.max(impactT, 3); impactAt = [c.px, c.py];
        shakeAt(30, c.px, c.py); camKick = Math.max(camKick, 0.22); rollKick(0.07); envSfx(c.px, c.py, () => { Sfx.boom(1); Sfx.rumble(1); Sfx.planeCrash(); });
        const o = other(H.owner);
        if (Math.hypot(nearX(c.px, o.x) - o.x, o.y - 30 - c.py) < 230) ultHit(H, o, 0.25, Math.sign(o.x - c.px || 1) * 18, -16, o.x, o.y - 30);
        else if (Math.hypot(nearX(c.px, o.x) - o.x, o.y - 30 - c.py) < 480 && !o.ko) envLaunch(o, Math.sign(o.x - c.px || 1) * 16, -12, 30);
      }
      if (c && b.crashing) { // the moment it hits the ground: a fireball
        b.crashing = false;
        const R = b.plane === 1 ? 40 : 80;
        carve(c.px, c.py, R, 2.6, { debris: 0.5, out: 8, frag: 0.5, settle: 0.7, scorch: true, push: [b.vx * 0.6, -8] });
        impactFx(c.px, c.py, 1, R); addFlash(c.px, c.py, R * 4, 18, '255,150,50'); smokeBurst(c.px, c.py, 14, R * 0.8, 0, -4, 50);
        for (let i = 0; i < 60; i++) { const a = rand(0, 6.28), v = rand(3, 14); addAura(c.px, c.py, Math.cos(a) * v, Math.sin(a) * v - 3, rand(24, 44), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(8, 18)); }
        shatterGlass(c.px, c.py, R * 3); shakeAt(18, c.px, c.py); camKick = Math.max(camKick, 0.1); envSfx(c.px, c.py, () => { Sfx.boom(1); Sfx.rumble(0.9); Sfx.planeCrash(); });
        for (const f of fighters) { const d = Math.hypot(f.x - c.px, f.y - 30 - c.py); if (d < R * 2.5 && !f.ko) envLaunch(f, Math.sign(f.x - c.px) * 14, -12, 8); }
      }
      if (c) { b.x = ox; b.y = oy; b.a = oa; contact = true; resolveContact(b, c); }
      if (b.M <= 0) break;
    }
    // a chunk embedded in terrain (rubble settled into its space) gets pushed back every substep while its speed keeps
    // growing, so it hung frozen in mid-air until it timed out: pinned like that for 20 frames, it settles where it is
    if (contact && !b.fly && !b.train && !b.held && !(b.car && b.car.drive) && Math.abs(b.x - xBefore) + Math.abs(b.y - yBefore) < 0.01 && sp > 2) b.stuck = (b.stuck || 0) + 1; else b.stuck = 0;
    if (b.stuck > 20) { settleBody(b); bodies.splice(k, 1); continue; }
    if (b.M > 0 && !b.frag) for (const f of fighters) if (b.M > 0) bodyVsFighter(b, f);
    if (b.M <= 0) { bodies.splice(k, 1); continue; }
    const held = contact || b.onBody > 0;
    if (held && Math.hypot(b.vx, b.vy) < 0.7 && Math.abs(b.av) < 0.006) b.rest++;
    else if (!held) b.rest = 0;
    if (b.onBody > 0) b.onBody--;
    if (b.y > WORLD_H + 300) { bodies.splice(k, 1); continue; }
    if (!b.isBoat && !b.inWater && !b.fly && !b.train && !(b.car && (b.car.drive || b.car.burn > 0)) && !b.held && !b.crashing && !(b.onBody > 0 && b.age < 900 && Math.hypot(b.vx, b.vy) > 0.7) && ((b.rest > (b.frag ? 5 : 10) && (contact || !b.onBody)) || b.age > (b.frag ? 400 : 900) && b.plane == null)) { settleBody(b); bodies.splice(k, 1); }
  }
}

// ---------------------------------------------------------------- carving
const ehp = (i, m) => MATS[m].hp * (1 - dmg[i] * 0.0033);
// How each material breaks. frag: how much of it breaks into rigid chunks (vs particles); core: inner fraction of
// a blast that's pulverized; group: how chunks are cut (brick units, planks along the grain, or Voronoi of ~seed cells)
const MB = [];
MB[DIRT] = { frag: 0, core: 1, dust: 1.4, size: [1, 1.7] };
MB[GRASS] = { frag: 0, core: 1, dust: 1.0, size: [1, 1.4] };
MB[STONE] = { frag: 1.6, core: 0.15, dust: 0.6, size: [1, 2.3], seed: 18 };
MB[BRICK] = { frag: 1.5, core: 0.25, dust: 0.9, size: [1, 1.8], group: 'brick' };
MB[CONCRETE] = { frag: 1.4, core: 0.25, dust: 1.2, size: [1, 2.1], seed: 13 };
MB[GLASS] = { frag: 0, core: 1, dust: 0, size: [0.6, 1] };
MB[METAL] = { frag: 1.0, core: 0, dust: 0, size: [1, 1.5], seed: 24 };
MB[WOOD] = { frag: 1.2, core: 0.1, dust: 0.2, size: [1, 1.3], group: 'plank' };
MB[BEDROCK] = { frag: 0, core: 1, dust: 0, size: [1, 1] };
MB[CRYSTAL] = { frag: 0, core: 1, dust: 0.3, size: [0.6, 1.2] };
MB[BONE] = { frag: 1.2, core: 0.2, dust: 0.8, size: [1, 1.6], seed: 10 };
for (const m of [12, 13, 14, 15]) MB[m] = { frag: 1.0, core: 0, dust: 0, size: [1, 1.4], seed: 20 };
MB[HELLSTONE] = { frag: 1.6, core: 0.15, dust: 0.6, size: [1, 2.3], seed: 18 };
MB[OBSIDIAN] = { frag: 1.5, core: 0.1, dust: 0.2, size: [1, 1.8], seed: 12 };
MB[HELLCRUST] = { frag: 1.6, core: 0.2, dust: 0.5, size: [1, 2.2], seed: 18 };
MB[REBAR] = { frag: 0, core: 1, dust: 0, size: [1, 1.2] };
let SETTLE = 0.5;
let PUSH = null; // [ux, uy, speed] of whatever is smashing through, during a carve
// Debris velocity for a cell at unit offset (nx, ny) from the impact. With a push (a body or fist driving
// through), material is thrown ahead along the push in a cone at roughly the pusher's speed, and nothing
// flies back toward the attacker. Without one (explosions), it bursts out radially.
function impactVel(nx, ny, out, dvx, dvy, k) {
  if (PUSH) {
    const [ux, uy, ds] = PUSH;
    const fw = Math.max(0, nx * ux + ny * uy);          // only the forward half of the radial burst
    const along = Math.min(28, ds * rand(0.45, 1.0)) * k;
    const perp = (Math.random() - 0.5) * ds * 0.45 * k;  // cone spread
    return [ux * along - uy * perp + nx * out * 0.3 * fw, uy * along + ux * perp + ny * out * 0.3 * fw - rand(0, 1.5)];
  }
  const s = rand(0.3, 1) * out;
  return [nx * s + dvx * rand(0.3, 0.8), ny * s + dvy * rand(0.3, 0.8) - rand(0, 2)];
}
// Blast a roughly circular hole. The core is pulverized into dust/particles, the outer ring breaks
// into rigid chunks, surrounding material is weakened and cracked, furniture is wrecked.
const wreck = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, n: 0 };
const blankStats = () => ({ civs: 0, collapses: 0, cells: 0, planes: 0, slams: 0, hit: { v: 0, who: -1 }, alt: { v: 0, who: -1 }, speed: { v: 0, who: -1 }, combo: { v: 0, who: -1 } });
let roundStats = blankStats();
const best = (rec, v, who) => { if (v > rec.v) { rec.v = v; rec.who = who; } };
function carve(cx, cy, r, power, o = {}) {
  const dK = SET.destruction * DESTRUCTION_BASE;
  r *= 0.55 + 0.45 * dK; power *= dK; // settings
  if (power >= 1 && civs.length) civBlast(cx, cy, r, power, o.vx || 0, o.vy || 0);
  const gx0 = Math.floor((cx - r * 1.25) / CELL), gx1 = Math.floor((cx + r * 1.25) / CELL);
  const gy0 = Math.max(0, Math.floor((cy - r * 1.25) / CELL)), gy1 = Math.min(GH - 1, Math.floor((cy + r * 1.25) / CELL));
  const dvx = o.vx || 0, dvy = o.vy || 0, deb = o.debris == null ? 0.25 : o.debris, out = o.out == null ? 4 : o.out;
  const scorch = o.scorch !== false, fragP = o.frag == null ? 0.45 : o.frag;
  SETTLE = o.settle || 0.5;
  if (o.push) { const ds = Math.hypot(o.push[0], o.push[1]); PUSH = ds > 0.5 ? [o.push[0] / ds, o.push[1] / ds, ds] : null; }
  else PUSH = null;
  let hard = 0, n = 0, glass = 0, metal = 0, wood = 0, rock = 0, deco = 0, stressed = 0, dented = 0, crystal = 0;
  const pieces = {}, bends = [];
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) {
    const i = y * GW + WX(x), m = grid[i];
    if (!m && !prop[i] && !back[i] && !water[i]) continue;
    const px = x * CELL + 2 - cx, py = y * CELL + 2 - cy;
    const dist = Math.sqrt(px * px + py * py), d = dist / r;
    if (d > 1.25) continue;
    const nx = px / (dist || 1), ny = py / (dist || 1);
    if (water[i] && d < 1) {
      removeWaterAt(i);
      if (o.steam) { if (Math.random() < 0.08) addDust(x * CELL + 2, y * CELL + 2, rand(-1, 1), -rand(1, 2.5), rand(10, 18), 50, '235,240,245'); }
      else if (Math.random() < 0.7) { const v = impactVel(nx, ny, out * 1.3, dvx, dvy, 1); spawnDrop(x * CELL + 2, y * CELL + 2, v[0], v[1] - 1); }
    }
    // interior layers: furniture always breaks, back walls (plaster) break to moderate hits
    if (d < 1 && (prop[i] || (back[i] && power * (1.3 - d * 0.5) >= 0.5))) {
      const c = prop[i] || back[i];
      if (prop[i]) { prop[i] = 0; if (Math.random() < 0.55) { const v = impactVel(nx, ny, out, dvx, dvy, 0.8); spawnDecoDebris(x * CELL + 2, y * CELL + 2, c, v[0], v[1]); } }
      else if (d < 0.85) { ruinBack(i, power * (1.3 - d * 0.5)); if (Math.random() < 0.12) spawnDecoDebris(x * CELL + 2, y * CELL + 2, c, nx * out * 0.5 + dvx * 0.4, ny * out * 0.5 + dvy * 0.4); }
      paintDeco(i); deco++;
    }
    if (!m) continue;
    if (d < 0.8 + Math.random() * 0.3 && m !== BEDROCK && ehp(i, m) <= power * (1.3 - d * 0.5)) {
      hard += MATS[m].hp; n++;
      const B = MB[m];
      if (m === GLASS || m === CRYSTAL) glass++; else if (m === METAL) metal++; else if (m === WOOD) wood++;
      if (m === CRYSTAL) crystal++; else if (m === BONE && !fossilFound) { fossilFound = true; addText('T-REX FOSSIL!', cx, cy - 50, '235,220,180'); }
      else if (m === STONE || m === CONCRETE || m === BRICK) rock++;
      if (B.frag > 0 && d > B.core && Math.random() < fragP * B.frag) (pieces[m] || (pieces[m] = [])).push([x, y, m, shade[i]]);
      else if (Math.random() < Math.min(0.92, deb * 2.2) * (m === WOOD ? 1.3 : 1)) {
        const v = impactVel(nx, ny, out, dvx, dvy, 1);
        spawnDebris(x * CELL + 2, y * CELL + 2, m, shade[i], v[0], v[1], false, CELL * rand(B.size[0], B.size[1]));
        if (m === WOOD && Math.random() < 0.5) { const v2 = impactVel(nx, ny, out * 1.5, dvx, dvy, 1.3); spawnDebris(x * CELL + 2, y * CELL + 2, m, shade[i], v2[0], v2[1], true); } // extra splinters
      }
      if (Math.random() < 0.05 * B.dust && DUSTCOL[m]) addDust(x * CELL + 2, y * CELL + 2, nx * out * 0.3 + dvx * 0.2, ny * out * 0.3 + dvy * 0.2 - 0.5, rand(8, 18), rand(40, 80), DUSTCOL[m]);
      if (m === CONCRETE && d > 0.4 && Math.random() < 0.1 && (grid[i + 1] === CONCRETE || grid[i + 1] === REBAR || grid[i - 1] === REBAR)) { grid[i] = REBAR; shade[i] = (rand(-14, 10) | 0); dmg[i] = 120; paint(i); continue; } // a slab's reinforcing bar survives
      grid[i] = 0; dmg[i] = 0; loose[i] = 0; paint(i); wakeAround(i);
    } else if (m !== BEDROCK) {
      const add = 90 * power / MATS[m].hp * (1.25 - d);
      if (add > 5) {
        dmg[i] = Math.min(255, dmg[i] + add);
        if (m === METAL) { dented++; shade[i] = Math.max(-90, shade[i] - 6); if (add > 20 && d < 1.1) bends.push([i, add]); } // metal dents and bends instead of cracking
        else if (m === STONE || m === CONCRETE || m === BRICK || m === WOOD) stressed++;
      }
      if (scorch) shade[i] = Math.max(-90, shade[i] - 12);
      paint(i);
    }
  }
  SETTLE = 0.5;
  if (bends.length) bendMetal(bends, cx, cy);
  if (n > 30 && power > 1.6 && o.cracks !== false) for (let k = 0; k < Math.min(5, n / 60); k++) { const a = rand(0, 6.28); crackWalk((cx + Math.cos(a) * r) / CELL, (cy + Math.sin(a) * r) / CELL, a, 8 + Math.min(30, n / 12), 0, false); }
  for (const m in pieces) fragmentize(pieces[m], cx, cy, out, dvx, dvy, MB[m]);
  PUSH = null;
  const loud = clamp(0.3 + (n + dented * 0.3) / 160, 0.3, 1.25), K0 = Sfx.getK(); Sfx.setK(K0 * loud);
  if (metal || dented > 3) {
    for (let k = 0; k < Math.min(30, metal * 2 + dented); k++) addSpark(cx + rand(-r, r) * 0.6, cy + rand(-r, r) * 0.6, rand(-8, 8) + dvx * 0.3, rand(-8, 4) + dvy * 0.3, rand(10, 22), '255,190,90');
    Sfx.metal(clamp((metal + dented) / 30, 0.2, 1));
  }
  if (wood > 4) Sfx.wood(clamp(wood / 40, 0.2, 1));
  if (crystal) { for (let k = 0; k < Math.min(45, crystal * 3); k++) addSpark(cx + rand(-r, r) * 0.6, cy + rand(-r, r) * 0.6, rand(-7, 7) + dvx * 0.3, rand(-8, 3) + dvy * 0.3, rand(16, 34), Math.random() < 0.5 ? '210,180,255' : '140,220,255'); Sfx.glass(); }
  if (deco) { decoDirty = true; if (deco > 12) Sfx.tick(); }
  if (n || stressed || dented) terrainDirty = true;
  if (n) {
    structDirty = true; roundStats.cells += n;
    if (n > 6) { wreck.x0 = Math.min(wreck.x0, cx - r); wreck.x1 = Math.max(wreck.x1, cx + r); wreck.y0 = Math.min(wreck.y0, cy - r); wreck.y1 = Math.max(wreck.y1, cy + r); wreck.n += n; }
    if (glass > 2) Sfx.glass();
    if (rock > 6) Sfx.rock(clamp(rock / 150, 0.15, 1));
    if (n > 25) Sfx.crumble(clamp(n / 400, 0.1, 1));
  }
  Sfx.setK(K0);
  // brittle materials crack around the impact, even when the hit wasn't strong enough to break them
  if (o.cracks !== false && power >= 0.7 && (stressed > 2 || n > 3)) crackBurst(cx, cy, r, Math.max(power, 1));
  return { hard, n };
}
function bendMetal(list, cx, cy) {
  const P = PUSH;
  const items = list.map(([i, add]) => {
    const x = i % GW, y = (i / GW) | 0;
    let dx, dy;
    if (P) { dx = P[0]; dy = P[1]; } else { dx = x * CELL + 2 - cx; dy = y * CELL + 2 - cy; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; }
    return { x, y, dx, dy, add, key: (x * CELL - cx) * dx + (y * CELL - cy) * dy };
  }).sort((a, b) => b.key - a.key); // move the far side first so the plate shifts as a piece instead of piling into itself
  let moved = 0; const done = new Map();
  for (const it of items) {
    const sx = Math.abs(it.dx) > 0.38 ? Math.sign(it.dx) : 0, sy = Math.abs(it.dy) > 0.38 ? Math.sign(it.dy) : 0;
    if (!sx && !sy) continue;
    const want = it.add > 80 ? 3 : it.add > 45 ? 2 : 1;
    // the whole thickness of steel in front of the hit gets shoved together, so the plate bows instead of tearing
    let ex = it.x, ey = it.y, len = 0;
    while (len < 8 && grid[(ey + sy) * GW + ex + sx] === METAL) { ex += sx; ey += sy; len++; }
    if (grid[(ey + sy) * GW + ex + sx] === METAL) continue; // too thick to bend here
    const key = ey * GW + ex, prev = done.get(key) || 0;
    if (prev >= want) continue;
    let x = it.x, y = it.y;
    for (let st = prev; st < want; st++) {
      const nx = ex + sx, ny = ey + sy;
      if (nx < 1 || ny < 1 || nx >= GW - 1 || ny >= GH - 1) break;
      const j0 = ny * GW + nx;
      if (grid[j0] || water[j0]) break;
      for (let k = 0, cx2 = ex, cy2 = ey; k <= len + (y - it.y) * 0; k++, cx2 -= sx, cy2 -= sy) { // shift the run one cell, far end first
        const i = cy2 * GW + cx2, j = (cy2 + sy) * GW + cx2 + sx;
        grid[j] = METAL; shade[j] = Math.max(-90, shade[i] - 3); dmg[j] = dmg[i];
        grid[i] = 0; dmg[i] = 0; loose[i] = 0; paint(i); paint(j); wakeAround(i); moved++;
      }
      ex += sx; ey += sy; x += sx; y += sy;
    }
    done.set(ey * GW + ex, want);
  }
  if (moved) { terrainDirty = true; structDirty = true; if (moved > 4) Sfx.metal(clamp(moved / 40, 0.2, 0.8)); }
}
// Cut the breaking material into chunks the way that material breaks, and launch them as tumbling rigid bodies:
// bricks come apart brick by brick, wood into planks along the grain, stone/concrete/metal into Voronoi chunks.
function fragmentize(pieces, cx, cy, out, dvx, dvy, B) {
  const n = pieces.length;
  const cellVel = (x, y) => {
    const dx = x * CELL + 2 - cx, dy = y * CELL + 2 - cy, l = Math.hypot(dx, dy) || 1;
    return impactVel(dx / l, dy / l, out, dvx, dvy, 1);
  };
  const room = MAX_BODIES - bodies.length;
  if (room <= 0 || n < 3) {
    for (const [x, y, m, s] of pieces) { const v = cellVel(x, y); spawnDebris(x * CELL + 2, y * CELL + 2, m, s, v[0], v[1], false, CELL * rand(B.size[0], B.size[1])); }
    return;
  }
  let groups;
  if (B.group === 'brick' || B.group === 'plank') {
    const map = new Map();
    for (const p of pieces) {
      let key;
      if (B.group === 'brick') { const row = Math.floor(p[1] / 3); key = row * 1000 + Math.floor((p[0] + (row % 2) * 3) / 6); }
      else key = Math.floor(p[0] / 2) * 1000 + Math.floor((p[1] + (Math.floor(p[0] / 2) % 3) * 3) / 9); // 2-wide planks, staggered
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    }
    groups = [...map.values()];
    if (groups.length > room) { // over budget: the extras become particles
      for (const g of groups.splice(room)) for (const [x, y, m, s] of g) { const v = cellVel(x, y); spawnDebris(x * CELL + 2, y * CELL + 2, m, s, v[0], v[1]); }
    }
  } else {
    const K = clamp(Math.round(n / rand(B.seed * 0.6, B.seed * 1.2)), 1, Math.min(12, room));
    const seeds = [];
    for (let k = 0; k < K; k++) seeds.push(pieces[(Math.random() * n) | 0]);
    groups = seeds.map(() => []);
    for (const p of pieces) {
      let best = 0, bd = 1e9;
      for (let k = 0; k < K; k++) { const dx = p[0] - seeds[k][0], dy = p[1] - seeds[k][1], dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; best = k; } }
      groups[best].push(p);
    }
  }
  for (const g of groups) {
    if (!g.length) continue;
    if (g.length < 3) { for (const [x, y, m, s] of g) { const v = cellVel(x, y); spawnDebris(x * CELL + 2, y * CELL + 2, m, s, v[0], v[1]); } continue; }
    let gx = 0, gy = 0;
    for (const p of g) { gx += p[0] * CELL + 2; gy += p[1] * CELL + 2; }
    gx /= g.length; gy /= g.length;
    let dx = gx - cx, dy = gy - cy;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    let vx, vy;
    if (PUSH) { [vx, vy] = impactVel(dx, dy, out, 0, 0, 0.85); vy -= rand(0.5, 2); } // chunks driven ahead of the impact
    else { const sp = out * rand(0.5, 1.3); vx = dx * sp + dvx * rand(0.4, 0.9); vy = dy * sp + dvy * rand(0.4, 0.9) - rand(1, 3); }
    // spin from the shove: chunks off one edge of the cone tumble one way, the other edge the other way
    const spin = PUSH ? (dx * PUSH[1] - dy * PUSH[0]) * -0.02 * Math.min(PUSH[2], 25) * rand(0.5, 1.2) : rand(-0.3, 0.3);
    makeBodyCells(g, vx, vy, clamp(spin + rand(-0.1, 0.1), -0.45, 0.45), 3, null);
  }
}
// Cracks: random walks outward from an impact that darken and weaken material. They stop at air and
// soft ground, branch occasionally, and make the next hit break along them.
function crackBurst(cx, cy, r, power) {
  const n = clamp(Math.round(power * 1.3), 1, 7);
  for (let k = 0; k < n; k++) {
    const a = rand(0, Math.PI * 2);
    crackWalk((cx + Math.cos(a) * r * 0.85) / CELL, (cy + Math.sin(a) * r * 0.85) / CELL, a, power * 6 + rand(0, 10), 0);
  }
  terrainDirty = true;
}
function crackWalk(x, y, ang, len, depth, fissure) {
  for (let step = 0; step < len; step++) {
    ang += rand(-0.45, 0.45);
    x += Math.cos(ang); y += Math.sin(ang);
    const ix = x | 0, iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= GW || iy >= GH) return;
    const i = iy * GW + ix, m = grid[i];
    if (!m) { if (step > 2) return; continue; }
    if (m === BEDROCK) return;
    if (m === DIRT || m === GRASS) {
      if (!fissure) return;                                    // normally soft ground absorbs it...
      // ...but a massive impact splits the earth: open the fissure a little and weaken it
      if (Math.random() < 0.35) { grid[i] = 0; paint(i); structDirty = true; }
      else { dmg[i] = Math.min(255, dmg[i] + 120); shade[i] = Math.max(-110, shade[i] - 40); paint(i); }
      if (depth < 2 && Math.random() < 0.06) crackWalk(x, y, ang + (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 1), len * 0.5, depth + 1, true);
      continue;
    }
    if (m === METAL) { dmg[i] = Math.min(255, dmg[i] + 50); shade[i] = Math.max(-110, shade[i] - 10); paint(i); return; } // steel dents, it doesn't crack
    if (m === GLASS) { if (Math.random() < 0.5) { spawnDebris(ix * CELL + 2, iy * CELL + 2, GLASS, 0, rand(-1, 1), rand(-1, 1)); grid[i] = 0; paint(i); } continue; }
    if (m === WOOD) ang = lerp(ang, Math.sin(ang) >= 0 ? Math.PI / 2 : -Math.PI / 2, 0.4); // wood splits along the grain
    else if (m === STONE && step === 0) len *= 1.3;                                          // rock cracks run long
    dmg[i] = Math.min(255, dmg[i] + 140);
    shade[i] = Math.max(-110, shade[i] - (m === WOOD ? 30 : 45)); paint(i);
    if (depth < 2 && Math.random() < 0.07) crackWalk(x, y, ang + (Math.random() < 0.5 ? -1 : 1) * rand(0.6, 1.1), len * 0.5, depth + 1, fissure);
  }
}
// Shockwave: blows out windows in a radius
function shatterGlass(cx, cy, R) {
  const gx0 = Math.floor((cx - R) / CELL), gx1 = Math.floor((cx + R) / CELL);
  const gy0 = Math.max(0, Math.floor((cy - R) / CELL)), gy1 = Math.min(GH - 1, Math.floor((cy + R) / CELL));
  let n = 0;
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) {
    const i = y * GW + WX(x);
    if (grid[i] !== GLASS) continue;
    const px = x * CELL + 2 - cx, py = y * CELL + 2 - cy, d = Math.hypot(px, py);
    if (d > R * (0.6 + Math.random() * 0.5)) continue;
    const s = (1 - d / R) * 9 + 1;
    if (Math.random() < 0.6) spawnDebris(x * CELL + 2, y * CELL + 2, GLASS, 0, px / (d || 1) * s + rand(-1, 1), py / (d || 1) * s - rand(0, 2));
    grid[i] = 0; paint(i); n++;
  }
  if (n) { terrainDirty = true; structDirty = true; Sfx.glass(); }
}
// Smash furniture (and optionally back walls) a fast body passes through
function smashDeco(x0, y0, x1, y1, vx, vy, backToo) {
  const gx0 = Math.floor(x0 / CELL), gx1 = Math.floor(x1 / CELL);
  const gy0 = Math.max(0, Math.floor(y0 / CELL)), gy1 = Math.min(GH - 1, Math.floor(y1 / CELL));
  let n = 0;
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) {
    const i = y * GW + WX(x);
    if (prop[i]) {
      if (Math.random() < 0.6) spawnDecoDebris(x * CELL + 2, y * CELL + 2, prop[i], vx * rand(0.4, 1.1) + rand(-2, 2), vy * rand(0.3, 0.8) - rand(1, 4));
      prop[i] = 0; paintDeco(i); n++;
    } else if (backToo && back[i]) {
      if (Math.random() < 0.15) spawnDecoDebris(x * CELL + 2, y * CELL + 2, back[i], vx * 0.5 + rand(-2, 2), vy * 0.5 - rand(0, 2));
      if (back[i] === D_RUIN) continue;
      ruinBack(i, 0); paintDeco(i); n++;
    }
  }
  if (n) { decoDirty = true; if (n > 6) { Sfx.tick(); addShake(1.5); } }
}
function carveRect(x0, y0, x1, y1, power, deb, vx, vy) {
  const gx0 = Math.floor(x0 / CELL), gx1 = Math.floor((x1 - 0.01) / CELL);
  const gy0 = Math.max(0, Math.floor(y0 / CELL)), gy1 = Math.min(GH - 1, Math.floor((y1 - 0.01) / CELL));
  let hard = 0, n = 0;
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) {
    const i = y * GW + WX(x), m = grid[i];
    if (!m || m === BEDROCK || MATS[m].hp > power) continue;
    hard += MATS[m].hp; n++;
    if (Math.random() < Math.min(0.85, deb * 2.4)) spawnDebris(x * CELL + 2, y * CELL + 2, m, shade[i], vx * rand(0.3, 0.9) + rand(-2.5, 2.5), vy * rand(0.3, 0.9) - rand(0, 3));
    grid[i] = 0; dmg[i] = 0; paint(i); wakeAround(i);
  }
  if (n) { terrainDirty = true; structDirty = true; roundStats.cells += n; }
  return { hard, n };
}

// -------------------------------------------------------------- particles
const parts = [];
function rgb(c, s) { return `rgb(${clamp(c[0] + s, 0, 255)},${clamp(c[1] + s, 0, 255)},${clamp(c[2] + s, 0, 255)})`; }
let recycleI = 0;
function makeRoom() { // free a slot by retiring a piece of rubble that's been lying around
  for (let k = 0; k < 60 && parts.length; k++) {
    recycleI = (recycleI + 1) % parts.length;
    const p = parts[recycleI];
    if (p.k === 0 && p.rest > 0) { parts[recycleI] = parts[parts.length - 1]; parts.pop(); return true; }
  }
  return false;
}
function spawnDebris(x, y, m, sh, vx, vy, noSettle, size) {
  if (!m || (parts.length >= MAXP && !makeRoom())) return;
  const M = MATS[m];
  parts.push({
    k: 0, x, y, vx, vy, m, sh,
    col: m === GLASS ? '200,240,255' : rgb(M.c, sh),
    s: size || (Math.random() < 0.25 ? CELL * 1.5 : CELL),
    life: rand(300, 600), rest: 0, ns: !!noSettle || m === GLASS, st: SETTLE,
    gl: m === GLASS, sp: m === WOOD
  });
}
function spawnDecoDebris(x, y, c, vx, vy) {
  if (!c || (parts.length >= MAXP && !makeRoom())) return;
  parts.push({ k: 0, x, y, vx, vy, m: 0, sh: 0, col: rgb(DECO[c], 0), s: CELL * rand(0.6, 1.2), life: rand(120, 260), rest: 0, ns: true, st: 0, gl: false, sp: c === D_WOOD_D || c === D_WOOD_L });
}
function addDust(x, y, vx, vy, r, life, col) { if (parts.length < MAXP + 600) parts.push({ k: 1, x, y, vx, vy, r, life, max: life, col }); }
// a slow, faint, long-lived cloud that rolls along the ground (big collapses)
function addHaze(x, y, vx, vy, r, life, col) { if (parts.length < MAXP + 700) parts.push({ k: 1, x, y, vx, vy, r, life, max: life, col, lo: 0.32, drag: 0.988, grow: 1.0025 }); }
function addSpark(x, y, vx, vy, life, col) { if (parts.length < MAXP + 900) parts.push({ k: 2, x, y, vx, vy, life, max: life, col }); }
function addRing(x, y, r0, r1, life, col, w) { parts.push({ k: 3, x, y, r0, r1, life, max: life, col, w }); }
function addFlash(x, y, r, life, col) { parts.push({ k: 4, x, y, r, life, max: life, col }); }
function addAura(x, y, vx, vy, life, col, r) { if (parts.length < MAXP + 900) parts.push({ k: 5, x, y, vx, vy, life, max: life, col, r }); }
function addStreak(x, y, ux, uy, len) { if (parts.length < MAXP + 900) parts.push({ k: 7, x, y, ux, uy, len, life: 8, max: 8 }); }
// Smoke: big, dark, slow, rising and lingering (unlike dust, which settles fast)
function addSmoke(x, y, vx, vy, r, life) {
  if (parts.length >= MAXP + 900) return;
  const g = (70 + Math.random() * 45) | 0;
  parts.push({ k: 6, x, y, vx, vy, r, life, max: life, col: `${g},${g - 4},${g - 6}`, rot: rand(0, 6.28) });
}
function smokeBurst(x, y, n, spread, vx, vy, size) {
  for (let i = 0; i < n; i++) addSmoke(x + rand(-spread, spread), y + rand(-spread, spread), vx * rand(0.02, 0.12) + rand(-0.8, 0.8), vy * rand(0.02, 0.1) - rand(0.2, 1), rand(0.6, 1.2) * size, rand(120, 240));
}

function settle(p) {
  const gx = WX(Math.floor(p.x / CELL)), gy = (p.y / CELL) | 0;
  if (gy < 0 || gy >= GH || grid[gy * GW + gx]) return;
  for (const f of fighters) if (p.x > f.x - f.w / 2 - 4 && p.x < f.x + f.w / 2 + 4 && p.y > f.y - f.h - 4 && p.y < f.y + 4) return;
  setCell(gx, gy, p.m, clamp(p.sh - 10, -120, 120));
  dmg[gy * GW + gx] = 90; // loose rubble is weak
  loose[gy * GW + gx] = 1; rubbleActive.add(gy * GW + gx);
}
function updateParticles() {
  const fs = fighters.map(f => Math.abs(f.vx) + Math.abs(f.vy));
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    let dead = false;
    switch (p.k) {
      case 0: {
        // fighters plowing through debris scatter it
        for (let k = 0; k < fighters.length; k++) {
          const f = fighters[k];
          if (fs[k] > 3 && p.x > f.x - 16 && p.x < f.x + 16 && p.y > f.y - f.h - 4 && p.y < f.y + 2) {
            p.vx = f.vx * rand(0.5, 1.1) + rand(-2, 2); p.vy = Math.min(p.vy, f.vy * 0.5 - rand(1, 4)); p.rest = 0;
          }
        }
        p.vy = Math.min(p.vy + G * 0.8, 18); p.vx *= 0.995;
        let nx = p.x + p.vx;
        if (solidPt(nx, p.y)) { p.vx *= -0.35; nx = p.x; }
        p.x = nx;
        let ny = p.y + p.vy;
        if (solidPt(p.x, ny)) { if (p.vy > 0) p.vx *= 0.6; p.vy *= -0.3; ny = p.y; }
        p.y = ny;
        if (Math.abs(p.vx) < 0.5 && Math.abs(p.vy) < 0.9 && solidPt(p.x, p.y + CELL)) p.rest++; else p.rest = 0;
        if (p.rest === 10 && !p.ns && Math.random() < p.st) { settle(p); dead = true; }
        else if (p.rest > 150 || (p.rest > 10 && p.life < 60)) { p.s *= 0.94; p.vx = p.vy = 0; if (p.s < 1) dead = true; }
        if (p.rest === 0 && --p.life <= 0) { p.rest = 151; } // out of time: crumble where it lies
        if (p.y > WORLD_H) dead = true;
        break;
      }
      case 1:
        for (let k = 0; k < fighters.length; k++) {
          const f = fighters[k];
          if (fs[k] > 8 && Math.abs(p.x - f.x) < 40 && Math.abs(p.y - f.y + 30) < 50) { p.vx += f.vx * 0.05; p.vy += f.vy * 0.05; }
        }
        p.x += p.vx; p.y += p.vy; p.vx *= p.drag || 0.96; p.vy = p.vy * (p.drag || 0.96) - (p.lo ? 0.002 : 0.01); p.r *= p.grow || 1.012; if (--p.life <= 0) dead = true; break;
      case 2: p.x += p.vx; p.y += p.vy; p.vx *= 0.9; p.vy = p.vy * 0.9 + 0.15; if (--p.life <= 0) dead = true; break;
      case 3: case 4: case 7: case 8: if (--p.life <= 0) dead = true; break;
      case 9: { // water droplet: when it lands it becomes water again
        p.vy = Math.min(p.vy + G * 0.8, 18); p.vx *= 0.99;
        const nx2 = p.x + p.vx, ny2 = p.y + p.vy, gx = (nx2 / CELL) | 0, gy = (ny2 / CELL) | 0;
        const blocked = gx < 0 || gx >= GW || gy >= GH || (gy >= 0 && (grid[gy * GW + gx] || water[gy * GW + gx]));
        if (blocked || --p.life <= 0) {
          dead = true;
          let cx = (p.x / CELL) | 0, cy = (p.y / CELL) | 0;
          for (let k = 0; k < 6 && cy > 0 && !addWater(cx, cy); k++) cy--;
        } else { p.x = nx2; p.y = ny2; }
        if (p.y > WORLD_H) dead = true;
        break;
      }
      case 5: p.x += p.vx; p.y += p.vy; p.vx *= 0.95; if (--p.life <= 0) dead = true; break;
      case 6:
        for (let k = 0; k < fighters.length; k++) {
          const f = fighters[k];
          if (fs[k] > 6 && Math.abs(p.x - f.x) < p.r + 20 && Math.abs(p.y - f.y + 30) < p.r + 30) { p.vx += f.vx * 0.06; p.vy += f.vy * 0.06; }
        }
        p.x += p.vx; p.y += p.vy; p.vx *= 0.97; p.vy = p.vy * 0.97 - 0.025; p.r *= 1.006;
        if (--p.life <= 0) dead = true;
        break;
    }
    if (dead) { parts[i] = parts[parts.length - 1]; parts.pop(); }
  }
}

// ------------------------------------------------------------------ audio
// Everything is synthesized. Signal chain:
//   voices -> [dry] ---------------------------> master -> compressor -> out
//          -> [drive] waveshaper saturation -----^
//          -> [verb]  generated impulse reverb --^
// Impacts are layered: transient crack + distorted body thump + sub drop (+ thunder tail for big ones).
const Sfx = (() => {
  let ac = null, master = null, dryBus = null, driveBus = null, verbBus = null, nb = null;
  const last = {};
  function makeIR(sec, decay) {
    const len = (ac.sampleRate * sec) | 0, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return ir;
  }
  function init() {
    try {
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.25;
        master = ac.createGain(); master.gain.value = 0.8 * SET.volume;
        const shelf = ac.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 140; shelf.gain.value = 6; // weight
        master.connect(shelf); shelf.connect(comp); comp.connect(ac.destination);
        dryBus = ac.createGain(); dryBus.gain.value = 0.55; dryBus.connect(master);
        // saturation: soft-clip curve gives weight and grit to thumps and rumbles
        const shaper = ac.createWaveShaper(), curve = new Float32Array(2048), k = 18;
        for (let i = 0; i < 2048; i++) { const x = i / 1024 - 1; curve[i] = (1 + k) * x / (1 + k * Math.abs(x)); }
        shaper.curve = curve; shaper.oversample = '2x';
        driveBus = ac.createGain(); driveBus.gain.value = 0.5;
        const post = ac.createGain(); post.gain.value = 0.35;
        driveBus.connect(shaper); shaper.connect(post); post.connect(master);
        const verb = ac.createConvolver(); verb.buffer = makeIR(2.6, 2.4);
        verbBus = ac.createGain(); verbBus.gain.value = 0.5;
        verbBus.connect(verb); verb.connect(master);
        nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
        const d = nb.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === 'suspended') ac.resume();
    } catch (e) { ac = null; }
  }
  function ok(name, gap) {
    if (!ac) return false;
    const t = performance.now();
    if (last[name] && t - last[name] < gap) return false;
    last[name] = t; return true;
  }
  // route a voice's output gain into the buses
  function route(g, o) {
    g.connect(dryBus);
    if (o.drive) { const s = ac.createGain(); s.gain.value = o.drive; g.connect(s); s.connect(driveBus); }
    if (o.verb) { const s = ac.createGain(); s.gain.value = o.verb; g.connect(s); s.connect(verbBus); }
  }
  // ---- music. Scheduled a fraction of a second ahead on the audio clock; layers come and go with intensity
  let mBus = null, mDrive = null, mNext = 0, mStep = 0, mLevel = 0, mGain = 0;
  function mInit() {
    mBus = ac.createGain(); mBus.gain.value = 0; mBus.connect(master);
    const sh = ac.createWaveShaper(), c = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; c[i] = Math.tanh(x * 6); }
    sh.curve = c; mDrive = ac.createGain(); mDrive.gain.value = 0.5;
    const post = ac.createBiquadFilter(); post.type = 'lowpass'; post.frequency.value = 3200;
    mDrive.connect(sh); sh.connect(post); post.connect(mBus);
  }
  function mVoice(t, dur, vol, atk, out) { const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); g.connect(out || mBus); return g; }
  function mKick(t, v) { const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); o.connect(mVoice(t, 0.32, 0.9 * v, 0.002)); o.start(t); o.stop(t + 0.35); }
  function mNoise(t, dur, vol, type, freq, q) { const n = ac.createBufferSource(); n.buffer = nb; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = freq; fl.Q.value = q || 0.8; n.connect(fl); fl.connect(mVoice(t, dur, vol, 0.002)); n.start(t, Math.random()); n.stop(t + dur + 0.02); }
  function mSnare(t, v) { mNoise(t, 0.18, 0.5 * v, 'bandpass', 1900, 0.9); const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08); o.connect(mVoice(t, 0.12, 0.35 * v, 0.002)); o.start(t); o.stop(t + 0.14); }
  function mHat(t, v, open) { mNoise(t, open ? 0.16 : 0.045, 0.16 * v, 'highpass', 8000, 0.7); }
  function mSaws(t, freqs, dur, vol, atk, cutoff, out) {
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cutoff; fl.Q.value = 1;
    fl.connect(mVoice(t, dur, vol, atk, out));
    for (const fq of freqs) for (const d of [-0.07, 0.07]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fq * (1 + d * 0.01); o.connect(fl); o.start(t); o.stop(t + dur + 0.05); }
  }
  // E minor up top (Em C D B); something much nastier down in hell
  const PROG = { over: [[82.41, 1.189], [65.41, 1.26], [73.42, 1.26], [61.74, 1.26]], hell: [[41.2, 1.189], [43.65, 1.189], [41.2, 1.189], [58.27, 1.189]] };
  function mStepPlay(t, step, L, hell) {
    const bar = Math.floor(step / 16) % 4, i = step % 16, [root, third] = (hell ? PROG.hell : PROG.over)[bar];
    if (L === 0) { if (i === 0 || i === 8) mKick(t, 0.45); if (i % 4 === 2) mHat(t, 0.35); return; } // the menu: a quiet heartbeat
    if (L >= 1) {
      if (hell ? (L >= 2 ? true : i % 2 === 0) : (i === 0 || i === 8 || (L >= 2 && (i === 3 || i === 10)))) mKick(t, hell && i % 2 ? 0.7 : 1);
      if (i === 4 || i === 12) mSnare(t, 1);
      if (i % 2 === 0 || L >= 2) mHat(t, i % 4 === 2 ? 1 : 0.6, L >= 2 && i === 14);
    }
    if (L >= 2) { // heavier: tom fills at the end of every other bar, an open hat on the off-beat
      if (bar % 2 === 1 && i >= 12) mKick(t, 0.55 + (i - 12) * 0.1);
      if (i === 6 || i === 14) mHat(t, 0.8, true);
    }
  }
  function musicTick(st) {
    if (!ac || ac.state !== 'running') return;
    if (!mBus) { mInit(); mNext = ac.currentTime + 0.1; }
    const target = st.mute ? 0 : 0.42 * SET.music * (st.duck ? 0.3 : 1);
    if (Math.abs(target - mGain) > 0.001) { mGain = target; mBus.gain.setTargetAtTime(target, ac.currentTime, 0.25); }
    if (target <= 0.001) { mNext = ac.currentTime + 0.1; return; }
    const bpm = st.hell ? 150 : 132, dt = 60 / bpm / 4;
    if (mNext < ac.currentTime) mNext = ac.currentTime + 0.05;
    while (mNext < ac.currentTime + 0.14) {
      if (mStep % 16 === 0) mLevel = st.level; // layers only change on the bar line
      mStepPlay(mNext, mStep, mLevel, st.hell);
      mNext += dt; mStep++;
    }
  }
  let K = 1;
  function env(g, t, vol, dur, atk) {
    vol *= K;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + (atk || 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  // noise through a (sweeping) filter
  function nz(dur, vol, type, f0, f1, q, o = {}) {
    const t = ac.currentTime + (o.delay || 0);
    const s = ac.createBufferSource(); s.buffer = nb; s.loop = true;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.Q.value = q || 1;
    fl.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain(); env(g, t, vol, dur, o.atk);
    s.connect(fl); fl.connect(g); route(g, o);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  // pitched oscillator with a pitch sweep
  function osc(type, f0, f1, dur, vol, o = {}) {
    const t = ac.currentTime + (o.delay || 0);
    const v = ac.createOscillator(); v.type = type;
    v.frequency.setValueAtTime(f0, t);
    v.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + (o.sweep || dur));
    const g = ac.createGain(); env(g, t, vol, dur, o.atk);
    let out = g;
    if (o.lp) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(o.lp, t); if (o.lp1) fl.frequency.exponentialRampToValueAtTime(o.lp1, t + dur); v.connect(fl); fl.connect(g); }
    else v.connect(g);
    route(out, o);
    v.start(t); v.stop(t + dur + 0.05);
  }
  // scattered short bursts: tumbling rock, crackle, debris
  function grains(n, span, vol, fLo, fHi, o = {}) {
    for (let i = 0; i < n; i++) nz(rand(0.02, 0.08), vol * rand(0.4, 1), 'bandpass', rand(fLo, fHi), 0, rand(1, 3), { delay: (o.delay || 0) + Math.random() * span, drive: o.drive, verb: o.verb });
  }
  const R = (a, b) => a + Math.random() * (b - a);
  function rand(a, b) { return R(a, b); }

  return {
    init,
    setVolume(v) { if (master) master.gain.value = 0.8 * v; },
    getK() { return K; }, setK(k) { K = k; },
    // a heavy chunk landing: a deep, soft thud (not a full explosion)
    horn(p = 0.7) {
      if (!ok('horn', 900)) return;
      for (const f of [311, 370]) osc('square', f, f * 0.985, 1.1, 0.12 * p, { drive: 0.3, verb: 0.4 });
    },
    // a stricken plane's dive: a jet whine plunging in pitch, engines sputtering, fire roaring over the airframe
    dive() {
      if (!ac) return null;
      const t = ac.currentTime;
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 1100;            // turbine whine
      const ob = ac.createBiquadFilter(); ob.type = 'bandpass'; ob.frequency.value = 1100; ob.Q.value = 4;
      const og = ac.createGain(); og.gain.value = 0.5;
      const lfo = ac.createOscillator(); lfo.frequency.value = 9; const lg = ac.createGain(); lg.gain.value = 0.35; // sputter
      const n = ac.createBufferSource(); n.buffer = nb; n.loop = true;                          // air + fire roar
      const nl = ac.createBiquadFilter(); nl.type = 'lowpass'; nl.frequency.value = 700;
      const ng = ac.createGain(); ng.gain.value = 0.9;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.03, t + 0.3);
      o.connect(ob); ob.connect(og); og.connect(g); lfo.connect(lg); lg.connect(og.gain);
      n.connect(nl); nl.connect(ng); ng.connect(g);
      route(g, { drive: 0.7, verb: 0.45 });
      o.start(t); lfo.start(t); n.start(t, Math.random());
      return { a: o, b: lfo, s: n, ob, nl, g };
    },
    diveSet(h, freq, vol) {
      if (!h) return;
      const t = ac.currentTime;
      h.a.frequency.setTargetAtTime(freq, t, 0.1); h.ob.frequency.setTargetAtTime(freq, t, 0.1);
      h.nl.frequency.setTargetAtTime(300 + freq * 0.5, t, 0.1); h.g.gain.setTargetAtTime(Math.max(0.0001, vol), t, 0.1);
    },
    engineBlow() { if (!ok('engineBlow', 200)) return; this.boom(0.55); nz(0.06, 0.8, 'highpass', 2500, 1200, 0.8, { drive: 1 }); grains(8, 0.5, 0.25, 400, 3000, { verb: 0.3 }); },
    planeCrash() {
      if (!ok('planeCrash', 300)) return;
      osc('sawtooth', 900, 120, 1.1, 0.35, { lp: 2600, lp1: 400, drive: 1.3, verb: 0.4 });       // tearing metal, shrieking down
      osc('square', 260, 70, 0.7, 0.2, { lp: 1400, drive: 1.2, delay: 0.05 });
      grains(40, 1.8, 0.3, 300, 5000, { verb: 0.5 });                                            // debris raining down
      nz(2.6, 0.7, 'lowpass', 1200, 80, 0.6, { drive: 0.8, verb: 0.8, delay: 0.1 });            // the fire roars on
    },
    sonic() {
      if (!ok('sonic', 400)) return;
      nz(0.07, 1.0, 'highpass', 3000, 900, 0.7, { drive: 1.2 });           // the crack
      osc('sine', 90, 26, 0.9, 1.0, { drive: 1.3, sweep: 0.4, delay: 0.02 }); // the thump that follows
      nz(1.1, 0.6, 'lowpass', 1800, 60, 0.6, { verb: 0.7, delay: 0.03 });
    },
    splat(p = 0.5) {
      if (!ok('splat', 60)) return;
      nz(0.12 + 0.1 * p, 0.35 + 0.3 * p, 'bandpass', 900, 260, 1.4, { drive: 0.8 });
      osc('sine', 120, 45, 0.12, 0.3 + 0.3 * p, { drive: 0.6 });
      grains(4 + 6 * p, 0.12, 0.2, 300, 1600);
    },
    thud(p) {
      if (!ok('thud', 110)) return;
      osc('sine', 95, 34, 0.25 + 0.3 * p, 0.55 + 0.25 * p, { drive: 0.7, sweep: 0.2, atk: 0.006 });
      nz(0.35 + 0.6 * p, 0.3 + 0.2 * p, 'lowpass', 420, 55, 0.7, { verb: 0.35, atk: 0.01 });
      grains(3 + 6 * p, 0.3, 0.14, 150, 800, { verb: 0.2 });
    },
    // punches: crack + thump + crunch; heavier hits add a sub drop and a thunder tail
    hit(p) {
      if (!ok('hit', 22)) return;
      nz(0.025, 0.7 + 0.3 * p, 'highpass', 3000, 1800, 0.7, { verb: 0.15 * p });
      osc('sine', 170 + 60 * p, 42, 0.16 + 0.22 * p, 1.0, { drive: 1.2, sweep: 0.12 });
      nz(0.1 + 0.25 * p, 0.45 + 0.4 * p, 'bandpass', 1400 - 500 * p, 180, 0.9, { drive: 1 });
      if (p > 0.35) {
        osc('sine', 70, 26, 0.5 + 1.0 * p, 0.9 * p, { drive: 0.8, sweep: 0.4 });
        osc('triangle', 120, 38, 0.25, 0.45 * p, { drive: 1.5 });
      }
      if (p > 0.7) {
        nz(0.9 + 1.2 * p, 0.55 * p, 'lowpass', 2600, 70, 0.6, { verb: 0.9, drive: 0.5 });
        grains(10, 0.5, 0.25, 600, 3000, { delay: 0.05, verb: 0.4 });
      }
    },
    // explosions / craters / ground slams
    surge(p = 1) {
      if (!ok('surge', 200)) return;
      osc('sawtooth', 160, 900, 0.22, 0.18 * p, { lp: 2400, drive: 0.8 });
      nz(0.25, 0.35 * p, 'highpass', 800, 5000, 0.8, { verb: 0.3 });
      osc('sine', 90, 28, 0.9, 0.9 * p, { drive: 1.5, sweep: 0.3, delay: 0.16 });
      nz(0.6, 0.5 * p, 'lowpass', 900, 60, 0.7, { drive: 1, verb: 0.6, delay: 0.16 });
    },
    boom(p) {
      if (!ok('boom', 55)) return;
      nz(0.04, 0.6, 'highpass', 1600, 800, 0.7);
      osc('sine', 125, 38, 0.35, 0.9, { drive: 1.4, sweep: 0.15 });                        // body punch
      osc('sine', 72, 17, 1.0 + 1.7 * p, 1.0, { drive: 1.3, sweep: 0.7 });                   // deep sub drop
      osc('sawtooth', 52, 22, 0.5 + 0.7 * p, 0.3 + 0.2 * p, { lp: 300, lp1: 55, drive: 1.2 }); // growl
      nz(1.0 + 2.0 * p, 0.7 + 0.3 * p, 'lowpass', 1500, 38, 0.6, { drive: 1, verb: 0.7 });  // rolling blast
      if (p > 0.4) grains(8 + 16 * p, 0.7 + 0.8 * p, 0.25, 150, 1300, { delay: 0.04, drive: 0.6, verb: 0.3 });
    },
    // rocks and rubble tumbling: low grinding grains with heavy thumps mixed in
    crumble(p) {
      if (!ok('crumble', 80)) return;
      grains(5 + 20 * p, 0.3 + 1.0 * p, 0.3 + 0.25 * p, 150, 1100, { drive: 0.9, verb: 0.25 });
      for (let i = 0; i < 2 + 6 * p; i++) osc('sine', rand(70, 120), 34, 0.14, 0.25 + 0.2 * p, { delay: rand(0, 0.3 + 0.8 * p), drive: 1 });
      nz(0.5 + 1.0 * p, 0.3 + 0.35 * p, 'lowpass', 350, 45, 0.7, { drive: 0.8 });
    },
    // stone / concrete / brick breaking: a sharp crack over a deep thud and a gritty crunch
    rock(p) {
      if (!ok('rock', 60)) return;
      nz(0.03, 0.6 + 0.3 * p, 'bandpass', 2400, 900, 1.2);
      osc('sine', 115, 38, 0.22 + 0.3 * p, 0.75 + 0.25 * p, { drive: 1.4, sweep: 0.12 });
      nz(0.25 + 0.6 * p, 0.45 + 0.3 * p, 'lowpass', 900, 70, 0.8, { drive: 1, verb: 0.35 });
      grains(4 + 12 * p, 0.2 + 0.5 * p, 0.28, 180, 1300, { drive: 0.7 });
    },
    // the ground-shaking roar of a building coming down
    rumble(p) {
      if (!ok('rumble', 350)) return;
      nz(2.2 + 2.5 * p, 0.7 + 0.3 * p, 'lowpass', 170, 28, 0.7, { drive: 1.2, verb: 0.5, atk: 0.08 });
      osc('sine', 46, 17, 2.6 + 2 * p, 0.7 + 0.3 * p, { drive: 1, atk: 0.05 });
      osc('sawtooth', 38, 21, 2 + p, 0.16, { lp: 120, lp1: 45, drive: 1.1, atk: 0.1 });
      grains(20 + 25 * p, 1.8 + 1.5 * p, 0.27, 140, 900, { delay: 0.1, drive: 0.7, verb: 0.35 });
      for (let i = 0; i < 4 + 8 * p; i++) osc('sine', rand(60, 100), 30, 0.18, 0.3, { delay: rand(0.1, 2 + p), drive: 1 });
    },
    // tortured steel groan before a structure fails
    creak() {
      if (!ok('creak', 250)) return;
      const t = ac.currentTime, dur = 0.9;
      for (const base of [62, 147]) {
        const v = ac.createOscillator(); v.type = 'sawtooth';
        const curve = new Float32Array(32);
        for (let i = 0; i < 32; i++) curve[i] = base * (1 + 0.12 * Math.sin(i * 0.9) + 0.05 * Math.random()) * (1 - i / 120);
        v.frequency.setValueCurveAtTime(curve, t, dur);
        const fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = base * 4; fl.Q.value = 5;
        const g = ac.createGain(); env(g, t, base < 100 ? 0.35 : 0.18, dur, 0.15);
        v.connect(fl); fl.connect(g); route(g, { verb: 0.6, drive: 0.6 });
        v.start(t); v.stop(t + dur + 0.05);
      }
      grains(6, 0.8, 0.15, 300, 1200, { verb: 0.3 });
    },
    tick() { if (!ok('tick', 35)) return; grains(2, 0.05, 0.18, 1200, 4000); },
    // lightning: a split-second crack then a deep rolling boom
    thunder() {
      if (!ok('thunder', 120)) return;
      nz(0.05, 0.9, 'highpass', 3200, 1500, 0.7, { verb: 0.5 });
      osc('sine', 95, 28, 1.2, 0.8, { drive: 1.2, sweep: 0.5 });
      nz(1.6, 0.6, 'lowpass', 1800, 50, 0.6, { drive: 0.7, verb: 0.9, atk: 0.03 });
    },
    // water: a heavy slosh and spray
    splash(p = 0.5) {
      if (!ok('splash', 80)) return;
      nz(0.35 + 0.4 * p, 0.35 + 0.3 * p, 'bandpass', 1400, 350, 0.8, { verb: 0.3 });
      osc('sine', 110, 50, 0.2, 0.3 * p + 0.15, { drive: 0.5 });
      grains(6 + 10 * p, 0.4, 0.14, 1500, 4500, { verb: 0.2 });
    },
    // fire: a roaring whoosh with crackle
    fire() {
      if (!ok('fire', 120)) return;
      nz(0.7, 0.3, 'bandpass', 500, 1800, 0.6, { atk: 0.08, drive: 0.6 });
      grains(10, 0.6, 0.12, 1800, 5000);
    },
    // wind gust: a deep rushing roar that scales with charge
    gust(c = 0.5) {
      if (!ok('gust', 100)) return;
      nz(0.6 + 0.8 * c, 0.35 + 0.35 * c, 'bandpass', 250, 1600, 0.9, { atk: 0.05, verb: 0.4, drive: 0.4 });
      nz(0.5 + c, 0.25 + 0.3 * c, 'lowpass', 300, 80, 0.7, { drive: 0.6 });
    },
    // heartbeat pulse while holding a max charge
    throb() { if (!ok('throb', 150)) return; osc('sine', 75, 42, 0.22, 0.45, { drive: 0.8 }); nz(0.15, 0.12, 'lowpass', 300, 80, 0.7); },
    // wood: a sharp snap + hollow knock + splintering
    wood(p) {
      if (!ok('wood', 70)) return;
      nz(0.03, 0.5 + 0.3 * p, 'bandpass', 2200, 1200, 1);
      osc('triangle', 210, 95, 0.18, 0.4 + 0.2 * p, { drive: 0.9 });   // hollow knock
      osc('sine', 95, 45, 0.2, 0.4 * p + 0.2, { drive: 0.8 });          // weight behind it
      grains(4 + 8 * p, 0.25, 0.18, 500, 2200, { verb: 0.15 });
    },
    // metal: a low tearing clang + groan + spark hiss
    metal(p) {
      if (!ok('metal', 80)) return;
      for (const [f, v] of [[118, 0.2], [305, 0.13], [560, 0.08], [905, 0.05]]) osc('sine', f * rand(0.95, 1.05), f * 0.96, 0.6 + 0.5 * p, v * (0.6 + p), { verb: 0.4, drive: 0.6 });
      osc('sine', 140, 45, 0.25, 0.6, { drive: 1.2 });
      nz(0.35, 0.1 + 0.08 * p, 'highpass', 6000, 3000, 0.7);
    },
    glass() {
      if (!ok('glass', 70)) return;
      nz(0.3, 0.35, 'highpass', 5000, 3000, 0.5, { verb: 0.3 });
      for (let i = 0; i < 9; i++) { const f = rand(2400, 7000); osc('sine', f, f * 0.97, rand(0.06, 0.3), rand(0.04, 0.09), { delay: rand(0, 0.3), verb: 0.4 }); }
    },
    whoosh(p) {
      if (!ok('whoosh', 40)) return;
      nz(0.14 + 0.22 * p, 0.12 + 0.3 * p, 'bandpass', 280, 2600, 1.4, { atk: 0.04 });
      if (p > 0.5) osc('sine', 90, 45, 0.25, 0.3 * p, { atk: 0.03, drive: 0.5 });
    },
    step() { if (!ok('step', 70)) return; osc('sine', 110, 50, 0.08, 0.35, { drive: 0.6 }); nz(0.05, 0.15, 'lowpass', 700, 200, 1); },
    // guard: you just stopped a punch that levels buildings. Crack + body + deep BOOM + air-pressure whoomp
    // + a low hum from the guard itself. p = how hard the blocked hit was (0..1).
    block(p = 0.3) {
      if (!ok('block', 30)) return;
      nz(0.03, 0.8, 'highpass', 2200, 1200, 0.7, { verb: 0.3 });                       // crack of impact
      osc('sine', 165, 50, 0.22 + 0.2 * p, 1.0, { drive: 1.4, sweep: 0.12 });           // punchy body
      osc('sine', 72, 24, 0.7 + 1.1 * p, 0.6 + 0.4 * p, { drive: 1.0, sweep: 0.5 });   // deep boom
      nz(0.5 + 0.9 * p, 0.4 + 0.35 * p, 'lowpass', 900, 50, 0.7, { drive: 0.6, verb: 0.7 }); // pressure wave
      osc('sawtooth', 95, 68, 0.45 + 0.4 * p, 0.16, { lp: 600, lp1: 140, verb: 0.6 });  // guard resonance
      if (p > 0.45) grains(8 + 10 * p, 0.45, 0.2, 400, 2000, { verb: 0.4 });           // ground crackle on heavy blocks
    },
    // energy blast launch: a deep VWOOM
    blast(c = 0.3) { // bigger charge = deeper, longer, heavier
      if (!ok('blast', 50)) return;
      osc('sawtooth', 55 - 20 * c, 160 - 60 * c, 0.45 + 0.4 * c, 0.4, { lp: 300, lp1: 3500 - 1800 * c, drive: 1, verb: 0.3 + 0.3 * c });
      osc('sine', 900 - 400 * c, 120 - 50 * c, 0.3 + 0.2 * c, 0.2, { verb: 0.3 });
      nz(0.4 + 0.5 * c, 0.3 + 0.2 * c, 'bandpass', 600, 4000 - 2000 * c, 2, { verb: 0.3 + 0.3 * c });
      if (c > 0.4) { osc('sine', 90, 26, 0.6 + 0.8 * c, 0.6 + 0.4 * c, { drive: 1.2, sweep: 0.4 }); nz(0.6 + c, 0.4 * c, 'lowpass', 900, 60, 0.6, { drive: 0.8, verb: 0.6 }); }
    },
    // fully charged: a deep "thoom" rather than a whine
    charged() {
      if (!ok('charged', 200)) return;
      osc('sine', 120, 45, 0.6, 0.7, { drive: 1, verb: 0.5 });
      osc('sawtooth', 70, 110, 0.5, 0.18, { lp: 300, lp1: 900, drive: 0.8, verb: 0.4 });
      nz(0.5, 0.2, 'bandpass', 200, 900, 1.5, { verb: 0.5, atk: 0.05 });
    },
    // perfect block: a deflected super-punch. Double impact (the clash, then the deflection), a massive sub
    // drop, a shockwave whoom sweeping down, and a heavy pressure tail. Nothing pitched that rings.
    parry() {
      if (!ok('parry', 60)) return;
      nz(0.035, 0.9, 'highpass', 2000, 1100, 0.7, { verb: 0.35 });                          // crack
      osc('sine', 180, 48, 0.25, 1.0, { drive: 1.6, sweep: 0.1 });                            // impact 1
      osc('sine', 150, 40, 0.3, 0.9, { drive: 1.6, sweep: 0.12, delay: 0.045 });              // impact 2 (deflect)
      nz(0.03, 0.6, 'bandpass', 1400, 600, 1, { delay: 0.045 });
      osc('sine', 62, 18, 1.8, 1.0, { drive: 1.1, sweep: 0.9 });                              // huge sub drop
      nz(0.7, 0.55, 'bandpass', 1600, 90, 1.2, { verb: 0.6, atk: 0.01 });                     // shockwave whoom
      nz(1.6, 0.5, 'lowpass', 1100, 40, 0.6, { drive: 0.7, verb: 0.9 });                      // pressure tail
      grains(10, 0.5, 0.18, 300, 1500, { delay: 0.05, verb: 0.4 });                           // ground debris
    },
    // perfect dodge: a low whooshing time-slow swell
    perfect() {
      if (!ok('perfect', 150)) return;
      osc('sine', 260, 90, 0.8, 0.35, { verb: 0.8, atk: 0.05 });
      nz(0.8, 0.3, 'bandpass', 2000, 250, 2, { verb: 0.7, atk: 0.06 });
    },
    // two blasts colliding
    clash(p) {
      if (!ac) return;
      last.boom = 0; this.boom(1);
      nz(0.06, 0.9, 'highpass', 3000, 1500, 0.6, { verb: 0.5 });
      osc('sawtooth', 80, 30, 1.2, 0.35, { lp: 1200, lp1: 60, drive: 1.2, verb: 0.6 });
      nz(2 + p, 0.6, 'lowpass', 3500, 50, 0.6, { verb: 1, drive: 0.6 });
      grains(30, 1.5, 0.25, 500, 4000, { verb: 0.5 });
    },
    ko() {
      if (!ac) return;
      last.boom = 0; this.boom(1);
      osc('sine', 48, 16, 3.0, 1.0, { drive: 1.2, atk: 0.01 });
      nz(3.2, 0.7, 'lowpass', 3000, 40, 0.6, { verb: 1, drive: 0.6 });
      grains(30, 2, 0.2, 300, 3000, { verb: 0.5 });
    },
    // charging hum: a deep, growling rumble that swells in power (volume, grit, roar) as the charge builds.
    // Pitch barely moves, so it stays heavy instead of whining.
    hum() {
      if (!ac) return null;
      const t = ac.currentTime;
      const a = ac.createOscillator(), b = ac.createOscillator(); a.type = 'sawtooth'; b.type = 'sine';
      a.frequency.value = 46; b.frequency.value = 31;
      const s = ac.createBufferSource(); s.buffer = nb; s.loop = true;
      const nf = ac.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 160; nf.Q.value = 0.7;
      const ng = ac.createGain(); ng.gain.value = 0.05;
      const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 140; fl.Q.value = 0.9;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1, t + 0.15);
      a.connect(fl); b.connect(fl); s.connect(nf); nf.connect(ng); ng.connect(g); fl.connect(g);
      route(g, { drive: 1.1, verb: 0.15 });
      a.start(t); b.start(t); s.start(t, Math.random());
      return { a, b, s, fl, nf, ng, g };
    },
    humSet(h, c) {
      if (!h) return;
      const t = ac.currentTime;
      h.a.frequency.setTargetAtTime(46 + c * 16 + Math.random() * 2, t, 0.08);
      h.b.frequency.setTargetAtTime(31 + c * 8, t, 0.08);
      h.fl.frequency.setTargetAtTime(140 + c * 420, t, 0.08);
      h.nf.frequency.setTargetAtTime(160 + c * 500, t, 0.08);
      h.ng.gain.setTargetAtTime(0.05 + c * 0.35, t, 0.08);
      h.g.gain.setTargetAtTime(0.09 + c * 0.2, t, 0.08);
    },
    music(st) { try { musicTick(st); } catch (e) { } },
    // re-entry roar: a deep sweep of rushing wind with a low distorted growl under it, plus a burning roar
    // and crackle from the fire wrapped around you. Falls in pitch as you plunge ("neeeoooww", but mean)
    whistle() {
      if (!ac) return null;
      const t = ac.currentTime;
      const mk = () => { const n = ac.createBufferSource(); n.buffer = nb; n.loop = true; n.start(t, Math.random()); return n; };
      const wind = mk(), roar = mk(), crk = mk();
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 800; bp.Q.value = 2.6;   // the wind's howl
      const wg = ac.createGain(); wg.gain.value = 1.2;
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 200;                         // the growl
      const ol = ac.createBiquadFilter(); ol.type = 'lowpass'; ol.frequency.value = 420; ol.Q.value = 3;
      const og = ac.createGain(); og.gain.value = 0.16;
      const rl = ac.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 220; rl.Q.value = 0.8;     // fire roar
      const rg = ac.createGain(); rg.gain.value = 0.9;
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2600;                       // crackle
      const cg = ac.createGain(); cg.gain.value = 0;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.04, t + 0.25);
      wind.connect(bp); bp.connect(wg); wg.connect(g);
      o.connect(ol); ol.connect(og); og.connect(g);
      roar.connect(rl); rl.connect(rg); rg.connect(g);
      crk.connect(hp); hp.connect(cg); cg.connect(g);
      route(g, { drive: 0.9, verb: 0.4 });
      o.start(t);
      return { a: o, b: wind, s: roar, c: crk, bp, ol, cg, g };
    },
    whistleSet(h, freq, vol) {
      if (!h) return;
      const t = ac.currentTime;
      h.bp.frequency.setTargetAtTime(freq * 0.42, t, 0.06);          // ~850Hz sweeping down to ~250Hz
      h.a.frequency.setTargetAtTime(freq / 9, t, 0.06);              // a low growl an octave or three down
      h.ol.frequency.setTargetAtTime(freq * 0.22, t, 0.06);
      h.cg.gain.setTargetAtTime(Math.random() < 0.35 ? rand(0.2, 0.9) * vol * 18 : 0.02, t, 0.012); // fire crackle
      h.g.gain.setTargetAtTime(Math.max(0.0001, vol), t, 0.08);
    },
    humStop(h) {
      if (!h) return;
      const t = ac.currentTime;
      h.g.gain.cancelScheduledValues(t); h.g.gain.setTargetAtTime(0.0001, t, 0.03);
      h.a.stop(t + 0.2); h.b.stop(t + 0.2); h.s.stop(t + 0.2); if (h.c) h.c.stop(t + 0.2);
    }
  };
})();

// ------------------------------------------------------------------ input
const keys = {};
let paused = false;
const latch = new Set(); // presses not yet seen by a game frame
window.addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (!keys[e.code]) { onKey(e.code); latch.add(e.code); }
  keys[e.code] = true;
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// Attacks are directional: atkL / atkR / atkU / atkD (atkF = "toward where I'm facing", used by gamepad + CPU).
// Tap = quick strike in that direction, hold = charge a heavy in that direction.
// Mouse (P1): aim with the cursor, LMB = attack (tap/hold, W/S pick up/down variants), RMB = energy blast at the cursor
const mouse = { sx: 0, sy: 0, l: false, r: false, m: false, active: false };
canvas.addEventListener('mousemove', e => {
  mouse.sx = e.clientX; mouse.sy = e.clientY; mouse.active = true;
  if (dragSlider) setSlider(dragSlider, e.clientX);
});
canvas.addEventListener('mousedown', e => {
  mouse.active = true; mouse.sx = e.clientX; mouse.sy = e.clientY;
  Sfx.init();
  if (replay) { rpEnd(); e.preventDefault(); return; }
  if (freeCam && e.button === 0) { mouse.l = true; e.preventDefault(); return; } // free cam: drag to pan
  if (e.button === 0 && clickButtons(e.clientX, e.clientY)) { e.preventDefault(); return; } // menu buttons
  if (settingsOpen) { // settings screen eats all clicks
    const s = e.button === 0 ? sliderAt(e.clientX, e.clientY) : null;
    if (s) { dragSlider = s; setSlider(s, e.clientX); }
    e.preventDefault(); return;
  }
  if (e.button === 0) mouse.l = true; else if (e.button === 2) mouse.r = true; else if (e.button === 1) mouse.m = true;
  latch.add('Mouse' + e.button);
  e.preventDefault();
});
window.addEventListener('mouseup', e => { if (dragSlider) { dragSlider = null; saveSettings(); } if (e.button === 0) mouse.l = false; else if (e.button === 2) mouse.r = false; else if (e.button === 1) mouse.m = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('auxclick', e => e.preventDefault()); // no middle-click autoscroll
window.addEventListener('blur', () => { mouse.l = mouse.r = mouse.m = false; });
function mouseWorld() {
  return [(mouse.sx - VW / 2) / cam.z + cam.x, (mouse.sy - VH / 2) / cam.z + cam.y];
}

const BINDS = [
  { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], jump: ['KeyW'], ult: ['KeyR'],
    atkL: ['KeyJ'], atkR: ['KeyL'], atkU: ['KeyI'], atkD: ['KeyK'], blast: ['KeyU'], dash: ['Space'],
    block: [], dodge: ['KeyC'], boost: ['ShiftLeft', 'ShiftRight'], pursue: ['KeyF'], spec1: ['KeyQ'], spec2: ['KeyE'] },
  { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], jump: ['ArrowUp'], ult: ['NumpadSubtract'],
    atkL: ['Numpad4'], atkR: ['Numpad6'], atkU: ['Numpad8'], atkD: ['Numpad5', 'Numpad2'], blast: ['Numpad7', 'Numpad9'], dash: ['Numpad0', 'ShiftRight'],
    block: ['Numpad1'], dodge: ['Numpad3'], pursue: ['NumpadAdd', 'NumpadEnter'], spec1: ['NumpadDivide'], spec2: ['NumpadMultiply'], boost: ['NumpadDecimal'] }
];
const ATK_KEYS = ['atkL', 'atkR', 'atkU', 'atkD', 'atkF', 'atkM'];
const blankInput = () => ({ ult: false, left: false, right: false, up: false, down: false, jump: false, atkL: false, atkR: false, atkU: false, atkD: false, atkF: false, atkM: false, blast: false, dash: false, block: false, dodge: false, pursue: false, spec1: false, spec2: false, boost: false, aimX: null, aimY: null });

function padInput(i, inp) {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const p = pads && pads[i];
  if (!p) return;
  const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
  const b = k => !!(p.buttons[k] && p.buttons[k].pressed);
  inp.left = inp.left || ax < -0.4 || b(14);
  inp.right = inp.right || ax > 0.4 || b(15);
  inp.up = inp.up || ay < -0.5 || b(12);
  inp.down = inp.down || ay > 0.5 || b(13);
  inp.jump = inp.jump || b(0);
  if (b(2)) {
    if (ay < -0.5 || b(12)) inp.atkU = true;
    else if (ay > 0.5 || b(13)) inp.atkD = true;
    else if (ax < -0.4 || b(14)) inp.atkL = true;
    else if (ax > 0.4 || b(15)) inp.atkR = true;
    else inp.atkF = true;
  }
  if (b(3)) inp.atkU = true;
  inp.blast = inp.blast || b(1);
  inp.block = inp.block || b(4);   // LB
  inp.dodge = inp.dodge || b(5);   // RB
  inp.boost = inp.boost || b(6); // left trigger
  inp.dash = inp.dash || b(7);    // right trigger
  inp.pursue = inp.pursue || b(10) || b(11); // stick clicks
}
const boostOn = [false, false], boostHeld = [false, false];
function getInput(idx) {
  if (game.mode !== 'play' || (idx === 1 && game.vsCPU)) return ais[idx].get();
  const inp = blankInput();
  if (game.roundState !== 'fight') return inp;
  const b = BINDS[idx];
  for (const k in b) if (b[k].some(c => keys[c] || latch.has(c))) inp[k] = true;
  padInput(idx, inp);
  if (SET.boostToggle >= 0.5) { // tap to switch boost on/off
    const raw = inp.boost;
    if (raw && !boostHeld[idx]) boostOn[idx] = !boostOn[idx];
    boostHeld[idx] = raw; inp.boost = boostOn[idx];
  }
  if (idx === 0 && mouse.active) {
    const [mx, my] = mouseWorld();
    inp.aimX = mx; inp.aimY = my;
    if (mouse.l || latch.has('Mouse0')) inp.atkM = true;
    if (mouse.r || latch.has('Mouse2')) inp.blast = true;
    if (mouse.m || latch.has('Mouse1')) inp.block = true;
  }
  return inp;
}

// --------------------------------------------------------------- fighters
const SKINS = [
  { name: 'IGNIS', pants: '#c8283c', pants2: '#8a1626', skin: '#e3a57b', skin2: '#b47652', hair: '#1c1418', aura: '255,110,40', wrap: '#f4efe6', belt: '#f2c440', shoe: '#2a1a1a' },
  { name: 'TEMPEST', pants: '#2a62d6', pants2: '#193c88', skin: '#c98a62', skin2: '#9a6142', hair: '#e8f0ff', aura: '90,180,255', wrap: '#23252e', belt: '#2ed6c6', shoe: '#14182a' }
];

const POSES = {
  impactStrike: { lean: .55, a1: 1.62, a2: 1.6, b1: -1.15, b2: -.45, lf1: 1.15, lf2: .25, lb1: -.95, lb2: -1.35 }, // full follow-through lunge
  impactRecoil: { lean: -.75, a1: 2.5, a2: 3.0, b1: 2.0, b2: 2.7, lf1: .95, lf2: 1.4, lb1: .45, lb2: 1.05 },       // arched back, limbs flung
  skid: { lean: -.38, a1: 1.05, a2: 1.6, b1: -.7, b2: -.35, lf1: 1.25, lf2: .55, lb1: -.35, lb2: -1.25 }, // braced, leaning back, one hand out
  idle: { lean: .14, a1: .95, a2: 2.55, b1: .45, b2: 2.85, lf1: .4, lf2: -.12, lb1: -.2, lb2: -.48 }, // light fighting stance, lead fist up
  cling: { lean: .3, a1: .9, a2: 2.4, b1: -.6, b2: -2.4, lf1: 1.3, lf2: -.9, lb1: .6, lb2: -1.5 },        // crouched on a wall, back hand planted
  clingSlide: { lean: .15, a1: 1.3, a2: 2.7, b1: -.7, b2: -2.6, lf1: .9, lf2: -.7, lb1: .3, lb2: -1.3 },
  heroLand: { lean: .85, a1: .05, a2: -.05, b1: -1.5, b2: -1.1, lf1: 1.55, lf2: -.2, lb1: .25, lb2: -1.45 }, // fist in the ground
  rise: { lean: .2, a1: 2.3, a2: 2.9, b1: -.9, b2: -.3, lf1: 1.5, lf2: -.4, lb1: .5, lb2: -1.2 },        // tucked, driving upward
  apex: { lean: .1, a1: 1.7, a2: 2.0, b1: -1.6, b2: -1.3, lf1: .6, lf2: -.2, lb1: -.15, lb2: -.75 },        // spread out at the top
  boostRun: { lean: .75, a1: -1.3, a2: -1.0, b1: -1.5, b2: -1.2, lf1: 0, lf2: 0, lb1: 0, lb2: 0 },     // arms swept back
  crouch: { lean: .35, a1: .8, a2: 2.4, b1: .5, b2: 2.2, lf1: 1.25, lf2: -.35, lb1: .35, lb2: -1.0 },
  land: { lean: .3, a1: .9, a2: 2.0, b1: -.3, b2: .6, lf1: 1.1, lf2: -.4, lb1: .2, lb2: -1.0 },
  block: { lean: -.05, a1: 1.0, a2: 2.9, b1: 1.2, b2: 2.95, lf1: .4, lf2: -.05, lb1: -.35, lb2: -.2 },
  jump: { lean: .1, a1: 1.1, a2: 2.4, b1: -.5, b2: .4, lf1: 1.2, lf2: -.1, lb1: .2, lb2: -.9 },
  fall: { lean: .05, a1: 1.6, a2: 2.2, b1: -1.2, b2: -.6, lf1: .3, lf2: -.05, lb1: -.08, lb2: -.4 },
  slide: { lean: -.1, a1: 1.9, a2: 2.6, b1: 1.2, b2: 1.6, lf1: 1.0, lf2: .3, lb1: .4, lb2: -.4 },
  jab: { lean: .32, a1: 1.6, a2: 1.6, b1: .4, b2: 2.9, lf1: .95, lf2: .12, lb1: -.62, lb2: -.9 },
  jab2: { lean: .4, a1: .7, a2: 2.7, b1: 1.6, b2: 1.6, lf1: 1.0, lf2: .15, lb1: -.75, lb2: -1.05 },
  jabPre: { lean: .1, a1: .75, a2: 2.4, b1: .35, b2: 2.8, lf1: .82, lf2: 0, lb1: -.5, lb2: -.75 },     // a tiny load before the snap
  windup: { lean: -.22, a1: -1.25, a2: .35, b1: 1.25, b2: 1.75, lf1: 1.0, lf2: .1, lb1: -.8, lb2: -1.05 }, // fist cocked back at the hip, other hand out front
  smash: { lean: .55, a1: 1.62, a2: 1.62, b1: -1.2, b2: -.75, lf1: 1.05, lf2: .28, lb1: -1.0, lb2: -1.25 },
  upwind: { lean: .35, a1: -.3, a2: -.6, b1: .8, b2: 2.0, lf1: 1.1, lf2: -.4, lb1: .1, lb2: -1.0 },
  uppercut: { lean: -.12, a1: 2.85, a2: 3.05, b1: .1, b2: .5, lf1: .15, lf2: .05, lb1: -.25, lb2: -.5 },
  sweep: { lean: .5, a1: .9, a2: 2.2, b1: .4, b2: 2.0, lf1: 1.45, lf2: 1.5, lb1: .6, lb2: -1.2 },
  pound: { lean: .6, a1: .25, a2: .05, b1: .35, b2: .1, lf1: 1.3, lf2: -.3, lb1: -.1, lb2: -1.1 },
  dive: { lean: .5, a1: .15, a2: .1, b1: .3, b2: .15, lf1: -.6, lf2: -1.4, lb1: -.9, lb2: -1.7 },
  noseDive: { lean: 0, a1: 3.12, a2: 3.14, b1: .22, b2: .1, lf1: .08, lf2: .02, lb1: -.06, lb2: -.12 },
  dash: { lean: .65, a1: -.9, a2: -.5, b1: -1.1, b2: -.7, lf1: .4, lf2: -.6, lb1: -.9, lb2: -1.3 },
  rush: { lean: .55, a1: 1.62, a2: 1.62, b1: -1.3, b2: -.9, lf1: -.3, lf2: -.7, lb1: -.9, lb2: -1.3 },
  coil: { lean: .5, a1: -.5, a2: .3, b1: -.7, b2: .1, lf1: 1.5, lf2: -.55, lb1: .6, lb2: -1.35 },
  bcharge: { lean: -.05, a1: -.7, a2: .9, b1: -.6, b2: 1.0, lf1: .6, lf2: -.1, lb1: -.5, lb2: -.35 },
  blast: { lean: .18, a1: 1.5, a2: 1.55, b1: 1.45, b2: 1.5, lf1: .6, lf2: .2, lb1: -.6, lb2: -.4 },
  hurt: { lean: -.45, a1: -.5, a2: -.1, b1: -1.0, b2: -.5, lf1: .4, lf2: .25, lb1: -.15, lb2: -.05 },
  victory: { lean: -.05, a1: 3.0, a2: 3.1, b1: .35, b2: .1, lf1: .3, lf2: .05, lb1: -.3, lb2: -.1 },
  tuck: { lean: .45, a1: .9, a2: 2.6, b1: .7, b2: 2.5, lf1: 1.7, lf2: -.5, lb1: 1.4, lb2: -.8 }
};
const POSE_KEYS = Object.keys(POSES.idle);

// Attack table. [base, perCharge] arrays scale with charge 0..1. light:true = tap attacks that turn into a charge when held.
const ATK = {
  jab1: { light: true, st: 4, ac: 3, rc: 9, cancel: 5, next: 'jab2', dmg: 30, kbx: 5, kby: -2, hs: 4, stun: 16, box: [4, -54, 38, 20], tr: 11, tp: 2.0, lunge: 3, pose: 'jab', pre: 'jabPre' },
  jab2: { light: true, st: 4, ac: 3, rc: 10, cancel: 5, next: 'jab3', dmg: 34, kbx: 6, kby: -2, hs: 4, stun: 17, box: [4, -54, 38, 20], tr: 11, tp: 2.0, lunge: 3, pose: 'jab2', pre: 'jabPre' },
  jab3: { light: true, st: 7, ac: 4, rc: 18, dmg: 65, kbx: 18, kby: -6, hs: 9, stun: 24, box: [4, -58, 46, 26], tr: 16, tp: 2.4, lunge: 7, pose: 'smash', pre: 'windup' },
  upjab: { light: true, st: 4, ac: 4, rc: 12, dmg: 38, kbx: 2, kby: -10, hs: 5, stun: 24, box: [-8, -96, 36, 54], tr: 11, tp: 2.0, lunge: 1, selfVy: -2, pose: 'uppercut' },
  sweep: { light: true, st: 5, ac: 3, rc: 13, dmg: 32, kbx: 5, kby: -8, hs: 5, stun: 24, box: [0, -22, 44, 22], tr: 10, tp: 2.0, lunge: 4, pose: 'sweep', pre: 'crouch' },
  airdown: { light: true, st: 4, ac: 5, rc: 12, dmg: 36, kbx: 3, kby: 12, hs: 5, stun: 20, box: [-16, -14, 40, 34], tr: 11, tp: 2.0, pose: 'dive' },
  smash: { st: 5, ac: 4, rc: [16, 10], dmg: [60, 240], kbx: [13, 32], kby: [-4, -5], hs: [7, 16], stun: 30, box: [4, -60, 50, 30], tr: [16, 42], tp: [2, 2.5], lunge: [6, 8], pose: 'smash', pre: 'windup', gb: true },
  uppercut: { st: 5, ac: 5, rc: [18, 8], dmg: [55, 200], kbx: [3, 2], kby: [-15, -20], hs: [7, 14], stun: 30, box: [-4, -86, 40, 72], tr: [14, 34], tp: [1.8, 2.5], lunge: 3, selfVy: [-5, -5], pose: 'uppercut', pre: 'upwind' },
  pound: { st: 7, ac: 3, rc: [20, 10], pose: 'pound', pre: 'windup', onActive: poundActive },
  diveLand: { st: 1, ac: 0, rc: 18, pose: 'pound' },
  rushEnd: { st: 1, ac: 0, rc: 12, pose: 'smash' },
  blastRec: { st: 1, ac: 0, rc: 14, pose: 'blast' }
};
const DIVE_HIT = { dmg: [50, 160], kbx: [3, 2], kby: [18, 14], hs: [6, 10], stun: 30 };

// -------------------------------------------------------------- characters
// Two brawlers plus four elemental ninjas. Stats: spd = run speed, jmp = jump, dash = air dashes,
// weight = how much knockback they take, dmg / kb = damage and knockback they deal.
const CHARS = [
  { name: 'IGNIS', elem: null, desc: 'Brawler. Raw power.', spd: 1, jmp: 1, dash: 99, weight: 1, dmg: 1, kb: 1,
    skin: { pants: '#c8283c', pants2: '#8a1626', skin: '#e3a57b', skin2: '#b47652', hair: '#1c1418', aura: '255,110,40', wrap: '#f4efe6', belt: '#f2c440', shoe: '#2a1a1a' } },
  { name: 'TEMPEST', elem: null, desc: 'Brawler. Raw power.', spd: 1, jmp: 1, dash: 99, weight: 1, dmg: 1, kb: 1,
    skin: { pants: '#2a62d6', pants2: '#193c88', skin: '#c98a62', skin2: '#9a6142', hair: '#e8f0ff', aura: '90,180,255', wrap: '#23252e', belt: '#2ed6c6', shoe: '#14182a' } },
  { name: 'KAEN', elem: 'fire', desc: 'Fire ninja. Fireballs, a flamethrower, burns.', spd: 1.05, jmp: 1, dash: 99, weight: 1, dmg: 1.1, kb: 1,
    skin: { ninja: true, gi: '#3a1414', gi2: '#240b0b', pants: '#2a1010', pants2: '#1a0808', skin: '#d9a07a', skin2: '#a8704f', hood: '#1e0c0c', wrap: '#5a2a1a', belt: '#ff6a20', scarf: '#ff5a1e', shoe: '#120808', aura: '255,110,30' } },
  { name: 'MIZU', elem: 'water', desc: 'Water ninja. Tidal waves, geysers, floods.', spd: 1.05, jmp: 1.05, dash: 99, weight: 1, dmg: 0.95, kb: 1.2,
    skin: { ninja: true, gi: '#13284a', gi2: '#0b1a33', pants: '#0f1f3a', pants2: '#081428', skin: '#e0b08c', skin2: '#b07e5c', hood: '#0a1630', wrap: '#9fc8ff', belt: '#3aa0ff', scarf: '#36a2ff', shoe: '#081020', aura: '70,160,255' } },
  { name: 'IWA', elem: 'earth', desc: 'Earth ninja. Boulders, stone spikes, hard to move.', spd: 0.9, jmp: 0.95, dash: 99, weight: 0.75, dmg: 1.15, kb: 1,
    skin: { ninja: true, gi: '#3a3020', gi2: '#272014', pants: '#2c2418', pants2: '#1c170f', skin: '#c48a5e', skin2: '#945f3c', hood: '#221b10', wrap: '#7a6a4a', belt: '#b8883a', scarf: '#a87e3c', shoe: '#14100a', aura: '205,155,80' } },
  { name: 'KAZE', elem: 'wind', desc: 'Wind ninja. Fastest, highest. Hurricane gusts and tornados.', spd: 1.18, jmp: 1.14, dash: 99, weight: 1.12, dmg: 0.92, kb: 1.05,
    skin: { ninja: true, gi: '#1e3a34', gi2: '#132823', pants: '#18302b', pants2: '#0f201c', skin: '#e4b896', skin2: '#b48866', hood: '#10221e', wrap: '#d8fff2', belt: '#8af0d0', scarf: '#c8fff0', shoe: '#0a1613', aura: '170,255,225' } }
];
for (const ch of CHARS) ch.skin.name = ch.name;

// small ambient effect so you can feel each element even standing still
function elemIdleFx(f) {
  if (!f.elem || f.t % 3) return;
  const J = f.joints, h = Math.random() < 0.5 ? J.hF : J.hB;
  if (f.elem === 'fire') addAura(h[0] + rand(-3, 3), h[1] + rand(-3, 3), rand(-0.4, 0.4), -rand(0.8, 2), rand(12, 20), Math.random() < 0.5 ? '255,160,40' : '255,90,20', rand(2, 4));
  else if (f.elem === 'water') addAura(h[0] + rand(-4, 4), h[1], rand(-0.3, 0.3), rand(0.4, 1.4), rand(14, 22), '120,190,255', rand(2, 3.5));
  else if (f.elem === 'earth') { if (f.onGround && Math.random() < 0.3) addDust(f.x + rand(-14, 14), f.y - 2, rand(-0.5, 0.5), -rand(0.2, 0.8), rand(4, 8), 30, '150,130,100'); }
  else if (f.elem === 'wind') { const a = rand(0, 6.28); addStreak(f.x + Math.cos(a) * 26, f.y - 30 + Math.sin(a) * 30, -Math.sin(a), Math.cos(a), 12); }
}
// element flavor on heavy attacks (fires when a charged smash / uppercut / pound comes out)
function elemHeavyFx(f, name, c) {
  if (!f.elem) return;
  const dir = f.facing;
  if (f.elem === 'fire') {
    for (let i = 0; i < 18 + 24 * c; i++) addAura(f.x + dir * 30, f.y - 34, dir * rand(4, 12 + 8 * c) + rand(-2, 2), rand(-4, 2), rand(14, 26), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(5, 10));
  } else if (f.elem === 'water') {
    for (let i = 0; i < 20 + 20 * c; i++) addSpark(f.x + dir * 30, f.y - 34, dir * rand(4, 14) + rand(-2, 2), rand(-6, 3), rand(12, 22), Math.random() < 0.5 ? '170,220,255' : '240,250,255');
  } else if (f.elem === 'earth' && name === 'pound') { // stone spikes burst up on both sides
    for (const s of [-1, 1]) ruptures.push({ owner: f, dir: s, x: f.x + s * 10, n: 0, max: 2 + Math.round(3 * c), c: 0.4 + 0.4 * c, t: 3, hit: false });
  } else if (f.elem === 'earth' && name === 'uppercut') {
    ruptures.push({ owner: f, dir: dir, x: f.x - dir * 2, n: 0, max: 1, c: 0.5 + 0.5 * c, t: 3, hit: false });
  } else if (f.elem === 'wind') {
    for (let i = 0; i < 16; i++) { const a = rand(0, 6.28); addStreak(f.x + Math.cos(a) * 30, f.y - 30 + Math.sin(a) * 30, -Math.sin(a), Math.cos(a), 24); }
  }
}

// ninja body: gi top + sleeves, wrapped forearms and shins, a hood and mask with an eye slit
function drawNinja(J, S, facing, solid, eyeGlow, hip, sh, px, py, nx, ny, ux, uy, c) {
  const sx = sh[0], sy = sh[1], sbx = sx - px * 8, sby = sy - py * 8, sfx = sx + px * 6, sfy = sy + py * 6;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // back arm: sleeve + wrapped forearm + dark glove
  seg(sbx, sby, J.eB[0], J.eB[1], 8.5, c('gi2')); seg(J.eB[0], J.eB[1], J.hB[0], J.hB[1], 6.5, c('wrap'));
  dot(J.hB[0], J.hB[1], 4.8, c('hood'));
  // back leg: pants + wrapped shin
  seg(hip[0] - px * 3, hip[1] - py * 3, J.kB[0], J.kB[1], 10, c('pants2')); seg(J.kB[0], J.kB[1], J.fB[0], J.fB[1], 7.5, c('wrap'));
  seg(J.fB[0], J.fB[1], J.fB[0] + px * 5, J.fB[1] + py * 5, 5, c('shoe'));
  // torso: gi with a crossed collar
  ctx.fillStyle = c('gi');
  ctx.beginPath();
  ctx.moveTo(hip[0] + px * 7, hip[1] + py * 7); ctx.lineTo(sx + px * 10, sy + py * 10); ctx.lineTo(nx + px * 4, ny + py * 4);
  ctx.lineTo(nx - px * 4, ny - py * 4); ctx.lineTo(sx - px * 11, sy - py * 11); ctx.lineTo(hip[0] - px * 7, hip[1] - py * 7);
  ctx.closePath(); fillW();
  if (!solid) {
    ctx.strokeStyle = S.gi2; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(nx + px * 3, ny + py * 3); ctx.lineTo(sx - px * 4 - ux * 10, sy - py * 4 - uy * 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(nx - px * 3, ny - py * 3); ctx.lineTo(sx + px * 4 - ux * 8, sy + py * 4 - uy * 8); ctx.stroke();
  }
  seg(hip[0] - px * 8, hip[1] - py * 8, hip[0] + px * 8, hip[1] + py * 8, 5, c('belt')); // sash
  // front leg
  seg(hip[0] + px * 3, hip[1] + py * 3, J.kF[0], J.kF[1], 10, c('pants')); seg(J.kF[0], J.kF[1], J.fF[0], J.fF[1], 7.5, c('wrap'));
  seg(J.fF[0], J.fF[1], J.fF[0] + px * 5, J.fF[1] + py * 5, 5, c('shoe'));
  // head: hood + mask, eye slit
  ctx.save();
  ctx.translate(J.head[0], J.head[1]);
  ctx.rotate(Math.atan2(J.head[1] - ny, J.head[0] - nx) + Math.PI / 2);
  ctx.scale(facing, 1);
  dot(0, 0, 8, c('hood'));
  ctx.fillStyle = c('hood'); ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(-13, -2); ctx.lineTo(-6, 3); ctx.closePath(); fillW(); // hood knot
  if (!solid) {
    ctx.fillStyle = S.skin; ctx.fillRect(-1, -4, 9, 4.2);                   // skin around the eyes
    ctx.fillStyle = eyeGlow ? `rgb(${S.aura})` : '#fff'; ctx.fillRect(3, -3, 4, 1.8);
    ctx.fillStyle = S.belt; ctx.fillRect(-8, -7, 16, 2.2);                   // forehead band
  }
  ctx.restore();
  // front arm
  seg(sfx, sfy, J.eF[0], J.eF[1], 8.5, c('gi')); seg(J.eF[0], J.eF[1], J.hF[0], J.hF[1], 7, c('wrap'));
  dot(sfx, sfy, 5, c('gi'));
  dot(J.hF[0], J.hF[1], 5.2, c('hood'));
}

// ---- character select
const sel = { step: 0, picks: [0, 1], vsCPU: true };
function openSelect(vsCPU) { helpOpen = false; game.mode = 'select'; sel.step = 0; sel.vsCPU = vsCPU; }
function pickChar(i) {
  sel.picks[sel.step] = i;
  if (sel.step === 0) { sel.step = 1; return; }
  game.picks = sel.picks.slice();
  startMatch(sel.vsCPU);
}
function drawSelect() {
  ctx.fillStyle = 'rgba(8,4,16,0.82)'; ctx.fillRect(0, 0, VW, VH);
  const who = sel.step === 0 ? (sel.vsCPU ? 'CHOOSE YOUR FIGHTER' : 'PLAYER 1: CHOOSE') : (sel.vsCPU ? 'CHOOSE YOUR OPPONENT' : 'PLAYER 2: CHOOSE');
  txt(who, VW / 2, VH * 0.12, Math.min(54, VW / 18), '#ffcf3a');
  const n = CHARS.length, cw = Math.min(190, (VW - 80) / n - 14), ch = Math.min(300, VH * 0.5), x0 = VW / 2 - (n * (cw + 14) - 14) / 2, y0 = VH * 0.22;
  CHARS.forEach((C, i) => {
    const x = x0 + i * (cw + 14), hover = mouse.sx >= x && mouse.sx <= x + cw && mouse.sy >= y0 && mouse.sy <= y0 + ch;
    const picked = sel.step === 1 && sel.picks[0] === i;
    ctx.fillStyle = hover ? `rgba(${C.skin.aura},0.28)` : 'rgba(0,0,0,0.55)'; ctx.fillRect(x, y0, cw, ch);
    ctx.strokeStyle = `rgba(${C.skin.aura},${hover ? 1 : 0.6})`; ctx.lineWidth = hover ? 4 : 2; ctx.strokeRect(x, y0, cw, ch);
    // portrait: the actual fighter, idling, scaled up
    const fake = { x: 0, y: 0, facing: 1, pose: Object.assign({}, POSES.idle, { lean: POSES.idle.lean + Math.sin(performance.now() / 300 + i) * 0.04 }), rotVis: 0, shiftVis: 0, bob: Math.sin(performance.now() / 260 + i) * 1.5 };
    const J = poseJoints(fake);
    ctx.save(); ctx.translate(x + cw / 2, y0 + ch * 0.62); ctx.scale(2.2, 2.2);
    const g = ctx.createRadialGradient(0, -30, 2, 0, -30, 46); g.addColorStop(0, `rgba(${C.skin.aura},0.45)`); g.addColorStop(1, `rgba(${C.skin.aura},0)`);
    ctx.fillStyle = g; ctx.fillRect(-50, -80, 100, 100);
    drawJoints(J, C.skin, 1, null, hover);
    ctx.restore();
    txt(C.name, x + cw / 2, y0 + ch * 0.74, 26, '#fff');
    txt(C.elem ? C.elem.toUpperCase() : 'NO ELEMENT', x + cw / 2, y0 + ch * 0.82, 15, `rgb(${C.skin.aura})`);
    ctx.font = '600 12px "Segoe UI", sans-serif'; ctx.fillStyle = '#ccc'; ctx.textAlign = 'center';
    const words = C.desc.split(' '); let line = '', ly = y0 + ch * 0.89;
    for (const w of words) { if (ctx.measureText(line + w).width > cw - 14) { ctx.fillText(line, x + cw / 2, ly); line = ''; ly += 15; } line += w + ' '; }
    ctx.fillText(line, x + cw / 2, ly);
    const sps = SPECIALS[C.name];
    if (sps) { ctx.fillStyle = `rgb(${C.skin.aura})`; ctx.font = '700 11px "Segoe UI", sans-serif'; ctx.fillText('Q ' + sps[0].name, x + cw / 2, ly + 17); ctx.fillText('E ' + sps[1].name, x + cw / 2, ly + 31); }
    if (picked) txt(sel.vsCPU ? 'YOU' : 'P1', x + cw / 2, y0 + 20, 18, '#ffcf3a');
    txt(String(i + 1), x + 14, y0 + 16, 14, '#888');
    uiButtons.push({ x, y: y0, w: cw, h: ch, onClick: () => pickChar(i) });
  });
  if (sel.step === 1) button('RANDOM', VW / 2 - 105, y0 + ch + 30, 210, 50, () => pickChar((Math.random() * n) | 0));
  button('BACK', 30, VH - 80, 150, 50, () => { if (sel.step === 1) sel.step = 0; else { game.mode = 'title'; newRound(); } });
  txt('Click a fighter (or press 1-' + n + ')', VW / 2, VH - 40, 15, '#aaa');
}

class Fighter {
  constructor(idx, x, y, ch) {
    this.ch = ch; this.elem = ch.elem; const skin = ch.skin;
    this.idx = idx; this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.w = 24; this.h = 60;
    this.facing = idx === 0 ? 1 : -1;
    this.hp = this.maxHp = this.hpLag = SET.health; this.energy = 30;
    this.state = 'free'; this.t = 0; this.onGround = false; this.jumps = 99; this.dashes = 99;
    this.atk = null; this.charge = 0; this.combo = 0; this.comboT = 0; this.hitCount = 0;
    this.stun = 0; this.inv = 0; this.skin = skin;
    this.pose = Object.assign({}, POSES.idle); this.trail = [];
    this.inp = blankInput(); this.prev = blankInput();
    this.buf = { jump: 0, dash: 0, blast: 0, dodge: 0, pursue: 0, spec1: 0, spec2: 0, ult: 0 }; this.ult = 0; this.ultUsed = false; this.abuf = 0; this.adir = null;
    this.dodgeCD = 0; this.dodgeDir = 0; this.dodgeAir = false; this.smokeT = 0;
    this.blockPress = -99; this.shieldT = 0; this.perfectDodged = false;
    this.scd = [0, 0]; this.wet = 0; this.wasWet = false;
    this.coyote = 0; this.jumpCut = false; this.sprint = false; this.sprintDir = 0;
    this.wrBudget = WALLRUN; this.clingHang = 80; this.clingCd = 0; this.wallS = 0; this.kickSide = 0; this.rotVis = 0; this.shiftVis = 0;
    this.sq = 0; this.landT = 0; this.runPhase = 0;
    this.shakeT = 0; this.flashT = 0;
    this.ko = false; this.blocking = false; this.crouch = false; this.blockstun = false;
    this.diveHit = false; this.fullFlash = false; this.chargeKey = null; this.chargeDir = 'R';
    this.rag = null; this.ragBlend = 0; this.ragFrom = null;
    this.ribbon = []; this.dcharge = 0; this.dashPow = 0; this.dashLen = 11; this.airT = 0;
    this.pv = {}; for (const k of POSE_KEYS) this.pv[k] = 0;   // pose spring velocities
    this.flip = null; this.bob = 0; this.prevVx = 0; this.band = null;
    this.joints = poseJoints(this);
  }
}
let fighters = [];
const other = f => fighters[1 - f.idx];
const hurtRect = f => [f.x - f.w / 2, f.y - f.h, f.x + f.w / 2, f.y];
const overlap = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const canHit = o => o.inv <= 0 && o.state !== 'down' && !o.ko;
function atkRect(f, box) {
  const [bx, by, bw, bh] = box;
  return f.facing > 0 ? [f.x + bx, f.y + by, f.x + bx + bw, f.y + by + bh] : [f.x - bx - bw, f.y + by, f.x - bx, f.y + by + bh];
}
const pressed = (f, k) => f.inp[k] && !f.prev[k];
const faceOpp = (f, o) => { if (Math.abs(o.x - f.x) > 4) f.facing = o.x > f.x ? 1 : -1; };
const bodySolid = f => rectSolid(f.x - f.w / 2, f.y - f.h, f.x + f.w / 2, f.y);
function sideSolid(f, s, y0, y1) {
  return s > 0 ? rectSolid(f.x + f.w / 2, y0, f.x + f.w / 2 + 3, y1) : rectSolid(f.x - f.w / 2 - 3, y0, f.x - f.w / 2, y1);
}
function wallSide(f) {
  if (sideSolid(f, 1, f.y - f.h + 10, f.y - 12)) return 1;
  if (sideSolid(f, -1, f.y - f.h + 10, f.y - 12)) return -1;
  return 0;
}
// facing toward the mouse cursor when aiming with it, otherwise toward the opponent
function faceAim(f, o) {
  if (f.inp.aimX != null) { if (Math.abs(f.inp.aimX - f.x) > 4) f.facing = f.inp.aimX > f.x ? 1 : -1; }
  else faceOpp(f, o);
}
// mouse attack: S held = low/slam; otherwise the cursor picks it (well above = uppercut, well below = low/slam);
// W (jump) held with a click also gives the uppercut, as a jumping one
function mouseDir(f) {
  if (f.inp.down) return 'D';
  if (f.inp.aimX != null) {
    const dx = f.inp.aimX - f.x, dy = f.inp.aimY - (f.y - 30);
    if (Math.abs(dx) > 4) f.facing = dx > 0 ? 1 : -1;
    if (dy < -40 && -dy > Math.abs(dx) * 1.2) return 'U';
    if (dy > 40 && dy > Math.abs(dx) * 1.2) return 'D';
  }
  if (f.inp.up) return 'U';
  return f.facing > 0 ? 'R' : 'L';
}
const aimVec = f => {
  if (f.inp.aimX == null) return [f.facing, 0];
  const dx = f.inp.aimX - f.x, dy = f.inp.aimY - (f.y - 30), l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
};
const resolveDir = (f, key) => key === 'atkF' ? (f.facing > 0 ? 'R' : 'L') : key === 'atkM' ? mouseDir(f) : key[3];

function toFree(f) {
  f.state = 'free'; f.t = 0; f.atk = null; f.hitCount = 0; f.blockstun = false;
  f.maxShown = false; f.bfull = false; f.fullFlash = false;
  if (f.rag) { f.ragFrom = cloneJ(f.rag.p); for (const k in f.ragFrom) { f.ragFrom[k][0] -= f.x; f.ragFrom[k][1] -= f.y; } f.rag = null; f.ragBlend = 1; } // body-relative, so the blend moves with you
}
function startAttack(f, name, c = 0, key = null) {
  f.state = 'attack'; f.t = 0; f.sprint = false;
  f.atk = { name, d: ATK[name], t: 0, c, hit: false, terr: false, key, held: !!key, dir: key ? resolveDir(f, key) : null, mom: Math.hypot(f.vx, f.vy) };
  aimAttack(f);
}
const AIMABLE = { jab1: 1, jab2: 1, jab3: 1, smash: 1 };
function aimAttack(f) {
  const a = f.atk; a.aimAng = null;
  if (!a || !AIMABLE[a.name] || f.inp.aimX == null) return;
  a.py = a.d.box[1] + a.d.box[3] / 2; // fist height, relative to the feet
  const dx = f.inp.aimX - f.x, dy = f.inp.aimY - (f.y + a.py);
  if (Math.abs(dx) > 4) f.facing = dx > 0 ? 1 : -1;
  a.aimAng = clamp(Math.atan2(dy, Math.abs(dx)), -1.0, 1.0); // 0 = straight ahead, + = down
}
// the attack box swung around the shoulder to the aimed angle
function aimedRect(f, a, box) {
  if (!a || a.aimAng == null || Math.abs(a.aimAng) < 0.08) return atkRect(f, box);
  const [bx, by, bw, bh] = box, cs = Math.cos(a.aimAng), sn = Math.sin(a.aimAng);
  const rx = bx + bw / 2;
  const cx = f.x + f.facing * rx * cs, cy = f.y + a.py + rx * sn;
  const hw = bw / 2 * (0.75 + 0.25 * cs) + bh / 2 * 0.25 * Math.abs(sn), hh = bh / 2 + bw / 2 * 0.6 * Math.abs(sn);
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}
function startDirAttack(f, key) {
  const dir = resolveDir(f, key);
  if (dir === 'L' || dir === 'R') { f.facing = dir === 'L' ? -1 : 1; startAttack(f, 'jab1', 0, key); }
  else if (dir === 'U') startAttack(f, 'upjab', 0, key);
  else startAttack(f, f.onGround ? 'sweep' : 'airdown', 0, key);
}
function startCharge(f, key, dir, c0) {
  f.state = 'charge'; f.t = 0; f.charge = c0 || 0; f.fullFlash = false; f.maxShown = false;
  f.chargeKey = key; f.chargeDir = dir; f.atk = null;
}

function updateFighter(f, o) {
  f.t++;
  if (f.inv > 0) f.inv--;
  if (f.shakeT > 0) f.shakeT--;
  if (f.flashT > 0) f.flashT--;
  if (f.landT > 0) f.landT--;
  if (f.comboT > 0 && --f.comboT === 0) f.combo = 0;
  if (f.chainT > 0 && --f.chainT === 0) f.chain = 0;
  f.energy = Math.min(100, f.energy + 0.035);
  for (const k in f.buf) { if (pressed(f, k)) f.buf[k] = BUF; else if (f.buf[k] > 0) f.buf[k]--; }
  // holding jump keeps jumping: re-fires every so often (jump again on landing, then air jumps after a beat).
  // Not on walls, where holding W means "run up it".
  if (pressed(f, 'jump')) f.jumpHold = 0;
  else if (f.inp.jump && f.state !== 'wallrun' && f.state !== 'wallcling') {
    f.jumpHold = (f.jumpHold || 0) + 1;
    if (f.onGround ? f.jumpHold >= 6 : f.jumpHold >= 20) { f.jumpHold = 0; f.buf.jump = 2; }
  } else f.jumpHold = 0;
  let fresh = null;
  for (const k of ATK_KEYS) if (pressed(f, k)) fresh = k;
  if (fresh) { f.abuf = BUF; f.adir = fresh; } else if (f.abuf > 0) f.abuf--;
  if (pressed(f, 'block')) f.blockPress = frame;
  if (f.shieldT > 0) f.shieldT--;
  if (f.guardPush > 0) { f.guardPush--; if (f.guardPush % 3 === 0 && Math.abs(f.vx) > 6) addRing(f.x - Math.sign(f.vx) * 30, f.y - 30, 10, 40, 8, f.skin.aura, 2); }
  if (f.buf.pursue > 0 && canPursue(f, o)) { f.buf.pursue = 0; startPursue(f, o); }
  if (f.scd[0] > 0) f.scd[0]--; if (f.scd[1] > 0) f.scd[1]--;
  if (canSpecial(f) && f.buf.ult > 0 && f.ult >= 100 && !f.ultUsed) { f.buf.ult = 0; startUltimate(f); }
  if (canSpecial(f)) {
    if (f.buf.spec1 > 0 && f.scd[0] <= 0) { f.buf.spec1 = 0; useSpecial(f, 0); }
    else if (f.buf.spec2 > 0 && f.scd[1] <= 0) { f.buf.spec2 = 0; useSpecial(f, 1); }
  }
  // buried deep underground? F erupts you back up to the surface (automatically after a moment)
  const gxs = WX(Math.floor(f.x / CELL));
  if (!f.ko && f.y > (surf[gxs] + 45) * CELL && f.y < HELL_CRUST * CELL && (f.state === 'free' || f.state === 'hitstun')) f.deepT = (f.deepT || 0) + 1; else f.deepT = 0;
  if (f.deepT === 1 || Math.hypot(f.x - (f.deepX || 0), f.y - (f.deepY || 0)) > 90) { f.deepX = f.x; f.deepY = f.y; f.stuckT = 0; } else if (f.deepT > 0) f.stuckT = (f.stuckT || 0) + 1;
  if (f.deepT > 20 && f.state === 'free' && (f.buf.pursue > 0 || f.stuckT > 240)) { f.buf.pursue = 0; f.deepT = 0; f.stuckT = 0; erupt(f); }
  f.buried = !f.ko && (f.state === 'free' || f.state === 'hitstun' || f.state === 'down' || (f.state === 'launched' && Math.hypot(f.vx, f.vy) < 8)) && isBuried(f);
  if (f.buried && f.buf.pursue > 0 && f.t > 3) { f.buf.pursue = 0; burstOut(f); } // F: burst out of the rubble
  if (f.held && f.state === 'free' && (f.buf.pursue > 0 || f.abuf > 0)) { f.buf.pursue = 0; f.abuf = 0; throwHeld(f); }
  else if (!f.held && f.state === 'free' && f.buf.pursue > 0) { f.buf.pursue = 0; tryGrab(f); }
  if (bodySolid(f)) clearBody(f);

  let grav = G;
  switch (f.state) {
    case 'free':
      freeState(f, o);
      if (f.state === 'free' && !f.onGround) {
        if (f.inp.down) grav = G * 2.4; // meteor fall
        else if (f.vy > 0) grav = G * 1.25;
        else if (f.vy > -2.5) grav = G * 0.7;
      }
      break;
    case 'attack': attackState(f, o); break;
    case 'charge': chargeState(f, o); if (!f.onGround) grav = f.vy > 0 ? G * 0.5 : G * 0.8; break;
    case 'bcharge': bchargeState(f, o); if (!f.onGround) grav = f.vy > 0 ? G * 0.5 : G * 0.8; break;
    case 'dash': dashState(f, o); grav = 0; break;
    case 'dcharge': dchargeState(f); if (!f.onGround) grav = G * 0.35; break;
    case 'rush': rushState(f, o); grav = 0; break;
    case 'beam': beamState(f, o); grav = f.onGround ? G : G * 0.15; break;
    case 'pursue': pursueState(f, o); grav = 0; break;
    case 'dodge': dodgeState(f); if (f.dodgeAir) grav = G * 0.2; break;
    case 'wallrun': wallrunState(f); grav = 0; break;
    case 'wallcling': wallclingState(f); grav = 0; break;
    case 'dive': diveState(f, o); break;
    case 'hitstun':
      if (f.onGround) {
        f.vx *= f.blockstun ? 0.9 : 0.82;
        if (f.blockstun && Math.abs(f.vx) > 3 && f.t % 2 === 0) { // heels dig grooves as you're shoved back
          const hx = f.x - Math.sign(f.vx) * 6;
          carve(hx, f.y + 2, 5, 0.9, { debris: 0.6, out: 2, frag: 0, cracks: false, push: [f.vx * 0.6, -2] });
          addDust(hx, f.y - 3, f.vx * 0.3, -rand(0.5, 1.5), rand(5, 10), 25, '200,190,175');
        }
      }
      if (f.blockstun && f.buf.dodge > 0 && f.dodgeCD <= 0) { f.buf.dodge = 0; toFree(f); startDodge(f, o); break; } // roll out of block-stun
      if (!f.onGround) f.vy -= G * 0.5; // juggled fighters float a little, so air combos keep going
      if (--f.stun <= 0) toFree(f);
      break;
    case 'launched': launchedState(f); grav = f.vy > 0 ? G * 1.05 : G * 0.8; break; // falls faster after the peak
    case 'down':
      f.vx *= 0.8;
      if (f.t > 12 && !f.ko && (f.buf.jump > 0 || f.buf.dodge > 0)) { f.buf.jump = 0; f.buf.dodge = 0; f.pose = Object.assign({}, POSES.crouch); toFree(f); f.inv = 20; puff(f.x, f.y, 6); break; }
      if (f.t > 45 && !f.ko) { f.pose = Object.assign({}, POSES.crouch); toFree(f); f.inv = 30; }
      break;
    case 'victory': f.vx *= 0.8; break;
  }
  if (game.roundState === 'ko' && game.victoryShown && !f.ko && f.state === 'free' && f.onGround) { f.state = 'victory'; f.t = 0; }
  if (f.hum && f.state !== 'charge' && f.state !== 'bcharge' && f.state !== 'dcharge') { Sfx.humStop(f.hum); f.hum = null; }

  f.wet = waterList.length ? wetness(f) : 0;
  if (f.y > HELL_CEIL * CELL && !f.ko && (wetAt(f.x, f.y - 6) || wetAt(f.x, f.y - 30)) && frame - (f.lavaT || -99) > 18) {
    f.lavaT = frame; f.burn = Math.max(f.burn || 0, 160);
    envLaunch(f, rand(-4, 4), -18, 35); addText('HOT!', f.x, f.y - 80, '255,150,60');
    for (let k = 0; k < 20; k++) addAura(f.x + rand(-14, 14), f.y - rand(0, 30), rand(-3, 3), -rand(3, 10), rand(16, 30), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(6, 12));
    Sfx.fire();
  }
  if (f.wet > 0.3) { grav *= 0.3; f.vy *= 0.92; f.vx *= 0.95; if (f.y < HELL_CEIL * CELL) f.burn = 0; /* water puts fire out; lava does not */ if (f.state === 'free') f.jumps = Math.max(f.jumps, 1); }
  if (!f.wasWet && f.wet > 0.2 && Math.hypot(f.vx, f.vy) > 7) {
    const sp = Math.hypot(f.vx, f.vy);
    splashWater(f.x, f.y - 10, 30 + sp * 2.2, f.vx * 0.3, -5 - sp * 0.15, 60 + sp * 10);
    addRing(f.x, f.y - 10, 10, 40 + sp * 3, 14, '200,230,255', 3); addShake(Math.min(10, sp * 0.3));
  }
  f.wasWet = f.wet > 0.2;
  f.vy += grav;
  skyCeiling(f);
  if (f.state === 'launched') { f.vx *= 0.993; f.vy *= 0.993; }
  else if (f.state !== 'dive' && f.state !== 'dash' && f.state !== 'rush') f.vy = Math.min(f.vy, f.state === 'free' && f.inp.down ? 90 : f.y < GROUND_ROW * CELL - 1800 ? clamp(40 + (GROUND_ROW * CELL - 1800 - f.y) / 70, 40, 100) : 40); // hold S: meteor fall; high up, you drop faster
  const preVy = f.vy, wasGround = f.onGround;
  moveBody(f);
  // anything fast wrecks the furniture it passes through (walking past it is fine)
  const fsp = Math.hypot(f.vx, f.vy);
  if (fsp > SMASH_SPEED || f.state === 'launched' || f.state === 'dive')
    smashDeco(f.x - f.w / 2 - 2, f.y - f.h, f.x + f.w / 2 + 2, f.y, f.vx, f.vy, f.state === 'launched' && fsp > PLOW);
  if (f.smokeT > 0) {
    f.smokeT--;
    if (f.t % 2 === 0) addSmoke(f.x + rand(-8, 8), f.y - 30 + rand(-15, 15), -f.vx * 0.05 + rand(-0.5, 0.5), -f.vy * 0.05 - rand(0, 0.6), rand(8, 16) * (0.5 + f.smokeT / 30), rand(70, 140));
  }
  if (f.dodgeCD > 0) f.dodgeCD--;
  if (f.crushArmor > 0) f.crushArmor--;
  if (f.plunge > 0 && (++f.plungeT > 90 || (f.onGround && f.plungeT > 25) || f.vy < -6)) f.plunge = 0; // a fresh fall gets a fresh budget
  f.airT = f.onGround ? 0 : (f.airT || 0) + 1;
  if (f.onGround) { f.airJumps = 0; f.jumps = 99; f.dashes = f.ch.dash; f.coyote = 6; f.wrBudget = WALLRUN; f.kickSide = 0; f.clingHang = 80; }
  if (f.clingCd > 0) f.clingCd--;
  else if (f.coyote > 0) f.coyote--;
  if (f.onGround && !wasGround && preVy > 3 && f.state !== 'launched' && !f.rag) {
    f.sq = -clamp(preVy * 0.022, 0.06, 0.3);
    const li = clamp(preVy / 20, 0.1, 1); // landing jolt: the springs compress and rebound
    f.pv.lean += 0.15 * li; f.pv.lf1 += 0.3 * li; f.pv.lb2 -= 0.3 * li; f.pv.a1 += 0.3 * li;
    if (preVy > 16.5) heroLanding(f, preVy);
    else if (preVy > 7) { f.landT = 7; puff(f.x, f.y, 4 + (preVy * 0.3) | 0); Sfx.step(); }
  }
  f.sq *= 0.78;

  updatePose(f);
  computeJoints(f);
  updateBand(f);
  elemIdleFx(f);
  updateBurn(f);
  // comet trail: a glowing ribbon along the path of anything flying fast, plus speed lines and shed embers
  // atmospheric re-entry: really fast bodies heat up into a fireball
  // breaking the sound barrier: a crack, a vapour cone, and windows bursting along the way
  if (fsp > 58 && (f.lastSpd || 0) <= 58 && frame - (f.boomT || -999) > 60 && !f.ko) {
    f.boomT = frame; f.sonicT = 40;
    const ux = f.vx / fsp, uy = f.vy / fsp;
    hazards.push({ type: 'vapor', owner: f, x: f.x - ux * 10, y: f.y - 30 - uy * 10, ux, uy, t: 0, dur: 26 });
    addRing(f.x, f.y - 30, 10, 280, 20, '255,255,255', 6); addRing(f.x, f.y - 30, 6, 180, 14, '200,230,255', 3);
    shatterGlass(f.x, f.y - 30, 260); shakeAt(10, f.x, f.y); rollKick(0.03); envSfx(f.x, f.y, () => Sfx.sonic());
    addText('SONIC BOOM', f.x, f.y - 100, '220,240,255');
  }
  f.lastSpd = fsp;
  if (f.sonicT > 0) { f.sonicT--; if (f.sonicT % 3 === 0 && fsp > 30) shatterGlass(f.x, f.y - 30, 150); }
  const heatT = clamp((fsp - 42) / 48, 0, 1);
  f.heat = lerp(f.heat || 0, heatT, heatT > (f.heat || 0) ? 0.3 : 0.07);
  if (heatT > 0.08 && !f.ko && !paused) {
    if (!f.whistle) { f.whistle = Sfx.whistle(); f.whT = 0; }
    if (f.whistle) { f.whT++; Sfx.whistleSet(f.whistle, 360 + 1500 * Math.exp(-f.whT / 70) + fsp * 2.5, 0.025 + 0.06 * f.heat); }
  } else if (f.whistle) { Sfx.humStop(f.whistle); f.whistle = null; }
  if (f.heat > 0.05 && fsp > 1) {
    const ux = f.vx / fsp, uy = f.vy / fsp, h = f.heat;
    for (let k = 0; k < 1 + 3 * h; k++) {
      const col = Math.random() < 0.3 ? '255,240,190' : Math.random() < 0.6 ? '255,150,40' : '255,80,20';
      addAura(f.x + rand(-12, 12) + ux * 14, f.y - 30 + rand(-16, 16) + uy * 14, -f.vx * 0.22 + rand(-1.5, 1.5), -f.vy * 0.22 + rand(-1.5, 1.5), rand(14, 28), col, rand(5, 11) * (0.6 + h));
    }
    if (h > 0.4 && f.t % 3 === 0) addSpark(f.x + rand(-10, 10), f.y - 30 + rand(-10, 10), -f.vx * 0.3 + rand(-4, 4), -f.vy * 0.3 + rand(-4, 4), rand(12, 24), '255,200,120');
  }
  const flying = fsp > 12 && (f.state === 'launched' || f.state === 'rush' || f.state === 'pursue' || f.state === 'dash' || f.state === 'dive' || (f.state === 'free' && f.vy > 18));
  if (flying) {
    f.ribbon.push([f.joints.sh[0], f.joints.sh[1]]);
    if (f.ribbon.length > 18) f.ribbon.shift();
    const ux = f.vx / fsp, uy = f.vy / fsp;
    if (fsp > 15) for (let k = 0; k < 2; k++) {
      const off = rand(-45, 45);
      addStreak(f.x - uy * off - ux * rand(0, 30), f.y - 30 + ux * off - uy * rand(0, 30), ux, uy, fsp * rand(1.5, 3));
    }
    if (f.t % 2 === 0) addAura(f.x + rand(-10, 10), f.y - 30 + rand(-20, 20), -f.vx * 0.12 + rand(-1, 1), -f.vy * 0.12 + rand(-1, 1), rand(14, 24), f.skin.aura, rand(3, 6));
  } else if (f.ribbon.length) { f.ribbon.shift(); if (f.ribbon.length) f.ribbon.shift(); } // tail catches up and fades
  if ((fsp > 13 || f.state === 'dash' || f.state === 'dodge') && f.t % 2 === 0)
    f.trail.push({ j: cloneJ(f.joints), facing: f.facing, life: 10 });
  for (const tr of f.trail) tr.life--;
  while (f.trail.length && f.trail[0].life <= 0) f.trail.shift();
}

function doJump(f) {
  f.vy = -JUMP * f.ch.jmp * (f.inp.boost ? 1.35 : 1); f.onGround = false; f.coyote = 0; f.jumpCut = true; f.sq = 0.22;
  if (f.inp.boost) { dashKickoff(f, 0, -1, 0.15); addRing(f.x, f.y, 6, 50, 12, f.skin.aura, 3); } // a boosted jump cracks the ground
  if (f.sprint) startFlip(f, f.sprintDir, 1, 30); // running jump = front flip
  puff(f.x, f.y, 6); Sfx.whoosh(0.2);
}
function wallKick(f, s) {
  f.state = 'free'; f.t = 0;
  f.vx = -s * 10; f.vy = -JUMP * 0.95; f.facing = -s; f.jumpCut = true; f.jumps = 99; f.sq = 0.2;
  f.kickSide = s;
  startFlip(f, s, 1, 26); // backflip off the wall
  const wx = f.x + s * (f.w / 2 + 4), wy = f.y - 30;
  carve(wx, wy, 9, 0.9, { debris: 0.6, out: 3, vx: -s * 3, frag: 0 });
  for (let i = 0; i < 6; i++) addDust(wx, wy + rand(-15, 15), -s * rand(1, 3), rand(-1, 1), rand(6, 12), rand(20, 35), '200,190,175');
  addRing(wx, wy, 4, 30, 10, '255,255,255', 3);
  Sfx.whoosh(0.5); Sfx.step();
}
function freeState(f, o) {
  const inp = f.inp, dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  faceAim(f, o);
  // Q: guard. Stand your ground, block from any side. You can roll out of it with E.
  f.blocking = !!inp.block;
  if (f.blocking) {
    f.sprint = false; f.crouch = false;
    if (f.onGround) {
      const sliding = Math.abs(f.vx) > 3; // shoved back by a blocked hit: slide, heels digging grooves
      f.vx *= f.guardPush > 0 ? 0.95 : sliding ? 0.9 : 0.7;
      if (sliding && f.t % 2 === 0) {
        const hx = f.x - Math.sign(f.vx) * 6;
        carve(hx, f.y + 2, 5, 0.9, { debris: 0.6, out: 2, frag: 0, cracks: false, push: [f.vx * 0.6, -2] });
        addDust(hx, f.y - 3, f.vx * 0.3, -rand(0.5, 1.5), rand(5, 10), 25, '200,190,175');
      }
    } else f.vx *= 0.96;
    if (f.buf.dodge > 0 && f.dodgeCD <= 0) { f.buf.dodge = 0; return startDodge(f, o); }
    return;
  }
  if (f.buf.dodge > 0 && f.dodgeCD <= 0) { f.buf.dodge = 0; return startDodge(f, o); }
  if (f.sprint && dir !== f.sprintDir) f.sprint = false;
  if (f.sprint) f.facing = f.sprintDir;
  f.crouch = f.onGround && inp.down && !dir;
  const boosting = inp.boost;
  const max = (f.sprint || boosting ? SPRINT * (boosting ? 1.2 : 1) : WALK) * f.ch.spd;
  if (boosting && f.onGround && Math.abs(f.vx) > WALK && f.t % 3 === 0) { // boost trail
    addDust(f.x - Math.sign(f.vx) * 10, f.y - 3, -f.vx * 0.2, -rand(0, 1.5), rand(6, 12), 25, '200,190,175');
    addStreak(f.x - Math.sign(f.vx) * 14, f.y - rand(10, 50), Math.sign(f.vx), 0, 20 + Math.abs(f.vx));
  }
  const target = f.crouch ? 0 : dir * max;
  if (f.onGround && !f.crouch && (f.skidT > 0 || Math.abs(f.vx) > max * 1.7)) { // way faster than you can run: skid it out
    if (!(f.skidT > 0)) { f.skidT = 45; Sfx.crumble(0.4); }
    f.skidT--;
    f.vx *= dir && dir !== Math.sign(f.vx) ? 0.92 : 0.972;
    if (Math.abs(f.vx) < max) f.skidT = 0;
    const sv = Math.abs(f.vx), sd = Math.sign(f.vx);
    if (f.t % 2 === 0 && sv > 6) carve(f.x + sd * 12, f.y + 3, 5 + sv * 0.3, 0.8 + sv * 0.04, { push: [f.vx * 0.5, -3], debris: 0.6, out: 2, frag: 0.2, cracks: false, scorch: false });
    for (let k = 0; k < 2; k++) addDust(f.x + sd * rand(4, 16), f.y - rand(0, 6), f.vx * rand(0.2, 0.5) + rand(-1, 1), -rand(0.5, 2.5), rand(6, 14), rand(30, 55), '190,178,160');
    if (f.t % 3 === 0) addSpark(f.x + sd * 10, f.y - 2, f.vx * 0.4 + rand(-2, 2), -rand(1, 4), rand(8, 14), '255,210,140');
    if (f.t % 7 === 0) Sfx.rock(0.25);
  } else if (f.onGround) {
    if (dir && Math.sign(f.vx) === -dir && Math.abs(f.vx) > 3 && f.t % 3 === 0) puff(f.x - f.vx, f.y, 2);
    if (dir && Math.abs(f.vx) > max * 1.1 && Math.sign(f.vx) === dir) f.vx *= 0.93;
    else f.vx += (target - f.vx) * (dir ? 0.35 : 0.3);
    if (f.sprint && f.t % 4 === 0) { addDust(f.x - f.facing * 10, f.y - 3, -f.facing * rand(1, 2), -rand(0, 1), rand(5, 10), 25, '200,190,175'); Sfx.step(); }
  } else {
    if (dir) { if (Math.abs(f.vx) < max || Math.sign(f.vx) !== dir) f.vx += dir * (boosting ? 0.9 : 0.55); }
    else f.vx *= 0.985;
    const ws = wallSide(f);
    // parkour: hold toward a wall in the air to cling to it; hold toward it AND up (W) to run up it.
    // Kicking over to the *opposite* wall refreshes the run, so you can chain up between buildings.
    if (ws && f.kickSide && ws !== f.kickSide) { f.wrBudget = Math.max(f.wrBudget, 35); f.kickSide = 0; }
    if (ws && dir === ws && f.state === 'free') {
      if (inp.up && f.wrBudget > 0 && f.vy > -9) { startWallrun(f, ws); return; }
      if (!inp.up && (f.clingCd || 0) <= 0) { startCling(f, ws); return; }
    }
    if (ws && dir === ws && f.vy > 2) { f.vy = Math.min(f.vy, 3); if (f.t % 4 === 0) addDust(f.x + ws * f.w / 2, f.y - 50, -ws, 0, 6, 20, '200,190,175'); }
  }
  if (f.jumpCut && !inp.jump && f.vy < -3) { f.vy *= 0.5; f.jumpCut = false; }
  if (f.vy >= 0) f.jumpCut = false;

  // dash first: pressing jump + dash together starts a dash charge from the ground (W just aims it up)
  if (f.buf.dash > 0 && f.dashes > 0) { f.buf.dash = 0; f.buf.jump = 0; f.state = 'dcharge'; f.t = 0; f.dcharge = 0; f.fullFlash = false; return; }
  if (f.buf.jump > 0) {
    if (f.onGround || f.coyote > 0) { f.buf.jump = 0; doJump(f); }
    else {
      const ws = wallSide(f);
      if (ws) { f.buf.jump = 0; wallKick(f, ws); }
      else if (f.jumps > 0) { f.buf.jump = 0; f.jumps--; f.vy = -JUMP * 0.92 * f.ch.jmp * (f.inp.boost ? 1.2 : 1); f.jumpCut = false; f.sq = 0.18; addRing(f.x, f.y, 6, 34, 14, '255,255,255', 3); Sfx.whoosh(0.3); f.airJumps = (f.airJumps || 0) + 1; if (f.airJumps % 3 === 1) startFlip(f, Math.sign(f.vx) || f.facing, 1, 26); }
    }
  }
  if (f.buf.dash > 0 && f.dashes > 0) { f.buf.dash = 0; f.state = 'dcharge'; f.t = 0; f.dcharge = 0; f.fullFlash = false; return; }
  if (f.abuf > 0) {
    f.abuf = 0;
    const d = resolveDir(f, f.adir);
    if (f.sprint && (d === 'L' || d === 'R')) return startRush(f, f.sprintDir, -0.05, 15, 13, 0.3, f.adir); // sprinting tackle (hold to charge on the move)
    return startDirAttack(f, f.adir);
  }
  if (f.buf.blast > 0) {
    f.buf.blast = 0;
    if (f.energy >= 20) { f.state = 'bcharge'; f.t = 0; f.charge = 0; f.sprint = false; }
    else addRing(f.x, f.y - 30, 4, 20, 10, '120,120,140', 2);
  }
}

function startWallrun(f, ws) {
  f.state = 'wallrun'; f.t = 0; f.wallS = ws; f.vx = 0; f.vy = Math.min(f.vy * 0.3, -5);
  f.jumps = 99; f.dashes = Math.max(f.dashes, 1); f.sprint = false;
  f.buf.jump = 0; // the W press that started the run shouldn't also kick you off the wall
  Sfx.step();
}
function wallrunState(f) {
  const s = f.wallS, dir = (f.inp.right ? 1 : 0) - (f.inp.left ? 1 : 0);
  f.wrBudget--;
  f.vx = s * 0.6;
  f.vy = lerp(f.vy, -7.5, 0.3);
  f.facing = s;
  if (f.t % 5 === 0) { // footprints cracking the wall
    const wx = f.x + s * (f.w / 2 + 2), wy = f.y - 14;
    carve(wx, wy, 5, 0.25, { debris: 0.5, out: 1, vx: -s * 2, frag: 0, cracks: false });
    addDust(wx, wy, -s * rand(0.5, 2), rand(0, 1), rand(4, 8), 22, '200,190,175');
    Sfx.step();
  }
  const upper = sideSolid(f, s, f.y - f.h, f.y - f.h * 0.5);
  const lower = sideSolid(f, s, f.y - f.h * 0.5, f.y - 4);
  if (!upper && lower) { // reached the ledge: vault over it
    toFree(f); f.vy = -10; f.vx = s * 4.5; f.sq = 0.2; f.jumpCut = false;
    addRing(f.x + s * 14, f.y - 10, 4, 28, 10, '255,255,255', 2); Sfx.whoosh(0.4);
    return;
  }
  if (f.buf.jump > 0 && f.t > 2) { f.buf.jump = 0; wallKick(f, s); return; }
  if (f.abuf > 0) { // spring off the wall fist-first at the cursor (or straight out from the wall)
    f.abuf = 0;
    let [ux, uy] = aimVec(f);
    if (ux * -s < 0.25) { ux = -s; uy = -0.3; }
    toFree(f); startRush(f, ux, uy, 16, 14, 0.35);
    return;
  }
  if (f.buf.dash > 0 && f.dashes > 0) { f.buf.dash = 0; toFree(f); startDash(f); return; }
  if (!upper && !lower) { toFree(f); return; }
  if (dir === s && (f.wrBudget <= 0 || !f.inp.up)) { startCling(f, s); return; } // ran out of run / let go of up: grab on
  if (dir !== s || f.wrBudget <= 0) { toFree(f); f.vy = Math.min(f.vy, -2); }
}
function startCling(f, s) {
  const hard = f.vy;
  f.state = 'wallcling'; f.t = 0; f.wallS = s; f.facing = -s; f.vx = 0; f.sprint = false;
  f.jumps = 99; f.dashes = Math.max(f.dashes, 1); f.loose = 0;
  f.pv.lean += 0.4; f.sq = 0.15;
  const wx = f.x + s * (f.w / 2 + 2), wy = f.y - 40;
  if (hard > 12) carve(wx, wy, 6, 0.4, { debris: 0.5, out: 2, vx: -s * 2, frag: 0, cracks: false }); // grabbing hard dents the wall
  for (let i = 0; i < 5 + Math.min(8, hard * 0.4); i++) addDust(wx, wy + rand(-20, 30), -s * rand(0.5, 2.5), rand(-1, 1), rand(5, 10), rand(18, 30), '200,190,175');
  Sfx.step(); if (hard > 10) Sfx.thud && Sfx.thud(0.3);
}
function wallclingState(f) {
  const s = f.wallS, dir = (f.inp.right ? 1 : 0) - (f.inp.left ? 1 : 0);
  f.facing = -s; f.vx = s * 0.4;
  const hang = f.clingHang > 0;
  // hang there a moment (grip slows you to a stop), then slowly slide; hold S to slide down fast
  const target = f.inp.down ? 10 : hang ? 0 : 2.2;
  f.vy = lerp(f.vy, target, f.inp.down ? 0.2 : 0.14);
  if (hang && !f.inp.down) f.clingHang--;
  if (Math.abs(f.vy) > 1.2 && f.t % 3 === 0) { // fingers and feet grinding down the wall
    const wx = f.x + s * (f.w / 2 + 2);
    addDust(wx, f.y - rand(10, 50), -s * rand(0.3, 1.5), -rand(0, 1), rand(4, 9), 20, '200,190,175');
    if (f.vy > 6) addSpark(wx, f.y - 45, -s * rand(1, 3), -rand(1, 3), 14, '255,220,160');
  }
  const upper = sideSolid(f, s, f.y - f.h, f.y - f.h * 0.5), lower = sideSolid(f, s, f.y - f.h * 0.5, f.y - 4);
  if (dir === s && f.inp.up && f.wrBudget > 0 && f.t > 2) { startWallrun(f, s); return; } // holding into the wall + up: run up it
  if (f.buf.jump > 0) { // kick off: away from the wall, or straight up it if you're holding into it / not steering
    f.buf.jump = 0;
    const away = dir === -s, boost = f.inp.boost ? 1.25 : 1;
    wallKick(f, s);
    if (away) { f.vx = -s * 13 * boost; f.vy = -JUMP * 0.85 * boost; }
    else { f.vx = -s * 5; f.vy = -JUMP * 1.05 * boost; f.kickSide = 0; } // climbing kick: up and slightly out
    f.jumpCut = false;
    f.clingCd = away ? 12 : 6;
    return;
  }
  if (f.abuf > 0) { // spring off the wall fist-first
    f.abuf = 0;
    let [ux, uy] = aimVec(f);
    if (ux * -s < 0.25) { ux = -s; uy = -0.3; }
    toFree(f); f.clingCd = 12; startRush(f, ux, uy, 16, 14, 0.35);
    return;
  }
  if (f.buf.dash > 0 && f.dashes > 0) { f.buf.dash = 0; toFree(f); f.clingCd = 12; startDash(f); return; }
  if (f.buf.blast > 0 || f.buf.spec1 > 0 || f.buf.spec2 > 0) { toFree(f); f.clingCd = 12; return; } // let free state fire it
  if (f.onGround || (!upper && !lower)) { toFree(f); return; }
  if (dir === -s || (dir === 0 && f.t > 8 && !f.inp.down)) { // let go (or steer away)
    toFree(f); f.clingCd = 14; f.vx = -s * 2.5; f.vy = Math.max(f.vy, 0.5);
  }
}

function attackState(f, o) {
  const a = f.atk, d = a.d;
  a.t++;
  const T = a.t;
  if (a.key && !f.inp[a.key]) a.held = false;
  if (d.light && a.held && T >= HOLD) { startCharge(f, a.key, a.dir || resolveDir(f, a.key), 0.12); return; }
  if (T === d.st) {
    if (d.lunge) {
      const l = val(d.lunge, a.c);
      if (f.onGround) f.vx = Math.sign(f.vx) === f.facing ? f.facing * Math.max(l, Math.abs(f.vx) * 0.8) : f.facing * l;
      else f.vx += f.facing * l * 0.4;
    }
    if (d.selfVy) f.vy = Math.min(f.vy, val(d.selfVy, a.c));
    if (a.name === 'upjab' && !f.onGround) f.vy = Math.min(f.vy, -9); // rising strike in the air
    if (d.onActive) d.onActive(f, o, a);
    if (!d.light && (a.name === 'smash' || a.name === 'uppercut' || a.name === 'pound')) elemHeavyFx(f, a.name, a.c);
    if (d.box) Sfx.whoosh(0.3 + a.c * 0.7);
    if (AIMABLE[a.name]) { // a quick speed-line along the arm as it extends
      const ang = a.aimAng || 0, sx = f.x + f.facing * 8, sy = f.y + (a.py != null ? a.py : d.box[1] + d.box[3] / 2);
      for (let k = 0; k < (d.light ? 2 : 5); k++) addStreak(sx + f.facing * Math.cos(ang) * (14 + k * 6), sy + Math.sin(ang) * (14 + k * 6) + rand(-3, 3), f.facing * Math.cos(ang), Math.sin(ang), d.light ? 22 : 34 + 20 * a.c);
    }
  }
  if (d.box && T >= d.st && T < d.st + d.ac) {
    const r = aimedRect(f, a, d.box);
    if (!a.terr) {
      a.terr = true;
      let fx = f.facing > 0 ? r[2] - 6 : r[0] + 6;
      let fy = a.name === 'upjab' || a.name === 'uppercut' ? r[1] + 8 : a.name === 'airdown' ? r[3] - 6 : (r[1] + r[3]) / 2;
      // debris is driven the way the fist is travelling, harder the more it was charged
      const force = 6 + 16 * a.c;
      let push = a.name === 'upjab' || a.name === 'uppercut' ? [f.facing * force * 0.15, -force]
        : a.name === 'airdown' ? [f.facing * 1, force * 0.8]
        : [f.facing * force, -force * 0.08];
      if (a.aimAng != null) { // aimed: the fist lands exactly along the aim line, and drives the debris that way
        const cs = Math.cos(a.aimAng), sn = Math.sin(a.aimAng), reach = d.box[0] + d.box[2] - 6;
        fx = f.x + f.facing * reach * cs; fy = f.y + a.py + reach * sn;
        push = [f.facing * cs * force, sn * force - force * 0.08];
      }
      const res = carve(fx, fy, val(d.tr, a.c), val(d.tp, a.c), { push, debris: 0.5, out: 2 + 3 * a.c, frag: 0.3 + 0.4 * a.c });
      smashDeco(r[0], r[1], r[2], r[3], f.facing * (4 + 6 * a.c), -2, a.c > 0.5);
      if (res.n > 6) { addShake(2 + Math.min(8, res.n * 0.05)); hitstop = Math.max(hitstop, 2); puff(fx, fy, 4); }
      if (a.c > 0.6) shatterGlass(fx, fy, 60 + 80 * a.c);
    }
    const so = !a.hit ? strikeBox(o) : null;
    if (so && overlap(r, so.r)) { meleeClash(f, o, { r, pw: d.light ? 0.2 : 0.35 + 0.65 * a.c }, so); return; } // fists meet
    if (!a.hit && overlap(r, hurtRect(o))) {
      if (canHit(o)) {
        a.hit = true;
        const h = { dmg: val(d.dmg, a.c), kbx: val(d.kbx, a.c) * f.facing, kby: val(d.kby, a.c), hs: Math.round(val(d.hs, a.c)), stun: Math.round(val(d.stun, a.c)), gb: d.gb && a.c >= 0.98 };
        if (a.aimAng != null) { // you fly the way the punch was going (a touch of lift so a level hit skims over the ground)
          const k = Math.hypot(h.kbx, h.kby), ang = a.aimAng - 0.12;
          h.kbx = f.facing * k * Math.cos(ang); h.kby = k * Math.sin(ang);
        }
        comboBoost(f, a, d, h, o);
        applyHit(f, o, h, o.x - f.facing * 8, clamp((r[1] + r[3]) / 2, o.y - o.h, o.y));
      } else nearMiss(o, f);
    }
  }
  if (f.onGround) f.vx *= a.mom > WALK ? 0.93 : 0.82; // running attacks keep sliding forward
  else if (T < d.st + d.ac + 4 && f.vy < 9) f.vy = Math.min(f.vy * 0.8, f.vy + 0.3); // attacking in the air hangs you there: air fights last
  if (f.abuf > 0) {
    const dir = resolveDir(f, f.adir);
    if (d.next && (dir === 'L' || dir === 'R') && T >= d.st + d.cancel) { f.abuf = 0; f.facing = dir === 'L' ? -1 : 1; startAttack(f, d.next, 0, f.adir); return; }
    if (a.hit && d.light && T >= d.st + d.ac) { // landed it: the next press flows on down the chain (mashing never restarts it)
      f.abuf = 0;
      if (d.next && (dir === 'L' || dir === 'R')) { f.facing = dir === 'L' ? -1 : 1; startAttack(f, d.next, 0, f.adir); }
      else startDirAttack(f, f.adir);
      return;
    }
  }
  if (a.hit && T >= d.st + d.ac && ((f.buf.jump > 0 && (f.onGround || f.jumps > 0)) || (f.buf.dash > 0 && f.dashes > 0))) { toFree(f); return; }
  if (T >= d.st + d.ac + val(d.rc, a.c)) toFree(f);
}

// Combos: consecutive light hits build in power; the end of the chain (jab3, or the 6th hit) is a finisher
// that sends them flying. A heavy landed at the end of a chain gets the built-up bonus too.
function comboBoost(f, a, d, h, o) {
  const prev = f.chainT > 0 ? f.chain : 0;
  if (d.light) {
    const n = prev + 1;
    const fin = n >= 3 && (a.name === 'jab3' || n >= 6);
    h.noScale = n >= 2;
    h.dmg *= 1 + 0.15 * (n - 1);
    if (fin) {
      const m = 1.5 + 0.2 * n;
      h.kbx *= m; h.kby = Math.min(h.kby * m, -8 - n); h.dmg *= 1.3; h.hs += 6 + n; h.gb = true;
      addText(`x${n} FINISHER!`, o.x, o.y - 95, f.skin.aura);
      f.chain = 0; f.chainT = 0;
    } else {
      h.kbx *= 0.35 / Math.max(1, (SET.knockback * KNOCKBACK_BASE)); // combo hits only nudge them (whatever the knockback setting), so the next hit still connects
      if (o.onGround || f.onGround) h.kby = Math.max(h.kby * 0.25 / Math.max(1, (SET.knockback * KNOCKBACK_BASE)), -2.5); // ...and don't pop them up over the next punch
      f.chain = n; f.chainT = 45;
      if (n >= 2) addText(`x${n}`, o.x + rand(-12, 12), o.y - 80, '255,230,170');
    }
  } else if (prev >= 2) {
    h.dmg *= 1 + 0.12 * prev; h.kbx *= 1 + 0.12 * prev; h.kby *= 1 + 0.1 * prev; h.hs += 4; h.noScale = true;
    addText(`x${prev + 1} COMBO!`, o.x, o.y - 95, f.skin.aura);
    f.chain = 0; f.chainT = 0;
  }
}
// the part of a fighter that is currently striking (attack hitbox, rush fist, dive), with its power
function strikeBox(f) {
  if (f.state === 'attack' && f.atk && f.atk.d.box && !f.atk.hit) {
    const a = f.atk, d = a.d;
    if (a.t >= d.st && a.t < d.st + d.ac) return { r: aimedRect(f, a, d.box), pw: d.light ? 0.2 : 0.35 + 0.65 * a.c };
  }
  if (f.state === 'rush' && f.rush && !f.rush.hit) {
    const R = f.rush, fx = f.x + R.ux * 24, fy = f.y - 32 + R.uy * 26;
    return { r: [fx - 22, fy - 22, fx + 22, fy + 22], pw: 0.3 + 0.7 * R.c };
  }
  if (f.state === 'dive' && !f.diveHit) return { r: [f.x - 20, f.y - 50, f.x + 20, f.y + 14], pw: 0.4 + 0.6 * f.charge };
  return null;
}
// Both strike at once and the fists meet: a burst of raw power blows them apart and wrecks everything around
function meleeClash(a, b, sa, sb) {
  // the destructive force is BOTH strikes combined, each boosted by how fast its fighter was moving
  const force = (f, st) => st.pw * (1 + Math.min(Math.hypot(f.vx, f.vy), 70) / 35);
  const tot = clamp(force(a, sa) + force(b, sb), 0.15, 6);
  const pw = clamp(tot / 2, 0.15, 1.6); // feel/effects scale (1 = two full-power strikes)
  const mx = ((sa.r[0] + sa.r[2]) / 2 + (sb.r[0] + sb.r[2]) / 2) / 2, my = ((sa.r[1] + sa.r[3]) / 2 + (sb.r[1] + sb.r[3]) / 2) / 2;
  for (const [f, o, s, so] of [[a, b, sa, sb], [b, a, sb, sa]]) {
    const dir = Math.sign(f.x - o.x) || -f.facing;
    const k = (5 + 9 * Math.min(tot, 4)) * (0.6 + 0.8 * clamp(so.pw - s.pw + 0.5, 0, 1)); // the weaker strike gets blown back further
    if (f.atk) f.atk.hit = true; if (f.rush) f.rush.hit = true; f.diveHit = true;
    f.state = 'hitstun'; f.stun = 10 + (8 * pw) | 0; f.t = 0; f.atk = null; f.blockstun = false; f.charge = 0;
    f.vx = dir * k; f.vy = Math.min(f.vy, -2 - 4 * pw); f.shakeT = 8; f.chain = 0; f.chainT = 0;
    f.pv.lean -= 0.45; f.pv.a1 += 0.6;
  }
  const R = 20 + 36 * tot;
  carve(mx, my, R, 1.2 + 2.2 * tot, { debris: 0.5, out: 4 + 4 * tot, frag: 0.55, settle: 0.7 });
  if (tot > 2.5) carve(mx, my, R * 1.5, 0.6 + 0.5 * tot, { debris: 0.4, out: 3 + 3 * tot, frag: 0.4, settle: 0.7 }); // the shockwave rips the outer ring too
  shatterGlass(mx, my, 120 + 200 * tot);
  if (a.onGround || b.onGround) crackBurst(mx, Math.max(a.y, b.y) + 4, 10, 1 + 1.2 * tot);
  addFlash(mx, my, 120 + 200 * pw, 14, '255,255,255'); addFlash(mx, my, 90 + 150 * pw, 14, a.skin.aura); addFlash(mx, my, 90 + 150 * pw, 14, b.skin.aura);
  addRing(mx, my, 8, 120 + 260 * pw, 22, '255,255,255', 4 + 4 * pw); addRing(mx, my, 6, 90 + 200 * pw, 18, a.skin.aura, 3); addRing(mx, my, 6, 90 + 200 * pw, 18, b.skin.aura, 3);
  for (let i = 0; i < 30 + 60 * pw; i++) { const an = rand(0, 6.28), s = rand(4, 12 + 14 * pw); addSpark(mx, my, Math.cos(an) * s, Math.sin(an) * s, rand(10, 22), i % 3 === 0 ? '255,255,255' : i % 2 ? a.skin.aura : b.skin.aura); }
  for (let i = 0; i < 20; i++) { const sd = i % 2 ? 1 : -1; addDust(mx, my + rand(-20, 30), sd * rand(4, 10 + 8 * pw), rand(-1, 1), rand(10, 24), rand(40, 80), '220,215,210'); }
  smokeBurst(mx, my, 4 + (8 * pw) | 0, R * 0.5, 0, -2, 26 + 20 * pw);
  impactT = pw > 0.5 ? 4 : 2; flashA = Math.max(flashA, 0.3 + 0.2 * pw);
  hitstop = Math.max(hitstop, hsAmount(8 + 12 * pw));
  addShake(6 + 14 * pw); camKick = Math.max(camKick, 0.05 + 0.06 * pw);
  if (game.roundState === 'fight') slowmo = Math.max(slowmo, Math.round(30 + 40 * pw));
  Sfx.clash(Math.min(1, pw)); if (tot > 2.5) Sfx.rumble(Math.min(1, tot / 5));
  addText(tot > 3 ? 'MEGA CLASH!' : 'CLASH!', mx, my - 55, '255,255,255');
}
function chargeState(f, o) {
  if (f.chargeKey === 'atkM') f.chargeDir = mouseDir(f); // mouse charges: W/S/cursor at release decide the move
  else if (f.chargeDir === 'L' || f.chargeDir === 'R') {
    if (f.inp.left && !f.inp.right) f.chargeDir = 'L'; else if (f.inp.right && !f.inp.left) f.chargeDir = 'R';
    f.facing = f.chargeDir === 'L' ? -1 : 1;
  }
  f.charge = Math.min(1, f.charge + 1 / 33);
  chargeMove(f, 0.75);
  chargeFx(f);
  if (!f.hum) f.hum = Sfx.hum();
  Sfx.humSet(f.hum, f.charge);
  if (chargeCancel(f)) return;
  if (f.charge >= 1) maxChargeFx(f);
  if (!f.inp[f.chargeKey]) releaseHeavy(f); // no auto-fire: hold at max as long as you like
}
// Cancel any charge: block drops into guard, dodge drops into a dodge. The gathered energy dissipates.
function chargeCancel(f) {
  const blk = pressed(f, 'block'), ddg = f.buf.dodge > 0;
  if (!blk && !ddg) return false;
  const c = f.state === 'dcharge' ? f.dcharge : f.charge;
  for (let i = 0; i < 10 + 12 * c; i++) {
    const a = rand(0, 6.28);
    addAura(f.x + Math.cos(a) * 22, f.y - 30 + Math.sin(a) * 26, Math.cos(a) * 3, Math.sin(a) * 3, 14, f.skin.aura, 3);
  }
  addRing(f.x, f.y - 30, 34, 6, 10, f.skin.aura, 2); // collapsing ring
  Sfx.whoosh(0.2);
  toFree(f);
  if (ddg && f.dodgeCD <= 0) { f.buf.dodge = 0; startDodge(f, other(f)); }
  else f.blocking = !!f.inp.block;
  return true;
}
// Holding at full power: pulsing ring + heartbeat throb, crackling sparks, a MAX popup when you first get there
function maxChargeFx(f) {
  if (!f.maxShown) { f.maxShown = true; addText('MAX', f.x, f.y - 92, f.skin.aura); }
  if (f.t % 16 === 0) { addRing(f.x, f.y - 30, 26, 68, 14, f.skin.aura, 3); Sfx.throb(); }
  if (f.t % 3 === 0) {
    const a = rand(0, 6.28), r = rand(26, 42);
    addSpark(f.x + Math.cos(a) * r, f.y - 30 + Math.sin(a) * r, -Math.cos(a) * 3, -Math.sin(a) * 3 - 1, 8, f.t % 6 ? '255,255,255' : f.skin.aura);
  }
}
const atMax = f => (f.state === 'charge' && f.charge >= 1) || (f.state === 'dcharge' && f.dcharge >= 1) || (f.state === 'bcharge' && f.bfull);
// move while charging: walk (or keep sprinting), jump, and steer in the air
function chargeMove(f, k, noJump) {
  const mv = (f.inp.right ? 1 : 0) - (f.inp.left ? 1 : 0);
  if (f.sprint && mv !== f.sprintDir) f.sprint = false;
  if (f.onGround) {
    const max = (f.sprint ? SPRINT : WALK * k) * f.ch.spd;
    f.vx += (mv * max - f.vx) * (mv ? 0.25 : 0.2);
    if (!noJump && f.buf.jump > 0) { f.buf.jump = 0; doJump(f); }
    if (Math.abs(f.vx) > 7 && f.t % 4 === 0) { addDust(f.x - Math.sign(f.vx) * 10, f.y - 3, -f.vx * 0.15, -rand(0, 1), rand(5, 10), 25, '200,190,175'); Sfx.step(); }
  } else {
    if (mv && (Math.abs(f.vx) < WALK || Math.sign(f.vx) !== mv)) f.vx += mv * 0.45;
    f.vx *= 0.995;
  }
}
function releaseHeavy(f) {
  const c = f.charge, dir = f.chargeDir;
  if (dir === 'U') startAttack(f, 'uppercut', c);
  else if (dir === 'D') { if (f.onGround) startAttack(f, 'pound', c); else startDive(f, c); }
  else {
    f.facing = dir === 'L' ? -1 : 1;
    if (c >= 0.45) { // rocket punch: fly fist-first at the cursor, through anything in the way
      let [ux, uy] = f.inp.aimX != null ? aimVec(f) : [f.facing, 0];
      if (f.chargeKey !== 'atkM' && f.inp.aimX == null) { ux = f.facing; uy = 0; }
      startRush(f, ux, uy, 13 + 13 * c, Math.round(9 + 12 * c), c);
    } else startAttack(f, 'smash', c);
  }
}
// ---- pursuit: launch someone into the air, press F to chase them down, catch them and throw them
// (toward the cursor; straight down by default) into the ground or a building. One chase per launch.
const isAI = f => game.mode !== 'play' || (f.idx === 1 && game.vsCPU);
function canPursue(f, o) {
  return o.state === 'launched' && !o.ko && !o.onGround && !o.pursued && o.t < 150 &&
    (f.state === 'free' || f.state === 'attack' || f.state === 'dash' || f.state === 'rushEnd');
}
function startPursue(f, o) {
  f.state = 'pursue'; f.t = 0; f.atk = null; f.sprint = false; f.flip = null;
  o.pursued = true; o.beingChased = true;
  addRing(f.x, f.y - 30, 10, 90, 14, f.skin.aura, 4); addRing(f.x, f.y - 30, 6, 60, 10, '255,255,255', 3);
  puff(f.x, f.y, 6);
  if (f.onGround) dashKickoff(f, Math.sign(o.x - f.x) * 0.3, -1, 0.5); // blast off the ground after them
  if (game.roundState === 'fight') slowmo = Math.max(slowmo, 18);
  Sfx.whoosh(1); Sfx.blast();
}
function pursueState(f, o) {
  if (o.state !== 'launched' || o.ko || o.onGround || f.t > 48) { o.beingChased = false; toFree(f); return; } // lost them
  const tx = o.x + o.vx * 2, ty = o.y - 30 + o.vy * 2;
  const dx = tx - f.x, dy = ty - (f.y - 30), d = Math.hypot(dx, dy) || 1;
  const sp = Math.min(44, 18 + f.t * 3);
  f.vx = dx / d * sp; f.vy = dy / d * sp;
  if (Math.abs(dx) > 2) f.facing = Math.sign(dx);
  o.vx *= 0.88; o.vy *= 0.88; // they hang in the air for a moment
  // smash through anything in the way
  const nx = f.x + f.vx, ny = f.y + f.vy;
  if (rectSolid(nx - f.w / 2, ny - f.h, nx + f.w / 2, Math.min(ny, f.y))) {
    const res = carve(f.x + f.vx * 0.8, f.y - 30 + f.vy * 0.8, 30, 5, { push: [f.vx, f.vy], debris: 0.4, out: 3, frag: 0.5 });
    carveRect(Math.min(nx, f.x) - f.w / 2 - 2, Math.min(ny, f.y) - f.h - 2, Math.max(nx, f.x) + f.w / 2 + 2, Math.min(ny, f.y), 5, 0.3, f.vx * 0.8, f.vy * 0.8);
    if (res.n > 8) { addShake(4); smokeBurst(f.x, f.y - 30, 3, 14, f.vx, f.vy, 18); f.smokeT = 20; }
  }
  smashDeco(f.x - 20, f.y - f.h, f.x + 20, f.y, f.vx, f.vy, true);
  if (d < 46) catchThrow(f, o);
}
function catchThrow(f, o) {
  roundStats.slams++;
  // throw direction: toward the cursor for a mouse player, otherwise (and by default) straight down
  let ux = 0, uy = 1;
  // caught from the side (or they're flying sideways): send them on along their way, flat or down, never up
  const ax = o.x - f.x, ay = (o.y - 30) - (f.y - 30);
  const side = Math.abs(ax) > Math.abs(ay) * 1.1 || Math.abs(o.vx) > Math.abs(o.vy) * 1.3 + 1;
  const along = Math.abs(o.vx) > 1.5 ? Math.sign(o.vx) : Math.sign(ax) || Math.sign(f.vx) || f.facing;
  if (side) { ux = along * 0.96; uy = 0.28; }
  if (!isAI(f) && f.inp.aimX != null) {
    const dx = f.inp.aimX - o.x, dy = f.inp.aimY - (o.y - 30), l = Math.hypot(dx, dy);
    if (l > 40) { ux = dx / l; uy = dy / l; }
  } else if (isAI(f)) { ux = rand(-0.3, 0.3); const l = Math.hypot(ux, 1); ux /= l; uy = 1 / l; }
  const minDown = side ? 0.05 : 0.55; // from above: at most ~57 degrees off straight down; from the side: anything from flat to down
  if (uy < minDown) { uy = minDown; ux = (Math.sign(ux) || along) * Math.sqrt(1 - uy * uy); }
  { const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l; }
  o.beingChased = false;
  hitstop = Math.max(hitstop, hsAmount(12)); // the grab
  camFocus = { who: o, t: 0, rel: -1 }; // the camera rides along with the body down to the impact
  addFlash(o.x, o.y - 30, 160, 12, '255,255,255');
  addRing(o.x, o.y - 30, 10, 150, 18, f.skin.aura, 5);
  addText('SLAM!', o.x, o.y - 100, f.skin.aura);
  applyHit(f, o, { dmg: 70, kbx: ux * 38, kby: uy * 38, hs: 12, stun: 30, gb: true, proj: true }, o.x, o.y - 30);
  // you get thrown back off them with a flip
  toFree(f);
  f.vx = -ux * 7; f.vy = -uy * 7 - 3; f.inv = Math.max(f.inv, 12); f.jumps = 99; f.dashes = Math.max(f.dashes, 1);
  startFlip(f, -(Math.sign(ux) || f.facing), 1, 22);
  Sfx.parry();
}
// buried: rock or rubble right over your head and pinning you in from the side
function isBuried(f) {
  let above = 0, na = 0, side = 0, ns = 0;
  for (let x = f.x - f.w / 2 - 4; x <= f.x + f.w / 2 + 4; x += CELL) { na++; if (solidPt(x, f.y - f.h - 6)) above++; }
  if (above < na * 0.6) return false;
  for (let y = f.y - f.h + 6; y < f.y - 4; y += CELL * 2) for (const sx of [-1, 1]) { ns++; if (solidPt(f.x + sx * (f.w / 2 + 6), y)) side++; }
  return side >= ns * 0.35;
}
function burstOut(f) {
  carve(f.x, f.y - 34, 54, 5, { push: [0, -14], debris: 0.6, out: 8, frag: 0.5, settle: 0.6, cracks: false });
  carveRect(f.x - f.w / 2 - 8, f.y - f.h - 48, f.x + f.w / 2 + 8, f.y - 2, 5, 0.4, 0, -10);
  toFree(f);
  f.vy = -15; f.vx *= 0.3; f.onGround = false; f.inv = Math.max(f.inv, 24); f.crushArmor = Math.max(f.crushArmor || 0, 90);
  addRing(f.x, f.y - 34, 10, 140, 16, f.skin.aura, 5); addRing(f.x, f.y - 34, 6, 90, 12, '255,255,255', 3);
  smokeBurst(f.x, f.y - 40, 6, 40, 0, -4, 30);
  addText('BURST OUT!', f.x, f.y - 110, f.skin.aura); shakeAt(8, f.x, f.y); Sfx.boom(0.55); Sfx.rock(0.8);
}
// buried at the bottom of the map: blast straight up through the rock to the surface
function erupt(f) {
  startRush(f, 0, -1, 28, 36, 0.45);
  f.rush.erupt = true;
  addText('ERUPT!', f.x, f.y - 90, f.skin.aura);
  addRing(f.x, f.y - 30, 10, 110, 16, f.skin.aura, 5);
  Sfx.boom(0.6); Sfx.rumble(0.5);
}
// ---- rush attacks: you become the projectile (rocket punch, dash/sprint tackle, wall-run strike)
function startRush(f, ux, uy, sp, frames, c, key) {
  let l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
  if (f.onGround && uy > 0.15) { uy = 0.15; l = Math.hypot(ux, uy) || 1; if (Math.abs(ux) < 0.1) ux = f.facing; ux /= l; uy /= l; }
  f.state = 'rush'; f.t = 0; f.sprint = false; f.atk = null;
  f.rush = { ux, uy, sp, frames, c, hit: false, key: key || null, held: !!key };
  if (Math.abs(ux) > 0.1) f.facing = ux > 0 ? 1 : -1;
  f.vx = ux * sp; f.vy = uy * sp;
  addRing(f.x, f.y - 30, 10, 50 + 50 * c, 12, '255,255,255', 3 + 3 * c);
  puff(f.x, f.y, 5);
  Sfx.whoosh(0.6 + 0.4 * c); if (c > 0.4) Sfx.blast();
}
function rushState(f, o) {
  const R = f.rush;
  f.vx = R.ux * R.sp; f.vy = R.uy * R.sp;
  const fx = f.x + R.ux * 24, fy = f.y - 32 + R.uy * 26;
  // smash through whatever is ahead (walls, floors, furniture)
  const pw = 2.4 + 1.6 * R.c;
  if (rectSolid(fx - 16, fy - 18, fx + 16, fy + 18) || rectSolid(f.x + f.vx - f.w / 2, f.y + f.vy - f.h, f.x + f.vx + f.w / 2, f.y + Math.min(0, f.vy))) {
    const cy0 = fy + R.uy * 8, rr = R.uy > 0.5 ? 18 + 16 * R.c : Math.min(18 + 16 * R.c, Math.max(16, f.y - 3 - cy0)); // don't plough the floor you're skimming
    const res = carve(fx + R.ux * 8, cy0, rr, pw, { push: [f.vx, f.vy], debris: 0.4, out: 3, frag: 0.5 });
    carveRect(f.x + f.vx - f.w / 2, f.y + f.vy - f.h, f.x + f.vx + f.w / 2, f.y + Math.min(0, f.vy), pw, 0.3, f.vx * 0.8, f.vy * 0.8);
    if (res.n > 8) {
      addShake(3 + Math.min(8, res.n * 0.03)); if (!R.erupt) R.sp *= 1 - Math.min(0.07, res.n * 0.0006) * (1 - 0.6 * R.c); // an eruption powers all the way through; a full charge barely slows
      smokeBurst(fx, fy, 3, 14, f.vx, f.vy, 18); f.smokeT = 20;
      if (res.n > 40) { hitstop = Math.max(hitstop, 2); shatterGlass(fx, fy, 90); }
    }
  }
  smashDeco(fx - 22, fy - 22, fx + 22, fy + 22, f.vx, f.vy, true);
  if (f.t % 2 === 0) addAura(fx, fy, -f.vx * 0.1, -f.vy * 0.1, 10, f.skin.aura, 6 + 6 * R.c);
  if (R.fire) for (let k = 0; k < 3; k++) addAura(f.x + rand(-12, 12), f.y - 30 + rand(-20, 20), -f.vx * 0.15 + rand(-1, 1), -f.vy * 0.15 - rand(0, 2), rand(14, 24), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(5, 10));
  if (R.bolt && f.t % 2 === 0) lightning(f.x - R.ux * 50, f.y - 30 - R.uy * 50, f.x, f.y - 30, f.skin.aura);
  if (R.key && !f.inp[R.key]) R.held = false;
  if (R.held && R.c < 0.4 && f.t >= HOLD && !R.hit) { // kept holding the attack: keep your speed and charge up on the move
    f.sprint = f.onGround; f.sprintDir = f.facing;
    startCharge(f, R.key, resolveDir(f, R.key), 0.15);
    return;
  }
  const so = !R.hit ? strikeBox(o) : null;
  if (so && overlap([fx - 22, fy - 22, fx + 22, fy + 22], so.r)) { meleeClash(f, o, { r: [fx - 22, fy - 22, fx + 22, fy + 22], pw: 0.3 + 0.7 * R.c }, so); return; }
  const touching = !R.hit && (overlap([fx - 22, fy - 22, fx + 22, fy + 22], hurtRect(o)) || overlap(hurtRect(f), hurtRect(o)));
  if (touching && !canHit(o)) nearMiss(o, f);
  if (touching && canHit(o)) {
    R.hit = true;
    const k = 13 + 20 * R.c;
    if (R.upper) { applyHit(f, o, { dmg: 45 + 170 * R.c, kbx: R.ux * 4, kby: -k * 1.0, hs: Math.round(7 + 12 * R.c), stun: 30, gb: true, proj: true }, fx, fy); f.vx *= 0.25; f.vy = -10; startAttack(f, 'rushEnd'); return; }
    applyHit(f, o, { dmg: 45 + 170 * R.c, kbx: R.ux * k, kby: R.uy * k - 3, hs: Math.round(7 + 12 * R.c), stun: 26, gb: R.c >= 0.98, proj: !!R.noMom }, fx, fy);
    if (R.phoenix) phoenixBoom(f, fx, fy);
    f.vx *= 0.25; f.vy *= 0.25; startAttack(f, 'rushEnd');
    return;
  }
  if (f.t >= R.frames) { if (R.phoenix) phoenixBoom(f, fx, fy); f.vx *= 0.45; f.vy *= 0.35; startAttack(f, 'rushEnd'); }
}
function bchargeState(f, o) {
  if (f.inp.aimX != null) faceAim(f, o);
  else if (f.inp.left) f.facing = -1; else if (f.inp.right) f.facing = 1;
  const maxC = clamp((f.energy - 20) / 40, 0, 1);
  f.charge = Math.min(maxC, f.charge + 1 / 45);
  chargeMove(f, 0.6);
  if (!f.hum) f.hum = Sfx.hum();
  Sfx.humSet(f.hum, f.charge);
  // energy streams into the ball forming between your hands
  const [bx, by] = blastOrigin(f);
  for (let k = 0; k < 1 + (f.charge * 3 | 0); k++) {
    const a = rand(0, 6.28), r = 40 + 50 * f.charge;
    addAura(bx + Math.cos(a) * r, by + Math.sin(a) * r, -Math.cos(a) * (3 + 3 * f.charge), -Math.sin(a) * (3 + 3 * f.charge), 12, f.skin.aura, 2 + 3 * f.charge);
  }
  if (f.charge > 0.5 && f.onGround && f.t % 3 === 0) { const c0 = f.charge; chargeFx(f); f.charge = c0; } // rocks lift off the ground
  // the power building up is too much for the surroundings: the ground gives under your feet,
  // and the swelling ball cracks, chips and shatters whatever is close to it
  if (f.charge > 0.3) {
    const c = f.charge;
    if (f.onGround && f.t % 6 === 0) { carve(f.x, f.y + 3, 5 + 8 * c, 0.6 + 0.7 * c, { debris: 0.6, out: 1.5, frag: 0, cracks: false, push: [0, -3] }); crackBurst(f.x, f.y + 4, 6, 1 + c); }
    if (f.t % 8 === 0) { carve(bx, by, 14 + 34 * c, 0.35 + 0.9 * c, { debris: 0.5, out: 3 + 4 * c, frag: 0.3, cracks: false, scorch: false }); shatterGlass(bx, by, 40 + 90 * c); }
    if (f.t % 10 === 0) shakeAt(1 + 4 * c, bx, by);
  }
  if (chargeCancel(f)) return;
  // "full" = as much as your energy allows
  f.bfull = maxC > 0.05 && f.charge >= maxC - 1e-6;
  if (f.bfull) {
    if (!f.fullFlash) { f.fullFlash = true; addRing(f.x, f.y - 30, 10, 90, 16, f.skin.aura, 4); addFlash(f.x, f.y - 30, 90, 10, f.skin.aura); Sfx.charged(); }
    maxChargeFx(f);
  }
  if (!f.inp.blast) fireBlast(f); // no auto-fire
}
// where the energy ball sits while charging: between the hands
function blastOrigin(f) {
  const J = f.joints;
  return [(J.hF[0] + J.hB[0]) / 2 + f.facing * 6, (J.hF[1] + J.hB[1]) / 2];
}
const blastRadius = c => 8 + 34 * c;
function blastDirOf(f) {
  if (f.inp.aimX != null) { // straight at the cursor
    const dx = f.inp.aimX - f.x, dy = f.inp.aimY - (f.y - 34), l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  }
  let ang = 0;
  if (f.inp.up) ang = -0.6; else if (f.inp.down) ang = 0.6;
  return [Math.cos(ang) * f.facing, Math.sin(ang)];
}
// Release the blast. Below ~60% charge: your element's projectile. Above: your element's big special
// (beam / flamethrower / water torrent for most, an earth rupture for earth, a blade storm for wind).
function fireBlast(f) {
  const c = f.charge, el = f.elem;
  f.energy = Math.max(0, f.energy - (20 + 40 * c));
  const [ux, uy] = blastDirOf(f);
  if (Math.abs(ux) > 0.05) f.facing = ux > 0 ? 1 : -1;
  if (el === 'wind') { windGust(f, ux, uy, c); startAttack(f, 'blastRec'); return; }
  if (c >= 0.6 && el === 'earth') { startRupture(f, ux, c); return; }
  if (c >= 0.6 && el === 'fire') { // FIRE BARRAGE: a storm of fireballs, steerable while it fires
    hazards.push({ type: 'barrage', owner: f, t: 0, dur: 999, n: 5 + Math.round(3 * (c - 0.6) / 0.4), c });
    addText('FIRE BARRAGE', f.x, f.y - 100, f.skin.aura);
    startAttack(f, 'blastRec'); return;
  }
  const R = blastRadius(c), off = 22 + R * 0.6;
  let sp = 13 - 3 * c;
  const p = { x: f.x + ux * off, y: f.y - 34 + uy * off, vx: ux * sp, vy: uy * sp, r: R, c, owner: f, life: 200, col: f.skin.aura, drill: 0, elem: el, kind: 'ball' };
  if (el === 'earth') { p.kind = 'boulder'; p.vx = ux * 15; p.vy = uy * 15 - 4; p.r = R * 0.9; p.col = '170,140,100'; } // lobbed rock
  if (el === 'wind') { p.kind = 'cyclone'; p.vx *= 0.55; p.vy *= 0.55; p.life = 240; p.r = R * 1.25; }
  if (c >= 0.6 && el === 'water') { // TSUNAMI ORB: a huge ball of water that bursts into a flood
    p.tsunami = true; p.r = R * 1.5; p.vx = ux * 11; p.vy = uy * 11; p.rMul = 1.15; p.life = 160;
    addText('TSUNAMI ORB', f.x, f.y - 100, f.skin.aura);
  }
  if (c >= 0.6 && !el) { // NOVA SHOT: a dense sun that bores through anything in its way, then goes off
    p.nova = true; p.r = R * 1.35; p.vx = ux * 9; p.vy = uy * 9; p.rMul = 1.4; p.dm = 1.1; p.life = 260;
    addText('NOVA SHOT', f.x, f.y - 100, f.skin.aura);
  }
  projs.push(p);
  f.vx -= ux * (2 + 12 * c); f.vy -= uy * (1 + 6 * c); // recoil
  addFlash(p.x, p.y, 70 + 240 * c, 12, f.skin.aura);
  addRing(p.x, p.y, R, R * 3 + 30, 12, '255,255,255', 2 + 4 * c);
  addRing(p.x, p.y, R * 0.5, R * 5 + 80 * c, 18, f.skin.aura, 3 + 5 * c);
  addRing(f.x, f.y - 4, 10, 60 + 160 * c, 16, '255,255,255', 2 + 3 * c); // recoil shockwave at your feet
  for (let i = 0; i < 10 + 30 * c; i++) { const a = Math.atan2(uy, ux) + rand(-0.5, 0.5), v = rand(6, 16 + 14 * c); addAura(p.x, p.y, Math.cos(a) * v, Math.sin(a) * v, rand(10, 20), i % 3 ? f.skin.aura : '255,255,255', 3 + 4 * c); }
  addShake(4 + 14 * c); camKick = Math.max(camKick, 0.03 + 0.09 * c);
  if (c > 0.55) { flashA = Math.max(flashA, 0.12 + 0.2 * c); hitstop = Math.max(hitstop, Math.round(3 * (SET.hitstop * HITSTOP_BASE) + 3 * c)); Sfx.boom(0.25 + 0.4 * c); }
  if (c > 0.5 && f.onGround) dashKickoff(f, ux, uy, c * 0.6); // the ground behind you gets blown out by the recoil
  Sfx.blast(c);
  startAttack(f, 'blastRec');
}

// ---- BEAM: a sustained, steerable beam (fire = flamethrower, water = pressure torrent) that carves a trench
const BEAM_STYLE = {
  null: { r: 1, len: 1100, dmg: 1, kb: 1, pow: 1 },
  fire: { r: 1.2, len: 650, dmg: 1, kb: 0.8, pow: 0.8, burn: true, core: '255,240,180', glow: '255,110,30' },
  water: { r: 1.1, len: 900, dmg: 0.7, kb: 1.8, pow: 0.55, core: '230,248,255', glow: '60,150,255' }
};
function startBeam(f, ux, uy, c) {
  const S = BEAM_STYLE[f.elem] || BEAM_STYLE.null;
  f.state = 'beam'; f.t = 0; f.atk = null; f.sprint = false;
  f.beam = { ux, uy, len: 0, c, r: (10 + 14 * c) * S.r, dur: Math.round(28 + 30 * c), maxLen: S.len, hitT: 0, S };
  const [ox, oy] = beamOrigin(f);
  addFlash(ox, oy, 120 + 120 * c, 14, f.skin.aura); addRing(ox, oy, 10, 120 + 120 * c, 16, '255,255,255', 4);
  addShake(6 + 8 * c); camKick = Math.max(camKick, 0.06);
  Sfx.blast(c); Sfx.boom(0.5 + 0.4 * c);
}
function beamOrigin(f) { return [f.x + f.beam.ux * 28, f.y - 34 + f.beam.uy * 28]; }
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1, t = clamp(((px - ax) * vx + (py - ay) * vy) / l2, 0, 1);
  return [Math.hypot(px - (ax + vx * t), py - (ay + vy * t)), ax + vx * t, ay + vy * t];
}
function beamState(f, o) {
  const B = f.beam;
  if (f.inp.aimX != null) { // steer it toward the cursor, slowly: sweep it through buildings
    const dx = f.inp.aimX - f.x, dy = f.inp.aimY - (f.y - 34), l = Math.hypot(dx, dy) || 1;
    const turn = clamp(B.ux * dy / l - B.uy * dx / l, -0.03, 0.03), a = Math.atan2(B.uy, B.ux) + turn;
    B.ux = Math.cos(a); B.uy = Math.sin(a);
  }
  if (Math.abs(B.ux) > 0.1) f.facing = Math.sign(B.ux);
  f.vx = lerp(f.vx, -B.ux * (1.5 + 2 * B.c), 0.2); // pushed back by the recoil
  if (!f.onGround) f.vy = lerp(f.vy, -B.uy * (1 + B.c), 0.2);
  if (f.onGround && Math.abs(f.vx) > 1.5 && f.t % 3 === 0) carve(f.x - Math.sign(f.vx) * 6, f.y + 2, 5, 0.9, { debris: 0.6, out: 2, frag: 0, cracks: false, push: [f.vx, -2] });
  const [ox, oy] = beamOrigin(f);
  // walk the beam: carve anything in the way (so sweeping it cuts a trench), push the front forward
  let pos = 0, budget = 35;
  const target = Math.min(B.maxLen, B.len + 35);
  while (pos < target) {
    const px = ox + B.ux * pos, py = oy + B.uy * pos;
    if (py > WORLD_H || py < -600) break;
    if (solidPt(px, py)) {
      const res = carve(px + B.ux * B.r * 0.5, py + B.uy * B.r * 0.5, B.r * 0.8, (1.6 + 1.4 * B.c) * B.S.pow, { push: [B.ux * 14, B.uy * 14], debris: 0.25, out: 4, frag: 0.4, scorch: f.elem !== 'water', steam: f.elem === 'fire' });
      if (solidPt(px, py)) break; // something it can't break (bedrock): the beam stops here
      if (pos > B.len) budget -= 14 + res.hard * 0.02;
    } else if (pos > B.len) budget -= 8;
    if (budget <= 0) break;
    pos += 8;
  }
  B.len = pos;
  const ex = ox + B.ux * B.len, ey = oy + B.uy * B.len;
  // the opponent caught in it
  const [d, hx, hy] = segDist(o.x, o.y - 30, ox, oy, ex, ey);
  if (d < B.r + 14) {
    if (canHit(o) && --B.hitT <= 0) {
      B.hitT = 8;
      applyHit(f, o, { dmg: (6 + 8 * B.c) * B.S.dmg, kbx: B.ux * (9 + 7 * B.c) * B.S.kb, kby: B.uy * (9 + 7 * B.c) * B.S.kb - 2, hs: 2, stun: 14, proj: true }, hx, hy);
      if (B.S.burn) o.burn = Math.max(o.burn || 0, 150);
    } else if (o.state === 'dodge') nearMiss(o, f);
  }
  // spectacle
  for (let k = 0; k < 3; k++) { const t = Math.random(); addAura(ox + (ex - ox) * t + rand(-B.r, B.r) * 0.5, oy + (ey - oy) * t + rand(-B.r, B.r) * 0.5, -B.uy * rand(-2, 2), B.ux * rand(-2, 2), 14, f.skin.aura, B.r * 0.4); }
  for (let k = 0; k < 4; k++) addSpark(ex, ey, -B.ux * rand(2, 9) + rand(-6, 6), -B.uy * rand(2, 9) + rand(-6, 6), rand(8, 16), k % 2 ? f.skin.aura : '255,255,255');
  if (f.elem === 'water' && f.t % 2 === 0) for (let k = 0; k < 4; k++) spawnDrop(ex - B.ux * 6, ey - B.uy * 6, -B.ux * rand(2, 6) + rand(-3, 3), -B.uy * rand(2, 6) - rand(1, 4)); // the torrent floods the area
  if (f.t % 4 === 0) { if (f.elem === 'water') addDust(ex, ey, rand(-3, 3), rand(-3, 0), rand(14, 24), 40, '200,225,245'); else smokeBurst(ex, ey, 1, 10, -B.ux * 4, -B.uy * 4, 16 + 10 * B.c); }
  addShake(1.5 + 3 * B.c);
  if (f.t % 10 === 0) Sfx.crumble(0.4 + 0.4 * B.c);
  if (f.t >= B.dur) { // it ends in a blast where it was hitting
    carve(ex, ey, 24 + 30 * B.c, (2 + 1.2 * B.c) * B.S.pow, { debris: 0.35, out: 6, frag: 0.5, settle: 0.7 });
    impactFx(ex, ey, 0.4 + 0.5 * B.c, 30 + 50 * B.c);
    f.beam = null; startAttack(f, 'blastRec');
  }
}
function drawBeam(f) {
  const B = f.beam;
  if (!B) return;
  const [ox, oy] = beamOrigin(f), ex = ox + B.ux * B.len, ey = oy + B.uy * B.len;
  const w = B.r * (0.9 + Math.sin(frame * 0.8) * 0.1), glow = (B.S.glow || f.skin.aura), core = (B.S.core || '255,255,255');
  ctx.lineCap = 'round';
  for (const [k, col, a] of [[2.9, glow, 0.22], [1.9, glow, 0.5], [1.15, f.skin.aura, 0.8], [0.55, core, 0.95]]) {
    ctx.strokeStyle = `rgba(${col},${a})`; ctx.lineWidth = w * k;
    ctx.beginPath(); ctx.moveTo(ox, oy);
    if (f.elem === 'fire') { // a roaring, wavering jet
      const n = 10;
      for (let i = 1; i <= n; i++) { const t = i / n, j = Math.sin(frame * 0.9 + i * 1.7) * w * 0.35 * t; ctx.lineTo(ox + (ex - ox) * t - B.uy * j, oy + (ey - oy) * t + B.ux * j); }
    } else ctx.lineTo(ex, ey);
    ctx.stroke();
  }
  drawEnergyBall(ex, ey, w * 1.3, B.c, f.skin.aura, true);
  drawEnergyBall(ox, oy, w * 0.9, B.c, f.skin.aura, false);
}
// beams that cross detonate
function beamClash() {
  const [a, b] = fighters;
  if (a.state !== 'beam' || b.state !== 'beam' || !a.beam || !b.beam) return;
  const [ax, ay] = beamOrigin(a), [bx, by] = beamOrigin(b);
  const aex = ax + a.beam.ux * a.beam.len, aey = ay + a.beam.uy * a.beam.len, bex = bx + b.beam.ux * b.beam.len, bey = by + b.beam.uy * b.beam.len;
  const den = (aex - ax) * (bey - by) - (aey - ay) * (bex - bx);
  if (Math.abs(den) < 1e-6) return;
  const t = ((bx - ax) * (bey - by) - (by - ay) * (bex - bx)) / den, u = ((bx - ax) * (aey - ay) - (by - ay) * (aex - ax)) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return;
  const mx = ax + (aex - ax) * t, my = ay + (aey - ay) * t;
  clashBlasts({ x: mx, y: my, c: a.beam.c, r: a.beam.r, col: a.skin.aura, owner: a }, { x: mx, y: my, c: b.beam.c, r: b.beam.r, col: b.skin.aura, owner: b });
  for (const f of [a, b]) { f.beam = null; startAttack(f, 'blastRec'); f.vx = -Math.sign(mx - f.x) * 12; f.vy = -6; }
}

// ---- EARTH RUPTURE: a wave of stone spikes tears out of the ground toward them and launches them sky-high
const ruptures = [];
function startRupture(f, ux, c) {
  const dir = Math.sign(ux) || f.facing;
  ruptures.push({ owner: f, dir, x: f.x + dir * 44, n: 0, max: 10 + Math.round(10 * c), c, t: 0, hit: false });
  startAttack(f, 'diveLand'); // fist into the ground
  carve(f.x + dir * 16, f.y + 4, 22, 1.6, { debris: 0.5, out: 4, frag: 0.4, settle: 0.8 });
  addShake(6 + 6 * c); Sfx.boom(0.6); Sfx.rumble(0.5 + 0.4 * c);
}
function updateRuptures() {
  for (let i = ruptures.length - 1; i >= 0; i--) {
    const R = ruptures[i];
    if (++R.t % 4 !== 0) continue;
    R.n++; R.x += R.dir * 34;
    if (R.n > R.max) { ruptures.splice(i, 1); continue; }
    // find the ground surface under this point
    let gy = -1;
    for (let y = R.owner.y - 160; y < R.owner.y + 260; y += CELL) if (solidPt(R.x, y)) { gy = y; break; }
    if (gy < 0) continue;
    const gx = Math.floor(R.x / CELL), top = Math.floor(gy / CELL), h = Math.round(10 + 14 * R.c + rand(-3, 4)), hw = 4;
    for (let y = 0; y < h; y++) {
      const w = Math.max(0, Math.round(hw * (y + 1) / h));
      for (let x = -w; x <= w; x++) { const cx = gx + x, cy = top - h + y; if (cy > 0 && !grid[cy * GW + WX(cx)]) setCell(cx, cy, STONE, (rand(-12, 12) | 0) - 6); }
    }
    structDirty = true;
    for (let k = 0; k < 10; k++) spawnDebris(R.x + rand(-16, 16), gy - rand(0, 10), STONE, rand(-10, 10) | 0, rand(-4, 4), -rand(3, 9));
    for (let k = 0; k < 4; k++) addDust(R.x + rand(-20, 20), gy - 4, rand(-3, 3), -rand(0.5, 2), rand(10, 20), 40, '160,140,110');
    crackBurst(R.x, gy + 4, 8, 1.6);
    addShake(3 + 3 * R.c); Sfx.rock(0.5 + 0.4 * R.c);
    const o = other(R.owner), sx = R.x, sTop = gy - h * CELL;
    if (!R.hit && canHit(o) && Math.abs(o.x - sx) < 34 && o.y > sTop - 20 && o.y < gy + 30) { // impaled on the spike: launched sky-high
      R.hit = true;
      o.y = Math.min(o.y, sTop);
      applyHit(R.owner, o, { dmg: 30 + 55 * R.c, kbx: R.dir * 4, kby: -(24 + 16 * R.c), hs: 8, stun: 30, gb: true, proj: true }, o.x, o.y - 20);
    }
  }
}

// ---- WIND BLADE STORM: a fan of slicing wind blades that cut thin lines through anything
function bladeStorm(f, ux, uy, c) {
  const n = 5 + Math.round(4 * c), a0 = Math.atan2(uy, ux);
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / (n - 1) - 0.5) * 0.55;
    projs.push({ x: f.x + Math.cos(a) * 30, y: f.y - 34 + Math.sin(a) * 30, vx: Math.cos(a) * 24, vy: Math.sin(a) * 24, r: 8, c: 0.3 + 0.5 * c, owner: f, life: 55, col: f.skin.aura, drill: 0, elem: 'wind', kind: 'blade' });
  }
  addRing(f.x, f.y - 34, 10, 100, 12, '230,255,245', 4);
  Sfx.whoosh(1); Sfx.blast(c * 0.6);
  startAttack(f, 'blastRec');
}

// ---- BURN: fire damage over time
function updateBurn(f) {
  if (!(f.burn > 0)) return;
  f.burn--;
  if (f.t % 2 === 0) addAura(f.x + rand(-10, 10), f.y - rand(0, 60), rand(-0.5, 0.5), -rand(1, 3), rand(14, 22), Math.random() < 0.5 ? '255,150,40' : '255,80,20', rand(3, 6));
  if (f.burn % 10 === 0 && !f.ko) {
    f.hp -= 1.5 * SET.damage; f.flashT = 2;
    if (f.hp <= 0) { f.hp = 0; doKO(other(f), f); if (f.state !== 'launched') { f.state = 'launched'; f.t = 0; f.vy = -6; if (!f.rag) ragInit(f, 0, -6); } }
  }
}
// Dash key: tap = instant dash; hold = coil up (ground cracks under you), release = a burst up to ~2x as strong
function dchargeState(f) {
  const held = f.inp.dash;
  if (!held && f.t <= 6) { toFree(f); startDash(f, 0); return; }
  if (f.t > 6) f.dcharge = Math.min(1, f.dcharge + 1 / 26);
  const c = f.dcharge;
  f.buf.jump = 0;
  if (c > 0 && chargeCancel(f)) return;
  if (c >= 1) maxChargeFx(f);
  chargeMove(f, 0.6, true); // walk while coiling (W aims the dash, it doesn't jump)
  // attack while the dash is charged: unleash a charged dash strike in the held direction (or at the cursor)
  if (f.abuf > 0 && c > 0) {
    f.abuf = 0;
    const [ux, uy] = dashDir(f);
    toFree(f); f.dashes--;
    dashKickoff(f, ux, uy, c);
    startRush(f, ux, uy, 15 + 13 * c, Math.round(12 + 8 * c), 0.35 + 0.6 * c);
    addRing(f.x, f.y - 30, 8, 80 + 80 * c, 16, f.skin.aura, 4);
    return;
  }
  if (c > 0) {
    if (f.onGround && c > 0.25 && f.t % 6 === 0) { // the ground gives under your feet
      carve(f.x, f.y + 3, 5 + 7 * c, 0.6 + 0.6 * c, { debris: 0.6, out: 1.5, frag: 0, cracks: false, push: [0, -3] });
      crackBurst(f.x, f.y + 4, 6, 1 + c);
    }
    if (f.t % 2 === 0) addAura(f.x + rand(-14, 14), f.y - rand(0, 8), rand(-1, 1), -rand(1, 4) * (0.4 + c), 16, f.skin.aura, 3 + 4 * c);
    const c0 = f.charge; f.charge = c; chargeFx(f); f.charge = c0; // rocks lift, flash + thoom at full
    if (!f.hum) f.hum = Sfx.hum();
    Sfx.humSet(f.hum, c);
  }
  if (!held) { toFree(f); startDash(f, c); } // no auto-fire
}
// direction for a dash: held keys, else toward the cursor, else facing (never down into the floor from the ground)
function dashDir(f) {
  let dx = (f.inp.right ? 1 : 0) - (f.inp.left ? 1 : 0), dy = (f.inp.down ? 1 : 0) - (f.inp.up ? 1 : 0);
  if (f.onGround && dy > 0) dy = 0;
  if (!dx && !dy) {
    if (f.inp.aimX != null) {
      dx = f.inp.aimX - f.x; dy = f.inp.aimY - (f.y - 30);
      if (f.onGround && dy > 0) dy = 0;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) dx = f.facing;
    } else dx = f.facing;
  }
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}
function startDash(f, pw = 0) {
  f.dashes--; f.state = 'dash'; f.t = 0; f.sprint = false; f.drilled = false;
  f.dashPow = pw; f.dashLen = Math.round(11 + 14 * pw);
  let [ux, uy] = dashDir(f);
  if (pw > 0.15 && f.inp.aimX != null) { // a charged launch goes wherever you're aiming
    const ax = f.inp.aimX - f.x, ay = f.inp.aimY - (f.y - 30), al = Math.hypot(ax, ay) || 1;
    ux = ax / al; uy = ay / al;
  }
  const dx = ux, sp = DASH * (1 + 2.2 * pw);
  f.vx = ux * sp; f.vy = uy * sp;
  f.dashGround = f.onGround && Math.abs(uy) < 0.01;
  if (dx) f.facing = Math.sign(dx);
  dashKickoff(f, ux, uy, pw);
  if (pw > 0.5 && uy < -0.6) startFlip(f, f.facing, 2, 34); // charged super-jump = double flip
  addRing(f.x, f.y - 30, 8, 40 + 70 * pw, 12 + 6 * pw, '255,255,255', 3 + 3 * pw);
  if (pw > 0.4) addRing(f.x, f.y - 30, 6, 70 + 90 * pw, 18, f.skin.aura, 3);
  Sfx.whoosh(0.6 + 0.4 * pw);
}
// Dashes push off whatever you're standing on / clinging to, hard enough to damage it. Charged ones crater it.
function dashKickoff(f, ux, uy, pw = 0) {
  const ws = f.onGround ? 0 : wallSide(f);
  let px, py, push, r;
  // the ground you're on, or just jumped off a moment ago (jump + dash pressed together)
  let gy = null;
  if (f.onGround || f.coyote > 0) gy = f.y;
  else if (f.airT < 10) for (let d = 0; d <= 70; d += 2) if (solidPt(f.x, f.y + d)) { gy = f.y + d; break; }
  const k = 1 + 2.2 * pw;
  if (gy !== null) {                        // off the ground: dent (or crater) + spray kicked back behind you
    px = f.x - ux * 10; py = gy + 3; r = (9 + Math.max(0, -uy) * 8) * k;
    push = [-ux * DASH * 0.6 * (1 + pw), (-4 - Math.max(0, -uy) * 4) * (1 + pw)];
  } else if (ws && ux * ws < 0.3) {         // off a wall: crater the wall
    px = f.x + ws * (f.w / 2 + 3); py = f.y - 30; r = 12 * k;
    push = [(ws * -3 + ux * -2) * (1 + pw), -2];
  }
  if (px !== undefined) {
    const res = carve(px, py, r, 1.3 + 2.2 * pw, { push, debris: 0.7, out: 3 + 6 * pw, frag: 0.5, settle: 0.85, cracks: pw > 0.3 });
    if (res.n < 4) crackBurst(px, py, r * 0.6, 1.4 + pw); // too hard to break (concrete floor)? it still cracks
    for (let i = 0; i < 10 + 20 * pw; i++) {
      const a = rand(0, 6.28);
      addDust(px + Math.cos(a) * 10, py - 4 + Math.sin(a) * 4, push[0] * 0.25 + Math.cos(a) * (2 + 5 * pw), push[1] * 0.2 - rand(0, 1), rand(7, 15 + 10 * pw), rand(25, 45 + 30 * pw), '200,190,175');
    }
    addRing(px, py, 4, 36 + r * 2, 12 + 8 * pw, '230,220,200', 3 + 3 * pw);
    if (pw > 0.35) { // a charged launch splits the ground and blows out everything around it
      const nf = 2 + Math.round(pw * 4);
      for (let i = 0; i < nf; i++) {
        const a = i % 2 ? rand(-0.2, 1.0) : Math.PI - rand(-0.2, 1.0);
        crackWalk(px / CELL, (py + r * 0.3) / CELL, a, 10 + 30 * pw, 0, true);
      }
      smokeBurst(px, py - 8, 3 + (6 * pw) | 0, r * 0.6, 0, -3, 22 + 14 * pw);
      shatterGlass(px, py, 80 + 180 * pw);
      if (pw > 0.7) { hitstop = Math.max(hitstop, 3); Sfx.rumble(pw * 0.6); }
    }
    addShake(3 + 12 * pw + (res.n > 10 ? 2 : 0)); Sfx.boom(0.22 + 0.7 * pw);
  } else { // mid-air: a shockwave burst behind you
    addRing(f.x - ux * 14, f.y - 30 - uy * 14, 6, 56 + 80 * pw, 14, '255,255,255', 3 + 2 * pw);
    for (let i = 0; i < 8 + 12 * pw; i++) addDust(f.x - ux * 14, f.y - 30 - uy * 14, -ux * rand(2, 5 + 5 * pw) + rand(-1, 1), -uy * rand(2, 5 + 5 * pw) + rand(-1, 1), rand(6, 12 + 8 * pw), rand(20, 35), '230,230,235');
    if (pw > 0.4) Sfx.boom(0.3 * pw);
  }
}
function dashState(f, o) {
  const pw = f.dashPow || 0;
  // a charged vertical dash keeps drilling through rock (down OR up) until it breaks out or runs out of speed
  const vert = Math.abs(f.vy) > 12 && Math.abs(f.vy) > Math.abs(f.vx);
  const ahead = f.vy > 0 ? rectSolid(f.x - f.w / 2, f.y - 10, f.x + f.w / 2, f.y + f.vy + 4) : rectSolid(f.x - f.w / 2, f.y - f.h + f.vy - 4, f.x + f.w / 2, f.y - f.h + 10);
  const gapOnly = f.drilled && (f.vy > 0 ? rectSolid(f.x - f.w / 2, f.y, f.x + f.w / 2, f.y + 170) : rectSolid(f.x - f.w / 2, f.y - f.h - 170, f.x + f.w / 2, f.y - f.h));
  const drilling = pw > 0.5 && vert && (ahead || gapOnly);
  if (drilling) f.drilled = true;
  if (drilling && f.vy > 14 && crustBelow(f)) { hellBreach(f); toFree(f); f.vy = Math.max(f.vy, 22); return; } // drilled all the way down: through into hell
  if (drilling && f.vy < -14 && crustAbove(f)) { hellBreachUp(f); toFree(f); return; }                     // ...or all the way back up
  if (f.t > (f.dashLen || 11) && !(drilling && f.t < 260)) {
    const dir = (f.inp.right ? 1 : 0) - (f.inp.left ? 1 : 0);
    toFree(f);
    if (f.dashGround && dir && dir === Math.sign(f.vx)) { f.sprint = true; f.sprintDir = dir; f.vx = dir * SPRINT; }
    else { f.vx *= pw > 0.3 ? 0.9 : 0.75; f.vy *= pw > 0.3 ? 0.85 : 0.4; } // a charged launch keeps its momentum
    return;
  }
  if (pw > 0.2 && f.t > 3) { const fr = drilling ? 0.996 : 0.975; f.vx *= fr; f.vy *= fr; }
  if (pw > 0.25) { // a charged burst bores straight through brick, concrete, stone, wood and glass (steel stops it)
    const sp = Math.hypot(f.vx, f.vy) || 1, ux = f.vx / sp, uy = f.vy / sp, P = 2.5 + 0.9 * pw;
    const nx = f.x + f.vx, ny = f.y + f.vy;
    const steel = rectCount(nx - f.w / 2, ny - f.h, nx + f.w / 2, ny, METAL);
    if (steel > 0 && steel <= 24 + 60 * pw) { // steel columns, struts, rails and pipes: a charged launch rips right through (only massive steel stops it)
      const gx0 = Math.floor((nx - f.w / 2) / CELL), gx1 = Math.floor((nx + f.w / 2) / CELL);
      const gy0 = Math.max(0, Math.floor((ny - f.h) / CELL)), gy1 = Math.min(GH - 1, Math.floor(ny / CELL));
      for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) { const i = y * GW + WX(x); if (grid[i] !== METAL) continue;
        spawnDebris(x * CELL + 2, y * CELL + 2, METAL, shade[i], f.vx * rand(0.3, 0.7) + rand(-2, 2), f.vy * rand(0.3, 0.7) - rand(0, 2), false, CELL * 1.4);
        grid[i] = 0; dmg[i] = 0; paint(i); }
      for (let k = 0; k < 10; k++) addSpark(nx, ny - 30, f.vx * 0.3 + rand(-6, 6), f.vy * 0.3 + rand(-6, 6), rand(8, 18), '255,200,110');
      Sfx.metal(0.5); terrainDirty = true; structDirty = true;
    } else if (steel) { // steel stops you dead: clang, sparks, and you rebound off it
      const px = f.x + ux * 20, py = f.y - 30 + uy * 30;
      carve(px, py, 18, 2.5, { push: [f.vx, f.vy], debris: 0.2, out: 2, frag: 0 }); // dents (and bends) it
      for (let k = 0; k < 24; k++) addSpark(px, py, -ux * rand(2, 10) + rand(-5, 5), -uy * rand(2, 10) + rand(-5, 5), rand(10, 22), '255,200,110');
      addRing(px, py, 6, 70, 12, '255,230,190', 4); addShake(7); Sfx.metal(0.9); Sfx.block(0.6);
      f.vx = -ux * 5; f.vy = -uy * 5 - 2; toFree(f); return;
    }
    if (rectSolid(Math.min(nx, f.x) - f.w / 2, Math.min(ny, f.y) - f.h, Math.max(nx, f.x) + f.w / 2, Math.max(ny, f.y))) {
      const diving = uy > 0.5, cy0 = f.y - 30 + uy * 30, rr = diving ? 26 + 12 * pw : Math.min(26 + 12 * pw, Math.max(18, f.y - 3 - cy0));
      const res = carve(f.x + ux * 26, cy0, rr, P, { push: [f.vx, f.vy], debris: 0.45, out: 3 + 3 * pw, frag: 0.5 });
      carveRect(Math.min(nx, f.x) - f.w / 2 - 2, Math.min(ny, f.y) - f.h - 2, Math.max(nx, f.x) + f.w / 2 + 2, Math.max(ny, f.y) + (diving ? 2 : -1), P, 0.4, f.vx * 0.8, f.vy * 0.8);
      if (res.n > 30) { const k = 1 - 0.03 * (1 - 0.7 * pw); f.vx *= k; f.vy *= k; } // a full charge barely slows down
      if (res.n > 8) { addShake(4); smokeBurst(f.x + ux * 26, f.y - 30, 3, 14, f.vx, f.vy, 18); f.smokeT = 20; }
    }
    smashDeco(f.x - 20, f.y - f.h, f.x + 20, f.y, f.vx, f.vy, true);
  }
  if (f.abuf > 0) {
    f.abuf = 0;
    const d = resolveDir(f, f.adir);
    if (d === 'L' || d === 'R') { // dash attack: keep your momentum (stronger out of a charged dash)
      const k = f.adir, pw = f.dashPow || 0;
      startRush(f, f.vx || f.facing, f.vy, 15 + 10 * pw, Math.round(12 + 6 * pw), 0.25 + 0.6 * pw, pw > 0.3 ? null : k);
      return;
    }
    startDirAttack(f, f.adir); return;
  }
  if (f.buf.jump > 0 && f.onGround) { f.buf.jump = 0; toFree(f); doJump(f); f.vx *= 0.8; }
}
// E: dodge. A roll on the ground / a burst in the air, with invulnerability frames.
function startDodge(f, o) {
  const dir = (f.inp.right ? 1 : 0) - (f.inp.left ? 1 : 0);
  const air = !f.onGround;
  const dy = air ? (f.inp.down ? 1 : 0) - (f.inp.up ? 1 : 0) : 0;
  const dx = dir || (air && dy ? 0 : -f.facing); // neutral = backstep away from them
  const l = Math.hypot(dx, dy) || 1, sp = air ? 11 : 12;
  f.state = 'dodge'; f.t = 0; f.dodgeAir = air; f.dodgeDir = Math.sign(dx);
  f.vx = dx / l * sp; if (air) f.vy = dy / l * sp;
  f.inv = Math.max(f.inv, 14); f.dodgeCD = 34; f.perfectDodged = false;
  if (air) startFlip(f, f.dodgeDir || f.facing, 1, 16); // air dodge = a quick flip
  f.sprint = false; f.blocking = false; f.atk = null;
  puff(f.x, f.y, 4); addRing(f.x, f.y - 30, 10, 36, 10, f.skin.aura, 2);
  Sfx.whoosh(0.45);
}
// something would have hit you mid-dodge: time slows, you get energy and your dodge back
function nearMiss(o, a) {
  if (o.state !== 'dodge' || o.perfectDodged) return;
  o.perfectDodged = true;
  o.inv = Math.max(o.inv, 16); o.energy = Math.min(100, o.energy + 12); o.dodgeCD = 0;
  if (game.roundState === 'fight') slowmo = Math.max(slowmo, 32);
  addRing(o.x, o.y - 30, 10, 130, 22, o.skin.aura, 4);
  addFlash(o.x, o.y - 30, 100, 10, o.skin.aura);
  for (let k = 0; k < 5; k++) o.trail.push({ j: cloneJ(o.joints), facing: o.facing, life: 10 + k * 3 });
  Sfx.perfect(); addText('CLOSE CALL', o.x, o.y - 85, o.skin.aura);
}
function dodgeState(f) {
  const dur = f.dodgeAir ? 14 : 18;
  if (f.onGround) f.vx *= 0.9; else { f.vx *= 0.9; f.vy *= 0.88; }
  if (f.t >= dur) { f.rotVis = 0; toFree(f); }
}
function startDive(f, c) {
  f.state = 'dive'; f.t = 0; f.charge = c; f.diveHit = false;
  // aimed meteor dive: toward the cursor, kept within a downward cone
  let [ux, uy] = f.inp.aimX != null ? aimVec(f) : [f.facing * 0.3, 1];
  if (uy < 0.45) uy = 0.45;
  const l = Math.hypot(ux, uy); ux /= l; uy /= l;
  if (Math.abs(ux) > 0.1) f.facing = ux > 0 ? 1 : -1;
  f.diveU = [ux, uy]; f.diveSp = 16 + 10 * c;
  f.vx = ux * f.diveSp; f.vy = uy * f.diveSp;
  Sfx.whoosh(0.8);
}
function diveState(f, o) {
  f.vx = f.diveU[0] * f.diveSp;
  f.vy = Math.max(f.vy, f.diveU[1] * f.diveSp);
  if (f.t % 2 === 0) addAura(f.x, f.y - 10, -f.vx * 0.1, -f.vy * 0.1, 10, f.skin.aura, 7);
  if (!f.diveHit && !canHit(o) && overlap([f.x - 20, f.y - 50, f.x + 20, f.y + 14], hurtRect(o))) nearMiss(o, f);
  if (!f.diveHit) {
    const so = strikeBox(o), mine = [f.x - 20, f.y - 50, f.x + 20, f.y + 14];
    if (so && overlap(mine, so.r)) { meleeClash(f, o, { r: mine, pw: 0.4 + 0.6 * f.charge }, so); return; }
  }
  if (!f.diveHit && canHit(o)) {
    const r = [f.x - 20, f.y - 50, f.x + 20, f.y + 14];
    if (overlap(r, hurtRect(o)) && isParry(o)) { f.diveHit = true; doParry(o, f, o.x, o.y - 40); return; }
    if (overlap(r, hurtRect(o))) {
      f.diveHit = true;
      const c = f.charge;
      applyHit(f, o, { dmg: val(DIVE_HIT.dmg, c), kbx: val(DIVE_HIT.kbx, c) * f.facing, kby: val(DIVE_HIT.kby, c), hs: Math.round(val(DIVE_HIT.hs, c)), stun: 30, gb: true }, o.x, o.y - o.h * 0.7);
      f.vy = -6;
      startAttack(f, 'diveLand');
    }
  }
}
function diveLand(f) {
  const v = Math.max(0, f.vy), sp = clamp((v - 14) / 22, 0, 3.5); // a plunge from the sky hits far harder than a hop
  const c = f.charge, r = 28 + 44 * c + 36 * sp;
  carve(f.x, f.y + 6, r, 2.6 + 1.2 * c + 1.4 * sp, { vy: -4 - 3 * sp, debris: 0.45, out: 5 + 5 * c + 4 * sp, settle: 0.85 });
  if (sp > 0.5) { heroLandingFx(f, v); if (sp > 1.2) { hitstop = Math.max(hitstop, 4); camKick = Math.max(camKick, 0.12); impactT = Math.max(impactT, 2); impactAt = [f.x, f.y - 10]; } }
  const o = other(f);
  if (canHit(o) && !f.diveHit) {
    const dx = o.x - f.x, dy = o.y - f.y;
    if (Math.abs(dx) < r * 2.2 && Math.abs(dy) < r * 1.5) {
      const dir = Math.sign(dx) || f.facing;
      applyHit(f, o, { dmg: (40 + 110 * c) * (1 + 0.3 * sp), kbx: dir * (6 + 8 * c + 6 * sp), kby: -(10 + 10 * c + 8 * sp), hs: Math.round(5 + 6 * c + 3 * sp), stun: 26 }, o.x, o.y - 20);
    }
  }
  impactFx(f.x, f.y, 0.4 + 0.6 * c, r);
  f.vy = 0; f.vx = 0;
  startAttack(f, 'diveLand');
}
function poundActive(f, o, a) {
  const c = a.c, r = 24 + 40 * c;
  const cx = f.x + f.facing * 16;
  carve(cx, f.y + 4, r, 2.4 + 1.4 * c, { vy: -5, debris: 0.45, out: 5 + 6 * c, settle: 0.85 });
  impactFx(cx, f.y, 0.3 + 0.6 * c, r);
  if (canHit(o)) {
    const R = 70 + 150 * c, dx = o.x - cx;
    if (Math.abs(dx) < R && Math.abs(o.y - f.y) < 80 + 60 * c) {
      const dir = Math.sign(dx) || f.facing;
      applyHit(f, o, { dmg: 50 + 150 * c, kbx: dir * (5 + 9 * c), kby: -(12 + 14 * c), hs: Math.round(6 + 8 * c), stun: 28, gb: c >= 0.98 }, o.x, o.y - 10);
    }
  }
}

// Air recovery: once you've been flying for a moment, any button snaps you out of the ragdoll in mid-air
function airRecover(f) {
  for (const k in f.buf) f.buf[k] = 0;
  f.abuf = 0;
  toFree(f);
  f.vx *= 0.35; f.vy = Math.min(f.vy * 0.35, -3);
  f.inv = Math.max(f.inv, 12); f.jumps = 99; f.dashes = Math.max(f.dashes, 1);
  f.pose = Object.assign({}, POSES.jump);
  startFlip(f, Math.sign(f.vx) || f.facing, 1, 20);
  addRing(f.x, f.y - 30, 8, 70, 14, f.skin.aura, 4); addRing(f.x, f.y - 30, 4, 46, 10, '255,255,255', 2);
  for (let i = 0; i < 10; i++) { const a = rand(0, 6.28); addDust(f.x, f.y - 30, Math.cos(a) * 5, Math.sin(a) * 5, rand(6, 12), 25, '230,230,240'); }
  Sfx.whoosh(0.6);
}
// Superhero landing: come down fast and the ground pays for it; anyone standing nearby gets popped off their feet
function heroLandingFx(f, v) {
  const s = clamp((v - 14) / 20, 0, 4);
  addRing(f.x, f.y, 10, 60 + 60 * s, 14, '255,240,220', 3 + s);
  for (let k = 0; k < 10 + 6 * s; k++) addDust(f.x + rand(-30, 30), f.y - rand(0, 20), rand(-6, 6), -rand(1, 5), rand(10, 22), rand(40, 70), '180,165,145');
  shatterGlass(f.x, f.y, 100 + 80 * s);
  addShake(Math.min(18, 5 + 6 * s)); Sfx.boom(Math.min(1, 0.4 + 0.3 * s));
}
function stompFx(f, o, v) {
  const s = clamp((v - 10) / 30, 0, 1.5);
  addText('STOMP!', o.x, o.y - 100, f.skin.aura);
  addRing(o.x, o.y - 30, 10, 120 + 120 * s, 16, f.skin.aura, 5 + 3 * s); addRing(o.x, o.y, 10, 90 + 100 * s, 12, '255,255,255', 4);
  addFlash(o.x, o.y - 30, 140 + 120 * s, 12, '255,255,255');
  for (let k = 0; k < 20; k++) { const a = rand(-0.4, 0.4) + (k % 2 ? 0 : Math.PI); addDust(o.x, o.y - 4, Math.cos(a) * rand(4, 10 + 6 * s), -rand(0, 2), rand(12, 26), rand(40, 80), '190,175,155'); }
  addShake(10 + 10 * s); camKick = Math.max(camKick, 0.08 + 0.05 * s);
  if (game.roundState === 'fight' && s > 0.6) slowmo = Math.max(slowmo, 40);
  Sfx.boom(Math.min(1, 0.6 + 0.4 * s));
}
function heroLanding(f, v) {
  if ((v > 28 || (v > 20 && f.inp.down)) && crustBelow(f)) { hellBreach(f); f.vy = v * 0.8; return; } // a hard enough fall goes straight through to hell
  // crashing down through a building floor by floor: each floor soaks up some of the plunge, so the
  // chain always runs out (speed regained between floors doesn't count, only what's left of the plunge)
  if (f.plunge > 0) v = Math.min(v, f.plunge);
  const s = clamp((v - 14) / 20, 0, 4); // keeps growing with speed: a 90-speed meteor is ~4x a normal hard landing
  const r = 14 + 46 * Math.min(1, s) + 30 * Math.max(0, s - 1);
  // landing on a roof/floor: a light landing just scuffs and cracks it; only a really hard one (or a meteor, holding S) caves it in
  const built = builtBelow(f);
  const k = built ? (f.inp.down ? (v > 18 ? 1 : 0) : clamp((v - 30) / 10, 0, 1)) : 1;
  if (built && k > 0) { f.plunge = v * 0.7 - 3; f.plungeT = 0; } else f.plunge = 0;
  if (k > 0) carve(f.x, f.y + 4, r * (0.5 + 0.5 * k), (1.4 + 2.2 * Math.min(s, 2.5)) * k, { push: [0, -(4 + 10 * s)], debris: 0.5, out: 3 + 6 * s, frag: 0.5, settle: 0.85, cracks: false });
  else for (let i = 0; i < 8; i++) addDust(f.x + rand(-20, 20), f.y - 2, rand(-3, 3), -rand(0.5, 2), rand(6, 12), rand(30, 50), '170,160,150');
  const nf = k < 1 ? 1 + Math.round(2 * k) : 1 + Math.round(Math.min(s, 2.5) * 4);
  for (let i = 0; i < nf; i++) { const a = i % 2 ? rand(-0.2, 1.0) : Math.PI - rand(-0.2, 1.0); crackWalk(f.x / CELL, (f.y + r * 0.3) / CELL, a, k < 1 ? 6 + 10 * k : 8 + 30 * s, 0, k >= 1); }
  terrainDirty = true;
  for (let i = 0; i < 10 + 30 * s; i++) { const sd = i % 2 ? 1 : -1; addDust(f.x + sd * rand(0, r), f.y - rand(0, 10), sd * rand(2, 6 + 8 * s), -rand(0, 1.5), rand(8, 18 + 14 * s), rand(30, 70 + 40 * s), '200,190,175'); }
  addRing(f.x, f.y, 10, r * 2.5 + 40, 14 + 8 * s, '255,240,220', 3 + 4 * s);
  if (s > 0.3) smokeBurst(f.x, f.y - 10, 3 + (7 * s) | 0, r * 0.6, 0, -3, 24 + 16 * s);
  shatterGlass(f.x, f.y - 10, 80 + 200 * s);
  if (s > 1) addShockwave(f.x, f.y - 20, 200 + 120 * Math.min(s, 3), Math.min(1, s * 0.4));
  if (s > 1.2) { // a big impact sends a shockwave rolling out and knocks nearby fighters off their feet
    for (let k = 0; k < 20 + 10 * s; k++) { const sd = k % 2 ? 1 : -1; addDust(f.x + sd * r, f.y - rand(0, 14), sd * rand(5, 10 + 3 * s), -rand(0, 1.5), rand(16, 30 + 6 * s), rand(60, 110), '175,160,140'); }
    addRing(f.x, f.y, r, r * 3 + 80 * s, 24, '255,235,210', 4 + 2 * s);
    smokeBurst(f.x, f.y - 10, 6 + (4 * s) | 0, r * 0.7, 0, -4, 34);
  }
  addShake(Math.min(24, 4 + 12 * s)); camKick = Math.max(camKick, Math.min(0.14, 0.06 * s));
  if (s > 0.6) { hitstop = Math.max(hitstop, 3); Sfx.rumble(s * 0.7); }
  Sfx.boom(Math.min(1, 0.3 + 0.7 * s)); if (s > 1.5) Sfx.rumble(Math.min(1, s * 0.3));
  f.landT = 10 + (10 * s) | 0; f.sq = -0.35;
  f.bigLand = s > 0.35; if (f.bigLand) f.landT = Math.max(f.landT, 26); // hold the hero pose a beat
  const o = other(f);
  const justChecked = frame - (f.lastBodyHit || -99) < 12; // already hit them on the way down
  if (justChecked) { /* the body-check already landed */ }
  else if (canHit(o) && Math.abs(o.x - f.x) < 34 && Math.abs(o.y - f.y) < 80) { // came down right on top of them
    const d = Math.sign(o.x - f.x) || f.facing;
    applyHit(f, o, { dmg: Math.min(260, 20 + 5 * v * (SET.momentum * MOMENTUM_BASE)), kbx: d * 2, kby: clamp(14 + v * 0.75, 16, 70), hs: Math.round(10 + 6 * s), stun: 30, gb: true, proj: true }, o.x, o.y - 40);
    stompFx(f, o, v);
  } else if (canHit(o) && Math.abs(o.x - f.x) < 60 + 160 * s && Math.abs(o.y - f.y) < 90 + 30 * s) {
    const d = Math.sign(o.x - f.x) || f.facing;
    applyHit(f, o, { dmg: Math.min(180, 15 + 60 * s), kbx: d * (4 + 8 * s), kby: -(6 + 8 * s), hs: Math.round(4 + 6 * s), stun: 20, proj: true }, o.x, o.y - 20);
  }
}
// Body-checks: slamming into someone at high speed (dashing, meteor-falling, being thrown) hits them with your body
function bodyChecks() {
  for (const f of fighters) {
    // only someone moving under their own power body-checks: a fighter who's been launched is a projectile of the
    // other fighter's hit, not an attacker (otherwise getting blasted point-blank "hit" whoever blasted you)
    if (!['free', 'dash'].includes(f.state) || frame - (f.lastBodyHit || -99) < 20) continue;
    if (f.state === 'free' && frame - (f.hitAt ?? -999) < 75) continue; // still flying from a hit they took
    const sp = Math.hypot(f.vx, f.vy), o = other(f);
    if (sp < 16 || !canHit(o) || !overlap(hurtRect(f), hurtRect(o))) continue;
    // and they have to actually be closing in on the target, not flying away from it
    const dx = nearX(o.x, f.x) - f.x, dy = (o.y - 40) - (f.y - 40), dl = Math.hypot(dx, dy) || 1;
    if (((f.vx - o.vx) * dx + (f.vy - o.vy) * dy) / dl < 8) continue;
    f.lastBodyHit = frame; o.lastBodyHit = frame; // the victim can't instantly body-check you back
    const ux = f.vx / sp, uy = f.vy / sp;
    if (f.state === 'free' && uy > 0.6) { // coming down on top of them: a stomp
      applyHit(f, o, { dmg: Math.min(260, 20 + 5 * sp * (SET.momentum * MOMENTUM_BASE)), kbx: (Math.sign(o.x - f.x) || f.facing) * 2, kby: clamp(14 + sp * 0.75, 16, 70), hs: Math.round(10 + sp * 0.15), stun: 30, gb: true, proj: true }, o.x, o.y - 50);
      stompFx(f, o, sp);
      f.vy = -8; f.vx *= 0.5; // spring off them
    } else {
      applyHit(f, o, { dmg: (sp - 12) * 3.5 * (SET.momentum * MOMENTUM_BASE), kbx: f.vx * 0.8 * Math.min(1.5, (SET.momentum * MOMENTUM_BASE)), kby: f.vy * 0.8 * Math.min(1.5, (SET.momentum * MOMENTUM_BASE)) - 3, hs: Math.round(5 + sp * 0.2), stun: 24, proj: true }, o.x - ux * 12, o.y - 30 - uy * 12);
      f.vx *= 0.5; f.vy *= 0.5;
      if (sp > 22) addText('BODY CHECK', o.x, o.y - 95, f.skin.aura);
    }
  }
}
// the top of the sky: the air thins out and drags you to a stop, and anything that still reaches it bounces off
const SKY_TOP = GROUND_ROW * CELL - 8000, SKY_SOFT = 1100;
function skyCeiling(f) {
  if (f.y > SKY_TOP + SKY_SOFT) return;
  const into = clamp((SKY_TOP + SKY_SOFT - f.y) / SKY_SOFT, 0, 1);
  if (f.vy < 0) f.vy *= 1 - 0.1 * into;
  if (f.y < SKY_TOP && f.vy < 0) {
    const sp = -f.vy; f.y = SKY_TOP; f.vy = Math.max(3, sp * 0.3);
    if (sp > 6) { addRing(f.x, SKY_TOP, 10, 80 + sp * 3, 20, '170,200,255', 4); addFlash(f.x, SKY_TOP, 120, 8, '190,215,255'); addShake(Math.min(8, sp * 0.15)); Sfx.boom(0.25); }
  }
}
function launchedState(f) {
  const sp = Math.hypot(f.vx, f.vy);
  if (f.beingChased) { // hanging in the air while they come for you: no recovering out of it
    if (other(f).state === 'pursue' && !f.onGround) return;
    f.beingChased = false; // the chase ended some other way
  }
  if (!f.ko && f.t >= (f.tumble || 20) && sp < 24 && f.vy < 9 && !f.onGround &&
      (f.buf.jump > 0 || f.buf.dash > 0 || f.buf.dodge > 0 || f.buf.blast > 0 || f.abuf > 0 || pressed(f, 'block'))) { airRecover(f); return; }
  if (f.onGround) f.vx *= 0.9;
  if (f.t > 8 && sp < 6) {
    if (f.onGround) { f.state = 'down'; f.t = 0; puff(f.x, f.y, 8); }
    else if (sp < 3 && !f.ko) { f.state = 'hitstun'; f.stun = 8; }
  }
}

// freeze-frame length for a hit: light hits keep their crisp pause, big ones stop scaling up so far
const hsAmount = hs => Math.round(Math.min(14, hs <= 6 ? hs : 6 + (hs - 6) * 0.5) * (SET.hitstop * HITSTOP_BASE));
const isGuarding = o => o.blocking && o.inp.block && (o.state === 'free' || (o.state === 'hitstun' && o.blockstun));
const isParry = o => isGuarding(o) && frame - o.blockPress <= 8; // tapped block just before the hit
function parryFx(o, hx, hy) {
  o.state = 'free'; o.blockstun = false; o.shieldT = 16; o.t = 0;
  o.energy = Math.min(100, o.energy + 15);
  hitstop = Math.max(hitstop, hsAmount(12));
  if (game.roundState === 'fight') slowmo = Math.max(slowmo, 28);
  impactT = 2; flashA = Math.max(flashA, 0.35);
  addRing(hx, hy, 8, 170, 20, '255,255,255', 6); addRing(hx, hy, 4, 260, 28, o.skin.aura, 4);
  addFlash(hx, hy, 190, 12, '255,255,255');
  for (let i = 0; i < 44; i++) { const an = rand(0, 6.28), s = rand(5, 22); addSpark(hx, hy, Math.cos(an) * s, Math.sin(an) * s, rand(10, 22), i % 2 ? o.skin.aura : '255,255,255'); }
  for (let i = 0; i < 16; i++) { const an = i / 16 * 6.28; addDust(o.x + Math.cos(an) * 20, o.y - 4, Math.cos(an) * 7, -rand(0, 1.5), rand(8, 16), rand(30, 50), '210,210,220'); }
  carve(o.x, o.y + 2, 34, 0.3, { debris: 0.3, frag: 0, cracks: false });
  shatterGlass(hx, hy, 150);
  addShake(10); camKick = Math.max(camKick, 0.08);
  Sfx.parry(); addText('PARRY!', o.x, o.y - 85, o.skin.aura);
}
function doParry(o, a, hx, hy) {
  parryFx(o, hx, hy);
  const dir = Math.sign(a.x - o.x) || -o.facing;
  if (a.state !== 'launched') { a.state = 'hitstun'; a.stun = 34; a.t = 0; a.atk = null; a.charge = 0; a.blockstun = false; a.sprint = false; }
  a.vx = dir * 10; a.vy = Math.min(a.vy, -4); a.flashT = 6; a.shakeT = 14;
}
function impactPoses(a, o) {
  for (const [f, P] of [[a, POSES.impactStrike], [o, POSES.impactRecoil]]) {
    if (!f || f.rag) continue;
    if (f === o) f.facing = Math.sign(a.x - o.x) || f.facing;
    f.pose = Object.assign({}, P); for (const k in f.pv) f.pv[k] = 0;
    computeJoints(f);
  }
}
function applyHit(a, o, h, hx, hy) {
  o.hitAt = frame; // knockback flight after this isn't the victim's own movement
  const kw = (SET.knockback * KNOCKBACK_BASE) * o.ch.weight * a.ch.kb; // settings, the target's weight, the attacker's strength
  h = Object.assign({}, h, { dmg: h.dmg * SET.damage * a.ch.dmg, kbx: h.kbx * kw, kby: h.kby * kw });
  // momentum: moving attacks hit harder and carry the attacker's velocity into the target
  if (!h.proj) {
    const mom = Math.max(Math.hypot(a.vx, a.vy), a.atk ? a.atk.mom || 0 : 0, a.state === 'rush' && a.rush ? a.rush.sp : 0);
    // keeps scaling with speed: ~1.2x at 10, ~1.7x at 20, ~2.2x at 30, up to 3x at 46+
    const m = Math.min(1 + 3.5 * (SET.momentum * MOMENTUM_BASE), 1 + Math.max(0, mom - 6) * 0.05 * (SET.momentum * MOMENTUM_BASE)); // Momentum setting scales this; no low ceiling: faster always hurts more
    if (m > 1.02) {
      const km = 1 + (m - 1) * 0.6;
      h = Object.assign({}, h);
      h.dmg *= m; h.kbx = h.kbx * km + a.vx * 0.35; h.kby = h.kby * km + a.vy * 0.35; h.hs = Math.round(h.hs + (m - 1) * 6);
      if (m > 1.4) addText(`${m.toFixed(1)}x MOMENTUM`, hx, hy - 40, '255,215,120');
    }
  }
  const p = clamp(Math.hypot(h.kbx, h.kby) / 42, 0, 1);
  if (isParry(o)) { doParry(o, a, hx, hy); return; }
  const blocked = isGuarding(o) && !h.gb;
  if (blocked) {
    o.hp = Math.max(1, o.hp - h.dmg * 0.1);
    // a strong hit still shoves you back hard (even lifts you), and a big enough one drives you, still guarding,
    // straight through walls; you're never ragdolled and keep full control of your fighter
    const push = Math.min(40, Math.abs(h.kbx) * 0.85 + Math.abs(h.kby) * 0.3 + 2);
    o.vx = (Math.sign(h.kbx) || Math.sign(o.x - a.x) || a.facing) * push;
    if (h.kby < -14) { o.vy = h.kby * 0.5; o.onGround = false; }
    if (push > PLOW) o.guardPush = 24;
    o.shieldT = 10; o.pv.lean -= 0.25;
    a.chain = 0; a.chainT = 0; // a blocked hit breaks the combo
    hitstop = Math.max(hitstop, hsAmount(Math.max(3, h.hs * 0.6)));
    for (let i = 0; i < 10 + 30 * p; i++) { const an = rand(0, 6.28), s = rand(3, 8 + 10 * p); addSpark(hx, hy, Math.cos(an) * s, Math.sin(an) * s, rand(8, 14), i % 2 ? '160,210,255' : '255,255,255'); }
    addRing(hx, hy, 6, 40 + 60 * p, 10, '160,210,255', 3 + 3 * p);
    if (p > 0.3) { // heavy blocked hit: the shockwave blows past the blocker
      const sd = Math.sign(o.vx);
      addRing(o.x, o.y - 30, 20, 100 + 140 * p, 16, '200,230,255', 3 + 4 * p);
      for (let k = 0; k < 10; k++) addDust(o.x, o.y - rand(0, 60), sd * rand(3, 9) * (0.5 + p), rand(-1, 1), rand(10, 22), rand(30, 55), '205,205,215');
      shatterGlass(o.x + sd * 40, o.y - 30, 80 + 140 * p);
      if (o.onGround) crackBurst(o.x, o.y + 4, 8, 1.2 + p);
      addShake(4 + 8 * p); camKick = Math.max(camKick, p * 0.06);
    }
    o.energy = Math.min(100, o.energy + 4);
    Sfx.block(p);
    return;
  }
  if (h.gb && o.blocking) addRing(hx, hy, 10, 120, 18, '255,240,120', 6);

  const scale = h.noScale ? 1 : Math.max(0.45, 1 - 0.09 * o.hitCount);
  o.hitCount++;
  const dm = h.dmg * scale;
  o.hp -= dm; o.flashT = 5; musicHeat += dm / 350;
  for (const [q, k] of [[a, dm / 22], [o, dm / 32]]) if (!q.ultUsed) { const was = q.ult || 0; q.ult = Math.min(100, was + k); if (was < 100 && q.ult >= 100) ultReadyFx(q); } // the ultimate meter
  if (dm > 20) bleed(hx, hy, (o.x > a.x ? 1 : -1) * 3, -2, Math.round(Math.min(60, dm * 0.16)));
  if (dm > 90) bloodSpray(hx, hy, h.kbx || (o.x > a.x ? 1 : -1), h.kby || -0.3, dm);
  a.hitGlow = 16; o.hurtGlow = 16; a.hurtGlow = 0;
  a.energy = Math.min(100, a.energy + dm * 0.06);
  o.energy = Math.min(100, o.energy + dm * 0.09);
  a.combo++; a.comboT = 90;
  best(roundStats.hit, dm, a.idx); best(roundStats.combo, a.combo, a.idx);
  o.vx = h.kbx; o.vy = h.kby;
  if (!a.onGround && !h.proj && a.state === 'attack') a.vy = Math.min(a.vy, -2.5); // landing hits in the air keeps you up there
  if (h.kby < 0) o.onGround = false;
  o.atk = null; o.charge = 0; o.blockstun = false; o.sprint = false;
  let killed = false;
  if (o.hp <= 0 && !o.ko) { o.hp = 0; killed = true; doKO(a, o); o.vx *= 1.5; o.vy = o.vy * 1.5 - 4; }
  const sp = Math.hypot(o.vx, o.vy);
  if (sp >= LAUNCH || killed) {
    o.state = 'launched'; o.t = 0; o.slams = 0;
    o.tumble = Math.round(20 + clamp((sp / Math.max(1, (SET.knockback * KNOCKBACK_BASE)) - 12) * 2.2, 0, 50)); // judged before the knockback setting
    if (o.rag) ragKick(o, o.vx, o.vy); else { ragInit(o, o.vx, o.vy); o.pursued = false; } // a fresh launch can be chased
  } else { o.state = 'hitstun'; o.stun = h.stun; o.t = 0; }
  // hit reaction: the torso and head whip back, limbs jolt
  const pushedBack = (Math.sign(h.kbx) || a.facing) !== o.facing;
  o.pv.lean += pushedBack ? -0.5 : 0.4;
  o.pv.a1 += rand(-0.7, 0.7); o.pv.b1 += rand(-0.7, 0.7); o.pv.lf1 += rand(-0.3, 0.3);
  const powr = clamp((dm - 100) / 300, 0, 1); // 0 for ordinary hits .. 1 for ~400-damage monsters
  hitstop = Math.max(hitstop, hsAmount(h.hs) + Math.round(powr * 10 * (SET.hitstop * HITSTOP_BASE)) + (killed ? Math.round(10 * (SET.hitstop * HITSTOP_BASE)) : 0));
  o.shakeT = h.hs;
  const it0 = impactT;
  hitFx(hx, hy, killed ? 1 : p, Math.sign(h.kbx) || a.facing, a.skin.aura);
  if (p > 0.6 || killed) rollKick(0.02 + 0.04 * Math.min(1, p));
  if (impactT > it0 || killed || p > 0.82) { impactAt = [hx, hy]; impactPoses(a, o); }
  // a really powerful hit always gets about a second of slow motion
  const spike = h.kby > 4 && h.kby > Math.abs(h.kbx) * 0.6;
  if (!killed && !spike && (p > 0.6 || dm > 140) && game.roundState === 'fight')
    slowmo = Math.max(slowmo, Math.round(30 + 40 * clamp((p - 0.6) / 0.4, 0, 1) + 70 * powr));
}

function hurtEnv(f, d) {
  d *= SET.envDamage * ENV_DAMAGE_BASE;
  if (f.ko || d <= 0) return;
  f.hp -= d; f.flashT = 3;
  if (d > 25) bleed(f.x, f.y - 35, f.vx * 0.3, -2, Math.round(Math.min(25, d * 0.2)));
  if (f.hp <= 0) {
    f.hp = 0; doKO(other(f), f);
    if (f.state !== 'launched') { f.state = 'launched'; f.t = 0; f.vy = -8; if (!f.rag) ragInit(f, 0, -8); }
  }
}
function envLaunch(f, vx, vy, d) {
  hurtEnv(f, d);
  f.vx = vx; f.vy = vy; f.atk = null; f.sprint = false;
  if (Math.hypot(vx, vy) >= LAUNCH || f.ko) {
    f.state = 'launched'; f.t = 0; f.slams = 0; f.tumble = 20;
    if (f.rag) ragKick(f, vx, vy); else ragInit(f, vx, vy);
  } else if (f.state !== 'launched') { f.state = 'hitstun'; f.stun = 14; f.t = 0; }
  f.flashT = 5; addShake(6); Sfx.hit(0.5);
}

// ---------------------------------------------------------------- ragdoll
// Verlet ragdoll: the torso (hip + shoulders) is tied to the gameplay body,
// head and limbs are free and swing, trail, and collide with terrain.
const RAG = ['head', 'sh', 'hip', 'eF', 'hF', 'eB', 'hB', 'kF', 'fF', 'kB', 'fB'];
const RAG_STICKS = [['head', 'sh'], ['sh', 'hip'], ['head', 'hip'], ['sh', 'eF'], ['eF', 'hF'], ['sh', 'eB'], ['eB', 'hB'], ['hip', 'kF'], ['kF', 'fF'], ['hip', 'kB'], ['kB', 'fB']];
const RAG_MIN = [['sh', 'hF', 11], ['sh', 'hB', 11], ['hip', 'fF', 15], ['hip', 'fB', 15], ['kF', 'kB', 4]];
const IM = { head: 1, sh: 0.3, hip: 0.3, eF: 1, hF: 1, eB: 1, hB: 1, kF: 1, fF: 1, kB: 1, fB: 1 };
const CHAIN = [1, 0, 3, 4, 5, 6, 7, 8, 9, 10]; // parent first
const UPPER = new Set(['head', 'sh', 'eF', 'hF', 'eB', 'hB']);
const LOWER = new Set(['kF', 'fF', 'kB', 'fB']);
function cloneJ(J) { const o = {}; for (const k in J) o[k] = [J[k][0], J[k][1]]; return o; }
function ragInit(f, ix, iy) {
  const J = cloneJ(f.joints || poseJoints(f));
  const p = {}, q = {};
  for (const k of RAG) {
    let vx = f.vx, vy = f.vy;
    if (UPPER.has(k)) { vx += ix * 0.3; vy += iy * 0.3; }
    else if (LOWER.has(k)) { vx -= ix * 0.12; vy -= iy * 0.12; }
    if (k !== 'hip' && k !== 'sh') { vx += rand(-2, 2); vy += rand(-2, 2); }
    p[k] = J[k]; q[k] = [J[k][0] - vx, J[k][1] - vy];
  }
  const len = RAG_STICKS.map(([a, b]) => Math.hypot(J[a][0] - J[b][0], J[a][1] - J[b][1]));
  f.rag = { p, q, len };
  f.ragBlend = 0;
}
function ragKick(f, ix, iy) {
  const { q } = f.rag;
  for (const k of RAG) {
    const m = UPPER.has(k) ? 0.45 : LOWER.has(k) ? 0.15 : 0.3;
    q[k][0] -= ix * m + rand(-1.5, 1.5); q[k][1] -= iy * m + rand(-1.5, 1.5);
  }
}
function stick(a, b, Ln, wa, wb, minOnly) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 0.001;
  if (minOnly && d >= Ln) return;
  const diff = (d - Ln) / d / (wa + wb);
  a[0] += dx * diff * wa; a[1] += dy * diff * wa;
  b[0] -= dx * diff * wb; b[1] -= dy * diff * wb;
}
function lockCore(f, Pp, Q, sp) {
  const k = clamp((sp - 1) / 7, 0.1, 1);
  const lift = lerp(9, 30, clamp(sp / 8, 0, 1));
  const H = Pp.hip, S = Pp.sh, QH = Q.hip, QS = Q.sh;
  const mx = (H[0] + S[0]) / 2, my = (H[1] + S[1]) / 2;
  const dx = (f.x - mx) * k, dy = (f.y - lift - my) * k;
  const cvx = ((H[0] - QH[0]) + (S[0] - QS[0])) / 2, cvy = ((H[1] - QH[1]) + (S[1] - QS[1])) / 2;
  const ax = (f.vx - cvx) * k, ay = (f.vy - cvy) * k;
  for (const [p, q] of [[H, QH], [S, QS]]) { p[0] += dx; p[1] += dy; q[0] += dx - ax; q[1] += dy - ay; }
}
function ragCollide(p, q) {
  if (!solidPt(p[0], p[1])) return;
  const vx = p[0] - q[0], vy = p[1] - q[1];
  if (!solidPt(p[0], q[1])) { p[1] = q[1]; q[1] = p[1] + vy * 0.3; q[0] = p[0] - vx * 0.6; }
  else if (!solidPt(q[0], p[1])) { p[0] = q[0]; q[0] = p[0] + vx * 0.3; }
  else { p[0] = q[0]; p[1] = q[1]; }
}
function ragStep(f) {
  const r = f.rag, Pp = r.p, Q = r.q, sp = Math.hypot(f.vx, f.vy);
  const g = G * 0.8;
  for (const k of RAG) {
    const p = Pp[k], q = Q[k];
    const vx = (p[0] - q[0]) * 0.985, vy = (p[1] - q[1]) * 0.985;
    q[0] = p[0]; q[1] = p[1];
    p[0] += vx; p[1] += vy + g;
  }
  lockCore(f, Pp, Q, sp);
  for (let it = 0; it < 6; it++) {
    for (let i = 0; i < RAG_STICKS.length; i++) { const [a, b] = RAG_STICKS[i]; stick(Pp[a], Pp[b], r.len[i], IM[a], IM[b], false); }
    for (const [a, b, d] of RAG_MIN) stick(Pp[a], Pp[b], d, IM[a], IM[b], true);
  }
  if (sp < 12) for (const k of RAG) ragCollide(Pp[k], Q[k]);
  lockCore(f, Pp, Q, sp);
  for (const i of CHAIN) {
    const [a, b] = RAG_STICKS[i];
    if (i === 0) stick(Pp[a], Pp[b], r.len[i], 1, 0, false);
    else stick(Pp[a], Pp[b], r.len[i], 0, 1, false);
  }
  // leash: at extreme launch speeds the solver can't drag the limbs along fast enough - never let them stretch away
  const cx = f.x, cy = f.y - 30;
  for (const k of RAG) {
    const p = Pp[k], dx = p[0] - cx, dy = p[1] - cy, d = Math.hypot(dx, dy);
    if (d > 70) { p[0] = cx + dx / d * 70; p[1] = cy + dy / d * 70; Q[k][0] = p[0] - f.vx; Q[k][1] = p[1] - f.vy; }
  }
}

// ---------------------------------------------------------- body movement
// launched bodies smash through terrain; so does a fighter driven back through their guard by a huge hit
function builtBelow(f) {
  const gy = ((f.y + 6) / CELL) | 0;
  for (let dy = 0; dy < 4; dy++) for (const ox of [-6, 0, 6]) {
    const m = cellAt(((f.x + ox) / CELL) | 0, gy + dy);
    if (m === BRICK || m === CONCRETE || m === GLASS || m === METAL || m === WOOD) return true;
  }
  return false;
}
const cellAt = (x, y) => (x < 0 || x >= GW || y < 0 || y >= GH) ? 0 : grid[y * GW + x];
const plowing = f => f.state === 'launched' || (f.guardPush > 0 && f.state === 'free') || (f.state === 'free' && f.vy > (f.inp.down ? 28 : 39) && builtBelow(f));
function clearBody(f) {
  carveRect(f.x - f.w / 2, f.y - f.h, f.x + f.w / 2, f.y, 99, 0.3, 0, -2);
  for (let k = 0; k < 40 && bodySolid(f); k++) f.y -= CELL;
}
function tryStep(f, max) {
  const y0 = f.y;
  for (let s = 1; s <= max; s++) { f.y = y0 - s * CELL; if (!bodySolid(f)) return true; }
  f.y = y0; return false;
}
// Wade through loose rubble: if everything in the way is settled debris, kick it aside.
function shoveLoose(f, vx, vy) {
  const gx0 = Math.floor((f.x - f.w / 2) / CELL), gx1 = Math.floor((f.x + f.w / 2 - 0.01) / CELL);
  const gy0 = Math.max(0, Math.floor((f.y - f.h) / CELL)), gy1 = Math.min(GH - 1, Math.floor((f.y - 0.01) / CELL));
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) { const i = y * GW + WX(x); if (grid[i] && !loose[i]) return false; }
  let n = 0;
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) {
    const i = y * GW + WX(x);
    if (!grid[i]) continue;
    if (Math.random() < 0.6) spawnDebris(x * CELL + 2, y * CELL + 2, grid[i], shade[i], vx * rand(0.8, 1.8) + rand(-1, 1), vy * 0.5 - rand(1, 3.5), Math.random() < 0.6);
    grid[i] = 0; loose[i] = 0; dmg[i] = 0; paint(i); n++;
  }
  if (n) {
    terrainDirty = true; structDirty = true;
    f.vx *= 0.85;
    if (n > 3) { addDust(f.x + Math.sign(vx) * 12, f.y - 8, vx * 0.3, -0.5, rand(6, 12), 30, '170,160,150'); Sfx.tick(); }
  }
  return true;
}
function wallBounce(f, axis) {
  const sp = Math.abs(axis === 'x' ? f.vx : f.vy);
  if (axis === 'x') f.vx = -f.vx * 0.35; else f.vy = -f.vy * 0.35;
  if (sp > 8) { addShake(Math.min(10, sp * 0.25)); puff(f.x, f.y - 30, 6); Sfx.hit(0.3); }
}
function plowX(f, dir) {
  const sp = Math.abs(f.vx), r = (6 + sp * 0.12) * CELL;
  const cx = f.x + dir * f.w * 0.5, cy = f.y - f.h * 0.5;
  const a = carve(cx, cy, r, 4, { push: [f.vx, f.vy], debris: 0.35, out: 3 + sp * 0.1, frag: 0.55 });
  const b = carveRect(f.x - f.w / 2, f.y - f.h, f.x + f.w / 2, f.y, 4, 0.3, f.vx * 0.8, f.vy * 0.8);
  plowCost(f, a.hard + b.hard, cx, cy, r);
}
function plowUpHell(f) { if (f.vy < -22 && crustAbove(f)) { hellBreachUp(f); return true; } return false; }
function plowUp(f, boost = 1) {
  const sp = Math.abs(f.vy), r = (6 + sp * 0.12) * CELL * (boost > 1 ? 1.15 : 1);
  const cx = f.x, cy = f.y - f.h;
  const a = carve(cx, cy, r, (4 + sp * 0.08) * boost, { push: [f.vx, f.vy], debris: 0.35, out: 3 + sp * 0.1, frag: 0.55 });
  const b = carveRect(f.x - f.w / 2, f.y - f.h, f.x + f.w / 2, f.y, 4, 0.3, f.vx * 0.8, f.vy * 0.8);
  plowCost(f, a.hard + b.hard, cx, cy, r);
}
function plowCost(f, hard, cx, cy, r) {
  const spd = Math.hypot(f.vx, f.vy), loss = Math.min(0.9, hard * 0.0016 * clamp(40 / spd, 0.3, 1)); // huge speeds carry on through
  f.vx *= 1 - loss; f.vy *= 1 - loss * (f.vy < 0 ? 0.3 : 0.6);
  if (f.state !== 'dash') hurtEnv(f, hard * 0.012 * (f.state === 'launched' ? 1 : 0.4)); // smashing through walls only chips them
  if (hard > 10) {
    addShake(Math.min(12, 2 + hard * 0.02));
    for (let i = 0; i < 4; i++) addDust(cx + rand(-20, 20), cy + rand(-20, 20), f.vx * 0.15 + rand(-1, 1), f.vy * 0.15 + rand(-1, 1), rand(12, 26), rand(50, 90), '160,145,130');
    // smoke hangs in the hole you just made, and you drag a trail of it out the other side
    smokeBurst(cx, cy, Math.min(10, 3 + (hard * 0.03) | 0), r * 0.5, f.vx, f.vy, 22); // blown out the far side
    f.smokeT = 30;
  }
  if (hard > 60) {
    hitstop = Math.max(hitstop, 3); Sfx.boom(clamp(hard / 400, 0.2, 0.7));
    shatterGlass(cx, cy, r * 2.2);
    addRing(cx, cy, r * 0.5, r * 1.8, 12, '255,240,220', 3);
  }
}
const crustBelow = f => rectHas(f.x - 12, f.y - 4, f.x + 12, f.y + 40, HELLCRUST);
const crustAbove = f => rectHas(f.x - 12, f.y - f.h - 44, f.x + 12, f.y - f.h + 4, HELLCRUST);
// bursting back up out of hell: a shaft through the crust into the deep rock above
function hellBreachUp(f) {
  const gx = Math.floor(f.x / CELL), gy0 = Math.floor((f.y - f.h) / CELL) + 2;
  for (let y = gy0; y > HELL_CRUST - 30 && y > 0; y--) {
    const w = 13 + Math.sin(y * 0.7) * 2 + Math.random() * 2;
    for (let x = Math.floor(gx - w); x <= gx + w; x++) {
      const i = y * GW + WX(x), m = grid[i]; if (!m || m === BEDROCK) continue;
      if (Math.random() < 0.06) spawnDebris(x * CELL + 2, y * CELL + 2, m, shade[i], rand(-6, 6), rand(-4, 8), false, CELL * rand(1, 2.2));
      grid[i] = 0; dmg[i] = 0; paint(i);
    }
  }
  terrainDirty = true; structDirty = true;
  for (let k = 0; k < 70; k++) addAura(f.x + rand(-30, 30), f.y - rand(0, 160), rand(-3, 3), -rand(6, 20), rand(20, 40), Math.random() < 0.5 ? '255,170,50' : '255,70,20', rand(8, 16));
  addFlash(f.x, f.y - 100, 420, 16, '255,110,40'); shakeAt(20, f.x, f.y); camKick = Math.max(camKick, 0.12); impactT = Math.max(impactT, 2); impactAt = [f.x, f.y - 60];
  envSfx(f.x, f.y, () => { Sfx.boom(1); Sfx.rumble(0.8); });
  superFx = { f, t: 0, name: 'BACK FROM HELL', col: '255,140,60' };
  f.vy = Math.min(f.vy, -24); f.onGround = false;
}
function hellBreach(f) {
  const gx = Math.floor(f.x / CELL), gy0 = Math.floor(f.y / CELL) - 2;
  for (let y = gy0; y < HELL_CEIL + 50 && y < GH; y++) {
    const w = 15 + Math.sin(y * 0.7) * 2 + Math.random() * 2;
    for (let x = Math.floor(gx - w); x <= gx + w; x++) {
      const i = y * GW + WX(x), m = grid[i]; if (!m || m === BEDROCK) continue;
      if (Math.random() < 0.06) spawnDebris(x * CELL + 2, y * CELL + 2, m, shade[i], rand(-6, 6), rand(-8, 4), false, CELL * rand(1, 2.2));
      grid[i] = 0; dmg[i] = 0; paint(i);
    }
  }
  terrainDirty = true; structDirty = true;
  for (let k = 0; k < 110; k++) addAura(f.x + rand(-50, 50), f.y + rand(0, 260), rand(-4, 4), -rand(8, 28), rand(24, 50), Math.random() < 0.5 ? '255,170,50' : '255,70,20', rand(8, 20));
  addFlash(f.x, f.y + 100, 520, 18, '255,90,30'); addRing(f.x, f.y, 20, 360, 26, '255,140,60', 7);
  shakeAt(24, f.x, f.y); camKick = Math.max(camKick, 0.16); impactT = Math.max(impactT, 3);
  envSfx(f.x, f.y, () => { Sfx.boom(1); Sfx.rumble(1); Sfx.fire(); });
  superFx = { f, t: 0, name: 'WELCOME TO HELL', col: '255,80,30' };
  f.vy = Math.max(f.vy, 22); f.onGround = false;
  roundStats.hell = (roundStats.hell || 0) + 1;
}
function slamGround(f) {
  if (f.vy > 24 && crustBelow(f)) { hellBreach(f); return; } // straight through the floor of the world
  const sp = f.vy, r = (5 + sp * 0.4) * CELL, P = 3.5 + Math.max(0, sp - 16) * 0.1; // a hard enough spike tears straight through steel
  const a = carve(f.x, f.y + 4, r, P, { vx: f.vx * 0.3, vy: -sp * 0.2, debris: 0.4, out: 4 + sp * 0.25, settle: 0.85 });
  carveRect(f.x - f.w / 2, f.y - f.h, f.x + f.w / 2, f.y + 2, P, 0.2, 0, -3);
  f.vy *= 0.35;
  f.slams = (f.slams || 0) + 1; // the first crater of a launch hurts; bounces after it hurt half as much
  if (f.state === 'launched') hurtEnv(f, (2 + sp * 0.15 + sp * sp * 0.01) * (f.slams > 1 ? 0.5 : 1));
  else heroLandingFx(f, sp); // a deliberate meteor impact: all the spectacle, none of the damage
  impactFx(f.x, f.y, clamp(sp / 35, 0.2, 1), r);
}
function moveBody(f) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(f.vx), Math.abs(f.vy)) / 3));
  const wasGround = f.onGround;
  f.onGround = false;
  for (let i = 0; i < n; i++) {
    const dx = f.vx / n;
    if (dx !== 0) {
      f.x += dx;
      if (bodySolid(f)) {
        if (plowing(f) && Math.abs(f.vx) > PLOW) {
          plowX(f, Math.sign(dx));
          if (bodySolid(f)) { f.x -= dx; wallBounce(f, 'x'); }
        } else if (f.state !== 'launched' && tryStep(f, wasGround ? 4 : 2)) {
          // stepped up a ledge / onto rubble
        } else if (f.state !== 'launched' && shoveLoose(f, f.vx, f.vy)) {
          // waded through loose rubble
        } else {
          f.x -= dx;
          f.vx = (f.state === 'launched' && Math.abs(f.vx) > 3) ? -f.vx * 0.3 : 0;
        }
      }
    }
    const dy = f.vy / n;
    if (dy !== 0) {
      f.y += dy;
      if (bodySolid(f)) {
        if (f.state === 'dive' && dy > 0) { f.y -= dy; diveLand(f); }
        else if (plowing(f) && Math.abs(f.vy) > PLOW) {
          if (dy > 0) slamGround(f); else if (!plowUpHell(f)) plowUp(f);
          for (let k = 0; k < 3 && dy < 0 && bodySolid(f) && Math.abs(f.vy) > 13; k++) plowUp(f, 2); // fast enough: punch on through
          if (bodySolid(f)) { f.y -= dy; wallBounce(f, 'y'); }
        } else if (dy < 0 && f.state !== 'launched' && shoveLoose(f, f.vx, f.vy)) {
          // burst up through loose rubble overhead
        } else {
          f.y -= dy;
          if (dy > 0) {
            for (let k = 0; k < 4; k++) { f.y += 1; if (bodySolid(f)) { f.y -= 1; break; } }
            f.onGround = true;
            const imp = f.vy;
            if (f.state === 'launched' && imp > 4) f.vy = -imp * 0.3;
            else f.vy = 0;
          } else f.vy = 0;
        }
      }
    }
  }
  if (!f.onGround) f.onGround = f.vy >= 0 && rectSolid(f.x - f.w / 2 + 2, f.y, f.x + f.w / 2 - 2, f.y + 1.5);
}
function separateFighters() {
  const [a, b] = fighters;
  if (a.state === 'launched' || b.state === 'launched' || a.state === 'dodge' || b.state === 'dodge') return; // you can roll through people
  const ra = hurtRect(a), rb = hurtRect(b);
  if (!overlap(ra, rb)) return;
  const ov = Math.min(ra[2], rb[2]) - Math.max(ra[0], rb[0]);
  const dir = a.x < b.x ? -1 : a.x > b.x ? 1 : (Math.random() < 0.5 ? -1 : 1);
  const push = ov / 2 + 0.1;
  a.x += dir * push; if (bodySolid(a)) a.x -= dir * push;
  b.x -= dir * push; if (bodySolid(b)) b.x += dir * push;
}

// ---------------------------------------------------------------- effects
let shake = 0, flashA = 0, impactT = 0, hitstop = 0, slowmo = 0, camKick = 0, superFx = null, impactAt = null, musicHeat = 0, camRoll = 0;
const rollKick = v => { camRoll = clamp(camRoll + (Math.random() < 0.5 ? -v : v), -0.08, 0.08); };
// the world-to-screen transform, including the brief roll on big impacts
function worldXf(z, sx, sy) {
  const c = Math.cos(camRoll), sn = Math.sin(camRoll), a = z * c, b = z * sn, cc = -z * sn, d = z * c;
  ctx.setTransform(a, b, cc, d, VW / 2 + sx - (a * cam.x + cc * cam.y), VH / 2 + sy - (b * cam.x + d * cam.y));
}
const addShake = v => { shake = Math.max(shake, v); };
// environmental shake: full strength near a fighter, fading to a faint rumble far away
let envLoad = 0;
function envSfx(x, y, fn) {
  let d = Infinity; for (const f of fighters) d = Math.min(d, Math.hypot(f.x - x, f.y - 30 - y));
  const k = clamp(1.2 - d / 1500, 0.05, 1), duck = 1 / (1 + envLoad * 0.45);
  envLoad = Math.min(12, envLoad + 1);
  const prev = Sfx.getK(); Sfx.setK(Math.min(prev, k * k * duck));
  try { return fn(); } finally { Sfx.setK(prev); }
}
// loudness that follows the size of the event
function withGain(g, fn) { const prev = Sfx.getK(); Sfx.setK(prev * g); try { return fn(); } finally { Sfx.setK(prev); } }
function shakeAt(v, x, y) {
  let d = Infinity; for (const f of fighters) d = Math.min(d, Math.hypot(f.x - x, f.y - 30 - y));
  const k = clamp(1.2 - d / 1250, 0.04, 1);
  addShake(v * k * k);
}
function puff(x, y, n) { for (let i = 0; i < n; i++) addDust(x + rand(-14, 14), y - rand(0, 8), rand(-2.5, 2.5), rand(-1.5, 0), rand(6, 14), rand(24, 44), '200,190,175'); }
function hitFx(x, y, p, dir, aura) {
  const n = 6 + p * 34;
  for (let i = 0; i < n; i++) {
    const a = (dir > 0 ? 0 : Math.PI) + rand(-1, 1) * (0.6 + (1 - p) * 0.8), s = rand(4, 8 + 18 * p);
    addSpark(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(8, 16), i % 3 ? '255,230,160' : aura);
  }
  addRing(x, y, 6, 30 + 130 * p, 12 + 8 * p, '255,255,255', 3 + 6 * p);
  if (p > 0.4) addRing(x, y, 4, 60 + 220 * p, 18 + 10 * p, aura, 2 + 4 * p);
  addFlash(x, y, 50 + 170 * p, 8 + 6 * p, '255,240,210');
  addShake(2 + p * 16);
  camKick = Math.max(camKick, p * 0.1);
  if (p > 0.5) flashA = Math.max(flashA, 0.28 * p);
  if (p > 0.6) shatterGlass(x, y, 60 + 120 * p);
  if (p > 0.82) impactT = 4;
  Sfx.hit(p);
}
function impactFx(x, y, p, r) {
  addRing(x, y, r * 0.4, r * 2.4, 16 + 10 * p, '255,230,190', 3 + 5 * p);
  addFlash(x, y - 10, r * 1.6, 10, '255,220,170');
  for (let i = 0; i < 10 + 25 * p; i++) addDust(x + rand(-r, r), y - rand(0, r * 0.6), rand(-6, 6) * p, rand(-4, -0.5) * p, rand(12, 30), rand(40, 90), '170,150,130');
  shatterGlass(x, y - 10, r * 2.5 + 40 * p);
  smokeBurst(x, y - r * 0.3, 3 + (5 * p) | 0, r * 0.6, 0, -3, 18 + 18 * p);
  addShake(4 + 14 * p);
  hitstop = Math.max(hitstop, Math.round(3 + 5 * p));
  if (p > 0.7) flashA = Math.max(flashA, 0.2);
  Sfx.boom(p);
}
function chargeFx(f) {
  const c = f.charge;
  if (f.t % 2 === 0) addAura(f.x + rand(-16, 16), f.y - rand(0, 60), rand(-0.5, 0.5), -rand(1, 3 + 3 * c), rand(14, 24), f.skin.aura, rand(3, 5 + 4 * c));
  if (c > 0.5 && f.onGround && f.t % 3 === 0) {
    const x = f.x + rand(-80, 80) * c;
    let m = DIRT;
    const gx = (x / CELL) | 0, gy = ((f.y + 2) / CELL) | 0;
    if (gy >= 0 && gy < GH && grid[gy * GW + WX(gx)]) m = grid[gy * GW + WX(gx)];
    if (m !== BEDROCK) spawnDebris(x, f.y - 3, m, 0, rand(-0.4, 0.4), -rand(2, 6) * c, true);
  }
  if (c >= 1) {
    addShake(1.5);
    if (!f.fullFlash) { f.fullFlash = true; addRing(f.x, f.y - 30, 10, 90, 16, f.skin.aura, 4); addFlash(f.x, f.y - 30, 90, 10, f.skin.aura); Sfx.charged(); }
  }
}

// ================================================================== WATER
// Cellular water: each cell falls, slides diagonally, and spreads sideways. Not solid: fighters wade and swim
// through it. Explosions spray it into droplets, which rain back down and pool again.
const water = new Uint8Array(N), wdir = new Int8Array(N), wseen = new Uint32Array(N);
let waterList = [], wStamp = 0;
const MAX_WATER = 48000;
const wstill = new Uint8Array(N);
let waterCount = 0;
const rubbleActive = new Set();
const wakeRubble = i => { for (const n of [i - GW, i - GW - 1, i - GW + 1, i - 1, i + 1]) if (n >= 0 && n < N && loose[n] && grid[n]) rubbleActive.add(n); };
function updateRubble() {
  if (!rubbleActive.size) return;
  let budget = 2500;
  const moved = [];
  for (const i of rubbleActive) {
    if (--budget <= 0) break;
    rubbleActive.delete(i);
    if (!grid[i] || !loose[i]) continue;
    const y = (i / GW) | 0, x = i - y * GW; if (y >= GH - 2) continue;
    const below = i + GW;
    let to = -1;
    if (!grid[below] && !water[below]) to = below; // nothing under it: it drops
    else { // on a slope: it slides off the side that's open
      const d = Math.random() < 0.5 ? -1 : 1;
      for (const dd of [d, -d]) { const sx = WX(x + dd), side = y * GW + sx, diag = (y + 1) * GW + sx; if (!grid[side] && !grid[diag] && !water[diag]) { to = diag; break; } }
    }
    if (to < 0) continue; // at rest
    grid[to] = grid[i]; shade[to] = shade[i]; dmg[to] = dmg[i]; loose[to] = 1; stain[to] = stain[i];
    grid[i] = 0; dmg[i] = 0; loose[i] = 0; stain[i] = 0;
    paint(i); paint(to); moved.push(to, i);
  }
  for (let k = 0; k < moved.length; k += 2) { rubbleActive.add(moved[k]); wakeRubble(moved[k + 1]); }
  if (moved.length) terrainDirty = true;
}
function wakeAround(i) {
  wakeRubble(i);
  for (const n of [i - GW, i - GW - 1, i - GW + 1, i - 1, i + 1, i]) if (n >= 0 && n < N && water[n] === 2) { water[n] = 1; wstill[n] = 0; waterList.push(n); }
}
const wCanvas = document.createElement('canvas');
wCanvas.width = GW; wCanvas.height = GH;
const wctx = wCanvas.getContext('2d');
const wImg = wctx.createImageData(GW, GH), wData = wImg.data;
let waterDirty = false;
function paintWater(i) {
  if (i < 0 || i >= N) return;
  const o = i * 4, ry = (i / GW) | 0;
  blkD[((ry / BS) | 0) * BW + (((i - ry * GW) / BS) | 0)] = 1;
  if (ry < wDY0) wDY0 = ry; if (ry > wDY1) wDY1 = ry;
  if (!water[i]) { wData[o + 3] = 0; return; }
  const surface = i >= GW && !water[i - GW] && !grid[i - GW];
  if (ry >= HELL_CEIL) { // lava
    if (surface) { wData[o] = 255; wData[o + 1] = 214; wData[o + 2] = 110; wData[o + 3] = 255; }
    else { const k = (i * 2654435761 >>> 29); wData[o] = 230 + k * 3; wData[o + 1] = 70 + k * 10; wData[o + 2] = 16; wData[o + 3] = 245; }
    return;
  }
  if (surface) { wData[o] = 150; wData[o + 1] = 210; wData[o + 2] = 255; wData[o + 3] = 235; }
  else { wData[o] = 38; wData[o + 1] = 110; wData[o + 2] = 205; wData[o + 3] = 165; }
}
function addWater(gx, gy) {
  gx = WX(gx);
  if (gy < 0 || gy >= GH) return false;
  const i = gy * GW + gx;
  if (grid[i] || water[i] || waterCount >= MAX_WATER) return false;
  water[i] = 1; wstill[i] = 0; waterCount++; wdir[i] = Math.random() < 0.5 ? 1 : -1; waterList.push(i);
  paintWater(i); paintWater(i + GW); waterDirty = true;
  return true;
}
function removeWaterAt(i) { if (!water[i]) return; water[i] = 0; waterCount--; paintWater(i); paintWater(i + GW); waterDirty = true; wakeAround(i); }
// something solid now occupies this cell: push its water up out of the way
function displaceWater(i) {
  if (!water[i]) return;
  removeWaterAt(i);
  const gx = i % GW; let gy = (i / GW) | 0;
  for (let k = 0; k < 12 && gy > 0; k++) { gy--; if (addWater(gx, gy)) return; }
}
const canFlow = k => k >= 0 && k < N && !grid[k] && !water[k];
function updateWater() {
  if (!waterList.length) return;
  waterList.sort((a, b) => b - a); // bottom rows first
  const out = [], stamp = ++wStamp;
  for (const i of waterList) {
    if (!water[i] || wseen[i] === stamp) continue;
    const x = i % GW;
    let j = i;
    for (let s = 0; s < 3 && canFlow(j + GW); s++) j += GW; // fall
    if (j === i) {
      const d = wdir[i];
      if (x + d > 2 && x + d < GW - 3 && canFlow(i + d) && canFlow(i + GW + d)) j = i + GW + d;        // slide down
      else if (x - d > 2 && x - d < GW - 3 && canFlow(i - d) && canFlow(i + GW - d)) { j = i + GW - d; wdir[i] = -d; }
      else if (Math.random() < 0.6) {                                                                  // spread
        let k = i, xx = x;
        for (let s = 0; s < 3; s++) {
          if (xx + d <= 2 || xx + d >= GW - 3 || !canFlow(k + d)) break;
          k += d; xx += d;
          if (canFlow(k + GW)) break;
        }
        if (k !== i) j = k; else wdir[i] = -d;
      }
    }
    if (j !== i) {
      water[i] = 0; water[j] = 1; wdir[j] = wdir[i]; wstill[j] = 0;
      paintWater(i); paintWater(j); paintWater(i + GW); paintWater(j + GW); paintWater(i - GW); paintWater(j - GW);
      waterDirty = true;
      wakeAround(i); // whatever was resting on / beside it can flow now
    } else if (++wstill[i] > 24) { water[i] = 2; continue; } // settled: sleep
    wseen[j] = stamp; out.push(j);
  }
  waterList = out;
}
function spawnDrop(x, y, vx, vy) { if (parts.length < MAXP + 1400) parts.push({ k: 9, x, y, vx, vy, life: 260 }); }
// turn water cells in a radius into flying droplets
function splashWater(cx, cy, r, vx, vy, maxN) {
  const gx0 = Math.floor((cx - r) / CELL), gx1 = Math.floor((cx + r) / CELL);
  const gy0 = Math.max(0, ((cy - r) / CELL) | 0), gy1 = Math.min(GH - 1, ((cy + r) / CELL) | 0);
  let n = 0;
  for (let y = gy0; y <= gy1 && n < maxN; y++) for (let x = gx0; x <= gx1 && n < maxN; x++) {
    const i = y * GW + WX(x);
    if (!water[i]) continue;
    const px = x * CELL + 2 - cx, py = y * CELL + 2 - cy, d = Math.hypot(px, py);
    if (d > r) continue;
    removeWaterAt(i); n++;
    spawnDrop(x * CELL + 2, y * CELL + 2, vx + px / (d || 1) * rand(1, 5), vy + py / (d || 1) * rand(1, 4) - rand(1, 4));
  }
  if (n > 8) Sfx.splash(Math.min(1, n / 120));
  return n;
}
// fraction of a fighter's body that's under water
function wetness(f) {
  let n = 0, t = 0;
  for (let y = f.y - f.h + 4; y < f.y; y += 8) for (let x = f.x - 8; x <= f.x + 8; x += 8) {
    t++; const gx = (x / CELL) | 0, gy = (y / CELL) | 0;
    if (gy >= 0 && gy < GH && water[gy * GW + WX(gx)]) n++;
  }
  return n / t;
}

// ================================================================== HAZARDS
// Lingering things specials leave in the world: flame walls, updrafts, geysers, tidal waves, rising walls.
const hazards = [];
function groundBelow(x, y0, maxD) {
  for (let y = Math.max(0, y0); y < y0 + (maxD || 500); y += CELL) if (solidPt(x, y)) return y;
  return null;
}
function updateHazards() {
  for (let i = hazards.length - 1; i >= 0; i--) {
    const H = hazards[i];
    H.t++;
    const o = other(H.owner);
    if (H.type === 'launcher') {
      const st = H.style;
      if (H.t < H.delay) { // telegraph: the spot glows / crackles / cracks
        if (H.t % 2 === 0) {
          if (st === 'fire') { addAura(H.x + rand(-40, 40), H.y - 3, rand(-0.5, 0.5), -rand(1, 3), 18, Math.random() < 0.5 ? '255,140,40' : '255,80,20', rand(5, 10)); addDust(H.x + rand(-30, 30), H.y - 4, 0, -rand(1, 2), rand(8, 14), 30, '90,70,60'); }
          else if (st === 'bolt') { addSpark(H.x + rand(-40, 40), H.y - rand(0, 20), rand(-3, 3), -rand(1, 5), 10, '200,230,255'); if (H.t % 6 === 0) addRing(H.x, H.y - 4, 50, 10, 8, '180,210,255', 2); }
          else { addDust(H.x + rand(-40, 40), H.y - 3, rand(-1, 1), -rand(0.5, 2), rand(8, 14), 30, '160,140,110'); if (H.t % 6 === 0) spawnDebris(H.x + rand(-30, 30), H.y - 4, STONE, 0, rand(-1, 1), -rand(2, 5)); }
        }
        if (H.t === 1) crackBurst(H.x, H.y + 4, 12, 1.6);
        addShake(0.8 + H.t * 0.05);
      } else if (H.t === H.delay) {
        const hitIt = canHit(o) && Math.abs(o.x - H.x) < 62 && o.y > H.y - 700 && o.y < H.y + 30;
        if (st === 'fire') {
          for (let yy = H.y + 8; yy > H.y - 420; yy -= 24) carve(H.x, yy, 22, 2.2, { debris: 0.4, out: 5, frag: 0.4, push: [rand(-3, 3), -16], scorch: true });
          for (let k = 0; k < 120; k++) addAura(H.x + rand(-26, 26), H.y - rand(0, 40), rand(-3, 3), -rand(10, 26), rand(26, 50), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(8, 18));
          for (let k = 0; k < 40; k++) addSpark(H.x + rand(-20, 20), H.y, rand(-6, 6), -rand(8, 24), rand(20, 40), '255,210,100');
          addFlash(H.x, H.y - 80, 240, 14, '255,130,40'); smokeBurst(H.x, H.y - 40, 10, 40, 0, -6, 50); Sfx.blast(1); Sfx.fire();
          if (hitIt) { applyHit(H.owner, o, { dmg: 70, kbx: Math.sign(o.x - H.x) * 3, kby: -31, hs: 10, stun: 30, gb: true, proj: true }, o.x, o.y - 30); o.burn = Math.max(o.burn || 0, 180); }
        } else if (st === 'bolt') {
          for (let k = 0; k < 4; k++) lightning(H.x + rand(-60, 60), H.y - 1500, H.x + rand(-12, 12), H.y - 4, k % 2 ? '255,255,255' : '170,210,255');
          carve(H.x, H.y, 42, 2.6, { debris: 0.5, out: 8, frag: 0.5, push: [0, -14], scorch: true });
          for (let k = 0; k < 6; k++) crackWalk(H.x / CELL, (H.y + 6) / CELL, rand(0, 6.28), 25, 0, true);
          addFlash(H.x, H.y - 200, 400, 14, '200,225,255'); flashA = Math.max(flashA, 0.6); shatterGlass(H.x, H.y - 100, 300);
          Sfx.thunder(); Sfx.boom(0.8);
          if (hitIt) applyHit(H.owner, o, { dmg: 75, kbx: Math.sign(o.x - H.x) * 3, kby: -31, hs: 12, stun: 30, gb: true, proj: true }, o.x, o.y - 30);
        } else { // earth pillar: launch them, then the pillar keeps rising and stays
          if (hitIt) applyHit(H.owner, o, { dmg: 65, kbx: Math.sign(o.x - H.x) * 3, kby: -31, hs: 10, stun: 30, gb: true, proj: true }, o.x, o.y - 30);
          hazards.push({ type: 'wallrise', owner: H.owner, gx: Math.floor(H.x / CELL) - 5, gy: Math.floor(H.y / CELL), w: 11, h: 46, built: 0, t: 0, dur: 24 });
          for (let k = 0; k < 30; k++) addDust(H.x + rand(-50, 50), H.y - rand(0, 20), rand(-5, 5), -rand(2, 7), rand(14, 26), 60, '160,140,110');
          Sfx.rock(1); Sfx.rumble(0.8);
        }
        addRing(H.x, H.y, 10, 160, 16, st === 'fire' ? '255,170,80' : st === 'bolt' ? '200,230,255' : '200,180,150', 5);
        addRing(H.x, H.y, 20, 320, 26, '255,255,255', 3);
        addShake(12); hitstop = Math.max(hitstop, hsAmount(6));
        impactT = Math.max(impactT, 2); camKick = Math.max(camKick, 0.12); shakeAt(18, H.x, H.y);
      } else if (st === 'fire' && H.t < H.delay + 30 && H.t % 2 === 0) { // the column keeps belching fire
        for (let k = 0; k < 6; k++) addAura(H.x + rand(-18, 18), H.y - rand(0, 20), rand(-2, 2), -rand(8, 18), rand(20, 36), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(6, 14));
      }
    } else if (H.type === 'barrage') {
      const f = H.owner;
      if (H.t % 5 === 1 && H.n > 0 && !f.ko && f.state !== 'launched') {
        H.n--;
        let [ux, uy] = blastDirOf(f);
        const a = Math.atan2(uy, ux) + rand(-0.2, 0.2); ux = Math.cos(a); uy = Math.sin(a);
        if (Math.abs(ux) > 0.05) f.facing = ux > 0 ? 1 : -1;
        const x = f.x + ux * 30, y = f.y - 34 + uy * 30;
        projs.push({ x, y, vx: ux * 16, vy: uy * 16, r: 17, c: 0.45, owner: f, life: 120, col: '255,140,40', drill: 0, elem: 'fire', kind: 'ball', dm: 0.42, rMul: 0.75 });
        f.vx -= ux * 1.5; if (!f.onGround) f.vy -= uy * 0.8;
        addFlash(x, y, 80, 8, '255,150,50'); addRing(x, y, 6, 40, 8, '255,220,150', 2); addShake(2.5); Sfx.blast(0.4);
      }
      if (H.n <= 0 || f.ko) H.t = H.dur;
    } else if (H.type === 'flame') {
      for (const pt of H.pts) {
        if (pt.dead) continue;
        const gi = Math.floor((pt[1] - 6) / CELL) * GW + WX(Math.floor(pt[0] / CELL));
        if (water[gi] || water[gi + GW]) { // water douses it: steam
          splashWater(pt[0], pt[1] - 6, 14, 0, -2, 20);
          for (let k = 0; k < 4; k++) addDust(pt[0] + rand(-8, 8), pt[1] - rand(4, 20), rand(-1, 1), -rand(1, 2), rand(10, 18), 50, '235,240,245');
          pt.dead = true; continue;
        }
        if (Math.random() < 0.02) igniteArea(pt[0], pt[1] - 6, 10, 0.3);
        if (Math.random() < 0.55) addAura(pt[0] + rand(-8, 8), pt[1] - rand(0, 6), rand(-0.5, 0.5), -rand(1.5, 4.5), rand(16, 32), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(4, 10));
        if (Math.random() < 0.08) addSpark(pt[0], pt[1] - 8, rand(-2, 2), -rand(3, 7), 20, '255,210,100');
        if (H.t % 12 === 0 && Math.random() < 0.3) carve(pt[0], pt[1] - 6, 8, 0.75, { debris: 0.4, out: 1, frag: 0, cracks: false }); // wood and glass burn away
        if (canHit(o) && Math.abs(o.x - pt[0]) < 14 && o.y >= pt[1] - 70 && o.y <= pt[1] + 8 && frame - (o.flameHitT || -99) > 15) {
          o.flameHitT = frame; o.burn = Math.max(o.burn || 0, 100);
          applyHit(H.owner, o, { dmg: 12, kbx: 0, kby: -5, hs: 2, stun: 10, proj: true }, o.x, o.y - 20);
        }
      }
      if (H.t % 25 === 0) Sfx.fire();
    } else if (H.type === 'galeblade') {
      const px = H.x, py = H.y; H.x += H.ux * H.sp; H.y += H.uy * H.sp;
      H.trail.push([H.x, H.y]); if (H.trail.length > 8) H.trail.shift();
      const nx = -H.uy, ny = H.ux, steps = Math.ceil(H.sp / 2);
      let cut = 0;
      for (let k = 0; k <= steps; k++) { // a slice 3 cells thick along the flight path
        const cx = px + (H.x - px) * k / steps, cy = py + (H.y - py) * k / steps;
        for (const o2 of [-4, 0, 4]) {
          const x = cx + nx * o2, y = cy + ny * o2, gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
          if (gy < 0 || gy >= GH) continue;
          const i = gy * GW + WX(gx), m = grid[i];
          if (m && m !== BEDROCK && m !== HELLCRUST) { if (Math.random() < 0.18) spawnDebris(x, y, m, shade[i], H.ux * rand(2, 8), H.uy * rand(2, 8) - rand(0, 2), false, CELL); grid[i] = 0; dmg[i] = 0; paint(i); cut++; }
          if (back[i] || prop[i]) { back[i] = back[i] ? D_RUIN : 0; prop[i] = 0; paintDeco(i); decoDirty = true; }
        }
      }
      if (cut) { terrainDirty = true; structDirty = true; if (H.t % 3 === 0) { addShake(2.5); Sfx.metal(0.35); } for (let k = 0; k < 3; k++) addSpark(H.x, H.y, -H.ux * rand(2, 8) + rand(-3, 3), -H.uy * rand(2, 8) + rand(-3, 3), rand(8, 16), '220,255,245'); }
      shatterGlass(H.x, H.y, 60);
      const near = (x, y, r) => { const dx = x - H.x, dy = y - H.y, along = dx * H.ux + dy * H.uy, side = dx * nx + dy * ny; return along > -H.sp - 10 && along < 10 && Math.abs(side) < r; };
      if (!H.hit && canHit(o) && near(o.x, o.y - 30, H.L * 0.5) && H.ultH) { H.hit = true; ultHit(H.ultH, o, 0.1, H.ux * 20, H.uy * 20 - 6, o.x, o.y - 30); addText('SLICED', o.x, o.y - 90, '220,255,245'); }
      if (!H.ultH && !H.hit && canHit(o) && near(o.x, o.y - 30, H.L * 0.5)) { H.hit = true; applyHit(H.owner, o, { dmg: 140, kbx: H.ux * 22, kby: H.uy * 22 - 7, hs: 12, stun: 34, gb: true, proj: true }, o.x, o.y - 30); addText('SLICED', o.x, o.y - 90, '220,255,245'); }
      for (const cv of civs) if (cv.alive && near(cv.x, cv.y - cv.h / 2, H.L * 0.5)) { killCiv(cv, H.ux * 10, H.uy * 10 - 3, 52); }
      for (const b of bodies) if (b.M > 0 && !b.held && Math.hypot(b.x - H.x, b.y - H.y) < b.rad + 30) { const li = bodyLocal(b, H.x, H.y, Math.cos(b.a), Math.sin(b.a)); if (li >= 0 && b.data[li] && b.M > 60 && frame - (b.cutT || -99) > 20) { b.cutT = frame; if (b.vehicle) splitVehicle(b, H.x, H.y, 26); else splitBody(b, H.x, H.y, 14); } }
      if (H.t % 4 === 0) Sfx.whoosh(0.4);
    } else if (H.type === 'ult') {
      const T = H.t - H.delay, f = H.owner, ox = f.x, oy = f.y - 34;
      if (f.ko) { H.t = H.dur; } else
      if (H.t < H.delay) { // gathering power at the caster
        for (let k = 0; k < 3; k++) { const a = rand(0, 6.28), r = rand(60, 120); addAura(ox + Math.cos(a) * r, oy + Math.sin(a) * r, -Math.cos(a) * 6, -Math.sin(a) * 6, 14, H.col, rand(4, 8)); }
        f.vx *= 0.8; if (!f.onGround) f.vy *= 0.8;
        if (H.t === 2) Sfx.charged();
      } else if (H.kind === 'IGNIS') { // SOLAR LANCE: a colossal, steerable beam out of the caster's hands
        if (T <= 80) {
          const [tx, ty] = ultAim(f), want = Math.atan2(ty, tx), d = ((want - H.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          H.ang += clamp(d, -0.035, 0.035); H.ux = Math.cos(H.ang); H.uy = Math.sin(H.ang);
          const sx = ox + H.ux * 34, sy = oy + H.uy * 34, L = 1400; H.bx = sx; H.by = sy; H.ex = sx + H.ux * L; H.ey = sy + H.uy * L;
          if (T % 3 === 0) for (let dd = 50; dd < L; dd += 40) carve(sx + H.ux * dd, sy + H.uy * dd, 38, 5.4, { push: [H.ux * 8, H.uy * 8], debris: 0.4, out: 5, frag: 0.4, settle: 0.6, scorch: true, cracks: false });
          if (T % 3 === 0) { shatterGlass(sx + H.ux * 600, sy + H.uy * 600, 600); igniteArea(sx + H.ux * rand(100, L), sy + H.uy * rand(100, L), 40, 0.1); }
          f.vx = -H.ux * 1.5; f.vy = f.onGround ? f.vy : Math.min(f.vy, 0.5) * 0.5; // braced against the recoil
          addShake(5); if (T % 7 === 0) envSfx(ox, oy, () => { Sfx.blast(1); Sfx.rumble(0.5); });
          if (T === 0) { flashA = Math.max(flashA, 0.5); impactT = Math.max(impactT, 2); impactAt = [sx, sy]; rollKick(0.05); camKick = Math.max(camKick, 0.16); }
          if (canHit(o) && segD(o.x, o.y - 30, sx, sy, H.ex, H.ey) < 64) ultHit(H, o, 0.25, H.ux * 24, H.uy * 24 - 6, o.x, o.y - 30);
        }
      } else if (H.kind === 'TEMPEST') { // JUDGMENT BOLT: lance after lance of lightning from the hands, each one re-aimed
        if (T >= 0 && T <= 63 && T % 9 === 0) {
          const k = T / 9, last = k === 7, [ux, uy] = ultAim(f), a = Math.atan2(uy, ux) + (last ? 0 : rand(-0.05, 0.05));
          const sx = ox + Math.cos(a) * 30, sy = oy + Math.sin(a) * 30, L = 1600, ex = sx + Math.cos(a) * L, ey = sy + Math.sin(a) * L;
          for (let j = 0; j < (last ? 5 : 3); j++) lightning(sx, sy, ex, ey, j % 2 ? '255,255,255' : '170,210,255');
          for (let dd = 40; dd < L; dd += 30) carve(sx + Math.cos(a) * dd, sy + Math.sin(a) * dd, last ? 26 : 14, last ? 4.6 : 3.6, { debris: 0.3, out: 3, frag: 0.2, scorch: true, cracks: false });
          if (last) { carve(ex, ey, 80, 5, { debris: 0.5, out: 8, frag: 0.5, scorch: true }); addShockwave(sx + Math.cos(a) * 400, sy + Math.sin(a) * 400, 600, 1); impactT = Math.max(impactT, 3); impactAt = [sx, sy]; rollKick(0.05); }
          shatterGlass(sx + Math.cos(a) * 500, sy + Math.sin(a) * 500, 500); igniteArea(ex, ey, 40, 0.1);
          addFlash(sx, sy, last ? 600 : 300, 10, '200,225,255'); flashA = Math.max(flashA, last ? 0.55 : 0.25); addShake(last ? 16 : 7);
          f.vx -= Math.cos(a) * 2; envSfx(sx, sy, () => { Sfx.thunder(); if (last) Sfx.boom(1); });
          if (canHit(o) && segD(o.x, o.y - 30, sx, sy, ex, ey) < (last ? 70 : 46)) ultHit(H, o, last ? 0.1 : 0.05, Math.cos(a) * 14, Math.sin(a) * 14 - 6, o.x, o.y - 30);
        }
      } else if (H.kind === 'KAEN') { // HELLFIRE PILLAR: slam the ground, and a chain of fire pillars erupts outward from the caster
        if (T === 0) { addShockwave(ox, f.y, 420, 0.8); crackBurst(ox, f.y + 4, 30, 2); shakeAt(14, ox, f.y); envSfx(ox, f.y, () => { Sfx.boom(0.9); Sfx.rumble(1); }); }
        if (T >= 0 && T <= 60 && T % 6 === 0) {
          const k = T / 6, px = ox + H.dir * (80 + k * 85);
          let gy = f.y; { const gx = WX(Math.floor(px / CELL)); for (let y = Math.max(30, Math.floor((f.y - 30) / CELL)); y < GH - 5; y++) if (grid[y * GW + gx]) { gy = y * CELL; break; } } // erupts along the caster's own ground level
          H.pillars.push({ x: px, gy, t0: H.t });
          for (let yy = gy + 30; yy > gy - 700; yy -= 30) carve(px, yy, 46, 4.4, { push: [rand(-3, 3), -16], debris: 0.4, out: 6, frag: 0.5, scorch: true, cracks: false });
          igniteArea(px, gy - 40, 110, 0.1); shatterGlass(px, gy - 200, 260);
          for (let j = 0; j < 40; j++) addAura(px + rand(-50, 50), gy - rand(0, 40), rand(-2, 2), -rand(12, 30), rand(26, 48), Math.random() < 0.5 ? '255,170,50' : '255,70,20', rand(10, 22));
          addShake(9); rollKick(0.02); envSfx(px, gy, () => { Sfx.boom(0.8); Sfx.fire(); });
          if (k === 10) { impactT = Math.max(impactT, 2); impactAt = [px, gy - 60]; }
          if (canHit(o) && Math.abs(nearX(px, o.x) - o.x) < 75 && o.y > gy - 800 && o.y < gy + 50) { if (ultHit(H, o, 0.25, H.dir * 4, -32, o.x, o.y - 30)) o.burn = Math.max(o.burn || 0, 300); }
        }
        for (const P of H.pillars) if (H.t - P.t0 < 26 && (H.t - P.t0) % 2 === 0) for (let j = 0; j < 5; j++) addAura(P.x + rand(-40, 40), P.gy - rand(0, 30), rand(-2, 2), -rand(12, 26), rand(22, 40), Math.random() < 0.5 ? '255,170,50' : '255,70,20', rand(8, 18));
      } else if (H.kind === 'MIZU') { // LEVIATHAN: a colossal tsunami surges out from the caster
        if (T === 0) {
          const g = groundBelow(ox + H.dir * 60, f.y - 120, 400);
          hazards.push({ type: 'wave', owner: f, x: ox + H.dir * 60, y: g === null ? f.y : g, dir: H.dir, t: 0, dur: 100, hit: false, big: true, ultH: H });
          splashWater(ox, f.y, 160, 0, -14, 200); envSfx(ox, f.y, () => { Sfx.boom(0.8); Sfx.splash(1); Sfx.rumble(0.8); });
          impactT = Math.max(impactT, 2); impactAt = [ox, oy]; rollKick(0.04);
        }
      } else if (H.kind === 'IWA') { // WORLDBREAKER: rip a giant boulder out of the earth and hurl it
        if (T === 0) {
          carve(ox, f.y + 30, 70, 4, { push: [0, -12], debris: 0.6, out: 8, frag: 0.5, cracks: false }); crackBurst(ox, f.y + 4, 30, 2);
          const R = 22, cells = [], cx = Math.floor(ox / CELL), cy = Math.floor((f.y - 150) / CELL);
          carve(ox, f.y - 150, R * CELL + 14, 6, { push: [0, -6], debris: 0.5, out: 6, frag: 0.4, cracks: false }); // room for it as it's torn free
          const tx = f.inp.aimX != null ? f.inp.aimX : o.x, ty = f.inp.aimY != null ? f.inp.aimY : o.y - 30, adx = tx - cx * CELL, ady = ty - cy * CELL, al = Math.hypot(adx, ady) || 1, ux = adx / al, uy = ady / al; // aimed from the boulder itself
          for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const d = Math.hypot(x, y) + Math.sin(Math.atan2(y, x) * 5) * 1.5; if (d <= R) cells.push([cx + x, cy + y, Math.random() < 0.25 ? HELLSTONE : STONE, Math.round(-d * 1.5 + rand(-10, 10))]); }
          const m = makeBodyCells(cells, ux * 34, uy * 34 - 3, H.dir * 0.05, 0, null);
          m.cd = 0; m.crashing = true; m.meteor = H; H.gy = -Infinity; H.rock = m; m.thrownBy = f.idx;
          f.vx -= ux * 6; addShockwave(ox, f.y, 380, 0.7); shakeAt(16, ox, f.y); rollKick(0.04);
          envSfx(ox, f.y, () => { Sfx.rock(1); Sfx.boom(0.7); Sfx.whoosh(1); });
        }
        if (H.rock && H.rock.meteor && T % 2 === 0) for (let k = 0; k < 4; k++) addAura(H.rock.x + rand(-60, 60), H.rock.y + rand(-60, 60), -H.rock.vx * 0.3 + rand(-2, 2), -H.rock.vy * 0.3 + rand(-2, 2), rand(30, 50), Math.random() < 0.5 ? '255,170,50' : '255,70,20', rand(14, 26));
      } else if (H.kind === 'KAZE') { // HEAVEN'S SPLITTER: two volleys of colossal wind blades, fanned out from the caster
        for (const [at, spreads] of [[0, [-0.22, 0, 0.22]], [14, [-0.11, 0.11]]]) if (T === at) {
          const [ux, uy] = ultAim(f), a0 = Math.atan2(uy, ux);
          for (const sp of spreads) { const a = a0 + sp, bx = Math.cos(a), by = Math.sin(a);
            hazards.push({ type: 'galeblade', owner: f, x: ox + bx * 40, y: oy + by * 40, ux: bx, uy: by, L: 340, sp: 38, t: 0, dur: 40, hit: false, trail: [], ultH: H }); }
          f.vx -= ux * 5; addShockwave(ox, oy, 360, 0.7); rollKick(0.03);
          envSfx(ox, oy, () => { Sfx.whoosh(1); Sfx.gust(1); });
        }
      }
    } else if (H.type === 'shock') {
      const r0 = H.r; H.r += 24;
      while (H.gi < H.glass.length && H.glass[H.gi][1] <= H.r) { // windows burst as the wave arrives
        const [i, d, xx, yy] = H.glass[H.gi++];
        if (grid[i] !== GLASS) continue;
        const ux = (xx * CELL - H.x) / (d || 1), uy = (yy * CELL - H.y) / (d || 1), k = 1 - d / H.maxR;
        if (Math.random() < 0.6) spawnDebris(xx * CELL + 2, yy * CELL + 2, GLASS, 0, ux * (3 + 9 * k) + rand(-1, 1), uy * (3 + 9 * k) - rand(0, 2));
        grid[i] = 0; paint(i); terrainDirty = true;
      }
      for (const q of parts) if ((q.k === 0 || q.k === 1) ) { const d = Math.hypot(q.x - H.x, q.y - H.y); if (d > r0 && d <= H.r) { const k = (1 - d / H.maxR) * H.strength * 5; q.vx += (q.x - H.x) / d * k; q.vy += (q.y - H.y) / d * k - 0.5; q.rest = 0; } }
      for (const b of bodies) { const d = Math.hypot(b.x - H.x, b.y - H.y); if (d > r0 && d <= H.r && !b.held && !b.train && !b.fly) { const k = (1 - d / H.maxR) * H.strength * 4 / Math.sqrt(Math.max(1, b.M / 200)); b.vx += (b.x - H.x) / d * k; b.vy += (b.y - H.y) / d * k - 1; b.rest = 0; } }
      if (H.r >= H.maxR) H.t = H.dur;
      if (H.gi > 0 && H.t % 4 === 0) Sfx.glass();
    } else if (H.type === 'gustwave' || H.type === 'vapor') {
      // purely visual
    } else if (H.type === 'updraft') {
      const top = H.y - 1100;
      for (const f of fighters) {
        if (Math.abs(f.x - H.x) < H.r && f.y > top && f.y < H.y + 20 && f.state !== 'down') {
          if (f !== H.owner && !H.hit && canHit(f)) { H.hit = true; applyHit(H.owner, f, { dmg: 35, kbx: 0, kby: -27, hs: 6, stun: 30, proj: true }, f.x, f.y - 30); }
          f.vy = Math.max(f.vy - 1.8, -24); f.vx += (H.x - f.x) * 0.01; f.onGround = false;
        }
      }
      for (const q of parts) if ((q.k === 0 || q.k === 9) && Math.abs(q.x - H.x) < H.r * 1.2 && q.y > top && q.y < H.y + 10) { q.vy -= 1.3; q.vx += (H.x - q.x) * 0.02 + Math.sin(frame * 0.3 + q.y * 0.05) * 0.6; q.rest = 0; }
      for (const b of bodies) if (b.M < 500 && Math.abs(b.x - H.x) < H.r * 1.3 && b.y > top && b.y < H.y + 20) { b.vy -= 1.1; b.av += rand(-0.01, 0.01); }
      if (H.t % 4 === 0) splashWater(H.x, H.y - 10, H.r * 0.8, 0, -10, 12); // waterspout
      for (let k = 0; k < 4; k++) {
        const h = rand(0, 700), a = frame * 0.3 + k * 1.57 + h * 0.02, rr = H.r * (0.35 + h / 1100);
        addStreak(H.x + Math.cos(a) * rr, H.y - h, -Math.sin(a) * 0.6, -0.8, 22);
      }
      if (H.t % 3 === 0) addDust(H.x + rand(-H.r, H.r), H.y - 4, rand(-2, 2), -rand(1, 3), rand(10, 18), 40, '210,210,200');
      if (H.t % 20 === 0) Sfx.whoosh(0.7);
    } else if (H.type === 'geyser') {
      if (H.t < H.delay) { // the ground bubbles and shakes first
        if (H.t % 2 === 0) { for (let k = 0; k < 2; k++) addDust(H.x + rand(-40, 40), H.y - 3, rand(-1, 1), -rand(0.5, 2), rand(6, 14), 25, '170,210,240'); spawnDrop(H.x + rand(-20, 20), H.y - 6, rand(-1.5, 1.5), -rand(3, 7)); }
        if (H.t === 1) crackBurst(H.x, H.y + 4, 14, 2);
        addShake(1 + H.t * 0.08);
      } else if (H.t === H.delay) {
        // the column blasts up out of the ground and straight through anything built above it
        for (let yy = H.y + 8; yy > H.y - 620; yy -= 22) carve(H.x, yy, 26, 2.6, { debris: 0.4, out: 5, frag: 0.4, push: [rand(-3, 3), -18], scorch: false, cracks: false });
        if (canHit(o) && Math.abs(o.x - H.x) < 64 && o.y > H.y - 640 && o.y < H.y + 24)
          applyHit(H.owner, o, { dmg: 60, kbx: Math.sign(o.x - H.x) * 3, kby: -30, hs: 10, stun: 30, gb: true, proj: true }, o.x, o.y - 30);
        for (let k = 0; k < 320; k++) spawnDrop(H.x + rand(-26, 26), H.y - rand(0, 30), rand(-3.5, 3.5), -rand(16, 34));
        addRing(H.x, H.y, 10, 180, 18, '160,210,255', 5); addFlash(H.x, H.y - 60, 180, 12, '120,190,255');
        shatterGlass(H.x, H.y - 200, 260);
        addShake(12); hitstop = Math.max(hitstop, hsAmount(6)); Sfx.boom(0.7); Sfx.splash(1);
        impactT = Math.max(impactT, 2); camKick = Math.max(camKick, 0.1);
      } else if (H.t < H.delay + 40) { for (let k = 0; k < 10; k++) spawnDrop(H.x + rand(-18, 18), H.y - rand(0, 10), rand(-2.5, 2.5), -rand(14, 30)); if (H.t % 8 === 0) Sfx.splash(0.6); }
    } else if (H.type === 'wave') { // a towering wall of water crashing across the map
      H.x += H.dir * 13;
      const g = groundBelow(H.x, H.y - 160, 320);
      if (g !== null) H.y = g;
      const hgt = (H.big ? 400 : 220) * Math.min(1, H.t / 10) * Math.min(1, (H.dur - H.t) / 15 + 0.3);
      if (H.big && H.t % 2 === 0) { const gx = Math.floor((H.x - H.dir * 30) / CELL), gy = Math.floor(H.y / CELL); for (let x = gx - 4; x <= gx + 4; x++) for (let y = gy - 10; y < gy; y++) if (y > 2 && !grid[y * GW + WX(x)]) addWater(x, y); }
      if (H.big && H.t % 2 === 1) for (let yy = H.y - 30; yy > H.y - hgt * 0.9; yy -= 50) carve(H.x + H.dir * 30, yy, 60, 2.6, { push: [H.dir * 16, -2], debris: 0.5, out: 6, frag: 0.4, cracks: false, scorch: false });
      for (let k = 0; k < 26; k++) spawnDrop(H.x - H.dir * rand(0, 50), H.y - rand(4, hgt), H.dir * rand(9, 15), -rand(0, 6));
      for (let k = 0; k < 3; k++) addDust(H.x + rand(-20, 20), H.y - hgt + rand(-10, 10), H.dir * rand(4, 8), -rand(0, 2), rand(12, 22), 40, '235,245,255'); // foam on the crest
      if (H.t % 2 === 0) carve(H.x + H.dir * 10, H.y - rand(10, hgt * 0.7), 46, 1.1, { debris: 0.5, out: 5, frag: 0.3, cracks: false, scorch: false, push: [H.dir * 14, -3] });
      smashDeco(H.x - 50, H.y - hgt, H.x + 50, H.y, H.dir * 12, -3, true);
      if (H.t % 4 === 0) shatterGlass(H.x, H.y - hgt * 0.5, 90);
      for (const q of parts) if ((q.k === 0 || q.k === 1 || q.k === 6) && Math.abs(q.x - H.x) < 60 && q.y > H.y - hgt && q.y < H.y + 4) { q.vx += H.dir * 2.5; q.vy -= 0.6; q.rest = 0; }
      for (const b of bodies) if (b.M < 2500 && Math.abs(b.x - H.x) < 80 && b.y > H.y - hgt - 40 && b.y < H.y + 20) { b.vx += H.dir * 1.4 / Math.sqrt(Math.max(1, b.M / 100)); b.vy -= 0.5; b.rest = 0; }
      for (const f of fighters) if (f !== H.owner && Math.abs(f.x - H.x) < 50 && f.y > H.y - hgt - 20 && f.y < H.y + 24) {
        if (!H.hit && canHit(f)) { H.hit = true; if (H.ultH) ultHit(H.ultH, f, 0.25, H.dir * 18, -12, f.x, f.y - 30); else applyHit(H.owner, f, { dmg: 50, kbx: H.dir * 13, kby: -9, hs: 6, stun: 30, proj: true }, f.x, f.y - 30); }
        else { f.vx += H.dir * 1.4; f.vy -= 0.4; } // swept along with it
      }
      addShake(2.5);
      if (H.t % 5 === 0) Sfx.splash(0.9);
      if (H.t % 15 === 0) Sfx.rumble(0.4);
    } else if (H.type === 'tornado') { // a roaring funnel that tears up the ground and carries everything with it
      H.x += H.dir * 3.2;
      const g = groundBelow(H.x, H.y - 220, 520);
      if (g !== null) H.y = g;
      const top = H.y - H.h, wAt = y => H.r * (0.45 + 0.9 * (H.y - y) / H.h); // narrow at the ground, wide at the top
      const inside = (x, y) => y > top && y < H.y + 30 && Math.abs(x - H.x) < wAt(y) + 10;
      for (const f of fighters) {
        if (f === H.owner || f.state === 'down' || !inside(f.x, f.y - 30)) continue;
        if (canHit(f) && frame - (H.hitT || -99) > 22) { H.hitT = frame; applyHit(H.owner, f, { dmg: 14, kbx: (H.x - f.x) * 0.1, kby: -14, hs: 2, stun: 24, proj: true }, f.x, f.y - 30); }
        f.vx += (H.x - f.x) * 0.05 + Math.cos(frame * 0.25) * 1.2; f.vy = Math.max(f.vy - 1.2, -13); f.onGround = false;
      }
      for (const q of parts) if ((q.k === 0 || q.k === 9 || q.k === 1 || q.k === 6) && inside(q.x, q.y)) {
        const a = frame * 0.3 + q.y * 0.03; q.vx += (H.x - q.x) * 0.03 + Math.cos(a) * 1.4; q.vy -= 0.95; q.rest = 0;
      }
      for (const b of bodies) if (b.M < 1600 && inside(b.x, b.y)) { b.vx += (H.x - b.x) * 0.004 + H.dir * 0.2; b.vy -= 0.8 / Math.sqrt(Math.max(1, b.M / 200)); b.av += 0.01; b.rest = 0; }
      if (H.t % 3 === 0) carve(H.x + rand(-H.r * 0.6, H.r * 0.6), H.y - rand(0, 40), 14, 1.25, { push: [rand(-6, 6), -10], debris: 0.6, out: 5, frag: 0.6, cracks: false, scorch: false }); // rips up the ground
      if (H.t % 4 === 0) splashWater(H.x, H.y - 20, H.r, 0, -10, 20);
      smashDeco(H.x - H.r, top, H.x + H.r, H.y, rand(-6, 6), -6, true);
      if (H.t % 10 === 0) shatterGlass(H.x, H.y - rand(40, H.h * 0.7), 70);
      for (let k = 0; k < 6; k++) { const h = rand(0, H.h), a = frame * 0.35 + k * 1.05 + h * 0.025, rr = wAt(H.y - h); addStreak(H.x + Math.cos(a) * rr, H.y - h, -Math.sin(a), -0.5, 24 + h * 0.03); }
      if (H.t % 2 === 0) { const h = rand(0, H.h); addDust(H.x + rand(-1, 1) * wAt(H.y - h) * 0.7, H.y - h, rand(-2, 2), -rand(1, 3), rand(14, 26), 40, '150,150,145'); }
      addDust(H.x + rand(-H.r, H.r), H.y - 4, rand(-3, 3), -rand(1, 3), rand(12, 22), 40, '170,160,140');
      addShake(1.5);
      if (H.t % 18 === 0) { Sfx.gust(0.8); Sfx.rumble(0.3); }
      if (H.t >= H.dur - 1) { // it breaks apart, flinging everything it was carrying
        for (const f of fighters) if (f !== H.owner && inside(f.x, f.y - 30)) { f.vx += H.dir * 16; f.vy -= 8; }
        for (const q of parts) if (inside(q.x, q.y)) { q.vx += rand(-10, 10); q.vy -= rand(2, 8); }
      }
    } else if (H.type === 'wallrise') { // a stone wall grows out of the ground, two rows a frame
      for (let r = 0; r < 2 && H.built < H.h; r++, H.built++) {
        const gy = H.gy - H.built - 1;
        for (let x = H.gx; x < H.gx + H.w; x++) if (gy > 0 && x > 2 && x < GW - 3 && !grid[gy * GW + x]) setCell(x, gy, STONE, (rand(-10, 10) | 0) + (x % 3 === 0 ? -14 : 0));
      }
      const wr = [H.gx * CELL, (H.gy - H.built) * CELL, (H.gx + H.w) * CELL, H.gy * CELL];
      for (const f of fighters) if (overlap(hurtRect(f), wr)) { f.y = Math.min(f.y, wr[1]); f.vy = Math.min(f.vy, -12); f.onGround = false; } // riding it up
      addDust(wr[0] + rand(0, wr[2] - wr[0]), H.gy * CELL - 2, rand(-2, 2), -rand(0.5, 2), rand(8, 16), 40, '160,140,110');
      if (H.t % 3 === 0) { spawnDebris(rand(wr[0], wr[2]), wr[1] - 2, STONE, 0, rand(-2, 2), -rand(2, 5)); addShake(2); }
      structDirty = true;
    }
    if (H.t >= H.dur) hazards.splice(i, 1);
  }
}

// ================================================================== SPECIALS (Q / E)
function lightning(x0, y0, x1, y1, col) {
  const pts = [[x0, y0]], n = 8;
  for (let i = 1; i < n; i++) { const t = i / n; pts.push([x0 + (x1 - x0) * t + rand(-18, 18), y0 + (y1 - y0) * t + rand(-18, 18)]); }
  pts.push([x1, y1]);
  parts.push({ k: 8, pts, life: 10, max: 10, col });
}
// aim for projectile specials: the cursor if there is one, otherwise straight at the opponent
function projAim(f, o) {
  if (f.inp.aimX != null) return aimVec(f);
  const dx = o.x - f.x, dy = (o.y - 30) - (f.y - 30), l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}
function castLauncher(f, o, style) {
  const tx = specialTargetX(f), g = groundBelow(tx, (f.inp.aimX != null ? f.inp.aimY : o.y) - 60, 800);
  hazards.push({ type: 'launcher', style, owner: f, x: tx, y: g === null ? o.y : g, t: 0, dur: 60, delay: 22 });
  startAttack(f, 'blastRec');
  if (style === 'bolt') { addFlash(f.x, f.y - 60, 120, 8, '200,220,255'); lightning(f.x, f.y - 40, f.x + rand(-30, 30), f.y - 260, '220,235,255'); Sfx.thunder(); }
  else if (style === 'fire') { addFlash(f.x, f.y - 30, 100, 8, '255,140,40'); Sfx.fire(); }
  else { dashKickoff(f, 0, 1, 0.4); Sfx.rumble(0.6); Sfx.rock(0.6); }
}
function specialTargetX(f) { return f.inp.aimX != null ? f.inp.aimX : other(f).x; }
function phoenixBoom(f, x, y) {
  explode({ x, y, vx: f.vx, vy: f.vy, c: 0.35, elem: 'fire', kind: 'ball', owner: f, col: f.skin.aura, r: 20 });
  const pts = [];
  for (let k = -5; k <= 5; k++) { const px = x + k * 14, g = groundBelow(px, y - 60, 200); if (g !== null) pts.push([px, g]); }
  if (pts.length) hazards.push({ type: 'flame', owner: f, pts, t: 0, dur: 120 });
}
const SPECIALS = {
  IGNIS: [
    { name: 'VOLCANO UPPERCUT', cd: 240, fn(f, o) {
      const dx = o.x - f.x, dy = o.y - f.y;
      startRush(f, Math.abs(dx) > 20 ? dx : f.facing, dy - 6, 26, 18, 0.6); // straight at their chest, then launch them up
      f.rush.fire = true; f.rush.noMom = true; f.rush.upper = true; Sfx.blast(0.7);
    } },
    { name: 'AIR CANNON', cd: 260, fn(f, o) { // punch so hard the air itself flies off as a shockwave
      const [ux, uy] = projAim(f, o);
      projs.push({ x: f.x + ux * 34, y: f.y - 34 + uy * 34, vx: ux * 24, vy: uy * 24, r: 26, c: 0.7, owner: f, life: 60, col: '235,240,255', drill: 0, elem: null, kind: 'shock',
        hitDmg: 65, kbm: 0.9, cut: 20, cutPow: 2.6, drillMax: 2600 });
      startAttack(f, 'blastRec'); f.vx -= ux * 6;
      addRing(f.x + ux * 34, f.y - 34 + uy * 34, 10, 90, 12, '255,255,255', 5); addFlash(f.x + ux * 30, f.y - 34, 120, 8, '255,255,255');
      addShake(6); Sfx.boom(0.6); Sfx.whoosh(1);
    } }
  ],
  TEMPEST: [
    { name: 'SKYBOLT', cd: 260, fn(f, o) { castLauncher(f, o, 'bolt'); } },
    { name: 'BALL LIGHTNING', cd: 280, fn(f, o) { // a crackling orb that hunts them down, even through walls
      const [ux, uy] = projAim(f, o);
      projs.push({ x: f.x + ux * 30, y: f.y - 34 + uy * 30, vx: ux * 8, vy: uy * 8, r: 18, c: 0.5, owner: f, life: 240, col: '170,210,255', drill: 0, elem: null, kind: 'ball', home: 0.06, zap: true, dm: 0.55, rMul: 0.8 });
      startAttack(f, 'blastRec'); lightning(f.x, f.y - 30, f.x + ux * 60, f.y - 30 + uy * 60, '200,230,255'); Sfx.thunder();
    } }
  ],
  KAEN: [
    { name: 'ERUPTION', cd: 260, fn(f, o) { castLauncher(f, o, 'fire'); } },
    { name: 'PHOENIX', cd: 300, fn(f, o) { // a blazing firebird that swoops after them
      const [ux, uy] = projAim(f, o);
      projs.push({ x: f.x + ux * 30, y: f.y - 34 + uy * 30, vx: ux * 13, vy: uy * 13, r: 22, c: 0.6, owner: f, life: 200, col: '255,150,40', drill: 0, elem: 'fire', kind: 'ball', home: 0.035, bird: true, dm: 0.45 });
      startAttack(f, 'blastRec'); addFlash(f.x, f.y - 30, 140, 10, '255,140,40'); Sfx.fire(); Sfx.blast(0.7);
    } }
  ],
  MIZU: [
    { name: 'GEYSER', cd: 260, fn(f, o) {
      const tx = specialTargetX(f), g = groundBelow(tx, (f.inp.aimX != null ? f.inp.aimY : o.y) - 60, 800);
      hazards.push({ type: 'geyser', owner: f, x: tx, y: g === null ? o.y : g, t: 0, dur: 90, delay: 24 });
      startAttack(f, 'blastRec'); Sfx.splash(0.4);
    } },
    { name: 'TIDAL WAVE', cd: 330, fn(f) {
      const dir = Math.sign(specialTargetX(f) - f.x) || f.facing, g = groundBelow(f.x + dir * 40, f.y - 80, 300);
      hazards.push({ type: 'wave', owner: f, x: f.x + dir * 40, y: g === null ? f.y : g, dir, t: 0, dur: 70, hit: false });
      startAttack(f, 'blastRec'); Sfx.splash(1); Sfx.whoosh(1);
    } }
  ],
  IWA: [
    { name: 'EARTH PILLAR', cd: 240, fn(f, o) { castLauncher(f, o, 'pillar'); } },
    { name: 'MOUNTAIN TOSS', cd: 360, fn(f, o) {
      let [ux, uy] = aimVec(f);
      if (f.inp.aimX == null) { const dx = o.x - f.x, dy = (o.y - 60) - (f.y - 30), l = Math.hypot(dx, dy) || 1; ux = dx / l; uy = dy / l; }
      const dir = Math.sign(ux) || f.facing, cells = [];
      if (f.onGround) { // rip a slab of ground right out
        const gx0 = Math.floor((f.x + dir * 16) / CELL), gy0 = Math.floor(f.y / CELL);
        for (let y = gy0; y < gy0 + 14; y++) for (let k = 0; k < 18; k++) {
          const x = gx0 + dir * k; if (x < 3 || x > GW - 4 || y >= GH) continue;
          const i = y * GW + x, m = grid[i];
          if (m && m !== BEDROCK) { cells.push([x, y, m, shade[i]]); grid[i] = 0; dmg[i] = 0; loose[i] = 0; paint(i); }
        }
        terrainDirty = true; structDirty = true;
        for (let k = 0; k < 20; k++) addDust(f.x + dir * rand(16, 80), f.y - rand(0, 10), rand(-3, 3), -rand(1, 4), rand(12, 24), 60, '160,140,110');
        crackBurst(f.x + dir * 50, f.y + 8, 30, 1.8);
      }
      if (cells.length < 40) { // nothing underfoot: conjure a boulder
        const cx = Math.floor((f.x + dir * 34) / CELL), cy = Math.floor((f.y - 80) / CELL);
        cells.length = 0;
        for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) if (x * x + y * y < 64 + rand(-8, 8)) cells.push([cx + x, cy + y, STONE, rand(-14, 14) | 0]);
      }
      const b = makeBodyCells(cells, ux * 20, uy * 20 - 6, dir * 0.05, 0, null);
      b.y -= b.h * CELL + 24; // lift it clear of the hole before it flies
      { // aim from where the slab actually is, leading the arc so gravity brings it onto the target
        const tx = f.inp.aimX != null ? f.inp.aimX : o.x, ty = f.inp.aimX != null ? f.inp.aimY : o.y - 30;
        const dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy) || 1, sp = 21, T = d / sp;
        b.vx = dx / d * sp; b.vy = dy / d * sp - 0.5 * G * 0.85 * T;
      }
      b.cd = 8; b.hit[f.idx] = true; b.thrownBy = f.idx;
      startAttack(f, 'smash', 0.6); Sfx.rock(1); Sfx.rumble(0.6); addShake(8);
    } }
  ],
  KAZE: [
    { name: 'UPDRAFT', cd: 330, fn(f, o) {
      const tx = specialTargetX(f), g = groundBelow(tx, (f.inp.aimX != null ? f.inp.aimY : o.y) - 60, 900);
      hazards.push({ type: 'updraft', owner: f, x: tx, y: g === null ? Math.max(f.y, o.y) : g, r: 60, t: 0, dur: 150, hit: false });
      startAttack(f, 'blastRec'); Sfx.whoosh(1);
    } },
    { name: 'GALE BLADE', cd: 360, fn(f, o) { // a crescent of compressed wind that cuts straight through buildings, steel and all
      const [ux, uy] = projAim(f, o);
      hazards.push({ type: 'galeblade', owner: f, x: f.x + ux * 40, y: f.y - 34 + uy * 40, ux, uy, L: 170, sp: 30, t: 0, dur: 46, hit: false, trail: [] });
      startAttack(f, 'blastRec'); f.vx -= ux * 6; addShake(6); Sfx.whoosh(1); Sfx.gust(1);
    } }
  ]
};
// KAZE's energy blast: a hurricane gust that scales with charge. Blows away fighters, rubble, falling chunks, water.
function windGust(f, ux, uy, c) {
  const range = 260 + 380 * c, cosHalf = Math.cos(0.45 + 0.2 * c), push = 14 + 30 * c;
  const o = other(f), ox = f.x, oy = f.y - 34;
  const inCone = (x, y) => { const dx = x - ox, dy = y - oy, d = Math.hypot(dx, dy); return d < range && d > 1 && (dx * ux + dy * uy) / d > cosHalf ? 1 - d / range : -1; };
  let k = inCone(o.x, o.y - 30);
  const kpush = 10 + 22 * c;
  if (k >= 0 && canHit(o)) applyHit(f, o, { dmg: 30 + 95 * c * (0.4 + k), kbx: ux * kpush * (0.6 + 0.6 * k), kby: uy * kpush * (0.6 + 0.6 * k) - 6 - 6 * c, hs: Math.round(3 + 4 * c), stun: 24, proj: true }, o.x, o.y - 30);
  for (const q of parts) if (q.k === 0 || q.k === 9 || q.k === 1 || q.k === 6) { const kk = inCone(q.x, q.y); if (kk >= 0) { q.vx += ux * push * (0.5 + kk); q.vy += uy * push * (0.5 + kk) - 2; q.rest = 0; } }
  for (const b of bodies) { const kk = inCone(b.x, b.y); if (kk >= 0 && b.M < 3000) { const imp = push * (0.4 + kk) / Math.sqrt(Math.max(1, b.M / 80)); b.vx += ux * imp; b.vy += uy * imp - 1.5; b.av += rand(-0.03, 0.03); b.rest = 0; } }
  // fling water and loose rubble right off the ground
  let n = 0;
  const gx0 = Math.floor((ox - range) / CELL), gx1 = Math.floor((ox + range) / CELL), gy0 = Math.max(0, ((oy - range) / CELL) | 0), gy1 = Math.min(GH - 1, ((oy + range) / CELL) | 0);
  for (let y = gy0; y <= gy1; y += 1) for (let x = gx0; x <= gx1; x += 1) {
    const i = y * GW + WX(x);
    if (!water[i] && !(grid[i] && loose[i])) continue;
    const kk = inCone(x * CELL + 2, y * CELL + 2);
    if (kk < 0 || n > 500) continue;
    n++;
    if (water[i]) { removeWaterAt(i); spawnDrop(x * CELL + 2, y * CELL + 2, ux * push * (0.5 + kk), uy * push * (0.5 + kk) - 3); }
    else { spawnDebris(x * CELL + 2, y * CELL + 2, grid[i], shade[i], ux * push * (0.5 + kk), uy * push * (0.5 + kk) - 3, true); grid[i] = 0; loose[i] = 0; paint(i); terrainDirty = true; }
  }
  for (let d = 30; d < range; d += 30) for (const s of [-0.3, 0, 0.3]) {
    const a = Math.atan2(uy, ux) + s, px = ox + Math.cos(a) * d, py = oy + Math.sin(a) * d;
    smashDeco(px - 14, py - 14, px + 14, py + 14, ux * push, uy * push, false);
    if (c > 0.5 && s === 0 && d % 90 === 0) shatterGlass(px, py, 60);
  }
  for (let i = 0; i < 30 + 50 * c; i++) { const a = Math.atan2(uy, ux) + rand(-0.5, 0.5), d = rand(10, range); addStreak(ox + Math.cos(a) * d, oy + Math.sin(a) * d, Math.cos(a), Math.sin(a), 20 + 30 * c); }
  for (let i = 0; i < 10; i++) addDust(ox + ux * rand(20, 80), oy + uy * rand(20, 80), ux * rand(4, 10), uy * rand(4, 10), rand(8, 16), 30, '225,235,230');
  addRing(ox + ux * 20, oy + uy * 20, 10, 60 + 80 * c, 12, '230,255,245', 3 + 3 * c);
  if (c > 0.3) for (let d = 50; d < range * 0.85; d += 34) { // a charged gust blows apart the walls and windows in its path
    const kk = 1 - d / range; carve(ox + ux * d, oy + uy * d, (14 + 26 * c) * (0.6 + d / range), (0.5 + 1.5 * c) * (0.5 + kk), { push: [ux * push, uy * push - 2], debris: 0.5, out: 4 + 6 * c, frag: 0.4, cracks: false, scorch: false });
  }
  hazards.push({ type: 'gustwave', owner: f, x: ox, y: oy, ux, uy, range, c, t: 0, dur: 20 });
  f.vx -= ux * (2 + 6 * c); addShake(4 + 12 * c); camKick = Math.max(camKick, 0.03 + 0.07 * c);
  Sfx.whoosh(1); Sfx.gust(c);
}
function ultReadyFx(f) {
  addText('ULTIMATE READY  [' + (f.idx === 0 ? 'R' : 'Num-') + ']', f.x, f.y - 120, '255,207,58');
  addRing(f.x, f.y - 30, 10, 90, 16, '255,207,58', 4); Sfx.charged();
}
const ULT_NAMES = { IGNIS: 'SOLAR LANCE', TEMPEST: 'JUDGMENT BOLT', KAEN: 'HELLFIRE PILLAR', MIZU: 'LEVIATHAN', IWA: 'WORLDBREAKER', KAZE: "HEAVEN'S SPLITTER" };
// where the caster is aiming right now: the cursor, or (for the CPU) the opponent
function ultAim(f) {
  const o = other(f), tx = f.inp.aimX != null ? f.inp.aimX : o.x, ty = f.inp.aimY != null ? f.inp.aimY : o.y - 30;
  const dx = tx - f.x, dy = ty - (f.y - 34), l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l];
}
// distance from a point to a segment
const segD = (px, py, ax, ay, bx, by) => { const vx = bx - ax, vy = by - ay, t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1); return Math.hypot(px - ax - vx * t, py - ay - vy * t); };
const ULT_COL = { IGNIS: '255,230,150', TEMPEST: '170,210,255', KAEN: '255,110,30', MIZU: '80,170,255', IWA: '220,160,90', KAZE: '170,255,225' };
// damage from one ultimate is capped (a fraction of the target's max health), however many parts of it connect
function ultHit(H, o, frac, kbx, kby, x, y) {
  const own = H.owner; if (!canHit(o)) return false;
  const room = H.cap - (H.dealt || 0); if (room <= 0.001) return false;
  const k = Math.min(frac, room); H.dealt = (H.dealt || 0) + k;
  applyHit(own, o, { dmg: (o.maxHp * k) / Math.max(0.1, SET.damage * own.ch.dmg), kbx, kby, hs: 12, stun: 34, gb: true, proj: true }, x, y);
  return true;
}
function startUltimate(f) {
  f.ultUsed = true; f.ult = 0;
  const kind = ULT_NAMES[f.ch.name] ? f.ch.name : 'IGNIS', name = ULT_NAMES[kind];
  const [ux, uy] = ultAim(f);
  const dur = { IGNIS: 110, TEMPEST: 90, KAEN: 100, MIZU: 120, IWA: 200, KAZE: 70 }[kind];
  hazards.push({ type: 'ult', kind, owner: f, x: f.x, y: f.y, ux, uy, ang: Math.atan2(uy, ux), dir: ux >= 0 ? 1 : -1, t: 0, delay: 22, dur, col: ULT_COL[kind], name, cap: kind === 'TEMPEST' || kind === 'KAZE' ? 0.28 : 0.25, dealt: 0, pillars: [] });
  superFx = { f, t: 0, name, col: f.skin.aura };
  hitstop = Math.max(hitstop, 10); camKick = Math.max(camKick, 0.16); musicHeat += 2;
  Sfx.surge(1); startAttack(f, 'blastRec');
}
function useSpecial(f, k) {
  const sp = (SPECIALS[f.ch.name] || [])[k];
  if (!sp || f.scd[k] > 0) return;
  f.scd[k] = sp.cd;
  f.sprint = false; f.flip = null;
  superFx = { f, t: 0, name: sp.name, col: f.skin.aura }; musicHeat += 0.6;
  hitstop = Math.max(hitstop, Math.round(9 * Math.max(0.4, (SET.hitstop * HITSTOP_BASE))));
  camKick = Math.max(camKick, 0.14);
  addRing(f.x, f.y - 30, 12, 200, 20, f.skin.aura, 6); addRing(f.x, f.y - 30, 6, 120, 14, '255,255,255', 4);
  for (let i = 0; i < 24; i++) { const a = i / 24 * 6.28; addAura(f.x + Math.cos(a) * 20, f.y - 30 + Math.sin(a) * 20, Math.cos(a) * 9, Math.sin(a) * 9, 18, f.skin.aura, 5); }
  Sfx.surge(1);
  sp.fn(f, other(f));
}
const canSpecial = f => f.state === 'free' || f.state === 'dash' || f.state === 'wallrun' || f.state === 'wallcling' || (f.state === 'attack' && f.atk && f.atk.hit);
// HUD: the two special icons with their cooldowns
function drawUltHUD(f, x, y, left) {
  const w = 244, bx = left ? x : x - w, k = f.ultUsed ? 0 : (f.ult || 0) / 100, ready = !f.ultUsed && k >= 1;
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(bx, y, w, 8);
  ctx.fillStyle = ready ? `rgba(${f.skin.aura},${0.75 + Math.sin(performance.now() / 120) * 0.25})` : `rgba(${f.skin.aura},0.6)`;
  ctx.fillRect(left ? bx : bx + w * (1 - k), y, w * k, 8);
  if (ready) txt('ULTIMATE READY  [' + (f.idx === 0 ? 'R' : 'Num-') + ']', left ? bx : bx + w, y + 20, 14, '#ffcf3a', left ? 'left' : 'right');
  else if (f.ultUsed) txt('ultimate used', left ? bx : bx + w, y + 20, 11, '#777', left ? 'left' : 'right', false);
}
function drawSpecialHUD(f, x, y, left) {
  drawUltHUD(f, x, y + 30, left);
  const sps = SPECIALS[f.ch.name] || [], keys2 = f.idx === 0 ? ['Q', 'E'] : ['N/', 'N*'];
  for (let k = 0; k < sps.length; k++) {
    const w = 118, h = 22, bx = left ? x + k * (w + 8) : x - (k + 1) * (w + 8) + 8, ready = f.scd[k] <= 0;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(bx, y, w, h);
    if (!ready) { ctx.fillStyle = `rgba(${f.skin.aura},0.35)`; ctx.fillRect(bx, y, w * (1 - f.scd[k] / sps[k].cd), h); }
    ctx.strokeStyle = ready ? `rgb(${f.skin.aura})` : 'rgba(255,255,255,0.25)'; ctx.lineWidth = ready ? 2 : 1; ctx.strokeRect(bx, y, w, h);
    if (!isAI(f)) txt(keys2[k], bx + 12, y + h / 2 + 1, 13, '#ffcf3a');
    txt(sps[k].name, bx + w / 2 + (isAI(f) ? 0 : 8), y + h / 2 + 1, 10, ready ? '#fff' : '#999');
  }
}

// ------------------------------------------------------------ popup text
const texts = [];
function addText(s, x, y, col) { texts.push({ s, x, y, col, life: 60 }); }
function updateTexts() { for (let i = texts.length - 1; i >= 0; i--) { const t = texts[i]; t.y -= 0.7; if (--t.life <= 0) texts.splice(i, 1); } }
function drawTexts(z) {
  for (const t of texts) {
    const sx = (t.x - cam.x) * z + VW / 2, sy = (t.y - cam.y) * z + VH / 2;
    ctx.globalAlpha = Math.min(1, t.life / 20);
    txt(t.s, sx, sy, 30 * (1 + Math.max(0, t.life - 52) * 0.09), `rgb(${t.col})`);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------ projectiles
const projs = [];
function updateProjectiles() {
  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i];
    const o = other(p.owner);
    // ---- per-kind motion
    if (p.kind === 'boulder') { p.vy += 0.32; p.rot = (p.rot || 0) + 0.12 * Math.sign(p.vx || 1); }
    if (p.kind === 'cyclone') { // pulls the opponent and loose debris in, and lifts them
      const dx = p.x - o.x, dy = p.y - (o.y - 30), d = Math.hypot(dx, dy) || 1, R = 190 + p.r;
      if (d < R && canHit(o) && !isGuarding(o)) { const k = (1 - d / R) * (0.9 + 0.8 * p.c); o.vx += dx / d * k; o.vy += dy / d * k * 0.5 - 0.55 * (1 - d / R); if (o.state === 'free' && o.onGround) o.onGround = false; }
      for (const q of parts) if (q.k === 0) { const ex = p.x - q.x, ey = p.y - q.y, e = Math.hypot(ex, ey); if (e < 220 && e > 1) { q.vx += ex / e * 0.6 - ey / e * 0.8; q.vy += ey / e * 0.6 + ex / e * 0.8 - 0.3; q.rest = 0; } }
      if (frame % 2 === 0) for (let k = 0; k < 2; k++) { const a = rand(0, 6.28), rr = p.r * rand(0.6, 1.6); addStreak(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr * 1.4, -Math.sin(a), Math.cos(a), 10 + p.r * 0.4); }
    }
    p.x += p.vx; p.y += p.vy; p.life--;
    if (p.kind !== 'boulder' && !p.dead) for (const b of bodies) {
      if (!(b.plane != null || b.wreck) || b.M <= 0 || Math.abs(p.x - b.x) > b.rad + p.r || Math.abs(p.y - b.y) > b.rad + p.r) continue;
      const li = bodyLocal(b, p.x, p.y, Math.cos(b.a), Math.sin(b.a));
      if (li >= 0 && (b.data[li] || (b.bk && b.bk[li]))) { p.hitBody = b; break; }
    }
    if (p.nova) {
      if (frame % 6 === 0) addRing(p.x, p.y, p.r * 0.8, p.r * 2.2, 14, p.col, 3);
      for (let k = 0; k < 2; k++) { const a = rand(0, 6.28); addSpark(p.x + Math.cos(a) * p.r * 1.6, p.y + Math.sin(a) * p.r * 1.6, -Math.cos(a) * 4, -Math.sin(a) * 4, 12, '255,255,255'); } // energy pulled into it
      addShake(0.8);
    }
    if (p.tsunami) { for (let k = 0; k < 3; k++) spawnDrop(p.x + rand(-p.r, p.r) * 0.6, p.y + p.r * 0.5, p.vx * 0.4 + rand(-1, 1), rand(-1, 2)); if (frame % 10 === 0) Sfx.splash(0.3); }
    if (p.kind === 'blade') { if (frame % 1 === 0) addStreak(p.x, p.y, p.vx / 24, p.vy / 24, 26); }
    else if (p.kind === 'shock') { for (let k = 0; k < 2; k++) addStreak(p.x - p.vx * 0.5 + rand(-p.r, p.r) * 0.4, p.y + rand(-p.r, p.r), p.vx / 24, p.vy / 24, 34); if (frame % 3 === 0) addRing(p.x, p.y, p.r * 0.5, p.r * 1.6, 8, '255,255,255', 2); }
    else if (p.elem === 'fire') { addAura(p.x + rand(-p.r, p.r) * 0.5, p.y + rand(-p.r, p.r) * 0.5, -p.vx * 0.15 + rand(-1, 1), -p.vy * 0.15 - rand(0.5, 2), 20, Math.random() < 0.5 ? '255,180,60' : '255,90,30', p.r * 0.6); if (Math.random() < 0.4) addSpark(p.x, p.y, rand(-3, 3), rand(-4, 1), 14, '255,200,90'); }
    else if (p.elem === 'water') { addAura(p.x + rand(-p.r, p.r) * 0.4, p.y + rand(-p.r, p.r) * 0.4, -p.vx * 0.12, -p.vy * 0.12 + 0.3, 14, '150,210,255', p.r * 0.5); if (Math.random() < 0.5) addSpark(p.x, p.y, -p.vx * 0.2 + rand(-2, 2), rand(-2, 2), 14, '200,235,255'); }
    else if (p.kind === 'boulder') { if (Math.random() < 0.4) addDust(p.x, p.y, -p.vx * 0.1, -p.vy * 0.1, rand(4, 8), 20, '150,130,100'); }
    else if (p.kind !== 'cyclone') addAura(p.x - p.vx * 0.5 + rand(-p.r, p.r) * 0.4, p.y + rand(-p.r, p.r) * 0.4, -p.vx * 0.1, -p.vy * 0.1, 16, p.col, p.r * 0.55);
    if (p.home && canHit(o)) { // homing: turns toward them a little each frame
      const sp = Math.hypot(p.vx, p.vy), a0 = Math.atan2(p.vy, p.vx), a1 = Math.atan2(o.y - 30 - p.y, o.x - p.x);
      let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const a = a0 + clamp(da, -p.home, p.home), ns = Math.min(sp * 1.008, p.bird ? 17 : 12);
      p.vx = Math.cos(a) * ns; p.vy = Math.sin(a) * ns;
    }
    if (p.zap) { if (frame % 3 === 0) { const a = rand(0, 6.28); lightning(p.x, p.y, p.x + Math.cos(a) * p.r * 2.5, p.y + Math.sin(a) * p.r * 2.5, Math.random() < 0.5 ? '200,230,255' : '255,255,255'); } if (frame % 14 === 0) Sfx.tick && Sfx.tick(); }
    if (p.bird) for (let k = 0; k < 3; k++) { // blazing wings and tail
      const a = Math.atan2(p.vy, p.vx), flap = Math.sin(frame * 0.5) * 0.9, side = k % 2 ? 1 : -1;
      addAura(p.x + Math.cos(a + side * (1.9 + flap * 0.3)) * p.r * 1.6, p.y + Math.sin(a + side * (1.9 + flap * 0.3)) * p.r * 1.6, -p.vx * 0.2, -p.vy * 0.2 - 0.5, 16, Math.random() < 0.5 ? '255,190,60' : '255,100,30', p.r * 0.7);
      addAura(p.x - Math.cos(a) * p.r * 1.4, p.y - Math.sin(a) * p.r * 1.4, -p.vx * 0.3, -p.vy * 0.3, 22, '255,120,30', p.r * 0.5);
    }
    smashDeco(p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r, p.vx, p.vy, p.kind === 'blade' || p.kind === 'shock');
    let boom = !!p.hitBody;
    const hr = hurtRect(o), cx = clamp(p.x, hr[0], hr[2]), cy = clamp(p.y, hr[1], hr[3]);
    const touching = (cx - p.x) ** 2 + (cy - p.y) ** 2 < p.r * p.r;
    if (touching && isParry(o) && p.kind !== 'blade' && p.kind !== 'shock') { // parried: batted back at its owner, faster and stronger
      const a = p.owner, dx = a.x - p.x, dy = (a.y - 30) - p.y, l = Math.hypot(dx, dy) || 1, sp = Math.max(10, Math.hypot(p.vx, p.vy)) * 1.45;
      p.owner = o; p.vx = dx / l * sp; p.vy = dy / l * sp;
      p.c = Math.min(1, p.c + 0.25); p.r = blastRadius(p.c); p.col = o.skin.aura; p.life = 180;
      if (p.kind === 'boulder') p.vy -= 4;
      parryFx(o, p.x, p.y);
      continue;
    }
    if (touching && canHit(o)) {
      if (p.kind === 'blade' || p.kind === 'shock') { // slices / slams them and keeps flying
        if (!p.hitDone) {
          p.hitDone = true;
          applyHit(p.owner, o, { dmg: p.hitDmg || 18 + 18 * p.c, kbx: p.vx * (p.kbm || 0.35), kby: p.vy * (p.kbm || 0.35) - 7, hs: p.kind === 'shock' ? 10 : 3, stun: p.kind === 'shock' ? 28 : 18, proj: true }, p.x, p.y);
          if (p.kind === 'shock') { addRing(p.x, p.y, 10, 140, 14, '255,255,255', 6); addShake(10); Sfx.boom(0.8); }
          for (let k = 0; k < 8; k++) addSpark(p.x, p.y, p.vx * 0.3 + rand(-4, 4), p.vy * 0.3 + rand(-4, 4), 10, '220,255,240');
        }
      } else boom = true;
    }
    else if (touching && o.state === 'dodge') nearMiss(o, p.owner);
    if (!boom && p.life <= 0) boom = true;
    if (!boom && solidPt(p.x, p.y)) {
      if (p.kind === 'blade' || p.kind === 'shock') { // cuts through anything short of bedrock until it runs out
        const res = carve(p.x, p.y, p.cut || 6, p.cutPow || 3.2, { push: [p.vx * 0.5, p.vy * 0.5], debris: 0.4, out: p.kind === 'shock' ? 5 : 2, frag: p.kind === 'shock' ? 0.5 : 0.2, cracks: p.kind === 'shock' });
        if (p.kind === 'shock' && res.n > 4) { addShake(2); if (frame % 4 === 0) Sfx.crumble && Sfx.crumble(0.4); }
        p.drill += res.hard + 1; if (solidPt(p.x, p.y) || p.drill > (p.drillMax || 160 + 240 * p.c)) { projs.splice(i, 1); continue; }
      } else if (p.kind === 'cyclone') { // scours through, flinging debris
        const res = carve(p.x, p.y, p.r * 0.9, 1.3 + p.c, { push: [p.vx, -4], debris: 0.4, out: 6, frag: 0.3, cracks: false });
        p.drill += res.hard; if (solidPt(p.x, p.y) || p.drill > 200 + 600 * p.c) boom = true;
      } else if (p.kind !== 'boulder' && p.c > 0.45 && !p.tsunami) { // a big blast drills straight through, leaving a tunnel
        const res = carve(p.x, p.y, p.r * (p.nova ? 1.2 : 1.05), (2 + 2.5 * p.c) * (p.nova ? 1.5 : 1), { push: [p.vx, p.vy], debris: 0.3, out: 3, frag: 0.4 });
        p.drill += res.hard;
        if (res.n > 6) addShake(1.5 + 3 * p.c);
        if (solidPt(p.x, p.y) || p.drill > (300 + 1500 * p.c) * (p.nova ? 2.5 : 1)) boom = true;
      } else boom = true;
    }
    if (p.y > WORLD_H + 50) { projs.splice(i, 1); continue; }
    if (boom) { if (p.kind === 'blade' || p.kind === 'shock') projs.splice(i, 1); else { explode(p); projs.splice(i, 1); } }
  }
  // blasts that meet in mid-air detonate together
  for (let i = projs.length - 1; i >= 0; i--) for (let j = i - 1; j >= 0; j--) {
    const p = projs[i], q = projs[j];
    if (!p || !q || p.dead || q.dead || p.owner === q.owner || p.kind === 'blade' || q.kind === 'blade' || p.kind === 'shock' || q.kind === 'shock') continue;
    if (Math.hypot(p.x - q.x, p.y - q.y) < p.r + q.r + 4) clashBlasts(p, q);
  }
  for (let i = projs.length - 1; i >= 0; i--) if (projs[i].dead) projs.splice(i, 1);
}
function clashBlasts(p, q) {
  const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, tot = p.c + q.c;
  const R = 45 + 55 * tot;
  carve(mx, my, R, 3 + tot, { debris: 0.4, out: 6 + 5 * tot, frag: 0.5, settle: 0.7 });
  for (const f of fighters) {
    if (!canHit(f)) continue;
    const dx = f.x - mx, dy = f.y - 30 - my, d = Math.hypot(dx, dy);
    if (d > R + 50) continue;
    const fo = 1 - d / (R + 50) * 0.6, k = (11 + 12 * tot) * fo;
    applyHit(other(f), f, { dmg: (40 + 90 * tot) * fo, kbx: dx / (d || 1) * k, kby: dy / (d || 1) * k - 4, hs: 8, stun: 24, proj: true }, f.x - dx / (d || 1) * 12, f.y - 30);
  }
  addFlash(mx, my, R * 3, 16, p.col); addFlash(mx, my, R * 2.4, 16, q.col); addFlash(mx, my, R * 1.6, 10, '255,255,255');
  addRing(mx, my, 10, R * 3.4, 26, '255,255,255', 7); addRing(mx, my, 6, R * 2.6, 22, p.col, 5); addRing(mx, my, 6, R * 2.2, 20, q.col, 5);
  for (let i = 0; i < 70; i++) { const a = rand(0, 6.28), s = rand(4, 16 + 8 * tot); addSpark(mx, my, Math.cos(a) * s, Math.sin(a) * s, rand(12, 26), i % 3 === 0 ? '255,255,255' : i % 2 ? p.col : q.col); }
  smokeBurst(mx, my, 10, R * 0.5, 0, -3, 40);
  impactFx(mx, my, 1, R);
  impactT = 5; flashA = Math.max(flashA, 0.5);
  if (game.roundState === 'fight') slowmo = Math.max(slowmo, 24);
  Sfx.clash(tot); addText('CLASH!', mx, my - 50, '255,255,255');
  const d = p.c - q.c;
  if (Math.abs(d) > 0.35) { // the stronger blast punches through, weakened
    const s = d > 0 ? p : q, w = d > 0 ? q : p;
    w.dead = true; s.c = Math.abs(d) * 0.8; s.r = blastRadius(s.c);
  } else { p.dead = true; q.dead = true; }
}
// How each element's blast behaves on impact
const ELEM_BLAST = {
  null: { dmg: 1, kb: 1, pow: 1, rad: 1 },
  fire: { dmg: 1, kb: 0.9, pow: 1, rad: 1.05, burn: true },     // fireball: burns
  water: { dmg: 0.75, kb: 1.6, pow: 0.8, rad: 1.1 },               // water orb: a huge shove
  earth: { dmg: 1.25, kb: 0.95, pow: 1.25, rad: 0.85 },            // boulder: heavy, shatters into flying rock
  wind: { dmg: 0.8, kb: 1.2, pow: 0.6, rad: 1.2, lift: true }      // cyclone: throws them skyward
};
function explode(p) {
  const E = ELEM_BLAST[p.elem] || ELEM_BLAST.null, c = p.c, R = (30 + 140 * c) * E.rad * (p.rMul || 1);
  if (p.elem === 'fire' || c > 0.6) igniteArea(p.x, p.y, R * 0.6, p.elem === 'fire' ? 0.12 : 0.04);
  { // extra punch on top of the blast itself
    const col = p.elem === 'fire' ? '255,130,40' : p.elem === 'water' ? '90,170,255' : p.col || '255,255,255';
    addRing(p.x, p.y, R * 0.3, R * 2.4, 24, '255,255,255', 4 + 6 * c); addRing(p.x, p.y, R * 0.2, R * 3.2, 32, col, 3 + 4 * c);
    for (let i = 0; i < 16 + 40 * c; i++) { const a = rand(0, 6.28), v = rand(4, 10 + 18 * c); addAura(p.x, p.y, Math.cos(a) * v, Math.sin(a) * v, rand(14, 28), i % 2 ? col : '255,255,255', 3 + 5 * c); }
    camKick = Math.max(camKick, 0.04 + 0.1 * c); shakeAt(8 + 22 * c, p.x, p.y);
    if (c > 0.75) { impactT = Math.max(impactT, 2); flashA = Math.max(flashA, 0.35); }
    if (c > 0.5) addShockwave(p.x, p.y, 200 + 400 * c, c);
    else if (c > 0.45) flashA = Math.max(flashA, 0.18 + 0.2 * c);
    if (c > 0.5) envSfx(p.x, p.y, () => Sfx.surge(0.5 + 0.5 * c));
  }
  for (const b of bodies.slice()) {
    if (b.M <= 0 || Math.hypot(b.x - p.x, b.y - p.y) > R + b.rad) continue;
    if ((b.isBoat || b.boatPiece) && c > 0.3 && b.M > 120) breakBoat(b, p.x, p.y, 6 + 10 * c);
    if (b.M <= 0) continue;
    if (b.vehicle) { crumpleBody(b, p.x, p.y, b.x - p.x, b.y - p.y, 10 + 22 * c); crumbleBody(b, p.x, p.y, R * 0.3, p.vx * 0.2, -3); if (b.car && c > 0.35) igniteCar(b, Math.floor(rand(20, 50))); }
    else crumbleBody(b, p.x, p.y, R * 0.7, p.vx * 0.2, -3);
    const d = Math.hypot(b.x - p.x, b.y - p.y) || 1, k = (6 + 10 * c) / Math.sqrt(Math.max(1, b.M / 150));
    b.vx += (b.x - p.x) / d * k; b.vy += (b.y - p.y) / d * k - 1; b.av += rand(-0.03, 0.03); b.rest = 0;
    if (b.train && c > 0.3) derailTrain(b, 'DERAILED!');
    if (b.plane != null || b.wreck) { if (b.M > 500 && c > 0.25) breakAircraft(b, p.x, p.y, 6 + 10 * c, 'SHOT DOWN!'); else if (b.fly) crashAircraft(b, 'SHOT DOWN!'); }
  }
  carve(p.x, p.y, R, (2.4 + 2.6 * c) * E.pow, { debris: 0.35, out: (5 + 10 * c) * (p.elem === 'water' ? 1.6 : 1), vx: p.vx * 0.2, vy: p.vy * 0.2, frag: 0.5, settle: 0.7, scorch: p.elem !== 'water', steam: p.elem === 'fire' });
  if (p.elem === 'water') for (let i = 0; i < 60 + 140 * c; i++) { const a = rand(0, 6.28), sp2 = rand(2, 8 + 6 * c); spawnDrop(p.x + Math.cos(a) * 6, p.y + Math.sin(a) * 6, Math.cos(a) * sp2, Math.sin(a) * sp2 - 3); }
  if (c > 0.5) { // split the ground around it, smoke, flatten every window nearby
    const nf = 3 + Math.round(4 * c);
    for (let i = 0; i < nf; i++) { const a = rand(0, 6.28); crackWalk((p.x + Math.cos(a) * R * 0.8) / CELL, (p.y + Math.sin(a) * R * 0.8) / CELL, a, 15 + 40 * c, 0, true); }
    if (p.elem !== 'water') smokeBurst(p.x, p.y, 6 + (10 * c) | 0, R * 0.5, 0, -3, 30 + 30 * c);
    shatterGlass(p.x, p.y, R * 3);
    impactT = Math.max(impactT, 3); flashA = Math.max(flashA, 0.25 + 0.3 * c);
    if (game.roundState === 'fight') slowmo = Math.max(slowmo, Math.round(15 + 25 * c));
  }
  const o = other(p.owner);
  if (canHit(o)) {
    const ox = o.x, oy = o.y - o.h / 2, dx = ox - p.x, dy = oy - p.y, d = Math.hypot(dx, dy);
    if (d < R + 24) {
      const f = 1 - d / (R + 24) * 0.5, k = (10 + 26 * c) * f * E.kb, nx = dx / (d || 1), ny = dy / (d || 1);
      const h = { dmg: (50 + 200 * c) * f * E.dmg * (p.dm || 1), kbx: nx * k + Math.sign(p.vx) * 4, kby: ny * k - 5, hs: Math.round(5 + 10 * c), stun: 24, proj: true };
      if (E.lift) { h.kbx *= 0.4; h.kby = -(14 + 22 * c); } // cyclone: up, up and away
      applyHit(p.owner, o, h, ox - nx * 12, oy - ny * 12);
      if (E.burn) o.burn = Math.max(o.burn || 0, Math.round(120 + 120 * c));
    }
  }
  if (p.tsunami) { // the orb bursts: a wall of real water floods out from the impact
    const gx = (p.x / CELL) | 0, gy = (p.y / CELL) | 0, rr = 22;
    for (let y = gy - rr; y <= gy + rr; y++) for (let x = gx - rr; x <= gx + rr; x++)
      if ((x - gx) ** 2 + (y - gy) ** 2 < rr * rr && y > 2 && y < GH - 6) addWater(x, y);
    for (let i = 0; i < 260; i++) { const a = rand(0, 6.28), sp2 = rand(4, 18); spawnDrop(p.x + Math.cos(a) * 10, p.y + Math.sin(a) * 10, Math.cos(a) * sp2, Math.sin(a) * sp2 - 4); }
    for (const q of parts) if (q.k === 0 || q.k === 1 || q.k === 6) { const ex = q.x - p.x, ey = q.y - p.y, e = Math.hypot(ex, ey); if (e < R * 2.2 && e > 1) { q.vx += ex / e * 9; q.vy += ey / e * 6 - 3; q.rest = 0; } }
    for (const b of bodies) { const ex = b.x - p.x, ey = b.y - p.y, e = Math.hypot(ex, ey); if (e < R * 2 && e > 1) { const k = 8 / Math.sqrt(Math.max(1, b.M / 100)); b.vx += ex / e * k; b.vy += ey / e * k - 2; b.rest = 0; } }
    addRing(p.x, p.y, R * 0.5, R * 3, 22, '170,220,255', 6); Sfx.splash(1); Sfx.splash(0.8);
  }
  if (p.zap) { for (let k = 0; k < 8; k++) { const a = rand(0, 6.28); lightning(p.x, p.y, p.x + Math.cos(a) * R * 1.5, p.y + Math.sin(a) * R * 1.5, k % 2 ? '255,255,255' : '170,210,255'); } Sfx.thunder(); }
  if (p.nova) { // a second, wider shockwave and a lingering glow
    addRing(p.x, p.y, R, R * 4, 30, p.col, 8); addRing(p.x, p.y, R * 0.5, R * 2.5, 20, '255,255,255', 4);
    camKick = Math.max(camKick, 0.12); addShake(16); flashA = Math.max(flashA, 0.6);
    for (let i = 0; i < 6; i++) { const a = rand(0, 6.28); crackWalk((p.x + Math.cos(a) * R) / CELL, (p.y + Math.sin(a) * R) / CELL, a, 40, 0, true); }
  }
  // element-specific spectacle
  if (p.elem === 'fire') {
    for (let i = 0; i < 30 + 50 * c; i++) { const a = rand(0, 6.28), s = rand(2, 9 + 10 * c); addAura(p.x, p.y, Math.cos(a) * s, Math.sin(a) * s - 1, rand(18, 34), Math.random() < 0.5 ? '255,170,50' : '255,80,20', rand(4, 9 + 8 * c)); }
    for (let i = 0; i < 20; i++) addSpark(p.x, p.y, rand(-8, 8), rand(-10, 2), rand(16, 30), '255,210,100');
    addFlash(p.x, p.y, R * 3, 16, '255,120,30');
  } else if (p.elem === 'water') {
    for (let i = 0; i < 40 + 60 * c; i++) { const a = rand(0, 6.28), s = rand(3, 12 + 10 * c); addSpark(p.x, p.y, Math.cos(a) * s, Math.sin(a) * s - 2, rand(14, 28), Math.random() < 0.5 ? '170,220,255' : '230,245,255'); }
    for (let i = 0; i < 12; i++) addDust(p.x + rand(-R, R) * 0.5, p.y + rand(-R, R) * 0.3, rand(-3, 3), rand(-2, 0), rand(14, 28), rand(30, 60), '200,225,245'); // mist
    addFlash(p.x, p.y, R * 2.4, 12, '120,190,255');
  } else if (p.kind === 'boulder') { // shatters into tumbling chunks of rock
    const n = 5 + Math.round(8 * c);
    for (let i = 0; i < n && bodies.length < MAX_BODIES; i++) {
      const a = rand(0, 6.28), sz = 2 + ((Math.random() * 3) | 0), gx = Math.floor(p.x / CELL), gy = Math.floor(p.y / CELL) - 2;
      const cells = [];
      for (let y = 0; y < sz; y++) for (let x = 0; x < sz; x++) if (Math.random() < 0.85) cells.push([gx + x, gy + y, STONE, rand(-10, 10) | 0]);
      if (cells.length) makeBodyCells(cells, Math.cos(a) * rand(4, 10), Math.sin(a) * rand(4, 10) - 4, rand(-0.3, 0.3), 3, null);
    }
  } else if (p.kind === 'cyclone') {
    for (const q of parts) if (q.k === 0) { const ex = q.x - p.x, ey = q.y - p.y, e = Math.hypot(ex, ey); if (e < R * 2.5 && e > 1) { q.vx += ex / e * 6; q.vy += -8 - rand(0, 6); q.rest = 0; } }
    for (let i = 0; i < 24; i++) { const a = rand(0, 6.28); addStreak(p.x + Math.cos(a) * R * 0.5, p.y + Math.sin(a) * R * 0.5, -Math.sin(a), -Math.abs(Math.cos(a)), 30); }
  }
  for (let i = 0; i < 20 + 60 * c; i++) { const a = rand(0, 6.28), s = rand(3, 10 + 18 * c); addSpark(p.x, p.y, Math.cos(a) * s, Math.sin(a) * s, rand(10, 24), i % 4 ? p.col : '255,255,255'); }
  addFlash(p.x, p.y, R * 2.5, 14, p.col); addFlash(p.x, p.y, R * 1.2, 10, '255,255,255');
  impactFx(p.x, p.y, 0.35 + 0.65 * c, R);
  Sfx.boom(Math.min(1, 0.4 + 0.7 * c)); if (c > 0.6) Sfx.rumble(c * 0.8);
}
// --------------------------------------------------------------------- AI
class AI {
  constructor(idx) {
    this.idx = idx; this.q = []; this.hist = []; this.lastAtk = null; this.blockT = 0; this.cool = 0;
    this.stuckT = 0; this.sx = 0; this.sy = 0; this.navCd = 0; this.meteor = false; this.mode = 'neutral'; this.modeT = 0;
    this.specCd = 0; this.blastCd = 0;
  }
  // a script of inputs played back frame by frame: [{k: {key: true...}, n: frames}]
  run(steps) { this.q = steps.map(s => ({ k: s.k || {}, n: s.n || 1 })); }
  // what the CPU "sees" of you, a reaction-time ago (harder = sharper reflexes)
  look(o) {
    this.hist.push({ state: o.state, x: o.x, y: o.y, vx: o.vx, vy: o.vy, atk: o.atk, at: o.atk ? o.atk.t : 0, ch: o.charge || 0, facing: o.facing, rush: o.rush, onGround: o.onGround });
    if (this.hist.length > 40) this.hist.shift();
    const d = Math.round(clamp(14 / SET.cpu, 5, 26));
    return this.hist[Math.max(0, this.hist.length - 1 - d)];
  }
  // how much is in the way between two points: [solid samples, steel samples]
  sight(x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(d / 10));
    let solid = 0, steel = 0;
    for (let k = 1; k < n; k++) {
      const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n;
      if (y < 0 || y >= WORLD_H) continue;
      const m = grid[((y / CELL) | 0) * GW + WX(Math.floor(x / CELL))];
      if (m) { solid++; if (m === METAL) steel++; }
    }
    return [solid, steel];
  }
  get() {
    const me = fighters[this.idx], o = fighters[1 - this.idx], inp = blankInput();
    if (game.roundState !== 'fight' || me.ko) { this.q = []; return inp; }
    const S = this.look(o), cpu = SET.cpu;
    const dx = o.x - me.x, dy = o.y - me.y, adx = Math.abs(dx), dist = Math.hypot(dx, dy);
    const tw = dx > 0 ? 'right' : 'left', aw = dx > 0 ? 'left' : 'right';
    // aim like a mouse player, leading a moving target
    const lead = clamp(dist / 40, 0, 8);
    inp.aimX = o.x + o.vx * lead + rand(-12, 12) / cpu; inp.aimY = o.y - 30 + o.vy * lead + rand(-12, 12) / cpu;
    if (this.cool > 0) this.cool--; if (this.specCd > 0) this.specCd--; if (this.blastCd > 0) this.blastCd--; if (this.navCd > 0) this.navCd--;

    // ---- got hit: drop whatever we were doing
    if (me.state === 'hitstun' || me.state === 'launched' || me.state === 'down') { this.q = []; this.blockT = 0; }
    if (me.buried) { inp.pursue = (frame + this.idx) % 8 < 3; return inp; }
    if (me.state === 'down' && me.t > 14 && Math.random() < 0.15 * cpu) { inp.jump = (frame + this.idx) % 8 < 3; return inp; }

    // ---- launched: recover the moment we're allowed to, then come straight back
    if (me.state === 'launched') {
      if (me.t >= (me.tumble || 20) && Math.random() < 0.25 * cpu) { inp.jump = true; this.meteor = me.y < o.y - 200 && Math.random() < 0.6; }
      return inp;
    }
    if (me.state === 'wallrun') { inp[me.wallS > 0 ? 'right' : 'left'] = true; inp.up = true; inp.jump = me.t > 12 && Math.random() < 0.1; if (inp.jump) inp[tw] = true; return inp; }
    if (me.state === 'wallcling') {
      if (o.y < me.y - 120 && me.wrBudget > 0) { inp[me.wallS > 0 ? 'right' : 'left'] = true; inp.up = true; return inp; } // they're above: run up the wall after them
      if (me.t > 4 + 20 / cpu) { inp.jump = true; if (Math.sign(dx) === -me.wallS) inp[tw] = true; }
      else inp[me.wallS > 0 ? 'right' : 'left'] = true;
      return inp;
    }

    // ---- they've been launched: chase them down and slam them (the payoff of every combo)
    if (canPursue(me, o) && o.t > 3 && Math.random() < 0.18 * cpu) { this.q = []; inp.pursue = true; return inp; }

    // ---- playing back a combo / charge
    if (this.q.length) {
      const s = this.q[0];
      Object.assign(inp, s.k);
      if (s.k.toward) { inp[tw] = true; delete inp.toward; }
      if (--s.n <= 0) this.q.shift();
      return inp;
    }
    if (me.state !== 'free' && me.state !== 'dash' && !(me.state === 'attack' && me.atk && me.atk.hit)) return inp;

    // ---- meteor back down onto them
    if (this.meteor && !me.onGround && me.state === 'free') {
      inp.down = true; if (adx > 30) inp[tw] = true;
      if (adx < 60 && dy > 0 && dy < 200) { inp.atkD = true; this.meteor = false; }
      return inp;
    }
    if (me.onGround) this.meteor = false;

    // ---- defence, based on what we saw a reaction-time ago
    const sdx = me.x - S.x, sd = Math.hypot(sdx, me.y - S.y), facingMe = Math.sign(sdx) === S.facing || S.atk && S.atk.aimAng != null;
    if (this.wasBlocking && !me.blockstun && me.state === 'free' && dist < 110 && Math.random() < 0.7 * Math.min(1, cpu)) { // blocked it: punish
      this.wasBlocking = false; this.blockT = 0;
      this.run([{ k: { atkF: true }, n: 2 }, { n: 4 }, { k: { atkF: true }, n: 2 }, { n: 4 }, { k: { atkF: true }, n: 2 }, { n: 6 }]); return inp;
    }
    this.wasBlocking = me.blockstun;
    if (this.blockT > 0) { this.blockT--; inp.block = true; if (me.blockstun && Math.random() < 0.05 * cpu && me.dodgeCD <= 0) { inp.dodge = true; inp[aw] = true; } return inp; }
    if (S.state === 'attack' && S.atk && S.atk !== this.lastAtk && sd < 150 && facingMe && me.state === 'free') {
      this.lastAtk = S.atk;
      const r = Math.random();
      if (r < 0.5 * cpu) { this.blockT = 14 + (Math.random() * 14 | 0); inp.block = true; return inp; } // guard (a fresh press right before it lands parries)
      if (r < 0.62 * cpu && me.dodgeCD <= 0) { inp.dodge = true; inp[Math.random() < 0.6 ? tw : aw] = true; return inp; } // roll through / away
    }
    if ((S.state === 'rush' || (S.state === 'dash' && Math.sign(S.vx) === Math.sign(me.x - S.x))) && sd < 320 && Math.random() < 0.3 * cpu) {
      if (me.dodgeCD <= 0 && Math.random() < 0.5) { inp.dodge = true; inp.up = !me.onGround; return inp; }
      this.blockT = 16; inp.block = true; return inp;
    }
    if (S.state === 'dive' && adx < 140 && dy > 40 && me.dodgeCD <= 0 && Math.random() < 0.3 * cpu) { inp.dodge = true; inp[aw] = true; return inp; }
    // they're winding up: punish it if we're close, otherwise get ready to guard
    if ((S.state === 'charge' || S.state === 'bcharge' || S.state === 'dcharge') && sd < 160 && Math.random() < 0.08 * cpu) {
      if (Math.random() < 0.7) { this.run([{ k: { toward: true }, n: 3 }, { k: { atkF: true }, n: 2 }, { n: 3 }, { k: { atkF: true }, n: 2 }, { n: 3 }, { k: { atkF: true }, n: 2 }]); return inp; }
      this.blockT = 30; inp.block = true; return inp;
    }
    if ((S.state === 'charge' || S.state === 'bcharge') && sd < 200 && Math.random() < 0.05 * cpu) { this.blockT = 22; inp.block = true; return inp; }
    // incoming projectiles: jump them, dodge them, or guard
    for (const p of projs) {
      if (p.owner === me || p.dead) continue;
      const px = me.x - p.x, py = me.y - 30 - p.y, pd = Math.hypot(px, py);
      if (pd > 300 || px * p.vx + py * p.vy <= 0) continue; // not coming at us
      if (Math.random() > 0.12 * cpu) continue;
      const r = Math.random();
      if (r < 0.4 && me.dodgeCD <= 0) { inp.dodge = true; inp[p.vx > 0 ? 'right' : 'left'] = Math.random() < 0.5; return inp; }
      if (r < 0.75) { this.run([{ k: { jump: true }, n: 6 }, { n: 4 }, { k: { jump: true }, n: 4 }]); return inp; }
      this.blockT = 20; inp.block = true; return inp;
    }
    // they're right in our face and not attacking: sometimes hold guard for a beat
    const closing = Math.sign(S.vx) === Math.sign(me.x - S.x) && Math.abs(S.vx) > 2;
    if (sd < 110 && (S.state === 'free' || S.state === 'dash') && facingMe && Math.random() < (closing ? 0.06 : 0.015) * cpu) { this.blockT = 8 + (Math.random() * 8 | 0); inp.block = true; return inp; }

    // ---- ultimate ready and they're out in the open: call it down on them
    if (me.ult >= 100 && !me.ultUsed && canSpecial(me) && dist < 900 && this.cool <= 0 && Math.random() < 0.02 * cpu) { this.cool = 30; inp.ult = true; return inp; }
    // ---- carrying something: get into range and hurl it at them
    if (me.held && me.state === 'free') {
      this.holdT = (this.holdT || 0) + 1;
      const [hs] = this.sight(me.x, me.y - 90, o.x, o.y - 34);
      if ((dist > 110 && dist < 750 && hs < 6) || this.holdT > 110) { inp.pursue = (frame + this.idx) % 4 === 0; return inp; } // let fly
      if (dist <= 110) inp[aw] = true; else inp[tw] = true; // back off to throwing range / close in
      return inp;
    }
    this.holdT = 0;
    // ---- out of each other's reach: pick something up to throw (a car, rubble, a person), or tear a chunk off a wall
    if (me.state === 'free' && me.onGround && dist > 140 && dist < 900 && this.cool <= 0 && Math.random() < 0.05 * cpu) {
      this.cool = 25;
      if (grabbable(me) || Math.random() < 0.25) { inp.pursue = true; return inp; }
    }
    // ---- they're way below us (or above): fully charge a launch and drill straight down (or up) after them
    if (me.state === 'free' && me.dashes > 0 && this.navCd <= 0 && Math.abs(dy) > 520 && adx < 500 && Math.random() < 0.05 * cpu) {
      this.navCd = 240;
      this.run([{ k: { dash: true }, n: 44 }, { n: 2 }]);
      return inp;
    }
    // ---- getting there: the city is in the way more often than not
    const [solid, steel] = this.sight(me.x, me.y - 34, o.x, o.y - 34);
    const blocked = solid > 2;
    if (me.state === 'free') {
      if (Math.hypot(me.x - this.sx, me.y - this.sy) > 40) { this.sx = me.x; this.sy = me.y; this.stuckT = 0; } else if (dist > 120) this.stuckT++;
    }
    if (me.state === 'free' && this.navCd <= 0 && me.dashes > 0 && ((blocked && steel < 4 && dist > 160 && Math.random() < 0.04) || this.stuckT > 45 || (dist > 1100 && Math.random() < 0.01))) {
      // charge up a launch and bore straight through whatever's between us
      this.navCd = 150; this.stuckT = 0;
      const hold = Math.round(rand(10, 22));
      this.run([{ k: { dash: true }, n: hold }, { n: 2 }]);
      return inp;
    }
    if (blocked && steel >= 4) { // a steel wall: go over it
      inp[tw] = true; inp.boost = true;
      inp.jump = (frame + this.idx * 5) % 12 < 4;
      return inp;
    }

    // ---- in the air with them
    if (!o.onGround && dy < -60) {
      if (adx > 30) inp[tw] = true;
      if (me.vy > -4 && (frame + this.idx * 3) % 10 < 4) inp.jump = true; // keep jumping up after them
      if (dist < 90) { inp[dy < -30 ? 'atkU' : 'atkF'] = (frame % 6) < 3; }
      if (dist > 400 && me.dashes > 0 && this.navCd <= 0) { this.navCd = 50; this.run([{ k: { dash: true }, n: 18 }, { n: 2 }]); }
      return inp;
    }
    if (!me.onGround && dy > 60 && adx < 200) { // above them: drop on them
      inp.down = true; if (adx > 20) inp[tw] = true;
      if (adx < 70 && dy < 160) inp.atkD = true;
      return inp;
    }

    // ---- far: close the gap (and pepper them on the way)
    if (dist > 450) {
      inp[tw] = true; inp.boost = true;
      if (dy < -90 && (frame + this.idx * 7) % 14 < 5) inp.jump = true;
      if (!blocked && canSpecial(me) && me.scd[1] <= 0 && this.specCd <= 0 && Math.random() < 0.015 * cpu) { this.specCd = 120; inp.spec2 = true; }
      else if (!blocked && me.energy > 50 && this.blastCd <= 0 && Math.random() < 0.01 * cpu) { this.blastCd = 150; this.run([{ k: { blast: true }, n: Math.round(rand(12, 40)) }, { n: 2 }]); }
      return inp;
    }
    // ---- mid range: get in, sometimes with a dash strike or a projectile
    if (adx > 80 || Math.abs(dy) > 70) {
      inp[tw] = true; inp.boost = adx > 220;
      if (dy < -80 && me.onGround && Math.random() < 0.1) this.run([{ k: { jump: true, toward: true }, n: 8 }]);
      const r = Math.random();
      if (r < 0.02 * cpu && me.dashes > 0 && adx < 300) { this.run([{ k: { dash: true, toward: true }, n: 2 }, { k: { toward: true }, n: 3 }, { k: { atkF: true }, n: 2 }]); return inp; } // dash-in strike
      if (r < 0.03 * cpu && canSpecial(me) && me.scd[1] <= 0 && this.specCd <= 0) { this.specCd = 120; inp.spec2 = true; return inp; }
      return inp;
    }

    // ---- point blank: the combo game
    if (this.cool > 0) { if (Math.random() < 0.15) inp[aw] = true; return inp; }
    const r = Math.random();
    const hurt = o.state === 'hitstun';
    if (canSpecial(me) && me.scd[0] <= 0 && o.onGround && r < 0.12 * cpu) { inp.spec1 = true; this.cool = 6; return inp; } // launcher -> chase them up
    if (r < 0.55 || hurt) { // jab, jab, FINISHER (launches) -> F slam above
      this.run([{ k: { atkF: true }, n: 2 }, { n: 4 }, { k: { atkF: true }, n: 2 }, { n: 4 }, { k: { atkF: true }, n: 2 }, { n: 8 }]);
      this.cool = Math.round(rand(2, 10) / cpu); return inp;
    }
    if (r < 0.72) { // a charged smash: fully charged ones break guard
      const c = Math.round(rand(10, 45));
      this.run([{ k: { atkF: true }, n: 9 + c }, { n: 3 }]); this.cool = 18; return inp;
    }
    if (r < 0.84) { this.run([{ k: { atkU: true }, n: Math.round(rand(9, 40)) }, { n: 3 }]); this.cool = 14; return inp; } // uppercut into the sky
    if (r < 0.92 && me.dodgeCD <= 0) { inp.dodge = true; inp[tw] = true; this.cool = 10; return inp; } // roll behind them
    this.cool = Math.round(rand(10, 30) / cpu); // reset to neutral
    return inp;
  }
}
let ais = [new AI(0), new AI(1)];

// ------------------------------------------------------------- game state
const game = { mode: 'title', vsCPU: true, round: 1, wins: [0, 0], roundState: 'fight', t: 0, koT: 0, victoryShown: false, victoryT: 0, overWinner: -1 };
let frame = 0;
const cam = { x: WORLD_W / 2, y: WORLD_H * 0.6, z: 1 };

function stopHums() { stopDiveSounds(); for (const f of fighters) { if (f.hum) { Sfx.humStop(f.hum); f.hum = null; } if (f.whistle) { Sfx.humStop(f.whistle); f.whistle = null; } } }
function nextRound() { if (!game.awaitNext) return; game.awaitNext = false; game.round++; newRound(); }
// pick a fresh pair of spots ~180 cells apart: dry, and standing on the first solid thing from the sky down
function pickSpawns() {
  for (let tries = 0; tries < 200; tries++) {
    const c = Math.floor(rand(0, GW)), a = c - 92, b = c + 92;
    const ok = [a, b].every(x => { const top = topSolid(x); return top > 60 && top >= surf[WX(x)] - 3 && !water[(top - 1) * GW + WX(x)] && !water[top * GW + WX(x)] && grid[top * GW + WX(x)] !== GLASS; }); // open ground, not a rooftop
    if (ok) { spawnCols = [a, b]; return; }
  }
}
function topSolid(x) { const gx = WX(x); for (let y = 30; y < GH; y++) if (grid[y * GW + gx] || water[y * GW + gx]) return y; return GH - 1; }
const spawnAt = x => [x * CELL + 2, topSolid(x) * CELL];
function newRound() {
  freeCam = false; drips = [];
  game.awaitNext = false; game.replayed = false; rpReset(); stopDiveSounds();
  roundStats = blankStats();
  wreck.x0 = wreck.y0 = 1e9; wreck.x1 = wreck.y1 = -1e9; wreck.n = 0;
  stopHums();
  // the title-screen demo shows off random characters; matches use the picks
  const picks = game.mode === 'play' && game.picks ? game.picks : [(Math.random() * CHARS.length) | 0, (Math.random() * CHARS.length) | 0];
  ruptures.length = 0;
  genLevel();
  pickSpawns(); // somewhere new each round
  bodies.length = 0; parts.length = 0; projs.length = 0; texts.length = 0; camFocus = null; hazards.length = 0;
  sky.t = [Math.floor(rand(120, 600)), Math.floor(rand(60, 300)), Math.floor(rand(200, 900))];
  fighters = [
    new Fighter(0, spawnAt(spawnCols[0])[0], spawnAt(spawnCols[0])[1], CHARS[picks[0]]),
    new Fighter(1, spawnAt(spawnCols[1])[0], spawnAt(spawnCols[1])[1], CHARS[picks[1]])
  ];
  for (const f of fighters) if (bodySolid(f)) clearBody(f);
  ais = [new AI(0), new AI(1)];
  spawnBoat();
  spawnTraffic();
  spawnCivs();
  game.roundState = game.mode !== 'play' ? 'fight' : 'intro';
  game.t = 0; game.koT = 0; game.victoryShown = false; game.victoryT = 0;
  hitstop = 0; slowmo = 0; shake = 0;
  cam.x = (fighters[0].x + fighters[1].x) / 2; cam.y = fighters[0].y - 100;
}
function startMatch(vsCPU) {
  boostOn[0] = boostOn[1] = false;
  game.mode = 'play'; game.vsCPU = vsCPU; game.round = 1; game.wins = [0, 0]; game.overWinner = -1;
  paused = false;
  newRound();
}
function doKO(winner, loser) {
  if (loser.ko) return;
  loser.ko = true;
  if (game.roundState !== 'over') { game.roundState = 'ko'; game.koT = 0; game.victoryShown = false; }
  slowmo = 90; impactT = 6; flashA = 0.6;
  Sfx.ko();
}
function updateRound() {
  game.t++;
  if (game.roundState === 'intro' && game.t > 110) game.roundState = 'fight';
  else if (game.roundState === 'ko') {
    game.koT++;
    const Lf = fighters.find(f => f.ko), W = other(Lf);
    if (!game.victoryShown && ((Lf.state === 'down' && game.koT > 70) || game.koT > 420)) {
      game.victoryShown = true; game.victoryT = 0;
      if (game.mode === 'play') commitRound(W);
      if (W.state === 'free' && W.onGround) { W.state = 'victory'; W.t = 0; }
    }
    if (game.victoryShown && ++game.victoryT > 150 && !game.awaitNext) {
      if (game.mode !== 'play') { newRound(); return; }
      game.wins[W.idx]++;
      if (game.wins[W.idx] >= 2) { game.roundState = 'over'; game.overWinner = W.idx; if (!isAI(W)) { records.total.matchesWon = (records.total.matchesWon || 0) + 1; saveRecords(); } }
      else { game.awaitNext = true; game.waitT = 0; }
    }
    if (game.awaitNext && ++game.waitT > 40 && fighters.some(f => !isAI(f) && f.inp.jump && !(f.prev && f.prev.jump))) nextRound();
  }
}
function onKey(code) {
  Sfx.init();
  if (replay) { rpEnd(); return; }
  if (settingsOpen) { if (code === 'Escape') closeSettings(); return; }
  if (game.mode === 'title') {
    if (helpOpen) { if (code === 'Escape' || code === 'KeyH') helpOpen = false; return; }
    if (recordsOpen) { if (code === 'Escape') recordsOpen = false; return; }
    if (code === 'KeyH') helpOpen = true;
    else if (code === 'Digit1' || code === 'Enter') openSelect(true);
    else if (code === 'Digit2') openSelect(false);
    return;
  }
  if (game.mode === 'select') {
    const d = /^(Digit|Numpad)([1-9])$/.exec(code);
    if (d && +d[2] <= CHARS.length) pickChar(+d[2] - 1);
    else if (code === 'Escape') { if (sel.step === 1) sel.step = 0; else { game.mode = 'title'; newRound(); } }
    return;
  }
  if (endCamActive() && !paused && code === 'KeyC') { freeCam = !freeCam; camDrag = null; return; }
  if (freeCam && code === 'Escape') { freeCam = false; return; }
  if (game.awaitNext && !paused && (code === 'Enter' || code === 'Space')) { freeCam = false; nextRound(); return; }
  if (game.roundState === 'over') {
    if (code === 'Enter') { freeCam = false; startMatch(game.vsCPU); }
    else if (code === 'Escape') { game.mode = 'title'; newRound(); }
    return;
  }
  if (helpOpen && (code === 'Escape' || code === 'KeyH' || code === 'KeyP')) { helpOpen = false; return; }
  if (code === 'KeyH') { helpOpen = true; paused = true; stopHums(); return; }
  if (code === 'Escape' || code === 'KeyP') { paused = !paused; if (paused) stopHums(); }
  else if (code === 'KeyN' && paused) { paused = false; newRound(); }
  else if (code === 'KeyR' && paused) { stopHums(); startMatch(game.vsCPU); }
  else if (code === 'KeyQ' && paused) { paused = false; game.mode = 'title'; newRound(); }
}

function tick() {
  if (paused) return;
  if (hitstop > 0) { hitstop--; for (const f of fighters) if (f.shakeT > 0) f.shakeT--; return; }
  frame++;
  for (const f of fighters) { if (f.hitGlow > 0) f.hitGlow--; if (f.hurtGlow > 0) f.hurtGlow--; }
  if (game.mode === 'play' && game.roundState !== 'intro') for (const f of fighters) {
    best(roundStats.alt, surf[WX(Math.floor(f.x / CELL))] * CELL - f.y, f.idx);
    best(roundStats.speed, Math.hypot(f.vx, f.vy), f.idx);
  }
  wrapWorld();
  for (const f of fighters) { f.prev = f.inp; f.inp = getInput(f.idx); }
  if (slowmo > 0 && fighters.some(f => f.state === 'launched' && f.vy > 12 && f.vy > Math.abs(f.vx) * 0.5)) slowmo = 0;
  latch.clear();
  updateLakeLife();
  for (const f of fighters) updateHeld(f);
  updateCivs();
  updateUnderground();
  updateTraffic();
  updateFires();
  updateRubble();
  updateDiveSounds();
  for (const f of fighters) boostFx(f);
  for (const f of fighters) updateFighter(f, other(f));
  beamClash();
  updateRuptures();
  updateHazards();
  updateWater();
  bodyChecks();
  separateFighters();
  updateProjectiles();
  updateSkyTraffic();
  updateBodies();
  collideBodies();
  updateParticles();
  updatePending();
  updateTexts();
  if (structDirty && frame - lastStruct > 4) checkStructure();
  // anything that moved a fighter after their pose was built (popped out of rubble, shoved by debris) carries the limbs along
  for (const f of fighters) {
    const dx = f.x - (f.jx ?? f.x), dy = f.y - (f.jy ?? f.y);
    if (!dx && !dy) continue;
    for (const k in f.joints) { f.joints[k][0] += dx; f.joints[k][1] += dy; }
    if (f.rag) for (const k in f.rag.q) { f.rag.q[k][0] += dx; f.rag.q[k][1] += dy; }
    f.jx = f.x; f.jy = f.y;
  }
  updateRound();
  updateCamera();
  shake *= 0.86; if (shake < 0.1) shake = 0;
  envLoad *= 0.96;
  camKick *= 0.85;
}

// After a K.O. you can fly the camera around to admire the damage: C toggles it,
// WASD / arrows move, Q / E or the mouse wheel zoom, drag with the mouse to pan.
let freeCam = false, camWheel = 0, camDrag = null;
const endCamActive = () => game.mode === 'play' && (game.roundState === 'over' || (game.roundState === 'ko' && game.victoryShown && game.victoryT > 45));
function updateFreeCam() {
  const k = c => keys[c], sp = 22 / cam.z;
  cam.x += ((k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0)) * sp;
  cam.y += ((k('KeyS') || k('ArrowDown') ? 1 : 0) - (k('KeyW') || k('ArrowUp') ? 1 : 0)) * sp;
  let zf = 1;
  if (k('KeyE') || k('Equal') || k('NumpadAdd')) zf *= 1.03;
  if (k('KeyQ') || k('Minus') || k('NumpadSubtract')) zf /= 1.03;
  if (camWheel) { zf *= Math.pow(1.0015, -camWheel); camWheel = 0; }
  cam.z = clamp(cam.z * zf, zoomMin(), 2.5);
  if (mouse.l) {
    if (camDrag) { cam.x -= (mouse.sx - camDrag[0]) / cam.z; cam.y -= (mouse.sy - camDrag[1]) / cam.z; }
    camDrag = [mouse.sx, mouse.sy];
  } else camDrag = null;
  const hh = VH / 2 / cam.z;
  cam.y = clamp(cam.y, -2000, WORLD_H - hh);
}
function zoomMin() { return Math.max(VW / WORLD_W, VH / (WORLD_H + 300)); }
let camFocus = null;
function updateCamera() {
  // round over: pull back to take in everything that got wrecked
  if (freeCam && !endCamActive()) freeCam = false;
  if (freeCam) { updateFreeCam(); return; }
  if (game.mode === 'play' && (game.roundState === 'over' || (game.roundState === 'ko' && game.victoryShown && game.victoryT > 45))) {
    let x0 = Math.min(fighters[0].x, fighters[1].x), x1 = Math.max(fighters[0].x, fighters[1].x), y0 = Math.min(fighters[0].y, fighters[1].y) - 80, y1 = Math.max(fighters[0].y, fighters[1].y);
    if (wreck.n > 0) { x0 = Math.min(x0, wreck.x0); x1 = Math.max(x1, wreck.x1); y0 = Math.min(y0, wreck.y0); y1 = Math.max(y1, wreck.y1); }
    y0 = Math.min(y0, GROUND_ROW * CELL - 700); // always take in the skyline
    const z = clamp(Math.min(VW / (x1 - x0 + 500), VH / (y1 - y0 + 400)), zoomMin(), 1);
    cam.z += (z - cam.z) * 0.035;
    cam.x += ((x0 + x1) / 2 - cam.x) * 0.04; cam.y += ((y0 + y1) / 2 - cam.y) * 0.04;
    const hw = VW / 2 / cam.z, hh = VH / 2 / cam.z;
    cam.y = Math.min(cam.y, WORLD_H - hh);
    return;
  }
  if (SET.camFollow >= 0.5 && game.mode === 'play' && fighters[0]) {
    const f = fighters[0], sp = Math.hypot(f.vx, f.vy);
    const z = clamp(Math.min(VW / 1000, VH / 700) / (1 + sp / 45), Math.min(zoomMin(), 0.3), 1.2);
    cam.z += (z - cam.z) * (z < cam.z ? 0.12 : 0.04);
    const tx = f.x + clamp(f.vx * 9, -260, 260), ty = f.y - 50 + clamp(f.vy * 6, -200, 200);
    const lag = Math.hypot(tx - cam.x, ty - cam.y), k = clamp(0.14 + lag / 1500, 0.14, 0.5);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    const hw = VW / 2 / cam.z, hh = VH / 2 / cam.z;
    cam.y = Math.min(cam.y, WORLD_H - hh);
    return;
  }
  if (camFocus) { // follow a thrown body until it lands, hold on the impact briefly, then hand back
    const v = camFocus.who;
    camFocus.t++;
    if (camFocus.rel < 0 && (v.onGround || v.state !== 'launched')) camFocus.rel = camFocus.t;
    if ((camFocus.rel >= 0 && camFocus.t - camFocus.rel > 45) || camFocus.t > 200 || !fighters.includes(v)) camFocus = null;
    else {
      const o = fighters.find(q => q !== v) || v;
      const z = clamp(Math.min(VW / 760, VH / 560, VW / (Math.abs(v.x - o.x) + 520), VH / (Math.abs(v.y - o.y) + 420)), Math.min(zoomMin(), 0.16), 1.2);
      cam.z += (z - cam.z) * 0.15;
      cam.x += ((v.x + o.x) / 2 - cam.x) * 0.3; cam.y += ((v.y + o.y) / 2 - 40 - cam.y) * 0.3;
      const hw = VW / 2 / cam.z, hh = VH / 2 / cam.z;
      cam.y = Math.min(cam.y, WORLD_H - hh);
      return;
    }
  }
  const [a, b] = fighters;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 40;
  const dx = Math.abs(a.x - b.x) + 460, dy = Math.abs(a.y - b.y) + 380;
  // zoom out as far as it takes to keep both fighters in frame (fast to zoom out, gentle to come back in),
  // and follow harder the further behind the camera is
  const z = clamp(Math.min(VW / dx, VH / dy), Math.min(zoomMin(), 0.16), 1.5);
  cam.z += (z - cam.z) * (z < cam.z ? 0.2 : 0.06);
  const lag = Math.hypot(mx - cam.x, my - cam.y), k = clamp(0.12 + lag / 1500, 0.12, 0.5);
  cam.x += (mx - cam.x) * k; cam.y += (my - cam.y) * k;
  const hw = VW / 2 / cam.z, hh = VH / 2 / cam.z;

  cam.y = Math.min(cam.y, WORLD_H - hh);
}

// --------------------------------------------------------------- pose/anim
const L = { th: 14, sh: 14, to: 21, ua: 13, fa: 13 };
function poseLocal(Pz) {
  const hipY = -Math.max(Math.cos(Pz.lf1) * L.th + Math.cos(Pz.lf2) * L.sh, Math.cos(Pz.lb1) * L.th + Math.cos(Pz.lb2) * L.sh);
  const sl = Math.sin(Pz.lean), cl = Math.cos(Pz.lean), px = cl, py = sl;
  const hip = [0, hipY];
  const sh = [sl * L.to * 0.86, hipY - cl * L.to * 0.86];
  const neck = [sl * L.to, hipY - cl * L.to];
  const head = [neck[0] + sl * 9, neck[1] - cl * 9];
  const limb = (ox, oy, a1, a2, l1, l2) => { const kx = ox + Math.sin(a1) * l1, ky = oy + Math.cos(a1) * l1; return [[kx, ky], [kx + Math.sin(a2) * l2, ky + Math.cos(a2) * l2]]; };
  const [eF, hF] = limb(sh[0] + px * 6, sh[1] + py * 6, Pz.a1, Pz.a2, L.ua, L.fa);
  const [eB, hB] = limb(sh[0] - px * 8, sh[1] - py * 8, Pz.b1, Pz.b2, L.ua, L.fa);
  const [kF, fF] = limb(px * 3, hipY + py * 3, Pz.lf1, Pz.lf2, L.th, L.sh);
  const [kB, fB] = limb(-px * 3, hipY - py * 3, Pz.lb1, Pz.lb2, L.th, L.sh);
  return { head, sh, hip, eF, hF, eB, hB, kF, fF, kB, fB };
}
function poseJoints(f) {
  const J = poseLocal(f.pose), out = {};
  const rot = f.rotVis || 0, cs = Math.cos(rot), sn = Math.sin(rot), cy = -30;
  const bob = f.bob || 0;
  for (const k in J) {
    // bob raises/lowers the body while the feet stay planted
    let x = J[k][0] * f.facing, y = J[k][1] + bob * (k === 'fF' || k === 'fB' ? 0 : k === 'kF' || k === 'kB' ? 0.5 : 1);
    if (rot) { const ry = y - cy; const nx = x * cs - ry * sn, ny = x * sn + ry * cs; x = nx; y = ny + cy; }
    out[k] = [f.x + x + (f.shiftVis || 0), f.y + y];
  }
  return out;
}
function computeJoints(f) {
  const wr = f.state === 'wallrun';
  // flips: interrupted by anything other than free movement / dodging / dashing, or by landing
  if (f.flip && (!(f.state === 'free' || f.state === 'dodge' || f.state === 'dash') || (f.onGround && f.flip.t > 3))) f.flip = null;
  if (!f.flip && !(f.state === 'dodge' && !f.dodgeAir)) // unwind any leftover spin the short way round
    f.rotVis = ((f.rotVis + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (f.flip) {
    const fl = f.flip; fl.t++;
    const p = Math.min(1, fl.t / fl.dur), e = 1 - (1 - p) * (1 - p);
    f.rotVis = e * Math.PI * 2 * fl.turns * fl.dir;
    f.shiftVis = lerp(f.shiftVis, 0, 0.35);
    if (p >= 1) { f.flip = null; f.rotVis = 0; }
  }
  else if (f.state === 'dodge' && !f.dodgeAir && f.dodgeDir) f.rotVis = (f.t / 18) * Math.PI * 2 * f.dodgeDir; // roll
  else if (f.state === 'dive' || (f.state === 'free' && !f.onGround && f.inp.down && f.vy > 14)) { // nose-dive: head first along the fall
    const tgt = Math.atan2(f.vx, -f.vy), d = ((tgt - f.rotVis + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    f.rotVis += d * 0.35; f.shiftVis = lerp(f.shiftVis, 0, 0.35);
  }
  else if (f.state === 'rush' || f.state === 'pursue') { // tilt the body along the flight path
    const sp = Math.hypot(f.vx, f.vy) || 1;
    const [ux, uy] = f.state === 'rush' ? [f.rush.ux, f.rush.uy] : f.state === 'pursue' ? [f.vx / sp, f.vy / sp] : [(f.diveU || [0, 1])[0], (f.diveU || [0, 1])[1] * 0.6];
    f.rotVis = lerp(f.rotVis, f.facing > 0 ? Math.atan2(uy, ux) : Math.atan2(-uy, -ux), 0.4);
  }
  else {
    let tilt = 0;
    if (f.state === 'attack' && f.atk && f.atk.aimAng != null) tilt = f.onGround ? 0 : f.facing * f.atk.aimAng * 0.35;
    else if (f.state === 'free' && !f.blocking) tilt = f.onGround ? clamp(f.vx * 0.022, -0.3, 0.3) : clamp(f.vx * 0.03, -0.45, 0.45);
    else if (f.state === 'dash') tilt = clamp(f.vx * 0.02, -0.5, 0.5);
    f.rotVis = lerp(f.rotVis, wr ? -f.wallS * Math.PI / 2 : tilt, wr ? 0.35 : 0.18);
  }
  const cl = f.state === 'wallcling';
  f.shiftVis = lerp(f.shiftVis, wr ? -f.wallS * 16 : cl ? -f.wallS * 2 : 0, 0.35);

  f.jx = f.x; f.jy = f.y;
  if (f.rag) { ragStep(f); f.joints = f.rag.p; return; }
  const pj = poseJoints(f);
  if (f.ragBlend > 0 && f.ragFrom) {
    const t = 1 - f.ragBlend, e = t * t * (3 - 2 * t);
    for (const k in pj) { pj[k][0] = lerp(f.x + f.ragFrom[k][0], pj[k][0], e); pj[k][1] = lerp(f.y + f.ragFrom[k][1], pj[k][1], e); }
    f.ragBlend -= 1 / 12;
  }
  for (const k in pj) { // safety net: no limb ever ends up stretched away from the body
    const dx = pj[k][0] - f.x, dy = pj[k][1] - (f.y - 30), d = Math.hypot(dx, dy);
    if (d > 80) { pj[k][0] = f.x + dx / d * 80; pj[k][1] = f.y - 30 + dy / d * 80; }
  }
  f.joints = pj;
}
function updatePose(f) {
  let target, spd = 0.3;
  switch (f.state) {
    case 'free':
      if (f.onGround && f.skidT > 0) { target = POSES.skid; spd = 0.55; break; } // skidding out a landing
      if (!f.onGround && f.inp.down && f.vy > 14) { target = POSES.noseDive; spd = 0.5; break; } // meteor: head first, fist leading
      if (!f.onGround) {
        const ws = wallSide(f), dir = (f.inp.right ? 1 : 0) - (f.inp.left ? 1 : 0);
        if (ws && dir === ws && f.vy > 0) { target = POSES.slide; break; }
        // rising: tucked and driving up; near the top: spread out; falling: legs reach for the ground
        const vy = f.vy;
        const [a, b, t] = vy < 0 ? [POSES.rise, POSES.apex, clamp((vy + 7) / 7, 0, 1)] : [POSES.apex, POSES.fall, clamp(vy / 9, 0, 1)];
        target = {}; for (const k of POSE_KEYS) target[k] = lerp(a[k], b[k], t);
        target.lean += clamp(f.vx * f.facing * 0.03, -0.3, 0.4); // lean into horizontal flight
        spd = 0.22;
      }
      else if (f.blocking) { target = POSES.block; spd = 0.5; }
      else if (f.landT > 0 && f.bigLand && Math.abs(f.vx) < 2.5) { target = POSES.heroLand; spd = 0.6; }
      else if (f.landT > 0) { target = POSES.land; spd = 0.5; }
      else if (f.crouch) target = POSES.crouch;
      else if (Math.abs(f.vx) > 0.8) {
        f.runPhase += Math.abs(f.vx) * 0.085;
        const back = Math.sign(f.vx) !== f.facing; // backpedaling: stay upright, shorter strides
        const p = f.runPhase, s = Math.sin(p) * (f.blocking ? -1 : 1), amp = back ? 0.6 : f.sprint ? 1.2 : 0.85;
        if (!back && f.inp.boost && Math.abs(f.vx) > SPRINT * 0.9) { // boost run: low, arms swept back
          target = Object.assign({}, POSES.boostRun, {
            lf1: s * 1.1 + 0.2, lf2: s * 1.1 - 0.2 - 1.1 * Math.max(0, Math.cos(p)),
            lb1: -s * 1.1 + 0.2, lb2: -s * 1.1 - 0.2 - 1.1 * Math.max(0, -Math.cos(p)), b1: POSES.boostRun.b1 + s * 0.15, a1: POSES.boostRun.a1 - s * 0.15 });
          spd = 0.5; break;
        }
        target = {
          lean: f.blocking ? -0.05 : back ? -0.08 : 0.12 + Math.abs(f.vx) * 0.04,
          a1: -s * 0.9 * amp + 0.3, a2: -s * 0.9 * amp + 1.9, b1: s * 0.9 * amp + 0.3, b2: s * 0.9 * amp + 1.9,
          lf1: s * 0.68 * amp, lf2: s * 0.68 * amp - 0.3 - 0.9 * Math.max(0, Math.cos(p)),
          lb1: -s * 0.68 * amp, lb2: -s * 0.68 * amp - 0.3 - 0.9 * Math.max(0, -Math.cos(p))
        };
        spd = 0.5;
      } else {
        const b = Math.sin(f.t * 0.08) * 0.04;
        target = Object.assign({}, POSES.idle, { lean: POSES.idle.lean + b, a1: POSES.idle.a1 + b });
      }
      break;
    case 'wallcling': target = Math.abs(f.vy) > 1.5 ? POSES.clingSlide : POSES.cling; spd = 0.35; break;
    case 'wallrun': {
      f.runPhase += 0.38;
      const p = f.runPhase, s = Math.sin(p);
      target = { lean: 0.25, a1: -s * 1.1 + 0.3, a2: -s * 1.1 + 1.9, b1: s * 1.1 + 0.3, b2: s * 1.1 + 1.9,
        lf1: s * 0.9, lf2: s * 0.9 - 0.3 - 0.9 * Math.max(0, Math.cos(p)), lb1: -s * 0.9, lb2: -s * 0.9 - 0.3 - 0.9 * Math.max(0, -Math.cos(p)) };
      spd = 0.6;
      break;
    }
    case 'attack': {
      const a = f.atk, striking = !(a.t < a.d.st && a.d.pre);
      target = POSES[striking ? a.d.pose : a.d.pre];
      spd = a.t >= a.d.st ? 0.62 : 0.5;
      if (striking && a.aimAng != null) { // point the punching arm along the aim line
        target = Object.assign({}, target);
        const arm = Math.abs(target.a1 - 1.6) < 0.15 ? 'a' : Math.abs(target.b1 - 1.6) < 0.15 ? 'b' : null;
        if (arm) { target[arm + '1'] -= a.aimAng; target[arm + '2'] -= a.aimAng; }
        target.lean += a.aimAng * 0.35;
      }
      break;
    }
    case 'charge': case 'bcharge': {
      let base = f.state === 'bcharge' ? POSES.bcharge : f.chargeDir === 'U' ? POSES.upwind : f.chargeDir === 'D' ? (f.onGround ? POSES.crouch : POSES.dive) : POSES.windup;
      if (base === POSES.windup) {
        const c = clamp(f.charge || 0, 0, 1), tr = c > 0.5 ? (Math.random() - 0.5) * 0.08 * c : 0;
        base = Object.assign({}, base, { lean: base.lean - 0.18 * c + tr, a1: base.a1 - 0.35 * c, a2: base.a2 - 0.25 * c, b1: base.b1 + 0.1 * c + tr, lf1: base.lf1 + 0.15 * c, lb1: base.lb1 - 0.12 * c, lb2: base.lb2 - 0.1 * c });
      }
      if (f.onGround && Math.abs(f.vx) > 0.8) { // keep the upper body wound up, legs keep running
        f.runPhase += Math.abs(f.vx) * 0.085;
        const p = f.runPhase, s = Math.sin(p);
        target = Object.assign({}, base, {
          lf1: s * 0.8, lf2: s * 0.8 - 0.3 - 0.9 * Math.max(0, Math.cos(p)),
          lb1: -s * 0.8, lb2: -s * 0.8 - 0.3 - 0.9 * Math.max(0, -Math.cos(p))
        });
        spd = 0.5;
      } else target = base;
      break;
    }
    case 'dash': target = POSES.dash; spd = 0.5; break;
    case 'rush': case 'pursue': target = POSES.rush; spd = 0.6; break;
    case 'beam': target = POSES.blast; spd = 0.5; break;
    case 'dcharge': target = f.onGround ? POSES.coil : POSES.jump; spd = 0.4; break;
    case 'dodge': target = f.dodgeAir ? POSES.dash : POSES.jump; spd = 0.6; break;
    case 'dive': target = POSES.noseDive; spd = 0.55; break;
    case 'hitstun': target = f.blockstun ? POSES.block : POSES.hurt; spd = 0.5; break;
    case 'victory': target = POSES.victory; spd = 0.15; break;
    default: target = POSES.hurt;
  }
  if (f.flip) { target = POSES.tuck; spd = 0.55; } // tuck tight through a flip
  // lean into acceleration
  if (f.state === 'free' && f.onGround && !f.blocking) {
    const ax = (f.vx - f.prevVx) * f.facing;
    target = Object.assign({}, target, { lean: target.lean + clamp(ax * 0.12, -0.25, 0.25) });
  }
  f.prevVx = f.vx;
  if (f.held && f.state === 'free') target = Object.assign({}, target, { a1: 2.85, a2: 3.05, b1: 2.95, b2: 3.1, lean: 0.02 });
  // Spring-driven pose (slightly underdamped): moves snap, overshoot a touch and settle, instead of easing linearly
  const K = clamp(spd * 0.95, 0.1, 0.62), D = 1.1 * Math.sqrt(K);
  for (const k of POSE_KEYS) {
    f.pv[k] += (target[k] - f.pose[k]) * K - f.pv[k] * D;
    f.pose[k] += f.pv[k];
  }
  // body bob: a boxer's bounce at rest, a stride bob when running
  let bob = 0;
  if (f.state === 'free' && f.onGround) {
    if (Math.abs(f.vx) > 0.8) bob = -Math.abs(Math.sin(f.runPhase)) * (f.sprint ? 4 : 3);
    else if (!f.crouch && !f.blocking) bob = Math.sin(f.t * 0.13) * 1.4 - 1;
  }
  f.bob = lerp(f.bob, bob, 0.4);
}
function startFlip(f, dir, turns, dur) { f.flip = { t: 0, dir: dir || 1, turns, dur }; }
// Headband tail: a little verlet chain off the back of the head that trails and whips around
const BAND_N = 7, BAND_L = 4.5;
function updateBand(f) {
  const J = f.joints, NB = f.skin.ninja ? 12 : BAND_N;
  let ux = J.head[0] - J.sh[0], uy = J.head[1] - J.sh[1];
  const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
  const px = -uy * f.facing, py = ux * f.facing;
  const ax = J.head[0] - px * 7 + ux, ay = J.head[1] - py * 7 + uy;
  if (!f.band) { f.band = []; for (let i = 0; i < NB; i++) { const x = ax - px * i * BAND_L, y = ay - py * i * BAND_L; f.band.push([x, y, x, y]); } }
  const B = f.band;
  B[0][0] = ax; B[0][1] = ay; B[0][2] = ax; B[0][3] = ay;
  for (let i = 1; i < NB; i++) {
    const b = B[i], vx = (b[0] - b[2]) * 0.9, vy = (b[1] - b[3]) * 0.9;
    b[2] = b[0]; b[3] = b[1];
    b[0] += vx + Math.sin(frame * 0.3 + i) * 0.12; b[1] += vy + 0.22;
  }
  for (let it = 0; it < 3; it++) for (let i = 1; i < NB; i++) {
    const a = B[i - 1], b = B[i], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 0.001, df = (d - BAND_L) / d;
    if (i === 1) { b[0] -= dx * df; b[1] -= dy * df; }
    else { a[0] += dx * df * 0.5; a[1] += dy * df * 0.5; b[0] -= dx * df * 0.5; b[1] -= dy * df * 0.5; }
  }
}
function drawBand(f) {
  const B = f.band;
  if (!B) return;
  ctx.lineCap = 'round'; ctx.strokeStyle = f.skin.scarf || f.skin.belt;
  for (let i = 1; i < B.length; i++) {
    ctx.lineWidth = f.skin.ninja ? 6 - i * 0.4 : 4 - i * 0.45;
    ctx.beginPath(); ctx.moveTo(B[i - 1][0], B[i - 1][1]); ctx.lineTo(B[i][0], B[i][1]); ctx.stroke();
  }
}

// -------------------------------------------------------------- rendering
let WIDEN = 0; // >0 during outline passes: everything is drawn fatter in one flat colour
function seg(x0, y0, x1, y1, w, col) { ctx.strokeStyle = col; ctx.lineWidth = w + WIDEN; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
function dot(x, y, r, col) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r + WIDEN / 2, 0, 6.2832); ctx.fill(); }
function fillW() { ctx.fill(); if (WIDEN) { ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = WIDEN; ctx.lineJoin = 'round'; ctx.stroke(); } }

function drawJoints(J, S, facing, solid, eyeGlow) {
  const c = k => solid || S[k];
  const hip = J.hip, sh = J.sh;
  let ux = sh[0] - hip[0], uy = sh[1] - hip[1];
  const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
  const px = -uy * facing, py = ux * facing;
  const nx = hip[0] + ux * L.to, ny = hip[1] + uy * L.to;
  const sx = sh[0], sy = sh[1];
  if (S.ninja) { drawNinja(J, S, facing, solid, eyeGlow, hip, sh, px, py, nx, ny, ux, uy, c); return; }
  const sbx = sx - px * 8, sby = sy - py * 8, sfx = sx + px * 6, sfy = sy + py * 6;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  seg(sbx, sby, J.eB[0], J.eB[1], 8, c('skin2')); seg(J.eB[0], J.eB[1], J.hB[0], J.hB[1], 7, c('skin2'));
  dot(J.hB[0], J.hB[1], 5, c('wrap'));
  seg(hip[0] - px * 3, hip[1] - py * 3, J.kB[0], J.kB[1], 10, c('pants2')); seg(J.kB[0], J.kB[1], J.fB[0], J.fB[1], 8, c('pants2'));
  seg(J.fB[0], J.fB[1], J.fB[0] + px * 5, J.fB[1] + py * 5, 5, c('shoe'));
  ctx.fillStyle = c('skin');
  ctx.beginPath();
  ctx.moveTo(hip[0] + px * 7, hip[1] + py * 7);
  ctx.lineTo(sx + px * 11, sy + py * 11);
  ctx.lineTo(nx + px * 4, ny + py * 4);
  ctx.lineTo(nx - px * 4, ny - py * 4);
  ctx.lineTo(sx - px * 12, sy - py * 12);
  ctx.lineTo(hip[0] - px * 7, hip[1] - py * 7);
  ctx.closePath(); fillW();
  if (!solid && !WIDEN) {
    ctx.strokeStyle = S.skin2; ctx.lineWidth = 1.5;
    const dX = -ux, dY = -uy;
    ctx.beginPath();
    ctx.moveTo(sx + px * 9 + dX * 7, sy + py * 9 + dY * 7);
    ctx.quadraticCurveTo(sx + px * 3 + dX * 10, sy + py * 3 + dY * 10, sx - px * 2 + dX * 6, sy - py * 2 + dY * 6);
    ctx.stroke();
    for (let k = 0; k < 2; k++) {
      const t = 11 + k * 4;
      seg(sx + px * 6 + dX * t, sy + py * 6 + dY * t, sx + px * 1 + dX * t, sy + py * 1 + dY * t, 1.2, S.skin2);
    }
  }
  seg(hip[0] - px * 8, hip[1] - py * 8, hip[0] + px * 8, hip[1] + py * 8, 4, c('belt'));
  seg(hip[0] + px * 3, hip[1] + py * 3, J.kF[0], J.kF[1], 10, c('pants')); seg(J.kF[0], J.kF[1], J.fF[0], J.fF[1], 8, c('pants'));
  seg(J.fF[0], J.fF[1], J.fF[0] + px * 5, J.fF[1] + py * 5, 5, c('shoe'));
  ctx.save();
  ctx.translate(J.head[0], J.head[1]);
  ctx.rotate(Math.atan2(J.head[1] - ny, J.head[0] - nx) + Math.PI / 2);
  ctx.scale(facing, 1);
  dot(0, 0, 7.5, c('skin'));
  ctx.fillStyle = c('hair');
  ctx.beginPath();
  ctx.moveTo(-7, 3); ctx.lineTo(-14, -3); ctx.lineTo(-8, -5); ctx.lineTo(-12, -12); ctx.lineTo(-4, -9);
  ctx.lineTo(-3, -16); ctx.lineTo(2, -9); ctx.lineTo(8, -13); ctx.lineTo(6, -6); ctx.lineTo(9, -4);
  ctx.lineTo(5, -3); ctx.lineTo(-2, -4); ctx.lineTo(-4, 2);
  ctx.closePath(); fillW();
  if (!solid) {
    ctx.fillStyle = S.belt; ctx.fillRect(-7.5, -5, 15, 2.6); // headband
    ctx.fillStyle = eyeGlow ? `rgb(${S.aura})` : '#fff'; ctx.fillRect(3, -2.5, 3.5, 1.8);
  }
  ctx.restore();
  seg(sfx, sfy, J.eF[0], J.eF[1], 8.5, c('skin')); seg(J.eF[0], J.eF[1], J.hF[0], J.hF[1], 7.5, c('skin'));
  dot(sfx, sfy, 5, c('skin'));
  dot(J.hF[0], J.hF[1], 5.5, c('wrap'));
}
function drawFighter(f) {
  if (f.state === 'charge' || f.state === 'bcharge' || (f.state === 'dcharge' && f.dcharge > 0)) {
    const c = f.state === 'dcharge' ? f.dcharge : f.charge, full = atMax(f);
    const pulse = full ? 0.75 + Math.sin(frame * 0.4) * 0.25 : 0.7 + Math.sin(frame * 0.5) * 0.3;
    const R = (full ? 110 : 50 + 40 * c) * (full ? 0.92 + Math.sin(frame * 0.4) * 0.08 : 1);
    const g = ctx.createRadialGradient(f.x, f.y - 30, 4, f.x, f.y - 30, R);
    g.addColorStop(0, `rgba(${full ? '255,255,255' : f.skin.aura},${(full ? 0.55 : 0.35 * (0.4 + c)) * pulse})`);
    g.addColorStop(0.35, `rgba(${f.skin.aura},${(full ? 0.4 : 0.2 * (0.4 + c)) * pulse})`);
    g.addColorStop(1, `rgba(${f.skin.aura},0)`);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g; ctx.fillRect(f.x - R, f.y - 30 - R, R * 2, R * 2);
    ctx.globalCompositeOperation = 'source-over';
  }
  if ((f.blocking && (f.state === 'free' || f.blockstun)) || f.shieldT > 0) { // guard shield, flares when struck
    const fl = f.shieldT / 16;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(${f.skin.aura},${0.06 + fl * 0.25})`;
    ctx.beginPath(); ctx.arc(f.x, f.y - 30, 40 + fl * 8, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = `rgba(${f.skin.aura},${Math.min(1, 0.4 + fl)})`; ctx.lineWidth = 2.5 + fl * 4;
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.save();
  if (f.shakeT > 0) ctx.translate(rand(-4, 4), 0);
  if (f.sq && !f.rag) { ctx.translate(f.x, f.y); ctx.scale(1 - f.sq * 0.6, 1 + f.sq); ctx.translate(-f.x, -f.y); }
  if (f.inv > 0 && (f.inv >> 2) % 2) ctx.globalAlpha = 0.45;
  drawBand(f);
  { const a0 = ctx.globalAlpha;
    ctx.globalAlpha = a0 * 0.9; WIDEN = 8; drawJoints(f.joints, f.skin, f.facing, `rgb(${teamOf(f)})`, false);
    ctx.globalAlpha = a0; WIDEN = 4; drawJoints(f.joints, f.skin, f.facing, '#0a0910', false);
    WIDEN = 0; }
  drawJoints(f.joints, f.skin, f.facing, f.flashT > 0 ? '#ffffff' : null, f.state === 'charge' || f.state === 'bcharge' || f.state === 'victory');
  if (!(f.flashT > 0)) drawWounds(f);
  ctx.restore();
  if (f.chainT > 0 && f.chain >= 2) { // fists glow hotter as a combo builds
    ctx.globalCompositeOperation = 'lighter';
    for (const hk of ['hF', 'hB']) {
      const [hx, hy] = f.joints[hk], R = 8 + 4 * f.chain;
      const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, R);
      g.addColorStop(0, `rgba(255,255,255,${Math.min(0.9, 0.15 * f.chain)})`); g.addColorStop(0.4, `rgba(${f.skin.aura},${Math.min(0.7, 0.12 * f.chain)})`); g.addColorStop(1, `rgba(${f.skin.aura},0)`);
      ctx.fillStyle = g; ctx.fillRect(hx - R, hy - R, R * 2, R * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
// Comet ribbon: a tapered glowing strip along the recent flight path (wide aura glow, then a white-hot core)
function drawRibbon(f) {
  const R = f.ribbon, n = R.length;
  if (n < 3) return;
  ctx.globalCompositeOperation = 'lighter';
  for (const [w, col, a] of [[30, f.skin.aura, 0.22], [14, f.skin.aura, 0.45], [5, '255,255,255', 0.75]]) {
    const Ls = [], Rs = [];
    for (let i = 0; i < n; i++) {
      const p = R[i], q = R[Math.min(n - 1, i + 1)], o = R[Math.max(0, i - 1)];
      const dx = q[0] - o[0], dy = q[1] - o[1], l = Math.hypot(dx, dy) || 1, hw = w * 0.5 * Math.pow(i / (n - 1), 1.3);
      Ls.push([p[0] - dy / l * hw, p[1] + dx / l * hw]); Rs.push([p[0] + dy / l * hw, p[1] - dx / l * hw]);
    }
    ctx.beginPath();
    ctx.moveTo(Ls[0][0], Ls[0][1]);
    for (let i = 1; i < n; i++) ctx.lineTo(Ls[i][0], Ls[i][1]);
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(Rs[i][0], Rs[i][1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(R[0][0], R[0][1], R[n - 1][0], R[n - 1][1]);
    g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(1, `rgba(${col},${a})`);
    ctx.fillStyle = g; ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}
function drawTrail(f) {
  drawRibbon(f);
  for (const tr of f.trail) {
    ctx.globalAlpha = (tr.life / 10) * 0.35;
    drawJoints(tr.j, f.skin, tr.facing, `rgb(${teamOf(f)})`, false);
  }
  ctx.globalAlpha = 1;
}

let cityCanvas = null;
function buildBackdrop() {
  cityCanvas = document.createElement('canvas');
  cityCanvas.width = 1800; cityCanvas.height = 360;
  const c = cityCanvas.getContext('2d');
  let x = 0;
  while (x < 1800) {
    const w = rand(40, 110), h = rand(80, 340);
    c.fillStyle = '#2b1a3a'; c.fillRect(x, 360 - h, w, h);
    c.fillStyle = 'rgba(255,190,120,0.35)';
    for (let wy = 360 - h + 10; wy < 350; wy += 14) for (let wx = x + 6; wx < x + w - 8; wx += 12) if (Math.random() < 0.3) c.fillRect(wx, wy, 5, 7);
    x += w + rand(-10, 14);
  }
}
const PX_TO_M = 0.03; // a fighter is 60px = 1.8m
function drawSky(z) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const groundY = GROUND_ROW * CELL;
  const horizon = VH / 2 + (groundY - cam.y) * z;
  const g = ctx.createLinearGradient(0, 0, 0, Math.max(VH, horizon + 10));
  g.addColorStop(0, '#120c2a'); g.addColorStop(0.45, '#4a2050'); g.addColorStop(0.8, '#c2504a'); g.addColorStop(1, '#f39a52');
  ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH);
  // the higher the camera, the more the sky fades toward deep blue space
  const camAlt = groundY - cam.y, space = clamp((camAlt - 900) / 2600, 0, 0.85);
  if (space > 0) {
    ctx.fillStyle = `rgba(6,8,30,${space})`; ctx.fillRect(0, 0, VW, VH);
    ctx.fillStyle = `rgba(255,255,255,${space * 0.9})`;
    for (let k = 0; k < 90; k++) { const sx = (k * 197.3 - cam.x * z * 0.05) % VW, sy = (k * 71.7) % VH; ctx.fillRect(sx < 0 ? sx + VW : sx, sy, 1.6, 1.6); }
  }
  // altitude lines every ~12m, labelled
  ctx.font = '700 12px "Segoe UI", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (let alt = 400; alt <= 6000; alt += 400) {
    const sy = VH / 2 + (groundY - alt - cam.y) * z;
    if (sy < -10 || sy > VH + 10) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    for (let x = 0; x < VW; x += 28) ctx.fillRect(x, sy, 16, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.32)'; ctx.fillText(Math.round(alt * PX_TO_M) + ' m', 10, sy - 8);
  }
  { const ty = VH / 2 + (SKY_TOP - cam.y) * z;
    if (ty > -40) {
      const tg = ctx.createLinearGradient(0, ty - 160 * z, 0, ty + 40 * z);
      tg.addColorStop(0, 'rgba(120,160,255,0.22)'); tg.addColorStop(0.8, 'rgba(150,190,255,0.12)'); tg.addColorStop(1, 'rgba(150,190,255,0)');
      ctx.fillStyle = tg; ctx.fillRect(0, 0, VW, Math.min(VH, ty + 40 * z));
      ctx.strokeStyle = 'rgba(190,215,255,0.55)'; ctx.lineWidth = 2; ctx.beginPath();
      for (let x = 0; x <= VW; x += 12) { const yy = ty + Math.sin(x * 0.02 + frame * 0.05) * 4 * z; x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy); }
      ctx.stroke();
    } }
  // cloud banks at fixed heights (true height references: they don't parallax)
  for (const [alt, a] of [[700, 0.16], [1500, 0.14], [2500, 0.12], [3700, 0.1]]) {
    const cy = VH / 2 + (groundY - alt - cam.y) * z;
    if (cy < -150 || cy > VH + 150) continue;
    for (let k = 0; k < 14; k++) {
      const wx = (k * 431 + alt * 3) % WORLD_W, cx = VW / 2 + (wx - cam.x) * z, w = (140 + (k * 53) % 160) * z;
      if (cx < -w * 2 || cx > VW + w * 2) continue;
      ctx.fillStyle = `rgba(255,240,235,${a})`;
      ctx.beginPath(); ctx.ellipse(cx, cy, w, w * 0.22, 0, 0, 6.2832); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + w * 0.4, cy - w * 0.1, w * 0.55, w * 0.2, 0, 0, 6.2832); ctx.fill();
    }
  }
  const sunX = VW * 0.72 - cam.x * z * 0.02, sunY = VH / 2 + (groundY - 380 - cam.y) * z * 0.4;
  const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 220);
  sg.addColorStop(0, 'rgba(255,230,170,0.95)'); sg.addColorStop(0.15, 'rgba(255,190,120,0.6)'); sg.addColorStop(1, 'rgba(255,120,80,0)');
  ctx.fillStyle = sg; ctx.fillRect(sunX - 220, sunY - 220, 440, 440);
  const my = VH / 2 + (groundY - 150 - cam.y) * z * 0.35;
  ctx.fillStyle = '#3a1f45';
  ctx.beginPath(); ctx.moveTo(0, VH);
  for (let sx = 0; sx <= VW + 10; sx += 10) {
    const wx = sx + cam.x * z * 0.08;
    ctx.lineTo(sx, my - 60 - Math.sin(wx * 0.004) * 50 - Math.sin(wx * 0.011) * 25 - Math.abs(Math.sin(wx * 0.002)) * 70);
  }
  ctx.lineTo(VW, VH); ctx.closePath(); ctx.fill();
  if (cityCanvas) {
    const cy = VH / 2 + (groundY - cam.y) * z * 0.6 - 300;
    const off = -((cam.x * z * 0.25) % 1800) - 1800;
    for (let x = off; x < VW; x += 1800) ctx.drawImage(cityCanvas, x, cy, 1800, 360);
    ctx.fillStyle = '#2b1a3a'; ctx.fillRect(0, cy + 359, VW, VH);
  }
}
function drawParticlesNormal() {
  ctx.lineCap = 'butt';
  for (const p of parts) {
    if (p.k === 9) { ctx.fillStyle = 'rgba(120,190,255,0.85)'; ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); continue; }
    if (p.k !== 0 || p.gl) continue;
    if (p.sp) { // wood splinters
      const l = Math.hypot(p.vx, p.vy) || 1, ux = p.vx / l * 4, uy = p.vy / l * 4;
      ctx.strokeStyle = p.col; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p.x - ux, p.y - uy); ctx.lineTo(p.x + ux, p.y + uy); ctx.stroke();
    } else { ctx.fillStyle = p.col; ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); }
  }
}
// Dust + smoke are drawn in front of the fighters so you can vanish into a collapse cloud
function drawSmoke() {
  for (const p of parts) {
    if (p.k === 1) {
      ctx.globalAlpha = p.lo ? Math.min(1, (1 - p.life / p.max) * 6) * (p.life / p.max) * p.lo : (p.life / p.max) * 0.45;
      ctx.fillStyle = `rgb(${p.col})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
    }
  }
  for (const p of parts) {
    if (p.k !== 6) continue;
    const a = p.life / p.max, fade = Math.min(1, (1 - a) * 8); // quick fade-in, slow fade-out
    ctx.globalAlpha = Math.pow(a, 0.8) * fade * 0.32;
    ctx.fillStyle = `rgb(${p.col})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, 6.2832);
    ctx.arc(p.x + Math.cos(p.rot) * p.r * 0.6, p.y + Math.sin(p.rot) * p.r * 0.5, p.r * 0.7, 0, 6.2832);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
// the re-entry fireball: a glowing body, a white-hot shock arc on the leading side, and a flame plume trailing behind
function drawReentry(f) {
  const h = f.heat, sp = Math.hypot(f.vx, f.vy);
  if (sp < 1) return;
  const R = 42 + 22 * h, fl = 0.9 + Math.random() * 0.2;
  ctx.save(); ctx.translate(f.x, f.y - 30); ctx.rotate(Math.atan2(f.vy, f.vx));
  const L = (110 + Math.min(sp, 120) * 2.6) * (0.5 + 0.5 * h) * fl;
  let g = ctx.createLinearGradient(R * 0.3, 0, -L, 0);
  g.addColorStop(0, `rgba(255,200,110,${0.55 * h})`); g.addColorStop(0.35, `rgba(255,110,30,${0.35 * h})`); g.addColorStop(1, 'rgba(200,40,10,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(R * 0.5, -R * 0.75);
  ctx.quadraticCurveTo(-L * 0.35, -R * 0.75 * fl, -L, rand(-6, 6)); ctx.quadraticCurveTo(-L * 0.35, R * 0.75 * fl, R * 0.5, R * 0.75); ctx.closePath(); ctx.fill();
  g = ctx.createRadialGradient(R * 0.2, 0, 0, 0, 0, R * 1.25);
  g.addColorStop(0, `rgba(255,250,225,${0.6 * h})`); g.addColorStop(0.4, `rgba(255,170,60,${0.45 * h})`); g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(-R * 0.15, 0, R * 1.3, R * 0.95, 0, 0, 6.2832); ctx.fill();
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgba(255,120,30,${0.55 * h})`; ctx.lineWidth = 6 + 10 * h; ctx.beginPath(); ctx.arc(-R * 0.2, 0, R * 0.85, -1.2, 1.2); ctx.stroke();
  ctx.strokeStyle = `rgba(255,245,215,${0.85 * h})`; ctx.lineWidth = 3 + 3 * h; ctx.beginPath(); ctx.arc(-R * 0.1, 0, R * 0.72, -1.05, 1.05); ctx.stroke();
  ctx.restore();
}
function drawParticlesAdd() {
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const p of parts) {
    const a = p.life / p.max;
    if (p.k === 0) {
      if (!p.gl) continue; // glinting glass shards
      ctx.fillStyle = `rgba(${p.col},${0.35 + Math.random() * 0.65})`;
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 3); ctx.lineTo(p.x + 2.5, p.y + 2); ctx.lineTo(p.x - 2, p.y + 1.5); ctx.closePath(); ctx.fill();
    } else if (p.k === 2) {
      ctx.strokeStyle = `rgba(${p.col},${a})`; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); ctx.stroke();
    } else if (p.k === 3) {
      const r = lerp(p.r1, p.r0, a * a);
      ctx.strokeStyle = `rgba(${p.col},${a * 0.8})`; ctx.lineWidth = p.w * a + 0.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.2832); ctx.stroke();
    } else if (p.k === 4) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      g.addColorStop(0, `rgba(${p.col},${a * 0.9})`); g.addColorStop(1, `rgba(${p.col},0)`);
      ctx.fillStyle = g; ctx.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
    } else if (p.k === 5) {
      ctx.fillStyle = `rgba(${p.col},${a * 0.8})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.4 + a * 0.6), 0, 6.2832); ctx.fill();
    } else if (p.k === 8) { // lightning
      for (const [w, cc] of [[5, p.col], [1.8, '255,255,255']]) {
        ctx.strokeStyle = `rgba(${cc},${a})`; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(p.pts[0][0], p.pts[0][1]);
        for (let q = 1; q < p.pts.length; q++) ctx.lineTo(p.pts[q][0] + rand(-2, 2), p.pts[q][1] + rand(-2, 2));
        ctx.stroke();
      }
    } else if (p.k === 7) { // speed line
      ctx.strokeStyle = `rgba(255,255,255,${a * 0.55})`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.ux * p.len, p.y - p.uy * p.len); ctx.stroke();
    }
  }
  for (const p of projs) drawProjectileAdd(p);
  for (const f of fighters) if (f.heat > 0.05) drawReentry(f);
  for (const f of fighters) if (f.state === 'beam') drawBeam(f);
  // the ball forming in a charging fighter's hands
  for (const f of fighters) {
    if (f.state !== 'bcharge') continue;
    const [bx, by] = blastOrigin(f), c = f.charge;
    drawEnergyBall(bx, by, (4 + 30 * c) * (0.92 + Math.sin(frame * 0.5) * 0.08), c, f.skin.aura, f.bfull);
  }
  ctx.globalCompositeOperation = 'source-over';
}

// An energy ball: wide aura glow, white-hot core, swirling rings, and crackling arcs once it's powerful
// (drawn in additive mode by the caller)
function drawEnergyBall(x, y, r, c, col, maxed) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.22, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.4, `rgba(${col},0.85)`); g.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = g; ctx.fillRect(x - r * 2.6, y - r * 2.6, r * 5.2, r * 5.2);
  const a0 = frame * (0.25 + 0.1 * c);
  ctx.lineWidth = 1.5 + 3 * c; ctx.strokeStyle = `rgba(${col},0.85)`;
  ctx.beginPath(); ctx.arc(x, y, r * 0.95, a0, a0 + 2.2); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.95, a0 + Math.PI, a0 + Math.PI + 2.2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1 + 2 * c;
  ctx.beginPath(); ctx.arc(x, y, r * 0.6, -a0 * 1.4, -a0 * 1.4 + 1.6); ctx.stroke();
  if (c > 0.3) { // crackling lightning arcs
    const n = maxed ? 5 : 1 + (c * 3 | 0);
    ctx.lineWidth = 1.5;
    for (let k = 0; k < n; k++) {
      let a = rand(0, 6.28), px = x + Math.cos(a) * r * 0.8, py = y + Math.sin(a) * r * 0.8;
      ctx.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.9)' : `rgba(${col},0.9)`;
      ctx.beginPath(); ctx.moveTo(px, py);
      for (let s = 0; s < 4; s++) { a += rand(-0.6, 0.6); px += Math.cos(a) * r * 0.35; py += Math.sin(a) * r * 0.35; ctx.lineTo(px, py); }
      ctx.stroke();
    }
  }
}
// Little colored arrows above each fighter, drawn over everything (smoke included) so you never lose them.
// Off-screen fighters get an arrow pinned to the screen edge pointing their way.
// YOU / P1 is always blue, CPU / P2 is always red, whatever characters were picked
const TEAM = ['70,165,255', '255,72,64'];
const teamOf = f => TEAM[f.idx] || '255,255,255';
const tagOf = f => game.vsCPU ? (f.idx === 0 ? 'YOU' : 'CPU') : (f.idx === 0 ? 'P1' : 'P2');
function drawPlayerMarkers(z) {
  if (game.mode !== 'play' || fighters.length < 2) return;
  for (const f of fighters) if (f.state === 'launched' && !f.ko && f.t < (f.tumble || 20) && f.t > 4) {
    const cx = (f.x - cam.x) * z + VW / 2, cy = (f.y - 70 - cam.y) * z + VH / 2, tt = performance.now() / 140;
    ctx.save(); ctx.globalAlpha = Math.min(1, ((f.tumble || 20) - f.t) / 10);
    for (let k = 0; k < 3; k++) {
      const a = tt + k * 2.09, x = cx + Math.cos(a) * 18 * Math.max(0.6, z), y = cy + Math.sin(a) * 6 * Math.max(0.6, z);
      ctx.fillStyle = Math.sin(a) > 0 ? '#ffe680' : '#fff4c0'; ctx.beginPath();
      for (let p = 0; p < 10; p++) { const r = p % 2 ? 2.2 : 5.5, b = p * Math.PI / 5 + tt; ctx.lineTo(x + Math.cos(b) * r, y + Math.sin(b) * r); }
      ctx.fill();
    }
    ctx.restore();
  }
  for (const f of fighters) {
    let sx = (f.x - cam.x) * z + VW / 2, sy = (f.y - 82 - cam.y) * z + VH / 2;
    const m = 22, off = sx < m || sx > VW - m || sy < m || sy > VH - m;
    let ang = Math.PI / 2; // pointing down at them
    if (off) {
      const tx = (f.x - cam.x) * z + VW / 2, ty = (f.y - 30 - cam.y) * z + VH / 2;
      sx = clamp(tx, m, VW - m); sy = clamp(ty, m, VH - m);
      ang = Math.atan2(ty - sy, tx - sx);
    }
    const bob = off ? 0 : Math.sin(performance.now() / 180 + f.idx) * 2;
    ctx.save(); ctx.translate(sx, sy + bob); ctx.rotate(ang - Math.PI / 2);
    ctx.beginPath(); ctx.moveTo(0, 11); ctx.lineTo(-9, -5); ctx.lineTo(9, -5); ctx.closePath();
    ctx.fillStyle = `rgb(${teamOf(f)})`; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.stroke();
    ctx.restore();
    const flying = f.state === 'launched' || f.state === 'hitstun' && !f.onGround;
    if (!off) txt(tagOf(f), sx, sy + bob - (flying ? 22 : 17), flying ? 22 : 13, `rgb(${teamOf(f)})`);
    if (!off && f.ult >= 100 && !f.ultUsed && !isAI(f)) { const a = 0.6 + Math.sin(performance.now() / 140) * 0.4; txt('ULT [' + (f.idx === 0 ? 'R' : 'Num-') + ']', sx, sy + bob - 36, 12, `rgba(255,207,58,${a})`); }
    else txt(tagOf(f), sx - Math.cos(ang) * 22, sy - Math.sin(ang) * 22, 12, `rgb(${teamOf(f)})`);
    if (!off && z < 0.55) { // pulled way back: a ring so a tiny fighter is still easy to spot
      const bx = (f.x - cam.x) * z + VW / 2, by = (f.y - 30 - cam.y) * z + VH / 2, R = Math.max(12, 34 * z) + Math.sin(performance.now() / 200 + f.idx) * 2;
      ctx.save(); ctx.strokeStyle = `rgba(${f.skin.aura},0.85)`; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(bx, by, R, 0, 6.2832); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(bx, by, R + 2.5, 0, 6.2832); ctx.stroke(); ctx.restore();
    }
    const gx = WX(Math.floor(f.x / CELL)), alt = surf[gx] * CELL - f.y;
    if (alt > 300) txt(Math.round(alt * PX_TO_M) + ' m', sx, sy + bob + (off ? 22 : -28), 12, '#fff');
  }
}
// projectiles by kind (additive pass): energy balls, cyclones, wind blades
function drawSuperFx(z, sx, sy) {
  const S = superFx; if (!S) return;
  S.t++;
  const T = 46, t = S.t, k = t < 6 ? t / 6 : Math.max(0, 1 - (t - 26) / 20);
  if (t > T || !fighters.includes(S.f)) { superFx = null; return; }
  // dim everything, then redraw the caster blazing on top
  ctx.fillStyle = `rgba(4,2,10,${0.5 * k})`; ctx.fillRect(0, 0, VW, VH);
  ctx.save(); worldXf(z, sx, sy);
  ctx.shadowColor = `rgb(${S.col})`; ctx.shadowBlur = 30 * k; drawFighter(S.f); drawFighter(S.f);
  ctx.restore();
  // speed lines streaming toward the caster
  const cx = (S.f.x - cam.x) * z + VW / 2, cy = (S.f.y - 30 - cam.y) * z + VH / 2;
  ctx.save(); ctx.strokeStyle = `rgba(${S.col},${0.45 * k})`; ctx.lineWidth = 2;
  for (let i = 0; i < 26; i++) { const a = i * 2.4 + t * 0.02, r0 = 120 + ((i * 53 + t * 18) % 260), r1 = r0 + 90; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke(); }
  ctx.restore();
  // the name card: a slanted band that slams in from the side
  const slide = t < 8 ? (1 - t / 8) ** 3 : 0, by = VH * 0.28, bh = 74, dir = S.f.idx ? 1 : -1;
  ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.4);
  ctx.translate(VW / 2 + slide * VW * dir, by); ctx.transform(1, 0, -0.25, 1, 0, 0);
  ctx.fillStyle = `rgba(${S.col},0.85)`; ctx.fillRect(-VW * 0.42, -bh / 2, VW * 0.84, bh);
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(-VW * 0.42, bh / 2 - 8, VW * 0.84, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(-VW * 0.42, -bh / 2, VW * 0.84, 4);
  ctx.restore();
  ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.4);
  txt(S.name, VW / 2 + slide * VW * dir * 1.2, by, Math.min(64, VW / 16), '#fff');
  ctx.restore();
}
// a glowing comet tail, a soft halo, and crackling arcs on charged shots
function drawHazardsFx(z) {
  if (!hazards.length) return;
  const T = frame;
  for (const H of hazards) {
    if (Math.abs(H.x - cam.x) > VW / z + 400) continue;
    ctx.save();
    if (H.type === 'launcher' || H.type === 'geyser') {
      const st = H.type === 'geyser' ? 'water' : H.style;
      const col = st === 'fire' ? '255,120,30' : st === 'bolt' ? '170,210,255' : st === 'water' ? '90,170,255' : '210,180,130';
      if (H.t < H.delay) { // telegraph: a pulsing danger ring and a faint column of what's coming
        const k = H.t / H.delay, pr = 30 + 40 * k + Math.sin(T * 0.6) * 4;
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(${col},${0.4 + 0.5 * k})`; ctx.lineWidth = 3 + 3 * k;
        ctx.beginPath(); ctx.ellipse(H.x, H.y, pr, pr * 0.28, 0, 0, 6.2832); ctx.stroke();
        const g = ctx.createLinearGradient(0, H.y, 0, H.y - 500);
        g.addColorStop(0, `rgba(${col},${0.22 * k})`); g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g; ctx.fillRect(H.x - 30 - 20 * k, H.y - 500, 60 + 40 * k, 500);
      } else {
        const age = H.t - H.delay, life = st === 'water' ? 44 : st === 'fire' ? 34 : 18;
        if (age < life && st !== 'pillar') {
          const k = 1 - age / life, h = st === 'bolt' ? 1500 : st === 'water' ? 640 : 460;
          ctx.globalCompositeOperation = 'lighter';
          for (let layer = 0; layer < 3; layer++) { // outer glow, body, white-hot core
            const w = (st === 'bolt' ? [70, 34, 12] : st === 'water' ? [80, 50, 18] : [90, 56, 22])[layer] * (0.6 + 0.4 * k);
            const a = [0.25, 0.45, 0.8][layer] * k, c = layer === 2 ? '255,250,235' : col;
            const g = ctx.createLinearGradient(0, H.y, 0, H.y - h);
            g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.7, `rgba(${c},${a * 0.6})`); g.addColorStop(1, `rgba(${c},0)`);
            ctx.fillStyle = g;
            ctx.beginPath(); // a wobbling column, wider at the base
            const seg = 14;
            for (let i = 0; i <= seg; i++) { const y = H.y - h * i / seg, wob = Math.sin(T * 0.5 + i * 1.3 + layer) * (st === 'bolt' ? 3 : 7) * k; ctx.lineTo(H.x - w * (1 - i / seg * 0.45) + wob, y); }
            for (let i = seg; i >= 0; i--) { const y = H.y - h * i / seg, wob = Math.sin(T * 0.5 + i * 1.3 + layer + 2) * (st === 'bolt' ? 3 : 7) * k; ctx.lineTo(H.x + w * (1 - i / seg * 0.45) + wob, y); }
            ctx.closePath(); ctx.fill();
          }
          const gg = ctx.createRadialGradient(H.x, H.y, 4, H.x, H.y, 220); // glow pooled on the ground
          gg.addColorStop(0, `rgba(${col},${0.5 * k})`); gg.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = gg; ctx.beginPath(); ctx.ellipse(H.x, H.y, 220, 60, 0, 0, 6.2832); ctx.fill();
        }
      }
    } else if (H.type === 'ult') {
      const T = H.t - H.delay;
      ctx.globalCompositeOperation = 'lighter';
      if (H.kind === 'IGNIS' && T >= 0 && T <= 95 && H.bx != null) { // the lance
        const k = T <= 80 ? 1 : 1 - (T - 80) / 15, L = Math.hypot(H.ex - H.bx, H.ey - H.by);
        ctx.save(); ctx.translate(H.bx, H.by); ctx.rotate(Math.atan2(H.ey - H.by, H.ex - H.bx));
        for (const [w, c, a] of [[170, H.col, 0.3], [96, H.col, 0.55], [30, '255,255,255', 0.95]]) {
          const g = ctx.createLinearGradient(0, -w / 2, 0, w / 2); g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(0.5, `rgba(${c},${a * k})`); g.addColorStop(1, `rgba(${c},0)`);
          ctx.fillStyle = g; ctx.fillRect(0, -w / 2 + Math.sin(frame * 0.9) * 3, L, w);
        }
        ctx.restore();
        const gg = ctx.createRadialGradient(H.bx, H.by, 4, H.bx, H.by, 140); gg.addColorStop(0, `rgba(255,255,255,${0.8 * k})`); gg.addColorStop(1, `rgba(${H.col},0)`);
        ctx.fillStyle = gg; ctx.fillRect(H.bx - 140, H.by - 140, 280, 280);
      } else if (H.kind === 'KAEN') { // a pillar of fire at every eruption
        for (const P of H.pillars) {
          const age = H.t - P.t0; if (age > 34) continue;
          const k = Math.min(1, (34 - age) / 12), h = 820;
          for (let layer = 0; layer < 3; layer++) {
            const w = [130, 80, 30][layer] * (0.85 + Math.sin(frame * 0.6 + layer + P.x) * 0.1), c = ['255,80,20', '255,150,40', '255,240,190'][layer], a = [0.35, 0.5, 0.85][layer] * k;
            const g = ctx.createLinearGradient(0, P.gy, 0, P.gy - h); g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.6, `rgba(${c},${a * 0.7})`); g.addColorStop(1, `rgba(${c},0)`);
            ctx.fillStyle = g; ctx.beginPath();
            for (let i = 0; i <= 12; i++) ctx.lineTo(P.x - w / 2 * (1 - i / 12 * 0.3) + Math.sin(frame * 0.5 + i * 1.3 + layer) * 8, P.gy - h * i / 12);
            for (let i = 12; i >= 0; i--) ctx.lineTo(P.x + w / 2 * (1 - i / 12 * 0.3) + Math.sin(frame * 0.5 + i * 1.3 + layer + 2) * 8, P.gy - h * i / 12);
            ctx.closePath(); ctx.fill();
          }
        }
      }
    } else if (H.type === 'shock') { // a ring of compressed air racing outward
      const k = 1 - H.r / H.maxR; if (k <= 0) { ctx.restore(); continue; }
      ctx.strokeStyle = `rgba(255,255,255,${0.35 * k * H.strength})`; ctx.lineWidth = 3 + 6 * k; ctx.beginPath(); ctx.arc(H.x, H.y, H.r, 0, 6.2832); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${0.12 * k * H.strength})`; ctx.lineWidth = 18 * k; ctx.beginPath(); ctx.arc(H.x, H.y, Math.max(1, H.r - 10), 0, 6.2832); ctx.stroke();
    } else if (H.type === 'vapor') { // the condensation cone around a sonic boom
      const k = 1 - H.t / H.dur, L = 70 + 120 * (H.t / H.dur), w = 0.55;
      const a0 = Math.atan2(-H.uy, -H.ux); // opens backward from where it happened
      const g = ctx.createRadialGradient(H.x, H.y, 4, H.x, H.y, L);
      g.addColorStop(0, `rgba(255,255,255,${0.5 * k})`); g.addColorStop(1, 'rgba(230,240,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(H.x, H.y); ctx.arc(H.x, H.y, L, a0 - w, a0 + w); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * k})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(H.x, H.y, L * 0.8, a0 - w, a0 + w); ctx.stroke();
    } else if (H.type === 'gustwave') { // arcs of wind sweeping out along the cone
      const p = H.t / H.dur, a0 = Math.atan2(H.uy, H.ux);
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (let k = 0; k < 4; k++) {
        const d = (p * 1.1 - k * 0.12) * H.range; if (d <= 10 || d > H.range) continue;
        const a = (1 - p) * (0.75 - k * 0.12), spread = 0.5 + 0.2 * H.c;
        ctx.strokeStyle = `rgba(225,255,248,${a})`; ctx.lineWidth = (5 + 9 * H.c) * (1 - k * 0.2);
        ctx.beginPath(); ctx.arc(H.x, H.y, d, a0 - spread, a0 + spread); ctx.stroke();
        ctx.strokeStyle = `rgba(140,230,210,${a * 0.5})`; ctx.lineWidth = (14 + 18 * H.c) * (1 - k * 0.2);
        ctx.beginPath(); ctx.arc(H.x, H.y, d - 6, a0 - spread * 0.8, a0 + spread * 0.8); ctx.stroke();
      }
    } else if (H.type === 'galeblade') { // a crescent of compressed air, edge-on to the way it flies
      const a0 = Math.atan2(H.uy, H.ux), R = H.L * 0.5;
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      H.trail.forEach(([tx, ty], i) => { const al = (i + 1) / H.trail.length * 0.25; ctx.strokeStyle = `rgba(150,240,220,${al})`; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(tx - H.ux * R * 0.6, ty - H.uy * R * 0.6, R, a0 - 1.1, a0 + 1.1); ctx.stroke(); });
      for (const [w, col, al] of [[26, '120,230,210', 0.35], [12, '200,255,245', 0.7], [4, '255,255,255', 1]]) {
        ctx.strokeStyle = `rgba(${col},${al})`; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(H.x - H.ux * R * 0.6, H.y - H.uy * R * 0.6, R, a0 - 1.15, a0 + 1.15); ctx.stroke();
      }
    } else if (H.type === 'updraft') { // spiralling bands of wind
      const k = Math.min(1, H.t / 10, (H.dur - H.t) / 20), top = H.y - 1100;
      ctx.globalCompositeOperation = 'lighter'; ctx.lineWidth = 3;
      for (let band = 0; band < 7; band++) {
        ctx.strokeStyle = `rgba(220,245,255,${0.28 * k})`; ctx.beginPath();
        for (let y = H.y; y > top; y -= 20) { const p = (H.y - y) / 1100, a = T * 0.25 + band * 0.9 + y * 0.02, r = H.r * (0.5 + p); ctx.lineTo(H.x + Math.cos(a) * r, y - Math.sin(a) * 6); }
        ctx.stroke();
      }
    } else if (H.type === 'wave') { // the wall of water itself, curling forward with a foam crest
      const hgt = 220 * Math.min(1, H.t / 10) * Math.min(1, (H.dur - H.t) / 15 + 0.3), d = H.dir, back = 260;
      const g = ctx.createLinearGradient(H.x - d * back, 0, H.x + d * 20, 0);
      g.addColorStop(0, 'rgba(40,110,200,0)'); g.addColorStop(0.6, 'rgba(50,130,220,0.55)'); g.addColorStop(1, 'rgba(120,200,255,0.8)');
      ctx.fillStyle = g; ctx.beginPath();
      ctx.moveTo(H.x - d * back, H.y);
      ctx.quadraticCurveTo(H.x - d * back * 0.5, H.y - hgt * 0.5, H.x - d * 30, H.y - hgt);
      ctx.quadraticCurveTo(H.x + d * 40, H.y - hgt * 1.05, H.x + d * 30, H.y - hgt * 0.7); // the curl
      ctx.quadraticCurveTo(H.x + d * 10, H.y - hgt * 0.55, H.x + d * 24, H.y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(240,250,255,0.9)'; ctx.lineWidth = 6; ctx.beginPath();
      ctx.moveTo(H.x - d * back * 0.6, H.y - hgt * 0.62); ctx.quadraticCurveTo(H.x - d * 30, H.y - hgt * 1.02, H.x + d * 30, H.y - hgt * 0.7); ctx.stroke();
    } else if (H.type === 'tornado') { // a rotating funnel of dust and wind
      const k = Math.min(1, H.t / 15, (H.dur - H.t) / 30), top = H.y - H.h;
      for (let i = 0; i < 22; i++) {
        const p = i / 21, y = H.y - p * H.h, r = H.r * (0.45 + 0.9 * p), a0 = T * (0.35 - p * 0.15) + i * 0.7, wob = Math.sin(T * 0.08 + p * 4) * 18 * p;
        ctx.strokeStyle = `rgba(${i % 3 ? '200,196,186' : '240,240,235'},${(0.35 + 0.3 * (1 - p)) * k})`; ctx.lineWidth = 6 + 10 * p;
        ctx.beginPath(); ctx.ellipse(H.x + wob, y, r, r * 0.22, 0, a0, a0 + 3.6); ctx.stroke();
      }
      const g = ctx.createLinearGradient(0, H.y, 0, top); g.addColorStop(0, `rgba(150,140,125,${0.35 * k})`); g.addColorStop(1, 'rgba(150,140,125,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(H.x - H.r * 0.45, H.y); ctx.lineTo(H.x - H.r * 1.35, top); ctx.lineTo(H.x + H.r * 1.35, top); ctx.lineTo(H.x + H.r * 0.45, H.y); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
}
function drawProjectileTrail(p) {
  if (p.kind !== 'ball' || p.tsunami) return;
  const col = p.elem === 'fire' ? '255,120,30' : p.elem === 'water' ? '70,160,255' : p.col;
  const sp = Math.hypot(p.vx, p.vy) || 1, ux = p.vx / sp, uy = p.vy / sp, L = sp * 7 + p.r * 3, w = p.r * 0.9;
  const tx = p.x - ux * L, ty = p.y - uy * L, nx = -uy, ny = ux;
  const g = ctx.createLinearGradient(p.x, p.y, tx, ty);
  g.addColorStop(0, `rgba(${col},0.55)`); g.addColorStop(0.4, `rgba(${col},0.22)`); g.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p.x + nx * w, p.y + ny * w); ctx.lineTo(tx, ty); ctx.lineTo(p.x - nx * w, p.y - ny * w); ctx.closePath(); ctx.fill();
  const h = ctx.createRadialGradient(p.x, p.y, p.r * 0.5, p.x, p.y, p.r * 2.8);
  h.addColorStop(0, `rgba(${col},${0.25 + 0.25 * p.c})`); h.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = h; ctx.fillRect(p.x - p.r * 2.8, p.y - p.r * 2.8, p.r * 5.6, p.r * 5.6);
  if (p.c > 0.4) { // electric crackle
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
    for (let k = 0; k < 2 + (p.c * 3 | 0); k++) {
      let a = Math.random() * 6.28, x = p.x + Math.cos(a) * p.r * 0.8, y = p.y + Math.sin(a) * p.r * 0.8;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 4; j++) { a += rand(-0.8, 0.8); x += Math.cos(a) * p.r * 0.45; y += Math.sin(a) * p.r * 0.45; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
}
function drawProjectileAdd(p) {
  drawProjectileTrail(p);
  if (p.kind === 'boulder') return;
  if (p.kind === 'shock') { // a crescent of compressed air
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx));
    for (let k = 0; k < 3; k++) { ctx.strokeStyle = `rgba(255,255,255,${0.75 - k * 0.22})`; ctx.lineWidth = 7 - k * 2; ctx.beginPath(); ctx.arc(-k * 10, 0, p.r + k * 4, -1.15, 1.15); ctx.stroke(); }
    ctx.restore(); return;
  }
  if (p.kind === 'blade') {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx));
    ctx.strokeStyle = `rgba(${p.col},0.55)`; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(-6, 0, 15, -1.0, 1.0); ctx.stroke();
    ctx.strokeStyle = 'rgba(240,255,250,0.95)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(-6, 0, 15, -1.15, 1.15); ctx.stroke();
    ctx.restore(); return;
  }
  if (p.kind === 'cyclone') {
    for (let k = 0; k < 5; k++) {
      const rr = p.r * (0.45 + k * 0.32), a0 = frame * (0.4 - k * 0.05) + k * 1.3;
      ctx.strokeStyle = `rgba(${k % 2 ? p.col : '240,255,250'},${0.8 - k * 0.12})`; ctx.lineWidth = 2.5 + p.c * 3;
      ctx.beginPath(); ctx.ellipse(p.x, p.y - (k - 2) * p.r * 0.28, rr, rr * 0.42, 0, a0, a0 + 4.2); ctx.stroke();
    }
    return;
  }
  const col = p.elem === 'fire' ? '255,120,30' : p.elem === 'water' ? '70,160,255' : p.col;
  if (p.tsunami) { // a wobbling sphere of water
    const w = Math.sin(frame * 0.3) * 0.08;
    ctx.fillStyle = 'rgba(60,140,230,0.55)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * (1 + w), p.r * (1 - w), Math.atan2(p.vy, p.vx), 0, 6.2832); ctx.fill();
    ctx.fillStyle = 'rgba(170,220,255,0.6)'; ctx.beginPath(); ctx.ellipse(p.x - p.r * 0.3, p.y - p.r * 0.35, p.r * 0.35, p.r * 0.2, -0.5, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(220,245,255,0.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * (1 + w), p.r * (1 - w), Math.atan2(p.vy, p.vx), 0, 6.2832); ctx.stroke();
    return;
  }
  if (p.nova) drawEnergyBall(p.x, p.y, p.r * (1.15 + Math.sin(frame * 0.5) * 0.08), 1, col, false);
  drawEnergyBall(p.x, p.y, p.r, p.c, col, false);
}
// earth's boulder: a rough, tumbling rock
function drawBoulder(p) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
  ctx.beginPath();
  for (let k = 0; k < 9; k++) { const a = k / 9 * 6.2832, rr = p.r * (0.82 + ((k * 37) % 5) * 0.05); if (k) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  ctx.closePath(); ctx.fillStyle = '#7d6c58'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#3e3328'; ctx.stroke();
  ctx.fillStyle = '#9a8a72'; ctx.beginPath(); ctx.arc(-p.r * 0.25, -p.r * 0.3, p.r * 0.3, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#5a4c3c'; ctx.beginPath(); ctx.arc(p.r * 0.3, p.r * 0.25, p.r * 0.25, 0, 6.2832); ctx.fill();
  ctx.restore();
}
function render() {
  const z = cam.z * (1 + camKick * SET.shake);
  drawSky(z);
  const sk = shake * SET.shake, sx = (Math.random() - 0.5) * sk * 2, sy = (Math.random() - 0.5) * sk * 2;
  camRoll *= 0.9; if (Math.abs(camRoll) < 0.0005) camRoll = 0; if (SET.shake < 0.01) camRoll = 0;
  worldXf(z, sx, sy);
  ctx.imageSmoothingEnabled = false;
  const viewL = cam.x - VW / 2 / z - 50, viewR = cam.x + VW / 2 / z + 50;
  const tiles = [-1, 0, 1].map(k => k * WORLD_W).filter(o => o + WORLD_W > viewL && o < viewR);
  if (underPath) { // what you see when you dig: dark soil near the surface fading into deep rock
    const g0 = GROUND_ROW * CELL, ug = ctx.createLinearGradient(0, g0, 0, WORLD_H);
    ug.addColorStop(0, '#2e2016'); ug.addColorStop(0.12, '#24190f'); ug.addColorStop(0.3, '#1d1b20'); ug.addColorStop(1, '#121116');
    ctx.fillStyle = ug; for (const o of tiles) { ctx.translate(o, 0); ctx.fill(underPath); ctx.translate(-o, 0); }
    if (cam.y + VH / 2 / z > HELL_CEIL * CELL) { // hell's air: smoky red above, fiery glow down by the lava
      const hg = ctx.createLinearGradient(0, HELL_CEIL * CELL, 0, WORLD_H);
      hg.addColorStop(0, '#1c0404'); hg.addColorStop(0.35, '#3c0a06'); hg.addColorStop(0.72, '#6e1a08'); hg.addColorStop(1, '#2a0603');
      ctx.fillStyle = hg; ctx.fillRect(viewL, HELL_CEIL * CELL, viewR - viewL, WORLD_H - HELL_CEIL * CELL);
    }
  }
  if (decoDirty) { if (dDY1 >= dDY0) dctx.putImageData(dImg, 0, 0, 0, dDY0, GW, dDY1 - dDY0 + 1); else dctx.putImageData(dImg, 0, 0); decoDirty = false; dDY0 = 1e9; dDY1 = -1; }
  for (const b of bodies) if (b.car && b.car.drive) { // traffic, behind the buildings
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.drawImage(b.cv, -b.ox, -b.oy, b.w * CELL, b.h * CELL); ctx.restore();
  }
  for (const o of tiles) ctx.drawImage(dCanvas, o, 0, WORLD_W, WORLD_H);
  if (terrainDirty) { if (tDY1 >= tDY0) tctx.putImageData(tImg, 0, 0, 0, tDY0, GW, tDY1 - tDY0 + 1); else tctx.putImageData(tImg, 0, 0); terrainDirty = false; tDY0 = 1e9; tDY1 = -1; }
  for (const o of tiles) ctx.drawImage(tCanvas, o, 0, WORLD_W, WORLD_H);
  drawLakeLife(z);
  drawUnderglow(z);
  for (const b of bodies) {
    if (b.car && b.car.drive) continue; // drawn behind the buildings already
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a);
    ctx.drawImage(b.cv, -b.ox, -b.oy, b.w * CELL, b.h * CELL);
    ctx.restore();
  }
  for (const p of projs) if (p.kind === 'boulder') drawBoulder(p);
  drawHeadlights(z);
  drawCivs(z);
  drawParticlesNormal();
  drawHazardsFx(z);
  for (const f of fighters) drawTrail(f);
  for (const f of fighters) if (f.boostVis > 0.02) {
    const p = 0.75 + Math.sin(performance.now() / 70 + f.idx) * 0.25, a = f.boostVis;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(f.x, f.y - 32, 4, f.x, f.y - 32, 58 * p);
    g.addColorStop(0, `rgba(${f.skin.aura},${0.35 * a})`); g.addColorStop(1, `rgba(${f.skin.aura},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(f.x, f.y - 32, 40 * p, 62 * p, 0, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = `rgba(${f.skin.aura},${0.7 * a})`; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(f.x, f.y - 1, 26 * p, 6 * p, 0, 0, 6.2832); ctx.stroke(); // ring at the feet
    ctx.restore();
  }
  const order = fighters.slice().sort((a, b) => (a.state === 'attack' ? 1 : 0) - (b.state === 'attack' ? 1 : 0));
  for (const f of order) drawFighter(f);
  if (waterDirty) { if (wDY1 >= wDY0) wctx.putImageData(wImg, 0, 0, 0, wDY0, GW, wDY1 - wDY0 + 1); else wctx.putImageData(wImg, 0, 0); waterDirty = false; wDY0 = 1e9; wDY1 = -1; }
  for (const o of tiles) ctx.drawImage(wCanvas, o, 0, WORLD_W, WORLD_H);
  drawSmoke();
  drawParticlesAdd();
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  { const hk = clamp((cam.y - HELL_CEIL * CELL + 600) / 900, 0, 1); if (hk > 0) { ctx.fillStyle = `rgba(255,60,10,${0.08 * hk})`; ctx.fillRect(0, 0, VW, VH); } } // the heat
  drawSuperFx(z, sx, sy);
  const hadImpact = impactT > 0, flashy = flashA > 0.04 || hadImpact;
  if (flashA > 0.01) { ctx.fillStyle = `rgba(255,250,240,${Math.min(flashA, 0.6)})`; ctx.fillRect(0, 0, VW, VH); flashA *= 0.82; }
  let mangaFrame = false;
  if (impactT > 0) {
    const ink = impactT % 2 === 0, paper = ink ? '#f4f0e8' : '#08060a', inkC = ink ? '#08060a' : '#f4f0e8';
    ctx.fillStyle = paper; ctx.globalAlpha = 0.94; ctx.fillRect(0, 0, VW, VH); ctx.globalAlpha = 1;
    const ip = impactAt || [(fighters[0].x + fighters[1].x) / 2, (fighters[0].y + fighters[1].y) / 2 - 30];
    const cx = (nearX(ip[0], cam.x) - cam.x) * z + VW / 2, cy = (ip[1] - cam.y) * z + VH / 2, Rm = Math.hypot(VW, VH);
    ctx.strokeStyle = inkC;
    for (let k = 0; k < 64; k++) { // speed lines: thick near the edges, thinning toward the hit
      const a = k / 64 * 6.2832 + rand(-0.04, 0.04), r0 = rand(90, 220) * Math.max(0.6, z);
      ctx.lineWidth = rand(1, 5); ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * Rm, cy + Math.sin(a) * Rm); ctx.stroke();
    }
    ctx.save(); worldXf(z, sx, sy);
    for (const f of order) { WIDEN = 7; drawJoints(f.joints, f.skin, f.facing, paper, false); WIDEN = 0; drawJoints(f.joints, f.skin, f.facing, inkC, false); }
    ctx.restore();
    impactT--; mangaFrame = true;
  }
  // keep the fight readable through the flashes: redraw both fighters on top, each glowing in their own colour
  // (the one who landed the hit burns brightest; the one who got hit flares white)
  if (!mangaFrame) for (const f of order) if (flashy || f.hitGlow > 0 || f.hurtGlow > 0) {
    ctx.save(); worldXf(z, sx, sy);
    const atk = f.hitGlow > 0, hurt = f.hurtGlow > 0 && !atk;
    ctx.shadowColor = hurt ? 'rgba(255,255,255,0.95)' : `rgb(${f.skin.aura})`;
    ctx.shadowBlur = atk ? 26 : hurt ? 16 : 12;
    drawFighter(f);
    if (atk) drawFighter(f); // doubled up = a solid, bright rim
    ctx.restore();
  }
  const vg = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.4, VW / 2, VH / 2, Math.max(VW, VH) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);

  drawPlayerMarkers(z);
  drawTexts(z);
  drawPursuePrompt(z);
  uiButtons = [];
  if (game.mode === 'title') helpOpen ? drawHelp() : recordsOpen ? drawRecords() : drawTitle();
  else if (game.mode === 'select') drawSelect();
  else { drawHUD(); drawRoundText(); }
  drawCrosshair();
  if (paused) helpOpen ? drawHelp() : drawPause();
  if (settingsOpen) { uiButtons = []; drawSettings(); }
  else if (game.mode === 'select') button('SETTINGS', VW - 240, 24, 210, 50, openSettings);
}
// pulsing key prompt over an opponent you can chase down
function drawPursuePrompt(z) {
  if (game.mode !== 'play' || paused || fighters.length < 2) return;
  for (const f of fighters) {
    if (isAI(f)) continue;
    if (f.buried && !f.deepT && (!game.vsCPU || f.idx === 0)) txt('F  BURST OUT!', (f.x - cam.x) * z + VW / 2, (f.y - 100 - cam.y) * z + VH / 2, 18, `rgb(${f.skin.aura})`);
    if (f.deepT > 20) txt('F  ERUPT!', (f.x - cam.x) * z + VW / 2, (f.y - 100 - cam.y) * z + VH / 2, 18, `rgb(${f.skin.aura})`);
    const o = other(f);
    if (!canPursue(f, o)) continue;
    const sx = (o.x - cam.x) * z + VW / 2, sy = (o.y - 95 - cam.y) * z + VH / 2;
    const pulse = 1 + Math.sin(performance.now() / 90) * 0.12;
    ctx.beginPath(); ctx.arc(sx, sy, 19 * pulse, 0, 6.2832);
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fill();
    ctx.strokeStyle = `rgb(${f.skin.aura})`; ctx.lineWidth = 3; ctx.stroke();
    txt(f.idx === 0 ? 'F' : '+', sx, sy + 1, 22 * pulse, '#fff');
    txt('CHASE', sx, sy + 32, 13, `rgb(${f.skin.aura})`);
  }
}
let cursorHidden = false;
function drawCrosshair() {
  const want = game.mode === 'play' && mouse.active && !paused && !settingsOpen && game.roundState !== 'over';
  if (want !== cursorHidden) { canvas.style.cursor = want ? 'none' : 'default'; cursorHidden = want; }
  if (!want || !fighters[0]) return;
  const f = fighters[0], x = mouse.sx, y = mouse.sy;
  const charging = f.state === 'charge' || f.state === 'bcharge';
  const r = 11 + (charging ? f.charge * 9 + Math.sin(frame * 0.6) * 1.5 : 0);
  ctx.strokeStyle = `rgba(${f.skin.aura},0.95)`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - r - 6, y); ctx.lineTo(x - r + 4, y); ctx.moveTo(x + r - 4, y); ctx.lineTo(x + r + 6, y);
  ctx.moveTo(x, y - r - 6); ctx.lineTo(x, y - r + 4); ctx.moveTo(x, y + r - 4); ctx.lineTo(x, y + r + 6);
  ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillRect(x - 1, y - 1, 2, 2);
}

function txt(s, x, y, size, col, align = 'center', stroke = true) {
  ctx.font = `900 ${size}px "Segoe UI", Impact, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (stroke) { ctx.lineWidth = Math.max(3, size / 8); ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); }
  ctx.fillStyle = col; ctx.fillText(s, x, y);
}
function drawHUD() {
  const pad = 22, bw = Math.min(440, VW * 0.37), bh = 22;
  for (let i = 0; i < 2; i++) {
    const f = fighters[i], left = i === 0;
    const x = left ? pad : VW - pad - bw, y = pad;
    f.hpLag = f.hpLag > f.hp ? Math.max(f.hp, f.hpLag - (f.state === 'free' ? 6 : 1.5)) : f.hp;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 4, y - 4, bw + 8, bh + 8);
    const lw = bw * f.hpLag / f.maxHp, hw = bw * f.hp / f.maxHp;
    ctx.fillStyle = '#fff'; ctx.fillRect(left ? x : x + bw - lw, y, lw, bh);
    const g = ctx.createLinearGradient(x, 0, x + bw, 0);
    const hi = f.hp / f.maxHp > 0.3 ? ['#ffe14d', '#ff8a2a'] : ['#ff4040', '#b01020'];
    g.addColorStop(left ? 1 : 0, hi[0]); g.addColorStop(left ? 0 : 1, hi[1]);
    ctx.fillStyle = g; ctx.fillRect(left ? x : x + bw - hw, y, hw, bh);
    const ew = bw * 0.6, ex = left ? x : x + bw - ew, ey = y + bh + 10;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(ex - 2, ey - 2, ew + 4, 12);
    ctx.fillStyle = `rgb(${f.skin.aura})`;
    const e = ew * f.energy / 100;
    ctx.fillRect(left ? ex : ex + ew - e, ey, e, 8);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    for (let k = 1; k < 5; k++) ctx.fillRect(ex + ew * k / 5 - 1, ey, 2, 8);
    const label = left ? `${tagOf(f)}  ${f.skin.name}` : `${f.skin.name}  ${tagOf(f)}`;
    txt(label, left ? x : x + bw, ey + 26, 18, `rgb(${teamOf(f)})`, left ? 'left' : 'right');
    ctx.fillStyle = `rgb(${teamOf(f)})`; ctx.fillRect(x - 4, y - 8, bw + 8, 3); // team stripe over the bar
    drawSpecialHUD(f, left ? x : x + bw, ey + 44, left);
    for (let k = 0; k < 2; k++) {
      const wx = left ? x + bw - 14 - k * 22 : x + 14 + k * 22;
      ctx.beginPath(); ctx.arc(wx, ey + 26, 7, 0, 6.2832);
      ctx.fillStyle = game.wins[i] > k ? `rgb(${f.skin.aura})` : 'rgba(0,0,0,0.6)'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    }
    if (f.combo >= 2 && f.comboT > 0) {
      const s = 1 + Math.max(0, f.comboT - 80) * 0.05;
      txt(`${f.combo} HITS`, left ? pad + 10 : VW - pad - 10, VH * 0.32, 40 * s, `rgb(${f.skin.aura})`, left ? 'left' : 'right');
    }
  }
  txt(`ROUND ${game.round}`, VW / 2, pad + 10, 18, '#fff');
}
// per-player bests count only for human players; round-wide ones (destruction) count for any round you played
const tonnes = c => Math.round(c * 0.035);
const kmh = v => Math.round(v * 60 * PX_TO_M * 3.6);
const RECORD_DEF = [
  ['hit', 'Biggest hit', v => Math.round(v) + ' dmg', true],
  ['combo', 'Longest combo', v => v + ' hits', true],
  ['alt', 'Highest altitude', v => Math.round(v * PX_TO_M) + ' m', true],
  ['speed', 'Top speed', v => kmh(v).toLocaleString() + ' km/h', true],
  ['collapses', 'Most buildings toppled (one round)', v => String(v), false],
  ['cells', 'Most city destroyed (one round)', v => tonnes(v).toLocaleString() + ' tonnes', false],
  ['planes', 'Most aircraft downed (one round)', v => String(v), false],
  ['civs', 'Most civilians lost (one round)', v => String(v), false],
  ['slams', 'Most slams (one round)', v => String(v), false],
];
const TOTAL_DEF = [['rounds', 'Rounds played'], ['roundsWon', 'Rounds won'], ['matchesWon', 'Matches won'], ['collapses', 'Buildings toppled'], ['cells', 'City destroyed', tonnes], ['civs', 'Civilians lost'], ['planes', 'Aircraft downed']];
let records = (() => { try { return JSON.parse(localStorage.getItem('cataclysm-records') || 'null'); } catch (e) { return null; } })() || {};
records.best = records.best || {}; records.total = records.total || {};
const saveRecords = () => { try { localStorage.setItem('cataclysm-records', JSON.stringify(records)); } catch (e) { } };
let recordsOpen = false;
// called once per round, the moment the result is in
function commitRound(W) {
  const R = roundStats, nb = R.newBest = new Set();
  for (const [k, , , per] of RECORD_DEF) {
    const v = per ? (R[k].who >= 0 && !isAI(fighters[R[k].who]) ? R[k].v : 0) : R[k];
    if (v > 0 && v > (records.best[k] || 0)) { records.best[k] = v; nb.add(k); }
  }
  const T = records.total, add = (k, v) => { T[k] = (T[k] || 0) + v; };
  add('rounds', 1); if (W && !isAI(W)) add('roundsWon', 1);
  add('collapses', R.collapses); add('cells', R.cells); add('civs', R.civs); add('planes', R.planes);
  saveRecords();
}
function drawRecords() {
  ctx.fillStyle = 'rgba(4,2,10,0.9)'; ctx.fillRect(0, 0, VW, VH);
  const rows = RECORD_DEF.length + TOTAL_DEF.length + 2, lh = Math.min(30, (VH - 230) / rows);
  let y = Math.max(110, VH / 2 - rows * lh / 2);
  txt('RECORDS', VW / 2, y - 60, 52, '#ffcf3a');
  txt('PERSONAL BESTS', VW / 2, y, 16, '#ffb070', 'center', false); y += lh;
  for (const [k, label, fmt] of RECORD_DEF) { txt(label, VW / 2 - 20, y, 17, '#e6e0ee', 'right', false); txt(records.best[k] ? fmt(records.best[k]) : '-', VW / 2 + 20, y, 18, '#fff', 'left', false); y += lh; }
  y += lh * 0.5; txt('ALL TIME', VW / 2, y, 16, '#ffb070', 'center', false); y += lh;
  for (const [k, label, fmt] of TOTAL_DEF) { const v = records.total[k] || 0; txt(label, VW / 2 - 20, y, 17, '#e6e0ee', 'right', false); txt(fmt ? fmt(v).toLocaleString() + ' tonnes' : v.toLocaleString(), VW / 2 + 20, y, 18, '#fff', 'left', false); y += lh; }
  button('BACK', VW / 2 - 100, y + 14, 200, 50, () => { recordsOpen = false; });
}
function drawWreckReport(y0) {
  const t = game.roundState === 'over' ? 1 : clamp((game.victoryT - 45) / 25, 0, 1);
  if (t <= 0) return;
  const who = r => r.who < 0 ? '' : fighters[r.who].skin.name, col = r => r.who < 0 ? '#ddd' : `rgb(${fighters[r.who].skin.aura})`;
  const rows = [
    ['Buildings toppled', String(roundStats.collapses), null, 'collapses'],
    ['City destroyed', Math.round(roundStats.cells * 0.035).toLocaleString() + ' tonnes', null, 'cells'],
    ['Aircraft downed', String(roundStats.planes), null, 'planes'],
    ['Civilians lost', String(roundStats.civs), null, 'civs'],
    ['Slams', String(roundStats.slams), null, 'slams'],
    ['Biggest hit', Math.round(roundStats.hit.v) + ' dmg', roundStats.hit, 'hit'],
    ['Longest combo', roundStats.combo.v + ' hits', roundStats.combo, 'combo'],
    ['Highest altitude', Math.round(roundStats.alt.v * PX_TO_M) + ' m', roundStats.alt, 'alt'],
    ['Top speed', Math.round(roundStats.speed.v * 60 * PX_TO_M * 3.6).toLocaleString() + ' km/h', roundStats.speed, 'speed'],
  ];
  const nb = roundStats.newBest || new Set();
  const w = 560, lh = clamp((VH - y0 - 70) / rows.length, 17, 26), h = rows.length * lh + 54, x = VW / 2 - w / 2;
  ctx.save(); ctx.globalAlpha = t;
  ctx.fillStyle = 'rgba(8,6,16,0.72)'; ctx.fillRect(x, y0, w, h);
  ctx.strokeStyle = 'rgba(255,200,120,0.6)'; ctx.lineWidth = 2; ctx.strokeRect(x, y0, w, h);
  txt('WRECKAGE REPORT', VW / 2, y0 + 22, 20, '#ffcf8a');
  rows.forEach(([label, val, rec, key], i) => {
    const y = y0 + 50 + i * lh, best = nb.has(key);
    txt(label, x + 24, y, 16, '#cfc8d8', 'left');
    txt(val, x + w * 0.62, y, 17, best ? '#ffcf3a' : '#fff', 'center');
    if (best) { const p = 0.75 + Math.sin(performance.now() / 150) * 0.25; txt('NEW BEST!', x + w * 0.62 + 68, y, 11, `rgba(255,207,58,${p})`, 'left', false); }
    if (rec) txt(who(rec), x + w - 24, y, 14, col(rec), 'right');
  });
  ctx.restore();
}
const TIPS = [
  'Left-click punches toward your cursor  -  HOLD it to charge a massive hit',
  'W jumps  -  keep tapping it to keep climbing',
  'Launch them, then press F to chase them down and SLAM them',
  'Hold SPACE to charge a launch that bores straight through buildings',
  'Q launches your opponent sky-high  -  E fires your projectile',
  'Middle-click blocks  -  tap it just before a hit to PARRY',
  'Shift toggles boost  -  press H any time for all the controls',
];
let tipsSeen = (() => { try { return +(localStorage.getItem('cataclysm-tips') || 0); } catch (e) { return 0; } })(), tipT = 0;
function drawTips() {
  if (game.mode !== 'play' || game.roundState !== 'fight' || tipsSeen >= TIPS.length || paused) return;
  tipT++;
  const life = 420, k = tipT % life, a = Math.min(1, k / 20, (life - 60 - k) / 20);
  if (k === life - 1) { tipsSeen++; try { localStorage.setItem('cataclysm-tips', String(tipsSeen)); } catch (e) {} }
  if (a <= 0) return;
  // a small box tucked into the bottom-left corner, out of the fight's way
  const W = Math.min(340, VW * 0.3), size = 14, lh = 18, pad = 12;
  ctx.font = `900 ${size}px "Segoe UI", Impact, sans-serif`;
  const lines = []; let cur = '';
  for (const word of TIPS[tipsSeen].split(' ')) { const t = cur ? cur + ' ' + word : word; if (ctx.measureText(t).width > W - pad * 2 && cur) { lines.push(cur); cur = word; } else cur = t; }
  if (cur) lines.push(cur);
  const h = 26 + lines.length * lh + 8, x = 16, y = VH - 16 - h;
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x, y, W, h);
  ctx.fillStyle = 'rgba(255,207,58,0.85)'; ctx.fillRect(x, y, 3, h);
  txt('TIP', x + pad, y + 13, 12, '#ffcf3a', 'left', false);
  lines.forEach((l, i) => txt(l, x + pad, y + 30 + i * lh, size, '#eee', 'left', false));
  ctx.restore();
}
function drawRoundText() {
  if (freeCam) {
    txt('FREE CAM', VW / 2, 40, 28, '#ffcf3a');
    txt('WASD / arrows move  ·  Q / E or wheel zoom  ·  drag to pan  ·  C or ESC to go back', VW / 2, 72, 15, '#ddd', 'center', false);
    return;
  }
  if (endCamActive()) txt('C  FREE CAM', 30, VH - 30, 16, '#ffcf3a', 'left', false);
  drawTips();
  if (game.roundState === 'intro') {
    if (game.t < 70) { const s = 1 + Math.max(0, 12 - game.t) * 0.08; txt(`ROUND ${game.round}`, VW / 2, VH * 0.4, 72 * s, '#fff'); }
    else { const s = 1 + Math.max(0, 82 - game.t) * 0.12; txt('FIGHT!', VW / 2, VH * 0.4, 96 * s, '#ffcf3a'); }
  } else if (game.roundState === 'ko') {
    const s = 1 + Math.max(0, 20 - game.koT) * 0.1;
    txt('K.O.', VW / 2 + rand(-1, 1) * shake, VH * 0.38, 130 * s, '#ff3a3a');
    if (game.victoryShown) { const W = fighters.find(f => !f.ko); txt(`${W.skin.name} WINS THE ROUND`, VW / 2, VH * 0.52, 34, `rgb(${W.skin.aura})`); drawWreckReport(VH * 0.58); }
    if (game.awaitNext) {
      const bw = 260, bx = VW - bw - 30, by = VH - 110;
      button('NEXT ROUND', bx, by, bw, 60, nextRound, '255,207,58');
      if (canReplay()) button('WATCH REPLAY', bx, by - 74, bw, 56, () => rpStart());
      txt('ENTER / SPACE', bx + bw / 2, by + 80, 14, '#bbb', 'center', false);
    }
  } else if (game.roundState === 'over') {
    const W = fighters[game.overWinner];
    txt(`${W.skin.name} WINS!`, VW / 2, VH * 0.34, 96, `rgb(${W.skin.aura})`);
    button('REMATCH', VW / 2 - 230, VH * 0.48, 210, 64, () => startMatch(game.vsCPU), W.skin.aura);
    button('MAIN MENU', VW / 2 + 20, VH * 0.48, 210, 64, () => { game.mode = 'title'; newRound(); });
    if (canReplay()) button('WATCH REPLAY', VW - 290, VH - 110, 260, 56, () => rpStart());
    txt('(or ENTER / ESC)', VW / 2, VH * 0.48 + 90, 16, '#bbb');
    drawWreckReport(VH * 0.48 + 110);
  }
}
// ---- clickable UI buttons (rebuilt every frame; clicks are matched against the last frame's layout)
let uiButtons = [];
function button(label, x, y, w, h, onClick, col) {
  const hover = mouse.sx >= x && mouse.sx <= x + w && mouse.sy >= y && mouse.sy <= y + h;
  const c = col || '255,255,255';
  ctx.fillStyle = hover ? `rgba(${c},0.35)` : 'rgba(0,0,0,0.6)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = `rgba(${c},${hover ? 1 : 0.7})`; ctx.lineWidth = hover ? 4 : 2.5;
  ctx.strokeRect(x, y, w, h);
  txt(label, x + w / 2, y + h / 2, hover ? 30 : 28, '#fff');
  uiButtons.push({ x, y, w, h, onClick });
}
function clickButtons(sx, sy) {
  for (const b of uiButtons) if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) { b.onClick(); return true; }
  return false;
}
// ---- settings screen: click or drag the sliders; saved automatically
let settingsOpen = false, uiSliders = [], dragSlider = null;
function openSettings() { settingsOpen = true; stopHums(); }
function closeSettings() { settingsOpen = false; dragSlider = null; saveSettings(); }
function setSlider(s, sx) {
  const d = s.def, t = clamp((sx - s.x) / s.w, 0, 1);
  SET[d.k] = clamp(Math.round((d.min + t * (d.max - d.min)) / d.step) * d.step, d.min, d.max);
  if (d.k === 'volume') Sfx.setVolume(SET.volume);
}
function sliderAt(sx, sy) { for (const s of uiSliders) if (sx >= s.x - 10 && sx <= s.x + s.w + 10 && sy >= s.y - 8 && sy <= s.y + s.h + 8) return s; return null; }
function drawSettings() {
  ctx.fillStyle = 'rgba(6,4,14,0.9)'; ctx.fillRect(0, 0, VW, VH);
  // two columns of labelled sections
  const secs = [];
  for (const d of SETTINGS_DEF) { let s = secs.find(s => s.name === d.sec); if (!s) secs.push(s = { name: d.sec, items: [] }); s.items.push(d); }
  const cols = [[], []], colRows = [0, 0];
  for (const s of secs) { const c = colRows[0] <= colRows[1] ? 0 : 1; cols[c].push(s); colRows[c] += s.items.length + 1.4; }
  const rows = Math.max(...colRows), rowH = Math.min(46, (VH - 240) / rows), top = Math.max(120, VH / 2 - rowH * rows / 2);
  txt('SETTINGS', VW / 2, top - 62, 54, '#ffcf3a');
  const colW = Math.min(560, VW / 2 - 30), bw = Math.min(230, colW * 0.42);
  uiSliders = [];
  cols.forEach((col, ci) => {
    const cx0 = VW / 2 + (ci === 0 ? -colW - 10 : 10); // left edge of this column
    const bx = cx0 + colW * 0.46;
    let y = top;
    for (const s of col) {
      txt(s.name, cx0 + 6, y + 4, 17, '#ffcf3a', 'left');
      ctx.fillStyle = 'rgba(255,207,58,0.35)'; ctx.fillRect(cx0 + 6, y + 16, colW - 12, 2);
      y += rowH * 1.1;
      for (const d of s.items) {
        const v = SET[d.k], t = (v - d.min) / (d.max - d.min);
        const hover = mouse.sy >= y - 8 && mouse.sy <= y + 18 && mouse.sx >= bx - 10 && mouse.sx <= bx + bw + 10;
        txt(d.label, bx - 14, y + 5, 17, v === d.def ? '#ccc' : '#fff', 'right');
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(bx, y, bw, 10);
        ctx.fillStyle = v === d.def ? 'rgba(255,207,58,0.65)' : 'rgba(255,150,60,0.95)'; ctx.fillRect(bx, y, bw * t, 10);
        const dt = (d.def - d.min) / (d.max - d.min); ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(bx + bw * dt - 1, y - 4, 2, 18); // default mark
        ctx.beginPath(); ctx.arc(bx + bw * t, y + 5, hover || dragSlider && dragSlider.def === d ? 11 : 9, 0, 6.2832); ctx.fillStyle = '#fff'; ctx.fill();
        txt(d.fmt(v), bx + bw + 16, y + 5, 17, '#ffcf3a', 'left');
        uiSliders.push({ x: bx, y, w: bw, h: 10, def: d });
        y += rowH;
      }
      y += rowH * 0.3;
    }
  });
  const by = top + rows * rowH + 10;
  button('RESET DEFAULTS', VW / 2 - 230, by, 210, 54, () => { for (const d of SETTINGS_DEF) SET[d.k] = d.def; Sfx.setVolume(SET.volume); saveSettings(); });
  button('BACK', VW / 2 + 20, by, 210, 54, closeSettings, '255,207,58');
  txt('Grey line = default.  Health applies from the next round.  ESC to go back', VW / 2, by + 80, 15, '#aaa');
}
const TITLE_MENU = [
  ['VS CPU', '1', () => openSelect(true)],
  ['2 PLAYERS', '2', () => openSelect(false)],
  ['CONTROLS', 'H', () => { helpOpen = true; }],
  ['RECORDS', '', () => { recordsOpen = true; }],
  ['SETTINGS', '', () => openSettings()],
];
function titleLayout() {
  const x0 = Math.max(36, VW * 0.07), panelW = Math.min(400, VW * 0.3);
  return { x0, panelW, leftW: VW - panelW - 40 - x0 - 40 };
}
function drawTitle() {
  // darken the left two-thirds a little more so the menu reads over the live city
  const g = ctx.createLinearGradient(0, 0, VW, 0);
  g.addColorStop(0, 'rgba(8,4,16,0.78)'); g.addColorStop(0.55, 'rgba(8,4,16,0.45)'); g.addColorStop(1, 'rgba(8,4,16,0.25)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH);
  const t = performance.now() / 1000, L = titleLayout(), x0 = L.x0;
  ctx.font = '900 100px "Segoe UI", Impact, sans-serif';
  const tSize = Math.min(120, 100 * Math.min(L.leftW, 760) / ctx.measureText('CATACLYSM').width);
  const ty = Math.max(70, VH * 0.2);
  txt('CATACLYSM', x0 + Math.sin(t * 2) * 2, ty, tSize, '#ffcf3a', 'left');
  txt('a fully destructible brawler', x0 + 4, ty + tSize * 0.62, 22, '#fff', 'left');
  // menu
  const bw = 340, bh = Math.min(62, VH * 0.075), gap = Math.min(16, VH * 0.02);
  let y = ty + tSize * 0.62 + Math.max(40, VH * 0.07);
  for (const [label, key, fn] of TITLE_MENU) {
    button(label, x0, y, bw, bh, fn, label === 'VS CPU' ? '255,207,58' : null);
    if (key) txt(key, x0 + bw + 18, y + bh / 2, 18, '#888', 'left', false);
    y += bh + gap;
  }
  txt('Faster = harder. Smash them through the city.', x0 + 2, y + 14, 17, '#ffb070', 'left');
  txt('Mouse + keyboard  -  2 players share a keyboard  -  gamepads work too', VW / 2, VH - 22, 14, '#999', 'center', false);
  drawUpdates(VW - L.panelW - 40, ty - 40, L.panelW);
}
// ===== what's new: shown on the title screen. Each push adds a NEW entry at the top (newest first);
// the panel shows only the newest entry's first few lines, older ones fold away behind "Older updates".
const UPDATES = [
  { date: 'Dec 1, 2026', title: 'Gore & free cam', changes: [
    'Big hits spray blood along the blow and splatter the wall or floor behind the victim, with drips running down',
    'Badly hurt fighters bleed sooner and harder; near death the wound pulses out in spurts',
    'Free cam after a K.O.: press C, then WASD / arrows to fly, Q / E or the mouse wheel to zoom, drag to pan',
    'New defaults from the best-feeling setup so far: softer buildings, slightly slower game speed, 50 civilians (all reading 100% / centred)',
  ] },
  { date: 'Nov 30, 2026', title: 'Colliding debris & fair fights', changes: [
    'Falling chunks, rubble, cars and wrecks now crash into each other, stack up and shove each other instead of passing through',
    'Fixed the CPU knocking itself out: getting launched point-blank no longer counts as you body-checking the attacker',
    'New tuned defaults: building strength, slow-motion and hit-pause (all reading 100%)',
  ] },

  { date: 'Nov 30, 2026', title: 'Real demolition', changes: [
    'Buildings pancake floor by floor, or lean out and topple into their neighbours',
    'Rubble slides into real piles; smashed concrete leaves rebar sticking out',
    'Shockwaves race outward and blow out windows as they arrive; loose glass falls in sheets and bursts',
    'New tuned defaults: destruction, environment damage, knockback, momentum, and 6000 health (every default sits in the middle of its slider)',
    'Hits launch you the way the punch was going: level punches send people flying sideways through the city',
  ] },
  { date: 'Nov 30, 2026', title: 'Ultimates & feel', changes: [
    'ULTIMATES: fill the meter and press R. Each fighter unleashes their own: a steerable solar beam, lightning lances, a chain of fire pillars, a tsunami, a hurled boulder, colossal wind blades',
    'Planes going down now scream, sputter and crash with a proper metal-tearing impact',
    'Break the sound barrier: SONIC BOOM. Land fast and you skid it out, ripping up the ground',
    'Buildings creak, crack and shed dust before they go; collapses leave rolling dust clouds',
    'Fire spreads through wood, furniture and interiors; the camera rolls on the biggest hits',
  ] },
  { date: 'Nov 30, 2026', title: 'Music & a sharper CPU', changes: [
    'Drums that kick in harder with the chaos, and go double-time in hell (Music volume in Settings)',
    'Fixed the occasional multi-second freeze, and everything runs about twice as fast',
    'The CPU now grabs and throws things at you, and drills down after you',
  ] },
  { date: 'Nov 30, 2026', title: 'Meteor whistle', changes: [
    'Falling fast enough to catch fire now comes with a roaring, crackling re-entry howl',
  ] },
  { date: 'Nov 30, 2026', title: 'Hell', changes: [
    'KAZE: a much stronger, visible wind blast, and GALE BLADE (slices buildings in half) replaces the tornado',
    'A fully charged Space dash drills all the way down (or up) through rock and steel',
    'Speed is power: falls, dives and spikes from way up hit as hard as they look',
    'Manga-style impact frames with dramatic poses on the biggest hits',
    'Spike someone hard enough and they smash through the bottom of the world... into HELL',
    'A burning cavern with lava lakes and a city of black towers, full of the damned',
    'Lava burns you and throws you back out',
  ] },
  { date: 'Nov 30, 2026', title: 'Around the world', changes: [
    'GRAB & THROW: press F to pick up cars, rubble, wreckage or people (or rip a chunk out of a wall), F again to throw',
    'Traffic! Cars drive the streets, crumple, catch fire and explode, and set each other off',
    'K.O. replay: the finishing blow plays back in slow motion',
    'Planes, trains and cars crumple and tear apart like metal',
    'The map wraps around: run off one side and come back on the other',
    'Trains loop the whole line, and planes fly on past',
    'You start somewhere new every round',
    'Charged Space dashes plough through things sideways as well as down, and F chases rip through anything',
    'The blimp is gone',
  ] },
  { date: 'Nov 30, 2026', title: 'The underground', changes: [
    'YOU are always blue and the CPU always red, and the camera keeps you in shot during slams',
    'Specials look the part: flame and lightning columns, a real tidal wave and tornado, super flashes',
    'Charging an energy blast tears up the ground and everything near it',
    'Personal bests: NEW BEST! on the wreckage report, plus a RECORDS screen',
    'Getting spiked into the ground keeps its speed: no more slow-mo float right before impact',
    'A lakeside cabin and a dock with fishermen',
    'A subway runs under the city: stations, stairs down from the street, and trains that will flatten you',
    'Smash a train hard enough and it derails',
    'Crystal caves that shatter into sparkles, and gas pockets that explode when you crack them',
    'Burst water mains, a hidden bunker, and a T-rex fossil to dig up',
  ] },
  { date: 'Nov 30, 2026', title: 'Civilians & carnage', changes: [
    'Civilians roam the city, panic near fights, and die horribly by accident (gore can be turned off in Settings)',
    'Fighters get bruised and bloodied as they lose health',
    'A much bigger lake: smashable boats, seaweed, rocks and fish',
    'Rounds wait for you: hit NEXT ROUND (Enter / Space)',
    'Wider map with more city',
    'Wrecked buildings keep their insides',
  ] },
  { date: 'Nov 30, 2026', title: 'Parkour & menus', changes: [
    'New main menu and a full controls screen (H)',
    'Hold W to keep jumping',
    'Hold into a wall to cling to it, + W to run up it',
    'Buried under rubble? Press F to BURST OUT',
    'Planes and the blimp break apart in the sky',
    'Wreckage report after every round',
    'First-time tips',
  ] },
  { date: 'Nov 30, 2026', title: 'First release', changes: ['CATACLYSM goes live!'] },
];
let updatesOpen = false, updScroll = 0;
window.addEventListener('wheel', e => { if (updatesOpen && game.mode === 'title') updScroll = Math.max(0, updScroll + e.deltaY * 0.6); if (freeCam) { camWheel += e.deltaY; e.preventDefault(); } }, { passive: false });
function linkText(label, x, y, align, onClick) {
  ctx.font = '900 13px "Segoe UI", Impact, sans-serif';
  const w = ctx.measureText(label).width, x0 = align === 'right' ? x - w : x;
  const hover = mouse.sx >= x0 - 4 && mouse.sx <= x0 + w + 4 && mouse.sy >= y - 10 && mouse.sy <= y + 10;
  txt(label, x, y, 13, hover ? '#fff' : '#ffcf3a', align, false);
  if (hover) { ctx.fillStyle = '#fff'; ctx.fillRect(x0, y + 8, w, 1); }
  uiButtons.push({ x: x0 - 4, y: y - 10, w: w + 8, h: 20, onClick });
}
function wrapText(s, maxW, size) {
  ctx.font = `900 ${size}px "Segoe UI", Impact, sans-serif`;
  const lines = []; let cur = '';
  for (const word of s.split(' ')) { const t = cur ? cur + ' ' + word : word; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = word; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}
function drawUpdates(x, y, W) {
  const size = 15, lh = 20, pad = 18, maxH = VH - y - 24;
  // rows: [kind, text]; collapsed = the newest update's first few lines only
  const rows = [];
  const groups = updatesOpen ? UPDATES : [UPDATES[0]];
  groups.forEach((g, gi) => {
    if (updatesOpen) rows.push(['head', g.title + '  -  ' + g.date]);
    const list = updatesOpen ? g.changes : g.changes.slice(0, 4);
    for (const ch of list) rows.push(['item', wrapText(ch, W - pad * 2 - 16, size)]);
    if (!updatesOpen && g.changes.length > 4) rows.push(['more', '+ ' + (g.changes.length - 4) + ' more']);
  });
  const rowH = r => r[0] === 'item' ? r[1].length * lh + 10 : 30;
  const contentH = rows.reduce((n, r) => n + rowH(r), 0);
  const h = Math.min(maxH, 64 + contentH + 26);
  updScroll = Math.min(updScroll, Math.max(0, 64 + contentH + 26 - h));
  ctx.save();
  ctx.fillStyle = 'rgba(6,4,14,0.78)'; ctx.fillRect(x, y, W, h);
  ctx.fillStyle = 'rgba(255,207,58,0.9)'; ctx.fillRect(x, y, 4, h);
  txt("WHAT'S NEW", x + pad, y + 24, 20, '#ffcf3a', 'left', false);
  txt('Updated ' + UPDATES[0].date, x + W - pad, y + 25, 13, '#aaa', 'right', false);
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + pad, y + 44, W - pad * 2, 1);
  // the list, clipped to the panel (scrolls with the mouse wheel when expanded)
  ctx.save(); ctx.beginPath(); ctx.rect(x, y + 48, W, h - 48 - 30); ctx.clip();
  let yy = y + 62 - (updatesOpen ? updScroll : 0);
  for (const r of rows) {
    if (r[0] === 'head') { txt(r[1], x + pad, yy + 4, 13, '#ffb070', 'left', false); }
    else if (r[0] === 'more') txt(r[1], x + pad + 16, yy, 13, '#999', 'left', false);
    else {
      txt('•', x + pad, yy, size, '#ffcf3a', 'left', false);
      r[1].forEach((l, i) => txt(l, x + pad + 16, yy + i * lh, size, '#eee', 'left', false));
    }
    yy += rowH(r);
  }
  ctx.restore();
  // footer link
  if (UPDATES.length > 1 || UPDATES[0].changes.length > 4)
    linkText(updatesOpen ? 'Show less  ▲' : 'Older updates  ▼', x + W - pad, y + h - 16, 'right', () => { updatesOpen = !updatesOpen; updScroll = 0; });
  ctx.restore();
}
let helpOpen = false;
// [what it does, player 1, player 2]
const HELP = [
  ['Move', 'A / D', 'Left / Right'],
  ['Jump (keep tapping to keep climbing)', 'W', 'Up'],
  ['Punch at the cursor  (tap: jab combo, HOLD: charge)', 'Left click', 'Num4 / Num6'],
  ['Uppercut / slam  (cursor above / below you)', 'Left click', 'Num8 / Num5'],
  ['Energy blast at the cursor (hold to charge)', 'Right click', 'Num7'],
  ['Block  (tap right before a hit to PARRY)', 'Middle click', 'Num1'],
  ['Dash  (HOLD to charge a launch through buildings)', 'Space', 'Num0'],
  ['Dodge', 'C', 'Num3'],
  ['Boost (tap to toggle)', 'Shift', 'Num .'],
  ['Chase & SLAM a launched enemy  /  GRAB, then THROW anything', 'F', 'Num+'],
  ['Special moves (every fighter has 2)', 'Q / E', 'Num/ / Num*'],
  ['ULTIMATE: once per round, when the meter under your specials is full', 'R', 'Num-'],
  ['Meteor fall (in the air)', 'Hold S', 'Hold Down'],
  ['Cling to a wall  /  run up it', 'Into wall  /  + W', 'Into wall / + Up'],
  ['Pause  /  this screen', 'Esc  /  H', ''],
];
function drawHelp() {
  ctx.fillStyle = 'rgba(4,2,10,0.88)'; ctx.fillRect(0, 0, VW, VH);
  const n = HELP.length + 1, lh = Math.min(32, (VH - 260) / n), y0 = Math.max(120, VH / 2 - n * lh / 2 - 20);
  const cx = VW / 2 + 60, c1 = cx + 110, c2 = cx + 320;
  txt('CONTROLS', VW / 2, y0 - 64, 52, '#fff');
  txt('PLAYER 1', c1, y0, 16, '#ffcf3a', 'center', false);
  txt('PLAYER 2', c2, y0, 16, '#9ad0ff', 'center', false);
  HELP.forEach(([what, k1, k2], i) => {
    const y = y0 + (i + 1) * lh;
    if (i % 2 === 0) { ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(cx - 520, y - lh / 2, 960, lh); }
    txt(what, cx - 20, y, 17, '#e6e0ee', 'right', false);
    txt(k1, c1, y, 18, '#ffcf3a', 'center', false);
    txt(k2, c2, y, 16, '#9ad0ff', 'center', false);
  });
  const by = y0 + n * lh + 22;
  txt('Faster = harder: moving attacks hit way harder. Launched? press any button to recover mid-air.', VW / 2, by, 15, '#ffb070', 'center', false);
  txt('Gamepad: stick + X attack (hold to charge), Y up attack, B blast, A jump, LB block, RB dodge, triggers dash', VW / 2, by + 22, 13, '#999', 'center', false);
  button('BACK', VW / 2 - 100, by + 44, 200, 50, () => { helpOpen = false; });
}
function drawPause() {
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, VW, VH);
  const items = [
    ['RESUME', () => { paused = false; }],
    ['RESTART MATCH', () => { stopHums(); startMatch(game.vsCPU); }],
    ['CONTROLS', () => { helpOpen = true; }],
    ['NEW ARENA', () => { paused = false; newRound(); }],
    ['SETTINGS', openSettings],
    ['MAIN MENU', () => { paused = false; game.mode = 'title'; newRound(); }],
  ];
  const bw = 300, bh = 54, gap = 12, total = items.length * (bh + gap) - gap;
  const y0 = Math.max(VH * 0.2 + 70, VH / 2 - total / 2 + 30), x0 = VW / 2 - bw / 2;
  txt('PAUSED', VW / 2, y0 - 60, 72, '#fff');
  items.forEach(([label, fn], i) => button(label, x0, y0 + i * (bh + gap), bw, bh, fn));
  txt('(P / ESC to resume  -  R to restart)', VW / 2, y0 + total + 34, 16, '#bbb');
}

// ------------------------------------------------------------------- loop
function resize() {
  VW = canvas.width = window.innerWidth;
  VH = canvas.height = window.innerHeight;
  buildBackdrop();
}
window.addEventListener('resize', resize);

const RP_N = 96;                           // ~1.6s of footage, every frame
let rpRing = [], rpW = 0, rpH = 0, rpHead = 0, rpCount = 0, rpKo = -1, rpDisp = 0, replay = null;
function rpReset() { rpCount = 0; rpKo = -1; replay = null; }
function rpCapture() {
  if (game.mode !== 'play' || paused || settingsOpen || replay) return;
  if (!(game.roundState === 'fight' || (game.roundState === 'ko' && game.koT < 50))) return;
  const w = Math.min(864, VW), h = Math.round(w * VH / VW);
  if (w !== rpW || h !== rpH || !rpRing.length) { // (re)build the ring at this screen size
    rpW = w; rpH = h; rpRing = []; rpCount = 0; rpKo = -1;
    for (let i = 0; i < RP_N; i++) { const c = document.createElement('canvas'); c.width = w; c.height = h; rpRing.push(c); }
  }
  const c = rpRing[rpHead]; const g = c.getContext('2d'); g.drawImage(canvas, 0, 0, w, h);
  if (game.roundState === 'ko' && rpKo < 0) rpKo = rpHead; // the frame the knockout landed
  rpHead = (rpHead + 1) % RP_N; rpCount = Math.min(RP_N, rpCount + 1);
}
function rpStart() {
  if (rpCount < 20 || rpKo < 0) return false;
  // from about two seconds before the knockout through to the newest frame
  const idx = [], oldest = (rpHead - rpCount + RP_N) % RP_N;
  for (let k = 0; k < rpCount; k++) idx.push((oldest + k) % RP_N);
  const koPos = idx.indexOf(rpKo), from = Math.max(0, koPos - 70), to = Math.min(idx.length, koPos + 26);
  replay = { idx: idx.slice(from, to), ko: koPos - from, i: 0, hold: 0, t: 0 };
  stopHums(); Sfx.whoosh(0.8);
  return true;
}
function rpEnd() { replay = null; }
const canReplay = () => rpCount >= 20 && rpKo >= 0 && game.mode === 'play';
function drawReplay() {
  const R = replay;
  const slow = R.i >= R.ko - 20, holdN = slow ? 3 : 1; // slow motion through the finishing blow
  if (++R.hold >= holdN) { R.hold = 0; R.i++; }
  R.t++;
  if (R.i >= R.idx.length) { rpEnd(); return; }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(rpRing[R.idx[R.i]], 0, 0, VW, VH);
  if (holdN > 1 && R.i + 1 < R.idx.length && R.hold > 0) { ctx.globalAlpha = R.hold / holdN; ctx.drawImage(rpRing[R.idx[R.i + 1]], 0, 0, VW, VH); ctx.globalAlpha = 1; } // blend toward the next frame: smooth slow-mo
  // letterbox, tint and the REPLAY badge
  const bar = 56;
  if ((R.t >> 4) % 2 === 0) { ctx.fillStyle = '#e22'; ctx.beginPath(); ctx.arc(34, bar / 2, 8, 0, 6.2832); ctx.fill(); }
  txt('REPLAY', 52, bar / 2, 24, '#fff', 'left');
  if (slow) txt('K.O.', VW - 30, bar / 2, 24, '#ff3a3a', 'right');
  txt('any key to skip', VW / 2, VH - bar / 2, 14, '#aaa', 'center', false);
}
let lastT = 0, acc = 0;
const STEP = 1000 / 60;
function loop(now) {
  if (!lastT) lastT = now;
  const dt = Math.min(50, now - lastT); lastT = now;
  let scale = 1;
  if (slowmo > 0) { // eases back to full speed; the setting scales both depth and duration
    slowmo = (SET.slowmo * SLOWMO_BASE) > 0.01 ? slowmo - 1 / Math.max(0.5, (SET.slowmo * SLOWMO_BASE)) : 0;
    scale = lerp(1, 1 - 0.75 * Math.min(1, (SET.slowmo * SLOWMO_BASE)), Math.min(1, Math.max(0, slowmo) / 18));
  }
  musicHeat = Math.max(0, musicHeat * 0.997 - 0.0005);
  {
    const inHell = fighters.some(f => f.y > HELL_CEIL * CELL) || cam.y > HELL_CEIL * CELL;
    const play = game.mode === 'play', lowHp = play && fighters.some(f => f.hp < f.maxHp * 0.3);
    const level = !play || game.roundState !== 'fight' ? (game.mode === 'title' ? 0 : 1) : (musicHeat > 1 || lowHp || inHell) ? 2 : 1;
    Sfx.music({ level, hell: inHell, duck: paused || !!replay || game.roundState === 'ko' || game.roundState === 'over' || settingsOpen, mute: SET.music < 0.01 });
  }
  if (replay) { drawReplay(); requestAnimationFrame(loop); return; }
  if (game.mode === 'play' && game.roundState === 'ko' && game.koT >= 50 && !game.replayed) { game.replayed = true; if (rpStart()) { requestAnimationFrame(loop); return; } }
  acc += dt * scale * (SET.speed * SPEED_BASE);
  let n = 0;
  while (acc >= STEP && n < 4) { acc -= STEP; tick(); n++; }
  if (n >= 4) acc = 0;
  render();
  rpCapture();
  requestAnimationFrame(loop);
}

resize();
newRound();
requestAnimationFrame(loop);
