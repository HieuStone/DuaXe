// Server game: quản lý phòng chơi (mã 4 số), chuyển tiếp vị trí xe giữa người chơi,
// điều phối đếm ngược / về đích / kết quả. Đồng thời phục vụ file web đã build (thư mục dist).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ENV_IDS,
  GAME_MODES,
  BOT_LEVELS,
  DEFAULT_DURATION,
  MATCH_DURATIONS,
  isTimedMode,
  MAX_PASSWORD_LEN,
  MAX_PLAYERS,
  TRACK_IDS,
  type GameMode,
  type ClientMsg,
  type LobbyInfo,
  type RaceResult,
  type RoomSummary,
  type ServerMsg,
} from '../src/net/protocol';

const PORT = Number(process.env.PORT) || 2567;
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
/** Sau khi người đầu tiên về đích, chờ tối đa bao lâu rồi kết thúc cuộc đua */
const FINISH_TIMEOUT_MS = 40_000;

// ------------------------------------------------------------------ phục vụ file tĩnh
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  // danh sách phòng đang mở (cho màn hình chọn phòng)
  if (url.pathname === '/api/rooms') {
    const list: RoomSummary[] = [...rooms.values()]
      .filter((r) => r.players.size > 0)
      .map((r) => ({
        code: r.code,
        name: r.name,
        host: r.players.get(r.hostId)?.name ?? '?',
        players: r.players.size,
        max: r.max,
        noSkills: r.noSkills,
        equalStats: r.equalStats,
        mode: r.mode,
        track: r.track,
        phase: r.phase,
        locked: !!r.password,
      }))
      .sort((a, b) => Number(a.phase === 'racing') - Number(b.phase === 'racing') || a.code.localeCompare(b.code));
    res
      .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' })
      .end(JSON.stringify(list));
    return;
  }
  let file = path.join(DIST, decodeURIComponent(url.pathname));
  if (file !== DIST && !file.startsWith(DIST + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  fs.stat(file, (err, st) => {
    if (err || st.isDirectory()) file = path.join(DIST, 'index.html');
    fs.readFile(file, (err2, data) => {
      if (err2) {
        res
          .writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
          .end('Chưa build giao diện. Chạy "npm run build" rồi "npm start", hoặc dùng "npm run dev" khi phát triển.');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' }).end(data);
    });
  });
});

// ------------------------------------------------------------------ phòng chơi
interface Player {
  id: string;
  name: string;
  char: string;
  ws: WebSocket;
  /** bot: `ws` là kết nối của chủ phòng (người điều khiển bot) */
  bot?: boolean;
  level?: number;
  racing: boolean;
  finishTime: number | null;
  /** đấu trường: đã bị loại, thứ hạng */
  out: boolean;
  place: number;
  /** chiến đấu: số lần hạ gục / bị hạ */
  kos: number;
  deaths: number;
}

interface Room {
  code: string;
  players: Map<string, Player>;
  hostId: string;
  /** mật khẩu phòng, '' = không có */
  password: string;
  name: string;
  max: number;
  noSkills: boolean;
  equalStats: boolean;
  /** thời gian trận (giây) cho chế độ có giới hạn thời gian */
  duration: number;
  matchTimer: NodeJS.Timeout | null;
  phase: 'lobby' | 'racing';
  finishCount: number;
  endTimer: NodeJS.Timeout | null;
  mode: GameMode;
  track: string;
  /** 'auto' hoặc id thời tiết do chủ phòng chọn */
  env: string;
  bomb: { holder: string; until: number; timer: NodeJS.Timeout | null; prev: string; prevAt: number; lastPass: number };
}

const BOMB_MIN_MS = 12_000;
const BOMB_MAX_MS = 18_000;
/** đếm ngược 3s + 2s chuẩn bị rồi mới giao bom */
const BOMB_FIRST_DELAY = 5_000;

const rooms = new Map<string, Room>();
const FX_KINDS = new Set(['spin', 'bubble', 'reverse', 'chicken', 'slow']);
const isNum = (v: unknown): v is number => typeof v === 'number' && isFinite(v) && Math.abs(v) < 10000;
const lastEmote = new Map<string, number>();
const lastShot = new Map<string, number>();
const WEAPON_IDS = new Set(['gun', 'grenade', 'laser', 'bomb', 'bazooka', 'axe']);
/** Gói trạng thái xe: mảng số hữu hạn, độ dài vừa phải (xem CarState trong protocol.ts) */
const MAX_STATE_LEN = 40;
const validState = (s: unknown): s is number[] =>
  Array.isArray(s) && s.length >= 14 && s.length <= MAX_STATE_LEN && s.every((v) => typeof v === 'number' && Number.isFinite(v));
let nextId = 1;

function newCode() {
  for (;;) {
    const c = String(1000 + Math.floor(Math.random() * 9000));
    if (!rooms.has(c)) return c;
  }
}

const cleanName = (n: unknown) =>
  (typeof n === 'string' ? n.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) : '') || 'Tay đua';
