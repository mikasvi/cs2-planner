import { FOV_DEGREES, UTILITIES, aliveAt, stateAt, utilityEvents } from './sim';
import type { Sight3D } from './sight3d';
import { MapDef, Player, Team } from './types';
import { ResolvedUtility, resolveUtilityEvents } from './utility';

/**
 * Näkyvyysmaski johdetaan tutkakuvan alfakanavasta: pelattava alue on
 * kuvassa peittävää ja seinät/kartan ulkopuoli läpinäkyvää. Maski on
 * likiarvo – se ei tunne korkeuseroja (esim. boostit, parvekkeet) eikä
 * ikkunoita, mutta vastaa hyvin kartan pohjakuvan näkölinjoja.
 * Arvo 1 = näköeste.
 */
export function buildWallMask(image: HTMLImageElement, width: number, height: number): Uint8Array {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    if (data[i * 4 + 3] < 64) mask[i] = 1;
  }
  return mask;
}

export interface SightBlocker {
  x: number;
  y: number;
  r: number;
}

/** Ajanhetkellä aktiiviset savut; vain savu peittää näkyvyyden. */
export function activeSmokesAt(players: Player[], time: number, map: MapDef): SightBlocker[] {
  const smokes: SightBlocker[] = [];
  for (const p of players) {
    for (const ev of utilityEvents(p, map.unitsPerPixel)) {
      if (ev.type === 'smoke' && time >= ev.landTime && time < ev.endTime) {
        smokes.push({ x: ev.to.x, y: ev.to.y, r: UTILITIES.smoke.radiusUnits / map.unitsPerPixel });
      }
    }
  }
  return smokes;
}

/** Jääkö ympyrä kokonaan janan ulkopuolelle? */
function segmentClearOfCircle(
  x0: number, y0: number, x1: number, y1: number,
  cx: number, cy: number, r: number,
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((cx - x0) * dx + (cy - y0) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = x0 + t * dx - cx;
  const py = y0 + t * dy - cy;
  return px * px + py * py >= r * r;
}

/** Jääkö jana kaikkien savujen ulkopuolelle? */
export function clearOfSmokes(x0: number, y0: number, x1: number, y1: number, smokes: SightBlocker[]): boolean {
  return smokes.every(s => segmentClearOfCircle(x0, y0, x1, y1, s.x, s.y, s.r));
}

/** Ilmassa räjähtävän flashin korkeus maasta (u), kuten 3D-näkymässä. */
export const FLASH_AIRBURST_HEIGHT_UNITS = 110;
/** Maahan pudonneen flashin räjähdyskorkeus (u). */
export const FLASH_GROUND_HEIGHT_UNITS = 18;

/** Näkölinja: näyte 2 px välein maskia vasten + savujen leikkaus. */
export function hasLineOfSight(
  mask: Uint8Array, width: number, height: number,
  x0: number, y0: number, x1: number, y1: number,
  smokes: SightBlocker[],
): boolean {
  for (const s of smokes) {
    if (!segmentClearOfCircle(x0, y0, x1, y1, s.x, s.y, s.r)) return false;
  }
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    if (mask[y * width + x] === 1) return false;
  }
  return true;
}

/** Säteen askel pikseleinä: sama tarkkuus kuin hasLineOfSightissa. */
const CONE_RAY_STEP_PX = 2;
/** Säteiden väli asteina; ~107 sädettä per kartio. */
const CONE_RAY_SPACING_DEG = 1;

/**
 * Näkökartio monikulmiona: pelaajan sijainnista lähetetään säteitä
 * katsomissuunnan molemmin puolin (yhteensä `fovDeg` astetta). Kukin säde
 * etenee, kunnes osuu seinään, savuun tai kartan reunaan, tai kunnes
 * `maxRangePx` täyttyy. Palauttaa pisteet [lähtö, säteiden päät...].
 */
