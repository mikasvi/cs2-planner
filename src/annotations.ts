import { Annotation, AnnotationKind } from './types';

/** Annotaatiotyökalut sivupalkkiin. */
export const ANNOTATION_TOOLS: Record<AnnotationKind, { label: string; hint: string }> = {
  text: { label: 'Teksti', hint: 'klikkaa kohtaa, johon teksti tulee' },
  arrow: { label: 'Nuoli', hint: 'raahaa alusta kärkeen' },
  circle: { label: 'Alue', hint: 'raahaa keskeltä reunaan' },
  pen: { label: 'Kynä', hint: 'piirrä vapaasti raahaamalla' },
};

/** Valittavat värit (joukkueiden värit + korostusvärit). */
export const ANNOTATION_COLORS = ['#ffffff', '#ff5a5a', '#e8b34b', '#5aa2e8', '#6fdc8c', '#b48cff'];

/** Näkyykö annotaatio ajanhetkellä `time`? Puuttuva raja = aina. */
export function annotationVisibleAt(a: Annotation, time: number): boolean {
  return (a.from === undefined || time >= a.from) && (a.to === undefined || time <= a.to);
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Etäisyys pisteestä annotaatioon karttapikseleinä. Tekstin osuma-alue on
 * likimääräinen laatikko (`textHalfWidth` × `textHalfHeight`), koska
 * todellinen leveys riippuu fontista.
 */
export function annotationDistance(
  a: Annotation, x: number, y: number, textHalfWidth: number, textHalfHeight: number,
): number {
  const p = a.points;
  switch (a.kind) {
    case 'text': {
      const dx = Math.max(0, Math.abs(x - p[0].x) - textHalfWidth);
      const dy = Math.max(0, Math.abs(y - p[0].y) - textHalfHeight);
      return Math.hypot(dx, dy);
    }
    case 'circle': {
      // kehä ja sisäalue ovat molemmat tartuttavia
      const r = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
      return Math.max(0, Math.hypot(x - p[0].x, y - p[0].y) - r);
    }
    default: {
      if (p.length === 1) return Math.hypot(x - p[0].x, y - p[0].y);
      let best = Infinity;
      for (let i = 1; i < p.length; i++) {
        best = Math.min(best, distToSegment(x, y, p[i - 1].x, p[i - 1].y, p[i].x, p[i].y));
      }
      return best;
    }
  }
}

/**
 * Päällimmäinen (viimeksi piirretty) näkyvä annotaatio kohdassa (x, y),
 * toleranssi karttapikseleinä. `charWidth` ja `lineHeight` arvioivat
 * tekstin kokoa karttapikseleinä.
 */
export function annotationAt(
  annotations: Annotation[], x: number, y: number, time: number,
  tolerance: number, charWidth: number, lineHeight: number,
): Annotation | null {
  for (let i = annotations.length - 1; i >= 0; i--) {
    const a = annotations[i];
    if (!annotationVisibleAt(a, time)) continue;
    const halfW = ((a.text?.length ?? 0) * charWidth) / 2;
    if (annotationDistance(a, x, y, halfW, lineHeight / 2) <= tolerance) return a;
  }
  return null;
}

/** Siirtää kaikkia annotaation pisteitä (dx, dy). */
export function translateAnnotation(a: Annotation, dx: number, dy: number): Annotation {
  return { ...a, points: a.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
}

/**
 * Lisää kynäviivaan pisteen vain, jos se on vähintään `minDist` päässä
 * edellisestä (hiiren tapahtumia tulee paljon; viiva pysyy kevyenä).
 */
export function appendPenPoint(
  points: { x: number; y: number }[], x: number, y: number, minDist: number,
): { x: number; y: number }[] {
  const last = points[points.length - 1];
  if (last && Math.hypot(x - last.x, y - last.y) < minDist) return points;
  return [...points, { x, y }];
}

/** Onko piirretty muoto tarpeeksi iso tallennettavaksi (vahinkoklikit pois)? */
export function isMeaningfulShape(kind: AnnotationKind, points: { x: number; y: number }[], minSize: number): boolean {
  if (kind === 'text') return points.length >= 1;
  if (points.length < 2) return false;
  if (kind === 'pen') {
    let len = 0;
    for (let i = 1; i < points.length; i++) len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    return len >= minSize;
  }
  return Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) >= minSize;
}
