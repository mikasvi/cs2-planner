# CS2 Tactical Planner

![A T player and a CT player with computed routes, a smoke, a line of sight and the footstep radius on Mirage](docs/screenshot.png)

## In short (English)

A browser-based 2D tool for planning and simulating Counter-Strike 2 rounds:
place players on a map, give them routes and grenade throws, and play the round
back on a timeline. The user interface and the rest of this document are in
Finnish.

- **Stack:** React 18, TypeScript, HTML5 Canvas, Vite, Vitest; Python scripts
  for converting navigation meshes and match demos
- **Pathfinding:** A* and Dijkstra over a wall mask derived from the radar
  image, or over the game's navigation mesh
- **Simulation:** movement timing per weapon and stance, a 2D grenade bounce
  model, line-of-sight analysis with smoke occlusion, per-player field of
  view, and sync triggers (wait until a teammate arrives or a smoke lands)
- **Utility model:** grenade fuses and airbursts, flash blindness by view
  angle, distance and occlusion (affects who spots whom first), smokes
  extinguishing molotovs, warnings for routes through fire
- **3D view (prototype):** Three.js scene with extruded walls, player
  figures, volumetric smokes, fire and flashes; orbit, follow and
  first-person camera. Floor heights, stairs and stacked levels come from
  the nav mesh (barycentric interpolation, layer-aware lookup).
- **Duel model:** seeded Monte Carlo per contact (reaction time, fire
  rate, armor penetration, headshots, range, spray and movement
  inaccuracy, per-player skill and armor); shots rendered as tracers in
  2D and 3D
- **Round resolution:** deaths freeze the player, remove them from vision
  and utility, and fire triggers waiting on them; the round is re-simulated
  until deaths reach a fixed point (`src/round.ts`)
- **3D line of sight:** contacts and flashes are ray-traced eye to eye
  through a custom BVH, against occluders inferred from the nav mesh
  (floors, walls gated by the radar mask, boxes, ledges) or optional real
  map collision geometry Loaded lazily as a separate bundle
- **Editing:** undo/redo, zoom and pan, map annotations (text, arrows,
  areas, freehand) with optional visibility time windows
- **How it was made:** a personal project, developed with Claude Code as an AI
  coding assistant. I chose the features and directed the work iteratively.
- **Limitations:** the model is two-dimensional and ignores height differences

Radar images are not included in the repository. After `npm install`, run
`npm run maps` to download them, then `npm run dev`.

## Yleiskuvaus

Selainpohjainen 2D-työkalu Counter-Strike 2 -kierrosten suunnitteluun ja
simulointiin ylhäältä päin nähtävällä kartalla.

## Ominaisuudet (v0.2)

- Seitsemän karttaa oikeilla pelistä puretuilla tutkakuvilla: Mirage, Dust2,
  Inferno, Ancient, Anubis, Nuke ja Cache (CS2-versio). Nuke on valittavissa
  erikseen ylä- ja alakertana, koska sovellus ei mallinna korkeuseroja
- CT- ja T-pelaajien lisääminen kartalle
- Reittien piirtäminen pelaajille klikkaamalla
- Todelliset CS2-liikkumisnopeudet: pelaajan ase (veitsi 250 u/s … AWP 200 u/s)
  ja liikkumistapa reittiväleittäin (juoksu / kävely 52 % / kyykky 34 %)
- Odotusaika (pysähdys) mille tahansa reittipisteelle
- Juoksuäänen kuuluvuussäde (~1100 yksikköä) pelaajan ympärillä; näkyy vain
  kun pelaaja juoksee, sillä kävely ja kyykky ovat äänettömiä
- Utility-heitot reittipisteistä: savu (144 u, 20 s), molotov (7 s), flash ja
  HE. Heitto lähtee kun pelaaja saapuu pisteelle; simulaatio näyttää kranaatin
  lennon ja vaikutusalueen oikealla ajoituksella
- Kimmoheitto: 2D-fysiikkamalli, jossa kranaatti kimpoaa seinistä. Klikkaus
  antaa heittosuunnan, ja rata simuloidaan seinämaskia vasten (kimmoisuus,
  kitka, sytytysajat). Voima valittavissa (täysi/keski/pehmeä)
- Kohtaamis- ja näkyvyysanalyysi: punaiset näkölinjat CT–T-parien välillä,
  kohtaamisvälit aikajanassa ja klikattava kohtaamislista. Näkyvyys lasketaan
  tutkakuvasta johdetulla seinämaskilla, ja aktiiviset savut katkaisevat linjan
