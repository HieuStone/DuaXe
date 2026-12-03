import * as THREE from 'three';
import './style.css';
import { TRACKS, Track } from './track';
import { Car, DRIFT_COLORS, SHIELD_TIME, collideCars, type BumpImpulse, type EffectKind } from './car';
import { ALL_ITEMS, Bananas, GATE_LANES, ITEM_INFO, ItemBoxes, ItemGates, gateOffers, rollArenaItem, rollItem, type ItemKind } from './items';
import { ARENA_CENTER, Arena, SUMO_RADIUS } from './arena';
import type { World } from './car';
import { Input, isTyping, type Controls } from './input';
import { Particles, Snowfall } from './effects';
import { BotDriver } from './ai';
import { CHARACTERS, getCharacter } from './characters';
import { SHOCK_RADIUS, SKILLS, STAT_LABELS } from './skills';
import { ENVS, ENV_LIST, Weather, isEnvId, type EnvId } from './weather';
import { GameAudio, EngineVoice } from './audio';
import { NetClient } from './net/client';
import {
  EMOTES,
  GAME_MODES,
  MAX_PLAYERS,
  SUMO_LIVES,
  TOTAL_LAPS,
  type GameMode,
  type LobbyInfo,
  type LobbyPlayer,
  type ServerMsg,
} from './net/protocol';

const STEP = 1 / 120; // bước vật lý cố định
const SEND_INTERVAL = 0.05; // gửi vị trí 20 lần/giây
const INTERP_DELAY = 150; // ms — chỉ dùng cho xe người chơi bản cũ (không gửi giờ gửi): vẽ trễ để nội suy
/** đoán trước vị trí xe người khác tối đa bao xa (giây) so với gói mới nhất — ping cao hơn thì xe hiện hơi trễ */
const PREDICT_MAX = 0.3;
/** lệch vị trí lớn hơn mức này (m) thì dịch thẳng tới (hồi sinh, dịch chuyển), không làm mượt */
const SNAP_DIST = 6;
const PING_INTERVAL = 2; // giây

/** Đồng bộ đồng hồ + làm mượt cho một xe người khác */
interface RemoteSync {
  /** giờ máy mình - giờ máy họ (ms), lấy theo gói đến nhanh nhất */
  offset: number;
  /** vị trí / thời điểm vẽ ở khung trước */
  px: number;
  pz: number;
  pt: number;
}
const newSync = (): RemoteSync => ({ offset: NaN, px: NaN, pz: 0, pt: 0 });
/** ping của mình tới server (ms) */
let myRtt = 100;
let rttMeasured = false;
/** lúc mình tự áp cú húc của xe người khác trên máy mình (id → performance.now) — để không nhận trùng tin 'bump' của họ */
const localHitAt = new Map<string, number>();
const RECORD_KEY = 'duaxe.record';
const CHAR_KEY = 'duaxe.character';
const NAME_KEY = 'duaxe.name';
const ENV_KEY = 'duaxe.env';
const MODE_KEY = 'duaxe.mode';
const TRACK_KEY = 'duaxe.track';
const ARENA_SKY = '#9ad8ff';
/** Chơi đơn: 7 bot + bạn = 8 xe. Bớt phần tử để giảm số bot (máy yếu). */
const BOT_SKILLS = [0.98, 0.96, 0.94, 0.92, 0.9, 0.88, 0.86];

/** Đoán thiết bị cảm ứng lúc tải trang (sau đó còn tự chuyển theo thao tác thật — xem setTouchMode) */
const UA = navigator.userAgent;
let isTouch =
  matchMedia('(pointer: coarse)').matches ||
  /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i.test(UA) ||
  (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1); // iPad bật "trang cho máy tính"
document.body.classList.toggle('touch', isTouch);
const params = new URLSearchParams(location.search);
const autoPilot = params.has('bot');

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* chế độ ẩn danh: bỏ qua */
    }
  },
};

// ------------------------------------------------------------------ renderer & scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('app')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#9ad8ff');
scene.fog = new THREE.Fog('#9ad8ff', 130, 330);

const hemi = new THREE.HemisphereLight('#ffffff', '#6fbf5a', 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff4dd', 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
const sc = sun.shadow.camera;
sc.left = sc.bottom = -40;
sc.right = sc.top = 40;
sc.near = 1;
sc.far = 120;
scene.add(sun, sun.target);

const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 700);
const weather = new Weather(scene, hemi, sun);
scene.add(weather.group);

// Mọi map được dựng sẵn, đặt xa nhau; chọn map = đổi biến `track`
const maps = TRACKS.map((def) => {
  const t = new Track(def);
  scene.add(t.group);
  return t;
});
let track = maps[0];

const particles = new Particles();
scene.add(particles.points);

const mapBoxes = maps.map((t) => {
  const b = new ItemBoxes(ItemBoxes.trackPositions(t));
  scene.add(b.group);
  return b;
});
let boxes = mapBoxes[0];
const bananas = new Bananas();
scene.add(bananas.group);
const mapGates = maps.map((t) => {
  const g = new ItemGates(t);
  scene.add(g.group);
  return g;
});
let gates = mapGates[0];
const snow = new Snowfall();
scene.add(snow.points);
const arena = new Arena();
scene.add(arena.group);
const arenaBoxes = new ItemBoxes(arena.boxPositions());
scene.add(arenaBoxes.group);

const MODE_INFO: Record<GameMode, { emoji: string; name: string; desc: string }> = {
  race: { emoji: '🏁', name: 'Đua xe', desc: '3 vòng đua, ai về đích trước thắng' },
  sumo: { emoji: '🤼', name: 'Húc nhau', desc: 'Húc đối thủ rơi khỏi sàn. Mỗi người 3 mạng, sàn thu nhỏ dần!' },
  bomb: { emoji: '💣', name: 'Bom chuyền tay', desc: 'Đâm vào người khác để chuyền bom. Bom nổ trong tay ai, người đó bị loại!' },
};
const isMode = (m: unknown): m is GameMode => GAME_MODES.includes(m as GameMode);
let gameMode: GameMode = isMode(params.get('mode')) ? (params.get('mode') as GameMode) : isMode(store.get(MODE_KEY)) ? (store.get(MODE_KEY) as GameMode) : 'race';
const isArena = () => gameMode !== 'race';
const world = (): World => (isArena() ? arena : track);
/** Húc nhau không có hộp quà */
const activeBoxes = () => (isArena() ? arenaBoxes : boxes);
const BANANA_SLIDE_TIME = 3.2;
/** Húc nhau: hộp quà thỉnh thoảng mới hiện, ngẫu nhiên theo từng đợt 7 giây — cùng giờ trận thì mọi máy thấy như nhau */
const sumoBoxActive = (i: number) => {
  if (raceTime < 6) return false;
  const slot = Math.floor(raceTime / 7);
  const h = Math.sin((i + 1) * 127.1 + slot * 311.7) * 43758.5453;
  return h - Math.floor(h) < 0.14;
};
let bananaSeq = 0;

const input = new Input(isTouch);
input.onGasLock = (locked) => showMessage(locked ? '🔒 GIỮ GA' : '🔓 NHẢ GA', 800);

/**
 * Chuyển giao diện điều khiển theo thao tác thật của người chơi:
 * chạm màn hình → nút cảm ứng + tự chạy ga; bấm phím lái → giao diện bàn phím.
 */
function setTouchMode(on: boolean) {
  if (isTouch === on) return;
  isTouch = on;
  input.touchMode = on;
  document.body.classList.toggle('touch', on);
}
addEventListener('touchstart', () => setTouchMode(true), { passive: true, capture: true });
addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') setTouchMode(true);
}, { capture: true });
const DRIVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space']);
addEventListener('keydown', (e) => {
  if (DRIVE_KEYS.has(e.code) && !(e.target instanceof HTMLInputElement)) setTouchMode(false);
}, { capture: true });
const audio = new GameAudio(isTouch);
const net = new NetClient();

// ------------------------------------------------------------------ racers
type Kind = 'player' | 'bot' | 'remote';

interface Racer {
  kind: Kind;
  id: string;
  name: string;
  car: Car;
  bot: BotDriver | null;
  ctl: Controls;
  voice: EngineVoice;
  label: HTMLDivElement | null;
  /** ảnh chụp trạng thái nhận từ mạng (chỉ xe remote) */
  snaps: { t: number; s: number[] }[];
  sync: RemoteSync;
  lapsDone: number;
  passedHalf: boolean;
  prevIndex: number;
  lapStart: number;
  bestLap: number;
  finishTime: number;
  wrongWayTime: number;
  item: ItemKind | null;
  /** đang quay xổ số vật phẩm (giây còn lại) */
  rollTime: number;
  pendingItem: ItemKind | null;
  /** bot: chờ bao lâu nữa thì dùng vật phẩm */
  botItemTimer: number;
  /** bot: chờ bao lâu nữa thì cân nhắc dùng kỹ năng */
  botSkillTimer: number;
  emote: string;
  emoteUntil: number;
  /** "trạm:vòng" đã lấy đồ — mỗi vòng chỉ lấy 1 lần ở mỗi trạm */
  gatePicked: string;
  /** đấu trường */
  lives: number;
  out: boolean;
  /** đang rơi khỏi sàn (giây), -1 = không rơi */
  fallTime: number;
  /** thứ hạng cuối cùng (0 = chưa xác định) */
  place: number;
  /** húc nhau: số lần húc đối thủ rơi khỏi sàn */
  kos: number;
  /** húc nhau: người chạm vào mình gần nhất và lúc nào (giờ trận) */
  lastHitBy: string;
  lastHitAt: number;
}

const elLabels = document.getElementById('labels')!;

function makeRacer(kind: Kind, charId: string | null, opts: { skill?: number; id?: string; name?: string } = {}): Racer {
  const car = new Car(getCharacter(charId));
  car.noCut = kind === 'bot' || (kind === 'player' && autoPilot);
  scene.add(car.mesh);
  const bot = kind === 'bot' || (kind === 'player' && autoPilot) ? new BotDriver(opts.skill ?? 1) : null;
  const label = document.createElement('div');
  label.className = 'name-tag';
  label.innerHTML = '<span class="emo"></span><span class="nm"></span>';
  elLabels.appendChild(label);
  const r: Racer = {
    kind,
    id: opts.id ?? '',
    name: opts.name ?? '',
    car,
    bot,
    ctl: bot ?? (kind === 'player' ? input : { steer: 0, throttle: 0, drift: false }),
    voice: new EngineVoice(audio, kind !== 'player'),
    label,
    snaps: [],
    sync: newSync(),
    lapsDone: -1,
    passedHalf: true,
    prevIndex: 0,
    lapStart: 0,
    bestLap: Infinity,
    finishTime: Infinity,
    wrongWayTime: 0,
    item: null,
    rollTime: 0,
    pendingItem: null,
    botItemTimer: 0,
    botSkillTimer: 3 + Math.random() * 4,
    emote: '',
    emoteUntil: 0,
    gatePicked: '',
    lives: SUMO_LIVES,
    out: false,
    fallTime: -1,
    place: 0,
    kos: 0,
    lastHitBy: '',
    lastHitAt: -Infinity,
  };
  return r;
}

function disposeRacer(r: Racer) {
  scene.remove(r.car.mesh);
  r.voice.dispose();
  r.label?.remove();
}

const player = makeRacer('player', store.get(CHAR_KEY));
const car = player.car;
// Bóng ma: xe mờ chạy lại đường đua kỷ lục của chính bạn trên map này (chỉ chơi đơn)
const ghostCar = new Car(getCharacter(null));
ghostCar.ghostTime = 1e9; // luôn ở dạng trong suốt
ghostCar.mesh.visible = false;
scene.add(ghostCar.mesh);
const bots = BOT_SKILLS.map((s, i) => makeRacer('bot', null, { skill: s, id: `bot${i}` }));
const remotes = new Map<string, Racer>();
let racers: Racer[] = [player, ...bots];

const displayName = (r: Racer) => (r.kind === 'player' ? myName() : r.kind === 'bot' ? r.car.character.name : r.name);

/** Đối thủ bot dùng các nhân vật khác với người chơi */
function assignBotCharacters() {
  const others = CHARACTERS.filter((c) => c.id !== car.character.id);
  bots.forEach((r, i) => r.car.setCharacter(others[i % others.length]));
}

