import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { ANNOTATION_COLORS, translateAnnotation } from './annotations';
import { makeUtility, planRunAndThrow, routeTo } from './autoPlan';
import { ThrowPower } from './bounce';
import type { CameraMode } from './components/Map3D';
import { MapCanvas } from './components/MapCanvas';
import { Playbook } from './components/Playbook';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import { AnnotationsSection } from './components/sidebar/AnnotationsSection';
import { ContactList } from './components/sidebar/ContactList';
import { DemoSection } from './components/sidebar/DemoSection';
import { FlashList } from './components/sidebar/FlashList';
import { MapSection } from './components/sidebar/MapSection';
import { PlayersSection } from './components/sidebar/PlayersSection';
import { RouteEdits, RoutePanel, ThrowMethod } from './components/sidebar/RoutePanel';
import { RoundOddsSection } from './components/sidebar/RoundOddsSection';
import { TacticSection } from './components/sidebar/TacticSection';
import { describeBlow } from './damage';
import { DemoRound, demoStateAt, demoTrailAt, parseDemoFile } from './demo';
import { CommitOptions, Updater, useHistory } from './history';
import { useMapData } from './hooks/useMapData';
import { AimPreview, useRoundSimulation } from './hooks/useRoundSimulation';
import { MAPS } from './maps';
import * as edit from './playerEdits';
import { decodeShare, encodeShare, shareCodeFromHash, shareUrl, uniqueName } from './playbook';
import { routeEndTime } from './sim';
import {
  allProjects,
  deleteProject,
  duplicateProject,
  exportPlaybook,
  exportProject,
  importPlaybookFile,
  importProjectFile,
  listProjects,
  loadProject,
  normalizeProject,
  saveProject,
} from './storage';
import { triggerKey } from './sync';
import { Annotation, Mode, Player, Project, TacticMeta, Team } from './types';

// 3D-näkymä (Three.js) ladataan vasta tarvittaessa, ettei se kasvata pääpakettia
const Map3D = lazy(() => import('./components/Map3D'));

