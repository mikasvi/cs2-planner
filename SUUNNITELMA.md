# CS2 Tactical Planner – projektisuunnitelma

## Tavoite

Rakennetaan selainpohjainen 2D-sovellus, jolla voidaan suunnitella ja simuloida
Counter-Strike 2 -kierroksia ylhäältä päin nähtävällä kartalla. Sovelluksen
avulla käyttäjä voi luoda omia taktiikoita, testata ajoituksia (timings) ja
analysoida pelaajien liikkeitä.

## Pääominaisuudet

- Valittavissa CS2-kartat (esim. Mirage, Inferno, Dust2)
- Pelaajat näkyvät kartalla pisteinä (CT ja T)
- Pelaajille voidaan määrittää omat reitit kartalla
- Simulaatio näyttää pelaajien liikkeet reaaliajassa
- Aikajana mahdollistaa simulaation käynnistämisen, pysäyttämisen ja kelauksen
- Pelaajille voidaan lisätä tapahtumia, kuten pysähtyminen, kulman pitäminen
  tai kranaatin heitto
- Projektit voidaan tallentaa ja avata myöhemmin

## Käyttötarkoitus

- Harjoitella hyökkäys- ja puolustustaktiikoita
- Vertailla eri reittien ajoituksia
- Suunnitella rotaatioita
- Analysoida, milloin joukkueet kohtaavat toisensa
- Harjoitella utilityn ajoitusta

## Tekninen toteutus

**Frontend:** React, TypeScript, HTML5 Canvas (kartan ja animaatioiden
piirtämiseen)

**Backend (myöhemmin tarvittaessa):** Node.js + Express, projektien tallennus
tietokantaan tai JSON-tiedostoihin

## Vaiheistus

Ensimmäinen versio pidetään yksinkertaisena: näytetään kartta, lisätään
pelaajat, määritetään reitit ja animoidaan heidän liikkeensä aikajanan avulla.
Kun tämä toimii luotettavasti, uudet ominaisuudet on helpompi lisätä.

- [x] **v0.1:** kartta, pelaajat, reitit, aikajana-animaatio, tallennus
      (localStorage + JSON-vienti/tuonti), pysähdykset reittipisteissä
- [x] **v0.2:** oikeat tutkakuvat karttapohjiksi (pelistä puretut, oikea
      mittakaava) sekä todelliset liikkumisnopeudet (ase + juoksu/kävely/kyykky)
- [x] **v0.3:** juoksuäänen kuuluvuussäde pelaajien ympärille (piirtyy vain
      juostessa; kävely ja kyykky äänettömiä)
- [x] **v0.4:** utility-heitot reittipisteistä (savu/molotov/flash/HE);
      lentoaika etäisyydestä, vaikutusalue ja kesto kartalla
- [x] **v0.5:** kohtaamis- ja näkyvyysanalyysi: seinämaski tutkakuvan
      alfakanavasta, näkölinjat kartalle, kohtaamisvälit aikajanaan ja
      listaan; savut katkaisevat näkölinjan
- [x] **v0.6:** lisää kartat: Ancient, Anubis, Nuke (ylä- ja alakerta
      erikseen) ja Cache (CS2-versio)
- [x] **v0.7:** kimmoheitot – 2D-fysiikkamalli kranaateille (kimpoaa
      seinämaskista, kimmoisuus/kitka/sytytysajat, voima valittavissa).
      Pohjapiirrostason likiarvo; ei korkeutta eikä kaariheittoja
- [x] **v0.8:** CS2-demojen tuonti – erillinen jäsennystyökalu
      (tools/dem2json.py, demoparser2) tuottaa JSONin, jonka sovellus toistaa
      oikeilla koordinaateilla (maailma→pikseli overview-datalla)
- [x] **v0.9:** reittien automaattilaskenta – A* seinämaskin päällä,
      polku yksinkertaistetaan näkölinjoilla reittipisteiksi
