import { describe, expect, it } from 'vitest';
import { MapDef, Player, Waypoint } from './types';
import { FLASH_FUSE_SEC, MOLOTOV_AIRBURST_SEC, fireExposures, resolveUtilityEvents } from './utility';
import {
  FLASH_MAX_BLIND_SEC,
  blindRemaining,
  contactIntervals,
  contactOutcome,
  flashBlindDuration,
  flashBlinds,
} from './vision';

const W = 100;
const H = 100;
// 10 peliyksikköä / px, veitsi: 25 px/s
const MAP: MapDef = { id: 'test', name: 'Test', image: '', width: W, height: H, unitsPerPixel: 10, posX: 0, posY: 0 };

function maskWithWalls(...rects: [number, number, number, number][]): Uint8Array {
  const mask = new Uint8Array(W * H);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = y0; y < y1; y++) mask.fill(1, y * W + x0, y * W + x1);
  }
  return mask;
}
const OPEN = maskWithWalls();

const wp = (x: number, y: number, extra: Partial<Waypoint> = {}): Waypoint => ({ x, y, wait: 0, move: 'run', ...extra });
const player = (id: string, team: Player['team'], waypoints: Waypoint[]): Player => ({
  id, team, name: id.toUpperCase(), weapon: 'knife', waypoints,
});
const deg = (d: number) => (d * Math.PI) / 180;

describe('sytyttimet ja ilmaräjähdykset', () => {
  it('pitkä flash räjähtää ilmassa sytyttimen mukaan', () => {
    // 1 px = 1 u: lento 0,4 + 1200/800 = 1,9 s > 1,6 s
    const p = player('t1', 'T', [wp(0, 0, { utility: { type: 'flash', x: 1200, y: 0 } })]);
    const [ev] = resolveUtilityEvents([p], 1);
    expect(ev.airburst).toBe(true);
    expect(ev.landTime).toBeCloseTo(FLASH_FUSE_SEC);
    expect(ev.to.x).toBeCloseTo((1200 * 1.6) / 1.9, 0);
  });

  it('lyhyt flash räjähtää perillä', () => {
    const p = player('t1', 'T', [wp(0, 0, { utility: { type: 'flash', x: 400, y: 0 } })]);
    const [ev] = resolveUtilityEvents([p], 1);
    expect(ev.airburst).toBe(false);
    expect(ev.to).toEqual({ x: 400, y: 0 });
  });

  it('liian pitkään lentävä molotov räjähtää ilmassa eikä jätä tulta', () => {
    const p = player('t1', 'T', [wp(0, 0, { utility: { type: 'molotov', x: 1400, y: 0 } })]);
    const [ev] = resolveUtilityEvents([p], 1);
    expect(ev.airburst).toBe(true);
    expect(ev.landTime).toBeCloseTo(MOLOTOV_AIRBURST_SEC);
    expect(ev.endTime).toBe(ev.landTime);
  });
});

describe('molotov ja savu', () => {
  const smokeAt = (wait: number) =>
    player('ct1', 'CT', [wp(0, 0, { wait }), wp(0, 1, { utility: { type: 'smoke', x: 300, y: 0 } })]);
  // molotov lentää ~0,75 s; `wait` viivästää heittoa
  const molotovAfter = (wait: number) =>
    player('t1', 'T', [wp(600, 0, { wait }), wp(600, 1, { utility: { type: 'molotov', x: 320, y: 0 } })]);
  const molotov = molotovAfter(0);

  it('savuun heitetty molotov ei syty', () => {
    const evs = resolveUtilityEvents([smokeAt(0), molotovAfter(2)], 1);
    const fire = evs.find(e => e.type === 'molotov')!;
    expect(fire.extinguishedAt).toBeCloseTo(fire.landTime);
    expect(fire.endTime).toBe(fire.landTime);
  });

  it('palavan tulen päälle laskeutuva savu sammuttaa sen', () => {
    const evs = resolveUtilityEvents([smokeAt(3), molotov], 1);
    const smoke = evs.find(e => e.type === 'smoke')!;
    const fire = evs.find(e => e.type === 'molotov')!;
    expect(smoke.landTime).toBeGreaterThan(fire.landTime);
    expect(fire.extinguishedAt).toBeCloseTo(smoke.landTime);
  });

  it('kaukana oleva savu ei sammuta', () => {
    const far = player('ct1', 'CT', [wp(0, 0), wp(0, 1, { utility: { type: 'smoke', x: 0, y: 500 } })]);
    const fire = resolveUtilityEvents([far, molotov], 1).find(e => e.type === 'molotov')!;
    expect(fire.extinguishedAt).toBeUndefined();
  });

  it('reitti palavan molotovin läpi tunnistetaan', () => {
    // tuli (320, 0) syttyy ~0,75 s; säde 130 u. CT juoksee x 0 → 600 (250 u/s), lähtee 1 s kohdalla
    const runner = player('ct2', 'CT', [wp(0, 0, { wait: 1 }), wp(600, 0)]);
    const evs = resolveUtilityEvents([runner, molotov], 1);
    const [ex] = fireExposures([runner, molotov], evs, 1).filter(e => e.playerId === 'ct2');
    expect(ex.ownerName).toBe('T1');
    // tulialue x 190…450 → 1 + 190/250 ≈ 1,76 s … 1 + 450/250 = 2,8 s
    expect(ex.start).toBeCloseTo(1.76, 1);
    expect(ex.end).toBeCloseTo(2.8, 1);
  });
});

