import * as THREE from 'three';
import type { Controls } from './input';
/** Nơi xe chạy (đường đua hoặc đấu trường): quyết định mặt đường và biên va chạm */
export interface World {
  /** Cập nhật car.trackIndex, car.offroad */
  surface(car: Car): void;
  /** Đẩy xe ra khỏi rào/tường (gọi car.hitWall) */
  constrain(car: Car): void;
  /** Độ cao mặt đường dưới xe (cầu vượt, dốc). Không có = mặt phẳng y = 0 */
  groundHeight?(car: Car): number;
  /** Đưa xe về giữa đường (sau khi bị lật) */
  recenter?(car: Car): void;
}
import { buildDriver, type Character, type DriverParts } from './characters';
import {
  EQUAL_STATS, GHOST_TIME, GIANT_TIME, RAM_TIME, SKILL_BOOST_TIME, SKILL_START_DELAY, SKILLS, statsFromRating,
  type CarStats, type SkillId,
} from './skills';
import { buildWeaponMesh, type WeaponKind } from './weapons';

// ---- Thông số vật lý (chỉnh ở đây để đổi "cảm giác lái") ----
export const MAX_SPEED = 38; // tốc độ tối đa (đã hạ từ 44 cho dễ kiểm soát)
const BOOST_SPEED = 52;
const ACCEL = 30;
const BOOST_ACCEL = 50;
const BRAKE = 55;
const REVERSE_MAX = 10;
const COAST_DECEL = 7;
const TURN_RATE = 2.3; // rad/s
const GRIP = 9;
const DRIFT_GRIP = 2.2;
const OFFROAD_GRIP = 5;
/** Ở tốc độ tối đa: giảm độ nhạy lái và độ bám bao nhiêu phần (0..1) → cua gắt dễ văng */
const HIGH_SPEED_UNDERSTEER = 0.45;
const HIGH_SPEED_GRIP_LOSS = 0.55;
export const CAR_RADIUS = 1.1;
/** Thông số vật lý thay đổi theo thời tiết (xem weather.ts): mưa → đường trơn */
export const physics = { gripScale: 1 };
/** Trọng lực khi xe bay trên không (đơn vị/s²) */
const GRAVITY = 30;

/** Ngưỡng thời gian drift (giây) cho cấp 1/2/3 và thời gian tăng tốc tương ứng */
const DRIFT_LEVELS = [0.6, 1.4, 2.4];
const BOOST_TIMES = [0, 0.6, 1.0, 1.5];
export const DRIFT_COLORS = ['#cfcfcf', '#4fc3ff', '#ff9f43', '#d36bff'];

/** Hiệu ứng xấu từ vật phẩm của người khác */
export type EffectKind = 'spin' | 'bubble' | 'reverse' | 'chicken' | 'slow';
const EFFECT_TIME: Record<EffectKind, number> = { spin: 1.2, bubble: 2.2, reverse: 4, chicken: 5, slow: 2.5 };
export const SHIELD_TIME = 8;
/** Bị lật (lấn nửa xe lên bệ phóng nhỏ): mất lái bao lâu rồi mới về giữa đường */
export const FLIP_TIME = 2;

export class Car {
  readonly mesh = new THREE.Group();
  private body = new THREE.Group();
  private wheels: THREE.Mesh[] = [];
  private frontPivots: THREE.Group[] = [];
  private flame!: THREE.Mesh;
  private driver!: DriverParts;
  character!: Character;

  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  heading = 0;
  /** vị trí / hướng ở bước vật lý trước + tỉ lệ nội suy khi vẽ (1 = vẽ đúng `pos`, dùng cho xe người khác) */
  readonly prevPos = new THREE.Vector3();
  prevHeading = 0;
  renderAlpha = 1;
  forwardSpeed = 0;
  lateralSpeed = 0;
  trackIndex = 0;

  drifting = false;
  driftDir = 0;
  driftTime = 0;
  boostTime = 0;
  offroad = false;
  /** 0..1, tăng khi đâm tường — dùng để rung camera */
  bump = 0;
  /** Sự kiện một lần, main.ts đọc xong thì xoá */
  boostFired = 0;
  /** Lực va chạm lớn nhất từ lần đọc trước (cho âm thanh) */
  impact = 0;
  /** Hệ số tốc độ (đấu trường nhỏ nên chạy chậm hơn) */
  speedScale = 1;
  /** đang chạy trên mặt băng */
  onIce = false;
  /** chỉ số riêng của xe (nhân vào vật lý), lấy từ nhân vật */
  stats: CarStats = { speed: 1, accel: 1, turn: 1, power: 1 };
  /** hồi chiêu kỹ năng (giây còn lại) */
  skillCd = 0;
  giantTime = 0;
  ghostTime = 0;
  ramTime = 0;
  /** kích thước hiện tại (1 = thường, >1 khi hóa khổng lồ), mượt dần */
  size = 1;
  /** sự kiện: vừa dùng kỹ năng gì (main.ts đọc rồi xoá) */
  skillEvent: SkillId | '' = '';
  private ghostShown = false;
  /** đang đi lối tắt số mấy (-1 = đường chính) và mẫu hiện tại trên lối tắt đó */
  cut = -1;
  cutIndex = 0;
  /** sau khi rơi khỏi lối tắt: chỉ số đường chính sẽ được đưa về khi hết thời gian rơi (-1 = không) */
  respawnAt = -1;
  /** bot không biết đi lối tắt → không bao giờ lọt vào lối tắt */
  noCut = false;
  /** đang bay trên không (nhảy bệ phóng, hết dốc cầu...) */
  airborne = false;
  /** vận tốc thẳng đứng khi đang bay */
  vy = 0;
  /** vận tốc thẳng đứng của mặt đường xe đang bám (cho lúc rời mặt đường) */
  private vyGround = 0;
  private lastY = 0;
  private vySmooth = 0;
  /** bị tông: mất lái trong `stunTime` giây, xe bị xoay theo `yawRate` */
  stunTime = 0;
  yawRate = 0;
  /** sự kiện: vừa bị tông mạnh (main.ts đọc rồi xoá) */
  stunEvent = 0;
  /** đang bị lật ngửa (giây còn lại); hết giờ thì về giữa đường */
  flipTime = 0;
  /** sự kiện: vừa bị lật (main.ts đọc rồi xoá) */
  flipEvent = 0;
  private flipVis = 0;

