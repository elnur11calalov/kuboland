// Sürət: fiqur barmaqdan geri qalmasın — pillə qərarı, hədəf xana, gözləyən iş
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Governor, TIERS, guessTier, startTier, setMoving, whenIdle } from '../www/js/perf.js';
import { Renderer } from '../www/js/renderer.js';
import { waveform } from '../www/js/haptics.js';
import { nearestFit } from '../www/js/board.js';
import { SHAPE_BY_ID } from '../www/js/config.js';

const run = (g, ms, n) => {
  for (let i = 0; i < n; i++) g.frame(ms);
};

test('hamar oyunda (60 və 120 kadr/san) pillə dəyişmir', () => {
  for (const ms of [8.3, 11.1, 16.7]) {
    const g = new Governor();
    run(g, ms, 600);
    assert.equal(g.apply(), false);
    assert.equal(g.tier, 2);
  }
  // tək-tük ilişmə (yeni fiqurlar, səs) pilləni salmır
  const g = new Governor();
  for (let i = 0; i < 600; i++) g.frame(i % 12 ? 16.7 : 40);
  assert.equal(g.apply(), false);
});

test('yavaş telefonda pillə bir-bir düşür, sıfırdan aşağı getmir', () => {
  const g = new Governor();
  const seen = [];
  g.onChange = (t) => seen.push(t);
  for (let k = 0; k < 6; k++) {
    run(g, 34, 120);
    g.apply();
  }
  assert.deepEqual(seen, [1, 0]);
  assert.equal(g.tier, 0);
});

test('kadrlar sürətli, amma toxunuş gec çatırsa — yenə yavaş sayılır', () => {
  const g = new Governor();
  for (let i = 0; i < 120; i++) {
    g.touch(70);
    g.frame(16.7);
  }
  assert.equal(g.apply(), true);
  assert.equal(g.tier, 1);
});

test('bir uzun fasilə (bildiriş, reklam) pilləni salmır, çox yavaş telefon tez tutulur', () => {
  const g = new Governor();
  for (let i = 0; i < 400; i++) g.frame(i === 100 ? 350 : 16.7);
  assert.equal(g.apply(), false);
  assert.equal(g.strained, false);
  const s = new Governor();
  run(s, 80, 20); // ~1,6 san
  assert.equal(s.strained, true);
  assert.equal(s.apply(), true);
});

test('oyunçunun seçimi avtomatikdən üstündür', () => {
  const g = new Governor({ mode: 'high', tier: 0 });
  assert.equal(g.tier, 2);
  run(g, 60, 200);
  assert.equal(g.apply(), false);
  g.setMode('fast');
  assert.equal(g.tier, 0);
  g.setMode('nese');
  assert.equal(g.mode, 'auto');
});

test('başlanğıc pilləsi: zəif cihaz, yaddaş, bir gün sonra yenidən yoxlama', () => {
  assert.equal(guessTier(2, 8), 0);
  assert.equal(guessTier(4, 4), 1);
  assert.equal(guessTier(4, 8), 2);
  assert.equal(guessTier(undefined, undefined), 2);
  const now = 1e12;
  assert.equal(startTier({ tier: 0, at: now - 1000 }, 2, now), 0);
  assert.equal(startTier({ tier: 0, at: now - 2 * 864e5 }, 2, now), 1);
  assert.equal(startTier({ tier: 2, at: 0 }, 2, now), 2);
  assert.equal(startTier({ tier: 'x' }, 1, now), 1);
  assert.equal(startTier(null, 1, now), 1);
});

test('hədəf xana: ən yaxın uyğun yer, sərhəddə titrəmir', () => {
  const rows = new Uint8Array(8);
  const sh = SHAPE_BY_ID.o2;
  assert.deepEqual(nearestFit(rows, sh, 2.1, 3.9), { x: 2, y: 4 });
  assert.equal(nearestFit(rows, sh, -2, 3), null);
  // hədəf (2,4)-dür; barmaq sərhədi azca keçir (buraxanda sürüşmə) — hədəf qalır
  assert.deepEqual(nearestFit(rows, sh, 2.55, 4, { x: 2, y: 4 }), { x: 2, y: 4 });
  // qəsdən qonşu xanaya aparılıb — hədəf dəyişir
  assert.deepEqual(nearestFit(rows, sh, 2.7, 4, { x: 2, y: 4 }), { x: 3, y: 4 });
  // əvvəlki hədəf artıq doludursa, ona yapışmır
  rows[4] = 1 << 2;
  assert.deepEqual(nearestFit(rows, sh, 2.55, 4, { x: 2, y: 4 }), { x: 3, y: 4 });
});

