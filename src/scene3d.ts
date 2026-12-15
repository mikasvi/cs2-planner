import { FOV_DEGREES } from './sim';

/**
 * 3D-näkymän puhtaat apufunktiot (ei Three.js-riippuvuutta, jotta ne voi
 * testata). Koordinaatisto: kartan pikseli (x, y) → maailma (x, korkeus, y);
 * yksi maailmayksikkö = yksi tutkakuvan pikseli.
 */

/** Pelaajan korkeus ja silmien korkeus peliyksikköinä (CS2: seisova ~72 u, silmät 64 u). */
export const PLAYER_HEIGHT_UNITS = 72;
export const EYE_HEIGHT_UNITS = 64;
/** Seinien korkeus 3D-näkymässä (likiarvo: kartta on tasainen, korkeuksia ei tunneta). */
export const WALL_HEIGHT_UNITS = 128;
/** Suoran heiton lakikorkeus lentoradan keskellä. */
export const THROW_APEX_UNITS = 160;

/**
 * CS2:n pystysuuntainen näkökenttä 16:9-näytöllä: vaaka-FOV 106,26° →
 * 2·atan(tan(53,13°) / (16/9)) ≈ 73,74°. Three.js:n kamera käyttää pysty-FOV:ta.
 */
export const VERTICAL_FOV_DEGREES =
  (2 * Math.atan(Math.tan(((FOV_DEGREES / 2) * Math.PI) / 180) / (16 / 9)) * 180) / Math.PI;

export interface WallBlock {
  /** Vasen yläkulma ja koko kartan pikseleinä. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Seinäpalikat seinämaskista. Maski jaetaan `cell`-kokoisiin ruutuihin; ruutu
 * on seinää, jos yli puolet sen pikseleistä on seinää. Palikaksi nostetaan
 * vain ne seinäruudut, joiden vieressä (4-naapurusto) on kuljettavaa – kartan
 * ulkopuolinen tyhjä alue ei näin täytä näkymää umpinaisella massalla.
 * Vierekkäiset palikat samalla rivillä yhdistetään (vähemmän piirrettävää).
 */
export function buildWallBlocks(mask: Uint8Array, width: number, height: number, cell: number): WallBlock[] {
  const cw = Math.ceil(width / cell);
  const ch = Math.ceil(height / cell);
  const wall = new Uint8Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      let n = 0;
      let total = 0;
      for (let y = cy * cell; y < Math.min(height, (cy + 1) * cell); y++) {
        for (let x = cx * cell; x < Math.min(width, (cx + 1) * cell); x++) {
          n += mask[y * width + x];
          total++;
        }
      }
      wall[cy * cw + cx] = n * 2 > total ? 1 : 0;
    }
  }
  const isOpen = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < cw && cy < ch && wall[cy * cw + cx] === 0;
  const blocks: WallBlock[] = [];
  for (let cy = 0; cy < ch; cy++) {
    let runStart = -1;
    for (let cx = 0; cx <= cw; cx++) {
      const edge =
        cx < cw &&
        wall[cy * cw + cx] === 1 &&
        (isOpen(cx - 1, cy) || isOpen(cx + 1, cy) || isOpen(cx, cy - 1) || isOpen(cx, cy + 1));
      if (edge && runStart < 0) runStart = cx;
      if (!edge && runStart >= 0) {
        blocks.push({ x: runStart * cell, y: cy * cell, w: (cx - runStart) * cell, h: cell });
        runStart = -1;
      }
    }
  }
  return blocks;
}

/** Kranaatin korkeus lennon osuudella `f` (0…1): paraabeli, laki keskellä. */
export function arcHeight(f: number, apex: number): number {
  const t = Math.max(0, Math.min(1, f));
  return 4 * apex * t * (1 - t);
}

/** Kartan suunta (atan2(dy, dx)) → Three.js:n Y-akselin kierto (malli katsoo +x-suuntaan). */
export function facingToRotationY(facing: number): number {
  return -facing;
}
