import { useEffect, useMemo, useRef, useState } from 'react';
import { MAPS } from '../maps';
import { PlaybookFilter, allTags, filterTactics, tacticStats } from '../playbook';
import { Project, UtilityType } from '../types';
import { OddsBar } from './sidebar/RoundOddsSection';

interface Props {
  tactics: Project[];
  /** Avoinna olevan taktiikan nimi (korostetaan). */
  currentName: string;
  currentMapId: string;
  onOpen: (name: string) => void;
  onShare: (p: Project) => void;
  onDuplicate: (name: string) => void;
  onDelete: (name: string) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onClose: () => void;
}

const UTIL_NAMES: Record<UtilityType, string> = { smoke: 'savu', flash: 'flash', he: 'HE', molotov: 'molotov' };

const mapName = (id: string) => MAPS.find(m => m.id === id)?.name ?? id;

const dateFmt = new Intl.DateTimeFormat('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric' });

/** Pelikirja: tallennetut taktiikat suodattimin, avaus, jako, kopiointi ja poisto. */
export function Playbook(p: Props) {
  const [filter, setFilter] = useState<PlaybookFilter>(() => ({
    // aloitetaan nykyisestä kartasta, jos sille on taktiikoita
    mapId: p.tactics.some(t => t.mapId === p.currentMapId) ? p.currentMapId : 'all',
    side: 'all',
    tag: null,
    query: '',
  }));
  const importRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') p.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p.onClose]);

  const shown = useMemo(() => filterTactics(p.tactics, filter), [p.tactics, filter]);
  const tags = useMemo(() => allTags(p.tactics), [p.tactics]);
  const mapsInUse = useMemo(() => MAPS.filter(m => p.tactics.some(t => t.mapId === m.id)), [p.tactics]);

  return (
    <div className="modal-backdrop" onMouseDown={p.onClose}>
      <div className="modal playbook" role="dialog" aria-modal="true" aria-label="Pelikirja" onMouseDown={e => e.stopPropagation()}>
        <header className="modal-header">
          <h2>Pelikirja</h2>
          <span className="meta">
            {shown.length === p.tactics.length ? `${p.tactics.length} taktiikkaa` : `${shown.length} / ${p.tactics.length} taktiikkaa`}
          </span>
          <button className="btn-del modal-close" title="Sulje (Esc)" aria-label="Sulje" onClick={p.onClose}>
            ✕
          </button>
        </header>

        <div className="pb-filters">
          <select value={filter.mapId} onChange={e => setFilter({ ...filter, mapId: e.target.value })} aria-label="Kartta">
            <option value="all">Kaikki kartat</option>
            {mapsInUse.map(m => (
              <option key={m.id} value={m.id}>
                {m.name} ({p.tactics.filter(t => t.mapId === m.id).length})
              </option>
            ))}
          </select>
          <select
            value={filter.side}
            onChange={e => setFilter({ ...filter, side: e.target.value as PlaybookFilter['side'] })}
            aria-label="Puoli"
          >
            <option value="all">Molemmat puolet</option>
            <option value="T">T</option>
            <option value="CT">CT</option>
          </select>
          <input
            ref={searchRef}
            className="pb-search"
            type="search"
            placeholder="Hae nimestä, muistiinpanoista, tageista…"
            value={filter.query}
            onChange={e => setFilter({ ...filter, query: e.target.value })}
          />
        </div>
        {tags.length > 0 && (
          <div className="pb-tags" role="group" aria-label="Tagit">
            {tags.map(({ tag, count }) => (
              <button
                key={tag}
                className={`tag-chip${filter.tag === tag ? ' active' : ''}`}
                onClick={() => setFilter({ ...filter, tag: filter.tag === tag ? null : tag })}
              >
                #{tag} <span className="meta">{count}</span>
              </button>
            ))}
          </div>
        )}

        <ul className="pb-list">
          {shown.map(t => {
            const st = tacticStats(t);
            const util = (Object.keys(st.utility) as UtilityType[])
              .map(u => `${st.utility[u]} ${UTIL_NAMES[u]}`)
              .join(', ');
            return (
              <li key={t.name} className={t.name === p.currentName ? 'current' : ''}>
                <div className="pb-card-main">
                  <div className="pb-title">
                    {t.meta?.side && <span className={`side-badge ${t.meta.side}`}>{t.meta.side}</span>}
                    <strong>{t.name}</strong>
                    {t.name === p.currentName && <span className="meta">avoinna</span>}
                  </div>
                  <div className="meta">
                    {mapName(t.mapId)} · {st.t} T · {st.ct} CT{util && ` · ${util}`}
                    {t.meta?.updatedAt ? ` · muokattu ${dateFmt.format(t.meta.updatedAt)}` : ''}
                  </div>
                  {t.meta?.odds && (
                    <div className="pb-odds" title="Voittotodennäköisyys tallennushetkellä (taistelut, ei pommia)">
                      <OddsBar pT={t.meta.odds.pT} pCt={t.meta.odds.pCt} />
                    </div>
                  )}
                  {t.meta?.notes && <p className="pb-notes">{t.meta.notes}</p>}
                  {!!t.meta?.tags?.length && (
                    <div className="pb-card-tags">
                      {t.meta.tags.map(tag => (
                        <span key={tag} className="tag-chip small">#{tag}</span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="pb-actions">
                  <button className="btn" onClick={() => p.onOpen(t.name)}>Avaa</button>
                  <button className="btn" title="Kopioi jakolinkki leikepöydälle" onClick={() => p.onShare(t)}>
                    Jaa linkki
                  </button>
                  <button className="btn" onClick={() => p.onDuplicate(t.name)}>Monista</button>
                  <button
                    className="btn btn-danger"
                    onClick={() => {
                      if (window.confirm(`Poistetaanko taktiikka "${t.name}" pelikirjasta? Poistoa ei voi perua.`)) {
                        p.onDelete(t.name);
                      }
                    }}
                  >
                    Poista
                  </button>
                </div>
              </li>
            );
          })}
          {shown.length === 0 && (
            <li className="hint pb-empty">
              {p.tactics.length === 0
                ? 'Pelikirja on tyhjä. Tallenna taktiikka yläpalkin Tallenna-napista, niin se tulee tänne.'
                : 'Ei hakua vastaavia taktiikoita.'}
            </li>
          )}
        </ul>

        <footer className="modal-footer">
          <button className="btn" onClick={p.onExport} disabled={p.tactics.length === 0}>
            Vie pelikirja
          </button>
          <button className="btn" onClick={() => importRef.current?.click()}>
            Tuo pelikirja
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={e => {
              const f = e.target.files?.[0];
              if (f) p.onImport(f);
              e.target.value = '';
            }}
          />
          <span className="hint">
            Pelikirja tallentuu tähän selaimeen. Vie se tiedostoksi varmuuskopioksi tai toiselle koneelle.
          </span>
        </footer>
      </div>
    </div>
  );
}
