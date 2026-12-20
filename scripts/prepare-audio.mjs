// Wycina z nagrań z zawodów dźwięki do gry: public/audio/*.wav.
// Źródła: assets-src/audio/bieg1.wav i bieg2.wav (ścieżki dźwiękowe z filmów, PCM 16 bit).
import fs from 'node:fs';

const SRC = 'assets-src/audio/';
const OUT = 'public/audio/';

function readWav(path) {
  const b = fs.readFileSync(path);
  let o = 12, ch, rate, data;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') [ch, rate] = [b.readUInt16LE(o + 10), b.readUInt32LE(o + 12)];
    if (id === 'data') data = b.subarray(o + 8, o + 8 + n);
    o += 8 + n + (n & 1);
  }
  // mono o połowie częstotliwości: wystarcza i waży 4 razy mniej
  const x = new Float64Array(Math.floor(data.length / (2 * ch) / 2));
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let k = 0; k < 2 * ch; k++) s += data.readInt16LE((i * 2 * ch + k) * 2);
    x[i] = s / (2 * ch) / 32768;
  }
  return { x, rate: rate / 2 };
}

function writeWav(name, x, rate, peak = 0.9) {
  const gain = peak / x.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
  const w = Buffer.alloc(44 + x.length * 2);
  w.write('RIFF'); w.writeUInt32LE(w.length - 8, 4); w.write('WAVEfmt ', 8);
  w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22);
  w.writeUInt32LE(rate, 24); w.writeUInt32LE(rate * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34);
  w.write('data', 36); w.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => w.writeInt16LE(Math.round(v * gain * 32767), 44 + i * 2));
  fs.writeFileSync(OUT + name + '.wav', w);
}

