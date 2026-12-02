import { BouncePathPoint, UtilityType } from './types';

/**
 * Kranaatin 2D-kimmofysiikka pohjapiirroksen (seinämaskin) päällä.
 *
 * TÄRKEÄ RAJOITE: tämä on ylhäältä kuvattu 2D-malli, joka jättää
 * korkeusulottuvuuden huomiotta. Se ei tunne matalia esteitä (joiden yli
 * oikea kranaatti lentää) eikä kattojen yli kaartuvia lineuppeja. Malli
 * vastaa heittoja, jotka kulkevat suunnilleen lattiatasolla ja kimpoavat
 * täyskorkeista seinistä (esim. flashien kulmakimmokkeet käytävissä).
 * Ilmalento ja maarullaus on niputettu yhdeksi vaimenevaksi liu'uksi.
 */

/**
 * Täysheiton vaakanopeus (peliyksikköä/s). Ankkuroitu CS:n kranaatin
 * heittonopeuteen (~750 u/s). Kitka ja pysähdysnopeus on kalibroitu niin, että
 * täysheiton kokonaiskantama (lento + rullaus yhtenä liu'una) on ~840 yksikköä,
 * mikä vastaa realistista vahvaa heittoa – ei enää yli 2500 yksikön "liukua".
 */
const LAUNCH_SPEED_UNITS = 750;
/** Vauhdin säilyvyys per kimmoke; CS-kranaatit menettävät ~puolet. */
const RESTITUTION = 0.45;
/** Kitkakerroin: nopeus kerrotaan tällä joka sekunti. */
const FRICTION_PER_SEC = 0.5;
/** Alle tämän nopeuden kranaatti katsotaan pysähtyneeksi (u/s). */
const MIN_SPEED_UNITS = 170;
/** Flashin ja HE:n sytytysaika sekunteina (savu/molotov laukeaa pysähtyessä). */
const FUSE_SEC: Partial<Record<UtilityType, number>> = { flash: 1.6, he: 1.6 };
/** Simulaation aika-askel ja enimmäiskesto. */
const DT = 1 / 128;
const MAX_FLIGHT_SEC = 10;

/** Heiton voimakkuus (kerroin lähtönopeuteen). */
export type ThrowPower = 'full' | 'medium' | 'soft';
export const THROW_POWERS: Record<ThrowPower, { label: string; mult: number }> = {
  full: { label: 'Täysi', mult: 1 },
  medium: { label: 'Keski', mult: 0.7 },
  soft: { label: 'Pehmeä', mult: 0.45 },
};

export interface BounceResult {
  path: BouncePathPoint[];
  landing: { x: number; y: number };
  flightTime: number;
}

function isWall(mask: Uint8Array, w: number, h: number, x: number, y: number): boolean {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= w || iy >= h) return true;
  return mask[iy * w + ix] === 1;
}

/**
 * Seinän normaali arvioidaan maskin paikallisesta gradientista: normaali
 * osoittaa seinämassasta kohti avointa tilaa.
 */
function wallNormal(
  mask: Uint8Array, w: number, h: number,
  x: number, y: number, fromX: number, fromY: number,
): { x: number; y: number } {
  let gx = 0;
  let gy = 0;
  for (let oy = -3; oy <= 3; oy++) {
    for (let ox = -3; ox <= 3; ox++) {
      if (ox === 0 && oy === 0) continue;
      if (isWall(mask, w, h, x + ox, y + oy)) {
        gx -= ox;
        gy -= oy;
      } else {
        gx += ox;
        gy += oy;
      }
    }
  }
  const len = Math.hypot(gx, gy);
  if (len < 1e-6) {
    // umpikuja: käännä tulosuunta
    const dx = fromX - x;
    const dy = fromY - y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  }
  return { x: gx / len, y: gy / len };
}

/**
 * Simuloi kimmoheiton radan. `dirX/dirY` on tähtäyssuunta (ei tarvitse
 * olla normalisoitu); kranaatti lähtee heittopisteestä täydellä voimalla
 * (× power) tähän suuntaan ja kimpoaa seinistä kunnes se laukeaa.
 */
export function simulateBounce(
  mask: Uint8Array, width: number, height: number,
  startX: number, startY: number,
  dirX: number, dirY: number,
  type: UtilityType, unitsPerPixel: number, power = 1,
): BounceResult {
  const launchPx = (LAUNCH_SPEED_UNITS * power) / unitsPerPixel;
  const minSpeedPx = MIN_SPEED_UNITS / unitsPerPixel;
  const frictionStep = Math.pow(FRICTION_PER_SEC, DT);
  const fuse = FUSE_SEC[type] ?? Infinity;

  const dirLen = Math.hypot(dirX, dirY) || 1;
  let vx = (dirX / dirLen) * launchPx;
  let vy = (dirY / dirLen) * launchPx;
  let px = startX;
  let py = startY;
  let t = 0;

  const path: BouncePathPoint[] = [{ x: px, y: py, t: 0 }];
  let sinceLastSample = 0;

  while (t < MAX_FLIGHT_SEC) {
    t += DT;
    vx *= frictionStep;
    vy *= frictionStep;

    let nx = px + vx * DT;
    let ny = py + vy * DT;
    let bounced = false;

    if (isWall(mask, width, height, nx, ny)) {
      const n = wallNormal(mask, width, height, nx, ny, px, py);
      const dot = vx * n.x + vy * n.y;
      if (dot < 0) {
        vx = (vx - 2 * dot * n.x) * RESTITUTION;
        vy = (vy - 2 * dot * n.y) * RESTITUTION;
        bounced = true;
      }
      // älä etene seinän sisään
      nx = px;
      ny = py;
    }

    px = nx;
    py = ny;
    sinceLastSample += DT;

    if (bounced || sinceLastSample >= 0.08) {
      path.push({ x: px, y: py, t });
      sinceLastSample = 0;
    }

    if (t >= fuse) break;
    if (fuse === Infinity && Math.hypot(vx, vy) < minSpeedPx) break;
  }

  const last = path[path.length - 1];
  if (last.x !== px || last.y !== py || last.t !== t) {
    path.push({ x: px, y: py, t });
  }
  return { path, landing: { x: px, y: py }, flightTime: t };
}

