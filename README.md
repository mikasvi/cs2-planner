# CS2 Tactical Planner

![A T player and a CT player with computed routes, a smoke, a line of sight and the footstep radius on Mirage](docs/screenshot.png)

## In short (English)

A browser-based tool for planning and simulating Counter-Strike 2 rounds.
Place players on a map, give them routes, grenade throws and sync triggers,
and play the round back on a timeline in 2D or 3D. The app estimates who
spots whom first, who wins each duel and how deaths change the rest of the
round. The user interface and the rest of this document are in Finnish.

- **Stack:** React 18, TypeScript, HTML5 Canvas, Three.js, Vite, Vitest;
  Python scripts for converting navigation meshes, map geometry and match
  demos
- **Pathfinding:** A* and Dijkstra over the game's navigation mesh (boxes,
  stairs, jumps), or over a wall mask derived from the radar image
- **Simulation:** movement timing per weapon and stance, a 2D grenade
  bounce model, per-player field of view, and sync triggers (wait until a
  teammate arrives, a smoke lands or the clock hits a time)
- **Utility model:** grenade fuses and airbursts, flash blindness by view
  angle, distance and occlusion, smokes extinguishing molotovs, warnings
  for routes through fire
- **3D line of sight:** contacts and flashes are ray-traced eye to eye
  through a custom BVH. Occluders are inferred from the nav mesh (floors,
  walls gated by the radar mask, boxes, ledges), or come from the real map
  collision geometry when it has been extracted
- **Duel model:** seeded Monte Carlo per contact (reaction time, fire rate,
  armor, headshots, range, spray and movement inaccuracy, per-player skill)
- **Health and damage:** HP carries through the round. HE grenades
  (distance falloff, armor, walls), molotov fire and earlier duels all
  reduce it, and a weakened player starts the next duel with what is left
- **Round odds:** Monte Carlo over the whole round (500 samples): all
  duels fire shot by shot on shared HP with grenade damage in between,
  giving win probability, survival chance and expected kills per player
- **Round resolution:** a death from any source freezes the player,
  removes them from vision and utility and fires triggers waiting on them.
  The round is re-simulated until deaths and damage reach a fixed point
- **3D view:** Three.js scene with nav-mesh floor heights, player figures,
  smokes, fire, flashes and shot tracers; orbit, follow and first-person
  cameras. Loaded lazily as a separate bundle
- **Editing:** undo/redo, zoom and pan, map annotations with optional
  visibility time windows
- **Playbook:** saved tactics with side, tags and notes; filtering and
  search; whole-playbook export and import that never overwrites; share
  links that carry the compressed tactic in the URL fragment, so nothing is
  sent to a server
- **How it was made:** a personal project, developed with Claude Code as an
  AI coding assistant. I chose the features and directed the work
  iteratively.
- **Limitations:** an estimate, not a game simulation. Weapon values are
  approximations, the default 3D occluders are inferred rather than real
  geometry, and grenades bounce in 2D

Radar images are not included in the repository. After `npm install`, run
`npm run maps` to download them, then `npm run dev`.

## Yleiskuvaus

Selainpohjainen työkalu Counter-Strike 2 -kierrosten suunnitteluun ja
simulointiin. Pelaajille piirretään reitit, heitot ja lähtöehdot, ja kierros
toistetaan aikajanalla ylhäältä 2D-kartalla tai 3D-näkymässä. Sovellus
arvioi, kuka näkee kenet ensin, kuka voittaa kunkin kaksintaistelun ja miten
kaatumiset muuttavat loppukierrosta.

Versio 0.32. Kehityksen vaiheet ja jatkoideat ovat tiedostossa
[SUUNNITELMA.md](SUUNNITELMA.md).

## Ominaisuudet

### Kartat ja pelaajat

- Seitsemän karttaa pelistä puretuilla tutkakuvilla: Mirage, Dust2, Inferno,
  Ancient, Anubis, Nuke ja Cache. Nuke on valittavissa erikseen ylä- ja
  alakertana, koska sille ei ole nav-verkkoa eikä kerroksia voi erottaa
