/**
 * Automaattinen reitti- ja heittosuunnittelu: "Laske reitti" ja
 * "Nopein reitti + heitto". Puhtaita funktioita; tulos lisätään
 * suunnitelmaan playerEdits-funktioilla.
 */
import { THROW_POWERS, ThrowPower, maxThrowRangePx, simulateBounce, solveBounceToTarget } from './bounce';
import { NavGraph, areaAt, navDistanceField, navPathPoints } from './nav';
import { NavGrid, buildDistanceField, cellCenter, findRoute, pathToCell, stringPull } from './pathfind';
import { MapDef, UtilityThrow, UtilityType } from './types';
import { hasLineOfSight } from './vision';

type Pt = { x: number; y: number };

/** Kartan aineistot, joita suunnittelu tarvitsee. */
export interface PlanContext {
  map: MapDef;
  /** Tutkakuvan seinämaski (1 = seinä). */
  mask: Uint8Array;
  navGrid: NavGrid;
  /** CS2:n nav-verkko, jos kartalle on sellainen (laatikot ja portaat huomioidaan). */
  navGraph: NavGraph | null;
}

/** Heitto pisteestä `from` kohteeseen (x,y); kimmoheitossa klikkaus antaa suunnan ja rata simuloidaan. */
export function makeUtility(
  ctx: Pick<PlanContext, 'map' | 'mask'>,
  from: Pt, type: UtilityType, bounce: boolean, power: ThrowPower, x: number, y: number,
): UtilityThrow | null {
  if (!bounce) return { type, x, y };
  const dx = x - from.x;
  const dy = y - from.y;
  if (Math.hypot(dx, dy) < 1) return null; // liian lähellä lähtöä
  const { map } = ctx;
  const res = simulateBounce(
    ctx.mask, map.width, map.height, from.x, from.y, dx, dy, type, map.unitsPerPixel, THROW_POWERS[power].mult,
  );
  return { type, x: res.landing.x, y: res.landing.y, bounce: { path: res.path, flightTime: res.flightTime } };
}

/**
 * Kävelykelpoinen reitti pisteestä `from` kohtaan (x,y) ilman lähtöpistettä.
 * Nav-verkolla, jos molemmat päät ovat sillä; muuten pikselimaskilla.
 * null = reittiä ei löydy.
 */
export function routeTo(ctx: PlanContext, from: Pt, x: number, y: number): Pt[] | null {
  const { navGraph: ng, map } = ctx;
  if (ng) {
    const s = areaAt(ng, from.x, from.y);
    const g = areaAt(ng, x, y);
    if (s !== null && g !== null) {
      const field = navDistanceField(ng, s);
      if (isFinite(field.dist[g])) {
        const raw = navPathPoints(ng, field, g);
        // tarkka lähtö ja klikkauspiste päihin, yksinkertaistus nav-maskia vasten
        const full = [{ x: from.x, y: from.y }, ...raw.slice(1), { x, y }];
        return stringPull(ng.walkMask, ng.width, ng.height, full).slice(1);
      }
    }
  }
  const route = findRoute(ctx.navGrid, ctx.mask, map.width, map.height, from.x, from.y, x, y);
  return route && route.length > 0 ? route : null;
}

/** Suunniteltu juoksu ja heitto: lisättävät pisteet ja viimeisestä lähtevä heitto. */
export interface RunAndThrow {
  /** Tyhjä = heitto lähtee nykypaikalta. */
  added: Pt[];
  utility: UtilityThrow;
}

/**
 * "Nopein reitti + heitto": etsii koko kartalta aikaisimman pisteen, josta
 * heitto (suora tai kimmo) yltää kohteeseen. Kandidaatit käydään läpi
 * todellisen juoksumatkan mukaisessa järjestyksessä (Dijkstra-etäisyyskenttä),
 * joten myös suoralta reitiltä poikkeava sivuaskel löytyy, jos heitto
 * onnistuu sieltä aikaisemmin. null = heittoa ei löydy.
 */
