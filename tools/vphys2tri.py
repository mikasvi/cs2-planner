#!/usr/bin/env python3
"""Tekee awpy-yhteensopivat kolmioverkot (.tri) omasta CS2-asennuksesta.

awpy:n valmiiden kolmioverkkojen latauspalvelin ei enää vastaa (403), joten
geometria puretaan suoraan pelin kartta-arkistoista:

  0. (Ilman CS2-asennusta) DepotDownloader hakee Steamista vain karttojen
     arkistot, ks. tools/cs2-maps-filelist.txt ja README.
  1. Source 2 Viewer -komentorivityökalu (ValveResourceFormat,
     Source2Viewer-CLI.exe) purkaa kartan törmäysmallin
     (maps/<kartta>/world_physics*) tekstimuotoiseksi .vphys-tiedostoksi.
  2. awpy 2.x:n VphysParser muuntaa sen .tri-tiedostoksi ~/.awpy/tris/.
  3. `npm run tris` (tools/tri2bin.py) rajaa ne sovellukseen public/tris/.

Käyttö:
    python tools/vphys2tri.py --cs2 "D:/SteamLibrary/steamapps/common/Counter-Strike Global Offensive" \\
        --cli "C:/tools/Source2Viewer-CLI.exe"
    python tools/vphys2tri.py --cs2 C:/cs2-maps --cli C:/tools/Source2Viewer-CLI.exe   # DepotDownloaderin kansio
    python tools/vphys2tri.py --vphys-dir purettu/     # jo puretut .vphys-tiedostot

Purettu geometria on Valven omaisuutta: se jää paikalliselle koneelle eikä
päädy repoon.
"""
import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

# samat kartat kuin tools/tri2bin.py:ssä
GAME_MAPS = ["de_mirage", "de_dust2", "de_inferno", "de_ancient", "de_anubis"]
AWPY_TRIS = Path.home() / ".awpy" / "tris"


def convert_vphys(vphys: Path, out: Path) -> int:
    from awpy.visibility import VphysParser  # awpy 2.x

    parser = VphysParser(vphys)
    out.parent.mkdir(parents=True, exist_ok=True)
    parser.to_tri(out)
    return len(parser.triangles)


def extract(cli: Path, cs2: Path, game_map: str, work: Path) -> Path | None:
    vpk = cs2 / "game" / "csgo" / "maps" / f"{game_map}.vpk"
    if not vpk.exists():
        print(f"{game_map}: arkistoa ei löydy ({vpk})", file=sys.stderr)
        return None
    out_dir = work / game_map
    # --vpk_filepath vertaa polun alkuun: purkaa sekä world_physics.vmdl_c:n että .vphys_c:n
    cmd = [
        str(cli), "-i", str(vpk), "-o", str(out_dir), "-d",
        "--vpk_filepath", f"maps/{game_map}/world_physics",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    found = sorted(out_dir.rglob("*.vphys"))
    if not found:
        print(f"{game_map}: .vphys-tiedostoa ei syntynyt (koodi {res.returncode})\n{res.stdout[-800:]}{res.stderr[-800:]}\n"
              f"Arkiston tiedostot näkee komennolla: \"{cli}\" -i \"{vpk}\" --vpk_list",
              file=sys.stderr)
        return None
    return found[0]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--cs2", type=Path, help="CS2:n asennuskansio (Counter-Strike Global Offensive)")
    ap.add_argument("--cli", type=Path, help="Source2Viewer-CLI.exe:n polku")
    ap.add_argument("--vphys-dir", type=Path, help="kansio, jossa on jo puretut <kartta>*.vphys-tiedostot")
    ap.add_argument("-o", "--out", type=Path, default=AWPY_TRIS, help=f"kohdekansio (oletus {AWPY_TRIS})")
    args = ap.parse_args()

    failed = 0
    if args.vphys_dir:
        for game_map in GAME_MAPS:
            cands = sorted(args.vphys_dir.rglob(f"*{game_map}*/**/*.vphys")) + sorted(args.vphys_dir.glob(f"{game_map}*.vphys"))
            if not cands:
                print(f"{game_map}: ei .vphys-tiedostoa kansiossa {args.vphys_dir}", file=sys.stderr)
                failed += 1
                continue
            n = convert_vphys(cands[0], args.out / f"{game_map}.tri")
            print(f"{game_map}: {n} kolmiota -> {args.out / f'{game_map}.tri'}")
        return 1 if failed else 0

    if not args.cs2 or not args.cli:
        ap.error("anna --cs2 ja --cli (tai --vphys-dir)")
    if not args.cli.exists():
        ap.error(f"Source2Viewer-CLI:tä ei löydy: {args.cli}")
    work = Path(tempfile.mkdtemp(prefix="vphys_"))
    try:
        for game_map in GAME_MAPS:
            vphys = extract(args.cli, args.cs2, game_map, work)
            if not vphys:
                failed += 1
                continue
            n = convert_vphys(vphys, args.out / f"{game_map}.tri")
            print(f"{game_map}: {n} kolmiota -> {args.out / f'{game_map}.tri'}")
    finally:
        shutil.rmtree(work, ignore_errors=True)
    if not failed:
        print("Valmis. Aja seuraavaksi: npm run tris")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
