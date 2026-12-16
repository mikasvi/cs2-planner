import { stateAt } from './sim';
import { MAX_HP } from './damage';
import { ArmorLevel, MoveModeId, Player, SkillLevel, Team, WeaponId } from './types';
import { ContactInterval } from './vision';

/**
 * Kaksintaistelumalli: kuka todennäköisesti voittaa kohtaamisen ja milloin.
 *
 * Kumpikin alkaa ampua, kun on nähnyt vastustajan ja reagoinut
 * (reaktioaika). Laukauksia tulee aseen tulinopeuden mukaan. Osuma riippuu
 * etäisyydestä, liikkeestä laukaushetkellä (juokseva pelaaja ampuu
 * epätarkasti) ja rekyylistä sarjassa. Osumasta osa menee päähän. Vahinko
 * lasketaan kohteen panssarin mukaan (liivi ja kypärä, pelkkä liivi tai ei
 * mitään). Pelaajan taitotaso muuttaa tarkkuutta ja reaktioaikaa.
 * Tulos arvioidaan toistamalla tilanne monta kertaa siemennetyllä
 * satunnaisluvulla, joten se on toistettava.
 *
 * Aseiden arvot ovat CS2:n julkisia likiarvoja; malli on suunnittelun apu,
 * ei tarkka pelisimulaatio. Kaatunut pelaaja ei ammu enää muissa
 * kohtaamisissa (edustavan kulun mukaan), mutta reitti jatkuu kartalla.
 */

export interface WeaponStats {
  /** Perusvahinko osumasta vartaloon ilman panssaria. */
  damage: number;
  /** Osuus vahingosta, joka menee panssarin läpi. */
  armorPen: number;
  /** Laukauksia minuutissa. */
  rpm: number;
  /** Pääosuman kerroin. */
  headMult: number;
  /** Ensimmäisen laukauksen osumatodennäköisyys lähietäisyydellä paikaltaan. */
  baseHit: number;
  /** Etäisyys (u), jolla osumatodennäköisyys on pudonnut puoleen. */
  halfHitUnits: number;
  /** Osumatodennäköisyyden kerroin jokaista sarjan lisälaukausta kohden (rekyyli). */
  sprayDecay: number;
  /** Juoksun ja kävelyn tarkkuuskertoimet. */
  runMult: number;
  walkMult: number;
  /** Osumista päähän menevä osuus. */
  headShare: number;
}

export const WEAPON_STATS: Record<WeaponId, WeaponStats | null> = {
  knife: null,
  pistol: { damage: 35, armorPen: 0.505, rpm: 352, headMult: 4, baseHit: 0.7, halfHitUnits: 1200, sprayDecay: 0.85, runMult: 0.35, walkMult: 0.75, headShare: 0.3 },
  smg: { damage: 26, armorPen: 0.6, rpm: 857, headMult: 4, baseHit: 0.65, halfHitUnits: 1100, sprayDecay: 0.93, runMult: 0.45, walkMult: 0.8, headShare: 0.2 },
  m4: { damage: 33, armorPen: 0.7, rpm: 666, headMult: 4, baseHit: 0.8, halfHitUnits: 2200, sprayDecay: 0.9, runMult: 0.2, walkMult: 0.6, headShare: 0.25 },
  ak: { damage: 36, armorPen: 0.775, rpm: 600, headMult: 4, baseHit: 0.78, halfHitUnits: 2200, sprayDecay: 0.88, runMult: 0.15, walkMult: 0.55, headShare: 0.25 },
  awp: { damage: 115, armorPen: 0.975, rpm: 41, headMult: 4, baseHit: 0.85, halfHitUnits: 6000, sprayDecay: 1, runMult: 0.04, walkMult: 0.3, headShare: 0.1 },
};

/** Keskimääräinen reaktioaika näkemisestä ensimmäiseen laukaukseen (s). */
export const REACTION_SEC = 0.25;

/** Taitotasot: osumatodennäköisyyden kerroin ja keskimääräinen reaktioaika. */
export const SKILLS: Record<SkillLevel, { label: string; hitMult: number; reactionSec: number }> = {
  low: { label: 'Aloittelija', hitMult: 0.7, reactionSec: 0.33 },
  avg: { label: 'Tavallinen', hitMult: 1, reactionSec: REACTION_SEC },
  high: { label: 'Taitava', hitMult: 1.2, reactionSec: 0.2 },
};

