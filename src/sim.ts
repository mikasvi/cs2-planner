import { BouncePathPoint, MoveModeId, Player, UtilityThrow, UtilityType, WeaponId } from './types';

/**
 * CS2:n maksimijuoksunopeudet ase kädessä (peliyksikköä/s).
 * Lähde: pelin asedata; samat arvot kuin CS:GO:ssa.
 */
export const WEAPONS: Record<WeaponId, { label: string; speed: number }> = {
  knife: { label: 'Veitsi', speed: 250 },
  pistol: { label: 'Pistooli', speed: 240 },
  smg: { label: 'SMG (MP9)', speed: 240 },
  m4: { label: 'M4A4 / M4A1-S', speed: 225 },
  ak: { label: 'AK-47', speed: 215 },
  awp: { label: 'AWP', speed: 200 },
};

/** Liikkumistavan nopeuskerroin (kävely = shift, 52 %; kyykky 34 %). */
export const MOVE_MODES: Record<MoveModeId, { label: string; mult: number }> = {
  run: { label: 'Juoksu', mult: 1 },
  walk: { label: 'Kävely', mult: 0.52 },
  crouch: { label: 'Kyykky', mult: 0.34 },
};

/**
 * Juoksuaskelten kuuluvuusetäisyys peliyksikköinä. Yhteisön mittauksissa
 * arvot vaihtelevat ~800–1100 yksikön välillä pinnasta riippuen; 1100 on
 * yleisimmin siteerattu maksimi. Kävely (shift) ja kyykky eivät tuota
 * askelääniä lainkaan, joten kuuluvuus koskee vain juoksua.
 */
export const FOOTSTEP_AUDIBLE_UNITS = 1100;

/**
 * Utilityjen vaikutusalueet ja kestot. Savun säde (144 u) ja kestot ovat
 * pelin arvoja (CS2-savu ~20 s, molotov 7 s). Flashin ja HE:n "säde" on
 * viitteellinen visualisointi: flashin sokaisu riippuu katsesuunnasta ja
 * HE:n vahinko putoaa etäisyyden mukana.
 */
export const UTILITIES: Record<
  UtilityType,
  { label: string; color: string; radiusUnits: number; durationSec: number }
> = {
  smoke: { label: 'Savu', color: '#c8cfdb', radiusUnits: 144, durationSec: 20 },
  molotov: { label: 'Molotov', color: '#e8734b', radiusUnits: 130, durationSec: 7 },
  flash: { label: 'Flash', color: '#ffffff', radiusUnits: 180, durationSec: 2 },
  he: { label: 'HE', color: '#e85a5a', radiusUnits: 160, durationSec: 1 },
};

/**
 * Kranaatin lentoajan likiarvo: kiinteä lähtöviive + matka vakionopeudella.
 * Todellinen lentorata on kaari ja riippuu heittokulmasta; tämä osuu
 * tyypillisiin lineup-heittoihin (~2 s keskipitkällä matkalla).
 */
const THROW_FLIGHT_BASE_SEC = 0.4;
const THROW_SPEED_UNITS_PER_SEC = 800;

export interface UtilityEvent {
  type: UtilityType;
  from: { x: number; y: number };
  to: { x: number; y: number };
  throwTime: number;
  landTime: number;
  endTime: number;
  /** Kimmoheiton simuloitu rata; suorassa heitossa undefined. */
  bouncePath?: BouncePathPoint[];
  /** Reittipiste, josta heitto lähtee. */
  wpIndex: number;
}

/** Heiton lentoaika: kimmoheitossa simulaatiosta, muuten matkasta. */
export function throwFlightTime(
  from: { x: number; y: number },
  u: UtilityThrow,
  unitsPerPixel: number,
): number {
  return u.bounce
    ? u.bounce.flightTime
    : THROW_FLIGHT_BASE_SEC +
        (Math.hypot(u.x - from.x, u.y - from.y) * unitsPerPixel) / THROW_SPEED_UNITS_PER_SEC;
}

/** Pelaajan kaikki heitot aikataulutettuina: heitto lähtee pisteelle saavuttaessa. */
export function utilityEvents(p: Player, unitsPerPixel: number): UtilityEvent[] {
  if (p.waypoints.length === 0) return [];
  const schedule = buildSchedule(p, unitsPerPixel);
  const events: UtilityEvent[] = [];
  p.waypoints.forEach((wp, i) => {
    const u = wp.utility;
    if (!u) return;
    const throwTime = schedule[i].arrive;
    // kaatunut ei heitä
    if (!aliveAt(p, throwTime)) return;
    const landTime = throwTime + throwFlightTime(wp, u, unitsPerPixel);
    events.push({
      type: u.type,
      from: { x: wp.x, y: wp.y },
      to: { x: u.x, y: u.y },
      throwTime,
      landTime,
      endTime: landTime + UTILITIES[u.type].durationSec,
      bouncePath: u.bounce?.path,
      wpIndex: i,
    });
  });
  return events;
}

interface ScheduleEntry {
  arrive: number;
  depart: number;
}

/** Nopeus kuvapikseleinä sekunnissa. */
export function pixelSpeed(weapon: WeaponId, move: MoveModeId, unitsPerPixel: number): number {
  return (WEAPONS[weapon].speed * MOVE_MODES[move].mult) / unitsPerPixel;
}

/**
 * Laskee jokaiselle reittipisteelle saapumis- ja lähtöajan. Nopeus ei
 * mallinna kiihdytystä tai porraskiipeilyä, joten ajat ovat hieman
 * optimistisia mutta hyvin lähellä pelin todellisia ajoituksia.
 */
