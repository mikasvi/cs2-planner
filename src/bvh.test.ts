import { describe, expect, it } from 'vitest';
import { buildBvh, segmentBlocked } from './bvh';

/** Pystysuora seinä tasossa x = wx, y∈[y0,y1], z∈[0,h] kahtena kolmiona. */
function wall(wx: number, y0: number, y1: number, h: number): number[] {
  return [wx, y0, 0, wx, y1, 0, wx, y1, h, wx, y0, 0, wx, y1, h, wx, y0, h];
}
/** Vaakasuora lattia z = fz, x,y ∈ [0, s]. */
function floor(fz: number, s: number): number[] {
  return [0, 0, fz, s, 0, fz, s, s, fz, 0, 0, fz, s, s, fz, 0, s, fz];
}

describe('BVH-säteenseuranta', () => {
  const bvh = buildBvh(new Float32Array([...wall(100, 0, 200, 128), ...floor(0, 400)]));

  it('seinä estää näkölinjan, sen yli ja ohi näkee', () => {
    expect(segmentBlocked(bvh, 50, 100, 64, 150, 100, 64)).toBe(true);
    expect(segmentBlocked(bvh, 50, 100, 200, 150, 100, 200)).toBe(false); // seinän yli
    expect(segmentBlocked(bvh, 50, 300, 64, 150, 300, 64)).toBe(false); // seinän ohi
    expect(segmentBlocked(bvh, 50, 100, 64, 90, 100, 64)).toBe(false); // ei ylety seinään
  });

  it('akselin suuntaiset ja lattiaa sivuavat janat', () => {
    expect(segmentBlocked(bvh, 100, 250, 64, 100, 350, 64)).toBe(false); // seinän tasossa, ohi
    expect(segmentBlocked(bvh, 50, 50, 64, 50, 350, 64)).toBe(false); // y-suuntainen, seinän vieressä
    expect(segmentBlocked(bvh, 300, 300, 64, 300, 300, -10)).toBe(true); // pystysuoraan lattian läpi
    expect(segmentBlocked(bvh, 300, 300, 64, 300, 300, 10)).toBe(false);
  });

  it('suuri satunnainen verkko vastaa raakaa läpikäyntiä', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const data: number[] = [];
    for (let i = 0; i < 3000; i++) {
      const x = rnd() * 2000, y = rnd() * 2000, z = rnd() * 300;
      for (let v = 0; v < 3; v++) data.push(x + rnd() * 60 - 30, y + rnd() * 60 - 30, z + rnd() * 60 - 30);
    }
    const tris = new Float32Array(data);
    const tree = buildBvh(tris);
    // vertailukohta: yksi lehti, jossa kaikki kolmiot (= raaka läpikäynti)
    const single = { ...tree, left: new Int32Array([-1]), right: new Int32Array([-1]),
      start: new Int32Array([0]), count: new Int32Array([tree.triCount]),
      order: Uint32Array.from({ length: tree.triCount }, (_, i) => i),
      bounds: new Float32Array([-1e9, -1e9, -1e9, 1e9, 1e9, 1e9]), nodeCount: 1 };
    let hits = 0;
    for (let k = 0; k < 400; k++) {
      const a = [rnd() * 2000, rnd() * 2000, rnd() * 300];
      const b = [rnd() * 2000, rnd() * 2000, rnd() * 300];
      const r1 = segmentBlocked(tree, a[0], a[1], a[2], b[0], b[1], b[2]);
      const r2 = segmentBlocked(single, a[0], a[1], a[2], b[0], b[1], b[2]);
      expect(r1).toBe(r2);
      if (r1) hits++;
    }
    expect(hits).toBeGreaterThan(20);
    expect(hits).toBeLessThan(400);
  });
});

describe('ensimmäinen osuma', () => {
  const bvh = buildBvh(new Float32Array([...wall(100, 0, 200, 128), ...wall(200, 0, 200, 128), ...floor(0, 400)]));

  it('palauttaa lähimmän esteen kohdan', async () => {
    const { segmentFirstHit } = await import('./bvh');
    expect(segmentFirstHit(bvh, 0, 100, 64, 400, 100, 64)).toBeCloseTo(0.25, 5);
    expect(segmentFirstHit(bvh, 400, 100, 64, 0, 100, 64)).toBeCloseTo(0.5, 5);
    expect(segmentFirstHit(bvh, 0, 300, 64, 400, 300, 64)).toBe(1);
    expect(segmentFirstHit(bvh, 0, 100, 200, 400, 100, 200)).toBe(1);
  });
});
