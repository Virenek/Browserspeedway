import * as THREE from 'three';
import type { Pattern, Suit } from '../ui/riders';
import { DIRT, NOISE, RIM } from './gear';
import { inkOn, PRINTS, suitAtlas } from './livery';

const PATTERNS: Pattern[] = ['sleeves', 'halves', 'chevron', 'stripes'];
/** części stroju w modelu; numer trafia do shadera */
export const PIECES = ['kurtka', 'spodnie', 'plastron', 'rekawice', 'but', 'czern', 'metal'];

/** Prostokąty nadruków jako stałe shadera: lewy dolny róg i rozmiar w teksturze. */
const RECTS = Object.entries(PRINTS.at)
  .map(([name, [left, top, w, h]]) => {
    const v = [left / PRINTS.w, 1 - (top + h) / PRINTS.h, w / PRINTS.w, h / PRINTS.h].map((n) => n.toFixed(5));
    return `const vec4 ${name.toUpperCase()} = vec4(${v.join(', ')});`;
  })
  .join('\n');

const DECLARE = /* glsl */ `
  uniform vec3 mainColor, accentColor, mainInk, accentInk, pipeColor, helmetColor, dirt; uniform int pattern; uniform sampler2D atlas;
  varying float vPiece; varying vec3 vBind; varying vec3 vBindNormal;
  ${NOISE}
  ${RECTS}
  vec3 cloth;        // kolor tkaniny
  float grain;       // rozmiar piksela na tkaninie [m]
  float seams = 0.0; // jak blisko szwu
  float ribs = 0.0;  // głębokość rowków ściągacza
  float stiff = 0.0; // 1 tam, gdzie naszywka albo ochraniacz nie daje się marszczyć
  // d to odległość od krawędzi w metrach, ujemna w środku; krawędź wygładza się na jeden piksel
  float inside(float d) { return clamp(0.5 - d / (grain + 0.0004), 0.0, 1.0); }
  void panel(vec3 color, float d) { cloth = mix(cloth, color, inside(d)); }
  void seam(float d) { seams = max(seams, 1.0 - smoothstep(0.0012, 0.0032 + grain, abs(d))); }
  // panel obszyty szwem
  void sewn(vec3 color, float d) { panel(color, d); seam(d); }
  // panel z cienką lamówką
  void piped(vec3 color, float d) { panel(pipeColor, d); panel(color, d + 0.005); seam(d); }
  // ściągacz: ciemna, elastyczna tkanina w poprzeczne rowki wzdłuż v
  void stretch(vec3 color, float d, float v) {
    float in_ = inside(d);
    sewn(color, d);
    ribs = mix(ribs, (0.5 + 0.5 * cos(v * 628.0)) * (1.0 - smoothstep(0.003, 0.007, grain)), in_);
    stiff = max(stiff, 0.6 * in_);
  }
  // ink barwi białe napisy kładzione wprost na tkaninie
  void print(vec4 cell, vec2 uv, float visible, vec3 ink) {
    vec2 right = dFdx(uv) * cell.zw, up = dFdy(uv) * cell.zw; // przed wyjściem, inaczej brzeg nadruku migocze
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return;
    vec4 t = textureGrad(atlas, cell.xy + uv * cell.zw, right, up);
    cloth = mix(cloth, t.rgb * ink * 0.88, t.a * visible);
    vec2 rim = min(uv, 1.0 - uv);
    stiff = max(stiff, 0.8 * visible * smoothstep(0.0, 0.3, min(rim.x * 4.0, rim.y))); // bez skoku, bo z niego liczą się fałdy
  }
  void print(vec4 cell, vec2 uv, float visible) { print(cell, uv, visible, vec3(1.0)); }
  // 1 w środku stawu, 0 dalej niż r
  float joint(float v, float c, float r) { float d = (v - c) / r; return max(0.0, 1.0 - d * d); }
  // odległość od pasów o podziałce k i szerokości w (0–1)
  float bands(float v, float k, float w) { return (abs(fract(v * k) - 0.5 * w) - 0.5 * w) / k; }
  float segment(vec2 p, vec2 a, vec2 b) {
    vec2 q = b - a;
    return length(p - a - q * clamp(dot(p - a, q) / dot(q, q), 0.0, 1.0));
  }`;

