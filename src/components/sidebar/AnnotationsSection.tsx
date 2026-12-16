import { ANNOTATION_COLORS, ANNOTATION_TOOLS } from '../../annotations';
import { parseOptional } from '../../format';
import { Annotation, AnnotationKind, Mode } from '../../types';

interface Props {
  annotations: Annotation[];
  selectedId: string | null;
  mode: Mode;
  color: string;
  time: number;
  onModeChange: (mode: Mode) => void;
  onColorChange: (color: string) => void;
  onSelect: (id: string) => void;
  /** `mergeKey`: peräkkäiset saman kentän muutokset yhdeksi kumoamisaskeleeksi. */
  onUpdate: (id: string, patch: Partial<Annotation>, mergeKey?: string) => void;
  onRemove: (id: string) => void;
}

/** Kartta-annotaatioiden työkalut, väri ja lista aikaväleineen. */
export function AnnotationsSection(p: Props) {
  const { mode } = p;
  return (
    <section>
      <h2>Merkinnät</h2>
      <div className="btn-row">
        {(Object.keys(ANNOTATION_TOOLS) as AnnotationKind[]).map(tool => {
          const active = mode.kind === 'annotate' && mode.tool === tool;
          return (
            <button
              key={tool}
              className={`btn${active ? ' active' : ''}`}
              title={ANNOTATION_TOOLS[tool].hint}
              onClick={() => p.onModeChange(active ? { kind: 'select' } : { kind: 'annotate', tool })}
            >
              {ANNOTATION_TOOLS[tool].label}
            </button>
          );
        })}
      </div>
      <div className="color-row" role="radiogroup" aria-label="Merkinnän väri">
        {ANNOTATION_COLORS.map(c => (
          <button
            key={c}
            role="radio"
            aria-checked={p.color === c}
            aria-label={`Väri ${c}`}
            className={`color-swatch${p.color === c ? ' selected' : ''}`}
            style={{ background: c }}
            onClick={() => {
              p.onColorChange(c);
              // piirtotilassa väri koskee seuraavaa merkintää; valintatilassa
              // se vaihtaa myös valitun merkinnän värin
              if (p.selectedId && mode.kind !== 'annotate') p.onUpdate(p.selectedId, { color: c });
            }}
          />
        ))}
      </div>
      {p.annotations.length > 0 && (
        <ul className="ann-list">
          {p.annotations.map(a => (
            <li key={a.id} className={a.id === p.selectedId ? 'selected' : ''} onClick={() => p.onSelect(a.id)}>
              <div className="ann-main">
                <span className="util-dot" style={{ background: a.color }} />
                {a.kind === 'text' ? (
                  <input
                    className="ann-text"
                    value={a.text ?? ''}
                    autoFocus={a.id === p.selectedId && a.text === 'Teksti'}
                    onFocus={e => e.target.select()}
                    onChange={e => p.onUpdate(a.id, { text: e.target.value }, 'text')}
                  />
                ) : (
                  <span className="ann-kind">{ANNOTATION_TOOLS[a.kind].label}</span>
                )}
                <button
                  className="btn-del"
                  title="Poista merkintä (Delete)"
                  onClick={e => {
                    e.stopPropagation();
                    p.onRemove(a.id);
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
                  onChange={e => p.onUpdate(a.id, { from: parseOptional(e.target.value) }, 'from')}
                />
                –
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  placeholder="loppu"
                  value={a.to ?? ''}
                  onChange={e => p.onUpdate(a.id, { to: parseOptional(e.target.value) }, 'to')}
                />{' '}
                s
                <button
                  className="btn-link"
                  title="Näytä vain nykyhetkestä eteenpäin"
                  onClick={e => {
                    e.stopPropagation();
                    p.onUpdate(a.id, { from: Math.round(p.time * 10) / 10 });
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
        Valitse työkalu ja piirrä kartalle. Valintatilassa merkintää voi siirtää raahaamalla; Delete poistaa valitun.
        Aikavälin ulkopuolella merkintä on piilossa.
      </p>
    </section>
  );
}
