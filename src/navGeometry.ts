import { NavGraph } from './nav';
import { NavHeightIndex, areaHeightAt, areasAt } from './navHeight';
import { MapDef } from './types';

/**
 * Likimääräinen karttageometria nav-verkosta, kun oikeaa törmäysgeometriaa
 * ei ole saatavilla. Nav-verkko kertoo, missä voi kävellä ja millä
 * korkeudella; esteet päätellään sen reunoista:
 *
 * - lattiat: nav-alueet sellaisinaan (ylempi kerros peittää alemman)
 * - seinä: reunan takana ei ole kuljettavaa aluetta lähietäisyydellä
 * - laatikko/koroke: reunan takana (raon jälkeen) on korkeampi alue → este
 *   ulottuu korokkeen pinnan tasolle, jolloin sen yli näkee
 * - reunus: reunan takana on matalampi alue → seinämä alemmalta lattialta
 *   hieman nykyisen lattian yläpuolelle (kaide), alas näkee
 *
 * Nav-verkon reikä voi olla seinä tai vain pieni esine (tolppa, tynnyri).
 * Jos tutkakuvan seinämaski annetaan, täyskorkea seinä syntyy vain, kun
 * maski näyttää seinää reunan takana; muuten reikä ei estä näkyvyyttä.
 * Ikkunoita ja matalia seiniä kumpikaan ei tunne, joten ne ovat seiniä. Tulos on samaa muotoa kuin awpy:n kolmioverkko (float32,
 * 9 lukua kolmiota kohden, pelin maailmayksiköt).
 */

/** Seinän korkeus lattiasta (u), kun reunan takana ei ole mitään. */
export const NAV_WALL_HEIGHT_UNITS = 128;
/** Tätä pienempi korkeusero naapurialueeseen ei ole este (porras). */
const STEP_UNITS = 40;
/** Reunuksen kaiteen korkeus ylemmän lattian yläpuolella (u). */
const RAIL_UNITS = 0;
/** Seinä alkaa hieman lattian alapuolelta, ettei säde livahda raosta. */
const SINK_UNITS = 16;
/** Reunan näytteistysväli (u). */
const SAMPLE_UNITS = 10;
/** Etäisyydet reunasta, joilta naapurialuetta etsitään (u). */
const PROBE_UNITS = [12, 28, 44, 64];
/** Yhdistetään vierekkäiset näytteet, jos korkeudet eroavat alle tämän (u). */
const MERGE_UNITS = 6;

interface Sample {
  t: number;
  bottom: number;
  top: number;
  /** Esteen etäisyys reunasta ulospäin (px): seinä on siellä, missä maski sen näyttää. */
  off: number;
}

/** Korokkeen yläreunaa lasketaan hieman, ettei silmien tasolla oleva pinta raapaise sädettä (u). */
const BOX_MARGIN_UNITS = 4;

export function buildNavGeometry(
  g: NavGraph, idx: NavHeightIndex, map: MapDef, wallMask?: Uint8Array,
): Float32Array {
  const upp = map.unitsPerPixel;
  const wx = (x: number) => map.posX + x * upp;
  const wy = (y: number) => map.posY - y * upp;
  const out: number[] = [];
  const quad = (
    ax: number, ay: number, bx: number, by: number,
    ab: number, at: number, bb: number, bt: number,
  ) => {
    const x0 = wx(ax), y0 = wy(ay), x1 = wx(bx), y1 = wy(by);
    out.push(x0, y0, ab, x1, y1, bb, x1, y1, bt);
    out.push(x0, y0, ab, x1, y1, bt, x0, y0, at);
  };

  for (let i = 0; i < g.n; i++) {
    const pts = g.corners[i];
    const zs = g.cornerZ[i];
    // lattia
    if (pts.length >= 3) {
      for (let k = 1; k + 1 < pts.length; k++) {
        out.push(
          wx(pts[0].x), wy(pts[0].y), zs[0],
          wx(pts[k].x), wy(pts[k].y), zs[k],
          wx(pts[k + 1].x), wy(pts[k + 1].y), zs[k + 1],
        );
      }
    }
    // reunat
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k];
      const b = pts[(k + 1) % pts.length];
      const za = zs[k];
      const zb = zs[(k + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;
      // ulkonormaali: poispäin alueen keskipisteestä
      let nx = (b.y - a.y) / len;
      let ny = -(b.x - a.x) / len;
      const mx = (a.x + b.x) / 2 - g.cx[i];
      const my = (a.y + b.y) / 2 - g.cy[i];
      if (nx * mx + ny * my < 0) {
        nx = -nx;
        ny = -ny;
      }
      const steps = Math.max(1, Math.round((len * upp) / SAMPLE_UNITS));
      const samples: (Sample | null)[] = [];
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        const px = a.x + (b.x - a.x) * t;
        const py = a.y + (b.y - a.y) * t;
        const z = za + (zb - za) * t;
        samples.push(classify(idx, g, i, px, py, z, nx, ny, upp, t, map, wallMask));
      }
      emitRuns(samples, steps, a, b, nx, ny, quad);
    }
  }
  return new Float32Array(out);
}

