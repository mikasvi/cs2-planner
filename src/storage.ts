import { Project } from './types';

const KEY = 'cs2planner:projects';

/**
 * Täydentää vanhassa muodossa tallennetut projektit: ennen v0.2:ta
 * pelaajilla ei ollut asetta eikä reittipisteillä liikkumistapaa, ennen
 * v0.23:a projekteissa ei ollut annotaatioita.
 */
export function normalizeProject(p: Project): Project {
  return {
    ...p,
    // diesAt on simulaation tulos, ei suunnitelmaa: ei tuoda tiedostosta
    players: p.players.map(({ diesAt: _dies, ...pl }) => ({
      ...pl,
      weapon: pl.weapon ?? (pl.team === 'CT' ? 'm4' : 'ak'),
      waypoints: pl.waypoints.map(wp => ({ ...wp, wait: wp.wait ?? 0, move: wp.move ?? 'run' })),
    })),
    annotations: Array.isArray(p.annotations) ? p.annotations : [],
  };
}

function readAll(): Record<string, Project> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function listProjects(): string[] {
  return Object.keys(readAll()).sort();
}

export function saveProject(p: Project): void {
  const all = readAll();
  all[p.name] = p;
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function loadProject(name: string): Project | null {
  return readAll()[name] ?? null;
}

export function deleteProject(name: string): void {
  const all = readAll();
  delete all[name];
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function exportProject(p: Project): void {
  const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${p.name || 'taktiikka'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importProjectFile(file: File): Promise<Project> {
  const text = await file.text();
  const p = JSON.parse(text) as Project;
  if (!p || typeof p.mapId !== 'string' || !Array.isArray(p.players)) {
    throw new Error('Virheellinen projektitiedosto');
  }
  return p;
}