// ------------------------------------------------------------------ DOM
const $ = (id: string) => document.getElementById(id)!;
const elLap = $('lap');
const elPos = $('pos');
const elTime = $('time');
const elPing = $('ping');
const elSpeed = $('speedVal');
const elDriftMeter = $('driftMeter');
const elDriftFill = $('driftFill');
const elMsg = $('centerMsg');
const elWrong = $('wrongWay');
const elHelp = $('help');
const elFinish = $('finish');
const elMute = $('btnMute');
const elToast = $('toast');
const elSelect = $('select');
const elCharList = $('charList');
const elCharName = $('charName');
const elName = $('nameInput') as HTMLInputElement;
const elCode = $('codeInput') as HTMLInputElement;
const elLobbyPanel = $('lobbyPanel');
const elMenuActions = $('menuActions');
const elLobbyActions = $('lobbyActions');
const elPlayerList = $('playerList');
const elLobbyStatus = $('lobbyStatus');
const elLobbyStart = $('btnLobbyStart') as HTMLButtonElement;
const elRestart = $('btnRestart');
const elChange = $('btnChange');
const elFinResults = $('finResults');
const elItemSlot = $('itemSlot');
const elGateHint = $('gateHint');
const elItemIcon = $('itemIcon');
const elBombWarn = $('bombWarn');
const elSkillSlot = $('skillSlot');
const elSkillIcon = $('skillIcon');
const elSkillCd = $('skillCd');
const elCharSkill = $('charSkill');
const elCharStats = $('charStats');

function showMessage(text: string, duration = 1000) {
  elMsg.textContent = text;
  elMsg.classList.remove('pop');
  void elMsg.offsetWidth; // restart animation
  elMsg.classList.add('pop');
  clearTimeout((showMessage as any).t);
  (showMessage as any).t = setTimeout(() => (elMsg.textContent = ''), duration);
}

function toast(text: string, duration = 2500) {
  elToast.textContent = text;
  elToast.classList.remove('hidden');
  clearTimeout((toast as any).t);
  (toast as any).t = setTimeout(() => elToast.classList.add('hidden'), duration);
}

function fmt(t: number | null) {
  if (t === null || !isFinite(t)) return '-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

const recordKey = () => `${RECORD_KEY}.${track.def.id}`;
function loadRecord(): number {
  const v = parseFloat(store.get(recordKey()) ?? '');
  return isFinite(v) ? v : Infinity;
}

elName.value = store.get(NAME_KEY) ?? `Tay đua ${Math.floor(100 + Math.random() * 900)}`;
elName.addEventListener('change', () => store.set(NAME_KEY, myName()));
function myName() {
  return elName.value.trim().slice(0, 16) || 'Tay đua';
}
if (params.get('room')) elCode.value = params.get('room')!.slice(0, 4);

// Âm thanh chỉ được bật sau thao tác đầu tiên của người dùng
addEventListener('pointerdown', () => audio.unlock());
addEventListener('keydown', (e) => {
  audio.unlock();
  if (isTyping(e)) {
    if (e.key === 'Enter' && e.target === elCode) joinRoom();
    return;
  }
  if (e.code === 'KeyM') toggleMute();
});
function toggleMute() {
  audio.unlock();
  audio.setMuted(!audio.muted);
  elMute.textContent = audio.muted ? '🔇' : '🔊';
}
elMute.textContent = audio.muted ? '🔇' : '🔊';
elMute.addEventListener('click', toggleMute);

$('btnFullscreen').addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      await (screen.orientation as any)?.lock?.('landscape');
    } else {
      await document.exitFullscreen();
    }
  } catch {
    /* trình duyệt không hỗ trợ (iOS Safari) */
  }
});
$('btnStart').addEventListener('click', () => startSolo());
$('btnCreate').addEventListener('click', () => connectAnd({ t: 'create' }));
$('btnJoin').addEventListener('click', () => joinRoom());
$('btnLeave').addEventListener('click', () => leaveOnline());
elLobbyStart.addEventListener('click', () => net.send({ t: 'start' }));
$('btnCopy').addEventListener('click', async () => {
  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  try {
    if (navigator.share && isTouch) await navigator.share({ title: 'Đua xe cùng mình!', url: link });
    else {
      await navigator.clipboard.writeText(link);
      toast('Đã chép link mời!', 1500);
    }
  } catch {
    toast(`Mã phòng: ${roomCode}`, 3000);
  }
});
elRestart.addEventListener('click', () => (mode === 'online' ? enterLobby() : startSolo()));
elChange.addEventListener('click', () => (mode === 'online' ? leaveOnline() : openMenu()));

// ------------------------------------------------------------------ chọn tay đua
const charButtons = CHARACTERS.map((ch) => {
  const b = document.createElement('button');
  b.className = 'char-btn';
  b.textContent = ch.emoji;
  b.title = ch.name;
  b.addEventListener('click', () => chooseCharacter(ch.id));
  elCharList.appendChild(b);
  return b;
});

function chooseCharacter(id: string) {
  const ch = getCharacter(id);
  if (ch.id !== car.character.id) car.setCharacter(ch);
  store.set(CHAR_KEY, ch.id);
  elCharName.textContent = `${ch.emoji} ${ch.name}`;
  const sk = SKILLS[ch.skill];
  elCharSkill.innerHTML = `<b>${sk.emoji} Kỹ năng (Q): ${sk.name}</b> <small>· hồi ${sk.cooldown}s</small><br>${sk.desc}`;
  elCharStats.innerHTML = STAT_LABELS.map(
    ([key, label]) =>
      `<div class="stat-row"><span>${label}</span><div class="stat-bar"><i style="width:${ch.rating[key] * 20}%"></i></div></div>`,
  ).join('');
  CHARACTERS.forEach((c, i) => charButtons[i].classList.toggle('active', c.id === ch.id));
  if (state === 'lobby') net.send({ t: 'char', char: ch.id });
}

let selectAngle = 0;

/** Màn hình chờ (menu hoặc phòng chờ): chỉ hiện xe của mình, camera xoay quanh */
function showGarage() {
  input.unlockGas();
  placeRacer(player, startIndex(), 0);
  player.car.speedScale = 1;
  player.out = false;
  player.fallTime = -1;
  player.car.mesh.visible = true;
  bombMesh.visible = false;
  elBombWarn.classList.add('hidden');
  applyEnv(isEnvId(currentEnvChoice()) ? (currentEnvChoice() as EnvId) : 'day');
  renderModes();
  renderEnvs();
  for (const r of [...bots, ...remotes.values()]) {
    r.car.mesh.visible = false;
    r.voice.enabled = false;
  }
  selectAngle = 0;
  chooseCharacter(car.character.id);
  elFinish.classList.add('hidden');
  elSelect.classList.remove('hidden');
  document.body.classList.add('selecting');
}

function openMenu() {
  state = 'menu';
  mode = 'solo';
  showGarage();
  document.body.classList.remove('in-lobby');
  elLobbyPanel.classList.add('hidden');
  elLobbyActions.classList.add('hidden');
  elMenuActions.classList.remove('hidden');
  void checkServer();
}

/** Hiện trạng thái server game trên menu, để biết vì sao không tạo được phòng */
const elServerStatus = $('serverStatus');
const SERVER_HELP = 'Chưa có server game. Chạy lệnh "npm run dev" trong thư mục dự án rồi mở đúng địa chỉ Vite in ra.';
async function checkServer() {
  elServerStatus.className = 'checking';
  elServerStatus.textContent = '⏳ Đang kiểm tra server...';
  const ok = await net.probe();
  if (state !== 'menu') return;
  elServerStatus.className = ok ? 'ok' : 'bad';
  elServerStatus.textContent = ok ? '🟢 Server online: có thể tạo phòng' : '🔴 ' + SERVER_HELP;
}

function updateSelectCamera(dt: number) {
  selectAngle += dt * 0.5;
  // Xoay qua lại phía trước xe để thấy rõ mặt tay đua
  const a = car.heading + Math.sin(selectAngle) * 1.1;
  const portrait = innerHeight > innerWidth;
  const d = portrait ? 9 : 6.5;
  camera.position.set(car.pos.x + Math.sin(a) * d, portrait ? 3.6 : 2.6, car.pos.z + Math.cos(a) * d);
  camera.lookAt(car.pos.x, portrait ? -0.6 : -0.2, car.pos.z);
  camera.fov = 50;
  camera.updateProjectionMatrix();
  sun.position.set(car.pos.x + weather.sunOffset.x, weather.sunOffset.y, car.pos.z + weather.sunOffset.z);
  sun.target.position.copy(car.pos);
  audio.setListener(car, Math.sin(car.heading), Math.cos(car.heading));
}

// ------------------------------------------------------------------ online
type Mode = 'solo' | 'online';
let mode: Mode = 'solo';
let myId = '';
let roomCode = '';
let lobby: LobbyInfo = { players: [], hostId: '', phase: 'lobby', mode: 'race', track: 'meadow', env: 'auto' };
let connecting = false;

function joinRoom() {
  const code = elCode.value.trim();
  if (!/^\d{4}$/.test(code)) {
    toast('Nhập mã phòng gồm 4 chữ số');
    elCode.focus();
    return;
  }
  connectAnd({ t: 'join', code });
}

async function connectAnd(msg: { t: 'create' } | { t: 'join'; code: string }) {
  if (connecting) return;
  connecting = true;
  store.set(NAME_KEY, myName());
  try {
    await net.connect();
    net.send({ ...msg, name: myName(), char: car.character.id });
  } catch {
    toast(SERVER_HELP, 6000);
    elServerStatus.className = 'bad';
    elServerStatus.textContent = '🔴 ' + SERVER_HELP;
  } finally {
    connecting = false;
  }
}

function leaveOnline() {
  net.send({ t: 'leave' });
  net.close();
  clearRemotes();
  history.replaceState(null, '', location.pathname);
  openMenu();
}

function clearRemotes() {
  for (const r of remotes.values()) disposeRacer(r);
  remotes.clear();
  racers = [player, ...bots];
}

function enterLobby() {
  state = 'lobby';
  mode = 'online';
  for (const r of remotes.values()) disposeRacer(r);
  remotes.clear();
  racers = [player];
  showGarage();
  document.body.classList.add('in-lobby');
  elLobbyPanel.classList.remove('hidden');
  elLobbyActions.classList.remove('hidden');
  elMenuActions.classList.add('hidden');
  renderLobby();
}

const emojiOf = (charId: string) => getCharacter(charId).emoji;

function renderLobby() {
  $('roomCode').textContent = roomCode;
  elPlayerList.innerHTML = '';
  for (const p of lobby.players) {
    const li = document.createElement('li');
    li.textContent = `${emojiOf(p.char)} ${p.name}${p.id === lobby.hostId ? ' 👑' : ''}${p.id === myId ? ' (bạn)' : ''}`;
    if (p.id === myId) li.className = 'me';
    elPlayerList.appendChild(li);
  }
  const isHost = myId === lobby.hostId;
  const racing = lobby.phase === 'racing';
  elLobbyStart.classList.toggle('hidden', !isHost);
  elLobbyStart.disabled = racing;
  elLobbyStatus.textContent = racing
    ? '🏁 Đang có cuộc đua — chờ lượt sau nhé...'
    : `${lobby.players.length}/${MAX_PLAYERS} người · ` +
      (isHost ? 'Bấm BẮT ĐẦU ĐUA khi đủ người' : 'Chờ chủ phòng bắt đầu...');
}

function startOnlineRace(grid: [string, number][]) {
  const slots = new Map<Racer, number>();
  const inGrid = new Set(grid.map(([id]) => id));
  for (const [id, r] of remotes) {
    if (!inGrid.has(id)) {
      disposeRacer(r);
      remotes.delete(id);
    }
  }
  for (const [id, slot] of grid) {
    if (id === myId) {
      slots.set(player, slot);
      continue;
    }
    const info: LobbyPlayer | undefined = lobby.players.find((p) => p.id === id);
    let r = remotes.get(id);
    if (!r) {
      r = makeRacer('remote', info?.char ?? null, { id, name: info?.name ?? '?' });
      remotes.set(id, r);
    } else if (info) {
      r.name = info.name;
      if (r.car.character.id !== info.char) r.car.setCharacter(getCharacter(info.char));
    }
    slots.set(r, slot);
  }
  if (!slots.has(player)) return; // mình vào phòng muộn → không tham gia lượt này
  racers = [player, ...remotes.values()];
  startRace(slots);
}

