import { describe, expect, it } from 'vitest';
import { buildNavGraph } from './nav';
import { areaHeightAt, buildNavHeightIndex, navHeightAt, playerHeightAt, routeHeights } from './navHeight';
import { pixelSpeed } from './sim';
import { MapDef, Player } from './types';

// 100×100 px kartta, 1 u/px, maailma = pikselit (y käännetty)
const MAP: MapDef = { id: 't', name: 't', image: '', width: 100, height: 100, unitsPerPixel: 1, posX: 0, posY: 100 };
/** Suorakulmio pikseleinä; z kulmittain järjestyksessä (x0,y0) (x1,y0) (x1,y1) (x0,y1). */
function rect(id: number, x0: number, y0: number, x1: number, y1: number, z: number[], connections: number[] = []) {
  const pts: [number, number, number][] = [
    [x0, 100 - y0, z[0]],
    [x1, 100 - y0, z[1]],
    [x1, 100 - y1, z[2]],
    [x0, 100 - y1, z[3]],
  ];
  return { id, points: pts, connections };
}

describe('nav-korkeudet', () => {
  it('interpoloi kaltevan alueen (portaat) korkeuden', () => {
    const g = buildNavGraph({ map: 't', areas: [rect(1, 0, 0, 40, 20, [0, 80, 80, 0])] }, MAP);
    expect(areaHeightAt(g, 0, 0, 10)).toBeCloseTo(0);
    expect(areaHeightAt(g, 0, 20, 10)).toBeCloseTo(40);
    expect(areaHeightAt(g, 0, 40, 5)).toBeCloseTo(80);
  });

  it('valitsee päällekkäisistä alueista odotetun kerroksen', () => {
    const g = buildNavGraph(
      { map: 't', areas: [rect(1, 0, 0, 60, 60, [0, 0, 0, 0]), rect(2, 20, 20, 40, 40, [200, 200, 200, 200])] },
      MAP,
    );
    const idx = buildNavHeightIndex(g, 16);
    expect(navHeightAt(idx, 30, 30)).toBe(0); // oletuksena matalin
    expect(navHeightAt(idx, 30, 30, 180)).toBe(200);
    expect(navHeightAt(idx, 30, 30, 20)).toBe(0);
    expect(idx.minZ).toBe(0);
    expect(idx.maxZ).toBe(200);
  });

  it('käyttää lähintä aluetta, kun piste on hieman reunan yli', () => {
    const g = buildNavGraph({ map: 't', areas: [rect(1, 0, 0, 20, 20, [50, 50, 50, 50])] }, MAP);
    const idx = buildNavHeightIndex(g, 16);
    expect(navHeightAt(idx, 25, 10)).toBe(50);
    expect(navHeightAt(idx, 90, 90)).toBeNull();
  });

  it('pelaaja nousee portaita reitin mukana', () => {
    const g = buildNavGraph(
      {
        map: 't',
        areas: [
          rect(1, 0, 0, 20, 20, [0, 0, 0, 0]),
          rect(2, 20, 0, 60, 20, [0, 100, 100, 0]),
          rect(3, 60, 0, 80, 20, [100, 100, 100, 100]),
        ],
      },
      MAP,
    );
    const idx = buildNavHeightIndex(g, 16);
    const p: Player = {
      id: 'a', name: 'A', team: 'T', weapon: 'knife',
      waypoints: [{ x: 10, y: 10, wait: 0, move: 'run' }, { x: 70, y: 10, wait: 0, move: 'run' }],
    };
    const hs = routeHeights(idx, p.waypoints);
    expect(hs).toEqual([0, 100]);
    expect(playerHeightAt(idx, p, 0, 1, hs)).toBe(0);
    expect(playerHeightAt(idx, p, 1000, 1, hs)).toBe(100);
    // puolivälissä (x = 40) portaiden keskellä
    const mid = playerHeightAt(idx, p, 30 / pixelSpeed('knife', 'run', 1), 1, hs);
    expect(mid).toBeCloseTo(50, 0);
  });
});
