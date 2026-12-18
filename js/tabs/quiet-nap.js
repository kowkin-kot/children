// Инструмент раздела «Советы»: Калькулятор «Окно тихого часа для мамы»

import {
  store,
  hooks,
  calculateBabyAge,
  computeHereAndNowMetrics,
  getNightSleepWindow,
  resolveSleepLogKind,
  resolveActiveSleepTimerKind
} from '../state.js';
import {
  escapeHtml,
  formatClockHHMM,
  formatMinutesHuman,
  triggerHaptic
} from '../utils.js';

const QUIET_NAP_CUSTOM_PRESETS = [30, 45, 60, 90, 120];

const QUIET_NAP_ACTIVITIES = [
  { id: 'tea', minNeeded: 10, durationLabel: '10–15 мин', title: 'Тёплый чай, кофе и перекус', detail: 'Спокойно выпить горячий напиток сидя, без телефона и спешки.' },
  { id: 'breathe', minNeeded: 10, durationLabel: '10 мин', title: 'Тишина и разминка спины', detail: 'Выдохнуть, потянуть плечи и поясницу или просто полежать с закрытыми глазами.' },
  { id: 'wash', minNeeded: 15, durationLabel: '15–20 мин', title: 'Умыться и уход за собой', detail: 'Прохладная вода, крем для лица или быстрый душ.' },
  { id: 'lunch', minNeeded: 25, durationLabel: '25–30 мин', title: 'Полноценный горячий обед', detail: 'Поесть двумя руками тёплую еду, а не на бегу.' },
  { id: 'shower', minNeeded: 25, durationLabel: '25–35 мин', title: 'Душ и мытьё головы без спешки', detail: 'Успеть принять тёплый душ и спокойно высушить волосы.' },
  { id: 'power_nap', minNeeded: 30, durationLabel: '25–35 мин', title: 'Короткий отдых-дрёма (power nap)', detail: 'Закрыть глаза на 25 минут — отлично снимает усталость при коротком сне малыша.' },
  { id: 'full_cycle', minNeeded: 55, durationLabel: '50–70 мин', title: 'Поспать один полноценный цикл', detail: 'Настоящий сон мамы на 50–60 минут с будильником с запасом до пробуждения.' },
  { id: 'leisure', minNeeded: 50, durationLabel: '45–60 мин', title: 'Ванна, книга или серия в наушниках', detail: 'Личное время только для себя без бытовых задач.' },
  { id: 'deep_rest', minNeeded: 85, durationLabel: '1–1,5 ч', title: 'Обед + полноценный дневной сон', detail: 'Хватит времени и спокойно поесть, и хорошо отдохнуть.' }
];

