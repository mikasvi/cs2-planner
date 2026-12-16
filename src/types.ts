export type Team = 'CT' | 'T';

export type WeaponId = 'knife' | 'pistol' | 'smg' | 'm4' | 'ak' | 'awp';
export type MoveModeId = 'run' | 'walk' | 'crouch';
export type UtilityType = 'smoke' | 'molotov' | 'flash' | 'he';

/** Simuloidun kimmoradan piste; `t` on sekunteja heittohetkestä. */
export interface BouncePathPoint {
  x: number;
  y: number;
  t: number;
}

/**
 * Utility-heitto: lähtee reittipisteestä. Suorassa heitossa (x, y) on
 * klikattu laskeutumispiste; kimmoheitossa se on simuloitu laskeutumispiste
 * ja `bounce` sisältää koko lentoradan kimmokkeineen.
 */
export interface UtilityThrow {
  type: UtilityType;
  x: number;
  y: number;
  bounce?: {
    path: BouncePathPoint[];
    flightTime: number;
  };
}

/** Reittipiste kartan pikselikoordinaatistossa. */
export interface Waypoint {
  x: number;
  y: number;
  /** Odotusaika sekunteina tässä pisteessä. */
  wait: number;
  /** Miten pisteelle saavutaan edellisestä pisteestä (ensimmäisellä pisteellä ei merkitystä). */
  move: MoveModeId;
  /** Heitto, joka lähtee kun pelaaja saapuu tälle pisteelle. */
  utility?: UtilityThrow;
  /**
   * Katsomissuunta radiaaneina (kartan koordinaatistossa, atan2(dy, dx)),
   * kun pelaaja seisoo tässä pisteessä. Puuttuu = automaattinen (tulosuunta).
   */
  aim?: number;
  /**
   * Synkronointiliipaisin: pelaaja lähtee pisteestä vasta, kun ehto
   * täyttyy. Tällöin `wait` on viive liipaisusta (reaktioaika).
   */
  trigger?: SyncTrigger;
}

/**
 * Lähtöehto reittipisteelle:
 * - `arrive`: toinen pelaaja saapuu reittipisteeseensä `wpIndex`
 * - `utilityLand`: pelaajan pisteestä `wpIndex` lähtenyt heitto laskeutuu
 * - `time`: kierroksen kellonaika `at` sekunteina
 */
export type SyncTrigger =
  | { kind: 'arrive'; playerId: string; wpIndex: number }
  | { kind: 'utilityLand'; playerId: string; wpIndex: number }
  | { kind: 'time'; at: number };

/** Pelaajan ensimmäinen reittipiste on lähtöpaikka. */
export interface Player {
  id: string;
  team: Team;
  name: string;
  /** Kädessä oleva ase määrää maksiminopeuden. */
  weapon: WeaponId;
  waypoints: Waypoint[];
  /** Taitotaso kaksintaisteluissa (tarkkuus ja reaktioaika); puuttuu = tavallinen. */
  skill?: SkillLevel;
  /** Panssari kaksintaisteluissa; puuttuu = liivi ja kypärä. */
  armor?: ArmorLevel;
  /**
   * Simulaation laskema kaatumishetki (s). Ei tallenneta: kierroksen
   * ratkaisu asettaa sen simuloitaville kopioille. Kaatunut pysähtyy
   * paikalleen eikä enää näe, näy, sokaistu eikä heitä.
   */
  diesAt?: number;
}

export type SkillLevel = 'low' | 'avg' | 'high';
export type ArmorLevel = 'full' | 'vest' | 'none';

export type AnnotationKind = 'text' | 'arrow' | 'circle' | 'pen';

/**
 * Kartalle piirretty merkintä (karttapikselikoordinaatit).
 * - text: points[0] = tekstin keskikohta
 * - arrow: points[0] → points[1]
 * - circle: points[0] = keskipiste, points[1] = kehän piste (säde)
 * - pen: vapaa viiva pisteinä
 */
export interface Annotation {
  id: string;
  kind: AnnotationKind;
  color: string;
  points: { x: number; y: number }[];
  text?: string;
  /** Näkyvyysaikaväli sekunteina; puuttuva raja = kierroksen alusta / loppuun. */
  from?: number;
  to?: number;
}

export interface Project {
  name: string;
  mapId: string;
  players: Player[];
  /** Puuttuu ennen v0.23:a tallennetuista projekteista. */
  annotations?: Annotation[];
  /** Pelikirjan tiedot; puuttuu ennen v0.31:tä tallennetuista. */
  meta?: TacticMeta;
}

/** Taktiikan kuvailutiedot pelikirjaa varten. */
export interface TacticMeta {
  /** Kumman puolen taktiikka; puuttuu = molemmat tai ei määritelty. */
  side?: Team;
  /** Pienillä kirjaimilla, esim. "a-execute", "eco". */
  tags?: string[];
  notes?: string;
  /** Voittotodennäköisyys tallennushetkellä (pelikirjan vertailuun). */
  odds?: { pT: number; pCt: number };
  /** Millisekunteina (Date.now()). */
  createdAt?: number;
  updatedAt?: number;
}

/** Kartta on pelistä purettu tutkakuva; koordinaatisto = kuvan pikselit. */
export interface MapDef {
  id: string;
  name: string;
  /** Tutkakuvan polku (public-kansiosta). */
  image: string;
  width: number;
  height: number;
  /** Peliyksiköitä per kuvapikseli (overview-datan scale). */
  unitsPerPixel: number;
  /** Tutkakuvan vasemman yläkulman sijainti pelikoordinaateissa (tarvitaan demojen tuontiin). */
  posX: number;
  posY: number;
}

export type Mode =
  | { kind: 'select' }
  | { kind: 'addPlayer'; team: Team }
  | { kind: 'route' }
  // manuaaliheitto: heitä valitusta reittipisteestä klikattuun kohteeseen (suora tai kimmo)
  | { kind: 'throwTarget'; utility: UtilityType; bounce: boolean }
  // laske reitti klikattuun kohtaan (ilman heittoa)
  | { kind: 'autoRoute' }
  // klikkaa kohde: nopein reitti + heittopaikka, josta utility päätyy perille
  | { kind: 'autoRunThrow'; utility: UtilityType }
  // kartta-annotaation piirto valitulla työkalulla
  | { kind: 'annotate'; tool: AnnotationKind };
