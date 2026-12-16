import { describe, expect, it } from 'vitest';
import {
  DamageEvent,
  FIRE_DPS,
  HE_DAMAGE_RADIUS_UNITS,
  HE_MAX_DAMAGE,
  damageSummary,
  deathsFrom,
  environmentDamage,
  heDamage,
  hpAt,
} from './damage';
import { MapDef, Player } from './types';
import { resolveUtilityEvents } from './utility';

const W = 200;
const map = { id: 't', name: 'T', image: '', width: W, height: W, unitsPerPixel: 5, posX: 0, posY: 0 } as MapDef;
const open = new Uint8Array(W * W);

function standing(id: string, team: 'CT' | 'T', x: number, y: number, extra: Partial<Player> = {}): Player {
  return { id, name: id, team, weapon: 'ak', waypoints: [{ x, y, wait: 0, move: 'run' }], ...extra };
}

const ev = (playerId: string, time: number, amount: number): DamageEvent => ({
  playerId, time, amount, source: 'duel', byId: 'x', byName: 'X', byTeam: 'T',
});

describe('vahinkomalli', () => {
  it('HE:n vahinko vähenee etäisyyden mukaan', () => {
    expect(heDamage(0)).toBeCloseTo(HE_MAX_DAMAGE);
    expect(heDamage(100)).toBeGreaterThan(heDamage(200));
    expect(heDamage(HE_DAMAGE_RADIUS_UNITS)).toBe(0);
  });

  it('HE: panssari vaimentaa ja seinä suojaa', () => {
    // heittäjä x=20, HE laskeutuu kohtaan (100,100); kohteet 10 px (50 u) päässä
    const thrower: Player = {
      id: 'T1', name: 'T1', team: 'T', weapon: 'ak',
      waypoints: [{ x: 60, y: 100, wait: 0, move: 'run', utility: { type: 'he', x: 100, y: 100 } }],
    };
    const armored = standing('CT1', 'CT', 110, 100);
    const naked = standing('CT2', 'CT', 100, 110, { armor: 'none' });
    const hidden = standing('CT3', 'CT', 100, 90);
    const mask = new Uint8Array(W * W);
    for (let y = 93; y < 97; y++) for (let x = 94; x < 107; x++) mask[y * W + x] = 1; // seinä HE:n ja CT3:n välissä
    const ps = [thrower, armored, naked, hidden];
    const dmg = environmentDamage(ps, map, mask, resolveUtilityEvents(ps, map.unitsPerPixel));
    const of = (id: string) => dmg.find(d => d.playerId === id)?.amount ?? 0;
    expect(of('CT2')).toBeGreaterThan(of('CT1'));
    expect(of('CT1')).toBeGreaterThan(30);
    expect(of('CT3')).toBe(0);
  });

  it('molotov tekee vahinkoa ajan mukaan ja voi kaataa', () => {
    const thrower: Player = {
      id: 'T1', name: 'T1', team: 'T', weapon: 'ak',
      waypoints: [{ x: 60, y: 100, wait: 0, move: 'run', utility: { type: 'molotov', x: 100, y: 100 } }],
    };
    const victim = standing('CT1', 'CT', 100, 100);
    const ps = [thrower, victim];
    const dmg = environmentDamage(ps, map, open, resolveUtilityEvents(ps, map.unitsPerPixel));
    const fire = dmg.filter(d => d.playerId === 'CT1');
    expect(fire.length).toBeGreaterThan(0);
    const first = fire[0].time;
    // sekunnissa tulessa ~40 HP (tikkien rajalla ±1 tikki)
    expect(100 - hpAt(dmg, 'CT1', first + 0.95)).toBeCloseTo(FIRE_DPS, -1);
    const death = deathsFrom(dmg).get('CT1')!;
    expect(death.at - first).toBeGreaterThan(2.2);
    expect(death.at - first).toBeLessThan(2.6);
    expect(death.blow.source).toBe('fire');
    // yhteenveto yhdistää tikit
    expect(damageSummary(dmg, 'CT1')).toHaveLength(1);
  });

  it('kaatunut ei ota enää vahinkoa', () => {
    const thrower: Player = {
      id: 'T1', name: 'T1', team: 'T', weapon: 'ak',
      waypoints: [{ x: 60, y: 100, wait: 0, move: 'run', utility: { type: 'molotov', x: 100, y: 100 } }],
    };
    const dead = standing('CT1', 'CT', 100, 100, { diesAt: 0.01 });
    const ps = [thrower, dead];
    expect(environmentDamage(ps, map, open, resolveUtilityEvents(ps, map.unitsPerPixel))).toHaveLength(0);
  });

  it('HP ja kaatuminen vahinkotapahtumista', () => {
    const dmg = [ev('A', 1, 30), ev('A', 2, 30), ev('A', 3, 45), ev('A', 4, 10)];
    expect(hpAt(dmg, 'A', 2)).toBe(40);
    expect(hpAt(dmg, 'A', 2, true)).toBe(70);
    const d = deathsFrom(dmg).get('A')!;
    expect(d.at).toBe(3);
    expect(hpAt(dmg, 'A', 10)).toBe(0);
    // yhteenveto ei näytä ylitappoa eikä kaatumisen jälkeistä vahinkoa
    const sum = damageSummary(dmg, 'A');
    expect(sum.reduce((t, x) => t + x.amount, 0)).toBe(100);
    expect(sum).toHaveLength(1); // samasta kaksintaistelusta (duelKey puuttuu → sama avain)
  });
});