export const ARMORS: Record<ArmorLevel, string> = {
  full: 'Liivi + kypärä',
  vest: 'Pelkkä liivi',
  none: 'Ei panssaria',
};
/** Reaktioajan hajonta (s). */
export const REACTION_SD_SEC = 0.05;
/** Toistojen määrä tulosta kohden. */
const TRIALS = 400;
/** Sarjan rekyyli nollautuu, kun laukausten väli on vähintään tämä (s). */
export const SPRAY_RESET_SEC = 0.4;

export type ShotHit = 'head' | 'body' | 'miss';

export interface DuelShot {
  t: number;
  team: Team;
  shooterId: string;
  targetId: string;
  hit: ShotHit;
  damage: number;
}

export interface DuelResult {
  /** Sama järjestys kuin kohtaamisvälit. */
  ctId: string;
  tId: string;
  ctName: string;
  tName: string;
  start: number;
  end: number;
  /** Voittotodennäköisyydet (summa 1). */
  pCt: number;
  pT: number;
  pNone: number;
  /** Todennäköisempi voittaja; null = kumpikaan ei todennäköisesti kaadu. */
  winner: Team | null;
  /** Mediaaniaika voittajan tappoon (s, kierroksen kellona). */
  killTime: number | null;
  /** Edustava laukaussarja (voittajan mediaanitappoon päättyvä toisto). */
  shots: DuelShot[];
  /** Kohtaaminen katkesi, koska osapuoli kaatui toisessa kohtaamisessa. */
  cut?: { at: number; victimName: string };
  /** HP kohtaamisen alussa. */
  startHp: StartHp;
}

/** Kohtaamisen (ja sen kaksintaistelun) tunniste. */
export const duelKey = (d: { ctId: string; tId: string; start: number }) => `${d.ctId}|${d.tId}|${d.start}`;

/** Siemennetty satunnaisluku (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Osumatodennäköisyys yhdelle laukaukselle. */
export function hitChance(
  w: WeaponStats, distUnits: number, move: MoveModeId | null, sprayIndex: number, skill: SkillLevel = 'avg',
): number {
  const range = 1 / (1 + (distUnits / w.halfHitUnits) ** 2);
  const moveMult = move === 'run' ? w.runMult : move === 'walk' ? w.walkMult : 1; // kyykky = paikallaan
  const spray = Math.max(0.3, w.sprayDecay ** sprayIndex);
  return Math.min(0.98, w.baseHit * range * moveMult * spray * SKILLS[skill].hitMult);
}

/** Osuman vahinko kohteen panssarin mukaan (kypärä suojaa päätä, liivi vartaloa). */
export function hitDamage(w: WeaponStats, head: boolean, armor: ArmorLevel = 'full'): number {
  const protectedHit = head ? armor === 'full' : armor !== 'none';
  return w.damage * (head ? w.headMult : 1) * (protectedHit ? w.armorPen : 1);
}

interface Shooter {
  player: Player;
  team: Team;
  weapon: WeaponStats | null;
  seesAt: number | null;
  skill: SkillLevel;
  armor: ArmorLevel;
  /** HP kohtaamisen alussa. */
  hp: number;
}

function shooter(p: Player, team: Team, seesAt: number | null, hp: number): Shooter {
  return {
    player: p, team, weapon: WEAPON_STATS[p.weapon], seesAt, skill: p.skill ?? 'avg', armor: p.armor ?? 'full', hp,
  };
}

/** Pelaajien HP kohtaamisen alussa (oletus: täysi). */
export interface StartHp {
  ct: number;
  t: number;
}

