import type { Controls } from './input';
import { MAX_SPEED, type Car } from './car';
import { PAD_CAR_HALF, PAD_W, type Track } from './track';

/** Bot lái: nhắm vào một điểm phía trước trên đường, giảm ga trước khúc cua gắt, drift để lấy tăng tốc.
 *  `skill` ~ 0.85..1.0 = tỉ lệ tốc độ tối đa bot dám chạy. `lane` = lệch khỏi tim đường cho đỡ dồn cục. */
export class BotDriver implements Controls {
  steer = 0;
  throttle = 1;
  drift = false;
  /** main.ts chỉnh nhẹ theo khoảng cách với người chơi (bắt kịp / nhường) */
  skillAdjust = 0;
  private driftHold = 0;
  private laneTimer = 0;
  private stuckTime = 0;
  private laneLock = 0;
  private reverseTime = 0;
  /** mỗi bot có "tính cách" riêng khi gặp bệ phóng nhỏ */
  private padSeed = (Math.random() * 1e9) | 0;

  constructor(public skill = 1, public lane = 0) {}

  private angleTo(car: Car, track: Track, ahead: number) {
    const N = track.count;
    const i = (car.trackIndex + ahead) % N;
    const p = track.points[i];
    const l = track.lefts[i];
    const tx = p.x + l.x * this.lane;
    const tz = p.z + l.z * this.lane;
    const want = Math.atan2(tx - car.pos.x, tz - car.pos.z);
    const d = want - car.heading;
    return Math.atan2(Math.sin(d), Math.cos(d));
  }

  /** Giữ làn `lateral` trong `time` giây (dùng khi vào trạm vật phẩm) */
  holdLane(lateral: number, time: number) {
    this.lane = lateral;
    this.laneLock = time;
  }

  private wanderX = 0;
  private wanderZ = 0;
  private wanderTimer = 0;

  /**
   * Lái trong đấu trường: đuổi theo (`chase`) hoặc chạy trốn khỏi (`flee`) một xe,
   * luôn tránh xa mép sàn.
   */
  arena(dt: number, car: Car, cx: number, cz: number, radius: number, target: Car | null, flee: boolean, goal: { x: number; z: number } | null = null) {
    // kẹt tường/cột → lùi lại
    if (this.reverseTime > 0) {
      this.reverseTime -= dt;
      this.throttle = -1;
      this.drift = false;
      return;
    }
    this.stuckTime = Math.abs(car.forwardSpeed) < 2 ? this.stuckTime + dt : 0;
    if (this.stuckTime > 1.2) {
      this.stuckTime = 0;
      this.reverseTime = 0.9;
      this.steer = Math.random() < 0.5 ? 1 : -1;
    }

    let tx: number;
    let tz: number;
    this.wanderTimer -= dt;
    if (this.wanderTimer <= 0) {
      this.wanderTimer = 2 + Math.random() * 2;
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * radius * 0.5;
      this.wanderX = cx + Math.cos(a) * d;
      this.wanderZ = cz + Math.sin(a) * d;
    }
    if (goal) {
      // có mục tiêu cố định (vd. hộp vũ khí)
      tx = goal.x;
      tz = goal.z;
    } else if (target && !flee) {
      // nhắm hơi phía trước mục tiêu để húc trúng
      tx = target.pos.x + target.vel.x * 0.35;
      tz = target.pos.z + target.vel.z * 0.35;
    } else if (target && flee && target.pos.distanceTo(car.pos) < 30) {
      // chạy sang phía bên kia sân
      const ax = car.pos.x - target.pos.x;
      const az = car.pos.z - target.pos.z;
      const al = Math.hypot(ax, az) || 1;
      tx = cx + (ax / al) * radius * 0.6;
      tz = cz + (az / al) * radius * 0.6;
    } else {
      tx = this.wanderX;
      tz = this.wanderZ;
    }
    // gần mép → quay về tâm
    const dc = Math.hypot(car.pos.x - cx, car.pos.z - cz);
    if (dc > radius * 0.72) {
      const k = Math.min(1, (dc - radius * 0.72) / (radius * 0.2));
      tx = tx * (1 - k) + cx * k;
      tz = tz * (1 - k) + cz * k;
    }
    const want = Math.atan2(tx - car.pos.x, tz - car.pos.z);
    let diff = want - car.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.steer = Math.max(-1, Math.min(1, diff * 2.2));
    // quay đầu gắt thì nhả ga cho khỏi văng ra ngoài
    this.throttle = Math.abs(diff) > 1.6 && car.forwardSpeed > 12 ? 0 : 1;
    this.drift = false;
  }