  // --- Hiệu ứng vật phẩm (số giây còn lại)
  spinTime = 0;
  /** trượt dài sau khi dẫm vỏ chuối (đấu trường húc nhau): gần như mất bám đường */
  slideTime = 0;
  bubbleTime = 0;
  reverseTime = 0;
  chickenTime = 0;
  slowTime = 0;
  shieldTime = 0;
  private bubbleMesh: THREE.Mesh;
  private shieldMesh: THREE.Mesh;
  private chicken: THREE.Group;
  private stars: THREE.Group;

  private steerInput = 0;
  private visualYaw = 0;
  private hop = 0;
  private hopVel = 0;
  private roll = 0;
  private pitch = 0;

  constructor(character: Character) {
    this.mesh.add(this.body);
    this.bubbleMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 20, 14),
      new THREE.MeshLambertMaterial({ color: '#9fe8ff', emissive: '#2a6f8a', transparent: true, opacity: 0.35, depthWrite: false }),
    );
    this.shieldMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.9, 1),
      new THREE.MeshBasicMaterial({ color: '#7dff8a', wireframe: true, transparent: true, opacity: 0.7 }),
    );
    this.chicken = buildChicken();
    this.stars = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshBasicMaterial({ color: '#ffe14d' }));
      const a = (i / 3) * Math.PI * 2;
      star.position.set(Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8);
      this.stars.add(star);
    }
    this.stars.position.y = 2.7;
    for (const m of [this.bubbleMesh, this.shieldMesh, this.chicken, this.stars]) {
      m.visible = false;
      this.mesh.add(m);
    }
    this.setCharacter(character);
  }

  /** chiến đấu: vũ khí đang gắn trên xe (hiện mô hình phía trên xe) */
  weapon: WeaponKind | null = null;
  private weaponMesh: THREE.Group | null = null;

  setWeapon(w: WeaponKind | null) {
    if (w === this.weapon) return;
    this.weapon = w;
    if (this.weaponMesh) {
      this.mesh.remove(this.weaponMesh);
      this.weaponMesh = null;
    }
    if (w) {
      this.weaponMesh = buildWeaponMesh(w);
      this.weaponMesh.position.set(0, 1.5, 0.15);
      this.mesh.add(this.weaponMesh);
    }
  }

  /** true: mọi xe cùng chỉ số chuẩn (phòng online bật tuỳ chọn) */
  equalStats = false;

  applyStats() {
    this.stats = this.equalStats ? EQUAL_STATS : statsFromRating(this.character.rating);
  }

  setEqualStats(on: boolean) {
    this.equalStats = on;
    this.applyStats();
  }

  /** Dựng lại xe F1 + tay đua theo nhân vật đã chọn */
  setCharacter(ch: Character) {
    this.character = ch;
    this.applyStats();
    this.ghostShown = false;
    this.body.clear();
    this.wheels = [];
    this.frontPivots = [];

    const paint = new THREE.MeshLambertMaterial({ color: ch.car });
    const accent = new THREE.MeshLambertMaterial({ color: ch.accent });
    const dark = new THREE.MeshLambertMaterial({ color: '#222233' });
    const white = new THREE.MeshLambertMaterial({ color: '#ffffff' });

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      this.body.add(m);
      return m;
    };
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) =>
      add(new THREE.BoxGeometry(w, h, d), mat, x, y, z);

    // Xe quay mặt về +Z
    // mũi xe nhọn
    const nose = add(
      new THREE.CylinderGeometry(0.12, 0.42, 1.9, 4).rotateY(Math.PI / 4).rotateX(Math.PI / 2),
      paint, 0, 0.5, 1.55,
    );
    nose.scale.set(1.25, 0.6, 1);
    box(0.5, 0.06, 1.2, white, 0, 0.67, 1.45); // sọc trắng trên mũi
    // cánh trước + tấm chắn hai đầu
    box(2.5, 0.08, 0.55, accent, 0, 0.2, 2.45);
    box(2.3, 0.06, 0.3, paint, 0, 0.3, 2.3);
    for (const s of [-1, 1]) box(0.06, 0.34, 0.62, dark, s * 1.25, 0.3, 2.45);
    // thân chính + buồng lái
    box(0.95, 0.5, 2.0, paint, 0, 0.55, 0.0);
    box(1.0, 0.12, 0.9, dark, 0, 0.82, 0.2); // viền buồng lái
    // hông xe (sidepods)
    for (const s of [-1, 1]) {
      const pod = box(0.55, 0.42, 1.5, paint, s * 0.72, 0.45, -0.25);
      pod.rotation.y = s * 0.05;
      box(0.5, 0.3, 0.06, dark, s * 0.72, 0.47, 0.52); // cửa gió
    }
    // nắp động cơ thuôn về sau
    const cover = add(
      new THREE.CylinderGeometry(0.18, 0.4, 1.5, 4).rotateY(Math.PI / 4).rotateX(-Math.PI / 2),
      paint, 0, 0.72, -1.1,
    );
    cover.scale.set(1, 1.1, 1);
    // cánh sau
    box(1.9, 0.1, 0.55, accent, 0, 1.4, -1.95);
    box(1.9, 0.08, 0.3, accent, 0, 1.2, -1.85);
    for (const s of [-1, 1]) box(0.06, 0.7, 0.75, dark, s * 0.97, 1.18, -1.9);
    box(0.12, 0.6, 0.14, dark, 0, 0.95, -1.8);
    // đèn hậu
    box(0.25, 0.12, 0.06, new THREE.MeshBasicMaterial({ color: '#ff3040' }), 0, 0.55, -2.0);

    // bánh to lộ ra ngoài (trước nhỏ hơn sau)
    const tireMat = new THREE.MeshLambertMaterial({ color: '#1a1a22' });
    const hubMat = new THREE.MeshLambertMaterial({ color: ch.accent });
    const wheelDefs: [number, number, number, number, boolean][] = [
      [-1.15, 1.35, 0.5, 0.5, true], [1.15, 1.35, 0.5, 0.5, true],
      [-1.15, -1.3, 0.6, 0.68, false], [1.15, -1.3, 0.6, 0.68, false],
    ];
    for (const [x, z, r, w, front] of wheelDefs) {
      const pivot = new THREE.Group();
      pivot.position.set(x, r, z);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2), tireMat);
      wheel.castShadow = true;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, w + 0.02, 10).rotateZ(Math.PI / 2), hubMat);
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, r * 1.3, 0.12), hubMat);
      wheel.add(hub, spoke);
      pivot.add(wheel);
      this.body.add(pivot);
      this.wheels.push(wheel);
      if (front) this.frontPivots.push(pivot);
      // tay đòn treo nối bánh vào thân
      box(Math.abs(x) - 0.35, 0.05, 0.08, dark, x / 2 + Math.sign(x) * 0.1, r, z);
    }

    // tay đua chibi
    this.driver = buildDriver(ch);
    this.driver.root.position.set(0, 0.62, 0.05);
    this.body.add(this.driver.root);

    this.flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 1.4, 8).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ff9f43', transparent: true, opacity: 0.9 }),
    );
    this.flame.position.set(0, 0.55, -2.6);
    this.flame.visible = false;
    this.body.add(this.flame);
  }

  reset(pos: THREE.Vector3, heading: number, trackIndex: number) {
    this.pos.copy(pos);
    this.vel.set(0, 0, 0);
    this.heading = heading;
    this.savePrev();
    this.forwardSpeed = this.lateralSpeed = 0;
    this.trackIndex = trackIndex;
    this.drifting = false;
    this.driftTime = this.boostTime = 0;
    this.visualYaw = this.hop = this.hopVel = 0;
    this.airborne = false;
    this.vy = this.vyGround = this.vySmooth = 0;
    this.lastY = pos.y;
    this.spinTime = this.bubbleTime = this.reverseTime = this.chickenTime = this.slowTime = this.shieldTime = 0;
    this.stunTime = this.yawRate = this.slideTime = 0;
    this.flipTime = this.flipVis = 0;
    this.giantTime = this.ghostTime = this.ramTime = 0;
    this.cut = -1;
    this.respawnAt = -1;
    this.skillCd = SKILL_START_DELAY;
    this.size = 1;
    this.skillEvent = '';
  }

  /** Hệ số lực húc: nặng, khổng lồ, đang húc ủi thì đâm mạnh hơn */
  get attackMul() {
    return this.stats.power * (this.giantTime > 0 ? 1.9 : 1) * (this.ramTime > 0 ? 1.7 : 1);
  }

  get skillReady() {
    return this.skillCd <= 0 && !this.disabled;
  }

  /**
   * Dùng kỹ năng đặc biệt: áp phần ảnh hưởng lên chính xe này và bắt đầu hồi chiêu.
   * Phần tác động lên xe khác / thả vật (sóng chấn động, mưa chuối) do main.ts xử lý theo `skillEvent`.
   */
  useSkill(): boolean {
    if (!this.skillReady) return false;
    const id = this.character.skill;
    if (id === 'jump' && this.airborne) return false;
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    switch (id) {
      case 'giant':
        this.giantTime = GIANT_TIME;
        break;
      case 'boost':
        this.boostTime = Math.max(this.boostTime, SKILL_BOOST_TIME);
        this.boostFired = 3;
        break;
      case 'jump':
        this.airborne = true;
        this.vy = 15;
        this.hopVel = 4;
        this.boostTime = Math.max(this.boostTime, 0.7);
        this.boostFired = 1;
        break;
      case 'ghost':
        this.ghostTime = GHOST_TIME;
        break;
      case 'shield':
        this.shieldTime = 6;
        break;
      case 'dash':
        this.ramTime = RAM_TIME;
        this.stunTime = 0;
        this.yawRate = 0;
        this.boostTime = Math.max(this.boostTime, 1.4);
        this.vel.x += fx * 14;
        this.vel.z += fz * 14;
        this.boostFired = 2;
        break;
      default:
        break; // shock, banana: main.ts
    }
    this.skillCd = SKILLS[id].cooldown;
    this.skillEvent = id;
    return true;
  }

  /** Đặt xe lại một chỗ đứng yên, hướng `heading` (dùng sau khi lật) */
  placeAt(x: number, y: number, z: number, heading: number, trackIndex: number) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.heading = heading;
    this.forwardSpeed = this.lateralSpeed = 0;
    this.trackIndex = trackIndex;
    this.airborne = false;
    this.vy = this.vyGround = 0;
    this.yawRate = 0;
    this.stunTime = 0;
    this.lastY = y;
  }

  /** Rơi khỏi lối tắt (mép cầu / hố): mất lái rồi bị đưa về đường chính tại mẫu `mainIdx` */
  cutFall(mainIdx: number) {
    if (this.flipTime > 0) return;
    this.flipTime = 1.4;
    this.flipEvent = 2;
    this.respawnAt = mainIdx;
    this.cut = -1;
    this.trackIndex = mainIdx;
    if (this.drifting) this.endDrift(false);
    this.boostTime = 0;
    this.vel.multiplyScalar(0.5);
    this.bump = 1;
  }

  /** Lật xe: nảy lên, mất lái `FLIP_TIME` giây rồi về giữa đường */
  flip() {
    if (this.flipTime > 0) return;
    this.flipTime = FLIP_TIME;
    this.flipEvent = 1;
    if (this.drifting) this.endDrift(false);
    this.boostTime = 0;
    this.vel.multiplyScalar(0.55);
    if (!this.airborne) {
      this.airborne = true;
      this.vy = 6;
    }
    this.bump = 1;
    this.impact = Math.max(this.impact, 0.8);
  }

  /** Dính hiệu ứng xấu. Trả về false nếu khiên đã chặn. */
  applyEffect(kind: EffectKind): boolean {
    if (this.ghostTime > 0) return false; // bóng ma không dính gì
    if (this.shieldTime > 0) {
      this.shieldTime = 0;
      return false;
    }
    if (kind === 'spin' || kind === 'bubble') {
      if (this.drifting) this.endDrift(false);
      this.boostTime = 0;
    }
    if (kind === 'spin') this.spinTime = EFFECT_TIME.spin;
    else if (kind === 'bubble') this.bubbleTime = EFFECT_TIME.bubble;
    else if (kind === 'reverse') this.reverseTime = EFFECT_TIME.reverse;
    else if (kind === 'chicken') this.chickenTime = EFFECT_TIME.chicken;
    else this.slowTime = EFFECT_TIME.slow;
    return true;
  }

  /** Bị xe khác đâm: nhận lực (ix, iz) → văng đi, mất lái tuỳ độ mạnh */
  receiveBump(ix: number, iz: number) {
    // khổng lồ gần như không bị đẩy; đang húc ủi thì chỉ bị đẩy một nửa
    const k = this.giantTime > 0 ? 0.2 : this.ramTime > 0 ? 0.5 : 1;
    ix *= k;
    iz *= k;
    const mag = Math.hypot(ix, iz);
    if (mag < 0.3) return;
    this.vel.x += ix;
    this.vel.z += iz;
    this.bump = Math.max(this.bump, Math.min(1, mag / 14));
    if (mag > 3) this.impact = Math.max(this.impact, Math.min(1, mag / 14));
    if (mag > 4) {
      // bị đâm vào bên nào thì xoay về phía đó
      const side = Math.sign(Math.sin(this.heading) * iz - Math.cos(this.heading) * ix) || 1;
      const t = Math.min(0.9, 0.15 + mag / 25);
      this.stun(t, side * t * 3.2);
    }
  }

  /** Bị tông: mất lái một chút, xe bị xoay đầu. Khiên chống được. */
  stun(time: number, yaw = 0) {
    if (this.shieldTime > 0 || this.disabled || this.giantTime > 0 || this.ramTime > 0) return;
    this.stunTime = Math.max(this.stunTime, time);
    this.yawRate += yaw;
    if (this.drifting) this.endDrift(false);
    if (time > 0.4) this.stunEvent = Math.max(this.stunEvent, time);
  }

  /** Đang bị xoay vòng / kẹt trong bong bóng → mất lái */
  get disabled() {
    return this.spinTime > 0 || this.bubbleTime > 0 || this.flipTime > 0;
  }

  get driftLevel(): number {
    if (!this.drifting) return 0;
    let lv = 0;
    for (const t of DRIFT_LEVELS) if (this.driftTime >= t) lv++;
    return lv;
  }

  /** Tiến độ tới cấp drift kế tiếp (0..1) để vẽ thanh drift */
  get driftProgress(): number {
    const lv = this.driftLevel;
    if (lv >= 3) return 1;
    const from = lv === 0 ? 0 : DRIFT_LEVELS[lv - 1];
    return (this.driftTime - from) / (DRIFT_LEVELS[lv] - from);
  }

  private endDrift(reward: boolean) {
    const lv = this.driftLevel;
    this.drifting = false;
    this.driftTime = 0;
    if (reward && lv > 0) {
      this.boostTime = Math.max(this.boostTime, BOOST_TIMES[lv]);
      this.boostFired = lv;
    }
  }

  /** Va vào tường: `nx,nz` = hướng từ xe ra phía tường, `depth` = độ lún vào tường */
  hitWall(nx: number, nz: number, depth: number) {
    this.pos.x -= nx * depth;
    this.pos.z -= nz * depth;
    const outward = this.vel.x * nx + this.vel.z * nz;
    if (outward > 0) {
      this.vel.x -= nx * outward * 1.4;
      this.vel.z -= nz * outward * 1.4;
      this.vel.multiplyScalar(0.88);
      this.bump = Math.max(this.bump, Math.min(1, outward / 14));
      if (outward > 3) this.impact = Math.max(this.impact, outward / 14);
      if (this.drifting && outward > 6) this.endDrift(false);
    }
  }

  update(dt: number, ctl: Controls, world: World) {
    const dec = (v: number) => Math.max(0, v - dt);
    this.spinTime = dec(this.spinTime);
    this.slideTime = dec(this.slideTime);
    this.bubbleTime = dec(this.bubbleTime);
    this.reverseTime = dec(this.reverseTime);
    this.chickenTime = dec(this.chickenTime);
    this.slowTime = dec(this.slowTime);
    this.shieldTime = dec(this.shieldTime);
    this.giantTime = dec(this.giantTime);
    this.ghostTime = dec(this.ghostTime);
    this.ramTime = dec(this.ramTime);
    this.skillCd = dec(this.skillCd);
    this.stunTime = dec(this.stunTime);
    if (this.flipTime > 0) {
      this.flipTime = dec(this.flipTime);
      if (this.flipTime <= 0) world.recenter?.(this);
    }
    const disabled = this.disabled;
    const stunned = this.stunTime > 0;
    let steer = disabled ? 0 : ctl.steer * (this.reverseTime > 0 ? -1 : 1);
    let throttle = disabled ? 0 : ctl.throttle;
    if (this.slideTime > 0) {
      steer *= 0.35;
      throttle *= 0.3;
    }
    if (stunned) {
      // tay lái chao đảo, hụt ga
      steer = steer * 0.25 + Math.sin(this.stunTime * 28) * 0.7;
      throttle *= 0.35;
    }
    const driftBtn = !disabled && !stunned && this.chickenTime <= 0 && ctl.drift;
    // xoay đầu do cú tông, giảm dần
    this.heading += this.yawRate * dt;
    this.yawRate *= Math.exp(-4 * dt);

    this.steerInput = steer;
    const speedAbs = Math.abs(this.forwardSpeed);

    // --- Drift: giữ nút drift + đang lái + đủ tốc độ
    if (driftBtn && !this.drifting && !this.airborne && Math.abs(steer) > 0.3 && this.forwardSpeed > 10) {
      this.drifting = true;
      this.driftDir = Math.sign(steer);
      this.driftTime = 0;
      this.hopVel = 4.5;
    }
    if (this.drifting && !driftBtn) this.endDrift(!disabled);
    else if (this.drifting && this.forwardSpeed < 7) this.endDrift(false);

    // --- Đánh lái
    let turn: number;
    if (this.drifting) {
      this.driftTime += dt;
      const s = steer * this.driftDir; // +1 = ôm cua gắt hơn, -1 = mở cua
      turn = this.driftDir * TURN_RATE * (0.75 + 0.5 * s);
    } else {
      const sf = Math.min(1, speedAbs / 6) * (1 - HIGH_SPEED_UNDERSTEER * Math.min(1, speedAbs / MAX_SPEED));
      turn = steer * TURN_RATE * this.stats.turn * sf * (this.forwardSpeed >= 0 ? 1 : -1);
    }
    if (this.airborne) turn *= 0.35; // trên không lái rất yếu
    this.heading += turn * dt;

    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const lx = fz;
    const lz = -fx;
    let vf = this.vel.x * fx + this.vel.z * fz;
    let vl = this.vel.x * lx + this.vel.z * lz;

    // --- Mặt đường
    world.surface(this);

    const boostSpeed = BOOST_SPEED * this.speedScale * this.stats.speed;
    let max = (this.boostTime > 0 ? BOOST_SPEED : MAX_SPEED) * this.speedScale * this.stats.speed;
    if (this.offroad && this.boostTime <= 0) max *= 0.5;
    if (this.chickenTime > 0) max *= 0.6;
    if (this.slowTime > 0) max *= 0.5;

    // --- Ga / phanh
    if (this.airborne) {
      // giữa không trung: không có ga/phanh/ma sát, giữ nguyên đà
    } else if (throttle > 0) {
      if (vf < max) vf += ACCEL * this.stats.accel * throttle * dt * (this.onIce ? 0.7 : 1);
    } else if (throttle < 0) {
      if (vf > 0.5) vf -= BRAKE * dt;
      else if (vf > -REVERSE_MAX) vf -= ACCEL * 0.6 * dt;
    } else {
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), COAST_DECEL * dt);
    }
    if (this.drifting) vf -= 1.5 * dt;

    if (this.boostTime > 0) {
      vf = Math.max(vf, Math.min(vf + BOOST_ACCEL * this.stats.accel * dt, boostSpeed));
      this.boostTime -= dt;
    }
    if (vf > max) vf -= (vf - max) * Math.min(1, 2.5 * dt);

    // --- Độ bám: lực ngang giảm dần (thấp khi drift → xe trượt)
    const speedRatio = Math.min(1.3, Math.abs(vf) / MAX_SPEED);
    const highSpeed = Math.max(0, speedRatio - 0.5) / 0.5; // 0 dưới 50% tốc độ, 1 ở tốc độ tối đa
    let grip = this.airborne
      ? 0.4
      : this.drifting
      ? DRIFT_GRIP
      : (this.offroad ? OFFROAD_GRIP : GRIP) * (1 - HIGH_SPEED_GRIP_LOSS * Math.min(1, highSpeed));
    grip *= physics.gripScale;
    // bị đâm (đang mất lái) → bánh trượt, xe văng đi xa thay vì dừng ngay
    const stunSlide = this.stunTime > 0 ? 0.15 : this.slideTime > 0 ? 0.06 : 1;
    vl *= Math.exp(-grip * (this.onIce ? (this.drifting ? 0.6 : 0.28) : 1) * stunSlide * dt);
    if (this.spinTime > 0 && this.slideTime <= 0) vf *= Math.exp(-2.2 * dt);
    // đang văng đi do bị đâm: hãm dần để không trượt quá xa
    if (this.stunTime > 0) vf *= Math.exp(-2.4 * dt);
    if (this.flipTime > 0) {
      vf *= Math.exp(-2.5 * dt);
      vl *= Math.exp(-2.5 * dt);
    }
    if (this.bubbleTime > 0) {
      vf *= Math.exp(-5 * dt);
      vl *= Math.exp(-5 * dt);
    }

    this.vel.set(fx * vf + lx * vl, 0, fz * vf + lz * vl);
    this.forwardSpeed = vf;
    this.lateralSpeed = vl;
    const prevX = this.pos.x;
    const prevZ = this.pos.z;
    this.pos.addScaledVector(this.vel, dt);

    // --- Va chạm rào chắn / tường
    world.constrain(this);

    // --- Chiều thẳng đứng: bám mặt đường hoặc bay
    const g = world.groundHeight ? world.groundHeight(this) : 0;
    // mặt đường đột ngột cao hơn nhiều (đâm vào vách dốc bệ phóng khi đi lùi) = tường chắn, không phải bậc thang
    if (!this.airborne && g > this.pos.y + 1.2) {
      this.pos.x = prevX;
      this.pos.z = prevZ;
      this.vel.set(0, 0, 0);
      this.forwardSpeed = this.lateralSpeed = 0;
      this.vyGround = 0;
      this.bump = Math.max(this.bump, 0.4);
      return;
    }
    this.stepVertical(dt, g);
  }

  /**
   * Bám theo độ cao mặt đường `g`. Mặt đường tụt xuống nhanh hơn rơi tự do (hết dốc bệ phóng,
   * đỉnh dốc cầu khi chạy nhanh) thì xe rời mặt đường và bay theo vận tốc thẳng đứng đang có.
   */
  private stepVertical(dt: number, g: number) {
    if (this.airborne) {
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= g && this.vy <= 0) this.land(g);
      return;
    }
    // vận tốc bật lên khi rời mặt đường: không thể lớn hơn mức dốc × tốc độ chạy (xe đứng yên thì không bắn lên trời)
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const vyTake = Math.min(this.vyGround, 0.45 * hs + 2);
    const freeFall = this.pos.y + vyTake * dt - 0.5 * GRAVITY * dt * dt;
    if (g < freeFall - 0.05) {
      this.airborne = true;
      this.vy = vyTake;
      if (this.drifting) this.endDrift(false);
      return;
    }
    const rate = (g - this.pos.y) / dt;
    this.vyGround += (rate - this.vyGround) * Math.min(1, dt * 25);
    this.vyGround = Math.max(-30, Math.min(30, this.vyGround));
    this.pos.y = g;
  }

  private land(g: number) {
    const v = -this.vy;
    this.pos.y = g;
    this.vy = 0;
    this.vyGround = 0;
    this.airborne = false;
    if (v > 5) {
      const k = Math.min(1, v / 18);
      this.bump = Math.max(this.bump, k);
      this.impact = Math.max(this.impact, k);
      this.hopVel = Math.min(5, v * 0.25);
      this.vel.multiplyScalar(1 - Math.min(0.15, (v - 5) * 0.012));
      this.forwardSpeed *= 1 - Math.min(0.15, (v - 5) * 0.012);
    }
  }

  /** Lưu vị trí trước mỗi bước vật lý, để lúc vẽ nội suy giữa 2 bước (màn hình 60/90/144Hz không khớp nhịp vật lý 120Hz) */
  savePrev() {
    this.prevPos.copy(this.pos);
    this.prevHeading = this.heading;
  }

  updateVisual(dt: number, time: number) {
    // renderAlpha: vẽ ở đâu giữa bước vật lý trước (0) và hiện tại (1); dịch chuyển xa (hồi sinh) thì vẽ thẳng vị trí mới
    const a = this.renderAlpha;
    if (a < 1 && this.prevPos.distanceToSquared(this.pos) < 25) {
      this.mesh.position.lerpVectors(this.prevPos, this.pos, a);
      const dh = Math.atan2(Math.sin(this.heading - this.prevHeading), Math.cos(this.heading - this.prevHeading));
      this.mesh.rotation.y = this.prevHeading + dh * a;
    } else {
      this.mesh.position.copy(this.pos);
      this.mesh.rotation.y = this.heading;
    }

    const targetYaw = this.drifting ? this.driftDir * 0.45 : 0;
    this.visualYaw += (targetYaw - this.visualYaw) * Math.min(1, dt * 8);

    this.hopVel -= 28 * dt;
    this.hop += this.hopVel * dt;
    if (this.hop < 0) {
      this.hop = 0;
      this.hopVel = 0;
    }

    const targetRoll = THREE.MathUtils.clamp(-this.lateralSpeed * 0.015 - this.steerInput * 0.04, -0.15, 0.15);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 8);
    // nhìn theo độ dốc: đầu xe ngóc lên khi leo dốc / bay lên, chúi xuống khi rơi (cũng đúng cho xe người khác)
    const vyRaw = dt > 0 ? (this.pos.y - this.lastY) / dt : 0;
    this.lastY = this.pos.y;
    this.vySmooth += (THREE.MathUtils.clamp(vyRaw, -25, 25) - this.vySmooth) * Math.min(1, dt * 10);
    const slope = -Math.atan2(this.vySmooth, Math.max(8, Math.abs(this.forwardSpeed))) * 0.9;
    const targetPitch = (this.boostTime > 0 ? -0.06 : 0) + THREE.MathUtils.clamp(slope, -0.6, 0.6);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 6);

    const shake = this.offroad && Math.abs(this.forwardSpeed) > 3 ? Math.sin(time * 60) * 0.05 : 0;
    // --- hiệu ứng vật phẩm
    const spinOffset = this.spinTime > 0 ? (1 - this.spinTime / EFFECT_TIME.spin) * Math.PI * 4 : 0;
    const bubbleT = this.bubbleTime;
    const lift =
      bubbleT > 0 ? Math.min(1, (EFFECT_TIME.bubble - bubbleT) * 3, bubbleT * 3) * 1.8 + Math.sin(time * 3) * 0.15 : 0;
    this.bubbleMesh.visible = bubbleT > 0;
    if (this.bubbleMesh.visible) {
      this.bubbleMesh.position.y = 1.1 + lift;
      const w = 1 + Math.sin(time * 6) * 0.04;
      this.bubbleMesh.scale.set(w, 2 - w, w);
    }
    this.shieldMesh.visible = this.shieldTime > 0 && (this.shieldTime > 1.5 || Math.sin(time * 30) > 0);
    if (this.shieldMesh.visible) {
      this.shieldMesh.position.y = 1.1;
      this.shieldMesh.rotation.y = time * 1.5;
      this.shieldMesh.rotation.x = time * 0.7;
    }
    const isChicken = this.chickenTime > 0;
    this.chicken.visible = isChicken;
    this.body.visible = !isChicken;
    if (isChicken) {
      this.chicken.rotation.set(0, spinOffset, Math.sin(time * 18) * 0.18);
      this.chicken.position.y = Math.abs(Math.sin(time * 18)) * 0.25 + lift;
    }
    // kỹ năng: khổng lồ (phóng to mượt) và bóng ma (xe trong suốt)
    this.size += ((this.giantTime > 0 ? 1.8 : 1) - this.size) * Math.min(1, dt * 6);
    this.mesh.scale.setScalar(this.size);
    const ghost = this.ghostTime > 0;
    if (ghost !== this.ghostShown) this.setGhostVisual(ghost);
    this.stars.visible = this.reverseTime > 0 || this.stunTime > 0 || this.flipTime > 0;
    if (this.stars.visible) this.stars.rotation.y = time * 5;

    // lật ngửa: xoay nửa vòng quanh trục dọc, nảy lên rồi nằm úp
    this.flipVis += ((this.flipTime > 0 && this.respawnAt < 0 ? 1 : 0) - this.flipVis) * Math.min(1, dt * 9);
    const flipLift = this.flipVis * 1.0 + Math.sin(Math.PI * this.flipVis) * 0.9;
    this.body.position.y = this.hop + shake + lift + flipLift;
    this.body.rotation.set(this.pitch, this.visualYaw + spinOffset, this.roll + Math.PI * this.flipVis);

    const spin = (this.forwardSpeed * dt) / 0.55;
    for (const w of this.wheels) w.rotation.x += spin;
    for (const p of this.frontPivots) p.rotation.y = this.steerInput * 0.45;

    // tay đua: ngoẹo đầu theo cua, nhún theo tốc độ, ngửa ra khi tăng tốc
    const sp = Math.min(1, Math.abs(this.forwardSpeed) / MAX_SPEED);
    const h = this.driver.head;
    h.rotation.y += (this.steerInput * 0.45 - h.rotation.y) * Math.min(1, dt * 6);
    h.rotation.z += (-this.steerInput * 0.18 - this.visualYaw * 0.3 - h.rotation.z) * Math.min(1, dt * 6);
    h.rotation.x += ((this.boostTime > 0 ? -0.25 : 0) - h.rotation.x) * Math.min(1, dt * 5);
    h.position.y = 0.78 + Math.sin(time * (6 + sp * 10)) * (0.015 + sp * 0.025) + (this.offroad ? shake * 0.6 : 0);
    this.driver.scarf.rotation.x = -1.0 + sp * 0.95 + Math.sin(time * (8 + sp * 18)) * (0.1 + sp * 0.12);
    this.driver.scarf.rotation.y = Math.sin(time * 5) * 0.15 * sp - this.visualYaw * 0.5;

    this.flame.visible = this.boostTime > 0;
    if (this.flame.visible) {
      const s = 0.8 + Math.random() * 0.5;
      this.flame.scale.set(s, s, 0.8 + Math.random() * 0.8);
    }

    this.bump = Math.max(0, this.bump - dt * 3);
  }

  private setGhostVisual(on: boolean) {
    this.ghostShown = on;
    this.body.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (mat.userData.op === undefined) mat.userData.op = mat.opacity;
        const base = mat.userData.op as number;
        mat.transparent = on || base < 1;
        mat.opacity = on ? Math.min(base, 0.32) : base;
        mat.needsUpdate = true;
      }
    });
  }

  /** Trạng thái gọn để gửi qua mạng (xem CarState trong net/protocol.ts) */
  netState(throttle: number, lapsDone: number): number[] {
    const r = (v: number) => Math.round(v * 100) / 100;
    const flags = (this.drifting ? 1 : 0) | (this.offroad ? 2 : 0) | (this.driftDir > 0 ? 4 : 0);
    return [
      r(this.pos.x), r(this.pos.z), r(this.heading), r(this.vel.x), r(this.vel.z),
      r(this.forwardSpeed), r(this.lateralSpeed), flags, r(this.driftTime), r(this.boostTime),
      r(this.steerInput), r(throttle), lapsDone, this.trackIndex,
      r(this.spinTime), r(this.bubbleTime), r(this.reverseTime), r(this.chickenTime), r(this.slowTime), r(this.shieldTime),
    ];
  }

  /** Áp trạng thái nhận từ mạng; x/z/heading đã được nội suy cho mượt */
  applyNetState(s: number[], x: number, z: number, heading: number) {
    this.pos.set(x, this.pos.y, z); // độ cao do main.ts đặt (nội suy riêng)
    this.heading = heading;
    this.vel.set(s[3], 0, s[4]);
    this.forwardSpeed = s[5];
    this.lateralSpeed = s[6];
    const wasDrifting = this.drifting;
    this.drifting = (s[7] & 1) !== 0;
    this.offroad = (s[7] & 2) !== 0;
    this.driftDir = s[7] & 4 ? 1 : -1;
    if (this.drifting && !wasDrifting) this.hopVel = 4.5;
    this.driftTime = s[8];
    this.boostTime = s[9];
    this.steerInput = s[10];
    this.trackIndex = s[13];
    this.spinTime = s[14] ?? 0;
    this.bubbleTime = s[15] ?? 0;
    this.reverseTime = s[16] ?? 0;
    this.chickenTime = s[17] ?? 0;
    this.slowTime = s[18] ?? 0;
    this.shieldTime = s[19] ?? 0;
  }

  /** Vị trí 2 bánh sau trong toạ độ thế giới (để phun tia lửa/khói) */
  rearWheelPositions(out: [THREE.Vector3, THREE.Vector3]) {
    this.mesh.updateMatrixWorld();
    out[0].set(-1.15, 0.15, -1.3);
    out[1].set(1.15, 0.15, -1.3);
    this.body.localToWorld(out[0]);
    this.body.localToWorld(out[1]);
  }
}

