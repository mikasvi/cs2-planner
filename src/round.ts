import { DamageEvent, Death, deathsFrom, duelDamage, hpAt } from './damage';
import { DuelResult, duelKey, duelsFor } from './duel';
import { ResolvedPlan, resolveTriggers } from './sync';
import { Player } from './types';
import { ContactInterval } from './vision';

/**
 * Kierroksen ratkaisu vahinkoineen ja kaatumisineen.
 *
 * HP kulkee kierroksen läpi: HE, molotov ja kaksintaistelujen osumat
 * vähentävät sitä, ja kaksintaistelu alkaa sillä HP:lla, joka pelaajalla on
 * kohtaamisen alkaessa. Kaatuminen (HP nollaan) muuttaa kierrosta: kaatunut
 * pysähtyy, ei enää näe eikä näy eikä heitä, ja häntä odottavat liipaisimet
 * laukeavat kaatumishetkellä. Nämä taas muuttavat kohtaamisia, heittoja ja
 * siten vahinkoja. Siksi kierros lasketaan uudelleen edellisen kierroksen
 * vahingoilla ja kaatumisilla, kunnes ne vakiintuvat.
 */
export interface RoundResult {
  /** Liipaisimet ratkaistuna; pelaajilla on `diesAt`. */
  plan: ResolvedPlan;
  intervals: ContactInterval[];
  duels: DuelResult[];
  /** Kaikki vahingot aikajärjestyksessä. */
  damage: DamageEvent[];
  /** Pelaajan id → kaatumishetki. */
  deaths: Map<string, number>;
  /** Pelaajan id → kaatuminen tappavine osumineen. */
  deathInfo: Map<string, Death>;
  /** Kuinka monta kierrosta laskettiin. */
  passes: number;
  /**
   * Ensimmäinen kierros ilman kaatumisia: kaikki mahdolliset kohtaamiset ja
   * heittojen vahingot. Kierroksen Monte Carlo (roundOdds.ts) arpoo näistä.
   */
  base: { players: Player[]; intervals: ContactInterval[]; environment: DamageEvent[] };
}

/** Ratkaisukierrosten enimmäismäärä. */
export const MAX_ROUND_PASSES = 6;

/** Kaatumisen syy vakauden vertailuun: kaksintaistelu tai heitto. */
const causeKey = (d: Death) => d.blow.duelKey ?? `${d.blow.source}:${d.blow.byId}`;

export function resolveRound(
  players: Player[],
  unitsPerPixel: number,
  intervalsFor: (simPlayers: Player[]) => ContactInterval[],
  environmentFor: (simPlayers: Player[]) => DamageEvent[] = () => [],
): RoundResult {
  let deaths = new Map<string, Death>();
  let prevDuelDamage: DamageEvent[] = [];
  let prevTotals = new Map<string, number>();
  /** Kohtaamisen pisin havaittu loppu: tappavan kohtaamisen näköyhteys päättyy kaatumiseen. */
  const ends = new Map<string, number>();
  let result: RoundResult | null = null;
  let base: RoundResult['base'] | null = null;

  for (let pass = 1; pass <= MAX_ROUND_PASSES; pass++) {
    const withDeaths = players.map(p => {
      const d = deaths.get(p.id);
      return d ? { ...p, diesAt: d.at } : p;
    });
    const plan = resolveTriggers(withDeaths, unitsPerPixel);
    const intervals = intervalsFor(plan.players);
    const env = environmentFor(plan.players);
    if (!base) base = { players: plan.players, intervals, environment: env };

    // HP kohtaamisen alussa: tämän kierroksen heitot + edellisen kierroksen osumat
    const known = [...env, ...prevDuelDamage];
    const hpOf = (id: string, t: number) => hpAt(known, id, t, true);

    // Tappava kohtaaminen lasketaan alkuperäisellä pituudellaan, muuten
    // kaatumiseen katkaistu väli muuttaisi oman tuloksensa (ja kierros heiluisi).
    const killKeys = new Set([...deaths.values()].map(d => d.blow.duelKey).filter(Boolean));
    const duelIntervals = intervals.map(iv => {
      const k = duelKey(iv);
      const prev = ends.get(k);
      return killKeys.has(k) && prev !== undefined && prev > iv.end ? { ...iv, end: prev } : iv;
    });
    for (const iv of duelIntervals) ends.set(duelKey(iv), Math.max(ends.get(duelKey(iv)) ?? 0, iv.end));

    const duels = duelsFor(plan.players, duelIntervals, unitsPerPixel, hpOf);
    const dDamage = duelDamage(duels, plan.players, duelKey);
    const damage = [...env, ...dDamage].sort((a, b) => a.time - b.time);
    const next = deathsFrom(damage);

    const totals = new Map<string, number>();
    for (const d of damage) totals.set(d.playerId, (totals.get(d.playerId) ?? 0) + d.amount);

    result = {
      plan,
      intervals,
      duels,
      damage,
      deaths: new Map([...next].map(([id, d]) => [id, d.at])),
      deathInfo: next,
      passes: pass,
      base,
    };

    const stable =
      next.size === deaths.size &&
      [...next].every(([id, d]) => {
        const o = deaths.get(id);
        return !!o && Math.abs(o.at - d.at) < 1e-6 && causeKey(o) === causeKey(d);
      }) &&
      [...totals].every(([id, v]) => Math.abs((prevTotals.get(id) ?? 0) - v) < 0.5) &&
      [...prevTotals].every(([id]) => totals.has(id));
    if (stable) break;
    deaths = next;
    prevDuelDamage = dDamage;
    prevTotals = totals;
  }
  return result!;
}