export function planRunAndThrow(ctx: PlanContext, last: Pt, tx: number, ty: number, type: UtilityType): RunAndThrow | null {
  const { mask, map, navGrid, navGraph: ng } = ctx;
  const w = map.width;
  const h = map.height;
  const upp = map.unitsPerPixel;
  const range = maxThrowRangePx(upp);
  const loosePx = 180 / upp; // kimmoratkaisijan enimmäistoleranssi (viimeinen oljenkorsi)
  const tightPx = 50 / upp; // "osuu kohteeseen" -raja kimmoheitolle
  const winMarginPx = 60 / upp; // paljonko kimmon pitää voittaa suoraa juoksussa

  const direct: UtilityThrow = { type, x: tx, y: ty };

  // 0) suora heitto nykypaikalta osuu tarkasti kohteeseen
  if (Math.hypot(last.x - tx, last.y - ty) <= range && hasLineOfSight(mask, w, h, last.x, last.y, tx, ty, [])) {
    return { added: [], utility: direct };
  }

  // juoksumatkakenttä: nav-verkko jos saatavilla, muuten pikseliruudukko
  interface Cand {
    idx: number;
    run: number;
    toTarget: number;
    x: number;
    y: number;
  }
  const cands: Cand[] = [];
  let pathTo: (idx: number) => Pt[];

  const navStart = ng ? areaAt(ng, last.x, last.y) : null;
  if (ng && navStart !== null) {
    const field = navDistanceField(ng, navStart);
    for (let i = 0; i < ng.n; i++) {
      const run = field.dist[i];
      if (!isFinite(run) || run === 0) continue;
      const d = Math.hypot(ng.cx[i] - tx, ng.cy[i] - ty);
      if (d <= range + loosePx) cands.push({ idx: i, run, toTarget: d, x: ng.cx[i], y: ng.cy[i] });
    }
    pathTo = idx => {
      const raw = navPathPoints(ng, field, idx);
      const full = [{ x: last.x, y: last.y }, ...raw.slice(1)];
      return stringPull(ng.walkMask, ng.width, ng.height, full).slice(1);
    };
  } else {
    const field = buildDistanceField(navGrid, last.x, last.y);
    if (!field) return null;
    for (let idx = 0; idx < field.dist.length; idx++) {
      const run = field.dist[idx];
      if (!isFinite(run) || run === 0) continue;
      const c = cellCenter(navGrid, idx);
      const d = Math.hypot(c.x - tx, c.y - ty);
      if (d <= range + loosePx) cands.push({ idx, run, toTarget: d, x: c.x, y: c.y });
    }
    pathTo = idx => {
      const cellPts = pathToCell(navGrid, field, idx);
      const full = [{ x: last.x, y: last.y }, ...cellPts.slice(1)];
      return stringPull(mask, w, h, full).slice(1);
    };
  }
  cands.sort((a, b) => a.run - b.run || a.toTarget - b.toTarget);

  // 1) aikaisin suora heitto: osuu aina tarkasti klikattuun kohteeseen
  const straight = cands.find(c => c.toTarget <= range && hasLineOfSight(mask, w, h, c.x, c.y, tx, ty, [])) ?? null;

  // 2) kimmoheitto: nykypaikka ja solut juoksujärjestyksessä. Tarkasti osuva
  //    kimmo (miss <= tightPx) voittaa suoran vain selvästi lyhyemmällä
  //    juoksulla; epätarkka kimmo kelpaa vain viimeisenä oljenkortena.
  type Solution = NonNullable<ReturnType<typeof solveBounceToTarget>>;
  type Hit = { idx: number; sol: Solution };
  let tightBounce: Hit | null = null;
  let looseBounce: Hit | null = null;
  const tryPoints = [{ idx: -1, run: 0, toTarget: 0, x: last.x, y: last.y }, ...cands];
  let coarseTried = 0;
  let fineTried = 0;
  const cap = straight ? 20 : 40;
  for (const c of tryPoints) {
    // marginaali: pieni lisäkävely puhtaaseen suoraan heittoon on parempi
    // kuin niukasti aikaisempi kimmoke
    if (straight && c.run + winMarginPx >= straight.run) break;
    if (coarseTried++ >= cap) break;
    const coarse = solveBounceToTarget(mask, w, h, c.x, c.y, tx, ty, type, upp, true);
    if (!coarse) continue;
    if (coarse.missPx <= tightPx * 2 && fineTried < 3) {
      fineTried++;
      const fine = solveBounceToTarget(mask, w, h, c.x, c.y, tx, ty, type, upp) ?? coarse;
      if (fine.missPx <= tightPx) {
        tightBounce = { idx: c.idx, sol: fine };
        break;
      }
      if (!looseBounce) looseBounce = { idx: c.idx, sol: fine };
    } else if (!looseBounce) {
      looseBounce = { idx: c.idx, sol: coarse };
    }
  }

  // valinta: tarkka kimmo (selvästi aikaisin) > suora (osuu tarkasti) > epätarkka kimmo
  const chosen: { idx: number; sol: Solution | null } | null =
    tightBounce ?? (straight ? { idx: straight.idx, sol: null } : looseBounce);
  if (!chosen) return null;

  let added: Pt[] = [];
  if (chosen.idx >= 0) {
    added = pathTo(chosen.idx);
    if (added.length === 0) return null;
  }
  const utility: UtilityThrow = chosen.sol
    ? { type, x: chosen.sol.landing.x, y: chosen.sol.landing.y, bounce: { path: chosen.sol.path, flightTime: chosen.sol.flightTime } }
    : direct;
  return { added, utility };
}