const uiState = {
  scenario: 'auto', // auto | short | typical | long | custom
  customMin: 60,
  planStartMode: 'now', // now | recommended | custom
  planStartTime: '', // HH:MM
  checkedActivities: {},
  justCheckedActivityId: ''
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function roundTo5(val) {
  return Math.round(val / 5) * 5;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp(Math.floor((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[idx];
}

function formatTimerHMS(msElapsed) {
  const secTotal = Math.max(0, Math.floor(msElapsed / 1000));
  const h = Math.floor(secTotal / 3600);
  const m = Math.floor((secTotal % 3600) / 60);
  const s = secTotal % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatRemainingReadable(remainMs) {
  if (remainMs <= 0) return '0 мин';
  const totalSec = Math.ceil(remainMs / 1000);
  if (totalSec < 60) return `${totalSec} сек`;
  const totalMin = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  if (totalMin < 15 && remSec > 0) {
    return `${totalMin} мин ${String(remSec).padStart(2, '0')} с`;
  }
  return formatMinutesHuman(Math.round(remainMs / 60000));
}

function getAgeDayNapBaselines(ageMonths) {
  const m = Math.max(0, Number(ageMonths) || 0);
  if (m < 3) {
    return { short: 35, morning: 50, midday: 75, evening: 40, general: 55, long: 110, cycle: 40 };
  }
  if (m < 6) {
    return { short: 40, morning: 45, midday: 70, evening: 35, general: 50, long: 100, cycle: 40 };
  }
  if (m < 10) {
    return { short: 40, morning: 50, midday: 85, evening: 40, general: 60, long: 110, cycle: 42 };
  }
  if (m < 18) {
    return { short: 45, morning: 55, midday: 95, evening: 45, general: 75, long: 120, cycle: 45 };
  }
  return { short: 45, morning: 65, midday: 105, evening: 45, general: 90, long: 130, cycle: 50 };
}

function getNapSlotInfo(ts, appState = store.appState) {
  const d = new Date(ts);
  const hf = d.getHours() + d.getMinutes() / 60;
  const win = getNightSleepWindow(appState);
  const nightStartHf = win.startMin >= 12 * 60 ? win.startMin / 60 : 24;
  if (hf < 11.5) return { id: 'morning', label: 'Утренний сон' };
  if (hf < 15.5) return { id: 'midday', label: 'Обеденный сон' };
  if (hf < Math.max(17.5, nightStartHf - 0.5)) return { id: 'evening', label: 'Вечерний сон' };
  return { id: 'night_edge', label: 'Вечерний / поздний сон' };
}

function isDaytimeNapLog(log, startMs, endMs, appState = store.appState) {
  if (!log || log.type !== 'sleep') return false;
  return resolveSleepLogKind(log, startMs, endMs, appState) === 'day';
}

function parseHHMMToTimestamp(hhmm, nowMs) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return nowMs;
  const hh = clamp(parseInt(m[1], 10), 0, 23);
  const mm = clamp(parseInt(m[2], 10), 0, 59);
  const d = new Date(nowMs);
  d.setHours(hh, mm, 0, 0);
  // Если выбранное время сильно в прошлом (> 6 часов назад), считаем, что родитель планирует на ближайшее время вперёд или на завтра
  if (d.getTime() < nowMs - 6 * 3600000) {
    d.setDate(d.getDate() + 1);
  }
  return d.getTime();
}

export function computeQuietNapForecast(appState, nowMs = Date.now(), overrides = {}) {
  const timer = appState?.timers?.sleep;
  const isSleepActive = Boolean(timer?.active && timer.startTime);
  const isNightTimer = Boolean(isSleepActive && resolveActiveSleepTimerKind(timer, appState) === 'night');
  const age = calculateBabyAge(appState?.babyDob);
  const ageMonths = Math.max(0, Number(age?.monthsFloat) || 0);
  const ageBase = getAgeDayNapBaselines(ageMonths);

  const hereMetrics = computeHereAndNowMetrics();
  const recommendedBedtimeTs = !isSleepActive && hereMetrics?.recommendedBedtimeTs && hereMetrics.recommendedBedtimeTs > nowMs
    ? hereMetrics.recommendedBedtimeTs
    : null;

  const planMode = overrides.planStartMode || uiState.planStartMode;
  const planTimeStr = overrides.planStartTime ?? uiState.planStartTime;

  let startTs = nowMs;
  if (isSleepActive) {
    startTs = Number(timer.startTime);
  } else if (planMode === 'recommended' && recommendedBedtimeTs) {
    startTs = recommendedBedtimeTs;
  } else if (planMode === 'custom' && planTimeStr) {
    startTs = parseHHMMToTimestamp(planTimeStr, nowMs);
  }

  const slot = getNapSlotInfo(startTs, appState);
  const cutoffMs = nowMs - 30 * 86400000;
  const logs = Array.isArray(appState?.journalLogs) ? appState.journalLogs : [];

  const allDayNaps = [];
  for (const l of logs) {
    if (!l || l.type !== 'sleep') continue;
    const s = Number(l.startTime) || 0;
    if (!s || s < cutoffMs || s > nowMs + 60000) continue;
    const e = Number(l.endTime) || (s + (Number(l.durationMin) || 0) * 60000);
    const durMin = Math.round((e - s) / 60000) || Number(l.durationMin) || 0;
    if (durMin < 12 || durMin > 240) continue;
    if (!isDaytimeNapLog(l, s, e, appState)) continue;

    const d = new Date(s);
    const hf = d.getHours() + d.getMinutes() / 60;
    allDayNaps.push({
      start: s,
      durMin,
      slotId: getNapSlotInfo(s, appState).id,
      hourFloat: hf
    });
  }

  const anchorDate = new Date(startTs);
  const anchorHf = anchorDate.getHours() + anchorDate.getMinutes() / 60;
  const similarSlotNaps = allDayNaps.filter(n => n.slotId === slot.id || Math.abs(n.hourFloat - anchorHf) <= 2.0);

  const refPool = similarSlotNaps.length >= 2 ? similarSlotNaps : allDayNaps;
  const historySource = similarSlotNaps.length >= 2
    ? 'personal_slot'
    : allDayNaps.length >= 3
      ? 'personal_all'
      : 'age_norm';

  const shortCandidates = refPool.filter(n => n.durMin < 55).map(n => n.durMin);
  const fallbackShortAll = allDayNaps.filter(n => n.durMin < 55).map(n => n.durMin);
  const longCandidates = refPool.filter(n => n.durMin >= 55).map(n => n.durMin);
  const fallbackLongAll = allDayNaps.filter(n => n.durMin >= 55).map(n => n.durMin);

  let shortMin = shortCandidates.length >= 1
    ? clamp(roundTo5(median(shortCandidates)), 25, 50)
    : fallbackShortAll.length >= 2
      ? clamp(roundTo5(median(fallbackShortAll)), 25, 50)
      : ageBase.short;

  let typicalMin;
  if (historySource !== 'age_norm') {
    typicalMin = clamp(roundTo5(median(refPool.map(n => n.durMin))), 25, 160);
  } else {
    typicalMin = slot.id === 'midday'
      ? ageBase.midday
      : slot.id === 'evening'
        ? ageBase.evening
        : ageBase.general;
  }

  const longSource = longCandidates.length >= 1 ? longCandidates : fallbackLongAll;
  let longMin = longSource.length >= 1
    ? clamp(roundTo5(percentile(longSource, 0.75)), Math.max(65, typicalMin + 20), 180)
    : clamp(Math.max(ageBase.long, typicalMin + 35), 75, 165);

  if (shortMin >= typicalMin && typicalMin > 45) {
    shortMin = Math.max(30, typicalMin - 15);
  }
  if (longMin <= typicalMin) {
    longMin = Math.min(180, typicalMin + 30);
  }

  const shortNapsTotal = allDayNaps.filter(n => n.durMin < 50).length;
  const shortNapSharePct = allDayNaps.length > 0 ? Math.round((shortNapsTotal / allDayNaps.length) * 100) : null;

  const elapsedMs = isSleepActive ? Math.max(0, nowMs - startTs) : 0;
  const elapsedMin = elapsedMs / 60000;

  let effectiveScenario = overrides.scenario || uiState.scenario;
  const customMin = clamp(Number(overrides.customMin ?? uiState.customMin) || 60, 15, 210);

  if (effectiveScenario === 'auto') {
    if (isSleepActive) {
      if (elapsedMin < shortMin - 1 && shortMin < typicalMin) {
        effectiveScenario = shortNapSharePct !== null && shortNapSharePct >= 55 ? 'short' : 'typical';
      } else if (elapsedMin < typicalMin - 1) {
        effectiveScenario = 'typical';
      } else {
        effectiveScenario = 'long';
      }
    } else {
      effectiveScenario = 'typical';
    }
  }

  const scenarioMap = {
    short: {
      id: 'short',
      label: 'Короткий цикл',
      subtitle: '1 фаза сна',
      durationMin: shortMin,
      wakeTs: startTs + shortMin * 60000
    },
    typical: {
      id: 'typical',
      label: historySource === 'personal_slot'
        ? 'Обычно в это время'
        : historySource === 'personal_all'
          ? 'Средний по журналу'
          : 'Ориентир по возрасту',
      subtitle: historySource === 'age_norm' ? slot.label : `По ${refPool.length} снам`,
      durationMin: typicalMin,
      wakeTs: startTs + typicalMin * 60000
    },
    long: {
      id: 'long',
      label: 'Длинный сон',
      subtitle: '2+ цикла сна',
      durationMin: longMin,
      wakeTs: startTs + longMin * 60000
    },
    custom: {
      id: 'custom',
      label: 'Свой план',
      subtitle: 'Вручную',
      durationMin: customMin,
      wakeTs: startTs + customMin * 60000
    }
  };

  const activeSpec = scenarioMap[effectiveScenario] || scenarioMap.typical;
  const targetDurationMin = activeSpec.durationMin;
  const expectedWakeTs = activeSpec.wakeTs;
  const remainMs = isSleepActive ? Math.max(0, expectedWakeTs - nowMs) : targetDurationMin * 60000;
  const remainingMin = Math.max(0, Math.round(remainMs / 60000));
  const isOvertime = isSleepActive && elapsedMin >= targetDurationMin;
  const progressPct = isSleepActive
    ? clamp(Math.round((elapsedMin / (targetDurationMin || 1)) * 100), 0, 100)
    : 0;

  // Подсказка про границу смены фазы сна (~38–42 мин) для малышей до 18 мес
  const cyclePointMin = ageBase.cycle;
  let cyclePhaseTip = '';
  if (ageMonths < 18 && isSleepActive && !isNightTimer) {
    const minToCycle = Math.round(cyclePointMin - elapsedMin);
    if (minToCycle >= 2 && minToCycle <= 15) {
      cyclePhaseTip = `Через ~${minToCycle} мин малыш подойдёт к смене первой фазы сна (${cyclePointMin} мин) — если хотите продлить сон, можно тихо побыть рядом за 5 минут до перехода.`;
    } else if (minToCycle >= -4 && minToCycle < 2) {
      cyclePhaseTip = `Сейчас граница смены цикла сна (~${cyclePointMin} мин): если малыш начнёт ворочаться, мягкое поглаживание или шипение «ш-ш» может помочь перейти во второй цикл.`;
    } else if (elapsedMin >= cyclePointMin + 5 && elapsedMin < cyclePointMin + 25) {
      cyclePhaseTip = `Граница ${cyclePointMin} минут пройдена — малыш перешёл в следующий цикл сна, у вас появилось дополнительное спокойное время.`;
    }
  }

  return {
    isSleepActive,
    isNightTimer,
    ageMonths,
    slot,
    startTs,
    elapsedMs,
    elapsedMin,
    historySource,
    totalLoggedDayNaps: allDayNaps.length,
    similarLoggedNaps: similarSlotNaps.length,
    shortNapSharePct,
    scenarios: [scenarioMap.short, scenarioMap.typical, scenarioMap.long],
    selectedScenarioMode: overrides.scenario || uiState.scenario,
    effectiveScenario,
    activeSpec,
    targetDurationMin,
    expectedWakeTs,
    remainMs,
    remainingMin,
    isOvertime,
    progressPct,
    customMin,
    cyclePointMin,
    cyclePhaseTip,
    recommendedBedtimeTs,
    planMode
  };
}

export function setQuietNapScenario(mode) {
  uiState.scenario = ['auto', 'short', 'typical', 'long', 'custom'].includes(mode) ? mode : 'auto';
  renderQuietNapCalculator();
}

export function setQuietNapCustomMinutes(val) {
  const num = parseInt(val, 10);
  uiState.customMin = clamp(Number.isFinite(num) ? num : 60, 15, 210);
  uiState.scenario = 'custom';
  renderQuietNapCalculator();
}

export function setQuietNapPlanStartMode(mode) {
  uiState.planStartMode = ['now', 'recommended', 'custom'].includes(mode) ? mode : 'now';
  if (uiState.planStartMode === 'custom' && !uiState.planStartTime) {
    uiState.planStartTime = formatClockHHMM(Date.now());
  }
  renderQuietNapCalculator();
}

export function setQuietNapPlanStartTime(hhmm) {
  if (/^\d{1,2}:\d{2}$/.test(String(hhmm || ''))) {
    uiState.planStartTime = String(hhmm);
    uiState.planStartMode = 'custom';
    renderQuietNapCalculator();
  }
}

export function toggleQuietNapSleepTimer() {
  if (typeof hooks.toggleTimer === 'function') {
    hooks.toggleTimer('sleep');
  }
  renderQuietNapCalculator();
}

export function toggleQuietNapActivityCheck(actId) {
  if (!actId) return;
  const nextVal = !uiState.checkedActivities[actId];
  uiState.checkedActivities[actId] = nextVal;
  uiState.justCheckedActivityId = nextVal ? actId : '';
  triggerHaptic('soft');
  renderQuietNapCalculator();
}

export function updateQuietNapLiveClock() {
  const container = document.getElementById('advice-quiet-nap-container');
  const panel = document.getElementById('advice-subtab-quiet_nap');
  if (!container || !panel || panel.classList.contains('hidden')) return;

  const timer = store.appState.timers?.sleep;
  if (!timer?.active || !timer.startTime) return;

  const nowMs = Date.now();
  const data = computeQuietNapForecast(store.appState, nowMs);

  const elapsedEl = document.getElementById('quiet-nap-elapsed-clock');
  if (elapsedEl) elapsedEl.textContent = formatTimerHMS(data.elapsedMs);

  const remainEl = document.getElementById('quiet-nap-remaining-clock');
  if (remainEl) {
    remainEl.textContent = data.isOvertime
      ? `+${formatMinutesHuman(Math.round((nowMs - data.expectedWakeTs) / 60000))} сверх плана`
      : formatRemainingReadable(data.remainMs);
  }

  const progressRect = document.getElementById('quiet-nap-progress-rect');
  if (progressRect) {
    progressRect.setAttribute('width', `${data.progressPct}%`);
  }
}

export function renderQuietNapCalculator() {
  const container = document.getElementById('advice-quiet-nap-container');
  if (!container) return;

  const nowMs = Date.now();
  const data = computeQuietNapForecast(store.appState, nowMs);
  const windowAvailMin = data.isSleepActive
    ? (data.isOvertime ? 15 : data.remainingMin)
    : data.targetDurationMin;

  const historyLine = data.historySource === 'personal_slot'
    ? `По вашему журналу за 30 дней: ${data.similarLoggedNaps} похожих снов (всего дневных: ${data.totalLoggedDayNaps})${data.shortNapSharePct !== null ? ` · коротких снов ${data.shortNapSharePct}%` : ''}`
    : data.historySource === 'personal_all'
      ? `Оценка по ${data.totalLoggedDayNaps} дневным снам за 30 дней${data.shortNapSharePct !== null ? ` · коротких снов ${data.shortNapSharePct}%` : ''}`
      : `Оценка по возрастным нормам — добавляйте сны в журнал, и прогноз подстроится под ритм малыша`;

  const scenarioBtnsHtml = data.scenarios.map(sc => {
    const isSel = data.effectiveScenario === sc.id;
    const alreadyPassed = data.isSleepActive && data.elapsedMin >= sc.durationMin;
    return `
      <button type="button" onclick="setQuietNapScenario('${sc.id}')" class="min-h-[76px] text-left p-3.5 rounded-2xl border transition cursor-pointer flex flex-col justify-between gap-1.5 ${
        isSel
          ? 'bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-500 ring-1 ring-indigo-300/60 dark:ring-indigo-700/60'
          : alreadyPassed
            ? 'bg-warmgray/40 dark:bg-slate-800/40 border-stone-200/60 dark:border-slate-800 opacity-70 hover:opacity-100'
            : 'bg-white dark:bg-slate-900 border-stone-200/80 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-700'
      }">
        <div class="flex items-center justify-between gap-2 w-full">
          <span class="text-xs font-bold ${isSel ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-700 dark:text-slate-200'}">${escapeHtml(sc.label)}</span>
          <span class="text-[11px] font-medium text-slate-400 tabular-nums shrink-0">${alreadyPassed ? 'пройден' : escapeHtml(sc.subtitle)}</span>
        </div>
        <div class="flex items-baseline justify-between gap-2 w-full">
          <span class="font-display font-extrabold text-base text-slate-900 dark:text-slate-100 tabular-nums">${formatMinutesHuman(sc.durationMin)}</span>
          <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">до ${formatClockHHMM(sc.wakeTs)}</span>
        </div>
      </button>
    `;
  }).join('');

  const fittingTasks = QUIET_NAP_ACTIVITIES.filter(a => a.minNeeded <= Math.max(10, windowAvailMin));
  const longerTasks = QUIET_NAP_ACTIVITIES.filter(a => a.minNeeded > Math.max(10, windowAvailMin));

  const renderTaskRow = (task, fits) => {
    const checked = Boolean(uiState.checkedActivities[task.id]);
    const popCls = checked && uiState.justCheckedActivityId === task.id ? ' check-pop-anim' : '';
    return `
      <button type="button" onclick="toggleQuietNapActivityCheck('${task.id}')" class="w-full text-left p-3 rounded-2xl border transition cursor-pointer flex items-start gap-3 min-h-[52px]${popCls} ${
        !fits
          ? 'bg-warmgray/35 dark:bg-slate-800/30 border-stone-200/50 dark:border-slate-800 opacity-60'
          : checked
            ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60'
            : 'bg-white dark:bg-slate-900 border-stone-200/70 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
      }">
        <span aria-hidden="true" class="mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
          checked
            ? 'bg-emerald-500 border-emerald-500 text-white'
            : 'bg-white dark:bg-slate-950 border-stone-300 dark:border-slate-600'
        }">
          ${checked ? '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : ''}
        </span>
        <span class="min-w-0 flex-1 block space-y-0.5">
          <span class="flex flex-wrap items-baseline justify-between gap-2">
            <span class="font-display font-bold text-xs sm:text-sm ${checked ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'}">${escapeHtml(task.title)}</span>
            <span class="text-[11px] font-semibold tabular-nums ${fits ? 'text-indigo-600 dark:text-indigo-300' : 'text-slate-400'}">${escapeHtml(task.durationLabel)}</span>
          </span>
          <span class="block text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">${escapeHtml(task.detail)}</span>
        </span>
      </button>
    `;
  };

  container.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-6 space-y-5 shadow-2xs">
      <!-- Шапка и действие запуска/остановки сна -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="space-y-1 min-w-0">
          <div class="text-xs font-medium text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5">
            <span>${data.isSleepActive ? 'Сон идёт сейчас' : 'Планирование отдыха'}</span>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(data.slot.label)}</span>
          </div>
          <h2 class="font-display font-extrabold text-lg sm:text-xl text-slate-900 dark:text-slate-100 leading-snug">
            Калькулятор «Окно тихого часа»
          </h2>
          <p class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">${escapeHtml(historyLine)}</p>
        </div>

        <button type="button" onclick="toggleQuietNapSleepTimer()" class="min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-bold transition shrink-0 whitespace-nowrap cursor-pointer ${
          data.isSleepActive
            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90'
            : 'bg-indigo-500 hover:bg-indigo-600 text-white shadow-2xs'
        }">
          ${data.isSleepActive ? 'Малыш проснулся · Стоп' : 'Малыш уснул · Старт'}
        </button>
      </div>

      ${data.isNightTimer ? `
        <div class="rounded-2xl border border-indigo-200/70 dark:border-indigo-800/60 bg-indigo-50/60 dark:bg-indigo-950/30 px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200 leading-relaxed">
          Сейчас запущен <strong>ночной сон</strong>. Если это дневной отдых или короткий отрезок сна, расчёт ниже показывает ориентиры по дневным циклам.
        </div>
      ` : ''}

      <!-- Главный экран таймера / прогноза -->
      <div class="rounded-2xl border border-stone-200/80 dark:border-slate-800 bg-warmgray/55 dark:bg-slate-800/55 p-4 sm:p-5 space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          <div class="space-y-0.5">
            <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              ${data.isSleepActive ? `Уснул в ${formatClockHHMM(data.startTs)}` : 'Старт расчётного сна'}
            </div>
            <div id="quiet-nap-elapsed-clock" class="font-mono font-extrabold text-2xl sm:text-3xl text-slate-900 dark:text-slate-100 tabular-nums">
              ${data.isSleepActive ? formatTimerHMS(data.elapsedMs) : formatClockHHMM(data.startTs)}
            </div>
            <div class="text-[11px] text-slate-400">
              ${data.isSleepActive ? 'прошло с засыпания' : 'планируемое начало'}
            </div>
          </div>

          <div class="space-y-0.5">
            <div class="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
              ${data.isSleepActive ? 'У вас в запасе сейчас' : 'Спокойное окно'}
            </div>
            <div id="quiet-nap-remaining-clock" class="font-display font-extrabold text-2xl sm:text-3xl ${data.isOvertime ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-300'} tabular-nums">
              ${data.isSleepActive
                ? (data.isOvertime
                  ? `+${formatMinutesHuman(Math.round((nowMs - data.expectedWakeTs) / 60000))} сверх`
                  : formatRemainingReadable(data.remainMs))
                : formatMinutesHuman(data.targetDurationMin)}
            </div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              сценарий: ${escapeHtml(data.activeSpec.label.toLowerCase())} (${formatMinutesHuman(data.targetDurationMin)})
            </div>
          </div>

          <div class="space-y-0.5 sm:text-right">
            <div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Ориентир пробуждения</div>
            <div class="font-display font-extrabold text-2xl sm:text-3xl text-slate-900 dark:text-slate-100 tabular-nums">
              ~${formatClockHHMM(data.expectedWakeTs)}
            </div>
            <div class="text-[11px] text-slate-400">
              может проснуться чуть раньше
            </div>
          </div>
        </div>

        ${data.isSleepActive ? `
          <div class="space-y-1.5">
            <svg width="100%" height="8" class="block rounded-full overflow-hidden bg-stone-200/80 dark:bg-slate-700/70" aria-hidden="true">
              <rect x="0" y="0" width="100%" height="8" rx="4" class="fill-stone-200/80 dark:fill-slate-700/70" />
              <rect id="quiet-nap-progress-rect" x="0" y="0" width="${data.progressPct}%" height="8" rx="4" class="${data.isOvertime ? 'fill-emerald-500' : 'fill-indigo-500'}" />
            </svg>
            <div class="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>Старт ${formatClockHHMM(data.startTs)}</span>
              <span>Цель: ${formatMinutesHuman(data.targetDurationMin)} (${formatClockHHMM(data.expectedWakeTs)})</span>
            </div>
          </div>
        ` : `
          <div class="pt-3 border-t border-stone-200/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2.5">
            <span class="text-xs font-semibold text-slate-600 dark:text-slate-300">Когда планируете уложить?</span>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" onclick="setQuietNapPlanStartMode('now')" class="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                data.planMode === 'now'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }">
                Прямо сейчас (${formatClockHHMM(nowMs)})
              </button>
              ${data.recommendedBedtimeTs ? `
                <button type="button" onclick="setQuietNapPlanStartMode('recommended')" class="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  data.planMode === 'recommended'
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }">
                  По окну (~${formatClockHHMM(data.recommendedBedtimeTs)})
                </button>
              ` : ''}
              <label class="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 py-1 rounded-xl border ${
                data.planMode === 'custom'
                  ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }">
                <span class="text-[11px] font-bold">Время:</span>
                <input type="time" value="${escapeHtml(uiState.planStartTime || formatClockHHMM(data.startTs))}" onchange="setQuietNapPlanStartTime(this.value)" class="bg-transparent text-xs font-bold tabular-nums focus:outline-none cursor-pointer" />
              </label>
            </div>
          </div>
        `}
      </div>

      ${data.cyclePhaseTip ? `
        <div class="rounded-2xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          ${escapeHtml(data.cyclePhaseTip)}
        </div>
      ` : ''}

      <!-- 3 сценария длительности + ручной выбор -->
      <div class="space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-display font-extrabold text-sm text-slate-900 dark:text-slate-100">Выберите сценарий сна</h3>
          ${data.selectedScenarioMode !== 'auto' ? `
            <button type="button" onclick="setQuietNapScenario('auto')" class="text-xs font-bold text-indigo-600 dark:text-indigo-300 hover:underline cursor-pointer">
              Авто-оценка
            </button>
          ` : ''}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          ${scenarioBtnsHtml}
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Или задать точное время сна:</span>
          <div class="flex flex-wrap items-center gap-1.5">
            ${QUIET_NAP_CUSTOM_PRESETS.map(m => {
              const active = data.effectiveScenario === 'custom' && data.customMin === m;
              return `
                <button type="button" onclick="setQuietNapCustomMinutes(${m})" class="min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-bold tabular-nums transition cursor-pointer ${
                  active
                    ? 'bg-indigo-500 text-white'
                    : 'bg-warmgray dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                }">
                  ${formatMinutesHuman(m)}
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    </div>

    <!-- План для мамы: что реально успеется в это окно -->
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-6 space-y-4 shadow-2xs">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 class="font-display font-extrabold text-base text-slate-900 dark:text-slate-100">
            Что успеете за эти ${formatMinutesHuman(windowAvailMin)}
          </h3>
          <p class="text-xs text-slate-500 dark:text-slate-400">Выберите 1–2 спокойных дела, чтобы не начинать то, что прервёт пробуждение</p>
        </div>
        <span class="text-xs font-semibold text-slate-400 tabular-nums">${fittingTasks.length} вариантов подходят</span>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        ${fittingTasks.map(t => renderTaskRow(t, true)).join('')}
      </div>

      ${longerTasks.length > 0 ? `
        <div class="pt-3 border-t border-stone-100 dark:border-slate-800 space-y-2.5">
          <div class="text-xs font-semibold text-slate-400">
            Лучше оставить на более длинный сон (нужно больше ${formatMinutesHuman(windowAvailMin)}):
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
            ${longerTasks.map(t => renderTaskRow(t, false)).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  `;
  uiState.justCheckedActivityId = '';
}
