import { THROW_POWERS, ThrowPower } from '../../bounce';
import { ARMORS, SKILLS } from '../../duel';
import { aimDegrees, utilityNote } from '../../format';
import { MOVE_MODES, UTILITIES, WEAPONS } from '../../sim';
import { TriggerStatus } from '../../sync';
import { ArmorLevel, Mode, MoveModeId, Player, SkillLevel, SyncTrigger, UtilityType, WeaponId } from '../../types';
import { FireExposure, ResolvedUtility } from '../../utility';
import { TriggerEditor } from '../TriggerEditor';

export type ThrowMethod = 'autoRunThrow' | 'manual';

/** Valitun pelaajan muokkaukset (App sitoo ne valittuun pelaajaan). */
export interface RouteEdits {
  setWeapon: (weapon: WeaponId) => void;
  setDuelSetting: (patch: { skill?: SkillLevel; armor?: ArmorLevel }) => void;
  undoWaypoint: () => void;
  clearRoute: () => void;
  setMove: (wpIndex: number, move: MoveModeId) => void;
  setWait: (wpIndex: number, wait: number) => void;
  setTrigger: (wpIndex: number, trigger: SyncTrigger | undefined) => void;
  resetAim: (wpIndex: number) => void;
  removeUtility: (wpIndex: number) => void;
}

interface Props {
  player: Player;
  /** Kaikki pelaajat (liipaisimen kohteiksi). */
  players: Player[];
  /** Reitin kesto liipaisimet huomioiden. */
  routeSeconds: number;
  /** Arvioitu kaatuminen ja sen syy, jos pelaaja kaatuu. */
  death: { at: number; cause: string } | undefined;
  /** Pelaajan ottamat vahingot (tulen tikit yhdistetty). */
  damage: { time: number; amount: number; label: string }[];
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  throwMethod: ThrowMethod;
  onThrowMethodChange: (m: ThrowMethod) => void;
  bounceMode: boolean;
  onBounceModeChange: (on: boolean) => void;
  bouncePower: ThrowPower;
  onBouncePowerChange: (p: ThrowPower) => void;
  /** Reitinhaku käytettävissä (kartan maski ladattu). */
  canAutoRoute: boolean;
  /** Heiton lähtöpiste listassa. */
  activeWpIndex: number | null;
  onSelectWp: (wpIndex: number) => void;
  triggerStatus: (wpIndex: number) => TriggerStatus | undefined;
  time: number;
  /** Ratkaistut heitot (realismihuomautuksiin). */
  utilities: ResolvedUtility[];
  /** Tämän pelaajan altistumiset palavalle molotoville. */
  fires: FireExposure[];
  edits: RouteEdits;
}