/** Va chạm giữa 2 xe (hình tròn): đẩy ra + trao đổi vận tốc theo phương va chạm */
/** Lực đâm cần gửi qua mạng cho xe của người khác */
export interface BumpImpulse {
  ix: number;
  iz: number;
  /** xe mình (a) vừa tự nhận lực đâm từ xe người khác (b) ngay trên máy mình */
  took?: boolean;
}

/**
 * Va chạm 2 xe kiểu "truyền đà": xe lao vào mất đà và chỉ nảy lại nhẹ (`recoil`),
 * xe bị đâm nhận lực = tốc độ lao vào × `power` → bay xa hơn và mất lái.
 * Hai xe cùng lao vào nhau thì cả hai đều bật ra.
 *
 * `remoteB` = b là xe người chơi khác: chỉ xử lý phần của a, trả về lực cần gửi cho b
 * (máy của b tự áp lực đó lên xe mình khi nhận tin nhắn).
 */
export function collideCars(a: Car, b: Car, remoteB = false, power = 0.85, recoil = 0.12): BumpImpulse | null {
  // chênh độ cao > 1.1: xe trên cầu / xe đang bay (nhảy vọt, qua bệ phóng) bay qua đầu xe kia, không va (dùng độ cao thay vì cờ airborne để đúng cả với xe người chơi khác)
  const dy = Math.abs(a.pos.y - b.pos.y);
  if (dy > 1.1) return null;
  if (a.bubbleTime > 0 || b.bubbleTime > 0) return null; // xe trong bong bóng nổi lên cao: xe khác chạy xuyên qua bên dưới
  if (a.ghostTime > 0 || b.ghostTime > 0) return null; // bóng ma đi xuyên qua mọi xe
  const dx = b.pos.x - a.pos.x;
  const dz = b.pos.z - a.pos.z;
  const d2 = dx * dx + dz * dz;
  const minD = 1.25 * (a.size + b.size); // xe khổng lồ chiếm nhiều chỗ hơn
  if (d2 >= minD * minD || d2 < 1e-6) return null;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const nz = dz / d;
  // tách 2 xe ra (xe người khác thì chỉ đẩy xe mình); xe khổng lồ / húc ủi ít bị đẩy
  const heavy = (c: Car) => c.giantTime > 0 || c.ramTime > 0;
  let pushA = remoteB ? minD - d : (minD - d) / 2;
  let pushB = (minD - d) / 2;
  if (!remoteB && heavy(a) !== heavy(b)) {
    pushA = heavy(a) ? (minD - d) * 0.15 : (minD - d) * 0.85;
    pushB = minD - d - pushA;
  }
  a.pos.x -= nx * pushA;
  a.pos.z -= nz * pushA;
  if (!remoteB) {
    b.pos.x += nx * pushB;
    b.pos.z += nz * pushB;
  }
  const rel = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
  if (rel <= 0) return null;

  // tốc độ mỗi xe đang lao vào xe kia
  const aIn = Math.max(0, a.vel.x * nx + a.vel.z * nz);
  const bIn = Math.max(0, -(b.vel.x * nx + b.vel.z * nz));
  const powerA = power * a.attackMul;
  const powerB = power * b.attackMul;
  // xe khổng lồ / húc ủi lao qua gần như không mất đà
  const recoilA = heavy(a) ? -0.9 : recoil;
  const recoilB = heavy(b) ? -0.9 : recoil;

  // a mất đà lao vào + nảy lại nhẹ
  a.vel.x -= nx * aIn * (1 + recoilA);
  a.vel.z -= nz * aIn * (1 + recoilA);
  if (aIn > 3) a.bump = Math.max(a.bump, Math.min(0.5, aIn / 30));

  if (remoteB) {
    // b đâm vào mình: máy mình áp lực ngay (không chờ tin nhắn của máy họ → hết trễ khi bị húc)
    const take = bIn * powerB;
    const took = take > 0.5;
    if (took) a.receiveBump(-nx * take, -nz * take);
    const give = aIn * powerA;
    if (give <= 0.5 && !took) return null;
    return give > 0.5 ? { ix: nx * give, iz: nz * give, took } : { ix: 0, iz: 0, took };
  }
  // b (cùng máy) cũng mất đà lao vào của nó
  b.vel.x += nx * bIn * (1 + recoilB);
  b.vel.z += nz * bIn * (1 + recoilB);
  // mỗi xe nhận lực đâm từ đà của xe kia
  b.receiveBump(nx * aIn * powerA, nz * aIn * powerA);
  a.receiveBump(-nx * bIn * powerB, -nz * bIn * powerB);
  return null;
}