- Demojen tuonti: oikean CS2-ottelun pelaajaliikkeet kartalle. Demo jäsennetään
  erillisellä työkalulla (`tools/dem2json.py`) JSONiksi, jonka sovellus lukee ja
  toistaa aikajanalla oikeilla koordinaateilla
- Reittien automaattilaskenta: "Laske reitti" laskee kävelykelpoisen reitin
  viimeisestä pisteestä klikattuun kohtaan seiniä kiertäen
- Navigointiverkko: kartoille, joille on tuotu CS2:n oma nav-verkko
  (`public/navs/`, mukana Mirage/Dust2/Inferno/Ancient/Anubis), reititys
  huomioi laatikot, portaat ja hypyt – reitit kulkevat vain sieltä, missä
  pelissä oikeasti pääsee, ja hypyille annetaan aikasakko reittivalinnassa
- "Nopein reitti + heitto" (oletusheittotapa): klikkaa vain kohde, niin sovellus
  etsii koko kartalta aikaisimman heittopaikan (Dijkstra-etäisyyskenttä) – myös
  suoralta reitiltä poikkeavan sivuaskeleen päästä, jos heittolinja aukeaa sieltä
  aikaisemmin. Heittää nykypaikalta jos yltää (suora tai seinän ohi kimpoava),
  muuten juoksee juuri sen verran, että heitto kantaa. Yhdellä klikkauksella
  syntyy koko ajoitussimulaatio
- Reittipisteiden raahaus: tartu pisteeseen hiirellä ja vedä se uuteen paikkaan
  (mahdollinen heitto siirtyy pisteen mukana)
- Näkökentät (FOV): jokaisella pelaajalla on katsomissuunta ja ~106°:n
  näkökartio (CS2:n vaaka-FOV 16:9-näytöllä), jonka seinät ja savut
  katkaisevat. Liikkuessa pelaaja katsoo kulkusuuntaan; pisteessä seistessä
  suunnan voi kääntää raahaamalla valitun pisteen kahvaa (esim. kulman pito)
- Epäsymmetrinen kohtaamisanalyysi: jokaisesta kohtaamisesta kerrotaan, kumpi
  sai toisen näkökenttäänsä ensin ja kuinka paljon aikaisemmin (siirtymähetket
  tarkennetaan ~1 ms:n tarkkuuteen). Kartalla näkölinja on punainen, kun
  pelaajat näkevät toisensa, joukkueen värinen nuoli, kun vain toinen näkee,
  ja harmaa katkoviiva, kun kumpikaan ei katso toista kohti. Aikajanan
  merkit värittyvät ensin nähneen joukkueen mukaan
- Synkronointiliipaisimet: reittipisteestä voi lähteä vasta, kun toinen
  pelaaja saapuu pisteeseensä, heitto (esim. savu) laskeutuu tai kello on
  tietty aika, valinnaisella reaktioviiveellä. Liipaisimet ketjuuntuvat
  (C odottaa B:tä, joka odottaa A:ta); toisiaan odottavat liipaisimet
  (kehä) tunnistetaan ja ohitetaan varoituksen kera. Kartalla violetti
  katkoviiva näyttää, mitä pelaaja odottaa
- Aikajana: toisto, pysäytys, kelaus ja toistonopeus (0.5×–4×)
- Kumoa / tee uudelleen (Ctrl+Z / Ctrl+Y tai yläpalkin ↶ ↷) kaikille
  pelaaja- ja reittimuutoksille, 200 askelta; saman kentän peräkkäinen
  kirjoittaminen on yksi askel
- Zoom (100–800 %) ja panorointi: hiiren rulla zoomaa kursorin kohtaan,
  karttaa raahataan tyhjästä kohdasta tai hiiren keskinäppäimellä;
  näppäimet + / − / 0 ja kartan kulman napit
- Utilityjen realismi:
  - flash ja HE räjähtävät 1,6 s:n sytyttimellä, tarvittaessa ilmassa
  - flashin sokaisu riippuu katsesuunnasta, etäisyydestä ja näköyhteydestä
    (seinä tai savu suojaa; ohuen seinän yllä räjähtävä flash näkyy sen yli).
    Sokaistu pelaaja ei havaitse vastustajaa kohtaamisanalyysissä, ja
    Flashit-lista kertoo, ketkä kukin flash sokaisi – myös omat pelaajat
  - molotov sammuu savuun, savuun heitetty molotov ei syty, ja yli 2 s
    lentävä molotov räjähtää ilmassa ilman tulta
  - varoitus, jos reitti kulkee palavan molotovin läpi