test('hərəkət vaxtı ağır iş gözləyir, dayananda işləyir', async () => {
  let n = 0;
  whenIdle(() => n++);
  assert.equal(n, 1, 'boş vaxt dərhal işləyir');
  setMoving(true);
  whenIdle(() => n++);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(n, 1);
  setMoving(false);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(n, 2);
  // sonsuz gözləmir: məlumat itməsin
  setMoving(true);
  whenIdle(() => n++, 150);
  await new Promise((r) => setTimeout(r, 400));
  setMoving(false);
  assert.equal(n, 3);
});

test('sürəti pozan köhnə səhvlər qayıtmasın', () => {
  const read = (f) => readFileSync(new URL('../www/' + f, import.meta.url), 'utf8');
  assert.match(read('css/style.css'), /\.screen\.off \{\s*display: none !important/, 'görünməyən ekran söndürülür');
  assert.doesNotMatch(read('js/ui.js'), /documentElement\.style\.setProperty\('--heat'/, 'seriya kök elementə yazılmır');
  assert.doesNotMatch(read('js/renderer.js'), /g\.drag\)\s*this\.drawDrag/, 'fiqur böyük kətanda çəkilmir');
  assert.equal(TIERS.length, 3);
});

test('partlayışdan sonra çəkiliş dövrü dayanır (telefon boş yerə qızmır)', () => {
  // 1.10.10-da: qoyulan blok həmin gedişdə partlayanda "sıçrama" animasiyası heç vaxt bitmirdi,
  // oyun ilk partlayışdan sonra bütün ekranı saniyədə 60 dəfə fasiləsiz çəkirdi
  const r = new Renderer();
  r.ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  r.theme = { accent: '#fff', style: 'gem', colors: ['#f00'] };
  r.L = { boardX: 0, boardY: 0, cell: 40, B: 320, pad: 6, trayCell: 20 };
  r.boardImage = () => ({ img: null, x: 0, y: 0, size: 1 });
  r.block = () => ({ img: null, pad: 0 });
  const pop = new Float32Array(64);
  pop[3] = 100; // blok partlayıb, xana boşdur
  pop[9] = 100; // blok yerindədir
  const colors = new Uint8Array(64);
  colors[9] = 1;
  const g = { fx: { pop }, board: { colors }, combo: 0, state: 'play', overStart: 0 };
  r.drawBoardLayer(g, 150);
  assert.equal(pop[3], 0, 'boş xananın animasiyası dərhal bitir');
  assert.ok(pop[9] > 0, 'yerində olan blok sıçrayır');
  r.drawBoardLayer(g, 1000);
  assert.ok(pop.every((v) => v === 0), 'heç bir animasiya asılı qalmır');
});

test('titrəşim: bir hadisə — bir naxış, üst-üstə düşəndə güclüsü qalır', () => {
  assert.deepEqual(waveform([['LIGHT', 0]]), { t: [50], a: [110] });
  // qoyma (orta) + partlayış (güclü) eyni anda
  assert.deepEqual(waveform([['MEDIUM', 0], ['HEAVY', 0]]), { t: [60], a: [255] });
  // fasilə 0 güclə yazılır
  assert.deepEqual(waveform([['HEAVY', 0], ['MEDIUM', 80]]), { t: [60, 20, 43], a: [255, 0, 180] });
  // seriya gecikmə ilə başlayır
  assert.deepEqual(waveform([['LIGHT', 200]]), { t: [200, 50], a: [0, 110] });
});

test('hesabat: ən uzun kadrlar və səbəbi', () => {
  const g = new Governor({ mode: 'high' });
  g.mark('clear2');
  g.frame(120);
  for (let i = 0; i < 10; i++) g.frame(40 + i);
  g.frame(16);
  const { worst, p50 } = g.report();
  assert.equal(worst.length, 6);
  assert.match(worst[0], /^120 clear2\+\d+$/);
  assert.ok(p50 > 30);
});