/** Lähin avoin pikseli (kohdeklikkaus voi osua seinään). */
function snapToOpen(mask: Uint8Array, w: number, h: number, x: number, y: number): [number, number] {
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

/** Käänteisen kimmohaun kokeiltavat voimat ja kulmatarkkuus (tarkka / karkea). */
const SOLVE_POWERS = [1.0, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35];
const SOLVE_ANGLE_STEP_DEG = 1.5;
const SOLVE_POWERS_COARSE = [1.0, 0.7, 0.45];
const SOLVE_ANGLE_STEP_DEG_COARSE = 4;

export interface BounceSolveResult extends BounceResult {
  power: number;
  /** Laskeutumispisteen etäisyys kohteesta pikseleinä (osumatarkkuus). */
  missPx: number;
}

/**
 * Täysheiton kantama avoimella alueella (kitka pysäyttää) pikseleinä. Käytetään
 * esikarsintana: jos kohde on tätä kauempana, heitto ei yllä ilman kimmoketta.
 */
export function maxThrowRangePx(unitsPerPixel: number): number {
  const v0 = LAUNCH_SPEED_UNITS / unitsPerPixel;
  const vmin = MIN_SPEED_UNITS / unitsPerPixel;
  const tSettle = Math.min(MAX_FLIGHT_SEC, Math.log(vmin / v0) / Math.log(FRICTION_PER_SEC));
  return (v0 * (Math.pow(FRICTION_PER_SEC, tSettle) - 1)) / Math.log(FRICTION_PER_SEC);
}

/**
 * Etsii kimmoheiton, joka vie kranaatin kohteeseen (tx,ty): kokeilee kaikki
 * lähtösuunnat (SOLVE_ANGLE_STEP_DEG välein) ja voimat ja valitsee sen, jonka
 * laskeutuminen osuu lähimmäs kohdetta. Palauttaa null jos lähellekään ei
 * päästä (esim. kohde saavuttamattomassa paikassa). Käytännössä tämä löytää
 * seinän ohi/taakse kimpoavan heiton silloinkin kun suora heitto tyssäisi
 * seinään.
 */
export function solveBounceToTarget(
  mask: Uint8Array, width: number, height: number,
  startX: number, startY: number, targetX: number, targetY: number,
  type: UtilityType, unitsPerPixel: number, coarse = false,
): BounceSolveResult | null {
  const [tx, ty] = snapToOpen(mask, width, height, targetX, targetY);
  const powers = coarse ? SOLVE_POWERS_COARSE : SOLVE_POWERS;
  const angleStep = coarse ? SOLVE_ANGLE_STEP_DEG_COARSE : SOLVE_ANGLE_STEP_DEG;
  let best: BounceSolveResult | null = null;
  for (const power of powers) {
    for (let deg = 0; deg < 360; deg += angleStep) {
      const rad = (deg * Math.PI) / 180;
      const res = simulateBounce(
        mask, width, height, startX, startY,
        Math.cos(rad), Math.sin(rad), type, unitsPerPixel, power,
      );
      const miss = Math.hypot(res.landing.x - tx, res.landing.y - ty);
      if (!best || miss < best.missPx) {
        best = { ...res, power, missPx: miss };
      }
    }
  }
  // hyväksy vain jos laskeutuminen osuu kohtuullisen lähelle (~180 yksikköä)
  const tolerancePx = 180 / unitsPerPixel;
  if (!best || best.missPx > tolerancePx) return null;
  return best;
}

/** Kranaatin sijainti kimmoradalla ajassa `elapsed` (s heittohetkestä). */
export function bouncePositionAt(
  path: BouncePathPoint[], elapsed: number,
): { x: number; y: number } {
  if (path.length === 0) return { x: 0, y: 0 };
  if (elapsed <= 0) return { x: path[0].x, y: path[0].y };
  const end = path[path.length - 1];
  if (elapsed >= end.t) return { x: end.x, y: end.y };
  for (let i = 1; i < path.length; i++) {
    if (elapsed <= path[i].t) {
      const a = path[i - 1];
      const b = path[i];
      const span = b.t - a.t;
      const f = span <= 0 ? 0 : (elapsed - a.t) / span;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
  }
  return { x: end.x, y: end.y };
}
