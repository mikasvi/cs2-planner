import { hasLineOfSight } from './vision';

/**
 * Reittien automaattilaskenta A*-haulla seinämaskin päällä. Haku tehdään
 * karkealla ruudukolla (nopeus), minkä jälkeen polku yksinkertaistetaan
 * näkölinjoja hyödyntäen muutamaksi reittipisteeksi. Seiniä levennetään
 * pelaajan levyisellä marginaalilla, jotta reitit eivät hipaise kulmia.
 */

export interface NavGrid {
  step: number;
  cols: number;
  rows: number;
  blocked: Uint8Array;
}

/**
 * Rakentaa navigointiruudukon maskista. `clearancePx` = kuinka kaukana
 * seinistä reitin on pysyttävä. Ruutu on estetty, jos sen keskipiste tai
 * mikään kiekon näyte kyseisellä säteellä osuu seinään.
 */
export function buildNavGrid(
  mask: Uint8Array, width: number, height: number,
  step: number, clearancePx: number,
): NavGrid {
  const cols = Math.ceil(width / step);
  const rows = Math.ceil(height / step);
  const blocked = new Uint8Array(cols * rows);

  // kiekon näytepisteet (harva, joka 2. px riittää)
  const offsets: [number, number][] = [];
  const r = Math.max(0, Math.round(clearancePx));
  for (let oy = -r; oy <= r; oy += 2) {
    for (let ox = -r; ox <= r; ox += 2) {
      if (ox * ox + oy * oy <= r * r) offsets.push([ox, oy]);
    }
  }

  for (let cr = 0; cr < rows; cr++) {
    for (let cc = 0; cc < cols; cc++) {
      const cx = Math.min(width - 1, cc * step + (step >> 1));
      const cy = Math.min(height - 1, cr * step + (step >> 1));
      let block = false;
      for (const [ox, oy] of offsets) {
        const x = cx + ox;
        const y = cy + oy;
        if (x < 0 || y < 0 || x >= width || y >= height || mask[y * width + x] === 1) {
          block = true;
          break;
        }
      }
      if (block) blocked[cr * cols + cc] = 1;
    }
  }
  return { step, cols, rows, blocked };
}

/** Lähin kävelykelpoinen ruutu spiraalihaulla (jos annettu ruutu on estetty). */
function nearestOpen(nav: NavGrid, c: number, r: number, maxRadius = 40): [number, number] | null {
  const { cols, rows, blocked } = nav;
  if (c >= 0 && r >= 0 && c < cols && r < rows && blocked[r * cols + c] === 0) return [c, r];
  for (let rad = 1; rad <= maxRadius; rad++) {
    for (let dc = -rad; dc <= rad; dc++) {
      for (let dr = -rad; dr <= rad; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== rad) continue;
        const nc = c + dc;
        const nr = r + dr;
        if (nc >= 0 && nr >= 0 && nc < cols && nr < rows && blocked[nr * cols + nc] === 0) {
          return [nc, nr];
        }
      }
    }
  }
  return null;
}

/** Binäärikeko A*:aa varten (avoin joukko). */
class MinHeap {
  private ids: number[] = [];
  private fs: number[] = [];
  size = 0;
  push(id: number, f: number) {
    this.ids[this.size] = id;
    this.fs[this.size] = f;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.fs[p] <= this.fs[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number {
    const top = this.ids[0];
    this.size--;
    if (this.size > 0) {
      this.ids[0] = this.ids[this.size];
      this.fs[0] = this.fs[this.size];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const rr = l + 1;
        let s = i;
        if (l < this.size && this.fs[l] < this.fs[s]) s = l;
        if (rr < this.size && this.fs[rr] < this.fs[s]) s = rr;
        if (s === i) break;
        this.swap(i, s);
        i = s;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    const ti = this.ids[a]; this.ids[a] = this.ids[b]; this.ids[b] = ti;
    const tf = this.fs[a]; this.fs[a] = this.fs[b]; this.fs[b] = tf;
  }
}

const SQRT2 = Math.SQRT2;

/** A* karkealla ruudukolla; palauttaa ruutujen (col,row) polun tai null. */
function astar(nav: NavGrid, sc: number, sr: number, dc: number, dr: number): number[] | null {
  const { cols, rows, blocked } = nav;
  const n = cols * rows;
  const g = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const start = sr * cols + sc;
  const goal = dr * cols + dc;
  const heur = (i: number) => {
    const ci = i % cols;
    const ri = (i / cols) | 0;
    const ax = Math.abs(ci - dc);
    const ay = Math.abs(ri - dr);
    return (ax + ay) + (SQRT2 - 2) * Math.min(ax, ay);
  };
  g[start] = 0;
  const open = new MinHeap();
  open.push(start, heur(start));

  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cc = cur % cols;
    const cr = (cur / cols) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nc = cc + dx;
        const nr = cr + dy;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const ni = nr * cols + nc;
        if (blocked[ni]) continue;
        // estä kulmien läpi leikkaaminen viistossa
        if (dx !== 0 && dy !== 0) {
          if (blocked[cr * cols + nc] && blocked[nr * cols + cc]) continue;
        }
        const step = dx !== 0 && dy !== 0 ? SQRT2 : 1;
        const ng = g[cur] + step;
        if (ng < g[ni]) {
          g[ni] = ng;
          came[ni] = cur;
          open.push(ni, ng + heur(ni));
        }
      }
    }
  }

