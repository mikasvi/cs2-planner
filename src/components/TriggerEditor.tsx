import { UTILITIES } from '../sim';
import { TriggerStatus } from '../sync';
import { Player, SyncTrigger } from '../types';

interface Props {
  players: Player[];
  ownerId: string;
  wpIndex: number;
  trigger: SyncTrigger | undefined;
  status: TriggerStatus | undefined;
  /** Uuden kellonaikaliipaisimen oletusarvo (aikajanan nykyhetki). */
  defaultTime: number;
  onChange: (t: SyncTrigger | undefined) => void;
}

function encode(t: SyncTrigger | undefined): string {
  if (!t) return '';
  if (t.kind === 'time') return 'time';
  return `${t.kind}|${t.playerId}|${t.wpIndex}`;
}

/** Reittipisteen lähtöehto: valikko + kellonaika + liipaisun tila. */
export function TriggerEditor({ players, ownerId, wpIndex, trigger, status, defaultTime, onChange }: Props) {
  const value = encode(trigger);
  const groups = players
    .map(p => {
      const opts: { value: string; label: string }[] = [];
      if (p.id !== ownerId) {
        for (let j = 1; j < p.waypoints.length; j++) {
          opts.push({ value: `arrive|${p.id}|${j}`, label: `${p.name} saapuu pisteeseen ${j}` });
        }
      }
      p.waypoints.forEach((w, j) => {
        // oma heitto kelpaa vain tästä tai aiemmasta pisteestä (muuten kehä)
        if (!w.utility || (p.id === ownerId && j > wpIndex)) return;
        opts.push({
          value: `utilityLand|${p.id}|${j}`,
          label: `${p.name}: ${UTILITIES[w.utility.type].label.toLowerCase()} laskeutuu (p. ${j})`,
        });
      });
      return { player: p, opts };
    })
    .filter(g => g.opts.length > 0);
  const known = value === '' || value === 'time' || groups.some(g => g.opts.some(o => o.value === value));

  function handleSelect(v: string) {
    if (v === '') return onChange(undefined);
    if (v === 'time') return onChange({ kind: 'time', at: Math.round(defaultTime * 10) / 10 });
    const [kind, playerId, idx] = v.split('|');
    onChange({ kind: kind as 'arrive' | 'utilityLand', playerId, wpIndex: Number(idx) });
  }

  return (
    <div className="wp-trigger" onClick={e => e.stopPropagation()}>
      <label title="Pelaaja lähtee pisteestä vasta, kun ehto täyttyy (+ viive)">
        lähtö{' '}
        <select value={value} onChange={e => handleSelect(e.target.value)}>
          <option value="">heti</option>
          <option value="time">kellonaikana…</option>
          {groups.map(g => (
            <optgroup key={g.player.id} label={g.player.name}>
              {g.opts.map(o => (
                <option key={o.value} value={o.value}>
                  kun {o.label}
                </option>
              ))}
            </optgroup>
          ))}
          {!known && <option value={value}>⚠ kohde puuttuu</option>}
        </select>
      </label>
      {trigger?.kind === 'time' && (
        <label>
          {' '}
          <input
            type="number"
            min={0}
            step={0.5}
            value={trigger.at}
            onChange={e => onChange({ kind: 'time', at: Math.max(0, Number(e.target.value)) })}
          />{' '}
          s
        </label>
      )}
      {trigger && status && (
        <div className={status.issue ? 'trigger-status trigger-issue' : 'trigger-status'}>
          {status.issue ??
            `liipaisee ${status.firesAt!.toFixed(1)} s → lähtee ${status.departAt.toFixed(1)} s`}
        </div>
      )}
    </div>
  );
}