describe('flashin sokaisu', () => {
  it('kesto riippuu katsekulmasta ja etäisyydestä', () => {
    expect(flashBlindDuration(0, 100)).toBeCloseTo(FLASH_MAX_BLIND_SEC);
    expect(flashBlindDuration(deg(60), 100)).toBeCloseTo(FLASH_MAX_BLIND_SEC * 0.8);
    expect(flashBlindDuration(deg(90), 100)).toBeCloseTo(FLASH_MAX_BLIND_SEC * 0.5);
    expect(flashBlindDuration(deg(170), 100)).toBeCloseTo(FLASH_MAX_BLIND_SEC * 0.1);
    expect(flashBlindDuration(0, 1150)).toBeCloseTo(FLASH_MAX_BLIND_SEC * 0.5);
    expect(flashBlindDuration(0, 2500)).toBe(0);
  });

  // T1 heittää flashin (40,50):een, räjähdys ~0,775 s
  const flasher = () => player('t1', 'T', [wp(10, 50, { aim: Math.PI, utility: { type: 'flash', x: 40, y: 50 } })]);

  it('flashia kohti katsova sokaistuu, selin oleva vain hetken, seinä suojaa', () => {
    const facing = player('ct1', 'CT', [wp(70, 50, { aim: Math.PI })]);
    const away = player('ct2', 'CT', [wp(70, 20, { aim: 0 })]);
    const mate = player('t2', 'T', [wp(20, 50, { aim: 0 })]);
    const blinds = flashBlinds([flasher(), facing, away, mate], MAP, OPEN);
    const by = Object.fromEntries(blinds.map(b => [b.playerId, b]));
    expect(by.ct1.duration).toBeCloseTo(FLASH_MAX_BLIND_SEC, 1);
    expect(by.ct1.popTime).toBeCloseTo(0.775, 2);
    expect(by.ct2.duration).toBeLessThan(0.6);
    expect(by.t2.teamFlash).toBe(true);
    // heittäjä on selin räjähdykseen: vain lyhyt sokaisu
    expect(by.t1.duration).toBeLessThan(0.6);
    expect(by.t1.teamFlash).toBe(true);
    expect(blindRemaining(blinds, 'ct1', 1)).toBeCloseTo(by.ct1.end - 1);
    expect(blindRemaining(blinds, 'ct1', 10)).toBe(0);

    const walled = flashBlinds([flasher(), facing], MAP, maskWithWalls([55, 0, 60, 100]));
    expect(walled.find(b => b.playerId === 'ct1')).toBeUndefined();
  });

  it('savu flashin ja pelaajan välissä estää sokaisun', () => {
    const facing = player('ct1', 'CT', [wp(70, 50, { aim: Math.PI })]);
    const smoker = player('ct2', 'CT', [wp(90, 90, { utility: { type: 'smoke', x: 55, y: 50 } })]);
    // savu laskeutuu 0,4 + ~495/800 ≈ 1,0 s – vasta flashin jälkeen → sokaisee
    expect(flashBlinds([flasher(), facing, smoker], MAP, OPEN).some(b => b.playerId === 'ct1')).toBe(true);
    // flash myöhemmin (T1 odottaa 2 s) → savu on jo paikallaan
    const late = player('t1', 'T', [wp(10, 50, { wait: 2 }), wp(10, 51, { utility: { type: 'flash', x: 40, y: 50 } })]);
    expect(flashBlinds([late, facing, smoker], MAP, OPEN).some(b => b.playerId === 'ct1')).toBe(false);
  });

  it('sokaistu CT ei näe kulmasta tulevaa T:tä ensin', () => {
    const wall = maskWithWalls([48, 0, 52, 80]);
    const ct = player('ct', 'CT', [wp(80, 10, { aim: Math.atan2(75, -30) })]);
    const t1 = player('t', 'T', [wp(10, 90), wp(90, 90, { wait: 5, aim: Math.atan2(-80, -10) })]);
    const t2 = player('t2', 'T', [wp(60, 30, { utility: { type: 'flash', x: 70, y: 40 } })]);
    const without = contactIntervals([ct, t1], MAP, wall, 10).find(iv => iv.tName === 'T');
    expect(contactOutcome(without!)).toMatchObject({ kind: 'first', team: 'CT' });
    const withFlash = contactIntervals([ct, t1, t2], MAP, wall, 10).find(iv => iv.tName === 'T')!;
    // CT on sokaistu ~0,58 s → ~5,4 s; T kääntyy CT:tä kohti 3,2 s kohdalla
    expect(withFlash.tSeesAt).toBeCloseTo(3.2, 1);
    expect(withFlash.ctSeesAt!).toBeGreaterThan(5.2);
    expect(contactOutcome(withFlash)).toMatchObject({ kind: 'first', team: 'T' });
  });
});

describe('flash seinän yllä', () => {
  const facing = () => player('ct1', 'CT', [wp(70, 50, { aim: Math.PI })]);
  const flashTo = (x: number) => player('t1', 'T', [wp(10, 50, { aim: Math.PI, utility: { type: 'flash', x, y: 50 } })]);

  it('ohuen seinän päällä räjähtävä flash sokaisee seinän takana', () => {
    // seinä x 38–43 (50 u), flash räjähtää sen kohdalla
    const thin = maskWithWalls([38, 0, 43, 100]);
    expect(flashBlinds([flashTo(40), facing()], MAP, thin).some(b => b.playerId === 'ct1')).toBe(true);
  });

  it('paksun seinän sisällä räjähtävä flash ei sokaise', () => {
    const thick = maskWithWalls([25, 0, 55, 100]);
    expect(flashBlinds([flashTo(40), facing()], MAP, thick).some(b => b.playerId === 'ct1')).toBe(false);
  });
});
