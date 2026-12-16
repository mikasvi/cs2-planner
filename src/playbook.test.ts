import { describe, expect, it } from 'vitest';
import {
  allTags,
  decodeShare,
  encodeShare,
  filterTactics,
  makeBundle,
  mergePlaybook,
  parseBundle,
  parseTags,
  shareCodeFromHash,
  shareUrl,
  uniqueName,
} from './playbook';
import { Project } from './types';

function tactic(name: string, mapId: string, meta: Project['meta'] = {}): Project {
  return {
    name, mapId, annotations: [], meta,
    players: [{
      id: 'p1', name: 'T1', team: 'T', weapon: 'ak',
      waypoints: [
        { x: 100.123456, y: 200.987654, wait: 0, move: 'run' },
        { x: 150, y: 250, wait: 1.5, move: 'walk', utility: { type: 'smoke', x: 300, y: 300 } },
      ],
    }],
  };
}

const ALL = { mapId: 'all', side: 'all' as const, tag: null, query: '' };

describe('pelikirja', () => {
  it('tagit siistitään', () => {
    expect(parseTags(' A execute, eco ,, ECO, ')).toEqual(['a-execute', 'eco']);
  });

  it('suodattaa kartan, puolen, tagin ja haun mukaan, uusin ensin', () => {
    const ps = [
      tactic('A-hyökkäys', 'mirage', { side: 'T', tags: ['a-execute'], updatedAt: 1, notes: 'savut jungleen' }),
      tactic('B-puolustus', 'mirage', { side: 'CT', tags: ['retake'], updatedAt: 3 }),
      tactic('Long', 'dust2', { side: 'T', tags: ['a-execute'], updatedAt: 2 }),
    ];
    expect(filterTactics(ps, ALL).map(p => p.name)).toEqual(['B-puolustus', 'Long', 'A-hyökkäys']);
    expect(filterTactics(ps, { ...ALL, mapId: 'mirage', side: 'T' }).map(p => p.name)).toEqual(['A-hyökkäys']);
    expect(filterTactics(ps, { ...ALL, tag: 'a-execute' })).toHaveLength(2);
    expect(filterTactics(ps, { ...ALL, query: 'JUNGLE savut' }).map(p => p.name)).toEqual(['A-hyökkäys']);
    expect(allTags(ps)[0]).toEqual({ tag: 'a-execute', count: 2 });
  });

  it('tuonti ei kirjoita yli eikä tuo samaa kahdesti', () => {
    const a = tactic('A', 'mirage', { updatedAt: 1 });
    const changed = { ...tactic('A', 'mirage'), players: [] };
    const r = mergePlaybook({ A: a }, [{ ...a, meta: { updatedAt: 99 } }, changed]);
    expect(r.skipped).toEqual(['A']);
    expect(r.renamed).toEqual([['A', 'A (2)']]);
    expect(Object.keys(r.all).sort()).toEqual(['A', 'A (2)']);
    expect(r.all.A).toBe(a);
    // kenttien järjestys ja puuttuvat (undefined) kentät eivät tee taktiikasta eri
    const reordered: Project = { meta: { notes: undefined }, annotations: [], players: a.players, mapId: 'mirage', name: 'A' };
    expect(mergePlaybook({ A: a }, [reordered]).skipped).toEqual(['A']);
    expect(uniqueName('A (2)', n => ['A', 'A (2)'].includes(n))).toBe('A (3)');
  });

  it('pelikirjatiedosto ja yksittäinen projekti kelpaavat tuontiin', () => {
    const ps = [tactic('A', 'mirage'), tactic('B', 'dust2')];
    expect(parseBundle(JSON.parse(JSON.stringify(makeBundle(ps))))).toHaveLength(2);
    expect(parseBundle(tactic('C', 'inferno'))[0].name).toBe('C');
    expect(() => parseBundle({ hello: 1 })).toThrow();
  });

  it('jakolinkki säilyttää taktiikan (luvut pyöristettyinä)', async () => {
    const p = tactic('Jaettu', 'mirage', { side: 'T', tags: ['eco'], notes: 'äöå', createdAt: 5, updatedAt: 6 });
    const code = await encodeShare(p);
    expect(code).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    const url = shareUrl(code, 'http://localhost:5173/#vanha');
    expect(url.startsWith('http://localhost:5173/#t=')).toBe(true);
    const back = await decodeShare(shareCodeFromHash(new URL(url).hash)!);
    expect(back.name).toBe('Jaettu');
    expect(back.meta).toEqual({ side: 'T', tags: ['eco'], notes: 'äöå' });
    expect(back.players[0].waypoints[0].x).toBe(100.12);
    expect(back.players[0].waypoints[1].utility).toEqual({ type: 'smoke', x: 300, y: 300 });
    await expect(decodeShare('1.roskaa')).rejects.toThrow();
    expect(shareCodeFromHash('#muu=1')).toBeNull();
  });
});