/** Con gà (khi bị biến hình) — cùng gốc toạ độ với xe, quay mặt về +Z */
function buildChicken(): THREE.Group {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const red = new THREE.MeshLambertMaterial({ color: '#ff3b3b' });
  const orange = new THREE.MeshLambertMaterial({ color: '#ffa53a' });
  const black = new THREE.MeshLambertMaterial({ color: '#111111' });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  add(new THREE.SphereGeometry(0.95, 16, 12), white, 0, 1.15, 0).scale.set(1, 0.9, 1.15);
  add(new THREE.SphereGeometry(0.55, 16, 12), white, 0, 2.05, 0.6);
  for (let i = -1; i <= 1; i++) add(new THREE.SphereGeometry(0.15, 8, 6), red, 0, 2.62 - Math.abs(i) * 0.06, 0.6 + i * 0.17);
  add(new THREE.ConeGeometry(0.15, 0.4, 8).rotateX(Math.PI / 2), orange, 0, 1.98, 1.2);
  add(new THREE.SphereGeometry(0.11, 8, 6), red, 0, 1.75, 1.08);
  for (const s of [-1, 1]) {
    add(new THREE.SphereGeometry(0.08, 8, 6), black, s * 0.24, 2.15, 1.05);
    add(new THREE.SphereGeometry(0.5, 10, 8), white, s * 0.9, 1.15, 0).scale.set(0.35, 0.7, 0.9);
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 6), orange, s * 0.32, 0.25, 0);
  }
  add(new THREE.ConeGeometry(0.4, 0.8, 8), white, 0, 1.6, -1.05).rotation.x = -0.9;
  return g;
}
