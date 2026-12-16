import { useCallback, useEffect, useRef, useState } from 'react';
import type { ShotLine } from '../duel';
import { FOOTSTEP_AUDIBLE_UNITS, UTILITIES, stateAt, waypointFacing } from '../sim';
import { ResolvedUtility } from '../utility';
import { bouncePositionAt } from '../bounce';
import { Annotation, MapDef, Mode, Player, SyncTrigger, Team } from '../types';
import {
  annotationAt,
  annotationVisibleAt,
  appendPenPoint,
  isMeaningfulShape,
  translateAnnotation,
} from '../annotations';
import { Contact, FovCone } from '../vision';

const TEAM_COLOR: Record<Team, string> = { CT: '#5aa2e8', T: '#e8b34b' };
/** Pelaajapisteen säde ruutupikseleinä (skaalataan karttatilaan piirrettäessä). */
const PLAYER_RADIUS = 9;
/** Katsomissuuntakahvan etäisyys reittipisteestä ruutupikseleinä. */
const AIM_HANDLE_DIST = 34;
const AIM_HANDLE_RADIUS = 5.5;

export interface DemoPlayer {
  team: Team;
  name: string;
  x: number;
  y: number;
  trail: { x: number; y: number }[];
}

interface Props {
  map: MapDef;
  players: Player[];
  selectedId: string | null;
  time: number;
  mode: Mode;
  showSoundRadius: boolean;
  selectedWpIndex: number | null;
  mapImage: HTMLImageElement | null;
  contacts: Contact[];
  /** Näkökartiot nykyhetkellä; tyhjä = ei piirretä. */
  fovCones: FovCone[];
  demoPlayers: DemoPlayer[];
  /** Kaikki heitot ratkaistuina (sytyttimet, ilmaräjähdykset, sammuneet molotovit). */
  utilities: ResolvedUtility[];
  /** Sokaistujen pelaajien jäljellä oleva sokaisu sekunteina. */
  blinded: Record<string, number>;
  /** Kaksintaistelujen laukaukset nykyhetkellä. */
  shots: ShotLine[];
  /** Kaksintaistelumallin mukaan kaatuneet pelaajat (id:t). */
  killed: Set<string>;
  /** Vahinkoa ottaneiden elossa olevien pelaajien HP nykyhetkellä. */
  hp: Record<string, number>;
  /** Kartta-annotaatiot ja valittu annotaatio. */
  annotations: Annotation[];
  selectedAnnotationId: string | null;
  /** Uuden annotaation väri piirtotilassa. */
  annotationColor: string;
  onAnnotationCreate: (a: Omit<Annotation, 'id'>) => void;
  onAnnotationMove: (id: string, dx: number, dy: number) => void;
  onMapClick: (x: number, y: number, hitPlayerId: string | null, hitAnnotationId: string | null) => void;
  onMapRightClick: () => void;
  onWaypointMove: (playerId: string, wpIndex: number, x: number, y: number) => void;
  /** Katsomissuunnan raahaus: `final` = false esikatselu, true = hiiri vapautettu. */
  onWaypointAim: (playerId: string, wpIndex: number, angle: number, final: boolean) => void;
}

/** Liipaisinlinkkien väri kartalla ja odotusmerkinnöissä. */
const SYNC_COLOR = '#b48cff';

/** Liipaisimen lähdepiste kartalla: odotettu reittipiste tai heiton laskeutumispaikka. */
function triggerSource(t: SyncTrigger | undefined, players: Player[]): { x: number; y: number } | null {
  if (!t || t.kind === 'time') return null;
  const wp = players.find(p => p.id === t.playerId)?.waypoints[t.wpIndex];
  if (!wp) return null;
  if (t.kind === 'arrive') return wp;
  return wp.utility ? { x: wp.utility.x, y: wp.utility.y } : null;
}

/** Annotaatiotekstin koko ruutupikseleinä. */
const ANN_FONT_PX = 15;

/**
 * Piirtää annotaation. `halo` = valintakorostus (leveämpi valkoinen
 * ääriviiva), joka piirretään ennen varsinaista muotoa.
 */