export function visibilityCone(
  mask: Uint8Array, width: number, height: number,
  x: number, y: number, facing: number,
  smokes: SightBlocker[],
  fovDeg = FOV_DEGREES,
  maxRangePx = Math.hypot(width, height),
): { x: number; y: number }[] {
  const half = (fovDeg * Math.PI) / 360;
  const rays = Math.max(2, Math.ceil(fovDeg / CONE_RAY_SPACING_DEG));
  const points = [{ x, y }];
  // jos pelaaja seisoo savun sisällä, hän ei näe ulos lainkaan
  const insideSmoke = smokes.some(s => Math.hypot(x - s.x, y - s.y) < s.r);
  for (let r = 0; r <= rays; r++) {
    const a = facing - half + (2 * half * r) / rays;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let dist = 0;
    if (!insideSmoke) {
      while (dist < maxRangePx) {
        const next = dist + CONE_RAY_STEP_PX;
        const px = x + dx * next;
        const py = y + dy * next;
        const ix = Math.round(px);
        const iy = Math.round(py);
        if (ix < 0 || iy < 0 || ix >= width || iy >= height) break;
        if (mask[iy * width + ix] === 1) break;
        if (smokes.some(s => (px - s.x) ** 2 + (py - s.y) ** 2 < s.r * s.r)) break;
        dist = next;
      }
    }
    points.push({ x: x + dx * dist, y: y + dy * dist });
  }
  return points;
}

/** Toinen kartiosäde kulkee tämän verran silmien yläpuolella (kerroksen ylempänä seisovan pää). */
export const CONE_UPPER_RAY_UNITS = 64;

/**
 * Näkökartio 3D-geometriasta. Kunkin suunnan säteitä on kaksi, ja niistä
 * pidempi ratkaisee: toinen kulkee vaakasuoraan silmien korkeudella, ja
 * toinen `CONE_UPPER_RAY_UNITS` ylempänä, eli korokkeella tai kerrosta
 * ylempänä seisovan pelaajan pään korkeudella. Säteet pysähtyvät vain
 * pystypintoihin (seinät, laatikoiden kyljet), joten ikkunoista ja matalien
 * esteiden yli näkee eikä ylämäki katkaise kartiota. Savut rajataan kuten
 * 2D-kartiossa ja säde kartan reunaan.
 */
export function visibilityCone3D(
  sight: Pick<Sight3D, 'firstHit'>, width: number, height: number,
  x: number, y: number, eyeZ: number, facing: number,
  smokes: SightBlocker[],
  fovDeg = FOV_DEGREES,
): { x: number; y: number }[] {
  const half = (fovDeg * Math.PI) / 360;
  const rays = Math.max(2, Math.ceil(fovDeg / CONE_RAY_SPACING_DEG));
  const points = [{ x, y }];
  const insideSmoke = smokes.some(s => Math.hypot(x - s.x, y - s.y) < s.r);
  for (let r = 0; r <= rays; r++) {
    const a = facing - half + (2 * half * r) / rays;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let dist = 0;
    if (!insideSmoke) {
      // matka kartan reunaan
      const tx = dx > 1e-9 ? (width - x) / dx : dx < -1e-9 ? -x / dx : Infinity;
      const ty = dy > 1e-9 ? (height - y) / dy : dy < -1e-9 ? -y / dy : Infinity;
      const maxDist = Math.max(0, Math.min(tx, ty));
      const ex = x + dx * maxDist;
      const ey = y + dy * maxDist;
      const up = eyeZ + CONE_UPPER_RAY_UNITS;
      dist = maxDist * Math.max(sight.firstHit(x, y, eyeZ, ex, ey, eyeZ, true), sight.firstHit(x, y, up, ex, ey, up, true));
      // savu: säteen ja ympyrän ensimmäinen leikkaus
      for (const s of smokes) {
        const fx = x - s.x;
        const fy = y - s.y;
        const bq = fx * dx + fy * dy;
        const disc = bq * bq - (fx * fx + fy * fy - s.r * s.r);
        if (disc < 0) continue;
        const hit = -bq - Math.sqrt(disc);
        if (hit >= 0 && hit < dist) dist = hit;
      }
    }
    points.push({ x: x + dx * dist, y: y + dy * dist });
  }
  return points;
}

export interface FovCone {
  playerId: string;
  team: Player['team'];
  points: { x: number; y: number }[];
}

