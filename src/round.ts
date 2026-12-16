import { DuelResult, duelsFor } from './duel';
import { ResolvedPlan, resolveTriggers } from './sync';
import { Player } from './types';
import { ContactInterval } from './vision';

/**
 * Kierroksen ratkaisu kaatumisineen.
 *
 * Kaatuminen muuttaa kierrosta: kaatunut pysähtyy, ei enää näe eikä näy
 * eikä heitä, ja häntä odottavat liipaisimet laukeavat kaatumishetkellä.
 * Nämä taas muuttavat kohtaamisia ja siten kaatumisia. Siksi kierros
 * lasketaan uudelleen kaatumisaikojen kanssa, kunnes ne vakiintuvat
 * (yleensä toinen kierros vain vahvistaa ensimmäisen).
 */
export interface RoundResult {
  /** Liipaisimet ratkaistuna; pelaajilla on `diesAt`. */
  plan: ResolvedPlan;
  intervals: ContactInterval[];
  duels: DuelResult[];
  /** Pelaajan id → kaatumishetki. */
  deaths: Map<string, number>;
  /** Kuinka monta kierrosta laskettiin. */
  passes: number;
}

interface Death {
  at: number;
  /** Kohtaaminen, jossa pelaaja kaatui. */
  key: string;
}

const pairKey = (iv: { ctId: string; tId: string; start: number }) => `${iv.ctId}|${iv.tId}|${iv.start}`;

/** Ratkaisukierrosten enimmäismäärä. */
export const MAX_ROUND_PASSES = 4;

export function resolveRound(
  players: Player[],
  unitsPerPixel: number,
  intervalsFor: (simPlayers: Player[]) => ContactInterval[],
): RoundResult {
  let deaths = new Map<string, Death>();
  /** Kohtaamisen pisin havaittu loppu: tappavan kohtaamisen näköyhteys päättyy kaatumiseen. */
  const ends = new Map<string, number>();
  let result: RoundResult | null = null;

  for (let pass = 1; pass <= MAX_ROUND_PASSES; pass++) {
    const withDeaths = players.map(p => {
      const d = deaths.get(p.id);
      return d ? { ...p, diesAt: d.at } : p;
    });
    const plan = resolveTriggers(withDeaths, unitsPerPixel);
    const intervals = intervalsFor(plan.players);

    // Tappava kohtaaminen lasketaan alkuperäisellä pituudellaan, muuten
    // kaatumiseen katkaistu väli muuttaisi oman tuloksensa (ja kierros heiluisi).
    const killKeys = new Set([...deaths.values()].map(d => d.key));
    const duelIntervals = intervals.map(iv => {
      const k = pairKey(iv);
      const prev = ends.get(k);
      return killKeys.has(k) && prev !== undefined && prev > iv.end ? { ...iv, end: prev } : iv;
    });
    for (const iv of duelIntervals) ends.set(pairKey(iv), Math.max(ends.get(pairKey(iv)) ?? 0, iv.end));

    const duels = duelsFor(plan.players, duelIntervals, unitsPerPixel);
    const next = new Map<string, Death>();
    for (const d of duels) {
      if (!d.winner || d.killTime === null) continue;
      const victim = d.winner === 'CT' ? d.tId : d.ctId;
      const prev = next.get(victim);
      if (!prev || d.killTime < prev.at) next.set(victim, { at: d.killTime, key: pairKey(d) });
    }

    result = {
      plan,
      intervals,
      duels,
      deaths: new Map([...next].map(([id, d]) => [id, d.at])),
      passes: pass,
    };
    const stable =
      next.size === deaths.size &&
      [...next].every(([id, d]) => {
        const o = deaths.get(id);
        return !!o && Math.abs(o.at - d.at) < 1e-6 && o.key === d.key;
      });
    if (stable) break;
    deaths = next;
  }
  return result!;
}
