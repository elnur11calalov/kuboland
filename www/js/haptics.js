// Titrəşim (haptik). Androiddə öz plaqinimiz (DevicePlugin.java): bütün naxış BİR çağırışla gedir, cavab gözlənilmir.
// Əvvəl hər partlayışda telefonun sisteminə 3-4 ayrı çağırış gedirdi — zəif telefonda hərəsi kadrı ləngidirdi.
// iOS-da Capacitor Haptics, brauzerdə navigator.vibrate.
let enabled = true;
let plugin = null;
let queue = [];

// Zərbənin uzunluğu (ms) və gücü (1–255)
const FORCE = { LIGHT: [50, 110], MEDIUM: [43, 180], HEAVY: [60, 255] };
const SHORT = { LIGHT: 8, MEDIUM: 16, HEAVY: 28 }; // brauzerdə güc tənzimlənmir — uzunluqla fərqlənir

// [[zərbə, başlama vaxtı], ...] → { t: uzunluqlar, a: güclər }. Üst-üstə düşəndə güclüsü qalır.
export function waveform(steps) {
  const segs = steps.map(([s, at]) => [at, at + FORCE[s][0], FORCE[s][1]]);
  const cuts = [...new Set(segs.flatMap(([a, b]) => [a, b]).concat(0))].sort((a, b) => a - b);
  const t = [];
  const a = [];
  for (let i = 1; i < cuts.length; i++) {
    const amp = Math.max(0, ...segs.filter(([x, y]) => x <= cuts[i - 1] && y >= cuts[i]).map((s) => s[2]));
    if (a.length && a[a.length - 1] === amp) t[t.length - 1] += cuts[i] - cuts[i - 1];
    else {
      t.push(cuts[i] - cuts[i - 1]);
      a.push(amp);
    }
  }
  return { t, a };
}

function getPlugin() {
  if (plugin !== null) return plugin;
  plugin = false;
  try {
    const C = window.Capacitor;
    if (C && C.isNativePlatform && C.isNativePlatform()) {
      const P = C.Plugins || {};
      if (P.KubolandDevice && P.KubolandDevice.vibrate) plugin = (steps) => P.KubolandDevice.vibrate(waveform(steps));
      else {
        const H = P.Haptics || (C.registerPlugin && C.registerPlugin('Haptics'));
        if (H) plugin = (steps) => steps.forEach(([style, at]) => setTimeout(() => H.impact({ style }).catch(() => {}), at));
      }
    }
  } catch {
    plugin = false;
  }
  return plugin;
}

function browser(steps) {
  try {
    // Brauzer istifadəçi toxunmadan titrəməyə icazə vermir (konsolda xəta yazmasın)
    if (!navigator.vibrate || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
    const pattern = [];
    let t = 0;
    for (const [style, at] of steps) {
      if (pattern.length) pattern.push(Math.max(10, at - t));
      pattern.push(SHORT[style]);
      t = Math.max(t, at) + SHORT[style];
    }
    navigator.vibrate(pattern);
  } catch {
    /* dəstəklənmir */
  }
}

// Eyni anda gələn titrəşimlər (qoyma + partlayış + seriya) bir naxışda birləşir
function play(...steps) {
  if (!enabled) return;
  queue.push(...steps);
  if (queue.length > steps.length) return;
  setTimeout(() => {
    const all = queue.sort((a, b) => a[1] - b[1]);
    queue = [];
    (getPlugin() || browser)(all);
  }, 0);
}

export const haptics = {
  setEnabled(v) {
    enabled = v;
  },
  light: () => play(['LIGHT', 0]),
  select: () => play(['LIGHT', 0]),
  medium: () => play(['MEDIUM', 0]),
  heavy: () => play(['HEAVY', 0]),
  clear(lines) {
    if (lines >= 3) play(['HEAVY', 0], ['MEDIUM', 70], ['HEAVY', 150]);
    else if (lines === 2) play(['HEAVY', 0], ['MEDIUM', 80]);
    else play(['HEAVY', 0]);
  },
  combo(n) {
    const k = Math.min(4, 1 + Math.floor(n / 2));
    play(...Array.from({ length: k }, (_, i) => [i === k - 1 ? 'HEAVY' : 'LIGHT', 200 + i * 60]));
  },
  success: () => play(['MEDIUM', 0], ['HEAVY', 90], ['MEDIUM', 180]),
  bomb: () => play(['HEAVY', 0], ['HEAVY', 60], ['MEDIUM', 140], ['LIGHT', 220]),
  gameOver: () => play(['MEDIUM', 0], ['MEDIUM', 160], ['HEAVY', 330]),
};