- Kaksintaistelumalli: jokaiselle kohtaamiselle arvioitu voittaja,
  voittotodennäköisyys ja tappoaika. Malli huomioi reaktioajan, aseen
  tulinopeuden ja vahingon panssarin kanssa, pääosumat, etäisyyden,
  rekyylin ja sen, liikkuuko ampuja (juokseva ampuu epätarkasti). Laukaukset
  näkyvät luotiviivoina ja suuliekkeinä 2D- ja 3D-näkymässä, tapot ristinä
  kartalla ja merkkinä aikajanalla. Aseiden arvot ovat likiarvoja, ja malli
  on suunnittelun apu, ei tarkka pelisimulaatio
- Kaatuminen muuttaa kierrosta: kaatunut pysähtyy kaatumiskohtaansa, ei enää
  näe, näy eikä sokaistu, eikä heitä myöhempiä heittojaan. Häntä odottavat
  liipaisimet laukeavat kaatumishetkellä (liipaisin näyttää varoituksen).
  Koska kaatumiset muuttavat kohtaamisia ja kohtaamiset kaatumisia, kierros
  lasketaan uudelleen, kunnes kaatumiset vakiintuvat
- Pelaajakohtaiset kaksintaisteluasetukset: taitotaso (aloittelija,
  tavallinen, taitava: tarkkuus ja reaktioaika) ja panssari (liivi ja kypärä,
  pelkkä liivi, ei panssaria), esimerkiksi eco-kierroksen mallintamiseen
- 3D-näkymä (prototyyppi, Three.js): tutkakuva lattiana, seinät nostettuna
  seinämaskista, pelaajat figuureina katsomissuunnan mukaan, savut, tulet,
  välähdykset ja lentävät kranaatit sekä näkölinjat. Kamerana vapaa kierto,
  valitun pelaajan seuraaminen tai **pelaajan silmin** (CS2:n näkökenttä).
  Korkeudet tulevat nav-verkosta: lattiat ja portaat ovat oikeilla
  korkeuksillaan, pelaajat nousevat portaita reittiään pitkin, eivätkä
  päällekkäiset kerrokset (silta ja alikulku) sekoitu. Seinät ja näkölinjat
  ovat vielä tutkakuvasta johdettuja, ja muokkaus tehdään 2D-näkymässä
- Kartta-annotaatiot: teksti, nuoli, alue (ympyrä) ja vapaa kynäviiva
  kuudella värillä. Merkinnän voi siirtää raahaamalla, poistaa Deletellä ja
  rajata näkymään vain tiettynä aikavälinä (esim. "savu tähän" 10–20 s).
  Merkinnät tallentuvat projektiin ja kuuluvat kumoamishistoriaan
- Projektien tallennus selaimen localStorageen sekä vienti/tuonti JSON-tiedostoina

## Käynnistys

```bash
npm install
npm run maps   # hakee tutkakuvat public/maps/-kansioon (kerran)
npm run dev
```

Sovellus aukeaa osoitteessa http://localhost:5173.

## Testit

```bash
npm test
```

Vitest-testit kattavat aikataulutuksen ja katsomissuunnan (`src/sim.test.ts`),
synkronointiliipaisimet ketjuineen ja kehineen (`src/sync.test.ts`),
kumoamishistorian (`src/history.test.ts`), kartta-annotaatiot
(`src/annotations.test.ts`) sekä sytyttimet, sokaisun ja molotovit
(`src/utility.test.ts`) 3D-näkymän apufunktiot (`src/scene3d.test.ts`) nav-verkon korkeudet (`src/navHeight.test.ts`), säteenseuranta (`src/bvh.test.ts`), 3D-näkölinjat (`src/sight3d.test.ts`) nav-verkosta päätelty geometria (`src/navGeometry.test.ts`) kaksintaistelumalli (`src/duel.test.ts`) ja kierroksen ratkaisu kaatumisineen (`src/round.test.ts`)
sekä reitinhaun, näkölinjat, näkökartiot ja epäsymmetriset kohtaamiset
(`src/pathfind.test.ts`).

## Käyttö

