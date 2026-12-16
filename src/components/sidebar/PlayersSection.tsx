import { modeHint } from '../../format';
import { routeEndTime } from '../../sim';
import { Mode, Player, Team } from '../../types';

interface Props {
  players: Player[];
  /** Simuloidut pelaajat (liipaisimet ratkaistu): reitin kesto lasketaan näistä. */
  simPlayers: Player[];
  unitsPerPixel: number;
  selectedId: string | null;
  mode: Mode;
  /** Pelaajat, joiden reitti kulkee palavan molotovin läpi. */
  inFire: Set<string>;
  /** Kaatumishetket. */
  deaths: Map<string, number>;
  /** HP kierroksen lopussa. */
  finalHp: Map<string, number>;
  onAdd: (team: Team) => void;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
}

/** Pelaajien lisäys ja lista. */
export function PlayersSection(p: Props) {
  const adding = (team: Team) => p.mode.kind === 'addPlayer' && p.mode.team === team;
  return (
    <section>
      <h2>Pelaajat</h2>
      <div className="btn-row">
        <button className={`btn btn-add-ct ${adding('CT') ? 'active' : ''}`} onClick={() => p.onAdd('CT')}>
          + CT
        </button>
        <button className={`btn btn-add-t ${adding('T') ? 'active' : ''}`} onClick={() => p.onAdd('T')}>
          + T
        </button>
      </div>
      <p className="hint">{modeHint(p.mode)}</p>
      <ul className="player-list">
        {p.players.map(pl => (
          <li key={pl.id} className={pl.id === p.selectedId ? 'selected' : ''} onClick={() => p.onSelect(pl.id)}>
            <span className={`dot ${pl.team}`} />
            <span className="player-name">{pl.name}</span>
            <span className="meta">
              {pl.waypoints.length - 1} pistettä ·{' '}
              {routeEndTime(p.simPlayers.find(q => q.id === pl.id) ?? pl, p.unitsPerPixel).toFixed(0)} s
              {p.deaths.has(pl.id) ? (
                <span className="dead-inline" title="Kaatuu arviolta tällä hetkellä">
                  {' '}· ✝ {p.deaths.get(pl.id)!.toFixed(1)} s
                </span>
              ) : (
                (p.finalHp.get(pl.id) ?? 100) < 100 && (
                  <span className="hurt-inline" title="HP kierroksen lopussa">
                    {' '}· {Math.ceil(p.finalHp.get(pl.id)!)} HP
                  </span>
                )
              )}
              {p.inFire.has(pl.id) && (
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
                p.onRemove(pl.id);
              }}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      {p.players.length === 0 && <p className="hint">Ei pelaajia. Lisää pelaaja yllä olevista napeista.</p>}
    </section>
  );
}
