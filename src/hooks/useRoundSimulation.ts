import { useMemo } from 'react';
import { MAX_HP, damageSummary, describeBlow, environmentDamage, hpAt } from '../damage';
import { DuelResult, duelKey, shotLinesAt } from '../duel';
import { resolveRound } from '../round';
import { roundOdds } from '../roundOdds';
import { routeEndTime, utilityEvents } from '../sim';
import { Sight3D } from '../sight3d';
import { resolveTriggers } from '../sync';
import { MapDef, Player } from '../types';
import { fireExposures, resolveUtilityEvents } from '../utility';
import { FlashBlind, blindRemaining, contactIntervals, contactsAt, flashBlinds, fovConesAt } from '../vision';
import { MapVision } from './useMapData';

/** CS2-kierroksen pituus sekunteina; aikajanan vähimmäiskesto. */
export const ROUND_TIME = 115;

/** Katsomissuunnan raahauksen esikatselu (vain näkökartioille). */
export interface AimPreview {
  playerId: string;
  wpIndex: number;
  angle: number;
}

export interface RoundSimulationInput {
  /** Suunnitelman pelaajat (muokattavat, ilman simulaation tuloksia). */
  players: Player[];
  map: MapDef;
  mapVision: MapVision | null;
  sight: Sight3D | undefined;
  /** Geometria on nav-verkosta päätelty arvio (vaikuttaa näkökartioihin, ks. fovConesAt). */
  navApprox: boolean;
  showVision: boolean;
  showFov: boolean;
  time: number;
  aimPreview: AimPreview | null;
  /** Tuodun demon kesto, jos se koskee tätä karttaa (pidentää aikajanaa). */
  demoDuration: number | null;
}


/**
 * Koko kierroksen simulaatio: liipaisimet, kohtaamiset, kaksintaistelut ja
 * kaatumiset (ks. round.ts) sekä niistä johdetut näkymät nykyhetkellä.
 * Kierroksen laskenta riippuu vain suunnitelmasta; ajasta riippuvat osat
 * lasketaan erikseen, joten toisto ei laske kierrosta uudelleen.
 */
