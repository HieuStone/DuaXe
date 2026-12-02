import * as THREE from 'three';
import { CAR_RADIUS, type Car, type World } from './car';
import { CUT_ENTER_MIN, Cut, type ShortcutDef } from './shortcut';

export const HALF_WIDTH = 10; // nửa bề rộng mặt đường
export const CURB = 1.2; // bề rộng vỉa đỏ trắng
export const WALL = HALF_WIDTH + 3.2; // khoảng cách từ tim đường tới rào chắn
/** khoảng cách (đơn vị thế giới) giữa 2 mẫu liên tiếp trên tim đường */
const SPACING = 1.2;
/** độ dày mặt cầu vượt */
const DECK_T = 1.6;
/** bệ phóng nhỏ: chiều dài dốc, độ cao, thời gian tăng tốc */
const PAD_LENGTH = 9;
const PAD_HEIGHT = 1.5;
const PAD_BOOST = 1.8;
/** cú đẩy tức thì (đơn vị/s) khi vừa lên bệ */
const PAD_KICK = 9;
/** nửa bề ngang bệ (cả bệ rộng ~5.4: vừa đủ cho 1 xe) */
export const PAD_W = 2.7;
/** nửa bề ngang xe, dùng để xét xe nằm trọn / chỉ lấn một nửa lên bệ */
export const PAD_CAR_HALF = 1.0;

