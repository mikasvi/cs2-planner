import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { bouncePositionAt } from '../bounce';
import { UTILITIES, stateAt } from '../sim';
import {
  EYE_HEIGHT_UNITS,
  PLAYER_HEIGHT_UNITS,
  THROW_APEX_UNITS,
  VERTICAL_FOV_DEGREES,
  WALL_HEIGHT_UNITS,
  arcHeight,
  buildWallBlocks,
  facingToRotationY,
} from '../scene3d';
import { NavGraph } from '../nav';
import { NavHeightIndex, buildNavHeightIndex, navHeightAt, navMaxZNear, playerHeightAt, routeHeights } from '../navHeight';
import { MapDef, Player, Team } from '../types';
import { ResolvedUtility } from '../utility';
import { Contact } from '../vision';
import type { ShotLine } from '../duel';

export type CameraMode = 'orbit' | 'follow' | 'eyes';

interface Props {
  map: MapDef;
  mapImage: HTMLImageElement | null;
  mask: Uint8Array | null;
  players: Player[];
  time: number;
  selectedId: string | null;
  utilities: ResolvedUtility[];
  blinded: Record<string, number>;
  contacts: Contact[];
  cameraMode: CameraMode;
  /** Nav-verkko korkeuksia varten; ilman sitä kartta on tasainen. */
  navGraph: NavGraph | null;
  /** Kartan törmäysgeometria (float32, 9 lukua/kolmio, maailmayksiköt); null = ei haettu. */
  triangles: Float32Array | null;
  /** Kaksintaistelujen laukaukset nykyhetkellä. */
  shots: ShotLine[];
  /** Kaksintaistelumallin mukaan kaatuneet pelaajat. */
  killed: Set<string>;
  /** Vahinkoa ottaneiden elossa olevien pelaajien HP nykyhetkellä. */
  hp: Record<string, number>;
}

const TEAM_COLOR: Record<Team, string> = { CT: '#5aa2e8', T: '#e8b34b' };
/** Seinäpalikoiden ruutukoko tutkakuvan pikseleinä. */
const WALL_CELL_PX = 4;
/** Seinäpalan enimmäispituus korkeuksia mitoitettaessa (px). */
const WALL_SEGMENT_PX = 12;
const ORBIT_FOV = 50;
/** Geometria leikataan näin korkealta lattian yläpuolelta (katot piiloon). */
const CUT_ABOVE_UNITS = 150;
/** Ilmassa räjähtävän kranaatin korkeus (likiarvo). */
const AIRBURST_HEIGHT_UNITS = 110;

interface Figure {
  group: THREE.Group;
  body: THREE.MeshLambertMaterial;
  ring: THREE.Mesh;
  label: THREE.Sprite;
  blindLabel: THREE.Sprite;
  blindText: string;
  team: Team;
  name: string;
}

interface UtilityObjects {
  grenade: THREE.Mesh;
  effect: THREE.Mesh;
}

/** Tekstisprite (nimet, sokaisu); koko maailmayksiköissä. */
function makeLabel(text: string, color: string, worldHeight: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = '600 48px system-ui, sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  canvas.width = w;
  canvas.height = 64;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(13, 15, 20, 0.9)';
  ctx.strokeText(text, w / 2, 32);
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set((worldHeight * w) / 64, worldHeight, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function disposeObject(obj: THREE.Object3D) {
  obj.traverse(o => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      (m as THREE.MeshBasicMaterial).map?.dispose();
      m.dispose();
    }
  });
}

/**
 * 3D-näkymä (prototyyppi): tutkakuva lattiana, seinät nostettuna
 * seinämaskista, pelaajat figuureina ja utilityt aikajanan mukaan. Kartta
 * on tasainen – korkeuksia ei vielä tunneta. Näkymä vain näyttää saman
 * simulaation kuin 2D-kartta; muokkaus tehdään 2D-näkymässä.
 */
