// Состояние приложения, работа с localStorage, расчёт возраста и возрастных норм сна/кормлений

import { LOCAL_ACCOUNTS_KEY, LOCAL_SESSION_KEY, LOCAL_CAREGIVER_KEY } from './config.js';
import { getTodayIso } from './utils.js';

export const DEFAULT_NIGHT_SLEEP_START_MIN = 19 * 60; // 19:00
export const DEFAULT_NIGHT_SLEEP_END_MIN = 7 * 60;    // 07:00

export function normalizeMinutesOfDay(val, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return ((Math.round(fallback) % 1440) + 1440) % 1440;
  return ((Math.round(n) % 1440) + 1440) % 1440;
}

export function formatClockMinutes(totalMin) {
  const norm = normalizeMinutesOfDay(totalMin, 0);
  const hh = Math.floor(norm / 60);
  const mm = norm % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function parseClockHHMMToMinutes(str, fallback = 0) {
  const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return normalizeMinutesOfDay(fallback, 0);
  const hh = Math.max(0, Math.min(23, parseInt(m[1], 10)));
  const mm = Math.max(0, Math.min(59, parseInt(m[2], 10)));
  return hh * 60 + mm;
}

export function normalizeNightSleepWindow(startMin, endMin) {
  let start = normalizeMinutesOfDay(startMin, DEFAULT_NIGHT_SLEEP_START_MIN);
  let end = normalizeMinutesOfDay(endMin, DEFAULT_NIGHT_SLEEP_END_MIN);
  if (start === end) {
    start = DEFAULT_NIGHT_SLEEP_START_MIN;
    end = DEFAULT_NIGHT_SLEEP_END_MIN;
  }
  const crossesMidnight = start > end;
  const nightDurationMin = crossesMidnight ? (1440 - start + end) : (end - start);
  const dayDurationMin = 1440 - nightDurationMin;
  const startClock = formatClockMinutes(start);
  const endClock = formatClockMinutes(end);
  return {
    startMin: start,
    endMin: end,
    crossesMidnight,
    nightDurationMin,
    dayDurationMin,
    startClock,
    endClock,
    label: `${startClock}–${endClock}`,
    dayLabel: `${endClock}–${startClock}`
  };
}

export function getNightSleepWindow(appState = store?.appState) {
  return normalizeNightSleepWindow(appState?.nightSleepStartMin, appState?.nightSleepEndMin);
}

export function isMinInNightWindow(minOfDay, winOrState = store?.appState) {
  const win = (winOrState && typeof winOrState === 'object' && 'nightDurationMin' in winOrState)
    ? winOrState
    : getNightSleepWindow(winOrState);
  const m = normalizeMinutesOfDay(minOfDay, 0);
  if (win.crossesMidnight) {
    return m >= win.startMin || m < win.endMin;
  }
  return m >= win.startMin && m < win.endMin;
}

export function isTimestampInNightWindow(ts, appState = store?.appState) {
  const d = new Date(Number(ts) || Date.now());
  const min = d.getHours() * 60 + d.getMinutes();
  return isMinInNightWindow(min, appState);
}

export function isTimestampInDefaultNightWindow(ts) {
  const d = new Date(Number(ts) || Date.now());
  const min = d.getHours() * 60 + d.getMinutes();
  return min >= DEFAULT_NIGHT_SLEEP_START_MIN || min < DEFAULT_NIGHT_SLEEP_END_MIN;
}

export function isSleepLogManuallyTyped(log) {
  if (!log || log.type !== 'sleep') return false;
  if (!log.sleepType || log.sleepType === 'auto') return false;
  if (log.sleepTypeManual === true) return true;
  if (log.sleepTypeManual === false) return false;
  // Совместимость со старыми записями без флага sleepTypeManual:
  // если тип совпадает со старым правилом 19:00–07:00, считаем его авто-определённым (пересчитается при смене режима)
  const legacyAuto = isTimestampInDefaultNightWindow(log.startTime) ? 'night' : 'day';
  return log.sleepType !== legacyAuto;
}

export function resolveSleepLogKind(log, startMs = null, endMs = null, appState = store?.appState) {
  if (isSleepLogManuallyTyped(log)) {
    return log.sleepType === 'night' ? 'night' : 'day';
  }
  const s = Number(startMs ?? log?.startTime) || Date.now();
  const win = getNightSleepWindow(appState);
  if (isTimestampInNightWindow(s, win)) return 'night';
  const e = Number(endMs ?? log?.endTime) || (s + (Number(log?.durationMin) || 0) * 60000);
  const durMin = e > s ? Math.round((e - s) / 60000) : (Number(log?.durationMin) || 0);
  // Длительный непрерывный сон (≥ 4 ч), заходящий в настроенное ночное окно, также считается ночным
  if (durMin >= 240) {
    const midTs = s + Math.round((durMin * 60000) / 2);
    if (isTimestampInNightWindow(midTs, win) || isTimestampInNightWindow(e - 60000, win)) {
      return 'night';
    }
  }
  return 'day';
}

export function resolveActiveSleepTimerKind(timer, appState = store?.appState) {
  if (!timer) return 'day';
  if (timer.sleepTypeManual === true) {
    return timer.sleepType === 'night' ? 'night' : 'day';
  }
  return isTimestampInNightWindow(timer.active && timer.startTime ? timer.startTime : Date.now(), appState)
    ? 'night'
    : 'day';
}

export function createDefaultState(babyName = '', babyDob = '') {
  return {
    babyName: babyName || 'Малыш',
    babyDob: babyDob || getTodayIso(),
    babyGender: 'girl',
    themeMode: 'auto',
    autoNightAfter23: false,
    nightSleepStartMin: DEFAULT_NIGHT_SLEEP_START_MIN,
    nightSleepEndMin: DEFAULT_NIGHT_SLEEP_END_MIN,
    hapticsEnabled: true,
    profileUpdatedAt: 0,
    uiUpdatedAt: 0,
    selectedWeek: 1,
    weekRangeStart: 1,
    weekRangeEnd: 16,
    completedMilestones: {},
    milestoneUpdatedAt: {},
    dailyExercises: {},
    dailyExercisesUpdatedAt: {},
    homeSafetyChecked: {},
    homeSafetyUpdatedAt: {},
    wardrobeSizes: {
      clothing: '',
      shoe: '',
      hat: '',
      diaper: '',
      note: '',
      updatedAt: 0
    },
    packingChecked: {},
    packingUpdatedAt: {},
    packingCustomItems: [],
    timers: {
      feeding: { active: false, startTime: null, subtype: 'left', firstBreast: 'left', updatedAt: 0 },
      sleep: { active: false, startTime: null, sleepType: 'day', updatedAt: 0 },
      walk: { active: false, startTime: null, updatedAt: 0 },
      pumping: { active: false, startTime: null, updatedAt: 0 }
    },
    journalLogs: [],
    milkBank: [],
    milkFeedingEnded: false,
    breastfeedingEnded: false,
    breastfeedingWeanPromptDismissed: false,
    rhythmDays: 7,
    solidsMatrix: {},
    customSolidsFoods: [],
    familyMembers: [],
    familyInvites: [],
    teethMap: {},
    vaccinesMap: {},
    vaccineFilter: 'all',
    checkupsMap: {},
    customVisits: [],
    doctorFilter: 'all',
    growthMetric: 'weight',
    growthRecords: [],
    diaryEntries: [],
    achievementsInitialized: false,
    achievementsUnlocked: {},
    deletedIds: {
      journal: {},
      diary: {},
      growth: {},
      milkBank: {},
      visits: {},
      packing: {}
    },
    notifications: {
      feeding: true,
      sleep: true,
      diaper: true,
      doctors: true,
      sound: true,
      updatedAt: 0,
      snoozedUntil: {},
      history: []
    }
  };
}

function parseLegacyTimeMs(dateIso, hhmm) {
  if (typeof hhmm === 'number' && Number.isFinite(hhmm)) return hhmm;
  const datePart = typeof dateIso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateIso)
    ? dateIso.slice(0, 10)
    : getTodayIso();
  const timePart = typeof hhmm === 'string' && /^\d{1,2}:\d{2}/.test(hhmm)
    ? hhmm.slice(0, 5)
    : '12:00';
  const parsed = Date.parse(`${datePart}T${timePart}:00`);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function normalizeLegacyTrackerLog(item) {
  if (!item || typeof item !== 'object') return null;

  const startMs = typeof item.startTime === 'number' && Number.isFinite(item.startTime)
    ? item.startTime
    : parseLegacyTimeMs(item.date, item.startTime);
  const durationMin = Math.max(0, Number(item.durationMin) || 0);
  const endMs = typeof item.endTime === 'number' && Number.isFinite(item.endTime)
    ? item.endTime
    : startMs + durationMin * 60000;

  const rawSub = String(item.subType || item.subtype || '');
  const rawType = String(item.type || item.category || rawSub || 'care');

  let type = rawType;
  let subtype = item.subtype || item.subType || undefined;
  let sleepType = item.sleepType || undefined;
  const firstBreast = (item.firstBreast === 'left' || item.firstBreast === 'right') ? item.firstBreast : undefined;

  if (rawSub === 'feed_left') {
    type = 'feeding';
    subtype = 'left';
  } else if (rawSub === 'feed_right') {
    type = 'feeding';
    subtype = 'right';
  } else if (rawSub === 'feed_both') {
    type = 'feeding';
    subtype = 'both';
  } else if (rawSub === 'feed_bottle') {
    type = 'feeding';
    subtype = 'bottle';
  } else if (rawSub === 'sleep_day') {
    type = 'sleep';
    sleepType = 'day';
  } else if (rawSub === 'sleep_night') {
    type = 'sleep';
    sleepType = 'night';
  } else if (type === 'feed') {
    type = 'feeding';
  } else if (type === 'care' && rawSub) {
    type = rawSub;
  }

  const labelMap = {
    vitamin: 'Витамин D3',
    bath: 'Купание',
    diaper_wet: 'Мокрый подгузник',
    diaper_dirty: 'Грязный подгузник',
    pumping: 'Сцеживание',
    sleep: sleepType === 'night' ? 'Ночной сон' : sleepType === 'day' ? 'Дневной сон' : 'Сон',
    awake: 'Бодрствование',
    walk: 'Прогулка',
    feeding: subtype === 'left'
      ? 'Левая грудь'
      : subtype === 'right'
        ? 'Правая грудь'
        : subtype === 'both'
          ? (firstBreast === 'right' ? 'Обе груди: правая → левая' : 'Обе груди: левая → правая')
          : subtype === 'bottle'
            ? 'Бутылочка'
            : 'Кормление',
    feeding_solids: 'Прикорм'
  };

  let title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : '';
  if (!title && typeof item.label === 'string' && item.label.trim()) {
    const det = typeof item.detail === 'string' && item.detail.trim() ? ` (${item.detail.trim()})` : '';
    title = `${item.label.trim()}${det}`;
  }
  if (!title) {
    const baseLabel = labelMap[type] || 'Запись ухода';
    title = durationMin > 0 ? `${baseLabel} (${durationMin} мин)` : baseLabel;
  }
  if (typeof item.note === 'string' && item.note.trim() && !title.includes(item.note.trim())) {
    title = `${title} • ${item.note.trim()}`;
  }

  const normalized = {
    id: item.id || `log_${startMs}_${type}`,
    type,
    title,
    startTime: startMs,
    endTime: endMs,
    durationMin,
    updatedAt: Number(item.updatedAt) || endMs || startMs || 0
  };
  if (subtype) normalized.subtype = subtype;
  if (firstBreast && subtype === 'both') normalized.firstBreast = firstBreast;
  if (sleepType) normalized.sleepType = sleepType;
  if (typeof item.sleepTypeManual === 'boolean') normalized.sleepTypeManual = item.sleepTypeManual;
  if (item.note) normalized.note = item.note;
  if (item.autoGenerated) normalized.autoGenerated = true;
  if (typeof item.author === 'string' && item.author.trim()) {
    normalized.author = item.author.trim().slice(0, 40);
  }
  return normalized;
}

const LEGACY_VACCINE_KEY_MAP = {
  med_birth_hep: 'v_birth_hepb',
  med_birth_bcg: 'v_birth_bcg',
  med_1m_all: 'c_1m_all',
  med_1m_hep: 'v_1m_hepb',
  med_2m_pneumo: 'v_2m_pneumo',
  med_3m_ortho: 'c_3m_ortho',
  med_3m_akds: 'v_3m_akds',
  med_45m_akds: 'v_45m_akds',
  med_6m_akds: 'v_6m_akds',
  med_9m_dentist: 'c_9m_dentist',
  med_12m_all: 'c_12m_all',
  med_12m_mmr: 'v_12m_mmr',
  med_15m_pneumo: 'v_15m_pneumo',
  med_18m_akds: 'v_18m_akds',
  med_24m_dentist: 'c_24m_dentist',
  med_36m_all: 'c_36m_all'
};

function normalizeVaccinesCollection(rawObj) {
  const out = {};
  if (!rawObj || typeof rawObj !== 'object') return out;
  for (const [k, v] of Object.entries(rawObj)) {
    if (!v || typeof v !== 'object') continue;
    const mappedKey = LEGACY_VACCINE_KEY_MAP[k] || k;
    out[mappedKey] = {
      done: Boolean(v.done),
      date: v.date || v.actualDate || '',
      drug: v.drug || v.drugName || '',
      series: v.series || v.batchNumber || '',
      note: v.note || '',
      updatedAt: Number(v.updatedAt) || 0
    };
  }
  return out;
}

const LEGACY_CHECKUP_KEY_MAP = {
  c_1m_all: 'doc_1m',
  med_1m_all: 'doc_1m',
  c_3m_ortho: 'doc_3m',
  med_3m_ortho: 'doc_3m',
  c_9m_dentist: 'doc_9m',
  med_9m_dentist: 'doc_9m',
  c_12m_all: 'doc_12m',
  med_12m_all: 'doc_12m',
  c_24m_dentist: 'doc_24m',
  med_24m_dentist: 'doc_24m',
  c_36m_all: 'doc_36m',
  med_36m_all: 'doc_36m'
};

function normalizeCheckupsMap(rawCheckups, normalizedVaccines) {
  const out = {};

  for (const [legacyKey, docKey] of Object.entries(LEGACY_CHECKUP_KEY_MAP)) {
    const leg = normalizedVaccines?.[legacyKey];
    if (!leg) continue;
    if (!leg.done && !leg.date && !leg.drug && !leg.note) continue;
    out[docKey] = {
      done: Boolean(leg.done),
      completedAtDate: leg.date || '',
      scheduledDate: '',
      scheduledTime: '10:00',
      clinic: leg.series || '',
      doctorName: leg.drug || '',
      specialists: {},
      questions: '',
      notes: leg.note || '',
      notifyEnabled: true,
      updatedAt: Number(leg.updatedAt) || 0
    };
  }

  if (rawCheckups && typeof rawCheckups === 'object') {
    for (const [k, val] of Object.entries(rawCheckups)) {
      if (!val || typeof val !== 'object') continue;
      const specObj = {};
      if (val.specialists && typeof val.specialists === 'object') {
        for (const [sk, sv] of Object.entries(val.specialists)) {
          if (sk) specObj[sk] = Boolean(sv);
        }
      }
      out[k] = {
        done: Boolean(val.done),
        completedAtDate: typeof val.completedAtDate === 'string' ? val.completedAtDate : '',
        scheduledDate: typeof val.scheduledDate === 'string' ? val.scheduledDate : '',
        scheduledTime: typeof val.scheduledTime === 'string' && /^\d{2}:\d{2}$/.test(val.scheduledTime) ? val.scheduledTime : '10:00',
        clinic: typeof val.clinic === 'string' ? val.clinic.trim().slice(0, 120) : '',
        doctorName: typeof val.doctorName === 'string' ? val.doctorName.trim().slice(0, 120) : '',
        specialists: specObj,
        questions: typeof val.questions === 'string' ? val.questions.trim().slice(0, 500) : '',
        notes: typeof val.notes === 'string' ? val.notes.trim().slice(0, 800) : '',
        notifyEnabled: val.notifyEnabled !== false,
        updatedAt: Number(val.updatedAt) || 0
      };
    }
  }

  return out;
}

function normalizeCustomVisitsList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const byId = new Map();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || `visit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 120) : '';
    const specialist = typeof item.specialist === 'string' ? item.specialist.trim().slice(0, 80) : '';
    if (!title && !specialist) continue;
    const norm = {
      id,
      title: title || specialist,
      specialist: specialist || title,
      status: item.status === 'done' ? 'done' : 'planned',
      date: typeof item.date === 'string' ? item.date : getTodayIso(),
      time: typeof item.time === 'string' && /^\d{2}:\d{2}$/.test(item.time) ? item.time : '10:00',
      clinic: typeof item.clinic === 'string' ? item.clinic.trim().slice(0, 120) : '',
      doctorName: typeof item.doctorName === 'string' ? item.doctorName.trim().slice(0, 120) : '',
      questions: typeof item.questions === 'string' ? item.questions.trim().slice(0, 500) : '',
      notes: typeof item.notes === 'string' ? item.notes.trim().slice(0, 800) : '',
      notifyEnabled: item.notifyEnabled !== false,
      author: typeof item.author === 'string' && item.author.trim() ? item.author.trim().slice(0, 40) : '',
      updatedAt: Number(item.updatedAt) || 0
    };
    const prev = byId.get(id);
    if (!prev || norm.updatedAt >= prev.updatedAt) {
      byId.set(id, norm);
    }
  }
  return Array.from(byId.values()).sort((a, b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`));
}

