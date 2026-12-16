/**
 * Vahinko koko kierroksen ajalta: HE, molotov ja kaksintaistelujen osumat.
 * Pelaajan HP kulkee kierroksen läpi, joten aiemmin osumaa ottanut häviää
 * seuraavan kaksintaistelun helpommin ja HE tai tuli voi kaataa suoraan.
 *
 * Arvot ovat likiarvoja CS2:n arvoista:
 * - HE: enintään 98 vahinkoa, vähenee etäisyyden mukaan (Gaussin käyrä,
 *   käytännössä nolla ~350 yksikössä). Liivi vaimentaa vahingon noin 57 %:iin.
 *   Seinä suojaa, savu ei.
 * - Molotov: noin 40 HP/s, panssari ei suojaa.
 */
import type { DuelResult } from './duel';
import { UTILITIES, aliveAt, stateAt } from './sim';
import { Sight3D } from './sight3d';
import { MapDef, Player, Team } from './types';
import { ResolvedUtility } from './utility';
import { hasLineOfSight } from './vision';

export const MAX_HP = 100;
export const HE_MAX_DAMAGE = 98;
/** Etäisyys, jonka jälkeen HE ei enää tee vahinkoa. */
export const HE_DAMAGE_RADIUS_UNITS = 350;
/** Gaussin käyrän leveys: vahinko puolittuu ~138 yksikössä. */
const HE_SIGMA_UNITS = HE_DAMAGE_RADIUS_UNITS / 3;
/** Osuus HE:n vahingosta, joka menee liivin läpi. */
export const HE_ARMOR_MULT = 0.575;
/** HE räjähtää maassa tämän verran lattian yläpuolella (3D-näkölinja). */
const HE_GROUND_HEIGHT_UNITS = 16;
const HE_AIRBURST_HEIGHT_UNITS = 110;
/** Rinnan korkeus silmistä alaspäin (räjähdyksen näkölinja). */
const CHEST_BELOW_EYE_UNITS = 20;

export const FIRE_DPS = 40;
/** Tulen vahinko jaetaan näin tiheisiin osiin. */
const FIRE_TICK_SEC = 0.1;

export type DamageSource = 'he' | 'fire' | 'duel';

export interface DamageEvent {
  playerId: string;
  time: number;
  amount: number;
  source: DamageSource;
  /** Vahingon aiheuttaja (heittäjä tai ampuja). */
  byId: string;
  byName: string;
  byTeam: Team;
  /** Kaksintaistelun avain (ks. duelKey), jos vahinko tuli siitä. */
  duelKey?: string;
  /** Heiton lähtöhetki (HE ja tuli): kaatunut heittäjä ei heitä. */
  throwTime?: number;
}

/** HE:n vahinko etäisyydellä `distUnits` (ennen panssaria). */
export function heDamage(distUnits: number): number {
  if (distUnits >= HE_DAMAGE_RADIUS_UNITS) return 0;
  return HE_MAX_DAMAGE * Math.exp(-(distUnits * distUnits) / (2 * HE_SIGMA_UNITS * HE_SIGMA_UNITS));
}

/**
 * HE:n ja molotovien vahinko. Kaatuneet (diesAt) eivät ota vahinkoa
 * kaatumisensa jälkeen, ja heidän heittonsa on jo jätetty pois.
 */
