import { UTILITIES, stateAt, utilityEvents } from './sim';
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

export interface Contact {
  ctName: string;
  tName: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/** CT–T-parit, joilla on näköyhteys ajanhetkellä `time`. */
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
        out.push({ ctName: c.name, tName: t.name, ax: sc.x, ay: sc.y, bx: st.x, by: st.y });
      }
    }
  }
  return out;
}

export interface ContactInterval {
  ctName: string;
  tName: string;
  start: number;
  end: number;
}

/**
 * Kohtaamisvälit koko kierrokselle `step`-sekunnin näytteillä. Alle
 * askeleen mittaiset vilaukset voivat jäädä väliin.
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
      let open: number | null = null;
      for (let time = 0; time <= duration + 1e-9; time += step) {
        const sc = stateAt(c, time, map.unitsPerPixel);
        const st = stateAt(t, time, map.unitsPerPixel);
        const visible =
          !!sc && !!st &&
          hasLineOfSight(mask, map.width, map.height, sc.x, sc.y, st.x, st.y, smokesAt(time));
        if (visible && open === null) open = time;
        if (!visible && open !== null) {
          out.push({ ctName: c.name, tName: t.name, start: open, end: time });
          open = null;
        }
      }
      if (open !== null) {
        out.push({ ctName: c.name, tName: t.name, start: open, end: duration });
      }
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}