- [x] **v0.10:** "Reitti + heitto" – yhdistetty toiminto, joka reitittää
      pelaajan heittopaikkaan ja lisää utility-heiton kohteeseen yhdellä
      toiminnolla (ajoitussimulaatiot)
- [x] **v0.11:** "Heitä heti kun näet" – klikkaa vain kohde; pelaaja
      reititetään sitä kohti ja heittää aikaisimmasta pisteestä, josta
      kohteeseen on näköyhteys (nopein ajoitus utilityn saamiseksi paikkaan)
- [x] **v0.12:** "Kimmo kohteeseen" – käänteinen kimmohaku: klikkaa kohde,
      sovellus kokeilee kaikki lähtösuunnat + voimat ja valitsee kimmokkeen,
      joka vie kranaatin seinän taakse kohteeseen
- [x] **v0.13:** "Juokse & heitä kauas" – jos heitto ei yllä nykypaikalta
      (kantama rajallinen), pelaaja reititetään lähemmäs ja heittää
      aikaisimmasta pisteestä, josta kranaatti kantaa perille
- [x] **v0.13.1:** heiton fysiikka kalibroitu realistiseksi: lähtönopeus
      750 u/s (CS:n arvo), täysheiton kantama ~840 yksikköä (aiempi ~2557
      oli epärealistisen pitkä)
- [x] **v0.14:** "Nopein reitti + heitto" tehty oletusheittotavaksi ja
      nimetty selkeästi: yksi klikkaus kohteeseen → nopein reitti + heittopaikka
      josta utility päätyy perille
- [x] **v0.15:** reittipisteiden raahaus hiirellä (tartu pisteeseen ja vedä);
      mahdollinen heitto siirtyy pisteen mukana
- [x] **v0.16:** siivous – karsittu päällekkäiset heittotavat (poistettu
      "Kimmo kohteeseen", "Heitä heti kun näet", "Reitti + heitto"; jäljellä
      "Nopein reitti + heitto" ja "Manuaali"), korjattu raahauksen jumiutuva
      grabbedRef ja piilotettu Kimmoheitto-kytkin automaattitilassa
- [x] **v0.17:** "Nopein reitti + heitto" etsii heittopaikan koko kartalta
      Dijkstra-etäisyyskentällä juoksumatkan mukaisessa järjestyksessä –
      löytää myös suoralta reitiltä poikkeavan sivuaskeleen, josta heitto
      aukeaa aikaisemmin
- [x] **v0.17.1:** korjaus – tarkasti kohteeseen osuva heitto voittaa aina
      epätarkan: nykypaikan kimmoke ei enää ohita muutaman askeleen päästä
      löytyvää suoraa heittoa (heitto ei mene "seinään" kun kohde näkyvissä)
- [x] **v0.18:** CS2:n navigointiverkko reitityksen pohjaksi (laatikot,
      portaat, hypyt): tools/nav2json.py (awpy) + public/navs/ + src/nav.ts;
      hyppysakko reittivalintaan, polut yksinkertaistetaan nav-alueiden
      unionia vasten. Mukana Mirage/Dust2/Inferno/Ancient/Anubis
- [x] **v0.19:** näkökentät (FOV) – katsomissuunta pelaajille (liikkuessa
      kulkusuunta, pisteessä seistessä raahattava kahva) ja ~106°:n
      näkökartio, jonka seinät ja savut katkaisevat. Kohtaamisanalyysi on
      vielä symmetrinen (360°)
- [x] **v0.20:** epäsymmetrinen kohtaamisanalyysi – kumpi näkee ensin ja
      kuinka paljon aikaisemmin (FOV huomioiden); siirtymät tarkennetaan
      puolitushaulla, tulos kohtaamislistassa, aikajanalla ja kartalla
- [x] **v0.21:** synkronointiliipaisimet – reittipisteen lähtöehto: toisen
      pelaajan saapuminen, heiton laskeutuminen tai kellonaika (+ viive);
      ketjut ratkaistaan, kehät tunnistetaan ja ohitetaan
