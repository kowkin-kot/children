// Вкладка 5: Советы по воспитанию, развитию, здоровью (0–5 лет) и чек-лист упражнений на каждый день

import { SYMPTOMS_DATA } from '../data.js';
import {
  DAILY_EXERCISE_STAGES,
  DAILY_EXERCISE_CATEGORIES,
  getDailyExerciseStageByMonths
} from '../data/daily-exercises.js';
import { store, calculateBabyAge } from '../state.js';
import { saveAppState } from '../firebase.js';
import { escapeHtml, getTodayIso, formatDateRu, showToast, replayAnimationClass, triggerHaptic } from '../utils.js';
import {
  renderHomeSafetyAudit,
  renderSleepInsights,
  renderWardrobeHelper,
  renderPackingLists
} from './advice-tools.js';
import { renderQuietNapCalculator } from './quiet-nap.js';
import { renderBabyVisionHelper } from './vision.js';

const VALID_ADVICE_SUBTABS = ['guides', 'exercises', 'vision', 'safety', 'sleep_insights', 'quiet_nap', 'wardrobe', 'packing'];

let activeAdviceSubtab = 'guides';
let activeAdviceCategory = 'all';
let activeAdviceAge = 'all';
let selectedExerciseStageId = null;
let activeExerciseCategory = 'all';
let justCheckedExerciseKey = '';

const ADVICE_AGE_RANGES = {
  all: null,
  '0-3m': [0, 3],
  '3-12m': [3, 12],
  '1-3y': [12, 36],
  '3-5y': [36, 60]
};

export function setAdviceSubtab(subtab) {
  const nextSubtab = VALID_ADVICE_SUBTABS.includes(subtab) ? subtab : 'guides';
  const changed = activeAdviceSubtab !== nextSubtab;
  activeAdviceSubtab = nextSubtab;
  renderSymptoms();
  if (changed) {
    const panel = document.getElementById(`advice-subtab-${nextSubtab}`);
    replayAnimationClass(panel, 'tab-enter-anim');
  }
}

export function setAdviceCategory(category) {
  activeAdviceCategory = category || 'all';
  renderSymptoms();
}

export function setAdviceAgeFilter(ageGroup) {
  activeAdviceAge = Object.prototype.hasOwnProperty.call(ADVICE_AGE_RANGES, ageGroup) ? ageGroup : 'all';
  renderSymptoms();
}

export function setDailyExerciseStage(stageId) {
  const exists = DAILY_EXERCISE_STAGES.some(s => s.id === stageId);
  selectedExerciseStageId = exists ? stageId : null;
  activeExerciseCategory = 'all';
  renderDailyExercises();
}

export function resetDailyExerciseStageToBabyAge() {
  selectedExerciseStageId = null;
  activeExerciseCategory = 'all';
  renderDailyExercises();
}

export function setDailyExerciseCategory(category) {
  activeExerciseCategory = DAILY_EXERCISE_CATEGORIES.some(c => c.key === category) ? category : 'all';
  renderDailyExercises();
}

export function toggleDailyExercise(exerciseId) {
  if (!exerciseId) return;
  const appState = store.appState;
  if (!appState.dailyExercises || typeof appState.dailyExercises !== 'object') {
    appState.dailyExercises = {};
  }
  if (!appState.dailyExercisesUpdatedAt || typeof appState.dailyExercisesUpdatedAt !== 'object') {
    appState.dailyExercisesUpdatedAt = {};
  }

  const todayIso = getTodayIso();
  const key = `${todayIso}__${exerciseId}`;
  const nextVal = !appState.dailyExercises[key];
  if (nextVal) {
    appState.dailyExercises[key] = true;
  } else {
    delete appState.dailyExercises[key];
  }
  const prevTs = Number(appState.dailyExercisesUpdatedAt[key]) || 0;
  appState.dailyExercisesUpdatedAt[key] = Math.max(Date.now(), prevTs + 1);
  justCheckedExerciseKey = nextVal ? key : '';
  saveAppState();
  renderDailyExercises();

  if (nextVal) {
    const stage = DAILY_EXERCISE_STAGES.find(s => s.items.some(it => it.id === exerciseId));
    if (stage) {
      const doneInStage = stage.items.filter(it => appState.dailyExercises[`${todayIso}__${it.id}`]).length;
      if (doneInStage === stage.items.length) {
        triggerHaptic('success');
        showToast('Все упражнения на сегодня выполнены!');
        return;
      }
    }
    triggerHaptic('soft');
  } else {
    triggerHaptic('soft');
  }
}

