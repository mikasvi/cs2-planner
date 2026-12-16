import { pixelSpeed, throwFlightTime, UTILITIES } from './sim';
import { Player, SyncTrigger } from './types';

/** Reittipisteen liipaisimen tila ratkaisun jälkeen. */
export interface TriggerStatus {
  /** Liipaisuhetki sekunteina, tai null jos liipaisin on rikki. */
  firesAt: number | null;
  /** Lähtöhetki pisteestä (liipaisu + viive, aikaisintaan saapuminen). */
  departAt: number;
  /** Rikkinäisen liipaisimen syy (näytetään käyttäjälle). */
  issue?: string;
}

export interface ResolvedPlan {
  /**
   * Pelaajat, joiden `wait` on korvattu todellisella seisonta-ajalla.
   * Kaikki ajoitusfunktiot (stateAt, utilityEvents, …) toimivat näillä
   * sellaisenaan, joten liipaisimet huomioidaan kaikkialla.
   */
  players: Player[];
  /** Avain `${playerId}:${wpIndex}` → liipaisimen tila. */
  triggers: Map<string, TriggerStatus>;
}

export const triggerKey = (playerId: string, wpIndex: number) => `${playerId}:${wpIndex}`;

/**
 * Ratkaisee synkronointiliipaisimet: laskee jokaiselle reittipisteelle
 * saapumis- ja lähtöajan, kun pisteestä lähdetään vasta ehdon täytyttyä.
 *
 * Lähtö = max(saapuminen, liipaisu + viive). Jos pelaaja saapuu vasta
 * liipaisun jälkeen, hän jatkaa saman tien (viive kuluu jo matkalla).
 *
 * Liipaisimet voivat ketjuuntua (C odottaa B:tä, joka odottaa A:ta).
 * Kehässä (A odottaa B:tä ja B A:ta) kaikki kehän liipaisimet ohitetaan
 * ja merkitään rikkinäisiksi, jotta aikataulu on aina määritelty eikä
 * tulos riipu pelaajien järjestyksestä.
 */
export function resolveTriggers(players: Player[], unitsPerPixel: number): ResolvedPlan {
  // 1. kierros löytää kehät; 2. kierros laskee aikataulun kehän liipaisimet ohittaen
  const firstPass = schedulePass(players, unitsPerPixel, new Set());
  const pass = firstPass.cyclic.size > 0
    ? schedulePass(players, unitsPerPixel, firstPass.cyclic)
    : firstPass;
  const resolved = players.map(p => ({
    ...p,
    waypoints: p.waypoints.map((wp, i) => ({ ...wp, wait: Math.max(0, pass.depart(p, i) - pass.arrive(p, i)) })),
  }));
  return { players: resolved, triggers: pass.triggers };
}

const CYCLE_ISSUE = 'Liipaisimet odottavat toisiaan (kehä) – liipaisin ohitetaan';

