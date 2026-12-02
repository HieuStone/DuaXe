// Giao thức dùng chung giữa client (trình duyệt) và server (Node.js).

export const MAX_PLAYERS = 8;

/** Chế độ chơi: đua xe, húc nhau rơi khỏi sàn, chuyền bom */
export type GameMode = 'race' | 'sumo' | 'bomb';
export const GAME_MODES: GameMode[] = ['race', 'sumo', 'bomb'];
export const SUMO_LIVES = 3;
/** Các map đua (định nghĩa chi tiết ở src/track.ts) */
export const TRACK_IDS = ['meadow', 'snow', 'desert', 'city'];
export const TOTAL_LAPS = 3;
/** Thời tiết / thời điểm trong ngày (định nghĩa hiển thị ở src/weather.ts). 'auto' = mỗi trận một khác */
export const ENV_IDS = ['day', 'sunset', 'night', 'rain', 'fog'];
export type EnvChoice = string;

export interface LobbyPlayer {
  id: string;
  name: string;
  char: string;
  /** đang tham gia cuộc đua hiện tại */
  racing: boolean;
}

export interface RaceResult {
  id: string;
  name: string;
  char: string;
  /** null = chưa về đích (DNF) */
  time: number | null;
  place: number;
}

/**
 * Trạng thái xe gửi 20 lần/giây, dạng mảng cho gọn:
 * [x, z, heading, vx, vz, forwardSpeed, lateralSpeed, flags, driftTime, boostTime, steer, throttle, lapsDone, trackIndex,
 *  spinTime, bubbleTime, reverseTime, chickenTime, slowTime, shieldTime,
 *  lives, posY, stunTime, flipTime, giantTime, ghostTime, sentAt, rtt]
 * sentAt = performance.now() (ms) của máy gửi, để máy nhận xếp gói theo giờ gửi thay vì giờ đến.
 * rtt = ping của máy gửi tới server (ms), để máy nhận ước lượng độ trễ và đoán vị trí hiện tại.
 * Thêm trường mới nhớ kiểm tra MAX_STATE_LEN trong server/index.ts.
 * flags: bit0 = drifting, bit1 = offroad, bit2 = driftDir > 0
 */
export type CarState = number[];

export type ClientMsg =
  | { t: 'create'; name: string; char: string }
  | { t: 'join'; code: string; name: string; char: string }
  | { t: 'char'; char: string }
  /** chủ phòng đổi chế độ chơi */
  | { t: 'mode'; mode: GameMode }
  /** chủ phòng đổi map đua */
  | { t: 'track'; track: string }
  /** chủ phòng đổi thời tiết ('auto' hoặc một id trong ENV_IDS) */
  | { t: 'env'; env: string }
  /** sumo: mình hết mạng */
  | { t: 'out' }
  /** sumo: mình vừa rơi khỏi sàn, người `by` là người húc cuối cùng (được tính 1 lần hạ gục) */
  | { t: 'ko'; by: string }
  /** bom: mình (đang cầm bom) chạm vào người `to` */
  | { t: 'pass'; to: string }
  | { t: 'start' }
  | { t: 'state'; s: CarState }
  | { t: 'finish'; time: number }
  | { t: 'leave' }
  /** Dùng vật phẩm lên người chơi khác (to = id). kind: EffectKind */
  | { t: 'fx'; to: string; kind: string }
  /** Thả vỏ chuối / vỏ chuối bị cán */
  | { t: 'drop'; id: string; x: number; z: number }
  | { t: 'clear'; id: string }
  /** Ăn hộp quà số i */
  | { t: 'box'; i: number }
  /** Emoji nhanh (chỉ số trong EMOTES), -1 = bấm còi */
  | { t: 'emote'; e: number }
  /** Mình đâm vào xe người `to`: lực (ix, iz) để máy họ đẩy xe họ đi */
  | { t: 'bump'; to: string; ix: number; iz: number }
  /** đo ping: server trả lại ngay `c` */
  | { t: 'ping'; c: number };

export const EMOTES = ['😂', '😎', '😡', '👍', '❤️', '😱'];

export interface LobbyInfo {
  players: LobbyPlayer[];
  hostId: string;
  phase: 'lobby' | 'racing';
  mode: GameMode;
  track: string;
  /** thời tiết chủ phòng chọn: 'auto' hoặc id trong ENV_IDS */
  env: string;
}

export type ServerMsg =
  | ({ t: 'joined'; you: string; code: string } & LobbyInfo)
  | ({ t: 'lobby' } & LobbyInfo)
  | { t: 'error'; msg: string }
  /** grid: [id người chơi, vị trí xuất phát] */
  | { t: 'countdown'; grid: [string, number][]; mode: GameMode; track: string; env: string }
  /** người bị loại (sumo hết mạng / bom nổ), place = thứ hạng cuối cùng */
  | { t: 'out'; id: string; place: number }
  /** sumo: `by` húc `id` rơi khỏi sàn */
  | { t: 'ko'; id: string; by: string }
  /** người đang cầm bom, còn `ms` mili-giây trước khi nổ */
  | { t: 'bomb'; holder: string; ms: number }
  | { t: 'boom'; id: string; place: number }
  | { t: 'state'; id: string; s: CarState }
  | { t: 'finish'; id: string; time: number; place: number }
  | { t: 'results'; results: RaceResult[] }
  | { t: 'left'; id: string }
  | { t: 'fx'; from: string; kind: string }
  | { t: 'drop'; from: string; id: string; x: number; z: number }
  | { t: 'clear'; id: string }
  | { t: 'box'; i: number }
  | { t: 'emote'; from: string; e: number }
  | { t: 'bump'; from: string; ix: number; iz: number }
  | { t: 'pong'; c: number };
