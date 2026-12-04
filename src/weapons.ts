import * as THREE from "three";

/** Chế độ chiến đấu: vũ khí nhặt từ hộp bí ẩn, lắp lên xe, bấm K để bắn. */
export type WeaponKind =
  | "gun"
  | "grenade"
  | "laser"
  | "bomb"
  | "bazooka"
  | "axe";
/** Mã vũ khí gửi qua mạng (chỉ số + 1; 0 = không có) */
export const WEAPON_LIST: WeaponKind[] = [
  "gun",
  "grenade",
  "laser",
  "bomb",
  "bazooka",
  "axe",
];
export const weaponCode = (w: WeaponKind | null) =>
  w ? WEAPON_LIST.indexOf(w) + 1 : 0;
export const weaponFromCode = (c: number | undefined): WeaponKind | null =>
  c ? (WEAPON_LIST[c - 1] ?? null) : null;

export const BATTLE_HP = 100;

export interface WeaponInfo {
  emoji: string;
  name: string;
  /** số lần bắn */
  ammo: number;
  /** giây giữa 2 lần bắn */
  cooldown: number;
  desc: string;
  /** trọng số khi rơi ra từ hộp */
  weight: number;
}

export const WEAPONS: Record<WeaponKind, WeaponInfo> = {
  gun: {
    emoji: "🔫",
    name: "Súng",
    ammo: 5,
    cooldown: 0.55,
    desc: "Bắn liền 3 viên, mỗi viên 8 sát thương",
    weight: 30,
  },
  grenade: {
    emoji: "🧨",
    name: "Lựu đạn",
    ammo: 3,
    cooldown: 0.9,
    desc: "Ném theo đường vòng, nổ sau 1,5 giây (38 sát thương)",
    weight: 20,
  },
  laser: {
    emoji: "🔦",
    name: "Súng laze",
    ammo: 2,
    cooldown: 1.9,
    desc: "Tia laze thẳng tới vật cản gần nhất, cháy 45 sát thương/giây",
    weight: 15,
  },
  bomb: {
    emoji: "💣",
    name: "Bom",
    ammo: 3,
    cooldown: 0.8,
    desc: "Thả dưới chân, nổ sau 2 giây (55 sát thương)",
    weight: 20,
  },
  bazooka: {
    emoji: "🚀",
    name: "Bazooka",
    ammo: 2,
    cooldown: 1.4,
    desc: "Rocket nổ lan (50 sát thương)",
    weight: 15,
  },
  axe: {
    emoji: "🪓",
    name: "Rìu xoay",
    ammo: 1,
    cooldown: 0.5,
    desc: "Rìu xoay quanh xe 8 giây, tông trúng xe khác gây 14 sát thương mỗi lần chạm",
    weight: 15,
  },
};

export function rollWeapon(rand = Math.random): WeaponKind {
  const total = WEAPON_LIST.reduce((a, k) => a + WEAPONS[k].weight, 0);
  let r = rand() * total;
  for (const k of WEAPON_LIST) {
    r -= WEAPONS[k].weight;
    if (r <= 0) return k;
  }
  return "gun";
}

// ------------------------------------------------------------------ mô hình vũ khí gắn trên xe
const mat = (color: string, emissive = "#000000") =>
  new THREE.MeshLambertMaterial({ color, emissive });

