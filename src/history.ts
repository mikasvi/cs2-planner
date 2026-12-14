import { useCallback, useState } from 'react';

/** Kumoamishistoria: menneet tilat, nykyinen ja kumotut (tee uudelleen). */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  /** Edellisen muutoksen yhdistämisavain ja aika (ks. `mergeKey`). */
  lastKey?: string;
  lastAt?: number;
}

/** Montako askelta muistetaan. */
export const HISTORY_LIMIT = 200;
/** Saman kentän peräkkäiset muutokset tämän ajan sisällä ovat yksi kumoamisaskel. */
export const MERGE_WINDOW_MS = 1000;

export function historyInit<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export interface CommitOptions {
  /**
   * Yhdistämisavain: jos edellinen muutos oli samalla avaimella ja alle
   * MERGE_WINDOW_MS sitten, muutos korvaa sen (esim. numerokenttään
   * kirjoittaminen merkki kerrallaan on yksi askel).
   */
  mergeKey?: string;
  now?: number;
}

/** Uusi tila historiaan. Sisällöltään muuttumaton tila ei lisää askelta. */
export function historyCommit<T>(h: History<T>, next: T, opts: CommitOptions = {}): History<T> {
  if (next === h.present || JSON.stringify(next) === JSON.stringify(h.present)) return h;
  const now = opts.now ?? Date.now();
  const merge =
    opts.mergeKey !== undefined &&
    opts.mergeKey === h.lastKey &&
    h.lastAt !== undefined &&
    now - h.lastAt < MERGE_WINDOW_MS;
  const past = merge ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT);
  return { past, present: next, future: [], lastKey: opts.mergeKey, lastAt: now };
}

export function historyUndo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h;
  return {
    past: h.past.slice(0, -1),
    present: h.past[h.past.length - 1],
    future: [h.present, ...h.future],
  };
}

export function historyRedo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h;
  return {
    past: [...h.past, h.present],
    present: h.future[0],
    future: h.future.slice(1),
  };
}

export type Updater<T> = T | ((prev: T) => T);

/**
 * useState-korvike, jossa on kumoa/tee uudelleen. `set` toimii kuten
 * Reactin setState; `reset` aloittaa uuden historian (esim. projektin avaus).
 */
export function useHistory<T>(initial: T) {
  const [h, setH] = useState(() => historyInit(initial));
  const set = useCallback((u: Updater<T>, opts?: CommitOptions) => {
    setH(prev => {
      const next = typeof u === 'function' ? (u as (p: T) => T)(prev.present) : u;
      return historyCommit(prev, next, opts);
    });
  }, []);
  const undo = useCallback(() => setH(historyUndo), []);
  const redo = useCallback(() => setH(historyRedo), []);
  const reset = useCallback((value: T) => setH(historyInit(value)), []);
  return {
    value: h.present,
    set,
    undo,
    redo,
    reset,
    canUndo: h.past.length > 0,
    canRedo: h.future.length > 0,
  };
}
