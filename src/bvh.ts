/**
 * Kolmioverkon BVH-puu (bounding volume hierarchy) näkölinjojen
 * säteenseurantaan. Kolmiot ovat float32-taulukossa, 9 lukua kolmiota
 * kohden (pelin maailmayksiköt). Puu jakaa kolmiot keskipisteiden mukaan
 * pisimmän akselin suuntaisesti, kunnes lehdessä on enintään LEAF_SIZE
 * kolmiota. Kysely kertoo vain, osuuko jana mihinkään (any-hit), mikä riittää
 * näkölinjoille ja on nopein tapa.
 */

const LEAF_SIZE = 6;
const EPS = 1e-7;

export interface TriangleBvh {
  tris: Float32Array;
  /** Solmujen rajat: minX, minY, minZ, maxX, maxY, maxZ. */
  bounds: Float32Array;
  /** Sisäsolmun lapset; lehdellä -1. */
  left: Int32Array;
  right: Int32Array;
  /** Lehden kolmiot: alku ja lukumäärä `order`-taulukossa. */
  start: Int32Array;
  count: Int32Array;
  /** Kolmioiden järjestys lehdittäin. */
  order: Uint32Array;
  nodeCount: number;
  triCount: number;
}

export function buildBvh(tris: Float32Array): TriangleBvh {
  const n = Math.floor(tris.length / 9);
  const order = new Uint32Array(n);
  const cx = new Float32Array(n);
  const cy = new Float32Array(n);
  const cz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    order[i] = i;
    const o = i * 9;
    cx[i] = (tris[o] + tris[o + 3] + tris[o + 6]) / 3;
    cy[i] = (tris[o + 1] + tris[o + 4] + tris[o + 7]) / 3;
    cz[i] = (tris[o + 2] + tris[o + 5] + tris[o + 8]) / 3;
  }
  const maxNodes = Math.max(1, 2 * Math.ceil(n / LEAF_SIZE) * 2);
  const bounds = new Float32Array(maxNodes * 6);
  const left = new Int32Array(maxNodes).fill(-1);
  const right = new Int32Array(maxNodes).fill(-1);
  const start = new Int32Array(maxNodes);
  const count = new Int32Array(maxNodes);
  let nodeCount = 0;
  const cent = [cx, cy, cz];

  // iteratiivinen rakennus (syvä rekursio voisi kaataa pinon isoilla kartoilla)
  const stack: [number, number, number][] = [];
  const root = nodeCount++;
  stack.push([root, 0, n]);
  while (stack.length > 0) {
    const [node, s, e] = stack.pop()!;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let cminX = Infinity, cminY = Infinity, cminZ = Infinity;
    let cmaxX = -Infinity, cmaxY = -Infinity, cmaxZ = -Infinity;
    for (let k = s; k < e; k++) {
      const i = order[k];
      const o = i * 9;
      for (let v = 0; v < 9; v += 3) {
        const x = tris[o + v], y = tris[o + v + 1], z = tris[o + v + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      if (cx[i] < cminX) cminX = cx[i]; if (cx[i] > cmaxX) cmaxX = cx[i];
      if (cy[i] < cminY) cminY = cy[i]; if (cy[i] > cmaxY) cmaxY = cy[i];
      if (cz[i] < cminZ) cminZ = cz[i]; if (cz[i] > cmaxZ) cmaxZ = cz[i];
    }
    const b = node * 6;
    bounds[b] = minX; bounds[b + 1] = minY; bounds[b + 2] = minZ;
    bounds[b + 3] = maxX; bounds[b + 4] = maxY; bounds[b + 5] = maxZ;

    const ex = cmaxX - cminX, ey = cmaxY - cminY, ez = cmaxZ - cminZ;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const extent = Math.max(ex, ey, ez);
    if (e - s <= LEAF_SIZE || extent <= 0) {
      start[node] = s;
      count[node] = e - s;
      continue;
    }
    // jako akselin keskikohdasta; jos kaikki samalle puolelle, jaetaan puoliksi
    const c = cent[axis];
    const mid = (axis === 0 ? cminX : axis === 1 ? cminY : cminZ) + extent / 2;
    let i = s;
    let j = e - 1;
    while (i <= j) {
      if (c[order[i]] < mid) i++;
      else {
        const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
        j--;
      }
    }
    let split = i;
    if (split === s || split === e) split = (s + e) >> 1;
    const l = nodeCount++;
    const r = nodeCount++;
    left[node] = l;
    right[node] = r;
    stack.push([l, s, split], [r, split, e]);
  }
  return { tris, bounds, left, right, start, count, order, nodeCount, triCount: n };
}

/** Leikkaako jana (ox,oy,oz)+t·d, t∈[0,1] laatikon? */
function segmentHitsBox(
  bounds: Float32Array, b: number,
  ox: number, oy: number, oz: number, ix: number, iy: number, iz: number,
  tMax = 1,
): boolean {
  let t0 = 0;
  let t1 = tMax;
  let a = (bounds[b] - ox) * ix, c = (bounds[b + 3] - ox) * ix;
  t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  a = (bounds[b + 1] - oy) * iy; c = (bounds[b + 4] - oy) * iy;
  t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  a = (bounds[b + 2] - oz) * iz; c = (bounds[b + 5] - oz) * iz;
  t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  return t0 <= t1;
}

/**
 * Osuuko jana A→B johonkin kolmioon (päätepisteitä lukuun ottamatta)?
 * Koordinaatit pelin maailmayksiköissä.
 */
export function segmentBlocked(
  bvh: TriangleBvh,
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
): boolean {
  if (bvh.triCount === 0) return false;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  // nolla-akselin käänteisarvo korvataan suurella luvulla (ei NaN:eja slab-testissä)
  const inv = (d: number) => 1 / (Math.abs(d) < 1e-12 ? (d < 0 ? -1e-12 : 1e-12) : d);
  const ix = inv(dx), iy = inv(dy), iz = inv(dz);
  const { tris, bounds, left, right, start, count, order } = bvh;
  const stack: number[] = [0];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (!segmentHitsBox(bounds, node * 6, ax, ay, az, ix, iy, iz)) continue;
    if (left[node] < 0) {
      const s = start[node];
      const e = s + count[node];
      for (let k = s; k < e; k++) {
        if (segmentHitsTriangle(tris, order[k] * 9, ax, ay, az, dx, dy, dz)) return true;
      }
    } else {
      stack.push(left[node], right[node]);
    }
  }
  return false;
}

