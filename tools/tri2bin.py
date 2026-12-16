#!/usr/bin/env python3
"""Muuntaa awpy:n kolmioverkot (.tri) sovelluksen 3D-geometriaksi.

Kolmioverkko on kartan törmäysgeometria: seinät, lattiat, laatikot ja
katot kolmioina. Sovellus käyttää sitä 3D-näkymässä ja näkölinjoissa
(säteenseuranta silmien korkeudelta). Geometria on johdettu Valven
karttatiedostoista, joten sitä ei pidetä repossa (public/tris/ on
gitignoressa).

Asennus:
    pip install awpy
    awpy get tris          # lataa kolmioverkot ~/.awpy/tris/

Käyttö:
    python tools/tri2bin.py --all
    python tools/tri2bin.py ~/.awpy/tris/de_mirage.tri -o public/tris/mirage.tri --map mirage

Tiedostomuoto (sisään ja ulos): float32 little-endian, 9 lukua kolmiota
kohden (x, y, z kolmelle kärjelle) pelin maailmayksiköissä. Ulos jäävät
vain tutkakuvan alueelle osuvat, ei-surkastuneet kolmiot.
"""
import argparse
import math
import struct
import sys
from array import array
from pathlib import Path

# sovelluksen kartta-id -> (pelin karttanimi, posX, posY, yksiköitä/pikseli)
# samat arvot kuin src/maps.ts:ssä; tutkakuva on 1024 x 1024 px
MAPS = {
    "mirage": ("de_mirage", -3230, 1713, 5.0),
    "dust2": ("de_dust2", -2476, 3239, 4.4),
    "inferno": ("de_inferno", -2087, 3870, 4.9),
    "ancient": ("de_ancient", -2953, 2164, 5.0),
    "anubis": ("de_anubis", -2796, 3328, 5.22),
}
RADAR_PX = 1024
# tutkakuvan reunan yli otettava marginaali (yksikköä), ettei reunaseiniä katkea
MARGIN_UNITS = 256
# tätä pienemmät kolmiot (pinta-ala, yksikköä²) jätetään pois
MIN_AREA = 0.5

AWPY_TRIS = Path.home() / ".awpy" / "tris"
ROOT = Path(__file__).resolve().parent.parent


def convert(src: Path, dst: Path, map_id: str) -> tuple[int, int]:
    _, pos_x, pos_y, upp = MAPS[map_id]
    x0 = pos_x - MARGIN_UNITS
    x1 = pos_x + RADAR_PX * upp + MARGIN_UNITS
    y1 = pos_y + MARGIN_UNITS
    y0 = pos_y - RADAR_PX * upp - MARGIN_UNITS

    data = array("f")
    raw = src.read_bytes()
    if len(raw) % 36 != 0:
        raise ValueError(f"{src}: koko {len(raw)} ei ole 36 tavun monikerta")
    data.frombytes(raw)
    if sys.byteorder != "little":
        data.byteswap()

    out = array("f")
    total = len(data) // 9
    for i in range(total):
        t = data[i * 9:(i + 1) * 9]
        cx = (t[0] + t[3] + t[6]) / 3
        cy = (t[1] + t[4] + t[7]) / 3
        if not (x0 <= cx <= x1 and y0 <= cy <= y1):
            continue
        ux, uy, uz = t[3] - t[0], t[4] - t[1], t[5] - t[2]
        vx, vy, vz = t[6] - t[0], t[7] - t[1], t[8] - t[2]
        nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        if 0.5 * math.sqrt(nx * nx + ny * ny + nz * nz) < MIN_AREA:
            continue
        out.extend(t)

    if sys.byteorder != "little":
        out.byteswap()
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(out.tobytes())
    return total, len(out) // 9


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input", nargs="?", help="awpy:n .tri-tiedosto")
    ap.add_argument("-o", "--out", help="kohdetiedosto")
    ap.add_argument("--map", choices=sorted(MAPS), help="sovelluksen kartta-id (rajaukseen)")
    ap.add_argument("--all", action="store_true",
                    help=f"muunna kaikki tuetut kartat {AWPY_TRIS} -> public/tris/")
    args = ap.parse_args()

    jobs: list[tuple[Path, Path, str]] = []
    if args.all:
        for map_id, (game_name, *_rest) in MAPS.items():
            jobs.append((AWPY_TRIS / f"{game_name}.tri", ROOT / "public" / "tris" / f"{map_id}.tri", map_id))
    elif args.input and args.out and args.map:
        jobs.append((Path(args.input), Path(args.out), args.map))
    else:
        ap.error("anna --all tai input, --out ja --map")

    failed = 0
    for src, dst, map_id in jobs:
        if not src.exists():
            print(f"puuttuu: {src} (aja ensin: awpy get tris)", file=sys.stderr)
            failed += 1
            continue
        total, kept = convert(src, dst, map_id)
        print(f"{map_id}: {kept}/{total} kolmiota -> {dst} ({dst.stat().st_size / 1e6:.1f} MB)")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
