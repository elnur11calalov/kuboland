// Sürət nəzarətçisi: oyun telefonun gücünə uyğunlaşır ki, fiqur barmaqdan geri qalmasın.
//  • 3 pillə: 2 — tam, 1 — orta, 0 — yüngül. Kadrlar gecikirsə, pillə bir-bir aşağı düşür
//    (uzun oyunda telefon qızıb yavaşlayanda da işləyir). Eyni oyunda geri qalxmır — görünüş "titrəməsin".
//  • Nəticə yadda qalır: növbəti açılışda oyun dərhal düzgün pillədən başlayır, bir gün sonra bir pillə yuxarı yoxlanır.
//  • Barmaq fiqur apararkən ağır iş (yaddaşa yazma, uğur yoxlaması, bulud) gözləyir — whenIdle().
import { storage } from './storage.js';

const KEY = 'kuboland.perf.v1';
const DAY = 864e5;

export const TIERS = [
  { dpr: 1.5, quality: 0.5, particles: 120 },
  { dpr: 1.75, quality: 0.5, particles: 260 },
  { dpr: 2, quality: 1, particles: 800 },
];
const TOP = TIERS.length - 1;

const WINDOW = 40; // neçə kadrdan bir ölçülür (60 kadr/san-də ~0,7 san)
const WINDOW_MS = 900; // yavaş telefonda 40 kadr gözlənilmir
const CAP = 60; // ms — tək uzun fasilə (məs. bildiriş gəldi) bütün ölçünü pozmasın
const VERY_SLOW = 40; // ms — bir ölçü kifayətdir, ikincisi gözlənilmir
const SLOW_AVG = 22; // ms — orta kadr bundan uzundursa (45 kadr/san-dən az), telefon çatdırmır
const LATE = 30; // ms — belə kadr gözlə görünən "ilişmə"dir
const LATE_SHARE = 0.25;
const LATE_TOUCH = 45; // ms — toxunuş oyuna bundan gec çatırsa, növbə yığılıb

export function guessTier(mem, cores) {
  if (mem && mem <= 2) return 0;
  if (mem && mem <= 4 && cores && cores <= 4) return 1;
  return TOP;
}

// Yaddaşdakı nəticədən başlanğıc pillə
export function startTier(saved, guess, now = Date.now()) {
  if (!saved || !(saved.tier >= 0 && saved.tier <= TOP)) return guess;
  const old = !(now - saved.at < DAY);
  return Math.min(TOP, old ? saved.tier + 1 : saved.tier);
}

const pct = (arr, q) => {
  if (!arr.length) return 0;
  const a = [...arr].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(a.length * q))];
};

export class Governor {
  constructor({ mode = 'auto', tier = TOP, onChange = null } = {}) {
    this.mode = mode;
    this.auto = tier;
    this.onChange = onChange;
    this.frames = [];
    this.touches = [];
    this.skip = 0;
    this.sum = 0;
    this.bad = 0; // ardıcıl yavaş ölçülər: pillə ikincidə düşür
    // sazlama göstəricisi üçün son ölçülər
    this.logF = [];
    this.logT = [];
    this.want = null; // gözləyən keçid (barmaq fiqur aparmırkən tətbiq olunur)
  }

  get tier() {
    return this.mode === 'high' ? TOP : this.mode === 'fast' ? 0 : this.auto;
  }

  // Telefon çətinlik çəkir: aşağı pillədədir və ya son ölçü yavaş çıxıb
  get strained() {
    return this.tier < TOP || this.bad > 0;
  }

  setMode(mode) {
    this.mode = mode === 'high' || mode === 'fast' ? mode : 'auto';
    this.want = null;
    this.bad = 0;
    this._reset();
    if (this.onChange) this.onChange(this.tier, 'mode');
  }

  _reset(skip = 8) {
    this.sum = 0;
    this.frames.length = 0;
    this.touches.length = 0;
    this.skip = skip;
  }

  // Ardıcıl iki kadr arasındakı vaxt (ms). Fasilədən sonrakı ilk kadr verilmir.
  frame(ms) {
    if (!(ms > 0) || ms > 400) return;
    this.logF.push(ms);
    if (this.logF.length > 600) this.logF.shift();
    if (this.skip > 0) {
      this.skip--;
      return;
    }
    this.frames.push(ms);
    this.sum += Math.min(CAP, ms);
    if (this.frames.length >= WINDOW || (this.sum > WINDOW_MS && this.frames.length >= 12)) this._judge();
  }

  // Toxunuşun yaşı: barmaq tərpənəndən oyun onu görənə qədər (ms)
  touch(ms) {
    if (!(ms >= 0) || ms > 1000) return;
    this.logT.push(ms);
    if (this.logT.length > 600) this.logT.shift();
    if (!this.skip) this.touches.push(ms);
  }

  _judge() {
    const f = this.frames;
    const avg = this.sum / f.length;
    const late = f.filter((x) => x > LATE).length / f.length;
    const slow = avg > SLOW_AVG || late > LATE_SHARE || (this.touches.length > 15 && pct(this.touches, 0.5) > LATE_TOUCH);
    this._reset(0);
    this.bad = slow ? this.bad + 1 : 0;
    if (this.mode === 'auto' && this.auto > 0 && (this.bad >= 2 || avg > VERY_SLOW)) this.want = this.auto - 1;
  }

  // Gözləyən keçidi tətbiq et (sürükləmə vaxtı çağırılmır — kətan yenidən qurulanda kadr itər)
  apply(now = Date.now()) {
    if (this.want === null) return false;
    this.auto = this.want;
    this.want = null;
    this.bad = 0;
    this._reset();
    storage.set(KEY, { tier: this.auto, at: now });
    if (this.onChange) this.onChange(this.tier, 'auto');
    return true;
  }

  report() {
    const f = this.logF;
    return {
      tier: this.tier,
      mode: this.mode,
      fps: f.length ? Math.round(1000 / (f.reduce((a, b) => a + b, 0) / f.length)) : 0,
      p95: Math.round(pct(f, 0.95)),
      late: f.length ? Math.round((100 * f.filter((x) => x > LATE).length) / f.length) : 0,
      touch: Math.round(pct(this.logT, 0.5)),
      touch95: Math.round(pct(this.logT, 0.95)),
      n: f.length,
    };
  }
}

export function createGovernor(mode) {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  return new Governor({ mode, tier: startTier(storage.get(KEY), guessTier(nav.deviceMemory, nav.hardwareConcurrency)) });
}

// ─── Sürükləmə vaxtı ağır işi gözlət ───
let dragging = false;
export function setDragging(v) {
  dragging = !!v;
}
export function whenIdle(fn, max = 4000) {
  const t0 = performance.now();
  const tick = () => {
    if (dragging && performance.now() - t0 < max) setTimeout(tick, 120);
    else fn();
  };
  tick();
}

// Növbəti kadr çəkiləndən dərhal sonra (səs, titrəşim): əvvəl hərəkət, sonra qalanı
export function afterFrame(fn) {
  requestAnimationFrame(() => setTimeout(fn, 0));
}
