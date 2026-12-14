import { describe, expect, it } from 'vitest';
import {
  HISTORY_LIMIT,
  MERGE_WINDOW_MS,
  historyCommit,
  historyInit,
  historyRedo,
  historyUndo,
} from './history';

describe('kumoa / tee uudelleen', () => {
  it('kumoaa ja tekee uudelleen järjestyksessä', () => {
    let h = historyInit([0]);
    h = historyCommit(h, [1]);
    h = historyCommit(h, [1, 2]);
    h = historyUndo(h);
    expect(h.present).toEqual([1]);
    h = historyUndo(h);
    expect(h.present).toEqual([0]);
    h = historyUndo(h); // ei enempää kumottavaa
    expect(h.present).toEqual([0]);
    h = historyRedo(h);
    h = historyRedo(h);
    expect(h.present).toEqual([1, 2]);
    expect(h.future).toHaveLength(0);
  });

  it('uusi muutos kumoamisen jälkeen tyhjentää tee uudelleen -pinon', () => {
    let h = historyInit('a');
    h = historyCommit(h, 'b');
    h = historyUndo(h);
    h = historyCommit(h, 'c');
    expect(h.future).toHaveLength(0);
    expect(historyRedo(h).present).toBe('c');
    expect(historyUndo(h).present).toBe('a');
  });

  it('sisällöltään sama tila ei lisää askelta', () => {
    const h = historyCommit(historyInit({ a: [1] }), { a: [1] });
    expect(h.past).toHaveLength(0);
  });

  it('saman kentän nopeat muutokset yhdistyvät yhdeksi askeleeksi', () => {
    let h = historyInit(0);
    h = historyCommit(h, 1, { mergeKey: 'wait', now: 0 });
    h = historyCommit(h, 12, { mergeKey: 'wait', now: 300 });
    h = historyCommit(h, 125, { mergeKey: 'wait', now: 600 });
    expect(h.past).toEqual([0]);
    // eri avain tai aikaikkunan jälkeen → uusi askel
    h = historyCommit(h, 126, { mergeKey: 'wait', now: 600 + MERGE_WINDOW_MS });
    h = historyCommit(h, 127, { mergeKey: 'move', now: 600 + MERGE_WINDOW_MS + 1 });
    expect(h.past).toEqual([0, 125, 126]);
    // kumoamisen jälkeen ei yhdistetä edelliseen
    h = historyUndo(h);
    h = historyCommit(h, 200, { mergeKey: 'move', now: 600 + MERGE_WINDOW_MS + 2 });
    expect(h.past).toEqual([0, 125, 126]);
  });

  it('historian pituus on rajattu', () => {
    let h = historyInit(0);
    for (let i = 1; i <= HISTORY_LIMIT + 50; i++) h = historyCommit(h, i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]).toBe(50);
  });
});