- CT- ja T-pelaajat, joilla on ase, taitotaso ja panssari
- Todelliset CS2-liikkumisnopeudet: ase (veitsi 250 u/s … AWP 200 u/s) ja
  liikkumistapa reittiväleittäin (juoksu, kävely 52 %, kyykky 34 %)
- Juoksuäänen kuuluvuussäde (~1100 yksikköä); kävely ja kyykky ovat
  äänettömiä

### Reitit ja ajoitus

- Reitit piirretään klikkaamalla, ja pisteitä voi raahata
- **Laske reitti** hakee kävelykelpoisen reitin klikattuun kohtaan. Mirage,
  Dust2, Inferno, Ancient ja Anubis käyttävät CS2:n omaa navigointiverkkoa,
  joka tuntee laatikot, portaat ja hypyt. Muilla kartoilla haku tehdään
  tutkakuvan seinämaskilla
- Odotusaika ja katsomissuunta jokaiselle reittipisteelle (esim. kulman pito)
- **Synkronointiliipaisimet:** pisteestä lähdetään vasta, kun toinen pelaaja
  saapuu pisteeseensä, heitto laskeutuu tai kello on tietty aika,
  valinnaisella reaktioviiveellä. Liipaisimet ketjuuntuvat, ja toisiaan
  odottavat liipaisimet (kehä) ohitetaan varoituksen kera
- Aikajana: toisto, kelaus ja toistonopeus 0.5×–4×. Kierros kestää
  vähintään 115 s

### Heitot

- Savu (144 u, 20 s), molotov (7 s), flash ja HE heitettyinä reittipisteistä
- **Nopein reitti + heitto:** klikkaa vain kohde, niin sovellus etsii koko
  kartalta aikaisimman paikan, josta heitto ylettyy, ja reitittää pelaajan
  sinne
- **Kimmoheitto:** 2D-fysiikkamalli, jossa kranaatti kimpoaa seinistä
- Realistiset säännöt:
  - flash ja HE räjähtävät 1,6 s:n sytyttimellä, tarvittaessa ilmassa
  - flashin sokaisu riippuu katsesuunnasta, etäisyydestä ja näköyhteydestä,
    ja sokaistu pelaaja ei havaitse vastustajaa
  - molotov sammuu savuun, eikä savuun heitetty molotov syty
  - varoitus, jos reitti kulkee palavan molotovin läpi

### Näkyvyys ja kohtaamiset

- Jokaisella pelaajalla on ~106°:n näkökenttä (CS2:n vaaka-FOV 16:9-näytöllä)
- Kohtaamisanalyysi kertoo, kumpi sai toisen näkökenttäänsä ensin ja kuinka
  paljon aikaisemmin. Kohtaamiset näkyvät kartalla, aikajanalla ja listana
- **3D-näkölinjat:** näkölinjat ja flashien sokaisut lasketaan silmästä
  silmään säteenseurannalla. Korkeuserot, laatikot ja reunukset vaikuttavat
  siihen, kuka näkee kenet. Esteet päätellään nav-verkosta, tai käytetään
  oikeaa karttageometriaa, jos se on haettu (ks. alla). Savut katkaisevat
  näkölinjan
- **Näkökenttäkartiot 3D:nä:** kartio näyttää alueen, jolla samalla tasolla
  tai kerroksen ylempänä seisovan pelaajan pää näkyy. Säteet pysähtyvät
  seiniin ja laatikoiden kylkiin, mutta eivät ylämäkeen. Nav-arviolla
  kartio on seinämaskin ja 3D:n lyhyempi: maski pitää rakennukset kiinni,
  ja 3D lisää korkeammat tasot ja korokkeet. Oikealla geometrialla
  ikkunoista näkee

### Kierroksen ennuste

- **Kierroksen ennuste** -osio arpoo kierroksen 500 kertaa ja näyttää,
  kuinka usein kumpikin joukkue kaataa kaikki vastustajat. Lisäksi se
  näyttää, kuinka usein kumpikaan ei kaadu kokonaan (pommi ja aika eivät
  ole mallissa), selviytyjien keskimäärän sekä pelaajakohtaisen
  selviytymistodennäköisyyden ja tappojen keskimäärän
- Tallennettaessa ennuste tallentuu taktiikan mukana, ja pelikirjan kortti
  näyttää sen, joten taktiikoita voi vertailla

