import { bouncePositionAt } from './bounce';
import { UTILITIES, UtilityEvent, stateAt, utilityEvents } from './sim';
import { Player, Team } from './types';

/**
 * Kranaattien sytyttimet (CS2): flash ja HE räjähtävät kiinteän ajan
 * kuluttua heitosta, vaikka olisivat vielä ilmassa. Molotov syttyy
 * osuessaan maahan, mutta jos lento kestää yli 2 s, se räjähtää ilmassa
 * eikä jätä tulta.
 */
export const FLASH_FUSE_SEC = 1.6;
export const HE_FUSE_SEC = 1.6;
export const MOLOTOV_AIRBURST_SEC = 2.0;

/** Heitto ratkaistuna: räjähdyshetki ja -paikka sekä utilityjen keskinäiset vaikutukset. */
export interface ResolvedUtility extends UtilityEvent {
  playerId: string;
  playerName: string;
  team: Team;
  /** Räjähti ilmassa ennen laskeutumista (flash/HE: sytytin, molotov: ei tulta). */
  airburst: boolean;
  /** Molotov sammui savuun tällä hetkellä (endTime on jo lyhennetty). */
  extinguishedAt?: number;
}

/** Kranaatin sijainti `elapsed` sekuntia heitosta. */
function positionInFlight(ev: UtilityEvent, elapsed: number): { x: number; y: number } {
  if (ev.bouncePath) return bouncePositionAt(ev.bouncePath, elapsed);
  const flight = ev.landTime - ev.throwTime;
  const f = flight <= 0 ? 1 : Math.min(1, elapsed / flight);
  return { x: ev.from.x + (ev.to.x - ev.from.x) * f, y: ev.from.y + (ev.to.y - ev.from.y) * f };
}

/**
 * Kaikkien pelaajien heitot realistisin säännöin:
 * - flash ja HE räjähtävät sytyttimen mukaan (tarvittaessa ilmassa)
 * - liian pitkään lentävä molotov räjähtää ilmassa ilman tulta
 * - savu sammuttaa molotovin, jonka kanssa se on päällekkäin: palava tuli
 *   sammuu savun laskeutuessa, ja savuun heitetty molotov ei syty lainkaan
 */
export function resolveUtilityEvents(players: Player[], unitsPerPixel: number): ResolvedUtility[] {
  const events: ResolvedUtility[] = players.flatMap(p =>
    utilityEvents(p, unitsPerPixel).map(ev => {
      const base = { ...ev, playerId: p.id, playerName: p.name, team: p.team, airburst: false };
      const flight = ev.landTime - ev.throwTime;
      const fuse = ev.type === 'flash' ? FLASH_FUSE_SEC : ev.type === 'he' ? HE_FUSE_SEC : null;
      if (fuse !== null && flight > fuse) {
        const at = ev.throwTime + fuse;
        return { ...base, to: positionInFlight(ev, fuse), landTime: at, endTime: at + UTILITIES[ev.type].durationSec, airburst: true };
      }
      if (ev.type === 'molotov' && flight > MOLOTOV_AIRBURST_SEC) {
        const at = ev.throwTime + MOLOTOV_AIRBURST_SEC;
        return { ...base, to: positionInFlight(ev, MOLOTOV_AIRBURST_SEC), landTime: at, endTime: at, airburst: true };
      }
      return base;
    }),
  );

  const smokeR = UTILITIES.smoke.radiusUnits / unitsPerPixel;
  const fireR = UTILITIES.molotov.radiusUnits / unitsPerPixel;
  const smokes = events.filter(e => e.type === 'smoke');
  for (const fire of events) {
    if (fire.type !== 'molotov' || fire.airburst) continue;
    for (const smoke of smokes) {
      // sammuminen vaatii selvän päällekkäisyyden (puolet tulesta savun sisällä)
      if (Math.hypot(fire.to.x - smoke.to.x, fire.to.y - smoke.to.y) > smokeR + fireR * 0.5) continue;
      let at: number | null = null;
      if (smoke.landTime <= fire.landTime && fire.landTime < smoke.endTime) at = fire.landTime;
      else if (fire.landTime < smoke.landTime && smoke.landTime < fire.endTime) at = smoke.landTime;
      if (at !== null && (fire.extinguishedAt === undefined || at < fire.extinguishedAt)) {
        fire.extinguishedAt = at;
        fire.endTime = at;
      }
    }
  }
  return events;
}

export interface FireExposure {
  playerId: string;
  /** Molotovin heittäjä. */
  ownerName: string;
  start: number;
  end: number;
}

/** Näyteväli palavassa molotovissa olon tunnistamiseen. */
const FIRE_STEP_SEC = 0.05;

/**
 * Milloin pelaajat ovat palavan molotovin alueella. Molotov tekee CS2:ssa
 * vahinkoa noin 40 hp/s, joten jo sekunti tulessa on vakava virhe.
 */
export function fireExposures(
  players: Player[], events: ResolvedUtility[], unitsPerPixel: number,
): FireExposure[] {
  const fireR = UTILITIES.molotov.radiusUnits / unitsPerPixel;
  const out: FireExposure[] = [];
  for (const fire of events) {
    if (fire.type !== 'molotov' || fire.endTime <= fire.landTime) continue;
    for (const p of players) {
      if (p.waypoints.length === 0) continue;
      // koko palamisaika tarkistetaan: myös reitin lopussa seisova voi jäädä tuleen
      let open: number | null = null;
      for (let t = fire.landTime; t < fire.endTime; t += FIRE_STEP_SEC) {
        const s = stateAt(p, t, unitsPerPixel);
        const inside = !!s && Math.hypot(s.x - fire.to.x, s.y - fire.to.y) < fireR;
        if (inside && open === null) open = t;
        if (!inside && open !== null) {
          out.push({ playerId: p.id, ownerName: fire.playerName, start: open, end: t });
          open = null;
        }
      }
      if (open !== null) out.push({ playerId: p.id, ownerName: fire.playerName, start: open, end: fire.endTime });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
