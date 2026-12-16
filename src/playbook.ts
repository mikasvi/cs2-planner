/**
 * Pelikirja: tallennetut taktiikat karttoineen, puolineen ja tageineen,
 * niiden haku ja suodatus, koko pelikirjan vienti ja tuonti sekä
 * jakolinkki, jossa taktiikka kulkee pakattuna osoitteen #-osassa.
 *
 * #-osa ei lähde palvelimelle, joten linkin sisältö pysyy selaimessa.
 */
import { Project, TacticMeta, Team } from './types';

export const PLAYBOOK_FORMAT = 'cs2-planner-playbook';
export const PLAYBOOK_VERSION = 1;
/** Jakolinkin muotoversio (osoitteessa ennen pistettä). */
const SHARE_VERSION = '1';
const MAX_TAG_LENGTH = 24;

export interface PlaybookFilter {
  /** 'all' = kaikki kartat. */
  mapId: string;
  side: Team | 'all';
  tag: string | null;
  query: string;
}

/** Pilkuilla erotetut tagit: pienet kirjaimet, ei tyhjiä eikä toistoja. */
export function parseTags(input: string): string[] {
  const out: string[] = [];
  for (const raw of input.split(',')) {
    const t = raw.trim().toLowerCase().replace(/\s+/g, '-').slice(0, MAX_TAG_LENGTH);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Heittojen määrät tyypeittäin ja pelaajat puolittain korttia varten. */
export function tacticStats(p: Project) {
  const utility: Record<string, number> = {};
  let ct = 0;
  let t = 0;
  for (const pl of p.players) {
    if (pl.team === 'CT') ct++;
    else t++;
    for (const wp of pl.waypoints) if (wp.utility) utility[wp.utility.type] = (utility[wp.utility.type] ?? 0) + 1;
  }
  return { ct, t, utility };
}

function matchesQuery(p: Project, q: string): boolean {
  if (!q) return true;
  const hay = [p.name, p.meta?.notes ?? '', ...(p.meta?.tags ?? []), ...p.players.map(pl => pl.name)]
    .join(' ')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every(word => hay.includes(word));
}

/** Suodatetut taktiikat, uusimmin muokattu ensin. */
export function filterTactics(projects: Project[], f: PlaybookFilter): Project[] {
  return projects
    .filter(p => f.mapId === 'all' || p.mapId === f.mapId)
    .filter(p => f.side === 'all' || p.meta?.side === f.side)
    .filter(p => !f.tag || (p.meta?.tags ?? []).includes(f.tag))
    .filter(p => matchesQuery(p, f.query.trim()))
    .sort((a, b) => (b.meta?.updatedAt ?? 0) - (a.meta?.updatedAt ?? 0) || a.name.localeCompare(b.name, 'fi'));
}

/** Kaikki tagit käyttömäärineen, yleisin ensin. */
export function allTags(projects: Project[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of projects) for (const t of p.meta?.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'fi'));
}

/** Vapaa nimi: "Nimi", "Nimi (2)", "Nimi (3)", … */
export function uniqueName(name: string, taken: (n: string) => boolean): string {
  if (!taken(name)) return name;
  const base = name.replace(/ \(\d+\)$/, '');
  for (let i = 2; ; i++) {
    const n = `${base} (${i})`;
    if (!taken(n)) return n;
  }
}

/** JSON avaimet aakkosjärjestyksessä: kenttien järjestys ei vaikuta vertailuun. */
function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    const entries = Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${stableStringify(x)}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Sisältö vertailuun ilman aikaleimoja (sama taktiikka ei tuo kopiota). */
export function contentKey(p: Project): string {
  const { createdAt: _c, updatedAt: _u, odds: _o, ...meta } = p.meta ?? {};
  return stableStringify({ mapId: p.mapId, players: p.players, annotations: p.annotations ?? [], meta });
}

/**
 * Liittää tuodut taktiikat pelikirjaan. Samanniminen ja samansisältöinen
 * ohitetaan; samanniminen mutta eri sisältöinen tuodaan uudella nimellä,
 * joten mitään ei kirjoiteta yli.
 */
export function mergePlaybook(
  existing: Record<string, Project>, incoming: Project[],
): { all: Record<string, Project>; added: string[]; skipped: string[]; renamed: [string, string][] } {
  const all = { ...existing };
  const added: string[] = [];
  const skipped: string[] = [];
  const renamed: [string, string][] = [];
  for (const p of incoming) {
    const same = all[p.name];
    if (same && contentKey(same) === contentKey(p)) {
      skipped.push(p.name);
      continue;
    }
    const name = uniqueName(p.name, n => n in all);
    if (name !== p.name) renamed.push([p.name, name]);
    all[name] = { ...p, name };
    added.push(name);
  }
  return { all, added, skipped, renamed };
}

export interface PlaybookBundle {
  format: typeof PLAYBOOK_FORMAT;
  version: number;
  exportedAt: number;
  tactics: Project[];
}

export function makeBundle(projects: Project[]): PlaybookBundle {
  return { format: PLAYBOOK_FORMAT, version: PLAYBOOK_VERSION, exportedAt: Date.now(), tactics: projects };
}

function isProject(x: unknown): x is Project {
  const p = x as Project;
  return !!p && typeof p.name === 'string' && typeof p.mapId === 'string' && Array.isArray(p.players);
}

/** Pelikirjatiedosto tai yksittäinen projekti (vanha vienti) taktiikkalistaksi. */
export function parseBundle(json: unknown): Project[] {
  const b = json as Partial<PlaybookBundle>;
  if (b && b.format === PLAYBOOK_FORMAT && Array.isArray(b.tactics)) {
    const ok = b.tactics.filter(isProject);
    if (ok.length === 0) throw new Error('Pelikirjassa ei ole taktiikoita');
    return ok;
  }
  if (isProject(json)) return [json];
  throw new Error('Tiedosto ei ole pelikirja eikä taktiikka');
}

// --- jakolinkki ---

/** Pyöristää luvut (koordinaatit 0,01 px tarkkuuteen) linkin lyhentämiseksi. */
function roundNumbers(v: unknown): unknown {
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  if (Array.isArray(v)) return v.map(roundNumbers);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roundNumbers(x)]));
  }
  return v;
}

