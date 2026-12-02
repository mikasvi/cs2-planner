// Hakee tutkakuvat public/maps/-kansioon. Kuvat ovat Valve Corporationin
// omaisuutta, joten niitä ei pidetä tässä repossa.
//
//   npm run maps              hakee puuttuvat kuvat
//   npm run maps -- --force   hakee kaikki uudelleen
import { access, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const BASE = 'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/images/radars';
const OUT = new URL('../public/maps/', import.meta.url);
const MAPS = ['mirage', 'dust2', 'inferno', 'ancient', 'anubis', 'nuke', 'nuke_lower', 'cache'];
const PNG_SIGNATURE = '89504e470d0a1a0a';

const force = process.argv.includes('--force');
await mkdir(OUT, { recursive: true });

let failed = 0;
for (const map of MAPS) {
  const file = `de_${map}.png`;
  const target = new URL(file, OUT);
  if (!force && (await access(target).then(() => true, () => false))) {
    console.log(`ohitetaan ${file} (on jo olemassa)`);
    continue;
  }
  try {
    const res = await fetch(`${BASE}/de_${map}_radar_psd.png`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = Buffer.from(await res.arrayBuffer());
    if (data.subarray(0, 8).toString('hex') !== PNG_SIGNATURE) throw new Error('vastaus ei ole PNG-kuva');
    await writeFile(target, data);
    console.log(`haettu ${file}`);
  } catch (e) {
    failed++;
    console.error(`virhe ${file}: ${e.message}`);
  }
}

if (failed > 0) {
  console.error(`${failed} kuvaa jäi hakematta, kansio: ${fileURLToPath(OUT)}`);
  process.exitCode = 1;
}
