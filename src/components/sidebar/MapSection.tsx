import type { CameraMode } from '../Map3D';
import { MapGeometry } from '../../hooks/useMapData';
import { MAPS } from '../../maps';
import { NavGraph } from '../../nav';

interface Props {
  mapId: string;
  onMapChange: (id: string) => void;
  view3d: boolean;
  onView3dChange: (on: boolean) => void;
  cameraMode: CameraMode;
  onCameraModeChange: (mode: CameraMode) => void;
  hasSelection: boolean;
  showSoundRadius: boolean;
  onShowSoundRadiusChange: (on: boolean) => void;
  showVision: boolean;
  onShowVisionChange: (on: boolean) => void;
  showFov: boolean;
  onShowFovChange: (on: boolean) => void;
  navGraph: NavGraph | null;
  geometry: MapGeometry | null;
  geoLoading: boolean;
  use3dSight: boolean;
  onUse3dSightChange: (on: boolean) => void;
}

/** Kartan valinta, 2D/3D-näkymä ja näkyvyysasetukset. */
export function MapSection(p: Props) {
  const toggle = (checked: boolean, onChange: (on: boolean) => void, label: string) => (
    <label className="toggle-row">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <section>
      <h2>Kartta</h2>
      <select className="map-select" value={p.mapId} onChange={e => p.onMapChange(e.target.value)}>
        {MAPS.map(m => (
          <option key={m.id} value={m.id}>{m.name}</option>
        ))}
      </select>
      <div className="btn-row view-row" role="group" aria-label="Näkymä">
        <button className={`btn${p.view3d ? '' : ' active'}`} onClick={() => p.onView3dChange(false)}>
          2D
        </button>
        <button className={`btn${p.view3d ? ' active' : ''}`} onClick={() => p.onView3dChange(true)}>
          3D
        </button>
        {p.view3d && (
          <select
            className="camera-select"
            value={p.cameraMode}
            onChange={e => p.onCameraModeChange(e.target.value as CameraMode)}
            title="Kameran tila 3D-näkymässä"
          >
            <option value="orbit">Vapaa kamera</option>
            <option value="follow">Seuraa valittua</option>
            <option value="eyes">Valitun silmin</option>
          </select>
        )}
      </div>
      {p.view3d && (
        <p className="hint">
          3D-näkymä näyttää saman simulaation: vasen hiiri kääntää, oikea siirtää, rulla zoomaa. Muokkaus tehdään
          2D-näkymässä.
          {p.cameraMode !== 'orbit' && !p.hasSelection && ' Valitse pelaaja listasta kameraa varten.'}
        </p>
      )}
      {toggle(p.showSoundRadius, p.onShowSoundRadiusChange, 'Juoksuäänen kuuluvuus (~1100 u)')}
      {toggle(p.showVision, p.onShowVisionChange, 'Näkölinjat ja kohtaamiset')}
      {toggle(p.showFov, p.onShowFovChange, 'Näkökentät (FOV ~106°)')}
      <p className="hint">
        {p.navGraph
          ? `Nav-verkko käytössä (${p.navGraph.n} aluetta): reitit huomioivat laatikot, portaat ja hypyt.`
          : 'Ei nav-verkkoa tälle kartalle – reititys pikselimaskilla (ks. README: nav2json).'}
      </p>
      {p.geometry && p.navGraph ? (
        <>
          {toggle(
            p.use3dSight,
            p.onUse3dSightChange,
            `3D-näkölinjat (${p.geometry.source === 'map' ? 'karttageometria' : 'arvio nav-verkosta'})`,
          )}
          <p className="hint">
            {p.geometry.source === 'map'
              ? `Oikea törmäysgeometria (${Math.round(p.geometry.tris.length / 9 / 1000)} k kolmiota): korkeudet, laatikot ja ikkunat huomioidaan.`
              : 'Esteet päätelty nav-verkosta: korkeuserot, laatikot ja reunukset huomioidaan, ikkunat ja matalat seinät tulkitaan seiniksi. Oikea geometria: ks. README.'}
          </p>
        </>
      ) : (
        <p className="hint">
          {p.geoLoading ? 'Ladataan karttageometriaa…' : 'Ei nav-verkkoa – näkölinjat tutkakuvan seinistä.'}
        </p>
      )}
    </section>
  );
}