net.onMessage = (m: ServerMsg) => {
  switch (m.t) {
    case 'joined':
      myId = m.you;
      roomCode = m.code;
      lobby = m;
      gameMode = m.mode;
      selectTrack(m.track);
      history.replaceState(null, '', `${location.pathname}?room=${m.code}`);
      enterLobby();
      break;
    case 'lobby':
      lobby = m;
      if (state === 'lobby' || state === 'menu') {
        gameMode = m.mode;
        if (m.track !== track.def.id) {
          selectTrack(m.track);
          if (state === 'lobby') showGarage();
        }
      }
      renderModes();
      if (state === 'lobby' || state === 'menu') {
        const e = isEnvId(m.env) ? m.env : 'day';
        if (weather.env !== e) applyEnv(e);
      }
      renderEnvs();
      for (const p of m.players) {
        const r = remotes.get(p.id);
        if (r) r.name = p.name;
      }
      if (state === 'lobby') renderLobby();
      break;
    case 'error':
      toast(m.msg);
      net.close();
      break;
    case 'countdown':
      gameMode = m.mode;
      selectTrack(m.track);
      applyEnv(isEnvId(m.env) ? m.env : 'day');
      startOnlineRace(m.grid);
      break;
    case 'out':
      applyOut(m.id, m.place);
      break;
    case 'bomb':
      setBomb(m.holder, m.ms);
      break;
    case 'boom':
      boomAt(m.id, m.place);
      break;
    case 'state': {
      const r = remotes.get(m.id);
      if (!r) break;
      const arrival = performance.now();
      const sent = m.s[26];
      let t = arrival;
      if (typeof sent === 'number') {
        // Đặt gói lên dòng thời gian theo giờ GỬI của họ (không theo lúc đến) → mạng chập chờn không làm xe giật
        const sy = r.sync;
        const off = arrival - sent;
        if (isNaN(sy.offset) || off < sy.offset) sy.offset = off;
        else sy.offset += (off - sy.offset) * 0.002; // trôi lên rất chậm nếu đường truyền chậm đi hẳn
        t = sent + sy.offset;
      }
      const last = r.snaps[r.snaps.length - 1];
      if (last && t <= last.t) break; // gói đến sai thứ tự / trùng
      r.snaps.push({ t, s: m.s });
      if (r.snaps.length > 40) r.snaps.shift();
      break;
    }
    case 'finish': {
      const r = m.id === myId ? player : remotes.get(m.id);
      if (r && r !== player) r.finishTime = m.time;
      if (r && r !== player && state === 'racing') toast(`${emojiOf(r.car.character.id)} ${r.name} về đích hạng ${m.place}!`, 2000);
      break;
    }
    case 'results':
      if (isArena()) {
        for (const res of m.results) {
          const r = racerById(res.id);
          if (r) r.place = res.place;
        }
        endArena();
        break;
      }
      raceOver = true;
      for (const res of m.results) {
        const r = res.id === myId ? player : remotes.get(res.id);
        if (r && r !== player && res.time !== null) r.finishTime = res.time;
      }
      if (state === 'finished') renderResults();
      break;
    case 'fx': {
      const from = remotes.get(m.from) ?? null;
      if (state === 'racing') hitRacer(player, m.kind as EffectKind, from);
      break;
    }
    case 'pong': {
      const rtt = performance.now() - m.c;
      if (rtt >= 0 && rtt < 5000) {
        myRtt = rttMeasured ? myRtt + (rtt - myRtt) * 0.25 : rtt;
        rttMeasured = true;
      }
      break;
    }
    case 'bump':
      // bị người khác đâm (máy họ tính lực, máy mình áp lên xe mình).
      // Nếu máy mình vừa tự thấy cú va chạm đó và đã áp lực rồi thì bỏ qua để không bị đẩy 2 lần.
      if (state === 'racing' && !player.out && player.fallTime < 0) {
        if (performance.now() - (localHitAt.get(m.from) ?? -Infinity) > 600) car.receiveBump(m.ix, m.iz);
        if (racerById(m.from)) {
          player.lastHitBy = m.from;
          player.lastHitAt = raceTime;
        }
      }
      break;
    case 'ko':
      creditKo(m.by, m.id);
      break;
    case 'drop':
      bananas.add(m.id, m.from, m.x, m.z);
      break;
    case 'clear':
      bananas.remove(m.id);
      break;
    case 'box':
      activeBoxes().hide(m.i);
      break;
    case 'emote': {
      const r = remotes.get(m.from);
      if (!r) break;
      if (m.e === -1) audio.horn(r.car.character.horn, r.voice.loudnessFor(r.car));
      else if (EMOTES[m.e]) setEmote(r, EMOTES[m.e]);
      break;
    }
    case 'left': {
      const r = remotes.get(m.id);
      if (r) {
        if (state === 'racing' || state === 'countdown') toast(`${r.name} đã rời phòng`, 2000);
        disposeRacer(r);
        remotes.delete(m.id);
        racers = racers.filter((x) => x !== r);
      }
      break;
    }
  }
};

net.onClose = () => {
  if (mode !== 'online') return;
  toast('Mất kết nối với máy chủ', 3000);
  clearRemotes();
  openMenu();
};

/**
 * Đặt xe người khác lên màn hình.
 * - Người chơi bản mới (gửi kèm giờ gửi + ping): ĐOÁN vị trí HIỆN TẠI của họ từ gói mới nhất (đi tiếp theo vận tốc
 *   và độ cong đang cua) → thấy họ đúng chỗ họ đang ở, húc nhau đúng lúc. Gói mới tới thì phần lệch được làm mượt.
 * - Bản cũ: nội suy giữa 2 gói, vẽ trễ INTERP_DELAY ms.
 */
function updateRemote(r: Racer, now: number) {
  const snaps = r.snaps;
  if (!snaps.length) return;
  const sy = r.sync;
  const dt = sy.pt ? Math.min(0.1, (now - sy.pt) / 1000) : 0;
  sy.pt = now;
  const hasClock = !isNaN(sy.offset);
  const rt = now - INTERP_DELAY;
  let a = snaps[0];
  let b = snaps[snaps.length - 1];
  if (hasClock) {
    a = snaps.length > 1 ? snaps[snaps.length - 2] : b;
  } else {
    for (let i = snaps.length - 1; i > 0; i--) {
      if (snaps[i - 1].t <= rt) {
        a = snaps[i - 1];
        b = snaps[i];
        break;
      }
    }
  }
  const S = b.s;
  let x: number, z: number, h: number, y: number, vx: number, vz: number;
  if (hasClock) {
    // b.t = lúc gói tới nếu mạng nhanh nhất; thời điểm "hiện tại" của họ ≈ now + độ trễ một chiều (họ → server → mình)
    const oneWay = (myRtt + (S[27] ?? myRtt)) / 2;
    const ahead = Math.max(0, Math.min(PREDICT_MAX, (now + oneWay - b.t) / 1000));
    // tốc độ quay đầu từ 2 gói cuối, để đoán tiếp theo đường cong khi đang cua
    let omega = 0;
    const T = (b.t - a.t) / 1000;
    const tumbling = (S[14] ?? 0) > 0 || (S[22] ?? 0) > 0 || (S[23] ?? 0) > 0; // đang xoay vòng / choáng / lật: không đoán cua
    if (a !== b && T > 0.01 && T < 0.25 && !tumbling) {
      omega = Math.atan2(Math.sin(S[2] - a.s[2]), Math.cos(S[2] - a.s[2])) / T;
      omega = Math.max(-4, Math.min(4, omega));
    }
    const th = omega * ahead;
    const c = Math.cos(th);
    const s = Math.sin(th);
    // tích phân vận tốc quay đều theo omega (đi theo cung tròn); omega ~ 0 thì đi thẳng
    let fx: number, fz: number;
    if (Math.abs(th) < 1e-4) {
      fx = ahead;
      fz = 0;
    } else {
      fx = s / omega;
      fz = (1 - c) / omega;
    }
    x = S[0] + S[3] * fx + S[4] * fz;
    z = S[1] + S[4] * fx - S[3] * fz;
    vx = S[3] * c + S[4] * s;
    vz = S[4] * c - S[3] * s;
    h = S[2] + th;
    y = S[21] ?? 0;
  } else if (rt >= b.t) {
    // chưa có dữ liệu mới → đoán tiếp theo vận tốc (tối đa 0.25s)
    const ex = Math.min(0.25, (rt - b.t) / 1000);
    x = S[0] + S[3] * ex;
    z = S[1] + S[4] * ex;
    h = S[2];
    y = S[21] ?? 0;
    vx = S[3];
    vz = S[4];
  } else if (rt <= a.t || a === b) {
    x = a.s[0];
    z = a.s[1];
    h = a.s[2];
    y = a.s[21] ?? 0;
    vx = a.s[3];
    vz = a.s[4];
  } else {
    const k = (rt - a.t) / (b.t - a.t);
    const T = (b.t - a.t) / 1000;
    const jump = (S[0] - a.s[0]) ** 2 + (S[1] - a.s[1]) ** 2;
    if (T < 0.25 && jump < SNAP_DIST * SNAP_DIST) {
      // Đường cong Hermite: đi qua cả 2 vị trí VÀ khớp vận tốc ở 2 đầu → vào cua tròn trịa, không gãy khúc
      const k2 = k * k;
      const k3 = k2 * k;
      const h00 = 2 * k3 - 3 * k2 + 1, h10 = k3 - 2 * k2 + k, h01 = 3 * k2 - 2 * k3, h11 = k3 - k2;
      const d0 = (6 * k2 - 6 * k) / T, d10 = 3 * k2 - 4 * k + 1, d11 = 3 * k2 - 2 * k;
      x = h00 * a.s[0] + h10 * T * a.s[3] + h01 * S[0] + h11 * T * S[3];
      z = h00 * a.s[1] + h10 * T * a.s[4] + h01 * S[1] + h11 * T * S[4];
      vx = d0 * (a.s[0] - S[0]) + d10 * a.s[3] + d11 * S[3];
      vz = d0 * (a.s[1] - S[1]) + d10 * a.s[4] + d11 * S[4];
    } else {
      x = a.s[0] + (S[0] - a.s[0]) * k;
      z = a.s[1] + (S[1] - a.s[1]) * k;
      vx = a.s[3] + (S[3] - a.s[3]) * k;
      vz = a.s[4] + (S[4] - a.s[4]) * k;
    }
    const dh = Math.atan2(Math.sin(S[2] - a.s[2]), Math.cos(S[2] - a.s[2]));
    h = a.s[2] + dh * k;
    y = (a.s[21] ?? 0) + ((S[21] ?? 0) - (a.s[21] ?? 0)) * k;
  }
  // Làm mượt chỗ "nhảy": đoán vị trí từ khung trước + vận tốc, phần lệch so với đích thì tan dần thay vì giật tới ngay
  if (!isNaN(sy.px) && dt > 0) {
    const errX = sy.px + vx * dt - x;
    const errZ = sy.pz + vz * dt - z;
    if (errX * errX + errZ * errZ < SNAP_DIST * SNAP_DIST) {
      const keep = Math.exp(-dt * 10);
      x += errX * keep;
      z += errZ * keep;
    }
  }
  sy.px = x;
  sy.pz = z;
  r.car.pos.y = y;
  r.car.applyNetState(S, x, z, h);
  r.car.vel.set(vx, 0, vz); // vận tốc đã đoán → va chạm tính đúng đà hiện tại của họ
  r.lapsDone = S[12];
  r.ctl.throttle = S[11];
  if (S[20] !== undefined) r.lives = S[20];
  r.car.stunTime = S[22] ?? 0;
  r.car.flipTime = S[23] ?? 0;
  r.car.giantTime = S[24] ?? 0;
  r.car.ghostTime = S[25] ?? 0;
  r.car.mesh.visible = !r.out;
}