export function buildWeaponMesh(kind: WeaponKind): THREE.Group {
  const g = new THREE.Group();
  const cyl = (r: number, len: number, color: string, emissive?: string) => {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, len, 10).rotateX(Math.PI / 2),
      mat(color, emissive),
    );
    m.castShadow = true;
    return m;
  };
  switch (kind) {
    case "gun": {
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.35, 0.9),
        mat("#444a55"),
      );
      const barrel = cyl(0.09, 1.0, "#9aa3b2");
      barrel.position.set(-0.13, 0.05, 0.8);
      const barrel2 = barrel.clone();
      barrel2.position.x = 0.13;
      const barrel3 = barrel.clone();
      barrel3.position.set(0, 0.2, 0.8);
      g.add(base, barrel, barrel2, barrel3);
      break;
    }
    case "grenade": {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 12, 10),
        mat("#3f7d3a"),
      );
      body.position.z = 0.15;
      const cap = cyl(0.12, 0.25, "#ffd24a");
      cap.rotation.x = Math.PI / 2;
      cap.position.set(0, 0.42, 0.15);
      const rack = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, 0.12, 0.9),
        mat("#444a55"),
      );
      rack.position.set(0, -0.35, 0.1);
      g.add(rack, body, cap);
      break;
    }
    case "laser": {
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.4, 0.8),
        mat("#2b2f4a"),
      );
      const tube = cyl(0.15, 1.1, "#ff4d5a", "#aa1122");
      tube.position.set(0, 0.1, 0.85);
      const lens = new THREE.Mesh(
        new THREE.SphereGeometry(0.17, 10, 8),
        mat("#ffffff", "#ff6677"),
      );
      lens.position.set(0, 0.1, 1.45);
      g.add(base, tube, lens);
      break;
    }
    case "bomb": {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 14, 12),
        mat("#1c1c26"),
      );
      body.position.set(0, 0.1, -0.1);
      const fuse = cyl(0.05, 0.4, "#cfa15a");
      fuse.rotation.x = 0.4;
      fuse.position.set(0, 0.72, -0.1);
      const spark = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 6, 5),
        mat("#ffb84a", "#ff7a00"),
      );
      spark.position.set(0, 0.95, -0.02);
      g.add(body, fuse, spark);
      break;
    }
    case "axe": {
      const handle = cyl(0.07, 1.2, "#7a4a26");
      handle.rotation.x = 0;
      handle.rotation.z = Math.PI / 2;
      handle.position.set(0, 0.1, 0.2);
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, 0.6, 0.5),
        mat("#cfd6e4"),
      );
      blade.position.set(0.55, 0.1, 0.2);
      const blade2 = blade.clone();
      blade2.position.x = -0.55;
      g.add(handle, blade, blade2);
      break;
    }
    case "bazooka": {
      const tube = cyl(0.26, 1.7, "#5f6b3d");
      tube.position.set(0, 0.25, 0.4);
      const muzzle = cyl(0.33, 0.25, "#2b2f2b");
      muzzle.position.set(0, 0.25, 1.28);
      const grip = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.4, 0.18),
        mat("#2b2f2b"),
      );
      grip.position.set(0, -0.05, 0.35);
      g.add(tube, muzzle, grip);
      break;
    }
  }
  return g;
}

// ------------------------------------------------------------------ hộp bí ẩn
function questionTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 64, 64);
  grad.addColorStop(0, "#ff6ad5");
  grad.addColorStop(0.5, "#ffe14d");
  grad.addColorStop(1, "#4fc3ff");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = "#fff";
  g.lineWidth = 6;
  g.strokeRect(3, 3, 58, 58);
  g.fillStyle = "#fff";
  g.font = "bold 44px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("?", 32, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const BOX_RESPAWN = 14;
const BOX_RADIUS = 2.3;

export class WeaponBoxes {
  readonly group = new THREE.Group();
  private boxes: { mesh: THREE.Mesh; pos: THREE.Vector3; cooldown: number }[] =
    [];

