import { describe, expect, it } from 'vitest';
import { buildSchedule, stateAt } from './sim';
import { describeTrigger, resolveTriggers, triggerKey } from './sync';
import { Player, Waypoint } from './types';

// 1 pikseli = 1 peliyksikkö, veitsi kädessä: juoksu 250 px/s
const UPP = 1;

const wp = (x: number, y: number, extra: Partial<Waypoint> = {}): Waypoint => ({
  x, y, wait: 0, move: 'run', ...extra,
});

function player(id: string, waypoints: Waypoint[], team: Player['team'] = 'T'): Player {
  return { id, team, name: id.toUpperCase(), weapon: 'knife', waypoints };
}

const departs = (p: Player) => buildSchedule(p, UPP).map(s => s.depart);

describe('synkronointiliipaisimet', () => {
  it('kellonaika: pelaaja lähtee spawnista vasta liipaisuhetkellä', () => {
    const a = player('a', [wp(0, 0, { trigger: { kind: 'time', at: 5 } }), wp(250, 0)]);
    const { players, triggers } = resolveTriggers([a], UPP);
    expect(departs(players[0])).toEqual([5, 6]);
    expect(stateAt(players[0], 4.9, UPP)).toMatchObject({ x: 0, y: 0, move: null });
    expect(triggers.get(triggerKey('a', 0))).toEqual({ firesAt: 5, departAt: 5 });
  });

  it('saapuminen: B lähtee, kun A saapuu pisteeseensä (+ viive)', () => {
    const a = player('a', [wp(0, 0), wp(500, 0)]); // saapuu 2 s
    const b = player('b', [
      wp(0, 100, { wait: 0.5, trigger: { kind: 'arrive', playerId: 'a', wpIndex: 1 } }),
      wp(250, 100),
    ]);
    const { players } = resolveTriggers([a, b], UPP);
    expect(departs(players[1])[0]).toBeCloseTo(2.5);
    expect(departs(players[1])[1]).toBeCloseTo(3.5);
    // alkuperäinen data ei muutu
    expect(b.waypoints[0].wait).toBe(0.5);
  });

  it('heiton laskeutuminen: odotetaan savun laskeutumista', () => {
    const a = player('a', [wp(0, 0), wp(250, 0, { utility: { type: 'smoke', x: 650, y: 0 } })]);
    const b = player('b', [wp(0, 100, { trigger: { kind: 'utilityLand', playerId: 'a', wpIndex: 1 } }), wp(250, 100)]);
    const { players } = resolveTriggers([a, b], UPP);
    // heitto lähtee 1 s, lentää 0.4 + 400/800 = 0.9 s
    expect(departs(players[1])[0]).toBeCloseTo(1.9);
  });

  it('jo liipaissut ehto ei pysäytä myöhässä saapuvaa', () => {
    const b = player('b', [wp(0, 0), wp(1000, 0, { wait: 1, trigger: { kind: 'time', at: 2 } }), wp(1250, 0)]);
    const { players } = resolveTriggers([b], UPP);
    // saapuu 4 s, liipaisu + viive = 3 s → jatkaa heti
    expect(departs(players[0])).toEqual([0, 4, 5]);
  });

  it('ketju: C odottaa B:tä, joka odottaa A:ta', () => {
    const a = player('a', [wp(0, 0), wp(250, 0)]); // 1 s
    const b = player('b', [wp(0, 50, { trigger: { kind: 'arrive', playerId: 'a', wpIndex: 1 } }), wp(500, 50)]);
    const c = player('c', [wp(0, 90, { trigger: { kind: 'arrive', playerId: 'b', wpIndex: 1 } }), wp(10, 90)]);
    const { players } = resolveTriggers([c, b, a], UPP);
    expect(departs(players[1])[0]).toBeCloseTo(1);
    expect(departs(players[0])[0]).toBeCloseTo(3);
  });

  it('kehä: kaikki kehän liipaisimet ohitetaan ja merkitään, ketju jatkuu', () => {
    const a = player('a', [wp(0, 0, { trigger: { kind: 'arrive', playerId: 'b', wpIndex: 1 } }), wp(250, 0)]);
    const b = player('b', [wp(0, 50, { trigger: { kind: 'arrive', playerId: 'a', wpIndex: 1 } }), wp(500, 50)]);
    // c odottaa kehän ulkopuolelta a:ta → toimii, kun kehä on purettu
    const c = player('c', [wp(0, 90, { trigger: { kind: 'arrive', playerId: 'a', wpIndex: 1 } }), wp(10, 90)]);
    for (const order of [[a, b, c], [c, b, a]]) {
      const { players, triggers } = resolveTriggers(order, UPP);
      expect(triggers.get('a:0')?.issue).toMatch(/kehä/);
      expect(triggers.get('b:0')?.issue).toMatch(/kehä/);
      expect(triggers.get('c:0')).toEqual({ firesAt: 1, departAt: 1 });
      const byId = Object.fromEntries(players.map(p => [p.id, departs(p)[0]]));
      expect(byId).toEqual({ a: 0, b: 0, c: 1 });
    }
  });

  it('rikkinäinen viittaus ohitetaan ja kerrotaan syy', () => {
    const a = player('a', [wp(0, 0, { wait: 1, trigger: { kind: 'arrive', playerId: 'x', wpIndex: 1 } })]);
    const b = player('b', [wp(0, 0, { trigger: { kind: 'utilityLand', playerId: 'a', wpIndex: 0 } })]);
    const { players, triggers } = resolveTriggers([a, b], UPP);
    expect(departs(players[0])).toEqual([1]);
    expect(triggers.get('a:0')?.issue).toMatch(/pelaajaa/);
    expect(triggers.get('b:0')?.issue).toMatch(/heittoa/);
  });

  it('kuvaus', () => {
    const a = player('a', [wp(0, 0, { utility: { type: 'smoke', x: 1, y: 1 } }), wp(1, 0)]);
    expect(describeTrigger({ kind: 'arrive', playerId: 'a', wpIndex: 1 }, [a])).toBe('A saapuu pisteeseen 1');
    expect(describeTrigger({ kind: 'utilityLand', playerId: 'a', wpIndex: 0 }, [a])).toBe('A: savu laskeutuu');
    expect(describeTrigger({ kind: 'time', at: 12 }, [a])).toBe('kello 12.0 s');
  });
});
