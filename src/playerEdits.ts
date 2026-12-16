/**
 * Suunnitelman muokkaukset puhtaina funktioina: jokainen ottaa pelaajalistan
 * ja palauttaa uuden (alkuperäinen ei muutu), joten ne sopivat suoraan
 * kumoamishistorian päivittäjiksi: `setPlayers(ps => setWait(ps, id, 2, 1.5))`.
 */
import { ArmorLevel, MoveModeId, Player, SkillLevel, SyncTrigger, UtilityThrow, Waypoint } from './types';

/** Uusi reittipiste (juoksu, ei odotusta). */
export const newWaypoint = (x: number, y: number): Waypoint => ({ x, y, wait: 0, move: 'run' });

export function updatePlayer(ps: Player[], id: string, fn: (p: Player) => Player): Player[] {
  return ps.map(p => (p.id === id ? fn(p) : p));
}

export function updateWaypoint(ps: Player[], id: string, idx: number, fn: (wp: Waypoint) => Waypoint): Player[] {
  return updatePlayer(ps, id, p => ({ ...p, waypoints: p.waypoints.map((wp, i) => (i === idx ? fn(wp) : wp)) }));
}

/** Lisää pisteet reitin loppuun; heitto (jos annettu) lähtee viimeisestä pisteestä. */
export function appendWaypoints(
  ps: Player[], id: string, points: { x: number; y: number }[], utility?: UtilityThrow,
): Player[] {
  return updatePlayer(ps, id, p => {
    const wps = [...p.waypoints, ...points.map(pt => newWaypoint(pt.x, pt.y))];
    if (utility) wps[wps.length - 1] = { ...wps[wps.length - 1], utility };
    return { ...p, waypoints: wps };
  });
}

/** Poistaa viimeisen pisteen (lähtöpiste säilyy). */
export function removeLastWaypoint(ps: Player[], id: string): Player[] {
  return updatePlayer(ps, id, p => (p.waypoints.length > 1 ? { ...p, waypoints: p.waypoints.slice(0, -1) } : p));
}

/** Tyhjentää reitin lähtöpistettä lukuun ottamatta. */
export function clearRoute(ps: Player[], id: string): Player[] {
  return updatePlayer(ps, id, p => ({ ...p, waypoints: p.waypoints.slice(0, 1) }));
}

export function setUtility(ps: Player[], id: string, idx: number, utility: UtilityThrow | undefined): Player[] {
  return updateWaypoint(ps, id, idx, wp => {
    const { utility: _old, ...rest } = wp;
    return utility ? { ...rest, utility } : rest;
  });
}

export function setWait(ps: Player[], id: string, idx: number, wait: number): Player[] {
  return updateWaypoint(ps, id, idx, wp => ({ ...wp, wait: Math.max(0, wait) }));
}

export function setMove(ps: Player[], id: string, idx: number, move: MoveModeId): Player[] {
  return updateWaypoint(ps, id, idx, wp => ({ ...wp, move }));
}

/** Katsomissuunta; undefined = takaisin automaattiseen (tulosuunta). */
export function setAim(ps: Player[], id: string, idx: number, angle: number | undefined): Player[] {
  return updateWaypoint(ps, id, idx, wp => {
    const { aim: _old, ...rest } = wp;
    return angle === undefined ? rest : { ...rest, aim: angle };
  });
}

/** Lähtöehto; undefined poistaa sen. */
export function setTrigger(ps: Player[], id: string, idx: number, trigger: SyncTrigger | undefined): Player[] {
  return updateWaypoint(ps, id, idx, wp => {
    const { trigger: _old, ...rest } = wp;
    return trigger ? { ...rest, trigger } : rest;
  });
}

/** Siirtää pisteen; mahdollinen heitto (kohde ja kimmorata) siirtyy mukana. */
export function moveWaypoint(ps: Player[], id: string, idx: number, x: number, y: number): Player[] {
  return updateWaypoint(ps, id, idx, wp => {
    const dx = x - wp.x;
    const dy = y - wp.y;
    const moved: Waypoint = { ...wp, x, y };
    if (wp.utility) {
      const u = wp.utility;
      moved.utility = {
        ...u,
        x: u.x + dx,
        y: u.y + dy,
        bounce: u.bounce
          ? { ...u.bounce, path: u.bounce.path.map(pt => ({ ...pt, x: pt.x + dx, y: pt.y + dy })) }
          : undefined,
      };
    }
    return moved;
  });
}

/** Kaksintaistelun asetukset; oletusarvoja (tavallinen, liivi + kypärä) ei tallenneta. */
export function setDuelSetting(
  ps: Player[], id: string, patch: { skill?: SkillLevel; armor?: ArmorLevel },
): Player[] {
  return updatePlayer(ps, id, p => {
    const next = { ...p, ...patch };
    if (next.skill === 'avg') delete next.skill;
    if (next.armor === 'full') delete next.armor;
    return next;
  });
}
