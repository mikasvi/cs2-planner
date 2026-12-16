import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapCanvas } from './components/MapCanvas';
import { Timeline, contactColor } from './components/Timeline';
import { TriggerEditor } from './components/TriggerEditor';
import type { CameraMode } from './components/Map3D';

// 3D-näkymä (Three.js) ladataan vasta tarvittaessa, ettei se kasvata pääpakettia
const Map3D = lazy(() => import('./components/Map3D'));
import { MAPS } from './maps';
import { MOVE_MODES, UTILITIES, WEAPONS, routeEndTime, utilityEvents } from './sim';
import {
  deleteProject,
  exportProject,
  importProjectFile,
  listProjects,
  loadProject,
  normalizeProject,
  saveProject,
} from './storage';
import { resolveTriggers, triggerKey } from './sync';
import { CommitOptions, Updater, useHistory } from './history';
import { ANNOTATION_COLORS, ANNOTATION_TOOLS, translateAnnotation } from './annotations';
import { ResolvedUtility, fireExposures, resolveUtilityEvents } from './utility';
import { Annotation, AnnotationKind, ArmorLevel, Mode, MoveModeId, Player, SkillLevel, SyncTrigger, Team, UtilityThrow, UtilityType, WeaponId } from './types';
import {
  FlashBlind,
  blindRemaining,
  buildWallMask,
  contactIntervals,
  contactsAt,
  describeContact,
  flashBlinds,
  fovConesAt,
  hasLineOfSight,
} from './vision';
import { THROW_POWERS, ThrowPower, maxThrowRangePx, simulateBounce, solveBounceToTarget } from './bounce';
import { DemoRound, demoStateAt, demoTrailAt, parseDemoFile } from './demo';
import {
  NavGrid,
  buildDistanceField,
  buildNavGrid,
  cellCenter,
  findRoute,
  pathToCell,
  stringPull,
} from './pathfind';
import { NavGraph, areaAt, buildNavGraph, navDistanceField, navPathPoints } from './nav';
import { buildBvh } from './bvh';
import { ARMORS, SKILLS, describeDuel, killedAt, shotLinesAt } from './duel';
import { resolveRound } from './round';
import { buildNavGeometry } from './navGeometry';
import { buildNavHeightIndex } from './navHeight';
import { createSight3D, loadTriangles } from './sight3d';

type ThrowMethod = 'autoRunThrow' | 'manual';

/** CS2-kierroksen pituus sekunteina; aikajanan vähimmäiskesto. */
const ROUND_TIME = 115;

let idCounter = 0;
/** Heiton realismihuomautus reittilistaan (ilmaräjähdys, sammuminen). */
function utilityNote(u: ResolvedUtility | undefined): string | null {
  if (!u) return null;
  if (u.type === 'molotov' && u.airburst) return 'räjähtää ilmassa – ei tulta';
  if (u.type === 'molotov' && u.extinguishedAt !== undefined) {
    return u.extinguishedAt <= u.landTime + 1e-6 ? 'savu estää syttymisen' : `sammuu savuun ${u.extinguishedAt.toFixed(1)} s`;
  }
  if ((u.type === 'flash' || u.type === 'he') && u.airburst) return `räjähtää ilmassa ${u.landTime.toFixed(1)} s`;
  return null;
}

/** Tyhjä numerokenttä = undefined (raja puuttuu). */
function parseOptional(v: string): number | undefined {
  if (v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, n) : undefined;
}

function newId(): string {
  return `p${Date.now().toString(36)}_${idCounter++}`;
}

/**
 * Katsomissuunta pelin yaw-asteina (−180…180, 0 = itä, 90 = pohjoinen),
 * kuten `getpos` näyttää. Tutkakuvan y-akseli osoittaa alas, joten etumerkki
 * käännetään.
 */
