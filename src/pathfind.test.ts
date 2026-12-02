import { describe, expect, it } from 'vitest';
import { buildDistanceField, buildNavGrid, findRoute, pathToCell, stringPull } from './pathfind';
import { hasLineOfSight } from './vision';

const W = 100;
const H = 100;

/** Avoin kartta, jossa annetut suorakulmiot ovat seinää (1). */
function maskWithWalls(...rects: [x0: number, y0: number, x1: number, y1: number][]): Uint8Array {
  const mask = new Uint8Array(W * H);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = y0; y < y1; y++) mask.fill(1, y * W + x0, y * W + x1);
  }
  return mask;
}

/** Pystyseinä keskellä; kulkuaukko jää alareunaan (y >= 80). */
const WALL_WITH_GAP = maskWithWalls([48, 0, 52, 80]);

type Pt = { x: number; y: number };

function expectClearPath(mask: Uint8Array, pts: Pt[]) {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    expect(hasLineOfSight(mask, W, H, a.x, a.y, b.x, b.y, [])).toBe(true);
  }
}

describe('näkölinja', () => {
  it('seinä katkaisee näkölinjan', () => {
    expect(hasLineOfSight(WALL_WITH_GAP, W, H, 10, 40, 90, 40, [])).toBe(false);
    expect(hasLineOfSight(WALL_WITH_GAP, W, H, 10, 90, 90, 90, [])).toBe(true);
  });

  it('savu katkaisee muuten vapaan näkölinjan', () => {
    const open = maskWithWalls();
    expect(hasLineOfSight(open, W, H, 10, 50, 90, 50, [{ x: 50, y: 50, r: 5 }])).toBe(false);
    expect(hasLineOfSight(open, W, H, 10, 50, 90, 50, [{ x: 50, y: 70, r: 5 }])).toBe(true);
  });
});

describe('reitinhaku', () => {
  it('avoimella kartalla reitti on suora', () => {
    const mask = maskWithWalls();
    const nav = buildNavGrid(mask, W, H, 4, 2);
    expect(findRoute(nav, mask, W, H, 10, 10, 90, 90)).toEqual([{ x: 90, y: 90 }]);
  });

  it('kiertää seinän aukon kautta', () => {
    const nav = buildNavGrid(WALL_WITH_GAP, W, H, 4, 2);
    const route = findRoute(nav, WALL_WITH_GAP, W, H, 10, 10, 90, 10);
    expect(route).not.toBeNull();
    expect(route![route!.length - 1]).toEqual({ x: 90, y: 10 });
    expect(route!.some(p => p.y >= 80)).toBe(true);
    expectClearPath(WALL_WITH_GAP, [{ x: 10, y: 10 }, ...route!]);
  });

  it('palauttaa null, kun kohde on eristetty', () => {
    const mask = maskWithWalls([48, 0, 52, 100]);
    const nav = buildNavGrid(mask, W, H, 4, 2);
    expect(findRoute(nav, mask, W, H, 10, 10, 90, 10)).toBeNull();
  });

  it('etäisyyskentässä seinän takainen kohta on pidemmän matkan päässä', () => {
    const nav = buildNavGrid(WALL_WITH_GAP, W, H, 4, 2);
    const field = buildDistanceField(nav, 30, 10)!;
    const cell = (x: number, y: number) => Math.floor(y / 4) * nav.cols + Math.floor(x / 4);
    const behindWall = cell(70, 10);
    expect(field.dist[behindWall]).toBeGreaterThan(field.dist[cell(30, 50)]);
    expect(pathToCell(nav, field, behindWall).some(p => p.y >= 80)).toBe(true);
  });

  it('stringPull karsii turhat välipisteet', () => {
    const open = maskWithWalls();
    const pts = [{ x: 10, y: 10 }, { x: 30, y: 12 }, { x: 60, y: 11 }, { x: 90, y: 10 }];
    expect(stringPull(open, W, H, pts)).toEqual([pts[0], pts[3]]);
  });
});
