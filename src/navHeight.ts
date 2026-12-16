import { NavGraph, pointInPolygon } from './nav';
import { Player } from './types';
import { routeProgressAt } from './sim';

/**
 * Korkeudet nav-verkosta. Jokaisella nav-alueella on neljä kulmaa
 * korkeuksineen; pisteen korkeus interpoloidaan alueen kolmioista.
 * Päällekkäisistä alueista (silta ja alikulku, kerrokset) valitaan se,
 * jonka korkeus on lähinnä odotettua – reitillä kulkiessa edellisen
 * pisteen korkeutta – jolloin pelaaja ei hyppää kerroksesta toiseen.
 */
export interface NavHeightIndex {
  g: NavGraph;
  cell: number;
  cols: number;
  rows: number;
  /** ruutu → alueet, joiden rajaava suorakulmio osuu ruutuun */
  grid: number[][];
  /** matalin kulma koko verkossa (3D-näkymän nollataso) */
  minZ: number;
  maxZ: number;
}

export function buildNavHeightIndex(g: NavGraph, cell = 16): NavHeightIndex {
  const cols = Math.ceil(g.width / cell);
  const rows = Math.ceil(g.height / cell);
  const grid: number[][] = Array.from({ length: cols * rows }, () => []);
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < g.n; i++) {
    const pts = g.corners[i];
    const xs = pts.map(p => p.x);
    const ys = pts.map(p => p.y);
    const c0 = Math.max(0, Math.floor(Math.min(...xs) / cell));
    const c1 = Math.min(cols - 1, Math.floor(Math.max(...xs) / cell));
    const r0 = Math.max(0, Math.floor(Math.min(...ys) / cell));
    const r1 = Math.min(rows - 1, Math.floor(Math.max(...ys) / cell));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) grid[r * cols + c].push(i);
    for (const z of g.cornerZ[i]) {
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  return { g, cell, cols, rows, grid, minZ, maxZ };
}

/** Korkeus alueen `i` sisällä pisteessä (x, y): barysentrinen interpolointi kolmioista (0,1,2) ja (0,2,3). */
export function areaHeightAt(g: NavGraph, i: number, x: number, y: number): number {
  const p = g.corners[i];
  const z = g.cornerZ[i];
  if (p.length < 3) return g.z[i];
  const tris = p.length >= 4 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 2]];
  let best: number | null = null;
  let bestErr = Infinity;
  for (const [a, b, c] of tris) {
    const d = (p[b].y - p[c].y) * (p[a].x - p[c].x) + (p[c].x - p[b].x) * (p[a].y - p[c].y);
    if (Math.abs(d) < 1e-9) continue;
    const wa = ((p[b].y - p[c].y) * (x - p[c].x) + (p[c].x - p[b].x) * (y - p[c].y)) / d;
    const wb = ((p[c].y - p[a].y) * (x - p[c].x) + (p[a].x - p[c].x) * (y - p[c].y)) / d;
    const wc = 1 - wa - wb;
    // kolmio, jonka sisällä piste on (tai lähimpänä, reunatapauksissa)
    const err = Math.max(0, -wa) + Math.max(0, -wb) + Math.max(0, -wc);
    if (err < bestErr) {
      bestErr = err;
      best = wa * z[a] + wb * z[b] + wc * z[c];
    }
  }
  return best ?? g.z[i];
}

/** Alueet, joiden sisällä piste (x, y) on. */
export function areasAt(idx: NavHeightIndex, x: number, y: number): number[] {
  const c = Math.floor(x / idx.cell);
  const r = Math.floor(y / idx.cell);
  if (c < 0 || r < 0 || c >= idx.cols || r >= idx.rows) return [];
  return idx.grid[r * idx.cols + c].filter(i => pointInPolygon(idx.g.corners[i], x, y));
}

/**
 * Lattian korkeus (peliyksikköä) pisteessä (x, y). `expectedZ` valitsee
 * päällekkäisistä alueista lähimmän; ilman sitä valitaan matalin. Jos piste
 * ei osu mihinkään alueeseen (esim. hieman reunan yli), käytetään lähintä
 * aluetta `searchPx` säteellä. null = ei nav-aluetta lähistöllä.
 */
