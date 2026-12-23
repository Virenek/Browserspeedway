import * as THREE from 'three';
import type { Config } from '../sim/config';
import { trackLength } from '../sim/track';
import { ribbon } from './ribbon';
import { gridNoise, shale } from './surface';

/*
 * Krawężnik jak na prawdziwym torze: betonowy pas przy murawie z białą linią od strony jazdy.
 * Koła nanoszą na niego nawierzchnię, więc linia ma poszarpany brzeg, a beton jest przykurzony.
 */

const WIDTH = 1; // m
const LINE = 0.18; // m białej farby
const TILE = 26; // m, po ilu wzór się powtarza
const SLAB = 2; // m między spoinami

const smoothstep = THREE.MathUtils.smoothstep;

function kerbTexture(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const spill = gridNoise(26, 1); // gdzie nawierzchnia wchodzi na linię
  const ragged = gridNoise(210, 5);
  const stain = gridNoise(34, 3);
  const wear = gridNoise(320, 12);
  const dirt = shale(0.45).convertLinearToSRGB();
  const soil = [dirt.r * 255, dirt.g * 255, dirt.b * 255];
  const concrete = [184, 178, 165];
  const paint = [234, 231, 222];
  const turf = [112, 116, 74];
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h; // 0 przy torze, 1 przy murawie
    const off = v * WIDTH;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const rough = ragged(u, v);
      const fine = wear(u, v);
      const grain = (Math.random() - 0.5) * 16;
      const joint = Math.abs(((u * TILE) / SLAB) % 1) * SLAB < 0.025 && off > LINE ? 0.6 : 1;
      // farba starta kołami i mrozem
      const painted = off < LINE + rough * 0.02 ? smoothstep(fine + rough * 0.5, -0.42, -0.2) : 0;
      const reach = 0.05 + spill(u, 0) * 0.2 + rough * 0.09;
      const buried = 1 - smoothstep(off, reach - 0.02, reach + 0.03);
      const dust = Math.min(0.75, 0.24 + stain(u, v) * 0.55 + fine * 0.25 + (1 - v) * 0.12) * (painted ? 0.45 : 1);
      const grass = smoothstep(off, WIDTH - 0.1 + rough * 0.14, WIDTH - 0.04 + rough * 0.14);
      for (let k = 0; k < 3; k++) {
        let value = concrete[k]! * joint + stain(u, 1 - v) * 22;
        value += (paint[k]! - value) * painted;
        value += (soil[k]! - value) * Math.max(buried, dust);
        value += (turf[k]! + fine * 60 - value) * grass;
        img.data[(y * w + x) * 4 + k] = value + grain;
      }
      img.data[(y * w + x) * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function buildKerb(cfg: Config, detailed: boolean): THREE.Mesh {
  const map = detailed ? kerbTexture(2048, 96) : kerbTexture(1024, 48);
  // wstęga ma u = 0..60 na okrążenie i v = 0..2 w poprzek
  map.repeat.set(Math.round(trackLength(cfg) / TILE) / 60, 0.5);
  return ribbon(cfg, { off: -WIDTH, h: 0.02 }, { off: 0, h: 0.02 }, new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
}
