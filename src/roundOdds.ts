/**
 * Kierroksen voittotodennäköisyys Monte Carlolla.
 *
 * Kierroksen ratkaisu (round.ts) näyttää yhden edustavan kulun. Tässä sama
 * kierros arvotaan satoja kertoja: kaikki kaksintaistelut ammutaan
 * samanaikaisesti laukaus kerrallaan yhteisellä HP:lla, ja HE- ja
 * tulivahingot vaikuttavat välissä. Kaatunut ei ammu eikä heitä, ja hänen
 * kohtaamisensa päättyvät.
 *
 * Kohtaamiset ovat kiinteät: ne lasketaan kerran tilanteesta, jossa kukaan ei
 * kaadu (round.ts:n ensimmäinen kierros). Kaatumisen jälkeen alkavia uusia
 * reittejä (liipaisin "kun X kaatuu") ei siis arvota otoksittain.
 */
import { DamageEvent, MAX_HP } from './damage';
import {
  REACTION_SD_SEC,
  SKILLS,
  SPRAY_RESET_SEC,
  WEAPON_STATS,
  WeaponStats,
  hashString,
  hitChance,
  hitDamage,
  rng,
} from './duel';
import { stateAt } from './sim';
import { Player, Team } from './types';
import { ContactInterval } from './vision';

export const ROUND_SAMPLES = 500;

export interface RoundOdds {
  samples: number;
  /** T voittaa taisteluissa: kaikki CT:t kaatuvat ennen T:itä. */
  pT: number;
  /** CT voittaa taisteluissa: kaikki T:t kaatuvat ennen CT:itä. */
  pCt: number;
  /** Kumpikaan joukkue ei kaadu kokonaan (ratkeaa pommilla tai ajalla). */
  pOpen: number;
  /** Selviytyjien keskimäärä joukkueittain. */
  survivors: Record<Team, number>;
  /** Pelaajan id → selviytymistodennäköisyys. */
  survival: Map<string, number>;
  /** Pelaajan id → tappojen keskimäärä. */
  kills: Map<string, number>;
}

interface Gun {
  s: Player;
  o: Player;
  w: WeaponStats;
  next: number;
  end: number;
  spray: number;
  last: number;
}

/** Yksi arvottu kierros: kaatumishetket ja tappajat. */
export function sampleRound(
  players: Player[], intervals: ContactInterval[], environment: DamageEvent[], upp: number, rand: () => number,
): { deadAt: Map<string, number>; killer: Map<string, string> } {
  const byId = new Map(players.map(p => [p.id, p]));
  const hp = new Map(players.map(p => [p.id, MAX_HP]));
  const deadAt = new Map<string, number>();
  const killer = new Map<string, string>();
  const gauss = () => {
    const u = Math.max(1e-9, rand());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };

  const guns: Gun[] = [];
  for (const iv of intervals) {
    const ct = byId.get(iv.ctId);
    const t = byId.get(iv.tId);
    if (!ct || !t) continue;
    for (const [s, o, seen] of [[ct, t, iv.ctSeesAt], [t, ct, iv.tSeesAt]] as const) {
      const w = WEAPON_STATS[s.weapon];
      if (!w || seen === null) continue;
      const next = seen + Math.max(0.12, SKILLS[s.skill ?? 'avg'].reactionSec + gauss() * REACTION_SD_SEC);
      if (next < iv.end) guns.push({ s, o, w, next, end: iv.end, spray: 0, last: -Infinity });
    }
  }

  const hurt = (id: string, amount: number, time: number, by: string) => {
    if (deadAt.has(id)) return;
    const h = hp.get(id)! - amount;
    hp.set(id, h);
    if (h <= 0) {
      deadAt.set(id, time);
      killer.set(id, by);
    }
  };

  let ei = 0;
  for (;;) {
    let gi = -1;
    for (let i = 0; i < guns.length; i++) if (gi < 0 || guns[i].next < guns[gi].next) gi = i;
    const env = environment[ei];
    if (env && (gi < 0 || env.time <= guns[gi].next)) {
      ei++;
      const throwerDied = deadAt.get(env.byId);
      if (throwerDied === undefined || env.throwTime === undefined || throwerDied > env.throwTime) {
        hurt(env.playerId, env.amount, env.time, env.byId);
      }
      continue;
    }
    if (gi < 0) break;
    const g = guns[gi];
    // kaatunut ei ammu eikä häneen ammuta; kohtaamisen loputtua ase vaikenee
    if (deadAt.has(g.s.id) || deadAt.has(g.o.id) || g.next >= g.end) {
      guns.splice(gi, 1);
      continue;
    }
    const ss = stateAt(g.s, g.next, upp);
    const os = stateAt(g.o, g.next, upp);
    if (!ss || !os) {
      guns.splice(gi, 1);
      continue;
    }
    const dist = Math.hypot(ss.x - os.x, ss.y - os.y) * upp;
    if (g.next - g.last >= SPRAY_RESET_SEC) g.spray = 0;
    if (rand() < hitChance(g.w, dist, ss.move, g.spray, g.s.skill ?? 'avg')) {
      hurt(g.o.id, hitDamage(g.w, rand() < g.w.headShare, g.o.armor ?? 'full'), g.next, g.s.id);
    }
    g.last = g.next;
    g.spray++;
    g.next += 60 / g.w.rpm;
  }
  return { deadAt, killer };
}