export function navHeightAt(
  idx: NavHeightIndex, x: number, y: number, expectedZ?: number, searchPx = 24,
): number | null {
  const pick = (cands: number[]) => {
    let best: number | null = null;
    let bestScore = Infinity;
    for (const i of cands) {
      const h = areaHeightAt(idx.g, i, x, y);
      const score = expectedZ === undefined ? h : Math.abs(h - expectedZ);
      if (score < bestScore) {
        bestScore = score;
        best = h;
      }
    }
    return best;
  };
  const inside = areasAt(idx, x, y);
  if (inside.length > 0) return pick(inside);

  // lähin alue: keskipisteet ruutujen alueelta
  const reach = Math.ceil(searchPx / idx.cell);
  const c0 = Math.floor(x / idx.cell);
  const r0 = Math.floor(y / idx.cell);
  const near = new Set<number>();
  for (let r = r0 - reach; r <= r0 + reach; r++) {
    for (let c = c0 - reach; c <= c0 + reach; c++) {
      if (c < 0 || r < 0 || c >= idx.cols || r >= idx.rows) continue;
      for (const i of idx.grid[r * idx.cols + c]) near.add(i);
    }
  }
  let bestI = -1;
  let bestD = searchPx;
  for (const i of near) {
    // etäisyys alueen lähimpään kulmaan tai keskipisteeseen
    const pts = idx.g.corners[i];
    const d = Math.min(Math.hypot(idx.g.cx[i] - x, idx.g.cy[i] - y), ...pts.map(p => Math.hypot(p.x - x, p.y - y)));
    const better =
      d < bestD - 1e-9 ||
      (Math.abs(d - bestD) < 1e-9 && expectedZ !== undefined && bestI >= 0 &&
        Math.abs(idx.g.z[i] - expectedZ) < Math.abs(idx.g.z[bestI] - expectedZ));
    if (better) {
      bestD = d;
      bestI = i;
    }
  }
  return bestI >= 0 ? idx.g.z[bestI] : null;
}

/** Korkein lattia säteellä `r` pisteestä (seinien korkeuden mitoitukseen). */
export function navMaxZNear(idx: NavHeightIndex, x: number, y: number, r: number): number | null {
  const reach = Math.ceil(r / idx.cell);
  const c0 = Math.floor(x / idx.cell);
  const r0 = Math.floor(y / idx.cell);
  let best: number | null = null;
  for (let rr = r0 - reach; rr <= r0 + reach; rr++) {
    for (let c = c0 - reach; c <= c0 + reach; c++) {
      if (c < 0 || rr < 0 || c >= idx.cols || rr >= idx.rows) continue;
      for (const i of idx.grid[rr * idx.cols + c]) {
        const pts = idx.g.corners[i];
        const d = Math.min(...pts.map(p => Math.hypot(p.x - x, p.y - y)), Math.hypot(idx.g.cx[i] - x, idx.g.cy[i] - y));
        if (d > r) continue;
        const top = Math.max(...idx.g.cornerZ[i]);
        if (best === null || top > best) best = top;
      }
    }
  }
  return best;
}

/**
 * Reittipisteiden korkeudet: lähtöpiste matalimmalta lattialta, jokainen
 * seuraava lähimpänä edellistä (silta pysyy siltana, alikulku alikulkuna).
 */
export function routeHeights(idx: NavHeightIndex, wps: Player['waypoints']): number[] {
  const out: number[] = [];
  let prev: number | undefined;
  for (const wp of wps) {
    const z = navHeightAt(idx, wp.x, wp.y, prev) ?? prev ?? idx.minZ;
    out.push(z);
    prev = z;
  }
  return out;
}

/**
 * Pelaajan korkeus ajanhetkellä `time`. Välillä odotettu korkeus on
 * päätepisteiden korkeuksien välissä, jolloin portaat nousevat portaittain
 * nav-alueiden mukaan eivätkä päällekkäiset kerrokset sekoitu.
 */
export function playerHeightAt(
  idx: NavHeightIndex, p: Player, time: number, unitsPerPixel: number, heights: number[],
): number {
  const prog = routeProgressAt(p, time, unitsPerPixel);
  if (!prog) return idx.minZ;
  const { i, f } = prog;
  if (f === 0 || i >= p.waypoints.length - 1) return heights[i];
  const a = p.waypoints[i];
  const b = p.waypoints[i + 1];
  const x = a.x + (b.x - a.x) * f;
  const y = a.y + (b.y - a.y) * f;
  const expected = heights[i] + (heights[i + 1] - heights[i]) * f;
  return navHeightAt(idx, x, y, expected) ?? expected;
}