/** Yksi toisto: palauttaa voittajan, tappoajan ja laukaukset. */
function runTrial(
  a: Shooter, b: Shooter, iv: ContactInterval, upp: number, rand: () => number,
): { winner: Team | null; killTime: number | null; shots: DuelShot[] } {
  const hp: Record<Team, number> = { [a.team]: a.hp, [b.team]: b.hp } as Record<Team, number>;
  const shots: DuelShot[] = [];
  const gauss = () => {
    // Box–Muller
    const u = Math.max(1e-9, rand());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
  const next: { s: Shooter; o: Shooter; t: number; spray: number; last: number }[] = [];
  for (const [s, o] of [[a, b], [b, a]] as const) {
    if (!s.weapon || s.seesAt === null) continue;
    const t0 = s.seesAt + Math.max(0.12, SKILLS[s.skill].reactionSec + gauss() * REACTION_SD_SEC);
    if (t0 < iv.end) next.push({ s, o, t: t0, spray: 0, last: -Infinity });
  }
  while (next.length > 0) {
    next.sort((x, y) => x.t - y.t);
    const cur = next[0];
    if (cur.t >= iv.end) break;
    const w = cur.s.weapon!;
    const ss = stateAt(cur.s.player, cur.t, upp);
    const os = stateAt(cur.o.player, cur.t, upp);
    if (!ss || !os) break;
    const dist = Math.hypot(ss.x - os.x, ss.y - os.y) * upp;
    if (cur.t - cur.last >= SPRAY_RESET_SEC) cur.spray = 0;
    const p = hitChance(w, dist, ss.move, cur.spray, cur.s.skill);
    let hit: ShotHit = 'miss';
    let dmg = 0;
    if (rand() < p) {
      const head = rand() < w.headShare;
      hit = head ? 'head' : 'body';
      dmg = hitDamage(w, head, cur.o.armor);
    }
    shots.push({ t: cur.t, team: cur.s.team, shooterId: cur.s.player.id, targetId: cur.o.player.id, hit, damage: dmg });
    const target = cur.o.team;
    hp[target] -= dmg;
    if (hp[target] <= 0) return { winner: cur.s.team, killTime: cur.t, shots };
    cur.last = cur.t;
    cur.spray++;
    cur.t += 60 / w.rpm;
  }
  return { winner: null, killTime: null, shots };
}

/** Arvioi yhden kohtaamisen lopputuloksen. */
export function simulateDuel(
  ct: Player, t: Player, iv: ContactInterval, upp: number, trials = TRIALS,
  startHp: StartHp = { ct: MAX_HP, t: MAX_HP },
): DuelResult {
  const A = shooter(ct, 'CT', iv.ctSeesAt, startHp.ct);
  const B = shooter(t, 'T', iv.tSeesAt, startHp.t);
  const rand = rng(hashString(`${ct.id}|${t.id}|${iv.start.toFixed(3)}`));
  const runs = Array.from({ length: trials }, () => runTrial(A, B, iv, upp, rand));
  const ctWins = runs.filter(r => r.winner === 'CT');
  const tWins = runs.filter(r => r.winner === 'T');
  const pCt = ctWins.length / trials;
  const pT = tWins.length / trials;
  const pNone = 1 - pCt - pT;
  const winner: Team | null = pNone >= Math.max(pCt, pT) ? null : pCt >= pT ? 'CT' : 'T';
  const pool = winner === 'CT' ? ctWins : winner === 'T' ? tWins : runs.filter(r => r.winner === null);
  const sorted = [...pool].sort((x, y) => (x.killTime ?? 0) - (y.killTime ?? 0));
  const rep = sorted[Math.floor(sorted.length / 2)];
  return {
    ctId: ct.id, tId: t.id, ctName: ct.name, tName: t.name, start: iv.start, end: iv.end,
    pCt, pT, pNone, winner,
    killTime: winner ? rep?.killTime ?? null : null,
    shots: rep?.shots ?? [],
    startHp,
  };
}

/** Ratkaisukierrosten enimmäismäärä (yleensä 2–3 riittää). */
const RESOLVE_ROUNDS = 6;

/**
 * Kaikkien kohtaamisten kaksintaistelut (sama järjestys kuin välit).
 * Kun pelaaja kaatuu yhdessä kohtaamisessa, hänen muut kohtaamisensa
 * katkaistaan kaatumishetkeen. Koska katkaisu voi muuttaa toisen
 * kohtaamisen tulosta, ratkaisu toistetaan, kunnes kaatumiset vakiintuvat.
 */
export function duelsFor(
  players: Player[], intervals: ContactInterval[], upp: number,
  /** Pelaajan HP ennen hetkeä `time` (aiemmat osumat, HE, tuli); oletus täysi. */
  hpOf: (playerId: string, time: number) => number = () => MAX_HP,
): DuelResult[] {
  const byId = new Map(players.map(p => [p.id, p]));
  const pairs = intervals
    .map((iv, k) => ({ iv, k, ct: byId.get(iv.ctId), t: byId.get(iv.tId) }))
    .filter((x): x is { iv: ContactInterval; k: number; ct: Player; t: Player } => !!x.ct && !!x.t);

  /** Pelaajan kaatuminen: aika ja kohtaaminen, jossa se tapahtui. */
  let deaths = new Map<string, { at: number; k: number }>();
  let results: DuelResult[] = [];
  for (let round = 0; round < RESOLVE_ROUNDS; round++) {
    results = pairs.map(({ iv, k, ct, t }) => {
      // osapuolen kaatuminen jossain muussa kohtaamisessa katkaisee tämän
      let cut: DuelResult['cut'];
      let end = iv.end;
      for (const p of [ct, t]) {
        const d = deaths.get(p.id);
        if (d && d.k !== k && d.at < end) {
          end = d.at;
          cut = { at: d.at, victimName: p.name };
        }
      }
      // HP silloin, kun ensimmäinen osapuoli huomaa toisen (ampuminen alkaa vasta silloin)
      const seen = [iv.ctSeesAt, iv.tSeesAt].filter((x): x is number => x !== null);
      const from = seen.length > 0 ? Math.min(...seen) : iv.start;
      const startHp = { ct: hpOf(ct.id, from), t: hpOf(t.id, from) };
      const r = end <= iv.start
        ? {
            ...simulateDuel(ct, t, { ...iv, end: iv.start }, upp, 1, startHp),
            pCt: 0, pT: 0, pNone: 1, winner: null, killTime: null, shots: [],
          }
        : simulateDuel(ct, t, { ...iv, end }, upp, TRIALS, startHp);
      return { ...r, end: iv.end, ...(cut ? { cut } : {}) };
    });
    const next = new Map<string, { at: number; k: number }>();
    results.forEach((r, idx) => {
      if (!r.winner || r.killTime === null) return;
      const victim = r.winner === 'CT' ? r.tId : r.ctId;
      const prev = next.get(victim);
      if (!prev || r.killTime < prev.at) next.set(victim, { at: r.killTime, k: pairs[idx].k });
    });
    const same =
      next.size === deaths.size &&
      [...next].every(([id, d]) => deaths.get(id)?.at === d.at && deaths.get(id)?.k === d.k);
    deaths = next;
    if (same) break;
  }
  return results;
}

/** Kaksintaistelun tulos lyhyenä tekstinä. */
export function describeDuel(d: DuelResult): string {
  if (!d.winner) {
    if (d.cut && d.shots.length === 0) return `${d.cut.victimName} kaatui toisessa kohtaamisessa (${d.cut.at.toFixed(2)} s)`;
    return d.shots.length === 0 ? 'Ei laukauksia' : `Ei todennäköistä tappoa (${Math.round(d.pNone * 100)} %)`;
  }
  const name = d.winner === 'CT' ? d.ctName : d.tName;
  const p = d.winner === 'CT' ? d.pCt : d.pT;
  return `${name} voittaa ${Math.round(p * 100)} % · tappo ~${d.killTime!.toFixed(2)} s`;
}

/** Laukaukset, jotka näytetään ajanhetkellä `time` (lyhyt jälkihehku). */
export const SHOT_VISIBLE_SEC = 0.12;
export function shotsAt(duels: DuelResult[], time: number): DuelShot[] {
  const out: DuelShot[] = [];
  for (const d of duels) {
    for (const s of d.shots) if (time >= s.t && time < s.t + SHOT_VISIBLE_SEC) out.push(s);
  }
  return out;
}

/** Laukaus piirrettäväksi: ampujasta kohteeseen (px). */
export interface ShotLine {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  team: Team;
  hit: ShotHit;
  shooterId: string;
  targetId: string;
}

/** Ajanhetkellä näkyvät laukaukset viivoina. */
export function shotLinesAt(duels: DuelResult[], players: Player[], time: number, upp: number): ShotLine[] {
  const byId = new Map(players.map(p => [p.id, p]));
  const out: ShotLine[] = [];
  for (const s of shotsAt(duels, time)) {
    const a = byId.get(s.shooterId);
    const b = byId.get(s.targetId);
    const sa = a && stateAt(a, s.t, upp);
    const sb = b && stateAt(b, s.t, upp);
    if (!sa || !sb) continue;
    out.push({ ax: sa.x, ay: sa.y, bx: sb.x, by: sb.y, team: s.team, hit: s.hit, shooterId: s.shooterId, targetId: s.targetId });
  }
  return out;
}

/** Kaatuneet pelaajat ajanhetkellä `time` edustavien sarjojen mukaan. */
export function killedAt(duels: DuelResult[], time: number): Set<string> {
  const dead = new Set<string>();
  for (const d of duels) {
    if (d.winner && d.killTime !== null && time >= d.killTime) dead.add(d.winner === 'CT' ? d.tId : d.ctId);
  }
  return dead;
}