  if (came[goal] === -1 && goal !== start) return null;
  const path: number[] = [];
  let cur = goal;
  while (cur !== -1) {
    path.push(cur);
    if (cur === start) break;
    cur = came[cur];
  }
  path.reverse();
  return path;
}

/** Lähin avoin pikseli maskissa (määränpään napautus voi osua seinään). */
function snapPixel(mask: Uint8Array, w: number, h: number, x: number, y: number): [number, number] {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix >= 0 && iy >= 0 && ix < w && iy < h && mask[iy * w + ix] === 0) return [ix, iy];
  for (let rad = 1; rad <= 60; rad++) {
    for (let dc = -rad; dc <= rad; dc++) {
      for (let dr = -rad; dr <= rad; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== rad) continue;
        const nx = ix + dc;
        const ny = iy + dr;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && mask[ny * w + nx] === 0) return [nx, ny];
      }
    }
  }
  return [ix, iy];
}

/** String-pulling: poista pisteet, joiden yli on suora näkölinja. Päät säilyvät. */
export function stringPull(
  mask: Uint8Array, width: number, height: number,
  pts: { x: number; y: number }[],
): { x: number; y: number }[] {
  if (pts.length <= 2) return pts.slice();
  const simplified: { x: number; y: number }[] = [pts[0]];
  let anchor = 0;
  for (let i = 2; i < pts.length; i++) {
    if (!hasLineOfSight(mask, width, height, pts[anchor].x, pts[anchor].y, pts[i].x, pts[i].y, [])) {
      simplified.push(pts[i - 1]);
      anchor = i - 1;
    }
  }
  simplified.push(pts[pts.length - 1]);
  return simplified;
}

/**
 * Laskee reitin (sx,sy)→(dx,dy) ja palauttaa yksinkertaistetut pikselipisteet
 * ilman alkupistettä (eli lisättävät reittipisteet). null jos reittiä ei löydy.
 */
export function findRoute(
  nav: NavGrid, mask: Uint8Array, width: number, height: number,
  sx: number, sy: number, dx: number, dy: number,
): { x: number; y: number }[] | null {
  const [dpx, dpy] = snapPixel(mask, width, height, dx, dy);

  const startCell = nearestOpen(nav, Math.floor(sx / nav.step), Math.floor(sy / nav.step));
  const goalCell = nearestOpen(nav, Math.floor(dpx / nav.step), Math.floor(dpy / nav.step));
  if (!startCell || !goalCell) return null;

  const cells = astar(nav, startCell[0], startCell[1], goalCell[0], goalCell[1]);
  if (!cells) return null;

  // ruudut pikselipisteiksi; alkuun tarkka lähtö, loppuun tarkka määränpää
  const pts: { x: number; y: number }[] = [{ x: sx, y: sy }];
  for (const id of cells) {
    pts.push(cellCenter(nav, id));
  }
  pts.push({ x: dpx, y: dpy });

  return stringPull(mask, width, height, pts).slice(1);
}

/** Solun keskipiste pikseleinä. */
export function cellCenter(nav: NavGrid, idx: number): { x: number; y: number } {
  const c = idx % nav.cols;
  const r = (idx / nav.cols) | 0;
  return { x: c * nav.step + (nav.step >> 1), y: r * nav.step + (nav.step >> 1) };
}

/**
 * Dijkstra-etäisyyskenttä: todellinen juoksumatka (ruutuina) lähtöpisteestä
 * jokaiseen kävelykelpoiseen soluun, sekä vanhemmat polun rekonstruointiin.
 */
export interface DistanceField {
  dist: Float64Array;
  parent: Int32Array;
}

export function buildDistanceField(nav: NavGrid, sx: number, sy: number): DistanceField | null {
  const start = nearestOpen(nav, Math.floor(sx / nav.step), Math.floor(sy / nav.step));
  if (!start) return null;
  const { cols, rows, blocked } = nav;
  const n = cols * rows;
  const dist = new Float64Array(n).fill(Infinity);
  const parent = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const s = start[1] * cols + start[0];
  dist[s] = 0;
  const open = new MinHeap();
  open.push(s, 0);

  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cc = cur % cols;
    const cr = (cur / cols) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nc = cc + dx;
        const nr = cr + dy;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const ni = nr * cols + nc;
        if (blocked[ni] || closed[ni]) continue;
        if (dx !== 0 && dy !== 0 && blocked[cr * cols + nc] && blocked[nr * cols + cc]) continue;
        const nd = dist[cur] + (dx !== 0 && dy !== 0 ? SQRT2 : 1);
        if (nd < dist[ni]) {
          dist[ni] = nd;
          parent[ni] = cur;
          open.push(ni, nd);
        }
      }
    }
  }
  return { dist, parent };
}

/** Polku etäisyyskentän soluun pikselipisteinä (lähtösolusta alkaen). */
export function pathToCell(
  nav: NavGrid, field: DistanceField, cellIdx: number,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  let cur = cellIdx;
  while (cur !== -1) {
    out.push(cellCenter(nav, cur));
    cur = field.parent[cur];
  }
  out.reverse();
  return out;
}