function aimDegrees(angle: number): number {
  const deg = Math.round((-angle * 180) / Math.PI);
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/** Kumoamishistorian kattama suunnitelma. */
interface PlanDoc {
  players: Player[];
  annotations: Annotation[];
}
const EMPTY_DOC: PlanDoc = { players: [], annotations: [] };

export default function App() {
  const [mapId, setMapId] = useState(MAPS[0].id);
  // pelaajat, reitit ja annotaatiot kumoamishistorian kanssa (Ctrl+Z / Ctrl+Y)
  const history = useHistory<PlanDoc>(EMPTY_DOC);
  const { players, annotations } = history.value;
  const commitDoc = history.set;
  const setPlayers = useCallback(
    (u: Updater<Player[]>, opts?: CommitOptions) =>
      commitDoc(d => ({ ...d, players: typeof u === 'function' ? u(d.players) : u }), opts),
    [commitDoc],
  );
  const setAnnotations = useCallback(
    (u: Updater<Annotation[]>, opts?: CommitOptions) =>
      commitDoc(d => ({ ...d, annotations: typeof u === 'function' ? u(d.annotations) : u }), opts),
    [commitDoc],
  );
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [view3d, setView3d] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('orbit');
  const [annColor, setAnnColor] = useState(ANNOTATION_COLORS[0]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'select' });
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [projectName, setProjectName] = useState('uusi-taktiikka');
  const [showSoundRadius, setShowSoundRadius] = useState(true);
  const [showVision, setShowVision] = useState(true);
  const [showFov, setShowFov] = useState(true);
  // katsomissuunnan raahauksen esikatselu: vain kartioille, ei raskaaseen kohtaamisanalyysiin
  const [aimPreview, setAimPreview] = useState<{
    playerId: string;
    wpIndex: number;
    angle: number;
  } | null>(null);
  const [selectedWpIndex, setSelectedWpIndex] = useState<number | null>(null);
  const [bounceMode, setBounceMode] = useState(false);
  const [bouncePower, setBouncePower] = useState<ThrowPower>('full');
  const [throwMethod, setThrowMethod] = useState<ThrowMethod>('autoRunThrow');
  const [mapVision, setMapVision] = useState<{
    image: HTMLImageElement;
    mask: Uint8Array;
  } | null>(null);
  const [navGraph, setNavGraph] = useState<NavGraph | null>(null);
  /** Kartan törmäysgeometria (kolmiot); null = ei haettu (ks. tools/tri2bin.py). */
  const [triangles, setTriangles] = useState<Float32Array | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [use3dSight, setUse3dSight] = useState(true);
  const [savedNames, setSavedNames] = useState<string[]>(() => listProjects());
  const [loadName, setLoadName] = useState('');
  const importRef = useRef<HTMLInputElement>(null);
  const demoRef = useRef<HTMLInputElement>(null);
  const [demo, setDemo] = useState<DemoRound | null>(null);
  const [showDemo, setShowDemo] = useState(true);

  const map = MAPS.find(m => m.id === mapId) ?? MAPS[0];
  const selected = players.find(p => p.id === selectedId) ?? null;

  // tutkakuva + siitä johdettu näkyvyysmaski
  useEffect(() => {
    setMapVision(null);
    const img = new Image();
    img.src = map.image;
    img.onload = () =>
      setMapVision({ image: img, mask: buildWallMask(img, map.width, map.height) });
    return () => {
      img.onload = null;
    };
  }, [map]);

  // navigointiverkko (jos kartalle on tuotu; ks. tools/nav2json.py)
  useEffect(() => {
    let cancelled = false;
    setNavGraph(null);
    fetch(`/navs/${map.id}.json`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (!cancelled && json) setNavGraph(buildNavGraph(json, map));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [map]);

  // kartan kolmioverkko 3D-näkölinjoille ja 3D-näkymälle (valinnainen)
  useEffect(() => {
    let cancelled = false;
    setTriangles(null);
    setGeoLoading(true);
    loadTriangles(map.id)
      .then(tris => {
        if (!cancelled) setTriangles(tris);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setGeoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [map]);

  const navHeights = useMemo(() => (navGraph ? buildNavHeightIndex(navGraph) : null), [navGraph]);
  /**
   * Näkölinjojen geometria: oikea törmäysgeometria, jos haettu; muuten
   * nav-verkosta päätelty arvio (lattiat, seinät, korokkeet, reunukset).
   */
  const geometry = useMemo(() => {
    if (triangles) return { tris: triangles, source: 'map' as const };
    if (navGraph && navHeights && mapVision) {
      return { tris: buildNavGeometry(navGraph, navHeights, map, mapVision.mask), source: 'nav' as const };
    }
    return null;
  }, [triangles, navGraph, navHeights, map, mapVision]);
  /** BVH-puu säteenseurantaan (rakennetaan kerran per kartta). */
  const bvh = useMemo(() => (geometry ? buildBvh(geometry.tris) : null), [geometry]);
  /** 3D-näkölinjat, kun geometria ja nav-verkko ovat saatavilla; muuten 2D-maski. */
  const sight = useMemo(
    () => (use3dSight && bvh && navHeights ? createSight3D(bvh, navHeights, map) : undefined),
    [use3dSight, bvh, navHeights, map],
  );

  /** Heiton lähtöpiste: rivin klikkauksella valittu tai oletuksena viimeinen. */
  const effectiveWpIndex = selected
    ? selectedWpIndex !== null && selectedWpIndex < selected.waypoints.length
      ? selectedWpIndex
      : selected.waypoints.length - 1
    : null;

  /**
   * Synkronointiliipaisimet ratkaistuina: simulaatio käyttää näitä pelaajia
   * (odotukset = todellinen seisonta-aika), muokkaus alkuperäisiä.
   */
  const basePlan = useMemo(() => resolveTriggers(players, map.unitsPerPixel), [players, map]);

  /** Kierroksen pituus ilman kaatumisia (kaatumiset vain lyhentävät). */
  const duration = useMemo(() => {
    let end = ROUND_TIME;
    for (const p of basePlan.players) {
      end = Math.max(end, routeEndTime(p, map.unitsPerPixel));
      for (const ev of utilityEvents(p, map.unitsPerPixel)) {
        end = Math.max(end, ev.endTime);
      }
    }
    if (demo && demo.mapId === mapId) end = Math.max(end, demo.duration);
    return end;
  }, [basePlan, map, demo, mapId]);

  /**
   * Kierros kaatumisineen: kohtaamiset → kaksintaistelut → kaatumiset, ja
   * uudelleen kaatumiset huomioiden, kunnes ne vakiintuvat (ks. round.ts).
   */
  const round = useMemo(
    () =>
      resolveRound(players, map.unitsPerPixel, sim =>
        showVision && mapVision ? contactIntervals(sim, map, mapVision.mask, duration, undefined, sight) : [],
      ),
    [players, map, mapVision, duration, showVision, sight],
  );
  const plan = round.plan;
  const simPlayers = plan.players;
  const simSelected = simPlayers.find(p => p.id === selectedId) ?? null;

  /** Demopelaajat nykyhetkellä (piirretään kartalle, jos demo koskee tätä karttaa). */
  const demoPlayers = useMemo(() => {
    if (!showDemo || !demo || demo.mapId !== mapId) return [];
    return demo.tracks
      .map(tr => {
        const pos = demoStateAt(tr, time);
        return pos
          ? { team: tr.team, name: tr.name, x: pos.x, y: pos.y, trail: demoTrailAt(tr, time, 1.5) }
          : null;
      })
      .filter((d): d is NonNullable<typeof d> => d !== null);
  }, [demo, mapId, time, showDemo]);

  /** Näköyhteydet nykyhetkellä (piirretään kartalle). */
  const contacts = useMemo(() => {
    if (!showVision || !mapVision) return [];
    return contactsAt(simPlayers, time, map, mapVision.mask, sight);
  }, [simPlayers, time, map, mapVision, showVision, sight]);

  /** Heitot realistisin säännöin (sytyttimet, ilmaräjähdykset, savun sammuttamat molotovit). */
  const utilities = useMemo(() => resolveUtilityEvents(simPlayers, map.unitsPerPixel), [simPlayers, map]);
  /** Flashien sokaisut koko kierrokselta (vaatii seinämaskin näköyhteyteen). */
  const blinds = useMemo<FlashBlind[]>(
    () => (mapVision ? flashBlinds(simPlayers, map, mapVision.mask, utilities, sight) : []),
    [simPlayers, map, mapVision, utilities, sight],
  );
  /** Jäljellä oleva sokaisu pelaajittain nykyhetkellä. */
  const blinded = useMemo(() => {
    const out: Record<string, number> = {};
    for (const p of simPlayers) {
      const rem = blindRemaining(blinds, p.id, time);
      if (rem > 0) out[p.id] = rem;
    }
    return out;
  }, [simPlayers, blinds, time]);
  /** Milloin pelaajat kulkevat tai seisovat palavassa molotovissa. */
  const fires = useMemo(() => fireExposures(simPlayers, utilities, map.unitsPerPixel), [simPlayers, utilities, map]);

  /** Flashit räjähdyksittäin: kuka heitti ja ketkä sokaistuivat (myös ne, jotka eivät sokaisseet ketään). */
  const flashGroups = useMemo(
    () =>
      utilities
        .filter(u => u.type === 'flash')
        .map(u => ({
          key: `${u.playerId}:${u.wpIndex}`,
          popTime: u.landTime,
          flasherName: u.playerName,
          victims: blinds.filter(b => b.flasherId === u.playerId && b.wpIndex === u.wpIndex),
        }))
        .sort((a, b) => a.popTime - b.popTime),
    [utilities, blinds],
  );

  /** Näkökartiot nykyhetkellä; raahauksen esikatselu huomioidaan. */
  const fovCones = useMemo(() => {
    if (!showFov || !mapVision) return [];
    const ps = aimPreview
      ? simPlayers.map(p =>
          p.id === aimPreview.playerId
            ? {
                ...p,
                waypoints: p.waypoints.map((wp, i) =>
                  i === aimPreview.wpIndex ? { ...wp, aim: aimPreview.angle } : wp,
                ),
              }
            : p,
        )
      : simPlayers;
    // sokaistu pelaaja ei näe mitään: kartiota ei piirretä
    return fovConesAt(ps, time, map, mapVision.mask).filter(c => !blinded[c.playerId]);
  }, [simPlayers, time, map, mapVision, showFov, aimPreview, blinded]);

  /** Kohtaamisvälit koko kierrokselle (aikajana + lista). */
  const contactIvs = round.intervals;

  /** Kaksintaistelut kohtaamisittain (sama järjestys kuin kohtaamisvälit). */
  const duels = round.duels;
  const duelByContact = useMemo(() => {
    const m = new Map<string, (typeof duels)[number]>();
    for (const d of duels) m.set(`${d.ctId}|${d.tId}|${d.start}`, d);
    return m;
  }, [duels]);
  /** Laukaukset ja kaatuneet nykyhetkellä. */
  const shotLines = useMemo(() => shotLinesAt(duels, simPlayers, time, map.unitsPerPixel), [duels, simPlayers, time, map]);
  const killed = useMemo(() => killedAt(duels, time), [duels, time]);
  /** Tappomerkit aikajanalle. */
  const kills = useMemo(
    () =>
      duels
        .filter(d => d.winner && d.killTime !== null)
        .map(d => ({
          time: d.killTime!,
          team: d.winner!,
          label: `${d.winner === 'CT' ? d.ctName : d.tName} → ${d.winner === 'CT' ? d.tName : d.ctName} · ${describeDuel(d)}`,
        })),
    [duels],
  );

  /** Navigointiruudukko reittihaulle (rakennetaan kerran per kartta). */
  const navGrid = useMemo<NavGrid | null>(() => {
    if (!mapVision) return null;
    // pysy noin pelaajan levyisen marginaalin päässä seinistä
    const clearancePx = Math.round(36 / map.unitsPerPixel);
    return buildNavGrid(mapVision.mask, map.width, map.height, 4, clearancePx);
  }, [mapVision, map]);

  // toistosilmukka
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = ((now - last) / 1000) * rate;
      last = now;
      setTime(t => Math.min(duration, t + dt));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, rate, duration]);

  useEffect(() => {
    if (playing && time >= duration) setPlaying(false);
  }, [playing, time, duration]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMode({ kind: 'select' });
      // tekstikentissä selaimen oma kumoa toimii normaalisti
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnId) {
        e.preventDefault();
        setAnnotations(as => as.filter(a => a.id !== selectedAnnId));
        setSelectedAnnId(null);
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        history.undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        history.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [history.undo, history.redo, selectedAnnId, setAnnotations]);

  function nextName(team: Team): string {
    const count = players.filter(p => p.team === team).length + 1;
    return `${team}${count}`;
  }

  /** Rakentaa heiton lähtöpisteestä `from` kohteeseen (x,y); kimmoheitossa simuloi radan. */
  function makeUtility(
    from: { x: number; y: number },
    type: UtilityType,
    bounce: boolean,
    x: number,
    y: number,
  ): UtilityThrow | null {
    if (bounce && mapVision) {
      // kimmoheitto: klikkaus antaa tähtäyssuunnan, rata simuloidaan maskista
      const dx = x - from.x;
      const dy = y - from.y;
      if (Math.hypot(dx, dy) < 1) return null; // liian lähellä lähtöä
      const res = simulateBounce(
        mapVision.mask, map.width, map.height,
        from.x, from.y, dx, dy,
        type, map.unitsPerPixel, THROW_POWERS[bouncePower].mult,
      );
      return {
        type,
        x: res.landing.x,
        y: res.landing.y,
        bounce: { path: res.path, flightTime: res.flightTime },
      };
    }
    return { type, x, y };
  }

  /**
   * Laskee reitin valitun pelaajan viimeisestä pisteestä kohtaan (x,y) ja lisää
   * pisteet. Käyttää nav-verkkoa jos kartalle on sellainen (laatikot ja portaat
   * huomioidaan); muuten pikselimaskia.
   */
  function autoRouteTo(x: number, y: number): boolean {
    if (!selected || !navGrid || !mapVision) return false;
    const from = selected.waypoints[selected.waypoints.length - 1];

    let route: { x: number; y: number }[] | null = null;
    if (navGraph) {
      const s = areaAt(navGraph, from.x, from.y);
      const g = areaAt(navGraph, x, y);
      if (s !== null && g !== null) {
        const field = navDistanceField(navGraph, s);
        if (isFinite(field.dist[g])) {
          const raw = navPathPoints(navGraph, field, g);
          // tarkka lähtö ja klikkauspiste päihin, yksinkertaistus nav-maskia vasten
          const full = [{ x: from.x, y: from.y }, ...raw.slice(1), { x, y }];
          route = stringPull(navGraph.walkMask, navGraph.width, navGraph.height, full).slice(1);
        }
      }
    }
    if (!route) {
      route = findRoute(navGrid, mapVision.mask, map.width, map.height, from.x, from.y, x, y);
    }
    if (!route || route.length === 0) return false;
    const added = route.map(pt => ({ x: pt.x, y: pt.y, wait: 0, move: 'run' as const }));
    setPlayers(ps =>
      ps.map(p => (p.id === selectedId ? { ...p, waypoints: [...p.waypoints, ...added] } : p)),
    );
    return true;
  }

  /**
   * "Nopein reitti + heitto": etsii koko kartalta aikaisimman pisteen, josta
   * heitto (suora tai kimmo) yltää kohteeseen. Kandidaatit käydään läpi
   * todellisen juoksumatkan mukaisessa järjestyksessä (Dijkstra-etäisyyskenttä),
   * joten myös suoralta reitiltä poikkeava sivuaskel löytyy, jos heitto
   * onnistuu sieltä aikaisemmin.
   */
  function autoRunAndThrow(tx: number, ty: number, type: UtilityType): boolean {
    if (!selected || !navGrid || !mapVision) return false;
    const mask = mapVision.mask;
    const w = map.width;
    const h = map.height;
    const upp = map.unitsPerPixel;
    const range = maxThrowRangePx(upp);
    const loosePx = 180 / upp; // kimmoratkaisijan enimmäistoleranssi (viimeinen oljenkorsi)
    const tightPx = 50 / upp; // "osuu kohteeseen" -raja kimmoheitolle
    const winMarginPx = 60 / upp; // paljonko kimmon pitää voittaa suoraa juoksussa

    const commit = (added: { x: number; y: number }[], utility: UtilityThrow) => {
      const addedWps = added.map(pt => ({ x: pt.x, y: pt.y, wait: 0, move: 'run' as const }));
      setPlayers(ps =>
        ps.map(p => {
          if (p.id !== selectedId) return p;
          const wps = [...p.waypoints, ...addedWps];
          wps[wps.length - 1] = { ...wps[wps.length - 1], utility };
          return { ...p, waypoints: wps };
        }),
      );
    };
    const bounceUtil = (sol: NonNullable<ReturnType<typeof solveBounceToTarget>>): UtilityThrow => ({
      type,
      x: sol.landing.x,
      y: sol.landing.y,
      bounce: { path: sol.path, flightTime: sol.flightTime },
    });

    const last = selected.waypoints[selected.waypoints.length - 1];

    // 0) suora heitto nykypaikalta osuu tarkasti kohteeseen
    if (Math.hypot(last.x - tx, last.y - ty) <= range && hasLineOfSight(mask, w, h, last.x, last.y, tx, ty, [])) {
      commit([], { type, x: tx, y: ty });
      return true;
    }

    // juoksumatkakenttä: nav-verkko jos saatavilla, muuten pikseliruudukko
    interface Cand {
      idx: number;
      run: number;
      toTarget: number;
      x: number;
      y: number;
    }
    const cands: Cand[] = [];
    let pathTo: (idx: number) => { x: number; y: number }[];

    const ng = navGraph;
    const navStart = ng ? areaAt(ng, last.x, last.y) : null;
    if (ng && navStart !== null) {
      const field = navDistanceField(ng, navStart);
      for (let i = 0; i < ng.n; i++) {
        const run = field.dist[i];
        if (!isFinite(run) || run === 0) continue;
        const d = Math.hypot(ng.cx[i] - tx, ng.cy[i] - ty);
        if (d <= range + loosePx) {
          cands.push({ idx: i, run, toTarget: d, x: ng.cx[i], y: ng.cy[i] });
        }
      }
      pathTo = idx => {
        const raw = navPathPoints(ng, field, idx);
        const full = [{ x: last.x, y: last.y }, ...raw.slice(1)];
        return stringPull(ng.walkMask, ng.width, ng.height, full).slice(1);
      };
    } else {
      const field = buildDistanceField(navGrid, last.x, last.y);
      if (!field) return false;
      for (let idx = 0; idx < field.dist.length; idx++) {
        const run = field.dist[idx];
        if (!isFinite(run) || run === 0) continue;
        const c = cellCenter(navGrid, idx);
        const d = Math.hypot(c.x - tx, c.y - ty);
        if (d <= range + loosePx) {
          cands.push({ idx, run, toTarget: d, x: c.x, y: c.y });
        }
      }
      pathTo = idx => {
        const cellPts = pathToCell(navGrid, field, idx);
        const full = [{ x: last.x, y: last.y }, ...cellPts.slice(1)];
        return stringPull(mask, w, h, full).slice(1);
      };
    }
    cands.sort((a, b) => a.run - b.run || a.toTarget - b.toTarget);

    // 1) aikaisin suora heitto: osuu aina tarkasti klikattuun kohteeseen
    let straight: Cand | null = null;
    for (const c of cands) {
      if (c.toTarget <= range && hasLineOfSight(mask, w, h, c.x, c.y, tx, ty, [])) {
        straight = c;
        break;
      }
    }

    // 2) kimmoheitto: nykypaikka ja solut juoksujärjestyksessä. Tarkasti osuva
    //    kimmo (miss <= tightPx) voittaa suoran vain selvästi lyhyemmällä
    //    juoksulla; epätarkka kimmo kelpaa vain viimeisenä oljenkortena.
    type Hit = { idx: number; run: number; sol: NonNullable<ReturnType<typeof solveBounceToTarget>> };
    let tightBounce: Hit | null = null;
    let looseBounce: Hit | null = null;
    const tryPoints = [{ idx: -1, run: 0, toTarget: 0, x: last.x, y: last.y }, ...cands];
    let coarseTried = 0;
    let fineTried = 0;
    const cap = straight ? 20 : 40;
    for (const c of tryPoints) {
      // marginaali: pieni lisäkävely puhtaaseen suoraan heittoon on parempi
      // kuin niukasti aikaisempi kimmoke
      if (straight && c.run + winMarginPx >= straight.run) break;
      if (coarseTried++ >= cap) break;
      const coarse = solveBounceToTarget(mask, w, h, c.x, c.y, tx, ty, type, upp, true);
      if (!coarse) continue;
      if (coarse.missPx <= tightPx * 2 && fineTried < 3) {
        fineTried++;
        const fine = solveBounceToTarget(mask, w, h, c.x, c.y, tx, ty, type, upp) ?? coarse;
        if (fine.missPx <= tightPx) {
          tightBounce = { idx: c.idx, run: c.run, sol: fine };
          break;
        }
        if (!looseBounce) looseBounce = { idx: c.idx, run: c.run, sol: fine };
      } else if (!looseBounce) {
        looseBounce = { idx: c.idx, run: c.run, sol: coarse };
      }
    }

    // valinta: tarkka kimmo (selvästi aikaisin) > suora (osuu tarkasti) > epätarkka kimmo
    let chosenIdx: number;
    let chosenSol: Hit['sol'] | null;
    if (tightBounce) {
      chosenIdx = tightBounce.idx;
      chosenSol = tightBounce.sol;
    } else if (straight) {
      chosenIdx = straight.idx;
      chosenSol = null;
    } else if (looseBounce) {
      chosenIdx = looseBounce.idx;
      chosenSol = looseBounce.sol;
    } else {
      return false;
    }

    // polku heittopisteeseen adapterin kautta
    let waypoints: { x: number; y: number }[] = [];
    if (chosenIdx >= 0) {
      waypoints = pathTo(chosenIdx);
      if (waypoints.length === 0) return false;
    }
    commit(waypoints, chosenSol ? bounceUtil(chosenSol) : { type, x: tx, y: ty });
    return true;
  }

  function handleMapClick(x: number, y: number, hitPlayerId: string | null, hitAnnotationId: string | null = null) {
    if (mode.kind === 'addPlayer') {
      const p: Player = {
        id: newId(),
        team: mode.team,
        name: nextName(mode.team),
        weapon: mode.team === 'CT' ? 'm4' : 'ak',
        waypoints: [{ x, y, wait: 0, move: 'run' }],
      };
      setPlayers(ps => [...ps, p]);
      setSelectedId(p.id);
      setSelectedWpIndex(null);
      setMode({ kind: 'route' });
    } else if (mode.kind === 'route' && selectedId) {
      setPlayers(ps =>
        ps.map(p =>
          p.id === selectedId
            ? { ...p, waypoints: [...p.waypoints, { x, y, wait: 0, move: 'run' }] }
            : p,
        ),
      );
      setSelectedWpIndex(null);
    } else if (mode.kind === 'throwTarget' && selected && effectiveWpIndex !== null) {
      const from = selected.waypoints[effectiveWpIndex];
      const utility = makeUtility(from, mode.utility, mode.bounce, x, y);
      if (!utility) return;
      const wpIndex = effectiveWpIndex;
      setPlayers(ps =>
        ps.map(p =>
          p.id === selectedId
            ? {
                ...p,
                waypoints: p.waypoints.map((wp, i) =>
                  i === wpIndex ? { ...wp, utility } : wp,
                ),
              }
            : p,
        ),
      );
      setMode({ kind: 'route' });
    } else if (mode.kind === 'autoRoute' && selected) {
      if (!autoRouteTo(x, y)) {
        window.alert('Reittiä ei löytynyt – kohde voi olla seinän sisällä tai eristetyllä alueella.');
        return;
      }
      setSelectedWpIndex(null);
      setMode({ kind: 'route' });
    } else if (mode.kind === 'autoRunThrow' && selected) {
      if (!autoRunAndThrow(x, y, mode.utility)) {
        window.alert('Heittoa kohteeseen ei löytynyt edes lähemmäs juostuna.');
        return;
      }
      setSelectedWpIndex(null);
      setMode({ kind: 'route' });
    } else {
      // pelaaja on annotaation päällä, joten se valitaan ensin
      setSelectedId(hitPlayerId);
      setSelectedWpIndex(null);
      setSelectedAnnId(hitPlayerId ? null : hitAnnotationId);
    }
  }

  function addAnnotation(a: Omit<Annotation, 'id'>) {
    const created: Annotation = { ...a, id: newId() };
    setAnnotations(as => [...as, created]);
    setSelectedAnnId(created.id);
    setSelectedId(null);
  }

  function updateAnnotation(id: string, patch: Partial<Annotation>, mergeKey?: string) {
    setAnnotations(
      as => as.map(a => (a.id === id ? { ...a, ...patch } : a)),
      mergeKey ? { mergeKey: `ann:${id}:${mergeKey}` } : undefined,
    );
  }

  function removeAnnotation(id: string) {
    setAnnotations(as => as.filter(a => a.id !== id));
    if (selectedAnnId === id) setSelectedAnnId(null);
  }

  function removeUtility(wpIndex: number) {
    if (!selectedId) return;
    setPlayers(ps =>
      ps.map(p =>
        p.id === selectedId
          ? {
              ...p,
              waypoints: p.waypoints.map((wp, i) => {
                if (i !== wpIndex) return wp;
                const { utility: _removed, ...rest } = wp;
                return rest;
              }),
            }
          : p,
      ),
    );
  }

  function undoWaypoint() {
    if (!selectedId) return;
    setPlayers(ps =>
      ps.map(p =>
        p.id === selectedId && p.waypoints.length > 1
          ? { ...p, waypoints: p.waypoints.slice(0, -1) }
          : p,
      ),
    );
  }

  function clearRoute() {
    if (!selectedId) return;
    setPlayers(ps =>
      ps.map(p =>
        p.id === selectedId ? { ...p, waypoints: p.waypoints.slice(0, 1) } : p,
      ),
    );
  }

  function setWait(wpIndex: number, wait: number) {
    if (!selectedId) return;
    setPlayers(ps =>
      ps.map(p =>
        p.id === selectedId
          ? {
              ...p,
              waypoints: p.waypoints.map((wp, i) =>
                i === wpIndex ? { ...wp, wait: Math.max(0, wait) } : wp,
              ),
            }
          : p,
      ),
      { mergeKey: `wait:${selectedId}:${wpIndex}` },
    );
  }

  /** Siirtää reittipisteen uuteen paikkaan (hiirivedon lopussa). Mahdollinen heitto siirtyy pisteen mukana. */
  function moveWaypoint(playerId: string, wpIndex: number, x: number, y: number) {
    setPlayers(ps =>
      ps.map(p => {
        if (p.id !== playerId) return p;
        return {
          ...p,
          waypoints: p.waypoints.map((wp, i) => {
            if (i !== wpIndex) return wp;
            const dx = x - wp.x;
            const dy = y - wp.y;
            const moved: typeof wp = { ...wp, x, y };
            // heitto (kohde + mahdollinen kimmorata) siirtyy pisteen mukana
            if (wp.utility) {
              const u = wp.utility;
              moved.utility = {
                ...u,
                x: u.x + dx,
                y: u.y + dy,
                bounce: u.bounce
                  ? {
                      ...u.bounce,
                      path: u.bounce.path.map(pt => ({ ...pt, x: pt.x + dx, y: pt.y + dy })),
                    }
                  : undefined,
              };
            }
            return moved;
          }),
        };
      }),
    );
  }

  /**
   * Asettaa pisteen katsomissuunnan (undefined = takaisin automaattiseen).
   * Raahauksen aikana päivitetään vain esikatselu; tila kirjoitetaan hiiren
   * vapautuessa, ettei kohtaamisanalyysi laske jokaisella hiiren liikkeellä.
   */
  function setAim(playerId: string, wpIndex: number, angle: number | undefined, final = true) {
    if (!final && angle !== undefined) {
      setAimPreview({ playerId, wpIndex, angle });
      return;
    }
    setAimPreview(null);
    setPlayers(ps =>
      ps.map(p =>
        p.id === playerId
          ? {
              ...p,
              waypoints: p.waypoints.map((wp, i) => {
                if (i !== wpIndex) return wp;
                const { aim: _old, ...rest } = wp;
                return angle === undefined ? rest : { ...rest, aim: angle };
              }),
            }
          : p,
      ),
    );
  }

  function setMove(wpIndex: number, move: MoveModeId) {
    if (!selectedId) return;
    setPlayers(ps =>
      ps.map(p =>
        p.id === selectedId
          ? {
              ...p,
              waypoints: p.waypoints.map((wp, i) => (i === wpIndex ? { ...wp, move } : wp)),
            }
          : p,
      ),
    );
  }

  /** Asettaa tai poistaa (undefined) reittipisteen lähtöehdon. */
  function setTrigger(wpIndex: number, trigger: SyncTrigger | undefined) {
    if (!selectedId) return;
    setPlayers(ps =>
      ps.map(p =>
        p.id === selectedId
          ? {
              ...p,
              waypoints: p.waypoints.map((wp, i) => {
                if (i !== wpIndex) return wp;
                const { trigger: _old, ...rest } = wp;
                return trigger ? { ...rest, trigger } : rest;
              }),
            }
          : p,
      ),
      // kellonajan kirjoittaminen merkki kerrallaan = yksi kumoamisaskel
      { mergeKey: trigger?.kind === 'time' ? `trigger:${selectedId}:${wpIndex}` : undefined },
    );
  }

  function setWeapon(weapon: WeaponId) {
    if (!selectedId) return;
    setPlayers(ps => ps.map(p => (p.id === selectedId ? { ...p, weapon } : p)));
  }

  /** Kaksintaistelun asetukset; oletusarvoja ei tallenneta. */
  function setDuelSetting(patch: { skill?: SkillLevel; armor?: ArmorLevel }) {
    if (!selectedId) return;
    setPlayers(ps =>
      ps.map(p => {
        if (p.id !== selectedId) return p;
        const next = { ...p, ...patch };
        if (next.skill === 'avg') delete next.skill;
        if (next.armor === 'full') delete next.armor;
        return next;
      }),
    );
  }

  function removePlayer(id: string) {
    setPlayers(ps => ps.filter(p => p.id !== id));
    if (selectedId === id) {
      setSelectedId(null);
      setMode({ kind: 'select' });
    }
  }

  function changeMap(id: string) {
    if (players.length > 0 && !window.confirm('Kartan vaihto tyhjentää pelaajat ja reitit. Jatketaanko?')) {
      return;
    }
    setMapId(id);
    history.reset(EMPTY_DOC);
    setSelectedAnnId(null);
    setSelectedId(null);
    setMode({ kind: 'select' });
    setTime(0);
    setPlaying(false);
  }

  function handleSave() {
    const name = projectName.trim();
    if (!name) return;
    saveProject({ name, mapId, players, annotations });
    setSavedNames(listProjects());
    setLoadName(name);
  }

  function applyProject(p: { name: string; mapId: string; players: Player[]; annotations?: Annotation[] }) {
    setMapId(MAPS.some(m => m.id === p.mapId) ? p.mapId : MAPS[0].id);
    history.reset({ players: p.players, annotations: p.annotations ?? [] });
    setSelectedAnnId(null);
    setProjectName(p.name);
    setSelectedId(null);
    setMode({ kind: 'select' });
    setTime(0);
    setPlaying(false);
  }

  function handleLoad() {
    const p = loadProject(loadName);
    if (p) applyProject(normalizeProject(p));
  }

  function handleDelete() {
    if (!loadName) return;
    deleteProject(loadName);
    setSavedNames(listProjects());
    setLoadName('');
  }

  async function handleImport(file: File | undefined) {
    if (!file) return;
    try {
      applyProject(normalizeProject(await importProjectFile(file)));
      setSavedNames(listProjects());
    } catch {
      window.alert('Tiedoston lukeminen epäonnistui – tarkista, että se on tästä sovelluksesta viety JSON.');
    }
  }

  async function handleImportDemo(file: File | undefined) {
    if (!file) return;
    try {
      const round = parseDemoFile(JSON.parse(await file.text()));
      setDemo(round);
      setMapId(round.mapId);
      setShowDemo(true);
      setTime(0);
      setPlaying(false);
    } catch (e) {
      window.alert(
        `Demon tuonti epäonnistui: ${e instanceof Error ? e.message : 'tuntematon virhe'}.\n\n` +
          'Odotettu muoto on dem2json.py:n tuottama JSON (ks. README).',
      );
    }
  }

  const modeHint =
    mode.kind === 'annotate'
      ? `${ANNOTATION_TOOLS[mode.tool].label}: ${ANNOTATION_TOOLS[mode.tool].hint}. Esc lopettaa.`
      : mode.kind === 'addPlayer'
      ? `Klikkaa karttaa sijoittaaksesi ${mode.team}-pelaajan.`
      : mode.kind === 'route'
        ? 'Klikkaa karttaa lisätäksesi reittipisteitä. Oikea klikkaus poistaa viimeisimmän, Esc lopettaa.'
        : mode.kind === 'throwTarget'
          ? mode.bounce
            ? `Klikkaa karttaa antaaksesi heittosuunnan (${UTILITIES[mode.utility].label}). Rata kimpoaa seinistä.`
            : `Klikkaa karttaa asettaaksesi kohteen: ${UTILITIES[mode.utility].label}.`
          : mode.kind === 'autoRoute'
            ? 'Klikkaa määränpää – reitti lasketaan automaattisesti viimeisestä pisteestä seiniä kiertäen.'
            : mode.kind === 'autoRunThrow'
              ? `Nopein reitti + heitto (${UTILITIES[mode.utility].label}): klikkaa kohde – sovellus laskee nopeimman reitin ja heittää heti kun kranaatti kantaa perille.`
              : 'Valitse pelaaja klikkaamalla sitä kartalla tai listasta.';

  return (
    <div className="app">
      <header className="topbar">
        <h1>CS2 Tactical Planner</h1>
        <div className="project-controls">
          <button
            className="btn btn-icon"
            onClick={history.undo}
            disabled={!history.canUndo}
            title="Kumoa (Ctrl+Z)"
            aria-label="Kumoa"
          >
            ↶
          </button>
          <button
            className="btn btn-icon"
            onClick={history.redo}
            disabled={!history.canRedo}
            title="Tee uudelleen (Ctrl+Y)"
            aria-label="Tee uudelleen"
          >
            ↷
          </button>
          <input
            className="name-input"
            value={projectName}
            onChange={e => setProjectName(e.target.value)}
            placeholder="Projektin nimi"
          />
          <button className="btn" onClick={handleSave}>Tallenna</button>
          <select className="saved-select" value={loadName} onChange={e => setLoadName(e.target.value)}>
            <option value="">– tallennetut –</option>
            {savedNames.map(n => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <button className="btn" onClick={handleLoad} disabled={!loadName}>Avaa</button>
          <button className="btn" onClick={handleDelete} disabled={!loadName}>Poista</button>
          <button className="btn" onClick={() => exportProject({ name: projectName, mapId, players, annotations })}>
            Vie JSON
          </button>
          <button className="btn" onClick={() => importRef.current?.click()}>Tuo JSON</button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={e => {
              void handleImport(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button className="btn" onClick={() => demoRef.current?.click()}>Tuo demo</button>
          <input
            ref={demoRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={e => {
              void handleImportDemo(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      <div className="main">
        <aside className="sidebar">
          <section>
            <h2>Kartta</h2>
            <select className="map-select" value={mapId} onChange={e => changeMap(e.target.value)}>
              {MAPS.map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
            <div className="btn-row view-row" role="group" aria-label="Näkymä">
              <button className={`btn${view3d ? '' : ' active'}`} onClick={() => setView3d(false)}>
                2D
              </button>
              <button className={`btn${view3d ? ' active' : ''}`} onClick={() => setView3d(true)}>
                3D
              </button>
              {view3d && (
                <select
                  className="camera-select"
                  value={cameraMode}
                  onChange={e => setCameraMode(e.target.value as CameraMode)}
                  title="Kameran tila 3D-näkymässä"
                >
                  <option value="orbit">Vapaa kamera</option>
                  <option value="follow">Seuraa valittua</option>
                  <option value="eyes">Valitun silmin</option>
                </select>
              )}
            </div>
            {view3d && (
              <p className="hint">
                3D-näkymä näyttää saman simulaation: vasen hiiri kääntää, oikea siirtää, rulla
                zoomaa. Muokkaus tehdään 2D-näkymässä.
                {cameraMode !== 'orbit' && !selected && ' Valitse pelaaja listasta kameraa varten.'}
              </p>
            )}
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={showSoundRadius}
                onChange={e => setShowSoundRadius(e.target.checked)}
              />
              Juoksuäänen kuuluvuus (~1100 u)
            </label>
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={showVision}
                onChange={e => setShowVision(e.target.checked)}
              />
              Näkölinjat ja kohtaamiset
            </label>
            <label className="toggle-row">
              <input type="checkbox" checked={showFov} onChange={e => setShowFov(e.target.checked)} />
              Näkökentät (FOV ~106°)
            </label>
            <p className="hint">
              {navGraph
                ? `Nav-verkko käytössä (${navGraph.n} aluetta): reitit huomioivat laatikot, portaat ja hypyt.`
                : 'Ei nav-verkkoa tälle kartalle – reititys pikselimaskilla (ks. README: nav2json).'}
            </p>
            {geometry && navGraph ? (
              <>
                <label className="toggle-row">
                  <input type="checkbox" checked={use3dSight} onChange={e => setUse3dSight(e.target.checked)} />
                  3D-näkölinjat ({geometry.source === 'map' ? 'karttageometria' : 'arvio nav-verkosta'})
                </label>
                <p className="hint">
                  {geometry.source === 'map'
                    ? `Oikea törmäysgeometria (${Math.round(geometry.tris.length / 9 / 1000)} k kolmiota): korkeudet, laatikot ja ikkunat huomioidaan.`
                    : 'Esteet päätelty nav-verkosta: korkeuserot, laatikot ja reunukset huomioidaan, ikkunat ja matalat seinät tulkitaan seiniksi. Oikea geometria: ks. README.'}
                </p>
              </>
            ) : (
              <p className="hint">
                {geoLoading
                  ? 'Ladataan karttageometriaa…'
                  : 'Ei nav-verkkoa – näkölinjat tutkakuvan seinistä.'}
              </p>
            )}
          </section>

          {demo && (
            <section>
              <h2>Demo</h2>
              <p className="hint">
                {demo.mapName} · {demo.tracks.length} pelaajaa · {demo.duration.toFixed(0)} s
                {demo.mapId !== mapId && ' (eri kartta valittuna)'}
              </p>
              <label className="toggle-row">
                <input type="checkbox" checked={showDemo} onChange={e => setShowDemo(e.target.checked)} />
                Näytä demopelaajat
              </label>
              <button className="btn" onClick={() => setDemo(null)}>
                Poista demo
              </button>
            </section>
          )}

          <section>
            <h2>Pelaajat</h2>
            <div className="btn-row">
              <button
                className={`btn btn-add-ct ${mode.kind === 'addPlayer' && mode.team === 'CT' ? 'active' : ''}`}
                onClick={() => setMode({ kind: 'addPlayer', team: 'CT' })}
              >
                + CT
              </button>
              <button
                className={`btn btn-add-t ${mode.kind === 'addPlayer' && mode.team === 'T' ? 'active' : ''}`}
                onClick={() => setMode({ kind: 'addPlayer', team: 'T' })}
              >
                + T
              </button>
            </div>
            <p className="hint">{modeHint}</p>
            <ul className="player-list">
              {players.map(p => (
                <li
                  key={p.id}
                  className={p.id === selectedId ? 'selected' : ''}
                  onClick={() => {
                    setSelectedId(p.id);
                    setSelectedWpIndex(null);
                  }}
                >
                  <span className={`dot ${p.team}`} />
                  <span className="player-name">{p.name}</span>
                  <span className="meta">
                    {p.waypoints.length - 1} pistettä ·{' '}
                    {routeEndTime(simPlayers.find(q => q.id === p.id) ?? p, map.unitsPerPixel).toFixed(0)} s
                    {fires.some(f => f.playerId === p.id) && (
                      <span className="warn-inline" title="Reitti kulkee palavan molotovin läpi">
                        {' '}⚠
                      </span>
                    )}
                  </span>
                  <button
                    className="btn-del"
                    title="Poista pelaaja"
                    onClick={e => {
                      e.stopPropagation();
                      removePlayer(p.id);
                    }}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            {players.length === 0 && <p className="hint">Ei pelaajia. Lisää pelaaja yllä olevista napeista.</p>}
          </section>

          <section>
            <h2>Merkinnät</h2>
            <div className="btn-row">
              {(Object.keys(ANNOTATION_TOOLS) as AnnotationKind[]).map(tool => (
                <button
                  key={tool}
                  className={`btn${mode.kind === 'annotate' && mode.tool === tool ? ' active' : ''}`}
                  title={ANNOTATION_TOOLS[tool].hint}
                  onClick={() =>
                    setMode(mode.kind === 'annotate' && mode.tool === tool ? { kind: 'select' } : { kind: 'annotate', tool })
                  }
                >
                  {ANNOTATION_TOOLS[tool].label}
                </button>
              ))}
            </div>
            <div className="color-row" role="radiogroup" aria-label="Merkinnän väri">
              {ANNOTATION_COLORS.map(c => (
                <button
                  key={c}
                  role="radio"
                  aria-checked={annColor === c}
                  aria-label={`Väri ${c}`}
                  className={`color-swatch${annColor === c ? ' selected' : ''}`}
                  style={{ background: c }}
                  onClick={() => {
                    setAnnColor(c);
                    // piirtotilassa väri koskee seuraavaa merkintää; valintatilassa
                    // se vaihtaa myös valitun merkinnän värin
                    if (selectedAnnId && mode.kind !== 'annotate') updateAnnotation(selectedAnnId, { color: c });
                  }}
                />
              ))}
            </div>
            {annotations.length > 0 && (
              <ul className="ann-list">
                {annotations.map(a => (
                  <li
                    key={a.id}
                    className={a.id === selectedAnnId ? 'selected' : ''}
                    onClick={() => {
                      setSelectedAnnId(a.id);
                      setSelectedId(null);
                    }}
                  >
                    <div className="ann-main">
                      <span className="util-dot" style={{ background: a.color }} />
                      {a.kind === 'text' ? (
                        <input
                          className="ann-text"
                          value={a.text ?? ''}
                          autoFocus={a.id === selectedAnnId && a.text === 'Teksti'}
                          onFocus={e => e.target.select()}
                          onChange={e => updateAnnotation(a.id, { text: e.target.value }, 'text')}
                        />
                      ) : (
                        <span className="ann-kind">{ANNOTATION_TOOLS[a.kind].label}</span>
                      )}
                      <button
                        className="btn-del"
                        title="Poista merkintä (Delete)"
                        onClick={e => {
                          e.stopPropagation();
                          removeAnnotation(a.id);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                    <div className="ann-time" title="Näkyvyysaikaväli: tyhjä = kierroksen alusta / loppuun">
                      näkyy{' '}
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        placeholder="alku"
                        value={a.from ?? ''}
                        onChange={e => updateAnnotation(a.id, { from: parseOptional(e.target.value) }, 'from')}
                      />
                      –
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        placeholder="loppu"
                        value={a.to ?? ''}
                        onChange={e => updateAnnotation(a.id, { to: parseOptional(e.target.value) }, 'to')}
                      />{' '}
                      s
                      <button
                        className="btn-link"
                        title="Näytä vain nykyhetkestä eteenpäin"
                        onClick={e => {
                          e.stopPropagation();
                          updateAnnotation(a.id, { from: Math.round(time * 10) / 10 });
                        }}
                      >
                        alkaa nyt
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="hint">
              Valitse työkalu ja piirrä kartalle. Valintatilassa merkintää voi siirtää raahaamalla;
              Delete poistaa valitun. Aikavälin ulkopuolella merkintä on piilossa.
            </p>
          </section>

          {selected && (
            <section>
              <h2>{selected.name} – reitti</h2>
              <label className="weapon-row">
                Ase{' '}
                <select
                  value={selected.weapon}
                  onChange={e => setWeapon(e.target.value as WeaponId)}
                >
                  {(Object.keys(WEAPONS) as WeaponId[]).map(w => (
                    <option key={w} value={w}>
                      {WEAPONS[w].label} ({WEAPONS[w].speed} u/s)
                    </option>
                  ))}
                </select>
              </label>
              <div className="duel-settings">
                <label className="weapon-row" title="Tarkkuus ja reaktioaika kaksintaisteluissa">
                  Taito{' '}
                  <select
                    value={selected.skill ?? 'avg'}
                    onChange={e => setDuelSetting({ skill: e.target.value as SkillLevel })}
                  >
                    {(Object.keys(SKILLS) as SkillLevel[]).map(k => (
                      <option key={k} value={k}>
                        {SKILLS[k].label} ({Math.round(SKILLS[k].reactionSec * 1000)} ms)
                      </option>
                    ))}
                  </select>
                </label>
                <label className="weapon-row" title="Kypärä suojaa päätä, liivi vartaloa">
                  Panssari{' '}
                  <select
                    value={selected.armor ?? 'full'}
                    onChange={e => setDuelSetting({ armor: e.target.value as ArmorLevel })}
                  >
                    {(Object.keys(ARMORS) as ArmorLevel[]).map(k => (
                      <option key={k} value={k}>
                        {ARMORS[k]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {(() => {
                const dies = round.deaths.get(selected.id);
                return dies !== undefined ? (
                  <p className="hint death-note">
                    Kaatuu arviolta {dies.toFixed(2)} s kohdalla: pysähtyy, ei enää näe eikä näy, eikä
                    heitä myöhempiä heittoja.
                  </p>
                ) : null;
              })()}
              <div className="btn-row">
                <button
                  className={`btn ${mode.kind === 'route' ? 'active' : ''}`}
                  onClick={() => setMode({ kind: 'route' })}
                >
                  Piirrä reittiä
                </button>
                <button
                  className={`btn ${mode.kind === 'autoRoute' ? 'active' : ''}`}
                  onClick={() => setMode({ kind: 'autoRoute' })}
                  disabled={!navGrid}
                  title="Laske reitti automaattisesti klikattuun kohtaan"
                >
                  Laske reitti
                </button>
                <button className="btn" onClick={undoWaypoint} disabled={selected.waypoints.length <= 1}>
                  Kumoa piste
                </button>
                <button className="btn" onClick={clearRoute} disabled={selected.waypoints.length <= 1}>
                  Tyhjennä
                </button>
              </div>
              <h3 className="subheading">Utility</h3>
              <div className="btn-row">
                {(Object.keys(UTILITIES) as UtilityType[]).map(u => (
                  <button
                    key={u}
                    className={`btn btn-util ${
                      (mode.kind === 'throwTarget' || mode.kind === 'autoRunThrow') &&
                      mode.utility === u
                        ? 'active'
                        : ''
                    }`}
                    onClick={() =>
                      setMode(
                        throwMethod === 'autoRunThrow'
                          ? { kind: 'autoRunThrow', utility: u }
                          : { kind: 'throwTarget', utility: u, bounce: bounceMode },
                      )
                    }
                  >
                    {UTILITIES[u].label}
                  </button>
                ))}
              </div>
              <div className="throw-opts">
                <label className="power-row">
                  Heittotapa{' '}
                  <select
                    className="move-select"
                    value={throwMethod}
                    onChange={e => {
                      setThrowMethod(e.target.value as ThrowMethod);
                      if (mode.kind === 'throwTarget' || mode.kind === 'autoRunThrow') {
                        setMode({ kind: 'route' });
                      }
                    }}
                  >
                    <option value="autoRunThrow" disabled={!navGrid}>
                      Nopein reitti + heitto (klikkaa kohde)
                    </option>
                    <option value="manual">Manuaali (klikkaa kohde)</option>
                  </select>
                </label>
                {throwMethod === 'manual' && (
                  <>
                    <label className="toggle-row">
                      <input
                        type="checkbox"
                        checked={bounceMode}
                        onChange={e => {
                          setBounceMode(e.target.checked);
                          if (mode.kind === 'throwTarget') {
                            setMode({ ...mode, bounce: e.target.checked });
                          }
                        }}
                      />
                      Kimmoheitto (kimpoaa seinistä)
                    </label>
                    {bounceMode && (
                      <label className="power-row">
                        Voima{' '}
                        <select
                          className="move-select"
                          value={bouncePower}
                          onChange={e => setBouncePower(e.target.value as ThrowPower)}
                        >
                          {(Object.keys(THROW_POWERS) as ThrowPower[]).map(p => (
                            <option key={p} value={p}>
                              {THROW_POWERS[p].label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </>
                )}
              </div>
              <p className="hint">
                {throwMethod === 'autoRunThrow'
                  ? 'Nopein reitti + heitto: valitse utility ja klikkaa kohde. Sovellus laskee nopeimman reitin ja heittopaikan, josta kranaatti päätyy perille – heittää nykypaikalta jos yltää, muuten juoksee juuri sen verran lähemmäs. Ajoitus näkyy aikajanalla.'
                  : bounceMode
                    ? 'Manuaali: heitto lähtee valitusta reittipisteestä. Klikkaus antaa heittosuunnan; rata kimpoaa seinistä.'
                    : 'Manuaali: heitto lähtee valitusta reittipisteestä (oletuksena viimeisestä). Valitse tyyppi ja klikkaa kohde.'}
              </p>
              <ol className="wp-list">
                {selected.waypoints.map((wp, i) => (
                  <li
                    key={i}
                    className={i === effectiveWpIndex ? 'wp-selected' : ''}
                    onClick={() => setSelectedWpIndex(i)}
                  >
                    <div className="wp-main">
                      <span>{i === 0 ? 'Lähtö' : `Piste ${i}`}</span>
                      {i > 0 && (
                        <select
                          className="move-select"
                          value={wp.move}
                          onChange={e => setMove(i, e.target.value as MoveModeId)}
                        >
                          {(Object.keys(MOVE_MODES) as MoveModeId[]).map(m => (
                            <option key={m} value={m}>
                              {MOVE_MODES[m].label}
                            </option>
                          ))}
                        </select>
                      )}
                      <label title={wp.trigger ? 'Viive liipaisusta lähtöön (reaktioaika)' : 'Odotusaika pisteessä'}>
                        {wp.trigger ? 'viive' : 'odotus'}{' '}
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={wp.wait}
                          onChange={e => setWait(i, Number(e.target.value))}
                        />{' '}
                        s
                      </label>
                    </div>
                    <TriggerEditor
                      players={players}
                      ownerId={selected.id}
                      wpIndex={i}
                      trigger={wp.trigger}
                      status={plan.triggers.get(triggerKey(selected.id, i))}
                      defaultTime={time}
                      onChange={t => {
                        setSelectedWpIndex(i);
                        setTrigger(i, t);
                      }}
                    />
                    {wp.aim !== undefined && (
                      <div className="wp-util" title="Katsomissuunta, kun pelaaja seisoo pisteessä">
                        Katse {aimDegrees(wp.aim)}°
                        <button
                          className="btn-del"
                          title="Palauta automaattinen katsomissuunta (tulosuunta)"
                          onClick={e => {
                            e.stopPropagation();
                            setAim(selected.id, i, undefined);
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    )}
                    {wp.utility && (
                      <div className="wp-util">
                        <span
                          className="util-dot"
                          style={{ background: UTILITIES[wp.utility.type].color }}
                        />
                        {UTILITIES[wp.utility.type].label}
                        {utilityNote(utilities.find(u => u.playerId === selected.id && u.wpIndex === i)) && (
                          <span className="util-note">
                            {utilityNote(utilities.find(u => u.playerId === selected.id && u.wpIndex === i))}
                          </span>
                        )}
                        <button
                          className="btn-del"
                          title="Poista heitto"
                          onClick={e => {
                            e.stopPropagation();
                            removeUtility(i);
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              <p className="hint">
                Reitin kesto: {routeEndTime(simSelected ?? selected, map.unitsPerPixel).toFixed(1)} s
              </p>
              {fires
                .filter(f => f.playerId === selected.id)
                .map((f, k) => (
                  <p key={k} className="warn" title="Molotov tekee noin 40 hp/s vahinkoa">
                    ⚠ Palavassa molotovissa {f.start.toFixed(1)}–{f.end.toFixed(1)} s ({f.ownerName}:n molotov)
                  </p>
                ))}
              <p className="hint">
                Lähtöehto: pelaaja seisoo pisteessä, kunnes toinen pelaaja saapuu
                pisteeseensä, heitto laskeutuu tai kello on tietty aika – sitten viiveen
                verran ja liikkeelle. Myöhässä saapuva jatkaa suoraan.
              </p>
              <p className="hint">
                Katsomissuunta: liikkuessa pelaaja katsoo kulkusuuntaan. Pisteessä seistessä
                (odotus tai reitin loppu) suunnan voi kääntää raahaamalla valitun pisteen
                valkoista kahvaa kartalla.
              </p>
            </section>
          )}

          {flashGroups.length > 0 && (
            <section>
              <h2>Flashit</h2>
              <ul className="contact-list">
                {flashGroups.map(g => (
                  <li
                    key={g.key}
                    title="Siirry flashin räjähdykseen"
                    onClick={() => {
                      setTime(g.popTime);
                      setPlaying(false);
                    }}
                  >
                    <div className="contact-row">
                      <span className="contact-time">{g.popTime.toFixed(1)} s</span>
                      <span>{g.flasherName}:n flash</span>
                    </div>
                    <div className="flash-victims">
                      {g.victims.length === 0 ? (
                        <span className="meta">ei sokaissut ketään</span>
                      ) : (
                        g.victims.map(v => (
                          <span
                            key={v.playerId}
                            className={`flash-victim ${v.team}${v.teamFlash ? ' own' : ''}`}
                            title={v.teamFlash ? 'Oman joukkueen pelaaja' : 'Vastustaja'}
                          >
                            {v.playerName} {v.duration.toFixed(1)} s{v.teamFlash ? ' (oma)' : ''}
                          </span>
                        ))
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {showVision && contactIvs.length > 0 && (
            <section>
              <h2>Kohtaamiset</h2>
              <ul className="contact-list">
                {contactIvs.slice(0, 15).map((iv, i) => (
                  <li
                    key={i}
                    title="Siirry kohtaamisen alkuun"
                    onClick={() => {
                      setTime(iv.start);
                      setPlaying(false);
                    }}
                  >
                    <div className="contact-row">
                      <span className="contact-time">{iv.start.toFixed(1)} s</span>
                      <span>
                        {iv.tName} ↔ {iv.ctName}
                      </span>
                      <span className="meta">{(iv.end - iv.start).toFixed(1)} s</span>
                    </div>
                    <div className="contact-outcome" style={{ color: contactColor(iv) }}>
                      {describeContact(iv)}
                    </div>
                    {(() => {
                      const d = duelByContact.get(`${iv.ctId}|${iv.tId}|${iv.start}`);
                      if (!d) return null;
                      return (
                        <div
                          className="duel-outcome"
                          title={`Arvio ${Math.round(d.pCt * 100)} % CT · ${Math.round(d.pT * 100)} % T · ${Math.round(d.pNone * 100)} % ei tappoa`}
                        >
                          <span className="duel-bar">
                            <span style={{ width: `${d.pCt * 100}%`, background: '#5aa2e8' }} />
                            <span style={{ width: `${d.pNone * 100}%`, background: '#3a4150' }} />
                            <span style={{ width: `${d.pT * 100}%`, background: '#e8b34b' }} />
                          </span>
                          {describeDuel(d)}
                        </div>
                      );
                    })()}
                  </li>
                ))}
                {contactIvs.length > 15 && (
                  <li className="hint">… ja {contactIvs.length - 15} muuta</li>
                )}
              </ul>
            </section>
          )}
        </aside>

        {view3d ? (
          <Suspense fallback={<div className="canvas-wrap loading-3d">Ladataan 3D-näkymää…</div>}>
            <Map3D
              map={map}
              mapImage={mapVision?.image ?? null}
              mask={mapVision?.mask ?? null}
              players={simPlayers}
              time={time}
              selectedId={selectedId}
              utilities={utilities}
              blinded={blinded}
              contacts={contacts}
              cameraMode={cameraMode}
              navGraph={navGraph}
              triangles={geometry?.tris ?? null}
              shots={shotLines}
              killed={killed}
            />
          </Suspense>
        ) : (
          <MapCanvas
            map={map}
            players={simPlayers}
            utilities={utilities}
            blinded={blinded}
            shots={shotLines}
            killed={killed}
            annotations={annotations}
            selectedAnnotationId={selectedAnnId}
            annotationColor={annColor}
            onAnnotationCreate={addAnnotation}
            onAnnotationMove={(id, dx, dy) => {
              setAnnotations(as => as.map(a => (a.id === id ? translateAnnotation(a, dx, dy) : a)));
              setSelectedAnnId(id);
              setSelectedId(null);
            }}
            selectedId={selectedId}
            time={time}
            mode={mode}
            showSoundRadius={showSoundRadius}
            selectedWpIndex={effectiveWpIndex}
            mapImage={mapVision?.image ?? null}
            contacts={contacts}
            fovCones={fovCones}
            demoPlayers={demoPlayers}
            onMapClick={handleMapClick}
            onMapRightClick={undoWaypoint}
            onWaypointMove={moveWaypoint}
            onWaypointAim={(id, idx, angle, final) => {
              setSelectedWpIndex(idx);
              setAim(id, idx, angle, final);
            }}
          />
        )}
      </div>

      <Timeline
        time={time}
        duration={duration}
        playing={playing}
        rate={rate}
        contacts={contactIvs}
        kills={kills}
        onTimeChange={t => setTime(t)}
        onPlayToggle={() => setPlaying(p => !p)}
        onReset={() => {
          setTime(0);
          setPlaying(false);
        }}
        onRateChange={setRate}
      />
    </div>
  );
}
