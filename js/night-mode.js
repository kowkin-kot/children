// Ночной режим «для одной руки» + режим мягкого ночника со Screen Wake Lock

import { store, computeHereAndNowMetrics, getCurrentCaregiverName } from './state.js';
import { escapeHtml, formatMinutesHuman, formatClockHHMM, lockScrollForOverlay, unlockScrollForOverlay, triggerHaptic, showToast } from './utils.js';
import {
  setFeedingSubtype,
  setFeedingFirstBreast,
  getNextRecommendedBreast,
  toggleTimer,
  addQuickCareLog
} from './tabs/journal.js';

let isNightModeOpen = false;
let nightDimLevel = 0; // 0 = стандартный тёплый, 1 = приглушённый, 2 = ультра-тёмный
let nightModeDismissedManually = false;

// Состояние встроенного ночника
let isNightLightOpen = false;
let nightLightWarmth = 'amber'; // 'red' | 'amber' | 'candle'
let nightLightBrightness = 65; // 20..100
let wakeLockPreferred = true;
let wakeLockSentinel = null;
let wakeLockActive = false;

async function acquireWakeLock() {
  if (!wakeLockPreferred || !isNightModeOpen || !isNightLightOpen) return false;
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || !navigator.wakeLock?.request) {
    wakeLockActive = false;
    return false;
  }
  try {
    if (wakeLockSentinel) return true;
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockActive = true;
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
      wakeLockActive = false;
      if (isNightModeOpen && isNightLightOpen) {
        renderNightMode();
      }
    });
    return true;
  } catch (_) {
    wakeLockSentinel = null;
    wakeLockActive = false;
    return false;
  }
}

async function releaseWakeLock() {
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  wakeLockActive = false;
  if (sentinel && typeof sentinel.release === 'function') {
    try {
      await sentinel.release();
    } catch (_) {}
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isNightModeOpen && isNightLightOpen && wakeLockPreferred) {
      acquireWakeLock().then(() => renderNightMode());
    }
  });
}

export function isAutoNightHours(date = new Date()) {
  const h = date.getHours();
  return h >= 23 || h < 6;
}

export function resetNightModeDismissal() {
  nightModeDismissedManually = false;
}

export function maybeAutoOpenNightMode({ forceOnLaunch = false, now = new Date() } = {}) {
  if (!store.currentAccountLogin) return false;
  const inNightWindow = isAutoNightHours(now);
  if (!inNightWindow) {
    nightModeDismissedManually = false;
    return false;
  }
  if (!store.appState?.autoNightAfter23) return false;
  if (forceOnLaunch) {
    nightModeDismissedManually = false;
  }
  if (isNightModeOpen || nightModeDismissedManually) return false;
  openNightMode();
  return true;
}