function drawAnnotation(
  ctx: CanvasRenderingContext2D, a: Omit<Annotation, 'id'>, px: (n: number) => number, halo: boolean,
) {
  const p = a.points;
  const color = halo ? 'rgba(255, 255, 255, 0.55)' : a.color;
  const extra = halo ? px(4) : 0;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (a.kind) {
    case 'text': {
      ctx.font = `700 ${px(ANN_FONT_PX)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = a.text || ' ';
      if (halo) {
        const w = ctx.measureText(text).width;
        ctx.lineWidth = px(1.5);
        ctx.setLineDash([px(3), px(3)]);
        ctx.strokeRect(p[0].x - w / 2 - px(5), p[0].y - px(ANN_FONT_PX / 2 + 4), w + px(10), px(ANN_FONT_PX + 8));
        ctx.setLineDash([]);
        break;
      }
      ctx.lineWidth = px(3.5);
      ctx.strokeStyle = 'rgba(13, 15, 20, 0.9)';
      ctx.strokeText(text, p[0].x, p[0].y);
      ctx.fillText(text, p[0].x, p[0].y);
      break;
    }
    case 'arrow': {
      if (p.length < 2) break;
      const [a0, a1] = p;
      const ang = Math.atan2(a1.y - a0.y, a1.x - a0.x);
      const head = px(14);
      ctx.lineWidth = px(3) + extra;
      ctx.beginPath();
      ctx.moveTo(a0.x, a0.y);
      // varsi päättyy kärjen tyveen, ettei pyöreä pää näy kärjen läpi
      ctx.lineTo(a1.x - Math.cos(ang) * head * 0.6, a1.y - Math.sin(ang) * head * 0.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(a1.x + Math.cos(ang) * extra, a1.y + Math.sin(ang) * extra);
      ctx.lineTo(a1.x - Math.cos(ang - 0.45) * (head + extra), a1.y - Math.sin(ang - 0.45) * (head + extra));
      ctx.lineTo(a1.x - Math.cos(ang + 0.45) * (head + extra), a1.y - Math.sin(ang + 0.45) * (head + extra));
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'circle': {
      if (p.length < 2) break;
      const r = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
      ctx.beginPath();
      ctx.arc(p[0].x, p[0].y, r, 0, Math.PI * 2);
      if (!halo) {
        ctx.globalAlpha *= 0.18;
        ctx.fill();
        ctx.globalAlpha /= 0.18;
      }
      ctx.lineWidth = px(2.5) + extra;
      ctx.stroke();
      break;
    }
    case 'pen': {
      if (p.length < 2) break;
      ctx.lineWidth = px(3) + extra;
      ctx.beginPath();
      ctx.moveTo(p[0].x, p[0].y);
      for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
      ctx.stroke();
      break;
    }
  }
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
}

interface View {
  zoom: number;
  cx: number;
  cy: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.4;
/** Vasemman napin raahaus muuttuu panoroinniksi vasta tämän liikkeen jälkeen. */
const PAN_THRESHOLD_PX = 4;

const fitView = (map: MapDef): View => ({ zoom: 1, cx: map.width / 2, cy: map.height / 2 });
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Näkymän keskipiste pysyy kartan sisällä; täysin loitonnettuna kartta keskitetään. */
function clampView(map: MapDef, v: View): View {
  if (v.zoom <= MIN_ZOOM + 1e-9) return fitView(map);
  return {
    zoom: v.zoom,
    cx: Math.min(map.width, Math.max(0, v.cx)),
    cy: Math.min(map.height, Math.max(0, v.cy)),
  };
}

export function MapCanvas({ map, players, selectedId, time, mode, showSoundRadius, selectedWpIndex, mapImage, contacts, fovCones, demoPlayers, utilities, blinded, shots, killed, hp, annotations, selectedAnnotationId, annotationColor, onAnnotationCreate, onAnnotationMove, onMapClick, onMapRightClick, onWaypointMove, onWaypointAim }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // reittipisteen raahaus: elävä esikatselusijainti + lippu, joka nielee raahausta seuraavan klikin
  const [dragPos, setDragPos] = useState<{ wpIndex: number; x: number; y: number } | null>(null);
  // katsomissuunnan raahaus: kahvan kulma esikatselua varten
  const [aimDrag, setAimDrag] = useState<{ wpIndex: number; angle: number } | null>(null);
  const grabbedRef = useRef(false);
  const [hoverGrab, setHoverGrab] = useState(false);
  // keskeneräinen annotaatio piirtotilassa ja raahattavan annotaation siirtymä
  const [draft, setDraft] = useState<Omit<Annotation, 'id'> | null>(null);
  const [annDrag, setAnnDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);

  useEffect(() => {
    const el = wrapRef.current!;
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    update();
    return () => ro.disconnect();
  }, []);

  // näkymä: zoom-kerroin ja näkymän keskipiste karttapikseleinä
  const [view, setView] = useState<View>(() => fitView(map));
  useEffect(() => setView(fitView(map)), [map]);

  const dpr = window.devicePixelRatio || 1;
  const fitScale = Math.min(size.w / map.width, size.h / map.height) || 1;
  const scale = fitScale * view.zoom;
  const ox = size.w / 2 - view.cx * scale;
  const oy = size.h / 2 - view.cy * scale;

  // tapahtumankäsittelijät (wheel, panorointi) lukevat aina tuoreimmat arvot
  const geomRef = useRef({ fitScale, size, map });
  geomRef.current = { fitScale, size, map };

  /** Zoomaa kertoimella `factor` niin, että ruudun piste (sx, sy) pysyy paikallaan. */
  const zoomAt = useCallback((factor: number, sx?: number, sy?: number) => {
    setView(v => {
      const { fitScale: fs, size: sz, map: m } = geomRef.current;
      const zoom = clampZoom(v.zoom * factor);
      if (zoom === v.zoom) return v;
      const px0 = sx ?? sz.w / 2;
      const py0 = sy ?? sz.h / 2;
      const s0 = fs * v.zoom;
      const s1 = fs * zoom;
      // kartan piste kursorin alla ennen zoomausta
      const mx = v.cx + (px0 - sz.w / 2) / s0;
      const my = v.cy + (py0 - sz.h / 2) / s0;
      return clampView(m, { zoom, cx: mx - (px0 - sz.w / 2) / s1, cy: my - (py0 - sz.h / 2) / s1 });
    });
  }, []);

  // hiiren rulla: tarvitaan ei-passiivinen kuuntelija, jotta sivu ei vierity
  useEffect(() => {
    const canvas = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomAt(Math.pow(1.0015, -dy), e.clientX - rect.left, e.clientY - rect.top);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // näppäimet: + / - zoomaa, 0 sovittaa kartan näkymään
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') zoomAt(ZOOM_STEP);
      else if (e.key === '-') zoomAt(1 / ZOOM_STEP);
      else if (e.key === '0') setView(fitView(geomRef.current.map));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomAt]);

  /**
   * Panorointi: raahaa karttaa. Hiiren keskinäppäin panoroi heti; vasen
   * vasta kun hiiri on liikkunut kynnyksen verran (pelkkä klikkaus toimii
   * edelleen normaalisti, esim. lisää reittipisteen).
   */
  function startPan(e: React.MouseEvent, immediate: boolean) {
    const startX = e.clientX;
    const startY = e.clientY;
    const start = view;
    let panning = immediate;
    if (immediate) setPanningCursor(true);
    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!panning && Math.hypot(dx, dy) < PAN_THRESHOLD_PX) return;
      if (!panning) {
        panning = true;
        grabbedRef.current = true; // niellään raahausta seuraava click
        setPanningCursor(true);
      }
      const s = geomRef.current.fitScale * start.zoom;
      setView(clampView(geomRef.current.map, { zoom: start.zoom, cx: start.cx - dx / s, cy: start.cy - dy / s }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setPanningCursor(false);
      setTimeout(() => {
        grabbedRef.current = false;
      }, 0);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }
  const [panningCursor, setPanningCursor] = useState(false);

  const canDrag = mode.kind === 'select' || mode.kind === 'route';

  /**
   * Katsomissuuntakahvan sijainti pisteelle `wpIndex` (karttapikseleinä).
   * Raahauksen aikana kulma tulee esikatselusta.
   */
  function aimHandle(
    wps: Player['waypoints'], wpIndex: number | null,
  ): { wpIndex: number; x: number; y: number } | null {
    if (wpIndex === null || wpIndex >= wps.length) return null;
    const angle =
      aimDrag && aimDrag.wpIndex === wpIndex ? aimDrag.angle : waypointFacing(wps, wpIndex);
    const d = AIM_HANDLE_DIST / scale;
    return { wpIndex, x: wps[wpIndex].x + Math.cos(angle) * d, y: wps[wpIndex].y + Math.sin(angle) * d };
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w === 0 || size.h === 0) return;
    const ctx = canvas.getContext('2d')!;
    // ruutupikseleinä annetut mitat karttayksiköiksi, jotta koko pysyy vakiona zoomista riippumatta
    const px = (n: number) => n / scale;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#14171e';
    ctx.fillRect(0, 0, size.w, size.h);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // tutkakuva
    ctx.fillStyle = '#10131a';
    ctx.fillRect(0, 0, map.width, map.height);
    if (mapImage) {
      ctx.drawImage(mapImage, 0, 0, map.width, map.height);
    } else {
      ctx.fillStyle = '#8b93a7';
      ctx.font = `600 ${px(14)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Ladataan karttaa…', map.width / 2, map.height / 2);
    }
    ctx.strokeStyle = '#2a3140';
    ctx.lineWidth = px(2);
    ctx.strokeRect(0, 0, map.width, map.height);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // juoksuäänen kuuluvuus: vain juoksu tuottaa askelääniä
    if (showSoundRadius) {
      const soundRadius = FOOTSTEP_AUDIBLE_UNITS / map.unitsPerPixel;
      for (const p of players) {
        const state = stateAt(p, time, map.unitsPerPixel);
        if (!state || state.move !== 'run') continue;
        const color = TEAM_COLOR[p.team];

        ctx.fillStyle = color;
        ctx.globalAlpha = 0.08;
        ctx.beginPath();
        ctx.arc(state.x, state.y, soundRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.4;
        ctx.strokeStyle = color;
        ctx.lineWidth = px(1.5);
        ctx.setLineDash([px(6), px(5)]);
        ctx.beginPath();
        ctx.arc(state.x, state.y, soundRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    }

    // näkökartiot (seinät ja savut katkaisevat)
    for (const cone of fovCones) {
      if (cone.points.length < 3) continue;
      const color = TEAM_COLOR[cone.team];
      const isSelected = cone.playerId === selectedId;
      ctx.beginPath();
      ctx.moveTo(cone.points[0].x, cone.points[0].y);
      for (let i = 1; i < cone.points.length; i++) ctx.lineTo(cone.points[i].x, cone.points[i].y);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.globalAlpha = isSelected ? 0.2 : 0.11;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = px(1);
      ctx.globalAlpha = isSelected ? 0.6 : 0.3;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // reitit
    for (const p of players) {
      const isSelected = p.id === selectedId;
      const color = TEAM_COLOR[p.team];
      ctx.globalAlpha = isSelected ? 1 : 0.5;
      // raahauksen aikana valitun pelaajan raahattava piste piirretään esikatselusijaintiin
      const wps =
        isSelected && dragPos
          ? p.waypoints.map((w, i) => (i === dragPos.wpIndex ? { ...w, x: dragPos.x, y: dragPos.y } : w))
          : p.waypoints;

      if (wps.length > 1) {
        ctx.strokeStyle = color;
        ctx.lineWidth = px(isSelected ? 3 : 2);
        ctx.beginPath();
        ctx.moveTo(wps[0].x, wps[0].y);
        for (let i = 1; i < wps.length; i++) {
          ctx.lineTo(wps[i].x, wps[i].y);
        }
        ctx.stroke();
      }

      for (let i = 0; i < wps.length; i++) {
        const wp = wps[i];
        const beingDragged = isSelected && dragPos != null && i === dragPos.wpIndex;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(wp.x, wp.y, px(beingDragged ? 5 : 3.5), 0, Math.PI * 2);
        ctx.fill();
        // odotus (liipaisimen kanssa todellinen seisonta-aika, ⏱-merkillä)
        if (isSelected && (wp.wait >= 0.05 || wp.trigger)) {
          ctx.fillStyle = wp.trigger ? SYNC_COLOR : '#dfe3ea';
          ctx.font = `${px(11)}px system-ui, sans-serif`;
          const secs = wp.wait >= 0.05 ? ` ${Number(wp.wait.toFixed(1))}s` : '';
          ctx.fillText(`${wp.trigger ? '⏱' : ''}${secs}`.trim(), wp.x, wp.y + px(21));
        }
        if (isSelected && (i === selectedWpIndex || beingDragged)) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = px(1.5);
          ctx.beginPath();
          ctx.arc(wp.x, wp.y, px(6.5), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // valitun pelaajan liipaisimet: katkoviiva odotuspisteestä liipaisun lähteeseen
      if (isSelected) {
        for (const wp of wps) {
          const src = triggerSource(wp.trigger, players);
          if (!src) continue;
          ctx.strokeStyle = SYNC_COLOR;
          ctx.lineWidth = px(1.5);
          ctx.setLineDash([px(2), px(4)]);
          ctx.beginPath();
          ctx.moveTo(wp.x, wp.y);
          ctx.lineTo(src.x, src.y);
          ctx.stroke();
          ctx.setLineDash([]);
          const r = px(5);
          ctx.beginPath();
          ctx.moveTo(src.x, src.y - r);
          ctx.lineTo(src.x + r, src.y);
          ctx.lineTo(src.x, src.y + r);
          ctx.lineTo(src.x - r, src.y);
          ctx.closePath();
          ctx.stroke();
        }
      }

      // valitun pelaajan suunnitellut heitot: rata (suora tai kimmo) + kohdemerkki
      if (isSelected) {
        for (const wp of wps) {
          if (!wp.utility) continue;
          const util = UTILITIES[wp.utility.type];
          ctx.strokeStyle = util.color;
          ctx.lineWidth = px(1.5);
          ctx.setLineDash([px(4), px(4)]);
          ctx.beginPath();
          ctx.moveTo(wp.x, wp.y);
          if (wp.utility.bounce) {
            for (const pt of wp.utility.bounce.path) ctx.lineTo(pt.x, pt.y);
          } else {
            ctx.lineTo(wp.utility.x, wp.utility.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(wp.utility.x, wp.utility.y, px(4), 0, Math.PI * 2);
          ctx.stroke();
        }

        // valitun pisteen katsomissuuntakahva: täytetty = asetettu käsin, ontto = automaattinen
        const handle = aimHandle(wps, selectedWpIndex);
        if (handle && canDrag) {
          const wp = wps[handle.wpIndex];
          const manual = wp.aim !== undefined || aimDrag != null;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = px(1.5);
          ctx.setLineDash([px(3), px(3)]);
          ctx.beginPath();
          ctx.moveTo(wp.x, wp.y);
          ctx.lineTo(handle.x, handle.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(handle.x, handle.y, px(AIM_HANDLE_RADIUS), 0, Math.PI * 2);
          ctx.fillStyle = manual ? '#ffffff' : '#14171e';
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    // utilityjen vaikutusalueet ja lennossa olevat kranaatit
    {
      for (const ev of utilities) {
        const util = UTILITIES[ev.type];
        if (time >= ev.landTime && time < ev.endTime) {
          const progress = (time - ev.landTime) / (ev.endTime - ev.landTime);
          // flash ja HE häipyvät nopeasti; savu ja molotov pysyvät tasaisina
          const fading = ev.type === 'flash' || ev.type === 'he';
          const alpha = fading ? 0.55 * (1 - progress) : 0.45;
          ctx.fillStyle = util.color;
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(ev.to.x, ev.to.y, util.radiusUnits / map.unitsPerPixel, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = Math.min(1, alpha + 0.25);
          ctx.strokeStyle = util.color;
          ctx.lineWidth = px(1.5);
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else if (time >= ev.throwTime && time < ev.landTime) {
          let gx: number;
          let gy: number;
          if (ev.bouncePath) {
            const pos = bouncePositionAt(ev.bouncePath, time - ev.throwTime);
            gx = pos.x;
            gy = pos.y;
          } else {
            const f = (time - ev.throwTime) / (ev.landTime - ev.throwTime);
            gx = ev.from.x + (ev.to.x - ev.from.x) * f;
            gy = ev.from.y + (ev.to.y - ev.from.y) * f;
          }
          ctx.fillStyle = util.color;
          ctx.strokeStyle = '#0d0f14';
          ctx.lineWidth = px(1.5);
          ctx.beginPath();
          ctx.arc(gx, gy, px(4.5), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // näkölinjat CT–T-parien välillä: punainen = näkevät toisensa,
    // joukkueen väri + nuoli = vain toinen näkee, harmaa katko = kumpikaan ei katso
    ctx.lineWidth = px(1.5);
    ctx.globalAlpha = 0.8;
    for (const c of contacts) {
      const oneWay = c.ctSees !== c.tSees;
      ctx.strokeStyle = c.ctSees && c.tSees
        ? '#ff5a5a'
        : oneWay
          ? TEAM_COLOR[c.ctSees ? 'CT' : 'T']
          : '#8b93a7';
      ctx.setLineDash(c.ctSees || c.tSees ? [] : [px(4), px(4)]);
      ctx.beginPath();
      ctx.moveTo(c.ax, c.ay);
      ctx.lineTo(c.bx, c.by);
      ctx.stroke();
      ctx.setLineDash([]);
      if (oneWay) {
        // nuolenkärki nähdyn pelaajan reunalle
        const [fx, fy, tx, ty] = c.ctSees ? [c.ax, c.ay, c.bx, c.by] : [c.bx, c.by, c.ax, c.ay];
        const len = Math.hypot(tx - fx, ty - fy);
        if (len > px(PLAYER_RADIUS + 12)) {
          const ux = (tx - fx) / len;
          const uy = (ty - fy) / len;
          const hx = tx - ux * px(PLAYER_RADIUS + 3);
          const hy = ty - uy * px(PLAYER_RADIUS + 3);
          const back = px(9);
          const wing = px(4.5);
          ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(hx - ux * back - uy * wing, hy - uy * back + ux * wing);
          ctx.lineTo(hx - ux * back + uy * wing, hy - uy * back - ux * wing);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;

    // kartta-annotaatiot (pelaajien alla); aikavälin ulkopuoliset näkyvät vain valittuina, haaleina
    for (const a of annotations) {
      const visible = annotationVisibleAt(a, time);
      const isSel = a.id === selectedAnnotationId;
      if (!visible && !isSel) continue;
      const shown = annDrag && annDrag.id === a.id ? translateAnnotation(a, annDrag.dx, annDrag.dy) : a;
      ctx.globalAlpha = visible ? 1 : 0.35;
      if (isSel) drawAnnotation(ctx, shown, px, true);
      drawAnnotation(ctx, shown, px, false);
    }
    if (draft) {
      ctx.globalAlpha = 0.85;
      drawAnnotation(ctx, draft, px, false);
    }
    ctx.globalAlpha = 1;

    // pelaajat ajanhetkellä `time`
    for (const p of players) {
      const pos = stateAt(p, time, map.unitsPerPixel);
      if (!pos) continue;
      const isSelected = p.id === selectedId;
      const r = px(PLAYER_RADIUS);

      if (isSelected) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = px(2);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r + px(4), 0, Math.PI * 2);
        ctx.stroke();
      }

      // katsomissuunnan nuoli pelaajapisteen reunalla
      const fx = Math.cos(pos.facing);
      const fy = Math.sin(pos.facing);
      const tip = r + px(7);
      const base = r - px(2);
      const wing = px(5.5);
      ctx.fillStyle = TEAM_COLOR[p.team];
      ctx.strokeStyle = '#0d0f14';
      ctx.lineWidth = px(1.5);
      ctx.beginPath();
      ctx.moveTo(pos.x + fx * tip, pos.y + fy * tip);
      ctx.lineTo(pos.x + fx * base - fy * wing, pos.y + fy * base + fx * wing);
      ctx.lineTo(pos.x + fx * base + fy * wing, pos.y + fy * base - fx * wing);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = TEAM_COLOR[p.team];
      ctx.strokeStyle = '#0d0f14';
      ctx.lineWidth = px(2);
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${px(12)}px system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(13, 15, 20, 0.85)';
      ctx.lineWidth = px(3);
      ctx.strokeText(p.name, pos.x, pos.y - r - px(8));
      ctx.fillText(p.name, pos.x, pos.y - r - px(8));

      // HP-palkki pelaajan alla, kun pelaaja on ottanut vahinkoa
      const health = hp[p.id];
      if (health !== undefined && !killed.has(p.id)) {
        const bw = r * 2 + px(6);
        const bh = px(4);
        const bx = pos.x - bw / 2;
        const by = pos.y + r + px(4);
        ctx.fillStyle = 'rgba(13, 15, 20, 0.85)';
        ctx.fillRect(bx - px(1), by - px(1), bw + px(2), bh + px(2));
        ctx.fillStyle = health > 60 ? '#5ad17a' : health > 25 ? '#e8c94b' : '#ff5a5a';
        ctx.fillRect(bx, by, (bw * health) / 100, bh);
        ctx.font = `700 ${px(10)}px system-ui, sans-serif`;
        ctx.strokeStyle = 'rgba(13, 15, 20, 0.9)';
        ctx.lineWidth = px(3);
        ctx.fillStyle = '#ffffff';
        const hpText = `${Math.ceil(health)}`;
        ctx.strokeText(hpText, pos.x + bw / 2 + px(10), by + bh / 2);
        ctx.fillText(hpText, pos.x + bw / 2 + px(10), by + bh / 2);
      }
      const labelY = pos.y + r + px(health !== undefined ? 18 : 10);

      // flashin sokaisema: valkoinen hehku + jäljellä oleva aika pelaajan alla
      const blind = blinded[p.id] ?? 0;
      if (blind > 0) {
        ctx.save();
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur = px(10);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = px(3);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r + px(2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        ctx.font = `700 ${px(11)}px system-ui, sans-serif`;
        ctx.strokeStyle = 'rgba(13, 15, 20, 0.9)';
        ctx.lineWidth = px(3);
        ctx.fillStyle = '#ffffff';
        const label = `sokaistu ${blind.toFixed(1)} s`;
        ctx.strokeText(label, pos.x, labelY);
        ctx.fillText(label, pos.x, labelY);
      }

      // kaatunut (arvio): risti pelaajan päälle
      if (killed.has(p.id)) {
        ctx.save();
        ctx.strokeStyle = '#ff5a5a';
        ctx.lineWidth = px(3);
        ctx.beginPath();
        ctx.moveTo(pos.x - r, pos.y - r);
        ctx.lineTo(pos.x + r, pos.y + r);
        ctx.moveTo(pos.x + r, pos.y - r);
        ctx.lineTo(pos.x - r, pos.y + r);
        ctx.stroke();
        ctx.restore();
      }
    }

    // laukaukset: luotiviiva ampujasta kohteeseen, suuliekki ampujan kohdalla
    for (const sh of shots) {
      const color = TEAM_COLOR[sh.team];
      const dx = sh.bx - sh.ax;
      const dy = sh.by - sh.ay;
      const len = Math.hypot(dx, dy) || 1;
      // ohilaukaus menee hieman sivuun
      const miss = sh.hit === 'miss' ? px(10) : 0;
      const ex = sh.bx + (-dy / len) * miss;
      const ey = sh.by + (dx / len) * miss;
      ctx.save();
      ctx.strokeStyle = sh.hit === 'miss' ? 'rgba(255,255,255,0.45)' : color;
      ctx.lineWidth = px(sh.hit === 'head' ? 3 : 2);
      ctx.setLineDash(sh.hit === 'miss' ? [px(4), px(4)] : []);
      ctx.beginPath();
      ctx.moveTo(sh.ax, sh.ay);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffd27a';
      ctx.shadowColor = '#ffb347';
      ctx.shadowBlur = px(8);
      ctx.beginPath();
      ctx.arc(sh.ax + (dx / len) * px(9), sh.ay + (dy / len) * px(9), px(4), 0, Math.PI * 2);
      ctx.fill();
      if (sh.hit === 'head') {
        ctx.font = `700 ${px(11)}px system-ui, sans-serif`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText('HS', sh.bx, sh.by - px(16));
      }
      ctx.restore();
    }

    // demopelaajat (tuodusta ottelusta): neliö + jälkiviiva erottamaan reiteistä
    for (const d of demoPlayers) {
      const color = TEAM_COLOR[d.team];
      if (d.trail.length > 1) {
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.4;
        ctx.lineWidth = px(2);
        ctx.beginPath();
        ctx.moveTo(d.trail[0].x, d.trail[0].y);
        for (let i = 1; i < d.trail.length; i++) ctx.lineTo(d.trail[i].x, d.trail[i].y);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      const s = px(PLAYER_RADIUS * 1.5);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#0d0f14';
      ctx.lineWidth = px(2);
      ctx.fillRect(d.x - s / 2, d.y - s / 2, s, s);
      ctx.strokeRect(d.x - s / 2, d.y - s / 2, s, s);

      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${px(11)}px system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(13, 15, 20, 0.85)';
      ctx.lineWidth = px(3);
      ctx.strokeText(d.name, d.x, d.y - s / 2 - px(7));
      ctx.fillText(d.name, d.x, d.y - s / 2 - px(7));
    }

    ctx.restore();
  }, [map, players, selectedId, time, size, scale, ox, oy, dpr, mapImage, showSoundRadius, selectedWpIndex, contacts, fovCones, demoPlayers, dragPos, aimDrag, mode, utilities, blinded, shots, killed, hp, annotations, selectedAnnotationId, draft, annDrag]);

  function toMapCoords(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left - ox) / scale,
      y: (e.clientY - rect.top - oy) / scale,
    };
  }

  /** Valitun pelaajan reittipiste kohdassa (x,y), tai null. Ylimmät (viimeksi piirretyt) ensin. */
  function waypointAt(x: number, y: number): number | null {
    const sel = players.find(p => p.id === selectedId);
    if (!sel) return null;
    const r = 11 / scale;
    for (let i = sel.waypoints.length - 1; i >= 0; i--) {
      const wp = sel.waypoints[i];
      if (Math.hypot(wp.x - x, wp.y - y) <= r) return i;
    }
    return null;
  }

  /** Osuuko (x,y) valitun pisteen katsomissuuntakahvaan? Palauttaa pisteen indeksin. */
  function aimHandleAt(x: number, y: number): number | null {
    const sel = players.find(p => p.id === selectedId);
    if (!sel) return null;
    const h = aimHandle(sel.waypoints, selectedWpIndex);
    if (!h) return null;
    return Math.hypot(h.x - x, h.y - y) <= (AIM_HANDLE_RADIUS + 4) / scale ? h.wpIndex : null;
  }

  function startAimDrag(idx: number) {
    const sel = players.find(p => p.id === selectedId);
    if (!sel || !selectedId) return;
    const playerId = selectedId;
    const wp = sel.waypoints[idx];
    grabbedRef.current = true;
    let moved = false;
    let angle = waypointFacing(sel.waypoints, idx);
    setAimDrag({ wpIndex: idx, angle });

    const onMove = (ev: MouseEvent) => {
      const { x, y } = toMapCoords(ev);
      if (Math.hypot(x - wp.x, y - wp.y) < 1e-6) return;
      moved = true;
      angle = Math.atan2(y - wp.y, x - wp.x);
      setAimDrag({ wpIndex: idx, angle });
      onWaypointAim(playerId, idx, angle, false);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setAimDrag(null);
      if (moved) onWaypointAim(playerId, idx, angle, true);
      setTimeout(() => {
        grabbedRef.current = false;
      }, 0);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  /** Näkyvä annotaatio kohdassa (x, y); toleranssit ruutupikseleinä. */
  function annotationHit(x: number, y: number): Annotation | null {
    return annotationAt(annotations, x, y, time, 6 / scale, ANN_FONT_PX * 0.6 / scale, (ANN_FONT_PX + 6) / scale);
  }

  /** Piirtää uuden annotaation raahaamalla (nuoli, alue, kynä). */
  function startDraw(e: React.MouseEvent, tool: 'arrow' | 'circle' | 'pen') {
    e.preventDefault();
    const start = toMapCoords(e);
    let points = [start, start];
    if (tool === 'pen') points = [start];
    const base = { kind: tool, color: annotationColor };
    setDraft({ ...base, points });
    grabbedRef.current = true; // piirtoa seuraava click ei tee mitään
    const onMove = (ev: MouseEvent) => {
      const p = toMapCoords(ev);
      points = tool === 'pen' ? appendPenPoint(points, p.x, p.y, 2 / scale) : [start, p];
      setDraft({ ...base, points });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDraft(null);
      if (isMeaningfulShape(tool, points, 6 / scale)) onAnnotationCreate({ ...base, points });
      setTimeout(() => {
        grabbedRef.current = false;
      }, 0);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  /** Siirtää annotaatiota raahaamalla; pelkkä klikkaus valitsee sen (handleClick). */
  function startAnnotationDrag(e: React.MouseEvent, a: Annotation) {
    e.preventDefault();
    const start = toMapCoords(e);
    let moved = false;
    let dx = 0;
    let dy = 0;
    const onMove = (ev: MouseEvent) => {
      const p = toMapCoords(ev);
      dx = p.x - start.x;
      dy = p.y - start.y;
      if (!moved && Math.hypot(dx, dy) * scale < PAN_THRESHOLD_PX) return;
      if (!moved) {
        moved = true;
        grabbedRef.current = true;
      }
      setAnnDrag({ id: a.id, dx, dy });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setAnnDrag(null);
      if (moved) onAnnotationMove(a.id, dx, dy);
      setTimeout(() => {
        grabbedRef.current = false;
      }, 0);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function handleMouseDown(e: React.MouseEvent) {
    if (e.button === 1) {
      e.preventDefault(); // estää selaimen automaattivierityksen
      startPan(e, true);
      return;
    }
    if (e.button !== 0) return;
    if (mode.kind === 'annotate') {
      // teksti lisätään klikkauksella (handleClick), muut muodot raahaamalla
      if (mode.tool !== 'text') startDraw(e, mode.tool);
      return;
    }
    if (!canDrag || !selectedId) {
      const at = toMapCoords(e);
      const hitAnn = mode.kind === 'select' ? annotationHit(at.x, at.y) : null;
      if (hitAnn) startAnnotationDrag(e, hitAnn);
      else startPan(e, false);
      return;
    }
    const start = toMapCoords(e);
    // kahva on pisteen päällä piirretty, joten se tarkistetaan ensin
    const aimIdx = aimHandleAt(start.x, start.y);
    if (aimIdx !== null) {
      e.preventDefault();
      startAimDrag(aimIdx);
      return;
    }
    const idx = waypointAt(start.x, start.y);
    if (idx === null) {
      const hitAnn = mode.kind === 'select' ? annotationHit(start.x, start.y) : null;
      if (hitAnn) startAnnotationDrag(e, hitAnn);
      else startPan(e, false);
      return;
    }
    e.preventDefault();
    grabbedRef.current = true; // niellään mouseupia seuraava click, ettei lisätä pistettä
    let moved = false;
    setDragPos({ wpIndex: idx, x: start.x, y: start.y });

    const clamp = (ev: MouseEvent) => {
      const { x, y } = toMapCoords(ev);
      return {
        x: Math.max(0, Math.min(map.width, x)),
        y: Math.max(0, Math.min(map.height, y)),
      };
    };
    const onMove = (ev: MouseEvent) => {
      moved = true;
      const { x, y } = clamp(ev);
      setDragPos({ wpIndex: idx, x, y });
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragPos(null);
      if (moved) {
        const { x, y } = clamp(ev);
        onWaypointMove(selectedId, idx, x, y);
      }
      // grabbedRef nielee tarttumista seuraavan clickin (handleClick nollaa sen);
      // varmuusnollaus siltä varalta ettei click osu canvasille (esim. vapautus ulkopuolella)
      setTimeout(() => {
        grabbedRef.current = false;
      }, 0);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function handleHover(e: React.MouseEvent) {
    if (grabbedRef.current) return;
    const { x, y } = toMapCoords(e);
    const over =
      (canDrag && selectedId != null && (aimHandleAt(x, y) !== null || waypointAt(x, y) !== null)) ||
      (mode.kind === 'select' && annotationHit(x, y) !== null);
    if (over !== hoverGrab) setHoverGrab(over);
  }

  function handleClick(e: React.MouseEvent) {
    if (grabbedRef.current) {
      grabbedRef.current = false;
      return; // tämä klik seurasi raahaystä
    }
    const { x, y } = toMapCoords(e);
    if (x < 0 || y < 0 || x > map.width || y > map.height) return;
    if (mode.kind === 'annotate') {
      if (mode.tool === 'text') {
        onAnnotationCreate({ kind: 'text', color: annotationColor, points: [{ x, y }], text: 'Teksti' });
      }
      return;
    }

    const hitRadius = (PLAYER_RADIUS + 5) / scale;
    let hit: string | null = null;
    for (const p of players) {
      const pos = stateAt(p, time, map.unitsPerPixel);
      if (pos && Math.hypot(pos.x - x, pos.y - y) <= hitRadius) {
        hit = p.id;
      }
    }
    onMapClick(x, y, hit, hit ? null : annotationHit(x, y)?.id ?? null);
  }

  const cursor = dragPos || aimDrag || panningCursor ? 'grabbing' : hoverGrab ? 'grab' : mode.kind === 'select' ? 'default' : 'crosshair';

  return (
    <div ref={wrapRef} className="canvas-wrap">
      <canvas
        ref={canvasRef}
        width={Math.max(1, Math.round(size.w * dpr))}
        height={Math.max(1, Math.round(size.h * dpr))}
        style={{ width: size.w, height: size.h, cursor }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleHover}
        onClick={handleClick}
        onContextMenu={e => {
          e.preventDefault();
          onMapRightClick();
        }}
      />
      <div className="zoom-controls">
        <button className="btn btn-icon" title="Lähennä (+ tai hiiren rulla)" onClick={() => zoomAt(ZOOM_STEP)}>
          +
        </button>
        <button className="btn btn-icon" title="Loitonna (-)" onClick={() => zoomAt(1 / ZOOM_STEP)}>
          −
        </button>
        <button
          className="btn btn-icon"
          title="Sovita kartta näkymään (0)"
          onClick={() => setView(fitView(map))}
          disabled={view.zoom === 1}
        >
          ⤢
        </button>
        <span className="zoom-level" title="Raahaa karttaa panoroidaksesi (tyhjästä kohdasta tai hiiren keskinäppäimellä)">
          {Math.round(view.zoom * 100)} %
        </span>
      </div>
    </div>
  );
}
