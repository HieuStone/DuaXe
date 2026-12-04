import type { ClientMsg, RoomSummary, ServerMsg } from './protocol';

/** Cổng mặc định của server game (server/index.ts) */
const GAME_PORT = 2567;

/**
 * Kết nối WebSocket tới server game.
 * Thử lần lượt:
 *  1. cùng địa chỉ với trang web, đường dẫn /ws (npm run dev qua proxy của Vite, hoặc npm start)
 *  2. thẳng tới cổng 2567 trên cùng máy (khi trang được mở bằng Live Server, vite preview...)
 */
export class NetClient {
  private ws: WebSocket | null = null;
  private goodUrl: string | null = null;
  onMessage: (m: ServerMsg) => void = () => {};
  onClose: () => void = () => {};

  get connected() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private candidates(): string[] {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const host = location.hostname || 'localhost';
    const list: string[] = [];
    if (this.goodUrl) list.push(this.goodUrl);
    if (location.host) list.push(`${proto}://${location.host}/ws`);
    list.push(`${proto}://${host}:${GAME_PORT}/ws`);
    return [...new Set(list)];
  }

  private open(url: string, timeoutMs: number): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch (e) {
        reject(e);
        return;
      }
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('timeout'));
      }, timeoutMs);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve(ws);
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('connect failed'));
      };
    });
  }

  async connect(): Promise<void> {
    if (this.connected) return;
    let lastErr: unknown = null;
    for (const url of this.candidates()) {
      try {
        const ws = await this.open(url, 3500);
        this.goodUrl = url;
        this.attach(ws);
        return;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr ?? new Error('connect failed');
  }

  /** Danh sách phòng đang mở (thử cùng địa chỉ trang web, rồi tới cổng 2567) */
  async listRooms(): Promise<RoomSummary[]> {
    const host = location.hostname || 'localhost';
    const urls = [...new Set([...(location.host ? ['/api/rooms'] : []), `${location.protocol === 'https:' ? 'https' : 'http'}://${host}:${GAME_PORT}/api/rooms`])];
    for (const url of urls) {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 3500);
        const res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
        clearTimeout(timer);
        const data = await res.json();
        if (Array.isArray(data)) return data as RoomSummary[];
      } catch {
        /* thử địa chỉ tiếp theo */
      }
    }
    throw new Error('rooms failed');
  }

  /** Kiểm tra server có đang chạy không (mở rồi đóng ngay) */
  async probe(): Promise<boolean> {
    if (this.connected) return true;
    for (const url of this.candidates()) {
      try {
        const ws = await this.open(url, 2500);
        this.goodUrl = url;
        ws.close();
        return true;
      } catch {
        /* thử địa chỉ tiếp theo */
      }
    }
    return false;
  }

  private attach(ws: WebSocket) {
    this.ws = ws;
    ws.onmessage = (e) => {
      let m: ServerMsg;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      this.onMessage(m);
    };
    ws.onerror = null;
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.onClose();
    };
  }

  send(m: ClientMsg) {
    if (this.connected) this.ws!.send(JSON.stringify(m));
  }

  close() {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}
