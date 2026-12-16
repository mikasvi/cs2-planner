import { describe, expect, it } from 'vitest';
import { buildBvh } from './bvh';
import { buildNavGraph } from './nav';
import { buildNavHeightIndex } from './navHeight';
import { createSight3D } from './sight3d';
import { MapDef, Player } from './types';
import { contactsAt } from './vision';

// 100×100 px, 1 u/px; maailma x = px, y = 100 - py
const MAP: MapDef = { id: 't', name: 't', image: '', width: 100, height: 100, unitsPerPixel: 1, posX: 0, posY: 100 };
const OPEN_MASK = new Uint8Array(100 * 100);

/** Pystyseinä maailman tasossa x = wx, korkeus z0..z1, koko kartan poikki. */
function wall(wx: number, z0: number, z1: number): number[] {
  return [wx, 0, z0, wx, 100, z0, wx, 100, z1, wx, 0, z0, wx, 100, z1, wx, 0, z1];
}
/** Nav: kaksi aluetta, vasen korkeudella zl ja oikea korkeudella zr. */
function nav(zl: number, zr: number) {
  const area = (id: number, x0: number, x1: number, z: number) => ({
    id,
    points: [[x0, 100, z], [x1, 100, z], [x1, 0, z], [x0, 0, z]] as [number, number, number][],
    connections: [],
  });
  return buildNavHeightIndex(buildNavGraph({ map: 't', areas: [area(1, 0, 50, zl), area(2, 50, 100, zr)] }, MAP));
}
function player(id: string, team: 'CT' | 'T', x: number, facing: number): Player {
  return { id, name: id, team, weapon: 'knife', waypoints: [{ x, y: 50, wait: 0, move: 'run', aim: facing }] };
}
const players = [player('CT1', 'CT', 10, 0), player('T1', 'T', 90, Math.PI)];

describe('3D-näkölinjat', () => {
  it('tutkakuvassa näkymätön seinä estää näkölinjan 3D:ssä', () => {
    expect(contactsAt(players, 0, MAP, OPEN_MASK)).toHaveLength(1);
    const sight = createSight3D(buildBvh(new Float32Array(wall(50, 0, 128))), nav(0, 0), MAP);
    expect(contactsAt(players, 0, MAP, OPEN_MASK, sight)).toHaveLength(0);
  });

  it('matalan esteen yli näkee silmien korkeudelta', () => {
    const sight = createSight3D(buildBvh(new Float32Array(wall(50, 0, 40))), nav(0, 0), MAP);
    const c = contactsAt(players, 0, MAP, OPEN_MASK, sight);
    expect(c).toHaveLength(1);
    expect(c[0].ctSees && c[0].tSees).toBe(true);
  });

  it('korotetulta paikalta näkee seinän yli', () => {
    const geo = new Float32Array(wall(50, 0, 100));
    expect(contactsAt(players, 0, MAP, OPEN_MASK, createSight3D(buildBvh(geo), nav(0, 0), MAP))).toHaveLength(0);
    // molemmat korotetulla (silmät 264 u), seinä 100 u
    expect(contactsAt(players, 0, MAP, OPEN_MASK, createSight3D(buildBvh(geo), nav(200, 200), MAP))).toHaveLength(1);
  });

  it('silmien korkeus tulee nav-verkosta', () => {
    const sight = createSight3D(buildBvh(new Float32Array(0)), nav(0, 120), MAP);
    expect(sight.eyeZ(players[0], 0)).toBe(64);
    expect(sight.eyeZ(players[1], 0)).toBe(184);
  });
});
