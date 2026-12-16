import { useMemo } from 'react';
import { DuelResult, describeDuel, killedAt, shotLinesAt } from '../duel';
import { resolveRound } from '../round';
import { routeEndTime, utilityEvents } from '../sim';
import { Sight3D } from '../sight3d';
import { resolveTriggers } from '../sync';
import { MapDef, Player, Team } from '../types';
import { fireExposures, resolveUtilityEvents } from '../utility';
import {
  FlashBlind,
  blindRemaining,
  contactIntervals,
  contactsAt,
  flashBlinds,
  fovConesAt,
} from '../vision';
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
  showVision: boolean;
  showFov: boolean;
  time: number;
  aimPreview: AimPreview | null;
  /** Tuodun demon kesto, jos se koskee tätä karttaa (pidentää aikajanaa). */
  demoDuration: number | null;
}

export const duelKey = (d: { ctId: string; tId: string; start: number }) => `${d.ctId}|${d.tId}|${d.start}`;

/**
 * Koko kierroksen simulaatio: liipaisimet, kohtaamiset, kaksintaistelut ja
 * kaatumiset (ks. round.ts) sekä niistä johdetut näkymät nykyhetkellä.
 * Kierroksen laskenta riippuu vain suunnitelmasta; ajasta riippuvat osat
 * lasketaan erikseen, joten toisto ei laske kierrosta uudelleen.
 */
export function useRoundSimulation(input: RoundSimulationInput) {
  const { players, map, mapVision, sight, showVision, showFov, time, aimPreview, demoDuration } = input;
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
   * Kierros kaatumisineen: kohtaamiset → kaksintaistelut → kaatumiset, ja
   * uudelleen kaatumiset huomioiden, kunnes ne vakiintuvat.
   */
  const round = useMemo(
    () =>
      resolveRound(players, upp, sim =>
        showVision && mapVision ? contactIntervals(sim, map, mapVision.mask, duration, undefined, sight) : [],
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
    return fovConesAt(ps, time, map, mapVision.mask).filter(c => !blinded[c.playerId]);
  }, [simPlayers, time, map, mapVision, showFov, aimPreview, blinded]);

  /** Kaksintaistelut kohtaamisen avaimella (ks. duelKey). */
  const duelByContact = useMemo(() => {
    const m = new Map<string, DuelResult>();
    for (const d of duels) m.set(duelKey(d), d);
    return m;
  }, [duels]);

  /** Laukaukset ja kaatuneet nykyhetkellä. */
  const shotLines = useMemo(() => shotLinesAt(duels, simPlayers, time, upp), [duels, simPlayers, time, upp]);
  const killed = useMemo(() => killedAt(duels, time), [duels, time]);

  /** Tappomerkit aikajanalle. */
  const kills = useMemo(
    () =>
      duels
        .filter((d): d is DuelResult & { winner: Team; killTime: number } => !!d.winner && d.killTime !== null)
        .map(d => ({
          time: d.killTime,
          team: d.winner,
          label: `${d.winner === 'CT' ? d.ctName : d.tName} → ${d.winner === 'CT' ? d.tName : d.ctName} · ${describeDuel(d)}`,
        })),
    [duels],
  );

  return {
    duration,
    plan,
    simPlayers,
    deaths: round.deaths,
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
