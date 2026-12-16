import { useEffect, useMemo, useState } from 'react';
import { buildBvh } from '../bvh';
import { NavGraph, buildNavGraph } from '../nav';
import { buildNavGeometry } from '../navGeometry';
import { buildNavHeightIndex } from '../navHeight';
import { NavGrid, buildNavGrid } from '../pathfind';
import { createSight3D, loadTriangles } from '../sight3d';
import { MapDef } from '../types';
import { buildWallMask } from '../vision';

export interface MapVision {
  image: HTMLImageElement;
  mask: Uint8Array;
}

export interface MapGeometry {
  tris: Float32Array;
  /** 'map' = oikea törmäysgeometria, 'nav' = nav-verkosta päätelty arvio. */
  source: 'map' | 'nav';
}

/**
 * Kartan aineistot: tutkakuva ja seinämaski, nav-verkko, valinnainen
 * törmäysgeometria sekä niistä rakennetut hakurakenteet (korkeudet,
 * BVH, 3D-näkölinjat, reitinhaun ruudukko). Ladataan kartan vaihtuessa.
 */
export function useMapData(map: MapDef, use3dSight: boolean) {
  const [mapVision, setMapVision] = useState<MapVision | null>(null);
  const [navGraph, setNavGraph] = useState<NavGraph | null>(null);
  /** Kartan törmäysgeometria (kolmiot); null = ei haettu (ks. tools/tri2bin.py). */
  const [triangles, setTriangles] = useState<Float32Array | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  // tutkakuva + siitä johdettu näkyvyysmaski
  useEffect(() => {
    setMapVision(null);
    const img = new Image();
    img.src = map.image;
    img.onload = () => setMapVision({ image: img, mask: buildWallMask(img, map.width, map.height) });
    return () => {
      img.onload = null;
    };
  }, [map]);

  // navigointiverkko (jos kartalle on tuotu; ks. tools/nav2json.py)
  useEffect(() => {
    let cancelled = false;
    setNavGraph(null);
    fetch(`/navs/${map.id}.json`)
      .then(res => (res.ok ? res.json() : null))
      .then(json => {
        if (!cancelled && json) setNavGraph(buildNavGraph(json, map));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [map]);

  // kartan kolmioverkko 3D-näkölinjoille ja 3D-näkymälle (valinnainen)
  useEffect(() => {
    let cancelled = false;
    setTriangles(null);
    setGeoLoading(true);
    loadTriangles(map.id)
      .then(tris => {
        if (!cancelled) setTriangles(tris);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setGeoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [map]);

  const navHeights = useMemo(() => (navGraph ? buildNavHeightIndex(navGraph) : null), [navGraph]);

  /**
   * Näkölinjojen geometria: oikea törmäysgeometria, jos haettu; muuten
   * nav-verkosta päätelty arvio (lattiat, seinät, korokkeet, reunukset).
   */
  const geometry = useMemo<MapGeometry | null>(() => {
    if (triangles) return { tris: triangles, source: 'map' };
    if (navGraph && navHeights && mapVision) {
      return { tris: buildNavGeometry(navGraph, navHeights, map, mapVision.mask), source: 'nav' };
    }
    return null;
  }, [triangles, navGraph, navHeights, map, mapVision]);

  /** BVH-puu säteenseurantaan (rakennetaan kerran per kartta). */
  const bvh = useMemo(() => (geometry ? buildBvh(geometry.tris) : null), [geometry]);

  /** 3D-näkölinjat, kun geometria ja nav-verkko ovat saatavilla; muuten 2D-maski. */
  const sight = useMemo(
    () => (use3dSight && bvh && navHeights ? createSight3D(bvh, navHeights, map) : undefined),
    [use3dSight, bvh, navHeights, map],
  );

  /** Navigointiruudukko reittihaulle (rakennetaan kerran per kartta). */
  const navGrid = useMemo<NavGrid | null>(() => {
    if (!mapVision) return null;
    // pysy noin pelaajan levyisen marginaalin päässä seinistä
    const clearancePx = Math.round(36 / map.unitsPerPixel);
    return buildNavGrid(mapVision.mask, map.width, map.height, 4, clearancePx);
  }, [mapVision, map]);

  return { mapVision, navGraph, geometry, geoLoading, sight, navGrid };
}