const cleanPassword = (p: unknown) => (typeof p === 'string' ? p.replace(/[\u0000-\u001f]/g, '').trim().slice(0, MAX_PASSWORD_LEN) : '');
const cleanRoomName = (n: unknown) => (typeof n === 'string' ? n.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20) : '');
const cleanChar = (c: unknown) => (typeof c === 'string' && /^[a-z]{1,12}$/.test(c) ? c : 'bear');

function sendTo(p: Player, m: ServerMsg) {
  // bot: gửi cho chủ phòng, kèm `to` để biết là gửi cho bot nào
  if (p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(p.bot ? { ...m, to: p.id } : m));
}

function broadcast(room: Room, m: ServerMsg, exceptId?: string) {
  const data = JSON.stringify(m);
  for (const p of room.players.values()) {
    if (!p.bot && p.id !== exceptId && p.ws.readyState === WebSocket.OPEN) p.ws.send(data);
  }
}

function lobbyInfo(room: Room): LobbyInfo {
  return {
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, char: p.char, racing: p.racing, ...(p.bot ? { bot: true, level: p.level } : {}) })),
    hostId: room.hostId,
    phase: room.phase,
    mode: room.mode,
    track: room.track,
    env: room.env,
    locked: !!room.password,
    duration: room.duration,
    name: room.name,
    max: room.max,
    noSkills: room.noSkills,
    equalStats: room.equalStats,
  };
}

const alivePlayers = (room: Room) => [...room.players.values()].filter((p) => p.racing && !p.out);

function clearBomb(room: Room) {
  if (room.bomb.timer) clearTimeout(room.bomb.timer);
  room.bomb.timer = null;
  room.bomb.holder = '';
}

function giveBomb(room: Room) {
  if (room.phase !== 'racing' || room.mode !== 'bomb') return;
  const alive = alivePlayers(room);
  if (alive.length <= 1) return checkArenaEnd(room);
  const holder = alive[Math.floor(Math.random() * alive.length)];
  const ms = BOMB_MIN_MS + Math.random() * (BOMB_MAX_MS - BOMB_MIN_MS);
  room.bomb.holder = holder.id;
  room.bomb.until = Date.now() + ms;
  room.bomb.prev = '';
  room.bomb.timer = setTimeout(() => explode(room), ms);
  broadcast(room, { t: 'bomb', holder: holder.id, ms: Math.round(ms) });
}

function explode(room: Room) {
  const p = room.players.get(room.bomb.holder);
  clearBomb(room);
  if (p && !p.out) {
    const place = alivePlayers(room).length;
    p.out = true;
    p.place = place;
    broadcast(room, { t: 'boom', id: p.id, place });
  }
  if (alivePlayers(room).length > 1) room.bomb.timer = setTimeout(() => giveBomb(room), 3000);
  else checkArenaEnd(room);
}

/** Đấu trường: còn <= 1 người thì kết thúc */
function checkArenaEnd(room: Room) {
  if (room.phase !== 'racing' || room.mode === 'race' || room.mode === 'battle') return;
  const alive = alivePlayers(room);
  if (alive.length > 1 || room.endTimer) return; // đã hẹn kết thúc rồi thì thôi
  for (const p of alive) p.place = 1;
  clearBomb(room);
  room.endTimer = setTimeout(() => endRace(room), 2000);
}

