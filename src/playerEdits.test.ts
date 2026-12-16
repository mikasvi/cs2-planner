import { describe, expect, it } from 'vitest';
import {
  appendWaypoints,
  clearRoute,
  moveWaypoint,
  removeLastWaypoint,
  setAim,
  setDuelSetting,
  setTrigger,
  setUtility,
  setWait,
} from './playerEdits';
import { Player } from './types';

const base = (): Player[] => [
  { id: 'a', name: 'CT1', team: 'CT', weapon: 'm4', waypoints: [{ x: 0, y: 0, wait: 0, move: 'run' }] },
  { id: 'b', name: 'T1', team: 'T', weapon: 'ak', waypoints: [{ x: 50, y: 50, wait: 0, move: 'run' }] },
];

describe('suunnitelman muokkaukset', () => {
  it('eivät muuta alkuperäistä ja koskevat vain valittua pelaajaa', () => {
    const ps = base();
    const next = appendWaypoints(ps, 'a', [{ x: 10, y: 0 }, { x: 20, y: 0 }], { type: 'smoke', x: 30, y: 0 });
    expect(ps[0].waypoints).toHaveLength(1);
    expect(next[0].waypoints).toHaveLength(3);
    expect(next[0].waypoints[2].utility?.type).toBe('smoke');
    expect(next[1]).toBe(ps[1]);
  });

  it('lähtöpiste säilyy poistettaessa ja tyhjennettäessä', () => {
    const ps = appendWaypoints(base(), 'a', [{ x: 10, y: 0 }, { x: 20, y: 0 }]);
    expect(removeLastWaypoint(ps, 'a')[0].waypoints).toHaveLength(2);
    expect(clearRoute(ps, 'a')[0].waypoints).toHaveLength(1);
    expect(removeLastWaypoint(base(), 'a')[0].waypoints).toHaveLength(1);
  });

  it('siirto vie heiton ja kimmoradan mukanaan', () => {
    let ps = setUtility(base(), 'a', 0, {
      type: 'flash', x: 100, y: 0, bounce: { path: [{ x: 50, y: 0, t: 0.1 }], flightTime: 1 },
    });
    ps = moveWaypoint(ps, 'a', 0, 10, 5);
    const u = ps[0].waypoints[0].utility!;
    expect([u.x, u.y]).toEqual([110, 5]);
    expect(u.bounce!.path[0]).toMatchObject({ x: 60, y: 5 });
  });

  it('valinnaiset kentät poistuvat undefinedilla', () => {
    let ps = setAim(base(), 'a', 0, 1.2);
    ps = setTrigger(ps, 'a', 0, { kind: 'time', at: 5 });
    expect(ps[0].waypoints[0]).toMatchObject({ aim: 1.2, trigger: { kind: 'time', at: 5 } });
    ps = setTrigger(setAim(ps, 'a', 0, undefined), 'a', 0, undefined);
    expect('aim' in ps[0].waypoints[0]).toBe(false);
    expect('trigger' in ps[0].waypoints[0]).toBe(false);
    expect(setWait(ps, 'a', 0, -3)[0].waypoints[0].wait).toBe(0);
  });

  it('kaksintaistelun oletusarvoja ei tallenneta', () => {
    const pro = setDuelSetting(base(), 'a', { skill: 'high', armor: 'none' });
    expect(pro[0]).toMatchObject({ skill: 'high', armor: 'none' });
    const back = setDuelSetting(pro, 'a', { skill: 'avg', armor: 'full' });
    expect('skill' in back[0]).toBe(false);
    expect('armor' in back[0]).toBe(false);
  });
});
