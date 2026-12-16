import { TriangleBvh, segmentBlocked, segmentFirstHit } from './bvh';
import { NavHeightIndex, navHeightAt, playerHeightAt, routeHeights } from './navHeight';
import { EYE_HEIGHT_UNITS } from './scene3d';
import { MapDef, Player } from './types';

/**
 * 3D-näkölinjat kartan oikeaa törmäysgeometriaa vasten. Pelaajien
 * korkeudet tulevat nav-verkosta, ja näkölinja lasketaan silmästä silmään
 * säteenseurannalla kolmioverkon läpi. Näin korkeuserot, laatikot, ikkunat
 * ja kaiteet vaikuttavat siihen, kuka näkee kenet.
 *
 * Tasokoordinaatit ovat tutkakuvan pikseleitä kuten muualla, korkeudet
 * pelin maailmayksiköitä.
 */
export interface Sight3D {
  /** Onko jana (x0,y0,z0) → (x1,y1,z1) esteetön? (px, px, u) */
  clear(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean;
  /**
   * Ensimmäisen esteen kohta janalla (0–1 janan pituudesta; 1 = esteetön).
   * `wallsOnly`: vain pystypinnat (ks. segmentFirstHit).
   */
  firstHit(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, wallsOnly?: boolean): number;
  /** Pelaajan silmien korkeus hetkellä `t` (u). */
  eyeZ(p: Player, t: number): number;
  /** Lattian korkeus pisteessä; `nearZ` valitsee päällekkäisistä kerroksista lähimmän. */
  floorZ(x: number, y: number, nearZ?: number): number;
  /** Pelaajan lattiakorkeus reittipisteessä `i` (utilityjen heittokorkeus). */
  waypointZ(p: Player, i: number): number;
  triCount: number;
}

export function createSight3D(bvh: TriangleBvh, hIdx: NavHeightIndex, map: MapDef): Sight3D {
  const upp = map.unitsPerPixel;
  const wx = (x: number) => map.posX + x * upp;
  const wy = (y: number) => map.posY - y * upp;
  const cache = new WeakMap<Player['waypoints'], number[]>();
  const heights = (p: Player) => {
    let hs = cache.get(p.waypoints);
    if (!hs) {
      hs = routeHeights(hIdx, p.waypoints);
      cache.set(p.waypoints, hs);
    }
    return hs;
  };
  return {
    clear: (x0, y0, z0, x1, y1, z1) => !segmentBlocked(bvh, wx(x0), wy(y0), z0, wx(x1), wy(y1), z1),
    firstHit: (x0, y0, z0, x1, y1, z1, wallsOnly) =>
      segmentFirstHit(bvh, wx(x0), wy(y0), z0, wx(x1), wy(y1), z1, wallsOnly),
    eyeZ: (p, t) => playerHeightAt(hIdx, p, t, upp, heights(p)) + EYE_HEIGHT_UNITS,
    floorZ: (x, y, nearZ) => navHeightAt(hIdx, x, y, nearZ, 40) ?? nearZ ?? hIdx.minZ,
    waypointZ: (p, i) => heights(p)[i] ?? hIdx.minZ,
    triCount: bvh.triCount,
  };
}

/**
 * Lataa kartan kolmioverkon (public/tris/<id>.tri, ks. tools/tri2bin.py).
 * null = tiedostoa ei ole (geometriaa ei ole haettu), jolloin näkölinjat
 * lasketaan tutkakuvan seinämaskista.
 */
export async function loadTriangles(mapId: string): Promise<Float32Array | null> {
  const res = await fetch(`/tris/${mapId}.tri`);
  // kehityspalvelin palauttaa puuttuvalle tiedostolle index.html:n
  if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength % 36 !== 0) return null;
  return new Float32Array(buf);
}