function toBase64Url(bytes: Uint8Array<ArrayBuffer>): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** Taktiikka pakattuna osoitteeseen sopivaksi merkkijonoksi. Aikaleimat jätetään pois. */
export async function encodeShare(p: Project): Promise<string> {
  const { createdAt: _c, updatedAt: _u, odds: _o, ...meta } = p.meta ?? {};
  const payload = roundNumbers({
    name: p.name, mapId: p.mapId, players: p.players, annotations: p.annotations ?? [],
    ...(Object.keys(meta).length ? { meta } : {}),
  });
  const json = new TextEncoder().encode(JSON.stringify(payload));
  return `${SHARE_VERSION}.${toBase64Url(await pipe(json, new CompressionStream('deflate-raw')))}`;
}

/** Jakolinkin merkkijono takaisin taktiikaksi; heittää virheen, jos linkki on rikki. */
export async function decodeShare(code: string): Promise<Project> {
  const dot = code.indexOf('.');
  if (dot < 0 || code.slice(0, dot) !== SHARE_VERSION) throw new Error('Tuntematon linkin muoto');
  const bytes = await pipe(fromBase64Url(code.slice(dot + 1)), new DecompressionStream('deflate-raw'));
  const p = JSON.parse(new TextDecoder().decode(bytes));
  if (!isProject(p)) throw new Error('Linkissä ei ole taktiikkaa');
  return p;
}

const SHARE_PARAM = 't';

/** Jakolinkki tämän sivun osoitteeseen. */
export function shareUrl(code: string, base: string): string {
  return `${base.split('#')[0]}#${SHARE_PARAM}=${code}`;
}

/** Osoitteen #-osasta jakokoodi, jos sellainen on. */
export function shareCodeFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get(SHARE_PARAM);
}

/** Tiivis kuvaus tagien ja puolen kanssa (esim. kortin alaotsikko). */
export function describeMeta(meta: TacticMeta | undefined): string {
  const parts: string[] = [];
  if (meta?.side) parts.push(meta.side);
  if (meta?.tags?.length) parts.push(meta.tags.map(t => `#${t}`).join(' '));
  return parts.join(' · ');
}
