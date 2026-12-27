// Вкладка 4: Рост и вес (масштабируемый график норм ВОЗ от 0 до 5 лет с горизонтальным скроллом и историей замеров)

import { WHO_STANDARDS, getInterpolatedWhoForMonth } from '../data.js';
import { store, calculateBabyAge, isBreastfeedingEnded, markDeletedId } from '../state.js';
import { extractMlFromFeedingLog } from '../export-tools.js';
import { escapeHtml, generateEntityId, getTodayIso, formatDateRu, formatMinutesHuman, showToast, triggerHaptic } from '../utils.js';
import { saveAppState } from '../firebase.js';

const VALID_ZOOM_SPANS = [3, 6, 12, 60];

let growthZoomMonths = 3;
let growthScrollStartMonth = null;
let selectedGrowthPointId = null;
let currentRenderChartMeta = null;

function formatMonthTickShort(m, detailed = false) {
  if (m === 0) return '0';
  if (m < 12) return detailed ? `${m} мес.` : `${m}м`;
  const y = Math.floor(m / 12);
  const rem = m % 12;
  if (rem === 0) return detailed ? `${y} г.` : `${y}г`;
  return `${y}г ${rem}м`;
}

function formatAgeMonthsCompact(m) {
  const rounded = Math.round(m * 10) / 10;
  if (rounded < 1) {
    const days = Math.max(0, Math.round(m * 30.4375));
    return `${days} дн.`;
  }
  if (rounded < 12) return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)} мес.`;
  const fullM = Math.floor(rounded);
  const y = Math.floor(fullM / 12);
  const rem = Math.round((rounded - y * 12) * 10) / 10;
  return rem > 0 ? `${y} г. ${rem % 1 === 0 ? rem.toFixed(0) : rem.toFixed(1)} мес.` : `${y} г.`;
}

function formatVisibleRangeLabel(startM, endM) {
  const s = Math.max(0, Math.round(startM));
  const e = Math.max(s + 1, Math.round(endM));
  const fmt = (val) => {
    if (val === 0) return '0';
    if (val < 12) return `${val}`;
    const y = Math.floor(val / 12);
    const rem = val % 12;
    return rem === 0 ? `${y}г` : `${y}г ${rem}м`;
  };
  if (e <= 12) return `${s}–${e} мес.`;
  return `${fmt(s)} – ${fmt(e)}${e < 12 ? ' мес.' : ''}`;
}

function buildStandardSeriesUpTo(maxMonth, key) {
  const target = Math.max(0.5, Math.min(60, maxMonth));
  const out = [];
  for (let i = 0; i < WHO_STANDARDS.length; i++) {
    const cur = WHO_STANDARDS[i];
    if (cur.m <= target) {
      out.push({ m: cur.m, low: cur[key][0], med: cur[key][1], high: cur[key][2] });
      continue;
    }
    if (i > 0 && WHO_STANDARDS[i - 1].m < target) {
      const prev = WHO_STANDARDS[i - 1];
      const t = (target - prev.m) / (cur.m - prev.m || 1);
      out.push({
        m: target,
        low: prev[key][0] + (cur[key][0] - prev[key][0]) * t,
        med: prev[key][1] + (cur[key][1] - prev[key][1]) * t,
        high: prev[key][2] + (cur[key][2] - prev[key][2]) * t
      });
    }
    break;
  }
  return out;
}

function computeDynamicYBounds(metric, stdSeries, userValues) {
  const lows = stdSeries.map(s => s.low);
  const highs = stdSeries.map(s => s.high);
  const allVals = [...lows, ...highs, ...userValues].filter(v => Number.isFinite(v));
  const rawMin = allVals.length ? Math.min(...allVals) : (metric === 'weight' ? 2 : 45);
  const rawMax = allVals.length ? Math.max(...allVals) : (metric === 'weight' ? 12 : 85);
  const rawSpan = Math.max(1, rawMax - rawMin);

  let step;
  let pad;
  if (metric === 'weight') {
    pad = rawSpan <= 6 ? 0.5 : 0.8;
    step = rawSpan <= 7 ? 1 : rawSpan <= 14 ? 2 : 3;
  } else {
    pad = rawSpan <= 25 ? 2 : 3.5;
    step = rawSpan <= 40 ? 5 : 10;
  }

  let yMin = Math.max(0, Math.floor((rawMin - pad) / step) * step);
  let yMax = Math.ceil((rawMax + pad) / step) * step;
  if (yMax - yMin < step * 2) {
    yMax = yMin + step * 2;
  }

  const ticks = [];
  for (let v = yMin; v <= yMax + 0.001; v += step) {
    ticks.push(Math.round(v * 10) / 10);
  }
  return { yMin, yMax, ticks };
}

export function setGrowthMetric(metric) {
  store.appState.growthMetric = metric === 'height' ? 'height' : 'weight';
  store.appState.uiUpdatedAt = Date.now();
  saveAppState();
  renderGrowthTab();
}

export function setGrowthZoom(months) {
  const next = VALID_ZOOM_SPANS.includes(Number(months)) ? Number(months) : 3;
  if (growthZoomMonths === next) return;
  growthZoomMonths = next;
  growthScrollStartMonth = null; // перецентрируем на текущий возраст/замер при смене масштаба
  renderGrowthTab();
}

export function shiftGrowthChartScroll(dir) {
  const scrollEl = document.getElementById('who-chart-scroll');
  const meta = currentRenderChartMeta;
  if (!scrollEl || !meta || meta.pxPerMonth <= 0) return;

  const stepPx = Math.max(80, Math.round(meta.spanMonths * 0.85 * meta.pxPerMonth));
  const maxScroll = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
  const nextLeft = Math.max(0, Math.min(maxScroll, scrollEl.scrollLeft + (dir >= 0 ? stepPx : -stepPx)));

  if (typeof scrollEl.scrollTo === 'function') {
    scrollEl.scrollTo({ left: nextLeft, behavior: 'smooth' });
  } else {
    scrollEl.scrollLeft = nextLeft;
  }
}

export function scrollGrowthChartToCurrentAge() {
  const scrollEl = document.getElementById('who-chart-scroll');
  const meta = currentRenderChartMeta;
  if (!scrollEl || !meta || meta.pxPerMonth <= 0) return;

  const maxScroll = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
  const rawTarget = meta.defaultStartMonth <= 0 ? 0 : Math.round(meta.padL + meta.defaultStartMonth * meta.pxPerMonth);
  const targetLeft = Math.max(0, Math.min(maxScroll, rawTarget));
  if (typeof scrollEl.scrollTo === 'function') {
    scrollEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
  } else {
    scrollEl.scrollLeft = targetLeft;
  }
  onGrowthChartScroll();
}

export function onGrowthChartScroll() {
  const scrollEl = document.getElementById('who-chart-scroll');
  const rangeEl = document.getElementById('growth-visible-range-label');
  const meta = currentRenderChartMeta;
  if (!scrollEl || !meta || meta.pxPerMonth <= 0) return;

  const startM = Math.max(0, (scrollEl.scrollLeft - meta.padL) / meta.pxPerMonth);
  const visibleM = (scrollEl.clientWidth || meta.viewportW) / meta.pxPerMonth;
  const endM = Math.min(meta.scrollMaxMonth, startM + visibleM);
  growthScrollStartMonth = startM;
  if (rangeEl) {
    rangeEl.textContent = formatVisibleRangeLabel(startM, endM);
  }
}

export function selectGrowthPoint(recId) {
  selectedGrowthPointId = recId || null;
  renderGrowthTab();
}

export function addGrowthRecord(e) {
  if (e) e.preventDefault();
  const date = document.getElementById('growth-date-input')?.value || getTodayIso();
  const wRaw = document.getElementById('growth-weight-input')?.value;
  const hRaw = document.getElementById('growth-height-input')?.value;
  const weight = wRaw ? parseFloat(wRaw) : null;
  const height = hRaw ? parseFloat(hRaw) : null;

  if (!weight && !height) {
    showToast('Укажите вес или рост малыша');
    return;
  }

  const newId = generateEntityId('gr');
  store.appState.growthRecords.push({
    id: newId,
    date,
    weight,
    height,
    updatedAt: Date.now()
  });
  store.appState.growthRecords.sort((a, b) => a.date.localeCompare(b.date));
  selectedGrowthPointId = newId;

  const dobMs = new Date(store.appState.babyDob || getTodayIso()).getTime();
  const recMonths = Math.max(0, (new Date(date).getTime() - dobMs) / (86400000 * 30.4375));
  growthScrollStartMonth = Math.max(0, recMonths - growthZoomMonths * 0.65);

  const wInp = document.getElementById('growth-weight-input');
  const hInp = document.getElementById('growth-height-input');
  if (wInp) wInp.value = '';
  if (hInp) hInp.value = '';

  saveAppState();
  renderGrowthTab();
  triggerHaptic('success');
  showToast('Замер сохранён');
}

export function deleteGrowthRecord(recId) {
  markDeletedId('growth', recId, Date.now());
  store.appState.growthRecords = (store.appState.growthRecords || []).filter(r => r.id !== recId);
  if (selectedGrowthPointId === recId) selectedGrowthPointId = null;
  saveAppState();
  renderGrowthTab();
  triggerHaptic('warning');
  showToast('Замер удалён');
}

export function computeFeedingVolumeAndBalanceStats(appState = store.appState, daysCount = 14, nowMs = Date.now()) {
  const logs = Array.isArray(appState?.journalLogs) ? appState.journalLogs : [];
  const nowDate = new Date(nowMs);
  const todayStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0).getTime();

  const daily = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    const dayStart = todayStart - i * 86400000;
    const dayEnd = dayStart + 86400000;
    const dObj = new Date(dayStart);
    const label = `${String(dObj.getDate()).padStart(2, '0')}.${String(dObj.getMonth() + 1).padStart(2, '0')}`;

    let totalMl = 0;
    let formulaMl = 0;
    let breastMilkMl = 0;
    let bottleCount = 0;
    let breastCount = 0;

    for (const l of logs) {
      if (!l || l.type !== 'feeding') continue;
      const s = Number(l.startTime) || 0;
      if (!s || s < dayStart || s >= dayEnd) continue;

      const ml = extractMlFromFeedingLog(l);
      if (ml > 0) {
        totalMl += ml;
        const lowTitle = String(l.title || '').toLowerCase();
        if (lowTitle.includes('смесь')) {
          formulaMl += ml;
        } else {
          breastMilkMl += ml;
        }
      }
      if (l.subtype === 'bottle') bottleCount++;
      if (l.subtype === 'left' || l.subtype === 'right' || l.subtype === 'both') breastCount++;
    }

    daily.push({
      dateLabel: label,
      totalMl,
      formulaMl,
      breastMilkMl,
      bottleCount,
      breastCount
    });
  }

  const last7Days = daily.slice(-7);
  const activeMlDays7 = last7Days.filter(d => d.totalMl > 0);
  const weekTotalMl = last7Days.reduce((acc, d) => acc + d.totalMl, 0);
  const weekAvgMlPerActiveDay = activeMlDays7.length > 0 ? Math.round(weekTotalMl / activeMlDays7.length) : 0;
  const todayMl = daily.length ? daily[daily.length - 1].totalMl : 0;

  // Баланс левой и правой груди за 7 дней
  const weekCutoff = todayStart - 6 * 86400000;
  let leftCount = 0;
  let rightCount = 0;
  let bothCount = 0;
  let leftMin = 0;
  let rightMin = 0;

  for (const l of logs) {
    if (!l || l.type !== 'feeding') continue;
    const s = Number(l.startTime) || 0;
    if (!s || s < weekCutoff || s > nowMs + 60000) continue;
    const durMin = Math.max(0, Number(l.durationMin) || Math.round(((Number(l.endTime) || s) - s) / 60000));

    if (l.subtype === 'left') {
      leftCount++;
      leftMin += durMin;
    } else if (l.subtype === 'right') {
      rightCount++;
      rightMin += durMin;
    } else if (l.subtype === 'both') {
      bothCount++;
      const half = Math.round(durMin / 2);
      leftMin += half;
      rightMin += Math.max(0, durMin - half);
    }
  }

  const totalSideSessions = leftCount + rightCount;
  const leftSharePct = totalSideSessions > 0
    ? Math.round((leftCount / totalSideSessions) * 100)
    : (leftMin + rightMin > 0 ? Math.round((leftMin / (leftMin + rightMin)) * 100) : 50);
  const rightSharePct = totalSideSessions > 0 || (leftMin + rightMin > 0) ? 100 - leftSharePct : 50;

  // Ориентир суточного объёма по последнему весу (для малышей до 6 месяцев: ~150 мл/кг, но не более 950 мл)
  const latestWeightRec = [...(appState?.growthRecords || [])]
    .filter(r => Number(r?.weight) > 0)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
    .pop();
  const age = calculateBabyAge(appState?.babyDob);
  let targetDailyMlRange = null;
  if (latestWeightRec && age.monthsFloat < 7.5) {
    const w = Number(latestWeightRec.weight);
    const minRef = Math.min(900, Math.round(w * 135));
    const maxRef = Math.min(1000, Math.round(w * 165));
    targetDailyMlRange = { weightKg: w, minMl: minRef, maxMl: maxRef };
  }

  return {
    daily,
    todayMl,
    weekTotalMl,
    weekAvgMlPerActiveDay,
    activeMlDaysCount7: activeMlDays7.length,
    leftCount,
    rightCount,
    bothCount,
    leftMin,
    rightMin,
    leftSharePct,
    rightSharePct,
    hasBreastStats: (leftCount + rightCount + bothCount) > 0,
    hasMlStats: daily.some(d => d.totalMl > 0),
    targetDailyMlRange
  };
}

export function renderFeedingAnalyticsCard() {
  const card = document.getElementById('growth-feeding-analytics-card');
  if (!card) return;

  const appState = store.appState;
  const stats = computeFeedingVolumeAndBalanceStats(appState, 14);
  const bfEnded = isBreastfeedingEnded(appState);

  const maxMl = Math.max(300, ...stats.daily.map(d => d.totalMl));
  const barsHtml = stats.daily.map(d => {
    const pct = d.totalMl > 0 ? Math.max(10, Math.round((d.totalMl / maxMl) * 100)) : 0;
    const isToday = d.dateLabel === stats.daily[stats.daily.length - 1].dateLabel;
    return `
      <div class="flex flex-col items-center gap-1 min-w-0">
        <div class="w-full h-24 rounded-lg bg-warmgray/80 dark:bg-slate-800/80 flex items-end overflow-hidden p-0.5" title="${escapeHtml(d.dateLabel)}: ${d.totalMl} мл">
          <div class="w-full rounded-md transition-all ${isToday ? 'bg-rose-500' : d.totalMl > 0 ? 'bg-sky-500/85' : 'bg-transparent'}" style="height:${pct}%"></div>
        </div>
        <span class="text-[9px] font-semibold tabular-nums ${isToday ? 'text-rose-500 font-bold' : 'text-slate-400'}">${escapeHtml(d.dateLabel.slice(0, 2))}</span>
      </div>
    `;
  }).join('');

  const balanceBlockHtml = !bfEnded ? `
    <div class="pt-3 border-t border-stone-100 dark:border-slate-800 space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span class="font-bold text-slate-800 dark:text-slate-100">Баланс левой и правой груди (за 7 дней)</span>
        <span class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          ${stats.hasBreastStats ? `Л: ${stats.leftCount} (${formatMinutesHuman(stats.leftMin)}) · П: ${stats.rightCount} (${formatMinutesHuman(stats.rightMin)})${stats.bothCount > 0 ? ` · Обе: ${stats.bothCount}` : ''}` : 'Пока нет отметок'}
        </span>
      </div>
      ${stats.hasBreastStats ? `
        <div class="space-y-1">
          <div class="w-full h-2.5 rounded-full bg-stone-100 dark:bg-slate-800 overflow-hidden flex">
            <div class="h-full bg-rose-500 transition-all" style="width:${stats.leftSharePct}%"></div>
            <div class="h-full bg-amber-400 transition-all" style="width:${stats.rightSharePct}%"></div>
          </div>
          <div class="flex items-center justify-between text-[11px] font-bold tabular-nums">
            <span class="text-rose-600 dark:text-rose-300">Левая: ${stats.leftSharePct}%</span>
            <span class="text-amber-700 dark:text-amber-300">Правая: ${stats.rightSharePct}%</span>
          </div>
        </div>
      ` : `
        <p class="text-[11px] text-slate-400">Отмечайте левую или правую грудь в «Журнале», чтобы видеть симметрию прикладываний.</p>
      `}
    </div>
  ` : '';

  card.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-6 space-y-4 shadow-2xs">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">Объём питания и баланс груди</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">Динамика миллилитров (смесь и сцеженное молоко) за 14 дней</p>
        </div>
        ${stats.targetDailyMlRange ? `
          <span class="px-2.5 py-1 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold tabular-nums">
            Ориентир (${stats.targetDailyMlRange.weightKg} кг): ${stats.targetDailyMlRange.minMl}–${stats.targetDailyMlRange.maxMl} мл/сут
          </span>
        ` : ''}
      </div>

      <div class="grid grid-cols-3 gap-2 sm:gap-3">
        <div class="p-3 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-100/80 dark:border-rose-900/40">
          <div class="text-[10px] sm:text-[11px] font-semibold text-rose-700 dark:text-rose-300">Сегодня</div>
          <div class="font-display font-extrabold text-sm sm:text-lg text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${stats.todayMl > 0 ? `${stats.todayMl} мл` : '0 мл'}</div>
        </div>
        <div class="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-100/80 dark:border-sky-900/40">
          <div class="text-[10px] sm:text-[11px] font-semibold text-sky-700 dark:text-sky-300">Среднее / день</div>
          <div class="font-display font-extrabold text-sm sm:text-lg text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${stats.weekAvgMlPerActiveDay > 0 ? `${stats.weekAvgMlPerActiveDay} мл` : '—'}</div>
        </div>
        <div class="p-3 rounded-2xl bg-warmgray/80 dark:bg-slate-800/80 border border-stone-200/70 dark:border-slate-700">
          <div class="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400">За 7 дней</div>
          <div class="font-display font-extrabold text-sm sm:text-lg text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${stats.weekTotalMl > 0 ? `${stats.weekTotalMl} мл` : '—'}</div>
        </div>
      </div>

      ${stats.hasMlStats ? `
        <div class="space-y-1.5">
          <div class="grid grid-flow-col auto-cols-fr gap-1 sm:gap-1.5">
            ${barsHtml}
          </div>
          <div class="text-[10px] text-slate-400 text-right tabular-nums">Максимум на графике: ${maxMl} мл</div>
        </div>
      ` : `
        <div class="py-3 px-3 rounded-2xl bg-warmgray/50 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400 text-center">
          Указывайте миллилитры при записи бутылочки или сцеженного молока — здесь появится график суточного объёма.
        </div>
      `}

      ${balanceBlockHtml}
    </div>
  `;
}