function normalizeFamilyInvitesList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const cutoffMs = Date.now() - 30 * 86400000;
  const byCode = new Map();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const code = String(item.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    if (!code) continue;
    const neverExpires = Boolean(item.neverExpires || item.expiresAt === null);
    const expiresAtNum = neverExpires ? null : (Number.isFinite(Number(item.expiresAt)) ? Number(item.expiresAt) : null);
    const createdAt = Number(item.createdAt) || Date.now();
    const revoked = Boolean(item.revoked);
    const revokedAt = item.revokedAt ? Number(item.revokedAt) : null;
    if (!neverExpires && expiresAtNum && expiresAtNum < cutoffMs && createdAt < cutoffMs) continue;
    if (revoked && revokedAt && revokedAt < cutoffMs) continue;
    const normalized = {
      code,
      createdBy: typeof item.createdBy === 'string' && item.createdBy.trim() ? item.createdBy.trim().slice(0, 40) : '',
      createdAt,
      updatedAt: Number(item.updatedAt) || revokedAt || Number(item.lastUsedAt) || createdAt,
      expiresAt: expiresAtNum,
      neverExpires,
      multiUse: Boolean(item.multiUse || neverExpires),
      ttlKey: typeof item.ttlKey === 'string' && item.ttlKey ? item.ttlKey : (neverExpires ? 'forever' : '30m'),
      ttlLabel: typeof item.ttlLabel === 'string' && item.ttlLabel ? item.ttlLabel : (neverExpires ? 'Бессрочный' : '30 мин'),
      useCount: Math.max(0, Math.round(Number(item.useCount) || 0)),
      used: Boolean(item.used),
      lastUsedAt: item.lastUsedAt ? Number(item.lastUsedAt) : (item.usedAt ? Number(item.usedAt) : null),
      lastUsedBy: typeof item.lastUsedBy === 'string' ? item.lastUsedBy.trim().slice(0, 40) : (typeof item.usedBy === 'string' ? item.usedBy.trim().slice(0, 40) : ''),
      revoked,
      revokedAt
    };
    const prev = byCode.get(code);
    if (!prev || normalized.updatedAt >= prev.updatedAt) {
      byCode.set(code, normalized);
    }
  }
  return Array.from(byCode.values())
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 20);
}

