import { MapDef, Team } from './types';
import { MAPS } from './maps';

/**
 * Demojen tuonti. CS2:n .dem-tiedostot ovat Source 2 -protobuf-muotoa, joita
 * ei jäsennetä selaimessa; jäsennys tehdään erillisellä työkalulla (Python
 * demoparser2, ks. tools/dem2json.py) joka tuottaa alla kuvatun JSON-muodon.
 * Sovellus lukee sen ja piirtää oikeat pelaajaliikkeet oikealle kartalle.
 */

/** Tuotavan JSON-tiedoston muoto. x/y ovat CS2:n maailmankoordinaatteja. */
export interface DemoFile {
  map: string; // esim. "de_mirage"
  tickRate?: number;
  duration?: number;
  tracks: {
    team: string; // "CT" | "T" (myös "TERRORIST"/"CT" hyväksytään)
    name: string;
    samples: { t: number; x: number; y: number }[];
  }[];
}

/** Muistissa pidettävä demo: näytteet muunnettu kartan pikselikoordinaatteihin. */
export interface DemoRound {
  mapId: string;
  mapName: string;
  duration: number;
  tracks: DemoTrack[];
}

export interface DemoTrack {
  team: Team;
  name: string;
  samples: { t: number; x: number; y: number }[]; // pikseleitä
}

/** CS2:n maailmankoordinaatti → tutkakuvan pikseli (vakiokaava, sama kuin awpy). */
export function worldToPixel(map: MapDef, wx: number, wy: number): { x: number; y: number } {
  return {
    x: (wx - map.posX) / map.unitsPerPixel,
    y: (map.posY - wy) / map.unitsPerPixel,
  };
}

function normalizeTeam(raw: string): Team {
  const t = raw.toUpperCase();
  if (t === 'T' || t === 'TERRORIST' || t === 'TERRORISTS') return 'T';
  return 'CT';
}

/** Jäsentää ja muuntaa tuodun demo-JSONin. Heittää virheen jos kartta on tuntematon. */
export function parseDemoFile(json: unknown): DemoRound {
  const file = json as DemoFile;
  if (!file || typeof file.map !== 'string' || !Array.isArray(file.tracks)) {
    throw new Error('Virheellinen demo-tiedosto');
  }
  const mapId = file.map.replace(/^de_/, '');
  const map = MAPS.find(m => m.id === mapId);
  if (!map) {
    throw new Error(`Tuntematon kartta: ${file.map}`);
  }

  let maxT = 0;
  const tracks: DemoTrack[] = file.tracks
    .filter(tr => Array.isArray(tr.samples) && tr.samples.length > 0)
    .map(tr => {
      // normalisoi ajat alkamaan nollasta radan ensimmäisen näytteen mukaan
      const t0 = tr.samples[0].t;
      const samples = tr.samples.map(s => {
        const p = worldToPixel(map, s.x, s.y);
        const t = s.t - t0;
        if (t > maxT) maxT = t;
        return { t, x: p.x, y: p.y };
      });
      return { team: normalizeTeam(tr.team), name: String(tr.name ?? '?'), samples };
    });

  if (tracks.length === 0) {
    throw new Error('Demo ei sisällä yhtään pelaajarataa');
  }

  return {
    mapId,
    mapName: map.name,
    duration: file.duration && file.duration > maxT ? file.duration : maxT,
    tracks,
  };
}

/** Pelaajan sijainti demoradalla ajanhetkellä `time` (interpoloi näytteiden välissä). */
export function demoStateAt(track: DemoTrack, time: number): { x: number; y: number } | null {
  const s = track.samples;
  if (s.length === 0) return null;
  if (time <= s[0].t) return { x: s[0].x, y: s[0].y };
  const last = s[s.length - 1];
  if (time >= last.t) return { x: last.x, y: last.y };

  // binäärihaku oikeaan väliin (näytteet ovat aikajärjestyksessä)
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid].t <= time) lo = mid;
    else hi = mid;
  }
  const a = s[lo];
  const b = s[hi];
  const span = b.t - a.t;
  const f = span <= 0 ? 0 : (time - a.t) / span;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

/** Lyhyt jälkiviiva: näytteet aikavälillä [time - window, time]. */
export function demoTrailAt(
  track: DemoTrack,
  time: number,
  windowSec: number,
): { x: number; y: number }[] {
  const pts = track.samples.filter(s => s.t <= time && s.t >= time - windowSec).map(s => ({ x: s.x, y: s.y }));
  const head = demoStateAt(track, time);
  if (head) pts.push(head);
  return pts;
}
