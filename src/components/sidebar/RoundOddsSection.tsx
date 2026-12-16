import { RoundOdds } from '../../roundOdds';
import { Player } from '../../types';

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** Vaakapalkki: T voittaa | ratkaisematta | CT voittaa. */
export function OddsBar({ pT, pCt }: { pT: number; pCt: number }) {
  const open = Math.max(0, 1 - pT - pCt);
  return (
    <div className="odds">
      <div className="odds-bar" aria-hidden="true">
        <span className="odds-t" style={{ width: `${pT * 100}%` }} />
        <span className="odds-open" style={{ width: `${open * 100}%` }} />
        <span className="odds-ct" style={{ width: `${pCt * 100}%` }} />
      </div>
      <div className="odds-labels">
        <span className="t-text">T {pct(pT)}</span>
        {open >= 0.005 && <span className="meta">ratkaisematta {pct(open)}</span>}
        <span className="ct-text">CT {pct(pCt)}</span>
      </div>
    </div>
  );
}

interface Props {
  odds: RoundOdds;
  players: Player[];
}

/** Kierroksen ennuste: voittotodennäköisyys, selviytyjät ja pelaajakohtaiset luvut. */
export function RoundOddsSection({ odds, players }: Props) {
  const rows = [...players].sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name, 'fi'));
  return (
    <section>
      <h2>Kierroksen ennuste</h2>
      <OddsBar pT={odds.pT} pCt={odds.pCt} />
      <p className="hint">
        {odds.samples} arvottua kierrosta. Voittaja on joukkue, joka kaataa kaikki vastustajat; "ratkaisematta"
        jättää molempiin selviytyjiä (pommi ja aika eivät ole mallissa). Selviytyjiä keskimäärin: T{' '}
        {odds.survivors.T.toFixed(1)} · CT {odds.survivors.CT.toFixed(1)}.
      </p>
      <table className="odds-table">
        <thead>
          <tr>
            <th>Pelaaja</th>
            <th title="Todennäköisyys selvitä kierroksen loppuun">Selviää</th>
            <th title="Tappoja keskimäärin">Tapot</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(p => (
            <tr key={p.id}>
              <td className={p.team === 'T' ? 't-text' : 'ct-text'}>{p.name}</td>
              <td>{pct(odds.survival.get(p.id) ?? 0)}</td>
              <td>{(odds.kills.get(p.id) ?? 0).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
