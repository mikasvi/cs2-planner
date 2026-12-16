import { DuelResult, describeDuel, duelKey } from '../../duel';
import { ContactInterval, describeContact } from '../../vision';
import { contactColor } from '../Timeline';

/** Listassa näytettävien kohtaamisten enimmäismäärä. */
const MAX_SHOWN = 15;

interface Props {
  intervals: ContactInterval[];
  duelByContact: Map<string, DuelResult>;
  onJump: (time: number) => void;
}

/** Kohtaamiset: kuka näki ensin ja kaksintaistelun arvioitu tulos. */
export function ContactList({ intervals, duelByContact, onJump }: Props) {
  return (
    <section>
      <h2>Kohtaamiset</h2>
      <ul className="contact-list">
        {intervals.slice(0, MAX_SHOWN).map((iv, i) => {
          const d = duelByContact.get(duelKey(iv));
          return (
            <li key={i} title="Siirry kohtaamisen alkuun" onClick={() => onJump(iv.start)}>
              <div className="contact-row">
                <span className="contact-time">{iv.start.toFixed(1)} s</span>
                <span>
                  {iv.tName} ↔ {iv.ctName}
                </span>
                <span className="meta">{(iv.end - iv.start).toFixed(1)} s</span>
              </div>
              <div className="contact-outcome" style={{ color: contactColor(iv) }}>
                {describeContact(iv)}
              </div>
              {d && (
                <div
                  className="duel-outcome"
                  title={`Arvio ${Math.round(d.pCt * 100)} % CT · ${Math.round(d.pT * 100)} % T · ${Math.round(d.pNone * 100)} % ei tappoa`}
                >
                  <span className="duel-bar">
                    <span style={{ width: `${d.pCt * 100}%`, background: '#5aa2e8' }} />
                    <span style={{ width: `${d.pNone * 100}%`, background: '#3a4150' }} />
                    <span style={{ width: `${d.pT * 100}%`, background: '#e8b34b' }} />
                  </span>
                  {describeDuel(d)}
                </div>
              )}
              {d && (d.startHp.ct < 100 || d.startHp.t < 100) && (
                <div className="meta" title="HP kohtaamisen alussa (aiemmat osumat, HE ja tuli)">
                  HP alussa: {iv.ctName} {Math.ceil(d.startHp.ct)} · {iv.tName} {Math.ceil(d.startHp.t)}
                </div>
              )}
            </li>
          );
        })}
        {intervals.length > MAX_SHOWN && <li className="hint">… ja {intervals.length - MAX_SHOWN} muuta</li>}
      </ul>
    </section>
  );
}