export function useRoundSimulation(input: RoundSimulationInput) {
  const { players, map, mapVision, sight, navApprox, showVision, showFov, time, aimPreview, demoDuration } = input;
  const upp = map.unitsPerPixel;

  const basePlan = useMemo(() => resolveTriggers(players, upp), [players, upp]);

  /** Kierroksen pituus ilman kaatumisia (kaatumiset vain lyhentävät). */
  const duration = useMemo(() => {
    let end = ROUND_TIME;
    for (const p of basePlan.players) {
      end = Math.max(end, routeEndTime(p, upp));
      for (const ev of utilityEvents(p, upp)) end = Math.max(end, ev.endTime);
    }
    if (demoDuration !== null) end = Math.max(end, demoDuration);
    return end;
  }, [basePlan, upp, demoDuration]);

  /**
   * Kierros vahinkoineen ja kaatumisineen: kohtaamiset → kaksintaistelut,
   * HE ja tuli → HP → kaatumiset, ja uudelleen kaatumiset huomioiden,
   * kunnes ne vakiintuvat (ks. round.ts).
   */
  const round = useMemo(
    () =>
      resolveRound(
        players,
        upp,
        sim => (showVision && mapVision ? contactIntervals(sim, map, mapVision.mask, duration, undefined, sight) : []),
        sim => (mapVision ? environmentDamage(sim, map, mapVision.mask, resolveUtilityEvents(sim, upp), sight) : []),
      ),
    [players, upp, map, mapVision, duration, showVision, sight],
  );
  const plan = round.plan;
  const simPlayers = plan.players;
  const contactIvs = round.intervals;
  const duels = round.duels;

  /** Näköyhteydet nykyhetkellä (piirretään kartalle). */
  const contacts = useMemo(() => {
    if (!showVision || !mapVision) return [];
    return contactsAt(simPlayers, time, map, mapVision.mask, sight);
  }, [simPlayers, time, map, mapVision, showVision, sight]);

  /** Heitot realistisin säännöin (sytyttimet, ilmaräjähdykset, savun sammuttamat molotovit). */
  const utilities = useMemo(() => resolveUtilityEvents(simPlayers, upp), [simPlayers, upp]);

  /** Flashien sokaisut koko kierrokselta (vaatii seinämaskin näköyhteyteen). */
  const blinds = useMemo<FlashBlind[]>(
    () => (mapVision ? flashBlinds(simPlayers, map, mapVision.mask, utilities, sight) : []),
    [simPlayers, map, mapVision, utilities, sight],
  );

  /** Jäljellä oleva sokaisu pelaajittain nykyhetkellä. */
  const blinded = useMemo(() => {
    const out: Record<string, number> = {};
    for (const p of simPlayers) {
      const rem = blindRemaining(blinds, p.id, time);
      if (rem > 0) out[p.id] = rem;
    }
    return out;
  }, [simPlayers, blinds, time]);

  /** Milloin pelaajat kulkevat tai seisovat palavassa molotovissa. */
  const fires = useMemo(() => fireExposures(simPlayers, utilities, upp), [simPlayers, utilities, upp]);

  /** Flashit räjähdyksittäin: kuka heitti ja ketkä sokaistuivat (myös ne, jotka eivät sokaisseet ketään). */
  const flashGroups = useMemo(
    () =>
      utilities
        .filter(u => u.type === 'flash')
        .map(u => ({
          key: `${u.playerId}:${u.wpIndex}`,
          popTime: u.landTime,
          flasherName: u.playerName,
          victims: blinds.filter(b => b.flasherId === u.playerId && b.wpIndex === u.wpIndex),
        }))
        .sort((a, b) => a.popTime - b.popTime),
    [utilities, blinds],
  );

  /** Näkökartiot nykyhetkellä; raahauksen esikatselu huomioidaan. */
  const fovCones = useMemo(() => {
    if (!showFov || !mapVision) return [];
    const ps = aimPreview
      ? simPlayers.map(p =>
          p.id === aimPreview.playerId
            ? {
                ...p,
                waypoints: p.waypoints.map((wp, i) => (i === aimPreview.wpIndex ? { ...wp, aim: aimPreview.angle } : wp)),
              }
            : p,
        )
      : simPlayers;
    // sokaistu pelaaja ei näe mitään: kartiota ei piirretä
    return fovConesAt(ps, time, map, mapVision.mask, sight, navApprox).filter(c => !blinded[c.playerId]);
  }, [simPlayers, time, map, mapVision, showFov, aimPreview, blinded, sight, navApprox]);

  /** Kaksintaistelut kohtaamisen avaimella (ks. duelKey). */
  const duelByContact = useMemo(() => {
    const m = new Map<string, DuelResult>();
    for (const d of duels) m.set(duelKey(d), d);
    return m;
  }, [duels]);

  /** Laukaukset nykyhetkellä. */
  const shotLines = useMemo(() => shotLinesAt(duels, simPlayers, time, upp), [duels, simPlayers, time, upp]);

  /** Kaatuneet nykyhetkellä (laukaus, HE tai tuli). */
  const killed = useMemo(
    () => new Set([...round.deaths].filter(([, at]) => at <= time).map(([id]) => id)),
    [round.deaths, time],
  );

  /** Vahinkoa ottaneiden elossa olevien HP nykyhetkellä. */
  const hp = useMemo(() => {
    const out: Record<string, number> = {};
    for (const p of simPlayers) {
      const h = hpAt(round.damage, p.id, time);
      if (h < MAX_HP && h > 0) out[p.id] = h;
    }
    return out;
  }, [simPlayers, round.damage, time]);

  /** Tappomerkit aikajanalle: tappajan joukkueen värillä. */
  const kills = useMemo(() => {
    const names = new Map(simPlayers.map(p => [p.id, p.name]));
    return [...round.deathInfo].map(([id, d]) => ({
      time: d.at,
      team: d.blow.byTeam,
      label: `${names.get(id) ?? id} kaatuu: ${describeBlow(d.blow)}`,
    }));
  }, [round.deathInfo, simPlayers]);

  /** Pelaajakohtaiset vahingot listattaviksi (tulen tikit yhdistetty). */
  const damageFor = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof damageSummary>>();
    return (id: string) => {
      let v = cache.get(id);
      if (!v) cache.set(id, (v = damageSummary(round.damage, id)));
      return v;
    };
  }, [round.damage]);

  /** Loppukierroksen HP (kaatunut = 0). */
  const finalHp = useMemo(() => {
    const out = new Map<string, number>();
    for (const p of simPlayers) out.set(p.id, hpAt(round.damage, p.id, Infinity));
    return out;
  }, [simPlayers, round.damage]);

  /** Kierroksen voittotodennäköisyys (Monte Carlo, ks. roundOdds.ts); vaatii kohtaamiset. */
  const odds = useMemo(() => {
    const b = round.base;
    if (b.intervals.length === 0 || !b.players.some(p => p.team === 'CT') || !b.players.some(p => p.team === 'T')) {
      return null;
    }
    return roundOdds(b.players, b.intervals, b.environment, upp);
  }, [round.base, upp]);

  return {
    duration,
    plan,
    odds,
    simPlayers,
    deaths: round.deaths,
    deathInfo: round.deathInfo,
    damageFor,
    finalHp,
    hp,
    contactIvs,
    contacts,
    utilities,
    blinded,
    fires,
    flashGroups,
    fovCones,
    duelByContact,
    shotLines,
    killed,
    kills,
  };
}

export type RoundSimulation = ReturnType<typeof useRoundSimulation>;
