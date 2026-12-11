import { FOV_DEGREES, UTILITIES, stateAt, utilityEvents } from './sim';
import { MapDef, Player } from './types';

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

export interface FovCone {
  playerId: string;
  team: Player['team'];
  points: { x: number; y: number }[];
}

/** Kaikkien pelaajien näkökartiot ajanhetkellä `time`. */
export function fovConesAt(
  players: Player[], time: number, map: MapDef, mask: Uint8Array,
): FovCone[] {
  const smokes = activeSmokesAt(players, time, map);
  const out: FovCone[] = [];
  for (const p of players) {
    const s = stateAt(p, time, map.unitsPerPixel);
    if (!s) continue;
    out.push({
      playerId: p.id,
      team: p.team,
      points: visibilityCone(mask, map.width, map.height, s.x, s.y, s.facing, smokes),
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
 * CT–T-parit, joilla on näköyhteys ajanhetkellä `time`, sekä tieto kumpi
 * katsoo kumpaa kohti (näkökenttä huomioiden).
 */
export function contactsAt(
  players: Player[], time: number, map: MapDef, mask: Uint8Array,
): Contact[] {
  const cts = players.filter(p => p.team === 'CT');
  const ts = players.filter(p => p.team === 'T');
  if (cts.length === 0 || ts.length === 0) return [];
  const smokes = activeSmokesAt(players, time, map);
  const out: Contact[] = [];
  for (const c of cts) {
    const sc = stateAt(c, time, map.unitsPerPixel);
    if (!sc) continue;
    for (const t of ts) {
      const st = stateAt(t, time, map.unitsPerPixel);
      if (!st) continue;
      if (hasLineOfSight(mask, map.width, map.height, sc.x, sc.y, st.x, st.y, smokes)) {
        out.push({
          ctName: c.name, tName: t.name, ax: sc.x, ay: sc.y, bx: st.x, by: st.y,
          ctSees: inFieldOfView(sc.x, sc.y, sc.facing, st.x, st.y),
          tSees: inFieldOfView(st.x, st.y, st.facing, sc.x, sc.y),
        });
      }
    }
  }
  return out;
}

export interface ContactInterval {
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
  duration: number, step = 0.25,
): ContactInterval[] {
  const cts = players.filter(p => p.team === 'CT');
  const ts = players.filter(p => p.team === 'T');
  if (cts.length === 0 || ts.length === 0) return [];

  const smokeEvents = players
    .flatMap(p => utilityEvents(p, map.unitsPerPixel))
    .filter(ev => ev.type === 'smoke');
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
          !!sc && !!st &&
          hasLineOfSight(mask, map.width, map.height, sc.x, sc.y, st.x, st.y, smokesAt(time));
        return {
          los,
          ctSees: los && inFieldOfView(sc!.x, sc!.y, sc!.facing, st!.x, st!.y),
          tSees: los && inFieldOfView(st!.x, st!.y, st!.facing, sc!.x, sc!.y),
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
          open = { ctName: c.name, tName: t.name, start, end: duration, ctSeesAt: null, tSeesAt: null };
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