export function mergeStateWithDefaults(rawState) {
  const legacyProfile = (rawState && typeof rawState.profile === 'object' && rawState.profile) ? rawState.profile : {};
  const resolvedBabyName = rawState?.babyName || legacyProfile.name || 'Малыш';
  const resolvedBabyDob = rawState?.babyDob || legacyProfile.dob || legacyProfile.birthDate || getTodayIso();
  const resolvedGender = rawState?.babyGender || (legacyProfile.gender === 'boy' ? 'boy' : 'girl');

  const base = createDefaultState(resolvedBabyName, resolvedBabyDob);
  if (!rawState || typeof rawState !== 'object') return base;

  // Объединяем записи журнала (актуальные journalLogs + устаревшие trackerLogs)
  const combinedLogsMap = new Map();
  if (Array.isArray(rawState.trackerLogs)) {
    for (const item of rawState.trackerLogs) {
      const norm = normalizeLegacyTrackerLog(item);
      if (norm && norm.id) combinedLogsMap.set(norm.id, norm);
    }
  }
  if (Array.isArray(rawState.journalLogs)) {
    for (const item of rawState.journalLogs) {
      const norm = normalizeLegacyTrackerLog(item);
      if (norm && norm.id) combinedLogsMap.set(norm.id, norm);
    }
  }
  const mergedJournalLogs = Array.from(combinedLogsMap.values())
    .sort((a, b) => (b.startTime || 0) - (a.startTime || 0));

  // Объединяем записи дневника (diaryEntries + устаревшие diaryNotes)
  const combinedDiaryMap = new Map();
  for (const arr of [rawState.diaryNotes, rawState.diaryEntries]) {
    if (!Array.isArray(arr)) continue;
    for (const entry of arr) {
      if (!entry || typeof entry !== 'object') continue;
      const eid = entry.id || `diary_${entry.date || ''}_${entry.title || ''}`;
      combinedDiaryMap.set(eid, {
        id: eid,
        date: entry.date || getTodayIso(),
        tag: entry.tag || 'Достижение',
        title: entry.title || '',
        text: entry.text || '',
        author: typeof entry.author === 'string' && entry.author.trim() ? entry.author.trim().slice(0, 40) : '',
        updatedAt: Number(entry.updatedAt) || 0
      });
    }
  }

  const pruneTombstones = (rawMap) => {
    const out = {};
    if (!rawMap || typeof rawMap !== 'object') return out;
    const cutoff = Date.now() - 30 * 86400000;
    for (const [k, v] of Object.entries(rawMap)) {
      const ts = Number(v);
      if (k && Number.isFinite(ts) && ts >= cutoff) {
        out[k] = ts;
      }
    }
    return out;
  };

  const normTimer = (def, rawT) => {
    const merged = { ...def, ...(rawT || {}) };
    merged.updatedAt = Number(rawT?.updatedAt) || (merged.active ? Number(merged.startTime) || 0 : 0);
    return merged;
  };

  const rawTimers = {
    feeding: normTimer(base.timers.feeding, rawState.timers?.feeding),
    sleep: normTimer(base.timers.sleep, rawState.timers?.sleep),
    walk: normTimer(base.timers.walk, rawState.timers?.walk),
    pumping: normTimer(base.timers.pumping, rawState.timers?.pumping)
  };
  const reconciledTimers = reconcileStaleActiveTimers(rawTimers, mergedJournalLogs);

  const normNightWin = normalizeNightSleepWindow(rawState.nightSleepStartMin, rawState.nightSleepEndMin);

  return {
    ...base,
    ...rawState,
    babyName: resolvedBabyName,
    babyDob: resolvedBabyDob,
    babyGender: resolvedGender,
    autoNightAfter23: Boolean(rawState.autoNightAfter23),
    nightSleepStartMin: normNightWin.startMin,
    nightSleepEndMin: normNightWin.endMin,
    hapticsEnabled: rawState.hapticsEnabled !== false,
    profileUpdatedAt: Number(rawState.profileUpdatedAt) || 0,
    uiUpdatedAt: Number(rawState.uiUpdatedAt) || 0,
    timers: reconciledTimers,
    notifications: {
      ...base.notifications,
      ...(rawState.notifications || {}),
      updatedAt: Number(rawState.notifications?.updatedAt) || 0,
      snoozedUntil: { ...(rawState.notifications?.snoozedUntil || {}) },
      history: Array.isArray(rawState.notifications?.history) ? rawState.notifications.history : []
    },
    completedMilestones: {
      ...(rawState.checklistDone || {}),
      ...(rawState.completedMilestones || {})
    },
    milestoneUpdatedAt: rawState.milestoneUpdatedAt && typeof rawState.milestoneUpdatedAt === 'object'
      ? { ...rawState.milestoneUpdatedAt }
      : {},
    dailyExercises: (() => {
      const out = {};
      const rawMap = rawState.dailyExercises;
      if (rawMap && typeof rawMap === 'object') {
        const cutoffD = new Date();
        cutoffD.setDate(cutoffD.getDate() - 90);
        const cutoffIso = `${cutoffD.getFullYear()}-${String(cutoffD.getMonth() + 1).padStart(2, '0')}-${String(cutoffD.getDate()).padStart(2, '0')}`;
        for (const [k, v] of Object.entries(rawMap)) {
          if (!v || typeof k !== 'string') continue;
          const datePart = k.slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(datePart) && datePart < cutoffIso) continue;
          out[k] = true;
        }
      }
      return out;
    })(),
    dailyExercisesUpdatedAt: (() => {
      const out = {};
      const rawMap = rawState.dailyExercisesUpdatedAt;
      if (rawMap && typeof rawMap === 'object') {
        const cutoffD = new Date();
        cutoffD.setDate(cutoffD.getDate() - 90);
        const cutoffIso = `${cutoffD.getFullYear()}-${String(cutoffD.getMonth() + 1).padStart(2, '0')}-${String(cutoffD.getDate()).padStart(2, '0')}`;
        for (const [k, v] of Object.entries(rawMap)) {
          const ts = Number(v);
          if (!Number.isFinite(ts) || ts <= 0 || typeof k !== 'string') continue;
          const datePart = k.slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(datePart) && datePart < cutoffIso) continue;
          out[k] = ts;
        }
      }
      return out;
    })(),
    journalLogs: mergedJournalLogs,
    milkBank: Array.isArray(rawState.milkBank)
      ? rawState.milkBank
        .filter(item => item && typeof item === 'object')
        .map(item => {
          const leftMl = Math.max(0, Math.round(Number(item.leftMl) || 0));
          const rightMl = Math.max(0, Math.round(Number(item.rightMl) || 0));
          const computedTotal = Math.max(0, Math.round(Number(item.totalMl) || (leftMl + rightMl)));
          const initialMl = Math.max(computedTotal, Math.round(Number(item.initialMl) || computedTotal));
          const storage = ['fridge', 'freezer', 'room'].includes(item.storage) ? item.storage : 'fridge';
          const status = item.status === 'used' ? 'used' : 'stored';
          const pumpedAt = Number(item.pumpedAt) || Date.now();
          return {
            id: String(item.id || `milk_${pumpedAt}_${Math.random().toString(36).slice(2, 6)}`),
            pumpedAt,
            leftMl,
            rightMl,
            totalMl: computedTotal,
            initialMl,
            storage,
            status,
            usedAt: item.usedAt ? Number(item.usedAt) : null,
            thawedAt: item.thawedAt ? Number(item.thawedAt) : null,
            durationMin: Math.max(0, Math.round(Number(item.durationMin) || 0)),
            note: typeof item.note === 'string' ? item.note.trim().slice(0, 120) : '',
            author: typeof item.author === 'string' && item.author.trim() ? item.author.trim().slice(0, 40) : '',
            journalLogId: item.journalLogId ? String(item.journalLogId) : '',
            updatedAt: Number(item.updatedAt) || Number(item.usedAt) || pumpedAt
          };
        })
        .sort((a, b) => (b.pumpedAt || 0) - (a.pumpedAt || 0))
      : [],
    milkFeedingEnded: Boolean(rawState.milkFeedingEnded),
    breastfeedingEnded: Boolean(rawState.breastfeedingEnded),
    breastfeedingWeanPromptDismissed: Boolean(rawState.breastfeedingWeanPromptDismissed),
    solidsMatrix: rawState.solidsMatrix && typeof rawState.solidsMatrix === 'object' ? { ...rawState.solidsMatrix } : {},
    customSolidsFoods: Array.isArray(rawState.customSolidsFoods) ? rawState.customSolidsFoods : [],
    familyMembers: Array.isArray(rawState.familyMembers) ? rawState.familyMembers.filter(m => typeof m === 'string' && m.trim()) : [],
    familyInvites: normalizeFamilyInvitesList(rawState.familyInvites),
    teethMap: {
      ...(rawState.toothRecords || {}),
      ...(rawState.teeth || {}),
      ...(rawState.teethMap || {})
    },
    vaccinesMap: (() => {
      const combinedVac = {
        ...normalizeVaccinesCollection(rawState.medicalRecords),
        ...normalizeVaccinesCollection(rawState.vaccines),
        ...normalizeVaccinesCollection(rawState.vaccinesMap)
      };
      return combinedVac;
    })(),
    checkupsMap: (() => {
      const combinedVac = {
        ...normalizeVaccinesCollection(rawState.medicalRecords),
        ...normalizeVaccinesCollection(rawState.vaccines),
        ...normalizeVaccinesCollection(rawState.vaccinesMap)
      };
      return normalizeCheckupsMap(rawState.checkupsMap, combinedVac);
    })(),
    customVisits: normalizeCustomVisitsList(rawState.customVisits),
    doctorFilter: ['all', 'planned', 'pending', 'done', 'custom'].includes(rawState.doctorFilter) ? rawState.doctorFilter : 'all',
    growthRecords: Array.isArray(rawState.growthRecords) ? rawState.growthRecords : [],
    diaryEntries: Array.from(combinedDiaryMap.values()),
    achievementsInitialized: Boolean(rawState.achievementsInitialized),
    achievementsUnlocked: (() => {
      const out = {};
      const rawMap = rawState.achievementsUnlocked;
      if (rawMap && typeof rawMap === 'object') {
        for (const [aid, val] of Object.entries(rawMap)) {
          if (!aid || !val || typeof val !== 'object') continue;
          const tier = Math.max(0, Math.min(4, Math.round(Number(val.tier) || 0)));
          if (tier <= 0) continue;
          const firstAt = Number(val.firstUnlockedAt) || Number(val.lastTierAt) || 0;
          const lastAt = Number(val.lastTierAt) || firstAt;
          out[aid] = {
            tier,
            firstUnlockedAt: firstAt,
            lastTierAt: lastAt,
            babyAgeText: typeof val.babyAgeText === 'string' ? val.babyAgeText.slice(0, 60) : ''
          };
        }
      }
      return out;
    })(),
    homeSafetyChecked: (() => {
      const out = {};
      const rawMap = rawState.homeSafetyChecked;
      if (rawMap && typeof rawMap === 'object') {
        for (const [k, v] of Object.entries(rawMap)) {
          if (v && typeof k === 'string') out[k] = true;
        }
      }
      return out;
    })(),
    homeSafetyUpdatedAt: rawState.homeSafetyUpdatedAt && typeof rawState.homeSafetyUpdatedAt === 'object'
      ? { ...rawState.homeSafetyUpdatedAt }
      : {},
    wardrobeSizes: (() => {
      const rawW = rawState.wardrobeSizes && typeof rawState.wardrobeSizes === 'object' ? rawState.wardrobeSizes : {};
      return {
        clothing: typeof rawW.clothing === 'string' ? rawW.clothing.slice(0, 30) : '',
        shoe: typeof rawW.shoe === 'string' ? rawW.shoe.slice(0, 30) : '',
        hat: typeof rawW.hat === 'string' ? rawW.hat.slice(0, 30) : '',
        diaper: typeof rawW.diaper === 'string' ? rawW.diaper.slice(0, 30) : '',
        note: typeof rawW.note === 'string' ? rawW.note.slice(0, 140) : '',
        updatedAt: Number(rawW.updatedAt) || 0
      };
    })(),
    packingChecked: (() => {
      const out = {};
      const rawMap = rawState.packingChecked;
      if (rawMap && typeof rawMap === 'object') {
        for (const [k, v] of Object.entries(rawMap)) {
          if (v && typeof k === 'string') out[k] = true;
        }
      }
      return out;
    })(),
    packingUpdatedAt: rawState.packingUpdatedAt && typeof rawState.packingUpdatedAt === 'object'
      ? { ...rawState.packingUpdatedAt }
      : {},
    packingCustomItems: Array.isArray(rawState.packingCustomItems)
      ? rawState.packingCustomItems
        .filter(it => it && typeof it === 'object' && typeof it.id === 'string' && typeof it.listId === 'string' && typeof it.text === 'string' && it.text.trim())
        .map(it => ({
          id: it.id.slice(0, 60),
          listId: it.listId.slice(0, 30),
          text: it.text.trim().slice(0, 120),
          updatedAt: Number(it.updatedAt) || 0
        }))
      : [],
    deletedIds: {
      journal: pruneTombstones(rawState.deletedIds?.journal),
      diary: pruneTombstones(rawState.deletedIds?.diary),
      growth: pruneTombstones(rawState.deletedIds?.growth),
      milkBank: pruneTombstones(rawState.deletedIds?.milkBank),
      visits: pruneTombstones(rawState.deletedIds?.visits),
      packing: pruneTombstones(rawState.deletedIds?.packing)
    }
  };
}

