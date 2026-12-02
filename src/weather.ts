import * as THREE from 'three';
import { physics } from './car';
import type { Track } from './track';

export type EnvId = 'day' | 'sunset' | 'night' | 'rain' | 'fog';

interface EnvDef {
  id: EnvId;
  name: string;
  emoji: string;
  desc: string;
  /** trộn màu trời của map với `skyTo` theo tỉ lệ `skyMix` */
  skyTo: string;
  skyMix: number;
  hemi: number;
  hemiColor: string;
  sun: number;
  sunColor: string;
  /** hướng mặt trời so với xe (độ dài vector = khoảng cách đặt đèn bóng đổ) */
  sunOffset: [number, number, number];
  fogNear: number;
  fogFar: number;
  rain: boolean;
  night: boolean;
  /** hệ số độ bám đường (mưa = đường trơn) */
  grip: number;
}

export const ENVS: Record<EnvId, EnvDef> = {
  day: {
    id: 'day', name: 'Ban ngày', emoji: '☀️', desc: 'Trời quang đãng',
    skyTo: '#ffffff', skyMix: 0, hemi: 1.6, hemiColor: '#ffffff', sun: 2.2, sunColor: '#fff4dd',
    sunOffset: [30, 60, 20], fogNear: 130, fogFar: 330, rain: false, night: false, grip: 1,
  },
  sunset: {
    id: 'sunset', name: 'Hoàng hôn', emoji: '🌇', desc: 'Nắng cam, bóng đổ dài',
    skyTo: '#ff9a5e', skyMix: 0.72, hemi: 1.15, hemiColor: '#ffd9bd', sun: 2.0, sunColor: '#ff9e5a',
    sunOffset: [70, 26, 36], fogNear: 110, fogFar: 300, rain: false, night: false, grip: 1,
  },
  night: {
    id: 'night', name: 'Ban đêm', emoji: '🌙', desc: 'Tối, bật đèn pha, đèn đường sáng',
    skyTo: '#070b24', skyMix: 0.985, hemi: 0.75, hemiColor: '#8ea6ff', sun: 0.9, sunColor: '#9fb6ff',
    sunOffset: [-25, 60, 30], fogNear: 70, fogFar: 260, rain: false, night: true, grip: 1,
  },
  rain: {
    id: 'rain', name: 'Trời mưa', emoji: '🌧️', desc: 'Mưa to, đường TRƠN hơn',
    skyTo: '#6f7c8c', skyMix: 0.78, hemi: 1.0, hemiColor: '#cfd8e3', sun: 0.8, sunColor: '#dfe8f3',
    sunOffset: [20, 60, 10], fogNear: 50, fogFar: 230, rain: true, night: false, grip: 0.8,
  },
  fog: {
    id: 'fog', name: 'Sương mù', emoji: '🌫️', desc: 'Tầm nhìn xa rất ngắn',
    skyTo: '#dfe3e8', skyMix: 0.8, hemi: 1.5, hemiColor: '#ffffff', sun: 1.1, sunColor: '#fff8ee',
    sunOffset: [30, 60, 20], fogNear: 8, fogFar: 125, rain: false, night: false, grip: 1,
  },
};

export const ENV_LIST: EnvId[] = ['day', 'sunset', 'night', 'rain', 'fog'];
export const isEnvId = (v: unknown): v is EnvId => typeof v === 'string' && v in ENVS;

/** Mưa: các vệt nước rơi quanh camera */
class Rain {
  readonly lines: THREE.LineSegments;
  private readonly n = 1400;
  private base: Float32Array;
  private pos: Float32Array;

  constructor() {
    this.base = new Float32Array(this.n * 3);
    this.pos = new Float32Array(this.n * 6);
    for (let i = 0; i < this.n; i++) {
      this.base[i * 3] = (Math.random() - 0.5) * 90;
      this.base[i * 3 + 1] = Math.random() * 45;
      this.base[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({ color: '#d4e6ff', transparent: true, opacity: 0.5, depthWrite: false, fog: false }),
    );
    this.lines.frustumCulled = false;
    this.lines.visible = false;
  }

  update(dt: number, center: THREE.Vector3) {
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      this.base[k + 1] -= dt * (38 + (i % 7));
      if (this.base[k + 1] < 0) this.base[k + 1] += 45;
      const x = center.x + this.base[k];
      const y = this.base[k + 1];
      const z = center.z + this.base[k + 2];
      const o = i * 6;
      this.pos[o] = x;
      this.pos[o + 1] = y;
      this.pos[o + 2] = z;
      this.pos[o + 3] = x - 0.15;
      this.pos[o + 4] = y - 1.7;
      this.pos[o + 5] = z - 0.1;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}

/** Ánh sáng, sương mù, mưa, sao... theo thời tiết / thời điểm trong ngày. */
export class Weather {
  readonly group = new THREE.Group();
  env: EnvId = 'day';
  /** vị trí đặt đèn mặt trời so với xe (main.ts dùng khi cập nhật bóng đổ) */
  readonly sunOffset = new THREE.Vector3(30, 60, 20);
  private rain = new Rain();
  private stars: THREE.Points;

  constructor(
    private scene: THREE.Scene,
    private hemi: THREE.HemisphereLight,
    private sun: THREE.DirectionalLight,
  ) {
    this.group.add(this.rain.lines);
    const n = 260;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // nửa cầu phía trên, bán kính 600
      const u = Math.random() * Math.PI * 2;
      const v = Math.acos(0.12 + Math.random() * 0.88);
      p[i * 3] = Math.sin(v) * Math.cos(u) * 600;
      p[i * 3 + 1] = Math.cos(v) * 600;
      p[i * 3 + 2] = Math.sin(v) * Math.sin(u) * 600;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.stars = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9 }),
    );
    this.stars.frustumCulled = false;
    this.stars.visible = false;
    this.group.add(this.stars);
  }

  get def() {
    return ENVS[this.env];
  }

  /** Đèn pha xe có bật không (đêm, mưa, sương mù) */
  get headlights() {
    return this.env === 'night' || this.env === 'fog' || this.env === 'rain';
  }

  /** Màu trời của map sau khi pha theo thời tiết */
  skyFor(base: string): THREE.Color {
    return new THREE.Color(base).lerp(new THREE.Color(this.def.skyTo), this.def.skyMix);
  }

  apply(env: EnvId, maps: Track[]) {
    this.env = env;
    const d = ENVS[env];
    this.hemi.color.set(d.hemiColor);
    this.hemi.intensity = d.hemi;
    this.sun.color.set(d.sunColor);
    this.sun.intensity = d.sun;
    this.sunOffset.set(...d.sunOffset);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = d.fogNear;
    fog.far = d.fogFar;
    this.rain.lines.visible = d.rain;
    this.stars.visible = d.night;
    physics.gripScale = d.grip;
    for (const t of maps) t.setNight(d.night);
  }

  update(dt: number, camera: THREE.Camera) {
    if (this.rain.lines.visible) this.rain.update(dt, camera.position);
    if (this.stars.visible) this.stars.position.copy(camera.position);
  }
}
