// Reklam qaydaları: tam ekran reklamın tezliyi, mükafatlı reklamın gündəlik limiti, test ID-ləri
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowInterstitial, shouldPrepareInterstitial, underDailyLimit, createAdMobAdapter } from '../www/js/services/ads.js';
import { ADS } from '../www/js/ads-config.js';
import { rewards } from '../www/js/services/rewards.js';

const cfg = { graceGames: 5, everyGames: 3, minGapSec: 180, afterRewardSec: 90 };
const T = 10_000_000;

test('tam ekran reklam: yeni oyunçuya yox, hər 3 oyundan biri, aralarında ən azı 3 dəq', () => {
  assert.equal(shouldShowInterstitial({ games: 4, sinceLast: 4 }, T, cfg), false, 'ilk oyunlar');
  assert.equal(shouldShowInterstitial({ games: 6, sinceLast: 2 }, T, cfg), false, 'hər 3 oyundan biri');
  assert.equal(shouldShowInterstitial({ games: 6, sinceLast: 3 }, T, cfg), true);
  assert.equal(shouldShowInterstitial({ games: 9, sinceLast: 3, lastAt: T - 60_000 }, T, cfg), false, '3 dəqiqə keçməyib');
  assert.equal(shouldShowInterstitial({ games: 9, sinceLast: 3, lastAt: T - 200_000 }, T, cfg), true);
  assert.equal(shouldShowInterstitial({ games: 9, sinceLast: 3, lastRewardAt: T - 30_000 }, T, cfg), false, 'mükafatlı reklamdan dərhal sonra yox');
});

test('mükafatlı reklamın gündəlik limiti; yeni gün sıfırlanır', () => {
  const lim = { free_booster: 2 };
  assert.equal(underDailyLimit({ day: '2026-01-01', counts: { free_booster: 1 } }, 'free_booster', '2026-01-01', lim), true);
  assert.equal(underDailyLimit({ day: '2026-01-01', counts: { free_booster: 2 } }, 'free_booster', '2026-01-01', lim), false);
  assert.equal(underDailyLimit({ day: '2026-01-01', counts: { free_booster: 2 } }, 'free_booster', '2026-01-02', lim), true);
  assert.equal(underDailyLimit({ day: '2026-01-01', counts: {} }, 'revive', '2026-01-01', lim), true, 'limitsiz yer');
});

test('reklam ID-ləri düzgün formatdadır; vebdə reklam yoxdur', () => {
  for (const p of ['android', 'ios']) for (const k of ['rewarded', 'interstitial']) assert.match(ADS[p][k], /^ca-app-pub-\d{16}\/\d{10}$/, `${p}.${k}`);
  assert.equal(rewards.ads.isAvailable('revive'), false);
});

test('Google-un TEST ID-ləri işlənirsə testing rejimi açıqdır (real reklama klik riski olmasın)', () => {
  const usesTest = Object.values(ADS.android).concat(Object.values(ADS.ios)).some((id) => id.startsWith('ca-app-pub-3940256099942544/'));
  if (usesTest) assert.equal(ADS.testing, true);
});

test('tam ekran reklam yalnız bu oyundan sonra göstəriləcəksə yüklənir', () => {
  assert.equal(shouldPrepareInterstitial({ games: 5, sinceLast: 1 }, T, cfg), false, 'növbəti oyunda da göstərilməyəcək');
  assert.equal(shouldPrepareInterstitial({ games: 5, sinceLast: 2 }, T, cfg), true);
  assert.equal(shouldPrepareInterstitial({ games: 5, sinceLast: 2, lastAt: T - 60_000 }, T, cfg), false);
});

test('oyun gedərkən reklam işi getmir: nə SDK, nə yükləmə, nə təkrar cəhd', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T });
  t.after(() => mock.timers.reset());
  const calls = [];
  let fail = false;
  let playing = true;
  const plugin = {
    addListener() {},
    initialize: async () => calls.push('init'),
    requestConsentInfo: async () => ({ canRequestAds: true }),
    prepareRewardVideoAd: async () => {
      calls.push('reward');
      if (fail) throw new Error('no fill');
    },
    prepareInterstitial: async () => calls.push('inter'),
    showRewardVideoAd: async () => {
      throw new Error('bağlandı');
    },
  };
  const tick = async (ms) => {
    mock.timers.tick(ms);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  const ads = createAdMobAdapter({ Plugins: { AdMob: plugin }, getPlatform: () => 'android' }, { isPlaying: () => playing });
  ads.init();
  for (let i = 0; i < 30; i++) await tick(2000);
  assert.deepEqual(calls, [], 'bir dəqiqəlik oyunda heç nə');
  playing = false; // menyu
  await tick(2000);
  assert.deepEqual(calls, ['init'], 'menyuda yalnız SDK');
  assert.equal(ads.isAvailable('revive'), true, 'düymə görünür');
  ads.prepare({ ended: true }); // oyun bitdi
  await tick(0);
  assert.deepEqual(calls, ['init', 'reward'], 'yeni oyunçuya tam ekran reklam yüklənmir');
  assert.equal(ads.isLoaded(), true);
  ads.prepare();
  await tick(0);
  assert.equal(calls.length, 2, 'hazır reklam təkrar yüklənmir');
  // oyunçu reklamı işlətdi və oyuna qayıtdı
  playing = true;
  await ads.show('revive');
  for (let i = 0; i < 10; i++) await tick(2000);
  assert.equal(calls.length, 2, 'oyun vaxtı yenidən yüklənmir');
  // internet yoxdur: təkrar cəhd də oyunun bitməsini gözləyir
  playing = false;
  fail = true;
  ads.prepare();
  await tick(0);
  assert.equal(calls.length, 3);
  playing = true;
  for (let i = 0; i < 60; i++) await tick(2000);
  assert.equal(calls.length, 3);
  playing = false;
  await tick(2000);
  assert.equal(calls.length, 4);
});
