import * as THREE from 'three';
import { CAR_RADIUS, type Car, type World } from './car';
import { BATTLE_RADIUS, BattleMap } from './battlemap';

/** Đấu trường nằm xa đường đua (ngoài tầm sương mù) */
export const ARENA_CENTER = new THREE.Vector3(1400, 0, 0);
export const SUMO_RADIUS = 46;
export const BOMB_RADIUS = 44;
/** Sàn sumo bắt đầu thu nhỏ sau ARENA_SHRINK_AT giây, nhỏ nhất ARENA_MIN_RADIUS */
const SHRINK_AT = 35;
const SHRINK_SPEED = 0.45;
const MIN_RADIUS = 20;
/** Cột chắn trong chế độ bom (toạ độ tương đối tâm) */
const PILLARS: [number, number, number][] = [
  [17, 17, 3],
  [-17, 17, 3],
  [17, -17, 3],
  [-17, -17, 3],
  [0, 0, 4],
];

export type ArenaKind = 'sumo' | 'bomb' | 'battle';

function ringTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const colors = ['#ff4d5a', '#ffffff', '#4fc3ff', '#ffffff', '#ffe14d', '#ffffff', '#7dff8a', '#ffffff'];
  for (let i = 0; i < 16; i++) {
    g.fillStyle = colors[i % colors.length];
    g.beginPath();
    g.arc(256, 256, 256 - i * 16, 0, Math.PI * 2);
    g.fill();
  }
  // ngôi sao ở giữa
  g.fillStyle = '#d36bff';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 22 : 50;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    g.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
  }
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Arena implements World {
  readonly group = new THREE.Group();
  kind: ArenaKind = 'sumo';
  radius = SUMO_RADIUS;
  private platform: THREE.Group;
  private walls: THREE.Group;
  private pillarGroup: THREE.Group;
  /** bản đồ chiến đấu "Khu vui chơi" */
  readonly battle = new BattleMap();

  constructor() {
    this.group.position.copy(ARENA_CENTER);

    // sàn tròn (bánh kem/đồ chơi) + mép đỏ trắng
    this.platform = new THREE.Group();
    const top = new THREE.MeshLambertMaterial({ map: ringTexture() });
    const side = new THREE.MeshLambertMaterial({ color: '#c98a4b' });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(SUMO_RADIUS, SUMO_RADIUS * 0.9, 6, 64), [side, top, side]);
    disc.position.y = -3;
    disc.receiveShadow = true;
    this.platform.add(disc);
    const edge = new THREE.Mesh(
      new THREE.TorusGeometry(SUMO_RADIUS, 0.45, 8, 64).rotateX(Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: '#ff4d5a', emissive: '#661111' }),
    );
    edge.position.y = 0.05;
    this.platform.add(edge);
    this.group.add(this.platform);

    // mặt nước bên dưới
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: '#3fa9f5' }),
    );
    water.position.y = -26;
    this.group.add(water);
    // phao bơi trang trí
    const ringColors = ['#ff4d5a', '#ffe14d', '#7dff8a', '#ff9fd0'];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const d = 75 + (i % 3) * 30;
      const buoy = new THREE.Mesh(
        new THREE.TorusGeometry(3, 1.2, 8, 16).rotateX(Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: ringColors[i % ringColors.length] }),
      );
      buoy.position.set(Math.cos(a) * d, -25.5, Math.sin(a) * d);
      this.group.add(buoy);
    }

    // tường bao (chế độ bom)
    this.walls = new THREE.Group();
    const wallColors = ['#ff4d5a', '#ffe14d', '#4fc3ff', '#7dff8a', '#d36bff', '#ff9f43'];
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 1.6, (2 * Math.PI * BOMB_RADIUS) / n + 0.2),
        new THREE.MeshLambertMaterial({ color: wallColors[i % wallColors.length] }),
      );
      block.position.set(Math.cos(a) * (BOMB_RADIUS + 0.9), 0.8, Math.sin(a) * (BOMB_RADIUS + 0.9));
      block.rotation.y = -a;
      block.castShadow = true;
      this.walls.add(block);
    }
    this.group.add(this.walls);

    // cột kẹo sọc
    this.pillarGroup = new THREE.Group();
    for (const [x, z, r] of PILLARS) {
      const p = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r, 5, 20),
        new THREE.MeshLambertMaterial({ color: r > 3 ? '#d36bff' : '#ff9fd0' }),
      );
      p.position.set(x, 2.5, z);
      p.castShadow = true;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 1.05, 20, 10), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
      cap.position.set(x, 5, z);
      cap.scale.y = 0.5;
      this.pillarGroup.add(p, cap);
    }
    this.group.add(this.pillarGroup);
    this.group.add(this.battle.group);
    this.setKind('sumo');
  }

  setKind(kind: ArenaKind) {
    this.kind = kind;
    this.walls.visible = kind === 'bomb';
    this.pillarGroup.visible = kind === 'bomb';
    this.platform.visible = kind !== 'battle';
    this.battle.group.visible = kind === 'battle';
    this.setRadius(kind === 'bomb' ? BOMB_RADIUS : kind === 'battle' ? BATTLE_RADIUS : SUMO_RADIUS);
  }

  setRadius(r: number) {
    this.radius = r;
    const s = this.kind === 'sumo' ? r / SUMO_RADIUS : 1;
    this.platform.scale.set(s, 1, s);
  }

  /** Sumo: sàn thu nhỏ dần theo thời gian trận (giống nhau trên mọi máy) */
  updateShrink(time: number) {
    if (this.kind !== 'sumo') return;
    this.setRadius(Math.max(MIN_RADIUS, SUMO_RADIUS - Math.max(0, time - SHRINK_AT) * SHRINK_SPEED));
  }

  get shrinking() {
    return this.kind === 'sumo' && this.radius < SUMO_RADIUS;
  }

  surface(car: Car) {
    car.trackIndex = 0;
    car.offroad = false;
    car.onIce = false;
  }

  groundHeight(car: Car): number {
    return this.kind === 'battle' ? this.battle.heightAt(car.pos.x - ARENA_CENTER.x, car.pos.z - ARENA_CENTER.z) : 0;
  }

  constrain(car: Car) {
    if (this.kind === 'battle') return this.battle.constrain(car, ARENA_CENTER);
    if (this.kind !== 'bomb') return; // sumo không có tường — rơi xuống nước!
    const dx = car.pos.x - ARENA_CENTER.x;
    const dz = car.pos.z - ARENA_CENTER.z;
    const d = Math.hypot(dx, dz) || 1;
    const limit = this.radius - CAR_RADIUS;
    if (d > limit) car.hitWall(dx / d, dz / d, d - limit);
    for (const [px, pz, pr] of PILLARS) {
      const qx = ARENA_CENTER.x + px - car.pos.x;
      const qz = ARENA_CENTER.z + pz - car.pos.z;
      const q = Math.hypot(qx, qz) || 1;
      const min = pr + CAR_RADIUS;
      if (q < min) car.hitWall(qx / q, qz / q, min - q);
    }
  }

  distFromCenter(p: THREE.Vector3) {
    return Math.hypot(p.x - ARENA_CENTER.x, p.z - ARENA_CENTER.z);
  }

  /** Xe đã chạy ra khỏi mép sàn sumo */
  isOff(p: THREE.Vector3) {
    return this.kind === 'sumo' && this.distFromCenter(p) > this.radius + 0.4;
  }

  /** Vị trí xuất phát slot i trong n xe: xếp vòng tròn, quay mặt vào tâm */
  spawn(i: number, n: number): { pos: THREE.Vector3; heading: number } {
    if (this.kind === 'battle') return this.battle.ringSpot((i / Math.max(1, n)) * Math.PI * 2 + 0.3, ARENA_CENTER);
    const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.3;
    const d = this.radius * 0.62;
    const pos = new THREE.Vector3(ARENA_CENTER.x + Math.cos(a) * d, 0, ARENA_CENTER.z + Math.sin(a) * d);
    const heading = Math.atan2(ARENA_CENTER.x - pos.x, ARENA_CENTER.z - pos.z);
    return { pos, heading };
  }

  /** Điểm hồi sinh ngẫu nhiên gần tâm */
  respawn(): { pos: THREE.Vector3; heading: number } {
    if (this.kind === 'battle') return this.battle.ringSpot(Math.random() * Math.PI * 2, ARENA_CENTER);
    const a = Math.random() * Math.PI * 2;
    const d = Math.min(12, this.radius * 0.4);
    const pos = new THREE.Vector3(ARENA_CENTER.x + Math.cos(a) * d, 0, ARENA_CENTER.z + Math.sin(a) * d);
    return { pos, heading: Math.atan2(ARENA_CENTER.x - pos.x, ARENA_CENTER.z - pos.z) + Math.PI };
  }

  /** Vị trí hộp quà trong đấu trường */
  boxPositions(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      out.push(new THREE.Vector3(ARENA_CENTER.x + Math.cos(a) * 27, 1.3, ARENA_CENTER.z + Math.sin(a) * 27));
    }
    return out;
  }

  /** Hộp bí ẩn của chế độ chiến đấu */
  battleBoxPositions(): THREE.Vector3[] {
    return this.battle.boxPositions(ARENA_CENTER);
  }

  /** Vật phẩm lá chắn / vỏ chuối của chế độ chiến đấu */
  battleItemPositions(): THREE.Vector3[] {
    return this.battle.itemSpots(ARENA_CENTER);
  }

  /** Vật cản chắn đạn / tia laze (toạ độ thế giới) */
  bulletBlocked(x: number, z: number): boolean {
    return this.battle.blocked(x - ARENA_CENTER.x, z - ARENA_CENTER.z);
  }

  /** Khoảng cách tới vật cản gần nhất theo tia (toạ độ thế giới) */
  rayDistance(ox: number, oz: number, dx: number, dz: number, max: number): number {
    return this.battle.ray(ox - ARENA_CENTER.x, oz - ARENA_CENTER.z, dx, dz, max);
  }

  pillars() {
    return PILLARS;
  }
}
