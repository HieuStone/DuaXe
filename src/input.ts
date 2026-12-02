/** Đang gõ chữ trong ô nhập (tên, mã phòng) → không coi là phím điều khiển */
export const isTyping = (e: Event) => e.target instanceof HTMLInputElement;

export interface Controls {
  /** -1..1, dương = rẽ trái */
  steer: number;
  /** -1..1, dương = ga, âm = phanh/lùi */
  throttle: number;
  drift: boolean;
}

/** Gộp bàn phím (PC) và nút cảm ứng (điện thoại) thành một bộ điều khiển. */
export class Input implements Controls {
  steer = 0;
  throttle = 0;
  drift = false;

  private keys = new Set<string>();
  /** Sự kiện bấm 1 lần: 'item', 'skill', 'horn', 'emote0'..'emote5' */
  private pressed = new Set<string>();
  private touch = { left: false, right: false, gas: false, brake: false, drift: false };

  constructor(public touchMode: boolean) {
    const gameKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
    window.addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      if (gameKeys.includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        if (e.code === 'KeyE' || e.code === 'Enter') this.pressed.add('item');
        if (e.code === 'KeyH') this.pressed.add('horn');
        if (e.code === 'KeyQ') this.pressed.add('skill');
        const m = /^Digit([1-6])$/.exec(e.code);
        if (m) this.pressed.add(`emote${Number(m[1]) - 1}`);
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('contextmenu', (e) => e.preventDefault());

    this.bindSteerPad();
    this.bindGas();
    this.bindButton('btnBrake', 'brake');
    this.bindButton('btnDrift', 'drift');
    this.bindTap('itemSlot', 'item');
    this.bindTap('btnHorn', 'horn');
    this.bindTap('skillSlot', 'skill');
    // Chặn cử chỉ nhấn-giữ (rung + menu) của hệ điều hành trên các nút điều khiển
    for (const id of ['steerPad', 'btnBrake', 'btnDrift', 'itemSlot', 'skillSlot', 'btnHorn', 'btnEmote', 'emotePicker']) {
      document.getElementById(id)?.addEventListener('touchstart', (e) => {
        if (e.cancelable) e.preventDefault();
      }, { passive: false });
    }
  }

  /** Nút bấm 1 lần (dùng vật phẩm, còi...) */
  bindTap(id: string, event: string) {
    const el = document.getElementById(id);
    el?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.pressed.add(event);
    });
  }

  press(event: string) {
    this.pressed.add(event);
  }

  consume(event: string): boolean {
    return this.pressed.delete(event);
  }

  /** Vùng lái: có thể trượt ngón tay qua lại giữa trái/phải mà không cần nhấc lên. */
  private bindSteerPad() {
    const pad = document.getElementById('steerPad')!;
    const leftEl = document.getElementById('padLeft')!;
    const rightEl = document.getElementById('padRight')!;
    let active: number | null = null;

    const apply = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      this.touch.left = x < 0.5;
      this.touch.right = x >= 0.5;
      leftEl.classList.toggle('pressed', this.touch.left);
      rightEl.classList.toggle('pressed', this.touch.right);
    };
    const release = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      active = null;
      this.touch.left = this.touch.right = false;
      leftEl.classList.remove('pressed');
      rightEl.classList.remove('pressed');
    };

    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      active = e.pointerId;
      pad.setPointerCapture(e.pointerId);
      apply(e);
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId === active) apply(e);
    });
    pad.addEventListener('pointerup', release);
    pad.addEventListener('pointercancel', release);
  }

  /** Giữ ga tự động: giữ nút GA 1 giây thì khoá ga; chạm lại nút GA để bỏ khoá */
  static readonly GAS_LOCK_MS = 1000;
  gasLocked = false;
  /** main.ts gắn vào để hiện thông báo khi khoá / bỏ khoá */
  onGasLock: (locked: boolean) => void = () => {};
  private gasEl: HTMLElement | null = null;
  private gasTimer = 0;
  private gasHolding = false;

  /**
   * Trên điện thoại dùng touch events (chặn cử chỉ nhấn-giữ của hệ điều hành — nếu không,
   * khoảng 0.5s trình duyệt sẽ rung + huỷ lần chạm, làm mất bộ đếm giữ ga).
   * Chuột (PC) dùng pointer events.
   */
  private bindGas() {
    const el = document.getElementById('btnGas');
    if (!el) return;
    this.gasEl = el;
    let skipUp = false;

    const down = () => {
      if (this.gasLocked) {
        // đang khoá → chạm lại để bỏ giữ
        this.unlockGas(true);
        skipUp = true;
        return;
      }
      if (this.gasHolding) return;
      this.gasHolding = true;
      skipUp = false;
      this.touch.gas = true;
      el.classList.add('pressed', 'charging');
      clearTimeout(this.gasTimer);
      this.gasTimer = window.setTimeout(() => {
        if (!this.gasHolding) return;
        this.gasLocked = true;
        el.classList.remove('charging');
        el.classList.add('locked');
        navigator.vibrate?.(60);
        this.onGasLock(true);
      }, Input.GAS_LOCK_MS);
    };
    const up = () => {
      if (skipUp) {
        skipUp = false;
        return;
      }
      if (!this.gasHolding) return;
      this.gasHolding = false;
      clearTimeout(this.gasTimer);
      el.classList.remove('charging');
      if (this.gasLocked) return; // đã khoá: nhấc tay vẫn giữ ga
      this.touch.gas = false;
      el.classList.remove('pressed');
    };

    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      down();
    }, { passive: false });
    el.addEventListener('touchend', (e) => {
      e.preventDefault();
      if (e.targetTouches.length === 0) up();
    }, { passive: false });
    el.addEventListener('touchcancel', () => up());
    // chuột (PC); cảm ứng đã xử lý bằng touch events ở trên
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      down();
    });
    el.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'touch') up();
    });
  }

  /** Bỏ khoá ga (chạm lại nút GA, hoặc khi bắt đầu cuộc đua mới / về menu) */
  unlockGas(byUser = false) {
    const was = this.gasLocked;
    clearTimeout(this.gasTimer);
    this.gasLocked = false;
    this.gasHolding = false;
    this.touch.gas = false;
    this.gasEl?.classList.remove('pressed', 'charging', 'locked');
    if (was && byUser) this.onGasLock(false);
  }

  private bindButton(id: string, key: 'gas' | 'brake' | 'drift') {
    const el = document.getElementById(id)!;
    const off = () => {
      this.touch[key] = false;
      el.classList.remove('pressed');
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      this.touch[key] = true;
      el.classList.add('pressed');
      // bấm LÙI cũng bỏ khoá ga
      if (key === 'brake' && this.gasLocked) this.unlockGas(true);
    });
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
  }

  update(dt: number) {
    const k = this.keys;
    const t = this.touch;
    const left = k.has('ArrowLeft') || k.has('KeyA') || t.left;
    const right = k.has('ArrowRight') || k.has('KeyD') || t.right;
    const up = k.has('ArrowUp') || k.has('KeyW');
    const down = k.has('ArrowDown') || k.has('KeyS') || t.brake;

    const target = (left ? 1 : 0) - (right ? 1 : 0);
    // Đánh lái mượt thay vì giật 0 → 1
    this.steer += (target - this.steer) * Math.min(1, dt * 10);
    if (Math.abs(this.steer) < 0.01) this.steer = 0;

    // Ga / lùi: phím ↑↓ (PC) hoặc nút ▲ GA / ▼ LÙI (điện thoại)
    this.throttle = (up || t.gas ? 1 : 0) - (down ? 1 : 0);

    this.drift = k.has('Space') || k.has('ShiftLeft') || t.drift;
  }

}