function startRace(room: Room) {
  room.phase = 'racing';
  room.finishCount = 0;
  const grid: [string, number][] = [];
  let slot = 0;
  for (const p of room.players.values()) {
    p.racing = true;
    p.finishTime = null;
    p.out = false;
    p.place = 0;
    p.kos = 0;
    p.deaths = 0;
    grid.push([p.id, slot++]);
  }
  clearBomb(room);
  if (room.matchTimer) clearTimeout(room.matchTimer);
  // hết giờ thì kết thúc trận (+4s đếm ngược trước khi chạy)
  room.matchTimer = isTimedMode(room.mode) ? setTimeout(() => timeUp(room), room.duration * 1000 + 4000) : null;
  // 'auto': mỗi trận một thời tiết ngẫu nhiên, gửi kết quả cho mọi người cùng thấy
  const env = ENV_IDS.includes(room.env) ? room.env : ENV_IDS[Math.floor(Math.random() * ENV_IDS.length)];
  broadcast(room, { t: 'countdown', grid, mode: room.mode, track: room.track, env });
  if (room.mode === 'bomb') room.bomb.timer = setTimeout(() => giveBomb(room), BOMB_FIRST_DELAY);
  broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
  console.log(`[${room.code}] bắt đầu đua với ${grid.length} người`);
}

/** Hết giờ: Chiến đấu xếp theo số lần hạ gục; Bom: ai còn sống đều thắng */
function timeUp(room: Room) {
  room.matchTimer = null;
  if (room.phase !== 'racing') return;
  if (room.mode === 'bomb') {
    for (const p of alivePlayers(room)) p.place = 1;
  }
  endRace(room);
}

function endRace(room: Room) {
  if (room.phase !== 'racing') return;
  if (room.endTimer) clearTimeout(room.endTimer);
  room.endTimer = null;
  if (room.matchTimer) clearTimeout(room.matchTimer);
  room.matchTimer = null;
  clearBomb(room);
  const racing = [...room.players.values()].filter((p) => p.racing);
  let results: RaceResult[];
  if (room.mode === 'race') {
    results = racing
      .map((p) => ({ id: p.id, name: p.name, char: p.char, time: p.finishTime, place: 0 }))
      .sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    results.forEach((r, i) => (r.place = i + 1));
  } else if (room.mode === 'battle') {
    // hạ gục nhiều nhất thắng, bằng nhau thì ít bị hạ hơn
    const sorted = [...racing].sort((a, b) => b.kos - a.kos || a.deaths - b.deaths);
    results = sorted.map((p, i) => ({ id: p.id, name: p.name, char: p.char, time: null, place: i + 1, kos: p.kos }));
  } else {
    results = racing
      .map((p) => ({ id: p.id, name: p.name, char: p.char, time: null, place: p.place || 1 }))
      .sort((a, b) => a.place - b.place);
  }
  for (const p of room.players.values()) p.racing = false;
  room.phase = 'lobby';
  broadcast(room, { t: 'results', results });
  broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
}

/** Kết thúc sớm khi mọi người đang đua đều đã về đích (hoặc đã rời phòng) */
function checkRaceEnd(room: Room) {
  if (room.phase !== 'racing') return;
  const racing = [...room.players.values()].filter((p) => p.racing);
  if (racing.every((p) => p.finishTime !== null)) {
    if (room.endTimer) clearTimeout(room.endTimer);
    room.endTimer = setTimeout(() => endRace(room), racing.length ? 2500 : 0);
  }
}

