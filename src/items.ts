import * as THREE from 'three';
import { WALL, type Track } from './track';

export type ItemKind = 'rocket' | 'banana' | 'magnet' | 'bubble' | 'reverse' | 'chicken' | 'shield';

export const ITEM_INFO: Record<ItemKind, { emoji: string; name: string }> = {
  rocket: { emoji: '🚀', name: 'Tên lửa' },
  banana: { emoji: '🍌', name: 'Vỏ chuối' },
  magnet: { emoji: '🧲', name: 'Nam châm' },
  bubble: { emoji: '🎈', name: 'Bong bóng' },
  reverse: { emoji: '🔄', name: 'Đảo lái' },
  chicken: { emoji: '🐔', name: 'Biến gà' },
  shield: { emoji: '🛡️', name: 'Khiên' },
};
export const ALL_ITEMS = Object.keys(ITEM_INFO) as ItemKind[];

/**
 * Tỉ lệ ra vật phẩm theo thứ hạng — cơ chế "bắt kịp":
 * dẫn đầu nhận đồ phòng thủ, đứng cuối nhận đồ mạnh để lật ngược thế cờ.
 */
const WEIGHTS: Record<'first' | 'middle' | 'last', Partial<Record<ItemKind, number>>> = {
  first: { banana: 45, shield: 35, rocket: 15, reverse: 5 },
  middle: { banana: 20, rocket: 25, magnet: 20, shield: 10, reverse: 15, chicken: 10 },
  last: { rocket: 30, bubble: 22, chicken: 20, magnet: 15, reverse: 13 },
};

/** rank: 0 = đang dẫn đầu, 1 = đang đứng cuối */
export function rollItem(rank: number, rand = Math.random): ItemKind {
  const w: Record<string, number> = {};
  const add = (table: Partial<Record<ItemKind, number>>, k: number) => {
    for (const [item, v] of Object.entries(table)) w[item] = (w[item] ?? 0) + (v ?? 0) * k;
  };
  if (rank <= 0.5) {
    add(WEIGHTS.first, 1 - rank * 2);
    add(WEIGHTS.middle, rank * 2);
  } else {
    add(WEIGHTS.middle, 2 - rank * 2);
    add(WEIGHTS.last, rank * 2 - 1);
  }
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (const [item, v] of Object.entries(w)) {
    r -= v;
    if (r <= 0) return item as ItemKind;
  }
  return 'rocket';
}

/** Đấu trường: chỉ dùng đồ hợp với húc nhau / chuyền bom */
const ARENA_WEIGHTS: Record<'sumo' | 'bomb', Partial<Record<ItemKind, number>>> = {
  sumo: { reverse: 55, banana: 45 },
  bomb: { rocket: 45, banana: 25, shield: 30 },
};

export function rollArenaItem(kind: 'sumo' | 'bomb', rand = Math.random): ItemKind {
  const table = ARENA_WEIGHTS[kind];
  const total = Object.values(table).reduce((a, b) => a + (b ?? 0), 0);
  let r = rand() * total;
  for (const [item, v] of Object.entries(table)) {
    r -= v ?? 0;
    if (r <= 0) return item as ItemKind;
  }
  return 'rocket';
}

// ------------------------------------------------------------------ hộp quà

const BOX_LANES = [-6.6, -2.2, 2.2, 6.6];
const RESPAWN = 3;
const PICK_RADIUS = 2.2;

function questionTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 64, 64);
  grad.addColorStop(0, '#ff6ad5');
  grad.addColorStop(0.5, '#ffe14d');
  grad.addColorStop(1, '#4fc3ff');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 58, 58);
  g.fillStyle = '#fff';
  g.font = 'bold 44px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('?', 32, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ItemBoxes {
  readonly group = new THREE.Group();
  private boxes: { mesh: THREE.Mesh; pos: THREE.Vector3; cooldown: number }[] = [];
  /** nếu có: hộp i chỉ hiện/ăn được khi hàm trả về true (hộp xuất hiện ngẫu nhiên theo giờ trận) */
  schedule: ((i: number) => boolean) | null = null;

  constructor(positions: THREE.Vector3[]) {
    const mat = new THREE.MeshLambertMaterial({ map: questionTexture(), emissive: '#333333', transparent: true, opacity: 0.92 });
    const geo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    for (const pos of positions) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.boxes.push({ mesh, pos: pos.clone(), cooldown: 0 });
    }
  }

  /** Các hàng hộp quà trên đường đua (ở các đoạn cua) */
  static trackPositions(track: Track): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const spot of track.boxSpots()) {
      const i = track.locateGlobal(spot).index;
      for (const lane of BOX_LANES) {
        const pos = track.points[i].clone().addScaledVector(track.lefts[i], lane);
        pos.y = 1.3;
        out.push(pos);
      }
    }
    return out;
  }

  get count() {
    return this.boxes.length;
  }

  /** Trả về chỉ số hộp vừa bị xe ở vị trí `p` ăn, hoặc -1 */
  tryPickup(p: THREE.Vector3): number {
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (b.cooldown > 0 || (this.schedule && !this.schedule(i))) continue;
      const dx = p.x - b.pos.x;
      const dz = p.z - b.pos.z;
      if (dx * dx + dz * dz < PICK_RADIUS * PICK_RADIUS) {
        this.hide(i);
        return i;
      }
    }
    return -1;
  }

  hide(i: number) {
    const b = this.boxes[i];
    if (b) b.cooldown = RESPAWN;
  }

  resetAll() {
    for (const b of this.boxes) b.cooldown = 0;
  }

  update(dt: number, time: number) {
    this.boxes.forEach((b, i) => {
      b.cooldown = Math.max(0, b.cooldown - dt);
      // hiện dần lên khi hồi lại
      let s = b.cooldown <= 0 ? 1 : b.cooldown < 0.4 ? 1 - b.cooldown / 0.4 : 0;
      if (this.schedule && !this.schedule(i)) s = 0;
      b.mesh.visible = s > 0.01;
      b.mesh.scale.setScalar(s);
      b.mesh.rotation.set(time * 0.9, time * 1.3, 0);
      b.mesh.position.y = b.pos.y + Math.sin(time * 2 + b.pos.x) * 0.2;
    });
  }
}

// ------------------------------------------------------------------ trạm chọn vật phẩm (trên đoạn thẳng)

export const GATE_LANES = [-7.2, -2.4, 2.4, 7.2];
const LANE_COLORS = ['#ff4d5a', '#ffe14d', '#4fc3ff', '#7dff8a'];
const GATE_PICK_RADIUS = 2.0;

function emojiTexture(emoji: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(20,22,50,0.75)';
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = '#fff';
  g.stroke();
  g.font = '80px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(emoji, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function textTexture(text: string, w = 512, h = 96) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3a1d6e';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffe14d';
  g.font = 'italic 900 58px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Bộ 4 vật phẩm của một trạm cho vòng `lap` — giống nhau trên mọi máy (không cần đồng bộ mạng) */
export function gateOffers(gate: number, lap: number): ItemKind[] {
  let seed = (gate + 1) * 7919 + (lap + 2) * 104729;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pool = [...ALL_ITEMS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, GATE_LANES.length);
}

export interface Gate {
  index: number;
  lanes: { pos: THREE.Vector3; box: THREE.Mesh; icon: THREE.Sprite }[];
}

export class ItemGates {
  readonly group = new THREE.Group();
  readonly gates: Gate[] = [];
  private shownLap = -99;
  private textures = new Map<ItemKind, THREE.Texture>();

  constructor(track: Track) {
    const boxGeo = new THREE.BoxGeometry(2.2, 2.2, 2.2);
    const postMat = new THREE.MeshLambertMaterial({ color: '#3a1d6e' });
    track.gateSpots().forEach((spot) => {
      const index = track.locateGlobal(spot).index;
      const p = track.points[index];
      const l = track.lefts[index];
      const heading = track.headingAt(index);
      const gate: Gate = { index, lanes: [] };
      GATE_LANES.forEach((lat, k) => {
        const pos = p.clone().addScaledVector(l, lat);
        pos.y = 1.4;
        const box = new THREE.Mesh(
          boxGeo,
          new THREE.MeshLambertMaterial({ color: LANE_COLORS[k], emissive: LANE_COLORS[k], emissiveIntensity: 0.35, transparent: true, opacity: 0.55 }),
        );
        box.position.copy(pos);
        const icon = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false }));
        icon.scale.set(2.6, 2.6, 1);
        icon.position.set(pos.x, 4.2, pos.z);
        this.group.add(box, icon);
        gate.lanes.push({ pos, box, icon });
      });
      // cổng chào "TRẠM VẬT PHẨM" ngay phía trước trạm
      const ahead = track.points[(index - 14 + track.count) % track.count];
      for (const sgn of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7.5, 0.7), postMat);
        post.position.copy(ahead).addScaledVector(l, sgn * (WALL + 0.5)).setY(3.75);
        post.castShadow = true;
        this.group.add(post);
      }
      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(WALL * 2 + 1.6, 1.8, 0.3),
        [postMat, postMat, postMat, postMat,
          new THREE.MeshBasicMaterial({ map: textTexture('TRẠM VẬT PHẨM') }),
          new THREE.MeshBasicMaterial({ map: textTexture('TRẠM VẬT PHẨM') })],
      );
      banner.position.copy(ahead).setY(7.4);
      banner.rotation.y = heading;
      banner.castShadow = true;
      this.group.add(banner);
      // vạch kẻ làn trước trạm
      const laneMark = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      for (const lat of [-3.6, 0, 3.6]) {
        for (let d = 4; d < 40; d += 5) {
          const i = (index - d + track.count) % track.count;
          const m = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 2.2).rotateX(-Math.PI / 2), laneMark);
          m.position.copy(track.points[i]).addScaledVector(track.lefts[i], lat).setY(0.08);
          m.rotation.y = track.headingAt(i);
          this.group.add(m);
        }
      }
      this.gates.push(gate);
    });
  }

  private texFor(item: ItemKind) {
    let t = this.textures.get(item);
    if (!t) {
      t = emojiTexture(ITEM_INFO[item].emoji);
      this.textures.set(item, t);
    }
    return t;
  }

  /** Cập nhật biểu tượng theo vòng hiện tại của người chơi trên máy này */
  showLap(lap: number) {
    if (lap === this.shownLap) return;
    this.shownLap = lap;
    this.gates.forEach((g, gi) => {
      const offers = gateOffers(gi, lap);
      g.lanes.forEach((ln, k) => {
        ln.icon.material.map = this.texFor(offers[k]);
        ln.icon.material.needsUpdate = true;
      });
    });
  }

  /** Xe ở `p` (vòng `lap`) chạm vào làn nào → trả về [trạm, vật phẩm] */
  tryPick(p: THREE.Vector3, lap: number): [number, ItemKind] | null {
    for (let gi = 0; gi < this.gates.length; gi++) {
      const g = this.gates[gi];
      for (let k = 0; k < g.lanes.length; k++) {
        const ln = g.lanes[k];
        const dx = p.x - ln.pos.x;
        const dz = p.z - ln.pos.z;
        if (dx * dx + dz * dz < GATE_PICK_RADIUS * GATE_PICK_RADIUS) return [gi, gateOffers(gi, lap)[k]];
      }
    }
    return null;
  }

  update(time: number) {
    for (const g of this.gates) {
      g.lanes.forEach((ln, k) => {
        ln.box.rotation.y = time * 0.8 + k;
        ln.icon.position.y = 4.2 + Math.sin(time * 3 + k) * 0.25;
      });
    }
  }
}

