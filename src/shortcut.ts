import * as THREE from 'three';

/**
 * Lối tắt: một cây cầu gỗ nhỏ hẹp, không có lan can, một chiều.
 * Đi từ đường chính lên dốc → qua cầu → cuối cầu có một cái HỐ phải nhảy qua rồi nhập lại đường chính.
 * Rơi khỏi mép cầu hoặc rơi xuống hố thì bị đưa về đoạn đường chính TRƯỚC cửa vào lối tắt.
 * Vị trí xe trên lối tắt được quy đổi về chỉ số đường chính (mainFrom → mainTo) để tính tiến độ / xếp hạng.
 */
export interface ShortcutDef {
  /** các điểm điều khiển (toạ độ tương đối map), điểm đầu & cuối nằm trên tim đường chính */
  path: [number, number][];
  /** bề rộng mặt cầu (nhỏ: vài xe là hết chỗ) */
  width: number;
  /** độ cao mặt cầu */
  height: number;
  /** đoạn phẳng đầu tiên (nằm trên / sát đường chính) trước khi dốc bắt đầu nâng lên */
  lead: number;
  /** chiều dài dốc lên cầu */
  ramp: number;
  /** chiều rộng cái hố ở cuối cầu */
  gap: number;
  /** đoạn đường thấp sau hố, nối vào đường chính */
  tail: number;
}

const SPACING = 1.2;
const PLANK_A = '#b07a43';
const PLANK_B = '#8f6234';
/** độ dày mặt cầu */
const DECK_T = 1.1;
/** mẫu thứ mấy trở đi thì mới "lên cầu" được (tránh vô tình lọt vào khi chạy qua cửa) */
export const CUT_ENTER_MIN = 3;

export class Cut {
  readonly group = new THREE.Group();
  readonly points: THREE.Vector3[] = [];
  readonly tangents: THREE.Vector3[] = [];
  readonly lefts: THREE.Vector3[] = [];
  readonly heights: number[];
  readonly gap: boolean[];
  /** mẫu thuộc phần dốc lên (đắp đất đặc) */
  readonly solid: boolean[];
  /** số mẫu phẳng ở đầu */
  readonly lead: number;
  readonly count: number;
  readonly spacing: number;
  readonly length: number;
  readonly half: number;
  /** chỉ số đường chính tại đầu / cuối lối tắt (Track gán) */
  mainFrom = 0;
  mainTo = 0;

  constructor(readonly def: ShortcutDef, origin: THREE.Vector3) {
    this.half = def.width / 2;
    const curve = new THREE.CatmullRomCurve3(
      def.path.map(([x, z]) => new THREE.Vector3(x + origin.x, 0, z + origin.z)),
      false,
      'centripetal',
    );
    this.length = curve.getLength();
    const n = (this.count = Math.max(12, Math.round(this.length / SPACING)));
    this.spacing = this.length / n;
    const pts = curve.getSpacedPoints(n - 1);
    for (let i = 0; i < n; i++) this.points.push(pts[i]);
    for (let i = 0; i < n; i++) {
      const a = this.points[Math.max(0, i - 1)];
      const b = this.points[Math.min(n - 1, i + 1)];
      const t = b.clone().sub(a).normalize();
      this.tangents.push(t);
      this.lefts.push(new THREE.Vector3(t.z, 0, -t.x));
    }
    this.heights = new Array(n).fill(0);
    this.gap = new Array(n).fill(false);
    this.solid = new Array(n).fill(false);
    const lead = Math.round(def.lead / this.spacing);
    this.lead = lead;
    const r = Math.max(4, Math.round(def.ramp / this.spacing));
    const g = Math.max(2, Math.round(def.gap / this.spacing));
    const tl = Math.max(10, Math.round(def.tail / this.spacing));
    const gapStart = n - tl - g;
    const smooth = (t: number) => t * t * (3 - 2 * t);
    for (let i = lead; i < gapStart; i++) {
      const j = i - lead;
      this.heights[i] = def.height * (j < r ? smooth(j / r) : 1);
      this.solid[i] = j < r;
    }
    for (let i = gapStart; i < gapStart + g; i++) this.gap[i] = true;
    this.build();
  }