/** Onko kolmio lähes vaakasuora (lattia, katto, loiva ramppi)? */
function isFlat(t: Float32Array, o: number): boolean {
  const e1x = t[o + 3] - t[o], e1y = t[o + 4] - t[o + 1], e1z = t[o + 5] - t[o + 2];
  const e2x = t[o + 6] - t[o], e2y = t[o + 7] - t[o + 1], e2z = t[o + 8] - t[o + 2];
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  return nz * nz > FLAT_NZ2 * (nx * nx + ny * ny + nz * nz);
}
/** Normaalin z-komponentin neliöosuus, josta pinta on "vaakasuora" (n. 45°). */
const FLAT_NZ2 = 0.5;

/**
 * Ensimmäinen osuma janalla A→B: osuman kohta välillä (0, 1) janan
 * pituudesta, tai 1, jos jana on esteetön. `wallsOnly` ohittaa vaakasuorat
 * pinnat (lattiat, katot, rampit), jolloin vain seinät ja laatikoiden
 * kyljet pysäyttävät.
 */
export function segmentFirstHit(
  bvh: TriangleBvh,
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  wallsOnly = false,
): number {
  if (bvh.triCount === 0) return 1;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const inv = (d: number) => 1 / (Math.abs(d) < 1e-12 ? (d < 0 ? -1e-12 : 1e-12) : d);
  const ix = inv(dx), iy = inv(dy), iz = inv(dz);
  const { tris, bounds, left, right, start, count, order } = bvh;
  let best = 1;
  const stack: number[] = [0];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (!segmentHitsBox(bounds, node * 6, ax, ay, az, ix, iy, iz, best)) continue;
    if (left[node] < 0) {
      const s = start[node];
      const e = s + count[node];
      for (let k = s; k < e; k++) {
        const t = segmentTriangleT(tris, order[k] * 9, ax, ay, az, dx, dy, dz);
        if (t > 0 && t < best && !(wallsOnly && isFlat(tris, order[k] * 9))) best = t;
      }
    } else {
      stack.push(left[node], right[node]);
    }
  }
  return best;
}

/** Möller–Trumbore: osuuko jana (o + t·d, 0 < t < 1) kolmioon? Molemmat puolet lasketaan. */
function segmentHitsTriangle(
  t: Float32Array, o: number,
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
): boolean {
  return segmentTriangleT(t, o, ox, oy, oz, dx, dy, dz) > 0;
}

/** Janan ja kolmion leikkauskohta t ∈ (0, 1), tai -1, jos ei osu. */
function segmentTriangleT(
  t: Float32Array, o: number,
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
): number {
  const e1x = t[o + 3] - t[o], e1y = t[o + 4] - t[o + 1], e1z = t[o + 5] - t[o + 2];
  const e2x = t[o + 6] - t[o], e2y = t[o + 7] - t[o + 1], e2z = t[o + 8] - t[o + 2];
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < EPS) return -1;
  const inv = 1 / det;
  const sx = ox - t[o], sy = oy - t[o + 1], sz = oz - t[o + 2];
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return tt > 1e-4 && tt < 1 - 1e-4 ? tt : -1;
}