export function buildSchedule(p: Player, unitsPerPixel: number): ScheduleEntry[] {
  const wps = p.waypoints;
  const schedule: ScheduleEntry[] = [];
  let t = 0;
  for (let i = 0; i < wps.length; i++) {
    if (i === 0) {
      schedule.push({ arrive: 0, depart: wps[0].wait });
      t = wps[0].wait;
    } else {
      const dist = Math.hypot(wps[i].x - wps[i - 1].x, wps[i].y - wps[i - 1].y);
      const arrive = t + dist / pixelSpeed(p.weapon, wps[i].move, unitsPerPixel);
      const depart = arrive + wps[i].wait;
      schedule.push({ arrive, depart });
      t = depart;
    }
  }
  return schedule;
}

/** Aika, jolloin pelaaja on kulkenut koko reittinsä (odotukset mukaan lukien). */
/** Onko pelaaja elossa hetkellä `time` (ks. Player.diesAt). */
export function aliveAt(p: Player, time: number): boolean {
  return p.diesAt === undefined || time < p.diesAt;
}

export function routeEndTime(p: Player, unitsPerPixel: number): number {
  if (p.waypoints.length === 0) return 0;
  const schedule = buildSchedule(p, unitsPerPixel);
  return schedule[schedule.length - 1].depart;
}

/**
 * CS2:n vaakasuuntainen näkökenttä asteina. Peli käyttää 4:3-kuvasuhteelle
 * 90°:n vaaka-FOV:ta ja laajentaa sitä leveämmille näytöille; 16:9:llä
 * tulos on 2·atan(tan 45° · (16/9)/(4/3)) ≈ 106,26°.
 */
export const FOV_DEGREES = 106.26;

export interface PlayerState {
  x: number;
  y: number;
  /** Käynnissä oleva liikkumistapa tai null, jos pelaaja on paikallaan. */
  move: MoveModeId | null;
  /** Katsomissuunta radiaaneina (atan2(dy, dx) kartan pikseleissä). */
  facing: number;
}

/** Janan i → i+1 suunta, tai null jos pisteet ovat päällekkäin. */
function segmentDir(wps: Player['waypoints'], i: number): number | null {
  const a = wps[i];
  const b = wps[i + 1];
  if (!a || !b || (a.x === b.x && a.y === b.y)) return null;
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/**
 * Automaattinen katsomissuunta pisteessä `i`: suunta, josta pelaaja saapui
 * (katse jatkuu kulkusuuntaan). Lähtöpisteessä katsotaan ensimmäisen
 * reittivälin suuntaan. Etsii lähimmän ei-nollapituisen välin.
 */
export function autoFacingAt(wps: Player['waypoints'], i: number): number {
  for (let j = i - 1; j >= 0; j--) {
    const d = segmentDir(wps, j);
    if (d !== null) return d;
  }
  for (let j = i; j < wps.length - 1; j++) {
    const d = segmentDir(wps, j);
    if (d !== null) return d;
  }
  return 0;
}

/** Katsomissuunta pisteessä seistessä: käsin asetettu tai automaattinen. */
export function waypointFacing(wps: Player['waypoints'], i: number): number {
  return wps[i].aim ?? autoFacingAt(wps, i);
}

/**
 * Missä kohtaa reittiä pelaaja on: `i` = viimeisin reittipiste, `f` = osuus
 * matkasta seuraavaan pisteeseen (0 = seisoo pisteessä `i`).
 */
export function routeProgressAt(p: Player, time: number, unitsPerPixel: number): { i: number; f: number } | null {
  const wps = p.waypoints;
  if (wps.length === 0) return null;
  const schedule = buildSchedule(p, unitsPerPixel);
  for (let i = 0; i < wps.length; i++) {
    if (time <= schedule[i].depart) return { i, f: 0 };
    if (i < wps.length - 1 && time < schedule[i + 1].arrive) {
      const segment = schedule[i + 1].arrive - schedule[i].depart;
      return { i, f: segment <= 0 ? 0 : (time - schedule[i].depart) / segment };
    }
  }
  return { i: wps.length - 1, f: 0 };
}

/**
 * Pelaajan sijainti, liiketila ja katsomissuunta ajanhetkellä `time`.
 * Liikkuessa pelaaja katsoo kulkusuuntaan; pisteessä seistessä pisteen
 * katsomissuuntaan. Suunta vaihtuu hetkessä (kääntymistä ei mallinneta).
 */
export function stateAt(
  p: Player,
  time: number,
  unitsPerPixel: number,
): PlayerState | null {
  if (p.diesAt !== undefined && time > p.diesAt) {
    // kaatunut pysyy kaatumiskohdassaan
    const s = stateAt({ ...p, diesAt: undefined }, p.diesAt, unitsPerPixel);
    return s && { ...s, move: null };
  }
  const wps = p.waypoints;
  if (wps.length === 0) return null;
  const schedule = buildSchedule(p, unitsPerPixel);
  const standing = (i: number): PlayerState => ({
    x: wps[i].x,
    y: wps[i].y,
    move: null,
    facing: waypointFacing(wps, i),
  });

  for (let i = 0; i < wps.length; i++) {
    if (time <= schedule[i].depart) return standing(i);
    if (i < wps.length - 1 && time < schedule[i + 1].arrive) {
      const segment = schedule[i + 1].arrive - schedule[i].depart;
      if (segment <= 0) return standing(i);
      const f = (time - schedule[i].depart) / segment;
      return {
        x: wps[i].x + (wps[i + 1].x - wps[i].x) * f,
        y: wps[i].y + (wps[i + 1].y - wps[i].y) * f,
        move: wps[i + 1].move,
        facing: segmentDir(wps, i) ?? waypointFacing(wps, i),
      };
    }
  }

  return standing(wps.length - 1);
}