export function renderGrowthTab() {
  const appState = store.appState;
  const metric = appState.growthMetric === 'height' ? 'height' : 'weight';
  const unit = metric === 'weight' ? 'кг' : 'см';
  const btnW = document.getElementById('growth-metric-weight');
  const btnH = document.getElementById('growth-metric-height');
  if (btnW) btnW.className = metric === 'weight' ? 'px-3 py-1 rounded-lg text-xs font-bold bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'px-3 py-1 rounded-lg text-xs font-bold text-slate-500 dark:text-slate-400';
  if (btnH) btnH.className = metric === 'height' ? 'px-3 py-1 rounded-lg text-xs font-bold bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs' : 'px-3 py-1 rounded-lg text-xs font-bold text-slate-500 dark:text-slate-400';

  const chartWrap = document.getElementById('who-chart-wrapper');
  const listWrap = document.getElementById('growth-records-list');
  if (!chartWrap) return;

  const isBoy = appState.babyGender === 'boy';
  const gender = isBoy ? 'boy' : 'girl';
  const key = metric === 'weight' ? (isBoy ? 'wB' : 'wG') : (isBoy ? 'hB' : 'hG');

  const dobMs = new Date(appState.babyDob || getTodayIso()).getTime();
  const ageInfo = calculateBabyAge(appState.babyDob);
  const babyAgeMonths = Math.max(0, Math.min(60, ageInfo.monthsFloat || 0));

  const userPointsRaw = (appState.growthRecords || [])
    .filter(r => (metric === 'weight' ? r.weight : r.height) !== null && (metric === 'weight' ? r.weight : r.height) !== undefined)
    .map(r => {
      const m = Math.max(0, Math.min(60, (new Date(r.date).getTime() - dobMs) / (86400000 * 30.4375)));
      const val = metric === 'weight' ? Number(r.weight) : Number(r.height);
      return {
        id: r.id,
        m,
        val,
        dateIso: r.date,
        date: formatDateRu(r.date)
      };
    });

  const maxRecordMonth = userPointsRaw.reduce((mx, p) => Math.max(mx, p.m), 0);
  const spanMonths = growthZoomMonths;
  const activeFocusMonth = Math.max(babyAgeMonths, maxRecordMonth);
  const scrollMaxMonth = spanMonths >= 60
    ? 60
    : Math.min(60, Math.max(12, spanMonths * 2, Math.ceil((activeFocusMonth + spanMonths) / 3) * 3));

  const stdSeries = buildStandardSeriesUpTo(scrollMaxMonth, key);
  const { yMin, yMax, ticks: yTicks } = computeDynamicYBounds(
    metric,
    stdSeries,
    userPointsRaw.filter(p => p.m <= scrollMaxMonth).map(p => p.val)
  );

  const yAxisW = 46;
  const rawWrapW = chartWrap.clientWidth || (typeof window !== 'undefined' && window.innerWidth ? Math.min(920, Math.max(300, window.innerWidth - 64)) : 540);
  const viewportW = Math.max(250, rawWrapW - yAxisW - 4);
  const H = 300;
  const padL = 18;
  const padR = 24;
  const padT = 22;
  const padB = 30;
  const plotH = H - padT - padB;

  const pxPerMonth = spanMonths >= 60
    ? Math.max(7.5, (viewportW - padL - padR) / 60)
    : Math.max(70, (viewportW - padL) / spanMonths);
  const plotTotalW = Math.max(viewportW, Math.round(padL + scrollMaxMonth * pxPerMonth + padR));

  const xScale = (m) => padL + Math.max(0, Math.min(scrollMaxMonth, m)) * pxPerMonth;
  const yScale = (val) => {
    const clamped = Math.max(yMin, Math.min(yMax, val));
    return padT + plotH - ((clamped - yMin) / (yMax - yMin || 1)) * plotH;
  };

  const upperPts = stdSeries.map(s => `${xScale(s.m).toFixed(1)},${yScale(s.high).toFixed(1)}`);
  const lowerPts = [...stdSeries].reverse().map(s => `${xScale(s.m).toFixed(1)},${yScale(s.low).toFixed(1)}`);
  const medianPts = stdSeries.map(s => `${xScale(s.m).toFixed(1)},${yScale(s.med).toFixed(1)}`).join(' ');

  const userPoints = userPointsRaw.map(p => ({
    ...p,
    x: xScale(p.m),
    y: yScale(p.val)
  }));
  const userPolyline = userPoints.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  // Определяем активную (выбранную или последнюю) точку для детальной карточки
  const activePoint = userPoints.find(p => p.id === selectedGrowthPointId)
    || (userPoints.length > 0 ? userPoints[userPoints.length - 1] : null);

  // Шаг делений по оси X (месяцы)
  const majorStepM = spanMonths <= 6 ? 1 : spanMonths <= 12 ? (viewportW < 360 ? 2 : 1) : 6;
  const xMajorTicks = [];
  for (let m = 0; m <= scrollMaxMonth; m += majorStepM) {
    xMajorTicks.push(m);
  }
  const xHalfTicks = [];
  if (spanMonths === 3) {
    for (let m = 0.5; m < scrollMaxMonth; m += 1) {
      xHalfTicks.push(m);
    }
  }

  // Начальный скролл: к текущему возрасту/последнему замеру или сохранённому положению
  const focusM = maxRecordMonth > 0 && Math.abs(maxRecordMonth - babyAgeMonths) <= 6
    ? Math.max(babyAgeMonths, maxRecordMonth)
    : (maxRecordMonth > 0 && babyAgeMonths === 0 ? maxRecordMonth : babyAgeMonths);
  const maxStartM = Math.max(0, scrollMaxMonth - spanMonths);
  const defaultStartMonth = spanMonths >= 60
    ? 0
    : Math.max(0, Math.min(maxStartM, focusM - spanMonths * 0.65));
  const initialStartMonth = growthScrollStartMonth !== null
    ? Math.max(0, Math.min(maxStartM, growthScrollStartMonth))
    : defaultStartMonth;
  const initialEndMonth = Math.min(scrollMaxMonth, initialStartMonth + spanMonths);

  currentRenderChartMeta = {
    spanMonths,
    scrollMaxMonth,
    pxPerMonth,
    padL,
    viewportW,
    defaultStartMonth
  };

  // Подписи значений рядом с точками (прячем, если точки слишком близко по X, чтобы не налезали друг на друга)
  let lastLabelX = -999;
  const pointLabelsSvg = userPoints.map((p, idx) => {
    const isLatestOrSelected = activePoint && p.id === activePoint.id;
    const tooClose = !isLatestOrSelected && (p.x - lastLabelX) < 38;
    if (tooClose) return '';
    lastLabelX = p.x;
    const placeBelow = p.y - 14 < padT + 8;
    const ly = placeBelow ? p.y + 17 : p.y - 10;
    const valStr = `${p.val}`;
    const anchor = idx === 0 && p.x < 34 ? 'start' : (p.x > plotTotalW - 34 ? 'end' : 'middle');
    return `
      <text x="${p.x.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" font-size="10.5" font-weight="700" class="${isLatestOrSelected ? 'fill-rose-600 dark:fill-rose-300' : 'fill-slate-700 dark:fill-slate-200'}">${escapeHtml(valStr)}</text>
    `;
  }).join('');

  const showAgeMarker = babyAgeMonths >= 0 && babyAgeMonths <= scrollMaxMonth;
  const ageX = xScale(babyAgeMonths);

  const zoomOptions = [
    { span: 3, label: '3 мес.' },
    { span: 6, label: '6 мес.' },
    { span: 12, label: '1 год' },
    { span: 60, label: '5 лет' }
  ];

  const zoomBarHtml = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-1 bg-warmgray dark:bg-slate-800 p-1 rounded-xl">
        ${zoomOptions.map(opt => {
          const isSel = spanMonths === opt.span;
          return `
            <button type="button" onclick="setGrowthZoom(${opt.span})" class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
              isSel
                ? 'bg-rose-500 text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }">${opt.label}</button>
          `;
        }).join('')}
      </div>
      ${spanMonths < 60 ? `
        <div class="flex items-center gap-1">
          <button type="button" onclick="shiftGrowthChartScroll(-1)" aria-label="Прокрутить влево" class="w-7 h-7 rounded-lg bg-warmgray dark:bg-slate-800 hover:bg-stone-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition cursor-pointer">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <button type="button" onclick="scrollGrowthChartToCurrentAge()" title="Перейти к текущему возрасту" class="px-2.5 h-7 rounded-lg bg-warmgray/90 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums transition cursor-pointer">
            <span id="growth-visible-range-label">${escapeHtml(formatVisibleRangeLabel(initialStartMonth, initialEndMonth))}</span>
          </button>
          <button type="button" onclick="shiftGrowthChartScroll(1)" aria-label="Прокрутить вправо" class="w-7 h-7 rounded-lg bg-warmgray dark:bg-slate-800 hover:bg-stone-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition cursor-pointer">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </button>
        </div>
      ` : `
        <span class="text-[11px] font-semibold text-slate-400">Обзор 0–5 лет</span>
      `}
    </div>
  `;

  let activeDetailHtml = '';
  if (activePoint) {
    const whoRef = getInterpolatedWhoForMonth(activePoint.m, gender);
    const refText = metric === 'weight' ? whoRef.weightRange : whoRef.heightRange;
    activeDetailHtml = `
      <div class="px-3 py-2 rounded-xl bg-warmgray/75 dark:bg-slate-800/80 border border-stone-200/60 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0"></span>
          <span class="font-bold text-slate-800 dark:text-slate-100">${escapeHtml(activePoint.date)} (${escapeHtml(formatAgeMonthsCompact(activePoint.m))}):</span>
          <span class="font-extrabold text-rose-600 dark:text-rose-300 tabular-nums">${activePoint.val} ${unit}</span>
        </div>
        <span class="text-slate-500 dark:text-slate-400">Норма ВОЗ для этого возраста: <strong class="text-slate-700 dark:text-slate-200">${escapeHtml(refText)}</strong></span>
      </div>
    `;
  }

  chartWrap.innerHTML = `
    ${zoomBarHtml}

    <div class="flex items-stretch rounded-2xl border border-stone-200/70 dark:border-slate-800 bg-warmgray/25 dark:bg-slate-950/40 overflow-hidden">
      <!-- Фиксированная ось Y слева -->
      <div class="w-[46px] shrink-0 bg-white/95 dark:bg-slate-900/95 border-r border-stone-200/70 dark:border-slate-800">
        <svg width="${yAxisW}" height="${H}" viewBox="0 0 ${yAxisW} ${H}" class="block shrink-0 select-none">
          <text x="${yAxisW - 8}" y="13" text-anchor="end" font-size="9.5" font-weight="700" class="fill-slate-400">${unit}</text>
          ${yTicks.map(v => `
            <line x1="${yAxisW - 5}" y1="${yScale(v).toFixed(1)}" x2="${yAxisW}" y2="${yScale(v).toFixed(1)}" class="stroke-slate-300 dark:stroke-slate-700" stroke-width="1" />
            <text x="${yAxisW - 8}" y="${(yScale(v) + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" class="fill-slate-500 dark:fill-slate-400">${v}</text>
          `).join('')}
        </svg>
      </div>

      <!-- Прокручиваемая область графика -->
      <div id="who-chart-scroll" onscroll="onGrowthChartScroll()" class="flex-1 min-w-0 overflow-x-auto">
        <svg width="${plotTotalW}" height="${H}" viewBox="0 0 ${plotTotalW} ${H}" class="block max-w-none shrink-0 select-none">
          <!-- Горизонтальные линии сетки -->
          ${yTicks.map(v => `
            <line x1="0" y1="${yScale(v).toFixed(1)}" x2="${plotTotalW}" y2="${yScale(v).toFixed(1)}" class="stroke-stone-200/90 dark:stroke-slate-800" stroke-width="1" stroke-dasharray="3 3" />
          `).join('')}

          <!-- Полумесячные линии (в масштабе 3 мес.) -->
          ${xHalfTicks.map(m => `
            <line x1="${xScale(m).toFixed(1)}" y1="${padT}" x2="${xScale(m).toFixed(1)}" y2="${H - padB}" class="stroke-stone-200/60 dark:stroke-slate-800/60" stroke-width="1" stroke-dasharray="2 4" />
          `).join('')}

          <!-- Вертикальные линии и подписи месяцев -->
          ${xMajorTicks.map((m, idx) => {
            const tx = xScale(m);
            const anchor = idx === 0 ? 'start' : (m === scrollMaxMonth ? 'end' : 'middle');
            return `
              <line x1="${tx.toFixed(1)}" y1="${padT}" x2="${tx.toFixed(1)}" y2="${H - padB}" class="stroke-stone-200/80 dark:stroke-slate-800" stroke-width="1" />
              <text x="${tx.toFixed(1)}" y="${H - 9}" text-anchor="${anchor}" font-size="10.5" font-weight="600" class="fill-slate-500 dark:fill-slate-400">${formatMonthTickShort(m, spanMonths <= 6)}</text>
            `;
          }).join('')}

          <!-- Коридор ВОЗ 15–85 перцентиль и медиана -->
          <polygon points="${upperPts.concat(lowerPts).join(' ')}" fill="#f43f5e" fill-opacity="0.13" />
          <polyline fill="none" stroke="#f43f5e" stroke-opacity="0.55" stroke-width="1.75" stroke-dasharray="5 4" points="${medianPts}" />

          <!-- Маркер текущего возраста малыша -->
          ${showAgeMarker ? `
            <line x1="${ageX.toFixed(1)}" y1="${padT}" x2="${ageX.toFixed(1)}" y2="${H - padB}" class="stroke-indigo-400/70 dark:stroke-indigo-400/60" stroke-width="1.25" stroke-dasharray="3 3" />
            <text x="${Math.min(plotTotalW - 6, Math.max(6, ageX)).toFixed(1)}" y="${padT - 7}" text-anchor="${ageX < 36 ? 'start' : ageX > plotTotalW - 36 ? 'end' : 'middle'}" font-size="9.5" font-weight="700" class="fill-indigo-500 dark:fill-indigo-300">Сейчас</text>
          ` : ''}

          <!-- Кривая замеров малыша -->
          ${userPoints.length > 1 ? `<polyline fill="none" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" class="stroke-slate-900 dark:stroke-slate-100" points="${userPolyline}" />` : ''}

          <!-- Точки замеров -->
          ${userPoints.map(p => {
            const isActive = activePoint && p.id === activePoint.id;
            return `
              <g onclick="selectGrowthPoint('${escapeHtml(p.id)}')" class="cursor-pointer">
                ${isActive ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="10" fill="#f43f5e" fill-opacity="0.2" />` : ''}
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isActive ? '6' : '5'}" fill="#f43f5e" stroke="#ffffff" stroke-width="2">
                  <title>${p.date}: ${p.val} ${unit}</title>
                </circle>
              </g>
            `;
          }).join('')}

          ${pointLabelsSvg}
        </svg>
      </div>
    </div>

    ${activeDetailHtml}

    <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
      <div class="flex flex-wrap items-center gap-3">
        <span class="inline-flex items-center gap-1.5"><span class="w-3 h-2 rounded-xs bg-rose-500/20 border border-rose-400/50 inline-block"></span>Коридор ВОЗ (15–85%)</span>
        <span class="inline-flex items-center gap-1.5"><span class="w-3 h-0.5 bg-slate-900 dark:bg-slate-100 inline-block"></span>Замеры малыша</span>
      </div>
      ${spanMonths < 60 ? '<span>Листайте график влево и вправо ↔</span>' : ''}
    </div>
  `;

  // Устанавливаем горизонтальный скролл на нужный участок
  const scrollEl = document.getElementById('who-chart-scroll');
  if (scrollEl && spanMonths < 60) {
    const maxScroll = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
    const rawTarget = initialStartMonth <= 0 ? 0 : Math.round(padL + initialStartMonth * pxPerMonth);
    const targetLeft = Math.max(0, Math.min(maxScroll, rawTarget));
    scrollEl.scrollLeft = targetLeft;
    onGrowthChartScroll();
  }

  if (listWrap) {
    const recs = [...(appState.growthRecords || [])].reverse();
    if (recs.length === 0) {
      listWrap.innerHTML = `<div class="py-5 text-center text-xs text-slate-400">Добавьте первый замер веса или роста выше, чтобы увидеть точку на кривой ВОЗ.</div>`;
    } else {
      listWrap.innerHTML = recs.map(r => `
        <div class="py-2.5 flex items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-3">
            <span class="font-bold text-slate-700 dark:text-slate-200">${formatDateRu(r.date)}</span>
            ${r.weight ? `<span class="px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 font-semibold">${r.weight} кг</span>` : ''}
            ${r.height ? `<span class="px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-300 font-semibold">${r.height} см</span>` : ''}
          </div>
          <button type="button" onclick="deleteGrowthRecord('${escapeHtml(r.id)}')" class="text-slate-400 hover:text-rose-500 p-1">Удалить</button>
        </div>
      `).join('');
    }
  }
  renderFeedingAnalyticsCard();
}
