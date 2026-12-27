// Дополнительные вкладки экрана «Советы»: безопасность дома, аналитика сна, одежда и погода, списки сборов

import {
  HOME_SAFETY_STAGES,
  getHomeSafetyStageByMonths,
  WARDROBE_SIZE_GUIDE,
  getWeatherOutfitRecommendation,
  PACKING_LIST_TEMPLATES
} from '../data/advice-tools-data.js';
import {
  store,
  calculateBabyAge,
  getAgeSleepAndFeedNorms,
  markDeletedId,
  getNightSleepWindow,
  resolveSleepLogKind
} from '../state.js';
import { saveAppState } from '../firebase.js';
import {
  escapeHtml,
  generateEntityId,
  formatDateRu,
  formatClockHHMM,
  formatMinutesHuman,
  showToast,
  triggerHaptic
} from '../utils.js';

let selectedSafetyStageId = null;
let sleepInsightsDays = 30;
let weatherTempC = 14;
let weatherMode = 'stroller';
let weatherWindy = false;
let weatherGeoLoading = false;
let weatherGeoStatus = '';
let showSizeGuideTable = false;
let activePackingListId = 'walk';
let justCheckedSafetyId = '';
let justCheckedPackingKey = '';

// ==================== 1. АУДИТ БЕЗОПАСНОСТИ ДОМА ====================

export function setHomeSafetyStage(stageId) {
  const exists = HOME_SAFETY_STAGES.some(s => s.id === stageId);
  selectedSafetyStageId = exists ? stageId : null;
  renderHomeSafetyAudit();
}

export function resetHomeSafetyStageToBabyAge() {
  selectedSafetyStageId = null;
  renderHomeSafetyAudit();
}

export function toggleHomeSafetyItem(itemId) {
  if (!itemId) return;
  const appState = store.appState;
  if (!appState.homeSafetyChecked || typeof appState.homeSafetyChecked !== 'object') {
    appState.homeSafetyChecked = {};
  }
  if (!appState.homeSafetyUpdatedAt || typeof appState.homeSafetyUpdatedAt !== 'object') {
    appState.homeSafetyUpdatedAt = {};
  }

  const nextVal = !appState.homeSafetyChecked[itemId];
  if (nextVal) {
    appState.homeSafetyChecked[itemId] = true;
  } else {
    delete appState.homeSafetyChecked[itemId];
  }
  const prevTs = Number(appState.homeSafetyUpdatedAt[itemId]) || 0;
  appState.homeSafetyUpdatedAt[itemId] = Math.max(Date.now(), prevTs + 1);
  justCheckedSafetyId = nextVal ? itemId : '';
  saveAppState();
  renderHomeSafetyAudit();

  if (nextVal) {
    const stage = HOME_SAFETY_STAGES.find(s => s.items.some(it => it.id === itemId));
    if (stage && stage.items.every(it => appState.homeSafetyChecked[it.id])) {
      triggerHaptic('success');
      showToast(`Все пункты этапа «${stage.label}» проверены!`);
      return;
    }
  }
  triggerHaptic('soft');
}