/** Mikä este reunan kohdassa on (null = ei estettä). */
function classify(
  idx: NavHeightIndex, g: NavGraph, self: number,
  px: number, py: number, z: number, nx: number, ny: number, upp: number, t: number,
  map: MapDef, wallMask?: Uint8Array,
): Sample | null {
  const wall = (): Sample | null => {
    const off = wallMask ? maskWallDistance(wallMask, map, px, py, nx, ny, upp) : 0;
    return off === null ? null : { t, bottom: z - SINK_UNITS, top: z + NAV_WALL_HEIGHT_UNITS, off };
  };
  for (const d of PROBE_UNITS) {
    const qx = px + (nx * d) / upp;
    const qy = py + (ny * d) / upp;
    const hits = areasAt(idx, qx, qy).filter(j => j !== self);
    if (hits.length === 0) continue;
    // lähin kerros tämän reunan korkeuteen nähden
    let best = Infinity;
    for (const j of hits) {
      const h = areaHeightAt(g, j, qx, qy);
      if (Math.abs(h - z) < Math.abs(best - z)) best = h;
    }
    const dz = best - z;
    if (Math.abs(dz) <= STEP_UNITS) {
      // vieressä (tai pienen raon takana) samassa tasossa: ei estettä,
      // paitsi raon ollessa leveä – silloin välissä on ohut seinä
      return d <= PROBE_UNITS[0] ? null : wall();
    }
    if (dz > 0) {
      // koroke tai laatikko: este korokkeen pintaan asti
      return {
        t, bottom: z - SINK_UNITS, top: best - BOX_MARGIN_UNITS,
        off: Math.max(0, d - PROBE_UNITS[0]) / upp,
      };
    }
    // reunus alas: seinämä alemmalta lattialta kaiteen korkeuteen
    return { t, bottom: best - SINK_UNITS, top: z + RAIL_UNITS, off: 0 };
  }
  // ei mitään lähellä: seinä
  return wall();
}

/**
 * Etäisyys (px) reunasta ensimmäiseen seinämaskin seinäpikseliin ulospäin,
 * enintään viimeisen koettimen etäisyydellä; null = maski ei näytä seinää.
 */
function maskWallDistance(
  mask: Uint8Array, map: MapDef, px: number, py: number, nx: number, ny: number, upp: number,
): number | null {
  const reach = PROBE_UNITS[PROBE_UNITS.length - 1] / upp;
  for (let d = 0; d <= reach; d += 0.5) {
    const x = Math.round(px + nx * d);
    const y = Math.round(py + ny * d);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return d;
    if (mask[y * map.width + x] === 1) return d;
  }
  return null;
}

/** Yhdistää peräkkäiset samankaltaiset näytteet nelikulmioiksi reunan suuntaisesti. */
function emitRuns(
  samples: (Sample | null)[], steps: number,
  a: { x: number; y: number }, b: { x: number; y: number }, nx: number, ny: number,
  quad: (ax: number, ay: number, bx: number, by: number, ab: number, at: number, bb: number, bt: number) => void,
) {
  let run: { s0: number; first: Sample; last: Sample; s1: number } | null = null;
  const flush = () => {
    if (!run) return;
    const t0 = run.s0 / steps;
    const t1 = (run.s1 + 1) / steps;
    const o0 = run.first.off;
    const o1 = run.last.off;
    quad(
      a.x + (b.x - a.x) * t0 + nx * o0, a.y + (b.y - a.y) * t0 + ny * o0,
      a.x + (b.x - a.x) * t1 + nx * o1, a.y + (b.y - a.y) * t1 + ny * o1,
      run.first.bottom, run.first.top, run.last.bottom, run.last.top,
    );
    run = null;
  };
  for (let s = 0; s < samples.length; s++) {
    const smp = samples[s];
    if (!smp) {
      flush();
      continue;
    }
    if (
      run &&
      Math.abs(smp.bottom - run.last.bottom) < MERGE_UNITS &&
      Math.abs(smp.top - run.last.top) < MERGE_UNITS &&
      Math.abs(smp.off - run.last.off) < 1
    ) {
      run.last = smp;
      run.s1 = s;
    } else {
      flush();
      run = { s0: s, first: smp, last: smp, s1: s };
    }
  }
  flush();
}
