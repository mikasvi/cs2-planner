import { useEffect, useState } from 'react';
import { parseTags } from '../../playbook';
import { TacticMeta, Team } from '../../types';

interface Props {
  /** Taktiikan nimi: tagikentän luonnos nollataan taktiikan vaihtuessa. */
  name: string;
  meta: TacticMeta;
  onChange: (meta: TacticMeta) => void;
  /** Onko tallentamattomia muutoksia. */
  dirty: boolean;
}

/** Taktiikan kuvailutiedot pelikirjaa varten: puoli, tagit ja muistiinpanot. */
export function TacticSection({ name, meta, onChange, dirty }: Props) {
  // tagit kirjoitetaan vapaasti ja siistitään kentästä poistuttaessa
  const [tagDraft, setTagDraft] = useState((meta.tags ?? []).join(', '));
  const tagKey = (meta.tags ?? []).join(',');
  useEffect(() => setTagDraft((meta.tags ?? []).join(', ')), [name, tagKey]);

  const commitTags = () => {
    const tags = parseTags(tagDraft);
    onChange({ ...meta, tags: tags.length ? tags : undefined });
    setTagDraft(tags.join(', '));
  };

  return (
    <section>
      <h2>
        Taktiikka
        {dirty && (
          <span className="unsaved" title="Tallentamattomia muutoksia: paina Tallenna">
            {' '}● tallentamatta
          </span>
        )}
      </h2>
      <label className="weapon-row">
        Puoli{' '}
        <select
          value={meta.side ?? ''}
          onChange={e => onChange({ ...meta, side: (e.target.value || undefined) as Team | undefined })}
        >
          <option value="">Molemmat / ei määritelty</option>
          <option value="T">T</option>
          <option value="CT">CT</option>
        </select>
      </label>
      <label className="weapon-row" title="Pilkuilla erotettuna, esim. a-execute, eco">
        Tagit{' '}
        <input
          className="tag-input"
          value={tagDraft}
          placeholder="a-execute, eco"
          onChange={e => {
            // tagit päivittyvät heti, jotta tallennus ei vaadi kentästä poistumista
            setTagDraft(e.target.value);
            const tags = parseTags(e.target.value);
            onChange({ ...meta, tags: tags.length ? tags : undefined });
          }}
          onBlur={commitTags}
          onKeyDown={e => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
      </label>
      <textarea
        className="notes-input"
        rows={3}
        placeholder="Muistiinpanot: idea, ajoitus, mitä tehdä jos…"
        value={meta.notes ?? ''}
        onChange={e => onChange({ ...meta, notes: e.target.value || undefined })}
      />
    </section>
  );
}
