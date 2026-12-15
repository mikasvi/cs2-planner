import { describe, expect, it } from 'vitest';
import { VERTICAL_FOV_DEGREES, arcHeight, buildWallBlocks, facingToRotationY } from './scene3d';

describe('3D-näkymän apufunktiot', () => {
  it('pysty-FOV vastaa CS2:n 106° vaaka-FOV:ta 16:9-näytöllä', () => {
    expect(VERTICAL_FOV_DEGREES).toBeCloseTo(73.74, 1);
  });

  it('seinäpalikat: vain kuljettavan alueen reunat, rivit yhdistettynä', () => {
    // 8×8 maski, 2 px ruudut → 4×4 ruudukko; vasen puolisko seinää (2 ruutusaraketta)
    const W = 8;
    const mask = new Uint8Array(W * W);
    for (let y = 0; y < W; y++) for (let x = 0; x < 4; x++) mask[y * W + x] = 1;
    const blocks = buildWallBlocks(mask, W, W, 2);
    // vain avoimen puolen vieressä oleva sarake (cx = 1) nostetaan, joka riviltä
    expect(blocks).toHaveLength(4);
    expect(blocks.every(b => b.x === 2 && b.w === 2 && b.h === 2)).toBe(true);
  });

  it('vierekkäiset reunaruudut yhdistyvät yhdeksi palikaksi', () => {
    // vaakasuora seinärivi keskellä avointa aluetta
    const W = 8;
    const mask = new Uint8Array(W * W);
    for (let x = 0; x < W; x++) mask[4 * W + x] = mask[5 * W + x] = 1;
    const blocks = buildWallBlocks(mask, W, W, 2);
    expect(blocks).toEqual([{ x: 0, y: 4, w: 8, h: 2 }]);
  });

  it('lentokaari ja suunta', () => {
    expect(arcHeight(0, 100)).toBe(0);
    expect(arcHeight(0.5, 100)).toBe(100);
    expect(arcHeight(1, 100)).toBe(0);
    expect(facingToRotationY(Math.PI / 2)).toBe(-Math.PI / 2);
  });
});
