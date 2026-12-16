import { describe, expect, it } from 'vitest';
import { WEAPON_STATS, duelsFor, hitChance, hitDamage, killedAt, simulateDuel } from './duel';
import { Player, WeaponId } from './types';
import { ContactInterval } from './vision';

const UPP = 5;
/** Paikallaan seisova pelaaja (x px, y = 50 px). */
function standing(id: string, team: 'CT' | 'T', x: number, weapon: WeaponId = 'ak'): Player {
  return { id, name: id, team, weapon, waypoints: [{ x, y: 50, wait: 0, move: 'run' }] };
}
/** Juokseva pelaaja: kulkee y-suunnassa koko kohtaamisen ajan. */
function running(id: string, team: 'CT' | 'T', x: number, weapon: WeaponId = 'ak'): Player {
  return {
    id, name: id, team, weapon,
    waypoints: [{ x, y: 0, wait: 0, move: 'run' }, { x, y: 400, wait: 0, move: 'run' }],
  };
}
function contact(ctSeesAt: number | null, tSeesAt: number | null, end = 3): ContactInterval {
  return { ctId: 'CT1', tId: 'T1', ctName: 'CT1', tName: 'T1', start: 0, end, ctSeesAt, tSeesAt };
}

describe('kaksintaistelumalli', () => {
  it('vahingot panssarin kanssa vastaavat pelin tuttuja rajoja', () => {
    expect(hitDamage(WEAPON_STATS.ak!, true)).toBeGreaterThan(100); // AK päähän kypärän läpi
    expect(hitDamage(WEAPON_STATS.m4!, true)).toBeLessThan(100); // M4A4 ei
    expect(hitDamage(WEAPON_STATS.awp!, false)).toBeGreaterThan(100); // AWP vartaloon
  });

  it('panssari ja taitotaso vaikuttavat', () => {
    const ak = WEAPON_STATS.ak!;
    expect(hitDamage(WEAPON_STATS.m4!, true, 'vest')).toBeGreaterThan(100); // ilman kypärää M4 tappaa päähän
    expect(hitDamage(ak, false, 'none')).toBe(36);
    expect(hitChance(ak, 800, null, 0, 'high')).toBeGreaterThan(hitChance(ak, 800, null, 0, 'low'));
    // sama ajoitus: taitava voittaa aloittelijan
    const pro = { ...standing('CT1', 'CT', 0), skill: 'high' as const };
    const rookie = { ...standing('T1', 'T', 100), skill: 'low' as const };
    const d = simulateDuel(pro, rookie, contact(0.1, 0.1), UPP);
    expect(d.pCt).toBeGreaterThan(d.pT);
  });

  it('osumatodennäköisyys laskee etäisyyden, juoksun ja sarjan myötä', () => {
    const ak = WEAPON_STATS.ak!;
    expect(hitChance(ak, 500, null, 0)).toBeGreaterThan(hitChance(ak, 2500, null, 0));
    expect(hitChance(ak, 500, null, 0)).toBeGreaterThan(hitChance(ak, 500, 'run', 0) * 3);
    expect(hitChance(ak, 500, null, 0)).toBeGreaterThan(hitChance(ak, 500, null, 8));
  });

  it('ensin näkevä voittaa useimmiten', () => {
    const d = simulateDuel(standing('CT1', 'CT', 0), standing('T1', 'T', 100), contact(0.1, 0.6), UPP);
    expect(d.winner).toBe('CT');
    expect(d.pCt).toBeGreaterThan(0.7);
    expect(d.killTime).toBeGreaterThan(0.1);
    expect(d.shots.length).toBeGreaterThan(0);
    expect(d.pCt + d.pT + d.pNone).toBeCloseTo(1);
  });

  it('juokseva ampuja häviää paikallaan pitävälle', () => {
    const d = simulateDuel(running('CT1', 'CT', 0), standing('T1', 'T', 100), contact(0.1, 0.1), UPP);
    expect(d.pT).toBeGreaterThan(d.pCt);
  });

  it('veitsi ei ammu, ja huomaamaton ei ammu', () => {
    const knife = simulateDuel(standing('CT1', 'CT', 0, 'knife'), standing('T1', 'T', 100), contact(0.1, 0.1), UPP);
    expect(knife.pCt).toBe(0);
    expect(knife.shots.every(s => s.team === 'T')).toBe(true);
    const unaware = simulateDuel(standing('CT1', 'CT', 0), standing('T1', 'T', 100), contact(0.2, null), UPP);
    expect(unaware.pT).toBe(0);
  });

  it('heikentynyt pelaaja häviää helpommin', () => {
    const iv = contact(0.1, 0.1);
    const fresh = simulateDuel(standing('CT1', 'CT', 0), standing('T1', 'T', 100), iv, UPP);
    const hurt = simulateDuel(standing('CT1', 'CT', 0), standing('T1', 'T', 100), iv, UPP, 400, { ct: 100, t: 20 });
    expect(hurt.pCt).toBeGreaterThan(fresh.pCt + 0.15);
    expect(hurt.startHp.t).toBe(20);
    // duelsFor välittää HP:n kohtaamisen alusta
    const [d] = duelsFor([standing('CT1', 'CT', 0), standing('T1', 'T', 100)], [iv], UPP, id => (id === 'T1' ? 20 : 100));
    expect(d.startHp).toEqual({ ct: 100, t: 20 });
  });

  it('toisessa kohtaamisessa kaatunut ei ammu enää', () => {
    // T2 (AWP) näkee CT1:n heti, CT1 näkee T1:n vasta myöhemmin
    const ps = [standing('CT1', 'CT', 0), standing('T1', 'T', 100), standing('T2', 'T', 120, 'awp')];
    const ivs: ContactInterval[] = [
      { ...contact(1.0, null), tId: 'T1', tName: 'T1' },
      { ...contact(null, 0.05), tId: 'T2', tName: 'T2' },
    ];
    const [vsT1, vsT2] = duelsFor(ps, ivs, UPP);
    expect(vsT2.winner).toBe('T');
    expect(vsT2.killTime!).toBeLessThan(1.0);
    expect(vsT1.winner).toBeNull();
    expect(vsT1.shots).toHaveLength(0);
    expect(vsT1.cut?.victimName).toBe('CT1');
  });

  it('on toistettava ja merkitsee kaatuneen', () => {
    const ps = [standing('CT1', 'CT', 0), standing('T1', 'T', 100)];
    const a = duelsFor(ps, [contact(0.1, 0.6)], UPP);
    const b = duelsFor(ps, [contact(0.1, 0.6)], UPP);
    expect(a).toEqual(b);
    expect(killedAt(a, a[0].killTime!).has('T1')).toBe(true);
    expect(killedAt(a, a[0].killTime! - 0.01).size).toBe(0);
  });
});