export default function Map3D(props: Props) {
  const { map, mapImage, mask, navGraph, triangles } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const el = wrapRef.current!;
    const upp = map.unitsPerPixel;
    const u = (units: number) => units / upp;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.localClippingEnabled = true;
    /** Leikkaustaso: katot ja ylemmät kerrokset piiloon ylhäältä katsottaessa. */
    const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e9);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#14171e');
    scene.add(new THREE.HemisphereLight('#dfe6f5', '#2a2f3a', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.4);
    sun.position.set(map.width * 0.3, map.width, map.height * 0.1);
    scene.add(sun);

    const camera = new THREE.PerspectiveCamera(ORBIT_FOV, 1, 0.5, 8000);
    const center = new THREE.Vector3(map.width / 2, 0, map.height / 2);
    camera.position.set(map.width / 2, map.width * 0.75, map.height * 1.15);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(center);
    controls.maxPolarAngle = Math.PI * 0.49; // ei lattian alle
    controls.enableDamping = true;

    // lattia: tutkakuva (valaisematon, jotta värit pysyvät tutun näköisinä)
    const groundMat = new THREE.MeshBasicMaterial({ color: '#10131a', transparent: true });
    if (mapImage) {
      const tex = new THREE.Texture(mapImage);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      tex.needsUpdate = true;
      groundMat.map = tex;
      groundMat.color.set('#ffffff');
      groundMat.alphaTest = 0.25;
    }
    // korkeudet nav-verkosta: maailman y = (z - matalin lattia) / upp
    const hIdx: NavHeightIndex | null = navGraph ? buildNavHeightIndex(navGraph) : null;
    const baseZ = hIdx ? hIdx.minZ : 0;
    const zToY = (z: number) => (z - baseZ) / upp;
    /** Reittipisteiden korkeudet pelaajittain (lasketaan uudelleen, kun reitti muuttuu). */
    const heightCache = new WeakMap<Player['waypoints'], number[]>();
    const heightsFor = (pl: Player) => {
      let hs = heightCache.get(pl.waypoints);
      if (!hs && hIdx) {
        hs = routeHeights(hIdx, pl.waypoints);
        heightCache.set(pl.waypoints, hs);
      }
      return hs;
    };
    /** Pelaajan jalkojen korkeus maailmayksiköissä (3D). */
    const playerY = (pl: Player, t: number) => {
      const hs = heightsFor(pl);
      return hIdx && hs ? zToY(playerHeightAt(hIdx, pl, t, upp, hs)) : 0;
    };

    // tasainen tutkakuva pohjalla; nav-verkon lattia nostettuna sen päälle
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(map.width, map.height), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.copy(center);
    ground.position.y = -0.6;
    scene.add(ground);
    if (triangles) {
      // oikea karttageometria: ylöspäin osoittavat pinnat tutkakuvalla, muut harmaina
      groundMat.opacity = 0.25;
      groundMat.alphaTest = 0;
      groundMat.depthWrite = false;
      const floorPos: number[] = [];
      const floorUv: number[] = [];
      const wallPos: number[] = [];
      const toX = (wx: number) => (wx - map.posX) / upp;
      const toZ = (wy: number) => (map.posY - wy) / upp;
      const t = triangles;
      for (let o = 0; o + 9 <= t.length; o += 9) {
        const ux = t[o + 3] - t[o], uy = t[o + 4] - t[o + 1], uz = t[o + 5] - t[o + 2];
        const vx = t[o + 6] - t[o], vy = t[o + 7] - t[o + 1], vz = t[o + 8] - t[o + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const up = Math.abs(nz) / (Math.hypot(nx, ny, nz) || 1) > 0.7;
        for (let v = 0; v < 9; v += 3) {
          const x = toX(t[o + v]);
          const z = toZ(t[o + v + 1]);
          const y = zToY(t[o + v + 2]);
          if (up) {
            floorPos.push(x, y, z);
            floorUv.push(x / map.width, 1 - z / map.height);
          } else wallPos.push(x, y, z);
        }
      }
      const floorGeo = new THREE.BufferGeometry();
      floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(floorPos, 3));
      floorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(floorUv, 2));
      floorGeo.computeVertexNormals();
      const floorMat = new THREE.MeshLambertMaterial({
        color: groundMat.map ? '#ffffff' : '#3a4150',
        map: groundMat.map,
        side: THREE.DoubleSide,
        clippingPlanes: [cutPlane],
      });
      const wallGeo = new THREE.BufferGeometry();
      wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
      wallGeo.computeVertexNormals();
      const wallMat = new THREE.MeshLambertMaterial({
        color: '#5a6478',
        side: THREE.DoubleSide,
        clippingPlanes: [cutPlane],
      });
      scene.add(new THREE.Mesh(floorGeo, floorMat), new THREE.Mesh(wallGeo, wallMat));
    } else if (navGraph && hIdx) {
      groundMat.opacity = 0.35;
      groundMat.alphaTest = 0;
      groundMat.depthWrite = false;
      const pos: number[] = [];
      const uv: number[] = [];
      for (let i = 0; i < navGraph.n; i++) {
        const c = navGraph.corners[i];
        const z = navGraph.cornerZ[i];
        const tris = c.length >= 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
        for (const k of tris) {
          pos.push(c[k].x, zToY(z[k]), c[k].y);
          uv.push(c[k].x / map.width, 1 - c[k].y / map.height);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.computeVertexNormals();
      const floorMat = new THREE.MeshLambertMaterial({
        color: '#ffffff',
        map: groundMat.map,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      if (!groundMat.map) floorMat.color.set('#3a4150');
      scene.add(new THREE.Mesh(geo, floorMat));
    }

    // seinät seinämaskin reunoista (vain ilman oikeaa geometriaa)
    if (mask && !triangles) {
      let blocks = buildWallBlocks(mask, map.width, map.height, WALL_CELL_PX);
      // korkeuksien kanssa pitkät rivit pätkitään, jotta jokainen pala saa
      // oman ympäristönsä korkeuden (muuten koko rivi nousisi korkeimman mukaan)
      if (navGraph) {
        blocks = blocks.flatMap(b => {
          if (b.w <= WALL_SEGMENT_PX) return [b];
          const parts = [];
          for (let x = b.x; x < b.x + b.w; x += WALL_SEGMENT_PX) {
            parts.push({ ...b, x, w: Math.min(WALL_SEGMENT_PX, b.x + b.w - x) });
          }
          return parts;
        });
      }
      const wallH = u(WALL_HEIGHT_UNITS);
      const walls = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshLambertMaterial({ color: '#4a5468' }),
        blocks.length,
      );
      const m = new THREE.Matrix4();
      blocks.forEach((b, i) => {
        // seinä ulottuu lähimmän korkeimman lattian yläpuolelle
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;
        const top = hIdx ? navMaxZNear(hIdx, cx, cy, Math.max(b.w, b.h) / 2 + 4) : null;
        const h = (top !== null ? zToY(top) : 0) + wallH;
        m.compose(new THREE.Vector3(cx, h / 2 - 0.6, cy), new THREE.Quaternion(), new THREE.Vector3(b.w, h, b.h));
        walls.setMatrixAt(i, m);
      });
      scene.add(walls);
    }

    // pelaajafiguurit, utilityt ja näkölinjat päivitetään joka ruudussa
    const figures = new Map<string, Figure>();
    const footY = new Map<string, number>();
    const footYByName = new Map<string, number>();
    /** Utilityn heitto- ja laskeutumiskorkeus (3D). */
    const utilHeights = new Map<string, { from: number; to: number }>();
    const utilHeight = (ev: ResolvedUtility, key: string, players: Player[]) => {
      let h = utilHeights.get(key);
      if (!h) {
        const pl = players.find(x => x.id === ev.playerId);
        const hs = pl ? heightsFor(pl) : undefined;
        const fromZ = hs?.[ev.wpIndex] ?? baseZ;
        const toZ = hIdx ? navHeightAt(hIdx, ev.to.x, ev.to.y, fromZ, 40) ?? fromZ : baseZ;
        h = { from: zToY(fromZ), to: zToY(toZ) };
        utilHeights.set(key, h);
      }
      return h;
    };
    const utilObjs = new Map<string, UtilityObjects>();
    const contactLines: THREE.Line[] = [];
    const tracers: THREE.Line[] = [];
    const flashes: THREE.Mesh[] = [];
    const dynamic = new THREE.Group();
    scene.add(dynamic);

    const capsuleR = u(14);
    const bodyLen = u(PLAYER_HEIGHT_UNITS - 28);
    const headR = u(8);

    function makeFigure(p: Player): Figure {
      const group = new THREE.Group();
      const body = new THREE.MeshLambertMaterial({ color: TEAM_COLOR[p.team] });
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(capsuleR, bodyLen, 4, 12), body);
      torso.position.y = capsuleR + bodyLen / 2;
      const head = new THREE.Mesh(new THREE.SphereGeometry(headR, 16, 12), body);
      head.position.y = capsuleR * 2 + bodyLen + headR * 0.6;
      // ase osoittaa katsomissuuntaan (+x)
      const gun = new THREE.Mesh(
        new THREE.BoxGeometry(u(34), u(5), u(5)),
        new THREE.MeshLambertMaterial({ color: '#1c2029' }),
      );
      gun.position.set(capsuleR + u(12), u(EYE_HEIGHT_UNITS - 14), 0);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(capsuleR * 1.4, capsuleR * 1.8, 32),
        new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.3;
      const label = makeLabel(p.name, '#ffffff', u(22));
      label.position.y = head.position.y + headR + u(16);
      const blindLabel = makeLabel(' ', '#ffffff', u(18));
      group.add(torso, head, gun, ring, label, blindLabel);
      dynamic.add(group);
      return { group, body, ring, label, blindLabel, blindText: ' ', team: p.team, name: p.name };
    }

    function makeUtility(ev: ResolvedUtility): UtilityObjects {
      const color = UTILITIES[ev.type].color;
      const grenade = new THREE.Mesh(
        new THREE.SphereGeometry(u(7), 12, 8),
        new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.3 }),
      );
      const r = UTILITIES[ev.type].radiusUnits / upp;
      let effect: THREE.Mesh;
      if (ev.type === 'smoke') {
        effect = new THREE.Mesh(
          new THREE.SphereGeometry(r, 32, 20),
          new THREE.MeshLambertMaterial({ color: '#c8cfdb', transparent: true, opacity: 0.93, depthWrite: false }),
        );
      } else if (ev.type === 'molotov') {
        effect = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r, u(10), 40),
          new THREE.MeshBasicMaterial({ color: '#ff7a2e', transparent: true, opacity: 0.7, depthWrite: false }),
        );
      } else {
        effect = new THREE.Mesh(
          new THREE.SphereGeometry(1, 24, 16),
          new THREE.MeshBasicMaterial({
            color: ev.type === 'flash' ? '#ffffff' : '#ff8a4a',
            transparent: true,
            depthWrite: false,
          }),
        );
      }
      dynamic.add(grenade, effect);
      return { grenade, effect };
    }

    function updateScene() {
      const p = propsRef.current;
      const t = p.time;

      // pelaajat
      const alive = new Set<string>();
      footY.clear();
      footYByName.clear();
      for (const pl of p.players) {
        const s = stateAt(pl, t, upp);
        if (!s) continue;
        alive.add(pl.id);
        let fig = figures.get(pl.id);
        if (fig && (fig.team !== pl.team || fig.name !== pl.name)) {
          dynamic.remove(fig.group);
          disposeObject(fig.group);
          fig = undefined;
        }
        if (!fig) {
          fig = makeFigure(pl);
          figures.set(pl.id, fig);
        }
        const fy = playerY(pl, t);
        footY.set(pl.id, fy);
        footYByName.set(pl.name, fy);
        fig.group.position.set(s.x, fy, s.y);
        fig.group.rotation.y = facingToRotationY(s.facing);
        // kaatunut (arvio): figuuri makaa harmaana
        const dead = p.killed.has(pl.id);
        fig.group.rotation.z = dead ? Math.PI / 2 : 0;
        if (dead) fig.group.position.y += capsuleR;
        fig.body.color.set(dead ? '#6b7385' : TEAM_COLOR[pl.team]);
        // nimet ja tekstit pysyvät pystyssä kierrosta riippumatta (spritet)
        fig.ring.visible = pl.id === p.selectedId;
        const blind = p.blinded[pl.id] ?? 0;
        fig.body.emissive.set(blind > 0 ? '#ffffff' : '#000000');
        fig.body.emissiveIntensity = blind > 0 ? Math.min(1, blind / 2) : 0;
        const health = dead ? undefined : p.hp[pl.id];
        const text =
          [health !== undefined ? `${Math.ceil(health)} HP` : null, blind > 0 ? `sokaistu ${blind.toFixed(1)} s` : null]
            .filter(Boolean)
            .join(' · ') || ' ';
        if (text !== fig.blindText) {
          fig.group.remove(fig.blindLabel);
          disposeObject(fig.blindLabel);
          fig.blindLabel = makeLabel(text, '#ffffff', u(18));
          fig.blindLabel.position.y = fig.label.position.y + u(22);
          fig.group.add(fig.blindLabel);
          fig.blindText = text;
        }
        // omissa silmissä oma figuuri piiloon (kamera on sen sisällä); silmänäkymässä
        // nimet eivät näy seinien läpi, muuten näkyvät aina
        fig.group.visible = !(p.cameraMode === 'eyes' && pl.id === p.selectedId);
        const throughWalls = p.cameraMode !== 'eyes';
        (fig.label.material as THREE.SpriteMaterial).depthTest = !throughWalls;
        (fig.blindLabel.material as THREE.SpriteMaterial).depthTest = !throughWalls;
      }
      for (const [id, fig] of figures) {
        if (!alive.has(id)) {
          dynamic.remove(fig.group);
          disposeObject(fig.group);
          figures.delete(id);
        }
      }

      // utilityt: lennossa oleva kranaatti + vaikutus
      const liveUtils = new Set<string>();
      for (const ev of p.utilities) {
        const key = `${ev.playerId}:${ev.wpIndex}:${ev.type}`;
        const hKey = `${key}:${ev.from.x.toFixed(1)},${ev.from.y.toFixed(1)}>${ev.to.x.toFixed(1)},${ev.to.y.toFixed(1)}`;
        const uh = utilHeight(ev, hKey, p.players);
        liveUtils.add(key);
        let o = utilObjs.get(key);
        if (!o) {
          o = makeUtility(ev);
          utilObjs.set(key, o);
        }
        const flight = ev.landTime - ev.throwTime;
        const inFlight = t >= ev.throwTime && t < ev.landTime;
        o.grenade.visible = inFlight;
        if (inFlight) {
          const el = t - ev.throwTime;
          const pos = ev.bouncePath
            ? bouncePositionAt(ev.bouncePath, el)
            : {
                x: ev.from.x + (ev.to.x - ev.from.x) * (el / flight),
                y: ev.from.y + (ev.to.y - ev.from.y) * (el / flight),
              };
          // käden korkeudelta kaarena maahan; ilmaräjähdys päättyy räjähdyskorkeudelle
          const f = el / flight;
          const endH = uh.to + (ev.airburst ? u(AIRBURST_HEIGHT_UNITS) : 0);
          const y = (uh.from + u(EYE_HEIGHT_UNITS)) * (1 - f) + endH * f + arcHeight(f, u(THROW_APEX_UNITS));
          o.grenade.position.set(pos.x, y, pos.y);
        }
        const fx = o.effect;
        const since = t - ev.landTime;
        const r = UTILITIES[ev.type].radiusUnits / upp;
        if (ev.type === 'smoke') {
          fx.visible = t >= ev.landTime && t < ev.endTime;
          if (fx.visible) {
            const grow = Math.min(1, 0.3 + since / 1.2);
            fx.scale.set(grow, grow * 0.75, grow);
            fx.position.set(ev.to.x, uh.to + r * 0.75 * grow * 0.85, ev.to.y);
            (fx.material as THREE.MeshLambertMaterial).opacity = Math.min(0.93, (ev.endTime - t) / 1.5);
          }
        } else if (ev.type === 'molotov') {
          fx.visible = t >= ev.landTime && t < ev.endTime;
          if (fx.visible) {
            const flicker = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.3);
            fx.scale.set(1, 1 + flicker * 2, 1);
            fx.position.set(ev.to.x, uh.to + u(5) * (1 + flicker * 2), ev.to.y);
            (fx.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.25 * flicker;
          }
        } else {
          // flash ja HE: lyhyt laajeneva välähdys räjähdyskohdassa
          const life = ev.type === 'flash' ? 0.35 : 0.45;
          fx.visible = since >= 0 && since < life;
          if (fx.visible) {
            const k = since / life;
            const size = (ev.type === 'flash' ? u(140) : r) * (0.25 + 0.75 * k);
            fx.scale.setScalar(size);
            fx.position.set(ev.to.x, uh.to + (ev.airburst ? u(AIRBURST_HEIGHT_UNITS) : u(18)), ev.to.y);
            (fx.material as THREE.MeshBasicMaterial).opacity = 1 - k;
          }
        }
      }
      for (const [key, o] of utilObjs) {
        if (!liveUtils.has(key)) {
          dynamic.remove(o.grenade, o.effect);
          disposeObject(o.grenade);
          disposeObject(o.effect);
          utilObjs.delete(key);
        }
      }

      // näkölinjat silmien korkeudella (värit kuten 2D-kartalla)
      const eye = u(EYE_HEIGHT_UNITS);
      p.contacts.forEach((c, i) => {
        let line = contactLines[i];
        if (!line) {
          line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true }));
          line.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
          contactLines.push(line);
          dynamic.add(line);
        }
        const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
        pos.setXYZ(0, c.ax, eye + (footYByName.get(c.ctName) ?? 0), c.ay);
        pos.setXYZ(1, c.bx, eye + (footYByName.get(c.tName) ?? 0), c.by);
        pos.needsUpdate = true;
        line.geometry.computeBoundingSphere();
        const mat = line.material as THREE.LineBasicMaterial;
        mat.color.set(
          c.ctSees && c.tSees ? '#ff5a5a' : c.ctSees ? TEAM_COLOR.CT : c.tSees ? TEAM_COLOR.T : '#8b93a7',
        );
        mat.opacity = c.ctSees || c.tSees ? 0.95 : 0.5;
        line.visible = true;
      });
      for (let i = p.contacts.length; i < contactLines.length; i++) contactLines[i].visible = false;

      // laukaukset: luotiviiva silmien korkeudelta kohteen rintaan + suuliekki
      p.shots.forEach((sh, i) => {
        let line = tracers[i];
        if (!line) {
          line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true }));
          line.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
          line.renderOrder = 5;
          tracers.push(line);
          dynamic.add(line);
          const flash = new THREE.Mesh(
            new THREE.SphereGeometry(u(6), 10, 8),
            new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.95 }),
          );
          flashes.push(flash);
          dynamic.add(flash);
        }
        const ay = (footY.get(sh.shooterId) ?? 0) + u(EYE_HEIGHT_UNITS - 6);
        const by = (footY.get(sh.targetId) ?? 0) + u(sh.hit === 'head' ? EYE_HEIGHT_UNITS : 44);
        const dx = sh.bx - sh.ax;
        const dz = sh.by - sh.ay;
        const len = Math.hypot(dx, dz) || 1;
        // ohilaukaus menee kohteen ohi sivulta ja jatkuu hieman pidemmälle
        const side = sh.hit === 'miss' ? u(26) : 0;
        const ex = sh.bx + (-dz / len) * side + (sh.hit === 'miss' ? (dx / len) * u(120) : 0);
        const ez = sh.by + (dx / len) * side + (sh.hit === 'miss' ? (dz / len) * u(120) : 0);
        const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
        pos.setXYZ(0, sh.ax + (dx / len) * u(30), ay, sh.ay + (dz / len) * u(30));
        pos.setXYZ(1, ex, by, ez);
        pos.needsUpdate = true;
        line.geometry.computeBoundingSphere();
        const mat = line.material as THREE.LineBasicMaterial;
        mat.color.set(sh.hit === 'miss' ? '#ffffff' : sh.hit === 'head' ? '#ff5a5a' : TEAM_COLOR[sh.team]);
        mat.opacity = sh.hit === 'miss' ? 0.45 : 1;
        line.visible = true;
        flashes[i].position.set(sh.ax + (dx / len) * u(30), ay, sh.ay + (dz / len) * u(30));
        flashes[i].visible = true;
      });
      for (let i = p.shots.length; i < tracers.length; i++) {
        tracers[i].visible = false;
        flashes[i].visible = false;
      }
    }

    // kamera: vapaa kierto, valitun seuraaminen tai pelaajan silmin
    const lastTarget = new THREE.Vector3();
    let lastMode: CameraMode | null = null;
    function updateCamera() {
      const p = propsRef.current;
      const sel = p.players.find(pl => pl.id === p.selectedId);
      const s = sel ? stateAt(sel, p.time, upp) : null;
      const mode: CameraMode = s ? p.cameraMode : 'orbit';
      if (mode === 'eyes' && s) {
        controls.enabled = false;
        camera.fov = VERTICAL_FOV_DEGREES;
        const eye = u(EYE_HEIGHT_UNITS) + (footY.get(sel!.id) ?? 0);
        camera.position.set(s.x, eye, s.y);
        camera.lookAt(s.x + Math.cos(s.facing) * 100, eye, s.y + Math.sin(s.facing) * 100);
      } else {
        controls.enabled = true;
        camera.fov = ORBIT_FOV;
        if (lastMode === 'eyes') {
          // silmistä palatessa kamera takaisin pelaajan taakse yläviistoon
          const target = s ? new THREE.Vector3(s.x, footY.get(sel!.id) ?? 0, s.y) : center;
          controls.target.copy(target);
          camera.position.set(target.x - u(500), target.y + u(700), target.z + u(500));
        }
        if (mode === 'follow' && s) {
          const target = new THREE.Vector3(s.x, footY.get(sel!.id) ?? 0, s.y);
          if (lastMode === 'follow') camera.position.add(target.clone().sub(lastTarget));
          controls.target.copy(target);
          lastTarget.copy(target);
        }
        controls.update();
      }
      camera.updateProjectionMatrix();
      // katot piiloon: vapaassa kamerassa ylimmän lattian yläpuolelta, seurattaessa
      // valitun kerroksen yläpuolelta; omin silmin ei leikata
      const top = hIdx ? zToY(hIdx.maxZ) : 0;
      cutPlane.constant =
        mode === 'eyes' ? 1e9 : mode === 'follow' && sel ? (footY.get(sel.id) ?? 0) + u(CUT_ABOVE_UNITS) : top + u(CUT_ABOVE_UNITS);
      lastMode = mode;
    }

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    const loop = () => {
      updateScene();
      updateCamera();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      disposeObject(scene);
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [map, mapImage, mask, navGraph, triangles]);

  return <div ref={wrapRef} className="canvas-wrap map3d" />;
}
