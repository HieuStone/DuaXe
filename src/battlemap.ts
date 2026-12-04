import * as THREE from 'three';
import { CAR_RADIUS, type Car } from './car';

/** Bản đồ chiến đấu "Khu vui chơi": sân tròn có cột kẹo, nhà đồ chơi, cầu trượt, cây cầu bắc qua sông. Toạ độ tương đối tâm sân. */
export const BATTLE_RADIUS = 72;

interface Circle {
  x: number;
  z: number;
  r: number;
}
interface Box {
  x: number;
  z: number;
  hw: number;
  hd: number;
}
/** Mặt phẳng nghiêng / bệ cao: bắt đầu ở (sx,sz), chạy theo hướng (dx,dz), cao từ h0 tới h1 */
interface Slab {
  sx: number;
  sz: number;
  dx: number;
  dz: number;
  len: number;
  wid: number;
  h0: number;
  h1: number;
  color: string;
}

const PILLARS: Circle[] = [
  { x: 13, z: 0, r: 1.8 },
  { x: 6, z: 12, r: 1.8 },
  { x: -7, z: 12, r: 1.8 },
  { x: -8, z: -9, r: 1.8 },
  { x: 11, z: -9, r: 1.8 },
  // cột rải ở vòng ngoài cho sân bớt trống
  { x: 46, z: -22, r: 2 },
  { x: -34, z: -28, r: 2 },
  { x: 35, z: -45, r: 2 },
  { x: -26, z: 46, r: 2 },
  { x: 56, z: 10, r: 2 },
];
/** Vòng xoay ngựa gỗ ở chính giữa */
const CAROUSEL: Circle = { x: 0, z: 0, r: 3.2 };
const CIRCLES: Circle[] = [...PILLARS, CAROUSEL];

/** Nhà đồ chơi (khối xếp hình) */
const BUILDINGS: (Box & { color: string; roof: string; h: number })[] = [
  { x: 24, z: 14, hw: 4, hd: 4, color: '#ff6b6b', roof: '#4fc3ff', h: 8 },
  { x: 24, z: -14, hw: 4, hd: 4, color: '#ffd93b', roof: '#ff6b6b', h: 7 },
  { x: -22, z: -14, hw: 4, hd: 4, color: '#4fc3ff', roof: '#ffd93b', h: 9 },
  { x: -18, z: 24, hw: 4, hd: 4, color: '#7dff8a', roof: '#d36bff', h: 7 },
  { x: 8, z: 26, hw: 4, hd: 4, color: '#d36bff', roof: '#7dff8a', h: 8 },
];

/** Tường chắn: tường lẻ làm chỗ nấp + 2 bên của các đường hầm */
const WALLS: (Box & { h: number; color: string })[] = [
  // đường hầm 1 (chạy theo trục x, phía +z)
  { x: 0, z: 44.6, hw: 16, hd: 0.7, h: 4.4, color: '#4fc3ff' },
  { x: 0, z: 52.6, hw: 16, hd: 0.7, h: 4.4, color: '#4fc3ff' },
  // đường hầm 2 (chạy theo trục z, phía -x)
  { x: -44.6, z: 0, hw: 0.7, hd: 14, h: 4.4, color: '#ff9f43' },
  { x: -52.6, z: 0, hw: 0.7, hd: 14, h: 4.4, color: '#ff9f43' },
  // tường chắn đạn
  { x: 40, z: 0, hw: 0.8, hd: 8, h: 3.6, color: '#d36bff' },
  { x: 20, z: -48, hw: 9, hd: 0.8, h: 3.6, color: '#ff6b6b' },
  { x: -36, z: -38, hw: 7, hd: 0.8, h: 3.6, color: '#7dff8a' },
  { x: 40, z: 30, hw: 0.8, hd: 7, h: 3.6, color: '#ffd93b' },
  { x: -40, z: 36, hw: 8, hd: 0.8, h: 3.6, color: '#ff6b6b' },
  { x: 30, z: 48, hw: 6, hd: 0.8, h: 3.6, color: '#4fc3ff' },
  { x: -12, z: -52, hw: 6, hd: 0.8, h: 3.6, color: '#d36bff' },
];