/** Kolor, szwy i brud z położenia w pozie spoczynkowej (+y góra, +z przód, +x lewa strona). */
const COLOR = /* glsl */ `
  float x = vBind.x, y = vBind.y, z = vBind.z, ax = abs(vBind.x);
  vec3 n = normalize(vBindNormal);
  grain = length(fwidth(vBind));
  int part = int(vPiece + 0.5);
  float side = n.x * sign(x); // + na zewnątrz
  vec3 dark = vec3(0.02), one = mainColor, two = accentColor, oneInk = mainInk, twoInk = accentInk;
  if (pattern == 1 && x > 0.0) { one = accentColor; two = mainColor; oneInk = accentInk; twoInk = mainInk; } // połówki
  vec3 guard = mix(one, dark, 0.78);
  float shade = 1.0;   // zagłębienia, do których nie dochodzi światło nieba
  float mud = 0.12;
  float folds = 0.0;
  // na kurtce 0 to tułów, 1 to rękaw; fałdy przechodzą między nimi płynnie
  float sleeve = part == 0 ? smoothstep(0.15, 0.25, ax) : 0.0;
  cloth = one;
  if (part == 1) {
    float axis = mix(-0.036, -0.088, clamp((0.542 - y) / 0.456, 0.0, 1.0)); // środek nogi
    float across = (z - axis) * sign(x);
    float outer = (0.52 - side) * 0.055;
    // skóra od strony motocykla i siedzenie z mocniejszej tkaniny
    sewn(guard, max((side + 0.42) * 0.05, y - 0.78));
    if (n.z < 0.1) stretch(guard, max(abs(y - 0.915) - 0.085, max(ax - 0.125, (n.z + 0.2) * 0.1)), y);
    // lampas od biodra do kostki
    float stripe = max(outer, y - 0.985);
    piped(two, stripe);
    if (pattern == 2) panel(one, max(max(bands(y - abs(across) * 0.8, 10.0, 0.4), outer + 0.007), abs(y - 0.52) - 0.09));
    if (pattern == 3) panel(one, max(max(bands(y + across * 0.6, 14.0, 0.45), outer + 0.007), abs(y - 0.52) - 0.09));
    // kolano: ochraniacz, nad nim i z tyłu ściągacz
    if (n.z > -0.1) stretch(guard, max(abs(y - 0.668) - 0.024, max((0.05 - n.z) * 0.05, -outer)), y);
    if (n.z < 0.0) stretch(guard, max(abs(y - 0.55) - 0.075, max((n.z + 0.35) * 0.05, -outer)), y);
    float cap = max(length(max(abs(vec2(ax - 0.11, y - 0.545)) - vec2(0.030, 0.062), 0.0)) - 0.024, (0.15 - n.z) * 0.06);
    piped(guard, cap);
    stiff = max(stiff, inside(cap));
    float show = smoothstep(0.45, 0.55, side);
    print(THIGH, vec2(0.5 + (y - 0.775) * sign(x) / 0.30, 0.5 + (z - axis) / 0.062), show, twoInk); // czytany, gdy zawodnik siedzi
    print(SHIN, vec2((y - 0.155) / 0.275, 0.5 + across / 0.066), show);
    float ahead = step(0.45, n.z); // bez „if”: w środku gałęzi pochodne nadruku są nieokreślone
    print(BADGE, vec2((x - sign(x) * 0.112) / 0.056 + 0.5, (y - 0.517) / 0.056), ahead);
    print(LEG, vec2((x - sign(x) * 0.105) / 0.10 + 0.5, (y - 0.735) / 0.05), ahead);
    sewn(dark, y - 0.112);
    folds = max(max(joint(y, 0.60, 0.17), joint(y, 0.93, 0.12)), 0.8 * joint(y, 0.17, 0.10));
    shade = 1.0 - 0.45 * smoothstep(0.1, 0.8, -side) * smoothstep(0.45, 0.85, y) - 0.35 * smoothstep(0.99, 1.05, y);
    mud = 0.05 + 0.26 * (1.0 - smoothstep(0.12, 0.50, y)) + 0.05 * step(n.z, -0.3);
  } else if (part == 0) {
    if (ax > 0.19 || (ax > 0.14 && y > 1.40)) {
      float tilt = ax + (y - 1.456) * 0.35 * (n.z > 0.0 ? 1.0 : -1.0);
      // górna część rękawa w drugim kolorze, od spodu przewiewna siatka
      if (pattern == 2) panel(two, max(bands(ax - abs(y - 1.456) * 0.8 + 0.02, 11.0, 0.42), abs(ax - 0.31) - 0.10));
      else if (pattern == 3) panel(two, max(bands(tilt + 0.03, 12.0, 0.42), abs(ax - 0.31) - 0.10));
      else piped(two, abs(tilt - 0.312) - 0.088);
      sewn(guard, max((n.y + 0.72) * 0.05, ax - 0.41));
      // łokieć: ściągacz dookoła i ochraniacz od tyłu
      stretch(guard, abs(ax - 0.463) - 0.05, ax);
      float cap = max(length(max(abs(vec2(ax - 0.468, y - 1.456)) - vec2(0.022, 0.012), 0.0)) - 0.022, (n.z + 0.2) * 0.05);
      piped(guard, cap);
      // przedramię: pas drugiego koloru na wierzchu i napis
      piped(two, max((0.5 - n.y) * 0.05, max(0.52 - ax, ax - 0.632)));
      float flip = sign(x) * sign(n.z);
      float from = x > 0.0 == n.z > 0.0 ? ax : -ax;
      print(SHOULDER, vec2((from - flip * 0.318) / 0.135 + 0.5, (y - 1.42) / 0.075), step(0.3, abs(n.z)));
      print(FOREARM, vec2((from - flip * 0.576) / 0.105 + 0.5, (y - 1.434) / 0.0389), step(0.3, abs(n.z)), oneInk);
      sewn(dark, 0.638 - ax);
      shade = 1.0 - 0.45 * smoothstep(0.2, 0.9, -n.y) * (1.0 - smoothstep(0.2, 0.42, ax));
      folds = max(joint(ax, 0.46, 0.13), joint(ax, 0.20, 0.09));
    } else {
      // pas: elastyczne boki, z tyłu i z przodu nadruk
      stretch(guard, max((0.78 - abs(n.x)) * 0.08, y - 1.12), y);
      sewn(two, abs(y - 1.098) - 0.012);
      print(WAIST, vec2(0.5 + (n.z > 0.0 ? x : -x) / 0.21, (y - 1.026) / 0.0525), step(0.3, abs(n.z)));
      panel(dark, 1.512 - y);
      shade = 1.0 - 0.3 * smoothstep(1.49, 1.54, y);
      folds = max(joint(y, 1.03, 0.10), 0.15);
    }
    mud = 0.06 + 0.05 * step(0.3, n.z);
  } else if (part == 2) {
    // plastron w kolorze pola startowego: siatka po bokach, lamówka przy brzegu i numer
    cloth = helmetColor;
    float mesh = max((0.80 - abs(n.x)) * 0.09, y - 1.345);
    panel(dark, mesh);
    seam(mesh);
    float net = inside(mesh) * (1.0 - smoothstep(0.002, 0.005, grain));
    cloth += net * 0.05 * step(0.55, fract(y * 160.0)) * step(0.45, fract(z * 160.0));
    vec2 p = vec2(ax, y);
    float edge = min(y - 1.100, min(segment(p, vec2(0.176, 1.345), vec2(0.156, 1.380)), min(segment(p, vec2(0.156, 1.380), vec2(0.149, 1.430)), segment(p, vec2(0.149, 1.430), vec2(0.149, 1.62)))));
    edge = min(edge, segment(p, vec2(0.30, 1.330), vec2(0.176, 1.345)));
    edge = min(edge, n.z < 0.0 || z < -0.02
      ? min(segment(p, vec2(0.082, 1.62), vec2(0.082, 1.525)), min(segment(p, vec2(0.082, 1.525), vec2(0.055, 1.50)), segment(p, vec2(0.055, 1.50), vec2(0.0, 1.493))))
      : min(segment(p, vec2(0.082, 1.62), vec2(0.082, 1.50)), min(segment(p, vec2(0.082, 1.50), vec2(0.055, 1.462)), segment(p, vec2(0.055, 1.462), vec2(0.0, 1.45)))));
    panel(dark, edge - 0.009);
    seam(edge - 0.009);
    print(BACK, vec2(0.5 - x / 0.24, (y - 1.150) / 0.30), step(0.2, -n.z));
    print(CHEST, vec2(0.5 + x / 0.22, (y - 1.185) / 0.22), step(0.2, n.z));
    stiff = 0.75;
    folds = 0.6 * joint(y, 1.12, 0.12);
    shade = 1.0 - 0.3 * smoothstep(0.6, 0.95, abs(n.x)) * smoothstep(1.2, 1.34, y);
    mud = 0.05 + 0.05 * step(0.3, n.z);
  } else if (part == 3) {
    // rękawica: ciemne wnętrze dłoni, wstawka na kostkach i rzep
    cloth = one * 0.8;
    panel(two, max(abs(ax - 0.787) - 0.012, (0.35 - n.y) * 0.04));
    // przeszycia na kłykciach i między palcami
    if (n.y > 0.0) { seam(ax - 0.752); seam(ax - 0.822); seam(ax - 0.846); }
    panel(dark, (n.y + 0.15) * 0.04);
    sewn(dark, ax - 0.712);
    mud = 0.14;
  } else if (part == 4) {
    // niski but: ciemna skóra, jaśniejszy bok, rzep i gumowa podeszwa
    cloth = vec3(0.035);
    sewn(mix(two, dark, 0.45), max(max((0.45 - side) * 0.04, abs(y - 0.055) - 0.024), z + 0.005));
    sewn(vec3(0.06), max(abs(y - 0.098) - 0.011, (0.1 - n.z) * 0.04));
    sewn(vec3(0.055), 0.02 - z);
    panel(vec3(0.13), y - 0.017);
    stiff = 1.0;
    mud = 0.12 + 0.42 * (1.0 - smoothstep(-0.01, 0.075, y));
  } else if (part == 6) {
    cloth = vec3(0.30);
    mud = 0.4;
  } else {
    cloth = vec3(0.025);
    shade = 0.8;
  }
  // fałdy układają się w poprzek nogawki i rękawa
  bool woven = part < 3;
  vec3 along = part == 0 ? mix(vec3(9.0, 24.0, 11.0), vec3(26.0, 10.0, 11.0), sleeve) : vec3(9.0, 26.0, 11.0);
  // liczone od barku: tam zmienia się kierunek fałd i wzór nie może się rozjechać
  vec3 from = part == 0 ? vec3(ax - 0.2, y - 1.45, z) : vBind;
  float crease = abs(gearNoise(from * along + vec3(40.0, 40.0 + z * 9.0, 40.0 + from.y * 6.0)) * 2.0 - 1.0);
  float weave = gearNoise(vBind * 85.0);
  float depth = (0.22 + 0.78 * folds) * (1.0 - 0.75 * stiff);
  float soft = part < 5 ? 1.0 - smoothstep(0.006, 0.02, grain) : 0.0;
  float relief = ((woven ? crease * 0.0092 * depth : 0.0) + ribs * 0.0016 - seams * 0.0014) * soft;
  cloth *= shade * (1.0 + (woven ? (crease - 0.45) * 0.42 * depth : 0.0)) * (1.0 - 0.55 * seams) * (1.0 - 0.35 * ribs);
  // kurz osiada wszędzie po trochu, przyschnięte grudki tylko miejscami
  float dust = mud * (0.4 + 0.8 * smoothstep(0.55, 0.95, weave * 0.6 + crease * 0.4));
  vec3 powder = mix(dirt, vec3(dot(dirt, vec3(0.333))), 0.4); // suchy pył jest bledszy niż szlaka na torze
  diffuseColor.rgb = mix(cloth, powder * (1.25 + 0.4 * weave), dust);`;

