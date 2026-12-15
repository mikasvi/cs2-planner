import { MapDef } from './types';

/**
 * CS2:n navigointiverkko (.nav) reitityksen pohjana. Verkko kuvaa
 * kävelykelpoiset alueet nelikulmioina korkeustietoineen ja yhteydet vain
 * siellä, missä kulku on oikeasti mahdollista: laatikon päälle pääsee vain
 * hypättävästä kohdasta ja korkea pino ei ole yhteydessä lainkaan. Portaat
 * ovat tavallisia pienin korkeusaskelin kytkettyjä alueita.
 *
 * Verkko tuodaan JSONina (tools/nav2json.py), jossa koordinaatit ovat pelin
 * maailmayksiköitä; ne muunnetaan tutkakuvan pikseleiksi kartan
 * overview-datalla kuten demoissa.
 */

/** nav2json.py:n tuottama tiedostomuoto (maailmankoordinaatit). */
export interface NavFileJson {
  map: string;
  areas: {
    id: number;
    /** 4 kulmapistettä [x, y, z] pelin maailmayksiköissä. */
    points: [number, number, number][];
    /** Yhteydet muihin alueisiin (suunnatut; pudotukset voivat olla yksisuuntaisia). */
    connections: number[];
  }[];
}

/** Alueiden keskipisteisiin perustuva suunnattu reititysverkko (pikselikoordinaatit). */
export interface NavGraph {
  n: number;
  /** idx -> nav-alueen id */
  ids: Int32Array;
  cx: Float64Array;
  cy: Float64Array;
  /** alueen keskikorkeus peliyksikköinä */
  z: Float64Array;
  /** alueen kulmat pikseleinä (osumatestiin) */
  corners: { x: number; y: number }[][];
  /** kulmien korkeudet peliyksikköinä (samassa järjestyksessä kuin `corners`) */
  cornerZ: number[][];
  edges: { to: number; cost: number }[][];
  /**
   * Nav-alueiden unioni rasteroituna: 1 = alueiden ulkopuolella (este).
   * Samaa muotoa kuin seinämaski, joten polut voi yksinkertaistaa
   * string-pullilla tätä vasten – oikaisu sallitaan vain nav-kelvollisen
   * alueen läpi.
   */
  walkMask: Uint8Array;
  width: number;
  height: number;
}

/** Askelta korkeampi nousu tulkitaan hypyksi. */
const JUMP_UP_Z_UNITS = 20;
/** Hypyn aikasakko matkana (~0.6 s tavallisella juoksunopeudella). */
const JUMP_PENALTY_UNITS = 130;

/** Jäsentää nav-JSONin ja rakentaa reititysverkon kartan pikselitilaan. */
export function buildNavGraph(json: unknown, map: MapDef): NavGraph {
  const file = json as NavFileJson;
  if (!file || !Array.isArray(file.areas) || file.areas.length === 0) {
    throw new Error('Virheellinen nav-tiedosto');
  }
  const upp = map.unitsPerPixel;
  const toPx = (wx: number, wy: number) => ({
    x: (wx - map.posX) / upp,
    y: (map.posY - wy) / upp,
  });

  const n = file.areas.length;
  const ids = new Int32Array(n);
  const cx = new Float64Array(n);
  const cy = new Float64Array(n);
  const z = new Float64Array(n);
  const corners: { x: number; y: number }[][] = new Array(n);
  const cornerZ: number[][] = new Array(n);
  const idToIdx = new Map<number, number>();

  file.areas.forEach((a, i) => {
    ids[i] = a.id;
    idToIdx.set(a.id, i);
    let sx = 0;
    let sy = 0;
    let sz = 0;
    corners[i] = a.points.map(p => {
      const px = toPx(p[0], p[1]);
      sx += px.x;
      sy += px.y;
      sz += p[2];
      return px;
    });
    cornerZ[i] = a.points.map(p => p[2]);
    const k = a.points.length || 1;
    cx[i] = sx / k;
    cy[i] = sy / k;
    z[i] = sz / k;
  });

  const edges: { to: number; cost: number }[][] = new Array(n);
  file.areas.forEach((a, i) => {
    edges[i] = [];
    for (const cid of a.connections) {
      const j = idToIdx.get(cid);
      if (j === undefined || j === i) continue;
      const dist = Math.hypot(cx[j] - cx[i], cy[j] - cy[i]);
      const jump = z[j] - z[i] > JUMP_UP_Z_UNITS ? JUMP_PENALTY_UNITS / upp : 0;
      edges[i].push({ to: j, cost: dist + jump });
    }
  });

  // rasteroi alueiden unioni maskiksi polkujen yksinkertaistusta varten
  const walkMask = new Uint8Array(map.width * map.height).fill(1);
  for (let i = 0; i < n; i++) {
    const pts = corners[i];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const x0 = Math.max(0, Math.floor(minX) - 1);
    const y0 = Math.max(0, Math.floor(minY) - 1);
    const x1 = Math.min(map.width - 1, Math.ceil(maxX) + 1);
    const y1 = Math.min(map.height - 1, Math.ceil(maxY) + 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (walkMask[y * map.width + x] === 1 && pointInPolygon(pts, x, y)) {
          walkMask[y * map.width + x] = 0;
        }
      }
    }
  }

  return { n, ids, cx, cy, z, corners, cornerZ, edges, walkMask, width: map.width, height: map.height };
}