/** Mái của các đường hầm (chỉ để nhìn; xe chạy bên dưới) */
const ROOFS: Box[] = [
  { x: 0, z: 48.6, hw: 16.6, hd: 5.2 },
  { x: -48.6, z: 0, hw: 5.2, hd: 14.6 },
];

/** Vật cản hình chữ nhật chặn xe và đạn */
const SOLIDS: Box[] = [...BUILDINGS, ...WALLS];

const SLABS: Slab[] = [
  // cầu trượt: dốc lên rồi bệ cao 5, lao khỏi mép bệ là bay
  { sx: -12, sz: 2, dx: -1, dz: 0, len: 14, wid: 7, h0: 0, h1: 5, color: '#ffd93b' },
  { sx: -26, sz: 2, dx: -1, dz: 0, len: 7, wid: 7, h0: 5, h1: 5, color: '#ff6b6b' },
  // cây cầu: dốc lên, mặt cầu, dốc xuống (bắc qua sông)
  { sx: 0, sz: -14, dx: 0, dz: -1, len: 8, wid: 8, h0: 0, h1: 3.2, color: '#c98a4b' },
  { sx: 0, sz: -22, dx: 0, dz: -1, len: 8, wid: 8, h0: 3.2, h1: 3.2, color: '#d9a066' },
  { sx: 0, sz: -30, dx: 0, dz: -1, len: 8, wid: 8, h0: 3.2, h1: 0, color: '#c98a4b' },
];

/** Hộp bí ẩn: [x, z, độ cao trên mặt đất] — hai hộp nằm trên bệ cầu trượt và mặt cầu */
const BOX_SPOTS: [number, number, number][] = [
  [32.3, 13.4, 0],
  [13.4, 32.3, 0],
  [-13.4, 32.3, 0],
  [-32.3, 13.4, 0],
  [-32.3, -13.4, 0],
  [-13.4, -32.3, 0],
  [13.4, -32.3, 0],
  [32.3, -13.4, 0],
  [-29.5, 2, 5],
  [0, -26, 3.2],
  // vòng ngoài + trong đường hầm
  [51.7, 21.4, 0],
  [21.4, 51.7, 0],
  [-21.4, 51.7, 0],
  [-51.7, 21.4, 0],
  [-51.7, -21.4, 0],
  [-21.4, -51.7, 0],
  [21.4, -51.7, 0],
  [51.7, -21.4, 0],
  [0, 48.6, 0],
  [-48.6, 0, 0],
];

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function slabHeight(s: Slab, x: number, z: number): number {
  const rx = x - s.sx;
  const rz = z - s.sz;
  const u = rx * s.dx + rz * s.dz;
  const v = -rx * s.dz + rz * s.dx;
  if (u < 0 || u > s.len || Math.abs(v) > s.wid / 2) return -Infinity;
  return s.h0 + ((s.h1 - s.h0) * u) / s.len;
}