/** Kaikkien pelaajien näkökartiot ajanhetkellä `time`. */
export function fovConesAt(
  players: Player[], time: number, map: MapDef, mask: Uint8Array, sight?: Sight3D,
  /**
   * Geometria on nav-verkosta päätelty arvio, jossa rakennusten sisustat ovat
   * tyhjiä: kartio on silloin 2D-maskin ja 3D:n lyhyempi (maski pitää seinät,
   * 3D lisää korokkeet ja laatikot). Oikealla geometrialla käytetään 3D:tä.
   */
  navApprox = false,
): FovCone[] {
  const smokes = activeSmokesAt(players, time, map);
  const coneFor = (p: Player, x: number, y: number, facing: number) => {
    const flat = visibilityCone(mask, map.width, map.height, x, y, facing, smokes);
    if (!sight) return flat;
    const deep = visibilityCone3D(sight, map.width, map.height, x, y, sight.eyeZ(p, time), facing, smokes);
    if (!navApprox) return deep;
    return flat.map((a, k) => (Math.hypot(a.x - x, a.y - y) <= Math.hypot(deep[k].x - x, deep[k].y - y) ? a : deep[k]));
  };
  const out: FovCone[] = [];
  for (const p of players) {
    if (!aliveAt(p, time)) continue;
    const s = stateAt(p, time, map.unitsPerPixel);
    if (!s) continue;
    out.push({
      playerId: p.id,
      team: p.team,
      points: coneFor(p, s.x, s.y, s.facing),
    });
  }
  return out;
}

/**
 * Onko kohde katsojan näkökentässä (suunnan perusteella; näkölinja
 * tarkistetaan erikseen)? Reunat lasketaan mukaan.
 */
