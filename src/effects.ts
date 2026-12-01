import * as THREE from 'three';

/** Tuyết rơi quanh camera (map Núi Tuyết) */
export class Snowfall {
  readonly points: THREE.Points;
  private readonly n = 700;
  private pos: Float32Array;

  constructor() {
    this.pos = new Float32Array(this.n * 3);
    for (let i = 0; i < this.n; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * 120;
      this.pos[i * 3 + 1] = Math.random() * 50;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: '#ffffff', size: 0.35, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.points.frustumCulled = false;
  }

  update(dt: number, center: THREE.Vector3, time: number) {
    this.points.position.set(center.x, 0, center.z);
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      this.pos[k + 1] -= dt * (4 + (i % 5));
      this.pos[k] += Math.sin(time + i) * dt * 0.8;
      if (this.pos[k + 1] < 0) this.pos[k + 1] += 50;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

/** Hệ hạt đơn giản cho tia lửa drift, khói, bụi cỏ. */
export class Particles {
  readonly points: THREE.Points;
  private readonly max = 900;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private next = 0;

  constructor() {
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    for (let i = 0; i < this.max; i++) this.pos[i * 3 + 1] = -100;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 0.45, vertexColors: true, transparent: true, depthWrite: false }),
    );
    this.points.frustumCulled = false;
  }

  emit(p: THREE.Vector3, color: THREE.Color, spread: number, up: number, life: number) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set(
      [(Math.random() - 0.5) * spread, Math.random() * up, (Math.random() - 0.5) * spread],
      i * 3,
    );
    this.col.set([color.r, color.g, color.b], i * 3);
    this.life[i] = life * (0.6 + Math.random() * 0.4);
  }

  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3;
      if (this.life[i] <= 0) {
        this.pos[k + 1] = -100;
        continue;
      }
      this.vel[k + 1] -= 9 * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.05, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.pos[k + 2] += this.vel[k + 2] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}
