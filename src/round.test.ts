import { describe, expect, it } from 'vitest';
import { resolveRound } from './round';
import { stateAt, utilityEvents } from './sim';
import { resolveTriggers, triggerKey } from './sync';
import { DamageEvent } from './damage';
import { Player } from './types';
import { ContactInterval } from './vision';

const UPP = 5;

function standing(id: string, team: 'CT' | 'T', x: number, weapon: Player['weapon'] = 'ak'): Player {
  return { id, name: id, team, weapon, waypoints: [{ x, y: 50, wait: 0, move: 'run' }] };
}

describe('kaatuminen', () => {
  it('kaatunut pysähtyy eikä heitä enää', () => {
    const p: Player = {
      id: 'T1', name: 'T1', team: 'T', weapon: 'ak', diesAt: 1,
      waypoints: [
        { x: 0, y: 0, wait: 0, move: 'run' },
        { x: 200, y: 0, wait: 0, move: 'run', utility: { type: 'smoke', x: 300, y: 0 } },
      ],
    };
    const at1 = stateAt(p, 1, UPP)!;
    const at3 = stateAt(p, 3, UPP)!;
    expect(at3.x).toBeCloseTo(at1.x);
    expect(at3.move).toBeNull();
    expect(at1.x).toBeGreaterThan(0);
    expect(utilityEvents(p, UPP)).toHaveLength(0); // pisteeseen 1 saavutaan vasta kaatumisen jälkeen
    expect(utilityEvents({ ...p, diesAt: undefined }, UPP)).toHaveLength(1);
  });

  it('kaatunutta odottava liipaisin laukeaa kaatumishetkellä', () => {
    const ct: Player = {
      id: 'CT1', name: 'CT1', team: 'CT', weapon: 'ak', diesAt: 0.5,
      waypoints: [{ x: 0, y: 0, wait: 0, move: 'run' }, { x: 400, y: 0, wait: 0, move: 'run' }],
    };
    const t: Player = {
      id: 'T1', name: 'T1', team: 'T', weapon: 'ak',
      waypoints: [{ x: 0, y: 100, wait: 0, move: 'run', trigger: { kind: 'arrive', playerId: 'CT1', wpIndex: 1 } }],
    };
    const plan = resolveTriggers([ct, t], UPP);
    const st = plan.triggers.get(triggerKey('T1', 0))!;
    expect(st.firesAt).toBeCloseTo(0.5);
    expect(st.issue).toMatch(/kaatuu/);
  });

  it('kierros ratkeaa: toisessa kohtaamisessa kaatunut ei kohtaa enää', () => {
    // T2 (AWP) näkee CT1:n heti; CT1 kohtaisi T1:n vasta 2 s kohdalla
    const ps = [standing('CT1', 'CT', 0), standing('T1', 'T', 100), standing('T2', 'T', 120, 'awp')];
    const all: ContactInterval[] = [
      { ctId: 'CT1', tId: 'T2', ctName: 'CT1', tName: 'T2', start: 0, end: 10, ctSeesAt: null, tSeesAt: 0.05 },
      { ctId: 'CT1', tId: 'T1', ctName: 'CT1', tName: 'T1', start: 2, end: 10, ctSeesAt: 2, tSeesAt: null },
    ];
    // vision korvike: kaatunut ei näy, väli katkeaa kaatumiseen
    const intervalsFor = (sim: Player[]) =>
      all.flatMap(iv => {
        const dies = Math.min(
          ...sim.filter(p => p.id === iv.ctId || p.id === iv.tId).map(p => p.diesAt ?? Infinity),
        );
        if (dies <= iv.start) return [];
        return [{ ...iv, end: Math.min(iv.end, dies) }];
      });
    let calls = 0;
    const r = resolveRound(ps, UPP, sim => (calls++, intervalsFor(sim)));
    expect(r.deaths.has('CT1')).toBe(true);
    expect(r.deaths.has('T1')).toBe(false);
    expect(r.intervals).toHaveLength(1);
    // tappava kohtaaminen säilyttää tuloksensa, vaikka väli katkeaa kaatumiseen
    expect(r.duels[0].winner).toBe('T');
    expect(r.plan.players.find(p => p.id === 'CT1')!.diesAt).toBeCloseTo(r.deaths.get('CT1')!);
    expect(r.passes).toBe(2);
    expect(calls).toBe(2);
  });

  it('HE:n vahinko heikentää ennen kaksintaistelua', () => {
    const ps = [standing('CT1', 'CT', 0), standing('T1', 'T', 100)];
    const iv: ContactInterval = { ctId: 'CT1', tId: 'T1', ctName: 'CT1', tName: 'T1', start: 2, end: 10, ctSeesAt: 2, tSeesAt: 2 };
    const he = (sim: Player[]): DamageEvent[] =>
      sim.find(p => p.id === 'CT1')!.diesAt !== undefined && sim.find(p => p.id === 'CT1')!.diesAt! < 1
        ? []
        : [{ playerId: 'CT1', time: 1, amount: 80, source: 'he', byId: 'T9', byName: 'T9', byTeam: 'T' }];
    const even = resolveRound(ps, UPP, () => [iv]);
    const hurt = resolveRound(ps, UPP, () => [iv], he);
    expect(hurt.duels[0].startHp.ct).toBe(20);
    expect(hurt.duels[0].pT).toBeGreaterThan(even.duels[0].pT + 0.2);
    expect(hurt.deathInfo.get('CT1')?.blow.source).toBe('duel');
  });

  it('tuleen kaatunut pysähtyy eikä kohtaa enää', () => {
    const ps = [standing('CT1', 'CT', 0), standing('T1', 'T', 100)];
    const iv: ContactInterval = { ctId: 'CT1', tId: 'T1', ctName: 'CT1', tName: 'T1', start: 2, end: 10, ctSeesAt: 2, tSeesAt: null };
    const fire = (): DamageEvent[] =>
      Array.from({ length: 30 }, (_, i) => ({
        playerId: 'CT1', time: 0.1 * (i + 1), amount: 8, source: 'fire' as const, byId: 'T1', byName: 'T1', byTeam: 'T' as const,
      }));
    const r = resolveRound(ps, UPP, sim => (sim.find(p => p.id === 'CT1')!.diesAt! <= 2 ? [] : [iv]), fire);
    expect(r.deaths.get('CT1')).toBeCloseTo(1.3);
    expect(r.deathInfo.get('CT1')!.blow.source).toBe('fire');
    expect(r.intervals).toHaveLength(0);
    expect(r.duels).toHaveLength(0);
  });

  it('ilman kaatumisia riittää yksi kierros', () => {
    const r = resolveRound([standing('CT1', 'CT', 0)], UPP, () => []);
    expect(r.passes).toBe(1);
    expect(r.deaths.size).toBe(0);
  });
});