export function environmentDamage(
  players: Player[], map: MapDef, mask: Uint8Array, events: ResolvedUtility[], sight?: Sight3D,
): DamageEvent[] {
  const upp = map.unitsPerPixel;
  const out: DamageEvent[] = [];
  const byId = new Map(players.map(p => [p.id, p]));

  for (const ev of events) {
    const thrower = byId.get(ev.playerId);
    const by = { byId: ev.playerId, byName: ev.playerName, byTeam: ev.team, throwTime: ev.throwTime };

    if (ev.type === 'he') {
      const t = ev.landTime;
      for (const p of players) {
        if (!aliveAt(p, t)) continue;
        const s = stateAt(p, t, upp);
        if (!s) continue;
        const dist = Math.hypot(s.x - ev.to.x, s.y - ev.to.y) * upp;
        let amount = heDamage(dist);
        if (amount <= 0) continue;
        let blocked: boolean;
        if (sight) {
          const throwZ = thrower ? sight.waypointZ(thrower, ev.wpIndex) : undefined;
          const popZ = sight.floorZ(ev.to.x, ev.to.y, throwZ) +
            (ev.airburst ? HE_AIRBURST_HEIGHT_UNITS : HE_GROUND_HEIGHT_UNITS);
          blocked = !sight.clear(ev.to.x, ev.to.y, popZ, s.x, s.y, sight.eyeZ(p, t) - CHEST_BELOW_EYE_UNITS);
        } else {
          blocked = !hasLineOfSight(mask, map.width, map.height, ev.to.x, ev.to.y, s.x, s.y, []);
        }
        if (blocked) continue;
        if ((p.armor ?? 'full') !== 'none') amount *= HE_ARMOR_MULT;
        out.push({ playerId: p.id, time: t, amount, source: 'he', ...by });
      }
    }

    if (ev.type === 'molotov' && ev.endTime > ev.landTime) {
      const fireR = UTILITIES.molotov.radiusUnits / upp;
      for (const p of players) {
        for (let t = ev.landTime; t < ev.endTime; t += FIRE_TICK_SEC) {
          if (!aliveAt(p, t)) break;
          const s = stateAt(p, t, upp);
          if (!s || Math.hypot(s.x - ev.to.x, s.y - ev.to.y) >= fireR) continue;
          const dt = Math.min(FIRE_TICK_SEC, ev.endTime - t);
          out.push({ playerId: p.id, time: t + dt, amount: FIRE_DPS * dt, source: 'fire', ...by });
        }
      }
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Kaksintaistelujen osumat vahinkotapahtumina (edustavan toiston mukaan). */
export function duelDamage(duels: DuelResult[], players: Player[], keyOf: (d: DuelResult) => string): DamageEvent[] {
  const byId = new Map(players.map(p => [p.id, p]));
  const out: DamageEvent[] = [];
  for (const d of duels) {
    for (const s of d.shots) {
      const shooter = byId.get(s.shooterId);
      if (s.damage <= 0 || !shooter) continue;
      out.push({
        playerId: s.targetId, time: s.t, amount: s.damage, source: 'duel',
        byId: s.shooterId, byName: shooter.name, byTeam: shooter.team, duelKey: keyOf(d),
      });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

/** HP hetkellä `time` (vahingot hetkeen asti, `strict`: ennen hetkeä). */
export function hpAt(damage: DamageEvent[], playerId: string, time: number, strict = false): number {
  let hp = MAX_HP;
  for (const d of damage) {
    if (d.playerId !== playerId) continue;
    if (strict ? d.time >= time : d.time > time) continue;
    hp -= d.amount;
  }
  return Math.max(0, hp);
}

/** Kaatuminen: hetki, jolloin HP putoaa nollaan, ja tappava osuma. */
export interface Death {
  at: number;
  blow: DamageEvent;
}

/** Kaatumiset vahinkotapahtumista (tapahtumat aikajärjestyksessä). */
export function deathsFrom(damage: DamageEvent[]): Map<string, Death> {
  const hp = new Map<string, number>();
  const out = new Map<string, Death>();
  for (const d of [...damage].sort((a, b) => a.time - b.time)) {
    if (out.has(d.playerId)) continue;
    const left = (hp.get(d.playerId) ?? MAX_HP) - d.amount;
    hp.set(d.playerId, left);
    // pieni toleranssi: pyöristykset eivät jätä pelaajaa 1e-9 HP:lle
    if (left <= 1e-6) out.set(d.playerId, { at: d.time, blow: d });
  }
  return out;
}

const SOURCE_LABEL: Record<DamageSource, string> = { he: 'HE', fire: 'molotov', duel: 'osuma' };

/** Lyhyt kuvaus tappavasta osumasta, esim. "HE (T2)". */
export function describeBlow(blow: DamageEvent): string {
  return `${SOURCE_LABEL[blow.source]} (${blow.byName})`;
}

/**
 * Pelaajan vahingot ryhmiteltyinä listaan: tulen tikit yhdistetään
 * molotoveittain. Vahinko rajataan jäljellä olevaan HP:hen (ylitappo ei näy),
 * eikä kaatumisen jälkeisiä tapahtumia lasketa.
 */
export function damageSummary(damage: DamageEvent[], playerId: string): { time: number; amount: number; label: string }[] {
  const out: { time: number; amount: number; label: string; key: string }[] = [];
  let hp = MAX_HP;
  for (const raw of [...damage].sort((a, b) => a.time - b.time)) {
    if (raw.playerId !== playerId || hp <= 0) continue;
    const d = { ...raw, amount: Math.min(raw.amount, hp) };
    hp -= d.amount;
    const key = d.source === 'fire' ? `fire:${d.byId}` : d.source === 'duel' ? `duel:${d.duelKey}` : `he:${d.time}`;
    const prev = out.find(o => o.key === key);
    if (prev) prev.amount += d.amount;
    else out.push({ time: d.time, amount: d.amount, label: describeBlow(d), key });
  }
  return out.map(({ key: _k, ...rest }) => rest);
}