let idCounter = 0;
function newId(): string {
  return `p${Date.now().toString(36)}_${idCounter++}`;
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

  // valinnat ja muokkaustila
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedWpIndex, setSelectedWpIndex] = useState<number | null>(null);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'select' });
  const [annColor, setAnnColor] = useState(ANNOTATION_COLORS[0]);
  const [bounceMode, setBounceMode] = useState(false);
  const [bouncePower, setBouncePower] = useState<ThrowPower>('full');
  const [throwMethod, setThrowMethod] = useState<ThrowMethod>('autoRunThrow');
  // katsomissuunnan raahauksen esikatselu: vain kartioille, ei raskaaseen kohtaamisanalyysiin
  const [aimPreview, setAimPreview] = useState<AimPreview | null>(null);

  // näkymä ja toisto
  const [view3d, setView3d] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('orbit');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [showSoundRadius, setShowSoundRadius] = useState(true);
  const [showVision, setShowVision] = useState(true);
  const [showFov, setShowFov] = useState(true);
  const [use3dSight, setUse3dSight] = useState(true);

  // projektit ja demo
  const [projectName, setProjectName] = useState('uusi-taktiikka');
  const [savedNames, setSavedNames] = useState<string[]>(() => listProjects());
  const [loadName, setLoadName] = useState('');
  const [meta, setMeta] = useState<TacticMeta>({});
  /** Viimeksi tallennettu tai avattu sisältö: tästä nähdään tallentamattomat muutokset. */
  const [savedKey, setSavedKey] = useState(() => JSON.stringify({ mapId: MAPS[0].id, ...EMPTY_DOC, meta: {} }));
  /** Kasvaa, kun tallennettujen joukko muuttuu (pelikirja lukee sen uudelleen). */
  const [storeRev, setStoreRev] = useState(0);
  const [playbookOpen, setPlaybookOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [demo, setDemo] = useState<DemoRound | null>(null);
  const [showDemo, setShowDemo] = useState(true);

  const map = MAPS.find(m => m.id === mapId) ?? MAPS[0];
  const selected = players.find(p => p.id === selectedId) ?? null;
  const { mapVision, navGraph, geometry, geoLoading, sight, navGrid } = useMapData(map, use3dSight);

  const sim = useRoundSimulation({
    players,
    map,
    mapVision,
    sight,
    navApprox: geometry?.source === 'nav',
    showVision,
    showFov,
    time,
    aimPreview,
    demoDuration: demo && demo.mapId === mapId ? demo.duration : null,
  });
  const { duration, simPlayers } = sim;
  const simSelected = simPlayers.find(p => p.id === selectedId) ?? null;
  const inFire = useMemo(() => new Set(sim.fires.map(f => f.playerId)), [sim.fires]);

  /** Heiton lähtöpiste: rivin klikkauksella valittu tai oletuksena viimeinen. */
  const effectiveWpIndex = selected
    ? selectedWpIndex !== null && selectedWpIndex < selected.waypoints.length
      ? selectedWpIndex
      : selected.waypoints.length - 1
    : null;

  /** Demopelaajat nykyhetkellä (piirretään kartalle, jos demo koskee tätä karttaa). */
  const demoPlayers = useMemo(() => {
    if (!showDemo || !demo || demo.mapId !== mapId) return [];
    return demo.tracks
      .map(tr => {
        const pos = demoStateAt(tr, time);
        return pos ? { team: tr.team, name: tr.name, x: pos.x, y: pos.y, trail: demoTrailAt(tr, time, 1.5) } : null;
      })
      .filter((d): d is NonNullable<typeof d> => d !== null);
  }, [demo, mapId, time, showDemo]);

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

  // pikanäppäimet: Esc, Delete (merkintä), Ctrl+Z / Ctrl+Y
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

  /** Siirtyy ajanhetkeen ja pysäyttää toiston. */
  function jumpTo(t: number) {
    setTime(t);
    setPlaying(false);
  }

  function selectPlayer(id: string | null) {
    setSelectedId(id);
    setSelectedWpIndex(null);
  }

  /** Palauttaa valinnan ja toiston alkutilaan (kartan tai projektin vaihtuessa). */
  function resetView() {
    setSelectedAnnId(null);
    setSelectedId(null);
    setMode({ kind: 'select' });
    jumpTo(0);
  }

  function addPlayerAt(team: Team, x: number, y: number) {
    const count = players.filter(p => p.team === team).length + 1;
    const p: Player = {
      id: newId(),
      team,
      name: `${team}${count}`,
      weapon: team === 'CT' ? 'm4' : 'ak',
      waypoints: [edit.newWaypoint(x, y)],
    };
    setPlayers(ps => [...ps, p]);
    selectPlayer(p.id);
    setMode({ kind: 'route' });
  }

  function handleMapClick(x: number, y: number, hitPlayerId: string | null, hitAnnotationId: string | null = null) {
    const ctx = mapVision && navGrid ? { map, mask: mapVision.mask, navGrid, navGraph } : null;
    if (mode.kind === 'addPlayer') {
      addPlayerAt(mode.team, x, y);
    } else if (mode.kind === 'route' && selectedId) {
      setPlayers(ps => edit.appendWaypoints(ps, selectedId, [{ x, y }]));
      setSelectedWpIndex(null);
    } else if (mode.kind === 'throwTarget' && selected && effectiveWpIndex !== null) {
      const from = selected.waypoints[effectiveWpIndex];
      // kimmoheitto vaatii seinämaskin; ilman sitä heitto on suora
      const utility = mapVision
        ? makeUtility({ map, mask: mapVision.mask }, from, mode.utility, mode.bounce, bouncePower, x, y)
        : { type: mode.utility, x, y };
      if (!utility) return;
      setPlayers(ps => edit.setUtility(ps, selected.id, effectiveWpIndex, utility));
      setMode({ kind: 'route' });
    } else if (mode.kind === 'autoRoute' && selected) {
      const route = ctx && routeTo(ctx, selected.waypoints[selected.waypoints.length - 1], x, y);
      if (!route) {
        window.alert('Reittiä ei löytynyt – kohde voi olla seinän sisällä tai eristetyllä alueella.');
        return;
      }
      setPlayers(ps => edit.appendWaypoints(ps, selected.id, route));
      setSelectedWpIndex(null);
      setMode({ kind: 'route' });
    } else if (mode.kind === 'autoRunThrow' && selected) {
      const plan = ctx && planRunAndThrow(ctx, selected.waypoints[selected.waypoints.length - 1], x, y, mode.utility);
      if (!plan) {
        window.alert('Heittoa kohteeseen ei löytynyt edes lähemmäs juostuna.');
        return;
      }
      setPlayers(ps => edit.appendWaypoints(ps, selected.id, plan.added, plan.utility));
      setSelectedWpIndex(null);
      setMode({ kind: 'route' });
    } else {
      // pelaaja on annotaation päällä, joten se valitaan ensin
      selectPlayer(hitPlayerId);
      setSelectedAnnId(hitPlayerId ? null : hitAnnotationId);
    }
  }

  // --- merkinnät ---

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

  // --- reitit ---

  function undoWaypoint() {
    if (selectedId) setPlayers(ps => edit.removeLastWaypoint(ps, selectedId));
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
    setPlayers(ps => edit.setAim(ps, playerId, wpIndex, angle));
  }

  /** Valitun pelaajan muokkaukset reittipaneelille. */
  const routeEdits: RouteEdits | null = selected && {
    setWeapon: weapon => setPlayers(ps => edit.updatePlayer(ps, selected.id, p => ({ ...p, weapon }))),
    setDuelSetting: patch => setPlayers(ps => edit.setDuelSetting(ps, selected.id, patch)),
    undoWaypoint,
    clearRoute: () => setPlayers(ps => edit.clearRoute(ps, selected.id)),
    setMove: (i, move) => setPlayers(ps => edit.setMove(ps, selected.id, i, move)),
    setWait: (i, wait) =>
      setPlayers(ps => edit.setWait(ps, selected.id, i, wait), { mergeKey: `wait:${selected.id}:${i}` }),
    setTrigger: (i, trigger) =>
      setPlayers(
        ps => edit.setTrigger(ps, selected.id, i, trigger),
        // kellonajan kirjoittaminen merkki kerrallaan = yksi kumoamisaskel
        { mergeKey: trigger?.kind === 'time' ? `trigger:${selected.id}:${i}` : undefined },
      ),
    resetAim: i => setAim(selected.id, i, undefined),
    removeUtility: i => setPlayers(ps => edit.setUtility(ps, selected.id, i, undefined)),
  };

  function removePlayer(id: string) {
    setPlayers(ps => ps.filter(p => p.id !== id));
    if (selectedId === id) {
      setSelectedId(null);
      setMode({ kind: 'select' });
    }
  }

  // --- kartta, projektit ja demo ---

  function changeMap(id: string) {
    if (players.length > 0 && !window.confirm('Kartan vaihto tyhjentää pelaajat ja reitit. Jatketaanko?')) return;
    setMapId(id);
    history.reset(EMPTY_DOC);
    resetView();
  }

  const contentKey = (m: string, doc: PlanDoc, mt: TacticMeta) =>
    JSON.stringify({ mapId: m, players: doc.players, annotations: doc.annotations, meta: mt });
  const dirty = useMemo(
    () => contentKey(mapId, { players, annotations }, meta) !== savedKey,
    [mapId, players, annotations, meta, savedKey],
  );

  const tactics = useMemo(() => allProjects(), [storeRev]);

  function refreshStore() {
    setSavedNames(listProjects());
    setStoreRev(r => r + 1);
  }

  function showToast(text: string) {
    setToast(text);
    window.setTimeout(() => setToast(t => (t === text ? null : t)), 3500);
  }

  /** Kysyy ennen kuin tallentamattomat muutokset korvataan toisella taktiikalla. */
  function confirmDiscard(): boolean {
    return !dirty || players.length + annotations.length === 0 ||
      window.confirm('Nykyisessä taktiikassa on tallentamattomia muutoksia. Korvataanko ne?');
  }

  function handleSave() {
    const name = projectName.trim();
    if (!name) return;
    if (savedNames.includes(name) && name !== loadName &&
      !window.confirm(`Pelikirjassa on jo taktiikka "${name}". Korvataanko se?`)) return;
    const odds = sim.odds ? { pT: sim.odds.pT, pCt: sim.odds.pCt } : undefined;
    saveProject({ name, mapId, players, annotations, meta: { ...meta, odds } });
    setSavedKey(contentKey(mapId, { players, annotations }, meta));
    refreshStore();
    setLoadName(name);
    showToast(`Tallennettu pelikirjaan: ${name}`);
  }

  /** Avaa taktiikan. `fromStore` = pelikirjasta (ei tallentamattomia muutoksia). */
  function applyProject(p: Project, fromStore: boolean) {
    const m = MAPS.some(x => x.id === p.mapId) ? p.mapId : MAPS[0].id;
    const doc = { players: p.players, annotations: p.annotations ?? [] };
    const mt = p.meta ?? {};
    setMapId(m);
    history.reset(doc);
    setMeta(mt);
    setProjectName(p.name);
    setLoadName(fromStore ? p.name : '');
    setSavedKey(fromStore ? contentKey(m, doc, mt) : '');
    resetView();
    jumpTo(0);
  }

  function openStored(name: string): boolean {
    const p = loadProject(name);
    if (!p || !confirmDiscard()) return false;
    applyProject(normalizeProject(p), true);
    return true;
  }

  function handleLoad() {
    openStored(loadName);
  }

  function handleDelete() {
    if (!loadName || !window.confirm(`Poistetaanko taktiikka "${loadName}" pelikirjasta? Poistoa ei voi perua.`)) return;
    deleteProject(loadName);
    refreshStore();
    setLoadName('');
  }

  async function handleImport(file: File) {
    try {
      const p = normalizeProject(await importProjectFile(file));
      if (!confirmDiscard()) return;
      applyProject(p, false);
    } catch {
      window.alert('Tiedoston lukeminen epäonnistui – tarkista, että se on tästä sovelluksesta viety JSON.');
    }
  }

  async function handleShare(p: Project) {
    try {
      const url = shareUrl(await encodeShare(p), window.location.href);
      try {
        await navigator.clipboard.writeText(url);
        showToast(`Jakolinkki kopioitu leikepöydälle (${url.length} merkkiä).`);
      } catch {
        window.prompt('Kopioi jakolinkki:', url);
      }
    } catch {
      window.alert('Jakolinkin luonti epäonnistui: selain ei tue pakkausta.');
    }
  }

  async function handleImportPlaybook(file: File) {
    try {
      const r = await importPlaybookFile(file);
      refreshStore();
      const parts = [`${r.added.length} uutta taktiikkaa`];
      if (r.renamed.length) parts.push(`${r.renamed.length} nimettiin uudelleen (nimi oli jo käytössä)`);
      if (r.skipped.length) parts.push(`${r.skipped.length} oli jo pelikirjassa`);
      showToast(`Pelikirja tuotu: ${parts.join(', ')}.`);
    } catch (e) {
      window.alert(`Pelikirjan tuonti epäonnistui: ${e instanceof Error ? e.message : 'tuntematon virhe'}.`);
    }
  }

  // jakolinkki: #t=… avaa jaetun taktiikan (ei tallenneta ennen kuin käyttäjä tallentaa)
  useEffect(() => {
    const openFromHash = async () => {
      const code = shareCodeFromHash(window.location.hash);
      if (!code) return;
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      try {
        const p = normalizeProject(await decodeShare(code));
        if (!confirmDiscard()) return;
        applyProject({ ...p, name: uniqueName(p.name, n => listProjects().includes(n)) }, false);
        showToast('Jaettu taktiikka avattu. Tallenna se, niin se tulee pelikirjaasi.');
      } catch {
        window.alert('Jakolinkki on rikki tai vanhentunut, eikä taktiikkaa voitu avata.');
      }
    };
    void openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, players.length, annotations.length]);

  async function handleImportDemo(file: File) {
    try {
      const round = parseDemoFile(JSON.parse(await file.text()));
      setDemo(round);
      setMapId(round.mapId);
      setShowDemo(true);
      jumpTo(0);
    } catch (e) {
      window.alert(
        `Demon tuonti epäonnistui: ${e instanceof Error ? e.message : 'tuntematon virhe'}.\n\n` +
          'Odotettu muoto on dem2json.py:n tuottama JSON (ks. README).',
      );
    }
  }

  return (
    <div className="app">
      <TopBar
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onUndo={history.undo}
        onRedo={history.redo}
        projectName={projectName}
        onProjectNameChange={setProjectName}
        savedNames={savedNames}
        loadName={loadName}
        onLoadNameChange={setLoadName}
        onSave={handleSave}
        onLoad={handleLoad}
        onDelete={handleDelete}
        onExport={() => exportProject({ name: projectName, mapId, players, annotations, meta })}
        onShare={() => void handleShare({ name: projectName.trim() || 'taktiikka', mapId, players, annotations, meta })}
        onOpenPlaybook={() => setPlaybookOpen(true)}
        tacticCount={savedNames.length}
        onImport={f => void handleImport(f)}
        onImportDemo={f => void handleImportDemo(f)}
      />

      <div className="main">
        <aside className="sidebar">
          <MapSection
            mapId={mapId}
            onMapChange={changeMap}
            view3d={view3d}
            onView3dChange={setView3d}
            cameraMode={cameraMode}
            onCameraModeChange={setCameraMode}
            hasSelection={!!selected}
            showSoundRadius={showSoundRadius}
            onShowSoundRadiusChange={setShowSoundRadius}
            showVision={showVision}
            onShowVisionChange={setShowVision}
            showFov={showFov}
            onShowFovChange={setShowFov}
            navGraph={navGraph}
            geometry={geometry}
            geoLoading={geoLoading}
            use3dSight={use3dSight}
            onUse3dSightChange={setUse3dSight}
          />

          {demo && (
            <DemoSection
              demo={demo}
              mapId={mapId}
              showDemo={showDemo}
              onShowDemoChange={setShowDemo}
              onRemove={() => setDemo(null)}
            />
          )}

          <TacticSection name={projectName} meta={meta} onChange={setMeta} dirty={dirty} />

          <PlayersSection
            players={players}
            simPlayers={simPlayers}
            unitsPerPixel={map.unitsPerPixel}
            selectedId={selectedId}
            mode={mode}
            inFire={inFire}
            deaths={sim.deaths}
            finalHp={sim.finalHp}
            onAdd={team => setMode({ kind: 'addPlayer', team })}
            onSelect={selectPlayer}
            onRemove={removePlayer}
          />

          <AnnotationsSection
            annotations={annotations}
            selectedId={selectedAnnId}
            mode={mode}
            color={annColor}
            time={time}
            onModeChange={setMode}
            onColorChange={setAnnColor}
            onSelect={id => {
              setSelectedAnnId(id);
              setSelectedId(null);
            }}
            onUpdate={updateAnnotation}
            onRemove={removeAnnotation}
          />

          {selected && routeEdits && (
            <RoutePanel
              player={selected}
              players={players}
              routeSeconds={routeEndTime(simSelected ?? selected, map.unitsPerPixel)}
              death={(() => {
                const d = sim.deathInfo.get(selected.id);
                return d && { at: d.at, cause: describeBlow(d.blow) };
              })()}
              damage={sim.damageFor(selected.id)}
              mode={mode}
              onModeChange={setMode}
              throwMethod={throwMethod}
              onThrowMethodChange={setThrowMethod}
              bounceMode={bounceMode}
              onBounceModeChange={setBounceMode}
              bouncePower={bouncePower}
              onBouncePowerChange={setBouncePower}
              canAutoRoute={!!navGrid}
              activeWpIndex={effectiveWpIndex}
              onSelectWp={setSelectedWpIndex}
              triggerStatus={i => sim.plan.triggers.get(triggerKey(selected.id, i))}
              time={time}
              utilities={sim.utilities}
              fires={sim.fires.filter(f => f.playerId === selected.id)}
              edits={routeEdits}
            />
          )}

          {sim.flashGroups.length > 0 && <FlashList groups={sim.flashGroups} onJump={jumpTo} />}

          {sim.odds && <RoundOddsSection odds={sim.odds} players={simPlayers} />}

          {showVision && sim.contactIvs.length > 0 && (
            <ContactList intervals={sim.contactIvs} duelByContact={sim.duelByContact} onJump={jumpTo} />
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
              utilities={sim.utilities}
              blinded={sim.blinded}
              contacts={sim.contacts}
              cameraMode={cameraMode}
              navGraph={navGraph}
              triangles={geometry?.tris ?? null}
              shots={sim.shotLines}
              killed={sim.killed}
              hp={sim.hp}
            />
          </Suspense>
        ) : (
          <MapCanvas
            map={map}
            players={simPlayers}
            utilities={sim.utilities}
            blinded={sim.blinded}
            shots={sim.shotLines}
            killed={sim.killed}
            hp={sim.hp}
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
            contacts={sim.contacts}
            fovCones={sim.fovCones}
            demoPlayers={demoPlayers}
            onMapClick={handleMapClick}
            onMapRightClick={undoWaypoint}
            onWaypointMove={(id, idx, x, y) => setPlayers(ps => edit.moveWaypoint(ps, id, idx, x, y))}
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
        contacts={sim.contactIvs}
        kills={sim.kills}
        onTimeChange={setTime}
        onPlayToggle={() => setPlaying(p => !p)}
        onReset={() => jumpTo(0)}
        onRateChange={setRate}
      />

      {playbookOpen && (
        <Playbook
          tactics={tactics}
          currentName={loadName}
          currentMapId={mapId}
          onOpen={name => {
            if (openStored(name)) setPlaybookOpen(false);
          }}
          onShare={t => void handleShare(t)}
          onDuplicate={name => {
            const copy = duplicateProject(name);
            refreshStore();
            if (copy) showToast(`Monistettu: ${copy}`);
          }}
          onDelete={name => {
            deleteProject(name);
            refreshStore();
            if (name === loadName) setLoadName('');
          }}
          onExport={() => showToast(`Pelikirja viety (${exportPlaybook()} taktiikkaa).`)}
          onImport={f => void handleImportPlaybook(f)}
          onClose={() => setPlaybookOpen(false)}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