// ------------------------------------------------------------------ minimap
const mini = $('minimap') as HTMLCanvasElement;
const miniCtx = mini.getContext('2d')!;
function buildMiniPath(track: Track) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of track.points) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const pad = 14;
  const scale = (mini.width - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
  // Lật trục X để bản đồ khớp với hướng nhìn từ trên xuống
  const map = (x: number, z: number): [number, number] => [
    mini.width - pad - (x - minX) * scale,
    mini.height - pad - (z - minZ) * scale,
  ];
  const path = new Path2D();
  track.points.forEach((p, i) => {
    const [x, y] = map(p.x, p.z);
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
  path.closePath();
  // cầu vượt (vàng) và bệ phóng (cam) vẽ đè lên để nhìn thấy trên minimap
  const bridge = new Path2D();
  const jump = new Path2D();
  const N = track.count;
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const hi = track.heights[i] > 1.5 && track.heights[j] > 1.5 && !track.solid[i];
    const kk = track.kicker[i] || track.gap[i];
    if (!hi && !kk) continue;
    const [x0, y0] = map(track.points[i].x, track.points[i].z);
    const [x1, y1] = map(track.points[j].x, track.points[j].z);
    (kk ? jump : bridge).moveTo(x0, y0);
    (kk ? jump : bridge).lineTo(x1, y1);
  }
  const cuts = new Path2D();
  for (const c of track.cuts) {
    c.points.forEach((p, i) => {
      const [x, y] = map(p.x, p.z);
      if (i === 0) cuts.moveTo(x, y);
      else cuts.lineTo(x, y);
    });
  }
  return { path, map, bridge, jump, cuts };
}
const miniPaths = maps.map(buildMiniPath);
let miniPath = miniPaths[0];

// ------------------------------------------------------------------ chọn map
function applySky(color: string) {
  // màu trời của map pha theo thời tiết (đêm, mưa, sương mù...)
  const sky = weather.skyFor(color);
  (scene.background as THREE.Color).copy(sky);
  (scene.fog as THREE.Fog).color.copy(sky);
  // ánh sáng phản chiếu từ mặt đất: cỏ xanh hay tuyết trắng
  const snowy = color === track.def.sky && track.def.theme === 'snow';
  hemi.groundColor.set(weather.env === 'night' ? '#1a2244' : weather.env === 'rain' ? '#59636f' : snowy ? '#b9c9de' : '#6fbf5a');
}

// ------------------------------------------------------------------ thời tiết
/** 'auto' = mỗi trận một thời tiết ngẫu nhiên */
let envChoice: string = isEnvId(store.get(ENV_KEY)) || store.get(ENV_KEY) === 'auto' ? (store.get(ENV_KEY) as string) : 'auto';

function applyEnv(id: EnvId) {
  weather.apply(id, maps);
  applySky(isArena() && state !== 'menu' && state !== 'lobby' ? ARENA_SKY : track.def.sky);
}

const elEnvList = $('envList');
const envButtons = (['auto', ...ENV_LIST] as string[]).map((id) => {
  const b = document.createElement('button');
  b.className = 'mode-btn track-btn';
  b.innerHTML = id === 'auto' ? '<span>🎲</span>Ngẫu nhiên' : `<span>${ENVS[id as EnvId].emoji}</span>${ENVS[id as EnvId].name}`;
  b.title = id === 'auto' ? 'Mỗi trận một thời tiết khác nhau' : ENVS[id as EnvId].desc;
  b.addEventListener('click', () => chooseEnv(id));
  elEnvList.appendChild(b);
  return b;
});

function currentEnvChoice() {
  return state === 'lobby' ? lobby.env : envChoice;
}

function chooseEnv(id: string) {
  if (state === 'lobby') {
    if (myId !== lobby.hostId) return toast('Chỉ chủ phòng 👑 mới đổi được thời tiết', 1500);
    net.send({ t: 'env', env: id });
    return;
  }
  envChoice = id;
  store.set(ENV_KEY, id);
  applyEnv(isEnvId(id) ? id : 'day'); // xem thử ngay trong sảnh
  renderEnvs();
}

function renderEnvs() {
  const canChange = state !== 'lobby' || myId === lobby.hostId;
  const cur = currentEnvChoice();
  (['auto', ...ENV_LIST] as string[]).forEach((id, i) => {
    envButtons[i].classList.toggle('active', id === cur);
    envButtons[i].disabled = !canChange && id !== cur;
  });
}

/** Chọn thời tiết cho trận solo: 'auto' thì bốc ngẫu nhiên */
function pickSoloEnv(): EnvId {
  return isEnvId(envChoice) ? envChoice : ENV_LIST[Math.floor(Math.random() * ENV_LIST.length)];
}

function selectTrack(id: string) {
  const i = Math.max(0, maps.findIndex((t) => t.def.id === id));
  track = maps[i];
  boxes = mapBoxes[i];
  gates = mapGates[i];
  miniPath = miniPaths[i];
  applySky(track.def.sky);
  renderTracks();
}

const elTrackList = $('trackList');
const trackButtons = TRACKS.map((def) => {
  const b = document.createElement('button');
  b.className = 'mode-btn track-btn';
  b.innerHTML = `<span>${def.emoji}</span>${def.name}`;
  b.title = def.desc;
  b.addEventListener('click', () => chooseTrack(def.id));
  elTrackList.appendChild(b);
  return b;
});

function chooseTrack(id: string) {
  if (state === 'lobby') {
    if (myId !== lobby.hostId) return toast('Chỉ chủ phòng 👑 mới đổi được map', 1500);
    net.send({ t: 'track', track: id });
    return;
  }
  store.set(TRACK_KEY, id);
  selectTrack(id);
  showGarage();
}

function renderTracks() {
  const canChange = state !== 'lobby' || myId === lobby.hostId;
  elTrackList.classList.toggle('hidden', gameMode !== 'race');
  TRACKS.forEach((def, i) => {
    trackButtons[i].classList.toggle('active', def.id === track.def.id);
    trackButtons[i].disabled = !canChange && def.id !== track.def.id;
  });
}

function drawArenaMinimap() {
  const g = miniCtx;
  const cx = mini.width / 2;
  const cy = mini.height / 2;
  const sc = (mini.width / 2 - 10) / SUMO_RADIUS;
  const map = (x: number, z: number): [number, number] => [cx - (x - ARENA_CENTER.x) * sc, cy - (z - ARENA_CENTER.z) * sc];
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath();
  g.arc(cx, cy, arena.radius * sc, 0, Math.PI * 2);
  g.fill();
  if (gameMode === 'bomb') {
    g.fillStyle = '#d36bff';
    for (const [px, pz, pr] of arena.pillars()) {
      const [x, y] = map(ARENA_CENTER.x + px, ARENA_CENTER.z + pz);
      g.beginPath();
      g.arc(x, y, pr * sc, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (const r of [...racers.filter((x) => x !== player), player]) {
    if (!r.car.mesh.visible || r.out) continue;
    const [x, y] = map(r.car.pos.x, r.car.pos.z);
    g.fillStyle = r.car.character.car;
    g.strokeStyle = r === player ? '#000' : 'rgba(0,0,0,0.5)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, r === player ? 6 : 4.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    if (idOf(r) === bomb.holder) {
      g.font = '14px sans-serif';
      g.fillText('💣', x - 7, y - 6);
    }
  }
}

function drawMinimap() {
  const g = miniCtx;
  g.clearRect(0, 0, mini.width, mini.height);
  if (isArena()) return drawArenaMinimap();
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 7;
  g.stroke(miniPath.path);
  g.strokeStyle = '#4a4e69';
  g.lineWidth = 4;
  g.stroke(miniPath.path);
  // lối tắt: nét đứt màu đất
  g.save();
  g.setLineDash([5, 4]);
  g.strokeStyle = '#ffd89b';
  g.lineWidth = 3;
  g.stroke(miniPath.cuts);
  g.restore();
  g.strokeStyle = '#ffe14d';
  g.stroke(miniPath.bridge);
  g.strokeStyle = '#ff7a1a';
  g.stroke(miniPath.jump);
  for (const gt of gates.gates) {
    const p = track.points[gt.index];
    const [gx, gy] = miniPath.map(p.x, p.z);
    g.fillStyle = '#7dff8a';
    g.beginPath();
    g.arc(gx, gy, 4, 0, Math.PI * 2);
    g.fill();
  }
  const [sx, sy] = miniPath.map(track.points[0].x, track.points[0].z);
  g.fillStyle = '#ffe14d';
  g.fillRect(sx - 3, sy - 3, 6, 6);
  // xe người chơi vẽ sau cùng (nằm trên)
  for (const r of [...racers.filter((x) => x !== player), player]) {
    if (!r.car.mesh.visible) continue;
    const [cx, cy] = miniPath.map(r.car.pos.x, r.car.pos.z);
    g.fillStyle = r.car.character.car;
    g.strokeStyle = r === player ? '#fff' : 'rgba(0,0,0,0.6)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cy, r === player ? 6 : 4.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
}

// ------------------------------------------------------------------ bóng ma kỷ lục
const GHOST_DT = 0.1; // ghi 10 mẫu/giây
interface GhostData {
  char: string;
  time: number;
  /** [x*10, z*10, y*10, heading*100] lặp lại, đã làm tròn */
  d: number[];
}
let ghostRec: number[] = [];
let ghostRecT = 0;
let ghostData: GhostData | null = null;
const ghostKey = () => `duaxe.ghost.${track.def.id}`;

function loadGhost(): GhostData | null {
  try {
    const g = JSON.parse(store.get(ghostKey()) ?? 'null') as GhostData | null;
    return g && Array.isArray(g.d) && g.d.length >= 8 && g.d.length % 4 === 0 ? g : null;
  } catch {
    return null;
  }
}

function saveGhost(time: number) {
  if (ghostRec.length < 8) return;
  store.set(ghostKey(), JSON.stringify({ char: car.character.id, time, d: ghostRec } satisfies GhostData));
  ghostData = null; // trận sau nạp bản mới
}

function startGhost() {
  ghostRec = [];
  ghostRecT = 0;
  ghostData = mode === 'solo' && !isArena() ? loadGhost() : null;
  ghostCar.mesh.visible = false;
  if (ghostData) {
    ghostCar.setCharacter(getCharacter(ghostData.char));
    toast(`👻 Bạn đang đua với bóng ma kỷ lục (${fmt(ghostData.time)})`, 3500);
  }
}

/** Ghi lại đường đi của mình (khi đang đua) và phát lại bóng ma kỷ lục theo giờ đua */
function updateGhost(dt: number, garage: boolean) {
  if (!garage && mode === 'solo' && !isArena() && state === 'racing' && player.finishTime === Infinity) {
    ghostRecT += dt;
    while (ghostRecT >= GHOST_DT) {
      ghostRecT -= GHOST_DT;
      ghostRec.push(
        Math.round(car.pos.x * 10), Math.round(car.pos.z * 10), Math.round(car.pos.y * 10), Math.round(car.heading * 100),
      );
    }
  }
  const g = ghostData;
  const show = !!g && !garage && mode === 'solo' && !isArena() && (state === 'countdown' || state === 'racing' || state === 'finished');
  if (!show || !g) {
    ghostCar.mesh.visible = false;
    return;
  }
  const n = g.d.length / 4;
  const t = state === 'countdown' ? 0 : raceTime;
  const f = t / GHOST_DT;
  const i0 = Math.min(n - 1, Math.floor(f));
  const i1 = Math.min(n - 1, i0 + 1);
  const k = Math.min(1, f - i0);
  const at = (i: number, o: number) => g.d[i * 4 + o];
  const x0 = at(i0, 0) / 10, z0 = at(i0, 1) / 10, y0 = at(i0, 2) / 10;
  const x1 = at(i1, 0) / 10, z1 = at(i1, 1) / 10, y1 = at(i1, 2) / 10;
  const h0 = at(i0, 3) / 100, h1 = at(i1, 3) / 100;
  ghostCar.pos.set(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, z0 + (z1 - z0) * k);
  ghostCar.heading = h0 + Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)) * k;
  ghostCar.forwardSpeed = Math.hypot(x1 - x0, z1 - z0) / GHOST_DT;
  // bóng ma biến mất 3 giây sau khi hết đường đua của nó
  ghostCar.mesh.visible = f < n + 30;
}

// ------------------------------------------------------------------ race state
type State = 'menu' | 'lobby' | 'countdown' | 'racing' | 'finished';
let state: State = 'menu';
let countdown = 3;
let lastCount = 4;
let raceTime = 0;
let raceOver = false;
/** vạch xuất phát nằm ở mẫu 0; xe đứng lùi lại 6 mẫu (tuỳ map vì mỗi map có số mẫu khác nhau) */
const startIndex = () => track.count - 6;

function placeRacer(r: Racer, index: number, lateral: number) {
  const p = track.points[index].clone().addScaledVector(track.lefts[index], lateral);
  p.y = track.heights[index];
  r.car.reset(p, track.headingAt(index), index);
  r.prevIndex = index;
}

function startSolo() {
  mode = 'solo';
  applyEnv(pickSoloEnv());
  clearRemotes();
  assignBotCharacters();
  // Lưới xuất phát; người chơi ở cuối để có màn vượt mặt
  const slots = new Map<Racer, number>();
  [...bots, player].forEach((r, i) => slots.set(r, i));
  startRace(slots);
}

function startRace(slots: Map<Racer, number>) {
  input.unlockGas();
  startGhost();
  const N = track.count;
  arena.setKind(gameMode === 'bomb' ? 'bomb' : 'sumo');
  arenaBoxes.group.visible = true;
  arenaBoxes.schedule = gameMode === 'sumo' ? sumoBoxActive : null;
  for (const [r, slot] of slots) {
    if (isArena()) {
      const sp = arena.spawn(slot, slots.size);
      r.car.reset(sp.pos, sp.heading, 0);
    } else {
      const row = Math.floor(slot / 2);
      placeRacer(r, (startIndex() - row * 7 + N) % N, slot % 2 ? -3.5 : 3.5);
    }
    r.car.speedScale = isArena() ? 0.62 : 1;
    r.lives = SUMO_LIVES;
    r.out = false;
    r.fallTime = -1;
    r.place = 0;
    r.kos = 0;
    r.lastHitBy = '';
    r.lastHitAt = -Infinity;
    r.lapsDone = -1;
    r.passedHalf = true;
    r.lapStart = 0;
    r.bestLap = Infinity;
    r.finishTime = Infinity;
    r.wrongWayTime = 0;
    r.snaps = [];
    r.sync = newSync();
    r.item = r.pendingItem = null;
    r.rollTime = 0;
    r.emoteUntil = 0;
    r.gatePicked = '';
    r.car.mesh.visible = true;
    r.voice.enabled = true;
  }
  for (const b of bots) {
    if (!slots.has(b)) {
      b.car.mesh.visible = false;
      b.voice.enabled = false;
    }
  }
  bananas.clear();
  boxes.resetAll();
  arenaBoxes.resetAll();
  resetBomb();
  soloEndAt = 0;
  shrinkWarned = false;
  elGateHint.classList.add('hidden');
  elFinish.querySelector('.card')!.classList.toggle('arena', isArena());
  $('finKosRow').classList.toggle('hidden', gameMode !== 'sumo');
  $('finTitle').textContent = isArena() ? `${MODE_INFO[gameMode].emoji} KẾT THÚC!` : '🏁 VỀ ĐÍCH!';
  applySky(isArena() ? ARENA_SKY : track.def.sky);
  if (isArena()) toast(`${MODE_INFO[gameMode].emoji} ${MODE_INFO[gameMode].name}: ${MODE_INFO[gameMode].desc}`, 4000);
  else if (track.def.ice) toast('❄️ Cẩn thận đoạn mặt BĂNG màu xanh nhạt: rất trơn! Có cả bệ phóng 🚀', 3500);
  else if (track.def.jumps?.length) {
    toast(
      `🚀 Có BỆ PHÓNG sọc vàng — giữ ga hết cỡ để bay qua khe!${track.cuts.length ? ' 🌉 Có LỐI TẮT cầu gỗ hẹp một chiều (nét đứt trên bản đồ) — cuối cầu có hố, nhảy qua nhé!' : ''}`,
      4200,
    );
  }
  camHeading = car.heading;
  snapCamera();
  state = 'countdown';
  countdown = 3;
  lastCount = 4;
  raceTime = 0;
  raceOver = false;
  elFinish.classList.add('hidden');
  elSelect.classList.add('hidden');
  document.body.classList.remove('selecting', 'in-lobby');
  elHelp.style.opacity = '1';
}

function resetToTrack(r: Racer) {
  if (state !== 'racing' && state !== 'countdown') return;
  if (isArena()) return;
  // tìm quanh vị trí đã biết (không tìm toàn đường: cầu vượt cắt qua đường dưới nên sẽ nhầm)
  const info = track.locate(r.car.pos, r.car.trackIndex, 120);
  placeRacer(r, info.index, 0);
}

function progress(r: Racer) {
  return r.lapsDone * track.count + r.car.trackIndex;
}

function placeOf(r: Racer) {
  if (isArena()) return r.out ? r.place : 1;
  let place = 1;
  for (const o of racers) {
    if (o === r) continue;
    if (o.finishTime < r.finishTime) place++;
    else if (o.finishTime === Infinity && r.finishTime === Infinity && progress(o) > progress(r)) place++;
  }
  return place;
}

function renderResults() {
  if (isArena()) return renderArenaResults();
  const sorted = [...racers].sort((a, b) => a.finishTime - b.finishTime || progress(b) - progress(a));
  elFinResults.innerHTML = '';
  sorted.forEach((r, i) => {
    const li = document.createElement('li');
    if (r === player) li.className = 'me';
    const left = document.createElement('span');
    left.textContent = `${i + 1}. ${r.car.character.emoji} ${displayName(r)}`;
    const right = document.createElement('span');
    right.className = 't';
    right.textContent = r.finishTime < Infinity ? fmt(r.finishTime) : raceOver ? 'không về đích' : 'đang chạy...';
    li.append(left, right);
    elFinResults.appendChild(li);
  });
  const place = placeOf(player);
  $('finPlace').textContent = `${place}/${racers.length}${place === 1 ? ' 🏆' : ''}`;
}

function finishRace() {
  state = 'finished';
  elFinish.querySelector('.card')!.classList.remove('arena');
  const record = loadRecord();
  const isNew = player.finishTime < record;
  if (isNew) {
    store.set(recordKey(), String(player.finishTime));
    if (mode === 'solo' && !isArena()) saveGhost(player.finishTime);
  }
  if (mode === 'online') net.send({ t: 'finish', time: player.finishTime });
  const place = placeOf(player);
  $('finTotal').textContent = fmt(player.finishTime);
  $('finBest').textContent = fmt(player.bestLap);
  $('finRecord').textContent = fmt(Math.min(record, player.finishTime));
  $('finNew').classList.toggle('hidden', !isNew);
  elRestart.textContent = mode === 'online' ? 'Về phòng chờ' : 'Chơi lại';
  elChange.textContent = mode === 'online' ? 'Rời phòng' : 'Đổi tay đua';
  renderResults();
  showMessage(place === 1 ? 'VÔ ĐỊCH!' : 'VỀ ĐÍCH!', 1500);
  audio.fanfare();
  setTimeout(() => state === 'finished' && elFinish.classList.remove('hidden'), 1200);
}

let lastCut = -1;
function checkLap(r: Racer) {
  if (r === player) {
    if (r.car.cut >= 0 && lastCut < 0) showMessage('🕳️ LỐI TẮT!', 900);
    lastCut = r.car.cut;
  }
  const N = track.count;
  const idx = r.car.trackIndex;
  if (idx > N * 0.4 && idx < N * 0.6) r.passedHalf = true;

  if (r.prevIndex > N * 0.9 && idx < N * 0.1) {
    // qua vạch theo chiều đúng
    if (r.passedHalf) {
      r.passedHalf = false;
      r.lapsDone++;
      if (r.lapsDone >= 1) {
        r.bestLap = Math.min(r.bestLap, raceTime - r.lapStart);
        r.lapStart = raceTime;
      }
      const me = r === player;
      if (r.lapsDone >= TOTAL_LAPS && r.finishTime === Infinity) {
        r.finishTime = raceTime;
        if (me) finishRace();
      } else if (me && r.lapsDone === TOTAL_LAPS - 1) showMessage('VÒNG CUỐI!', 1400);
      else if (me && r.lapsDone >= 1 && r.lapsDone < TOTAL_LAPS) showMessage(`VÒNG ${r.lapsDone + 1}`, 1000);
    }
  } else if (r.prevIndex < N * 0.1 && idx > N * 0.9) {
    r.passedHalf = false; // đi lùi qua vạch: không tính
  }
  r.prevIndex = idx;

  const t = track.tangentOf(r.car);
  const along = r.car.vel.x * t.x + r.car.vel.z * t.z;
  r.wrongWayTime = along < -4 ? r.wrongWayTime + STEP : 0;
  // Bot kẹt/ngược chiều quá lâu → tự về đường
  if (r.kind === 'bot' && r.wrongWayTime > 2) {
    resetToTrack(r);
    r.wrongWayTime = 0;
  }
}

// ------------------------------------------------------------------ va chạm với xe người khác (online)
const lastBumpSent = new Map<string, number>();
/** Mình đâm vào xe người khác → gửi lực để máy họ đẩy xe họ đi (giới hạn 1 lần / 0.3s mỗi người) */
function sendBump(target: Racer, imp: BumpImpulse | null) {
  if (!imp || mode !== 'online') return;
  const now = performance.now();
  if (imp.took) {
    // máy mình đã tự áp cú húc của họ lên xe mình (ngay lập tức, không chờ mạng)
    localHitAt.set(target.id, now);
    if (gameMode === 'sumo') {
      player.lastHitBy = target.id;
      player.lastHitAt = raceTime;
    }
  }
  if (imp.ix === 0 && imp.iz === 0) return;
  if (now - (lastBumpSent.get(target.id) ?? 0) < 300) return;
  lastBumpSent.set(target.id, now);
  net.send({ t: 'bump', to: target.id, ix: Math.round(imp.ix * 100) / 100, iz: Math.round(imp.iz * 100) / 100 });
}

// ------------------------------------------------------------------ đấu trường: húc nhau & bom
const racerById = (id: string) => racers.find((r) => idOf(r) === id) ?? null;
const aliveRacers = () => racers.filter((r) => !r.out);
let soloEndAt = 0;
let shrinkWarned = false;

function nearestOther(r: Racer): Racer | null {
  let best: Racer | null = null;
  let bd = Infinity;
  for (const o of racers) {
    if (o === r || o.out || o.fallTime >= 0 || !o.car.mesh.visible) continue;
    const d = o.car.pos.distanceToSquared(r.car.pos);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

function arenaBot(r: Racer) {
  if (!r.bot) return;
  let target: Racer | null = null;
  let flee = false;
  if (gameMode === 'bomb') {
    const holder = racerById(bomb.holder);
    if (holder === r) target = nearestOther(r);
    else if (holder && !holder.out) {
      target = holder;
      flee = true;
    }
  } else {
    target = nearestOther(r);
  }
  r.bot.arena(STEP, r.car, ARENA_CENTER.x, ARENA_CENTER.z, arena.radius, target?.car ?? null, flee);
}

/** Bị chạm trong khoảng này trước khi rơi thì người chạm được tính là đã hạ gục mình */
const KO_WINDOW = 4;

/** Húc nhau: hai xe chạm nhau thì ghi lại ai chạm ai (để biết ai hạ gục ai khi rơi) */
function noteContact(a: Racer, b: Racer) {
  if (gameMode !== 'sumo' || state !== 'racing') return;
  const minD = 1.3 * (a.car.size + b.car.size);
  const dx = a.car.pos.x - b.car.pos.x;
  const dz = a.car.pos.z - b.car.pos.z;
  if (dx * dx + dz * dz >= minD * minD || Math.abs(a.car.pos.y - b.car.pos.y) > 1.1) return;
  a.lastHitBy = idOf(b);
  a.lastHitAt = raceTime;
  b.lastHitBy = idOf(a);
  b.lastHitAt = raceTime;
}

/** Ghi 1 lần hạ gục cho `byId` (đã húc `victimId` rơi khỏi sàn) */
function creditKo(byId: string, victimId: string) {
  const k = racerById(byId);
  const v = racerById(victimId);
  if (!k || k === v) return;
  k.kos++;
  if (k === player) {
    showMessage(`HẠ GỤC! 💥 x${k.kos}`, 1000);
    toast(`💥 Bạn húc ${nameOf(v)} rơi xuống nước!`, 1600);
  } else if (v === player) {
    toast(`💦 ${nameOf(k)} húc bạn rơi xuống nước!`, 1600);
  }
}

function startFall(r: Racer) {
  r.fallTime = 0;
  r.item = null;
  if (gameMode === 'sumo' && r.lastHitBy && raceTime - r.lastHitAt < KO_WINDOW) {
    if (mode !== 'online') creditKo(r.lastHitBy, idOf(r));
    else if (r === player) net.send({ t: 'ko', by: r.lastHitBy });
  }
  r.lastHitBy = '';
  const vol = r === player ? 1 : r.voice.loudnessFor(r.car);
  audio.sfx('fall', vol);
  if (r === player) showMessage('RƠI RỒI! 💦', 1200);
  else if (Math.random() < 0.5) setEmote(r, '😱');
}

function updateFall(r: Racer, dt: number) {
  const c = r.car;
  r.fallTime += dt;
  c.pos.x += c.vel.x * dt * 0.7;
  c.pos.z += c.vel.z * dt * 0.7;
  c.pos.y = -0.5 * 30 * r.fallTime * r.fallTime;
  c.heading += dt * 3;
  if (r.fallTime < 1.3) return;
  // chạm nước
  const vol = r === player ? 1 : r.voice.loudnessFor(c);
  audio.sfx('splash', vol);
  const splash = new THREE.Color('#e8f8ff');
  for (let i = 0; i < 30; i++) particles.emit(c.pos, splash, 10, 14, 0.8);
  r.fallTime = -1;
  r.lives--;
  if (r.lives > 0) {
    const sp = arena.respawn();
    c.reset(sp.pos, sp.heading, 0);
    c.shieldTime = 2;
    if (r === player) showMessage(`CÒN ${r.lives} MẠNG ❤️`, 1200);
  } else {
    c.mesh.visible = false;
    if (mode === 'online') {
      if (r === player) net.send({ t: 'out' });
    } else {
      applyOut(idOf(r), aliveRacers().length);
    }
  }
}

function applyOut(id: string, place: number) {
  const r = racerById(id);
  if (!r || r.out) return;
  r.out = true;
  r.place = place;
  r.fallTime = -1;
  r.car.mesh.visible = false;
  r.voice.enabled = false;
  if (bomb.holder === id) bomb.holder = '';
  if (r === player) showMessage('BỊ LOẠI! 💀', 1800);
  else toast(`${nameOf(r)} bị loại! (hạng ${place})`, 1800);
  if (mode === 'solo' && aliveRacers().length <= 1 && !soloEndAt) {
    for (const a of aliveRacers()) a.place = 1;
    soloEndAt = elapsed + 2;
  }
}

// --- bom chuyền tay
const bomb = { holder: '', until: 0, nextAt: 0, lastPass: 0, prev: '', prevAt: 0, lastTick: 0 };

const bombMesh = new THREE.Group();
const bombBall = new THREE.Mesh(
  new THREE.SphereGeometry(0.9, 16, 12),
  new THREE.MeshLambertMaterial({ color: '#2a2a35', emissive: '#000000' }),
);
const bombFuse = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.7, 6), new THREE.MeshLambertMaterial({ color: '#c9a36b' }));
bombFuse.position.set(0.1, 1.05, 0);
bombFuse.rotation.z = -0.3;
const bombSpark = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffcc33' }));
bombSpark.position.set(0.25, 1.45, 0);
bombMesh.add(bombBall, bombFuse, bombSpark);
bombMesh.visible = false;
scene.add(bombMesh);

function resetBomb() {
  bomb.holder = '';
  bomb.until = 0;
  bomb.prev = '';
  bomb.lastPass = 0;
  // chơi đơn: tự giao bom sau đếm ngược 3s + 2s
  bomb.nextAt = mode === 'solo' && gameMode === 'bomb' ? performance.now() + 5000 : 0;
}

function setBomb(holderId: string, ms: number) {
  const prevHolder = bomb.holder;
  const now = performance.now();
  bomb.holder = holderId;
  bomb.until = now + ms;
  bomb.prev = prevHolder;
  bomb.prevAt = now;
  const r = racerById(holderId);
  if (!r) return;
  const vol = r === player ? 1 : r.voice.loudnessFor(r.car);
  if (prevHolder && prevHolder !== holderId) audio.sfx('pass', Math.max(vol, prevHolder === idOf(player) ? 1 : 0));
  if (r === player) showMessage('💣 BẠN CẦM BOM!', 1200);
  else if (prevHolder === idOf(player)) showMessage('THOÁT RỒI! 😅', 900);
  else if (!prevHolder) toast(`💣 ${nameOf(r)} đang cầm bom!`, 1800);
}

function boomAt(id: string, place: number) {
  const r = racerById(id);
  bomb.holder = '';
  if (r) {
    const vol = r === player ? 1 : r.voice.loudnessFor(r.car);
    audio.sfx('boom', Math.max(0.3, vol));
    const cols = ['#ff4d5a', '#ff9f43', '#ffe14d', '#555555'].map((c) => new THREE.Color(c));
    for (let i = 0; i < 80; i++) particles.emit(r.car.pos, cols[i % cols.length], 18, 16, 1.0);
    if (r === player || r.car.pos.distanceTo(car.pos) < 25) car.bump = 1;
  }
  applyOut(id, place);
}

/** Chơi đơn: máy này làm trọng tài giao bom / cho nổ */
function updateBombSolo(now: number) {
  if (mode !== 'solo' || gameMode !== 'bomb' || state !== 'racing') return;
  if (!bomb.holder) {
    if (bomb.nextAt && now >= bomb.nextAt) {
      bomb.nextAt = 0;
      const alive = aliveRacers();
      if (alive.length > 1) setBomb(idOf(alive[Math.floor(Math.random() * alive.length)]), 12000 + Math.random() * 6000);
    }
  } else if (now >= bomb.until) {
    boomAt(bomb.holder, aliveRacers().length);
    if (aliveRacers().length > 1) bomb.nextAt = now + 3000;
  }
}

/** Người cầm bom chạm vào ai thì chuyền cho người đó (máy của người cầm bom quyết định) */
function checkBombPass(now: number) {
  if (gameMode !== 'bomb' || state !== 'racing' || !bomb.holder) return;
  const h = racerById(bomb.holder);
  if (!h || h.kind === 'remote' || h.out || now - bomb.lastPass < 500) return;
  for (const o of racers) {
    if (o === h || o.out || !o.car.mesh.visible) continue;
    if (o.car.pos.distanceToSquared(h.car.pos) > 3.2 * 3.2) continue;
    if (idOf(o) === bomb.prev && now - bomb.prevAt < 1500) continue; // không chuyền ngược ngay
    if (o.car.shieldTime > 0) continue; // khiên chặn bom
    bomb.lastPass = now;
    if (mode === 'online') net.send({ t: 'pass', to: o.id });
    else setBomb(idOf(o), bomb.until - now);
    break;
  }
}

function updateBombVisual(now: number) {
  const h = bomb.holder ? racerById(bomb.holder) : null;
  const show = gameMode === 'bomb' && !!h && !h.out && h.car.mesh.visible && (state === 'racing' || state === 'countdown');
  bombMesh.visible = show;
  const remain = Math.max(0, (bomb.until - now) / 1000);
  elBombWarn.classList.toggle('hidden', !(show && h === player));
  if (!show || !h) return;
  const c = h.car;
  bombMesh.position.set(c.pos.x, c.pos.y + 3.8 + Math.sin(now / 150) * 0.15, c.pos.z);
  const fast = remain < 3;
  bombMesh.scale.setScalar(1 + Math.max(0, Math.sin(now / (fast ? 50 : 140))) * (fast ? 0.25 : 0.1));
  (bombBall.material as THREE.MeshLambertMaterial).emissive.set(fast && Math.sin(now / 60) > 0 ? '#aa0000' : '#000000');
  bombSpark.scale.setScalar(0.7 + Math.random() * 0.8);
  // tiếng tích tắc, nhanh dần
  const interval = remain > 6 ? 1000 : remain > 3 ? 500 : 180;
  if (now - bomb.lastTick > interval) {
    bomb.lastTick = now;
    audio.sfx('tick', h === player ? 1 : h.voice.loudnessFor(c));
  }
  if (h === player) elBombWarn.textContent = `💣 CHUYỀN BOM ĐI! ${remain.toFixed(1)}s`;
}

function endArena() {
  if (state === 'finished') return;
  state = 'finished';
  raceOver = true;
  bombMesh.visible = false;
  elBombWarn.classList.add('hidden');
  const place = placeOf(player);
  $('finTotal').textContent = fmt(raceTime);
  $('finNew').classList.add('hidden');
  elRestart.textContent = mode === 'online' ? 'Về phòng chờ' : 'Chơi lại';
  elChange.textContent = mode === 'online' ? 'Rời phòng' : 'Đổi tay đua';
  renderResults();
  showMessage(place === 1 ? 'VÔ ĐỊCH! 🏆' : `HẠNG ${place}`, 1500);
  audio.fanfare();
  setTimeout(() => state === 'finished' && elFinish.classList.remove('hidden'), 1500);
}

function renderArenaResults() {
  const sorted = [...racers].sort((a, b) => (a.out ? a.place : 0) - (b.out ? b.place : 0));
  elFinResults.innerHTML = '';
  sorted.forEach((r) => {
    const li = document.createElement('li');
    if (r === player) li.className = 'me';
    const left = document.createElement('span');
    const place = r.out ? r.place : 1;
    left.textContent = `${place}. ${r.car.character.emoji} ${displayName(r)}`;
    const right = document.createElement('span');
    right.className = 't';
    const status = r.out ? 'bị loại' : raceOver ? '🏆 trụ lại cuối cùng' : 'còn đang chơi...';
    right.textContent = gameMode === 'sumo' ? `💥 ${r.kos} · ${status}` : status;
    li.append(left, right);
    elFinResults.appendChild(li);
  });
  const place = placeOf(player);
  $('finPlace').textContent = `${place}/${racers.length}${place === 1 ? ' 🏆' : ''}`;
  $('finKos').textContent = `${player.kos} xe`;
}

// --- chọn chế độ chơi (menu + phòng chờ)
const elModeList = $('modeList');
const elModeDesc = $('modeDesc');
const modeButtons = GAME_MODES.map((m) => {
  const b = document.createElement('button');
  b.className = 'mode-btn';
  b.innerHTML = `<span>${MODE_INFO[m].emoji}</span>${MODE_INFO[m].name}`;
  b.addEventListener('click', () => chooseMode(m));
  elModeList.appendChild(b);
  return b;
});

function chooseMode(m: GameMode) {
  if (state === 'lobby') {
    if (myId !== lobby.hostId) return toast('Chỉ chủ phòng 👑 mới đổi được chế độ', 1500);
    net.send({ t: 'mode', mode: m });
    return;
  }
  gameMode = m;
  store.set(MODE_KEY, m);
  renderModes();
}

function renderModes() {
  const canChange = state !== 'lobby' || myId === lobby.hostId;
  GAME_MODES.forEach((m, i) => {
    modeButtons[i].classList.toggle('active', m === gameMode);
    modeButtons[i].disabled = !canChange && m !== gameMode;
  });
  elModeDesc.textContent = gameMode === 'race' ? `${MODE_INFO.race.desc} · ${track.def.emoji} ${track.def.desc}` : MODE_INFO[gameMode].desc;
  renderTracks();
}

// ------------------------------------------------------------------ vật phẩm
const idOf = (r: Racer) => (r === player ? myId || 'me' : r.id);
const nameOf = (r: Racer | null) => (r ? `${r.car.character.emoji} ${displayName(r)}` : 'Ai đó');

const HIT_MSG: Record<EffectKind, string> = {
  spin: 'TRƯỢT CHUỐI! 🍌',
  bubble: 'BỊ NHỐT! 🎈',
  reverse: 'ĐẢO LÁI! 💫',
  chicken: 'CỤC TÁC! 🐔',
  slow: 'BỊ HÚT! 🧲',
};
const HIT_BY: Record<EffectKind, string> = {
  spin: 'đã thả chuối hại bạn!',
  bubble: 'nhốt bạn vào bong bóng!',
  reverse: 'làm bạn đảo lái!',
  chicken: 'biến bạn thành gà!',
  slow: 'hút bạn lại bằng nam châm!',
};

/** Thứ hạng chuẩn hoá: 0 = dẫn đầu, 1 = bét */
function rankOf(r: Racer) {
  return racers.length > 1 ? (placeOf(r) - 1) / (racers.length - 1) : 0.5;
}

/** Xe đang ở hạng `place` (chưa về đích) */
function racerAtPlace(place: number): Racer | null {
  return racers.find((o) => o.finishTime === Infinity && placeOf(o) === place) ?? null;
}

function setEmote(r: Racer, text: string) {
  r.emote = text;
  r.emoteUntil = elapsed + 2.5;
}

const stats = { used: {} as Record<string, number>, hits: {} as Record<string, number>, blocked: 0, boxes: 0, gate: 0 };

function hitRacer(target: Racer, kind: EffectKind, from: Racer | null) {
  stats.hits[kind] = (stats.hits[kind] ?? 0) + 1;
  if (target.kind === 'remote') {
    net.send({ t: 'fx', to: target.id, kind });
    return;
  }
  const vol = target === player ? 1 : target.voice.loudnessFor(target.car);
  if (!target.car.applyEffect(kind)) {
    stats.blocked++;
    audio.sfx('block', vol);
    if (target === player) showMessage('🛡️ ĐỠ ĐƯỢC!', 900);
    return;
  }
  audio.sfx(kind === 'slow' ? 'magnet' : kind, vol);
  if (target === player) {
    showMessage(HIT_MSG[kind], 1200);
    if (from && kind !== 'spin') toast(`${nameOf(from)} ${HIT_BY[kind]}`, 2000);
  }
  // bot hả hê khi chơi khăm được người chơi
  if (from?.kind === 'bot' && target === player && Math.random() < 0.7) setEmote(from, '😂');
  if (target.kind === 'bot' && Math.random() < 0.5) setEmote(target, '😡');
}

function useItem(r: Racer) {
  const item = r.item;
  if (!item || r.rollTime > 0 || r.car.disabled) return;
  r.item = null;
  stats.used[item] = (stats.used[item] ?? 0) + 1;
  const c = r.car;
  const vol = r === player ? 1 : r.voice.loudnessFor(c);
  const myPlace = placeOf(r);
  const near = isArena() ? nearestOther(r) : null;
  switch (item) {
    case 'rocket':
      c.boostTime = Math.max(c.boostTime, 1.6);
      c.boostFired = 3;
      break;
    case 'shield':
      c.shieldTime = SHIELD_TIME;
      audio.sfx('shield', vol);
      break;
    case 'banana': {
      const x = c.pos.x - Math.sin(c.heading) * 3.4;
      const z = c.pos.z - Math.cos(c.heading) * 3.4;
      const id = `${idOf(r)}-${++bananaSeq}`;
      bananas.add(id, idOf(r), x, z);
      if (mode === 'online') net.send({ t: 'drop', id, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
      audio.sfx('throw', vol);
      break;
    }
    case 'magnet': {
      const t = isArena() ? near : racerAtPlace(myPlace - 1);
      if (t) hitRacer(t, 'slow', r);
      c.boostTime = Math.max(c.boostTime, 0.8);
      audio.sfx('magnet', vol);
      break;
    }
    case 'bubble': {
      const t = isArena() ? near : myPlace === 1 ? racerAtPlace(2) : racerAtPlace(1);
      if (t) hitRacer(t, 'bubble', r);
      break;
    }
    case 'reverse':
      if (isArena()) {
        for (const o of racers) if (o !== r && !o.out && o.car.pos.distanceTo(c.pos) < 35) hitRacer(o, 'reverse', r);
        break;
      }
      for (const o of racers) if (o !== r && o.finishTime === Infinity && placeOf(o) < myPlace) hitRacer(o, 'reverse', r);
      if (myPlace === 1) for (const o of racers) if (o !== r && placeOf(o) === 2) hitRacer(o, 'reverse', r);
      break;
    case 'chicken': {
      const t = isArena() ? near : racerAtPlace(myPlace - 1) ?? racerAtPlace(myPlace + 1);
      if (t) hitRacer(t, 'chicken', r);
      break;
    }
  }
  if (r === player) audio.sfx('throw', 0.5);
}

/** Dùng kỹ năng đặc biệt của xe (phím Q / nút ✨) */
function useSkill(r: Racer) {
  const c = r.car;
  if (!c.useSkill()) return;
  const id = c.skillEvent;
  c.skillEvent = '';
  if (!id) return;
  const sk = SKILLS[id];
  const vol = r === player ? 1 : r.voice.loudnessFor(c);
  switch (id) {
    case 'shield':
      audio.sfx('shield', vol);
      break;
    case 'giant':
    case 'ghost':
      audio.sfx('bubble', vol);
      break;
    case 'jump':
      audio.sfx('throw', vol);
      break;
    case 'shock': {
      // giậm chân: xe nào trong tầm đều bị chậm + rối loạn
      for (const o of racers) {
        if (o === r || o.out || o.fallTime >= 0 || !o.car.mesh.visible) continue;
        if (o.car.pos.distanceTo(c.pos) < SHOCK_RADIUS && Math.abs(o.car.pos.y - c.pos.y) < 6) hitRacer(o, 'slow', r);
      }
      audio.sfx('splash', vol);
      const ring = new THREE.Color('#7fd8ff');
      for (let i = 0; i < 60; i++) particles.emit(c.pos, ring, 22, 6, 0.8);
      break;
    }
    case 'banana': {
      // rải 3 vỏ chuối so le sau xe
      for (let k = 0; k < 3; k++) {
        const back = 3.6 + k * 3.4;
        const side = (k - 1) * 1.8;
        const x = c.pos.x - Math.sin(c.heading) * back + Math.cos(c.heading) * side;
        const z = c.pos.z - Math.cos(c.heading) * back - Math.sin(c.heading) * side;
        const bid = `${idOf(r)}-${++bananaSeq}`;
        bananas.add(bid, idOf(r), x, z);
        if (mode === 'online') net.send({ t: 'drop', id: bid, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
      }
      audio.sfx('throw', vol);
      break;
    }
    default:
      break;
  }
  if (r === player) showMessage(`${sk.emoji} ${sk.name.toUpperCase()}!`, 1000);
  else if (r.kind === 'bot' && Math.random() < 0.3) setEmote(r, sk.emoji);
}

/** Bot tự dùng kỹ năng khi thấy hợp lý */
function botSkill(r: Racer, dt: number) {
  const c = r.car;
  r.botSkillTimer -= dt;
  if (r.botSkillTimer > 0 || !c.skillReady) return;
  r.botSkillTimer = 1 + Math.random() * 2;
  const id = c.character.skill;
  let rivalNear = 0;
  let behindNear = 0;
  for (const o of racers) {
    if (o === r || o.out || !o.car.mesh.visible) continue;
    const d = o.car.pos.distanceTo(c.pos);
    if (d < SHOCK_RADIUS) rivalNear++;
    if (d < 45) {
      const dx = o.car.pos.x - c.pos.x;
      const dz = o.car.pos.z - c.pos.z;
      if (dx * Math.sin(c.heading) + dz * Math.cos(c.heading) < 0) behindNear++;
    }
  }
  const go =
    id === 'shock' ? rivalNear >= 1
    : id === 'banana' ? behindNear >= 1
    : id === 'giant' || id === 'dash' ? rivalNear >= 1 || Math.random() < 0.15
    : id === 'jump' ? rivalNear >= 1 || Math.random() < 0.2
    : true;
  if (go) useSkill(r);
}

/** Ăn hộp quà, cán vỏ chuối (chỉ cho xe mô phỏng trên máy này) */
function itemCollisions(r: Racer) {
  const c = r.car;
  const i = activeBoxes().tryPickup(c.pos);
  if (i >= 0) {
    stats.boxes++;
    if (mode === 'online') net.send({ t: 'box', i });
    if (!r.item && r.rollTime <= 0) {
      r.rollTime = 1.1;
      r.pendingItem = isArena() ? rollArenaItem(gameMode === 'bomb' ? 'bomb' : 'sumo') : rollItem(rankOf(r));
      if (r === player) audio.sfx('pickup');
    }
  }
  // Trạm chọn vật phẩm: lái vào làn nào lấy món đó
  const lap = Math.max(0, r.lapsDone);
  const g = isArena() ? null : gates.tryPick(c.pos, lap);
  if (g && !r.item && r.rollTime <= 0 && r.gatePicked !== `${g[0]}:${lap}`) {
    r.gatePicked = `${g[0]}:${lap}`;
    stats.gate = (stats.gate ?? 0) + 1;
    r.item = g[1];
    r.botItemTimer = 1 + Math.random() * 3;
    if (r === player) {
      audio.sfx('ready');
      showMessage(`${ITEM_INFO[g[1]].emoji} ${ITEM_INFO[g[1]].name.toUpperCase()}!`, 900);
    }
  }
  const b = c.ghostTime > 0 ? null : bananas.hitTest(c.pos, idOf(r));
  if (b) {
    bananas.remove(b.id);
    if (mode === 'online') net.send({ t: 'clear', id: b.id });
    const owner = b.owner === idOf(player) ? player : racers.find((o) => idOf(o) === b.owner) ?? null;
    hitRacer(r, 'spin', owner);
    // dẫm chuối (mọi chế độ) thì trượt dài
    if (r.car.spinTime > 0) r.car.slideTime = BANANA_SLIDE_TIME;
  }
}

/** Món bot muốn lấy ở trạm, theo thứ hạng */
const BOT_PREFS: ItemKind[][] = [
  ['shield', 'banana', 'rocket', 'magnet', 'reverse', 'chicken', 'bubble'],
  ['rocket', 'magnet', 'chicken', 'banana', 'reverse', 'shield', 'bubble'],
  ['bubble', 'chicken', 'rocket', 'reverse', 'magnet', 'banana', 'shield'],
];

/** Số mẫu đường từ xe tới trạm phía trước (-1 nếu không có trạm trong tầm) */
function samplesToGate(r: Racer, gateIndex: number) {
  const d = (gateIndex - r.car.trackIndex + track.count) % track.count;
  return d;
}

function botChooseLane(r: Racer) {
  if (!r.bot || r.item || r.rollTime > 0) return;
  const lap = Math.max(0, r.lapsDone);
  gates.gates.forEach((g, gi) => {
    const d = samplesToGate(r, g.index);
    if (d < 12 || d > 110 || r.gatePicked === `${gi}:${lap}`) return;
    const offers = gateOffers(gi, lap);
    const prefs = BOT_PREFS[Math.min(2, Math.floor(rankOf(r) * 3))];
    let k = offers.indexOf(prefs.find((p) => offers.includes(p))!);
    if (Math.random() < 0.002) k = Math.floor(Math.random() * offers.length); // đôi khi đổi ý
    r.bot!.holdLane(GATE_LANES[k], 1.5);
  });
}

function updateGateHint() {
  let near = false;
  const lap = Math.max(0, player.lapsDone);
  gates.gates.forEach((g, gi) => {
    const d = samplesToGate(player, g.index);
    if (d > 8 && d < 110 && player.gatePicked !== `${gi}:${lap}`) near = true;
  });
  const show = near && state === 'racing' && player.finishTime === Infinity;
  elGateHint.classList.toggle('hidden', !show);
  if (show) {
    elGateHint.textContent = player.item || player.rollTime > 0
      ? '⚠ Dùng vật phẩm đang giữ trước để lấy món mới!'
      : '⬆ TRẠM VẬT PHẨM: lái vào làn có món bạn muốn';
  }
}

function updateItems(dt: number) {
  if (!isArena()) {
    gates.showLap(Math.max(0, player.lapsDone));
    gates.update(elapsed);
    updateGateHint();
    for (const r of bots) if (state === 'racing') botChooseLane(r);
  }
  for (const r of racers) {
    if (r.kind === 'remote') continue;
    if (r.rollTime > 0) {
      r.rollTime -= dt;
      if (r.rollTime <= 0) {
        r.item = r.pendingItem;
        r.pendingItem = null;
        r.botItemTimer = 1 + Math.random() * 3.5;
        if (r === player) audio.sfx('ready');
      }
    } else if ((r.kind === 'bot' || (r === player && autoPilot)) && r.item && state === 'racing' && !r.out && r.fallTime < 0) {
      r.botItemTimer -= dt;
      if (r.botItemTimer <= 0) useItem(r);
    }
    if ((r.kind === 'bot' || (r === player && autoPilot)) && state === 'racing' && !r.out && r.fallTime < 0 && r.finishTime === Infinity) {
      botSkill(r, dt);
    }
  }
  bananas.update(dt);
  activeBoxes().update(dt, elapsed);
}

// ------------------------------------------------------------------ còi & emoji
const elEmotePicker = $('emotePicker');
EMOTES.forEach((e, i) => {
  const b = document.createElement('button');
  b.textContent = e;
  b.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    input.press(`emote${i}`);
    elEmotePicker.classList.add('hidden');
  });
  elEmotePicker.appendChild(b);
});
$('btnEmote').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  elEmotePicker.classList.toggle('hidden');
});

function handleSocial() {
  if (input.consume('horn')) {
    audio.unlock();
    audio.horn(car.character.horn);
    if (mode === 'online') net.send({ t: 'emote', e: -1 });
  }
  for (let i = 0; i < EMOTES.length; i++) {
    if (input.consume(`emote${i}`)) {
      setEmote(player, EMOTES[i]);
      if (mode === 'online') net.send({ t: 'emote', e: i });
    }
  }
}

// ------------------------------------------------------------------ camera
let camHeading = 0;
const camTarget = new THREE.Vector3();

function cameraRig() {
  const portrait = innerHeight > innerWidth;
  return { dist: portrait ? 16 : 12.5, height: portrait ? 14 : 7.5 };
}

function snapCamera() {
  const { dist, height } = cameraRig();
  const fx = Math.sin(camHeading);
  const fz = Math.cos(camHeading);
  camera.position.set(car.pos.x - fx * dist, height + car.pos.y, car.pos.z - fz * dist);
  camTarget.set(car.pos.x + fx * 5, 1 + car.pos.y, car.pos.z + fz * 5);
  camera.lookAt(camTarget);
}

/** Xe camera đang theo: mình, hoặc người còn sống nếu mình đã bị loại */
function followed(): Racer {
  if (!player.out) return player;
  return racers.find((r) => !r.out && r.car.mesh.visible) ?? player;
}

function updateCamera(dt: number) {
  const car = followed().car;
  const rig = cameraRig();
  const zoom = 1 + (car.size - 1) * 0.55; // khổng lồ thì lùi camera ra xa
  const dist = rig.dist * zoom;
  const height = rig.height * zoom;
  // bám theo vị trí ĐÃ VẼ của xe (đã nội suy), không phải vị trí vật lý → camera không rung so với xe
  const vp = car.mesh.position;
  let diff = car.mesh.rotation.y - camHeading;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  camHeading += diff * Math.min(1, dt * 4);

  const fx = Math.sin(camHeading);
  const fz = Math.cos(camHeading);
  // lên cầu / bay thì camera đi theo độ cao (nhưng trễ hơn một chút cho có cảm giác bay)
  const desired = new THREE.Vector3(vp.x - fx * dist, height + Math.max(0, vp.y), vp.z - fz * dist);
  camera.position.lerp(desired, Math.min(1, dt * 8));
  if (car.bump > 0) {
    camera.position.x += (Math.random() - 0.5) * car.bump * 0.8;
    camera.position.y += (Math.random() - 0.5) * car.bump * 0.8;
  }
  camTarget.lerp(new THREE.Vector3(vp.x + fx * 5, 1 + Math.max(0, vp.y), vp.z + fz * 5), Math.min(1, dt * 10));
  camera.lookAt(camTarget);

  const targetFov = 62 + (car.boostTime > 0 ? 12 : 0) + Math.max(0, car.forwardSpeed) * 0.15;
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4);
  camera.updateProjectionMatrix();

  // Bóng đổ đi theo xe
  sun.position.set(car.pos.x + weather.sunOffset.x, weather.sunOffset.y + Math.max(0, car.pos.y), car.pos.z + weather.sunOffset.z);
  sun.target.position.copy(car.pos);

  audio.setListener(car, fx, fz);
}

// ------------------------------------------------------------------ effects + sound events
const rear: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
const driftColors = DRIFT_COLORS.map((c) => new THREE.Color(c));
const dustColor = new THREE.Color('#b48a5a');
const flameColor = new THREE.Color('#ffb347');
const tmp = new THREE.Vector3();

function updateEffects(dt: number) {
  for (const r of racers) {
    const c = r.car;
    r.voice.update(c, r.ctl.throttle);
    if (!c.mesh.visible) continue;
    // chỉ vẽ hạt cho xe ở gần camera (tiết kiệm cho điện thoại)
    const near = r === player || c.pos.distanceToSquared(car.pos) < 70 * 70;
    if (near) {
      c.rearWheelPositions(rear);
      const speed = Math.abs(c.forwardSpeed);
      if (c.drifting) {
        const col = driftColors[c.driftLevel];
        const n = c.driftLevel > 0 ? 3 : 1;
        for (const p of rear) for (let i = 0; i < n; i++) particles.emit(p, col, 4, 4, 0.35);
      }
      if (c.offroad && speed > 5) for (const p of rear) particles.emit(p, dustColor, 3, 3, 0.5);
      if (c.boostTime > 0) {
        tmp.set(0, 0.6, -2.6);
        c.mesh.localToWorld(tmp);
        particles.emit(tmp, flameColor, 2, 2, 0.25);
      }
    }

    if (c.boostFired) {
      if (r === player) {
        showMessage(['', 'TĂNG TỐC!', 'SIÊU TỐC!', 'TÊN LỬA!!'][c.boostFired], 700);
        audio.whoosh(c.boostFired);
      }
      c.boostFired = 0;
    }
    if (c.flipEvent > 0) {
      const fell = c.flipEvent === 2;
      if (r === player) {
        showMessage(fell ? 'RƠI RỒI! 🕳️' : 'LẬT XE! 🙃', 1200);
        if (fell) toast('Lối tắt một chiều: rơi khỏi cầu hoặc xuống hố là phải quay lại trước cửa vào!', 2800);
      } else if (r.kind === 'bot' && Math.random() < 0.4) setEmote(r, fell ? '😱' : '🙃');
      c.flipEvent = 0;
    }
    if (c.stunEvent > 0) {
      if (r === player) showMessage('BỊ TÔNG! 💫', 700);
      else if (r.kind === 'bot' && Math.random() < 0.3) setEmote(r, '😡');
      c.stunEvent = 0;
    }
    if (c.impact > 0) {
      audio.thud(c.impact, r.voice.loudnessFor(c));
      c.impact = 0;
    }
  }
  particles.update(dt);
}

/** Nhãn tên nổi trên đầu xe khác */
function updateLabels() {
  const car = followed().car;
  for (const r of racers) {
    const el = r.label;
    if (!el) continue;
    const d2 = r.car.pos.distanceToSquared(car.pos);
    tmp.set(r.car.mesh.position.x, 2.9, r.car.mesh.position.z).project(camera);
    if (!r.car.mesh.visible || tmp.z > 1 || d2 > 110 * 110) {
      el.style.display = 'none';
      continue;
    }
    const emo = r.emoteUntil > elapsed ? r.emote : '';
    if (r === player && !emo) {
      el.style.display = 'none';
      continue;
    }
    el.style.display = '';
    const c = r.car;
    const status = (c.slowTime > 0 ? '🧲' : '') + (c.reverseTime > 0 ? '💫' : '') + (c.shieldTime > 0 ? '🛡️' : '');
    (el.firstChild as HTMLElement).textContent = emo;
    (el.lastChild as HTMLElement).textContent = r === player ? '' : `${status}${displayName(r)}`;
    el.classList.toggle('emote-only', r === player);
    const x = (tmp.x * 0.5 + 0.5) * innerWidth;
    const y = (-tmp.y * 0.5 + 0.5) * innerHeight;
    el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    el.style.opacity = String(Math.max(0.35, 1 - Math.sqrt(d2) / 110));
  }
}

// ------------------------------------------------------------------ HUD
function updateHud() {
  if (isArena()) {
    elLap.textContent = `Còn ${aliveRacers().length}/${racers.length}`;
    if (player.out) elPos.textContent = '💀 Bị loại';
    else if (gameMode === 'sumo') {
      const lives = Math.max(0, player.lives);
      elPos.textContent = '❤️'.repeat(lives) + '🖤'.repeat(Math.max(0, SUMO_LIVES - lives)) + ` 💥${player.kos}`;
    } else {
      const h = bomb.holder ? racerById(bomb.holder) : null;
      elPos.textContent = !h ? '💣 ...' : h === player ? '💣 BẠN!' : `💣 ${displayName(h).slice(0, 10)}`;
    }
  } else {
    elLap.textContent = `Vòng ${Math.min(TOTAL_LAPS, Math.max(1, player.lapsDone + 1))}/${TOTAL_LAPS}`;
    elPos.textContent = `Hạng ${placeOf(player)}/${racers.length}`;
  }
  elTime.textContent = fmt(state === 'finished' ? player.finishTime : raceTime);
  const showPing = mode === 'online' && rttMeasured;
  elPing.classList.toggle('hidden', !showPing);
  if (showPing) {
    elPing.textContent = `📶 ${Math.round(myRtt)}ms`;
    elPing.style.color = myRtt < 80 ? '#7dff8a' : myRtt < 160 ? '#ffe14d' : '#ff6b6b';
  }
  elSpeed.textContent = String(Math.round(Math.abs(car.forwardSpeed) * 4));
  elDriftMeter.classList.toggle('on', car.drifting);
  if (car.drifting) {
    const lv = car.driftLevel;
    elDriftFill.style.width = `${Math.round(car.driftProgress * 100)}%`;
    elDriftFill.style.background = DRIFT_COLORS[Math.min(3, lv + 1)];
  }
  elWrong.classList.toggle('hidden', !(state === 'racing' && player.wrongWayTime > 1));
  const rolling = player.rollTime > 0;
  elItemIcon.textContent = rolling
    ? ITEM_INFO[ALL_ITEMS[Math.floor(elapsed * 14) % ALL_ITEMS.length]].emoji
    : player.item
      ? ITEM_INFO[player.item].emoji
      : '';
  elItemSlot.classList.toggle('rolling', rolling);
  elItemSlot.classList.toggle('ready', !rolling && !!player.item);
  elItemSlot.classList.toggle('empty', !rolling && !player.item);
  // ô kỹ năng: biểu tượng, đếm ngược hồi chiêu, sáng khi sẵn sàng / đang hiệu lực
  const skill = SKILLS[car.character.skill];
  const active = car.giantTime > 0 || car.ghostTime > 0 || car.ramTime > 0 || (car.character.skill === 'shield' && car.shieldTime > 0);
  elSkillIcon.textContent = skill.emoji;
  elSkillCd.textContent = car.skillCd > 0 ? String(Math.ceil(car.skillCd)) : '';
  elSkillSlot.style.setProperty('--cd', String(car.skillCd > 0 ? Math.min(1, car.skillCd / skill.cooldown) : 0));
  elSkillSlot.classList.toggle('ready', car.skillCd <= 0 && !active);
  elSkillSlot.classList.toggle('cooling', car.skillCd > 0);
  elSkillSlot.classList.toggle('active', active);
  drawMinimap();
}

// ------------------------------------------------------------------ loop
const idle: Controls = { steer: 0, throttle: 0, drift: false };
const clock = new THREE.Clock();
let acc = 0;
let elapsed = 0;
let sendTimer = 0;
let pingTimer = PING_INTERVAL; // đo ping ngay khi vào online
let resultsTimer = 0;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  elapsed += dt;
  input.update(dt);
  const garage = state === 'menu' || state === 'lobby';
  handleSocial();
  if (input.consume('item') && state === 'racing' && player.finishTime === Infinity && !player.out && player.fallTime < 0) useItem(player);
  if (input.consume('skill') && state === 'racing' && player.finishTime === Infinity && !player.out && player.fallTime < 0) useSkill(player);

  if (state === 'countdown') {
    countdown -= dt;
    const n = Math.ceil(countdown);
    if (n !== lastCount && n > 0) {
      lastCount = n;
      showMessage(String(n), 900);
      audio.beep(440, 0.25);
    }
    if (countdown <= 0) {
      state = 'racing';
      showMessage('CHẠY!', 800);
      audio.beep(880, 0.5);
      setTimeout(() => (elHelp.style.opacity = '0'), 4000);
    }
  } else if (state === 'racing' || state === 'finished') {
    raceTime += dt;
  }

  // Bot bắt kịp / nhường nhẹ để cuộc đua luôn sát nút
  if (mode === 'solo' && !isArena()) {
    const pp = progress(player);
    for (const r of bots) {
      if (r.bot) r.bot.skillAdjust = Math.max(-0.07, Math.min(0.07, ((pp - progress(r)) / track.count) * 0.25));
    }
  }

  // Xe người khác: nội suy từ dữ liệu mạng
  const now = performance.now();
  for (const r of remotes.values()) updateRemote(r, now);

  const running = state === 'racing' || state === 'finished';
  const local = garage ? [player] : racers.filter((r) => r.kind !== 'remote');
  const w = garage ? track : world();
  // Húc nhau: xe bị đâm bay xa; đua: nhẹ hơn
  const power = isArena() && !garage ? 1.55 : 0.85;
  const recoil = isArena() && !garage ? 0.22 : 0.12;
  if (!garage && gameMode === 'sumo' && state === 'racing') {
    arena.updateShrink(raceTime);
    if (arena.shrinking && !shrinkWarned) {
      shrinkWarned = true;
      toast('⚠ Sàn đang thu nhỏ dần!', 2500);
    }
  }
  // Bom: người cầm bom chạy nhanh hơn để đuổi kịp người khác
  if (!garage && isArena()) {
    for (const r of local) r.car.speedScale = 0.62 * (gameMode === 'bomb' && idOf(r) === bomb.holder ? 1.18 : 1);
  }
  acc += dt;
  while (acc >= STEP) {
    for (const r of local) r.car.savePrev();
    for (const r of local) {
      if (r.out) continue;
      if (r.fallTime >= 0) {
        updateFall(r, STEP);
        continue;
      }
      // Sau khi về đích, xe người chơi trôi tự do
      const ctl = !running ? idle : r === player && r.finishTime < Infinity ? idle : r.ctl;
      if (running && state === 'racing') {
        if (isArena()) arenaBot(r);
        else r.bot?.update(STEP, r.car, track);
      }
      r.car.update(STEP, ctl, w);
      if (running) {
        if (!isArena()) checkLap(r);
        itemCollisions(r);
        if (gameMode === 'sumo' && state === 'racing' && arena.isOff(r.car.pos)) startFall(r);
      }
    }
    if (!garage) {
      for (let i = 0; i < racers.length; i++) {
        for (let j = i + 1; j < racers.length; j++) {
          const a = racers[i];
          const b = racers[j];
          if (a.out || b.out || a.fallTime >= 0 || b.fallTime >= 0) continue;
          if (a.kind === 'remote' && b.kind === 'remote') continue;
          noteContact(a, b);
          if (b.kind === 'remote') sendBump(b, collideCars(a.car, b.car, true, power, recoil));
          else if (a.kind === 'remote') sendBump(a, collideCars(b.car, a.car, true, power, recoil));
          else collideCars(a.car, b.car, false, power, recoil);
        }
      }
    }
    acc -= STEP;
  }
  // xe mô phỏng trên máy này: vẽ nội suy giữa 2 bước vật lý; xe người khác đã được nội suy theo mạng
  const alpha = acc / STEP;
  for (const r of racers) r.car.renderAlpha = r.kind === 'remote' ? 1 : alpha;
  if (garage) player.car.renderAlpha = alpha;
  if (!garage && isArena()) {
    updateBombSolo(now);
    checkBombPass(now);
    updateBombVisual(now);
    if (soloEndAt && elapsed >= soloEndAt) {
      soloEndAt = 0;
      endArena();
    }
  }

  // Gửi vị trí của mình cho người khác
  if (mode === 'online' && !garage && net.connected) {
    sendTimer += dt;
    if (sendTimer >= SEND_INTERVAL) {
      // trừ đi thay vì đặt về 0 để giữ đúng 20 gói/giây (khung hình 60fps không chia hết 50ms)
      sendTimer = Math.min(sendTimer - SEND_INTERVAL, SEND_INTERVAL);
      net.send({ t: 'state', s: [...car.netState(player.ctl.throttle, player.lapsDone), player.lives, Math.round(car.pos.y * 10) / 10, Math.round(car.stunTime * 100) / 100, Math.round(car.flipTime * 100) / 100, Math.round(car.giantTime * 100) / 100, Math.round(car.ghostTime * 100) / 100, Math.round(performance.now()), Math.round(myRtt)] });
    }
  }
  if (mode === 'online' && net.connected) {
    pingTimer += dt;
    if (pingTimer >= PING_INTERVAL) {
      pingTimer = 0;
      net.send({ t: 'ping', c: performance.now() });
    }
  }

  updateGhost(dt, garage);
  for (const r of garage ? [player] : racers) r.car.updateVisual(dt, elapsed);
  if (ghostCar.mesh.visible) ghostCar.updateVisual(dt, elapsed);
  if (garage) updateSelectCamera(dt);
  else {
    updateCamera(dt);
    updateHud();
  }
  if (!garage) updateItems(dt);
  weather.update(dt, camera);
  updateEffects(dt);
  snow.points.visible = track.def.theme === 'snow' && (garage || !isArena());
  if (snow.points.visible) snow.update(dt, camera.position, elapsed);
  updateLabels();
  if (state === 'finished' && (resultsTimer += dt) > 0.4) {
    resultsTimer = 0;
    renderResults();
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

selectTrack(params.get('map') ?? store.get(TRACK_KEY) ?? TRACKS[0].id);
// cổng debug cho test tự động (chỉ đọc trạng thái)
(window as any).__dbg = { racers: () => racers, bananas, stats, bomb, arena };
if (autoPilot) {
  startSolo();
}
else openMenu();
if (params.get('room')) toast(`Bạn được mời vào phòng ${params.get('room')} — chọn tay đua rồi bấm VÀO`, 4000);
requestAnimationFrame(frame);
