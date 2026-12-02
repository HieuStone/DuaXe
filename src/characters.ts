import * as THREE from 'three';
import type { CarRating, SkillId } from './skills';

export type EarType = 'round' | 'pointy' | 'long' | 'frog' | 'side';

export interface Character {
  id: string;
  name: string;
  emoji: string;
  fur: string;
  muzzle: string;
  earInner: string;
  ear: EarType;
  /** cao độ còi (Hz) */
  horn: number;
  /** màu thân xe / bộ đồ đua */
  car: string;
  /** màu cánh gió / khăn quàng */
  accent: string;
  /** Gấu trúc: mảng đen quanh mắt + tai đen */
  panda?: boolean;
  /** Cáo: chóp tai đen */
  earTip?: string;
  /** Heo: mũi dẹt có 2 lỗ mũi */
  snout?: boolean;
  /** chỉ số xe (thang 1–5) */
  rating: CarRating;
  /** kỹ năng đặc biệt (bấm Q) */
  skill: SkillId;
}

export const CHARACTERS: Character[] = [
  { id: 'bear', name: 'Gấu Nâu', emoji: '🐻', horn: 200, fur: '#a86b3c', muzzle: '#f1d2a9', earInner: '#7a4a26', ear: 'round', car: '#ff4d5a', accent: '#ffe14d', skill: 'giant', rating: { speed: 3, accel: 2, handling: 2, weight: 5 } },
  { id: 'cat', name: 'Mèo Cam', emoji: '🐱', horn: 560, fur: '#ffa53a', muzzle: '#fff1dc', earInner: '#ff8fa3', ear: 'pointy', car: '#4fc3ff', accent: '#ffffff', skill: 'boost', rating: { speed: 4, accel: 4, handling: 3, weight: 1 } },
  { id: 'bunny', name: 'Thỏ Bông', emoji: '🐰', horn: 760, fur: '#f5f5f5', muzzle: '#ffffff', earInner: '#ff9fb8', ear: 'long', car: '#ff8fd0', accent: '#7d5cff', skill: 'jump', rating: { speed: 3, accel: 3, handling: 4, weight: 2 } },
  { id: 'fox', name: 'Cáo Lửa', emoji: '🦊', horn: 440, fur: '#ff6a1f', muzzle: '#ffffff', earInner: '#3b2a20', ear: 'pointy', car: '#ff9f1a', accent: '#222233', earTip: '#2b2b2b', skill: 'ghost', rating: { speed: 5, accel: 3, handling: 2, weight: 2 } },
  { id: 'panda', name: 'Gấu Trúc', emoji: '🐼', horn: 300, fur: '#ffffff', muzzle: '#ffffff', earInner: '#222222', ear: 'round', car: '#2ecc71', accent: '#111111', panda: true, skill: 'shield', rating: { speed: 2, accel: 3, handling: 3, weight: 4 } },
  { id: 'frog', name: 'Ếch Xanh', emoji: '🐸', horn: 150, fur: '#6fd34a', muzzle: '#c9f2a0', earInner: '#6fd34a', ear: 'frog', car: '#9b59ff', accent: '#ffe14d', skill: 'shock', rating: { speed: 3, accel: 3, handling: 5, weight: 1 } },
  { id: 'pig', name: 'Heo Hồng', emoji: '🐷', horn: 250, fur: '#ffb3c8', muzzle: '#ff8fae', earInner: '#ff7fa3', ear: 'pointy', car: '#ff5fa2', accent: '#ffffff', snout: true, skill: 'dash', rating: { speed: 2, accel: 5, handling: 2, weight: 3 } },
  { id: 'monkey', name: 'Khỉ Con', emoji: '🐵', horn: 640, fur: '#8a5a33', muzzle: '#f3d1a8', earInner: '#f3d1a8', ear: 'side', car: '#ffb020', accent: '#4a2c16', skill: 'banana', rating: { speed: 4, accel: 3, handling: 4, weight: 1 } },
];

