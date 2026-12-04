/** Kỹ năng đặc biệt của từng xe — bấm Q (PC) hoặc nút ✨ (điện thoại) để dùng, rồi chờ hồi chiêu. */
export type SkillId = 'giant' | 'boost' | 'jump' | 'ghost' | 'shield' | 'shock' | 'dash' | 'banana';

export interface Skill {
  id: SkillId;
  name: string;
  emoji: string;
  desc: string;
  /** thời gian hồi chiêu (giây), tính từ lúc bấm */
  cooldown: number;
}

export const SKILLS: Record<SkillId, Skill> = {
  giant: { id: 'giant', name: 'Hóa khổng lồ', emoji: '🦖', cooldown: 24, desc: 'To gấp đôi 5 giây: húc xe khác văng xa, bản thân gần như không bị đẩy.' },
  boost: { id: 'boost', name: 'Phóng như bay', emoji: '🚀', cooldown: 16, desc: 'Tăng tốc cực mạnh trong 2,5 giây.' },
  jump: { id: 'jump', name: 'Nhảy vọt', emoji: '🦘', cooldown: 14, desc: 'Bật cao qua đầu xe khác, kèm một đoạn tăng tốc ngắn.' },
  ghost: { id: 'ghost', name: 'Xuyên thấu', emoji: '👻', cooldown: 22, desc: 'Hóa bóng ma 4 giây: đi xuyên qua xe khác, không dính vỏ chuối hay vật phẩm xấu.' },
  shield: { id: 'shield', name: 'Lá chắn', emoji: '🛡️', cooldown: 22, desc: 'Khiên bảo vệ 6 giây, đỡ được 1 đòn xấu.' },
  shock: { id: 'shock', name: 'Sóng chấn động', emoji: '🌊', cooldown: 18, desc: 'Giậm một cái: mọi xe xung quanh bị chậm lại và rối loạn.' },
  dash: { id: 'dash', name: 'Húc ủi', emoji: '🐗', cooldown: 16, desc: 'Lao vọt về phía trước 2,5 giây, húc văng xe khác và không bị tông choáng.' },
  banana: { id: 'banana', name: 'Mưa chuối', emoji: '🍌', cooldown: 15, desc: 'Rải 3 vỏ chuối sau xe — ai cán phải sẽ quay vòng vòng.' },
};

/** Chỉ số xe, thang 1–5 (3 = trung bình). Hiển thị dạng thanh trong phòng chọn xe. */
export interface CarRating {
  /** tốc độ tối đa */
  speed: number;
  /** tăng tốc */
  accel: number;
  /** độ nhạy khi vào cua */
  handling: number;
  /** khối lượng: càng nặng càng húc mạnh */
  weight: number;
}

export const STAT_LABELS: [keyof CarRating, string][] = [
  ['speed', 'Tốc độ'],
  ['accel', 'Tăng tốc'],
  ['handling', 'Bẻ lái'],
  ['weight', 'Sức húc'],
];

/** Hệ số nhân thực tế áp vào vật lý từ thang 1–5 */
export interface CarStats {
  speed: number;
  accel: number;
  turn: number;
  power: number;
}

export function statsFromRating(r: CarRating): CarStats {
  return {
    speed: 1 + (r.speed - 3) * 0.03,
    accel: 1 + (r.accel - 3) * 0.08,
    turn: 1 + (r.handling - 3) * 0.06,
    power: 1 + (r.weight - 3) * 0.14,
  };
}

/** Chỉ số chuẩn khi bật "mọi xe cùng chỉ số" */
export const EQUAL_STATS: CarStats = statsFromRating({ speed: 3, accel: 3, handling: 3, weight: 3 });

/** Thời gian hiệu lực của các kỹ năng có thời lượng (giây) */
export const GIANT_TIME = 5;
export const GHOST_TIME = 4;
export const RAM_TIME = 2.5;
export const SKILL_BOOST_TIME = 2.5;
export const SHOCK_RADIUS = 26;
/** Mới vào trận phải chờ chừng này giây mới được dùng kỹ năng lần đầu */
export const SKILL_START_DELAY = 6;