1. Valitse kartta sivupalkista.
2. Paina **+ CT** tai **+ T** ja klikkaa karttaa sijoittaaksesi pelaajan.
3. Pelaajan sijoittamisen jälkeen reittitila on päällä: jokainen klikkaus
   lisää reittipisteen. Oikea klikkaus poistaa viimeisimmän pisteen ja
   **Esc** palauttaa valintatilaan. Olemassa olevan reittipisteen voi myös
   **raahata** hiirellä uuteen paikkaan (valinta- tai reittitilassa).
   Tyhjästä kohdasta raahaaminen panoroi karttaa (pelkkä klikkaus lisää
   pisteen kuten ennenkin), ja hiiren rulla zoomaa. Virheen voi perua
   **Ctrl+Z**:lla ja palauttaa **Ctrl+Y**:llä.
4. Valitse pelaajan ase (määrää maksiminopeuden) ja kullekin reittivälille
   liikkumistapa (juoksu, kävely tai kyykky) sivupalkin reittilistasta.
   Reittipisteille voi lisäksi asettaa odotusajan (esim. kulman pito).
   - **Katsomissuunta:** valitun reittipisteen vieressä on valkoinen kahva.
     Raahaa sitä kääntääksesi suunnan, johon pelaaja katsoo seistessään
     pisteessä. Täytetty kahva = käsin asetettu, ontto = automaattinen
     (tulosuunta). Sivupalkin ✕ palauttaa automaattisen suunnan.
   - **Lähtöehto (synkronointi):** reittipisteen rivin "lähtö"-valikosta
     valitaan, milloin pelaaja jatkaa pisteestä: heti, kellonaikana, kun
     toinen pelaaja saapuu pisteeseensä tai kun heitto laskeutuu. Odotus
     muuttuu tällöin viiveeksi liipaisusta. Rivillä näkyy liipaisu- ja
     lähtöhetki; myöhässä saapuva pelaaja jatkaa suoraan.
   - **Laske reitti:** manuaalisen piirron sijaan voit painaa "Laske reitti" ja
     klikata määränpään; reitti viimeisestä pisteestä sinne lasketaan
     automaattisesti seiniä kiertäen (A*-haku seinämaskin päällä).
   - **Merkinnät:** sivupalkin Merkinnät-osiosta valitaan työkalu (Teksti,
     Nuoli, Alue, Kynä) ja väri, ja piirretään kartalle: teksti klikkaamalla,
     muut raahaamalla. Tekstiä muokataan listassa. Valintatilassa merkintää
     voi siirtää raahaamalla, ja värinapista vaihtuu valitun merkinnän väri.
     "näkyy … – … s" rajaa merkinnän aikavälille (tyhjä = aina).
   - **3D-näkymä:** Kartta-osion **3D**-napista. Kameratila valitaan vierestä:
     vapaa kamera (vasen hiiri kääntää, oikea siirtää, rulla zoomaa), valitun
     seuraaminen tai valitun silmin. Aikajana toimii kuten 2D:ssä.
5. Lisää heitto painamalla utility-nappia (Savu/Molotov/Flash/HE) ja klikkaamalla
   kartalta. Heittotapa-valikossa on kaksi vaihtoehtoa, ja heiton poistat pisteen
   rivin ✕-napista.
   - **Nopein reitti + heitto** (oletus): klikkaa vain kohde. Sovellus etsii
     todellisen juoksumatkan mukaan aikaisimman pisteen, josta utility päätyy
     perille – tarvittaessa myös suoralta reitiltä poikkeavan sivuaskeleen
     päästä – ja reitittää pelaajan sinne. Heittää nykypaikalta jos kranaatti
     yltää (suora tai seinän ohi kimpoava). Yhdellä klikkauksella syntyy koko
     ajoitussimulaatio. Kimmoheitto voi laskeutua hieman kohteen ohi
     (toleranssin sisällä); suora heitto osuu tarkasti.
   - **Manuaali:** heitto lähtee valitsemastasi reittipisteestä (oletuksena
     viimeisestä) klikattuun kohteeseen. Rastita "Kimmoheitto" ja valitse voima,
     jos haluat kranaatin kimpoavan seinistä – silloin klikkaus antaa
     heittosuunnan.
6. Paina ▶ aikajanalta – pelaajat liikkuvat reittejään pitkin. Liukusäätimellä
   voi kelata mihin tahansa kierroksen hetkeen.

### Navigointiverkko (laatikot, portaat, hypyt)

