import { ANNOTATION_TOOLS } from './annotations';
import { UTILITIES } from './sim';
import { Mode } from './types';
import { ResolvedUtility } from './utility';

/** Heiton realismihuomautus reittilistaan (ilmaräjähdys, sammuminen). */
export function utilityNote(u: ResolvedUtility | undefined): string | null {
  if (!u) return null;
  if (u.type === 'molotov' && u.airburst) return 'räjähtää ilmassa – ei tulta';
  if (u.type === 'molotov' && u.extinguishedAt !== undefined) {
    return u.extinguishedAt <= u.landTime + 1e-6 ? 'savu estää syttymisen' : `sammuu savuun ${u.extinguishedAt.toFixed(1)} s`;
  }
  if ((u.type === 'flash' || u.type === 'he') && u.airburst) return `räjähtää ilmassa ${u.landTime.toFixed(1)} s`;
  return null;
}

/** Tyhjä numerokenttä = undefined (raja puuttuu). */
export function parseOptional(v: string): number | undefined {
  if (v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, n) : undefined;
}

/**
 * Katsomissuunta pelin yaw-asteina (−180…180, 0 = itä, 90 = pohjoinen),
 * kuten `getpos` näyttää. Tutkakuvan y-akseli osoittaa alas, joten etumerkki
 * käännetään.
 */
export function aimDegrees(angle: number): number {
  const deg = Math.round((-angle * 180) / Math.PI);
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/** Ohjeteksti nykyiselle muokkaustilalle. */
export function modeHint(mode: Mode): string {
  switch (mode.kind) {
    case 'annotate':
      return `${ANNOTATION_TOOLS[mode.tool].label}: ${ANNOTATION_TOOLS[mode.tool].hint}. Esc lopettaa.`;
    case 'addPlayer':
      return `Klikkaa karttaa sijoittaaksesi ${mode.team}-pelaajan.`;
    case 'route':
      return 'Klikkaa karttaa lisätäksesi reittipisteitä. Oikea klikkaus poistaa viimeisimmän, Esc lopettaa.';
    case 'throwTarget':
      return mode.bounce
        ? `Klikkaa karttaa antaaksesi heittosuunnan (${UTILITIES[mode.utility].label}). Rata kimpoaa seinistä.`
        : `Klikkaa karttaa asettaaksesi kohteen: ${UTILITIES[mode.utility].label}.`;
    case 'autoRoute':
      return 'Klikkaa määränpää – reitti lasketaan automaattisesti viimeisestä pisteestä seiniä kiertäen.';
    case 'autoRunThrow':
      return `Nopein reitti + heitto (${UTILITIES[mode.utility].label}): klikkaa kohde – sovellus laskee nopeimman reitin ja heittää heti kun kranaatti kantaa perille.`;
    default:
      return 'Valitse pelaaja klikkaamalla sitä kartalla tai listasta.';
  }
}