/** Valitun pelaajan asetukset, heitot ja reittipisteet. */
export function RoutePanel(p: Props) {
  const { player, mode, edits } = p;
  const throwing = mode.kind === 'throwTarget' || mode.kind === 'autoRunThrow';

  return (
    <section>
      <h2>{player.name} – reitti</h2>
      <label className="weapon-row">
        Ase{' '}
        <select value={player.weapon} onChange={e => edits.setWeapon(e.target.value as WeaponId)}>
          {(Object.keys(WEAPONS) as WeaponId[]).map(w => (
            <option key={w} value={w}>
              {WEAPONS[w].label} ({WEAPONS[w].speed} u/s)
            </option>
          ))}
        </select>
      </label>
      <div className="duel-settings">
        <label className="weapon-row" title="Tarkkuus ja reaktioaika kaksintaisteluissa">
          Taito{' '}
          <select
            value={player.skill ?? 'avg'}
            onChange={e => edits.setDuelSetting({ skill: e.target.value as SkillLevel })}
          >
            {(Object.keys(SKILLS) as SkillLevel[]).map(k => (
              <option key={k} value={k}>
                {SKILLS[k].label} ({Math.round(SKILLS[k].reactionSec * 1000)} ms)
              </option>
            ))}
          </select>
        </label>
        <label className="weapon-row" title="Kypärä suojaa päätä, liivi vartaloa">
          Panssari{' '}
          <select
            value={player.armor ?? 'full'}
            onChange={e => edits.setDuelSetting({ armor: e.target.value as ArmorLevel })}
          >
            {(Object.keys(ARMORS) as ArmorLevel[]).map(k => (
              <option key={k} value={k}>
                {ARMORS[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {p.death && (
        <p className="hint death-note">
          Kaatuu arviolta {p.death.at.toFixed(2)} s kohdalla ({p.death.cause}): pysähtyy, ei enää näe eikä näy, eikä
          heitä myöhempiä heittoja.
        </p>
      )}
      {p.damage.length > 0 && (
        <ul className="damage-list" title="Vahinko kierroksen aikana (HP kulkee kohtaamisesta toiseen)">
          {p.damage.map((d, k) => (
            <li key={k}>
              <span className="contact-time">{d.time.toFixed(1)} s</span>
              <span>{d.label}</span>
              <span className="damage-amount">−{Math.round(d.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="btn-row">
        <button className={`btn ${mode.kind === 'route' ? 'active' : ''}`} onClick={() => p.onModeChange({ kind: 'route' })}>
          Piirrä reittiä
        </button>
        <button
          className={`btn ${mode.kind === 'autoRoute' ? 'active' : ''}`}
          onClick={() => p.onModeChange({ kind: 'autoRoute' })}
          disabled={!p.canAutoRoute}
          title="Laske reitti automaattisesti klikattuun kohtaan"
        >
          Laske reitti
        </button>
        <button className="btn" onClick={edits.undoWaypoint} disabled={player.waypoints.length <= 1}>
          Kumoa piste
        </button>
        <button className="btn" onClick={edits.clearRoute} disabled={player.waypoints.length <= 1}>
          Tyhjennä
        </button>
      </div>

      <h3 className="subheading">Utility</h3>
      <div className="btn-row">
        {(Object.keys(UTILITIES) as UtilityType[]).map(u => (
          <button
            key={u}
            className={`btn btn-util ${throwing && mode.utility === u ? 'active' : ''}`}
            onClick={() =>
              p.onModeChange(
                p.throwMethod === 'autoRunThrow'
                  ? { kind: 'autoRunThrow', utility: u }
                  : { kind: 'throwTarget', utility: u, bounce: p.bounceMode },
              )
            }
          >
            {UTILITIES[u].label}
          </button>
        ))}
      </div>
      <div className="throw-opts">
        <label className="power-row">
          Heittotapa{' '}
          <select
            className="move-select"
            value={p.throwMethod}
            onChange={e => {
              p.onThrowMethodChange(e.target.value as ThrowMethod);
              if (throwing) p.onModeChange({ kind: 'route' });
            }}
          >
            <option value="autoRunThrow" disabled={!p.canAutoRoute}>
              Nopein reitti + heitto (klikkaa kohde)
            </option>
            <option value="manual">Manuaali (klikkaa kohde)</option>
          </select>
        </label>
        {p.throwMethod === 'manual' && (
          <>
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={p.bounceMode}
                onChange={e => {
                  p.onBounceModeChange(e.target.checked);
                  if (mode.kind === 'throwTarget') p.onModeChange({ ...mode, bounce: e.target.checked });
                }}
              />
              Kimmoheitto (kimpoaa seinistä)
            </label>
            {p.bounceMode && (
              <label className="power-row">
                Voima{' '}
                <select
                  className="move-select"
                  value={p.bouncePower}
                  onChange={e => p.onBouncePowerChange(e.target.value as ThrowPower)}
                >
                  {(Object.keys(THROW_POWERS) as ThrowPower[]).map(k => (
                    <option key={k} value={k}>
                      {THROW_POWERS[k].label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
      </div>
      <p className="hint">
        {p.throwMethod === 'autoRunThrow'
          ? 'Nopein reitti + heitto: valitse utility ja klikkaa kohde. Sovellus laskee nopeimman reitin ja heittopaikan, josta kranaatti päätyy perille – heittää nykypaikalta jos yltää, muuten juoksee juuri sen verran lähemmäs. Ajoitus näkyy aikajanalla.'
          : p.bounceMode
            ? 'Manuaali: heitto lähtee valitusta reittipisteestä. Klikkaus antaa heittosuunnan; rata kimpoaa seinistä.'
            : 'Manuaali: heitto lähtee valitusta reittipisteestä (oletuksena viimeisestä). Valitse tyyppi ja klikkaa kohde.'}
      </p>

      <ol className="wp-list">
        {player.waypoints.map((wp, i) => {
          const note = wp.utility
            ? utilityNote(p.utilities.find(u => u.playerId === player.id && u.wpIndex === i))
            : null;
          return (
            <li key={i} className={i === p.activeWpIndex ? 'wp-selected' : ''} onClick={() => p.onSelectWp(i)}>
              <div className="wp-main">
                <span>{i === 0 ? 'Lähtö' : `Piste ${i}`}</span>
                {i > 0 && (
                  <select
                    className="move-select"
                    value={wp.move}
                    onChange={e => edits.setMove(i, e.target.value as MoveModeId)}
                  >
                    {(Object.keys(MOVE_MODES) as MoveModeId[]).map(m => (
                      <option key={m} value={m}>
                        {MOVE_MODES[m].label}
                      </option>
                    ))}
                  </select>
                )}
                <label title={wp.trigger ? 'Viive liipaisusta lähtöön (reaktioaika)' : 'Odotusaika pisteessä'}>
                  {wp.trigger ? 'viive' : 'odotus'}{' '}
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={wp.wait}
                    onChange={e => edits.setWait(i, Number(e.target.value))}
                  />{' '}
                  s
                </label>
              </div>
              <TriggerEditor
                players={p.players}
                ownerId={player.id}
                wpIndex={i}
                trigger={wp.trigger}
                status={p.triggerStatus(i)}
                defaultTime={p.time}
                onChange={t => {
                  p.onSelectWp(i);
                  edits.setTrigger(i, t);
                }}
              />
              {wp.aim !== undefined && (
                <div className="wp-util" title="Katsomissuunta, kun pelaaja seisoo pisteessä">
                  Katse {aimDegrees(wp.aim)}°
                  <button
                    className="btn-del"
                    title="Palauta automaattinen katsomissuunta (tulosuunta)"
                    onClick={e => {
                      e.stopPropagation();
                      edits.resetAim(i);
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}
              {wp.utility && (
                <div className="wp-util">
                  <span className="util-dot" style={{ background: UTILITIES[wp.utility.type].color }} />
                  {UTILITIES[wp.utility.type].label}
                  {note && <span className="util-note">{note}</span>}
                  <button
                    className="btn-del"
                    title="Poista heitto"
                    onClick={e => {
                      e.stopPropagation();
                      edits.removeUtility(i);
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="hint">Reitin kesto: {p.routeSeconds.toFixed(1)} s</p>
      {p.fires.map((f, k) => (
        <p key={k} className="warn" title="Molotov tekee noin 40 hp/s vahinkoa">
          ⚠ Palavassa molotovissa {f.start.toFixed(1)}–{f.end.toFixed(1)} s ({f.ownerName}:n molotov)
        </p>
      ))}
      <p className="hint">
        Lähtöehto: pelaaja seisoo pisteessä, kunnes toinen pelaaja saapuu pisteeseensä, heitto laskeutuu tai kello on
        tietty aika – sitten viiveen verran ja liikkeelle. Myöhässä saapuva jatkaa suoraan.
      </p>
      <p className="hint">
        Katsomissuunta: liikkuessa pelaaja katsoo kulkusuuntaan. Pisteessä seistessä (odotus tai reitin loppu) suunnan
        voi kääntää raahaamalla valitun pisteen valkoista kahvaa kartalla.
      </p>
    </section>
  );
}