### Kaksintaistelut ja kaatumiset

- Jokaiselle kohtaamiselle arvioidaan voittaja, voittotodennäköisyys ja
  tappoaika. Malli huomioi reaktioajan, aseen tulinopeuden, vahingon
  panssarin läpi, pääosumat, etäisyyden, rekyylin ja liikkeen (juokseva
  ampuu epätarkasti). Kukin kohtaaminen toistetaan 400 kertaa kiinteällä
  siemenellä, joten tulos on aina sama samoilla lähtötiedoilla
- Pelaajakohtaiset asetukset: taitotaso (aloittelija, tavallinen, taitava)
  ja panssari (liivi ja kypärä, pelkkä liivi, ei panssaria), esimerkiksi
  eco-kierroksen mallintamiseen
- Laukaukset näkyvät luotiviivoina ja suuliekkeinä, tapot ristinä kartalla
  ja merkkinä aikajanalla
- **HP kulkee kierroksen läpi:** HE, molotovin tuli ja aiemmat
  kaksintaistelut vähentävät sitä, ja kaksintaistelu alkaa sillä HP:lla,
  joka pelaajalla on vastustajan huomatessaan. HE tai tuli voi myös kaataa
  suoraan
- HP näkyy palkkina 2D-kartalla ja tekstinä 3D-näkymässä. Pelaajalistassa
  näkyy kaatumishetki tai loppukierroksen HP, valitun pelaajan paneelissa
  hänen ottamansa vahingot ja kohtaamislistassa HP kaksintaistelun alussa
- Kaatunut pelaaja pysähtyy, ei enää näe, näy eikä sokaistu, eikä heitä
  myöhempiä heittojaan. Häntä odottavat liipaisimet laukeavat
  kaatumishetkellä. Koska kaatumiset ja vahingot muuttavat kohtaamisia ja
  kohtaamiset niitä, kierros lasketaan uudelleen, kunnes ne vakiintuvat

### 3D-näkymä

- Lattiat ja portaat oikeilla korkeuksillaan nav-verkosta, eivätkä
  päällekkäiset kerrokset (silta ja alikulku) sekoitu
- Pelaajat figuureina katsomissuunnan mukaan, savut, tulet, välähdykset,
  lentävät kranaatit, näkölinjat ja laukaukset
- Kamerana vapaa kierto, valitun pelaajan seuraaminen tai pelaajan silmin
- Ylhäältä katsottaessa katot leikataan pois. Muokkaus tehdään 2D-näkymässä

### Pelikirja ja jakaminen

- Taktiikat tallentuvat selaimen pelikirjaan. Jokaiselle voi antaa puolen
  (T/CT), tageja (esim. `a-execute`, `eco`) ja muistiinpanoja
  **Taktiikka**-osiossa. Tallentamattomista muutoksista näkyy merkki
- **Pelikirja**-näkymässä taktiikoita voi suodattaa kartan, puolen ja tagin
  mukaan sekä hakea nimestä, muistiinpanoista, tageista ja pelaajista.
  Kortti näyttää pelaajamäärät, heitot ja muokkauspäivän. Taktiikan voi
  avata, monistaa, poistaa tai jakaa
- **Jaa linkki** kopioi leikepöydälle linkin, jossa taktiikka kulkee
  pakattuna osoitteen #-osassa. Linkin avaaja näkee saman suunnitelman ja
  voi tallentaa sen omaan pelikirjaansa. #-osaa ei lähetetä palvelimelle,
  joten taktiikka ei kulje minkään palvelun kautta
- Koko pelikirjan voi viedä yhdeksi tiedostoksi ja tuoda toiselle koneelle.
  Tuonti ei kirjoita mitään yli: sama taktiikka ohitetaan, ja samanniminen
  mutta erilainen tuodaan uudella nimellä

### Muokkaus ja tallennus

- Kumoa ja tee uudelleen (Ctrl+Z / Ctrl+Y), 200 askelta
- Zoom (100–800 %) ja panorointi
- Kartta-annotaatiot: teksti, nuoli, alue ja kynä kuudella värillä,
  valinnaisesti näkyvissä vain tiettynä aikavälinä