export type TrackTheme = 'meadow' | 'snow' | 'desert' | 'city';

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
  /** Cầu vượt: `from`→`to` là đoạn mặt cầu nằm ngang trên cao; hai đầu là dốc dài `ramp`. */
  bridges?: { from: [number, number]; to: [number, number]; height: number; ramp: number }[];
  /** Bệ phóng: dốc thẳng dài `ramp` lên cao `height` tại `at`, rồi đứt đường `gap` đơn vị — phải bay qua */
  /** Lối tắt bí mật: cầu gỗ nhỏ một chiều, cuối cầu có hố — rơi thì bị đưa về trước cửa vào */
  shortcuts?: ShortcutDef[];
  /**
   * Bệ phóng nhỏ trên đường: dốc thấp ngắn chỉ rộng bằng 1 xe, nằm lệch ngẫu nhiên (có seed) trên mặt đường.
   * Xe chạy trọn trên bệ thì nảy lên + tăng tốc; chỉ lấn một nửa lên bệ thì bị LẬT, 2s sau về giữa đường.
   */
  pads?: [number, number][];
  jumps?: { at: [number, number]; height: number; ramp: number; gap: number }[];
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
    desc: 'Đường số 8 dài: CẦU VƯỢT bắc qua giữa sân, cua gấp chữ U, bệ phóng bay qua khe',
    origin: [0, 0],
    layout: [
      // đoạn thẳng xuất phát dài (~190) — trạm vật phẩm
      [-250, -128], [-190, -130], [-130, -130],
      // vòng lên phía giữa sân
      [-80, -112], [-50, -70],
      // CẦU VƯỢT: leo dốc, qua đỉnh ở tâm sân, hạ dốc
      [-24, -32], [0, 0], [24, 32],
      [52, 68], [92, 104],
      // đoạn trên của thùy phải: thẳng rồi cua gấp chữ U
      [150, 130], [215, 135], [255, 120], [270, 92], [245, 68],
      // quay ngược lại dọc theo đoạn dưới
      [190, 62], [150, 40],
      // vòng xuống phía đông rồi chạy ngược về giữa sân
      [165, 0], [235, -20], [262, -62], [232, -108], [170, -122],
      [110, -100], [60, -62],
      // dưới cầu (xe chạy ở mặt đất), lên thùy trái
      [24, -30], [0, 0], [-26, 34],
      [-58, 70], [-100, 104],
      // thùy trái: chicane + bệ phóng
      [-150, 128], [-210, 130], [-262, 104], [-282, 58],
      [-278, 32], [-252, 4], [-268, -36], [-282, -84],
    ],
    gates: [[-190, -130], [150, 126]],
    boxes: [[262, -62], [-282, 58], [-80, -112]],
    pads: [[-120, -130], [190, 134], [-85, 88]],
    bridges: [{ from: [-24, -32], to: [24, 32], height: 11, ramp: 90 }],
    jumps: [{ at: [-190, 129], height: 7, ramp: 26, gap: 26 }],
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
    desc: 'Đường dài có mặt BĂNG trơn, cua chữ U gắt, cầu vượt qua đoạn xuất phát và bệ phóng trên đỉnh núi',
    origin: [0, -1400],
    layout: [
      // đoạn thẳng xuất phát rất dài (~270) — trạm vật phẩm
      [-150, -140], [-80, -140], [10, -140], [100, -140],
      // cua phải rộng đi lên phía đông (có băng)
      [170, -126], [225, -92], [256, -42], [262, 12],
      // cua gấp trên băng
      [244, 56], [200, 72], [158, 56],
      // chữ S leo lên đỉnh
      [132, 84], [156, 128], [118, 160],
      // đoạn thẳng trên đỉnh núi — bệ phóng + trạm vật phẩm
      [50, 166], [-20, 162], [-80, 160],
      // cua gấp chữ U trái rồi lao xuống
      [-130, 160], [-168, 132], [-152, 92], [-108, 64],
      // dốc xuống: cầu vượt bắc qua đoạn xuất phát
      [-98, 20], [-98, -30], [-100, -70],
      [-100, -100], [-100, -140], [-100, -180], [-100, -230],
      // chữ U cuối quay về vạch xuất phát
      [-108, -280], [-165, -296], [-240, -278], [-278, -215], [-262, -160], [-222, -140],
    ],
    gates: [[10, -140], [80, 164]],
    boxes: [[262, 12], [128, 88], [-278, -215]],
    ice: [[225, -92], [200, 72]],
    pads: [[60, -140], [140, -134], [110, 163], [-98, 30], [-30, -140]],
    bridges: [{ from: [-100, -100], to: [-100, -180], height: 11, ramp: 72 }],
    jumps: [{ at: [-30, 162], height: 7, ramp: 26, gap: 26 }],
    theme: 'snow',
    sky: '#cfe6ff',
    ground: '#f4f8ff',
    asphalt: '#5a6380',
    barrierColors: ['#ffffff', '#9fd8ff', '#ff4d5a', '#ffffff', '#c9e8ff', '#7dc4ff'],
    seed: 4242,
  },
  {
    id: 'desert',
    name: 'Sa Mạc Cồn Cát',
    emoji: '🏜️',
    desc: 'Đường dài xuyên sa mạc: bệ phóng qua khe, cầu đá, cua chữ U và một LỐI TẮT bí mật',
    origin: [-1400, 0],
    layout: [
      // đoạn thẳng xuất phát dài — trạm vật phẩm, bệ phóng qua khe
      [-135, -150], [-60, -150], [20, -150], [100, -148],
      [180, -135], [235, -90], [250, -30],
      [250, 40], [225, 100],
      // cua chữ U phía đông bắc
      [185, 155], [130, 165], [100, 130], [130, 95],
      [165, 55], [150, 5], [100, -35], [40, -65],
      [-30, -70], [-85, -40], [-110, 10],
      [-125, 65], [-98, 118], [-58, 155], [-55, 190], [-105, 212],
      [-180, 198], [-240, 140],
      // sườn tây: cầu đá
      [-262, 55], [-264, -30], [-250, -100], [-232, -138], [-195, -152],
    ],
    gates: [[-60, -150], [-5, -70]],
    boxes: [[250, -30], [-110, 10], [185, 155]],
    pads: [[130, -146]],
    bridges: [{ from: [-262, 40], to: [-264, -45], height: 11, ramp: 70 }],
    jumps: [{ at: [30, -150], height: 7, ramp: 26, gap: 26 }],
    shortcuts: [
      {
        path: [[-98, 118], [-96, 150], [-102, 185], [-105, 212]],
        width: 6.5, height: 6, lead: 24, ramp: 18, gap: 14, tail: 12,
      },
    ],
    theme: 'desert',
    sky: '#ffd9a0',
    ground: '#e8c47c',
    asphalt: '#5b4d44',
    barrierColors: ['#ff9f43', '#ffffff', '#c0392b', '#f1c40f', '#ffffff', '#e67e22'],
    seed: 777,
  },
  {
    id: 'city',
    name: 'Thành Phố Neon',
    emoji: '🌃',
    desc: 'Đường phố góc vuông cua gắt, đường cao tốc trên cao, bệ phóng qua khe và lối tắt xuyên phố',
    origin: [-1400, -1400],
    layout: [
      // đoạn thẳng xuất phát dài — trạm vật phẩm, bệ phóng qua khe
      [-110, -160], [-30, -160], [60, -160],
      [130, -155], [172, -125], [182, -75], [182, -48], [150, -20], [100, -10],
      [60, 10], [70, 50], [120, 60], [170, 80], [185, 130], [150, 170],
      // đường cao tốc trên cao
      [60, 175], [-40, 175], [-110, 165], [-140, 130], [-110, 90], [-60, 85],
      [-20, 60], [-30, 20], [-80, 0], [-140, -10], [-195, -40], [-208, -100],
      [-224, -134], [-200, -156], [-160, -161],
    ],
    gates: [[-80, -160], [-205, -70]],
    boxes: [[182, -75], [185, 130], [-140, -10]],
    pads: [[96, -159], [130, -155]],
    bridges: [{ from: [60, 175], to: [-40, 175], height: 11, ramp: 70 }],
    jumps: [{ at: [10, -160], height: 7, ramp: 26, gap: 26 }],
    shortcuts: [
      {
        path: [[182, -48], [184, -5], [182, 40], [186, 85], [185, 130]],
        width: 6.5, height: 6, lead: 16, ramp: 24, gap: 16, tail: 14,
      },
    ],
    theme: 'city',
    sky: '#6aa7ff',
    ground: '#3a3d4d',
    asphalt: '#2f3347',
    barrierColors: ['#ffffff', '#ff4d5a', '#ffffff', '#ffe14d', '#ffffff', '#4fc3ff'],
    seed: 2024,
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
  readonly count: number;
  /** khoảng cách thật giữa 2 mẫu liên tiếp */
  readonly spacing: number;
  /** mẫu nào nằm trên mặt băng */
  readonly ice: boolean[];
  /** độ cao mặt đường tại từng mẫu (0 = mặt đất) */
  readonly heights: number[];
  /** mẫu nằm trong khe đứt đường của bệ phóng (không có mặt đường) */
  readonly gap: boolean[];
  /** mẫu là dốc đắp đất đặc (không phải mặt cầu có trụ đỡ) */
  readonly solid: boolean[];
  /** mẫu thuộc dốc bệ phóng (tô sọc vàng cam) */
  readonly kicker: boolean[];
  /** độ cao thêm của bệ phóng nhỏ tại từng mẫu (chỉ trong dải ngang của bệ) */
  readonly padH: number[];
  /** vị trí ngang (tâm bệ so với tim đường) của bệ tại từng mẫu; NaN = không có bệ */
  readonly padLat: number[];
  /** vệt sáng dưới đèn đường (chỉ hiện ban đêm) */
  private readonly lampGlow = new THREE.Group();
  /** vật liệu cửa sổ toà nhà (map thành phố) */
  private cityMats: THREE.MeshLambertMaterial[] = [];
  /** các lối tắt */
  readonly cuts: Cut[] = [];
  private readonly padList: { c: number; r: number; lat: number }[] = [];
  readonly origin: THREE.Vector3;
  /** độ dài một vòng */
  readonly length: number;

  constructor(readonly def: TrackDef) {
    this.origin = new THREE.Vector3(def.origin[0], 0, def.origin[1]);
    const curve = new THREE.CatmullRomCurve3(
      def.layout.map(([x, z]) => new THREE.Vector3(x + def.origin[0], 0, z + def.origin[1])),
      true,
      'centripetal',
    );
    this.length = curve.getLength();
    const N = (this.count = Math.round(this.length / SPACING));
    this.spacing = this.length / N;
    this.ice = new Array(N).fill(false);
    this.heights = new Array(N).fill(0);
    this.gap = new Array(N).fill(false);
    this.solid = new Array(N).fill(false);
    this.kicker = new Array(N).fill(false);
    this.padH = new Array(N).fill(0);
    this.padLat = new Array(N).fill(NaN);
    const pts = curve.getSpacedPoints(N);
    for (let i = 0; i < N; i++) this.points.push(pts[i]);
    for (let i = 0; i < N; i++) {
      const a = this.points[(i - 1 + N) % N];
      const b = this.points[(i + 1) % N];
      const t = b.clone().sub(a).normalize();
      this.tangents.push(t);
      this.lefts.push(new THREE.Vector3(t.z, 0, -t.x));
    }
    for (const [x, z] of def.ice ?? []) {
      const c = this.locateGlobal(this.abs(x, z)).index;
      for (let k = -30; k <= 30; k++) this.ice[(c + k + N) % N] = true;
    }
    this.buildProfile();
    for (const d of def.shortcuts ?? []) {
      const c = new Cut(d, this.origin);
      c.mainFrom = this.locateGlobal(c.points[0]).index;
      c.mainTo = this.locateGlobal(c.points[c.count - 1]).index;
      this.cuts.push(c);
      this.group.add(c.group);
    }
    this.build();
  }

  /** Hướng đường tại xe (theo lối tắt nếu đang đi lối tắt) — để phát hiện đi ngược chiều */
  tangentOf(car: Car): THREE.Vector3 {
    return car.cut >= 0 ? this.cuts[car.cut].tangents[car.cutIndex] : this.tangents[car.trackIndex];
  }

  /** Tính độ cao mặt đường từ danh sách cầu vượt / bệ phóng */
  private buildProfile() {
    const N = this.count;
    const at = (i: number) => ((i % N) + N) % N;
    const smooth = (t: number) => t * t * (3 - 2 * t);
    for (const b of this.def.bridges ?? []) {
      const a = this.locateGlobal(this.abs(...b.from)).index;
      let e = this.locateGlobal(this.abs(...b.to)).index;
      if (e < a) e += N;
      const r = Math.max(2, Math.round(b.ramp / this.spacing));
      for (let k = a - r; k <= e + r; k++) {
        const t = k < a ? (k - (a - r)) / r : k > e ? 1 - (k - e) / r : 1;
        const i = at(k);
        this.heights[i] = Math.max(this.heights[i], b.height * smooth(t));
        this.solid[i] = k < a || k > e;
      }
    }
    const rand = mulberry32(this.def.seed + 77);
    for (const [x, z] of this.def.pads ?? []) {
      const c = this.locateGlobal(this.abs(x, z)).index;
      const r = Math.max(2, Math.round(PAD_LENGTH / this.spacing));
      const lat = (rand() * 2 - 1) * 6.2;
      this.padList.push({ c, r, lat });
      for (let k = c - r; k <= c; k++) {
        const i = at(k);
        this.padH[i] = Math.max(this.padH[i], (PAD_HEIGHT * (k - (c - r))) / r);
        this.padLat[i] = lat;
      }
    }
    for (const j of this.def.jumps ?? []) {
      const c = this.locateGlobal(this.abs(...j.at)).index;
      const r = Math.max(2, Math.round(j.ramp / this.spacing));
      const g = Math.max(2, Math.round(j.gap / this.spacing));
      for (let k = c - r; k <= c; k++) {
        const i = at(k);
        this.heights[i] = Math.max(this.heights[i], (j.height * (k - (c - r))) / r);
        this.solid[i] = true;
        this.kicker[i] = true;
      }
      for (let k = c + 1; k <= c + g; k++) {
        const i = at(k);
        this.heights[i] = 0;
        this.gap[i] = true;
      }
    }
  }

  /** Độ cao mặt đường dưới `pos` (nội suy giữa 2 mẫu cho mượt), tìm quanh mẫu `idx` */
  heightAt(pos: THREE.Vector3, idx: number): number {
    const N = this.count;
    const p = this.points[idx];
    const t = this.tangents[idx];
    const along = (pos.x - p.x) * t.x + (pos.z - p.z) * t.z;
    const f = Math.min(1, Math.abs(along) / this.spacing);
    const j = (idx + (along >= 0 ? 1 : -1) + N) % N;
    return this.heights[idx] * (1 - f) + this.heights[j] * f;
  }

  /** Độ cao mặt đường dưới xe (Car dùng để bay / hạ cánh) */
  groundHeight(car: Car): number {
    if (car.cut >= 0) return this.cuts[car.cut].heightAt(car.pos, car.cutIndex);
    const idx = car.trackIndex;
    let h = this.heightAt(car.pos, idx);
    // bệ phóng nhỏ chỉ nâng xe khi xe nằm trọn trên bệ
    const lat = this.padLat[idx];
    if (lat === lat && this.padH[idx] > 0) {
      const p = this.points[idx];
      const l = this.lefts[idx];
      const d = (car.pos.x - p.x) * l.x + (car.pos.z - p.z) * l.z - lat;
      if (Math.abs(d) <= PAD_W - PAD_CAR_HALF) h += this.padH[idx];
    }
    return h;
  }

  /** Đặt xe lại giữa đường (sau khi bị lật) */
  recenter(car: Car) {
    if (car.respawnAt >= 0) {
      const i = car.respawnAt;
      car.respawnAt = -1;
      car.placeAt(this.points[i].x, this.heights[i], this.points[i].z, this.headingAt(i), i);
      return;
    }
    if (car.cut >= 0) {
      const c = this.cuts[car.cut];
      const k = c.locate(car.pos, car.cutIndex, 20).index;
      const j = c.gap[k] ? Math.max(0, k - 12) : k;
      car.placeAt(c.points[j].x, c.heights[j], c.points[j].z, Math.atan2(c.tangents[j].x, c.tangents[j].z), c.mainIndexAt(j, this.count));
      return;
    }
    let i = this.locate(car.pos, car.trackIndex, 20).index;
    // đứng ngay trên / trước bệ thì dời tới ngay sau bệ để khỏi bị lật lại lần nữa
    for (let k = 0; k < 24 && this.padLat[i] === this.padLat[i]; k++) i = (i + 1) % this.count;
    if (this.padList.some((p) => i > p.c - 3 && i <= p.c + 3)) i = (i + 4) % this.count;
    car.placeAt(this.points[i].x, this.heights[i], this.points[i].z, this.headingAt(i), i);
  }

  /** Tìm điểm gần nhất trên tim đường, tìm quanh `hint` cho nhanh. */
  locate(pos: THREE.Vector3, hint: number, range = 40): TrackInfo {
    const N = this.count;
    let best = hint;
    let bestD = Infinity;
    for (let k = -range; k <= range; k++) {
      const i = (((hint + k) % N) + N) % N;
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
    if (car.cut >= 0) {
      const c = this.cuts[car.cut];
      const ci = c.locate(car.pos, car.cutIndex);
      car.cutIndex = ci.index;
      car.trackIndex = c.mainIndexAt(ci.index, this.count); // tiến độ tính theo đường chính
      car.offroad = false;
      car.onIce = false;
      return;
    }
    const info = this.locate(car.pos, car.trackIndex);
    car.trackIndex = info.index;
    // rơi xuống khe của bệ phóng = rơi xuống đất cỏ bên dưới → chậm
    car.offroad = Math.abs(info.lateral) > HALF_WIDTH + 0.6 || (this.gap[info.index] && car.pos.y < 1.5);
    const padLat = this.padLat[info.index];
    if (padLat === padLat && this.padH[info.index] > 0.45 && !car.airborne && car.flipTime <= 0) {
      const d = Math.abs(info.lateral - padLat);
      if (d <= PAD_W - PAD_CAR_HALF) {
        // chạy trọn trên bệ: tăng tốc
        if (car.boostTime < 0.3) {
          // vừa lên bệ: bật thêm một cú đẩy tức thì rồi tăng tốc kéo dài
          car.boostFired = Math.max(car.boostFired, 2);
          car.vel.x += Math.sin(car.heading) * PAD_KICK;
          car.vel.z += Math.cos(car.heading) * PAD_KICK;
        }
        car.boostTime = Math.max(car.boostTime, PAD_BOOST);
      } else if (d < PAD_W + PAD_CAR_HALF) {
        car.flip(); // chỉ một nửa xe lên bệ → lật
      }
    }
    car.onIce = !car.offroad && this.ice[info.index] && !car.airborne;
  }

  /** Rơi khỏi lối tắt → về đoạn đường chính TRƯỚC cửa vào (khoảng 24 mẫu) */
  private fallOffCut(car: Car, c: Cut) {
    car.cutFall((c.mainFrom - 24 + this.count) % this.count);
  }

  constrain(car: Car) {
    if (car.respawnAt >= 0) return; // đang rơi: chờ đưa về đường chính
    const limit = WALL - CAR_RADIUS * Math.min(1.6, car.size);
    if (car.cut >= 0) {
      const c = this.cuts[car.cut];
      const ci = c.locate(car.pos, car.cutIndex, 6);
      // hết cầu, đã nhảy qua hố: nhập lại đường chính
      if (ci.index >= c.count - 8) {
        const m = this.locate(car.pos, c.mainTo, 40);
        if (Math.abs(m.lateral) <= limit) {
          car.cut = -1;
          car.trackIndex = m.index;
          return;
        }
      }
      // một chiều: cửa vào đóng lại sau lưng, không quay đầu ra được
      if (ci.index < CUT_ENTER_MIN) {
        const t = c.tangents[ci.index];
        car.hitWall(-t.x, -t.z, (CUT_ENTER_MIN - ci.index + 1) * c.spacing);
        return;
      }
      // rơi xuống hố ở cuối cầu
      if (c.gap[ci.index] && car.pos.y < 1.5) return this.fallOffCut(car, c);
      // lệch khỏi mép cầu (không có lan can)
      if (Math.abs(ci.lateral) > c.half + 0.3) {
        if (c.heights[ci.index] > 1.2) return this.fallOffCut(car, c);
        // đang ở đoạn dốc thấp: chỉ lăn ra khỏi dốc, trở về đường chính
        car.cut = -1;
        car.trackIndex = this.locate(car.pos, c.mainFrom, 40).index;
      }
      return;
    }
    // lên cầu: chạy vào dốc lối tắt đúng hướng
    for (let k = 0; k < (car.noCut ? 0 : this.cuts.length); k++) {
      const c = this.cuts[k];
      const p0 = c.points[0];
      if ((car.pos.x - p0.x) ** 2 + (car.pos.z - p0.z) ** 2 > 60 * 60 || car.airborne) continue;
      const ci = c.locate(car.pos, 22, 20);
      const t = c.tangents[ci.index];
      const align = Math.sin(car.heading) * t.x + Math.cos(car.heading) * t.z;
      const onMain = this.locate(car.pos, car.trackIndex, 6);
      if (ci.index >= CUT_ENTER_MIN && Math.abs(ci.lateral) <= c.half + 0.3 && align > 0.8 && Math.abs(onMain.lateral) > 9.5) {
        car.cut = k;
        car.cutIndex = ci.index;
        car.pos.y = Math.max(car.pos.y, c.heightAt(car.pos, ci.index));
        return;
      }
    }
    const after = this.locate(car.pos, car.trackIndex, 6);
    if (Math.abs(after.lateral) > limit) {
      // đang ở chỗ rào hở dẫn lên lối tắt (xe người chơi): cho ra khỏi đường
      if (!car.noCut) {
        for (const c of this.cuts) {
          const p0 = c.points[0];
          if ((car.pos.x - p0.x) ** 2 + (car.pos.z - p0.z) ** 2 > 60 * 60) continue;
          const ci = c.locate(car.pos, c.lead + 2, c.lead + 4);
          if (Math.abs(ci.lateral) <= c.half + 3.5) return;
        }
      }
      const n = this.lefts[after.index];
      const sgn = Math.sign(after.lateral);
      car.hitWall(n.x * sgn, n.z * sgn, Math.abs(after.lateral) - limit);
    }
  }

  locateGlobal(pos: THREE.Vector3): TrackInfo {
    return this.locate(pos, 0, Math.floor(this.count / 2));
  }

  headingAt(i: number): number {
    const t = this.tangents[i];
    return Math.atan2(t.x, t.z);
  }

  // ------------------------------------------------------------------ dựng hình

  private build() {
    // Mặt đất
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1100, 1100).rotateX(-Math.PI / 2),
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

    // Dốc bệ phóng: sọc vàng cam báo hiệu
    if (this.kicker.some(Boolean)) {
      const k1 = new THREE.Color('#ffb02e');
      const k2 = new THREE.Color('#fff2b0');
      this.group.add(this.ribbon(-HALF_WIDTH, HALF_WIDTH, 0.09, (i) => (Math.floor(i / 4) % 2 ? k1 : k2), (i) => this.kicker[i]));
    }
    this.buildPads();
    // Khe của bệ phóng: nền đất tối bên dưới
    if (this.gap.some(Boolean)) {
      const pit = new THREE.Color('#3b3355');
      this.group.add(this.ribbon(-HALF_WIDTH - CURB, HALF_WIDTH + CURB, 0.02, () => pit, (i) => this.gap[i], true));
    }
    this.buildSkirts();
    this.buildStartLine();
    this.buildBarriers();
    this.buildLamps();
    if (this.def.theme === 'snow') this.buildSnowProps();
    else if (this.def.theme === 'desert') this.buildDesertProps();
    else if (this.def.theme === 'city') this.buildCityProps();
    else this.buildProps();
  }

  private ribbon(
    inner: number,
    outer: number,
    y: number,
    color: (i: number) => THREE.Color,
    include: (i: number) => boolean = () => true,
    /** true: vẽ cả mẫu trong khe và bỏ qua độ cao (nền khe) */
    flat = false,
  ): THREE.Mesh {
    const N = this.count;
    const pos: number[] = [];
    const col: number[] = [];
    const v = (p: THREE.Vector3, l: THREE.Vector3, off: number, h: number) => [p.x + l.x * off, y + h, p.z + l.z * off];
    for (let i = 0; i < N; i++) {
      if (!include(i)) continue;
      const j = (i + 1) % N;
      if (!flat && (this.gap[i] || this.gap[j])) continue;
      const hi = flat ? 0 : this.heights[i];
      const hj = flat ? 0 : this.heights[j];
      const a = v(this.points[i], this.lefts[i], inner, hi);
      const b = v(this.points[i], this.lefts[i], outer, hi);
      const c = v(this.points[j], this.lefts[j], inner, hj);
      const d = v(this.points[j], this.lefts[j], outer, hj);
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

  /** Ban đêm: bật vệt sáng của đèn đường */
  setNight(on: boolean) {
    this.lampGlow.visible = on;
    // cửa sổ toà nhà sáng rực về đêm
    for (const m of this.cityMats) m.emissiveIntensity = on ? 1.1 : 0.22;
  }

  /** Cột đèn đường hai bên (mặt đất); ban đêm có vệt sáng trên mặt đường */
  private buildLamps() {
    const N = this.count;
    const step = 44;
    const spots: { i: number; side: number }[] = [];
    for (let i = 20, k = 0; i < N; i += step, k++) {
      if (this.gap[i] || this.heights[i] > 0.2 || this.solid[i] || this.padH[i] > 0) continue;
      const side = k % 2 ? 1 : -1;
      const p = this.points[i].clone().addScaledVector(this.lefts[i], side * (WALL + 2.2));
      // bỏ cột nào nằm gần một đoạn đường khác (chỗ giao cắt dưới cầu vượt)
      let blocked = false;
      for (let j = 0; j < N && !blocked; j += 3) {
        const d = Math.min(Math.abs(j - i), N - Math.abs(j - i));
        if (d < 80) continue;
        const q = this.points[j];
        if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (WALL + 4) ** 2) blocked = true;
      }
      if (!blocked) spots.push({ i, side });
    }
    if (!spots.length) return;
    const poles = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.3, 7.6, 6).translate(0, 3.8, 0),
      new THREE.MeshLambertMaterial({ color: '#4a4e69' }),
      spots.length,
    );
    const heads = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.75, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#fff1b0' }),
      spots.length,
    );
    const pools = new THREE.InstancedMesh(
      new THREE.CircleGeometry(11, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ffd48a', transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
      spots.length,
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    spots.forEach(({ i, side }, k) => {
      const base = this.points[i].clone().addScaledVector(this.lefts[i], side * (WALL + 2.2));
      m.compose(base, q, one);
      poles.setMatrixAt(k, m);
      m.compose(base.clone().setY(7.8), q, one);
      heads.setMatrixAt(k, m);
      const onRoad = this.points[i].clone().addScaledVector(this.lefts[i], side * (HALF_WIDTH - 4)).setY(0.13);
      m.compose(onRoad, q, one);
      pools.setMatrixAt(k, m);
    });
    poles.castShadow = true;
    this.group.add(poles, heads);
    this.lampGlow.add(pools);
    this.lampGlow.visible = false;
    this.group.add(this.lampGlow);
  }

  /** Bệ phóng nhỏ: một nêm hẹp, sọc xanh lơ / trắng */
  private buildPads() {
    if (!this.padList.length) return;
    const pos: number[] = [];
    const col: number[] = [];
    const c1 = new THREE.Color('#2fe0ff');
    const c2 = new THREE.Color('#ffffff');
    const side = new THREE.Color('#1c8fb0');
    const at = (i: number, off: number, y: number) => {
      const p = this.points[i];
      const l = this.lefts[i];
      return [p.x + l.x * off, y, p.z + l.z * off];
    };
    const quad = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color) => {
      pos.push(...a, ...b, ...c, ...c, ...b, ...d);
      for (let k = 0; k < 6; k++) col.push(color.r, color.g, color.b);
    };
    const N = this.count;
    for (const { c, r, lat } of this.padList) {
      const lo = lat - PAD_W;
      const hi = lat + PAD_W;
      for (let k = c - r; k < c; k++) {
        const i = (k + N) % N;
        const j = (k + 1 + N) % N;
        const y0 = this.heights[i] + this.padH[i] + 0.05;
        const y1 = this.heights[j] + this.padH[j] + 0.05;
        quad(at(i, lo, y0), at(j, lo, y1), at(i, hi, y0), at(j, hi, y1), Math.floor((k - c) / 2) % 2 ? c1 : c2);
        for (const o of [lo, hi]) quad(at(i, o, y0), at(j, o, y1), at(i, o, 0.02), at(j, o, 0.02), side);
      }
      const i = c % N;
      const y = this.heights[i] + this.padH[i] + 0.05;
      quad(at(i, lo, y), at(i, hi, y), at(i, lo, 0.02), at(i, hi, 0.02), side);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** Thành bên + gầm của cầu vượt / dốc (để nhìn từ dưới hoặc từ bên cạnh không bị rỗng) + trụ đỡ */
  private buildSkirts() {
    const N = this.count;
    const edge = HALF_WIDTH + CURB;
    const pos: number[] = [];
    const col: number[] = [];
    const concrete = [new THREE.Color('#8d8fa8'), new THREE.Color('#7b7d96')];
    const bottom = (i: number) => (this.solid[i] ? -0.15 : Math.max(-0.15, this.heights[i] - DECK_T));
    const quad = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color) => {
      pos.push(...a, ...b, ...c, ...c, ...b, ...d);
      for (let k = 0; k < 6; k++) col.push(color.r, color.g, color.b);
    };
    const at = (i: number, off: number, y: number) => {
      const p = this.points[i];
      const l = this.lefts[i];
      return [p.x + l.x * off, y, p.z + l.z * off];
    };
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      if (this.gap[i]) continue;
      if (this.heights[i] < 0.05 && this.heights[j] < 0.05) continue;
      if (this.gap[j]) {
        // mặt cắt ở mép bệ phóng
        quad(at(i, -edge, this.heights[i]), at(i, edge, this.heights[i]), at(i, -edge, bottom(i)), at(i, edge, bottom(i)), concrete[1]);
        continue;
      }
      const c = concrete[Math.floor(i / 6) % 2];
      for (const side of [-1, 1]) {
        quad(
          at(i, side * edge, this.heights[i]),
          at(j, side * edge, this.heights[j]),
          at(i, side * edge, bottom(i)),
          at(j, side * edge, bottom(j)),
          c,
        );
      }
      if (!this.solid[i] && !this.solid[j]) {
        // gầm cầu
        quad(at(i, -edge, bottom(i)), at(j, -edge, bottom(j)), at(i, edge, bottom(i)), at(j, edge, bottom(j)), concrete[1]);
      }
    }
    if (pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    // trụ đỡ dưới mặt cầu — bỏ trụ nào rơi vào đường đua phía dưới
    const pillars: { p: THREE.Vector3; h: number }[] = [];
    for (let i = 0; i < N; i += 14) {
      if (this.solid[i] || this.heights[i] < 2.5) continue;
      for (const side of [-1, 1]) {
        const p = new THREE.Vector3(...at(i, side * (HALF_WIDTH - 1.2), 0));
        let blocked = false;
        for (let k = 0; k < N && !blocked; k += 2) {
          const d = Math.min(Math.abs(k - i), N - Math.abs(k - i));
          if (d < 80) continue;
          const q = this.points[k];
          if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (WALL + 3) ** 2) blocked = true;
        }
        if (!blocked) pillars.push({ p, h: this.heights[i] - DECK_T });
      }
    }
    if (pillars.length) {
      const mesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(1.1, 1.4, 1, 10).translate(0, 0.5, 0),
        new THREE.MeshLambertMaterial({ color: '#9a9cb5' }),
        pillars.length,
      );
      const m = new THREE.Matrix4();
      pillars.forEach(({ p, h }, k) => {
        m.compose(p, new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
        mesh.setMatrixAt(k, m);
      });
      mesh.castShadow = true;
      this.group.add(mesh);
    }
  }

  /** Rào chắn hai bên kiểu khối đồ chơi nhiều màu (InstancedMesh cho nhẹ). */
  private buildBarriers() {
    const N = this.count;
    const step = 5;
    const per = Math.ceil(N / step);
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
    for (let i = 0; i < N; i += step) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.headingAt(i));
      for (const side of [-1, 1]) {
        // trong khe bệ phóng thì rào đặt ở mặt đất bên dưới
        p.copy(this.points[i]).addScaledVector(this.lefts[i], side * (WALL + 0.6)).setY(0.6 + this.heights[i]);
        // chỗ lối tắt rẽ ra: bỏ rào để xe lọt qua
        if (this.cuts.some((c) => c.distanceTo(p.x, p.z) < c.half + 5)) continue;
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
      for (let i = 0; i < this.count; i += 4) {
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
        const x = this.origin.x + (rand() - 0.5) * 640;
        const z = this.origin.z + (rand() - 0.5) * 640;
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

  /** Map sa mạc: xương rồng, đá, đụn cát, kim tự tháp */
  private buildDesertProps() {
    const rand = mulberry32(this.def.seed);
    const spots = this.propSpots(rand);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

    // xương rồng: thân + 2 nhánh
    const cacti = spots(130, WALL + 5);
    const green = new THREE.MeshLambertMaterial({ color: '#3f9a4a' });
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.7, 5, 8).translate(0, 2.5, 0), green, cacti.length);
    const armL = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.35, 2.2, 6).translate(0, 1.1, 0), green, cacti.length);
    const armR = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.35, 1.8, 6).translate(0, 0.9, 0), green, cacti.length);
    cacti.forEach(([x, z], i) => {
      const k = 0.8 + rand() * 1.1;
      q.setFromEuler(e.set(0, rand() * 6, 0));
      const s3 = v(k, k, k);
      m.compose(v(x, 0, z), q, s3);
      trunk.setMatrixAt(i, m);
      const off = (dx: number, y: number) => v(x + dx * k * Math.cos(e.y), y * k, z - dx * k * Math.sin(e.y));
      m.compose(off(-1.1, 2.6), q, s3);
      armL.setMatrixAt(i, m);
      m.compose(off(1.2, 2.0), q, s3);
      armR.setMatrixAt(i, m);
    });
    trunk.castShadow = armL.castShadow = armR.castShadow = true;
    this.group.add(trunk, armL, armR);

    // đá tảng
    const rocks = spots(80, WALL + 4);
    const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1), new THREE.MeshLambertMaterial(), rocks.length);
    const rockCols = ['#b98d5a', '#a37a4c', '#c9a06a', '#8f6b45'].map((c) => new THREE.Color(c));
    rocks.forEach(([x, z], i) => {
      const k = 1.4 + rand() * 3.2;
      q.setFromEuler(e.set(rand() * 3, rand() * 3, rand() * 3));
      m.compose(v(x, k * 0.5, z), q, v(k, k * (0.6 + rand() * 0.5), k * (0.8 + rand() * 0.5)));
      rockMesh.setMatrixAt(i, m);
      rockMesh.setColorAt(i, rockCols[Math.floor(rand() * rockCols.length)]);
    });
    rockMesh.castShadow = true;
    this.group.add(rockMesh);

    // đụn cát lớn (chỉ để ngắm, nằm xa đường)
    const dunes = spots(40, WALL + 30);
    const duneMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 18, 10), new THREE.MeshLambertMaterial({ color: '#f3d795' }), dunes.length);
    dunes.forEach(([x, z], i) => {
      const w = 14 + rand() * 20;
      q.setFromEuler(e.set(0, rand() * 3, 0));
      m.compose(v(x, 0, z), q, v(w, 3 + rand() * 5, w * (0.7 + rand() * 0.6)));
      duneMesh.setMatrixAt(i, m);
    });
    duneMesh.receiveShadow = true;
    this.group.add(duneMesh);

    // kim tự tháp
    const pyr = spots(8, WALL + 70);
    const pyrMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 4).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: '#dcb56c' }), pyr.length);
    pyr.forEach(([x, z], i) => {
      const k = 22 + rand() * 20;
      q.setFromEuler(e.set(0, Math.PI / 4 + rand() * 0.4, 0));
      m.compose(v(x, 0, z), q, v(k * 1.3, k, k * 1.3));
      pyrMesh.setMatrixAt(i, m);
    });
    pyrMesh.castShadow = true;
    this.group.add(pyrMesh);
  }

  /** Cửa sổ toà nhà: lưới ô vuông, một nửa sáng đèn */
  private windowTexture(rows: number, cols: number, seed: number) {
    const rand = mulberry32(seed);
    const c = document.createElement('canvas');
    c.width = cols * 8;
    c.height = rows * 8;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1a2040';
    g.fillRect(0, 0, c.width, c.height);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        g.fillStyle = rand() > 0.55 ? (rand() > 0.5 ? '#ffe08a' : '#ffc46a') : '#2c376b';
        g.fillRect(x * 8 + 1, y * 8 + 1, 6, 6);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.NearestFilter;
    return tex;
  }

  /** Map thành phố: toà nhà cao tầng có cửa sổ phát sáng, biển quảng cáo */
  private buildCityProps() {
    const rand = mulberry32(this.def.seed);
    const spots = this.propSpots(rand);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

    const heights = [26, 46, 80];
    const groups = heights.map((h, bi) => {
      const tex = this.windowTexture(Math.round(h / 3.2), 6, this.def.seed + bi);
      const mat = new THREE.MeshLambertMaterial({
        map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.22, color: '#b9c0dc',
      });
      this.cityMats.push(mat);
      return { h, mat, list: [] as { x: number; z: number; w: number; d: number; rot: number }[] };
    });
    for (const [x, z] of spots(170, WALL + 9)) {
      const g = groups[Math.min(2, Math.floor(rand() * rand() * 3 + rand() * 0.7))];
      g.list.push({ x, z, w: 12 + rand() * 14, d: 12 + rand() * 14, rot: (Math.floor(rand() * 4) * Math.PI) / 2 + (rand() - 0.5) * 0.15 });
    }
    for (const g of groups) {
      if (!g.list.length) continue;
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, g.h, 1).translate(0, g.h / 2, 0), g.mat, g.list.length);
      g.list.forEach((b, i) => {
        q.setFromEuler(e.set(0, b.rot, 0));
        m.compose(v(b.x, 0, b.z), q, v(b.w, 1, b.d));
        mesh.setMatrixAt(i, m);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    // biển quảng cáo phát sáng dọc đường
    const signs = spots(26, WALL + 4);
    const signMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(9, 4.5, 0.5).translate(0, 7.5, 0), new THREE.MeshBasicMaterial(), signs.length);
    const signPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.3, 6, 6).translate(0, 3, 0), new THREE.MeshLambertMaterial({ color: '#4a4e69' }), signs.length);
    const neon = ['#ff4d9d', '#4fe3ff', '#ffe14d', '#7dff8a', '#d36bff'].map((c) => new THREE.Color(c));
    signs.forEach(([x, z], i) => {
      q.setFromEuler(e.set(0, rand() * Math.PI * 2, 0));
      m.compose(v(x, 0, z), q, v(1, 1, 1));
      signMesh.setMatrixAt(i, m);
      signPole.setMatrixAt(i, m);
      signMesh.setColorAt(i, neon[i % neon.length]);
    });
    this.group.add(signMesh, signPole);
  }

  private buildProps() {
    const rand = mulberry32(this.def.seed);
    const farFromTrack = (x: number, z: number, margin: number) => {
      for (let i = 0; i < this.count; i += 4) {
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
        const x = this.origin.x + (rand() - 0.5) * 640;
        const z = this.origin.z + (rand() - 0.5) * 640;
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
