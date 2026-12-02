#!/usr/bin/env python3
"""Muuntaa CS2 .dem -tiedoston CS2 Tactical Plannerin demo-JSONiksi.

CS2:n .dem-tiedostot ovat Source 2 -protobuf-muotoa, joita ei jäsennetä
selaimessa. Tämä skripti purkaa pelaajien sijainnit vakiotyökalulla
(demoparser2, Rust-ydin) ja kirjoittaa sovelluksen ymmärtämän JSONin.

Asennus:
    pip install demoparser2

Käyttö:
    python dem2json.py ottelu.dem -o kierros.json --round 1 --hz 8

Tuo syntynyt JSON sovelluksen "Tuo demo" -napista.
"""
import argparse
import json
import sys


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("demo", help="polku .dem-tiedostoon")
    ap.add_argument("-o", "--out", default="kierros.json")
    ap.add_argument("--round", type=int, default=1, help="kierroksen numero (1-alkuinen)")
    ap.add_argument("--hz", type=float, default=8.0, help="näytteenottotaajuus (näytettä/s)")
    ap.add_argument("--tickrate", type=int, default=64, help="demon tickrate (CS2: yleensä 64)")
    args = ap.parse_args()

    try:
        from demoparser2 import DemoParser
    except ImportError:
        print("Virhe: demoparser2 puuttuu. Asenna: pip install demoparser2", file=sys.stderr)
        return 1

    parser = DemoParser(args.demo)

    # kartan nimi otsakkeesta
    try:
        header = parser.parse_header()
        map_name = header.get("map_name", "de_unknown")
    except Exception:
        map_name = "de_unknown"

    tickrate = args.tickrate

    # kierroksen alku- ja lopputick tapahtumista
    def event_ticks(name: str) -> list:
        try:
            df = parser.parse_event(name)
            return sorted(int(t) for t in df["tick"].tolist())
        except Exception:
            return []

    starts = event_ticks("round_freeze_end") or event_ticks("round_start")
    ends = event_ticks("round_end")

    if not starts:
        print("Virhe: kierrostapahtumia ei löytynyt demosta.", file=sys.stderr)
        return 1
    idx = args.round - 1
    if idx < 0 or idx >= len(starts):
        print(f"Virhe: kierrosta {args.round} ei ole (löytyi {len(starts)} kierrosta).", file=sys.stderr)
        return 1

    t_start = starts[idx]
    later_ends = [e for e in ends if e > t_start]
    t_end = later_ends[0] if later_ends else t_start + int(tickrate * 115)

    # näytteenotto: poimi tickit halutulla taajuudella
    step = max(1, round(tickrate / args.hz))
    ticks = list(range(t_start, t_end + 1, step))

    df = parser.parse_ticks(["X", "Y", "team_name"], ticks=ticks)

    # ryhmittele pelaajittain
    tracks: dict = {}
    for row in df.itertuples(index=False):
        name = getattr(row, "name", None)
        if name is None:
            continue
        team_raw = str(getattr(row, "team_name", "CT"))
        x = getattr(row, "X", None)
        y = getattr(row, "Y", None)
        tick = int(getattr(row, "tick"))
        if x is None or y is None:
            continue
        key = str(name)
        tr = tracks.setdefault(key, {"team": team_raw, "name": key, "samples": []})
        tr["samples"].append({"t": round((tick - t_start) / tickrate, 3), "x": float(x), "y": float(y)})

    # pudota tyhjät ja lajittele näytteet ajan mukaan
    out_tracks = []
    for tr in tracks.values():
        tr["samples"].sort(key=lambda s: s["t"])
        if tr["samples"]:
            out_tracks.append(tr)

    demo = {
        "map": map_name,
        "tickRate": tickrate,
        "duration": round((t_end - t_start) / tickrate, 2),
        "tracks": out_tracks,
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(demo, f)
    print(f"Kirjoitettu {args.out}: {map_name}, {len(out_tracks)} pelaajaa, "
          f"{demo['duration']} s ({len(ticks)} näytettä/pelaaja).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
