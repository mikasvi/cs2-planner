#!/usr/bin/env python3
"""Muuntaa CS2:n navigointiverkon (.nav / awpy-JSON) sovelluksen nav-JSONiksi.

Navigointiverkko kuvaa kävelykelpoiset alueet korkeustietoineen ja yhteydet
vain siellä, missä kulku on mahdollista (laatikot, portaat, pudotukset).
Sovellus käyttää sitä reititykseen pikselimaskin sijaan.

Asennus:
    pip install awpy
    awpy get navs          # lataa valmiiksi jäsennetyt verkot ~/.awpy/navs/

Käyttö:
    python nav2json.py --all             # muuntaa kaikki tuetut kartat public/navs/-kansioon
    python nav2json.py de_mirage.json -o ../public/navs/mirage.json
    python nav2json.py de_mirage.nav -o ../public/navs/mirage.json
"""
import argparse
import json
import sys
from pathlib import Path

# sovelluksen kartta-id <- pelin karttanimi
MAPS = {
    "mirage": "de_mirage",
    "dust2": "de_dust2",
    "inferno": "de_inferno",
    "ancient": "de_ancient",
    "anubis": "de_anubis",
    # nuke ja cache: kerros-/saatavuusrajoitteet, ks. README
}

AWPY_NAVS = Path.home() / ".awpy" / "navs"


def convert_awpy_json(data: dict) -> list:
    areas = data.get("areas", {})
    out = []
    for a in areas.values():
        out.append({
            "id": a["area_id"],
            "points": [[c["x"], c["y"], c["z"]] for c in a["corners"]],
            "connections": list(a.get("connections", [])),
        })
    return out


def convert_nav_file(path: Path) -> list:
    try:
        from awpy.nav import Nav
    except ImportError:
        print("Virhe: awpy puuttuu. Asenna: pip install awpy", file=sys.stderr)
        raise SystemExit(1)
    nav = Nav(str(path))
    out = []
    for area in nav.areas.values():
        corners = [[c.x, c.y, c.z] for c in area.corners]
        out.append({
            "id": area.area_id,
            "points": corners,
            "connections": list(area.connections),
        })
    return out


def write_out(map_name: str, areas: list, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"map": map_name, "areas": areas}, f)
    print(f"{out_path}: {len(areas)} aluetta")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("input", nargs="?", help=".nav- tai awpy-JSON-tiedosto")
    ap.add_argument("-o", "--out", help="kohdetiedosto")
    ap.add_argument("--all", action="store_true",
                    help="muunna kaikki tuetut kartat ~/.awpy/navs -> public/navs")
    args = ap.parse_args()

    if args.all:
        navs_out = Path(__file__).resolve().parent.parent / "public" / "navs"
        for app_id, game_name in MAPS.items():
            src = AWPY_NAVS / f"{game_name}.json"
            if not src.exists():
                print(f"ohitetaan {game_name}: ei tiedostoa {src}", file=sys.stderr)
                continue
            with open(src, encoding="utf-8") as f:
                data = json.load(f)
            write_out(game_name, convert_awpy_json(data), navs_out / f"{app_id}.json")
        return 0

    if not args.input:
        ap.print_help()
        return 1
    src = Path(args.input)
    out = Path(args.out) if args.out else src.with_suffix(".app.json")
    if src.suffix == ".nav":
        areas = convert_nav_file(src)
    else:
        with open(src, encoding="utf-8") as f:
            areas = convert_awpy_json(json.load(f))
    write_out(src.stem, areas, out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
