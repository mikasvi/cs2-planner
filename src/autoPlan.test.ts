import { describe, expect, it } from 'vitest';
import { makeUtility, planRunAndThrow, routeTo } from './autoPlan';
import { maxThrowRangePx } from './bounce';
import { buildNavGrid } from './pathfind';
import { MapDef } from './types';
import { hasLineOfSight } from './vision';

const W = 200;
const H = 200;
const map: MapDef = {
  id: 'test', name: 'Testi', image: '', width: W, height: H, unitsPerPixel: 5, posX: 0, posY: 0,
} as MapDef;

/** Pystyseinä x = 98…102, aukko alareunassa (y >= 160). */
function wallMask(): Uint8Array {
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < 160; y++) mask.fill(1, y * W + 98, y * W + 102);
  return mask;
}

function ctx() {
  const mask = wallMask();
  return { map, mask, navGrid: buildNavGrid(mask, W, H, 4, 3), navGraph: null };
}

describe('automaattinen suunnittelu', () => {
  it('reitti kiertää seinän aukon kautta', () => {
    const c = ctx();
    const route = routeTo(c, { x: 40, y: 40 }, 160, 40)!;
    expect(route).not.toBeNull();
    expect(route[route.length - 1]).toMatchObject({ x: 160, y: 40 });
    expect(Math.max(...route.map(p => p.y))).toBeGreaterThan(150);
    let prev = { x: 40, y: 40 };
    for (const p of route) {
      expect(hasLineOfSight(c.mask, W, H, prev.x, prev.y, p.x, p.y, [])).toBe(true);
      prev = p;
    }
  });

  it('heittää nykypaikalta, jos kohde on näkyvissä ja kantamalla', () => {
    const r = planRunAndThrow(ctx(), { x: 40, y: 40 }, 60, 120, 'smoke')!;
    expect(r.added).toHaveLength(0);
    expect(r.utility).toEqual({ type: 'smoke', x: 60, y: 120 });
  });

  it('juoksee heittopaikkaan, kun seinä on välissä', () => {
    const c = ctx();
    const target = { x: 160, y: 40 };
    const r = planRunAndThrow(c, { x: 40, y: 40 }, target.x, target.y, 'smoke')!;
    expect(r).not.toBeNull();
    expect(r.added.length).toBeGreaterThan(0);
    if (!r.utility.bounce) {
      const last = r.added[r.added.length - 1];
      expect(Math.hypot(last.x - target.x, last.y - target.y)).toBeLessThanOrEqual(maxThrowRangePx(map.unitsPerPixel));
      expect(hasLineOfSight(c.mask, W, H, last.x, last.y, target.x, target.y, [])).toBe(true);
    }
  });

  it('kimmoheitto laskee radan, suora heitto ei', () => {
    const c = ctx();
    expect(makeUtility(c, { x: 40, y: 40 }, 'flash', false, 'full', 80, 80)).toEqual({ type: 'flash', x: 80, y: 80 });
    const b = makeUtility(c, { x: 40, y: 40 }, 'flash', true, 'full', 140, 40)!;
    expect(b.bounce!.path.length).toBeGreaterThan(1);
    expect(b.x).toBeLessThan(98); // kimpoaa seinästä takaisin
    expect(makeUtility(c, { x: 40, y: 40 }, 'flash', true, 'full', 40, 40)).toBeNull();
  });
});
