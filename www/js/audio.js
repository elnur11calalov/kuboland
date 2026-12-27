// Səs mühərriki: hazır buferləri çalır. Səslər synth.js-də sintez olunur, amma oyun gedərkən yox —
// boş vaxtda bir dəfə buferə yazılır. Əvvəl hər partlayışda onlarla osilyator qurulurdu: zəif telefonda
// bu, həm əsas axını (kadr itirdi), həm də səs axınını yükləyirdi.
import { PACKS, Synth, Studio, canBake, SFX_LEVEL, MUSIC_LEVEL } from './synth.js';
import { idle, whenIdle } from './perf.js';

export const PACK_IDS = Object.keys(PACKS);

const SEMI = (n) => Math.pow(2, n / 12);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CLEAR_STEP = 2; // seriyanın hər pilləsi tonu 2 yarımton qaldırır (synth.js: clear)
const COMBOS = [1, 3, 5, 7, 9]; // bu pillələr hazırlanır, aradakılar yaxınının tonu dəyişdirilərək çalınır
const BAKE_WAIT = 20000; // hərəkət gedərkən səs hazırlanmır, ən çoxu 20 san gözləyir
const LIMIT = { full: 20e6, lite: 9e6 }; // hazır səslərin yaddaşda tutduğu yer (bayt)
const nearest = (v) => COMBOS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

