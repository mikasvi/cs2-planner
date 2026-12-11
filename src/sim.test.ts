import { describe, expect, it } from 'vitest';
import { FOV_DEGREES, buildSchedule, routeEndTime, stateAt, utilityEvents } from './sim';
import { Player } from './types';

// 1 pikseli = 1 peliyksikkö, veitsi kädessä: juoksu 250 px/s
const UPP = 1;

function player(waypoints: Player['waypoints'], weapon: Player['weapon'] = 'knife'): Player {
  return { id: 'p1', team: 'T', name: 'T1', weapon, waypoints };
}

describe('aikataulutus', () => {
  it('laskee saapumisajan matkasta ja nopeudesta', () => {
    const p = player([
      { x: 0, y: 0, wait: 0, move: 'run' },
      { x: 500, y: 0, wait: 0, move: 'run' },
    ]);
    expect(routeEndTime(p, UPP)).toBeCloseTo(2);
  });

  it('huomioi odotusajat', () => {
    const p = player([
      { x: 0, y: 0, wait: 1, move: 'run' },
      { x: 250, y: 0, wait: 3, move: 'run' },
    ]);
    expect(buildSchedule(p, UPP)).toEqual([
      { arrive: 0, depart: 1 },
      { arrive: 2, depart: 5 },
    ]);
  });

  it('kävely on 52 % juoksunopeudesta', () => {
    const p = player([
      { x: 0, y: 0, wait: 0, move: 'run' },
      { x: 250, y: 0, wait: 0, move: 'walk' },
    ]);
    expect(routeEndTime(p, UPP)).toBeCloseTo(1 / 0.52);
  });

  it('AWP on veistä hitaampi', () => {
    const wps: Player['waypoints'] = [
      { x: 0, y: 0, wait: 0, move: 'run' },
      { x: 500, y: 0, wait: 0, move: 'run' },
    ];
    expect(routeEndTime(player(wps, 'awp'), UPP)).toBeCloseTo(500 / 200);
  });

  it('interpoloi sijainnin reittivälillä ja pysähtyy loppuun', () => {
    const p = player([
      { x: 0, y: 0, wait: 0, move: 'run' },
      { x: 500, y: 0, wait: 0, move: 'run' },
    ]);
    expect(stateAt(p, 1, UPP)).toEqual({ x: 250, y: 0, move: 'run', facing: 0 });
    expect(stateAt(p, 10, UPP)).toEqual({ x: 500, y: 0, move: null, facing: 0 });
  });
});

describe('katsomissuunta', () => {
  // L-muotoinen reitti: ensin itään, sitten alas (kartalla y kasvaa alaspäin)
  const route = (aim?: number): Player =>
    player([
      { x: 0, y: 0, wait: 0, move: 'run' },
      { x: 250, y: 0, wait: 2, move: 'run', aim },
      { x: 250, y: 250, wait: 0, move: 'run' },
    ]);

  it('lähtöpisteessä katsotaan ensimmäisen reittivälin suuntaan', () => {
    const p = player([
      { x: 0, y: 0, wait: 1, move: 'run' },
      { x: 0, y: 250, wait: 0, move: 'run' },
    ]);
    expect(stateAt(p, 0.5, UPP)!.facing).toBeCloseTo(Math.PI / 2);
  });

  it('liikkuessa katsotaan kulkusuuntaan', () => {
    expect(stateAt(route(), 0.5, UPP)!.facing).toBeCloseTo(0);
    // 1 s juoksu + 2 s odotus, sitten alas
    expect(stateAt(route(), 3.5, UPP)!.facing).toBeCloseTo(Math.PI / 2);
  });

  it('pisteessä seistessä automaattinen suunta on tulosuunta', () => {
    expect(stateAt(route(), 2, UPP)!.facing).toBeCloseTo(0);
    expect(stateAt(route(), 10, UPP)!.facing).toBeCloseTo(Math.PI / 2);
  });

  it('käsin asetettu suunta pätee vain pisteessä seistessä', () => {
    const p = route(Math.PI);
    expect(stateAt(p, 2, UPP)!.facing).toBeCloseTo(Math.PI);
    expect(stateAt(p, 3.5, UPP)!.facing).toBeCloseTo(Math.PI / 2);
  });

  it('FOV vastaa 16:9-näytön vaakanäkökenttää', () => {
    const fov = (2 * Math.atan(Math.tan(Math.PI / 4) * (16 / 9) / (4 / 3)) * 180) / Math.PI;
    expect(FOV_DEGREES).toBeCloseTo(fov, 1);
  });
});

describe('utility-heitot', () => {
  it('heitto lähtee, kun pelaaja saapuu pisteelle', () => {
    const p = player([
      { x: 0, y: 0, wait: 0, move: 'run' },
      { x: 250, y: 0, wait: 0, move: 'run', utility: { type: 'smoke', x: 650, y: 0 } },
    ]);
    const [ev] = utilityEvents(p, UPP);
    expect(ev.throwTime).toBeCloseTo(1);
    // lentoaika: 0,4 s + 400 yksikköä / 800 u/s
    expect(ev.landTime).toBeCloseTo(1.9);
    expect(ev.endTime).toBeCloseTo(21.9);
  });
});