function formatElapsedTimer(startTs) {
  const sec = Math.max(0, Math.floor((Date.now() - startTs) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function openNightMode() {
  isNightModeOpen = true;
  const overlay = document.getElementById('night-mode-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.classList.add('flex');
  }
  lockScrollForOverlay('night-mode-overlay');
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', '#070302');
  triggerHaptic('medium');
  renderNightMode();
}

export function closeNightMode() {
  isNightModeOpen = false;
  isNightLightOpen = false;
  nightModeDismissedManually = true;
  releaseWakeLock();
  const overlay = document.getElementById('night-mode-overlay');
  if (overlay) {
    overlay.classList.add('hidden');
    overlay.classList.remove('flex');
  }
  unlockScrollForOverlay('night-mode-overlay');
  const isDark = document.documentElement.classList.contains('dark');
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', isDark ? '#020617' : '#FDFBF7');
}

export function toggleNightLightScreen() {
  isNightLightOpen = !isNightLightOpen;
  triggerHaptic('soft');
  if (isNightLightOpen && wakeLockPreferred) {
    acquireWakeLock().then(() => renderNightMode());
  } else {
    releaseWakeLock();
  }
  renderNightMode();
}

export function setNightLightWarmth(tone) {
  nightLightWarmth = ['red', 'amber', 'candle'].includes(tone) ? tone : 'amber';
  triggerHaptic('soft');
  renderNightMode();
}

export function setNightLightBrightness(val) {
  const num = Number(val);
  nightLightBrightness = Number.isFinite(num) ? Math.max(20, Math.min(100, Math.round(num))) : 65;
  renderNightMode();
}

export function toggleNightLightWakeLock() {
  wakeLockPreferred = !wakeLockPreferred;
  if (wakeLockPreferred && isNightLightOpen) {
    acquireWakeLock().then((ok) => {
      if (!ok) {
        showToast('Экран может гаснуть сам (браузер не поддерживает блокировку сна)');
      }
      renderNightMode();
    });
  } else {
    releaseWakeLock();
    renderNightMode();
  }
}

export function cycleNightDimLevel() {
  nightDimLevel = (nightDimLevel + 1) % 3;
  renderNightMode();
}

export function nightSelectFeedingSubtype(sub) {
  const nextSub = (store.appState?.breastfeedingEnded && ['left', 'right', 'both'].includes(sub))
    ? 'bottle'
    : sub;
  setFeedingSubtype(nextSub);
  renderNightMode();
}

export function nightSelectFirstBreast(side) {
  setFeedingFirstBreast(side);
  renderNightMode();
}

export function nightToggleTimer(kind) {
  toggleTimer(kind);
  renderNightMode();
}

export function nightQuickCare(type, title) {
  addQuickCareLog(type, title);
  renderNightMode();
}

export function updateNightModeClock() {
  if (!isNightModeOpen) return;
  const now = Date.now();
  const clockEl = document.getElementById('night-mode-clock');
  if (clockEl) clockEl.textContent = formatClockHHMM(now);

  const feedTimer = store.appState.timers?.feeding;
  const sleepTimer = store.appState.timers?.sleep;

  const feedClock = document.getElementById('night-feed-timer-text');
  if (feedClock) {
    feedClock.textContent = feedTimer?.active && feedTimer.startTime
      ? formatElapsedTimer(feedTimer.startTime)
      : '';
  }
  const sleepClock = document.getElementById('night-sleep-timer-text');
  if (sleepClock) {
    sleepClock.textContent = sleepTimer?.active && sleepTimer.startTime
      ? formatElapsedTimer(sleepTimer.startTime)
      : '';
  }
}

function getNightLightGradientStyle() {
  const alpha = (0.28 + (nightLightBrightness / 100) * 0.68).toFixed(2);
  if (nightLightWarmth === 'red') {
    return `background: radial-gradient(circle at 50% 38%, rgba(215, 58, 28, ${alpha}) 0%, rgba(128, 20, 10, ${alpha}) 62%, rgba(44, 7, 4, 0.96) 100%);`;
  }
  if (nightLightWarmth === 'candle') {
    return `background: radial-gradient(circle at 50% 38%, rgba(255, 210, 152, ${alpha}) 0%, rgba(219, 134, 62, ${alpha}) 62%, rgba(72, 34, 12, 0.95) 100%);`;
  }
  return `background: radial-gradient(circle at 50% 38%, rgba(244, 154, 62, ${alpha}) 0%, rgba(168, 72, 18, ${alpha}) 62%, rgba(56, 20, 6, 0.96) 100%);`;
}

export function renderNightMode() {
  if (!isNightModeOpen) return;
  const overlay = document.getElementById('night-mode-overlay');
  if (!overlay) return;

  if (isNightLightOpen) {
    const wakeSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
    const toneBtn = (key, label) => {
      const active = nightLightWarmth === key;
      return `
        <button type="button" onclick="setNightLightWarmth('${key}')" class="flex-1 min-h-[42px] px-2.5 py-2 rounded-xl border text-xs font-bold transition ${
          active
            ? 'bg-white/25 border-white/60 text-white shadow-sm'
            : 'bg-black/25 border-white/15 text-white/75 hover:bg-black/35'
        }">${label}</button>
      `;
    };

    overlay.innerHTML = `
      <div class="w-full flex-1 flex flex-col justify-between px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))]" style="${getNightLightGradientStyle()}">
        <div class="w-full max-w-md mx-auto flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span id="night-mode-clock" class="font-mono font-bold text-2xl tracking-wider text-white/90 tabular-nums">${formatClockHHMM(Date.now())}</span>
            <span class="px-2.5 py-1 rounded-lg bg-black/25 border border-white/15 text-[11px] font-bold text-white/85">Ночник ${nightLightBrightness}%</span>
          </div>
          <button type="button" onclick="toggleNightLightScreen()" class="min-h-[40px] px-3.5 py-2 rounded-xl bg-black/30 border border-white/25 text-xs font-bold text-white active:scale-95 transition">
            К таймерам
          </button>
        </div>

        <div class="w-full max-w-md mx-auto text-center space-y-1.5 my-auto px-4 pointer-events-none">
          <div class="text-sm font-bold text-white/80">Мягкий свет без лишнего синего спектра</div>
          <div class="text-xs text-white/60">Удобно переодеть малыша или проверить бутылочку, не включая верхний свет</div>
        </div>

        <div class="w-full max-w-md mx-auto rounded-3xl bg-black/35 backdrop-blur-md border border-white/15 p-4 space-y-3.5">
          <div class="space-y-1.5">
            <div class="flex items-center justify-between text-xs font-bold text-white/90 tabular-nums">
              <span>Яркость ночника</span>
              <span>${nightLightBrightness}%</span>
            </div>
            <input type="range" min="20" max="100" step="5" value="${nightLightBrightness}" oninput="setNightLightBrightness(this.value)" class="w-full accent-amber-300 cursor-pointer" />
          </div>

          <div class="grid grid-cols-3 gap-2">
            ${toneBtn('red', 'Красный')}
            ${toneBtn('amber', 'Янтарный')}
            ${toneBtn('candle', 'Свеча')}
          </div>

          <div class="flex items-center gap-2">
            <button type="button" onclick="toggleNightLightWakeLock()" class="flex-1 min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition ${
              wakeLockPreferred
                ? 'bg-white/20 border-white/40 text-white'
                : 'bg-black/25 border-white/15 text-white/70'
            }">
              ${wakeLockPreferred ? (wakeLockActive ? 'Экран не гаснет (активно)' : (wakeSupported ? 'Не гасить экран (вкл.)' : 'Не гасить экран (недоступно)')) : 'Автоблокировка экрана (вкл.)'}
            </button>
            <button type="button" onclick="closeNightMode()" class="min-h-[44px] px-4 py-2 rounded-xl bg-black/40 border border-white/20 text-xs font-bold text-white/90 active:scale-95 transition">
              Выйти
            </button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  const appState = store.appState;
  const bfEnded = Boolean(appState.breastfeedingEnded);
  const feedTimer = appState.timers?.feeding || { active: false, subtype: bfEnded ? 'bottle' : 'left', firstBreast: 'left' };
  const sleepTimer = appState.timers?.sleep || { active: false, sleepType: 'night' };
  const rawSub = ['left', 'right', 'both', 'bottle'].includes(feedTimer.subtype) ? feedTimer.subtype : (bfEnded ? 'bottle' : 'left');
  const feedSub = (bfEnded && !feedTimer.active) ? 'bottle' : rawSub;
  const firstBreast = feedTimer.firstBreast === 'right' ? 'right' : 'left';
  const metrics = computeHereAndNowMetrics();
  const caregiver = getCurrentCaregiverName();

  // Определяем прошлую и рекомендуемую грудь
  const lastBreast = !bfEnded
    ? (appState.journalLogs || []).find(
        l => l.type === 'feeding' && (l.subtype === 'left' || l.subtype === 'right' || l.subtype === 'both')
      )
    : null;
  const recommendedBreast = !bfEnded ? getNextRecommendedBreast(appState) : null;
  const lastBreastLabel = lastBreast
    ? (lastBreast.subtype === 'both'
      ? (lastBreast.firstBreast === 'right' ? 'обе (с правой)' : 'обе (с левой)')
      : (lastBreast.subtype === 'left' ? 'левая' : 'правая'))
    : '';
  const lastBreastText = bfEnded
    ? 'Смесь, вода или ночной перекус'
    : lastBreast
      ? `Прошлая: ${lastBreastLabel} (${formatClockHHMM(lastBreast.startTime)})`
      : 'Начните с любой груди';

  const dimOpacityCls = nightDimLevel === 2 ? 'opacity-45' : nightDimLevel === 1 ? 'opacity-70' : 'opacity-100';
  const dimLabel = nightDimLevel === 2 ? 'Ультра-тёмный' : nightDimLevel === 1 ? 'Приглушённый' : 'Тёплый';

  const feedLabelMap = {
    left: 'Левая грудь',
    right: 'Правая грудь',
    both: firstBreast === 'right' ? 'Обе груди: правая → левая' : 'Обе груди: левая → правая',
    bottle: bfEnded ? 'Смесь / бутылочка' : 'Бутылочка'
  };
  const sinceFeedText = feedTimer.active
    ? 'Кормление идёт сейчас'
    : metrics.sinceFeedMin !== null
      ? `С кормления: ${formatMinutesHuman(metrics.sinceFeedMin)}`
      : 'Кормлений ещё нет';

  const sleepStatusText = sleepTimer.active
    ? `Спит: ${formatMinutesHuman(metrics.activeSleepMin)}`
    : metrics.wakeMin !== null
      ? `Бодрствует: ${formatMinutesHuman(metrics.wakeMin)}`
      : 'Сон не отмечен';

  const subBtn = (key, title) => {
    const isSel = feedSub === key;
    const isRec = (key === 'left' || key === 'right') && recommendedBreast === key;
    return `
      <button type="button" onclick="nightSelectFeedingSubtype('${key}')" class="relative flex-1 min-h-[54px] px-1.5 py-2 rounded-2xl border text-center transition active:scale-[0.98] ${isSel ? 'bg-[#361c11] border-[#b06b3d] text-[#f0ba8a]' : 'bg-[#120806] border-[#29150d] text-[#8f6343]'}">
        <div class="text-xs font-extrabold leading-tight">${title}</div>
        ${isRec ? '<div class="text-[9px] font-semibold text-[#c97e46] mt-0.5">след.</div>' : ''}
      </button>
    `;
  };

  overlay.innerHTML = `
    <div class="w-full max-w-md mx-auto flex-1 flex flex-col justify-between px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] transition-opacity duration-200 ${dimOpacityCls}">
      <!-- Верхняя панель: часы, роль, ночник, яркость и выход -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span id="night-mode-clock" class="font-mono font-bold text-2xl tracking-wider text-[#d89d6b] tabular-nums">${formatClockHHMM(Date.now())}</span>
          <span class="px-2 py-0.5 rounded-lg bg-[#1a0d08] border border-[#2f180f] text-[11px] font-semibold text-[#9e6e4a] truncate">${escapeHtml(caregiver)}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" onclick="toggleNightLightScreen()" class="px-2.5 py-2 rounded-xl bg-[#2a150b] border border-[#5e311c] text-[11px] font-bold text-[#f0ba8a] active:scale-95 transition">
            Ночник
          </button>
          <button type="button" onclick="cycleNightDimLevel()" class="px-2.5 py-2 rounded-xl bg-[#1a0d08] border border-[#301910] text-[11px] font-bold text-[#bd8253] active:scale-95 transition">
            ${dimLabel}
          </button>
          <button type="button" onclick="closeNightMode()" class="px-2.5 py-2 rounded-xl bg-[#1f0f09] border border-[#3b1f14] text-xs font-bold text-[#d89d6b] active:scale-95 transition">
            Выйти
          </button>
        </div>
      </div>

      <!-- Сводка текущего состояния -->
      <div class="my-4 rounded-3xl bg-[#110705] border border-[#26130b] p-4 space-y-2.5 text-center">
        <div class="text-[11px] uppercase tracking-widest font-bold text-[#7d5234]">Ночной режим • ${escapeHtml(appState.babyName || 'Малыш')}</div>
        <div class="grid grid-cols-2 gap-2 pt-1">
          <div class="rounded-2xl bg-[#170b07] border border-[#28150d] px-3 py-2.5">
            <div class="text-[10px] text-[#8a5d3d]">Кормление</div>
            <div class="text-xs sm:text-sm font-bold text-[#d89d6b] mt-0.5">${sinceFeedText}</div>
          </div>
          <div class="rounded-2xl bg-[#170b07] border border-[#28150d] px-3 py-2.5">
            <div class="text-[10px] text-[#8a5d3d]">Состояние</div>
            <div class="text-xs sm:text-sm font-bold text-[#d89d6b] mt-0.5">${sleepStatusText}</div>
          </div>
        </div>
        <div class="text-[11px] text-[#8f6343]">${escapeHtml(lastBreastText)}</div>
      </div>

      <!-- Нижняя зона под один большой палец -->
      <div class="space-y-3 mt-auto">
        ${bfEnded ? '' : `
          <!-- Выбор груди / бутылочки -->
          <div class="grid grid-cols-4 gap-1.5">
            ${subBtn('left', 'Левая')}
            ${subBtn('right', 'Правая')}
            ${subBtn('both', 'Обе')}
            ${subBtn('bottle', 'Бутыл.')}
          </div>
          ${feedSub === 'both' ? `
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#160a06] border border-[#2c170e]">
              <span class="text-[11px] font-semibold text-[#a8754e] shrink-0">Первая грудь:</span>
              <div class="grid grid-cols-2 gap-1.5 flex-1 max-w-[200px]">
                <button type="button" onclick="nightSelectFirstBreast('left')" class="min-h-[36px] px-2 py-1.5 rounded-xl border text-[11px] font-bold transition ${firstBreast === 'left' ? 'bg-[#361c11] border-[#b06b3d] text-[#f0ba8a]' : 'bg-[#110705] border-[#26130b] text-[#8f6343]'}">Левая</button>
                <button type="button" onclick="nightSelectFirstBreast('right')" class="min-h-[36px] px-2 py-1.5 rounded-xl border text-[11px] font-bold transition ${firstBreast === 'right' ? 'bg-[#361c11] border-[#b06b3d] text-[#f0ba8a]' : 'bg-[#110705] border-[#26130b] text-[#8f6343]'}">Правая</button>
              </div>
            </div>
          ` : ''}
        `}

        <!-- Крупная кнопка Кормления -->
        <button type="button" onclick="nightToggleTimer('feeding')" class="w-full min-h-[76px] px-5 py-4 rounded-3xl border flex items-center justify-between gap-3 transition active:scale-[0.98] ${feedTimer.active ? 'bg-[#4a2011] border-[#d47a46] text-[#ffd4ad]' : 'bg-[#21100a] border-[#422215] text-[#e3a878]'}">
          <div class="text-left min-w-0">
            <div class="text-base sm:text-lg font-extrabold leading-tight">
              ${feedTimer.active ? 'Завершить кормление' : 'Начать кормление'}
            </div>
            <div class="text-xs text-[#b87f54] mt-0.5 truncate">
              ${feedLabelMap[feedSub] || 'Грудное кормление'}
            </div>
          </div>
          <span id="night-feed-timer-text" class="font-mono font-extrabold text-xl sm:text-2xl tabular-nums shrink-0 text-[#f2b885]">
            ${feedTimer.active && feedTimer.startTime ? formatElapsedTimer(feedTimer.startTime) : ''}
          </span>
        </button>

        <!-- Крупная кнопка Сна -->
        <button type="button" onclick="nightToggleTimer('sleep')" class="w-full min-h-[76px] px-5 py-4 rounded-3xl border flex items-center justify-between gap-3 transition active:scale-[0.98] ${sleepTimer.active ? 'bg-[#2a1912] border-[#b0764a] text-[#ffd4ad]' : 'bg-[#170b07] border-[#331a10] text-[#cfa078]'}">
          <div class="text-left min-w-0">
            <div class="text-base sm:text-lg font-extrabold leading-tight">
              ${sleepTimer.active ? 'Малыш проснулся' : 'Малыш уснул'}
            </div>
            <div class="text-xs text-[#9e6e4a] mt-0.5">
              ${sleepTimer.active ? 'Нажмите, чтобы остановить сон' : 'Ночной сон • авто-запись бодрствования'}
            </div>
          </div>
          <span id="night-sleep-timer-text" class="font-mono font-extrabold text-xl sm:text-2xl tabular-nums shrink-0 text-[#e8ae7d]">
            ${sleepTimer.active && sleepTimer.startTime ? formatElapsedTimer(sleepTimer.startTime) : ''}
          </span>
        </button>

        <!-- Быстрые ночные отметки подгузника -->
        <div class="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onclick="nightQuickCare('diaper_wet', 'Мокрый подгузник')" class="min-h-[52px] px-3 py-3 rounded-2xl bg-[#130906] border border-[#2b160e] text-xs sm:text-sm font-bold text-[#b88156] active:scale-[0.98] transition">
            Мокрый подгузник
          </button>
          <button type="button" onclick="nightQuickCare('diaper_dirty', 'Грязный подгузник')" class="min-h-[52px] px-3 py-3 rounded-2xl bg-[#130906] border border-[#2b160e] text-xs sm:text-sm font-bold text-[#b88156] active:scale-[0.98] transition">
            Стул
          </button>
        </div>
      </div>
    </div>
  `;
}
