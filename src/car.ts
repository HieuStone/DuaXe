import * as THREE from 'three';
import type { Controls } from './input';
/** Nơi xe chạy (đường đua hoặc đấu trường): quyết định mặt đường và biên va chạm */
export interface World {
  /** Cập nhật car.trackIndex, car.offroad */
  surface(car: Car): void;
  /** Đẩy xe ra khỏi rào/tường (gọi car.hitWall) */
  constrain(car: Car): void;
}
import { buildDriver, type Character, type DriverParts } from './characters';

// ---- Thông số vật lý (chỉnh ở đây để đổi "cảm giác lái") ----
export const MAX_SPEED = 44; // tốc độ tối đa (trước: 32)
const BOOST_SPEED = 60;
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

/** Ngưỡng thời gian drift (giây) cho cấp 1/2/3 và thời gian tăng tốc tương ứng */
const DRIFT_LEVELS = [0.6, 1.4, 2.4];
const BOOST_TIMES = [0, 0.6, 1.0, 1.5];
export const DRIFT_COLORS = ['#cfcfcf', '#4fc3ff', '#ff9f43', '#d36bff'];

/** Hiệu ứng xấu từ vật phẩm của người khác */
export type EffectKind = 'spin' | 'bubble' | 'reverse' | 'chicken' | 'slow';
const EFFECT_TIME: Record<EffectKind, number> = { spin: 1.2, bubble: 2.2, reverse: 4, chicken: 5, slow: 2.5 };
export const SHIELD_TIME = 8;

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
  /** bị tông: mất lái trong `stunTime` giây, xe bị xoay theo `yawRate` */
  stunTime = 0;
  yawRate = 0;
  /** sự kiện: vừa bị tông mạnh (main.ts đọc rồi xoá) */
  stunEvent = 0;

  // --- Hiệu ứng vật phẩm (số giây còn lại)
  spinTime = 0;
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

  /** Dựng lại xe F1 + tay đua theo nhân vật đã chọn */
  setCharacter(ch: Character) {
    this.character = ch;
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
    this.forwardSpeed = this.lateralSpeed = 0;
    this.trackIndex = trackIndex;
    this.drifting = false;
    this.driftTime = this.boostTime = 0;
    this.visualYaw = this.hop = this.hopVel = 0;
    this.spinTime = this.bubbleTime = this.reverseTime = this.chickenTime = this.slowTime = this.shieldTime = 0;
    this.stunTime = this.yawRate = 0;
    this.pos.y = 0;
  }

  /** Dính hiệu ứng xấu. Trả về false nếu khiên đã chặn. */
  applyEffect(kind: EffectKind): boolean {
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
    if (this.shieldTime > 0 || this.disabled) return;
    this.stunTime = Math.max(this.stunTime, time);
    this.yawRate += yaw;
    if (this.drifting) this.endDrift(false);
    if (time > 0.4) this.stunEvent = Math.max(this.stunEvent, time);
  }

  /** Đang bị xoay vòng / kẹt trong bong bóng → mất lái */
  get disabled() {
    return this.spinTime > 0 || this.bubbleTime > 0;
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
    this.bubbleTime = dec(this.bubbleTime);
    this.reverseTime = dec(this.reverseTime);
    this.chickenTime = dec(this.chickenTime);
    this.slowTime = dec(this.slowTime);
    this.shieldTime = dec(this.shieldTime);
    this.stunTime = dec(this.stunTime);
    const disabled = this.disabled;
    const stunned = this.stunTime > 0;
    let steer = disabled ? 0 : ctl.steer * (this.reverseTime > 0 ? -1 : 1);
    let throttle = disabled ? 0 : ctl.throttle;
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
    if (driftBtn && !this.drifting && Math.abs(steer) > 0.3 && this.forwardSpeed > 10) {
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
      turn = steer * TURN_RATE * sf * (this.forwardSpeed >= 0 ? 1 : -1);
    }
    this.heading += turn * dt;

    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const lx = fz;
    const lz = -fx;
    let vf = this.vel.x * fx + this.vel.z * fz;
    let vl = this.vel.x * lx + this.vel.z * lz;

    // --- Mặt đường
    world.surface(this);

    const boostSpeed = BOOST_SPEED * this.speedScale;
    let max = (this.boostTime > 0 ? BOOST_SPEED : MAX_SPEED) * this.speedScale;
    if (this.offroad && this.boostTime <= 0) max *= 0.5;
    if (this.chickenTime > 0) max *= 0.6;
    if (this.slowTime > 0) max *= 0.5;

    // --- Ga / phanh
    if (throttle > 0) {
      if (vf < max) vf += ACCEL * throttle * dt * (this.onIce ? 0.7 : 1);
    } else if (throttle < 0) {
      if (vf > 0.5) vf -= BRAKE * dt;
      else if (vf > -REVERSE_MAX) vf -= ACCEL * 0.6 * dt;
    } else {
      vf -= Math.sign(vf) * Math.min(Math.abs(vf), COAST_DECEL * dt);
    }
    if (this.drifting) vf -= 1.5 * dt;

    if (this.boostTime > 0) {
      vf = Math.max(vf, Math.min(vf + BOOST_ACCEL * dt, boostSpeed));
      this.boostTime -= dt;
    }
    if (vf > max) vf -= (vf - max) * Math.min(1, 2.5 * dt);

    // --- Độ bám: lực ngang giảm dần (thấp khi drift → xe trượt)
    const speedRatio = Math.min(1.3, Math.abs(vf) / MAX_SPEED);
    const highSpeed = Math.max(0, speedRatio - 0.5) / 0.5; // 0 dưới 50% tốc độ, 1 ở tốc độ tối đa
    const grip = this.drifting
      ? DRIFT_GRIP
      : (this.offroad ? OFFROAD_GRIP : GRIP) * (1 - HIGH_SPEED_GRIP_LOSS * Math.min(1, highSpeed));
    // bị đâm (đang mất lái) → bánh trượt, xe văng đi xa thay vì dừng ngay
    const stunSlide = this.stunTime > 0 ? 0.15 : 1;
    vl *= Math.exp(-grip * (this.onIce ? (this.drifting ? 0.6 : 0.28) : 1) * stunSlide * dt);
    if (this.spinTime > 0) vf *= Math.exp(-2.2 * dt);
    // đang văng đi do bị đâm: hãm dần để không trượt quá xa
    if (this.stunTime > 0) vf *= Math.exp(-2.4 * dt);
    if (this.bubbleTime > 0) {
      vf *= Math.exp(-5 * dt);
      vl *= Math.exp(-5 * dt);
    }

    this.vel.set(fx * vf + lx * vl, 0, fz * vf + lz * vl);
    this.forwardSpeed = vf;
    this.lateralSpeed = vl;
    this.pos.addScaledVector(this.vel, dt);

    // --- Va chạm rào chắn / tường
    world.constrain(this);
  }

  updateVisual(dt: number, time: number) {
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.heading;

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
    const targetPitch = this.boostTime > 0 ? -0.06 : 0;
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
    this.stars.visible = this.reverseTime > 0 || this.stunTime > 0;
    if (this.stars.visible) this.stars.rotation.y = time * 5;

    this.body.position.y = this.hop + shake + lift;
    this.body.rotation.set(this.pitch, this.visualYaw + spinOffset, this.roll);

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
    this.pos.set(x, 0, z);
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
  const dx = b.pos.x - a.pos.x;
  const dz = b.pos.z - a.pos.z;
  const d2 = dx * dx + dz * dz;
  const minD = 2.5;
  if (d2 >= minD * minD || d2 < 1e-6) return null;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const nz = dz / d;
  // tách 2 xe ra (xe người khác thì chỉ đẩy xe mình)
  const push = remoteB ? minD - d : (minD - d) / 2;
  a.pos.x -= nx * push;
  a.pos.z -= nz * push;
  if (!remoteB) {
    b.pos.x += nx * push;
    b.pos.z += nz * push;
  }
  const rel = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
  if (rel <= 0) return null;

  // tốc độ mỗi xe đang lao vào xe kia
  const aIn = Math.max(0, a.vel.x * nx + a.vel.z * nz);
  const bIn = Math.max(0, -(b.vel.x * nx + b.vel.z * nz));

  // a mất đà lao vào + nảy lại nhẹ
  a.vel.x -= nx * aIn * (1 + recoil);
  a.vel.z -= nz * aIn * (1 + recoil);
  if (aIn > 3) a.bump = Math.max(a.bump, Math.min(0.5, aIn / 30));

  if (remoteB) {
    const give = aIn * power;
    return give > 0.5 ? { ix: nx * give, iz: nz * give } : null;
  }
  // b (cùng máy) cũng mất đà lao vào của nó
  b.vel.x += nx * bIn * (1 + recoil);
  b.vel.z += nz * bIn * (1 + recoil);
  // mỗi xe nhận lực đâm từ đà của xe kia
  b.receiveBump(nx * aIn * power, nz * aIn * power);
  a.receiveBump(-nx * bIn * power, -nz * bIn * power);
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