// Hər səs üçün: secs — ən uzun müddət, plan(...) → hansı bufer (args) və hansı sürətlə (rate) çalınsın
const jitter = () => 1 + (Math.random() - 0.5) * 0.08;
const fixed = () => ({ args: [], rate: 1 });
const SOUNDS = {
  click: { secs: 0.12, plan: fixed },
  pick: { secs: 1.6, plan: fixed },
  tick: { secs: 0.1, plan: () => ({ args: [], rate: jitter() }) },
  // böyük fiqur — daha tox səs
  place: { secs: 1.6, plan: (size = 4) => ({ args: [4], rate: ((200 - Math.min(size, 9) * 8) / 168) ** 0.7 * jitter() }) },
  invalid: { secs: 0.3, plan: fixed },
  clear: {
    secs: 4.2,
    plan(lines, combo) {
      const c = clamp(combo, 1, 10);
      const base = nearest(c);
      return { args: [clamp(lines, 1, 5), base], rate: SEMI((c - base) * CLEAR_STEP) };
    },
  },
  combo: {
    secs: 3.8,
    plan(n) {
      const c = clamp(n, 1, 12);
      const base = nearest(c);
      return { args: [base], rate: SEMI(c - base) };
    },
  },
  perfect: { secs: 4, plan: fixed },
  record: { secs: 4, plan: fixed },
  coin: { secs: 2.4, plan: fixed },
  reward: { secs: 3.4, plan: fixed },
  bomb: { secs: 1, plan: fixed },
  whoosh: { secs: 2, plan: fixed },
  undo: { secs: 0.5, plan: fixed },
  gameOver: { secs: 3.6, plan: fixed },
  levelUp: { secs: 3.8, plan: fixed },
};
// Oyun başlayanda birinci lazım olanlar
const FIRST = [['pick'], ['place', 4], ['tick'], ['clear', 1, 1], ['clear', 2, 1], ['click'], ['invalid'], ['clear', 1, 3], ['combo', 3], ['clear', 2, 3], ['coin'], ['clear', 3, 1], ['gameOver'], ['whoosh'], ['reward']];

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.sfxOn = true;
    this.musicOn = true;
    this.musicVolume = 0.5;
    this.packId = 'prism';
    this._music = null;
    this._lastTick = 0;
    this.bank = new Map(); // açar → { buf, size }; köhnə istifadə olunan əvvəldədir
    this.jobs = new Map(); // növbədəki və hazırlanan səslər: açar → { p, make }
    this._baking = false;
    this.lite = false;
  }

  get pack() {
    return PACKS[this.packId];
  }

  get _musicLevel() {
    return MUSIC_LEVEL * this.musicVolume * 2;
  }

  // Səs paketini dəyiş: oyun səsləri dərhal, fon musiqisi növbəti xanədən yeni üslubda
  setPack(id) {
    const next = PACKS[id] ? id : 'prism';
    if (next === this.packId) return;
    this.packId = next;
    // növbədəki köhnə paketin səsləri artıq lazım deyil
    for (const [k, j] of this.jobs) if (!j.live && !j.keep) this._drop(k);
    for (const k of this.bank.keys()) if (k.includes('/bar')) this.bank.delete(k);
    this.prepare();
    if (this._music) {
      this._endMusic();
      this._startMusic();
    }
  }

  // Əsas səsləri boş vaxtda hazırla (tətbiq açılanda və paket dəyişəndə)
  prepare() {
    if (!this.sfxOn) return;
    for (const [name, ...a] of FIRST) this._want(this.packId, name, SOUNDS[name].plan(...a).args);
  }

  // Paketin qısa nümunəsi (seçim ekranında "Dinlə")
  async preview(id) {
    if (!this.ctx) this.unlock();
    if (!this.ctx || !this.sfxOn) return;
    const pack = PACKS[id] ? id : 'prism';
    const turn = (this._prev = (this._prev || 0) + 1);
    const parts = [['place', [4], 0], ['clear', [2, 1], 0.26, SEMI(CLEAR_STEP)], ['combo', [3], 0.9]];
    const bufs = await Promise.all(parts.map(([name, args]) => this._want(pack, name, args, true)));
    if (turn !== this._prev || !this._can()) return; // artıq başqa paket dinlənilir
    const t = this.ctx.currentTime + 0.02;
    parts.forEach(([, , at, rate = 1], i) => bufs[i] && this._fire(bufs[i], this.sfx, t + at, rate));
  }

  // İlk toxunuşda çağırılmalıdır (brauzer siyasəti)
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      this._build();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (this.musicOn) this._startMusic();
  }

  _build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.sfxOn ? SFX_LEVEL : 0;
    this.sfx.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0;
    this.musicBus.connect(this.master);
  }

  // Yüngül pillə (perf.js): buferlər daha yığcam hazırlanır (mono, aşağı tezlik)
  setLite(on) {
    this.lite = !!on;
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  setSfx(on) {
    this.sfxOn = on;
    if (on) this.prepare();
    if (this.ctx) this.sfx.gain.setTargetAtTime(on ? SFX_LEVEL : 0, this.ctx.currentTime, 0.02);
  }

  setMusic(on) {
    this.musicOn = on;
    if (!this.ctx) return;
    if (on) this._startMusic();
    else this._stopMusic();
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  _can() {
    return this.ctx && this.sfxOn && this.ctx.state === 'running';
  }

  // ─── Çalma ───
  _fire(buf, bus, when = 0, rate = 1) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    if (rate !== 1) s.playbackRate.value = rate;
    s.connect(bus);
    s.start(when);
  }

  _play(name, a) {
    if (!this._can()) return;
    if (name === 'tick') {
      const now = this.ctx.currentTime;
      if (now - this._lastTick < 0.045) return;
      this._lastTick = now;
    }
    const { args, rate } = SOUNDS[name].plan(...a);
    const buf = this._ready(this.packId, name, args);
    if (buf) this._fire(buf, this.sfx, 0, rate);
    else {
      // Hələ hazır deyil: bu dəfə birbaşa sintez olunur (əks-sədasız), növbəti dəfəyə hazırlanır
      this._want(this.packId, name, args, true);
      this._live(name, a);
    }
    // Seriya davam etsə, növbəti pillənin səsləri hazır olsun
    if (name === 'clear') {
      const [lines, combo] = args;
      const up = nearest(clamp(combo + 2, 1, 9));
      for (const l of [1, 2, lines]) this._want(this.packId, 'clear', [clamp(l, 1, 5), up]);
      this._want(this.packId, 'combo', [up]);
    }
  }

  _live(name, a) {
    const s = (this._synth ||= new Synth(this.pack));
    s.pack = this.pack;
    s.ctx = this.ctx;
    if (!s.sfx) {
      s.sfx = this.ctx.createGain();
      s.sfx.connect(this.sfx);
      s.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = s.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    s.sfx.gain.value = this.pack.sfxGain || 1;
    s[name](...a);
  }

  // ─── Hazırlama növbəsi ───
  _ready(pack, name, args) {
    const key = `${pack}/${name}/${args}`;
    const hit = this.bank.get(key);
    if (!hit) return null;
    this.bank.delete(key); // ən son istifadə olunan sona keçir
    this.bank.set(key, hit);
    return hit.buf;
  }

  // Bufer hazırdırsa qaytarır, yoxsa növbəyə qoyur. urgent — növbənin əvvəlinə. Promise<AudioBuffer|null>
  _want(pack, name, args, urgent = false) {
    const key = `${pack}/${name}/${args}`;
    const hit = this._ready(pack, name, args);
    if (hit) return Promise.resolve(hit);
    if (!canBake()) return Promise.resolve(null);
    let job = this.jobs.get(key);
    if (!job) {
      job = { pack: PACKS[pack], name, args, keep: pack !== this.packId };
      job.p = new Promise((r) => (job.done = r));
      this.jobs.set(key, job);
    }
    job.urgent = job.urgent || urgent;
    this._bake();
    return job.p;
  }

  _drop(key) {
    const j = this.jobs.get(key);
    this.jobs.delete(key);
    if (j) j.done(null);
  }

  // Bir-bir, boş vaxtda. Notların qurulması kiçik addımlara bölünür, hesablama isə brauzerin öz axınında gedir
  _bake() {
    if (this._baking || !this.jobs.size) return;
    this._baking = true;
    let key = null;
    for (const [k, j] of this.jobs)
      if (key === null || (j.urgent && !this.jobs.get(key).urgent)) key = k;
    const job = this.jobs.get(key);
    job.live = true;
    const end = (buf) => {
      this.jobs.delete(key);
      if (buf) this._store(key, buf);
      job.done(buf);
      this._baking = false;
      setTimeout(() => this._bake(), 60);
    };
    const start = () => {
      let studio;
      let steps;
      try {
        const music = job.name === 'bar' || job.name === 'lead';
        const M = job.pack.music;
        const len = M.bar || 16;
        const secs = job.name === 'bar' ? (len * 30) / M.bpm + 2.8 : job.name === 'lead' ? 4.4 : SOUNDS[job.name].secs;
        studio = new Studio(job.pack, { secs, music, rate: music || this.lite ? 24000 : 32000, channels: this.lite ? 1 : 2 });
        steps =
          job.name === 'bar'
            ? Array.from({ length: len }, (_, i) => () => studio.backing(job.args[0], i))
            : [() => studio[job.name](...job.args)];
      } catch {
        return end(null); // brauzer bu tezliyi dəstəkləmir: səs birbaşa sintez olunur
      }
      const next = () => {
        try {
          if (steps.length) {
            steps.shift()();
            whenIdle(() => idle(next), BAKE_WAIT);
          } else studio.render().then(end, () => end(null));
        } catch (e) {
          console.error(e);
          end(null);
        }
      };
      idle(next);
    };
    // çalan funksiyanın içində yox, sonra: səs düyməsinə basılan kadr uzanmasın
    setTimeout(() => whenIdle(start, BAKE_WAIT), 0);
  }

  _store(key, buf) {
    this.bank.set(key, { buf, size: buf.length * buf.numberOfChannels * 4 });
    let total = 0;
    for (const v of this.bank.values()) total += v.size;
    const max = this.lite ? LIMIT.lite : LIMIT.full;
    for (const [k, v] of this.bank) {
      if (total <= max) break;
      if (k.startsWith(this.packId + '/bar')) continue; // çalınan musiqi qalır
      this.bank.delete(k);
      total -= v.size;
    }
  }

  // ─── Fon musiqisi (generativ; üslubu səs paketindən gəlir) ───
  // Müşayiət xanə-xanə hazır buferlərdən, melodiya isə təsadüfi seçilən hazır notlardan qurulur
  _startMusic() {
    if (!this.ctx || this._music) return;
    const ctx = this.ctx;
    this.musicBus.gain.cancelScheduledValues(ctx.currentTime);
    this.musicBus.gain.setTargetAtTime(this._musicLevel, ctx.currentTime, 1.2);
    const pack = this.packId;
    const M = this.pack.music;
    const eighth = 60 / M.bpm / 2;
    const BAR = M.bar || 16;
    const bars = M.chords.length;
    const state = { next: ctx.currentTime + 0.1, step: 0, mel: 3, rest: 0 };
    const schedule = () => {
      if (ctx.state !== 'running') return;
      // arxa planda gecikmə olarsa, buraxılmış notları çalma (səs partlayışı olmasın)
      if (state.next < ctx.currentTime - 0.05) state.next = ctx.currentTime + 0.05;
      while (state.next < ctx.currentTime + 0.6) {
        const inBar = state.step % BAR;
        if (inBar === 0) {
          const bar = Math.floor(state.step / BAR) % bars;
          const buf = this._ready(pack, 'bar', [bar]);
          this._want(pack, 'bar', [bar]);
          if (!buf) return; // hazır olanda başlayır
          this._fire(buf, this.musicBus, state.next);
          this._want(pack, 'bar', [(bar + 1) % bars]);
        }
        if (state.rest > 0) state.rest--;
        else if (Math.random() < (inBar % 4 === 0 ? M.prob[0] : M.prob[1])) {
          state.mel = clamp(state.mel + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)], 0, M.melody.length - 1);
          const buf = this._ready(pack, 'lead', [state.mel]);
          if (buf) this._fire(buf, this.musicBus, state.next);
          else this._want(pack, 'lead', [state.mel]);
          if (Math.random() < 0.3) state.rest = 2;
        }
        state.next += eighth;
        state.step++;
      }
    };
    this._music = setInterval(schedule, 200);
    schedule();
  }

  _endMusic() {
    clearInterval(this._music);
    this._music = null;
  }

  _stopMusic() {
    if (this._music) this._endMusic();
    if (!this.ctx) return;
    this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
  }
}

// audio.click(), audio.place(ölçü), audio.clear(xətt, seriya) … — hər səs hazır buferdən çalınır
for (const name of Object.keys(SOUNDS))
  AudioEngine.prototype[name] = function (...a) {
    this._play(name, a);
  };

export const audio = new AudioEngine();
