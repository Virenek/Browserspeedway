import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Config } from '../sim/config';
import { pointOnTrack } from '../sim/track';
import { createSky } from './light';
import { pick } from './parts';
import { plant, Tree, type Planted } from './trees';

/* Tło za stadionem: niebo, lasy na wzgórzach, drzewa i domy. Wygląd, więc może używać Math.random. */

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const FOREST: Tree[] = [Tree.Oak, Tree.Oak, Tree.Lime, Tree.Elm, Tree.Elm, Tree.Maple, Tree.Birch, Tree.Spruce, Tree.Pine];

/** Drzewo gdzieś w pasie za bandą; `d` to metry od bandy, `s` miejsce na okrążeniu. */
function growing(cfg: Config, s: number, d: number, y: number, kind: Tree, size: number): Planted {
  const p = pointOnTrack(cfg, s, 'outer');
  return { x: p.x + Math.sin(p.heading) * d, y, z: -(p.y - Math.cos(p.heading) * d), kind, size, tint: 0.82 + Math.random() * 0.36 };
}

/**
 * Pas drzew wokół stadionu: gęste zagajniki z prześwitami na domy i wzgórza. Gatunki trzymają się kęp,
 * a na skraju rosną krzaki, więc spod koron nie widać gołej ziemi.
 */
function belt(cfg: Config, count: number) {
  const trees: Planted[] = [];
  const phase = [Math.random() * 6, Math.random() * 6, Math.random() * 6];
  let guard = count * 6;
  while (trees.length < count && guard-- > 0) {
    const s = Math.random();
    const a = s * Math.PI * 2;
    const dense = 0.62 + 0.4 * Math.sin(a * 4 + phase[0]!) + 0.3 * Math.sin(a * 9 + phase[1]!);
    if (Math.random() > dense) continue;
    const deep = Math.random();
    if (deep < 0.16) {
      trees.push(growing(cfg, s, 40 + Math.random() * 5, -0.2, Tree.Bush, 0.6 + Math.random() * 0.5));
      continue;
    }
    // obok siebie rosną podobne drzewa
    const zone = Math.floor((Math.sin(a * 6 + phase[2]!) * 0.5 + 0.5) * 5);
    const kind = Math.random() < 0.6 ? FOREST[(zone * 2) % FOREST.length]! : pick(FOREST);
    trees.push(growing(cfg, s, 43 + deep * deep * 75, -0.2, kind, 0.72 + Math.random() * 0.45));
  }
  return trees;
}

/** Las na zboczu za prostą startową (Rybnik): rzędy coraz wyżej, więc korony tworzą ścianę. */
function slope(cfg: Config, count: number) {
  const trees: Planted[] = [];
  for (let i = 0; i < count; i++) {
    const row = i / count;
    const d = 28 + row * 44 + Math.random() * 3;
    const s = -0.2 + Math.random() * 0.4;
    const end = 1 - Math.min(1, Math.max(0, Math.abs(s) - 0.13) / 0.07); // na skrajach las się obniża
    const kind = Math.random() < 0.78 ? pick([Tree.Oak, Tree.Elm, Tree.Elm, Tree.Lime, Tree.Oak]) : pick([Tree.Birch, Tree.Pine, Tree.Maple]);
    trees.push(growing(cfg, s, d, (d - 28) * 0.3 * end - 0.3, kind, 0.85 + Math.random() * 0.4));
  }
  return trees;
}

