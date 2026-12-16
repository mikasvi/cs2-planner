import { makeBundle, mergePlaybook, parseBundle, uniqueName } from './playbook';
import { Project, TacticMeta } from './types';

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
    meta: normalizeMeta(p.meta),
  };
}

/** Pelikirjan tiedot vain tunnetuin, oikeantyyppisin kentin (tiedosto voi olla muokattu). */
function normalizeMeta(m: TacticMeta | undefined): TacticMeta {
  if (!m || typeof m !== 'object') return {};
  const out: TacticMeta = {};
  if (m.side === 'T' || m.side === 'CT') out.side = m.side;
  if (Array.isArray(m.tags)) out.tags = m.tags.filter((t): t is string => typeof t === 'string');
  if (typeof m.notes === 'string') out.notes = m.notes;
  if (m.odds && typeof m.odds.pT === 'number' && typeof m.odds.pCt === 'number') {
    out.odds = { pT: m.odds.pT, pCt: m.odds.pCt };
  }
  if (typeof m.createdAt === 'number') out.createdAt = m.createdAt;
  if (typeof m.updatedAt === 'number') out.updatedAt = m.updatedAt;
  return out;
}

export function readAll(): Record<string, Project> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function listProjects(): string[] {
  return Object.keys(readAll()).sort();
}

function writeAll(all: Record<string, Project>): void {
  localStorage.setItem(KEY, JSON.stringify(all));
}

/** Kaikki tallennetut taktiikat normalisoituina (pelikirjaa varten). */
export function allProjects(): Project[] {
  return Object.values(readAll()).map(normalizeProject);
}

/** Tallentaa taktiikan; luontiaika säilyy, muokkausaika päivittyy. */
export function saveProject(p: Project): void {
  const all = readAll();
  const now = Date.now();
  all[p.name] = { ...p, meta: { ...p.meta, createdAt: all[p.name]?.meta?.createdAt ?? p.meta?.createdAt ?? now, updatedAt: now } };
  writeAll(all);
}

/** Kopio taktiikasta vapaalla nimellä; palauttaa uuden nimen. */
export function duplicateProject(name: string): string | null {
  const all = readAll();
  const src = all[name];
  if (!src) return null;
  const copy = uniqueName(`${name} (kopio)`, n => n in all);
  const now = Date.now();
  all[copy] = { ...src, name: copy, meta: { ...src.meta, createdAt: now, updatedAt: now } };
  writeAll(all);
  return copy;
}

export function loadProject(name: string): Project | null {
  return readAll()[name] ?? null;
}

export function deleteProject(name: string): void {
  const all = readAll();
  delete all[name];
  writeAll(all);
}

function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportProject(p: Project): void {
  downloadJson(p, `${p.name || 'taktiikka'}.json`);
}

/** Koko pelikirja yhtenä tiedostona. */
export function exportPlaybook(): number {
  const ps = allProjects();
  downloadJson(makeBundle(ps), `pelikirja-${new Date().toISOString().slice(0, 10)}.json`);
  return ps.length;
}

/**
 * Tuo pelikirjan (tai yksittäisen taktiikan) tiedostosta. Mitään ei
 * kirjoiteta yli: samanniminen eri taktiikka saa uuden nimen.
 */
export async function importPlaybookFile(file: File) {
  const incoming = parseBundle(JSON.parse(await file.text())).map(normalizeProject);
  // verrataan normalisoituina, jotta vanhassa muodossa tallennettu ei näytä erilaiselta
  const existing = Object.fromEntries(Object.entries(readAll()).map(([k, p]) => [k, normalizeProject(p)]));
  const r = mergePlaybook(existing, incoming);
  writeAll(r.all);
  return r;
}

export async function importProjectFile(file: File): Promise<Project> {
  const text = await file.text();
  const p = JSON.parse(text) as Project;
  if (!p || typeof p.mapId !== 'string' || !Array.isArray(p.players)) {
    throw new Error('Virheellinen projektitiedosto');
  }
  return p;
}
