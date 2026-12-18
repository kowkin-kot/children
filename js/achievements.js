// Система ачивок и достижений «Малыш+» (27 основных многоуровневых значков + 9 секретных и семейных, 36 уникальных иконок)

import { store, calculateBabyAge, resolveSleepLogKind } from './state.js';
import {
  escapeHtml,
  openModal,
  closeModal,
  triggerHaptic
} from './utils.js';
import { FIRST_100_FOODS, MAJOR_ALLERGENS } from './tabs/solids-matrix.js';

export const TIER_META = [
  {
    level: 0,
    key: 'locked',
    name: 'Не открыто',
    short: 'Закрыто',
    ringClass: 'ring-2 ring-stone-200 dark:ring-slate-700 bg-warmgray/60 dark:bg-slate-800/70',
    textClass: 'text-slate-400 dark:text-slate-500',
    barClass: 'bg-stone-300 dark:bg-slate-700'
  },
  {
    level: 1,
    key: 'bronze',
    name: 'Бронза',
    short: 'I · Бронза',
    ringClass: 'ring-[3px] ring-amber-700/65 dark:ring-amber-600/75 bg-amber-50/70 dark:bg-amber-950/30',
    textClass: 'text-amber-800 dark:text-amber-400',
    barClass: 'bg-amber-600 dark:bg-amber-500'
  },
  {
    level: 2,
    key: 'silver',
    name: 'Серебро',
    short: 'II · Серебро',
    ringClass: 'ring-[3px] ring-slate-400 dark:ring-slate-300 bg-slate-100/80 dark:bg-slate-800/90',
    textClass: 'text-slate-600 dark:text-slate-300',
    barClass: 'bg-slate-400 dark:bg-slate-300'
  },
  {
    level: 3,
    key: 'gold',
    name: 'Золото',
    short: 'III · Золото',
    ringClass: 'ring-[3px] ring-amber-400 dark:ring-amber-300 bg-amber-50 dark:bg-amber-950/40 shadow-sm shadow-amber-400/20',
    textClass: 'text-amber-600 dark:text-amber-300',
    barClass: 'bg-amber-400 dark:bg-amber-300'
  },
  {
    level: 4,
    key: 'platinum',
    name: 'Платина',
    short: 'IV · Платина',
    ringClass: 'ring-[3px] ring-rose-400 dark:ring-rose-400 bg-gradient-to-br from-rose-50 via-white to-indigo-50 dark:from-rose-950/50 dark:via-slate-900 dark:to-indigo-950/50 shadow-md shadow-rose-400/25',
    textClass: 'text-rose-600 dark:text-rose-300',
    barClass: 'bg-gradient-to-r from-rose-500 to-indigo-500'
  }
];

export const ACHIEVEMENT_FILTERS = [
  { id: 'all', label: 'Все' },
  { id: 'unlocked', label: 'Открытые' },
  { id: 'in_progress', label: 'В процессе' },
  { id: 'secret', label: 'Секретные' }
];

const CATEGORY_LABELS = {
  growth: 'Рост и возраст',
  routine: 'Режим и прогулки',
  feeding: 'Питание',
  health: 'Здоровье и уход',
  secret: 'Секретное'
};

let currentAchievementsFilter = 'all';
let unlockToastQueue = [];
let activeUnlockToastTimer = null;
let activeToastAchievementId = null;