Tutkakuvan pikselimaski ei tiedä, onko este hypättävä laatikko vai seinä.
CS2:n oma navigointiverkko (.nav) tietää: se kuvaa kävelykelpoiset alueet
korkeuksineen ja yhteydet vain sieltä, missä kulku on mahdollista. Sovellus
lataa verkon automaattisesti tiedostosta `public/navs/<kartta>.json`, jos se
on olemassa (mukana valmiiksi viidelle kartalle), ja käyttää sitä
reititykseen; muuten reititys tehdään pikselimaskilla. Tila näkyy
sivupalkin Kartta-osiossa.

Uuden kartan verkko tuotetaan awpy-kirjastolla:

```bash
pip install awpy
awpy get navs                        # lataa jäsennetyt verkot ~/.awpy/navs/
python tools/nav2json.py --all       # muuntaa ne public/navs/-kansioon
```

Rajoitteet: hyppyjen aikasakko (~0,6 s) vaikuttaa reittivalintaan mutta ei
vielä näytettyyn ajoitukseen; Nuke odottaa kerrosten z-käsittelyä ja Cachelle
awpy ei (vielä) tarjoa verkkoa – ne käyttävät pikselimaskia.

### 3D-näkölinjat

Näkölinjat, kohtaamiset ja flashien sokaisut lasketaan 3D:nä silmästä
silmään. Esteet tulevat jommastakummasta lähteestä:

1. **Arvio nav-verkosta (oletus, toimii heti).** Lattiat ovat nav-alueet
   korkeuksineen. Seinä syntyy nav-verkon reunalle siihen kohtaan, jossa
   tutkakuvan seinämaski näyttää seinää. Korkeampi alue reunan takana on
   koroke tai laatikko (este sen pinnan tasolle), ja matalampi alue on reunus
   (alas näkee). Ikkunoita ja matalia seiniä nav-verkko ei tunne, joten ne
   ovat seiniä. Tulos on arvio, jota ei ole verrattu pelin oikeaan
   geometriaan.
2. **Oikea karttageometria (valinnainen),** ks. alla.

Kun kartan törmäysgeometria (kolmioverkko) on haettu, näkölinjat,
kohtaamiset ja flashien sokaisut lasketaan 3D:nä silmästä silmään oikeaa
geometriaa vasten: korkeuserot, laatikot, ikkunat ja kaiteet vaikuttavat
siihen, kuka näkee kenet. Pelaajien korkeudet tulevat nav-verkosta.
3D-näkymä piirtää tällöin kartan oikean geometrian ja leikkaa katot pois
ylhäältä katsottaessa. Ilman geometriaa käytetään tutkakuvan seinämaskia.

awpy 2.x:n valmiiden kolmioverkkojen latauspalvelin vastaa nykyään 403, joten
geometria puretaan omasta CS2-asennuksesta. Tarvitaan awpy 2.x (`pip install
"awpy<3"`) ja Source 2 Viewerin komentorivityökalu (ValveResourceFormat,
`Source2Viewer-CLI.exe`):

```bash
python tools/vphys2tri.py --cs2 "<Steam-kirjasto>/steamapps/common/Counter-Strike Global Offensive" --cli "<polku>/Source2Viewer-CLI.exe"
npm run tris           # rajaa ne public/tris/-kansioon (tools/tri2bin.py)
```

