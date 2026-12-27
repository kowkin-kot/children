// Ежемесячная итоговая открытка: расчёт статистики месяца, превью и экспорт PNG-карточки

import { PRIMARY_TEETH } from './data.js';
import { store, calculateBabyAge } from './state.js';
import { extractMlFromFeedingLog } from './export-tools.js';
import { escapeHtml, getTodayIso, formatMinutesHuman, showToast, triggerHaptic } from './utils.js';

const MONTHS_RU_NOM = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

const MONTHS_RU_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];

let selectedRecapMonthIso = '';

function getCurrentMonthIso(nowMs = Date.now()) {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthTitleRu(monthIso) {
  const [yStr, mStr] = String(monthIso || '').split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || m < 1 || m > 12) return monthIso;
  return `${MONTHS_RU_NOM[m - 1]} ${y}`;
}

function shiftMonthIso(monthIso, delta) {
  const [yStr, mStr] = String(monthIso || getCurrentMonthIso()).split('-');
  const dt = new Date(Number(yStr) || 2025, (Number(mStr) || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function getMonthDateBounds(monthIso) {
  const [yStr, mStr] = String(monthIso || getCurrentMonthIso()).split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = Math.max(1, Math.min(12, Number(mStr) || (new Date().getMonth() + 1)));
  const startMs = new Date(y, m - 1, 1, 0, 0, 0, 0).getTime();
  const endMs = new Date(y, m, 1, 0, 0, 0, 0).getTime();
  const daysInMonth = new Date(y, m, 0).getDate();
  return { startMs, endMs, daysInMonth, year: y, month: m };
}

export function computeMonthlyRecap(appState, monthIso = '', nowMs = Date.now()) {
  const targetMonth = /^\d{4}-\d{2}$/.test(monthIso) ? monthIso : getCurrentMonthIso(nowMs);
  const { startMs, endMs, daysInMonth } = getMonthDateBounds(targetMonth);
  const effectiveEndMs = Math.min(endMs, nowMs);
  const logs = Array.isArray(appState?.journalLogs) ? appState.journalLogs : [];

  let sleepTotalMin = 0;
  let feedCount = 0;
  let bottleMlTotal = 0;
  let diaperCount = 0;
  let walksCount = 0;
  let bathsCount = 0;
  const activeDayKeys = new Set();

  for (const log of logs) {
    if (!log || !log.startTime) continue;
    const s = Number(log.startTime);
    const durMin = Math.max(0, Number(log.durationMin) || 0);
    const e = Math.max(s, Number(log.endTime) || (s + durMin * 60000));

    const overlaps = e > s ? (s < effectiveEndMs && e > startMs) : (s >= startMs && s < effectiveEndMs);
    if (!overlaps) continue;

    const clippedStart = Math.max(s, startMs);
    const clippedEnd = Math.min(e, effectiveEndMs);
    const dObj = new Date(clippedStart);
    activeDayKeys.add(`${dObj.getFullYear()}-${dObj.getMonth()}-${dObj.getDate()}`);

    if (log.type === 'sleep' && clippedEnd > clippedStart) {
      sleepTotalMin += Math.round((clippedEnd - clippedStart) / 60000);
    } else if ((log.type === 'feeding' || log.type === 'feeding_solids') && s >= startMs && s < effectiveEndMs) {
      feedCount++;
      bottleMlTotal += extractMlFromFeedingLog(log);
    } else if ((log.type === 'diaper_wet' || log.type === 'diaper_dirty') && s >= startMs && s < effectiveEndMs) {
      diaperCount++;
    } else if (log.type === 'walk' && s >= startMs && s < effectiveEndMs) {
      walksCount++;
    } else if (log.type === 'bath' && s >= startMs && s < effectiveEndMs) {
      bathsCount++;
    }
  }

  // Замеры роста за месяц и до месяца (для прироста)
  const sortedGrowth = [...(appState?.growthRecords || [])]
    .filter(r => r && r.date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const upToMonth = sortedGrowth.filter(r => r.date.slice(0, 7) <= targetMonth);
  const inMonth = sortedGrowth.filter(r => r.date.slice(0, 7) === targetMonth);
  const beforeMonth = sortedGrowth.filter(r => r.date.slice(0, 7) < targetMonth);

  const latestWeightRec = [...upToMonth].reverse().find(r => Number(r.weight) > 0) || null;
  const prevWeightRec = [...beforeMonth].reverse().find(r => Number(r.weight) > 0)
    || (inMonth.filter(r => Number(r.weight) > 0).length >= 2 ? inMonth.find(r => Number(r.weight) > 0) : null);

  const latestHeightRec = [...upToMonth].reverse().find(r => Number(r.height) > 0) || null;
  const prevHeightRec = [...beforeMonth].reverse().find(r => Number(r.height) > 0)
    || (inMonth.filter(r => Number(r.height) > 0).length >= 2 ? inMonth.find(r => Number(r.height) > 0) : null);

  const weightKg = latestWeightRec ? Number(latestWeightRec.weight) : null;
  const weightDeltaG = (latestWeightRec && prevWeightRec && latestWeightRec.id !== prevWeightRec.id)
    ? Math.round((Number(latestWeightRec.weight) - Number(prevWeightRec.weight)) * 1000)
    : null;

  const heightCm = latestHeightRec ? Number(latestHeightRec.height) : null;
  const heightDeltaCm = (latestHeightRec && prevHeightRec && latestHeightRec.id !== prevHeightRec.id)
    ? Number((Number(latestHeightRec.height) - Number(prevHeightRec.height)).toFixed(1))
    : null;

  // Зубы, появившиеся в этом месяце
  const teethMap = appState?.teethMap || {};
  const teethInMonth = PRIMARY_TEETH.filter(t => {
    const rec = teethMap[t.id];
    return rec?.erupted && rec?.date && rec.date.slice(0, 7) === targetMonth;
  });
  const totalEruptedTeeth = PRIMARY_TEETH.filter(t => teethMap[t.id]?.erupted).length;

  // Записи дневника в этом месяце
  const diaryInMonth = (appState?.diaryEntries || [])
    .filter(d => d && d.date && d.date.slice(0, 7) === targetMonth);

  const activeDays = activeDayKeys.size;
  const avgSleepPerActiveDayMin = activeDays > 0 ? Math.round(sleepTotalMin / activeDays) : 0;

  // Возраст к концу выбранного месяца
  const dobIso = appState?.babyDob || getTodayIso();
  const dobMs = new Date(dobIso).getTime();
  const ageAtMonthEnd = Math.max(0, Math.floor((Math.min(endMs - 86400000, nowMs) - dobMs) / (86400000 * 30.4375)));
  const currentAge = calculateBabyAge(dobIso);

  return {
    monthIso: targetMonth,
    monthTitle: formatMonthTitleRu(targetMonth),
    daysInMonth,
    babyName: (appState?.babyName || 'Малыш').trim(),
    babyGender: appState?.babyGender === 'boy' ? 'boy' : 'girl',
    ageLabel: targetMonth === getCurrentMonthIso(nowMs)
      ? currentAge.humanText
      : (ageAtMonthEnd === 0 ? 'до 1 мес.' : `${ageAtMonthEnd} мес.`),
    activeDays,
    sleepTotalMin,
    sleepTotalHoursStr: (sleepTotalMin / 60).toFixed(1),
    avgSleepPerActiveDayMin,
    feedCount,
    bottleMlTotal,
    diaperCount,
    walksCount,
    bathsCount,
    weightKg,
    weightDeltaG,
    heightCm,
    heightDeltaCm,
    teethInMonth,
    totalEruptedTeeth,
    diaryCount: diaryInMonth.length,
    highlights: diaryInMonth.slice(0, 3).map(d => d.title).filter(Boolean)
  };
}

export function shiftMonthlyRecapMonth(delta) {
  const cur = getCurrentMonthIso();
  if (!selectedRecapMonthIso) selectedRecapMonthIso = cur;
  const candidate = shiftMonthIso(selectedRecapMonthIso, delta);
  const dobMonth = (store.appState?.babyDob || cur).slice(0, 7);
  if (candidate > cur || candidate < dobMonth) return;
  selectedRecapMonthIso = candidate;
  renderMonthlyRecapCard();
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapTextLines(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

export async function downloadMonthlyRecapPng(shareMode = false) {
  const monthIso = selectedRecapMonthIso || getCurrentMonthIso();
  const data = computeMonthlyRecap(store.appState, monthIso);

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    showToast('Не удалось создать изображение');
    return;
  }

  // Тёплый кремово-пастельный фон открытки
  const bgGrad = ctx.createLinearGradient(0, 0, 1080, 1350);
  if (data.babyGender === 'boy') {
    bgGrad.addColorStop(0, '#FDFBF7');
    bgGrad.addColorStop(0.55, '#F2F7FB');
    bgGrad.addColorStop(1, '#FFF6ED');
  } else {
    bgGrad.addColorStop(0, '#FDFBF7');
    bgGrad.addColorStop(0.55, '#FFF3F5');
    bgGrad.addColorStop(1, '#FFF7ED');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1080, 1350);

  // Мягкие декоративные акценты без визуального шума
  ctx.fillStyle = data.babyGender === 'boy' ? 'rgba(56, 189, 248, 0.11)' : 'rgba(244, 63, 94, 0.10)';
  ctx.beginPath();
  ctx.arc(920, 160, 210, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(245, 158, 11, 0.10)';
  ctx.beginPath();
  ctx.arc(140, 1210, 240, 0, Math.PI * 2);
  ctx.fill();

  // Внутренняя карточка
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, 64, 64, 952, 1222, 48);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Верхний колонтитул
  ctx.fillStyle = '#F43F5E';
  ctx.font = '700 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('ИТОГИ МЕСЯЦА', 120, 152);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 26px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(data.ageLabel, 960, 152);
  ctx.textAlign = 'left';

  // Имя и месяц
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 66px system-ui, -apple-system, sans-serif';
  ctx.fillText(data.babyName, 120, 240);

  ctx.fillStyle = '#475569';
  ctx.font = '700 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(data.monthTitle, 120, 296);

  // Линия разделитель
  ctx.strokeStyle = '#F1F5F9';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(120, 336);
  ctx.lineTo(960, 336);
  ctx.stroke();

  // Сетка из 4 главных карточек метрик
  const cards = [
    {
      label: 'СНА ЗА МЕСЯЦ',
      value: data.sleepTotalMin > 0 ? `${data.sleepTotalHoursStr} ч` : '—',
      sub: data.avgSleepPerActiveDayMin > 0 ? `в среднем ${formatMinutesHuman(data.avgSleepPerActiveDayMin)} / день` : 'отмечайте сны в журнале',
      bg: '#EEF2FF',
      accent: '#4F46E5'
    },
    {
      label: 'КОРМЛЕНИЙ',
      value: data.feedCount > 0 ? `${data.feedCount}` : '—',
      sub: data.bottleMlTotal > 0 ? `бутылочка: ${data.bottleMlTotal} мл` : (data.activeDays > 0 ? `за ${data.activeDays} дн. с записями` : 'нет отметок'),
      bg: '#FFF1F2',
      accent: '#E11D48'
    },
    {
      label: 'ВЕС И РОСТ',
      value: data.weightKg !== null ? `${data.weightKg} кг` : (data.heightCm !== null ? `${data.heightCm} см` : '—'),
      sub: [
        data.weightDeltaG !== null ? `${data.weightDeltaG > 0 ? '+' : ''}${data.weightDeltaG} г` : '',
        data.heightCm !== null ? `${data.heightCm} см${data.heightDeltaCm !== null && data.heightDeltaCm !== 0 ? ` (${data.heightDeltaCm > 0 ? '+' : ''}${data.heightDeltaCm})` : ''}` : ''
      ].filter(Boolean).join(' · ') || 'добавьте замер в разделе «Замеры»',
      bg: '#ECFDF5',
      accent: '#059669'
    },
    {
      label: 'ЗАБОТА И РИТМ',
      value: data.diaperCount > 0 ? `${data.diaperCount} см.` : `${data.walksCount} прог.`,
      sub: `прогулок: ${data.walksCount} · купаний: ${data.bathsCount}`,
      bg: '#F0F9FF',
      accent: '#0284C7'
    }
  ];

  cards.forEach((c, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 120 + col * 430;
    const y = 374 + row * 238;
    const w = 410;
    const h = 212;

    ctx.fillStyle = c.bg;
    drawRoundedRect(ctx, x, y, w, h, 32);
    ctx.fill();

    ctx.fillStyle = c.accent;
    ctx.font = '800 21px system-ui, -apple-system, sans-serif';
    ctx.fillText(c.label, x + 28, y + 48);

    ctx.fillStyle = '#0F172A';
    ctx.font = '800 58px system-ui, -apple-system, sans-serif';
    ctx.fillText(c.value, x + 28, y + 124);

    ctx.fillStyle = '#475569';
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    const subLines = wrapTextLines(ctx, c.sub, w - 56, 2);
    subLines.forEach((line, li) => {
      ctx.fillText(line, x + 28, y + 168 + li * 26);
    });
  });

  // Блок достижений и зубов
  ctx.fillStyle = '#FAF8F5';
  drawRoundedRect(ctx, 120, 868, 840, 290, 32);
  ctx.fill();
  ctx.strokeStyle = '#E7E5E4';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#D97706';
  ctx.font = '800 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('ПАМЯТНЫЕ СОБЫТИЯ МЕСЯЦА', 152, 918);

  const highlightLines = [];
  if (data.teethInMonth.length > 0) {
    highlightLines.push(`Прорезалось зубов: ${data.teethInMonth.length} (всего ${data.totalEruptedTeeth})`);
  } else if (data.totalEruptedTeeth > 0) {
    highlightLines.push(`Молочных зубов к этому месяцу: ${data.totalEruptedTeeth} из 20`);
  }
  data.highlights.forEach(h => highlightLines.push(`• ${h}`));
  if (highlightLines.length === 0) {
    highlightLines.push('Тёплые воспоминания и первые улыбки каждый день.');
  }

  ctx.fillStyle = '#1E293B';
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  let curY = 974;
  for (const rawLine of highlightLines.slice(0, 4)) {
    const wrapped = wrapTextLines(ctx, rawLine, 776, 1);
    ctx.fillText(wrapped[0] || rawLine, 152, curY);
    curY += 48;
  }

  // Нижний колонтитул
  const todayObj = new Date();
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Сохранено ${todayObj.getDate()} ${MONTHS_RU_GEN[todayObj.getMonth()]} ${todayObj.getFullYear()}`, 120, 1228);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#F43F5E';
  ctx.font = '800 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('Малыш+', 960, 1228);
  ctx.textAlign = 'left';

  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    showToast('Не удалось сформировать PNG');
    return;
  }

  const filename = `malysh-card-${monthIso}.png`;
  if (shareMode && navigator.share && typeof File !== 'undefined') {
    try {
      const file = new File([blob], filename, { type: 'image/png' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${data.babyName} — ${data.monthTitle}`,
          text: `Итоги месяца для ${data.babyName} (${data.monthTitle})`,
          files: [file]
        });
        triggerHaptic('success');
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  triggerHaptic('success');
  showToast(`Открытка «${data.monthTitle}» сохранена`);
}

export function renderMonthlyRecapCard() {
  const container = document.getElementById('diary-monthly-recap-card');
  if (!container) return;

  const curMonth = getCurrentMonthIso();
  const dobMonth = (store.appState?.babyDob || curMonth).slice(0, 7);
  if (!selectedRecapMonthIso || selectedRecapMonthIso > curMonth) {
    selectedRecapMonthIso = curMonth;
  }
  if (selectedRecapMonthIso < dobMonth) {
    selectedRecapMonthIso = dobMonth;
  }

  const recap = computeMonthlyRecap(store.appState, selectedRecapMonthIso);
  const canPrev = selectedRecapMonthIso > dobMonth;
  const canNext = selectedRecapMonthIso < curMonth;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const weightValStr = recap.weightKg !== null ? `${recap.weightKg} кг` : '—';
  const growthSubParts = [];
  if (recap.weightDeltaG !== null && recap.weightDeltaG !== 0) {
    growthSubParts.push(`${recap.weightDeltaG > 0 ? '+' : ''}${recap.weightDeltaG} г`);
  }
  if (recap.heightCm !== null) {
    growthSubParts.push(`${recap.heightCm} см${recap.heightDeltaCm !== null && recap.heightDeltaCm !== 0 ? ` (${recap.heightDeltaCm > 0 ? '+' : ''}${recap.heightDeltaCm})` : ''}`);
  }

  container.innerHTML = `
    <div class="bg-gradient-to-br from-rose-50/80 via-white to-amber-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-rose-950/25 rounded-3xl border border-rose-200/70 dark:border-slate-800 p-4 sm:p-6 space-y-4 shadow-2xs">
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="min-w-0">
          <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">Итоговая открытка месяца</h2>
          <p class="text-xs text-slate-500 dark:text-slate-400">Автоматическая сводка достижений для семейного альбома</p>
        </div>
        <div class="flex items-center gap-1 bg-white dark:bg-slate-800 border border-stone-200/80 dark:border-slate-700 p-1 rounded-xl shrink-0">
          <button type="button" onclick="shiftMonthlyRecapMonth(-1)" ${canPrev ? '' : 'disabled'} aria-label="Предыдущий месяц" class="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-200 hover:bg-warmgray dark:hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none transition cursor-pointer">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m15 18-6-6 6-6"/></svg>
          </button>
          <span class="px-2 text-xs font-extrabold text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">${escapeHtml(recap.monthTitle)}</span>
          <button type="button" onclick="shiftMonthlyRecapMonth(1)" ${canNext ? '' : 'disabled'} aria-label="Следующий месяц" class="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-200 hover:bg-warmgray dark:hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none transition cursor-pointer">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m9 18 6-6-6-6"/></svg>
          </button>
        </div>
      </div>

      <div class="rounded-2xl bg-white/95 dark:bg-slate-950/60 border border-stone-200/80 dark:border-slate-800 p-4 space-y-3">
        <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-100 dark:border-slate-800 pb-2.5">
          <div class="font-display font-extrabold text-lg text-slate-900 dark:text-slate-100">${escapeHtml(recap.babyName)} • ${escapeHtml(recap.monthTitle)}</div>
          <span class="text-xs font-bold text-rose-500">${escapeHtml(recap.ageLabel)}</span>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div class="p-2.5 rounded-xl bg-indigo-50/75 dark:bg-indigo-950/35 border border-indigo-100/80 dark:border-indigo-900/40">
            <div class="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">Сон</div>
            <div class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${recap.sleepTotalMin > 0 ? `${recap.sleepTotalHoursStr} ч` : '—'}</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">${recap.avgSleepPerActiveDayMin > 0 ? `~${formatMinutesHuman(recap.avgSleepPerActiveDayMin)}/сут` : 'нет записей'}</div>
          </div>

          <div class="p-2.5 rounded-xl bg-rose-50/75 dark:bg-rose-950/35 border border-rose-100/80 dark:border-rose-900/40">
            <div class="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-300">Кормления</div>
            <div class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${recap.feedCount > 0 ? recap.feedCount : '—'}</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">${recap.bottleMlTotal > 0 ? `${recap.bottleMlTotal} мл из бутыл.` : (recap.activeDays > 0 ? `активных дн.: ${recap.activeDays}` : 'нет записей')}</div>
          </div>

          <div class="p-2.5 rounded-xl bg-emerald-50/75 dark:bg-emerald-950/35 border border-emerald-100/80 dark:border-emerald-900/40">
            <div class="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Замеры</div>
            <div class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${weightValStr}</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums truncate">${escapeHtml(growthSubParts.join(' · ') || 'добавьте в Замерах')}</div>
          </div>

          <div class="p-2.5 rounded-xl bg-sky-50/75 dark:bg-sky-950/35 border border-sky-100/80 dark:border-sky-900/40">
            <div class="text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">Ритм и уход</div>
            <div class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">${recap.diaperCount > 0 ? `${recap.diaperCount} см.` : `${recap.walksCount} прог.`}</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">прог.: ${recap.walksCount} · куп.: ${recap.bathsCount}</div>
          </div>
        </div>

        ${(recap.teethInMonth.length > 0 || recap.highlights.length > 0) ? `
          <div class="p-2.5 rounded-xl bg-warmgray/70 dark:bg-slate-800/70 text-xs text-slate-700 dark:text-slate-200 space-y-1">
            ${recap.teethInMonth.length > 0 ? `<div class="font-semibold text-amber-700 dark:text-amber-300">Новые зубки в этом месяце: ${recap.teethInMonth.length} (всего ${recap.totalEruptedTeeth} из 20)</div>` : ''}
            ${recap.highlights.map(h => `<div class="truncate">• ${escapeHtml(h)}</div>`).join('')}
          </div>
        ` : ''}
      </div>

      <div class="flex flex-wrap gap-2">
        <button type="button" onclick="downloadMonthlyRecapPng(false)" class="flex-1 min-w-[180px] min-h-[42px] px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer">
          <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
          <span>Скачать открытку (PNG)</span>
        </button>
        ${canNativeShare ? `
          <button type="button" onclick="downloadMonthlyRecapPng(true)" class="min-h-[42px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 border border-stone-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer">
            Поделиться
          </button>
        ` : ''}
      </div>
    </div>
  `;
}
