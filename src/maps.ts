import { MapDef } from './types';

/**
 * Tutkakuvat on purettu suoraan pelin tiedostoista
 * (github.com/MurkyYT/cs2-map-icons; kuvat ovat Valven omaisuutta).
 * unitsPerPixel, posX ja posY tulevat karttojen overview-datasta.
 */
export const MAPS: MapDef[] = [
  {
    id: 'mirage',
    name: 'Mirage',
    image: '/maps/de_mirage.png',
    width: 1024,
    height: 1024,
    unitsPerPixel: 5.0,
    posX: -3230,
    posY: 1713,
  },
  {
    id: 'dust2',
    name: 'Dust2',
    image: '/maps/de_dust2.png',
    width: 1024,
    height: 1024,
    unitsPerPixel: 4.4,
    posX: -2476,
    posY: 3239,
  },
  {
    id: 'inferno',
    name: 'Inferno',
    image: '/maps/de_inferno.png',
    width: 1024,
    height: 1024,
    unitsPerPixel: 4.9,
    posX: -2087,
    posY: 3870,
  },
  {
    id: 'ancient',
    name: 'Ancient',
    image: '/maps/de_ancient.png',
    width: 1024,
    height: 1024,
    unitsPerPixel: 5.0,
    posX: -2953,
    posY: 2164,
  },
  {
    id: 'anubis',
    name: 'Anubis',
    image: '/maps/de_anubis.png',
    width: 1024,
    height: 1024,
    unitsPerPixel: 5.22,
    posX: -2796,
    posY: 3328,
  },
  // Nuke on kaksikerroksinen; kerrokset ovat omina karttavalintoinaan,
  // koska sovellus ei mallinna korkeuseroja. Sama overview-data molemmissa.
  {
    id: 'nuke',
    name: 'Nuke (yläkerta)',
    image: '/maps/de_nuke.png',
    width: 1024,
    height: 1024,
    unitsPerPixel: 7.0,
    posX: -3453,
    posY: 2887,
  },
  {
    id: 'nuke-lower',
    name: 'Nuke (alakerta)',
    image: '/maps/de_nuke_lower.png',
    width: 1024,
    height: 1024,
    unitsPerPixel: 7.0,
    posX: -3453,
    posY: 2887,
  },
  {
    id: 'cache',
    name: 'Cache',
    image: '/maps/de_cache.png',
    width: 1024,
    height: 1024,
    unitsPerPixel: 5.5,
    posX: -2000,
    posY: 3250,
  },
];
