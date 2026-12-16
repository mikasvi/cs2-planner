import { describe, expect, it } from 'vitest';
import { buildBvh, segmentFirstHit } from './bvh';
import { visibilityCone, visibilityCone3D } from './vision';

/** Pystysuora seinä x = wx, y∈[y0,y1], z∈[z0,z1]. */
function wall(wx: number, y0: number, y1: number, z0: number, z1: number): number[] {
  return [wx, y0, z0, wx, y1, z0, wx, y1, z1, wx, y0, z0, wx, y1, z1, wx, y0, z1];
}

describe('näkökartio 3D-geometriasta', () => {
  // korkea seinä x=150, matala laatikon reuna x=80 (vain 40 u korkea)
  const bvh = buildBvh(new Float32Array([...wall(150, 0, 200, 0, 300), ...wall(80, 0, 200, 0, 40)]));
  const sight = { firstHit: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
    segmentFirstHit(bvh, x0, y0, z0, x1, y1, z1) };
  const tip = (pts: { x: number; y: number }[]) => pts[Math.floor(pts.length / 2)];

  it('matalan esteen yli näkee, korkea seinä pysäyttää', () => {
    const c = visibilityCone3D(sight, 300, 200, 20, 100, 64, 0, [], 10);
    expect(tip(c).x).toBeCloseTo(150, 0);
  });

  it('seinämaski tulkitsisi matalan esteen seinäksi', () => {
    const mask = new Uint8Array(300 * 200);
    for (let y = 0; y < 200; y++) mask[y * 300 + 80] = 1;
    const c = visibilityCone(mask, 300, 200, 20, 100, 0, [], 10);
    expect(tip(c).x).toBeLessThan(81);
  });

  it('korokkeen reuna: ylempänä seisovan pää näkyy; savu ja kartan reuna rajaavat', () => {
    // 100 u korkea korokkeen reuna x=60: silmien taso (64) osuu, ylempi säde (128) ei
    const ledge = buildBvh(new Float32Array([...wall(60, 0, 200, 0, 100), ...wall(150, 0, 200, 0, 300)]));
    const ls = { firstHit: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
      segmentFirstHit(ledge, x0, y0, z0, x1, y1, z1) };
    expect(tip(visibilityCone3D(ls, 300, 200, 20, 100, 64, 0, [], 10)).x).toBeCloseTo(150, 0);
    // yli kerroksen korkuinen reuna (200 u) pysäyttää
    const tall = buildBvh(new Float32Array([...wall(60, 0, 200, 0, 200)]));
    const ts = { firstHit: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
      segmentFirstHit(tall, x0, y0, z0, x1, y1, z1) };
    expect(tip(visibilityCone3D(ts, 300, 200, 20, 100, 64, 0, [], 10)).x).toBeCloseTo(60, 0);
    const smoked = visibilityCone3D(sight, 300, 200, 20, 100, 64, 0, [{ x: 120, y: 100, r: 10 }], 10);
    expect(tip(smoked).x).toBeCloseTo(110, 0);
    const back = visibilityCone3D(sight, 300, 200, 20, 100, 64, Math.PI, [], 10);
    expect(tip(back).x).toBeCloseTo(0, 5);
  });
});

describe('vain pystypinnat', () => {
  it('ylämäki ei katkaise kartiota, seinä katkaisee', () => {
    // ramppi nousee x=50→150 korkeudelle 80 u (n. 39°), seinä x=250
    const ramp = [50, 0, 0, 150, 0, 80, 150, 200, 80, 50, 0, 0, 150, 200, 80, 50, 200, 0];
    const bvh = buildBvh(new Float32Array([...ramp, ...wall(250, 0, 200, 0, 400)]));
    const sight = { firstHit: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, wo?: boolean) =>
      segmentFirstHit(bvh, x0, y0, z0, x1, y1, z1, wo) };
    expect(segmentFirstHit(bvh, 20, 100, 64, 300, 100, 64)).toBeLessThan(0.4); // ramppi osuu
    const c = visibilityCone3D(sight, 300, 200, 20, 100, 64, 0, [], 10);
    expect(c[Math.floor(c.length / 2)].x).toBeCloseTo(250, 0);
  });
});