export function getStateRecordCount(rawState) {
  const norm = mergeStateWithDefaults(rawState);
  const journalCount = Array.isArray(norm.journalLogs) ? norm.journalLogs.length : 0;
  const diaryCount = Array.isArray(norm.diaryEntries) ? norm.diaryEntries.length : 0;
  const growthCount = Array.isArray(norm.growthRecords) ? norm.growthRecords.length : 0;
  const milestonesCount = norm.completedMilestones && typeof norm.completedMilestones === 'object'
    ? Object.values(norm.completedMilestones).filter(Boolean).length
    : 0;
  const teethCount = norm.teethMap && typeof norm.teethMap === 'object'
    ? Object.values(norm.teethMap).filter(t => t && (t.erupted || t.date)).length
    : 0;
  const vaccinesCount = norm.vaccinesMap && typeof norm.vaccinesMap === 'object'
    ? Object.values(norm.vaccinesMap).filter(v => v && v.done).length
    : 0;
  const checkupsCount = norm.checkupsMap && typeof norm.checkupsMap === 'object'
    ? Object.values(norm.checkupsMap).filter(c => c && (c.done || c.scheduledDate || Object.values(c.specialists || {}).some(Boolean))).length
    : 0;
  const customVisitsCount = Array.isArray(norm.customVisits) ? norm.customVisits.length : 0;
  const solidsCount = norm.solidsMatrix && typeof norm.solidsMatrix === 'object'
    ? Object.values(norm.solidsMatrix).filter(s => s && s.tried).length
    : 0;
  const milkBankCount = Array.isArray(norm.milkBank) ? norm.milkBank.length : 0;
  const dailyExercisesCount = norm.dailyExercises && typeof norm.dailyExercises === 'object'
    ? Object.values(norm.dailyExercises).filter(Boolean).length
    : 0;
  const safetyCount = norm.homeSafetyChecked && typeof norm.homeSafetyChecked === 'object'
    ? Object.values(norm.homeSafetyChecked).filter(Boolean).length
    : 0;
  const packingCount = (norm.packingChecked && typeof norm.packingChecked === 'object'
    ? Object.values(norm.packingChecked).filter(Boolean).length
    : 0) + (Array.isArray(norm.packingCustomItems) ? norm.packingCustomItems.length : 0);
  const hasWardrobe = Boolean(
    norm.wardrobeSizes &&
    (norm.wardrobeSizes.clothing || norm.wardrobeSizes.shoe || norm.wardrobeSizes.hat || norm.wardrobeSizes.diaper || norm.wardrobeSizes.note)
  ) ? 1 : 0;
  return journalCount + diaryCount + growthCount + milestonesCount + teethCount + vaccinesCount + checkupsCount + customVisitsCount + solidsCount + milkBankCount + dailyExercisesCount + safetyCount + packingCount + hasWardrobe;
}

const TIMER_LOG_MATCHERS = {
  sleep: l => l.type === 'sleep',
  feeding: l => l.type === 'feeding' || l.type === 'feeding_solids',
  walk: l => l.type === 'walk',
  pumping: l => l.type === 'pumping'
};

export function reconcileStaleActiveTimers(timersObj, journalLogs = []) {
  if (!timersObj || typeof timersObj !== 'object') return timersObj;
  const logs = Array.isArray(journalLogs) ? journalLogs : [];
  const nextTimers = { ...timersObj };

  for (const [tKey, typeCheck] of Object.entries(TIMER_LOG_MATCHERS)) {
    const tObj = nextTimers[tKey];
    if (!tObj?.active || !tObj.startTime) continue;
    const tStart = Number(tObj.startTime);
    if (!Number.isFinite(tStart) || tStart <= 0) continue;
    const tUpd = Number(tObj.updatedAt) || tStart;

    const matchingClosed = logs.find(l => {
      if (!l || !typeCheck(l)) return false;
      const lStart = Number(l.startTime) || 0;
      if (!lStart) return false;
      const lEnd = Number(l.endTime) || lStart;
      const lUpd = Number(l.updatedAt) || lEnd || lStart;
      const hasPositiveDuration = lEnd > lStart || (Number(l.durationMin) || 0) > 0;
      // 1) Та же сессия: старт совпадает (±5 мин) и запись завершилась после старта (терпимо к рассинхрону часов устройств до 10 мин)
      const isSameSession = hasPositiveDuration
        && Math.abs(lStart - tStart) <= 300000
        && lEnd > tStart
        && (lUpd + 600000 >= tUpd || lEnd > lStart);
      // 2) Более поздняя завершённая сессия той же категории (не даём старому забытому таймеру висеть часами/днями)
      const isNewerCompletedSession = lStart > tStart + 180000 && hasPositiveDuration && lEnd > tStart;
      return isSameSession || isNewerCompletedSession;
    });

    if (matchingClosed) {
      nextTimers[tKey] = {
        ...tObj,
        active: false,
        startTime: null,
        updatedAt: Math.max(tUpd, Number(matchingClosed.updatedAt) || Number(matchingClosed.endTime) || Date.now())
      };
    }
  }

  return nextTimers;
}