function schedulePass(players: Player[], unitsPerPixel: number, ignored: Set<string>) {
  const byId = new Map(players.map(p => [p.id, p]));
  const departMemo = new Map<string, number>();
  /** Laskennassa olevat lähtöpisteet järjestyksessä (kehän tunnistukseen). */
  const stack: string[] = [];
  const triggers = new Map<string, TriggerStatus>();
  const cyclic = new Set<string>();

  function arrive(p: Player, i: number): number {
    if (i === 0) return 0;
    const a = p.waypoints[i - 1];
    const b = p.waypoints[i];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    return depart(p, i - 1) + dist / pixelSpeed(p.weapon, b.move, unitsPerPixel);
  }

  /** NaN = kehä (laskenta palasi pisteeseen, jonka lähtöä vielä lasketaan). */
  function depart(p: Player, i: number): number {
    const key = triggerKey(p.id, i);
    const memo = departMemo.get(key);
    if (memo !== undefined) return memo;
    const at = stack.indexOf(key);
    if (at >= 0) {
      // kaikki kehän liipaisimelliset pisteet merkitään
      for (const k of stack.slice(at)) if (hasTrigger(k)) cyclic.add(k);
      return NaN;
    }
    stack.push(key);

    const wp = p.waypoints[i];
    const arr = arrive(p, i);
    let result: number;
    if (Number.isNaN(arr)) {
      result = NaN;
    } else if (!wp.trigger) {
      result = arr + wp.wait;
    } else if (ignored.has(key)) {
      result = arr + wp.wait;
      triggers.set(key, { firesAt: null, departAt: result, issue: CYCLE_ISSUE });
    } else {
      const { time, issue } = triggerTime(wp.trigger, p.id);
      if (time === null || Number.isNaN(time)) {
        // rikki tai kehä: ohitetaan liipaisin, viive toimii tavallisena odotuksena
        result = arr + wp.wait;
        triggers.set(key, { firesAt: null, departAt: result, issue: issue ?? CYCLE_ISSUE });
      } else {
        result = Math.max(arr, time + wp.wait);
        triggers.set(key, { firesAt: time, departAt: result, ...(issue ? { issue } : {}) });
      }
    }

    stack.pop();
    if (!Number.isNaN(result)) departMemo.set(key, result);
    return result;
  }

  function hasTrigger(key: string): boolean {
    const sep = key.lastIndexOf(':');
    return !!byId.get(key.slice(0, sep))?.waypoints[Number(key.slice(sep + 1))]?.trigger;
  }

  function triggerTime(t: SyncTrigger, ownerId: string): { time: number | null; issue?: string } {
    if (t.kind === 'time') return { time: Math.max(0, t.at) };
    const q = byId.get(t.playerId);
    if (!q) return { time: null, issue: 'Liipaisimen pelaajaa ei enää ole' };
    const wp = q.waypoints[t.wpIndex];
    if (!wp) return { time: null, issue: `${q.name}: liipaisimen pistettä ei enää ole` };
    /** Kaatunut ei saavu eikä heitä: liipaisin laukeaa kaatumishetkellä (reagointi kaatumiseen). */
    const unlessDead = (at: number, happens: number): { time: number; issue?: string } =>
      q.diesAt !== undefined && happens > q.diesAt
        ? { time: q.diesAt, issue: `${q.name} kaatuu ennen tätä (${q.diesAt.toFixed(1)} s) – liipaisin laukeaa kaatumishetkellä` }
        : { time: at };
    if (t.kind === 'arrive') {
      if (q.id === ownerId) return { time: null, issue: 'Pelaaja ei voi odottaa omaa saapumistaan' };
      const at = arrive(q, t.wpIndex);
      return unlessDead(at, at);
    }
    if (!wp.utility) return { time: null, issue: `${q.name}: pisteestä ${t.wpIndex} ei lähde heittoa` };
    // heitto lähtee pisteelle saavuttaessa (ks. utilityEvents)
    const thrown = arrive(q, t.wpIndex);
    return unlessDead(thrown + throwFlightTime(wp, wp.utility, unitsPerPixel), thrown);
  }

  // lasketaan kaikki pisteet, jotta kehät löytyvät
  for (const p of players) p.waypoints.forEach((_, i) => depart(p, i));
  return { arrive, depart, triggers, cyclic };
}

/** Liipaisimen lyhyt kuvaus käyttöliittymään, esim. "T1 saapuu pisteeseen 3". */
export function describeTrigger(t: SyncTrigger, players: Player[]): string {
  if (t.kind === 'time') return `kello ${t.at.toFixed(1)} s`;
  const q = players.find(p => p.id === t.playerId);
  const name = q?.name ?? '?';
  if (t.kind === 'arrive') return `${name} saapuu pisteeseen ${t.wpIndex}`;
  const u = q?.waypoints[t.wpIndex]?.utility;
  return `${name}: ${u ? UTILITIES[u.type].label.toLowerCase() : 'heitto'} laskeutuu`;
}