export function getCharacter(id: string | null): Character {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

export interface DriverParts {
  root: THREE.Group;
  head: THREE.Group;
  scarf: THREE.Group;
}

const lambert = (c: THREE.ColorRepresentation) => new THREE.MeshLambertMaterial({ color: c });

/** Tay đua thú chibi đầu to, mặt hướng về +Z. Gốc (0,0,0) đặt ở hông trong buồng lái. */
export function buildDriver(ch: Character): DriverParts {
  const root = new THREE.Group();
  const fur = lambert(ch.fur);
  const suit = lambert(ch.car);
  const black = lambert('#1a1a22');
  const white = new THREE.MeshBasicMaterial({ color: '#ffffff' });

  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  // --- thân nhỏ xíu + tay cầm vô-lăng
  add(root, new THREE.SphereGeometry(0.36, 14, 10), suit, 0, 0.1, 0).scale.set(1, 1.1, 0.9);
  for (const s of [-1, 1]) {
    const arm = add(root, new THREE.CapsuleGeometry(0.09, 0.32, 4, 8), suit, s * 0.28, 0.12, 0.28);
    arm.rotation.set(Math.PI / 2.4, 0, -s * 0.5);
    add(root, new THREE.SphereGeometry(0.1, 10, 8), fur, s * 0.17, 0.05, 0.5); // bàn tay
  }
  const wheel = add(root, new THREE.TorusGeometry(0.2, 0.04, 6, 16), black, 0, 0.08, 0.52);
  wheel.rotation.x = -0.3;

  // --- đầu to
  const head = new THREE.Group();
  head.position.set(0, 0.78, 0);
  root.add(head);
  add(head, new THREE.SphereGeometry(0.6, 22, 16), fur);

  const eyeY = ch.ear === 'frog' ? 0.42 : 0.04;
  const eyeZ = ch.ear === 'frog' ? 0.36 : 0.53;

  if (ch.snout) {
    // mũi heo: hình trụ dẹt + 2 lỗ mũi
    const snout = add(head, new THREE.CylinderGeometry(0.2, 0.22, 0.18, 16), lambert(ch.muzzle), 0, -0.12, 0.6);
    snout.rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) add(head, new THREE.SphereGeometry(0.045, 8, 6), lambert('#b3476b'), s * 0.07, -0.12, 0.69);
  } else if (ch.ear !== 'frog') {
    // mõm + mũi
    add(head, new THREE.SphereGeometry(ch.ear === 'side' ? 0.34 : 0.26, 14, 10), lambert(ch.muzzle), 0, -0.17, 0.44).scale.set(1.1, 0.75, 0.7);
    add(head, new THREE.SphereGeometry(0.075, 10, 8), black, 0, -0.08, 0.64).scale.set(1.3, 0.9, 1);
  } else {
    // ếch: miệng cười rộng + mắt lồi trên đỉnh
    const mouth = add(head, new THREE.TorusGeometry(0.28, 0.025, 6, 20, Math.PI), black, 0, -0.12, 0.5);
    mouth.rotation.set(0.3, 0, Math.PI);
    for (const s of [-1, 1]) add(head, new THREE.SphereGeometry(0.2, 14, 10), fur, s * 0.25, 0.46, 0.2);
  }

  if (ch.panda) {
    for (const s of [-1, 1]) {
      const patch = add(head, new THREE.SphereGeometry(0.15, 12, 10), black, s * 0.22, 0.03, 0.47);
      patch.scale.set(1, 1.25, 0.55);
      patch.rotation.z = s * -0.5;
    }
  }

  // mắt to tròn long lanh
  for (const s of [-1, 1]) {
    const ex = s * (ch.ear === 'frog' ? 0.25 : 0.22);
    const eye = add(head, new THREE.SphereGeometry(0.095, 12, 10), ch.panda ? lambert('#111') : black, ex, eyeY, eyeZ);
    eye.scale.set(1, 1.15, 0.7);
    if (ch.ear === 'frog') {
      add(head, new THREE.SphereGeometry(0.12, 12, 10), white, ex, eyeY, eyeZ - 0.04).scale.set(1, 1, 0.6);
      eye.position.z += 0.06;
    }
    add(head, new THREE.SphereGeometry(0.035, 8, 6), white, ex + 0.03, eyeY + 0.04, eyeZ + 0.06);
    // má hồng
    add(head, new THREE.SphereGeometry(0.08, 10, 8), lambert('#ff9fb0'), s * 0.38, -0.14, 0.42).scale.set(1, 0.6, 0.4);
  }

  // tai
  const earMat = ch.panda ? black : fur;
  const innerMat = lambert(ch.earInner);
  for (const s of [-1, 1]) {
    if (ch.ear === 'side') {
      // tai khỉ: tròn to hai bên đầu
      add(head, new THREE.SphereGeometry(0.24, 12, 10), earMat, s * 0.62, 0.05, -0.02).scale.set(0.45, 1, 1);
      add(head, new THREE.SphereGeometry(0.15, 10, 8), innerMat, s * 0.66, 0.05, -0.02).scale.set(0.35, 1, 1);
    } else if (ch.ear === 'round') {
      add(head, new THREE.SphereGeometry(0.2, 12, 10), earMat, s * 0.4, 0.45, -0.05).scale.set(1, 1, 0.6);
      if (!ch.panda) add(head, new THREE.SphereGeometry(0.11, 10, 8), innerMat, s * 0.4, 0.45, 0.03).scale.set(1, 1, 0.4);
    } else if (ch.ear === 'pointy') {
      const ear = add(head, new THREE.ConeGeometry(0.2, 0.42, 4), earMat, s * 0.34, 0.58, -0.02);
      ear.rotation.set(0, Math.PI / 4, -s * 0.35);
      ear.scale.set(1, 1, 0.5);
      const inner = add(head, new THREE.ConeGeometry(0.11, 0.26, 4), innerMat, s * 0.33, 0.56, 0.05);
      inner.rotation.copy(ear.rotation);
      inner.scale.set(1, 1, 0.4);
      if (ch.earTip) {
        const tip = add(head, new THREE.ConeGeometry(0.08, 0.14, 4), lambert(ch.earTip), s * 0.42, 0.75, -0.02);
        tip.rotation.copy(ear.rotation);
      }
    } else if (ch.ear === 'long') {
      const ear = add(head, new THREE.CapsuleGeometry(0.11, 0.6, 4, 10), earMat, s * 0.22, 0.95, -0.08);
      ear.rotation.z = -s * 0.18;
      ear.scale.set(1, 1, 0.55);
      const inner = add(head, new THREE.CapsuleGeometry(0.06, 0.45, 4, 8), innerMat, s * 0.225, 0.95, -0.03);
      inner.rotation.z = ear.rotation.z;
      inner.scale.set(1, 1, 0.4);
    }
  }

  // kính đua trên trán + dây đeo (ếch đã có mắt lồi nên bỏ qua)
  if (ch.ear !== 'frog') {
    const strap = add(head, new THREE.TorusGeometry(0.565, 0.035, 6, 28), black, 0, 0.24, 0);
    strap.rotation.x = Math.PI / 2;
    const glass = new THREE.MeshLambertMaterial({ color: '#8fe3ff', emissive: '#1d5f80' });
    for (const s of [-1, 1]) {
      const g = add(head, new THREE.CylinderGeometry(0.12, 0.12, 0.08, 14), black, s * 0.17, 0.3, 0.49);
      g.rotation.x = Math.PI / 2 - 0.45;
      const lens = add(head, new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14), glass, s * 0.17, 0.32, 0.535);
      lens.rotation.x = g.rotation.x;
    }
  }

  // khăn quàng bay theo gió
  const scarf = new THREE.Group();
  scarf.position.set(0.12, 0.4, -0.25);
  root.add(scarf);
  const accent = lambert(ch.accent);
  add(scarf, new THREE.BoxGeometry(0.16, 0.04, 0.9), accent, 0, 0, -0.45);
  const ring = add(root, new THREE.TorusGeometry(0.3, 0.07, 6, 16), accent, 0, 0.42, 0);
  ring.rotation.x = Math.PI / 2;

  return { root, head, scarf };
}