/** Zalesione pasma na horyzoncie: poszarpana linia koron zamiast gładkich kopuł. */
function ridge(radius: number, height: number, colour: number) {
  const steps = 420;
  const phase = [Math.random() * 6, Math.random() * 6, Math.random() * 6];
  const pos: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const base = new THREE.Color(colour);
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const swell = 0.62 + 0.2 * Math.sin(a * 3 + phase[0]!) + 0.12 * Math.sin(a * 7 + phase[1]!) + 0.06 * Math.sin(a * 17 + phase[2]!);
    const top = height * swell + (i === steps ? 0 : Math.random() * 3.2);
    const x = Math.cos(a);
    const z = Math.sin(a);
    pos.push(x * radius, -2, z * radius, x * (radius + 14), top * 0.6, z * (radius + 14), x * (radius + 30), top, z * (radius + 30));
    for (const k of [0.72, 0.9, 1.08]) {
      const n = k * (0.9 + Math.random() * 0.2);
      colors.push(base.r * n, base.g * n, base.b * n);
    }
    if (i < steps) {
      for (const row of [0, 1]) {
        const c = i * 3 + row;
        index.push(c, c + 3, c + 1, c + 1, c + 3, c + 4);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

/** Elewacja: tynk z zaciekami, okna w ramach, cokół. Jedna tekstura na wszystkie domy. */
function facadeTexture() {
  return paint(256, 128, (ctx) => {
    ctx.fillStyle = '#f2f0ea';
    ctx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `rgba(60,54,46,${Math.random() * 0.07})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 40, 2 + Math.random() * 10, 30 + Math.random() * 90);
    }
    for (let y = 22; y < 100; y += 46) {
      for (let x = 12; x < 240; x += 36 + Math.random() * 22) {
        if (Math.random() < 0.15) continue;
        const w = 13 + Math.random() * 5;
        ctx.fillStyle = '#d8d4c9';
        ctx.fillRect(x - 2, y - 2, w + 4, 25);
        ctx.fillStyle = pick(['#39444d', '#2c353d', '#4c5a66', '#5f6d78']);
        ctx.fillRect(x, y, w, 21);
        ctx.fillStyle = '#cfcbc0';
        ctx.fillRect(x + w / 2 - 0.7, y, 1.4, 21);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x - 3, y + 23, w + 6, 2);
      }
    }
    ctx.fillStyle = 'rgba(70,64,56,0.5)';
    ctx.fillRect(0, 118, 256, 10);
  });
}

/** Dach dwuspadowy o podstawie w × d i wysokości h. */
function roofGeometry(w: number, h: number, d: number) {
  const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

function houses(group: THREE.Group) {
  const facade = facadeTexture();
  const walls = [0xd6cfbf, 0xc2b094, 0xb9bdbf, 0xb99a80].map((color) => ({ material: new THREE.MeshLambertMaterial({ map: facade, color }), parts: [] as THREE.BufferGeometry[] }));
  const roofs = [0x74402f, 0x4a4240, 0x5a5d61].map((color) => ({ material: new THREE.MeshLambertMaterial({ color }), parts: [] as THREE.BufferGeometry[] }));
  const at = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + Math.random() * 0.12;
    const w = 7 + Math.random() * 8;
    const d = 6 + Math.random() * 3;
    const h = 3.2 + Math.random() * (i % 11 === 0 ? 9 : 3);
    at.compose(
      new THREE.Vector3(Math.cos(a) * (190 + Math.random() * 80), 0, Math.sin(a) * (150 + Math.random() * 70)),
      q.setFromAxisAngle(up, Math.random() * Math.PI),
      new THREE.Vector3(1, 1, 1),
    );
    const box = new THREE.BoxGeometry(w, h, d);
    box.translate(0, h / 2, 0);
    pick(walls).parts.push(box.toNonIndexed().applyMatrix4(at));
    const roof = roofGeometry(w + 0.6, 2 + Math.random(), d + 0.8);
    roof.translate(0, h, 0);
    pick(roofs).parts.push(roof.applyMatrix4(at));
    box.dispose();
  }
  for (const { material, parts } of [...walls, ...roofs]) {
    if (!parts.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.userData.ready = true;
    group.add(mesh);
    parts.forEach((p) => p.dispose());
  }
}

export function buildLandscape(cfg: Config, treeCount: number): THREE.Group {
  const group = new THREE.Group();
  group.add(createSky());
  const trees = belt(cfg, treeCount);
  if (cfg.track.venue === 'rybnik') trees.push(...slope(cfg, Math.round(treeCount * 0.5)));
  group.add(plant(trees));
  houses(group);
  group.add(ridge(330, 30, 0x47603f), ridge(440, 58, 0x6d8792));
  return group;
}
