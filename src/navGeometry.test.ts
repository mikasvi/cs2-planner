import { describe, expect, it } from 'vitest';
import { buildBvh, segmentBlocked } from './bvh';
import { buildNavGraph } from './nav';
import { NAV_WALL_HEIGHT_UNITS, buildNavGeometry } from './navGeometry';
import { buildNavHeightIndex } from './navHeight';
import { MapDef } from './types';

// 200×100 px, 1 u/px; maailma x = px, y = 100 - py
const MAP: MapDef = { id: 't', name: 't', image: '', width: 200, height: 100, unitsPerPixel: 1, posX: 0, posY: 100 };
function rect(id: number, x0: number, x1: number, y0: number, y1: number, z: number) {
  return {
    id,
    points: [[x0, y1, z], [x1, y1, z], [x1, y0, z], [x0, y0, z]] as [number, number, number][],
    connections: [],
  };
}
function geometry(areas: ReturnType<typeof rect>[], mask?: Uint8Array) {
  const g = buildNavGraph({ map: 't', areas }, MAP);
  return buildBvh(buildNavGeometry(g, buildNavHeightIndex(g), MAP, mask));
}
/** Näkyykö silmästä (x0, z0) silmään (x1, z1) keskilinjalla y = 50? */
const sees = (bvh: ReturnType<typeof buildBvh>, x0: number, z0: number, x1: number, z1: number) =>
  !segmentBlocked(bvh, x0, 50, z0, x1, 50, z1);

describe('likimääräinen geometria nav-verkosta', () => {
  it('vierekkäiset samantasoiset alueet eivät synnytä estettä', () => {
    const bvh = geometry([rect(1, 0, 100, 0, 100, 0), rect(2, 100, 200, 0, 100, 0)]);
    expect(sees(bvh, 20, 64, 180, 64)).toBe(true);
  });

  it('leveän raon takana oleva käytävä on seinän takana', () => {
    const bvh = geometry([rect(1, 0, 90, 0, 100, 0), rect(2, 130, 200, 0, 100, 0)]);
    expect(sees(bvh, 20, 64, 180, 64)).toBe(false);
    // seinän yli korkealta näkee
    expect(sees(bvh, 20, NAV_WALL_HEIGHT_UNITS + 40, 180, NAV_WALL_HEIGHT_UNITS + 40)).toBe(true);
  });

  it('seinämaskin mukaan avoin reikä ei ole seinä', () => {
    const areas = [rect(1, 0, 90, 0, 100, 0), rect(2, 130, 200, 0, 100, 0)];
    const open = new Uint8Array(200 * 100);
    expect(sees(geometry(areas, open), 20, 64, 180, 64)).toBe(true);
    const walled = new Uint8Array(200 * 100);
    for (let y = 0; y < 100; y++) for (let x = 105; x < 115; x++) walled[y * 200 + x] = 1;
    expect(sees(geometry(areas, walled), 20, 64, 180, 64)).toBe(false);
  });

  it('matalan laatikon yli näkee, korkean ei', () => {
    const low = geometry([rect(1, 0, 90, 0, 100, 0), rect(2, 100, 120, 30, 70, 40), rect(3, 130, 200, 0, 100, 0)]);
    expect(sees(low, 20, 64, 180, 64)).toBe(true);
    const high = geometry([rect(1, 0, 90, 0, 100, 0), rect(2, 100, 120, 30, 70, 90), rect(3, 130, 200, 0, 100, 0)]);
    expect(sees(high, 20, 64, 180, 64)).toBe(false);
  });

  it('ylempi kerros peittää alemman ja reunalta näkee alas', () => {
    // parveke korkeudella 200 vasemmalla, piha alhaalla oikealla
    const bvh = geometry([rect(1, 0, 100, 0, 100, 200), rect(2, 100, 200, 0, 100, 0)]);
    // parvekkeelta pihalle (reunan yli alas)
    expect(sees(bvh, 95, 264, 180, 64)).toBe(true);
    // kauempaa reunasta kaide peittää jyrkän näkymän alas
    expect(sees(bvh, 40, 264, 120, 64)).toBe(false);
    // parvekkeen alta ylös parvekkeelle: lattia peittää
    expect(segmentBlocked(bvh, 50, 50, 64, 50, 50, 264)).toBe(true);
  });
});
