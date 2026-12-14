import { describe, expect, it } from 'vitest';
import {
  annotationAt,
  annotationDistance,
  annotationVisibleAt,
  appendPenPoint,
  isMeaningfulShape,
  translateAnnotation,
} from './annotations';
import { normalizeProject } from './storage';
import { Annotation } from './types';

const ann = (a: Partial<Annotation> & Pick<Annotation, 'kind' | 'points'>): Annotation => ({
  id: 'a', color: '#fff', ...a,
});

describe('annotaatiot', () => {
  it('näkyvyysaikaväli', () => {
    const a = ann({ kind: 'arrow', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], from: 5, to: 10 });
    expect(annotationVisibleAt(a, 4.9)).toBe(false);
    expect(annotationVisibleAt(a, 5)).toBe(true);
    expect(annotationVisibleAt(a, 10)).toBe(true);
    expect(annotationVisibleAt(a, 10.1)).toBe(false);
    expect(annotationVisibleAt({ ...a, from: undefined, to: undefined }, 999)).toBe(true);
  });

  it('etäisyys nuoleen, alueeseen, kynäviivaan ja tekstiin', () => {
    const arrow = ann({ kind: 'arrow', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] });
    expect(annotationDistance(arrow, 50, 7, 0, 0)).toBeCloseTo(7);
    expect(annotationDistance(arrow, 110, 0, 0, 0)).toBeCloseTo(10);
    const circle = ann({ kind: 'circle', points: [{ x: 0, y: 0 }, { x: 30, y: 0 }] });
    expect(annotationDistance(circle, 10, 10, 0, 0)).toBe(0); // sisällä
    expect(annotationDistance(circle, 40, 0, 0, 0)).toBeCloseTo(10);
    const pen = ann({ kind: 'pen', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] });
    expect(annotationDistance(pen, 13, 5, 0, 0)).toBeCloseTo(3);
    const text = ann({ kind: 'text', points: [{ x: 50, y: 50 }], text: 'A' });
    expect(annotationDistance(text, 58, 50, 10, 5)).toBe(0);
    expect(annotationDistance(text, 65, 50, 10, 5)).toBeCloseTo(5);
  });

  it('osuma palauttaa päällimmäisen näkyvän annotaation', () => {
    const a = ann({ id: 'alla', kind: 'circle', points: [{ x: 0, y: 0 }, { x: 50, y: 0 }] });
    const b = ann({ id: 'päällä', kind: 'circle', points: [{ x: 0, y: 0 }, { x: 20, y: 0 }] });
    const hidden = ann({ id: 'piilossa', kind: 'circle', points: [{ x: 0, y: 0 }, { x: 20, y: 0 }], from: 30 });
    expect(annotationAt([a, b, hidden], 5, 5, 0, 3, 6, 12)?.id).toBe('päällä');
    expect(annotationAt([a, b], 40, 0, 0, 3, 6, 12)?.id).toBe('alla');
    expect(annotationAt([a, b], 200, 200, 0, 3, 6, 12)).toBeNull();
  });

  it('siirto ja kynäviivan harvennus', () => {
    const moved = translateAnnotation(ann({ kind: 'arrow', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }), 10, -1);
    expect(moved.points).toEqual([{ x: 11, y: 1 }, { x: 13, y: 3 }]);
    let pts = appendPenPoint([], 0, 0, 2);
    pts = appendPenPoint(pts, 1, 0, 2); // liian lähellä
    pts = appendPenPoint(pts, 3, 0, 2);
    expect(pts).toEqual([{ x: 0, y: 0 }, { x: 3, y: 0 }]);
  });

  it('vahinkoklikki ei tuota muotoa', () => {
    expect(isMeaningfulShape('arrow', [{ x: 0, y: 0 }, { x: 2, y: 0 }], 5)).toBe(false);
    expect(isMeaningfulShape('arrow', [{ x: 0, y: 0 }, { x: 8, y: 0 }], 5)).toBe(true);
    expect(isMeaningfulShape('pen', [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }], 5)).toBe(true);
    expect(isMeaningfulShape('text', [{ x: 0, y: 0 }], 5)).toBe(true);
  });

  it('vanha projekti ilman annotaatioita saa tyhjän listan', () => {
    const p = normalizeProject({ name: 'x', mapId: 'mirage', players: [] });
    expect(p.annotations).toEqual([]);
  });
});