export function resetTodayDailyExercises() {
  const appState = store.appState;
  if (!appState.dailyExercises || typeof appState.dailyExercises !== 'object') return;
  if (!appState.dailyExercisesUpdatedAt || typeof appState.dailyExercisesUpdatedAt !== 'object') {
    appState.dailyExercisesUpdatedAt = {};
  }

  const babyStageId = getDailyExerciseStageByMonths(calculateBabyAge(appState.babyDob).monthsFloat);
  const currentStageId = selectedExerciseStageId || babyStageId;
  const stage = DAILY_EXERCISE_STAGES.find(s => s.id === currentStageId) || DAILY_EXERCISE_STAGES[0];
  const todayIso = getTodayIso();
  const nowTs = Date.now();

  let changed = false;
  for (const item of stage.items) {
    const key = `${todayIso}__${item.id}`;
    if (appState.dailyExercises[key]) {
      delete appState.dailyExercises[key];
      appState.dailyExercisesUpdatedAt[key] = nowTs;
      changed = true;
    }
  }

  if (changed) {
    saveAppState();
    renderDailyExercises();
    showToast('Отметки за сегодня сброшены');
  }
}

function getDailyExerciseStreak(appState, todayIso) {
  const map = appState?.dailyExercises;
  if (!map || typeof map !== 'object') return 0;

  const activeDays = new Set();
  for (const [k, val] of Object.entries(map)) {
    if (!val) continue;
    const datePart = k.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
      activeDays.add(datePart);
    }
  }

  let streak = 0;
  const cursor = new Date(`${todayIso}T12:00:00`);
  for (let i = 0; i < 90; i++) {
    const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    if (activeDays.has(iso)) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else if (i === 0) {
      // Если сегодня ещё не начали, проверяем вчера, чтобы не обнулять вчерашнюю серию до конца дня
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function renderDailyExercises() {
  const container = document.getElementById('daily-exercises-container');
  if (!container) return;

  const appState = store.appState;
  const age = calculateBabyAge(appState.babyDob);
  const babyStageId = getDailyExerciseStageByMonths(age.monthsFloat);
  const currentStageId = selectedExerciseStageId || babyStageId;
  const stage = DAILY_EXERCISE_STAGES.find(s => s.id === currentStageId) || DAILY_EXERCISE_STAGES[0];
  const isBabyCurrentStage = stage.id === babyStageId;

  const todayIso = getTodayIso();
  const dailyMap = appState.dailyExercises || {};
  const totalCount = stage.items.length;
  const doneCount = stage.items.reduce((acc, item) => acc + (dailyMap[`${todayIso}__${item.id}`] ? 1 : 0), 0);
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const streak = getDailyExerciseStreak(appState, todayIso);

  const stageCategories = DAILY_EXERCISE_CATEGORIES.filter(
    cat => cat.key === 'all' || stage.items.some(item => item.category === cat.key)
  );
  if (!stageCategories.some(c => c.key === activeExerciseCategory)) {
    activeExerciseCategory = 'all';
  }

  const visibleItems = activeExerciseCategory === 'all'
    ? stage.items
    : stage.items.filter(item => item.category === activeExerciseCategory);

  const stageButtonsHtml = DAILY_EXERCISE_STAGES.map(st => {
    const isSel = st.id === stage.id;
    const isBaby = st.id === babyStageId;
    return `
      <button type="button" onclick="setDailyExerciseStage('${st.id}')" class="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer flex items-center gap-1.5 ${
        isSel
          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-2xs'
          : isBaby
            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-950/80'
            : 'bg-warmgray/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
      }">
        <span>${escapeHtml(st.label)}</span>
        ${isBaby && !isSel ? '<span class="text-[10px] font-semibold opacity-80">сейчас</span>' : ''}
      </button>
    `;
  }).join('');

  const categoryButtonsHtml = stageCategories.map(cat => {
    const isSel = cat.key === activeExerciseCategory;
    return `
      <button type="button" onclick="setDailyExerciseCategory('${cat.key}')" class="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
        isSel
          ? 'bg-rose-500 text-white shadow-2xs'
          : 'bg-warmgray dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/50'
      }">
        ${escapeHtml(cat.label)}
      </button>
    `;
  }).join('');

  const renderExerciseCard = (item) => {
    const key = `${todayIso}__${item.id}`;
    const checked = Boolean(dailyMap[key]);
    const popCls = checked && justCheckedExerciseKey === key ? ' check-pop-anim' : '';
    return `
      <div class="rounded-2xl border transition ${
        checked
          ? 'bg-emerald-50/45 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60'
          : 'bg-white dark:bg-slate-900 border-stone-200/70 dark:border-slate-800'
      }">
        <button type="button" role="checkbox" aria-checked="${checked ? 'true' : 'false'}" onclick="toggleDailyExercise('${escapeHtml(item.id)}')" class="w-full text-left p-4 flex items-start gap-3.5 cursor-pointer select-none min-h-[56px]${popCls}">
          <span aria-hidden="true" class="mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
            checked
              ? 'bg-emerald-500 border-emerald-500 text-white'
              : 'bg-white dark:bg-slate-950 border-stone-300 dark:border-slate-600'
          }">
            ${checked ? '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : ''}
          </span>
          <span class="min-w-0 flex-1 block space-y-1.5">
            <span class="block">
              <span class="block font-display font-bold text-sm sm:text-[15px] leading-snug ${checked ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'}">${escapeHtml(item.title)}</span>
              <span class="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                <span>${escapeHtml(item.categoryLabel)}</span>
                <span aria-hidden="true">·</span>
                <span>${escapeHtml(item.duration)}</span>
              </span>
            </span>
            <span class="block text-xs leading-relaxed ${checked ? 'text-slate-400 dark:text-slate-500' : 'text-slate-600 dark:text-slate-300'}">${escapeHtml(item.howTo)}</span>
            ${item.benefit ? `<span class="block text-[11px] leading-relaxed ${checked ? 'text-slate-400 dark:text-slate-500' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(item.benefit)}</span>` : ''}
          </span>
        </button>
      </div>
    `;
  };

  let checklistBodyHtml = '';
  if (activeExerciseCategory === 'all') {
    const grouped = [];
    for (const cat of DAILY_EXERCISE_CATEGORIES) {
      if (cat.key === 'all') continue;
      const itemsInGroup = visibleItems.filter(it => it.category === cat.key);
      if (itemsInGroup.length > 0) {
        grouped.push({ label: cat.label, items: itemsInGroup });
      }
    }
    checklistBodyHtml = grouped.map(group => {
      const groupDone = group.items.filter(it => dailyMap[`${todayIso}__${it.id}`]).length;
      return `
        <div class="space-y-2.5">
          <div class="flex items-baseline justify-between gap-2 px-1">
            <h3 class="font-display font-extrabold text-sm text-slate-800 dark:text-slate-200">${escapeHtml(group.label)}</h3>
            <span class="text-xs font-semibold text-slate-400 tabular-nums">${groupDone} из ${group.items.length}</span>
          </div>
          <div class="space-y-2.5">
            ${group.items.map(renderExerciseCard).join('')}
          </div>
        </div>
      `;
    }).join('');
  } else {
    checklistBodyHtml = `
      <div class="space-y-2.5">
        ${visibleItems.map(renderExerciseCard).join('')}
      </div>
    `;
  }

  container.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-2xs">
      <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div class="space-y-1 min-w-0">
          <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 leading-snug">
            ${escapeHtml(stage.title)}
          </h2>
          <p class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">${escapeHtml(stage.subtitle)}</p>
        </div>
        ${!isBabyCurrentStage ? `
          <button type="button" onclick="resetDailyExerciseStageToBabyAge()" class="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-300 text-xs font-bold transition shrink-0 self-start cursor-pointer">
            По возрасту малыша
          </button>
        ` : ''}
      </div>

      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-600 dark:text-slate-300 tabular-nums">
            <span class="font-bold text-slate-900 dark:text-slate-100">Сегодня, ${escapeHtml(formatDateRu(todayIso))}</span>
            <span aria-hidden="true">·</span>
            <span>Выполнено ${doneCount} из ${totalCount}</span>
            ${streak >= 2 ? `<span aria-hidden="true">·</span><span class="text-emerald-600 dark:text-emerald-400 font-semibold">Серия: ${streak} дн.</span>` : ''}
          </div>
          ${doneCount > 0 ? `
            <button type="button" onclick="resetTodayDailyExercises()" class="text-xs font-semibold text-slate-400 hover:text-rose-500 transition cursor-pointer">
              Сбросить за сегодня
            </button>
          ` : ''}
        </div>
        <div class="w-full h-2 rounded-full bg-warmgray dark:bg-slate-800 overflow-hidden">
          <div class="h-full rounded-full transition-all duration-300 ${pct === 100 ? 'bg-emerald-500' : 'bg-gradient-to-r from-rose-500 to-amber-400'}" style="width:${pct}%"></div>
        </div>
      </div>

      <div class="space-y-2 pt-0.5">
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span class="text-[11px] font-semibold text-slate-400 shrink-0 pr-0.5">Возраст:</span>
          ${stageButtonsHtml}
        </div>
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          ${categoryButtonsHtml}
        </div>
      </div>
    </div>

    <div class="space-y-5">
      ${checklistBodyHtml}
    </div>

    <div class="rounded-2xl border border-stone-200/70 dark:border-slate-800 bg-white/70 dark:bg-slate-900/70 p-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
      <strong class="text-slate-800 dark:text-slate-100">Как заниматься безопасно:</strong>
      проводите гимнастику и массаж на ровной твёрдой поверхности, когда малыш выспался и в хорошем настроении (не сразу после еды и без слёз). Новый день автоматически обнулит отметки. При выраженном гипертонусе, кривошее или сомнениях согласуйте комплекс с вашим педиатром.
    </div>
  `;
  justCheckedExerciseKey = '';
}

export function renderSymptoms() {
  document.querySelectorAll('.advice-subtab-btn').forEach(btn => {
    const isSel = btn.getAttribute('data-advice-subtab') === activeAdviceSubtab;
    btn.className = isSel
      ? 'advice-subtab-btn min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold bg-rose-500 text-white shadow-2xs transition shrink-0 whitespace-nowrap cursor-pointer'
      : 'advice-subtab-btn min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-warmgray dark:hover:bg-slate-800 transition shrink-0 whitespace-nowrap cursor-pointer';
  });

  for (const key of VALID_ADVICE_SUBTABS) {
    const panel = document.getElementById(`advice-subtab-${key}`);
    if (panel) panel.classList.toggle('hidden', activeAdviceSubtab !== key);
  }

  if (activeAdviceSubtab === 'exercises') {
    renderDailyExercises();
    return;
  }
  if (activeAdviceSubtab === 'vision') {
    renderBabyVisionHelper();
    return;
  }
  if (activeAdviceSubtab === 'safety') {
    renderHomeSafetyAudit();
    return;
  }
  if (activeAdviceSubtab === 'sleep_insights') {
    renderSleepInsights();
    return;
  }
  if (activeAdviceSubtab === 'quiet_nap') {
    renderQuietNapCalculator();
    return;
  }
  if (activeAdviceSubtab === 'wardrobe') {
    renderWardrobeHelper();
    return;
  }
  if (activeAdviceSubtab === 'packing') {
    renderPackingLists();
    return;
  }

  const grid = document.getElementById('symptoms-grid');
  if (!grid) return;

  const query = (document.getElementById('sos-search-input')?.value || '').trim().toLowerCase();

  document.querySelectorAll('.advice-cat-btn').forEach(btn => {
    const isSel = btn.getAttribute('data-advice-cat') === activeAdviceCategory;
    btn.className = isSel
      ? 'advice-cat-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-500 text-white shadow-2xs transition shrink-0'
      : 'advice-cat-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-warmgray dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition shrink-0';
  });

  document.querySelectorAll('.advice-age-btn').forEach(btn => {
    const isSel = btn.getAttribute('data-advice-age') === activeAdviceAge;
    btn.className = isSel
      ? 'advice-age-btn px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 shadow-2xs transition shrink-0'
      : 'advice-age-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-warmgray/80 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition shrink-0';
  });

  const ageBounds = ADVICE_AGE_RANGES[activeAdviceAge];

  const filtered = SYMPTOMS_DATA.filter(item => {
    if (activeAdviceCategory !== 'all' && item.category !== activeAdviceCategory) {
      return false;
    }
    if (ageBounds) {
      const minM = Number.isFinite(item.ageMinMonths) ? item.ageMinMonths : 0;
      const maxM = Number.isFinite(item.ageMaxMonths) ? item.ageMaxMonths : 60;
      if (maxM < ageBounds[0] || minM > ageBounds[1]) {
        return false;
      }
    }
    if (!query) return true;
    return (
      item.title.toLowerCase().includes(query) ||
      item.summary.toLowerCase().includes(query) ||
      (item.age || '').toLowerCase().includes(query) ||
      (item.tags || '').toLowerCase().includes(query) ||
      (item.categoryLabel || '').toLowerCase().includes(query) ||
      (item.importantNote || '').toLowerCase().includes(query) ||
      (item.specialistNote || '').toLowerCase().includes(query) ||
      (item.redFlags || '').toLowerCase().includes(query) ||
      item.steps.some(s => s.toLowerCase().includes(query))
    );
  });

  if (ageBounds) {
    filtered.sort((a, b) => {
      const spanA = (Number.isFinite(a.ageMaxMonths) ? a.ageMaxMonths : 60) - (Number.isFinite(a.ageMinMonths) ? a.ageMinMonths : 0);
      const spanB = (Number.isFinite(b.ageMaxMonths) ? b.ageMaxMonths : 60) - (Number.isFinite(b.ageMinMonths) ? b.ageMinMonths : 0);
      return spanA - spanB;
    });
  }

  const countBadge = document.getElementById('advice-count-badge');
  if (countBadge) {
    countBadge.textContent = `${filtered.length} из ${SYMPTOMS_DATA.length}`;
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-8 text-center text-xs text-slate-400">
        По вашему запросу советов не найдено. Попробуйте изменить запрос или сбросить фильтры категории и возраста.
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(item => {
    const catBadgeClass = item.category === 'parenting'
      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
      : item.category === 'habits'
        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
        : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300';

    let calloutHtml = '';
    if (item.redFlags) {
      calloutHtml = `
        <div class="p-2.5 rounded-2xl bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200/60 dark:border-rose-900/50 text-[11px] text-rose-800 dark:text-rose-200 leading-relaxed">
          <strong>Когда срочно к врачу:</strong> ${item.redFlags}
        </div>
      `;
    } else if (item.specialistNote) {
      calloutHtml = `
        <div class="p-2.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-900/50 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
          <strong>Когда обратиться к специалисту:</strong> ${item.specialistNote}
        </div>
      `;
    } else if (item.importantNote) {
      calloutHtml = `
        <div class="p-2.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-900/50 text-[11px] text-emerald-900 dark:text-emerald-200 leading-relaxed">
          <strong>Важно помнить:</strong> ${item.importantNote}
        </div>
      `;
    }

    return `
      <article class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-2xs flex flex-col justify-between">
        <div class="space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div class="space-y-1 min-w-0">
              <span class="inline-block px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase tracking-wider ${catBadgeClass}">${item.categoryLabel || 'Совет'}</span>
              <h3 class="font-display font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100 leading-snug">${item.title}</h3>
            </div>
            <span class="px-2.5 py-0.5 rounded-full bg-warmgray dark:bg-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">${item.age}</span>
          </div>
          <p class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">${item.summary}</p>
          <ul class="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            ${item.steps.map(st => `<li class="flex items-start gap-2"><span class="text-emerald-500 font-bold">•</span><span>${st}</span></li>`).join('')}
          </ul>
        </div>
        ${calloutHtml}
      </article>
    `;
  }).join('');
}