- Yksittäisen taktiikan vienti ja tuonti JSON-tiedostona
- Oikean ottelun demon tuonti vertailuksi (ks. alla)

## Käynnistys

Tarvitaan Node.js 20 tai uudempi.

```bash
npm install
npm run maps   # hakee tutkakuvat public/maps/-kansioon (kerran)
npm run dev
```

Sovellus aukeaa osoitteessa http://localhost:5173. Tuotantoversio syntyy
komennolla `npm run build`.

## Käyttö

1. Valitse kartta sivupalkista.
2. Paina **+ CT** tai **+ T** ja klikkaa karttaa sijoittaaksesi pelaajan.
3. Reittitilassa jokainen klikkaus lisää reittipisteen. Oikea klikkaus
   poistaa viimeisimmän pisteen ja **Esc** palauttaa valintatilaan.
   Reittipistettä voi raahata, tyhjästä kohdasta raahaaminen panoroi ja
   hiiren rulla zoomaa.
4. Valitse pelaajan ase, taitotaso ja panssari sekä kullekin reittivälille
   liikkumistapa. Reittipisteille voi asettaa odotusajan.
   - **Katsomissuunta:** raahaa valitun pisteen vieressä olevaa valkoista
     kahvaa. Täytetty kahva on käsin asetettu, ontto automaattinen
     (tulosuunta). ✕ palauttaa automaattisen suunnan.
   - **Lähtöehto:** pisteen rivin "lähtö"-valikosta valitaan, milloin pelaaja
     jatkaa: heti, kellonaikana, kun toinen pelaaja saapuu tai kun heitto
     laskeutuu. Odotus toimii silloin viiveenä liipaisusta.
   - **Laske reitti:** paina nappia ja klikkaa määränpää.
5. Lisää heitto utility-napista (Savu, Molotov, Flash, HE) ja klikkaa
   kohde.
   - **Nopein reitti + heitto** (oletus): sovellus etsii aikaisimman
     heittopaikan ja reitittää pelaajan sinne.
   - **Manuaali:** heitto lähtee valitusta reittipisteestä. Rastita
     "Kimmoheitto", jos kranaatin pitää kimmota seinistä; silloin klikkaus
     antaa heittosuunnan.
6. Paina ▶ aikajanalta. Liukusäätimellä voi kelata mihin tahansa hetkeen.
7. Lue tulokset: **Kohtaamiset**-lista kertoo, kuka näki ensin ja kuka
   todennäköisesti voittaa, **Kierroksen ennuste** koko kierroksen
   voittotodennäköisyyden, **Flashit**-lista ketkä kukin flash sokaisi, ja
   aikajanan merkit näyttävät kohtaamiset ja tapot.
8. **3D**-nappi avaa 3D-näkymän. Kameratila valitaan vierestä.
9. **Merkinnät**-osiosta valitaan piirtotyökalu ja väri.
10. Anna taktiikalle nimi, puoli ja tagit ja paina **Tallenna**.
    **Pelikirja** listaa tallennetut, ja **Jaa linkki** kopioi jakolinkin.

## Testit

```bash
npm test
```

121 Vitest-testiä kattavat muun muassa:

- aikataulutuksen, katsomissuunnan ja liipaisimet (`sim`, `sync`)
- reitinhaun, näkölinjat, näkökartiot ja kohtaamiset (`pathfind`)
- suunnitelman muokkaukset ja automaattisen reitti- ja heittosuunnittelun
  (`playerEdits`, `autoPlan`)
- heitot, sokaisun ja molotovit (`utility`)
- nav-verkon korkeudet, nav-verkosta päätellyn geometrian, säteenseurannan
  ja 3D-näkölinjat (`navHeight`, `navGeometry`, `bvh`, `sight3d`, `scene3d`)
- kaksintaistelut, HE:n ja tulen vahingon sekä kierroksen ratkaisun
  kaatumisineen (`duel`, `damage`, `round`)
- kumoamishistorian ja annotaatiot (`history`, `annotations`)
- pelikirjan suodatuksen, tuonnin ja jakolinkin (`playbook`)
- kierroksen Monte Carlon ja 3D-näkökartiot (`roundOdds`, `vision3d`)