  update(dt: number, car: Car, track: Track) {
    const speed = car.forwardSpeed;
    // đang bị lật / bay trên không: đứng yên hay không lái được là bình thường, đừng tính là kẹt
    if (car.flipTime > 0 || car.airborne) {
      this.stuckTime = 0;
      this.reverseTime = 0;
      this.throttle = car.flipTime > 0 ? 0 : 1;
      this.drift = false;
      return;
    }

    // Kẹt vào rào (gần như đứng yên) → lùi lại, đánh lái ngược để quay đầu
    if (this.reverseTime > 0) {
      this.reverseTime -= dt;
      this.throttle = -1;
      this.steer = -Math.sign(this.angleTo(car, track, 12)) || 1;
      this.drift = false;
      return;
    }
    this.stuckTime = Math.abs(speed) < 3 ? this.stuckTime + dt : 0;
    if (this.stuckTime > 1.2) {
      this.stuckTime = 0;
      this.reverseTime = 1.1;
    }

    const look = Math.round(10 + Math.max(0, speed) * 0.3);
    const diff = this.angleTo(car, track, look);
    this.steer = Math.max(-1, Math.min(1, diff * 2.6));

    // Độ cong phía trước → tốc độ mục tiêu
    const bend = this.angleTo(car, track, look * 3);
    const skill = Math.max(0.6, Math.min(1.1, this.skill + this.skillAdjust));
    const target = MAX_SPEED * car.stats.speed * skill * (1 - 0.4 * Math.min(1, Math.max(0, Math.abs(bend) - 0.25)));
    if (speed > target + 6) this.throttle = -1;
    else if (speed > target) this.throttle = 0;
    else this.throttle = 1;

    if (!this.drift && Math.abs(bend) > 0.45 && speed > 18) {
      this.drift = true;
      this.driftHold = 0;
    }
    if (this.drift) {
      this.throttle = 1;
      this.driftHold += dt;
      if (Math.abs(bend) < 0.18 || this.driftHold > 2.6) this.drift = false;
    }

    // Bệ phóng nhỏ phía trước: hoặc chạy trọn lên bệ (được tăng tốc), hoặc tránh hẳn ra — không bao giờ lấn nửa chừng (sẽ bị lật)
    const N = track.count;
    for (let k = 4; k <= 70; k += 2) {
      const i = (car.trackIndex + k) % N;
      const pl = track.padLat[i];
      if (pl !== pl) continue;
      const take = ((Math.round(pl * 1000) * 2654435761 + this.padSeed) >>> 0) % 10 < 5;
      const clear = PAD_W + PAD_CAR_HALF + 1.8;
      const want = take ? pl : pl > 0 ? pl - clear : pl + clear;
      this.holdLane(Math.max(-8.5, Math.min(8.5, want)), 0.9);
      break;
    }

    // Thỉnh thoảng đổi làn cho tự nhiên (trừ khi đang nhắm làn ở trạm vật phẩm)
    this.laneLock = Math.max(0, this.laneLock - dt);
    this.laneTimer -= dt;
    if (this.laneTimer <= 0 && this.laneLock <= 0) {
      this.laneTimer = 3 + Math.random() * 4;
      this.lane = (Math.random() - 0.5) * 7;
    }
  }
}
