import { useRef } from 'react';

interface Props {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  projectName: string;
  onProjectNameChange: (name: string) => void;
  savedNames: string[];
  loadName: string;
  onLoadNameChange: (name: string) => void;
  onSave: () => void;
  onLoad: () => void;
  onDelete: () => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onImportDemo: (file: File) => void;
  onShare: () => void;
  onOpenPlaybook: () => void;
  tacticCount: number;
}

/** Yläpalkki: kumoa/tee uudelleen, projektin tallennus, avaus, vienti ja tuonti. */
export function TopBar(props: Props) {
  const importRef = useRef<HTMLInputElement>(null);
  const demoRef = useRef<HTMLInputElement>(null);
  const { loadName } = props;

  /** Piilotettu tiedostokenttä; arvo tyhjennetään, jotta saman tiedoston voi tuoda uudelleen. */
  const fileInput = (ref: React.RefObject<HTMLInputElement>, onFile: (f: File) => void) => (
    <input
      ref={ref}
      type="file"
      accept="application/json,.json"
      style={{ display: 'none' }}
      onChange={e => {
        const f = e.target.files?.[0];
        if (f) onFile(f);
        e.target.value = '';
      }}
    />
  );

  return (
    <header className="topbar">
      <h1>CS2 Tactical Planner</h1>
      <div className="project-controls">
        <button className="btn btn-icon" onClick={props.onUndo} disabled={!props.canUndo} title="Kumoa (Ctrl+Z)" aria-label="Kumoa">
          ↶
        </button>
        <button
          className="btn btn-icon"
          onClick={props.onRedo}
          disabled={!props.canRedo}
          title="Tee uudelleen (Ctrl+Y)"
          aria-label="Tee uudelleen"
        >
          ↷
        </button>
        <input
          className="name-input"
          value={props.projectName}
          onChange={e => props.onProjectNameChange(e.target.value)}
          placeholder="Projektin nimi"
        />
        <button className="btn" onClick={props.onSave} title="Tallenna pelikirjaan">Tallenna</button>
        <button className="btn btn-primary" onClick={props.onOpenPlaybook} title="Selaa, suodata, jaa ja hallitse taktiikoita">
          Pelikirja ({props.tacticCount})
        </button>
        <button className="btn" onClick={props.onShare} title="Kopioi tämän taktiikan jakolinkki leikepöydälle">
          Jaa linkki
        </button>
        <select className="saved-select" value={loadName} onChange={e => props.onLoadNameChange(e.target.value)}>
          <option value="">– tallennetut –</option>
          {props.savedNames.map(n => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
        <button className="btn" onClick={props.onLoad} disabled={!loadName}>Avaa</button>
        <button className="btn" onClick={props.onDelete} disabled={!loadName}>Poista</button>
        <button className="btn" onClick={props.onExport}>Vie JSON</button>
        <button className="btn" onClick={() => importRef.current?.click()}>Tuo JSON</button>
        {fileInput(importRef, props.onImport)}
        <button className="btn" onClick={() => demoRef.current?.click()}>Tuo demo</button>
        {fileInput(demoRef, props.onImportDemo)}
      </div>
    </header>
  );
}