/**
 * Cały strój maluje shader z pozycji w pozie spoczynkowej, więc panele mają ostre krawędzie z każdej
 * odległości, a z tekstury biorą się tylko napisy. Obrys plastronu jak w scripts/rider.py.
 */
export function suitMaterial(helmet: THREE.Color, suit: Suit, paintScale?: number) {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, shadowSide: THREE.BackSide });
  material.name = 'stroj';
  const atlas = suitAtlas({ color: `#${helmet.getHexString()}`, suit, paintScale });
  material.userData.atlas = atlas; // zwalnia ją disposeBike
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      mainColor: { value: new THREE.Color(suit.main) },
      accentColor: { value: new THREE.Color(suit.accent).multiplyScalar(0.9) },
      mainInk: { value: new THREE.Color(inkOn(suit.main)) },
      accentInk: { value: new THREE.Color(inkOn(suit.accent)) },
      pipeColor: { value: new THREE.Color(inkOn(suit.main)).multiplyScalar(0.8) },
      helmetColor: { value: helmet.clone().multiplyScalar(0.92) },
      dirt: { value: DIRT },
      pattern: { value: PATTERNS.indexOf(suit.pattern) },
      atlas: { value: atlas },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float piece; varying float vPiece; varying vec3 vBind; varying vec3 vBindNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position; vBindNormal = normal; vPiece = piece;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${DECLARE}`)
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <aomap_fragment>', RIM)
      .replace(
        '#include <normal_fragment_maps>',
        `// fałdy łapią światło: normalna odchylona o nachylenie, jak w mapie wypukłości
        vec3 across_ = dFdx(-vViewPosition), down_ = dFdy(-vViewPosition);
        vec3 r1 = cross(down_, normal), r2 = cross(normal, across_);
        float area = dot(across_, r1);
        normal = normalize(abs(area) * normal - sign(area) * (dFdx(relief) * r1 + dFdy(relief) * r2));`,
      );
  };
  material.customProgramCacheKey = () => 'stroj';
  return material;
}