## Rakenne

| Tiedosto | Tehtävä |
| --- | --- |
| `src/App.tsx` | Sovelluksen tila, muokkaustoiminnot ja näkymien kokoaminen |
| `src/hooks/useMapData.ts` | Kartan aineistot: tutkakuva, nav-verkko, geometria ja hakurakenteet |
| `src/hooks/useRoundSimulation.ts` | Kierroksen simulaatio ja siitä johdetut näkymät nykyhetkellä |
| `src/components/` | 2D-kartta (`MapCanvas`), 3D-näkymä (`Map3D`), pelikirja, aikajana, yläpalkki ja liipaisineditori |
| `src/components/sidebar/` | Sivupalkin osiot: kartta, taktiikan tiedot, pelaajat, merkinnät, reitti, flashit ja kohtaamiset |
| `src/playerEdits.ts` | Suunnitelman muokkaukset puhtaina funktioina |
| `src/autoPlan.ts` | Automaattinen reitti ja "nopein reitti + heitto" |
| `src/sim.ts`, `src/sync.ts` | Liike, aikataulu, heittojen ajoitus ja liipaisimet |
| `src/pathfind.ts`, `src/nav.ts` | Reitinhaku seinämaskilla ja nav-verkolla |
| `src/utility.ts`, `src/bounce.ts` | Heittojen säännöt ja kimmoheiton fysiikka |
| `src/vision.ts` | Näkölinjat, näkökentät, kohtaamiset ja sokaisut |
| `src/navHeight.ts`, `src/navGeometry.ts` | Korkeudet ja esteet nav-verkosta |
| `src/bvh.ts`, `src/sight3d.ts` | Säteenseuranta ja 3D-näkölinjat |
| `src/duel.ts`, `src/damage.ts`, `src/round.ts` | Kaksintaistelut, vahinko ja HP sekä kierroksen ratkaisu |
| `src/roundOdds.ts` | Kierroksen voittotodennäköisyys (Monte Carlo) |
| `src/playbook.ts`, `src/storage.ts` | Pelikirja, tallennus, vienti ja tuonti sekä jakolinkki |
| `tools/` | Tutkakuvien haku sekä nav-verkon, geometrian ja demojen muunnos (Python) |

## Lisätiedot

### Navigointiverkko

Tutkakuvan pikselimaski ei tiedä, onko este hypättävä laatikko vai seinä.
CS2:n oma navigointiverkko tietää: se kuvaa kävelykelpoiset alueet
korkeuksineen ja yhteydet vain sieltä, missä kulku on mahdollista. Sovellus
lataa verkon tiedostosta `public/navs/<kartta>.json`, jos se on olemassa, ja
käyttää sitä reititykseen, korkeuksiin ja 3D-näkölinjoihin. Tila näkyy
sivupalkin Kartta-osiossa.

Uuden kartan verkko tuotetaan awpy 2.x -kirjastolla (ei 3.x):

```bash
pip install "awpy<3"
awpy get navs                        # lataa jäsennetyt verkot ~/.awpy/navs/
python tools/nav2json.py --all       # muuntaa ne public/navs/-kansioon
```

Rajoitteet: hyppyjen aikasakko (~0,6 s) vaikuttaa reittivalintaan mutta ei
näytettyyn ajoitukseen. Nukelle ja Cachelle awpy ei tarjoa verkkoa, joten ne
käyttävät pikselimaskia ja 2D-näkölinjoja.

### 3D-näkölinjat ja karttageometria

Esteet tulevat jommastakummasta lähteestä:

1. **Arvio nav-verkosta (oletus, toimii heti).** Lattiat ovat nav-alueet
   korkeuksineen. Seinä syntyy nav-verkon reunalle siihen kohtaan, jossa
   tutkakuvan seinämaski näyttää seinää. Korkeampi alue reunan takana on
   koroke tai laatikko, ja matalampi alue on reunus, jonka yli näkee alas.
   Ikkunoita ja matalia seiniä nav-verkko ei tunne, joten ne ovat seiniä.
   Tulos on arvio, jota ei ole verrattu pelin oikeaan geometriaan.