- [x] **v0.22:** kumoa / tee uudelleen (Ctrl+Z / Ctrl+Y, 200 askelta,
      saman kentän kirjoitus yhdistetään) sekä zoom ja panorointi (rulla
      kursorin kohtaan, raahaus, + / − / 0)
- [x] **v0.23:** kartta-annotaatiot – teksti, nuoli, alue ja kynä, värit,
      siirto raahaamalla, Delete, näkyvyysaikaväli; tallentuvat projektiin
      ja kuuluvat kumoamishistoriaan
- [x] **v0.24:** utilityjen realismi – flashin/HE:n sytytin ja ilmaräjähdys,
      flashin sokaisu katsesuunnan, etäisyyden ja näköyhteyden mukaan
      (vaikuttaa kohtaamisanalyysiin, Flashit-lista), molotovin sammuminen
      savuun ja ilmaräjähdys, varoitus reitistä tulen läpi
- [x] **v0.25:** 3D-näkymän prototyyppi (Three.js, laiskasti ladattu): seinät
      maskista, figuurit, utilityt, näkölinjat; vapaa / seuraava / pelaajan
      silmin -kamera
- [x] **v0.26:** 3D vaihe 2 – korkeudet nav-verkosta: porrastettu lattia,
      pelaajat ja utilityt oikealla korkeudella, kerrokset eivät sekoitu
- [x] **v0.27:** 3D vaihe 3 – karttageometria (awpy:n kolmioverkko, `npm run tris`)
      ja 3D-näkölinjat BVH-säteenseurannalla: kohtaamiset ja flashit silmästä
      silmään, 3D-näkymässä oikea geometria ja kattojen leikkaus
- [x] Ilman CS2:ta: likimääräinen geometria nav-verkosta (+ seinämaski) oletuksena;
      awpy:n latauspalvelin 403 → tools/vphys2tri.py purkaa geometrian omasta CS2:sta
- [ ] Varmista 3D-näkölinjat oikealla geometrialla (näkymättömät clip-seinät?) ja
      vertaa nav-arviota siihen
- [x] Näkökenttäkartiot (2D-kartta) 3D-geometriasta (v0.32)
- [x] **v0.28:** 3D vaihe 4 – kaksintaistelumalli (reaktioaika, tulinopeus,
      panssari, pääosumat, etäisyys, rekyyli, liike) ja laukaukset 2D/3D:ssä;
      kaatunut ei ammu muissa kohtaamisissa
- [x] **v0.29:** kaatunut pysähtyy, ei näe, näy eikä heitä; liipaisimet
      laukeavat kaatumiseen; kierros ratkaistaan kiintopisteeseen;
      pelaajakohtainen taitotaso ja panssari
- [x] **v0.30:** HP kulkee kierroksen läpi: HE:n vahinko (etäisyys, panssari,
      seinät), molotovin tuli ja kaksintaistelujen osumat; kaatuminen mistä
      tahansa syystä; HP näkyviin 2D/3D-näkymään ja listoihin
- [x] **v0.31:** pelikirja: puoli, tagit ja muistiinpanot; suodatus ja haku;
      monistus; koko pelikirjan vienti ja tuonti ilman ylikirjoitusta;
      jakolinkki (pakattu taktiikka osoitteen #-osassa, ei palvelinta)
- [x] **v0.32:** kierroksen voittotodennäköisyys Monte Carlolla (kaksintaistelut
      samanaikaisesti yhteisellä HP:lla, HE ja tuli välissä); selviytyminen ja
      tapot pelaajittain; ennuste pelikirjan kortissa; näkökenttäkartiot
      3D-geometriasta (vain pystypinnat, kaksi säteen korkeutta)
- [ ] Kierroksen ennuste myös kaatumiseen reagoivilla liipaisimilla
- [ ] Jaettu pelikirja tiimille (vaatii backendin ja kirjautumisen)
- [ ] Yhteistyötila (usea käyttäjä suunnittelee samanaikaisesti; vaatii
      backendin)