function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = ((inverse ? 2 : -2) * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2;
        const tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

const hann = (i, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);

/** Ton podstawowy okna: częstotliwość z zakresu, której harmoniczne są najmocniejsze. */
function pitch(x, from, N, rate, lo, hi, harmonics) {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (x[from + i] ?? 0) * hann(i, N);
  fft(re, im);
  const mag = (f) => {
    const b = (f * N) / rate, i = Math.floor(b);
    const a = Math.hypot(re[i], im[i]), c = Math.hypot(re[i + 1], im[i + 1]);
    return a + (c - a) * (b - i);
  };
  let best = lo, top = -Infinity;
  for (let f = lo; f <= hi; f += 0.25) {
    let s = 0;
    for (let h = 1; h <= harmonics; h++) s += Math.log(mag(f * h) + 1e-6) - 0.5 * Math.log(mag(f * (h - 0.5)) + 1e-6);
    if (s > top) [top, best] = [s, f];
  }
  return best;
}

/** Skleja koniec z początkiem, żeby pętla nie stukała. */
function seamless(x, fade) {
  const out = x.slice(0, x.length - fade);
  for (let i = 0; i < fade; i++) {
    const t = (i / fade) * (Math.PI / 2);
    out[i] = x[i] * Math.sin(t) + x[out.length + i] * Math.cos(t);
  }
  return out;
}

const cut = ({ x, rate }, from, to) => x.slice(Math.round(from * rate), Math.round(to * rate));

const fades = (x, rate, inS, outS) =>
  x.map((v, i) => v * Math.min(1, i / (inS * rate), (x.length - 1 - i) / (outS * rate)));

/**
 * Pętla silnika z przejazdu: ton zmienia się w trakcie (efekt Dopplera),
 * więc najpierw wyrównujemy go przepróbkowaniem, a potem domykamy pętlę.
 */
function engineLoop(src, from, to) {
  const { x, rate } = src;
  const N = 4096, hop = 240;
  const a = Math.round(from * rate), b = Math.round(to * rate);
  const raw = [];
  for (let p = a; p < b; p += hop) raw.push(pitch(x, p - N / 2, N, rate, 60, 130, 6));
  const med = (list) => [...list].sort((p, q) => p - q)[list.length >> 1];
  const track = raw.map((_, i) => med(raw.slice(Math.max(0, i - 8), i + 9)));
  const target = med(track);
  const flat = [];
  for (let p = a; p < b; ) {
    const i = Math.floor(p);
    flat.push(x[i] + (x[i + 1] - x[i]) * (p - i));
    const t = Math.min(track.length - 1.001, (p - a) / hop), k = Math.floor(t);
    p += target / (track[k] + (track[k + 1] - track[k]) * (t - k));
  }
  // długość pętli: ta, przy której ciąg dalszy najlepiej pasuje do początku
  const fade = Math.round(0.15 * rate);
  let len = 0, top = -Infinity;
  for (let l = flat.length - fade - Math.round(0.25 * rate); l <= flat.length - fade; l++) {
    let ab = 0, aa = 1e-9, bb = 1e-9;
    for (let i = 0; i < fade; i++) {
      ab += flat[i] * flat[l + i]; aa += flat[i] ** 2; bb += flat[l + i] ** 2;
    }
    const c = ab / Math.sqrt(aa * bb);
    if (c > top) [top, len] = [c, l];
  }
  console.log(`silnik: ton ${target.toFixed(1)} Hz (w nagraniu ${Math.min(...track).toFixed(0)}–${Math.max(...track).toFixed(0)}), pętla ${(len / rate).toFixed(2)} s`);
  return seamless(Float64Array.from(flat.slice(0, len + fade)), fade);
}

/** Zostawia z trąbki tylko jej harmoniczne: silniki i gwar między nimi są mocno przyciszone. */
function cleanHorn(x, rate) {
  const N = 4096, hop = N / 4;
  const out = new Float64Array(x.length + N), norm = new Float64Array(x.length + N);
  const pad = new Float64Array(x.length + 2 * N);
  pad.set(x, N / 2);
  const all = [];
  for (let p = 0; p + N < x.length; p += hop) all.push(pitch(x, p, N, rate, 230, 300, 8));
  const f0 = all.sort((a, b) => a - b)[all.length >> 1];
  for (let p = 0; p < x.length; p += hop) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = pad[p + i] * hann(i, N);
    fft(re, im);
    for (let k = 0; k <= N / 2; k++) {
      const f = (k * rate) / N, h = Math.round(f / f0);
      const d = Math.abs(f - h * f0), width = Math.max(14, h * f0 * 0.012);
      const g = h < 1 ? 0.02 : 0.06 + 0.94 * Math.exp(-((d / width) ** 2));
      re[k] *= g; im[k] *= g;
      if (k > 0 && k < N / 2) { re[N - k] *= g; im[N - k] *= g; }
    }
    fft(re, im, true);
    for (let i = 0; i < N; i++) {
      out[p + i] += re[i] * hann(i, N);
      norm[p + i] += hann(i, N) ** 2;
    }
  }
  console.log(`trąbka: ${f0.toFixed(1)} Hz`);
  return x.map((_, i) => out[i + N / 2] / Math.max(norm[i + N / 2], 1e-3));
}

fs.mkdirSync(OUT, { recursive: true });
const heat1 = readWav(SRC + 'bieg1.wav');
const heat2 = readWav(SRC + 'bieg2.wav');
const { rate } = heat1;

writeWav('engine', engineLoop(heat1, 43.3, 44.9), rate);
// taśma idzie w górę między 4 a 5 s; wcześniej cztery silniki trzymają obroty
writeWav('start-hold', seamless(cut(heat1, 0.8, 4.4), Math.round(0.4 * rate)), rate);
writeWav('start-go', fades(cut(heat1, 4.45, 10), rate, 0.05, 2.5), rate);
[[heat2, 4.5, 5.9], [heat2, 17, 21.3], [heat1, 36.3, 41.2]].forEach(([src, from, to], i) =>
  writeWav(`horn-${i + 1}`, fades(cleanHorn(cut(src, from, to), rate), rate, 0.08, 0.3), rate),
);
writeWav('crowd', seamless(cut(heat2, 49.5, 54), Math.round(1 * rate)), rate, 0.7);
