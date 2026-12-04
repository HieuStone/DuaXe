import * as THREE from 'three';
import type { Track } from './track';

/** Vật phẩm hại xuất hiện trên bản đồ: đâm vào là dính hiệu ứng ngay */
export type ItemKind = 'banana' | 'reverse' | 'shield' | 'rocket';

export const ITEM_INFO: Record<ItemKind, { emoji: string; name: string }> = {
  banana: { emoji: '🍌', name: 'Vỏ chuối' },
  reverse: { emoji: '🔄', name: 'Đảo lái' },
  shield: { emoji: '🛡️', name: 'Khiên' },
  rocket: { emoji: '🚀', name: 'Tên lửa' },
};

/** Tỉ lệ từng loại khi một điểm có vật phẩm */
const KIND_WEIGHTS: [ItemKind, number][] = [['banana', 36], ['reverse', 24], ['shield', 20], ['rocket', 20]];

const WINDOW = 14; // giây / đợt (mỗi điểm lệch pha nhau nên vật phẩm không biến mất cùng lúc)
const START_DELAY = 4;
const APPEAR_CHANCE = 0.62;

/** Đợt hiện tại của điểm i, và giây còn lại của đợt đó */
export function hazardSlot(i: number, t: number): { slot: number; left: number } {
  const x = t + hash(i + 7, 3) * WINDOW;
  const slot = Math.floor(x / WINDOW);
  return { slot, left: (slot + 1) * WINDOW - x };
}

function hash(a: number, b: number) {
  const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/**
 * Điểm i có vật phẩm gì ở giờ trận `t` (null = đang trống). Chia theo từng đợt `WINDOW` giây, mỗi đợt mỗi điểm
 * có xác suất nhỏ xuất hiện — chỉ phụ thuộc giờ trận nên mọi máy thấy giống nhau, không cần đồng bộ mạng.
 */
export function hazardAt(i: number, t: number, only?: ItemKind[]): ItemKind | null {
  if (t < START_DELAY) return null;
  const { slot } = hazardSlot(i, t);
  if (hash(i + 1, slot) >= APPEAR_CHANCE) return null;
  const table = only ? KIND_WEIGHTS.filter(([k]) => only.includes(k)) : KIND_WEIGHTS;
  let r = hash(i + 101, slot) * table.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of table) {
    r -= w;
    if (r < 0) return k;
  }
  return 'banana';
}

// ------------------------------------------------------------------ vật phẩm hại trên bản đồ

const BOX_LANES = [-6.6, -2.2, 2.2, 6.6];
const PICK_RADIUS = 2.2;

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

export class ItemBoxes {
  readonly group = new THREE.Group();
  private boxes: { sprite: THREE.Sprite; banana: THREE.Object3D; pos: THREE.Vector3; taken: number }[] = [];
  /** vật phẩm đang có ở điểm i (null = trống); đặt từ ngoài, theo giờ trận */
  schedule: ((i: number) => ItemKind | null) | null = null;
  private tex: Partial<Record<ItemKind, THREE.Texture>> = {};
  private time = 0;
  /** loại vật phẩm của lần `tryPickup` gần nhất trúng */
  pickedKind: ItemKind | null = null;

  constructor(positions: THREE.Vector3[]) {
    for (const k of ['reverse', 'shield', 'rocket'] as ItemKind[]) this.tex[k] = emojiTexture(ITEM_INFO[k].emoji);
    for (const pos of positions) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false }));
      sprite.scale.set(2.2, 2.2, 1);
      sprite.position.copy(pos);
      sprite.visible = false;
      // vỏ chuối nằm thẳng trên mặt đường
      const banana = bananaMesh();
      banana.position.set(pos.x, pos.y - 1.3, pos.z);
      banana.rotation.y = hash(pos.x, pos.z) * Math.PI * 2;
      banana.visible = false;
      this.group.add(sprite, banana);
      this.boxes.push({ sprite, banana, pos: pos.clone(), taken: -1 });
    }
  }

  /** Các điểm có thể xuất hiện vật phẩm trên đường đua (ở các đoạn cua) */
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

  /** Vật phẩm đang hiện ở điểm i (null nếu trống / đã bị ăn trong đợt này) */
  kindAt(i: number): ItemKind | null {
    const b = this.boxes[i];
    if (!b || !this.schedule) return null;
    const kind = this.schedule(i);
    return kind && b.taken !== hazardSlot(i, this.time).slot ? kind : null;
  }

  /** Trả về chỉ số vật phẩm vừa bị xe ở vị trí `p` đâm phải, hoặc -1 */
  tryPickup(p: THREE.Vector3): number {
    for (let i = 0; i < this.boxes.length; i++) {
      const kind = this.kindAt(i);
      if (!kind) continue;
      const b = this.boxes[i];
      const dx = p.x - b.pos.x;
      const dz = p.z - b.pos.z;
      if (dx * dx + dz * dz < PICK_RADIUS * PICK_RADIUS) {
        this.hide(i);
        this.pickedKind = kind;
        return i;
      }
    }
    return -1;
  }

  /** Đã bị ăn: biến mất tới hết đợt hiện tại */
  hide(i: number) {
    const b = this.boxes[i];
    if (b) b.taken = hazardSlot(i, this.time).slot;
  }

  resetAll() {
    for (const b of this.boxes) b.taken = -1;
  }

  /** `t`: giờ trận (quyết định vật phẩm nào đang hiện); `time`: giờ để làm động tác lơ lửng */
  update(t: number, time: number) {
    this.time = t;
    this.boxes.forEach((b, i) => {
      const kind = this.kindAt(i);
      // sắp biến mất thì nhấp nháy
      const blink = hazardSlot(i, t).left < 1.5 && Math.floor(time * 8) % 2 === 0;
      b.sprite.visible = !!kind && kind !== 'banana' && !blink;
      b.banana.visible = kind === 'banana' && !blink;
      if (!kind || kind === 'banana') return;
      const tex = this.tex[kind]!;
      if (b.sprite.material.map !== tex) {
        b.sprite.material.map = tex;
        b.sprite.material.needsUpdate = true;
      }
      b.sprite.position.y = b.pos.y - 0.5 + Math.sin(time * 3 + b.pos.x) * 0.15;
    });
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
