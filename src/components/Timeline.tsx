import { ContactInterval, contactOutcome, describeContact } from '../vision';

/** Kohtaamismerkin väri: ensin nähnyt joukkue, punainen = yhtä aikaa, harmaa = kumpikaan ei katso. */
export function contactColor(iv: ContactInterval): string {
  const o = contactOutcome(iv);
  if (o.kind === 'first' || o.kind === 'unaware') return o.team === 'CT' ? '#5aa2e8' : '#e8b34b';
  return o.kind === 'simultaneous' ? '#ff5a5a' : '#6b7385';
}

interface Props {
  time: number;
  duration: number;
  playing: boolean;
  rate: number;
  contacts: ContactInterval[];
  /** Kaksintaistelumallin arvioimat tapot. */
  kills: { time: number; team: 'CT' | 'T'; label: string }[];
  onTimeChange: (t: number) => void;
  onPlayToggle: () => void;
  onReset: () => void;
  onRateChange: (r: number) => void;
}

export function Timeline({ time, duration, playing, rate, contacts, kills, onTimeChange, onPlayToggle, onReset, onRateChange }: Props) {
  return (
    <div className="timeline">
      <button className="btn btn-play" onClick={onPlayToggle} title={playing ? 'Pysäytä' : 'Toista'}>
        {playing ? '⏸' : '▶'}
      </button>
      <button className="btn btn-reset" onClick={onReset} title="Alkuun">
        ⏮
      </button>
      <div className="slider-wrap">
        <div className="contact-marks">
          {contacts.map((iv, i) => (
            <div
              key={i}
              className="contact-mark"
              title={`${iv.tName} ↔ ${iv.ctName} · ${iv.start.toFixed(1)}–${iv.end.toFixed(1)} s · ${describeContact(iv)}`}
              style={{
                background: contactColor(iv),
                left: `${(iv.start / duration) * 100}%`,
                width: `${Math.max(0.4, ((iv.end - iv.start) / duration) * 100)}%`,
              }}
            />
          ))}
          {kills.map((k, i) => (
            <div
              key={`k${i}`}
              className="kill-mark"
              title={`${k.time.toFixed(2)} s · ${k.label}`}
              style={{ left: `${(k.time / duration) * 100}%`, color: k.team === 'CT' ? '#5aa2e8' : '#e8b34b' }}
            >
              ✕
            </div>
          ))}
        </div>
        <input
          className="timeline-slider"
          type="range"
          min={0}
          max={duration}
          step={0.1}
          value={time}
          onChange={e => onTimeChange(Number(e.target.value))}
        />
      </div>
      <span className="time-label">
        {time.toFixed(1)} s / {duration.toFixed(0)} s
      </span>
      <select className="rate-select" value={rate} onChange={e => onRateChange(Number(e.target.value))}>
        <option value={0.5}>0.5×</option>
        <option value={1}>1×</option>
        <option value={2}>2×</option>
        <option value={4}>4×</option>
      </select>
    </div>
  );
}