/** Piste 2D-monikulmion sisällä (ray casting). */
export function pointInPolygon(pts: { x: number; y: number }[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Alue, jossa piste (x, y) sijaitsee; päällekkäisistä (esim. silta ja alikulku)
 * valitaan matalin. Jos piste ei osu mihinkään, lähin keskipiste 60 px säteellä.
 */
export function areaAt(g: NavGraph, x: number, y: number): number | null {
  let hit = -1;
  for (let i = 0; i < g.n; i++) {
    if (pointInPolygon(g.corners[i], x, y)) {
      if (hit < 0 || g.z[i] < g.z[hit]) hit = i;
    }
  }
  if (hit >= 0) return hit;
  let best = -1;
  let bestD = 60;
  for (let i = 0; i < g.n; i++) {
    const d = Math.hypot(g.cx[i] - x, g.cy[i] - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best >= 0 ? best : null;
}

/** Binäärikeko Dijkstraa varten. */
class Heap {
  private ids: number[] = [];
  private ks: number[] = [];
  size = 0;
  push(id: number, k: number) {
    this.ids[this.size] = id;
    this.ks[this.size] = k;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.ks[p] <= this.ks[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number {
    const top = this.ids[0];
    this.size--;
    if (this.size > 0) {
      this.ids[0] = this.ids[this.size];
      this.ks[0] = this.ks[this.size];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let s = i;
        if (l < this.size && this.ks[l] < this.ks[s]) s = l;
        if (r < this.size && this.ks[r] < this.ks[s]) s = r;
        if (s === i) break;
        this.swap(i, s);
        i = s;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    const ti = this.ids[a]; this.ids[a] = this.ids[b]; this.ids[b] = ti;
    const tk = this.ks[a]; this.ks[a] = this.ks[b]; this.ks[b] = tk;
  }
}

export interface NavField {
  dist: Float64Array;
  parent: Int32Array;
}

/** Dijkstra-etäisyyskenttä alueverkossa (kustannus px + hyppysakot). */
export function navDistanceField(g: NavGraph, startIdx: number): NavField {
  const dist = new Float64Array(g.n).fill(Infinity);
  const parent = new Int32Array(g.n).fill(-1);
  const closed = new Uint8Array(g.n);
  dist[startIdx] = 0;
  const open = new Heap();
  open.push(startIdx, 0);
  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    for (const e of g.edges[cur]) {
      if (closed[e.to]) continue;
      const nd = dist[cur] + e.cost;
      if (nd < dist[e.to]) {
        dist[e.to] = nd;
        parent[e.to] = cur;
        open.push(e.to, nd);
      }
    }
  }
  return { dist, parent };
}

/**
 * Raakapolku kentän alueeseen keskipisteinä (lähtöalueesta alkaen).
 * Kutsuja yksinkertaistaa tuloksen string-pullilla `walkMask`ia vasten.
 */
export function navPathPoints(
  g: NavGraph, field: NavField, toIdx: number,
): { x: number; y: number }[] {
  const raw: { x: number; y: number }[] = [];
  let cur = toIdx;
  while (cur !== -1) {
    raw.push({ x: g.cx[cur], y: g.cy[cur] });
    cur = field.parent[cur];
  }
  raw.reverse();
  return raw;
}
