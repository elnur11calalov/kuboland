// Oyun səhnəsinin qatları. Hər qat ayrı kətandır və yalnız özü dəyişəndə yenidən çəkilir:
//  • lövhə — fiqur qoyulanda, hədəf xana dəyişəndə
//  • səbət — yeni fiqurlar gələndə, fiqur götürüləndə
//  • effekt — partlayış hissəcikləri; iş olmayanda tam gizlidir
// Əvvəl hamısı bir ekran boyda kətanda idi: bir hissəcik uçanda belə bütün ekran yenidən çəkilib
// GPU-ya ötürülürdü — zəif telefonda partlayış və yeni fiqur anında oyun donurdu.
import { ease } from './renderer.js';

export const BOARD = 1;
export const TRAY = 2;
export const FX = 4;
export const ALL = BOARD | TRAY | FX;

export class Layer {
  constructor(root, cls) {
    this.el = document.createElement('canvas');
    this.el.className = 'ly ' + cls;
    this.el.setAttribute('aria-hidden', 'true');
    root.appendChild(this.el);
    this.ctx = this.el.getContext('2d');
    this.shown = true;
  }

  // Ekrandakı düzbucaqlı (CSS px) və dəqiqlik (dpr)
  place(x, y, w, h, d) {
    this.x = Math.floor(x);
    this.y = Math.floor(y);
    this.d = d;
    const pw = Math.ceil((x + w - this.x) * d);
    const ph = Math.ceil((y + h - this.y) * d);
    this.el.width = pw;
    this.el.height = ph;
    const s = this.el.style;
    s.left = this.x + 'px';
    s.top = this.y + 'px';
    s.width = pw / d + 'px';
    s.height = ph / d + 'px';
  }

  // Təmiz kətan; koordinatlar ekranla eynidir (çəkən kod qatın yerini bilməli deyil)
  begin() {
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, this.el.width, this.el.height);
    c.setTransform(this.d, 0, 0, this.d, -this.x * this.d, -this.y * this.d);
    this.show(true);
    return c;
  }

  show(on) {
    if (this.shown === on) return;
    this.shown = on;
    this.el.style.visibility = on ? '' : 'hidden';
  }
}

// ─── Uçan yazılar ("+100", "Seriya x3") ───
// Hər yazı kiçik elementdir; hərəkəti brauzerin kompozitoru aparır (transform/opacity) —
// oyun kodu hər kadr heç nə etmir, ona görə telefon məşğul olsa da axıcı qalır.
const POOL = 8;
const IN = [0, 0.03, 0.06, 0.09, 0.12, 0.15, 0.18];

export class FloatTexts {
  constructor(root) {
    this.root = root;
    this.items = [];
    this.next = 0;
  }

  show(sp, x, y, { delay = 0, dur = 1100, rise = 50 } = {}) {
    let it = this.items.find((i) => !i.anim);
    if (!it && this.items.length < POOL) {
      const el = document.createElement('canvas');
      el.className = 'ft';
      el.setAttribute('aria-hidden', 'true');
      this.root.appendChild(el);
      it = { el, anim: null };
      this.items.push(it);
    }
    if (!it) {
      it = this.items[this.next++ % POOL]; // hamısı məşğuldur — ən köhnəsi əvəz olunur
      it.anim.cancel();
    }
    const { el } = it;
    if (!el.animate) return;
    if (it.sp !== sp) {
      it.sp = sp;
      el.width = sp.img.width;
      el.height = sp.img.height;
      el.style.width = sp.w + 'px';
      el.style.height = sp.h + 'px';
      el.getContext('2d').drawImage(sp.img, 0, 0);
    }
    const at = (dy, s) => `translate3d(${(x - sp.w / 2).toFixed(1)}px,${(y - sp.h / 2 + dy).toFixed(1)}px,0) scale(${s.toFixed(3)})`;
    const keys = IN.map((p) => ({ offset: p, opacity: 1, transform: at(-p * rise * 0.25, ease.outBack(p / 0.18)) }));
    keys.push({ offset: 0.6, opacity: 1, transform: at(-0.15 * rise, 1) }, { offset: 1, opacity: 0, transform: at(-rise, 1.08) });
    el.style.visibility = 'visible';
    const anim = el.animate(keys, { duration: dur, delay, fill: 'both' });
    it.anim = anim;
    const done = () => {
      if (it.anim !== anim) return;
      it.anim = null;
      el.style.visibility = 'hidden';
    };
    anim.onfinish = done;
    anim.oncancel = done;
  }

  clear() {
    for (const it of this.items) if (it.anim) it.anim.cancel();
  }
}

// Silkələnmə: bütün səhnə bir yerdə tərpənir, heç nə yenidən çəkilmir
export function shake(root, mag, dur) {
  if (!root.animate) return;
  const n = Math.max(4, Math.round(dur / 32));
  const keys = [];
  for (let i = 0; i <= n; i++) {
    const k = (1 - i / n) ** 2 * mag;
    keys.push({ transform: `translate3d(${((Math.random() * 2 - 1) * k).toFixed(1)}px,${((Math.random() * 2 - 1) * k).toFixed(1)}px,0)` });
  }
  root.animate(keys, { duration: dur });
}
