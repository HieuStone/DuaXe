import * as THREE from 'three';
import { CAR_RADIUS, type Car, type World } from './car';

export const HALF_WIDTH = 8; // nửa bề rộng mặt đường
export const CURB = 1.2; // bề rộng vỉa đỏ trắng
export const WALL = HALF_WIDTH + 3.2; // khoảng cách từ tim đường tới rào chắn
const SAMPLES = 800;

export type TrackTheme = 'meadow' | 'snow';

/** Một map đua. Toạ độ trong `layout/gates/boxes/ice` tính tương đối so với `origin`. */
export interface TrackDef {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  /** vị trí map trong thế giới — các map đặt xa nhau (ngoài tầm sương mù) */
  origin: [number, number];
  /** điểm điều khiển tim đường (x, z), theo chiều đua */
  layout: [number, number][];
  /** trạm chọn vật phẩm (đặt trên đoạn thẳng) */
  gates: [number, number][];
  /** hàng hộp quà ngẫu nhiên */
  boxes: [number, number][];
  /** tâm các đoạn mặt băng trơn trượt */
  ice?: [number, number][];
  theme: TrackTheme;
  sky: string;
  ground: string;
  asphalt: string;
  barrierColors: string[];
  seed: number;
}

export const TRACKS: TrackDef[] = [
  {
    id: 'meadow',
    name: 'Đồng Cỏ Đồ Chơi',
    emoji: '🌳',
    desc: '2 đoạn thẳng dài, chicane bên phải, đoạn lượn sóng phía trên',
    origin: [0, 0],
    layout: [
      // đoạn thẳng xuất phát (dài ~170) — có trạm vật phẩm
      [-60, -110], [0, -110], [60, -110], [110, -110],
      // cua phải + chicane
      [140, -85], [142, -40], [106, -4], [132, 36], [126, 80], [95, 115],
      // đoạn trên lượn sóng
      [40, 120], [0, 95], [-40, 120], [-100, 122], [-136, 96],
      // đoạn thẳng bên trái (dài ~155) — có trạm vật phẩm thứ 2
      [-140, 40], [-140, -10], [-140, -60],
      [-122, -100],
    ],
    gates: [[30, -110], [-140, 15]],
    boxes: [[141, -60], [20, 108], [-90, 122]],
    theme: 'meadow',
    sky: '#9ad8ff',
    ground: '#86d46f',
    asphalt: '#4a4e69',
    barrierColors: ['#ff4d5a', '#ffe14d', '#4fc3ff', '#7dff8a', '#d36bff', '#ff9f43'],
    seed: 1234,
  },
  {
    id: 'snow',
    name: 'Núi Tuyết',
    emoji: '❄️',
    desc: 'Có đoạn mặt BĂNG trơn trượt — vào cua phải nhả ga sớm!',
    origin: [0, -1400],
    layout: [
      // đoạn thẳng xuất phát dài (~210) — trạm vật phẩm
      [-110, -90], [-40, -90], [30, -90], [100, -90],
      // cua phải đi lên
      [135, -60], [135, -10],
      // chữ S trên băng
      [110, 30], [60, 40], [30, 70],
      // vòng ra phải phía trên
      [50, 115],
      // đoạn thẳng trên (~170) — trạm vật phẩm 2
      [-10, 125], [-70, 125], [-120, 110],
      // sườn trái có khúc lõm vào
      [-140, 60], [-110, 20], [-140, -20], [-140, -60],
    ],
    gates: [[-5, -90], [-40, 125]],
    boxes: [[135, -35], [-125, 40], [40, 100]],
    ice: [[75, 38], [-140, -40]],
    theme: 'snow',
    sky: '#cfe6ff',
    ground: '#f4f8ff',
    asphalt: '#5a6380',
    barrierColors: ['#ffffff', '#9fd8ff', '#ff4d5a', '#ffffff', '#c9e8ff', '#7dc4ff'],
    seed: 4242,
  },
];

export function getTrackDef(id: string | null): TrackDef {
  return TRACKS.find((t) => t.id === id) ?? TRACKS[0];
}

export interface TrackInfo {
  index: number;
  /** Khoảng cách có dấu từ tim đường (dương = bên trái theo chiều đua) */
  lateral: number;
}

