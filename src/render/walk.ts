/**
 * Chód postaci ze szkieletu: kąty bioder i kolan z fazy kroku, stopy płasko, a całość
 * opuszczona tak, żeby podpierająca noga stała na ziemi.
 */
import * as THREE from 'three';

const HIP = 0.31; // rad, wymach uda: krok około pół metra
const KNEE = 1; // rad, ugięcie kolana w przenoszonej nodze

export function createWalker(body: THREE.Object3D) {
  const worldQ = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());
  const height = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).y;
  body.updateWorldMatrix(true, true);
  const legs = (['l', 'r'] as const).map((s) => {
    const [thigh, calf, foot] = ['thigh', 'calf', 'foot'].map((n) => body.getObjectByName(`${n}_${s}`)!) as THREE.Object3D[];
    return {
      thigh: thigh!,
      calf: calf!,
      foot: foot!,
      side: s === 'l' ? 1 : -1,
      // postawa na baczność, do której wracamy w każdej klatce
      rest: [thigh!, calf!, foot!].map((o) => o.quaternion.clone()),
      // ustawienie stopy względem ciała, żeby w kroku zostawała płaska
      flat: worldQ(body).invert().multiply(worldQ(foot!)),
    };
  });
  const sole = Math.min(...legs.map((l) => height(l.foot)));

  /** Obraca kość tak, by dziecko leżało w kierunku z układu modelu (+z przód). */
  function aim(bone: THREE.Object3D, child: THREE.Object3D, x: number, angle: number) {
    const from = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
    const to = new THREE.Vector3(x, -Math.cos(angle), Math.sin(angle)).normalize().applyQuaternion(worldQ(body));
    const q = new THREE.Quaternion().setFromUnitVectors(from, to).multiply(worldQ(bone));
    bone.quaternion.copy(worldQ(bone.parent!).invert().multiply(q));
    bone.updateWorldMatrix(false, true);
  }

  return {
    /**
     * `phase`: π na każdy krok; `amount` 0..1: 0 to postawa stojąca. `root` dostaje wysokość.
     * Zwraca wymach lewej ręki do przodu (prawa idzie przeciwnie).
     */
    step(phase: number, amount: number, root: THREE.Object3D) {
      for (const leg of legs) [leg.thigh, leg.calf, leg.foot].forEach((o, i) => o.quaternion.copy(leg.rest[i]!));
      body.updateWorldMatrix(true, true);
      if (amount <= 0) return 0;
      const ground = height(root);
      for (const leg of legs) {
        const p = phase + (leg.side > 0 ? 0 : Math.PI);
        const hip = amount * HIP * Math.sin(p);
        // kolano ugina się, gdy noga idzie do przodu; podpierająca jest prawie prosta
        const knee = amount * (0.06 + KNEE * Math.max(0, Math.cos(p)) ** 2);
        aim(leg.thigh, leg.calf, 0.05 * leg.side, hip);
        aim(leg.calf, leg.foot, 0.02 * leg.side, hip - knee);
        leg.foot.quaternion.copy(worldQ(leg.calf).invert().multiply(worldQ(body).multiply(leg.flat)));
        leg.foot.updateWorldMatrix(false, true);
      }
      root.position.y -= Math.min(...legs.map((l) => height(l.foot))) - ground - sole;
      return -amount * 0.3 * Math.sin(phase);
    },
  };
}
export type Walker = ReturnType<typeof createWalker>;