  constructor(positions: THREE.Vector3[]) {
    const m = new THREE.MeshLambertMaterial({
      map: questionTexture(),
      emissive: "#333333",
    });
    const geo = new THREE.BoxGeometry(1.6, 1.6, 1.6);
    for (const pos of positions) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.copy(pos);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.boxes.push({ mesh, pos: pos.clone(), cooldown: 0 });
    }
  }

  /** Trả về chỉ số hộp mà xe ở `p` vừa chạm vào, hoặc -1 */
  tryPickup(p: THREE.Vector3): number {
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (b.cooldown > 0 || Math.abs(p.y + 1.1 - b.pos.y) > 2.6) continue;
      const dx = p.x - b.pos.x;
      const dz = p.z - b.pos.z;
      if (dx * dx + dz * dz < BOX_RADIUS * BOX_RADIUS) {
        b.cooldown = BOX_RESPAWN;
        return i;
      }
    }
    return -1;
  }

  hide(i: number) {
    const b = this.boxes[i];
    if (b) b.cooldown = BOX_RESPAWN;
  }

  /** Hộp đã sẵn sàng gần `p` nhất (cho bot tìm vũ khí) */
  nearest(p: THREE.Vector3): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bd = Infinity;
    for (const b of this.boxes) {
      if (b.cooldown > 0) continue;
      const d =
        (b.pos.x - p.x) ** 2 +
        (b.pos.z - p.z) ** 2 +
        Math.abs(b.pos.y - 1.3) * 40;
      if (d < bd) {
        bd = d;
        best = b.pos;
      }
    }
    return best;
  }

  resetAll() {
    for (const b of this.boxes) b.cooldown = 0;
  }

  update(dt: number, time: number) {
    for (const b of this.boxes) {
      b.cooldown = Math.max(0, b.cooldown - dt);
      const s =
        b.cooldown <= 0 ? 1 : b.cooldown < 0.5 ? 1 - b.cooldown / 0.5 : 0;
      b.mesh.visible = s > 0.01;
      b.mesh.scale.setScalar(s);
      b.mesh.rotation.set(time * 0.9, time * 1.3, 0);
      b.mesh.position.y = b.pos.y + Math.sin(time * 2 + b.pos.x) * 0.2;
    }
  }
}

// ------------------------------------------------------------------ chiến đấu: đạn, nổ, tia laze

/** Xe mô phỏng trên máy này mới có thể bị thương (máy nào lo xe nấy) */
export interface Hittable {
  id: string;
  pos: THREE.Vector3;
  radius: number;
  take(dmg: number, by: string, kx: number, kz: number): void;
}

export interface CombatEnv {
  /** điểm (x, z) có nằm trong vật cản / ngoài tường không */
  blocked(x: number, z: number): boolean;
  /** khoảng cách từ (ox, oz) theo hướng (dx, dz) tới vật cản gần nhất (tối đa `max`) */
  ray(ox: number, oz: number, dx: number, dz: number, max: number): number;
  /** vị trí + hướng hiện tại của chủ tia laze (xe ai cũng được) */
  poseOf(
    id: string,
  ): { x: number; y: number; z: number; heading: number } | null;
  burst(
    pos: THREE.Vector3,
    color: string,
    count: number,
    size: number,
    speed: number,
  ): void;
  /** phát âm thanh / rung màn hình khi nổ gần */
  onExplode(pos: THREE.Vector3, radius: number): void;
  onShoot(kind: WeaponKind, pos: THREE.Vector3): void;
}

interface Projectile {
  kind: "bullet" | "rocket" | "grenade" | "bomb";
  owner: string;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  mesh: THREE.Object3D;
}

interface Beam {
  owner: string;
  life: number;
  mesh: THREE.Group;
  core: THREE.Mesh;
  glow: THREE.Mesh;
  spark: THREE.Mesh;
  tick: number;
}

interface Axe {
  owner: string;
  life: number;
  mesh: THREE.Group;
  angle: number;
  /** thời điểm còn lại trước khi được chém lại từng nạn nhân (id → giây) */
  cool: Map<string, number>;
}

interface Blast {
  mesh: THREE.Mesh;
  t: number;
  radius: number;
}

const BULLET_SPEED = 95;
const BULLET_LIFE = 0.8;
const BULLET_DMG = 30;
const ROCKET_SPEED = 56;
const ROCKET_DMG = 300;
const ROCKET_RADIUS = 7.5;
const GRENADE_DMG = 100;
const GRENADE_RADIUS = 8.5;
const GRENADE_FUSE = 0.5;
const BOMB_DMG = 500;
const BOMB_RADIUS = 9.5;
const BOMB_FUSE = 1.5;
const LASER_TIME = 1;
const LASER_DPS = 200;
const LASER_RANGE = 60;
/** tự gây sát thương lên chính mình bằng vụ nổ của mình: chỉ một nửa */
const SELF_SPLASH = 0.5;
const AXE_TIME = 8;
const AXE_DMG = 50;
const AXE_RADIUS = 2.7;
const AXE_SPIN = 9;
const GRAVITY = 30;