/** Lăng trụ có mặt trên nghiêng từ h0 (đầu) tới h1 (cuối), dài `len` theo +X, rộng `wid` theo Z, đáy y = 0 */
function slabGeometry(len: number, wid: number, h0: number, h1: number) {
  const w = wid / 2;
  const v = [
    [0, 0, -w], [len, 0, -w], [len, 0, w], [0, 0, w], // đáy
    [0, h0, -w], [len, h1, -w], [len, h1, w], [0, h0, w], // mặt trên
  ];
  const idx = [
    4, 7, 6, 4, 6, 5, // trên
    0, 1, 2, 0, 2, 3, // dưới
    0, 4, 5, 0, 5, 1, // bên (-z)
    3, 2, 6, 3, 6, 7, // bên (+z)
    0, 3, 7, 0, 7, 4, // đầu
    1, 5, 6, 1, 6, 2, // cuối
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const cols = ['#ffe9a8', '#ffd1e3', '#c9f0ff', '#d7f7c2'];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      g.fillStyle = cols[(x + y) % 4];
      g.fillRect(x * 32, y * 32, 32, 32);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  return tex;
}

const lam = (color: string, emissive = '#000000') => new THREE.MeshLambertMaterial({ color, emissive });

export class BattleMap {
  readonly group = new THREE.Group();

  constructor() {
    // sàn
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(BATTLE_RADIUS, BATTLE_RADIUS * 0.94, 6, 64), [
      lam('#c98a4b'),
      new THREE.MeshLambertMaterial({ map: floorTexture() }),
      lam('#c98a4b'),
    ]);
    floor.position.y = -3;
    floor.receiveShadow = true;
    this.group.add(floor);

    // tường bao nhiều màu
    const wallColors = ['#ff4d5a', '#ffe14d', '#4fc3ff', '#7dff8a', '#d36bff', '#ff9f43'];
    const n = 96;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const block = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, (2 * Math.PI * BATTLE_RADIUS) / n + 0.2), lam(wallColors[i % wallColors.length]));
      block.position.set(Math.cos(a) * (BATTLE_RADIUS + 0.9), 1.2, Math.sin(a) * (BATTLE_RADIUS + 0.9));
      block.rotation.y = -a;
      block.castShadow = true;
      this.group.add(block);
    }

    // tường chắn + đường hầm
    for (const w of WALLS) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w.hw * 2, w.h, w.hd * 2), lam(w.color));
      m.position.set(w.x, w.h / 2, w.z);
      m.castShadow = true;
      m.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w.hw * 2 + 0.2, 0.35, w.hd * 2 + 0.2), lam('#ffffff'));
      cap.position.set(w.x, w.h + 0.17, w.z);
      this.group.add(m, cap);
    }
    for (const r of ROOFS) {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(r.hw * 2, 0.6, r.hd * 2), lam('#6a5acd'));
      roof.position.set(r.x, 4.7, r.z);
      roof.castShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(r.hw * 2 + 0.4, 0.25, r.hd * 2 + 0.4), lam('#ffe14d'));
      trim.position.set(r.x, 5.1, r.z);
      this.group.add(roof, trim);
    }

    // cột kẹo
    for (const p of PILLARS) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, 6, 16), lam('#ff9fd0'));
      cyl.position.set(p.x, 3, p.z);
      cyl.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(p.r + 0.05, p.r + 0.05, 1, 16), lam('#ffffff'));
      for (const y of [1.2, 3.2, 5.2]) {
        const s = stripe.clone();
        s.position.set(p.x, y, p.z);
        this.group.add(s);
      }
      const cap = new THREE.Mesh(new THREE.SphereGeometry(p.r * 1.1, 14, 8), lam('#d36bff'));
      cap.position.set(p.x, 6, p.z);
      cap.scale.y = 0.6;
      this.group.add(cyl, cap);
    }

    // vòng xoay ngựa gỗ ở giữa
    const base = new THREE.Mesh(new THREE.CylinderGeometry(CAROUSEL.r, CAROUSEL.r, 1.2, 24), lam('#ffd93b'));
    base.position.y = 0.6;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 6, 10), lam('#ff6b6b'));
    post.position.y = 3.2;
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(CAROUSEL.r + 0.8, 2.6, 24), lam('#4fc3ff'));
    canopy.position.y = 7.2;
    canopy.castShadow = true;
    this.group.add(base, post, canopy);
    const horseColors = ['#ffffff', '#ff9fd0', '#7dff8a', '#ffe14d'];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const horse = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1, 1.4), lam(horseColors[i]));
      horse.position.set(Math.cos(a) * 2.2, 2.2, Math.sin(a) * 2.2);
      horse.rotation.y = -a;
      this.group.add(horse);
    }

    // nhà đồ chơi: khối + mái + núm lego + cửa
    for (const b of BUILDINGS) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2, b.h, b.hd * 2), lam(b.color));
      body.position.set(b.x, b.h / 2, b.z);
      body.castShadow = true;
      body.receiveShadow = true;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(b.hw * 2 + 0.6, 1.2, b.hd * 2 + 0.6), lam(b.roof));
      roof.position.set(b.x, b.h + 0.6, b.z);
      this.group.add(body, roof);
      for (const sx of [-1.8, 1.8]) {
        for (const sz of [-1.8, 1.8]) {
          const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.6, 12), lam(b.roof));
          stud.position.set(b.x + sx, b.h + 1.5, b.z + sz);
          this.group.add(stud);
        }
      }
      // cửa sổ + cửa ra vào (4 mặt)
      for (let f = 0; f < 4; f++) {
        const ang = (f * Math.PI) / 2;
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 0.15), lam('#e8f7ff', '#335577'));
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.8, 0.15), lam('#7a4a26'));
        const off = (f % 2 ? b.hw : b.hd) + 0.05;
        const place = (m: THREE.Mesh, up: number, side: number) => {
          m.position.set(b.x + Math.sin(ang) * off + Math.cos(ang) * side, up, b.z + Math.cos(ang) * off - Math.sin(ang) * side);
          m.rotation.y = ang;
          this.group.add(m);
        };
        place(win, b.h * 0.65, -1.9);
        place(win.clone(), b.h * 0.65, 1.9);
        place(door, 1.4, 0);
      }
    }

    // cầu trượt + cây cầu (dốc / bệ)
    for (const s of SLABS) {
      const m = new THREE.Mesh(slabGeometry(s.len, s.wid, s.h0, s.h1), lam(s.color));
      m.position.set(s.sx, 0, s.sz);
      m.rotation.y = Math.atan2(-s.dz, s.dx);
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    }
    const rail = lam('#ffffff');
    // lan can cầu
    for (const side of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 8), rail);
      r.position.set(side * 3.9, 4.2, -26);
      this.group.add(r);
      for (const z of [-22.2, -26, -29.8]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.1, 0.3), rail);
        p.position.set(side * 3.9, 3.7, z);
        this.group.add(p);
      }
    }
  }

  /** Vị trí hộp bí ẩn theo toạ độ thế giới */
  boxPositions(center: THREE.Vector3): THREE.Vector3[] {
    return BOX_SPOTS.map(([x, z, h]) => new THREE.Vector3(center.x + x, 1.3 + h, center.z + z));
  }

  /** Điểm xuất hiện vật phẩm lá chắn / vỏ chuối (toạ độ thế giới) */
  itemSpots(center: THREE.Vector3): THREE.Vector3[] {
    const spots: [number, number][] = [
      [20, 6], [-16, -6], [8, -18], [-6, 20], [34, -30], [-30, 30],
      [50, -8], [-10, 56], [10, 40], [-30, -10], [30, 22], [0, -46],
    ];
    return spots.map(([x, z]) => new THREE.Vector3(center.x + x, 1.3, center.z + z));
  }

  /** Độ cao mặt sàn tại (x, z) — dốc cầu trượt, bệ, mặt cầu */
  heightAt(x: number, z: number): number {
    let h = 0;
    for (const s of SLABS) h = Math.max(h, slabHeight(s, x, z));
    return h;
  }

  /** Điểm (x, z) nằm trong vật cản (cột, nhà, vòng xoay) hoặc ngoài tường */
  blocked(x: number, z: number): boolean {
    if (Math.hypot(x, z) > BATTLE_RADIUS - 0.3) return true;
    for (const c of CIRCLES) if (Math.hypot(x - c.x, z - c.z) < c.r) return true;
    for (const b of SOLIDS) if (Math.abs(x - b.x) < b.hw && Math.abs(z - b.z) < b.hd) return true;
    return false;
  }

  /** Khoảng cách từ (ox, oz) theo hướng đơn vị (dx, dz) tới vật cản / tường gần nhất, tối đa `max` */
  ray(ox: number, oz: number, dx: number, dz: number, max: number): number {
    let best = max;
    // tường tròn (xuất phát từ bên trong)
    {
      const b = ox * dx + oz * dz;
      const c = ox * ox + oz * oz - BATTLE_RADIUS * BATTLE_RADIUS;
      const disc = b * b - c;
      if (disc > 0) {
        const t = -b + Math.sqrt(disc);
        if (t > 0) best = Math.min(best, t);
      }
    }
    for (const c of CIRCLES) {
      const fx = ox - c.x;
      const fz = oz - c.z;
      const b = fx * dx + fz * dz;
      const cc = fx * fx + fz * fz - c.r * c.r;
      const disc = b * b - cc;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0) best = Math.min(best, t);
    }
    for (const bd of SOLIDS) {
      let t0 = 0;
      let t1 = best;
      let ok = true;
      for (const [o, d, lo, hi] of [
        [ox, dx, bd.x - bd.hw, bd.x + bd.hw],
        [oz, dz, bd.z - bd.hd, bd.z + bd.hd],
      ] as const) {
        if (Math.abs(d) < 1e-6) {
          if (o < lo || o > hi) ok = false;
        } else {
          let a = (lo - o) / d;
          let b = (hi - o) / d;
          if (a > b) [a, b] = [b, a];
          t0 = Math.max(t0, a);
          t1 = Math.min(t1, b);
        }
      }
      if (ok && t0 <= t1 && t0 > 0) best = Math.min(best, t0);
    }
    return best;
  }

  /** Đẩy xe ra khỏi tường, cột, nhà, vòng xoay và dòng sông (toạ độ thế giới; `center` = tâm sân) */
  constrain(car: Car, center: THREE.Vector3) {
    const x = car.pos.x - center.x;
    const z = car.pos.z - center.z;
    const d = Math.hypot(x, z) || 1;
    const limit = BATTLE_RADIUS - CAR_RADIUS;
    if (d > limit) car.hitWall(x / d, z / d, d - limit);
    for (const c of CIRCLES) {
      const qx = c.x - x;
      const qz = c.z - z;
      const q = Math.hypot(qx, qz) || 1;
      const min = c.r + CAR_RADIUS;
      if (q < min) car.hitWall(qx / q, qz / q, min - q);
    }
    for (const b of SOLIDS) this.pushBox(car, x, z, b, CAR_RADIUS);
  }

  private pushBox(car: Car, x: number, z: number, b: Box, pad: number) {
    const px = clamp(x, b.x - b.hw, b.x + b.hw);
    const pz = clamp(z, b.z - b.hd, b.z + b.hd);
    const dx = px - x;
    const dz = pz - z;
    const d = Math.hypot(dx, dz);
    if (d >= pad) return;
    if (d > 1e-4) {
      car.hitWall(dx / d, dz / d, pad - d);
      return;
    }
    // tâm xe nằm trong hộp: thoát ra theo mặt gần nhất
    const ox = b.hw - Math.abs(x - b.x);
    const oz = b.hd - Math.abs(z - b.z);
    if (ox < oz) car.hitWall(-(Math.sign(x - b.x) || 1), 0, ox + pad);
    else car.hitWall(0, -(Math.sign(z - b.z) || 1), oz + pad);
  }

  /** Điểm xuất phát / hồi sinh: vòng ngoài (không có vật cản), quay mặt vào tâm */
  ringSpot(angle: number, center: THREE.Vector3): { pos: THREE.Vector3; heading: number } {
    const d = BATTLE_RADIUS - 8;
    const pos = new THREE.Vector3(center.x + Math.cos(angle) * d, 0, center.z + Math.sin(angle) * d);
    return { pos, heading: Math.atan2(center.x - pos.x, center.z - pos.z) };
  }
}
