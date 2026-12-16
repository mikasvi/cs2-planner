import { RoundSimulation } from '../../hooks/useRoundSimulation';

interface Props {
  groups: RoundSimulation['flashGroups'];
  onJump: (time: number) => void;
}

/** Flashit räjähdyksittäin: ketkä kukin sokaisi (myös omat). */
export function FlashList({ groups, onJump }: Props) {
  return (
    <section>
      <h2>Flashit</h2>
      <ul className="contact-list">
        {groups.map(g => (
          <li key={g.key} title="Siirry flashin räjähdykseen" onClick={() => onJump(g.popTime)}>
            <div className="contact-row">
              <span className="contact-time">{g.popTime.toFixed(1)} s</span>
              <span>{g.flasherName}:n flash</span>
            </div>
            <div className="flash-victims">
              {g.victims.length === 0 ? (
                <span className="meta">ei sokaissut ketään</span>
              ) : (
                g.victims.map(v => (
                  <span
                    key={v.playerId}
                    className={`flash-victim ${v.team}${v.teamFlash ? ' own' : ''}`}
                    title={v.teamFlash ? 'Oman joukkueen pelaaja' : 'Vastustaja'}
                  >
                    {v.playerName} {v.duration.toFixed(1)} s{v.teamFlash ? ' (oma)' : ''}
                  </span>
                ))
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