export function renderHomeSafetyAudit() {
  const container = document.getElementById('advice-safety-container');
  if (!container) return;

  const appState = store.appState;
  const age = calculateBabyAge(appState.babyDob);
  const babyStageId = getHomeSafetyStageByMonths(age.monthsFloat);
  const currentStageId = selectedSafetyStageId || babyStageId;
  const stage = HOME_SAFETY_STAGES.find(s => s.id === currentStageId) || HOME_SAFETY_STAGES[0];
  const isBabyStage = stage.id === babyStageId;

  const checkedMap = appState.homeSafetyChecked || {};
  const totalAll = HOME_SAFETY_STAGES.reduce((acc, s) => acc + s.items.length, 0);
  const doneAll = HOME_SAFETY_STAGES.reduce(
    (acc, s) => acc + s.items.filter(it => checkedMap[it.id]).length,
    0
  );
  const stageTotal = stage.items.length;
  const stageDone = stage.items.filter(it => checkedMap[it.id]).length;
  const pct = stageTotal > 0 ? Math.round((stageDone / stageTotal) * 100) : 0;

  const stageButtonsHtml = HOME_SAFETY_STAGES.map(st => {
    const isSel = st.id === stage.id;
    const isBaby = st.id === babyStageId;
    const stDone = st.items.filter(it => checkedMap[it.id]).length;
    return `
      <button type="button" onclick="setHomeSafetyStage('${st.id}')" class="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer flex items-center gap-1.5 ${
        isSel
          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-2xs'
          : isBaby
            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60'
            : 'bg-warmgray/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
      }">
        <span>${escapeHtml(st.label)}</span>
        <span class="text-[10px] opacity-75 tabular-nums">${stDone}/${st.items.length}</span>
      </button>
    `;
  }).join('');

  container.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-2xs">
      <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div class="space-y-1 min-w-0">
          <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 leading-snug">
            ${escapeHtml(stage.title)}
          </h2>
          <p class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">${escapeHtml(stage.subtitle)}</p>
        </div>
        ${!isBabyStage ? `
          <button type="button" onclick="resetHomeSafetyStageToBabyAge()" class="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-600 dark:text-rose-300 text-xs font-bold transition shrink-0 self-start cursor-pointer">
            К возрасту малыша
          </button>
        ` : ''}
      </div>

      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
          <span>На этапе: <strong class="text-slate-900 dark:text-slate-100">${stageDone} из ${stageTotal}</strong></span>
          <span class="text-slate-400">Всего по дому: ${doneAll} из ${totalAll}</span>
        </div>
        <div class="w-full h-2 rounded-full bg-warmgray dark:bg-slate-800 overflow-hidden">
          <div class="h-full rounded-full transition-all duration-300 ${pct === 100 ? 'bg-emerald-500' : 'bg-gradient-to-r from-rose-500 to-amber-400'}" style="width:${pct}%"></div>
        </div>
      </div>

      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span class="text-[11px] font-semibold text-slate-400 shrink-0 pr-0.5">Этап:</span>
        ${stageButtonsHtml}
      </div>
    </div>

    <div class="space-y-2.5">
      ${stage.items.map(item => {
        const checked = Boolean(checkedMap[item.id]);
        const popCls = checked && justCheckedSafetyId === item.id ? ' check-pop-anim' : '';
        return `
          <div class="rounded-2xl border transition ${
            checked
              ? 'bg-emerald-50/45 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60'
              : 'bg-white dark:bg-slate-900 border-stone-200/70 dark:border-slate-800'
          }">
            <button type="button" role="checkbox" aria-checked="${checked ? 'true' : 'false'}" onclick="toggleHomeSafetyItem('${escapeHtml(item.id)}')" class="w-full text-left p-4 flex items-start gap-3.5 cursor-pointer select-none min-h-[54px]${popCls}">
              <span aria-hidden="true" class="mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                checked
                  ? 'bg-emerald-500 border-emerald-500 text-white'
                  : 'bg-white dark:bg-slate-950 border-stone-300 dark:border-slate-600'
              }">
                ${checked ? '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : ''}
              </span>
              <span class="min-w-0 flex-1 block space-y-1">
                <span class="block text-[11px] font-semibold text-slate-400">${escapeHtml(item.zone)}</span>
                <span class="block font-display font-bold text-sm leading-snug ${checked ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'}">${escapeHtml(item.title)}</span>
                <span class="block text-xs leading-relaxed ${checked ? 'text-slate-400 dark:text-slate-500' : 'text-slate-600 dark:text-slate-300'}">${escapeHtml(item.detail)}</span>
              </span>
            </button>
          </div>
        `;
      }).join('')}
    </div>
  `;
  justCheckedSafetyId = '';
}

// ==================== 2. АНАЛИТИКА СНА: ЧТО ВЛИЯЕТ НА НОЧНОЙ СОН ====================

export function setSleepInsightsDays(days) {
  sleepInsightsDays = days === 14 ? 14 : 30;
  renderSleepInsights();
}

function getBoundsForSleepLog(log) {
  const start = Number(log?.startTime) || 0;
  let end = Number(log?.endTime) || 0;
  if (!end && Number(log?.durationMin) > 0) {
    end = start + Number(log.durationMin) * 60000;
  }
  return { start, end: Math.max(start, end) };
}

function mergeSleepIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  const out = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.start <= last.end) {
      last.end = Math.max(last.end, cur.end);
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

function isNightSleepSegment(log, startMs, endMs, appState = store.appState) {
  return resolveSleepLogKind(log, startMs, endMs, appState) === 'night';
}

function formatModClockFromNightMin(clockMin) {
  const norm = ((Math.round(clockMin) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function analyzeNightSleepFactors(appState, windowDays) {
  const win = getNightSleepWindow(appState);
  const logs = Array.isArray(appState?.journalLogs) ? appState.journalLogs : [];
  const sleepLogs = logs
    .filter(l => l && l.type === 'sleep')
    .map(l => {
      const { start, end } = getBoundsForSleepLog(l);
      return { raw: l, start, end, durMin: Math.round((end - start) / 60000) };
    })
    .filter(s => s.start > 0 && s.end > s.start);

  const walkLogs = logs
    .filter(l => l && l.type === 'walk')
    .map(l => {
      const { start, end } = getBoundsForSleepLog(l);
      return { start, end, durMin: Math.max(1, Math.round((end - start) / 60000) || Number(l.durationMin) || 0) };
    });

  const bathLogs = logs.filter(l => l && l.type === 'bath' && Number(l.startTime) > 0);

  const nowDate = new Date();
  const todayMid = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0).getTime();

  const winStartFromDayMidnight = win.startMin >= 12 * 60 ? win.startMin : (1440 + win.startMin);
  const winEndFromNextMidnight = 1440 + win.endMin;
  const eveningStartOffsetMin = Math.max(12 * 60, winStartFromDayMidnight - 90);
  const morningEndOffsetMin = winEndFromNextMidnight + 90;
  const dayMorningOffsetMin = Math.max(0, win.endMin - 60);

  const records = [];

  // Идём с вчерашнего вечера (i = 1) назад на windowDays дней, чтобы каждая ночь была завершена
  for (let i = 1; i <= windowDays; i++) {
    const dayStart = todayMid - i * 86400000;
    const dayDate = new Date(dayStart);
    const dateIso = `${dayDate.getFullYear()}-${String(dayDate.getMonth() + 1).padStart(2, '0')}-${String(dayDate.getDate()).padStart(2, '0')}`;

    const eveningCutoff = dayStart + eveningStartOffsetMin * 60000;
    const morningCutoff = dayStart + morningEndOffsetMin * 60000;
    const dayMorning = dayStart + dayMorningOffsetMin * 60000;

    const nightSegments = sleepLogs.filter(s => {
      if (s.start < eveningCutoff || s.start >= morningCutoff) return false;
      return isNightSleepSegment(s.raw, s.start, s.end, appState);
    });

    if (nightSegments.length === 0) continue;

    const mergedNight = mergeSleepIntervals(nightSegments.map(s => ({ start: s.start, end: s.end })));
    const nightMin = Math.round(mergedNight.reduce((acc, iv) => acc + (iv.end - iv.start), 0) / 60000);
    if (nightMin < 180) continue; // Отсекаем неполные/случайные записи короче 3 часов

    const longestStretchMin = Math.max(...mergedNight.map(iv => Math.round((iv.end - iv.start) / 60000)));
    const bedtimeMs = mergedNight[0].start;
    const bd = new Date(bedtimeMs);
    let bedtimeMinFromMidnight = bd.getHours() * 60 + bd.getMinutes();
    if (bd.getHours() < 12) bedtimeMinFromMidnight += 1440; // После полуночи (например, 00:30 = 1470)

    const dayNaps = sleepLogs.filter(s => {
      if (s.start < dayMorning || s.start >= bedtimeMs) return false;
      return !isNightSleepSegment(s.raw, s.start, s.end, appState);
    });
    const mergedDayNaps = mergeSleepIntervals(dayNaps.map(s => ({ start: s.start, end: s.end })));
    const daySleepMin = Math.round(mergedDayNaps.reduce((acc, iv) => acc + (iv.end - iv.start), 0) / 60000);

    let lastWakeWindowMin = null;
    if (mergedDayNaps.length > 0) {
      const lastNapEnd = mergedDayNaps[mergedDayNaps.length - 1].end;
      const gap = Math.round((bedtimeMs - lastNapEnd) / 60000);
      if (gap >= 20 && gap <= 720) {
        lastWakeWindowMin = gap;
      }
    }

    const dayWalks = walkLogs.filter(w => w.start >= dayMorning && w.start < bedtimeMs);
    const walkMin = dayWalks.reduce((acc, w) => acc + w.durMin, 0);
    const hasWalk = dayWalks.length > 0;

    const hasBath = bathLogs.some(b => b.startTime >= dayMorning && b.startTime <= bedtimeMs + 3600000);

    records.push({
      dateIso,
      nightMin,
      longestStretchMin,
      segmentsCount: mergedNight.length,
      bedtimeMs,
      bedtimeMinFromMidnight,
      daySleepMin,
      dayNapsCount: mergedDayNaps.length,
      lastWakeWindowMin,
      walkMin,
      hasWalk,
      hasBath
    });
  }

  return records;
}

function avgNum(arr, getter) {
  if (!arr.length) return 0;
  return arr.reduce((acc, item) => acc + getter(item), 0) / arr.length;
}

export function analyzeNapTransitionReadiness(appState = store.appState, nowMs = Date.now()) {
  const age = calculateBabyAge(appState?.babyDob);
  const m = age.monthsFloat;
  const norms = getAgeSleepAndFeedNorms();
  const win = getNightSleepWindow(appState);

  let transitionLabel = '';
  let expectedOldNaps = null;
  let expectedNewNaps = null;
  let gentleTip = '';

  if (m >= 2.8 && m < 5.6) {
    transitionLabel = '4 → 3 дневных сна';
    expectedOldNaps = 4;
    expectedNewNaps = 3;
    gentleTip = 'Убирайте самый короткий вечерний «микро-сон», если он сдвигает ночной отбой, а на переходные дни укладывайте на ночь на 20–30 минут раньше.';
  } else if (m >= 5.6 && m < 10.5) {
    transitionLabel = '3 → 2 дневных сна';
    expectedOldNaps = 3;
    expectedNewNaps = 2;
    gentleTip = 'В дни с двумя снами мягко вытягивайте утреннее и среднее окна бодрствования на +10–15 мин и используйте более ранний отбой, чтобы не копить перегул.';
  } else if (m >= 10.5 && m < 20.0) {
    transitionLabel = '2 → 1 дневной сон';
    expectedOldNaps = 2;
    expectedNewNaps = 1;
    gentleTip = 'Если малыш упорно отказывается от второго сна, постепенно сдвигайте утренний сон к 11:30–12:30, чередуя 1-сонные и 2-сонные дни.';
  } else if (m >= 24.0 && m <= 54.0) {
    transitionLabel = '1 → 0 (отказ от тихого часа)';
    expectedOldNaps = 1;
    expectedNewNaps = 0;
    gentleTip = 'В дни без дневного сна сохраняйте «тихое время» 30–40 мин с книжками и сдвигайте ночное укладывание раньше.';
  }

  const sleepLogs = (appState?.journalLogs || [])
    .filter(l => l && l.type === 'sleep')
    .map(l => {
      const { start, end } = getBoundsForSleepLog(l);
      return { raw: l, start, end, durMin: Math.round((end - start) / 60000) };
    })
    .filter(s => s.start > 0 && s.end > s.start);

  const nowD = new Date(nowMs);
  const todayMid = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), 0, 0, 0, 0).getTime();

  const dailyStats = [];
  for (let i = 1; i <= 14; i++) {
    const dayStart = todayMid - i * 86400000;
    const dayEnd = dayStart + 86400000;
    const dayNaps = sleepLogs.filter(s => {
      if (s.start < dayStart || s.start >= dayEnd) return false;
      return !isNightSleepSegment(s.raw, s.start, s.end, appState);
    });
    const mergedNaps = mergeSleepIntervals(dayNaps.map(s => ({ start: s.start, end: s.end })))
      .filter(iv => (iv.end - iv.start) >= 12 * 60000);

    // Также учитываем ночные подъёмы/отбой этого дня
    const dayNightSleeps = sleepLogs.filter(s => {
      if (s.end < dayStart || s.start >= dayEnd + 6 * 3600000) return false;
      return isNightSleepSegment(s.raw, s.start, s.end, appState);
    });
    if (mergedNaps.length === 0 && dayNightSleeps.length === 0) continue;

    const wakeGaps = [];
    for (let j = 1; j < mergedNaps.length; j++) {
      const g = Math.round((mergedNaps[j].start - mergedNaps[j - 1].end) / 60000);
      if (g >= 20 && g <= 480) wakeGaps.push(g);
    }

    // Поздний отбой относительно настроенной ночи
    const eveningBed = dayNightSleeps.find(s => {
      const bd = new Date(s.start);
      const hm = bd.getHours() * 60 + bd.getMinutes();
      return s.start >= dayStart + 12 * 3600000 && s.start < dayEnd + 6 * 3600000 && hm >= 12 * 60;
    });
    let lateBed = false;
    if (eveningBed) {
      const bd = new Date(eveningBed.start);
      let bedMin = bd.getHours() * 60 + bd.getMinutes();
      const targetMin = win.startMin < 12 * 60 ? win.startMin + 1440 : win.startMin;
      if (bedMin < 12 * 60) bedMin += 1440;
      if (bedMin - targetMin >= 30) lateBed = true;
    }

    const avgDayGap = wakeGaps.length ? Math.round(wakeGaps.reduce((a, b) => a + b, 0) / wakeGaps.length) : null;
    dailyStats.push({
      napCount: mergedNaps.length,
      avgDayGap,
      lateBed
    });
  }

  if (!transitionLabel || dailyStats.length < 4) {
    return {
      applicable: Boolean(transitionLabel),
      hasEnoughData: false,
      transitionLabel: transitionLabel || 'Режим по возрасту',
      readinessLevel: 'none',
      readinessTitle: transitionLabel ? `Анализ перехода ${transitionLabel}` : 'Стабильный период без смены числа снов',
      signals: [],
      adviceText: transitionLabel
        ? `Накоплено дней за 2 недели: ${dailyStats.length} из 4. Продолжайте отмечать сны — индикатор подскажет момент перехода на меньше снов.`
        : 'Для текущего возраста резкая смена количества дневных снов обычно не требуется.',
      avgNaps: dailyStats.length ? Number((dailyStats.reduce((a, d) => a + d.napCount, 0) / dailyStats.length).toFixed(1)) : null,
      avgWakeMin: null
    };
  }

  const avgNaps = Number((dailyStats.reduce((a, d) => a + d.napCount, 0) / dailyStats.length).toFixed(1));
  const gapDays = dailyStats.filter(d => d.avgDayGap !== null);
  const avgWakeMin = gapDays.length ? Math.round(gapDays.reduce((a, d) => a + d.avgDayGap, 0) / gapDays.length) : null;

  const fewerNapDays = dailyStats.filter(d => d.napCount <= expectedNewNaps).length;
  const lateBedDays = dailyStats.filter(d => d.lateBed).length;
  const signals = [];

  if (fewerNapDays >= Math.max(2, Math.floor(dailyStats.length * 0.35))) {
    signals.push(`Уже в ${fewerNapDays} из ${dailyStats.length} дней получилось ≤ ${expectedNewNaps} дн. сн.`);
  }
  if (avgWakeMin !== null && avgWakeMin >= Math.round(norms.wakeWindowMin * 1.12)) {
    signals.push(`Окна бодрствования вытянулись (в среднем ${formatMinutesHuman(avgWakeMin)} при норме ${formatMinutesHuman(norms.wakeWindowMin)}).`);
  }
  if (lateBedDays >= 3) {
    signals.push(`Вечерний отбой всё чаще смещается позже ${win.startClock} (${lateBedDays} дн.).`);
  }

  let readinessLevel = 'none';
  let readinessTitle = `Режим стабилен (${avgNaps} дн. сн. в день)`;
  if (signals.length >= 2) {
    readinessLevel = 'ready';
    readinessTitle = `Малыш готов к переходу ${transitionLabel}`;
  } else if (signals.length === 1) {
    readinessLevel = 'early';
    readinessTitle = `Первые признаки перехода ${transitionLabel}`;
  }

  return {
    applicable: true,
    hasEnoughData: true,
    transitionLabel,
    readinessLevel,
    readinessTitle,
    signals,
    adviceText: signals.length > 0 ? gentleTip : `Сейчас количество снов (~${avgNaps}) соответствует возрасту — менять режим пока не нужно.`,
    avgNaps,
    avgWakeMin
  };
}

export function renderSleepInsights() {
  const container = document.getElementById('advice-sleep-insights-container');
  if (!container) return;

  const appState = store.appState;
  const win = getNightSleepWindow(appState);
  const records = analyzeNightSleepFactors(appState, sleepInsightsDays);
  const norms = getAgeSleepAndFeedNorms();

  const periodButtonsHtml = [14, 30].map(d => {
    const isSel = sleepInsightsDays === d;
    return `
      <button type="button" onclick="setSleepInsightsDays(${d})" class="min-h-[34px] px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
        isSel
          ? 'bg-indigo-500 text-white shadow-2xs'
          : 'bg-warmgray dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
      }">
        ${d} дней
      </button>
    `;
  }).join('');

  const regimeBadgeBarHtml = `
    <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200/60 dark:border-indigo-800/50 text-[11px]">
      <div class="text-indigo-900 dark:text-indigo-200">
        Ваш период ночи: <strong class="tabular-nums">${escapeHtml(win.label)}</strong> (${formatMinutesHuman(win.nightDurationMin)}) · день <span class="tabular-nums">${escapeHtml(win.dayLabel)}</span>
      </div>
      <button type="button" onclick="openProfileModal()" class="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 text-indigo-600 dark:text-indigo-300 font-bold hover:bg-indigo-50 dark:hover:bg-indigo-900/50 transition cursor-pointer shrink-0">
        Изменить в профиле
      </button>
    </div>
  `;

  if (records.length < 3) {
    const trans = analyzeNapTransitionReadiness(appState);
    const transEarlyHtml = trans.applicable ? `
      <div class="rounded-2xl border p-3.5 space-y-1.5 ${trans.readinessLevel === 'ready'
        ? 'bg-amber-50/85 dark:bg-amber-950/35 border-amber-200/80 dark:border-amber-800/60 text-amber-950 dark:text-amber-100'
        : 'bg-warmgray/60 dark:bg-slate-800/60 border-stone-200/70 dark:border-slate-700 text-slate-800 dark:text-slate-200'}">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-extrabold">${escapeHtml(trans.readinessTitle)}</span>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-white/75 dark:bg-slate-900/75 tabular-nums">${escapeHtml(trans.transitionLabel)}</span>
        </div>
        ${trans.signals.map(s => `<div class="text-[11px] opacity-90">• ${escapeHtml(s)}</div>`).join('')}
        <p class="text-[11px] opacity-85 leading-relaxed">${escapeHtml(trans.adviceText)}</p>
      </div>
    ` : '';

    container.innerHTML = `
      <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">Что улучшает ночной сон</h2>
            <p class="text-xs text-slate-500 dark:text-slate-400">Автоматический поиск связей на основе вашего журнала</p>
          </div>
          <div class="flex items-center gap-1.5">${periodButtonsHtml}</div>
        </div>

        ${regimeBadgeBarHtml}
        ${transEarlyHtml}

        <div class="rounded-2xl border border-stone-200/70 dark:border-slate-800 bg-warmgray/50 dark:bg-slate-800/50 p-5 text-center space-y-2.5">
          <div class="font-display font-bold text-sm text-slate-800 dark:text-slate-100">
            Пока недостаточно завершённых ночей для сравнения (${records.length} из 3)
          </div>
          <p class="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Отмечайте в журнале ночной и дневной сон, прогулки и купание хотя бы 3 дня подряд — здесь появятся персональные выводы, что помогает именно вашему малышу спать дольше и спокойнее.
          </p>
          <button type="button" onclick="switchTab('journal')" class="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-bold transition cursor-pointer">
            Перейти в журнал
          </button>
        </div>
      </div>
    `;
    return;
  }

  const avgNightMin = Math.round(avgNum(records, r => r.nightMin));
  const avgLongestMin = Math.round(avgNum(records, r => r.longestStretchMin));
  const avgBedtimeMin = avgNum(records, r => r.bedtimeMinFromMidnight);
  const avgDayMin = Math.round(avgNum(records, r => r.daySleepMin));
  const wakeWindowRecords = records.filter(r => r.lastWakeWindowMin !== null);
  const avgLastWwMin = wakeWindowRecords.length ? Math.round(avgNum(wakeWindowRecords, r => r.lastWakeWindowMin)) : null;

  const insights = [];

  const addComparisonInsight = ({ title, groupA, labelA, groupB, labelB, adviceText }) => {
    if (groupA.length === 0 || groupB.length === 0) return;
    const minNeeded = records.length >= 6 ? 2 : 1;
    if (groupA.length < minNeeded || groupB.length < minNeeded) return;

    const avgA = Math.round(avgNum(groupA, r => r.nightMin));
    const avgB = Math.round(avgNum(groupB, r => r.nightMin));
    const stretchA = Math.round(avgNum(groupA, r => r.longestStretchMin));
    const stretchB = Math.round(avgNum(groupB, r => r.longestStretchMin));
    const diffNight = avgA - avgB;
    const diffStretch = stretchA - stretchB;

    let badgeText = '';
    let toneCls = 'text-slate-600 dark:text-slate-300';
    if (Math.abs(diffNight) < 12) {
      badgeText = 'Существенной разницы не выявлено';
      toneCls = 'text-slate-500 dark:text-slate-400';
    } else if (diffNight > 0) {
      badgeText = `+${formatMinutesHuman(diffNight)} к ночному сну`;
      toneCls = 'text-emerald-600 dark:text-emerald-400';
    } else {
      badgeText = `−${formatMinutesHuman(Math.abs(diffNight))} к ночному сну`;
      toneCls = 'text-amber-600 dark:text-amber-400';
    }

    insights.push({
      title,
      absImpact: Math.abs(diffNight),
      badgeText,
      toneCls,
      detailA: `${labelA} (${groupA.length} н.): в среднем ${formatMinutesHuman(avgA)} · отрезок ${formatMinutesHuman(stretchA)}`,
      detailB: `${labelB} (${groupB.length} н.): в среднем ${formatMinutesHuman(avgB)} · отрезок ${formatMinutesHuman(stretchB)}`,
      stretchNote: Math.abs(diffStretch) >= 15
        ? `Самый длинный непрерывный сон ${diffStretch > 0 ? 'дольше' : 'короче'} на ${formatMinutesHuman(Math.abs(diffStretch))}.`
        : '',
      adviceText
    });
  };

  // 1. Прогулки днём
  addComparisonInsight({
    title: 'Дневная прогулка на свежем воздухе',
    groupA: records.filter(r => r.hasWalk),
    labelA: 'С прогулкой',
    groupB: records.filter(r => !r.hasWalk),
    labelB: 'Без прогулки',
    adviceText: 'Дневной свет и свежий воздух помогают выработке мелатонина к вечеру и углубляют первую фазу ночи.'
  });

  // 2. Купание
  addComparisonInsight({
    title: 'Купание перед ночным сном',
    groupA: records.filter(r => r.hasBath),
    labelA: 'С купанием',
    groupB: records.filter(r => !r.hasBath),
    labelB: 'Без купания',
    adviceText: 'Тёплая вода и плавное снижение температуры тела после ванны служат устойчивым сигналом к засыпанию.'
  });

  // 3. Время отбоя (раньше среднего vs позже среднего)
  const sortedBed = [...records].sort((a, b) => a.bedtimeMinFromMidnight - b.bedtimeMinFromMidnight);
  const medianBed = sortedBed[Math.floor(sortedBed.length / 2)].bedtimeMinFromMidnight;
  const earlyGroup = records.filter(r => r.bedtimeMinFromMidnight <= medianBed - 15);
  const lateGroup = records.filter(r => r.bedtimeMinFromMidnight > medianBed + 15);
  if (earlyGroup.length > 0 && lateGroup.length > 0) {
    addComparisonInsight({
      title: `Время укладывания (до vs после ${formatModClockFromNightMin(medianBed)})`,
      groupA: earlyGroup,
      labelA: `Ранний отбой`,
      groupB: lateGroup,
      labelB: `Поздний отбой`,
      adviceText: 'Слишком поздний отбой нередко провоцирует выброс кортизола — малыш засыпает сложнее и спит меньше.'
    });
  }

  // 4. Объём дневного сна (умеренный/ниже медианы vs высокий)
  const dayValid = records.filter(r => r.daySleepMin > 0);
  if (dayValid.length >= 4) {
    const sortedDay = [...dayValid].sort((a, b) => a.daySleepMin - b.daySleepMin);
    const medianDay = sortedDay[Math.floor(sortedDay.length / 2)].daySleepMin;
    addComparisonInsight({
      title: `Дневной сон (до ${formatMinutesHuman(medianDay)} vs больше)`,
      groupA: dayValid.filter(r => r.daySleepMin <= medianDay),
      labelA: `Спокойный день (≤ ${formatMinutesHuman(medianDay)})`,
      groupB: dayValid.filter(r => r.daySleepMin > medianDay),
      labelB: `Много сна днём (> ${formatMinutesHuman(medianDay)})`,
      adviceText: 'Если суточная потребность во сне перебирается днём, давление сна к ночи падает и ночной сон сокращается.'
    });
  }

  // 5. Последнее окно бодрствования (близко к возрастной норме vs слишком длинное)
  if (wakeWindowRecords.length >= 4) {
    const targetWw = norms.wakeWindowMin || 150;
    const balancedWw = wakeWindowRecords.filter(r => Math.abs(r.lastWakeWindowMin - targetWw) <= Math.max(30, targetWw * 0.25));
    const otherWw = wakeWindowRecords.filter(r => Math.abs(r.lastWakeWindowMin - targetWw) > Math.max(30, targetWw * 0.25));
    addComparisonInsight({
      title: 'Последнее окно бодрствования перед сном',
      groupA: balancedWw,
      labelA: `В комфортном окне (~${formatMinutesHuman(targetWw)})`,
      groupB: otherWw,
      labelB: 'Сильно короче или длиннее нормы',
      adviceText: 'Сбалансированное бодрствование перед ночью снижает риск слёз при укладывании и частых ранних пробуждений.'
    });
  }

  insights.sort((a, b) => b.absImpact - a.absImpact);

  const windDownClock = formatModClockFromNightMin(win.startMin - 30);
  const lastNapLimitClock = formatModClockFromNightMin(win.startMin - Math.min(240, Math.max(90, norms.wakeWindowMin || 120)));
  const targetBedtimeFromMidnight = win.startMin < 12 * 60 ? win.startMin + 1440 : win.startMin;
  const bedtimeTargetDiffMin = Math.round(avgBedtimeMin - targetBedtimeFromMidnight);
  const targetDayQuotaMin = Math.max(60, Math.round((norms.dailySleepTargetMin || 840) - avgNightMin));
  const regimeAdviceLines = [];
  if (Math.abs(bedtimeTargetDiffMin) <= 25) {
    regimeAdviceLines.push(`Фактический отбой (~${formatModClockFromNightMin(avgBedtimeMin)}) точно попадает в ваш ночной график с ${win.startClock}.`);
  } else if (bedtimeTargetDiffMin > 25) {
    regimeAdviceLines.push(`Средний отбой (~${formatModClockFromNightMin(avgBedtimeMin)}) сдвинут на ${bedtimeTargetDiffMin} мин позже цели ${win.startClock} — начинайте спокойный ритуал около ${windDownClock}, а последний дневной сон завершайте до ${lastNapLimitClock}.`);
  } else {
    regimeAdviceLines.push(`Малыш обычно засыпает на ${Math.abs(bedtimeTargetDiffMin)} мин раньше настроенного старта ночи (${win.startClock}) — при желании можно сдвинуть начало ночи на ~${formatModClockFromNightMin(avgBedtimeMin)}.`);
  }
  regimeAdviceLines.push(`При средней ночи ${formatMinutesHuman(avgNightMin)} ориентир дневного сна по возрасту — около ${formatMinutesHuman(targetDayQuotaMin)} (сейчас днём в среднем ${formatMinutesHuman(avgDayMin)}).`);

  const recent10 = records.slice(0, 10).reverse();
  const maxNightChart = Math.max(480, ...recent10.map(r => r.nightMin));

  container.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-2xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">Что улучшает ночной сон</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">Анализ ${records.length} завершённых ночей за последние ${sleepInsightsDays} дней</p>
        </div>
        <div class="flex items-center gap-1.5">${periodButtonsHtml}</div>
      </div>

      ${regimeBadgeBarHtml}

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div class="p-3 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/35 border border-indigo-200/60 dark:border-indigo-800/50">
          <div class="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">Средняя ночь</div>
          <div class="font-display font-extrabold text-base text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${formatMinutesHuman(avgNightMin)}</div>
        </div>
        <div class="p-3 rounded-2xl bg-warmgray/70 dark:bg-slate-800/70 border border-stone-200/60 dark:border-slate-700/70">
          <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Непрерывный сон</div>
          <div class="font-display font-extrabold text-base text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${formatMinutesHuman(avgLongestMin)}</div>
        </div>
        <div class="p-3 rounded-2xl bg-warmgray/70 dark:bg-slate-800/70 border border-stone-200/60 dark:border-slate-700/70">
          <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Средний отбой</div>
          <div class="font-display font-extrabold text-base text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${formatModClockFromNightMin(avgBedtimeMin)}</div>
        </div>
        <div class="p-3 rounded-2xl bg-warmgray/70 dark:bg-slate-800/70 border border-stone-200/60 dark:border-slate-700/70">
          <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">${avgLastWwMin !== null ? 'Окно перед сном' : 'Дневной сон'}</div>
          <div class="font-display font-extrabold text-base text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${formatMinutesHuman(avgLastWwMin !== null ? avgLastWwMin : avgDayMin)}</div>
        </div>
      </div>

      <div class="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 p-3.5 space-y-1">
        <div class="text-xs font-extrabold text-emerald-800 dark:text-emerald-200">Советы под ваш график ${escapeHtml(win.label)}</div>
        ${regimeAdviceLines.map(line => `<p class="text-[11px] text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">• ${escapeHtml(line)}</p>`).join('')}
      </div>

      ${(() => {
        const trans = analyzeNapTransitionReadiness(appState);
        if (!trans.applicable) return '';
        const boxCls = trans.readinessLevel === 'ready'
          ? 'bg-amber-50/85 dark:bg-amber-950/35 border-amber-200/80 dark:border-amber-800/60 text-amber-950 dark:text-amber-100'
          : trans.readinessLevel === 'early'
            ? 'bg-sky-50/75 dark:bg-sky-950/30 border-sky-200/70 dark:border-sky-800/60 text-sky-950 dark:text-sky-100'
            : 'bg-warmgray/60 dark:bg-slate-800/60 border-stone-200/70 dark:border-slate-700 text-slate-800 dark:text-slate-200';
        const tagText = trans.readinessLevel === 'ready'
          ? 'Пора переходить'
          : trans.readinessLevel === 'early'
            ? 'Признаки'
            : trans.transitionLabel;
        return `
          <div class="rounded-2xl border p-3.5 space-y-1.5 ${boxCls}">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-extrabold">${escapeHtml(trans.readinessTitle)}</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-white/75 dark:bg-slate-900/75 tabular-nums">${escapeHtml(tagText)}</span>
            </div>
            ${trans.signals.length > 0 ? trans.signals.map(s => `<div class="text-[11px] opacity-90">• ${escapeHtml(s)}</div>`).join('') : ''}
            <p class="text-[11px] opacity-85 leading-relaxed">${escapeHtml(trans.adviceText)}</p>
          </div>
        `;
      })()}
    </div>

    <div class="space-y-3">
      ${insights.length > 0 ? insights.map(ins => `
        <article class="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/70 dark:border-slate-800 p-4 space-y-2 shadow-2xs">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h3 class="font-display font-bold text-sm sm:text-[15px] text-slate-900 dark:text-slate-100">${escapeHtml(ins.title)}</h3>
            <span class="text-xs font-extrabold tabular-nums ${ins.toneCls}">${escapeHtml(ins.badgeText)}</span>
          </div>
          <div class="text-xs text-slate-600 dark:text-slate-300 space-y-0.5 tabular-nums">
            <div>${escapeHtml(ins.detailA)}</div>
            <div>${escapeHtml(ins.detailB)}</div>
            ${ins.stretchNote ? `<div class="text-indigo-600 dark:text-indigo-300 font-semibold pt-0.5">${escapeHtml(ins.stretchNote)}</div>` : ''}
          </div>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1 border-t border-stone-100 dark:border-slate-800">
            ${escapeHtml(ins.adviceText)}
          </p>
        </article>
      `).join('') : `
        <div class="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/70 dark:border-slate-800 p-4 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Режим малыша пока очень однородный, либо в журнале не отмечены прогулки/купание для контрастного сравнения. Продолжайте вести записи — по мере накопления разных дней здесь появятся заметные факторы влияния.
        </div>
      `}
    </div>

    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-2xs">
      <div class="flex items-center justify-between gap-2">
        <h3 class="font-display font-extrabold text-sm text-slate-900 dark:text-slate-100">Динамика последних ночей</h3>
        <span class="text-[11px] text-slate-400">Ночь · отбой · день</span>
      </div>
      <div class="space-y-2">
        ${recent10.map(r => {
          const widthPct = Math.max(12, Math.min(100, Math.round((r.nightMin / maxNightChart) * 100)));
          const extras = [
            r.hasWalk ? 'прогулка' : '',
            r.hasBath ? 'купание' : ''
          ].filter(Boolean).join(' · ');
          return `
            <div class="space-y-1">
              <div class="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                <span class="font-semibold text-slate-700 dark:text-slate-200">
                  ${escapeHtml(formatDateRu(r.dateIso).slice(0, 5))}
                  <span class="text-slate-400 font-normal">· отбой ${formatClockHHMM(r.bedtimeMs)}${extras ? ` · ${extras}` : ''}</span>
                </span>
                <span class="font-bold text-indigo-600 dark:text-indigo-300">
                  ${formatMinutesHuman(r.nightMin)}${r.daySleepMin > 0 ? ` <span class="text-slate-400 font-normal">/ день ${formatMinutesHuman(r.daySleepMin)}</span>` : ''}
                </span>
              </div>
              <div class="w-full h-2 rounded-full bg-warmgray dark:bg-slate-800 overflow-hidden">
                <div class="h-full rounded-full bg-indigo-500/85" style="width:${widthPct}%"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// ==================== 3. ПОМОЩНИК ПО ОДЕЖДЕ И ГАРДЕРОБУ ====================