const sparkMat = new THREE.MeshBasicMaterial({ color: "#ffe14d" });

export class Combat {
  readonly group = new THREE.Group();
  private projs: Projectile[] = [];
  private beams: Beam[] = [];
  private blasts: Blast[] = [];
  private axes: Axe[] = [];

  /** Bắn / thả vũ khí từ vị trí (x,y,z), hướng `heading` (cùng dạng với xe: tiến = (sin, cos)) */
  fire(
    kind: WeaponKind,
    owner: string,
    x: number,
    y: number,
    z: number,
    heading: number,
    env: CombatEnv,
  ) {
    const dx = Math.sin(heading);
    const dz = Math.cos(heading);
    env.onShoot(kind, new THREE.Vector3(x, y, z));
    switch (kind) {
      case "gun":
        // 3 viên nối đuôi nhau
        for (let i = 0; i < 3; i++) {
          const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.22, 8, 6),
            sparkMat,
          );
          const tail = new THREE.Mesh(
            new THREE.CylinderGeometry(0.06, 0.12, 1.6, 6).rotateX(Math.PI / 2),
            new THREE.MeshBasicMaterial({
              color: "#ff9f43",
              transparent: true,
              opacity: 0.6,
            }),
          );
          tail.position.z = -0.9;
          const grp = new THREE.Group();
          grp.add(mesh, tail);
          grp.rotation.y = heading;
          const p = new THREE.Vector3(
            x + dx * 2 - dx * i * 3.2,
            y + 0.9,
            z + dz * 2 - dz * i * 3.2,
          );
          this.add({
            kind: "bullet",
            owner,
            pos: p,
            vel: new THREE.Vector3(dx * BULLET_SPEED, 0, dz * BULLET_SPEED),
            life: BULLET_LIFE,
            mesh: grp,
          });
        }
        break;
      case "bazooka": {
        const grp = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.22, 1.4, 8).rotateX(Math.PI / 2),
          new THREE.MeshLambertMaterial({ color: "#d9dde6" }),
        );
        const head = new THREE.Mesh(
          new THREE.ConeGeometry(0.26, 0.55, 8).rotateX(Math.PI / 2),
          new THREE.MeshLambertMaterial({ color: "#ff4d5a" }),
        );
        head.position.z = 0.95;
        const flame = new THREE.Mesh(
          new THREE.ConeGeometry(0.2, 0.9, 6).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: "#ffb84a" }),
        );
        flame.position.z = -1.1;
        grp.add(body, head, flame);
        grp.rotation.y = heading;
        this.add({
          kind: "rocket",
          owner,
          pos: new THREE.Vector3(x + dx * 2.4, y + 1.0, z + dz * 2.4),
          vel: new THREE.Vector3(dx * ROCKET_SPEED, 0, dz * ROCKET_SPEED),
          life: 2.6,
          mesh: grp,
        });
        break;
      }
      case "grenade": {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.45, 10, 8),
          new THREE.MeshLambertMaterial({
            color: "#3f7d3a",
            emissive: "#112211",
          }),
        );
        this.add({
          kind: "grenade",
          owner,
          pos: new THREE.Vector3(x + dx * 2, y + 1.4, z + dz * 2),
          vel: new THREE.Vector3(dx * 24, 11, dz * 24),
          life: GRENADE_FUSE,
          mesh,
        });
        break;
      }
      case "bomb": {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.7, 12, 10),
          new THREE.MeshLambertMaterial({
            color: "#1c1c26",
            emissive: "#000000",
          }),
        );
        mesh.castShadow = true;
        this.add({
          kind: "bomb",
          owner,
          pos: new THREE.Vector3(x, y + 0.7, z),
          vel: new THREE.Vector3(),
          life: BOMB_FUSE,
          mesh,
        });
        break;
      }
      case "axe": {
        // thay rìu cũ của cùng chủ (nhặt lại thì làm mới thời gian)
        for (let i = this.axes.length - 1; i >= 0; i--) {
          if (this.axes[i].owner === owner) {
            this.group.remove(this.axes[i].mesh);
            this.axes.splice(i, 1);
          }
        }
        const grp = new THREE.Group();
        const steel = new THREE.MeshLambertMaterial({
          color: "#d7deea",
          emissive: "#334",
        });
        const wood = new THREE.MeshLambertMaterial({ color: "#7a4a26" });
        for (const s of [1, -1]) {
          const arm = new THREE.Mesh(
            new THREE.BoxGeometry(AXE_RADIUS - 0.4, 0.14, 0.14),
            wood,
          );
          arm.position.x = (s * (AXE_RADIUS - 0.4)) / 2 + s * 0.2;
          const head = new THREE.Mesh(
            new THREE.BoxGeometry(0.2, 0.2, 1.3),
            steel,
          );
          head.position.x = s * AXE_RADIUS;
          const edge = new THREE.Mesh(
            new THREE.BoxGeometry(0.5, 0.12, 1.3),
            new THREE.MeshLambertMaterial({
              color: "#ffffff",
              emissive: "#99aabb",
            }),
          );
          edge.position.x = s * (AXE_RADIUS + 0.25);
          grp.add(arm, head, edge);
        }
        this.group.add(grp);
        this.axes.push({
          owner,
          life: AXE_TIME,
          mesh: grp,
          angle: 0,
          cool: new Map(),
        });
        break;
      }
      case "laser": {
        const grp = new THREE.Group();
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.1, 0.1, 1, 6).rotateX(Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: "#ffffff" }),
        );
        const glow = new THREE.Mesh(
          new THREE.CylinderGeometry(0.36, 0.36, 1, 8).rotateX(Math.PI / 2),
          new THREE.MeshBasicMaterial({
            color: "#ff2a44",
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
          }),
        );
        const spark = new THREE.Mesh(
          new THREE.SphereGeometry(0.55, 8, 6),
          new THREE.MeshBasicMaterial({ color: "#ff8899" }),
        );
        grp.add(glow, core, spark);
        this.group.add(grp);
        this.beams.push({
          owner,
          life: LASER_TIME,
          mesh: grp,
          core,
          glow,
          spark,
          tick: 0,
        });
        break;
      }
    }
  }

  private add(p: Projectile) {
    p.mesh.position.copy(p.pos);
    this.group.add(p.mesh);
    this.projs.push(p);
  }

  clear() {
    for (const p of this.projs) this.group.remove(p.mesh);
    for (const b of this.beams) this.group.remove(b.mesh);
    for (const b of this.blasts) this.group.remove(b.mesh);
    for (const a of this.axes) this.group.remove(a.mesh);
    this.axes = [];
    this.projs = [];
    this.beams = [];
    this.blasts = [];
  }

  private explode(p: Projectile, env: CombatEnv, targets: Hittable[]) {
    const [dmg, radius] =
      p.kind === "rocket"
        ? [ROCKET_DMG, ROCKET_RADIUS]
        : p.kind === "grenade"
          ? [GRENADE_DMG, GRENADE_RADIUS]
          : [BOMB_DMG, BOMB_RADIUS];
    this.blast(p.pos, radius, p.kind === "bomb" ? "#ff7a1a" : "#ffb84a", env);
    for (const t of targets) {
      const dx = t.pos.x - p.pos.x;
      const dz = t.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + t.radius || Math.abs(t.pos.y + 1 - p.pos.y) > 6)
        continue;
      const k = Math.max(0.25, 1 - d / (radius + t.radius));
      const self = t.id === p.owner ? SELF_SPLASH : 1;
      const n = d || 1;
      t.take(dmg * k * self, p.owner, (dx / n) * 22 * k, (dz / n) * 22 * k);
    }
  }

  private blast(
    pos: THREE.Vector3,
    radius: number,
    color: string,
    env: CombatEnv,
  ) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    mesh.position.copy(pos);
    this.group.add(mesh);
    this.blasts.push({ mesh, t: 0, radius });
    env.burst(pos, color, 26, 16, 14);
    env.burst(pos, "#ffffff", 10, 10, 9);
    env.onExplode(pos, radius);
  }

  update(dt: number, targets: Hittable[], env: CombatEnv) {
    // --- đạn, rocket, lựu đạn, bom
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      p.life -= dt;
      let done = false;
      if (p.kind === "bomb") {
        // nhấp nháy nhanh dần
        const blink = Math.sin(p.life * (p.life < 0.7 ? 40 : 14)) > 0;
        (
          (p.mesh as THREE.Mesh).material as THREE.MeshLambertMaterial
        ).emissive.set(blink ? "#ff2200" : "#000000");
        p.mesh.scale.setScalar(1 + (blink ? 0.08 : 0));
        if (p.life <= 0) {
          this.explode(p, env, targets);
          done = true;
        }
      } else if (p.kind === "grenade") {
        p.vel.y -= GRAVITY * dt;
        const nx = p.pos.x + p.vel.x * dt;
        const nz = p.pos.z + p.vel.z * dt;
        if (env.blocked(nx, nz)) {
          p.vel.x *= -0.4;
          p.vel.z *= -0.4;
        } else {
          p.pos.x = nx;
          p.pos.z = nz;
        }
        p.pos.y += p.vel.y * dt;
        if (p.pos.y < 0.45) {
          p.pos.y = 0.45;
          p.vel.y *= -0.35;
          p.vel.x *= 0.6;
          p.vel.z *= 0.6;
        }
        p.mesh.rotation.x += dt * 9;
        const blink = p.life < 0.6 && Math.sin(p.life * 40) > 0;
        (
          (p.mesh as THREE.Mesh).material as THREE.MeshLambertMaterial
        ).emissive.set(blink ? "#ff2200" : "#112211");
        if (p.life <= 0) {
          this.explode(p, env, targets);
          done = true;
        }
      } else {
        // đạn / rocket: bay thẳng, dừng khi chạm vật cản hoặc xe
        const nx = p.pos.x + p.vel.x * dt;
        const nz = p.pos.z + p.vel.z * dt;
        let hit: Hittable | null = null;
        for (const t of targets) {
          if (t.id === p.owner) continue;
          // quét theo đoạn đường vừa bay để đạn nhanh không xuyên qua xe
          const sx = nx - p.pos.x;
          const sz = nz - p.pos.z;
          const len2 = sx * sx + sz * sz || 1;
          const u = Math.max(
            0,
            Math.min(
              1,
              ((t.pos.x - p.pos.x) * sx + (t.pos.z - p.pos.z) * sz) / len2,
            ),
          );
          const cx = p.pos.x + sx * u - t.pos.x;
          const cz = p.pos.z + sz * u - t.pos.z;
          if (
            cx * cx + cz * cz < (t.radius + 0.3) ** 2 &&
            Math.abs(t.pos.y + 1 - p.pos.y) < 3
          ) {
            hit = t;
            break;
          }
        }
        const wall = env.blocked(nx, nz);
        if (hit || wall || p.life <= 0) {
          if (p.kind === "rocket") this.explode(p, env, targets);
          else {
            if (hit)
              hit.take(
                BULLET_DMG,
                p.owner,
                (p.vel.x / BULLET_SPEED) * 3,
                (p.vel.z / BULLET_SPEED) * 3,
              );
            if (hit || wall) env.burst(p.pos, "#ffe14d", 5, 6, 8);
          }
          done = true;
        } else {
          p.pos.x = nx;
          p.pos.z = nz;
          if (p.kind === "rocket" && Math.random() < 0.7)
            env.burst(p.pos, "#cfd3da", 1, 5, 2);
        }
      }
      if (done) {
        this.group.remove(p.mesh);
        this.projs.splice(i, 1);
      } else p.mesh.position.copy(p.pos);
    }

    // --- tia laze: từ xe chủ, thẳng tới vật cản gần nhất
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      const pose = env.poseOf(b.owner);
      if (b.life <= 0 || !pose) {
        this.group.remove(b.mesh);
        this.beams.splice(i, 1);
        continue;
      }
      const dx = Math.sin(pose.heading);
      const dz = Math.cos(pose.heading);
      const ox = pose.x + dx * 1.8;
      const oz = pose.z + dz * 1.8;
      let len = env.ray(ox, oz, dx, dz, LASER_RANGE);
      // xe đầu tiên nằm trên tia chặn tia lại
      let victim: Hittable | null = null;
      for (const t of targets) {
        if (t.id === b.owner) continue;
        const rx = t.pos.x - ox;
        const rz = t.pos.z - oz;
        const along = rx * dx + rz * dz;
        if (along < 0 || along > len) continue;
        const off = Math.abs(rx * dz - rz * dx);
        if (off < t.radius + 0.35 && Math.abs(t.pos.y - pose.y) < 4) {
          len = along;
          victim = t;
        }
      }
      b.tick += dt;
      if (victim && b.tick >= 0.1) {
        victim.take(LASER_DPS * b.tick, b.owner, dx * 0.6, dz * 0.6);
        b.tick = 0;
      } else if (b.tick >= 0.1) b.tick = 0;
      const pulse = 0.8 + Math.sin(b.life * 50) * 0.2;
      b.mesh.position.set(ox, pose.y + 1.35, oz);
      b.mesh.rotation.y = pose.heading;
      for (const m of [b.core, b.glow]) {
        m.scale.z = Math.max(0.1, len);
        m.position.z = len / 2;
      }
      b.glow.scale.x = b.glow.scale.y = pulse * Math.min(1, b.life * 4);
      b.spark.position.z = len;
      b.spark.scale.setScalar(pulse * 0.9);
      if (Math.random() < 0.5)
        env.burst(
          new THREE.Vector3(ox + dx * len, pose.y + 1.35, oz + dz * len),
          "#ff8899",
          1,
          7,
          6,
        );
    }

    // --- rìu xoay quanh xe chủ: chạm xe khác là chém
    for (let i = this.axes.length - 1; i >= 0; i--) {
      const a = this.axes[i];
      a.life -= dt;
      const pose = env.poseOf(a.owner);
      if (a.life <= 0 || !pose) {
        this.group.remove(a.mesh);
        this.axes.splice(i, 1);
        continue;
      }
      a.angle += AXE_SPIN * dt;
      a.mesh.position.set(pose.x, pose.y + 0.9, pose.z);
      a.mesh.rotation.y = a.angle;
      a.mesh.scale.setScalar(
        Math.min(1, a.life * 3, (AXE_TIME - a.life) * 6 + 0.2),
      );
      for (const [k, v] of a.cool) {
        if (v - dt <= 0) a.cool.delete(k);
        else a.cool.set(k, v - dt);
      }
      for (const t of targets) {
        if (
          t.id === a.owner ||
          a.cool.has(t.id) ||
          Math.abs(t.pos.y - pose.y) > 2.5
        )
          continue;
        for (const s of [1, -1]) {
          const bx = pose.x + Math.cos(a.angle) * AXE_RADIUS * s;
          const bz = pose.z - Math.sin(a.angle) * AXE_RADIUS * s;
          if (Math.hypot(t.pos.x - bx, t.pos.z - bz) < t.radius + 0.8) {
            const n = Math.hypot(t.pos.x - pose.x, t.pos.z - pose.z) || 1;
            t.take(
              AXE_DMG,
              a.owner,
              ((t.pos.x - pose.x) / n) * 9,
              ((t.pos.z - pose.z) / n) * 9,
            );
            a.cool.set(t.id, 0.5);
            env.burst(
              new THREE.Vector3(bx, pose.y + 1, bz),
              "#ffffff",
              8,
              9,
              8,
            );
            break;
          }
        }
      }
    }

    // --- vòng lửa nổ nở ra rồi mờ dần
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      b.t += dt;
      const k = b.t / 0.45;
      if (k >= 1) {
        this.group.remove(b.mesh);
        this.blasts.splice(i, 1);
        continue;
      }
      b.mesh.scale.setScalar(
        Math.max(0.1, b.radius * (0.25 + 0.75 * Math.sqrt(k))),
      );
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k);
    }
  }
}
