import * as THREE from 'three';
import type { Config } from '../sim/config';
import { standings } from '../sim/sim';
import { innerRadius } from '../sim/track';
import type { State } from '../sim/types';

/*
 * Telebim z kolejnością i okrążeniem na żywo. Płótno maluje się na nowo tylko wtedy,
 * gdy coś się zmieniło, więc kosztuje tyle co zwykła płaska reklama.
 */

/** Gdzie stoi ekran na każdym stadionie; `turn` obraca go przodem do toru. */
function spot(cfg: Config) {
  const { venue, radius, bendWidth, straightLength } = cfg.track;
  const end = straightLength / 2 + innerRadius(cfg) + bendWidth;
  const towards = { left: -Math.PI / 2, right: Math.PI / 2 };
  if (venue === 'torun') return { x: straightLength / 2 + radius - 1 + bendWidth + 12.75, y: 12.8, z: 0, turn: towards.left, width: 7, legs: false };
  if (venue === 'rybnik') return { x: -(end + 13) + 0.4, y: 10.5, z: -14, turn: towards.right, width: 6.8, legs: false };
  if (venue === 'leszno') return { x: end + 23.75, y: 12, z: 8, turn: towards.left, width: 7.6, legs: false };
  if (venue === 'wroclaw') return { x: -(end + 24), y: 13, z: 0, turn: towards.right, width: 9, legs: true };
  return { x: end + 17, y: 8.5, z: -14, turn: towards.left - 0.35, width: 9, legs: true };
}

export function createScoreboard(cfg: Config) {
  const at = spot(cfg);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const group = new THREE.Group();
  group.position.set(at.x, at.y, at.z);
  group.rotation.y = at.turn;
  const height = at.width / 2;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(at.width, height), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  screen.position.z = 0.06;
  const dark = new THREE.MeshLambertMaterial({ color: 0x17181b });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(at.width + 0.5, height + 0.5, 0.1), dark);
  group.add(screen, frame);
  if (at.legs) {
    for (const x of [-at.width / 3, at.width / 3]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, at.y, 0.35), dark);
      leg.position.set(x, -at.y / 2, -0.25);
      group.add(leg);
    }
  }

  let drawn = '';
  return {
    group,
    update(state: State, colors: string[]) {
      const order = standings(state).filter((i) => i < colors.length);
      const lap = Math.min(cfg.race.laps, 1 + Math.max(0, ...state.bikes.map((b) => b.lapTimes.length)));
      const lines = order.map((i) => {
        const b = state.bikes[i]!;
        const note = b.excluded ? 'W' : b.fallen ? 'U' : b.finishTime !== null ? b.finishTime.toFixed(2) : '';
        return { color: colors[i]!, note };
      });
      const title = state.phase === 'finished' ? 'WYNIK BIEGU' : state.phase === 'falseStart' ? 'FALSTART' : state.stop ? 'BIEG PRZERWANY' : `OKRĄŻENIE ${lap}/${cfg.race.laps}`;
      const key = title + lines.map((l) => l.color + l.note).join();
      if (key === drawn) return;
      drawn = key;
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = '#f6cf0e';
      ctx.fillRect(0, 0, 512, 52);
      ctx.fillStyle = '#0b1220';
      ctx.font = '900 34px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(title, 256, 28);
      lines.forEach(({ color, note }, place) => {
        const y = 78 + place * 48;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`${place + 1}.`, 40, y);
        // kolor kasku, czyli pole startowe zawodnika
        ctx.fillStyle = color;
        ctx.fillRect(100, y - 17, 190, 34);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(note, 472, y);
      });
      map.needsUpdate = true;
    },
  };
}