2. **Oikea karttageometria (valinnainen).** Kun kartan törmäysgeometria on
   haettu, näkölinjat lasketaan sitä vasten, ja myös ikkunat ja kaiteet
   vaikuttavat. 3D-näkymä piirtää silloin kartan oikean geometrian.

Geometria puretaan pelin karttatiedostoista. Tarvitaan awpy 2.x ja Source 2
Viewerin komentorivityökalu (ValveResourceFormat, `Source2Viewer-CLI.exe`).
CS2:ta ei tarvitse asentaa: pelkät karttojen arkistot voi hakea Steamista
[DepotDownloaderilla](https://github.com/SteamRE/DepotDownloader) omalla
Steam-tunnuksella (CS2 on ilmainen). Tiedostolista on valmiina:

```bash
DepotDownloader -app 730 -os windows -filelist tools/cs2-maps-filelist.txt -dir C:/cs2-maps -username <steam-tunnus> -remember-password
python tools/vphys2tri.py --cs2 C:/cs2-maps --cli "<polku>/Source2Viewer-CLI.exe"
npm run tris           # rajaa geometrian public/tris/-kansioon
```

Jos CS2 on asennettu, `--cs2`-polkuna käy suoraan
`<Steam-kirjasto>/steamapps/common/Counter-Strike Global Offensive`.
awpy:n valmiiden kolmioverkkojen latauspalvelin vastaa nykyään 403; jos se
taas toimii, `awpy get tris` korvaa `vphys2tri.py`-vaiheen.

Kirjautuminen koskee vain sitä, joka hakee geometrian. Sovelluksen käyttäjä
ei tarvitse Steam-tunnusta. 3D-näkölinjat voi kytkeä pois Kartta-osiosta
vertailua varten.

### Kaksintaistelumalli

Kumpikin pelaaja alkaa ampua, kun on nähnyt vastustajan ja reagoinut
(tavallinen taso keskimäärin 0,25 s, taitava 0,2 s, aloittelija 0,33 s).
Laukauksia tulee aseen tulinopeuden mukaan. Osuman todennäköisyys laskee
etäisyyden, liikkeen ja pitkän sarjan rekyylin myötä, ja osa osumista menee
päähän. Vahinko lasketaan kohteen panssarin mukaan: kypärä suojaa päätä ja
liivi vartaloa. Esimerkiksi AK-47 tappaa yhdellä pääosumalla kypärän läpi,
M4A4 ei, ja AWP tappaa osumalla vartaloon. Veitsellä ei ammuta.

Kaksintaistelu alkaa sillä HP:lla, joka pelaajilla on, kun ensimmäinen
osapuoli huomaa toisen. Kohtaaminen, jossa pelaaja kaatui, lasketaan
täydellä pituudellaan, ja kaatuminen katkaisee hänen muut kohtaamisensa.
Aseiden arvot ovat likiarvoja, ja malli on suunnittelun apu, ei tarkka
pelisimulaatio.

### Vahinko ja HP

Jokaisella pelaajalla on kierroksen alussa 100 HP. Vahinkoa tulee kolmesta
lähteestä:

- **HE:** enintään 98 vahinkoa räjähdyskohdassa. Vahinko vähenee
  etäisyyden mukaan ja on käytännössä nolla noin 350 yksikön päässä. Liivi
  päästää läpi noin 57 % vahingosta. Seinä suojaa (3D-geometria tai
  seinämaski), savu ei. Myös omat pelaajat ottavat vahinkoa.
- **Molotov:** noin 40 HP/s niin kauan kuin pelaaja on tulessa. Panssari ei
  suojaa.
- **Kaksintaistelut:** edustavan toiston osumat. Voittaja jatkaa seuraavaan
  kohtaamiseen sillä HP:lla, joka hänelle jäi.

Arvot ovat likiarvoja CS2:n arvoista.

### Kierroksen ennusteen malli

Kierroksen ratkaisu näyttää yhden edustavan kulun, jossa jokainen
kaksintaistelu päättyy todennäköisimmin. Ennuste arpoo saman kierroksen 500
kertaa:

- Kohtaamiset lasketaan kerran tilanteesta, jossa kukaan ei kaadu.
- Kaikkien kohtaamisten laukaukset ammutaan aikajärjestyksessä yhteisellä
  HP:lla, ja HE- ja tulivahingot tulevat väliin omina hetkinään.
- Kaatunut ei ammu eikä heitä, eikä häneen ammuta, ja hänen kohtaamisensa
  päättyvät. Pelaaja, joka selviää yhdestä kaksintaistelusta heikentyneenä,
  on siis seuraavassa heikompi.
- Voittaja on joukkue, joka kaataa kaikki vastustajat ensin.

Rajoitus: liipaisimia, jotka odottavat kaatumista, ei arvota otoksittain,
koska kohtaamiset ovat kiinteät. Kaatumisen jälkeen alkavat reitit näkyvät
vain kierroksen ratkaisussa. Samalla syötteellä tulos on aina sama.

### Demon tuonti

CS2:n `.dem`-tiedostot ovat Source 2 -protobuf-muotoa, joita ei jäsennetä
selaimessa. Muunna demo ensin JSONiksi:

```bash
pip install demoparser2
python tools/dem2json.py ottelu.dem -o kierros.json --round 1 --hz 8
```

Tuo syntynyt JSON **Tuo demo** -napista. Sovellus vaihtaa kartan demon
mukaiseksi ja piirtää pelaajat neliöinä jälkiviivoineen. Demoa ei tallenneta
projektiin. Nopea kokeilu onnistuu tiedostolla
[public/sample-demo.json](public/sample-demo.json) (synteettinen
Mirage-esimerkki).

### Mallien tarkkuus

- **Ajoitus:** pelin nopeudet ja karttojen mittakaava (overview-datan
  scale). Kiihdytystä ja porrasnousuja ei mallinneta, joten ajat ovat hieman
  optimistisia.
- **Seinämaski:** tutkakuvan alfakanavasta. Sitä käytetään kartoilla ilman
  nav-verkkoa sekä nav-arvion seinien sijoittamiseen.
- **Kohtaamiset:** näytteet 0,25 s:n välein, ja siirtymähetket tarkennetaan
  noin 1 ms:n tarkkuuteen.
- **Kimmoheitto:** ylhäältä kuvattu 2D-malli. Se ei tunne matalia esteitä
  eikä kattojen yli kaartuvia lineuppeja, ja ilmalento ja maarullaus on
  niputettu yhdeksi vaimenevaksi liu'uksi. Lähtönopeus on ~750 u/s ja
  täysheiton kantama ~840 yksikköä.
- **Flash:** sokaisun raja-arvot (katsekulma ≤ 53° täysi, ≤ 72° 80 %,
  ≤ 101° puolet, selin 10 %; täysi teho 300 yksikköön, ei vaikutusta 2000
  yksikön jälkeen) perustuvat yhteisön mittauksiin, ja osittainen sokaisu
  lasketaan analyysissä täydeksi.
- **Näkökenttäkartiot:** 3D-kartion säteet kulkevat vaakasuoraan silmien ja
  kerrosta ylemmän pään korkeudella. Se ei siis näytä, että korokkeen
  takana samalla tasolla seisova jää piiloon, tai että alempana olevan
  lattian pelaajat näkyvät kaiteen yli. Nav-arviolla kartio ei koskaan ole
  2D-kartiota pidempi.

## Huomioita

Tutkakuvat on purettu pelin tiedostoista ja ne ovat Valve Corporationin
omaisuutta, joten ne eivät ole mukana repossa. `npm run maps` hakee ne
lähteestä [MurkyYT/cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons).
Myös `public/navs/`-kansion navigointiverkot (muunnettu awpy-kirjaston
aineistosta), haettava karttageometria (`public/tris/`, ei repossa) ja
karttojen mittakaavatiedot ovat peräisin pelin datasta. Projekti ei ole
Valven tukema eikä siihen sidoksissa, ja se on tarkoitettu henkilökohtaiseen
käyttöön. Kuvakaappauksessa näkyvä karttakuva on Valven omaisuutta.

Uusi kartta lisätään lisäämällä tutkakuvan lähde tiedostoon
`tools/fetch-maps.mjs` ja kartan mittakaavatiedot tiedostoon `src/maps.ts`.