/** Arvioi kierroksen lopputuloksen jakauman. Sama syöte antaa saman tuloksen. */
export function roundOdds(
  players: Player[], intervals: ContactInterval[], environment: DamageEvent[], upp: number,
  samples = ROUND_SAMPLES,
): RoundOdds {
  const env = [...environment].sort((a, b) => a.time - b.time);
  const rand = rng(hashString(`${players.map(p => p.id).join(',')}|${intervals.length}|${env.length}`));
  const teamOf = new Map(players.map(p => [p.id, p.team]));
  const size: Record<Team, number> = { CT: 0, T: 0 };
  for (const p of players) size[p.team]++;

  let tWins = 0;
  let ctWins = 0;
  const survivors: Record<Team, number> = { CT: 0, T: 0 };
  const alive = new Map(players.map(p => [p.id, 0]));
  const kills = new Map(players.map(p => [p.id, 0]));

  for (let i = 0; i < samples; i++) {
    const { deadAt, killer } = sampleRound(players, intervals, env, upp, rand);
    const wiped: Record<Team, number | null> = { CT: null, T: null };
    for (const team of ['CT', 'T'] as const) {
      const times = players.filter(p => p.team === team).map(p => deadAt.get(p.id));
      if (size[team] > 0 && times.every(t => t !== undefined)) wiped[team] = Math.max(...(times as number[]));
    }
    if (wiped.CT !== null && (wiped.T === null || wiped.CT < wiped.T)) tWins++;
    else if (wiped.T !== null) ctWins++;
    for (const p of players) {
      if (!deadAt.has(p.id)) {
        alive.set(p.id, alive.get(p.id)! + 1);
        survivors[p.team]++;
      }
    }
    for (const [victim, by] of killer) {
      // omaan HE:hen tai tuleen kaatuminen ei ole tappo
      if (teamOf.get(by) !== teamOf.get(victim)) kills.set(by, (kills.get(by) ?? 0) + 1);
    }
  }

  return {
    samples,
    pT: tWins / samples,
    pCt: ctWins / samples,
    pOpen: 1 - (tWins + ctWins) / samples,
    survivors: { CT: survivors.CT / samples, T: survivors.T / samples },
    survival: new Map([...alive].map(([id, n]) => [id, n / samples])),
    kills: new Map([...kills].map(([id, n]) => [id, n / samples])),
  };
}