export function inFieldOfView(
  x: number, y: number, facing: number,
  tx: number, ty: number,
  fovDeg = FOV_DEGREES,
): boolean {
  if (tx === x && ty === y) return true;
  const toTarget = Math.atan2(ty - y, tx - x);
  // kulmaero välille [0, π]
  const diff = Math.abs(((toTarget - facing + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  return diff <= (fovDeg * Math.PI) / 360 + 1e-9;
}

export interface Contact {
  ctName: string;
  tName: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Onko T CT:n näkökentässä? */
  ctSees: boolean;
  /** Onko CT T:n näkökentässä? */
  tSees: boolean;
}

/**
 * Flashin sokaisu. Malli on yhteisön mittauksiin ja CS:GO:n koodista
 * tunnettuihin raja-arvoihin perustuva likiarvo:
 * - katsekulma flashiin: ≤ 53° täysi, ≤ 72° 80 %, ≤ 101° puolet,
 *   selkä flashiin päin 10 %
 * - etäisyys: täysi 300 yksikköön asti, sitten lineaarisesti nollaan
 *   2000 yksikössä
 * - seinä tai savu flashin ja pelaajan välissä estää sokaisun
 */
export const FLASH_MAX_BLIND_SEC = 4.9;
export const FLASH_RANGE_UNITS = 2000;
const FLASH_FULL_RANGE_UNITS = 300;
/** Tätä lyhyempi sokaisu ei käytännössä haittaa. */
const FLASH_MIN_BLIND_SEC = 0.25;
/**
 * Tutkakuvan seinäpikselin kohdalla (tai yllä, ilmassa) räjähtävä flash
 * näkyy ohuen seinän yli: näin paksu seinä räjähdyskohdan ympärillä
 * ohitetaan. Paksumpi seinä estää sokaisun.
 */
const FLASH_WALL_SKIP_UNITS = 64;

/**
 * Lähtöpiste flashin näkölinjalle: jos räjähdyskohta on seinän sisällä,
 * siirrytään kohti pelaajaa seinän ulkopuolelle (enintään `maxSkipPx`).
 * Palauttaa null, jos seinä on paksumpi.
 */
function flashOrigin(
  mask: Uint8Array, w: number, h: number,
  fx: number, fy: number, tx: number, ty: number, maxSkipPx: number,
): { x: number; y: number } | null {
  const wallAt = (x: number, y: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    return ix < 0 || iy < 0 || ix >= w || iy >= h || mask[iy * w + ix] === 1;
  };
  if (!wallAt(fx, fy)) return { x: fx, y: fy };
  const dist = Math.hypot(tx - fx, ty - fy);
  if (dist < 1e-6) return null;
  const ux = (tx - fx) / dist;
  const uy = (ty - fy) / dist;
  for (let d = 1; d <= Math.min(maxSkipPx, dist); d += 1) {
    const x = fx + ux * d;
    const y = fy + uy * d;
    if (!wallAt(x, y)) return { x, y };
  }
  return null;
}

/** Sokaisun kesto sekunteina katsekulman (rad, 0 = suoraan flashiin) ja etäisyyden mukaan. */
export function flashBlindDuration(angleRad: number, distUnits: number): number {
  const deg = (Math.abs(angleRad) * 180) / Math.PI;
  const angleFactor = deg <= 53 ? 1 : deg <= 72 ? 0.8 : deg <= 101 ? 0.5 : 0.1;
  const distFactor =
    distUnits <= FLASH_FULL_RANGE_UNITS
      ? 1
      : Math.max(0, 1 - (distUnits - FLASH_FULL_RANGE_UNITS) / (FLASH_RANGE_UNITS - FLASH_FULL_RANGE_UNITS));
  const d = FLASH_MAX_BLIND_SEC * angleFactor * distFactor;
  return d < FLASH_MIN_BLIND_SEC ? 0 : d;
}

export interface FlashBlind {
  playerId: string;
  playerName: string;
  team: Team;
  flasherId: string;
  flasherName: string;
  /** Flashin heittopiste (heittäjän reittipiste). */
  wpIndex: number;
  popTime: number;
  duration: number;
  end: number;
  /** Oman joukkueen pelaaja sokaistui. */
  teamFlash: boolean;
}

/** Kaikkien flashien sokaisut: kuka, kenen flashista, milloin ja kuinka kauan. */
export function flashBlinds(
  players: Player[], map: MapDef, mask: Uint8Array,
  events: ResolvedUtility[] = resolveUtilityEvents(players, map.unitsPerPixel),
  sight?: Sight3D,
): FlashBlind[] {
  const smokeEvents = events.filter(e => e.type === 'smoke');
  const smokeR = UTILITIES.smoke.radiusUnits / map.unitsPerPixel;
  const out: FlashBlind[] = [];
  for (const fl of events) {
    if (fl.type !== 'flash') continue;
    const t = fl.landTime;
    const smokes = smokeEvents
      .filter(e => t >= e.landTime && t < e.endTime)
      .map(e => ({ x: e.to.x, y: e.to.y, r: smokeR }));
    for (const p of players) {
      if (!aliveAt(p, t)) continue;
      const s = stateAt(p, t, map.unitsPerPixel);
      if (!s) continue;
      if (sight) {
        // 3D: räjähdyskohta lattian (tai ilmaräjähdyksen) korkeudella, säde silmiin
        const thrower = players.find(x => x.id === fl.playerId);
        const throwZ = thrower ? sight.waypointZ(thrower, fl.wpIndex) : undefined;
        const popZ = sight.floorZ(fl.to.x, fl.to.y, throwZ) +
          (fl.airburst ? FLASH_AIRBURST_HEIGHT_UNITS : FLASH_GROUND_HEIGHT_UNITS);
        if (!clearOfSmokes(fl.to.x, fl.to.y, s.x, s.y, smokes)) continue;
        if (!sight.clear(fl.to.x, fl.to.y, popZ, s.x, s.y, sight.eyeZ(p, t))) continue;
      } else {
        const origin = flashOrigin(
          mask, map.width, map.height, fl.to.x, fl.to.y, s.x, s.y, FLASH_WALL_SKIP_UNITS / map.unitsPerPixel,
        );
        if (!origin || !hasLineOfSight(mask, map.width, map.height, origin.x, origin.y, s.x, s.y, smokes)) continue;
      }
      const dx = fl.to.x - s.x;
      const dy = fl.to.y - s.y;
      const dist = Math.hypot(dx, dy);
      let angle = 0;
      if (dist > 1e-6) {
        angle = Math.atan2(dy, dx) - s.facing;
        angle = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
      }
      const duration = flashBlindDuration(angle, dist * map.unitsPerPixel);
      if (duration <= 0) continue;
      out.push({
        playerId: p.id, playerName: p.name, team: p.team,
        flasherId: fl.playerId, flasherName: fl.playerName, wpIndex: fl.wpIndex,
        popTime: t, duration, end: t + duration, teamFlash: p.team === fl.team,
      });
    }
  }
  return out.sort((a, b) => a.popTime - b.popTime || b.duration - a.duration);
}

/** Jäljellä oleva sokaisu ajanhetkellä `t` (0 = ei sokaistu). */
export function blindRemaining(blinds: FlashBlind[], playerId: string, t: number): number {
  let rem = 0;
  for (const b of blinds) {
    if (b.playerId === playerId && t >= b.popTime && t < b.end) rem = Math.max(rem, b.end - t);
  }
  return rem;
}

/** Pelaajien välinen näkölinja: 3D-geometria silmästä silmään, muuten seinämaski. */
function playersSeeEachOther(
  map: MapDef, mask: Uint8Array, sight: Sight3D | undefined,
  a: Player, sa: { x: number; y: number }, b: Player, sb: { x: number; y: number },
  time: number, smokes: SightBlocker[],
): boolean {
  if (!sight) return hasLineOfSight(mask, map.width, map.height, sa.x, sa.y, sb.x, sb.y, smokes);
  return (
    clearOfSmokes(sa.x, sa.y, sb.x, sb.y, smokes) &&
    sight.clear(sa.x, sa.y, sight.eyeZ(a, time), sb.x, sb.y, sight.eyeZ(b, time))
  );
}

/**
 * CT–T-parit, joilla on näköyhteys ajanhetkellä `time`, sekä tieto kumpi
 * katsoo kumpaa kohti (näkökenttä huomioiden).
 */
export function contactsAt(
  players: Player[], time: number, map: MapDef, mask: Uint8Array, sight?: Sight3D,
): Contact[] {
  const cts = players.filter(p => p.team === 'CT');
  const ts = players.filter(p => p.team === 'T');
  if (cts.length === 0 || ts.length === 0) return [];
  const smokes = activeSmokesAt(players, time, map);
  const blinds = flashBlinds(players, map, mask, undefined, sight);
  const out: Contact[] = [];
  for (const c of cts) {
    const sc = aliveAt(c, time) ? stateAt(c, time, map.unitsPerPixel) : null;
    if (!sc) continue;
    for (const t of ts) {
      const st = aliveAt(t, time) ? stateAt(t, time, map.unitsPerPixel) : null;
      if (!st) continue;
      if (playersSeeEachOther(map, mask, sight, c, sc, t, st, time, smokes)) {
        out.push({
          ctName: c.name, tName: t.name, ax: sc.x, ay: sc.y, bx: st.x, by: st.y,
          ctSees: inFieldOfView(sc.x, sc.y, sc.facing, st.x, st.y) && blindRemaining(blinds, c.id, time) === 0,
          tSees: inFieldOfView(st.x, st.y, st.facing, sc.x, sc.y) && blindRemaining(blinds, t.id, time) === 0,
        });
      }
    }
  }
  return out;
}

export interface ContactInterval {
  ctId: string;
  tId: string;
  ctName: string;
  tName: string;
  /** Näköyhteyden alku ja loppu (sekunteja). */
  start: number;
  end: number;
  /** Hetki, jolloin T tulee ensimmäisen kerran CT:n näkökenttään; null = ei koskaan. */
  ctSeesAt: number | null;
  /** Hetki, jolloin CT tulee ensimmäisen kerran T:n näkökenttään; null = ei koskaan. */
  tSeesAt: number | null;
}

/** Puolitushaun kierrokset siirtymähetken tarkentamiseen (askel / 2^n). */
const REFINE_ITERATIONS = 8;
/** Tätä pienempi ero tulkitaan samanaikaiseksi havainnoksi. */
export const SIMULTANEOUS_SEC = 0.05;

/**
 * Tarkentaa hetken, jolloin `fn` muuttuu epätodesta todeksi välillä
 * (lo, hi], kun fn(lo) = false ja fn(hi) = true.
 */
function refineRise(fn: (t: number) => boolean, lo: number, hi: number): number {
  for (let i = 0; i < REFINE_ITERATIONS; i++) {
    const mid = (lo + hi) / 2;
    if (fn(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Kohtaamisvälit koko kierrokselle. Näköyhteys näytteistetään
 * `step`-sekunnin välein ja siirtymähetket tarkennetaan puolitushaulla
 * (~1 ms). Kunkin välin sisällä selvitetään, milloin kumpikin saa toisen
 * näkökenttäänsä – eli kumpi näkee ensin ja kuinka paljon aikaisemmin.
 * Alle askeleen mittaiset vilaukset voivat jäädä väliin.
 */
export function contactIntervals(
  players: Player[], map: MapDef, mask: Uint8Array,
  duration: number, step = 0.25, sight?: Sight3D,
): ContactInterval[] {
  const cts = players.filter(p => p.team === 'CT');
  const ts = players.filter(p => p.team === 'T');
  if (cts.length === 0 || ts.length === 0) return [];

  const events = resolveUtilityEvents(players, map.unitsPerPixel);
  const blinds = flashBlinds(players, map, mask, events, sight);
  const smokeEvents = events.filter(ev => ev.type === 'smoke');
  const smokesAt = (time: number): SightBlocker[] =>
    smokeEvents
      .filter(ev => time >= ev.landTime && time < ev.endTime)
      .map(ev => ({ x: ev.to.x, y: ev.to.y, r: UTILITIES.smoke.radiusUnits / map.unitsPerPixel }));

  const out: ContactInterval[] = [];
  for (const c of cts) {
    for (const t of ts) {
      const sample = (time: number) => {
        const sc = stateAt(c, time, map.unitsPerPixel);
        const st = stateAt(t, time, map.unitsPerPixel);
        const los =
          !!sc && !!st && aliveAt(c, time) && aliveAt(t, time) &&
          playersSeeEachOther(map, mask, sight, c, sc, t, st, time, smokesAt(time));
        return {
          los,
          // sokaistu pelaaja ei havaitse vastustajaa, vaikka tämä olisi näkökentässä
          ctSees: los && inFieldOfView(sc!.x, sc!.y, sc!.facing, st!.x, st!.y) && blindRemaining(blinds, c.id, time) === 0,
          tSees: los && inFieldOfView(st!.x, st!.y, st!.facing, sc!.x, sc!.y) && blindRemaining(blinds, t.id, time) === 0,
        };
      };

      /** Ensimmäinen hetki välillä [lo, hi], jolloin fn on tosi (fn(hi) = tosi). */
      const firstTrue = (fn: (tt: number) => boolean, lo: number, hi: number) =>
        fn(lo) ? lo : refineRise(fn, lo, hi);

      let open: ContactInterval | null = null;
      let prevTime = 0;
      for (let time = 0; time <= duration + 1e-9; time += step) {
        const s = sample(time);
        if (s.los && !open) {
          const start = time === 0 ? 0 : refineRise(tt => sample(tt).los, prevTime, time);
          open = {
            ctId: c.id, tId: t.id, ctName: c.name, tName: t.name,
            start, end: duration, ctSeesAt: null, tSeesAt: null,
          };
        }
        if (open) {
          // ensimmäinen havainto kummallekin: edellisen näytteen (tai välin alun) ja tämän väliltä
          const lo = Math.max(prevTime, open.start);
          if (s.ctSees && open.ctSeesAt === null) {
            open.ctSeesAt = firstTrue(tt => sample(tt).ctSees, lo, time);
          }
          if (s.tSees && open.tSeesAt === null) {
            open.tSeesAt = firstTrue(tt => sample(tt).tSees, lo, time);
          }
          if (!s.los) {
            open.end = refineRise(tt => !sample(tt).los, prevTime, time);
            out.push(open);
            open = null;
          }
        }
        prevTime = time;
      }
      if (open) out.push(open);
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

export type ContactOutcome =
  | { kind: 'first'; team: 'CT' | 'T'; lead: number }
  | { kind: 'unaware'; team: 'CT' | 'T' }
  | { kind: 'simultaneous' }
  | { kind: 'none' };

/**
 * Kohtaamisen tulos: kumpi näki ensin ja kuinka paljon aikaisemmin.
 * 'unaware' = vain `team` näki toisen koko näköyhteyden aikana.
 */
export function contactOutcome(iv: ContactInterval): ContactOutcome {
  const { ctSeesAt: ct, tSeesAt: t } = iv;
  if (ct === null && t === null) return { kind: 'none' };
  if (ct === null) return { kind: 'unaware', team: 'T' };
  if (t === null) return { kind: 'unaware', team: 'CT' };
  if (Math.abs(ct - t) < SIMULTANEOUS_SEC) return { kind: 'simultaneous' };
  return ct < t ? { kind: 'first', team: 'CT', lead: t - ct } : { kind: 'first', team: 'T', lead: ct - t };
}

/** Kohtaamisen tulos lyhyenä tekstinä (lista ja aikajanan vihje). */
export function describeContact(iv: ContactInterval): string {
  const o = contactOutcome(iv);
  const name = (team: 'CT' | 'T') => (team === 'CT' ? iv.ctName : iv.tName);
  const other = (team: 'CT' | 'T') => (team === 'CT' ? iv.tName : iv.ctName);
  switch (o.kind) {
    case 'first':
      return `${name(o.team)} näkee ensin (+${o.lead.toFixed(2)} s)`;
    case 'unaware':
      return `${name(o.team)} näkee, ${other(o.team)} ei huomaa`;
    case 'simultaneous':
      return 'Näkevät toisensa yhtä aikaa';
    case 'none':
      return 'Kumpikaan ei katso toista kohti';
  }
}