function leave(room: Room, me: Player) {
  room.players.delete(me.id);
  // chủ phòng rời → bot (do máy chủ phòng điều khiển) cũng biến mất
  if (room.hostId === me.id) {
    for (const p of [...room.players.values()]) {
      if (!p.bot) continue;
      room.players.delete(p.id);
      broadcast(room, { t: 'left', id: p.id });
    }
  }
  if (room.players.size === 0) {
    if (room.endTimer) clearTimeout(room.endTimer);
    if (room.matchTimer) clearTimeout(room.matchTimer);
    rooms.delete(room.code);
    console.log(`[${room.code}] đóng phòng`);
    return;
  }
  if (room.hostId === me.id) room.hostId = room.players.keys().next().value!;
  // chỉ còn bot thì đóng phòng (không ai điều khiển)
  if ([...room.players.values()].every((p) => p.bot)) {
    if (room.endTimer) clearTimeout(room.endTimer);
    if (room.matchTimer) clearTimeout(room.matchTimer);
    clearBomb(room);
    rooms.delete(room.code);
    return;
  }
  broadcast(room, { t: 'left', id: me.id });
  broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
  if (room.mode === 'race') checkRaceEnd(room);
  else if (room.phase === 'racing') {
    if (room.bomb.holder === me.id) {
      clearBomb(room);
      if (alivePlayers(room).length > 1) room.bomb.timer = setTimeout(() => giveBomb(room), 1500);
    }
    checkArenaEnd(room);
  }
}

// ------------------------------------------------------------------ WebSocket
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const alive = new WeakMap<WebSocket, boolean>();