// Безопасное объединение нескольких состояний (от более старого к более новому) без потери записей
export function mergeAccountStates(statesList) {
  const rawList = Array.isArray(statesList)
    ? statesList.filter(s => s && typeof s === 'object')
    : [];

  if (rawList.length === 0) {
    return {
      state: createDefaultState(),
      hasExplicitName: false,
      hasExplicitDob: false
    };
  }

  const normalizedList = rawList.map(raw => ({
    raw,
    norm: mergeStateWithDefaults(raw)
  }));
  const latestNorm = normalizedList[normalizedList.length - 1].norm;

  let explicitBabyName = '';
  let explicitBabyDob = '';
  let explicitGender = '';
  let bestProfileTs = -1;
  let profileWinner = latestNorm;
  let bestUiTs = -1;
  let uiWinner = latestNorm;

  const journalMap = new Map();
  const milkBankMap = new Map();
  const diaryMap = new Map();
  const growthMap = new Map();
  const milestones = {};
  const milestoneUpdatedAt = {};
  const dailyExercises = {};
  const dailyExercisesUpdatedAt = {};
  const homeSafetyChecked = {};
  const homeSafetyUpdatedAt = {};
  const packingChecked = {};
  const packingUpdatedAt = {};
  const packingCustomMap = new Map();
  let wardrobeWinner = latestNorm.wardrobeSizes || { clothing: '', shoe: '', hat: '', diaper: '', note: '', updatedAt: 0 };
  let bestWardrobeTs = Number(wardrobeWinner.updatedAt) || -1;
  const teethMap = {};
  const vaccinesMap = {};
  const checkupsMap = {};
  const customVisitsMap = new Map();
  const solidsMatrix = {};
  const customSolidsMap = new Map();
  const familyMembersSet = new Set();
  const familyInvitesMap = new Map();
  const notifHistoryMap = new Map();
  const mergedSnoozedUntil = {};
  let notifWinner = latestNorm.notifications || {};
  let bestNotifTs = Number(notifWinner.updatedAt) || -1;
  const mergedAchievementsUnlocked = {};
  let mergedAchievementsInitialized = false;
  const mergedDeletedIds = {
    journal: {},
    diary: {},
    growth: {},
    milkBank: {},
    visits: {},
    packing: {}
  };
  const mergedTimers = {
    feeding: { ...(normalizedList[0].norm.timers?.feeding || {}) },
    sleep: { ...(normalizedList[0].norm.timers?.sleep || {}) },
    walk: { ...(normalizedList[0].norm.timers?.walk || {}) },
    pumping: { ...(normalizedList[0].norm.timers?.pumping || {}) }
  };

  for (const { raw, norm } of normalizedList) {
    const rawProfile = raw.profile && typeof raw.profile === 'object' ? raw.profile : {};
    const candidateName = raw.babyName || rawProfile.name || '';
    if (candidateName && String(candidateName).trim()) {
      explicitBabyName = String(candidateName).trim();
    }
    const candidateDob = raw.babyDob || rawProfile.dob || rawProfile.birthDate || '';
    if (candidateDob && String(candidateDob).trim()) {
      explicitBabyDob = String(candidateDob).trim();
    }
    const candidateGender = raw.babyGender || rawProfile.gender || '';
    if (candidateGender === 'boy' || candidateGender === 'girl') {
      explicitGender = candidateGender;
    }

    const pTs = Number(norm.profileUpdatedAt) || 0;
    if (pTs >= bestProfileTs) {
      bestProfileTs = pTs;
      profileWinner = norm;
    }
    const uTs = Number(norm.uiUpdatedAt) || 0;
    if (uTs >= bestUiTs) {
      bestUiTs = uTs;
      uiWinner = norm;
    }

    for (const cat of ['journal', 'diary', 'growth', 'milkBank', 'visits', 'packing']) {
      for (const [delId, delTs] of Object.entries(norm.deletedIds?.[cat] || {})) {
        const tsNum = Number(delTs) || 0;
        if (tsNum > (mergedDeletedIds[cat][delId] || 0)) {
          mergedDeletedIds[cat][delId] = tsNum;
        }
      }
    }

    for (const tKey of ['feeding', 'sleep', 'walk', 'pumping']) {
      const curT = norm.timers?.[tKey];
      if (!curT) continue;
      const prevT = mergedTimers[tKey] || {};
      const prevTs = Number(prevT.updatedAt) || (prevT.active ? Number(prevT.startTime) || 0 : 0);
      const curTs = Number(curT.updatedAt) || (curT.active ? Number(curT.startTime) || 0 : 0);
      if (curTs >= prevTs) {
        mergedTimers[tKey] = { ...curT, updatedAt: curTs };
      }
    }

    for (const item of norm.journalLogs || []) {
      const key = item.id || `${item.type}_${item.startTime}_${item.endTime || 0}`;
      const itemTs = Number(item.updatedAt) || Number(item.endTime) || Number(item.startTime) || 0;
      const prev = journalMap.get(key);
      const prevTs = prev ? (Number(prev.updatedAt) || Number(prev.endTime) || Number(prev.startTime) || 0) : -1;
      if (!prev || itemTs >= prevTs) {
        journalMap.set(key, item);
      }
    }
    for (const batch of norm.milkBank || []) {
      if (!batch || !batch.id) continue;
      const prev = milkBankMap.get(batch.id);
      if (!prev || (Number(batch.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        milkBankMap.set(batch.id, batch);
      }
    }
    for (const entry of norm.diaryEntries || []) {
      const key = entry.id || `${entry.date}_${entry.title}`;
      const prev = diaryMap.get(key);
      if (!prev || (Number(entry.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        diaryMap.set(key, entry);
      }
    }
    for (const g of norm.growthRecords || []) {
      if (!g || typeof g !== 'object') continue;
      const key = g.id || `${g.date || ''}_${g.weight || ''}_${g.height || ''}_${g.head || ''}`;
      const prev = growthMap.get(key);
      if (!prev || (Number(g.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        growthMap.set(key, g);
      }
    }
    const allMilestoneKeys = new Set([
      ...Object.keys(norm.completedMilestones || {}),
      ...Object.keys(norm.milestoneUpdatedAt || {})
    ]);
    for (const k of allMilestoneKeys) {
      const curMts = Number(norm.milestoneUpdatedAt?.[k]) || 0;
      const prevMts = Number(milestoneUpdatedAt[k]) || 0;
      const val = Boolean(norm.completedMilestones?.[k]);
      if (curMts > 0 && curMts >= prevMts) {
        milestoneUpdatedAt[k] = curMts;
        if (val) milestones[k] = true;
        else delete milestones[k];
      } else if (curMts === 0 && prevMts === 0 && val) {
        milestones[k] = true;
      }
    }
    const allDailyExKeys = new Set([
      ...Object.keys(norm.dailyExercises || {}),
      ...Object.keys(norm.dailyExercisesUpdatedAt || {})
    ]);
    for (const k of allDailyExKeys) {
      const curTs = Number(norm.dailyExercisesUpdatedAt?.[k]) || 0;
      const prevTs = Number(dailyExercisesUpdatedAt[k]) || 0;
      const val = Boolean(norm.dailyExercises?.[k]);
      if (curTs > 0 && curTs >= prevTs) {
        dailyExercisesUpdatedAt[k] = curTs;
        if (val) dailyExercises[k] = true;
        else delete dailyExercises[k];
      } else if (curTs === 0 && prevTs === 0 && val) {
        dailyExercises[k] = true;
      }
    }
    const allSafetyKeys = new Set([
      ...Object.keys(norm.homeSafetyChecked || {}),
      ...Object.keys(norm.homeSafetyUpdatedAt || {})
    ]);
    for (const k of allSafetyKeys) {
      const curTs = Number(norm.homeSafetyUpdatedAt?.[k]) || 0;
      const prevTs = Number(homeSafetyUpdatedAt[k]) || 0;
      const val = Boolean(norm.homeSafetyChecked?.[k]);
      if (curTs > 0 && curTs >= prevTs) {
        homeSafetyUpdatedAt[k] = curTs;
        if (val) homeSafetyChecked[k] = true;
        else delete homeSafetyChecked[k];
      } else if (curTs === 0 && prevTs === 0 && val) {
        homeSafetyChecked[k] = true;
      }
    }
    const allPackingKeys = new Set([
      ...Object.keys(norm.packingChecked || {}),
      ...Object.keys(norm.packingUpdatedAt || {})
    ]);
    for (const k of allPackingKeys) {
      const curTs = Number(norm.packingUpdatedAt?.[k]) || 0;
      const prevTs = Number(packingUpdatedAt[k]) || 0;
      const val = Boolean(norm.packingChecked?.[k]);
      if (curTs > 0 && curTs >= prevTs) {
        packingUpdatedAt[k] = curTs;
        if (val) packingChecked[k] = true;
        else delete packingChecked[k];
      } else if (curTs === 0 && prevTs === 0 && val) {
        packingChecked[k] = true;
      }
    }
    for (const pkItem of norm.packingCustomItems || []) {
      if (!pkItem || !pkItem.id) continue;
      const prev = packingCustomMap.get(pkItem.id);
      if (!prev || (Number(pkItem.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        packingCustomMap.set(pkItem.id, pkItem);
      }
    }
    if (norm.wardrobeSizes && typeof norm.wardrobeSizes === 'object') {
      const wTs = Number(norm.wardrobeSizes.updatedAt) || 0;
      const hasVal = Boolean(norm.wardrobeSizes.clothing || norm.wardrobeSizes.shoe || norm.wardrobeSizes.hat || norm.wardrobeSizes.diaper || norm.wardrobeSizes.note);
      if (wTs > bestWardrobeTs || (bestWardrobeTs <= 0 && hasVal)) {
        bestWardrobeTs = wTs;
        wardrobeWinner = { ...norm.wardrobeSizes };
      }
    }
    for (const [k, val] of Object.entries(norm.teethMap || {})) {
      if (val && typeof val === 'object') {
        const prev = teethMap[k];
        const curTs = Number(val.updatedAt) || 0;
        const prevTs = Number(prev?.updatedAt) || 0;
        if (!prev) {
          teethMap[k] = { ...val };
        } else if (curTs > 0 || prevTs > 0) {
          if (curTs >= prevTs) teethMap[k] = { ...val };
        } else {
          teethMap[k] = { ...prev, ...val };
        }
      }
    }
    for (const [k, val] of Object.entries(norm.vaccinesMap || {})) {
      if (val && typeof val === 'object') {
        const prev = vaccinesMap[k];
        const curTs = Number(val.updatedAt) || 0;
        const prevTs = Number(prev?.updatedAt) || 0;
        if (!prev) {
          vaccinesMap[k] = { ...val };
        } else if (curTs > 0 || prevTs > 0) {
          if (curTs >= prevTs) vaccinesMap[k] = { ...val };
        } else {
          vaccinesMap[k] = { ...prev, ...val };
        }
      }
    }
    for (const [k, val] of Object.entries(norm.checkupsMap || {})) {
      if (val && typeof val === 'object') {
        const prev = checkupsMap[k];
        const curTs = Number(val.updatedAt) || 0;
        const prevTs = Number(prev?.updatedAt) || 0;
        if (!prev) {
          checkupsMap[k] = {
            ...val,
            specialists: { ...(val.specialists || {}) }
          };
        } else if (curTs > 0 || prevTs > 0) {
          const winner = curTs >= prevTs ? val : prev;
          const loser = curTs >= prevTs ? prev : val;
          checkupsMap[k] = {
            ...loser,
            ...winner,
            specialists: {
              ...(loser.specialists || {}),
              ...(winner.specialists || {})
            },
            updatedAt: Math.max(curTs, prevTs)
          };
        } else {
          checkupsMap[k] = {
            ...prev,
            ...val,
            specialists: {
              ...(prev.specialists || {}),
              ...(val.specialists || {})
            }
          };
        }
      }
    }
    for (const v of norm.customVisits || []) {
      if (!v || !v.id) continue;
      const prev = customVisitsMap.get(v.id);
      if (!prev || (Number(v.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        customVisitsMap.set(v.id, v);
      }
    }
    for (const [k, val] of Object.entries(norm.solidsMatrix || {})) {
      if (val && typeof val === 'object') {
        const prev = solidsMatrix[k];
        const curTs = Number(val.updatedAt) || 0;
        const prevTs = Number(prev?.updatedAt) || 0;
        if (!prev) {
          solidsMatrix[k] = { ...val };
        } else if (curTs > 0 || prevTs > 0) {
          if (curTs >= prevTs) solidsMatrix[k] = { ...val };
        } else {
          solidsMatrix[k] = { ...prev, ...val };
        }
      }
    }
    for (const cf of norm.customSolidsFoods || []) {
      if (cf && typeof cf === 'object' && cf.id) {
        customSolidsMap.set(cf.id, cf);
      }
    }
    for (const fm of norm.familyMembers || []) {
      if (typeof fm === 'string' && fm.trim()) familyMembersSet.add(fm.trim());
    }
    for (const inv of norm.familyInvites || []) {
      if (!inv || !inv.code) continue;
      const prev = familyInvitesMap.get(inv.code);
      if (!prev) {
        familyInvitesMap.set(inv.code, { ...inv });
      } else {
        const useLatest = (Number(inv.updatedAt) || 0) >= (Number(prev.updatedAt) || 0);
        const baseObj = useLatest ? inv : prev;
        const revA = Boolean(prev.revoked);
        const revB = Boolean(inv.revoked);
        const revoked = revA || revB;
        const revokedAt = revoked ? Math.max(Number(prev.revokedAt) || 0, Number(inv.revokedAt) || 0) || null : null;
        familyInvitesMap.set(inv.code, {
          ...baseObj,
          useCount: Math.max(Number(prev.useCount) || 0, Number(inv.useCount) || 0),
          used: Boolean(prev.used || inv.used),
          revoked,
          revokedAt,
          updatedAt: Math.max(Number(prev.updatedAt) || 0, Number(inv.updatedAt) || 0, revokedAt || 0)
        });
      }
    }
    const nTs = Number(norm.notifications?.updatedAt) || 0;
    if (nTs >= bestNotifTs) {
      bestNotifTs = nTs;
      notifWinner = norm.notifications || {};
    }
    for (const [sk, sv] of Object.entries(norm.notifications?.snoozedUntil || {})) {
      const ts = Number(sv) || 0;
      if (ts > (mergedSnoozedUntil[sk] || 0)) {
        mergedSnoozedUntil[sk] = ts;
      }
    }
    for (const h of norm.notifications?.history || []) {
      if (!h || typeof h !== 'object') continue;
      const key = `${h.ts || 0}_${h.title || ''}_${h.type || ''}`;
      notifHistoryMap.set(key, h);
    }
    if (norm.achievementsInitialized) {
      mergedAchievementsInitialized = true;
    }
    for (const [aid, val] of Object.entries(norm.achievementsUnlocked || {})) {
      if (!aid || !val || typeof val !== 'object') continue;
      const tier = Math.max(0, Math.min(4, Math.round(Number(val.tier) || 0)));
      if (tier <= 0) continue;
      const prev = mergedAchievementsUnlocked[aid];
      if (!prev) {
        mergedAchievementsUnlocked[aid] = { ...val, tier };
      } else {
        const bestTier = Math.max(prev.tier || 0, tier);
        const firstCandidates = [prev.firstUnlockedAt, val.firstUnlockedAt].filter(n => Number(n) > 0);
        const firstUnlockedAt = firstCandidates.length > 0 ? Math.min(...firstCandidates) : 0;
        const lastTierAt = Math.max(Number(prev.lastTierAt) || 0, Number(val.lastTierAt) || 0, firstUnlockedAt);
        const babyAgeText = (tier > (prev.tier || 0) && val.babyAgeText)
          ? val.babyAgeText
          : (prev.babyAgeText || val.babyAgeText || '');
        mergedAchievementsUnlocked[aid] = {
          tier: bestTier,
          firstUnlockedAt,
          lastTierAt,
          babyAgeText
        };
      }
    }
  }

  // Фильтруем записи, удалённые на одном из устройств позже их последнего обновления
  const finalJournalLogs = Array.from(journalMap.values())
    .filter(item => {
      const key = item.id || `${item.type}_${item.startTime}_${item.endTime || 0}`;
      const delTs = mergedDeletedIds.journal[key] || 0;
      const itemTs = Number(item.updatedAt) || Number(item.endTime) || Number(item.startTime) || 0;
      return delTs <= itemTs;
    })
    .sort((a, b) => (b.startTime || 0) - (a.startTime || 0));

  const finalMilkBank = Array.from(milkBankMap.values())
    .filter(batch => {
      const delTs = mergedDeletedIds.milkBank[batch.id] || 0;
      const itemTs = Number(batch.updatedAt) || Number(batch.pumpedAt) || 0;
      return delTs <= itemTs;
    })
    .sort((a, b) => (b.pumpedAt || 0) - (a.pumpedAt || 0));

  const finalDiaryEntries = Array.from(diaryMap.values())
    .filter(entry => {
      const key = entry.id || `${entry.date}_${entry.title}`;
      const delTs = mergedDeletedIds.diary[key] || 0;
      const itemTs = Number(entry.updatedAt) || 0;
      return delTs <= itemTs;
    });

  const finalGrowthRecords = Array.from(growthMap.values())
    .filter(g => {
      const key = g.id || `${g.date || ''}_${g.weight || ''}_${g.height || ''}_${g.head || ''}`;
      const delTs = mergedDeletedIds.growth[key] || 0;
      const itemTs = Number(g.updatedAt) || 0;
      return delTs <= itemTs;
    });

  const finalCustomVisits = Array.from(customVisitsMap.values())
    .filter(v => {
      const delTs = mergedDeletedIds.visits[v.id] || 0;
      const itemTs = Number(v.updatedAt) || 0;
      return delTs <= itemTs;
    })
    .sort((a, b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`));

  const finalPackingCustomItems = Array.from(packingCustomMap.values())
    .filter(it => {
      const delTs = mergedDeletedIds.packing[it.id] || 0;
      const itemTs = Number(it.updatedAt) || 0;
      return delTs <= itemTs;
    });

  // Если таймер активен на одном из устройств, но другой родитель уже сохранил завершённое событие с тем же временем начала (или более позднюю сессию) — закрываем устаревший таймер
  const reconciledMergedTimers = reconcileStaleActiveTimers(mergedTimers, finalJournalLogs);
  Object.assign(mergedTimers, reconciledMergedTimers);

  const mergedNightWin = normalizeNightSleepWindow(
    bestProfileTs > 0 ? profileWinner.nightSleepStartMin : latestNorm.nightSleepStartMin,
    bestProfileTs > 0 ? profileWinner.nightSleepEndMin : latestNorm.nightSleepEndMin
  );

  const combined = {
    ...latestNorm,
    babyName: (bestProfileTs > 0 ? profileWinner.babyName : '') || explicitBabyName || latestNorm.babyName || 'Малыш',
    babyDob: (bestProfileTs > 0 ? profileWinner.babyDob : '') || explicitBabyDob || latestNorm.babyDob || getTodayIso(),
    babyGender: (bestProfileTs > 0 ? profileWinner.babyGender : '') || explicitGender || latestNorm.babyGender || 'girl',
    autoNightAfter23: bestProfileTs > 0 ? Boolean(profileWinner.autoNightAfter23) : Boolean(latestNorm.autoNightAfter23),
    nightSleepStartMin: mergedNightWin.startMin,
    nightSleepEndMin: mergedNightWin.endMin,
    hapticsEnabled: bestProfileTs > 0 ? (profileWinner.hapticsEnabled !== false) : (latestNorm.hapticsEnabled !== false),
    milkFeedingEnded: bestProfileTs > 0 ? Boolean(profileWinner.milkFeedingEnded) : Boolean(latestNorm.milkFeedingEnded),
    breastfeedingEnded: bestProfileTs > 0 ? Boolean(profileWinner.breastfeedingEnded) : Boolean(latestNorm.breastfeedingEnded),
    breastfeedingWeanPromptDismissed: bestProfileTs > 0 ? Boolean(profileWinner.breastfeedingWeanPromptDismissed) : Boolean(latestNorm.breastfeedingWeanPromptDismissed),
    profileUpdatedAt: Math.max(0, bestProfileTs),
    themeMode: uiWinner.themeMode || latestNorm.themeMode || 'auto',
    selectedWeek: uiWinner.selectedWeek || latestNorm.selectedWeek || 1,
    weekRangeStart: uiWinner.weekRangeStart || latestNorm.weekRangeStart || 1,
    weekRangeEnd: uiWinner.weekRangeEnd || latestNorm.weekRangeEnd || 16,
    rhythmDays: uiWinner.rhythmDays || latestNorm.rhythmDays || 7,
    vaccineFilter: uiWinner.vaccineFilter || latestNorm.vaccineFilter || 'all',
    doctorFilter: uiWinner.doctorFilter || latestNorm.doctorFilter || 'all',
    growthMetric: uiWinner.growthMetric || latestNorm.growthMetric || 'weight',
    uiUpdatedAt: Math.max(0, bestUiTs),
    timers: mergedTimers,
    journalLogs: finalJournalLogs,
    milkBank: finalMilkBank,
    diaryEntries: finalDiaryEntries,
    growthRecords: finalGrowthRecords,
    deletedIds: mergedDeletedIds,
    completedMilestones: milestones,
    milestoneUpdatedAt,
    dailyExercises,
    dailyExercisesUpdatedAt,
    homeSafetyChecked,
    homeSafetyUpdatedAt,
    wardrobeSizes: wardrobeWinner,
    packingChecked,
    packingUpdatedAt,
    packingCustomItems: finalPackingCustomItems,
    solidsMatrix,
    customSolidsFoods: Array.from(customSolidsMap.values()),
    familyMembers: Array.from(familyMembersSet),
    familyInvites: Array.from(familyInvitesMap.values())
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 20),
    teethMap,
    vaccinesMap,
    checkupsMap,
    customVisits: finalCustomVisits,
    achievementsInitialized: mergedAchievementsInitialized,
    achievementsUnlocked: mergedAchievementsUnlocked,
    notifications: {
      ...notifWinner,
      updatedAt: Math.max(0, bestNotifTs),
      snoozedUntil: mergedSnoozedUntil,
      history: Array.from(notifHistoryMap.values()).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 30)
    }
  };

  // Очищаем устаревшие поля дублёры после успешной нормализации в актуальный формат
  delete combined.profile;
  delete combined.trackerLogs;
  delete combined.diaryNotes;
  delete combined.checklistDone;
  delete combined.toothRecords;
  delete combined.teeth;
  delete combined.medicalRecords;
  delete combined.vaccines;

  return {
    state: combined,
    hasExplicitName: Boolean(explicitBabyName),
    hasExplicitDob: Boolean(explicitBabyDob)
  };
}

// Центральное реактивное хранилище сессии и UI-состояния
export const store = {
  appState: createDefaultState(),
  currentAccountLogin: null,
  currentAccountPassHash: null,
  currentAccountCreatedAt: null,
  authMode: 'register',
  isRemoteSyncApplying: false,
  pendingSyncState: false,
  initialCloudSyncDone: true,
  tempGenderSelection: 'girl',
  tempToothSymptoms: [],
  activeTab: 'journal',
  sleepDebtExpanded: false,
  scheduleForecastExpanded: false,
  selectedJournalDateIso: getTodayIso(),
  inMemoryAccountsCache: new Map()
};

// Реестр колбэков для связи между модулями без циклических импортов
export const hooks = {
  renderAll: () => {},
  renderHereAndNowWidget: () => {},
  evaluateSmartNotifications: () => {},
  updateNetworkStatusUI: () => {},
  renderPwaInstallUI: () => {},
  applyThemeMode: () => {},
  switchTab: () => {},
  toggleTimer: () => {},
  flushPendingSync: () => {},
  refreshAccountFromCloud: () => {},
  enterMainApp: () => {},
  renderNightMode: () => {},
  renderSolidsMatrixSummary: () => {},
  syncSolidsMatrixFromLog: () => {},
  renderMilkBankSummary: () => {},
  renderMilkBankModal: () => {}
};

export function readLocalAccounts() {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

export function markDeletedId(category, id, ts = Date.now()) {
  if (!id || !store.appState) return;
  if (!store.appState.deletedIds || typeof store.appState.deletedIds !== 'object') {
    store.appState.deletedIds = { journal: {}, diary: {}, growth: {}, milkBank: {}, visits: {} };
  }
  if (!store.appState.deletedIds[category] || typeof store.appState.deletedIds[category] !== 'object') {
    store.appState.deletedIds[category] = {};
  }
  store.appState.deletedIds[category][id] = Math.max(
    Number(store.appState.deletedIds[category][id]) || 0,
    Number(ts) || Date.now()
  );
}

export function writeLocalAccount(login, passHash, stateObj, extraMeta = {}) {
  try {
    const all = readLocalAccounts();
    const prev = all[login] || {};
    const createdAt = extraMeta.createdAt || prev.createdAt || stateObj?.accountCreatedAt || null;
    const record = {
      login,
      passHash: passHash || prev.passHash || '',
      state: stateObj,
      updatedAt: extraMeta.updatedAt || Date.now(),
      pendingSync: typeof extraMeta.pendingSync === 'boolean' ? extraMeta.pendingSync : Boolean(prev.pendingSync)
    };
    if (createdAt) {
      record.createdAt = createdAt;
    }
    if (extraMeta.passwordChangedAt || prev.passwordChangedAt) {
      record.passwordChangedAt = extraMeta.passwordChangedAt || prev.passwordChangedAt;
    }
    all[login] = record;
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(all));
  } catch (_) {}
}

export function readLocalSession() {
  try {
    return localStorage.getItem(LOCAL_SESSION_KEY) || null;
  } catch (_) {
    return null;
  }
}

export function writeLocalSession(login) {
  try {
    if (login) localStorage.setItem(LOCAL_SESSION_KEY, login);
    else localStorage.removeItem(LOCAL_SESSION_KEY);
  } catch (_) {}
}

export function readCaregiverName(login) {
  try {
    const raw = localStorage.getItem(LOCAL_CAREGIVER_KEY);
    if (!raw) return 'Мама';
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const val = (login && parsed[login]) || parsed._default || 'Мама';
      const clean = String(val).trim();
      return clean ? clean.slice(0, 32) : 'Мама';
    }
    return 'Мама';
  } catch (_) {
    return 'Мама';
  }
}

export function writeCaregiverName(login, roleName) {
  try {
    const clean = String(roleName || '').trim().slice(0, 32) || 'Мама';
    const raw = localStorage.getItem(LOCAL_CAREGIVER_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const map = parsed && typeof parsed === 'object' ? parsed : {};
    if (login) map[login] = clean;
    map._default = clean;
    localStorage.setItem(LOCAL_CAREGIVER_KEY, JSON.stringify(map));
    return clean;
  } catch (_) {
    return String(roleName || 'Мама').trim().slice(0, 32) || 'Мама';
  }
}

export function getCurrentCaregiverName() {
  return readCaregiverName(store.currentAccountLogin);
}

export function isBreastfeedingEnded(appState = store.appState) {
  return Boolean(appState?.breastfeedingEnded);
}

export function calculateBabyAge(dobIso) {
  const dob = new Date(dobIso || getTodayIso());
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - dob.getTime());
  const totalDays = Math.floor(diffMs / 86400000);
  const weeks = Math.max(1, Math.min(260, Math.floor(totalDays / 7) + 1));
  const monthsFloat = totalDays / 30.4375;
  const fullMonths = Math.floor(monthsFloat);
  const years = Math.floor(fullMonths / 12);
  const remMonths = fullMonths % 12;

  let humanText = '';
  if (fullMonths < 1) {
    humanText = `${weeks} нед. (${totalDays} дн.)`;
  } else if (years < 1) {
    humanText = `${weeks} нед. • ${fullMonths} мес.`;
  } else {
    humanText = remMonths > 0 ? `${years} г. ${remMonths} мес. (${weeks} нед.)` : `${years} год(а) (${weeks} нед.)`;
  }

  return { totalDays, weeks, monthsFloat, fullMonths, humanText };
}

export function getAgeSleepAndFeedNorms() {
  const age = calculateBabyAge(store.appState.babyDob);
  const m = age.monthsFloat;
  if (m < 1) {
    return {
      feedIntervalMin: 150,
      wakeWindowMin: 50,
      diaperIntervalMin: 150,
      shortNapThresholdMin: 35,
      napShortenMin: 15,
      dailySleepTargetMin: 16.5 * 60,
      dailySleepLabel: '16–17 ч'
    };
  }
  if (m < 3) {
    return {
      feedIntervalMin: 180,
      wakeWindowMin: 75,
      diaperIntervalMin: 180,
      shortNapThresholdMin: 40,
      napShortenMin: 15,
      dailySleepTargetMin: 15.5 * 60,
      dailySleepLabel: '15–16 ч'
    };
  }
  if (m < 6) {
    return {
      feedIntervalMin: 210,
      wakeWindowMin: 115,
      diaperIntervalMin: 180,
      shortNapThresholdMin: 45,
      napShortenMin: 20,
      dailySleepTargetMin: 14.5 * 60,
      dailySleepLabel: '14–15 ч'
    };
  }
  if (m < 9) {
    return {
      feedIntervalMin: 240,
      wakeWindowMin: 165,
      diaperIntervalMin: 210,
      shortNapThresholdMin: 45,
      napShortenMin: 20,
      dailySleepTargetMin: 14 * 60,
      dailySleepLabel: '13.5–14.5 ч'
    };
  }
  if (m < 14) {
    return {
      feedIntervalMin: 240,
      wakeWindowMin: 210,
      diaperIntervalMin: 240,
      shortNapThresholdMin: 50,
      napShortenMin: 20,
      dailySleepTargetMin: 13.5 * 60,
      dailySleepLabel: '13–14 ч'
    };
  }
  if (m < 24) {
    return {
      feedIntervalMin: 270,
      wakeWindowMin: 300,
      diaperIntervalMin: 240,
      shortNapThresholdMin: 60,
      napShortenMin: 20,
      dailySleepTargetMin: 12.8 * 60,
      dailySleepLabel: '12–13.5 ч'
    };
  }
  return {
    feedIntervalMin: 300,
    wakeWindowMin: 390,
    diaperIntervalMin: 270,
    shortNapThresholdMin: 60,
    napShortenMin: 20,
    dailySleepTargetMin: 11.8 * 60,
    dailySleepLabel: '11–12.5 ч'
  };
}

export function computeHereAndNowMetrics() {
  const now = Date.now();
  const appState = store.appState;
  const norms = getAgeSleepAndFeedNorms();
  const sortedLogs = [...(appState.journalLogs || [])].sort(
    (a, b) => (b.endTime || b.startTime || 0) - (a.endTime || a.startTime || 0)
  );

  // 1. Последнее кормление
  let sinceFeedMin = null;
  let lastFeedTs = null;
  if (appState.timers?.feeding?.active && appState.timers.feeding.startTime) {
    sinceFeedMin = 0;
    lastFeedTs = appState.timers.feeding.startTime;
  } else {
    const lastFeed = sortedLogs.find(l => l.type === 'feeding' || l.type === 'feeding_solids');
    if (lastFeed) {
      const refTs = lastFeed.endTime || lastFeed.startTime;
      lastFeedTs = refTs;
      sinceFeedMin = Math.max(0, Math.round((now - refTs) / 60000));
    }
  }

  // 2. Текущий сон или окно бодрствования + прогноз сна с учётом короткого предыдущего сна
  const sleepActive = Boolean(appState.timers?.sleep?.active && appState.timers.sleep.startTime);
  let activeSleepMin = 0;
  let wakeMin = null;
  let lastWakeStartTs = null;
  let adjustedWakeWindowMin = norms.wakeWindowMin;
  let shortNapAdjusted = false;
  let lastShortNapMin = 0;

  const lastSleep = sortedLogs.find(l => l.type === 'sleep');
  if (sleepActive) {
    activeSleepMin = Math.max(0, Math.round((now - appState.timers.sleep.startTime) / 60000));
  } else if (lastSleep) {
    const wakeStartTs = lastSleep.endTime || lastSleep.startTime;
    lastWakeStartTs = wakeStartTs;
    wakeMin = Math.max(0, Math.round((now - wakeStartTs) / 60000));

    const durMin = Number(lastSleep.durationMin) || Math.round(((lastSleep.endTime || wakeStartTs) - (lastSleep.startTime || wakeStartTs)) / 60000);
    const isDayNap = resolveSleepLogKind(lastSleep, lastSleep.startTime || wakeStartTs, lastSleep.endTime || wakeStartTs, appState) === 'day';

    if (isDayNap && durMin > 0 && durMin < norms.shortNapThresholdMin) {
      shortNapAdjusted = true;
      lastShortNapMin = durMin;
      adjustedWakeWindowMin = Math.max(30, norms.wakeWindowMin - norms.napShortenMin);
    }
  }

  // 2б. Последняя смена подгузника / горшок
  let sinceDiaperMin = null;
  let lastDiaperTs = null;
  const lastDiaper = sortedLogs.find(l => l.type === 'diaper_wet' || l.type === 'diaper_dirty');
  if (lastDiaper) {
    lastDiaperTs = lastDiaper.endTime || lastDiaper.startTime;
    sinceDiaperMin = Math.max(0, Math.round((now - lastDiaperTs) / 60000));
  }

  let countdownMin = null;
  let recommendedBedtimeTs = null;
  if (!sleepActive && wakeMin !== null) {
    countdownMin = adjustedWakeWindowMin - wakeMin;
    recommendedBedtimeTs = now + countdownMin * 60000;
  }

  // 3. Трекер перегула и «долга сна» за 3–7 дней
  const daysBreakdown = [];
  let totalActualSleepMin = 0;
  let totalTargetSleepMin = 0;
  let activeDaysCount = 0;
  let overfatigueCount = 0;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  for (let i = 6; i >= 0; i--) {
    const dayStart = todayStart.getTime() - i * 86400000;
    const dayEnd = dayStart + 86400000;
    const dObj = new Date(dayStart);
    const dateLabel = `${String(dObj.getDate()).padStart(2, '0')}.${String(dObj.getMonth() + 1).padStart(2, '0')}`;

    const daySleepIntervals = [];
    (appState.journalLogs || []).forEach(log => {
      if (log.type !== 'sleep') return;
      const s = Number(log.startTime) || 0;
      if (!s) return;
      const e = Math.max(s, Number(log.endTime) || (s + (Number(log.durationMin) || 0) * 60000));
      const overlapStart = Math.max(s, dayStart);
      const overlapEnd = Math.min(e, dayEnd);
      if (overlapEnd > overlapStart) {
        daySleepIntervals.push({ start: overlapStart, end: overlapEnd });
      }
    });

    daySleepIntervals.sort((a, b) => a.start - b.start || a.end - b.end);
    const mergedDaySleeps = [];
    for (const iv of daySleepIntervals) {
      if (mergedDaySleeps.length === 0 || iv.start > mergedDaySleeps[mergedDaySleeps.length - 1].end) {
        mergedDaySleeps.push({ start: iv.start, end: iv.end });
      } else if (iv.end > mergedDaySleeps[mergedDaySleeps.length - 1].end) {
        mergedDaySleeps[mergedDaySleeps.length - 1].end = iv.end;
      }
    }
    const daySleepMin = Math.round(mergedDaySleeps.reduce((acc, iv) => acc + (iv.end - iv.start), 0) / 60000);

    let dayOverfatigueCount = 0;
    for (let j = 1; j < mergedDaySleeps.length; j++) {
      const gapMin = Math.round((mergedDaySleeps[j].start - mergedDaySleeps[j - 1].end) / 60000);
      if (gapMin > norms.wakeWindowMin + 25 && gapMin < 600) {
        overfatigueCount++;
        dayOverfatigueCount++;
      }
    }

    const hasLogsThatDay = (appState.journalLogs || []).some(l => {
      const s = Number(l?.startTime) || 0;
      if (!s) return false;
      const e = Math.max(s, Number(l.endTime) || (s + (Number(l.durationMin) || 0) * 60000));
      return e > s ? (s < dayEnd && e > dayStart) : (s >= dayStart && s < dayEnd);
    });

    const isToday = i === 0;
    const includedInDebt = hasLogsThatDay && !isToday;

    if (includedInDebt) {
      activeDaysCount++;
      totalActualSleepMin += daySleepMin;
      totalTargetSleepMin += norms.dailySleepTargetMin;
    }

    daysBreakdown.push({
      dateLabel,
      sleepMin: daySleepMin,
      targetMin: norms.dailySleepTargetMin,
      hasData: hasLogsThatDay,
      isToday,
      includedInDebt,
      dayOverfatigueCount
    });
  }

  const sleepDebtMin = activeDaysCount >= 2 ? Math.max(0, Math.round(totalTargetSleepMin - totalActualSleepMin)) : 0;

  return {
    norms,
    nightSleepWindow: getNightSleepWindow(appState),
    sinceFeedMin,
    lastFeedTs,
    sleepActive,
    activeSleepMin,
    wakeMin,
    lastWakeStartTs,
    sinceDiaperMin,
    lastDiaperTs,
    adjustedWakeWindowMin,
    shortNapAdjusted,
    lastShortNapMin,
    countdownMin,
    recommendedBedtimeTs,
    activeDaysCount,
    totalActualSleepMin,
    totalTargetSleepMin,
    sleepDebtMin,
    overfatigueCount,
    daysBreakdown
  };
}

export function computeDayScheduleForecast(appState = store.appState, nowMs = Date.now()) {
  const win = getNightSleepWindow(appState);
  const age = calculateBabyAge(appState?.babyDob);
  const m = age.monthsFloat;

  let norms;
  if (m < 1) {
    norms = { feedIntervalMin: 150, wakeWindowMin: 50, shortNapThresholdMin: 35, napShortenMin: 15, typicalNapMin: 55 };
  } else if (m < 3) {
    norms = { feedIntervalMin: 180, wakeWindowMin: 75, shortNapThresholdMin: 40, napShortenMin: 15, typicalNapMin: 60 };
  } else if (m < 6) {
    norms = { feedIntervalMin: 210, wakeWindowMin: 115, shortNapThresholdMin: 45, napShortenMin: 20, typicalNapMin: 60 };
  } else if (m < 9) {
    norms = { feedIntervalMin: 240, wakeWindowMin: 165, shortNapThresholdMin: 45, napShortenMin: 20, typicalNapMin: 70 };
  } else if (m < 14) {
    norms = { feedIntervalMin: 240, wakeWindowMin: 210, shortNapThresholdMin: 50, napShortenMin: 20, typicalNapMin: 75 };
  } else if (m < 24) {
    norms = { feedIntervalMin: 270, wakeWindowMin: 300, shortNapThresholdMin: 60, napShortenMin: 20, typicalNapMin: 85 };
  } else {
    norms = { feedIntervalMin: 300, wakeWindowMin: 390, shortNapThresholdMin: 60, napShortenMin: 20, typicalNapMin: 80 };
  }

  const nowDate = new Date(nowMs);
  const curMinOfDay = nowDate.getHours() * 60 + nowDate.getMinutes();
  const dayMidnight = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0).getTime();

  // Целевое ближайшее время ночного отбоя (учитывает пользовательские границы ночи, включая отбой после полуночи)
  let tonightBedtimeMs = dayMidnight + win.startMin * 60000;
  if (win.startMin < 12 * 60 && curMinOfDay >= win.endMin) {
    tonightBedtimeMs += 86400000;
  } else if (tonightBedtimeMs <= nowMs - 45 * 60000) {
    tonightBedtimeMs += 86400000;
  }

  const sortedLogs = [...(appState?.journalLogs || [])].sort(
    (a, b) => (b.endTime || b.startTime || 0) - (a.endTime || a.startTime || 0)
  );

  // Вычисляем среднюю длительность дневных снов за последние 14 дней для более точного прогноза
  const twoWeeksAgo = nowMs - 14 * 86400000;
  const recentDayNapsMin = [];
  for (const l of sortedLogs) {
    if (!l || l.type !== 'sleep') continue;
    const s = Number(l.startTime) || 0;
    if (!s || s < twoWeeksAgo) continue;
    const e = Math.max(s, Number(l.endTime) || (s + (Number(l.durationMin) || 0) * 60000));
    const dur = Math.round((e - s) / 60000);
    if (dur < 15 || dur > 240) continue;
    if (resolveSleepLogKind(l, s, e, appState) === 'day') {
      recentDayNapsMin.push(dur);
    }
  }
  const avgNapMin = recentDayNapsMin.length >= 3
    ? Math.round(recentDayNapsMin.reduce((a, b) => a + b, 0) / recentDayNapsMin.length)
    : norms.typicalNapMin;

  const events = [];

  // 1. Сны до конца дня
  const sleepTimer = appState?.timers?.sleep;
  const sleepActive = Boolean(sleepTimer?.active && sleepTimer.startTime);
  const activeKind = sleepActive ? resolveActiveSleepTimerKind(sleepTimer, appState) : 'day';
  let cursorWakeMs = null;

  if (sleepActive) {
    if (activeKind === 'night') {
      events.push({
        kind: 'bedtime',
        timeMs: sleepTimer.startTime,
        endTimeMs: null,
        title: 'Ночной сон идёт',
        subtitle: `Подъём по графику около ${win.endClock}`,
        isLive: true
      });
    } else {
      const estEnd = Math.max(nowMs + 10 * 60000, sleepTimer.startTime + avgNapMin * 60000);
      events.push({
        kind: 'wake_up',
        timeMs: estEnd,
        endTimeMs: null,
        title: 'Пробуждение после сна',
        subtitle: `Ориентир длит. ~${avgNapMin} мин`,
        isLive: true
      });
      cursorWakeMs = estEnd;
    }
  } else {
    const lastSleep = sortedLogs.find(l => l && l.type === 'sleep');
    let firstWwMin = norms.wakeWindowMin;
    if (lastSleep) {
      const wakeTs = lastSleep.endTime || lastSleep.startTime;
      const lastDur = Number(lastSleep.durationMin) || Math.round(((lastSleep.endTime || wakeTs) - (lastSleep.startTime || wakeTs)) / 60000);
      const wasDay = resolveSleepLogKind(lastSleep, lastSleep.startTime || wakeTs, lastSleep.endTime || wakeTs, appState) === 'day';
      if (wasDay && lastDur > 0 && lastDur < norms.shortNapThresholdMin) {
        firstWwMin = Math.max(30, norms.wakeWindowMin - norms.napShortenMin);
      }
      cursorWakeMs = wakeTs;
    } else {
      cursorWakeMs = nowMs;
    }

    const firstNapStart = Math.max(nowMs, cursorWakeMs + firstWwMin * 60000);
    const minBufferBeforeBed = Math.max(55, Math.round(norms.wakeWindowMin * 0.65));

    let stepCursor = firstNapStart;
    let napIdx = 1;
    while (napIdx <= 4 && stepCursor + avgNapMin * 60000 + minBufferBeforeBed * 60000 <= tonightBedtimeMs) {
      const napEnd = stepCursor + avgNapMin * 60000;
      events.push({
        kind: 'nap',
        timeMs: stepCursor,
        endTimeMs: napEnd,
        title: napIdx === 1 ? 'Ближайший дневной сон' : `Дневной сон`,
        subtitle: `~${avgNapMin} мин • подъём ~${formatClockMinutes(new Date(napEnd).getHours() * 60 + new Date(napEnd).getMinutes())}`,
        isLive: false
      });
      stepCursor = napEnd + norms.wakeWindowMin * 60000;
      napIdx++;
    }
    cursorWakeMs = stepCursor - norms.wakeWindowMin * 60000;
  }

  // Если сейчас не идёт ночной сон — планируем дневные сны после текущего (если активен) и отбой на ночь
  if (sleepActive && activeKind === 'day' && cursorWakeMs) {
    const minBufferBeforeBed = Math.max(55, Math.round(norms.wakeWindowMin * 0.65));
    let stepCursor = cursorWakeMs + norms.wakeWindowMin * 60000;
    let napIdx = 1;
    while (napIdx <= 3 && stepCursor + avgNapMin * 60000 + minBufferBeforeBed * 60000 <= tonightBedtimeMs) {
      const napEnd = stepCursor + avgNapMin * 60000;
      events.push({
        kind: 'nap',
        timeMs: stepCursor,
        endTimeMs: napEnd,
        title: 'Следующий дневной сон',
        subtitle: `~${avgNapMin} мин`,
        isLive: false
      });
      stepCursor = napEnd + norms.wakeWindowMin * 60000;
      napIdx++;
    }
  }

  if (!(sleepActive && activeKind === 'night')) {
    const adjustedBedMs = tonightBedtimeMs;
    const ritualMs = adjustedBedMs - 25 * 60000;
    if (ritualMs > nowMs && ritualMs < adjustedBedMs) {
      events.push({
        kind: 'ritual',
        timeMs: ritualMs,
        endTimeMs: null,
        title: 'Спокойный ритуал перед сном',
        subtitle: 'Приглушить свет, купание',
        isLive: false
      });
    }
    events.push({
      kind: 'bedtime',
      timeMs: adjustedBedMs,
      endTimeMs: null,
      title: 'Укладывание на ночь',
      subtitle: `Ночь по графику ${win.label}`,
      isLive: false
    });
  }

  // 2. Предстоящие кормления до ночного сна (+1ч)
  const feedTimer = appState?.timers?.feeding;
  const feedActive = Boolean(feedTimer?.active && feedTimer.startTime);
  const lastFeedLog = sortedLogs.find(l => l && (l.type === 'feeding' || l.type === 'feeding_solids'));
  let nextFeedMs = null;

  if (feedActive) {
    nextFeedMs = feedTimer.startTime + norms.feedIntervalMin * 60000;
  } else if (lastFeedLog) {
    const refTs = lastFeedLog.endTime || lastFeedLog.startTime;
    nextFeedMs = Math.max(nowMs, refTs + norms.feedIntervalMin * 60000);
  }

  if (nextFeedMs) {
    let fCursor = nextFeedMs;
    let fCount = 0;
    const feedHorizonMs = tonightBedtimeMs + 45 * 60000;
    while (fCursor <= feedHorizonMs && fCount < 4) {
      events.push({
        kind: 'feeding',
        timeMs: fCursor,
        endTimeMs: null,
        title: fCount === 0 ? 'Ближайшее кормление' : 'Кормление',
        subtitle: `Интервал ~${Math.round(norms.feedIntervalMin / 60 * 10) / 10} ч`,
        isLive: false
      });
      fCursor += norms.feedIntervalMin * 60000;
      fCount++;
    }
  }

  events.sort((a, b) => a.timeMs - b.timeMs);

  return {
    events: events.slice(0, 10),
    bedtimeMs: tonightBedtimeMs,
    bedtimeClock: win.startClock,
    windowLabel: win.label,
    avgNapMin,
    feedIntervalMin: norms.feedIntervalMin,
    wakeWindowMin: norms.wakeWindowMin
  };
}