  /** Mẫu gần nhất trong khoảng [hint - range, hint + range] */
  locate(pos: THREE.Vector3, hint: number, range = 40): { index: number; lateral: number } {
    const lo = Math.max(0, hint - range);
    const hi = Math.min(this.count - 1, hint + range);
    let best = lo;
    let bestD = Infinity;
    for (let i = lo; i <= hi; i++) {
      const p = this.points[i];
      const d = (pos.x - p.x) ** 2 + (pos.z - p.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const p = this.points[best];
    const l = this.lefts[best];
    return { index: best, lateral: (pos.x - p.x) * l.x + (pos.z - p.z) * l.z };
  }

  /** Độ cao mặt cầu dưới `pos` (nội suy giữa 2 mẫu) */
  heightAt(pos: THREE.Vector3, idx: number): number {
    const p = this.points[idx];
    const t = this.tangents[idx];
    const along = (pos.x - p.x) * t.x + (pos.z - p.z) * t.z;
    const f = Math.min(1, Math.abs(along) / this.spacing);
    const j = Math.max(0, Math.min(this.count - 1, idx + (along >= 0 ? 1 : -1)));
    return this.heights[idx] * (1 - f) + this.heights[j] * f;
  }

  /** Khoảng cách ngang nhỏ nhất từ (x, z) tới tim lối tắt (để bỏ rào chính ở chỗ lối tắt rẽ ra) */
  distanceTo(x: number, z: number): number {
    let best = Infinity;
    for (let i = 0; i < this.count; i += 2) {
      const p = this.points[i];
      const d = (x - p.x) ** 2 + (z - p.z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  /** Chỉ số đường chính tương ứng với mẫu `i` của lối tắt */
  mainIndexAt(i: number, mainCount: number): number {
    const span = (this.mainTo - this.mainFrom + mainCount) % mainCount;
    return (this.mainFrom + Math.round((span * i) / (this.count - 1))) % mainCount;
  }

  // ------------------------------------------------------------------ dựng hình
  private strip(
    inner: number,
    outer: number,
    y: number,
    color: (i: number) => THREE.Color,
    include: (i: number) => boolean = () => true,
    flat = false,
  ) {
    const pos: number[] = [];
    const col: number[] = [];
    const v = (i: number, off: number, h: number) => [
      this.points[i].x + this.lefts[i].x * off, y + h, this.points[i].z + this.lefts[i].z * off,
    ];
    for (let i = 0; i < this.count - 1; i++) {
      const j = i + 1;
      if (!include(i) || (!flat && (this.gap[i] || this.gap[j]))) continue;
      const hi = flat ? 0 : this.heights[i];
      const hj = flat ? 0 : this.heights[j];
      pos.push(...v(i, inner, hi), ...v(j, inner, hj), ...v(i, outer, hi), ...v(i, outer, hi), ...v(j, inner, hj), ...v(j, outer, hj));
      const c = color(i);
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
    }
    if (!pos.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const normals = new Float32Array(pos.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.receiveShadow = true;
    return mesh;
  }

  private build() {
    const a = new THREE.Color(PLANK_A);
    const b = new THREE.Color(PLANK_B);
    const red = new THREE.Color('#ff4d5a');
    const white = new THREE.Color('#ffffff');
    const yellow = new THREE.Color('#ffe14d');
    const black = new THREE.Color('#222233');
    const add = (m: THREE.Mesh | null) => m && this.group.add(m);
    // ván gỗ lát cầu (cao hơn mặt đường chính một chút để không bị nhấp nháy)
    add(this.strip(-this.half, this.half, 0.05, (i) => (Math.floor(i / 2) % 2 ? a : b)));
    // mép cầu đỏ trắng: báo hiệu hết đường là rơi
    add(this.strip(this.half - 0.5, this.half, 0.08, (i) => (Math.floor(i / 3) % 2 ? red : white)));
    add(this.strip(-this.half, -this.half + 0.5, 0.08, (i) => (Math.floor(i / 3) % 2 ? red : white)));
    // vạch vàng đen ở cửa vào
    add(this.strip(-this.half, this.half, 0.09, (i) => (Math.floor(i / 2) % 2 ? yellow : black), (i) => i < 6));
    // hố ở cuối cầu: nền tối bên dưới
    if (this.gap.some(Boolean)) {
      const pit = new THREE.Color('#2a2440');
      add(this.strip(-this.half - 3, this.half + 3, 0.02, () => pit, (i) => this.gap[i], true));
    }
    this.buildBody();
  }

  /** Thân cầu: dốc đắp đất đặc, mặt cầu có độ dày + trụ đỡ, mặt cắt ở mép hố */
  private buildBody() {
    const pos: number[] = [];
    const col: number[] = [];
    const c1 = new THREE.Color('#9b7c4a');
    const c2 = new THREE.Color('#7a5a30');
    const at = (i: number, off: number, y: number) => [
      this.points[i].x + this.lefts[i].x * off, y, this.points[i].z + this.lefts[i].z * off,
    ];
    const bottom = (i: number) => (this.solid[i] ? -0.1 : Math.max(-0.1, this.heights[i] - DECK_T));
    const quad = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color) => {
      pos.push(...a, ...b, ...c, ...c, ...b, ...d);
      for (let k = 0; k < 6; k++) col.push(color.r, color.g, color.b);
    };
    for (let i = 0; i < this.count - 1; i++) {
      const j = i + 1;
      if (this.gap[i]) continue;
      if (this.heights[i] < 0.05 && this.heights[j] < 0.05) continue;
      if (this.gap[j]) {
        quad(at(i, -this.half, this.heights[i]), at(i, this.half, this.heights[i]), at(i, -this.half, bottom(i)), at(i, this.half, bottom(i)), c2);
        continue;
      }
      for (const s of [-1, 1]) {
        quad(at(i, s * this.half, this.heights[i]), at(j, s * this.half, this.heights[j]), at(i, s * this.half, bottom(i)), at(j, s * this.half, bottom(j)), c1);
      }
      if (!this.solid[i] && !this.solid[j]) {
        quad(at(i, -this.half, bottom(i)), at(j, -this.half, bottom(j)), at(i, this.half, bottom(i)), at(j, this.half, bottom(j)), c2);
      }
    }
    if (pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      mesh.castShadow = true;
      this.group.add(mesh);
    }
    // trụ gỗ đỡ gầm cầu
    const posts: { i: number; h: number }[] = [];
    for (let i = 4; i < this.count; i += 9) if (!this.solid[i] && !this.gap[i] && this.heights[i] > 2) posts.push({ i, h: this.heights[i] - DECK_T });
    if (posts.length) {
      const mesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.35, 0.45, 1, 8).translate(0, 0.5, 0),
        new THREE.MeshLambertMaterial({ color: '#6b4a26' }),
        posts.length,
      );
      const m = new THREE.Matrix4();
      posts.forEach(({ i, h }, k) => {
        m.compose(this.points[i], new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
        mesh.setMatrixAt(k, m);
      });
      mesh.castShadow = true;
      this.group.add(mesh);
    }
  }
}