/** RNG có seed: mọi máy sinh cùng một bản đồ (quan trọng khi làm multiplayer). */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Track implements World {
  readonly group = new THREE.Group();
  readonly points: THREE.Vector3[] = [];
  readonly tangents: THREE.Vector3[] = [];
  readonly lefts: THREE.Vector3[] = [];
  readonly count = SAMPLES;
  /** mẫu nào nằm trên mặt băng */
  readonly ice: boolean[] = new Array(SAMPLES).fill(false);
  readonly origin: THREE.Vector3;

  constructor(readonly def: TrackDef) {
    this.origin = new THREE.Vector3(def.origin[0], 0, def.origin[1]);
    const curve = new THREE.CatmullRomCurve3(
      def.layout.map(([x, z]) => new THREE.Vector3(x + def.origin[0], 0, z + def.origin[1])),
      true,
      'centripetal',
    );
    const pts = curve.getSpacedPoints(SAMPLES);
    for (let i = 0; i < SAMPLES; i++) this.points.push(pts[i]);
    for (let i = 0; i < SAMPLES; i++) {
      const a = this.points[(i - 1 + SAMPLES) % SAMPLES];
      const b = this.points[(i + 1) % SAMPLES];
      const t = b.clone().sub(a).normalize();
      this.tangents.push(t);
      this.lefts.push(new THREE.Vector3(t.z, 0, -t.x));
    }
    for (const [x, z] of def.ice ?? []) {
      const c = this.locateGlobal(this.abs(x, z)).index;
      for (let k = -30; k <= 30; k++) this.ice[(c + k + SAMPLES) % SAMPLES] = true;
    }
    this.build();
  }

  /** Tìm điểm gần nhất trên tim đường, tìm quanh `hint` cho nhanh. */
  locate(pos: THREE.Vector3, hint: number, range = 40): TrackInfo {
    let best = hint;
    let bestD = Infinity;
    for (let k = -range; k <= range; k++) {
      const i = (((hint + k) % SAMPLES) + SAMPLES) % SAMPLES;
      const p = this.points[i];
      const dx = pos.x - p.x;
      const dz = pos.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const p = this.points[best];
    const l = this.lefts[best];
    return { index: best, lateral: (pos.x - p.x) * l.x + (pos.z - p.z) * l.z };
  }

  /** Toạ độ tương đối map → toạ độ thế giới */
  abs(x: number, z: number) {
    return new THREE.Vector3(x + this.def.origin[0], 0, z + this.def.origin[1]);
  }

  gateSpots() {
    return this.def.gates.map(([x, z]) => this.abs(x, z));
  }

  boxSpots() {
    return this.def.boxes.map(([x, z]) => this.abs(x, z));
  }

  surface(car: Car) {
    const info = this.locate(car.pos, car.trackIndex);
    car.trackIndex = info.index;
    car.offroad = Math.abs(info.lateral) > HALF_WIDTH + 0.6;
    car.onIce = !car.offroad && this.ice[info.index];
  }

  constrain(car: Car) {
    const after = this.locate(car.pos, car.trackIndex, 6);
    const limit = WALL - CAR_RADIUS;
    if (Math.abs(after.lateral) > limit) {
      const n = this.lefts[after.index];
      const sgn = Math.sign(after.lateral);
      car.hitWall(n.x * sgn, n.z * sgn, Math.abs(after.lateral) - limit);
    }
  }

  locateGlobal(pos: THREE.Vector3): TrackInfo {
    return this.locate(pos, 0, SAMPLES / 2);
  }

  headingAt(i: number): number {
    const t = this.tangents[i];
    return Math.atan2(t.x, t.z);
  }

  // ------------------------------------------------------------------ dựng hình

  private build() {
    // Mặt đất
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: this.def.ground }),
    );
    ground.position.copy(this.origin);
    ground.position.y = -0.15; // thấp hơn mặt đường để tránh nhấp nháy (z-fighting)
    ground.receiveShadow = true;
    this.group.add(ground);

    const asphalt = new THREE.Color(this.def.asphalt);
    const red = new THREE.Color('#ff4d5a');
    const white = new THREE.Color('#ffffff');
    const yellow = new THREE.Color('#ffe14d');

    this.group.add(this.ribbon(-HALF_WIDTH, HALF_WIDTH, 0.03, () => asphalt));
    const curbColor = (i: number) => (Math.floor(i / 4) % 2 ? red : white);
    this.group.add(this.ribbon(HALF_WIDTH, HALF_WIDTH + CURB, 0.06, curbColor));
    this.group.add(this.ribbon(-HALF_WIDTH - CURB, -HALF_WIDTH, 0.06, curbColor));
    // Vạch giữa đứt quãng
    this.group.add(this.ribbon(-0.25, 0.25, 0.07, () => yellow, (i) => Math.floor(i / 5) % 2 === 0 && !this.ice[i]));
    // Mặt băng: sọc xanh nhạt lấp lánh
    if (this.ice.some(Boolean)) {
      const iceA = new THREE.Color('#bfe9ff');
      const iceB = new THREE.Color('#e3f6ff');
      this.group.add(this.ribbon(-HALF_WIDTH, HALF_WIDTH, 0.05, (i) => (Math.floor(i / 3) % 2 ? iceA : iceB), (i) => this.ice[i]));
    }

    this.buildStartLine();
    this.buildBarriers();
    if (this.def.theme === 'snow') this.buildSnowProps();
    else this.buildProps();
  }

  private ribbon(
    inner: number,
    outer: number,
    y: number,
    color: (i: number) => THREE.Color,
    include: (i: number) => boolean = () => true,
  ): THREE.Mesh {
    const pos: number[] = [];
    const col: number[] = [];
    const v = (p: THREE.Vector3, l: THREE.Vector3, off: number) => [p.x + l.x * off, y, p.z + l.z * off];
    for (let i = 0; i < SAMPLES; i++) {
      if (!include(i)) continue;
      const j = (i + 1) % SAMPLES;
      const a = v(this.points[i], this.lefts[i], inner);
      const b = v(this.points[i], this.lefts[i], outer);
      const c = v(this.points[j], this.lefts[j], inner);
      const d = v(this.points[j], this.lefts[j], outer);
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
      const cc = color(i);
      for (let k = 0; k < 6; k++) col.push(cc.r, cc.g, cc.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const normals = new Float32Array(pos.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({ vertexColors: true }),
    );
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildStartLine() {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 4;
    const g = c.getContext('2d')!;
    for (let x = 0; x < 16; x++)
      for (let y = 0; y < 4; y++) {
        g.fillStyle = (x + y) % 2 ? '#111' : '#fff';
        g.fillRect(x, y, 1, 1);
      }
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF_WIDTH * 2, 3).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map: tex }),
    );
    line.position.copy(this.points[0]).setY(0.08);
    line.rotation.y = this.headingAt(0);
    line.receiveShadow = true;
    this.group.add(line);

    // Cổng xuất phát
    const mat = new THREE.MeshLambertMaterial({ color: '#3a1d6e' });
    const l = this.lefts[0];
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.8, 7, 0.8), mat);
      post.position.copy(this.points[0]).addScaledVector(l, s * (WALL + 0.5)).setY(3.5);
      post.castShadow = true;
      this.group.add(post);
    }
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(WALL * 2 + 1.8, 1.6, 0.4),
      new THREE.MeshLambertMaterial({ color: '#ffe14d' }),
    );
    banner.position.copy(this.points[0]).setY(7.2);
    banner.rotation.y = this.headingAt(0);
    banner.castShadow = true;
    this.group.add(banner);
  }

  /** Rào chắn hai bên kiểu khối đồ chơi nhiều màu (InstancedMesh cho nhẹ). */
  private buildBarriers() {
    const step = 5;
    const per = Math.ceil(SAMPLES / step);
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.2, 1.2, 2.8),
      new THREE.MeshLambertMaterial(),
      per * 2,
    );
    const palette = this.def.barrierColors.map((c) => new THREE.Color(c));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    let n = 0;
    for (let i = 0; i < SAMPLES; i += step) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.headingAt(i));
      for (const side of [-1, 1]) {
        p.copy(this.points[i]).addScaledVector(this.lefts[i], side * (WALL + 0.6)).setY(0.6);
        m.compose(p, q, s);
        mesh.setMatrixAt(n, m);
        mesh.setColorAt(n, palette[(i / step + (side > 0 ? 3 : 0)) % palette.length]);
        n++;
      }
    }
    mesh.count = n;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** Đồ trang trí: khối đồ chơi, cây, bóng — đặt ngẫu nhiên (có seed) ngoài đường đua. */
  /** Chọn vị trí ngẫu nhiên (có seed) cách xa đường đua */
  private propSpots(rand: () => number) {
    const farFromTrack = (x: number, z: number, margin: number) => {
      for (let i = 0; i < SAMPLES; i += 4) {
        const p = this.points[i];
        const dx = x - p.x;
        const dz = z - p.z;
        if (dx * dx + dz * dz < margin * margin) return false;
      }
      return true;
    };
    return (count: number, margin: number) => {
      const out: [number, number][] = [];
      let guard = 0;
      while (out.length < count && guard++ < count * 30) {
        const x = this.origin.x + (rand() - 0.5) * 420;
        const z = this.origin.z + (rand() - 0.5) * 420;
        if (farFromTrack(x, z, margin)) out.push([x, z]);
      }
      return out;
    };
  }

  /** Map tuyết: thông phủ tuyết, người tuyết, gậy kẹo, pha lê băng, hộp quà */
  private buildSnowProps() {
    const rand = mulberry32(this.def.seed);
    const spots = this.propSpots(rand);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const one = (k: number) => v(k, k, k);

    // thông phủ tuyết: tán xanh đậm + chóp trắng
    const pines = spots(150, WALL + 5);
    const green = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 7, 7), new THREE.MeshLambertMaterial({ color: '#1f6b4a' }), pines.length);
    const cap = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 3, 7), new THREE.MeshLambertMaterial({ color: '#ffffff' }), pines.length);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.4, 0.5, 2, 6), new THREE.MeshLambertMaterial({ color: '#7a4a26' }), pines.length);
    pines.forEach(([x, z], i) => {
      const k = 0.8 + rand() * 0.9;
      m.compose(v(x, k, z), q, one(k));
      trunk.setMatrixAt(i, m);
      m.compose(v(x, 5.2 * k, z), q, one(k));
      green.setMatrixAt(i, m);
      m.compose(v(x, 8 * k, z), q, one(k));
      cap.setMatrixAt(i, m);
    });
    green.castShadow = cap.castShadow = true;
    this.group.add(green, cap, trunk);

    // người tuyết
    const snowmen = spots(26, WALL + 6);
    const white = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    const coal = new THREE.MeshLambertMaterial({ color: '#222222' });
    const carrot = new THREE.MeshLambertMaterial({ color: '#ff8a2a' });
    const scarfColors = ['#ff4d5a', '#4fc3ff', '#7dff8a', '#ffe14d'];
    snowmen.forEach(([x, z], i) => {
      const g = new THREE.Group();
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number) => {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(px, py, pz);
        mesh.castShadow = true;
        g.add(mesh);
        return mesh;
      };
      add(new THREE.SphereGeometry(1.4, 14, 10), white, 0, 1.3, 0);
      add(new THREE.SphereGeometry(1.0, 14, 10), white, 0, 3.1, 0);
      add(new THREE.SphereGeometry(0.7, 14, 10), white, 0, 4.4, 0);
      add(new THREE.ConeGeometry(0.15, 0.7, 8).rotateX(Math.PI / 2), carrot, 0, 4.4, 0.9);
      for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.09, 6, 5), coal, sx * 0.25, 4.6, 0.6);
      add(new THREE.CylinderGeometry(0.55, 0.55, 0.8, 12), coal, 0, 5.3, 0);
      add(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 12), coal, 0, 4.95, 0);
      const scarf = add(new THREE.TorusGeometry(0.75, 0.18, 6, 14).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: scarfColors[i % 4] }), 0, 3.8, 0);
      scarf.scale.y = 0.6;
      g.position.set(x, 0, z);
      g.rotation.y = rand() * Math.PI * 2;
      g.scale.setScalar(1.2 + rand() * 0.8);
      this.group.add(g);
    });

    // gậy kẹo sọc đỏ trắng
    const canes = spots(40, WALL + 4);
    const red = new THREE.MeshLambertMaterial({ color: '#ff3b4a' });
    canes.forEach(([x, z]) => {
      const g = new THREE.Group();
      for (let k = 0; k < 6; k++) {
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1, 10), k % 2 ? white : red);
        seg.position.y = 0.5 + k;
        seg.castShadow = true;
        g.add(seg);
      }
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.35, 8, 12, Math.PI), red);
      hook.position.set(0.8, 6, 0);
      g.add(hook);
      g.position.set(x, 0, z);
      g.rotation.y = rand() * Math.PI * 2;
      g.scale.setScalar(1 + rand() * 0.8);
      this.group.add(g);
    });

    // pha lê băng + hộp quà
    const crystals = spots(40, WALL + 5);
    const iceMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(1.6),
      new THREE.MeshLambertMaterial({ color: '#9fdcff', emissive: '#1d4f70', transparent: true, opacity: 0.8 }),
      crystals.length,
    );
    const e = new THREE.Euler();
    crystals.forEach(([x, z], i) => {
      const k = 0.8 + rand() * 1.6;
      q.setFromEuler(e.set(rand(), rand() * 3, 0));
      m.compose(v(x, 1.4 * k, z), q, v(k * 0.7, k * 1.6, k * 0.7));
      iceMesh.setMatrixAt(i, m);
    });
    this.group.add(iceMesh);
    const gifts = spots(50, WALL + 5);
    const giftMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), gifts.length);
    const giftColors = ['#ff4d5a', '#4fc3ff', '#7dff8a', '#d36bff', '#ffe14d'].map((c) => new THREE.Color(c));
    gifts.forEach(([x, z], i) => {
      const k = 1.5 + rand() * 2.5;
      q.setFromEuler(e.set(0, rand() * 3, 0));
      m.compose(v(x, k / 2, z), q, one(k));
      giftMesh.setMatrixAt(i, m);
      giftMesh.setColorAt(i, giftColors[Math.floor(rand() * giftColors.length)]);
    });
    giftMesh.castShadow = true;
    this.group.add(giftMesh);
  }

  private buildProps() {
    const rand = mulberry32(this.def.seed);
    const farFromTrack = (x: number, z: number, margin: number) => {
      for (let i = 0; i < SAMPLES; i += 4) {
        const p = this.points[i];
        const dx = x - p.x;
        const dz = z - p.z;
        if (dx * dx + dz * dz < margin * margin) return false;
      }
      return true;
    };
    const spots = (count: number, margin: number) => {
      const out: [number, number][] = [];
      let guard = 0;
      while (out.length < count && guard++ < count * 30) {
        const x = this.origin.x + (rand() - 0.5) * 420;
        const z = this.origin.z + (rand() - 0.5) * 420;
        if (farFromTrack(x, z, margin)) out.push([x, z]);
      }
      return out;
    };
    const palette = ['#ff4d5a', '#ffe14d', '#4fc3ff', '#d36bff', '#ff9f43', '#ffffff'].map(
      (c) => new THREE.Color(c),
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();

    // Khối đồ chơi
    const blockSpots = spots(110, WALL + 6);
    const blocks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial(),
      blockSpots.length,
    );
    blockSpots.forEach(([x, z], i) => {
      const size = 2 + rand() * 4;
      q.setFromEuler(e.set(0, rand() * Math.PI, 0));
      m.compose(new THREE.Vector3(x, size / 2, z), q, new THREE.Vector3(size, size, size));
      blocks.setMatrixAt(i, m);
      blocks.setColorAt(i, palette[Math.floor(rand() * palette.length)]);
    });
    blocks.castShadow = true;
    this.group.add(blocks);

    // Cây kiểu đồ chơi (tán hình nón + thân)
    const treeSpots = spots(120, WALL + 5);
    const crowns = new THREE.InstancedMesh(
      new THREE.ConeGeometry(2.4, 6, 7),
      new THREE.MeshLambertMaterial({ color: '#2f9e55' }),
      treeSpots.length,
    );
    const trunks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.4, 0.5, 2, 6),
      new THREE.MeshLambertMaterial({ color: '#8b5a2b' }),
      treeSpots.length,
    );
    treeSpots.forEach(([x, z], i) => {
      const s = 0.8 + rand() * 0.8;
      q.identity();
      m.compose(new THREE.Vector3(x, 1 * s, z), q, new THREE.Vector3(s, s, s));
      trunks.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(x, 5 * s, z), q, new THREE.Vector3(s, s, s));
      crowns.setMatrixAt(i, m);
    });
    crowns.castShadow = trunks.castShadow = true;
    this.group.add(crowns, trunks);

    // Bóng
    const ballSpots = spots(30, WALL + 5);
    const balls = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshLambertMaterial(),
      ballSpots.length,
    );
    ballSpots.forEach(([x, z], i) => {
      const r = 1 + rand() * 1.5;
      q.identity();
      m.compose(new THREE.Vector3(x, r, z), q, new THREE.Vector3(r, r, r));
      balls.setMatrixAt(i, m);
      balls.setColorAt(i, palette[Math.floor(rand() * palette.length)]);
    });
    balls.castShadow = true;
    this.group.add(balls);
  }
}
