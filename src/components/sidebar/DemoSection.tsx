import { DemoRound } from '../../demo';

interface Props {
  demo: DemoRound;
  mapId: string;
  showDemo: boolean;
  onShowDemoChange: (on: boolean) => void;
  onRemove: () => void;
}

/** Tuodun demon tiedot ja näkyvyys. */
export function DemoSection({ demo, mapId, showDemo, onShowDemoChange, onRemove }: Props) {
  return (
    <section>
      <h2>Demo</h2>
      <p className="hint">
        {demo.mapName} · {demo.tracks.length} pelaajaa · {demo.duration.toFixed(0)} s
        {demo.mapId !== mapId && ' (eri kartta valittuna)'}
      </p>
      <label className="toggle-row">
        <input type="checkbox" checked={showDemo} onChange={e => onShowDemoChange(e.target.checked)} />
        Näytä demopelaajat
      </label>
      <button className="btn" onClick={onRemove}>
        Poista demo
      </button>
    </section>
  );
}