wss.on('connection', (ws) => {
  alive.set(ws, true);
  ws.on('pong', () => alive.set(ws, true));
  let me: Player | null = null;
  let room: Room | null = null;
  let badPasswords = 0;

  ws.on('message', (raw) => {
    let m: ClientMsg;
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    // chủ phòng có thể gửi thay mặt bot của phòng (`as` = id bot)
    let actor = me;
    if (typeof m.as === 'string' && me && room && room.hostId === me.id) {
      const b = room.players.get(m.as);
      if (b?.bot) actor = b;
    }

    switch (m.t) {
      case 'ping':
        if (typeof m.c === 'number' && Number.isFinite(m.c) && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ t: 'pong', c: m.c } satisfies ServerMsg));
        }
        break;
      case 'create':
      case 'join': {
        if (room) return;
        let r: Room | undefined;
        if (m.t === 'create') {
          r = {
            code: newCode(), players: new Map(), hostId: '', password: cleanPassword(m.password),
            name: cleanRoomName(m.room) || `Phòng của ${cleanName(m.name)}`,
            max: Math.max(2, Math.min(MAX_PLAYERS, Math.floor(Number(m.max)) || MAX_PLAYERS)),
            noSkills: m.noSkills === true,
            equalStats: m.equalStats === true,
            duration: MATCH_DURATIONS.includes(Number(m.duration)) ? Number(m.duration) : DEFAULT_DURATION,
            matchTimer: null, phase: 'lobby', finishCount: 0, endTimer: null, mode: GAME_MODES.includes(m.mode as GameMode) ? (m.mode as GameMode) : 'race', track: TRACK_IDS[0], env: m.env === 'auto' || ENV_IDS.includes(m.env as string) ? (m.env as string) : 'auto',
            bomb: { holder: '', until: 0, timer: null, prev: '', prevAt: 0, lastPass: 0 },
          };
          rooms.set(r.code, r);
          console.log(`[${r.code}] tạo phòng`);
        } else {
          r = rooms.get(String(m.code).trim());
          if (!r) return ws.send(JSON.stringify({ t: 'error', msg: 'Không tìm thấy phòng này' } satisfies ServerMsg));
          if (r.password && cleanPassword(m.password) !== r.password) {
            // chặn dò mật khẩu: sai quá 5 lần thì ngắt kết nối
            if (++badPasswords >= 5) ws.close();
            return ws.send(JSON.stringify({ t: 'error', msg: cleanPassword(m.password) ? 'Sai mật khẩu phòng' : 'Phòng này có mật khẩu' } satisfies ServerMsg));
          }
          if (r.players.size >= r.max)
            return ws.send(JSON.stringify({ t: 'error', msg: `Phòng đã đủ ${r.max} người` } satisfies ServerMsg));
        }
        me = { id: String(nextId++), name: cleanName(m.name), char: cleanChar(m.char), ws, racing: false, finishTime: null, out: false, place: 0, kos: 0, deaths: 0 };
        r.players.set(me.id, me);
        if (!r.hostId) r.hostId = me.id;
        room = r;
        sendTo(me, { t: 'joined', you: me.id, code: r.code, ...lobbyInfo(r) });
        broadcast(r, { t: 'lobby', ...lobbyInfo(r) }, me.id);
        break;
      }
      case 'char':
        if (room && actor) {
          actor.char = cleanChar(m.char);
          broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
        }
        break;
      case 'options':
        if (room && actor && room.hostId === actor.id && room.phase === 'lobby') {
          if (typeof m.noSkills === 'boolean') room.noSkills = m.noSkills;
          if (typeof m.equalStats === 'boolean') room.equalStats = m.equalStats;
          if (MATCH_DURATIONS.includes(Number(m.duration))) room.duration = Number(m.duration);
          broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
        }
        break;
      case 'addbot':
        if (room && actor && room.hostId === actor.id && room.phase === 'lobby' && room.players.size < room.max) {
          const level = Math.max(0, Math.min(BOT_LEVELS.length - 1, Math.floor(Number(m.level)) || 0));
          const id = String(nextId++);
          room.players.set(id, { id, name: cleanName(m.name) || 'Bot', char: cleanChar(m.char), ws: actor.ws, bot: true, level, racing: false, finishTime: null, out: false, place: 0, kos: 0, deaths: 0 });
          broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
        }
        break;
      case 'rmbot':
        if (room && actor && room.hostId === actor.id && room.phase === 'lobby') {
          const bp = room.players.get(String(m.id));
          if (bp?.bot) {
            room.players.delete(bp.id);
            broadcast(room, { t: 'left', id: bp.id });
            broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
          }
        }
        break;
      case 'password':
        if (room && actor && room.hostId === actor.id) {
          room.password = cleanPassword(m.password);
          broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
        }
        break;
      case 'mode':
        if (room && actor && room.hostId === actor.id && room.phase === 'lobby' && GAME_MODES.includes(m.mode)) {
          room.mode = m.mode;
          broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
        }
        break;
      case 'track':
        if (room && actor && room.hostId === actor.id && room.phase === 'lobby' && TRACK_IDS.includes(m.track)) {
          room.track = m.track;
          broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
        }
        break;
      case 'out':
        if (room && actor?.racing && !actor.out && room.phase === 'racing' && room.mode === 'sumo') {
          const place = alivePlayers(room).length;
          actor.out = true;
          actor.place = place;
          broadcast(room, { t: 'out', id: actor.id, place });
          checkArenaEnd(room);
        }
        break;
      case 'ko': {
        if (!room || !actor?.racing || room.phase !== 'racing') break;
        if (room.mode === 'sumo') {
          if (actor.out) break;
          const by = room.players.get(String(m.by));
          if (by && by !== actor && by.racing) broadcast(room, { t: 'ko', id: actor.id, by: by.id });
        } else if (room.mode === 'battle') {
          // chiến đấu: bị hạ (có thể tự hạ mình, không ai được điểm)
          actor.deaths++;
          const by = room.players.get(String(m.by));
          if (by && by !== actor && by.racing) {
            by.kos++;
            broadcast(room, { t: 'ko', id: actor.id, by: by.id });
          }
        }
        break;
      }
      case 'pass': {
        const b = room?.bomb;
        if (!room || !b || !actor || room.mode !== 'bomb' || room.phase !== 'racing' || b.holder !== actor.id) break;
        const to = room.players.get(String(m.to));
        const now = Date.now();
        if (!to || to === actor || !to.racing || to.out || now - b.lastPass < 500) break;
        if (to.id === b.prev && now - b.prevAt < 1500) break; // không chuyền ngược lại ngay
        b.prev = actor.id;
        b.prevAt = now;
        b.lastPass = now;
        b.holder = to.id;
        broadcast(room, { t: 'bomb', holder: to.id, ms: Math.max(0, b.until - now) });
        break;
      }
      case 'env':
        if (room && actor && room.hostId === actor.id && room.phase === 'lobby' && (m.env === 'auto' || ENV_IDS.includes(m.env))) {
          room.env = m.env;
          broadcast(room, { t: 'lobby', ...lobbyInfo(room) });
        }
        break;
      case 'start':
        if (room && actor && room.hostId === actor.id && room.phase === 'lobby') startRace(room);
        break;
      case 'state':
        if (room && actor?.racing && room.phase === 'racing' && validState(m.s)) {
          broadcast(room, { t: 'state', id: actor.id, s: m.s }, me!.id);
        }
        break;
      case 'finish':
        if (room && actor?.racing && room.phase === 'racing' && actor.finishTime === null) {
          const time = Number(m.time);
          actor.finishTime = isFinite(time) && time > 0 ? time : 9999;
          room.finishCount++;
          broadcast(room, { t: 'finish', id: actor.id, time: actor.finishTime, place: room.finishCount });
          if (room.finishCount === 1 && room.mode === 'race') {
            const r = room;
            r.endTimer = setTimeout(() => endRace(r), FINISH_TIMEOUT_MS);
          }
          checkRaceEnd(room);
        }
        break;
      case 'leave':
        ws.close();
        break;

      // ---- vật phẩm & tương tác: chỉ chuyển tiếp, có kiểm tra dữ liệu cơ bản
      case 'fx': {
        if (!room || !actor?.racing || room.phase !== 'racing') break;
        const target = room.players.get(String(m.to));
        const kind = String(m.kind);
        if (target && target !== actor && FX_KINDS.has(kind)) sendTo(target, { t: 'fx', from: actor.id, kind });
        break;
      }
      case 'drop':
        if (room && actor?.racing && room.phase === 'racing' && isNum(m.x) && isNum(m.z) && typeof m.id === 'string' && m.id.length < 40) {
          broadcast(room, { t: 'drop', from: actor.id, id: m.id, x: m.x, z: m.z }, me!.id);
        }
        break;
      case 'clear':
        if (room && room.phase === 'racing' && typeof m.id === 'string' && m.id.length < 40) {
          broadcast(room, { t: 'clear', id: m.id }, me?.id);
        }
        break;
      case 'box':
        if (room && actor?.racing && room.phase === 'racing' && Number.isInteger(m.i) && m.i >= 0 && m.i < 256) {
          broadcast(room, { t: 'box', i: m.i }, me!.id);
        }
        break;
      case 'shot': {
        if (!room || !actor?.racing || room.phase !== 'racing' || room.mode !== 'battle') break;
        const now = Date.now();
        if (now - (lastShot.get(actor.id) ?? 0) < 120) break; // chống spam
        lastShot.set(actor.id, now);
        if (typeof m.w === 'string' && WEAPON_IDS.has(m.w) && isNum(m.x) && isNum(m.y) && isNum(m.z) && isNum(m.h)) {
          broadcast(room, { t: 'shot', from: actor.id, w: m.w, x: m.x, y: m.y, z: m.z, h: m.h }, me!.id);
        }
        break;
      }
      case 'bump': {
        if (!room || !actor?.racing || room.phase !== 'racing') break;
        const target = room.players.get(String(m.to));
        const ok = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 120;
        if (target && target !== actor && ok(m.ix) && ok(m.iz)) sendTo(target, { t: 'bump', from: actor.id, ix: m.ix, iz: m.iz });
        break;
      }
      case 'emote':
        if (room && actor && Number.isInteger(m.e) && m.e >= -1 && m.e < 16) {
          const now = Date.now();
          if (now - (lastEmote.get(actor.id) ?? 0) < 400) break; // chống spam
          lastEmote.set(actor.id, now);
          broadcast(room, { t: 'emote', from: actor.id, e: m.e }, me!.id);
        }
        break;
    }
  });

  ws.on('close', () => {
    if (room && me) leave(room, me);
    if (me) lastEmote.delete(me.id);
    room = null;
    me = null;
  });
});

// Ngắt kết nối "chết" (điện thoại tắt màn hình, mất mạng...)
setInterval(() => {
  for (const ws of wss.clients) {
    if (alive.get(ws) === false) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    ws.ping();
  }
}, 10_000);

server.listen(PORT, () => {
  console.log(`🏎️  Server đua xe chạy ở cổng ${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`   mạng LAN: http://${a.address}:${PORT}`);
    }
  }
});