export function setWeatherTemp(val) {
  const num = Number(val);
  weatherTempC = Number.isFinite(num) ? Math.max(-25, Math.min(35, Math.round(num))) : 14;
  renderWardrobeHelper();
}

export function setWeatherMode(mode) {
  weatherMode = mode === 'active' ? 'active' : 'stroller';
  renderWardrobeHelper();
}

export function toggleWeatherWind() {
  weatherWindy = !weatherWindy;
  renderWardrobeHelper();
}

export async function fetchLocalWeatherByGeo() {
  if (weatherGeoLoading) return;
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    showToast('Геолокация не поддерживается этим браузером');
    return;
  }
  weatherGeoLoading = true;
  renderWardrobeHelper();

  try {
    const pos = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 600000
      });
    });
    const lat = pos.coords.latitude.toFixed(4);
    const lon = pos.coords.longitude.toFixed(4);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,wind_speed_10m,precipitation,weather_code&timezone=auto`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('Weather API error');
    const data = await resp.json();
    const cur = data?.current;
    if (!cur || typeof cur.temperature_2m !== 'number') {
      throw new Error('Empty weather response');
    }

    const tempRound = Math.max(-25, Math.min(35, Math.round(cur.temperature_2m)));
    const windKmh = Number(cur.wind_speed_10m) || 0;
    const precipMm = Number(cur.precipitation) || 0;
    weatherTempC = tempRound;
    weatherWindy = windKmh >= 18 || precipMm > 0;
    const windMs = Math.round((windKmh / 3.6) * 10) / 10;
    weatherGeoStatus = `По вашей погоде (${formatClockHHMM(Date.now())}) · ветер ${windMs} м/с${precipMm > 0 ? ' · осадки' : ''}`;
    triggerHaptic('success');
    showToast(`Погода обновлена: ${tempRound > 0 ? `+${tempRound}` : tempRound} °C`);
  } catch (err) {
    const code = err?.code;
    if (code === 1) {
      showToast('Доступ к геолокации отклонён — выберите температуру вручную');
    } else if (code === 3) {
      showToast('Не удалось быстро получить координаты — попробуйте снова');
    } else {
      showToast('Не удалось загрузить погоду (проверьте интернет)');
    }
  } finally {
    weatherGeoLoading = false;
    renderWardrobeHelper();
  }
}

export function toggleWardrobeSizeGuide() {
  showSizeGuideTable = !showSizeGuideTable;
  renderWardrobeHelper();
}

export function saveWardrobeSizes(e) {
  if (e) e.preventDefault();
  const clothing = (document.getElementById('wardrobe-size-clothing')?.value || '').trim().slice(0, 30);
  const shoe = (document.getElementById('wardrobe-size-shoe')?.value || '').trim().slice(0, 30);
  const hat = (document.getElementById('wardrobe-size-hat')?.value || '').trim().slice(0, 30);
  const diaper = (document.getElementById('wardrobe-size-diaper')?.value || '').trim().slice(0, 30);
  const note = (document.getElementById('wardrobe-size-note')?.value || '').trim().slice(0, 140);

  store.appState.wardrobeSizes = {
    clothing,
    shoe,
    hat,
    diaper,
    note,
    updatedAt: Date.now()
  };
  saveAppState();
  renderWardrobeHelper();
  showToast('Размеры малыша сохранены');
}

export function renderWardrobeHelper() {
  const container = document.getElementById('advice-wardrobe-container');
  if (!container) return;

  const appState = store.appState;
  const sizes = appState.wardrobeSizes || {};
  const age = calculateBabyAge(appState.babyDob);
  const rec = getWeatherOutfitRecommendation(weatherTempC, weatherMode, weatherWindy);
  const tempDisplay = weatherTempC > 0 ? `+${weatherTempC} °C` : `${weatherTempC} °C`;

  const presets = [-15, -5, 2, 10, 17, 25];

  container.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-2xs">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">Как одеть на прогулку по погоде</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">
            ${weatherGeoStatus ? escapeHtml(weatherGeoStatus) : 'Подбор слоёв с учётом температуры, ветра и активности'}
          </p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" onclick="fetchLocalWeatherByGeo()" ${weatherGeoLoading ? 'disabled' : ''} class="min-h-[36px] px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60">
            <svg class="w-3.5 h-3.5 shrink-0 ${weatherGeoLoading ? 'animate-spin' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="10" r="2.5"/></svg>
            <span>${weatherGeoLoading ? 'Определяем...' : 'По моей погоде'}</span>
          </button>
          <span class="font-display font-extrabold text-lg text-rose-500 tabular-nums">${tempDisplay}</span>
        </div>
      </div>

      <div class="space-y-3">
        <div class="flex items-center gap-2">
          <button type="button" onclick="setWeatherTemp(${weatherTempC - 1})" aria-label="Уменьшить температуру" class="w-9 h-9 rounded-xl bg-warmgray dark:bg-slate-800 hover:bg-stone-200/80 dark:hover:bg-slate-700 font-bold text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer">−</button>
          <input type="range" min="-25" max="35" step="1" value="${weatherTempC}" oninput="setWeatherTemp(this.value)" class="flex-1 accent-rose-500 cursor-pointer" />
          <button type="button" onclick="setWeatherTemp(${weatherTempC + 1})" aria-label="Увеличить температуру" class="w-9 h-9 rounded-xl bg-warmgray dark:bg-slate-800 hover:bg-stone-200/80 dark:hover:bg-slate-700 font-bold text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer">+</button>
        </div>

        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          ${presets.map(t => `
            <button type="button" onclick="setWeatherTemp(${t})" class="min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums transition shrink-0 cursor-pointer ${
              weatherTempC === t
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                : 'bg-warmgray dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }">
              ${t > 0 ? `+${t}°` : `${t}°`}
            </button>
          `).join('')}
        </div>

        <div class="flex flex-wrap items-center gap-2 pt-0.5">
          <div class="flex-1 min-w-[220px] p-1 rounded-xl bg-warmgray dark:bg-slate-800 grid grid-cols-2 gap-1">
            <button type="button" onclick="setWeatherMode('stroller')" class="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              weatherMode === 'stroller'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-500 dark:text-slate-400'
            }">В коляске / спит</button>
            <button type="button" onclick="setWeatherMode('active')" class="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              weatherMode === 'active'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-500 dark:text-slate-400'
            }">Активно бегает</button>
          </div>

          <button type="button" onclick="toggleWeatherWind()" class="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
            weatherWindy
              ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300'
              : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
          }">
            ${weatherWindy ? 'Ветер / сыро (учтено −3°)' : 'Ветер / дождь'}
          </button>
        </div>
      </div>

      <div class="rounded-2xl border border-stone-200/70 dark:border-slate-800 bg-warmgray/45 dark:bg-slate-800/45 p-4 space-y-2.5">
        <div class="font-display font-bold text-sm text-slate-900 dark:text-slate-100">${escapeHtml(rec.title)}</div>
        <dl class="space-y-1.5 text-xs">
          <div class="flex flex-col sm:flex-row sm:gap-2">
            <dt class="font-bold text-slate-500 dark:text-slate-400 sm:w-32 shrink-0">1. Нательный слой:</dt>
            <dd class="text-slate-800 dark:text-slate-200">${escapeHtml(rec.baseLayer)}</dd>
          </div>
          <div class="flex flex-col sm:flex-row sm:gap-2">
            <dt class="font-bold text-slate-500 dark:text-slate-400 sm:w-32 shrink-0">2. Средний слой:</dt>
            <dd class="text-slate-800 dark:text-slate-200">${escapeHtml(rec.midLayer)}</dd>
          </div>
          <div class="flex flex-col sm:flex-row sm:gap-2">
            <dt class="font-bold text-slate-500 dark:text-slate-400 sm:w-32 shrink-0">3. Верхний слой:</dt>
            <dd class="text-slate-800 dark:text-slate-200">${escapeHtml(rec.outerLayer)}</dd>
          </div>
          <div class="flex flex-col sm:flex-row sm:gap-2">
            <dt class="font-bold text-slate-500 dark:text-slate-400 sm:w-32 shrink-0">Голова и ножки:</dt>
            <dd class="text-slate-800 dark:text-slate-200">${escapeHtml(rec.headAndFeet)}</dd>
          </div>
        </dl>
        <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1 border-t border-stone-200/60 dark:border-slate-700/60">
          ${escapeHtml(rec.tip)}
        </p>
      </div>
    </div>

    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-2xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-display font-extrabold text-base text-slate-900 dark:text-slate-100">Текущие размеры малыша</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400">Памятка для покупок и подарков родственникам (${escapeHtml(age.humanText)})</p>
        </div>
        <button type="button" onclick="toggleWardrobeSizeGuide()" class="text-xs font-bold text-rose-500 hover:underline cursor-pointer">
          ${showSizeGuideTable ? 'Скрыть таблицу ростовок' : 'Таблица размеров 0–5 лет'}
        </button>
      </div>

      <form onsubmit="saveWardrobeSizes(event)" class="space-y-3">
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="min-w-0">
            <label for="wardrobe-size-clothing" class="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">Одежда (рост)</label>
            <input type="text" id="wardrobe-size-clothing" value="${escapeHtml(sizes.clothing || '')}" placeholder="Напр. 74–80" class="w-full min-w-0 px-3 py-2 rounded-xl bg-warmgray dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-semibold" />
          </div>
          <div class="min-w-0">
            <label for="wardrobe-size-shoe" class="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">Обувь / стопа</label>
            <input type="text" id="wardrobe-size-shoe" value="${escapeHtml(sizes.shoe || '')}" placeholder="Напр. 20 (12,5 см)" class="w-full min-w-0 px-3 py-2 rounded-xl bg-warmgray dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-semibold" />
          </div>
          <div class="min-w-0">
            <label for="wardrobe-size-hat" class="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">Шапка (ОГ)</label>
            <input type="text" id="wardrobe-size-hat" value="${escapeHtml(sizes.hat || '')}" placeholder="Напр. 46–48 см" class="w-full min-w-0 px-3 py-2 rounded-xl bg-warmgray dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-semibold" />
          </div>
          <div class="min-w-0">
            <label for="wardrobe-size-diaper" class="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">Подгузники</label>
            <input type="text" id="wardrobe-size-diaper" value="${escapeHtml(sizes.diaper || '')}" placeholder="Напр. № 4 (9–14 кг)" class="w-full min-w-0 px-3 py-2 rounded-xl bg-warmgray dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-semibold" />
          </div>
        </div>
        <div class="flex flex-col sm:flex-row gap-2">
          <input type="text" id="wardrobe-size-note" value="${escapeHtml(sizes.note || '')}" placeholder="Заметка: что купить на вырост (например, зимний комбинезон 86, сандалии 21)" class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-warmgray dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs" />
          <button type="submit" class="min-h-[40px] px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold transition shrink-0 cursor-pointer">
            Сохранить размеры
          </button>
        </div>
      </form>

      ${showSizeGuideTable ? `
        <div class="overflow-x-auto pt-1">
          <table class="w-full text-left text-xs border-collapse tabular-nums">
            <thead>
              <tr class="border-b border-stone-200 dark:border-slate-700 text-[11px] text-slate-400">
                <th class="py-2 pr-3 font-semibold">Возраст</th>
                <th class="py-2 pr-3 font-semibold">Рост</th>
                <th class="py-2 pr-3 font-semibold">Размер</th>
                <th class="py-2 pr-3 font-semibold">Обувь</th>
                <th class="py-2 font-semibold">Подгузник</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stone-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              ${WARDROBE_SIZE_GUIDE.map(row => `
                <tr>
                  <td class="py-2 pr-3 font-semibold">${escapeHtml(row.age)}</td>
                  <td class="py-2 pr-3">${escapeHtml(row.height)}</td>
                  <td class="py-2 pr-3 font-bold text-slate-900 dark:text-slate-100">${escapeHtml(row.size)}</td>
                  <td class="py-2 pr-3">${escapeHtml(row.shoe)}</td>
                  <td class="py-2">${escapeHtml(row.diaper)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}
    </div>
  `;
}

// ==================== 4. ИНТЕРАКТИВНЫЕ СПИСКИ СБОРОВ ====================

export function setPackingListId(listId) {
  const exists = PACKING_LIST_TEMPLATES.some(t => t.id === listId);
  activePackingListId = exists ? listId : 'walk';
  renderPackingLists();
}

export function togglePackingItem(listId, itemId) {
  if (!listId || !itemId) return;
  const appState = store.appState;
  if (!appState.packingChecked || typeof appState.packingChecked !== 'object') {
    appState.packingChecked = {};
  }
  if (!appState.packingUpdatedAt || typeof appState.packingUpdatedAt !== 'object') {
    appState.packingUpdatedAt = {};
  }

  const key = `${listId}__${itemId}`;
  const nextVal = !appState.packingChecked[key];
  if (nextVal) {
    appState.packingChecked[key] = true;
  } else {
    delete appState.packingChecked[key];
  }
  const prevTs = Number(appState.packingUpdatedAt[key]) || 0;
  appState.packingUpdatedAt[key] = Math.max(Date.now(), prevTs + 1);
  justCheckedPackingKey = nextVal ? key : '';
  saveAppState();
  triggerHaptic('soft');
  renderPackingLists();
}

export function resetPackingListChecks(listId) {
  const tpl = PACKING_LIST_TEMPLATES.find(t => t.id === listId);
  if (!tpl) return;

  const appState = store.appState;
  if (!appState.packingChecked || typeof appState.packingChecked !== 'object') return;
  if (!appState.packingUpdatedAt || typeof appState.packingUpdatedAt !== 'object') {
    appState.packingUpdatedAt = {};
  }

  const nowTs = Date.now();
  const customForList = (appState.packingCustomItems || []).filter(it => it.listId === listId);
  const allItems = [...tpl.items, ...customForList];

  let changed = false;
  for (const item of allItems) {
    const key = `${listId}__${item.id}`;
    if (appState.packingChecked[key]) {
      delete appState.packingChecked[key];
      appState.packingUpdatedAt[key] = nowTs;
      changed = true;
    }
  }

  if (changed) {
    saveAppState();
    renderPackingLists();
    showToast(`Отметки для «${tpl.label}» сброшены`);
  }
}

export function addPackingCustomItem(e) {
  if (e) e.preventDefault();
  const inp = document.getElementById('packing-custom-input');
  const text = (inp?.value || '').trim().slice(0, 120);
  if (!text) return;

  const appState = store.appState;
  if (!Array.isArray(appState.packingCustomItems)) {
    appState.packingCustomItems = [];
  }
  appState.packingCustomItems.push({
    id: generateEntityId('pack'),
    listId: activePackingListId,
    text,
    updatedAt: Date.now()
  });

  if (inp) inp.value = '';
  saveAppState();
  renderPackingLists();
  showToast('Пункт добавлен в список');
}

export function deletePackingCustomItem(itemId) {
  if (!itemId) return;
  const appState = store.appState;
  const nowTs = Date.now();
  markDeletedId('packing', itemId, nowTs);
  appState.packingCustomItems = (appState.packingCustomItems || []).filter(it => it.id !== itemId);
  const key = `${activePackingListId}__${itemId}`;
  if (appState.packingChecked?.[key]) {
    delete appState.packingChecked[key];
    if (!appState.packingUpdatedAt || typeof appState.packingUpdatedAt !== 'object') {
      appState.packingUpdatedAt = {};
    }
    appState.packingUpdatedAt[key] = nowTs;
  }
  saveAppState();
  renderPackingLists();
}

export function renderPackingLists() {
  const container = document.getElementById('advice-packing-container');
  if (!container) return;

  const appState = store.appState;
  const tpl = PACKING_LIST_TEMPLATES.find(t => t.id === activePackingListId) || PACKING_LIST_TEMPLATES[0];
  const checkedMap = appState.packingChecked || {};
  const customItems = (appState.packingCustomItems || []).filter(it => it.listId === tpl.id);
  const combinedItems = [
    ...tpl.items.map(it => ({ ...it, isCustom: false })),
    ...customItems.map(it => ({ ...it, isCustom: true }))
  ];

  const totalCount = combinedItems.length;
  const doneCount = combinedItems.filter(it => checkedMap[`${tpl.id}__${it.id}`]).length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const tabsHtml = PACKING_LIST_TEMPLATES.map(t => {
    const isSel = t.id === tpl.id;
    const listCustom = (appState.packingCustomItems || []).filter(it => it.listId === t.id);
    const listAll = [...t.items, ...listCustom];
    const listDone = listAll.filter(it => checkedMap[`${t.id}__${it.id}`]).length;
    return `
      <button type="button" onclick="setPackingListId('${t.id}')" class="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer flex items-center gap-1.5 ${
        isSel
          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-2xs'
          : 'bg-warmgray/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
      }">
        <span>${escapeHtml(t.label)}</span>
        <span class="text-[10px] opacity-75 tabular-nums">${listDone}/${listAll.length}</span>
      </button>
    `;
  }).join('');

  container.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-2xs">
      <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div class="space-y-1 min-w-0">
          <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">${escapeHtml(tpl.title)}</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(tpl.subtitle)}</p>
        </div>
        ${doneCount > 0 ? `
          <button type="button" onclick="resetPackingListChecks('${tpl.id}')" class="text-xs font-semibold text-slate-400 hover:text-rose-500 transition shrink-0 self-start cursor-pointer">
            Сбросить отметки
          </button>
        ` : ''}
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 tabular-nums">
          <span>Собрано <strong class="text-slate-900 dark:text-slate-100">${doneCount} из ${totalCount}</strong></span>
          <span class="font-bold ${pct === 100 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}">${pct}%</span>
        </div>
        <div class="w-full h-2 rounded-full bg-warmgray dark:bg-slate-800 overflow-hidden">
          <div class="h-full rounded-full transition-all duration-300 ${pct === 100 ? 'bg-emerald-500' : 'bg-gradient-to-r from-rose-500 to-amber-400'}" style="width:${pct}%"></div>
        </div>
      </div>

      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        ${tabsHtml}
      </div>
    </div>

    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-2xs">
      <div class="divide-y divide-stone-100 dark:divide-slate-800">
        ${combinedItems.map(item => {
          const packKey = `${tpl.id}__${item.id}`;
          const checked = Boolean(checkedMap[packKey]);
          const popCls = checked && justCheckedPackingKey === packKey ? ' check-pop-anim' : '';
          return `
            <div class="flex items-center justify-between gap-2 py-2">
              <button type="button" role="checkbox" aria-checked="${checked ? 'true' : 'false'}" onclick="togglePackingItem('${tpl.id}', '${escapeHtml(item.id)}')" class="flex-1 min-w-0 text-left py-1.5 flex items-start gap-3 cursor-pointer select-none min-h-[40px]${popCls}">
                <span aria-hidden="true" class="mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                  checked
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : 'bg-white dark:bg-slate-950 border-stone-300 dark:border-slate-600'
                }">
                  ${checked ? '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : ''}
                </span>
                <span class="text-xs sm:text-sm leading-snug break-words ${checked ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-800 dark:text-slate-100'}">${escapeHtml(item.text)}</span>
              </button>
              ${item.isCustom ? `
                <button type="button" onclick="deletePackingCustomItem('${escapeHtml(item.id)}')" aria-label="Удалить пункт" class="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition shrink-0 cursor-pointer">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
                </button>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>

      <form onsubmit="addPackingCustomItem(event)" class="flex gap-2 pt-2 border-t border-stone-100 dark:border-slate-800">
        <input type="text" id="packing-custom-input" required placeholder="Добавить свой пункт (например, направление или термос)..." class="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-warmgray dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-rose-400" />
        <button type="submit" class="min-h-[42px] px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold transition shrink-0 cursor-pointer">
          Добавить
        </button>
      </form>
    </div>
  `;
  justCheckedPackingKey = '';
}
