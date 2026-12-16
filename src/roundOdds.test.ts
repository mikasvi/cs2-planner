import { describe, expect, it } from 'vitest';
import { DamageEvent } from './damage';
import { roundOdds, sampleRound } from './roundOdds';
import { rng } from './duel';
import { Player } from './types';
import { ContactInterval } from './vision';

const UPP = 5;

function standing(id: string, team: 'CT' | 'T', x: number, extra: Partial<Player> = {}): Player {
  return { id, name: id, team, weapon: 'ak', waypoints: [{ x, y: 50, wait: 0, move: 'run' }], ...extra };
}

function iv(ctId: string, tId: string, start: number, ctSeesAt: number | null, tSeesAt: number | null, end = 30): ContactInterval {
  return { ctId, tId, ctName: ctId, tName: tId, start, end, ctSeesAt, tSeesAt };
}

describe('kierroksen voittotodennäköisyys', () => {
  it('tasaväkinen 1v1 on lähellä puolta, todennäköisyydet summautuvat yhteen', () => {
    const ps = [standing('CT1', 'CT', 0), standing('T1', 'T', 100)];
    const o = roundOdds(ps, [iv('CT1', 'T1', 0, 0, 0)], [], UPP, 1000);
    expect(o.pT + o.pCt + o.pOpen).toBeCloseTo(1);
    expect(o.pT).toBeGreaterThan(0.35);
    expect(o.pT).toBeLessThan(0.65);
    expect(o.survival.get('CT1')! + o.survival.get('T1')!).toBeCloseTo(1, 1);
    expect(o.kills.get('T1')).toBeCloseTo(o.pT, 5);
  });

  it('ylivoima näkyy: 2v1 voittaa useammin kuin 1v1', () => {
    const one = [standing('CT1', 'CT', 0), standing('T1', 'T', 100)];
    const two = [...one, standing('T2', 'T', 110)];
    const ivs = [iv('CT1', 'T1', 0, 0, 0), iv('CT1', 'T2', 0, 0, 0)];
    const a = roundOdds(one, ivs.slice(0, 1), [], UPP, 800);
    const b = roundOdds(two, ivs, [], UPP, 800);
    expect(b.pT).toBeGreaterThan(a.pT + 0.15);
    expect(b.survivors.T).toBeGreaterThan(a.survivors.T);
  });

  it('kaatunut ei ammu myöhemmässä kohtaamisessa', () => {
    // T1 kohtaa ensin CT1:n; jos T1 kaatuu, CT2 ei voi kuolla T1:n luoteihin
    const ps = [standing('CT1', 'CT', 0), standing('CT2', 'CT', 0), standing('T1', 'T', 100)];
    const ivs = [iv('CT1', 'T1', 0, 0, 0, 3), iv('CT2', 'T1', 5, null, 5)];
    const rand = rng(7);
    for (let i = 0; i < 200; i++) {
      const { deadAt, killer } = sampleRound(ps, ivs, [], UPP, rand);
      if (deadAt.has('T1') && deadAt.get('T1')! < 5) expect(deadAt.has('CT2')).toBe(false);
      for (const [victim, by] of killer) expect(victim).not.toBe(by);
    }
  });

  it('HE heikentää ennen kaksintaistelua, ja kaatunut heittäjä ei heitä', () => {
    const ps = [standing('CT1', 'CT', 0), standing('T1', 'T', 100), standing('T2', 'T', 300, { weapon: 'knife' })];
    const ivs = [iv('CT1', 'T1', 2, 2, 2)];
    const he: DamageEvent = {
      playerId: 'CT1', time: 1, amount: 60, source: 'he', byId: 'T2', byName: 'T2', byTeam: 'T', throwTime: 0,
    };
    const plain = roundOdds(ps, ivs, [], UPP, 800);
    const withHe = roundOdds(ps, ivs, [he], UPP, 800);
    expect(withHe.pT).toBeGreaterThan(plain.pT + 0.1);
    // heittäjä kaatuu ennen heittoa (molotov omalta joukkueelta, vain testiä varten)
    const killThrower: DamageEvent = {
      playerId: 'T2', time: -1, amount: 200, source: 'fire', byId: 'T1', byName: 'T1', byTeam: 'T',
    };
    const noThrow = roundOdds(ps, ivs, [killThrower, he], UPP, 800);
    expect(noThrow.pT).toBeCloseTo(plain.pT, 1);
    expect(noThrow.kills.get('T1')).toBeLessThan(1); // oman joukkueen tappo ei lasketa
  });

  it('sama syöte, sama tulos', () => {
    const ps = [standing('CT1', 'CT', 0), standing('T1', 'T', 100)];
    const a = roundOdds(ps, [iv('CT1', 'T1', 0, 0, 0.1)], [], UPP, 300);
    const b = roundOdds(ps, [iv('CT1', 'T1', 0, 0, 0.1)], [], UPP, 300);
    expect(a).toEqual(b);
  });
});