// ------------------------------------------------------------------ vỏ chuối trên đường

export interface Banana {
  id: string;
  owner: string;
  x: number;
  z: number;
  /** thời gian an toàn cho chính người thả (không tự trượt ngay) */
  grace: number;
  mesh: THREE.Object3D;
}

const BANANA_RADIUS = 1.8;
const MAX_BANANAS = 24;

function bananaMesh() {
  const g = new THREE.Group();
  const peel = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.2, 6, 12, Math.PI * 1.1),
    new THREE.MeshLambertMaterial({ color: '#ffd93b' }),
  );
  peel.rotation.x = -Math.PI / 2;
  peel.position.y = 0.25;
  peel.castShadow = true;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), new THREE.MeshLambertMaterial({ color: '#6b4a1e' }));
  tip.position.set(0.55, 0.25, 0);
  g.add(peel, tip);
  for (let i = 0; i < 3; i++) {
    const flap = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.6, 5), new THREE.MeshLambertMaterial({ color: '#ffe46b' }));
    const a = Math.PI * 0.2 + i * 0.5;
    flap.position.set(-0.55 + Math.cos(a) * 0.15, 0.3, Math.sin(a) * 0.3 - 0.1);
    flap.rotation.set(0.9, a, 0.6);
    g.add(flap);
  }
  g.scale.setScalar(1.4);
  return g;
}

export class Bananas {
  readonly group = new THREE.Group();
  list: Banana[] = [];

  add(id: string, owner: string, x: number, z: number) {
    if (this.list.some((b) => b.id === id)) return;
    const mesh = bananaMesh();
    mesh.position.set(x, 0, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    this.group.add(mesh);
    this.list.push({ id, owner, x, z, grace: 0.8, mesh });
    while (this.list.length > MAX_BANANAS) this.remove(this.list[0].id);
  }

  remove(id: string) {
    const i = this.list.findIndex((b) => b.id === id);
    if (i < 0) return;
    this.group.remove(this.list[i].mesh);
    this.list.splice(i, 1);
  }

  clear() {
    for (const b of this.list) this.group.remove(b.mesh);
    this.list = [];
  }

  /** Vỏ chuối mà xe ở `p` (của `owner`) vừa cán phải, hoặc null */
  hitTest(p: THREE.Vector3, owner: string): Banana | null {
    for (const b of this.list) {
      if (b.owner === owner && b.grace > 0) continue;
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      if (dx * dx + dz * dz < BANANA_RADIUS * BANANA_RADIUS) return b;
    }
    return null;
  }

  update(dt: number) {
    for (const b of this.list) b.grace = Math.max(0, b.grace - dt);
  }
}