function toLocalDayKey(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatNumberRu(num) {
  const n = Math.round(Number(num) || 0);
  return n.toLocaleString('ru-RU');
}

function pluralRu(n, one, few, many) {
  const abs = Math.abs(Math.round(n)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

function formatShortDateTs(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function getBadgeImagePath(iconSlug) {
  return `./assets/badges/${iconSlug}.png?v=3`;
}

// Предварительный расчёт метрик за один проход по appState (быстро и без дублирования)
function buildMetricsContext(appState) {
  const logs = Array.isArray(appState?.journalLogs) ? appState.journalLogs : [];
  const milkBank = Array.isArray(appState?.milkBank) ? appState.milkBank : [];
  const growthRecords = Array.isArray(appState?.growthRecords) ? appState.growthRecords : [];
  const diaryEntries = Array.isArray(appState?.diaryEntries) ? appState.diaryEntries : [];
  const teethMap = appState?.teethMap && typeof appState.teethMap === 'object' ? appState.teethMap : {};
  const vaccinesMap = appState?.vaccinesMap && typeof appState.vaccinesMap === 'object' ? appState.vaccinesMap : {};
  const checkupsMap = appState?.checkupsMap && typeof appState.checkupsMap === 'object' ? appState.checkupsMap : {};
  const customVisits = Array.isArray(appState?.customVisits) ? appState.customVisits : [];
  const solidsMatrix = appState?.solidsMatrix && typeof appState.solidsMatrix === 'object' ? appState.solidsMatrix : {};
  const customSolidsFoods = Array.isArray(appState?.customSolidsFoods) ? appState.customSolidsFoods : [];
  const completedMilestones = appState?.completedMilestones && typeof appState.completedMilestones === 'object' ? appState.completedMilestones : {};
  const dailyExercises = appState?.dailyExercises && typeof appState.dailyExercises === 'object' ? appState.dailyExercises : {};
  const homeSafetyChecked = appState?.homeSafetyChecked && typeof appState.homeSafetyChecked === 'object' ? appState.homeSafetyChecked : {};
  const packingChecked = appState?.packingChecked && typeof appState.packingChecked === 'object' ? appState.packingChecked : {};
  const packingCustomItems = Array.isArray(appState?.packingCustomItems) ? appState.packingCustomItems : [];
  const familyMembers = Array.isArray(appState?.familyMembers) ? appState.familyMembers : [];

  const age = calculateBabyAge(appState?.babyDob);

  let sleepCount = 0;
  let sleepTotalMin = 0;
  let longestSleepMin = 0;
  let awakeCount = 0;
  let bfCount = 0;
  let bottleCount = 0;
  let solidsCount = 0;
  let diaperWetCount = 0;
  let diaperDirtyCount = 0;
  let walkCount = 0;
  let walkTotalMin = 0;
  let bathCount = 0;
  let vitaminCount = 0;
  let nightWatchCount = 0;
  let earlyBirdCount = 0;
  let tempLogMatches = 0;

  const pumpingLogIds = new Set();
  const dayFlags = new Map(); // dayKey -> { sleep, walk, bath, eveningSleep, eveningBath }
  const authorCounts = new Map();

  for (const log of logs) {
    if (!log || typeof log !== 'object') continue;
    const type = log.type;
    const dur = Math.max(0, Number(log.durationMin) || (log.endTime && log.startTime ? Math.round((log.endTime - log.startTime) / 60000) : 0));
    const startTs = Number(log.startTime) || 0;
    const dayKey = startTs ? toLocalDayKey(startTs) : '';

    if (dayKey) {
      if (!dayFlags.has(dayKey)) {
        dayFlags.set(dayKey, { sleep: false, walk: false, bath: false, eveningSleep: false, eveningBath: false });
      }
      const flags = dayFlags.get(dayKey);
      if (type === 'sleep') flags.sleep = true;
      if (type === 'walk') flags.walk = true;
      if (type === 'bath') flags.bath = true;
    }

    if (startTs) {
      const startDate = new Date(startTs);
      const hour = startDate.getHours();
      const minutes = startDate.getMinutes();
      if (hour >= 1 && hour < 5 && !log.autoGenerated) {
        nightWatchCount += 1;
      }
      if ((hour === 5 || hour === 6 || (hour === 7 && minutes <= 30)) && !log.autoGenerated) {
        earlyBirdCount += 1;
      }
      if (dayKey && dayFlags.has(dayKey)) {
        const flags = dayFlags.get(dayKey);
        if (type === 'sleep' && ((hour >= 18 && hour <= 23) || resolveSleepLogKind(log, startTs, log.endTime, appState) === 'night')) {
          flags.eveningSleep = true;
        }
        if (type === 'bath' && hour >= 17 && hour <= 23) {
          flags.eveningBath = true;
        }
      }
    }

    if (typeof log.author === 'string' && log.author.trim()) {
      const a = log.author.trim();
      authorCounts.set(a, (authorCounts.get(a) || 0) + 1);
    }

    const noteText = `${log.title || ''} ${log.note || ''}`.toLowerCase();
    if (/температ|жар|градус|37[.,]\d|38[.,]\d|39[.,]\d|40[.,]\d|нурофен|парацетамол|ибупрофен/.test(noteText)) {
      tempLogMatches += 1;
    }

    if (type === 'sleep') {
      sleepCount += 1;
      sleepTotalMin += dur;
      if (dur > longestSleepMin && dur <= 960) longestSleepMin = dur;
    } else if (type === 'awake') {
      awakeCount += 1;
    } else if (type === 'feeding') {
      if (log.subtype === 'bottle') {
        bottleCount += 1;
      } else {
        bfCount += 1;
      }
    } else if (type === 'feeding_solids') {
      solidsCount += 1;
    } else if (type === 'pumping') {
      pumpingLogIds.add(log.id || `p_${startTs}`);
    } else if (type === 'diaper_wet') {
      diaperWetCount += 1;
    } else if (type === 'diaper_dirty') {
      diaperDirtyCount += 1;
    } else if (type === 'walk') {
      walkCount += 1;
      walkTotalMin += dur;
    } else if (type === 'bath') {
      bathCount += 1;
    } else if (type === 'vitamin') {
      vitaminCount += 1;
    }
  }

  let milkBankTotalMl = 0;
  let milkBankSessions = 0;
  for (const batch of milkBank) {
    if (!batch || typeof batch !== 'object') continue;
    const ml = Math.max(0, Number(batch.initialMl) || Number(batch.totalMl) || 0);
    milkBankTotalMl += ml;
    const linkedId = batch.journalLogId;
    if (!linkedId || !pumpingLogIds.has(linkedId)) {
      milkBankSessions += 1;
    }
  }
  const totalPumpingSessions = pumpingLogIds.size + milkBankSessions;

  const heightEntries = growthRecords.filter(r => Number(r?.height) > 0).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const weightEntries = growthRecords.filter(r => Number(r?.weight) > 0).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const heightGainCm = heightEntries.length >= 2
    ? Math.max(0, Number(heightEntries[heightEntries.length - 1].height) - Number(heightEntries[0].height))
    : 0;
  const weightGainKg = weightEntries.length >= 2
    ? Math.max(0, Number(weightEntries[weightEntries.length - 1].weight) - Number(weightEntries[0].weight))
    : 0;

  const milestonesCount = Object.values(completedMilestones).filter(Boolean).length;

  const teethValues = Object.values(teethMap).filter(t => t && typeof t === 'object');
  const eruptedTeethCount = teethValues.filter(t => t.erupted).length;
  const teethSymptomsCount = teethValues.filter(t => Array.isArray(t.symptoms) && t.symptoms.length > 0).length;

  const doneVaccinesCount = Object.values(vaccinesMap).filter(v => v && v.done).length;
  const doneCheckupsCount = Object.values(checkupsMap).filter(c => c && c.done).length;
  const doneCustomVisitsCount = customVisits.filter(v => v && v.status === 'done').length;
  const totalDoctorVisits = doneCheckupsCount + doneCustomVisitsCount;

  const doctorNotesCount =
    Object.values(checkupsMap).filter(c => c && ((c.notes && c.notes.trim()) || (c.questions && c.questions.trim()))).length +
    customVisits.filter(v => v && ((v.notes && v.notes.trim()) || (v.questions && v.questions.trim()))).length;

  const healthDiaryCount = diaryEntries.filter(e => {
    if (!e) return false;
    const txt = `${e.tag || ''} ${e.title || ''} ${e.text || ''}`.toLowerCase();
    return /здоров|температ|болезн|врач|симптом|насморк|кашл/.test(txt);
  }).length;

  const temperatureObsCount = tempLogMatches + teethSymptomsCount + healthDiaryCount + doctorNotesCount;

  // Матрица прикорма, любимые вкусы и аллергены
  const allFoods = [...FIRST_100_FOODS, ...customSolidsFoods];
  const foodById = new Map(allFoods.map(f => [f.id, f]));
  let solidsTriedCount = 0;
  let likedFoodsCount = 0;
  const testedAllergens = new Set();
  for (const [fid, rec] of Object.entries(solidsMatrix)) {
    if (!rec || !rec.tried) continue;
    solidsTriedCount += 1;
    if (rec.preference === 'like') {
      likedFoodsCount += 1;
    }
    const food = foodById.get(fid);
    if (food && food.allergen) {
      testedAllergens.add(food.allergen);
    }
  }

  // Ежедневные упражнения, безопасность дома и списки сборов
  let exercisesCount = 0;
  const exerciseDays = new Set();
  for (const [key, val] of Object.entries(dailyExercises)) {
    if (!val) continue;
    exercisesCount += 1;
    const dayPrefix = String(key).split('__')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(dayPrefix)) {
      exerciseDays.add(dayPrefix);
    }
  }

  const homeSafetyCount = Object.values(homeSafetyChecked).filter(Boolean).length;
  const packingCheckedCount = Object.values(packingChecked).filter(Boolean).length;
  const packingCustomCount = packingCustomItems.filter(it => it && typeof it.text === 'string' && it.text.trim()).length;
  const packingScore = packingCheckedCount + packingCustomCount;

  // Записи «Первое слово» в дневнике
  const firstWordsCount = diaryEntries.filter(e => {
    if (!e) return false;
    const tag = String(e.tag || '').trim().toLowerCase();
    return tag === 'первое слово' || tag.includes('первое слово');
  }).length;

  let perfectDaysCount = 0;
  let eveningSleepDays = 0;
  let eveningBathAndSleepDays = 0;
  for (const flags of dayFlags.values()) {
    if (flags.sleep && flags.walk && flags.bath) {
      perfectDaysCount += 1;
    }
    if (flags.eveningSleep) {
      eveningSleepDays += 1;
      if (flags.eveningBath) {
        eveningBathAndSleepDays += 1;
      }
    }
  }

  const activeJournalDays = dayFlags.size;

  // Семейная командная работа: число записей не от главного автора (или 1, если подключён второй участник семьи)
  const authorCountsSorted = Array.from(authorCounts.values()).sort((a, b) => b - a);
  const secondaryAuthorLogs = authorCountsSorted.length >= 2
    ? authorCountsSorted.slice(1).reduce((s, v) => s + v, 0)
    : 0;
  const uniqueFamilyCount = new Set([
    ...familyMembers.map(m => String(m || '').trim()).filter(Boolean),
    ...authorCounts.keys()
  ]).size;
  const familyTeamScore = secondaryAuthorLogs > 0
    ? secondaryAuthorLogs
    : (uniqueFamilyCount >= 2 ? 1 : 0);

  const heightGainCmRounded = Math.round(heightGainCm * 10) / 10;

  return {
    ageDays: Math.max(0, Number(age?.totalDays) || 0),
    ageLabel: age?.humanText || '',
    heightCount: heightEntries.length,
    latestHeight: heightEntries.length ? Number(heightEntries[heightEntries.length - 1].height) : 0,
    heightGainCm: heightGainCmRounded,
    weightCount: weightEntries.length,
    latestWeight: weightEntries.length ? Number(weightEntries[weightEntries.length - 1].weight) : 0,
    weightGainKg,
    sleepCount,
    sleepTotalHours: Math.round(sleepTotalMin / 60),
    longestSleepHours: Math.round((longestSleepMin / 60) * 10) / 10,
    awakeAndSkillsCount: awakeCount + milestonesCount,
    awakeCount,
    milestonesCount,
    bfCount,
    bottleCount,
    solidsCount,
    solidsTriedCount,
    likedFoodsCount,
    testedAllergensCount: testedAllergens.size,
    milkBankTotalMl,
    totalPumpingSessions,
    diaperWetCount,
    diaperDirtyCount,
    walkCount,
    walkTotalHours: Math.round(walkTotalMin / 60),
    bathCount,
    vitaminCount,
    eruptedTeethCount,
    doneVaccinesCount,
    totalDoctorVisits,
    temperatureObsCount,
    diaryCount: diaryEntries.length,
    firstWordsCount,
    exercisesCount,
    exercisesDaysCount: exerciseDays.size,
    homeSafetyCount,
    packingCheckedCount,
    packingCustomCount,
    packingScore,
    activeJournalDays,
    nightWatchCount,
    earlyBirdCount,
    eveningSleepDays,
    eveningBathAndSleepDays,
    perfectDaysCount,
    familyTeamScore,
    uniqueFamilyCount,
    milkFeedingEnded: Boolean(appState?.milkFeedingEnded),
    breastfeedingEnded: Boolean(appState?.breastfeedingEnded)
  };
}

// Каталог из 36 достижений: 27 основных + 9 секретных и семейных (у каждого уникальная иконка)
export const ACHIEVEMENTS_CATALOG = [
  {
    id: 'ach_age',
    title: 'Растём с каждым днём',
    shortLabel: 'Возраст',
    icon: 'age',
    category: 'growth',
    description: 'Отмечаем самые важные возрастные рубежи вашего малыша — от первого месяца до первого большого юбилея.',
    hint: 'Засчитывается автоматически по дате рождения малыша в профиле.',
    tiers: [
      { level: 1, target: 30, label: '1 месяц' },
      { level: 2, target: 90, label: '3 месяца' },
      { level: 3, target: 180, label: '6 месяцев' },
      { level: 4, target: 365, label: '1 год' }
    ],
    compute: (ctx) => ({
      value: ctx.ageDays,
      progressText: `${formatNumberRu(ctx.ageDays)} ${pluralRu(ctx.ageDays, 'день', 'дня', 'дней')}`,
      extraNote: ctx.ageLabel ? `Сейчас малышу: ${ctx.ageLabel}` : ''
    })
  },
  {
    id: 'ach_height',
    title: 'Тянемся к солнцу',
    shortLabel: 'Рост',
    icon: 'height',
    category: 'growth',
    description: 'Регулярные замеры роста помогают видеть, как быстро малыш вытягивается и догоняет новые нормы ВОЗ.',
    hint: 'Добавляйте измерения роста во вкладке «Рост и вес».',
    tiers: [
      { level: 1, target: 1, label: '1 замер' },
      { level: 2, target: 5, label: '5 замеров' },
      { level: 3, target: 12, label: '12 замеров' },
      { level: 4, target: 24, label: '24 замера' }
    ],
    compute: (ctx) => ({
      value: ctx.heightCount,
      progressText: `${ctx.heightCount} ${pluralRu(ctx.heightCount, 'замер', 'замера', 'замеров')}`,
      extraNote: ctx.latestHeight > 0
        ? `Последний рост: ${ctx.latestHeight} см${ctx.heightGainCm > 0 ? ` (+${ctx.heightGainCm.toFixed(1)} см)` : ''}`
        : ''
    })
  },
  {
    id: 'ach_weight',
    title: 'Богатырская прибавка',
    shortLabel: 'Вес',
    icon: 'weight',
    category: 'growth',
    description: 'Каждое взвешивание — ещё одна маленькая победа и спокойствие родителей за здоровое развитие.',
    hint: 'Записывайте вес малыша во вкладке «Рост и вес».',
    tiers: [
      { level: 1, target: 1, label: '1 взвешивание' },
      { level: 2, target: 5, label: '5 взвешиваний' },
      { level: 3, target: 12, label: '12 взвешиваний' },
      { level: 4, target: 24, label: '24 взвешивания' }
    ],
    compute: (ctx) => ({
      value: ctx.weightCount,
      progressText: `${ctx.weightCount} ${pluralRu(ctx.weightCount, 'замер', 'замера', 'замеров')}`,
      extraNote: ctx.latestWeight > 0
        ? `Последний вес: ${ctx.latestWeight} кг${ctx.weightGainKg > 0 ? ` (+${ctx.weightGainKg.toFixed(2)} кг)` : ''}`
        : ''
    })
  },
  {
    id: 'ach_sleep',
    title: 'Хранитель сладких снов',
    shortLabel: 'Сон',
    icon: 'sleep',
    category: 'routine',
    description: 'За бережный учёт дневных и ночных снов, который помогает ловить идеальные окна бодрствования.',
    hint: 'Запускайте таймер сна или добавляйте сны в «Журнале».',
    tiers: [
      { level: 1, target: 10, label: '10 снов' },
      { level: 2, target: 50, label: '50 снов' },
      { level: 3, target: 150, label: '150 снов' },
      { level: 4, target: 500, label: '500 снов' }
    ],
    compute: (ctx) => ({
      value: ctx.sleepCount,
      progressText: `${formatNumberRu(ctx.sleepCount)} ${pluralRu(ctx.sleepCount, 'сон', 'сна', 'снов')}`,
      extraNote: ctx.sleepTotalHours > 0 ? `Всего записано: ${formatNumberRu(ctx.sleepTotalHours)} ч сна` : ''
    })
  },
  {
    id: 'ach_awake',
    title: 'Время открытий',
    shortLabel: 'Бодрствование',
    icon: 'awake',
    category: 'routine',
    description: 'За активное бодрствование и отмеченные навыки развития — каждая улыбка и поворот бесценны.',
    hint: 'Отмечайте периоды бодрствования в «Журнале» и навыки в «Календаре развития».',
    tiers: [
      { level: 1, target: 5, label: '5 отметок' },
      { level: 2, target: 20, label: '20 отметок' },
      { level: 3, target: 60, label: '60 отметок' },
      { level: 4, target: 150, label: '150 отметок' }
    ],
    compute: (ctx) => ({
      value: ctx.awakeAndSkillsCount,
      progressText: `${formatNumberRu(ctx.awakeAndSkillsCount)} ${pluralRu(ctx.awakeAndSkillsCount, 'отметка', 'отметки', 'отметок')}`,
      extraNote: ctx.milestonesCount > 0 || ctx.awakeCount > 0
        ? `Навыков развития: ${ctx.milestonesCount} · Бодрствований: ${ctx.awakeCount}`
        : ''
    })
  },
  {
    id: 'ach_breastfeeding',
    title: 'Тепло маминых рук',
    shortLabel: 'Грудное кормление',
    icon: 'breastfeeding',
    category: 'feeding',
    optionalIfNoBf: true,
    description: 'За сотни тёплых моментов грудного вскармливания и заботливый учёт каждой стороны.',
    hint: 'Отмечайте кормления грудью в «Журнале» или ночном режиме.',
    tiers: [
      { level: 1, target: 10, label: '10 кормлений' },
      { level: 2, target: 50, label: '50 кормлений' },
      { level: 3, target: 200, label: '200 кормлений' },
      { level: 4, target: 500, label: '500 кормлений' }
    ],
    compute: (ctx) => ({
      value: ctx.bfCount,
      progressText: `${formatNumberRu(ctx.bfCount)} ${pluralRu(ctx.bfCount, 'кормление', 'кормления', 'кормлений')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_bottle',
    title: 'До последней капли',
    shortLabel: 'Из бутылочки',
    icon: 'bottle',
    category: 'feeding',
    description: 'За точный учёт кормлений из бутылочки — будь то сцеженное молоко или смесь.',
    hint: 'Выберите «Бутылочка» при записи кормления в «Журнале».',
    tiers: [
      { level: 1, target: 5, label: '5 кормлений' },
      { level: 2, target: 30, label: '30 кормлений' },
      { level: 3, target: 100, label: '100 кормлений' },
      { level: 4, target: 300, label: '300 кормлений' }
    ],
    compute: (ctx) => ({
      value: ctx.bottleCount,
      progressText: `${formatNumberRu(ctx.bottleCount)} ${pluralRu(ctx.bottleCount, 'кормление', 'кормления', 'кормлений')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_solids',
    title: 'Юный гурман',
    shortLabel: 'Прикорм',
    icon: 'solids',
    category: 'feeding',
    description: 'От первой ложечки кабачка до полноценных семейных завтраков и обедов.',
    hint: 'Записывайте приёмы прикорма в «Журнале».',
    tiers: [
      { level: 1, target: 5, label: '5 приёмов' },
      { level: 2, target: 25, label: '25 приёмов' },
      { level: 3, target: 75, label: '75 приёмов' },
      { level: 4, target: 200, label: '200 приёмов' }
    ],
    compute: (ctx) => ({
      value: ctx.solidsCount,
      progressText: `${formatNumberRu(ctx.solidsCount)} ${pluralRu(ctx.solidsCount, 'приём', 'приёма', 'приёмов')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_solids_matrix',
    title: 'Первые 100 вкусов',
    shortLabel: 'Матрица прикорма',
    icon: 'solids_matrix',
    category: 'feeding',
    description: 'Разнообразный рацион в первый год формирует здоровые пищевые привычки на всю жизнь.',
    hint: 'Отмечайте попробованные продукты в «Матрице прикорма».',
    tiers: [
      { level: 1, target: 10, label: '10 продуктов' },
      { level: 2, target: 30, label: '30 продуктов' },
      { level: 3, target: 60, label: '60 продуктов' },
      { level: 4, target: 100, label: '100 продуктов' }
    ],
    compute: (ctx) => ({
      value: ctx.solidsTriedCount,
      progressText: `${ctx.solidsTriedCount} ${pluralRu(ctx.solidsTriedCount, 'продукт', 'продукта', 'продуктов')}`,
      extraNote: ctx.testedAllergensCount > 0 ? `Проверено аллергенов: ${ctx.testedAllergensCount} из ${MAJOR_ALLERGENS.length}` : ''
    })
  },
  {
    id: 'ach_milk_bank',
    title: 'Золотой запас',
    shortLabel: 'Банк молока',
    icon: 'milk_bank',
    category: 'feeding',
    optionalIfNoBf: true,
    description: 'За создание и учёт домашнего банка грудного молока со сроками хранения.',
    hint: 'Сохраняйте порции в разделе «Банк молока».',
    tiers: [
      { level: 1, target: 300, label: '300 мл' },
      { level: 2, target: 1000, label: '1 000 мл' },
      { level: 3, target: 3000, label: '3 000 мл' },
      { level: 4, target: 10000, label: '10 000 мл' }
    ],
    compute: (ctx) => ({
      value: ctx.milkBankTotalMl,
      progressText: `${formatNumberRu(ctx.milkBankTotalMl)} мл`,
      extraNote: ''
    })
  },
  {
    id: 'ach_pumping',
    title: 'Ритм заботы',
    shortLabel: 'Сцеживание',
    icon: 'pumping',
    category: 'feeding',
    optionalIfNoBf: true,
    description: 'За настойчивость и бережный учёт каждого сцеживания с балансом сторон.',
    hint: 'Записывайте сцеживания через таймер или в «Банке молока».',
    tiers: [
      { level: 1, target: 5, label: '5 сессий' },
      { level: 2, target: 20, label: '20 сессий' },
      { level: 3, target: 60, label: '60 сессий' },
      { level: 4, target: 150, label: '150 сессий' }
    ],
    compute: (ctx) => ({
      value: ctx.totalPumpingSessions,
      progressText: `${formatNumberRu(ctx.totalPumpingSessions)} ${pluralRu(ctx.totalPumpingSessions, 'сессия', 'сессии', 'сессий')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_diaper_wet',
    title: 'Сухо и спокойно',
    shortLabel: 'Мокрый подгузник',
    icon: 'diaper_wet',
    category: 'routine',
    description: 'Учёт мокрых подгузников — самый надёжный ориентир, что малышу хватает жидкости и питания.',
    hint: 'Нажимайте кнопку «Мокрый подгузник» в «Журнале».',
    tiers: [
      { level: 1, target: 10, label: '10 смен' },
      { level: 2, target: 50, label: '50 смен' },
      { level: 3, target: 200, label: '200 смен' },
      { level: 4, target: 500, label: '500 смен' }
    ],
    compute: (ctx) => ({
      value: ctx.diaperWetCount,
      progressText: `${formatNumberRu(ctx.diaperWetCount)} ${pluralRu(ctx.diaperWetCount, 'смена', 'смены', 'смен')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_diaper_dirty',
    title: 'Мастер чистоты',
    shortLabel: 'Грязный подгузник',
    icon: 'diaper_dirty',
    category: 'routine',
    description: 'За ловкость рук и внимательный контроль пищеварения на каждом этапе роста.',
    hint: 'Отмечайте «Грязный подгузник» в «Журнале».',
    tiers: [
      { level: 1, target: 5, label: '5 смен' },
      { level: 2, target: 30, label: '30 смен' },
      { level: 3, target: 100, label: '100 смен' },
      { level: 4, target: 300, label: '300 смен' }
    ],
    compute: (ctx) => ({
      value: ctx.diaperDirtyCount,
      progressText: `${formatNumberRu(ctx.diaperDirtyCount)} ${pluralRu(ctx.diaperDirtyCount, 'смена', 'смены', 'смен')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_walk',
    title: 'Покорители прогулок',
    shortLabel: 'Прогулка',
    icon: 'walk',
    category: 'routine',
    description: 'Свежий воздух, новые впечатления и крепкий сон после прогулки в любую погоду.',
    hint: 'Запускайте таймер прогулки или добавляйте её в «Журнал».',
    tiers: [
      { level: 1, target: 5, label: '5 прогулок' },
      { level: 2, target: 25, label: '25 прогулок' },
      { level: 3, target: 75, label: '75 прогулок' },
      { level: 4, target: 200, label: '200 прогулок' }
    ],
    compute: (ctx) => ({
      value: ctx.walkCount,
      progressText: `${formatNumberRu(ctx.walkCount)} ${pluralRu(ctx.walkCount, 'прогулка', 'прогулки', 'прогулок')}`,
      extraNote: ctx.walkTotalHours > 0 ? `На свежем воздухе: ${formatNumberRu(ctx.walkTotalHours)} ч` : ''
    })
  },
  {
    id: 'ach_doctor',
    title: 'Надёжная профилактика',
    shortLabel: 'Визит к врачу',
    icon: 'doctor',
    category: 'health',
    description: 'За своевременные плановые осмотры и внимательное ведение медицинской карты малыша.',
    hint: 'Отмечайте пройденные медосмотры и визиты во вкладке «Здоровье».',
    tiers: [
      { level: 1, target: 1, label: '1 визит' },
      { level: 2, target: 4, label: '4 визита' },
      { level: 3, target: 8, label: '8 визитов' },
      { level: 4, target: 15, label: '15 визитов' }
    ],
    compute: (ctx) => ({
      value: ctx.totalDoctorVisits,
      progressText: `${ctx.totalDoctorVisits} ${pluralRu(ctx.totalDoctorVisits, 'визит', 'визита', 'визитов')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_vaccine',
    title: 'Щит здоровья',
    shortLabel: 'Прививка',
    icon: 'vaccine',
    category: 'health',
    description: 'За спокойное следование календарю прививок и заботу о крепком иммунитете.',
    hint: 'Отмечайте сделанные прививки во вкладке «Здоровье».',
    tiers: [
      { level: 1, target: 1, label: '1 прививка' },
      { level: 2, target: 4, label: '4 прививки' },
      { level: 3, target: 8, label: '8 прививок' },
      { level: 4, target: 14, label: '14 прививок' }
    ],
    compute: (ctx) => ({
      value: ctx.doneVaccinesCount,
      progressText: `${ctx.doneVaccinesCount} ${pluralRu(ctx.doneVaccinesCount, 'прививка', 'прививки', 'прививок')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_teeth',
    title: 'Жемчужная улыбка',
    shortLabel: 'Карта зубов',
    icon: 'teeth',
    category: 'health',
    description: 'От первого долгожданного резца до полной коллекции всех 20 молочных зубиков.',
    hint: 'Отмечайте прорезавшиеся зубы на зубной карте во вкладке «Здоровье».',
    tiers: [
      { level: 1, target: 1, label: '1 зубик' },
      { level: 2, target: 4, label: '4 зуба' },
      { level: 3, target: 10, label: '10 зубов' },
      { level: 4, target: 20, label: 'Все 20 зубов' }
    ],
    compute: (ctx) => ({
      value: ctx.eruptedTeethCount,
      progressText: `${ctx.eruptedTeethCount} из 20`,
      extraNote: ''
    })
  },
  {
    id: 'ach_temperature',
    title: 'Чуткий контроль',
    shortLabel: 'Температура и симптомы',
    icon: 'temperature',
    category: 'health',
    description: 'За бережную фиксацию самочувствия, симптомов прорезывания, заметок о температуре и вопросов к врачу.',
    hint: 'Отмечайте симптомы у зубов, заметки о температуре в журнале/дневнике или итоги приёмов.',
    tiers: [
      { level: 1, target: 1, label: '1 запись' },
      { level: 2, target: 3, label: '3 записи' },
      { level: 3, target: 8, label: '8 записей' },
      { level: 4, target: 15, label: '15 записей' }
    ],
    compute: (ctx) => ({
      value: ctx.temperatureObsCount,
      progressText: `${ctx.temperatureObsCount} ${pluralRu(ctx.temperatureObsCount, 'запись', 'записи', 'записей')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_medicine',
    title: 'Ежедневная забота',
    shortLabel: 'Лекарства и витамины',
    icon: 'medicine',
    category: 'health',
    description: 'За дисциплину в ежедневном приёме витамина D3 и важных профилактических средств.',
    hint: 'Нажимайте «Витамин D3» в быстром уходе в «Журнале».',
    tiers: [
      { level: 1, target: 7, label: '7 приёмов' },
      { level: 2, target: 30, label: '30 приёмов' },
      { level: 3, target: 90, label: '90 приёмов' },
      { level: 4, target: 180, label: '180 приёмов' }
    ],
    compute: (ctx) => ({
      value: ctx.vitaminCount,
      progressText: `${formatNumberRu(ctx.vitaminCount)} ${pluralRu(ctx.vitaminCount, 'приём', 'приёма', 'приёмов')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_bath',
    title: 'Вечерний ритуал',
    shortLabel: 'Купание',
    icon: 'bath',
    category: 'routine',
    description: 'Тёплая водичка, улыбки и любимая уточка — самый уютный способ подготовиться к ночному сну.',
    hint: 'Отмечайте «Купание» в «Журнале».',
    tiers: [
      { level: 1, target: 5, label: '5 купаний' },
      { level: 2, target: 25, label: '25 купаний' },
      { level: 3, target: 75, label: '75 купаний' },
      { level: 4, target: 200, label: '200 купаний' }
    ],
    compute: (ctx) => ({
      value: ctx.bathCount,
      progressText: `${formatNumberRu(ctx.bathCount)} ${pluralRu(ctx.bathCount, 'купание', 'купания', 'купаний')}`,
      extraNote: ''
    })
  },

  // === 7 НОВЫХ ОСНОВНЫХ ДОСТИЖЕНИЙ ПО ФУНКЦИОНАЛУ ПРИЛОЖЕНИЯ ===
  {
    id: 'ach_milestones',
    title: 'Первые победы',
    shortLabel: 'Навыки развития',
    icon: 'milestones',
    category: 'growth',
    description: 'От первого удержания головки до пирамидок, шагов и самостоятельных игр — каждый навык малыша отмечен в истории.',
    hint: 'Отмечайте освоенные навыки в чек-листах во вкладке «Развитие».',
    tiers: [
      { level: 1, target: 3, label: '3 навыка' },
      { level: 2, target: 10, label: '10 навыков' },
      { level: 3, target: 25, label: '25 навыков' },
      { level: 4, target: 60, label: '60 навыков' }
    ],
    compute: (ctx) => ({
      value: ctx.milestonesCount,
      progressText: `${formatNumberRu(ctx.milestonesCount)} ${pluralRu(ctx.milestonesCount, 'навык', 'навыка', 'навыков')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_growth_cm',
    title: 'Большой скачок роста',
    shortLabel: 'Прибавка роста',
    icon: 'growth_cm',
    category: 'growth',
    description: 'Казалось, ещё вчера кроха помещался на ладонях, а сегодня уже подрос на целые сантиметры!',
    hint: 'Сделайте минимум два замера роста во вкладке «Рост и вес», чтобы увидеть прибавку.',
    tiers: [
      { level: 1, target: 5, label: '+5 см' },
      { level: 2, target: 10, label: '+10 см' },
      { level: 3, target: 20, label: '+20 см' },
      { level: 4, target: 35, label: '+35 см' }
    ],
    compute: (ctx) => ({
      value: ctx.heightGainCm,
      progressText: `+${ctx.heightGainCm.toFixed(ctx.heightGainCm % 1 === 0 ? 0 : 1)} см`,
      extraNote: ctx.latestHeight > 0 ? `Текущий рост: ${ctx.latestHeight} см` : ''
    })
  },
  {
    id: 'ach_exercises',
    title: 'Зарядка и массаж',
    shortLabel: 'Ежедневные упражнения',
    icon: 'exercises',
    category: 'routine',
    description: 'Ежедневная гимнастика, выкладывание на животик и игры по возрасту укрепляют мышцы и дарят радость.',
    hint: 'Отмечайте выполненные упражнения в разделе «Советы → Упражнения».',
    tiers: [
      { level: 1, target: 3, label: '3 упражнения' },
      { level: 2, target: 15, label: '15 упражнений' },
      { level: 3, target: 50, label: '50 упражнений' },
      { level: 4, target: 120, label: '120 упражнений' }
    ],
    compute: (ctx) => ({
      value: ctx.exercisesCount,
      progressText: `${formatNumberRu(ctx.exercisesCount)} ${pluralRu(ctx.exercisesCount, 'упражнение', 'упражнения', 'упражнений')}`,
      extraNote: ctx.exercisesDaysCount > 0
        ? `Активных дней с зарядкой: ${ctx.exercisesDaysCount}`
        : ''
    })
  },
  {
    id: 'ach_home_safety',
    title: 'Безопасный дом',
    shortLabel: 'Безопасность дома',
    icon: 'home_safety',
    category: 'health',
    description: 'Когда малыш начинает ползать и исследовать мир, спокойствие родителей начинается с подготовленного дома.',
    hint: 'Отмечайте проверенные пункты в «Советах → Безопасность дома».',
    tiers: [
      { level: 1, target: 3, label: '3 пункта' },
      { level: 2, target: 8, label: '8 пунктов' },
      { level: 3, target: 15, label: '15 пунктов' },
      { level: 4, target: 24, label: '24 пункта' }
    ],
    compute: (ctx) => ({
      value: ctx.homeSafetyCount,
      progressText: `${ctx.homeSafetyCount} ${pluralRu(ctx.homeSafetyCount, 'пункт', 'пункта', 'пунктов')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_packing',
    title: 'Всё под рукой',
    shortLabel: 'Списки сборов',
    icon: 'packing',
    category: 'routine',
    description: 'На прогулку, в поликлинику, в гости или поездку — ничего важного не забыто благодаря спискам сборов.',
    hint: 'Отмечайте собранные вещи и добавляйте свои пункты в «Советах → Списки сборов».',
    tiers: [
      { level: 1, target: 3, label: '3 пункта' },
      { level: 2, target: 10, label: '10 пунктов' },
      { level: 3, target: 20, label: '20 пунктов' },
      { level: 4, target: 35, label: '35 пунктов' }
    ],
    compute: (ctx) => ({
      value: ctx.packingScore,
      progressText: `${ctx.packingScore} ${pluralRu(ctx.packingScore, 'пункт', 'пункта', 'пунктов')}`,
      extraNote: ctx.packingCustomCount > 0
        ? `Отмечено: ${ctx.packingCheckedCount} · Своих вещей: ${ctx.packingCustomCount}`
        : ''
    })
  },
  {
    id: 'ach_favorite_foods',
    title: 'Любимые вкусы',
    shortLabel: 'Любимые блюда',
    icon: 'favorite_foods',
    category: 'feeding',
    description: 'У каждого маленького гурмана быстро появляются свои фавориты — собираем коллекцию самых вкусных открытий!',
    hint: 'Ставьте отметку «Любит» продуктам в «Матрице прикорма».',
    tiers: [
      { level: 1, target: 3, label: '3 продукта' },
      { level: 2, target: 10, label: '10 продуктов' },
      { level: 3, target: 25, label: '25 продуктов' },
      { level: 4, target: 50, label: '50 продуктов' }
    ],
    compute: (ctx) => ({
      value: ctx.likedFoodsCount,
      progressText: `${ctx.likedFoodsCount} ${pluralRu(ctx.likedFoodsCount, 'продукт', 'продукта', 'продуктов')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_journal_days',
    title: 'Летопись заботы',
    shortLabel: 'Дни в журнале',
    icon: 'journal_days',
    category: 'routine',
    description: 'Регулярные записи в журнале помогают видеть истинный ритм малыша и замечать перемены с первого взгляда.',
    hint: 'Записывайте хотя бы одно событие в «Журнале» в разные календарные дни.',
    tiers: [
      { level: 1, target: 3, label: '3 дня' },
      { level: 2, target: 14, label: '14 дней' },
      { level: 3, target: 30, label: '30 дней' },
      { level: 4, target: 100, label: '100 дней' }
    ],
    compute: (ctx) => ({
      value: ctx.activeJournalDays,
      progressText: `${formatNumberRu(ctx.activeJournalDays)} ${pluralRu(ctx.activeJournalDays, 'день', 'дня', 'дней')}`,
      extraNote: ''
    })
  },

  // === 9 СЕКРЕТНЫХ И СЕМЕЙНЫХ ДОСТИЖЕНИЙ (У КАЖДОГО УНИКАЛЬНАЯ ИКОНКА) ===
  {
    id: 'ach_secret_night_watch',
    title: 'Ночной дозор',
    shortLabel: 'Секрет · Ночь',
    icon: 'night_watch',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается тем, кто заботится о малыше глубокой ночью (с 01:00 до 05:00).',
    description: 'Вы не спите, когда весь город спит. Самая тёплая награда за ночные кормления, укачивания и смену подгузников.',
    hint: 'Засчитываются события журнала, начатые между 01:00 и 05:00.',
    tiers: [
      { level: 1, target: 3, label: '3 ночные записи' },
      { level: 2, target: 15, label: '15 ночных записей' },
      { level: 3, target: 50, label: '50 ночных записей' },
      { level: 4, target: 120, label: '120 ночных записей' }
    ],
    compute: (ctx) => ({
      value: ctx.nightWatchCount,
      progressText: `${formatNumberRu(ctx.nightWatchCount)} ${pluralRu(ctx.nightWatchCount, 'ночь', 'ночи', 'ночей')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_secret_long_sleep',
    title: 'Сонная сказка',
    shortLabel: 'Секрет · Рекорд сна',
    icon: 'long_sleep',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается за долгий непрерывный сон малыша.',
    description: 'Тот самый волшебный момент, когда малыш спит долго и сладко, а родители наконец успевают выспаться.',
    hint: 'Засчитывается максимальная длительность одного непрерывного сна.',
    tiers: [
      { level: 1, target: 4, label: '4 часа подряд' },
      { level: 2, target: 6, label: '6 часов подряд' },
      { level: 3, target: 8, label: '8 часов подряд' },
      { level: 4, target: 10, label: '10 часов подряд' }
    ],
    compute: (ctx) => ({
      value: ctx.longestSleepHours,
      progressText: `${ctx.longestSleepHours} ч`,
      extraNote: ''
    })
  },
  {
    id: 'ach_secret_teamwork',
    title: 'Командная игра',
    shortLabel: 'Секрет · Семья',
    icon: 'family_team',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается, когда за малышом ухаживают вместе с близкими.',
    description: 'Родительство — командный вид спорта. Когда мама, папа, бабушка или няня ведут журнал вместе, всё даётся легче.',
    hint: 'Подключите второго члена семьи по коду-приглашению и ведите журнал вместе.',
    tiers: [
      { level: 1, target: 1, label: '2 участника в семье' },
      { level: 2, target: 5, label: '5 совместных записей' },
      { level: 3, target: 25, label: '25 совместных записей' },
      { level: 4, target: 100, label: '100 совместных записей' }
    ],
    compute: (ctx) => ({
      value: ctx.familyTeamScore,
      progressText: ctx.uniqueFamilyCount >= 2 ? `${ctx.uniqueFamilyCount} в семье · ${ctx.familyTeamScore}` : '1 участник',
      extraNote: ''
    })
  },
  {
    id: 'ach_secret_perfect_day',
    title: 'Идеальный день',
    shortLabel: 'Секрет · Ритм',
    icon: 'perfect_day',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается за день, в котором удалось совместить три главных ритуала ухода.',
    description: 'В один день случилось всё: и сон, и прогулка на свежем воздухе, и вечернее купание!',
    hint: 'Отметьте в одни сутки сон, прогулку и купание.',
    tiers: [
      { level: 1, target: 1, label: '1 идеальный день' },
      { level: 2, target: 5, label: '5 дней' },
      { level: 3, target: 15, label: '15 дней' },
      { level: 4, target: 40, label: '40 дней' }
    ],
    compute: (ctx) => ({
      value: ctx.perfectDaysCount,
      progressText: `${ctx.perfectDaysCount} ${pluralRu(ctx.perfectDaysCount, 'день', 'дня', 'дней')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_secret_diary',
    title: 'Хранитель воспоминаний',
    shortLabel: 'Секрет · Дневник',
    icon: 'diary_album',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается тем, кто бережно записывает памятные моменты.',
    description: 'Первые слова, смешные истории и тёплые заметки, которые будет так приятно перечитать спустя годы.',
    hint: 'Добавляйте памятные записи во вкладке «Дневник».',
    tiers: [
      { level: 1, target: 1, label: '1 запись' },
      { level: 2, target: 5, label: '5 записей' },
      { level: 3, target: 15, label: '15 записей' },
      { level: 4, target: 30, label: '30 записей' }
    ],
    compute: (ctx) => ({
      value: ctx.diaryCount,
      progressText: `${ctx.diaryCount} ${pluralRu(ctx.diaryCount, 'запись', 'записи', 'записей')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_secret_allergens',
    title: 'Мастер аллергенов',
    shortLabel: 'Секрет · Аллергены',
    icon: 'allergens',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается при знакомстве с основными аллергенами в прикорме.',
    description: 'Спокойное и постепенное знакомство с 8 главными пищевыми аллергенами под вашим внимательным контролем.',
    hint: 'Отмечайте продукты-аллергены в «Матрице прикорма».',
    tiers: [
      { level: 1, target: 2, label: '2 из 8 аллергенов' },
      { level: 2, target: 4, label: '4 из 8 аллергенов' },
      { level: 3, target: 6, label: '6 из 8 аллергенов' },
      { level: 4, target: 8, label: 'Все 8 аллергенов' }
    ],
    compute: (ctx) => ({
      value: ctx.testedAllergensCount,
      progressText: `${ctx.testedAllergensCount} из ${MAJOR_ALLERGENS.length}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_secret_first_words',
    title: 'Первые слова',
    shortLabel: 'Секрет · Речь',
    icon: 'first_words',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается, когда вы сохраните первое слово малыша в дневнике.',
    description: 'Самые трогательные «мама», «папа» и забавные детские словечки, бережно сохранённые на память.',
    hint: 'Создавайте записи во вкладке «Дневник» с тегом «Первое слово».',
    tiers: [
      { level: 1, target: 1, label: '1 слово' },
      { level: 2, target: 3, label: '3 слова' },
      { level: 3, target: 8, label: '8 слов' },
      { level: 4, target: 15, label: '15 слов' }
    ],
    compute: (ctx) => ({
      value: ctx.firstWordsCount,
      progressText: `${ctx.firstWordsCount} ${pluralRu(ctx.firstWordsCount, 'слово', 'слова', 'слов')}`,
      extraNote: ''
    })
  },
  {
    id: 'ach_secret_bedtime_ritual',
    title: 'Вечерняя сказка',
    shortLabel: 'Секрет · Укладывание',
    icon: 'bedtime_story',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается за уютные и регулярные вечерние укладывания ко сну.',
    description: 'Спокойный вечер, приглушённый свет и предсказуемый ритуал помогают малышу засыпать легко и с улыбкой.',
    hint: 'Засчитываются дни с отметкой сна, начатого вечером с 18:00 до 23:59.',
    tiers: [
      { level: 1, target: 3, label: '3 вечера' },
      { level: 2, target: 10, label: '10 вечеров' },
      { level: 3, target: 30, label: '30 вечеров' },
      { level: 4, target: 75, label: '75 вечеров' }
    ],
    compute: (ctx) => ({
      value: ctx.eveningSleepDays,
      progressText: `${formatNumberRu(ctx.eveningSleepDays)} ${pluralRu(ctx.eveningSleepDays, 'вечер', 'вечера', 'вечеров')}`,
      extraNote: ctx.eveningBathAndSleepDays > 0
        ? `С вечерним купанием перед сном: ${ctx.eveningBathAndSleepDays}`
        : ''
    })
  },
  {
    id: 'ach_secret_early_bird',
    title: 'Ранняя пташка',
    shortLabel: 'Секрет · Рассвет',
    icon: 'early_bird',
    category: 'secret',
    secret: true,
    secretHint: 'Открывается тем, кто встречает с малышом самые ранние рассветы.',
    description: 'Когда за окном только светает, а ваш малыш уже готов улыбаться новому дню — вы настоящие герои утра!',
    hint: 'Засчитываются события журнала, начатые ранним утром с 05:00 до 07:30.',
    tiers: [
      { level: 1, target: 3, label: '3 ранних утра' },
      { level: 2, target: 15, label: '15 ранних утр' },
      { level: 3, target: 40, label: '40 ранних утр' },
      { level: 4, target: 100, label: '100 ранних утр' }
    ],
    compute: (ctx) => ({
      value: ctx.earlyBirdCount,
      progressText: `${formatNumberRu(ctx.earlyBirdCount)} ${pluralRu(ctx.earlyBirdCount, 'утро', 'утра', 'утр')}`,
      extraNote: ''
    })
  }
];

function computeTierForValue(tiers, value) {
  let currentTier = 0;
  for (const t of tiers) {
    if (value >= t.target) {
      currentTier = t.level;
    }
  }
  return currentTier;
}

export function evaluateAchievements(appState = store.appState) {
  const ctx = buildMetricsContext(appState);
  const unlockedMap = appState?.achievementsUnlocked && typeof appState.achievementsUnlocked === 'object'
    ? appState.achievementsUnlocked
    : {};

  const items = ACHIEVEMENTS_CATALOG.map(def => {
    const res = def.compute(ctx);
    const computedTier = computeTierForValue(def.tiers, res.value);
    const saved = unlockedMap[def.id] || null;
    // Не «отбираем» уже заслуженную награду, даже если часть старых логов почистили
    const effectiveTier = Math.max(computedTier, Number(saved?.tier) || 0);
    const nextTierObj = def.tiers.find(t => t.level === effectiveTier + 1) || null;
    const prevThreshold = effectiveTier > 0 ? (def.tiers[effectiveTier - 1]?.target || 0) : 0;
    const nextTarget = nextTierObj ? nextTierObj.target : def.tiers[def.tiers.length - 1].target;

    let progressPct = 100;
    if (nextTierObj) {
      const span = Math.max(1, nextTarget - prevThreshold);
      const localVal = Math.max(0, res.value - prevThreshold);
      progressPct = Math.max(0, Math.min(100, Math.round((localVal / span) * 100)));
    }

    const isOptionalHidden = Boolean(def.optionalIfNoBf && (ctx.milkFeedingEnded || ctx.breastfeedingEnded) && effectiveTier === 0 && res.value === 0);

    return {
      ...def,
      value: res.value,
      progressText: res.progressText,
      extraNote: res.extraNote || '',
      computedTier,
      tier: effectiveTier,
      tierMeta: TIER_META[effectiveTier] || TIER_META[0],
      nextTier: nextTierObj,
      nextTarget,
      progressPct,
      isMaxed: effectiveTier >= def.tiers.length,
      isUnlocked: effectiveTier > 0,
      isSecretLocked: Boolean(def.secret && effectiveTier === 0),
      isOptionalHidden,
      firstUnlockedAt: Number(saved?.firstUnlockedAt) || 0,
      lastTierAt: Number(saved?.lastTierAt) || 0,
      babyAgeText: saved?.babyAgeText || ''
    };
  });

  const activeItems = items.filter(it => !it.isOptionalHidden);
  const unlockedItems = activeItems.filter(it => it.isUnlocked);
  const medalsEarned = activeItems.reduce((sum, it) => sum + it.tier, 0);
  const medalsTotal = activeItems.reduce((sum, it) => sum + it.tiers.length, 0);
  const secretItems = activeItems.filter(it => it.secret);
  const secretUnlocked = secretItems.filter(it => it.isUnlocked).length;

  const recentUnlocked = [...unlockedItems]
    .sort((a, b) => (b.lastTierAt || 0) - (a.lastTierAt || 0) || b.tier - a.tier)
    .slice(0, 5);

  return {
    items: activeItems,
    allItems: items,
    stats: {
      unlockedCount: unlockedItems.length,
      totalActive: activeItems.length,
      medalsEarned,
      medalsTotal,
      secretUnlocked,
      secretTotal: secretItems.length,
      completionPct: activeItems.length > 0 ? Math.round((unlockedItems.length / activeItems.length) * 100) : 0,
      recentUnlocked
    }
  };
}

// Синхронно обновляет store.appState.achievementsUnlocked; вызывается перед saveAppState() или при входе
export function syncAchievementsState({ silent = false } = {}) {
  if (!store.appState) return { changed: false, newlyUnlocked: [] };

  const wasInitialized = Boolean(store.appState.achievementsInitialized);
  const effectiveSilent = silent || !wasInitialized;

  if (!store.appState.achievementsUnlocked || typeof store.appState.achievementsUnlocked !== 'object') {
    store.appState.achievementsUnlocked = {};
  }

  const evaluation = evaluateAchievements(store.appState);
  const now = Date.now();
  const babyAgeLabel = calculateBabyAge(store.appState.babyDob)?.humanText || '';

  let changed = !wasInitialized;
  const newlyUnlocked = [];

  for (const item of evaluation.allItems) {
    if (item.computedTier <= 0) continue;
    const prev = store.appState.achievementsUnlocked[item.id];
    const prevTier = Number(prev?.tier) || 0;
    if (item.computedTier > prevTier) {
      store.appState.achievementsUnlocked[item.id] = {
        tier: item.computedTier,
        firstUnlockedAt: Number(prev?.firstUnlockedAt) || now,
        lastTierAt: now,
        babyAgeText: babyAgeLabel
      };
      changed = true;
      newlyUnlocked.push({
        id: item.id,
        title: item.title,
        icon: item.icon,
        tier: item.computedTier,
        isUpgrade: prevTier > 0,
        tierMeta: TIER_META[item.computedTier] || TIER_META[1]
      });
    }
  }

  if (!wasInitialized) {
    store.appState.achievementsInitialized = true;
  }

  if (!effectiveSilent && newlyUnlocked.length > 0) {
    enqueueUnlockToasts(newlyUnlocked);
  }

  // Если модалка профиля или коллекции сейчас открыта — сразу обновим её вид
  const profileModal = document.getElementById('modal-profile');
  if (profileModal && !profileModal.classList.contains('hidden')) {
    renderProfileAchievementsCard();
  }
  const achModal = document.getElementById('modal-achievements');
  if (achModal && !achModal.classList.contains('hidden')) {
    renderAchievementsModal();
  }

  return { changed, newlyUnlocked };
}

function renderBadgeCircleHtml(item, sizeClass = 'w-14 h-14', imgClass = 'w-12 h-12') {
  const lockedSecret = item.isSecretLocked;
  const lockedRegular = !item.isUnlocked && !lockedSecret;

  if (lockedSecret) {
    return `
      <div class="${sizeClass} rounded-full flex items-center justify-center shrink-0 ring-2 ring-dashed ring-stone-300 dark:ring-slate-700 bg-warmgray/90 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500">
        <svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
          <path d="M12 17h.01"/>
          <circle cx="12" cy="12" r="10"/>
        </svg>
      </div>
    `;
  }

  const safeTitle = escapeHtml(item.title);
  const src = getBadgeImagePath(item.icon);
  const filterCls = lockedRegular ? 'grayscale opacity-45' : '';

  return `
    <div class="${sizeClass} rounded-full flex items-center justify-center shrink-0 p-1 transition-transform ${item.tierMeta.ringClass}">
      <img
        src="${src}"
        alt="${safeTitle}"
        loading="lazy"
        decoding="async"
        class="${imgClass} object-contain select-none ${filterCls}"
        onerror="this.onerror=null;this.style.display='none';if(this.nextElementSibling)this.nextElementSibling.classList.remove('hidden');"
      />
      <svg class="hidden w-6 h-6 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="8" r="6"/>
        <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/>
      </svg>
    </div>
  `;
}

// =========================================================================
// КАРТОЧКА ДОСТИЖЕНИЙ ВНУТРИ ПРОФИЛЯ (#modal-profile)
// =========================================================================
export function renderProfileAchievementsCard() {
  const container = document.getElementById('profile-achievements-card');
  if (!container) return;

  const { items, stats } = evaluateAchievements(store.appState);
  const previewBadges = stats.recentUnlocked.length > 0
    ? stats.recentUnlocked.slice(0, 5)
    : items.filter(it => !it.secret).slice(0, 5);

  const previewHtml = previewBadges.map(item => `
    <div class="relative -ml-1.5 first:ml-0" title="${escapeHtml(item.title)}">
      ${renderBadgeCircleHtml(item, 'w-10 h-10', 'w-8 h-8')}
    </div>
  `).join('');

  const subtitle = stats.unlockedCount > 0
    ? `Открыто ${stats.unlockedCount} из ${stats.totalActive} · ${stats.medalsEarned} ${pluralRu(stats.medalsEarned, 'медаль', 'медали', 'медалей')}`
    : `0 из ${stats.totalActive} открыто · Начните вести журнал`;

  container.innerHTML = `
    <div class="rounded-2xl bg-warmgray/75 dark:bg-slate-800/75 border border-stone-200/80 dark:border-slate-700 p-3.5 space-y-3">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-xs font-extrabold text-slate-900 dark:text-slate-100">Достижения и награды</div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">${escapeHtml(subtitle)}</div>
        </div>
        <span class="text-xs font-extrabold text-rose-500 dark:text-rose-400 tabular-nums shrink-0">${stats.completionPct}%</span>
      </div>

      <div class="w-full h-1.5 rounded-full bg-stone-200/80 dark:bg-slate-700 overflow-hidden">
        <div class="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-300" style="width:${stats.completionPct}%"></div>
      </div>

      <div class="flex items-center justify-between gap-3 pt-0.5">
        <div class="flex items-center pl-0.5">
          ${previewHtml}
        </div>
        <button type="button" onclick="openAchievementsModal()" class="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-stone-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 transition inline-flex items-center gap-1.5 shrink-0">
          <span>Коллекция</span>
          <svg class="w-3.5 h-3.5 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>
      </div>
    </div>
  `;
}

// =========================================================================
// ПОЛНАЯ МОДАЛКА КОЛЛЕКЦИИ ДОСТИЖЕНИЙ (#modal-achievements)
// =========================================================================
export function openAchievementsModal() {
  syncAchievementsState({ silent: !store.appState.achievementsInitialized });
  renderAchievementsModal();
  openModal('modal-achievements');
}

export function setAchievementsFilter(filterId) {
  currentAchievementsFilter = ACHIEVEMENT_FILTERS.some(f => f.id === filterId) ? filterId : 'all';
  renderAchievementsModal();
}

export function renderAchievementsModal() {
  const subtitleEl = document.getElementById('achievements-modal-subtitle');
  const progressBarEl = document.getElementById('achievements-modal-progress-bar');
  const filtersEl = document.getElementById('achievements-modal-filters');
  const gridEl = document.getElementById('achievements-modal-grid');
  const emptyEl = document.getElementById('achievements-modal-empty');
  if (!gridEl) return;

  const { items, stats } = evaluateAchievements(store.appState);
  const babyName = (store.appState.babyName || 'Малыш').trim();

  if (subtitleEl) {
    subtitleEl.textContent = `${babyName} · Открыто ${stats.unlockedCount} из ${stats.totalActive} · ${stats.medalsEarned} из ${stats.medalsTotal} медалей`;
  }
  if (progressBarEl) {
    progressBarEl.style.width = `${stats.completionPct}%`;
  }

  const countByFilter = {
    all: items.length,
    unlocked: items.filter(it => it.isUnlocked).length,
    in_progress: items.filter(it => !it.isMaxed && !it.isSecretLocked).length,
    secret: items.filter(it => it.secret).length
  };

  if (filtersEl) {
    filtersEl.innerHTML = ACHIEVEMENT_FILTERS.map(f => {
      const active = currentAchievementsFilter === f.id;
      return `
        <button type="button" onclick="setAchievementsFilter('${f.id}')" class="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition shrink-0 tabular-nums ${
          active
            ? 'bg-slate-900 dark:bg-rose-500 text-white shadow-2xs'
            : 'bg-warmgray dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-stone-200/80 dark:hover:bg-slate-700'
        }">
          ${escapeHtml(f.label)} <span class="opacity-70 ml-0.5">${countByFilter[f.id]}</span>
        </button>
      `;
    }).join('');
  }

  let filtered = items;
  if (currentAchievementsFilter === 'unlocked') {
    filtered = items.filter(it => it.isUnlocked);
  } else if (currentAchievementsFilter === 'in_progress') {
    filtered = items.filter(it => !it.isMaxed && !it.isSecretLocked);
  } else if (currentAchievementsFilter === 'secret') {
    filtered = items.filter(it => it.secret);
  }

  // Сортировка: сначала открытые (по уровню и свежести), потом с прогрессом, потом закрытые и секретные
  const sorted = [...filtered].sort((a, b) => {
    if (a.isUnlocked !== b.isUnlocked) return a.isUnlocked ? -1 : 1;
    if (a.isUnlocked && b.isUnlocked) {
      if (b.tier !== a.tier) return b.tier - a.tier;
      return (b.lastTierAt || 0) - (a.lastTierAt || 0);
    }
    if (a.isSecretLocked !== b.isSecretLocked) return a.isSecretLocked ? 1 : -1;
    return b.progressPct - a.progressPct;
  });

  if (sorted.length === 0) {
    gridEl.innerHTML = '';
    if (emptyEl) {
      emptyEl.classList.remove('hidden');
      emptyEl.textContent = currentAchievementsFilter === 'unlocked'
        ? 'Пока нет открытых наград — начните отмечать события в журнале, росте или здоровье, и первые значки появятся автоматически.'
        : 'В этой категории пока нет достижений.';
    }
    return;
  }

  if (emptyEl) emptyEl.classList.add('hidden');

  gridEl.innerHTML = sorted.map(item => {
    const title = item.isSecretLocked ? 'Секретное достижение' : item.title;
    const metaLine = item.isSecretLocked
      ? 'Условие скрыто'
      : item.isMaxed
        ? `${item.tierMeta.name} · Максимум`
        : item.isUnlocked
          ? `${item.tierMeta.name} · ${item.progressText} / ${formatNumberRu(item.nextTarget)}`
          : `${item.progressText} / ${formatNumberRu(item.nextTarget)}`;

    const tierDotsHtml = item.isSecretLocked
      ? ''
      : `
        <div class="flex items-center justify-center gap-1 mt-1" aria-label="Уровень ${item.tier} из ${item.tiers.length}">
          ${item.tiers.map(t => `
            <span class="w-1.5 h-1.5 rounded-full ${t.level <= item.tier ? 'bg-amber-400 dark:bg-amber-300' : 'bg-stone-200 dark:bg-slate-700'}"></span>
          `).join('')}
        </div>
      `;

    const cardSurface = item.isUnlocked
      ? 'bg-white dark:bg-slate-900 border-stone-200/90 dark:border-slate-700/90 hover:border-rose-300 dark:hover:border-rose-700'
      : 'bg-warmgray/45 dark:bg-slate-800/45 border-stone-200/60 dark:border-slate-800 hover:border-stone-300 dark:hover:border-slate-700';

    return `
      <button type="button" onclick="openAchievementDetail('${item.id}')" class="group text-center p-3.5 rounded-2xl border ${cardSurface} transition flex flex-col items-center justify-between gap-2 min-h-[168px] active:scale-[0.98]">
        <div class="flex flex-col items-center gap-2 w-full">
          <div class="group-hover:scale-[1.04] transition-transform">
            ${renderBadgeCircleHtml(item, 'w-16 h-16', 'w-14 h-14')}
          </div>
          <div class="w-full space-y-0.5">
            <div class="text-xs font-extrabold leading-snug line-clamp-2 ${item.isUnlocked ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500 dark:text-slate-400'}">
              ${escapeHtml(title)}
            </div>
            <div class="text-[11px] font-semibold tabular-nums truncate ${item.isUnlocked ? item.tierMeta.textClass : 'text-slate-400 dark:text-slate-500'}">
              ${escapeHtml(metaLine)}
            </div>
          </div>
        </div>

        <div class="w-full space-y-1">
          ${!item.isSecretLocked ? `
            <div class="w-full h-1 rounded-full bg-stone-200/80 dark:bg-slate-700/80 overflow-hidden">
              <div class="h-full rounded-full ${item.tierMeta.barClass} transition-all duration-300" style="width:${item.progressPct}%"></div>
            </div>
          ` : ''}
          ${tierDotsHtml}
        </div>
      </button>
    `;
  }).join('');
}

// =========================================================================
// КАРТОЧКА ПОДРОБНОСТЕЙ ДОСТИЖЕНИЯ (#modal-achievement-detail)
// =========================================================================
export function openAchievementDetail(achievementId) {
  const { allItems } = evaluateAchievements(store.appState);
  const item = allItems.find(it => it.id === achievementId);
  if (!item) return;

  const bodyEl = document.getElementById('achievement-detail-body');
  if (!bodyEl) return;

  const categoryText = CATEGORY_LABELS[item.category] || 'Достижение';

  if (item.isSecretLocked) {
    bodyEl.innerHTML = `
      <div class="flex flex-col items-center text-center space-y-3 pt-1">
        ${renderBadgeCircleHtml(item, 'w-24 h-24', 'w-20 h-20')}
        <div class="space-y-1">
          <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Секретное достижение</div>
          <h3 class="font-display font-extrabold text-lg text-slate-900 dark:text-slate-100">Тайная награда</h3>
        </div>
        <p class="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xs">
          ${escapeHtml(item.secretHint || 'Продолжайте вести дневник и журнал ухода, чтобы открыть эту награду.')}
        </p>
      </div>
      <div class="pt-2">
        <button type="button" onclick="closeAchievementDetail()" class="w-full min-h-[44px] py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs sm:text-sm font-bold transition">
          Понятно
        </button>
      </div>
    `;
    openModal('modal-achievement-detail');
    return;
  }

  const unlockMetaBits = [];
  if (item.firstUnlockedAt) {
    unlockMetaBits.push(`Получено ${formatShortDateTs(item.firstUnlockedAt)}`);
  }
  if (item.babyAgeText) {
    unlockMetaBits.push(`возраст: ${item.babyAgeText}`);
  }

  const tiersListHtml = item.tiers.map(t => {
    const reached = item.tier >= t.level;
    const isCurrentGoal = !reached && item.nextTier && item.nextTier.level === t.level;
    const tMeta = TIER_META[t.level] || TIER_META[1];
    return `
      <div class="flex items-center justify-between gap-2.5 py-2 border-b border-stone-100 dark:border-slate-800 last:border-b-0">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
            reached
              ? 'bg-emerald-500 text-white'
              : isCurrentGoal
                ? 'bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-500'
                : 'bg-warmgray dark:bg-slate-800 text-slate-400'
          }">
            ${reached
              ? '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
              : `<span class="text-[10px] font-extrabold tabular-nums">${t.level}</span>`
            }
          </div>
          <div class="min-w-0">
            <div class="text-xs font-bold ${reached ? 'text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-300'}">
              ${escapeHtml(tMeta.name)} · ${escapeHtml(t.label)}
            </div>
          </div>
        </div>
        <span class="text-[11px] font-semibold tabular-nums shrink-0 ${reached ? 'text-emerald-600 dark:text-emerald-400' : isCurrentGoal ? 'text-rose-500 dark:text-rose-400' : 'text-slate-400 dark:text-slate-500'}">
          ${reached ? 'Выполнено' : isCurrentGoal ? `${item.progressPct}%` : 'Впереди'}
        </span>
      </div>
    `;
  }).join('');

  bodyEl.innerHTML = `
    <div class="flex flex-col items-center text-center space-y-3 pt-1">
      ${renderBadgeCircleHtml(item, 'w-24 h-24', 'w-20 h-20')}
      <div class="space-y-1">
        <div class="text-[11px] font-bold uppercase tracking-wider ${item.isUnlocked ? item.tierMeta.textClass : 'text-slate-400'}">
          ${escapeHtml(categoryText)} · ${escapeHtml(item.tierMeta.name)}
        </div>
        <h3 class="font-display font-extrabold text-lg text-slate-900 dark:text-slate-100">${escapeHtml(item.title)}</h3>
      </div>
      <p class="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
        ${escapeHtml(item.description)}
      </p>
    </div>

    <div class="rounded-2xl bg-warmgray/75 dark:bg-slate-800/75 border border-stone-200/70 dark:border-slate-700 p-3.5 space-y-2">
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="font-semibold text-slate-600 dark:text-slate-300">Текущий прогресс</span>
        <span class="font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
          ${escapeHtml(item.progressText)}${item.nextTier ? ` / ${formatNumberRu(item.nextTarget)}` : ''}
        </span>
      </div>
      <div class="w-full h-2 rounded-full bg-stone-200/80 dark:bg-slate-700 overflow-hidden">
        <div class="h-full rounded-full ${item.tierMeta.barClass} transition-all duration-300" style="width:${item.progressPct}%"></div>
      </div>
      ${item.extraNote ? `<div class="text-[11px] text-slate-500 dark:text-slate-400">${escapeHtml(item.extraNote)}</div>` : ''}
      ${unlockMetaBits.length > 0 ? `<div class="text-[11px] text-slate-500 dark:text-slate-400">${escapeHtml(unlockMetaBits.join(' · '))}</div>` : ''}
    </div>

    <div class="space-y-1">
      <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Уровни награды</div>
      <div class="rounded-2xl bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 px-3.5 py-1">
        ${tiersListHtml}
      </div>
    </div>

    <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
      ${escapeHtml(item.hint)}
    </p>

    <button type="button" onclick="closeAchievementDetail()" class="w-full min-h-[44px] py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs sm:text-sm font-bold transition">
      Закрыть
    </button>
  `;

  openModal('modal-achievement-detail');
}

export function closeAchievementDetail() {
  closeModal('modal-achievement-detail');
}

// =========================================================================
// ПРАЗДНИЧНЫЙ TOAST ПРИ ОТКРЫТИИ НОВОЙ АЧИВКИ
// =========================================================================
function enqueueUnlockToasts(items) {
  if (!Array.isArray(items) || items.length === 0) return;
  for (const it of items) {
    if (!unlockToastQueue.some(q => q.id === it.id && q.tier === it.tier)) {
      unlockToastQueue.push(it);
    }
  }
  if (!activeUnlockToastTimer) {
    showNextUnlockToast();
  }
}

function showNextUnlockToast() {
  const box = document.getElementById('achievement-unlock-toast');
  if (!box) {
    unlockToastQueue = [];
    return;
  }

  if (unlockToastQueue.length === 0) {
    activeUnlockToastTimer = null;
    activeToastAchievementId = null;
    box.classList.add('opacity-0', '-translate-y-4', 'pointer-events-none');
    return;
  }

  const next = unlockToastQueue.shift();
  activeToastAchievementId = next.id;
  const imgEl = document.getElementById('achievement-toast-img');
  const kickerEl = document.getElementById('achievement-toast-kicker');
  const titleEl = document.getElementById('achievement-toast-title');

  if (imgEl) {
    imgEl.src = getBadgeImagePath(next.icon);
    imgEl.alt = next.title;
    imgEl.style.display = '';
  }
  if (kickerEl) {
    kickerEl.textContent = next.isUpgrade
      ? `Новый уровень · ${next.tierMeta.name}`
      : `Достижение открыто · ${next.tierMeta.name}`;
  }
  if (titleEl) {
    titleEl.textContent = next.title;
  }

  box.classList.remove('opacity-0', '-translate-y-4', 'pointer-events-none');
  triggerHaptic('success');

  if (activeUnlockToastTimer) clearTimeout(activeUnlockToastTimer);
  activeUnlockToastTimer = setTimeout(() => {
    box.classList.add('opacity-0', '-translate-y-4', 'pointer-events-none');
    activeUnlockToastTimer = setTimeout(() => {
      activeUnlockToastTimer = null;
      showNextUnlockToast();
    }, 320);
  }, 4500);
}

export function openAchievementFromToast() {
  const id = activeToastAchievementId;
  const box = document.getElementById('achievement-unlock-toast');
  if (box) box.classList.add('opacity-0', '-translate-y-4', 'pointer-events-none');
  if (activeUnlockToastTimer) {
    clearTimeout(activeUnlockToastTimer);
    activeUnlockToastTimer = null;
  }
  unlockToastQueue = [];
  if (id) {
    openAchievementDetail(id);
  }
}