Ilman CS2-asennusta pelkät karttojen arkistot (`game/csgo/maps/de_*.vpk`)
voi hakea Steamista [DepotDownloaderilla](https://github.com/SteamRE/DepotDownloader)
omalla Steam-tunnuksella (CS2 on ilmainen). Tiedostolista on valmiina:

```bash
DepotDownloader -app 730 -os windows -filelist tools/cs2-maps-filelist.txt -dir C:/cs2-maps -username <steam-tunnus> -remember-password
python tools/vphys2tri.py --cs2 C:/cs2-maps --cli "<polku>/Source2Viewer-CLI.exe"
npm run tris
```

Jos awpy:n lataus joskus taas toimii, `awpy get tris` korvaa
`vphys2tri.py`-vaiheen.

Tila näkyy Kartta-osiossa, ja 3D-näkölinjat voi kytkeä pois vertailua
varten. Säteenseuranta käyttää omaa BVH-puuta (`src/bvh.ts`).

### Demon tuonti

CS2:n `.dem`-tiedostot ovat Source 2 -protobuf-muotoa, joita ei jäsennetä
selaimessa. Muunna demo ensin JSONiksi mukana tulevalla työkalulla:

```bash
pip install demoparser2
python tools/dem2json.py ottelu.dem -o kierros.json --round 1 --hz 8
```

Tuo syntynyt JSON sovelluksen **Tuo demo** -napista. Sovellus vaihtaa kartan
demon mukaiseksi ja piirtää pelaajat neliöinä (jälkiviivalla) aikajanan
mukaan. Demoa ei tallenneta projektin mukana – se pidetään muistissa ja
tuodaan tarvittaessa uudelleen. Nopea kokeilu onnistuu tiedostolla
[public/sample-demo.json](public/sample-demo.json) (synteettinen Mirage-esimerkki).

Koordinaatit muunnetaan pelin maailmayksiköistä tutkakuvan pikseleiksi kartan
overview-datalla (posX/posY/scale), joten pelaajat osuvat oikeille paikoille.

Ajoitukset lasketaan pelin oikeista nopeuksista ja karttojen todellisesta
mittakaavasta (overview-datan scale, yksikköä/pikseli). Kiihdytystä tai
porrasnousuja ei mallinneta, joten ajat ovat hieman optimistisia mutta hyvin
lähellä pelin todellisia. Aikajanan pituus on vähintään 115 s eli
CS2-kierroksen pituus.

Näkyvyysanalyysi perustuu tutkakuvan läpinäkyvyyteen: pelattava alue on
kuvassa peittävää ja seinät läpinäkyviä, joten alfakanavasta saadaan
seinämaski näkölinjojen laskentaan. Maski ei tunne korkeuseroja (boostit,
parvekkeet, ikkunat), joten tulos on pohjapiirroksen mukainen likiarvo.
Kohtaamisvälit lasketaan 0,25 s:n näyttein.

Reittien automaattilaskenta käyttää samaa seinämaskia: A*-haku tehdään
karkealla ruudukolla (seiniä levennetään pelaajan levyisellä marginaalilla),
minkä jälkeen polku yksinkertaistetaan näkölinjoilla muutamaksi
reittipisteeksi. Se etsii lyhimmän pohjatason reitin – ei huomioi korkeuseroja
eikä "mieluisinta" kulkulinjaa. Sijoita pelaaja kävelykelpoiselle alueelle,
jotta laskenta lähtee puhtaasti liikkeelle.

Kimmoheitto käyttää samaa seinämaskia törmäyksiin. Kyseessä on ylhäältä
kuvattu 2D-malli, joka jättää korkeuden huomiotta: se ei tunne matalia
esteitä (joiden yli oikea kranaatti lentää) eikä kattojen yli kaartuvia
lineuppeja. Malli vastaa lattiatasolla kulkevia heittoja, jotka kimpoavat
täyskorkeista seinistä – esimerkiksi flashien kulmakimmokkeita käytävissä.
Ilmalento ja maarullaus on niputettu yhdeksi vaimenevaksi liu'uksi.

Heiton fysiikka on kalibroitu pelin arvoihin: lähtönopeus ~750 u/s (CS:n
kranaatin heittonopeus), ja kitka on säädetty niin, että täysheiton kokonais­
kantama on ~840 yksikköä (~2,1 s lentoaika) – realistinen vahva heitto.

## Huomioita

Tutkakuvat on purettu pelin tiedostoista ja ne ovat Valve Corporationin
omaisuutta, joten ne eivät ole mukana repossa. `npm run maps` hakee ne
lähteestä [MurkyYT/cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons).
Myös `public/navs/`-kansion navigointiverkot (muunnettu awpy-kirjaston
aineistosta), haettava karttageometria (`public/tris/`, ei repossa) ja karttojen mittakaavatiedot ovat peräisin pelin datasta.
Projekti ei ole Valven tukema eikä siihen sidoksissa, ja se on tarkoitettu
henkilökohtaiseen käyttöön. Kuvakaappauksessa näkyvä karttakuva on Valven
omaisuutta.

Utilitymalli on likiarvo. Flashin sokaisun raja-arvot (katsekulma ≤ 53° täysi,
≤ 72° 80 %, ≤ 101° puolet, selin 10 %; täysi teho 300 yksikköön, ei vaikutusta
2000 yksikön jälkeen) perustuvat yhteisön mittauksiin, ja osittainen sokaisu
lasketaan analyysissä täydeksi. HE:n vahinkoa ei vielä mallinneta.

Uusi kartta lisätään lataamalla tutkakuva `public/maps/`-kansioon, lisäämällä
se tiedostoon `tools/fetch-maps.mjs` ja sen mittakaavatiedot tiedostoon
`src/maps.ts`.

Jatkokehitysideat on kirjattu tiedostoon [SUUNNITELMA.md](SUUNNITELMA.md).
