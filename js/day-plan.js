// Умный персонализированный план дня:
// учитывает статистику малыша за 14 дней, события сегодняшнего дня, закон о тишине (будни / суббота / воскресенье и праздники),
// прогулки (совмещение со сном в шумное окно), купание и визиты к врачу.

import { DOCTOR_CHECKUPS_SCHEDULE } from './data.js';
import {
  store,
  calculateBabyAge,
  getNightSleepWindow,
  resolveSleepLogKind,
  resolveActiveSleepTimerKind,
  formatClockMinutes
} from './state.js';

// Официальные праздничные дни (ММ-ДД), когда шумные ремонтные работы запрещены
const PUBLIC_HOLIDAYS_MMDD = {
  '01-01': 'Новый год',
  '01-02': 'Новогодние каникулы',
  '01-03': 'Новогодние каникулы',
  '01-04': 'Новогодние каникулы',
  '01-05': 'Новогодние каникулы',
  '01-06': 'Новогодние каникулы',
  '01-07': 'Рождество Христово',
  '01-08': 'Новогодние каникулы',
  '02-23': 'День защитника Отечества',
  '03-08': 'Международный женский день',
  '05-01': 'Праздник Весны и Труда',
  '05-09': 'День Победы',
  '06-12': 'День России',
  '11-04': 'День народного единства'
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function roundTo5(val) {
  return Math.round(val / 5) * 5;
}

function pad2(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

function toDateIsoLocal(dateObj) {
  return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
}

function formatClockFromMs(ts) {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatMinHumanRu(minVal) {
  const m = Math.max(0, Math.round(minVal));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} мин`;
  if (rem === 0) return `${h} ч`;
  return `${h} ч ${rem} мин`;
}

function formatSignedMinRu(minVal) {
  const r = Math.round(minVal);
  if (Math.abs(r) < 5) return 'как обычно';
  const sign = r > 0 ? '+' : '−';
  return `${sign}${formatMinHumanRu(Math.abs(r))}`;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function parseLocalDateTimeMs(dateIso, timeStr = '10:00') {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}/.test(dateIso)) return 0;
  const [y, mo, d] = dateIso.slice(0, 10).split('-').map(Number);
  const m = String(timeStr || '10:00').match(/^(\d{1,2}):(\d{2})$/);
  const hh = m ? clamp(parseInt(m[1], 10), 0, 23) : 10;
  const mm = m ? clamp(parseInt(m[2], 10), 0, 59) : 0;
  return new Date(y, (mo || 1) - 1, d || 1, hh, mm, 0, 0).getTime();
}

function getMinutesOfDay(ts) {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

function getAgeNorms(monthsFloat) {
  const m = Math.max(0, Number(monthsFloat) || 0);
  if (m < 1) {
    return {
      feedIntervalMin: 150,
      wakeWindowMin: 50,
      shortNapThresholdMin: 35,
      napShortenMin: 15,
      typicalNapMin: 55,
      typicalWalkMin: 45,
      bedtimeBufferMin: 45,
      ageLabel: '0–1 мес.'
    };
  }
  if (m < 3) {
    return {
      feedIntervalMin: 180,
      wakeWindowMin: 75,
      shortNapThresholdMin: 40,
      napShortenMin: 15,
      typicalNapMin: 60,
      typicalWalkMin: 60,
      bedtimeBufferMin: 60,
      ageLabel: '1–3 мес.'
    };
  }
  if (m < 6) {
    return {
      feedIntervalMin: 210,
      wakeWindowMin: 115,
      shortNapThresholdMin: 45,
      napShortenMin: 20,
      typicalNapMin: 60,
      typicalWalkMin: 70,
      bedtimeBufferMin: 75,
      ageLabel: '3–6 мес.'
    };
  }
  if (m < 9) {
    return {
      feedIntervalMin: 240,
      wakeWindowMin: 165,
      shortNapThresholdMin: 45,
      napShortenMin: 20,
      typicalNapMin: 70,
      typicalWalkMin: 80,
      bedtimeBufferMin: 95,
      ageLabel: '6–9 мес.'
    };
  }
  if (m < 14) {
    return {
      feedIntervalMin: 240,
      wakeWindowMin: 210,
      shortNapThresholdMin: 50,
      napShortenMin: 20,
      typicalNapMin: 75,
      typicalWalkMin: 90,
      bedtimeBufferMin: 115,
      ageLabel: '9–14 мес.'
    };
  }
  if (m < 24) {
    return {
      feedIntervalMin: 270,
      wakeWindowMin: 300,
      shortNapThresholdMin: 60,
      napShortenMin: 20,
      typicalNapMin: 85,
      typicalWalkMin: 90,
      bedtimeBufferMin: 150,
      ageLabel: '1–2 года'
    };
  }
  return {
    feedIntervalMin: 300,
    wakeWindowMin: 390,
    shortNapThresholdMin: 60,
    napShortenMin: 20,
    typicalNapMin: 80,
    typicalWalkMin: 90,
    bedtimeBufferMin: 180,
    ageLabel: '2+ года'
  };
}

// Закон о тишине:
// - Будни: шуметь можно с 08:00 до 13:00 и с 15:00 до 20:00 (тихий час 13:00–15:00)
// - Суббота: шуметь можно с 12:00 до 13:00 и с 15:00 до 20:00 (утром до 12:00 и 13:00–15:00 тихо)
// - Воскресенье и праздники: шумные работы запрещены весь день
export function getQuietHoursScheduleForDate(dateObj = new Date()) {
  const mmdd = `${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
  const holidayName = PUBLIC_HOLIDAYS_MMDD[mmdd] || null;
  const dow = dateObj.getDay(); // 0 = Sun, 6 = Sat

  if (holidayName) {
    return {
      dayKind: 'holiday',
      holidayName,
      dayLabel: `Праздник (${holidayName})`,
      shortLabel: 'Праздник · тихо весь день',
      summary: 'В праздничный день шумные работы запрещены — можно спать дома в любое удобное время.',
      noisyWindows: [],
      quietHourWindow: null,
      allDayQuiet: true
    };
  }

  if (dow === 0) {
    return {
      dayKind: 'sunday',
      holidayName: null,
      dayLabel: 'Воскресенье',
      shortLabel: 'Воскресенье · тихо весь день',
      summary: 'В воскресенье шумные работы запрещены — прогулку не нужно подстраивать под ремонт.',
      noisyWindows: [],
      quietHourWindow: null,
      allDayQuiet: true
    };
  }

  if (dow === 6) {
    return {
      dayKind: 'saturday',
      holidayName: null,
      dayLabel: 'Суббота',
      shortLabel: 'Суббота · шум 12–13 и 15–20',
      summary: 'В субботу шуметь можно с 12:00 до 13:00 и с 15:00 до 20:00. До 12:00 и с 13:00 до 15:00 — тихо.',
      noisyWindows: [
        { startMin: 12 * 60, endMin: 13 * 60, label: '12:00–13:00' },
        { startMin: 15 * 60, endMin: 20 * 60, label: '15:00–20:00' }
      ],
      quietHourWindow: { startMin: 13 * 60, endMin: 15 * 60, label: '13:00–15:00' },
      allDayQuiet: false
    };
  }

  return {
    dayKind: 'weekday',
    holidayName: null,
    dayLabel: 'Будний день',
    shortLabel: 'Будни · шум 08–13 и 15–20',
    summary: 'В будни шуметь можно с 08:00 до 13:00 и с 15:00 до 20:00. Тихий час — с 13:00 до 15:00 (лучше спать дома).',
    noisyWindows: [
      { startMin: 8 * 60, endMin: 13 * 60, label: '08:00–13:00' },
      { startMin: 15 * 60, endMin: 20 * 60, label: '15:00–20:00' }
    ],
    quietHourWindow: { startMin: 13 * 60, endMin: 15 * 60, label: '13:00–15:00' },
    allDayQuiet: false
  };
}

function getIntervalOverlapMin(startA, endA, startB, endB) {
  return Math.max(0, Math.min(endA, endB) - Math.max(startA, startB));
}

function evaluateNoiseForInterval(startMs, endMs, quietHours, dayMidnightMs) {
  if (!quietHours || quietHours.allDayQuiet) {
    return {
      status: 'quiet_all_day',
      noisyOverlapMin: 0,
      quietHourOverlapMin: 0,
      windowLabel: 'весь день тихо'
    };
  }
  const sMin = (startMs - dayMidnightMs) / 60000;
  const eMin = Math.max(sMin + 1, (endMs - dayMidnightMs) / 60000);

  let noisyOverlapMin = 0;
  let matchedNoisyLabel = '';
  for (const w of quietHours.noisyWindows) {
    const ov = getIntervalOverlapMin(sMin, eMin, w.startMin, w.endMin);
    if (ov > noisyOverlapMin) {
      noisyOverlapMin = ov;
      matchedNoisyLabel = w.label;
    }
  }

  let quietHourOverlapMin = 0;
  if (quietHours.quietHourWindow) {
    quietHourOverlapMin = getIntervalOverlapMin(
      sMin,
      eMin,
      quietHours.quietHourWindow.startMin,
      quietHours.quietHourWindow.endMin
    );
  }

  const dur = Math.max(1, eMin - sMin);
  if (quietHourOverlapMin >= Math.min(25, dur * 0.45) && quietHourOverlapMin >= noisyOverlapMin) {
    return {
      status: 'quiet_hour',
      noisyOverlapMin: Math.round(noisyOverlapMin),
      quietHourOverlapMin: Math.round(quietHourOverlapMin),
      windowLabel: quietHours.quietHourWindow.label
    };
  }
  if (noisyOverlapMin >= Math.min(20, dur * 0.35)) {
    return {
      status: 'noisy',
      noisyOverlapMin: Math.round(noisyOverlapMin),
      quietHourOverlapMin: Math.round(quietHourOverlapMin),
      windowLabel: matchedNoisyLabel
    };
  }
  return {
    status: 'calm',
    noisyOverlapMin: Math.round(noisyOverlapMin),
    quietHourOverlapMin: Math.round(quietHourOverlapMin),
    windowLabel: quietHours.dayKind === 'saturday' && sMin < 12 * 60 ? 'до 12:00 (тихо)' : 'после 20:00 (тихо)'
  };
}

function getTodayDoctorVisits(appState, todayIso) {
  const visits = [];
  const checkupsMap = appState?.checkupsMap || {};
  for (const item of DOCTOR_CHECKUPS_SCHEDULE) {
    const rec = checkupsMap[item.id];
    if (!rec || rec.done || rec.scheduledDate !== todayIso) continue;
    const timeStr = rec.scheduledTime || '10:00';
    const startMs = parseLocalDateTimeMs(todayIso, timeStr);
    if (!startMs) continue;
    visits.push({
      id: `checkup_${item.id}`,
      rawId: item.id,
      kind: 'checkup',
      title: item.title,
      specialist: item.ageLabel || 'Педиатр / осмотр',
      clinic: rec.clinic || '',
      doctorName: rec.doctorName || '',
      questions: rec.questions || '',
      timeStr,
      startMs,
      busyStartMs: startMs - 40 * 60000,
      busyEndMs: startMs + 70 * 60000
    });
  }

  const customVisits = Array.isArray(appState?.customVisits) ? appState.customVisits : [];
  for (const v of customVisits) {
    if (!v || v.status === 'done' || v.date !== todayIso) continue;
    const timeStr = v.time || '10:00';
    const startMs = parseLocalDateTimeMs(todayIso, timeStr);
    if (!startMs) continue;
    visits.push({
      id: `visit_${v.id}`,
      rawId: v.id,
      kind: 'custom',
      title: v.title || v.specialist || 'Визит к врачу',
      specialist: v.specialist || 'Врач',
      clinic: v.clinic || '',
      doctorName: v.doctorName || '',
      questions: v.questions || '',
      timeStr,
      startMs,
      busyStartMs: startMs - 40 * 60000,
      busyEndMs: startMs + 70 * 60000
    });
  }

  visits.sort((a, b) => a.startMs - b.startMs);
  return visits;
}

export function computePersonalRhythmStats(appState, nowMs = Date.now(), norms = null, win = null) {
  const age = calculateBabyAge(appState?.babyDob);
  const ageNorms = norms || getAgeNorms(age.monthsFloat);
  const nightWin = win || getNightSleepWindow(appState);
  const logs = Array.isArray(appState?.journalLogs) ? appState.journalLogs : [];
  const twoWeeksAgo = nowMs - 14 * 86400000;

  const sleepRecords = [];
  const feedTimes = [];
  const walkDurs = [];
  const walkStartMins = [];
  const bathStartMins = [];
  const bathDayKeys = new Set();

  for (const l of logs) {
    if (!l || !l.startTime) continue;
    const s = Number(l.startTime) || 0;
    if (!s || s < twoWeeksAgo || s > nowMs + 60000) continue;
    const durMin = Math.max(0, Number(l.durationMin) || 0);
    const e = Math.max(s, Number(l.endTime) || (durMin > 0 ? s + durMin * 60000 : s));
    const computedDur = durMin > 0 ? durMin : Math.round((e - s) / 60000);

    if (l.type === 'sleep') {
      const kind = resolveSleepLogKind(l, s, e, appState);
      sleepRecords.push({ start: s, end: e, durMin: computedDur, kind });
    } else if (l.type === 'feeding' || l.type === 'feeding_solids') {
      feedTimes.push({ start: s, end: e });
    } else if (l.type === 'walk') {
      if (computedDur >= 15 && computedDur <= 240) {
        walkDurs.push(computedDur);
        const mod = getMinutesOfDay(s);
        if (mod >= 7 * 60 && mod <= 21 * 60) walkStartMins.push(mod);
      }
    } else if (l.type === 'bath') {
      const mod = getMinutesOfDay(s);
      if (mod >= 15 * 60 && mod <= 23 * 60 + 30) {
        bathStartMins.push(mod);
      }
      bathDayKeys.add(toDateIsoLocal(new Date(s)));
    }
  }

  // 1. Средняя длительность дневных снов
  const dayNapDurs = sleepRecords
    .filter(r => r.kind === 'day' && r.durMin >= 15 && r.durMin <= 240)
    .map(r => r.durMin);
  const shortNapCount = dayNapDurs.filter(d => d < ageNorms.shortNapThresholdMin).length;
  const shortNapSharePct = dayNapDurs.length > 0
    ? Math.round((shortNapCount / dayNapDurs.length) * 100)
    : null;

  let napDurMin = ageNorms.typicalNapMin;
  let napDurSource = 'age_norm';
  if (dayNapDurs.length >= 4) {
    napDurMin = clamp(roundTo5(median(dayNapDurs)), 25, 165);
    napDurSource = 'personal';
  } else if (dayNapDurs.length >= 2) {
    const med = median(dayNapDurs);
    napDurMin = clamp(roundTo5(med * 0.65 + ageNorms.typicalNapMin * 0.35), 25, 165);
    napDurSource = 'blended';
  }

  // 2. Среднее утреннее пробуждение (по окончанию ночного сна)
  const morningWakeMins = [];
  for (const r of sleepRecords) {
    if (r.kind !== 'night' || r.durMin < 180) continue;
    const mod = getMinutesOfDay(r.end);
    if (mod >= 4 * 60 && mod <= 12 * 60 + 30) {
      morningWakeMins.push(mod);
    }
  }
  const avgWakeTimeMin = morningWakeMins.length >= 2
    ? clamp(roundTo5(median(morningWakeMins)), 4 * 60, 12 * 60 + 30)
    : nightWin.endMin;
  const wakeTimeSource = morningWakeMins.length >= 2 ? 'personal' : 'schedule';

  // 3. Среднее окно бодрствования днём (между последовательными снами)
  const sortedSleeps = [...sleepRecords].sort((a, b) => a.start - b.start);
  const wakeWindows = [];
  for (let i = 1; i < sortedSleeps.length; i++) {
    const prev = sortedSleeps[i - 1];
    const curr = sortedSleeps[i];
    if (curr.kind !== 'day') continue;
    const gapMin = Math.round((curr.start - prev.end) / 60000);
    const minOk = Math.max(25, Math.round(ageNorms.wakeWindowMin * 0.5));
    const maxOk = Math.min(540, Math.round(ageNorms.wakeWindowMin * 1.65));
    if (gapMin >= minOk && gapMin <= maxOk) {
      wakeWindows.push(gapMin);
    }
  }
  let wakeWindowMin = ageNorms.wakeWindowMin;
  let wakeWindowSource = 'age_norm';
  if (wakeWindows.length >= 5) {
    wakeWindowMin = clamp(roundTo5(median(wakeWindows)), 35, 450);
    wakeWindowSource = 'personal';
  } else if (wakeWindows.length >= 3) {
    const med = median(wakeWindows);
    wakeWindowMin = clamp(roundTo5(med * 0.7 + ageNorms.wakeWindowMin * 0.3), 35, 450);
    wakeWindowSource = 'blended';
  }

  // 4. Средний интервал между дневными кормлениями
  const sortedFeeds = [...feedTimes].sort((a, b) => a.start - b.start);
  const feedGaps = [];
  for (let i = 1; i < sortedFeeds.length; i++) {
    const gapMin = Math.round((sortedFeeds[i].start - sortedFeeds[i - 1].start) / 60000);
    const mod = getMinutesOfDay(sortedFeeds[i].start);
    if (mod >= 7 * 60 && mod <= 23 * 60 && gapMin >= 65 && gapMin <= 360) {
      feedGaps.push(gapMin);
    }
  }
  let feedIntervalMin = ageNorms.feedIntervalMin;
  let feedIntervalSource = 'age_norm';
  if (feedGaps.length >= 5) {
    feedIntervalMin = clamp(roundTo5(median(feedGaps)), 90, 330);
    feedIntervalSource = 'personal';
  } else if (feedGaps.length >= 3) {
    const med = median(feedGaps);
    feedIntervalMin = clamp(roundTo5(med * 0.65 + ageNorms.feedIntervalMin * 0.35), 90, 330);
    feedIntervalSource = 'blended';
  }

  // 5. Прогулки
  const avgWalkMin = walkDurs.length >= 2
    ? clamp(roundTo5(median(walkDurs)), 30, 150)
    : ageNorms.typicalWalkMin;
  const typicalWalkStartMin = walkStartMins.length >= 2
    ? roundTo5(median(walkStartMins))
    : null;

  // 6. Купание
  const typicalBathStartMin = bathStartMins.length >= 2
    ? roundTo5(median(bathStartMins))
    : null;

  return {
    ageNorms,
    napDurMin,
    napDurSource,
    napSamplesCount: dayNapDurs.length,
    shortNapSharePct,
    avgWakeTimeMin,
    wakeTimeSource,
    wakeSamplesCount: morningWakeMins.length,
    wakeWindowMin,
    wakeWindowSource,
    wakeWindowSamplesCount: wakeWindows.length,
    feedIntervalMin,
    feedIntervalSource,
    feedSamplesCount: feedGaps.length,
    avgWalkMin,
    walkSamplesCount: walkDurs.length,
    typicalWalkStartMin,
    typicalBathStartMin,
    bathSamplesCount: bathStartMins.length,
    bathDaysCount14d: bathDayKeys.size
  };
}

function formatSourceTag(source, count, unitLabel) {
  if (source === 'personal') return `ваша статистика за 14 дн. (${count} ${unitLabel})`;
  if (source === 'blended') return `смесь: ${count} ${unitLabel} + возрастная норма`;
  return 'возрастная норма (пока мало записей)';
}

function collidesWithVisit(startMs, endMs, visits) {
  for (const v of visits) {
    if (getIntervalOverlapMin(startMs, endMs, v.busyStartMs, v.busyEndMs) > 0) {
      return v;
    }
  }
  return null;
}

export function computeDayScheduleForecast(appState = store.appState, nowMs = Date.now()) {
  const win = getNightSleepWindow(appState);
  const age = calculateBabyAge(appState?.babyDob);
  const norms = getAgeNorms(age.monthsFloat);
  const personal = computePersonalRhythmStats(appState, nowMs, norms, win);

  const nowDate = new Date(nowMs);
  const todayIso = toDateIsoLocal(nowDate);
  const curMinOfDay = nowDate.getHours() * 60 + nowDate.getMinutes();
  const dayMidnightMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0).getTime();

  const quietHours = getQuietHoursScheduleForDate(nowDate);
  const doctorVisits = getTodayDoctorVisits(appState, todayIso);
  const hasDoctorVisitToday = doctorVisits.length > 0;

  // Целевое время ночного отбоя (учитывает пользовательские границы ночи, включая отбой после полуночи)
  let tonightBedtimeMs = dayMidnightMs + win.startMin * 60000;
  if (win.startMin < 12 * 60 && curMinOfDay >= win.endMin) {
    tonightBedtimeMs += 86400000;
  } else if (tonightBedtimeMs <= nowMs - 45 * 60000) {
    tonightBedtimeMs += 86400000;
  }

  const allLogs = Array.isArray(appState?.journalLogs) ? appState.journalLogs : [];
  const sortedLogs = [...allLogs].sort(
    (a, b) => (Number(b?.endTime) || Number(b?.startTime) || 0) - (Number(a?.endTime) || Number(a?.startTime) || 0)
  );
  const todayLogs = sortedLogs.filter(l => {
    if (!l || !l.startTime) return false;
    const s = Number(l.startTime) || 0;
    const e = Number(l.endTime) || s;
    return e >= dayMidnightMs && s < dayMidnightMs + 86400000;
  });

  // Считаем сегодняшние факты
  const todayWalkLogs = todayLogs.filter(l => l.type === 'walk');
  const todayWalkTotalMin = todayWalkLogs.reduce((acc, l) => {
    const s = Number(l.startTime) || 0;
    const e = Number(l.endTime) || (s + (Number(l.durationMin) || 0) * 60000);
    return acc + Math.max(0, Number(l.durationMin) || Math.round((e - s) / 60000));
  }, 0);
  const walkTimer = appState?.timers?.walk;
  const walkActive = Boolean(walkTimer?.active && walkTimer.startTime);

  const todayBathLog = todayLogs.find(l => l.type === 'bath') || null;
  const todayDayNaps = todayLogs.filter(l => {
    if (l.type !== 'sleep') return false;
    const s = Number(l.startTime) || 0;
    const e = Number(l.endTime) || (s + (Number(l.durationMin) || 0) * 60000);
    return resolveSleepLogKind(l, s, e, appState) === 'day';
  });

  // Утреннее пробуждение сегодня (конец ночного сна, завершившегося сегодня между 04:00 и 13:00)
  let todayMorningWakeMs = null;
  for (const l of sortedLogs) {
    if (!l || l.type !== 'sleep') continue;
    const s = Number(l.startTime) || 0;
    const e = Number(l.endTime) || (s + (Number(l.durationMin) || 0) * 60000);
    const dur = e > s ? Math.round((e - s) / 60000) : (Number(l.durationMin) || 0);
    if (dur < 180) continue;
    if (resolveSleepLogKind(l, s, e, appState) !== 'night') continue;
    if (e >= dayMidnightMs + 4 * 3600000 && e <= dayMidnightMs + 13 * 3600000) {
      todayMorningWakeMs = e;
      break;
    }
  }
  const wakeShiftMin = todayMorningWakeMs
    ? Math.round(getMinutesOfDay(todayMorningWakeMs) - personal.avgWakeTimeMin)
    : 0;
  const wakeShiftLabel = todayMorningWakeMs && Math.abs(wakeShiftMin) >= 15
    ? `Пробуждение ${formatClockFromMs(todayMorningWakeMs)} (${formatSignedMinRu(wakeShiftMin)} к обычному ${formatClockMinutes(personal.avgWakeTimeMin)})`
    : null;

  const avgNapMin = personal.napDurMin;
  const wakeWindowMin = personal.wakeWindowMin;
  const feedIntervalMin = personal.feedIntervalMin;

  const events = [];

  // 0. Визиты к врачу сегодня (добавляем на таймлайн)
  for (const v of doctorVisits) {
    const isPast = v.busyEndMs < nowMs - 15 * 60000;
    if (isPast) continue;
    events.push({
      id: `plan_${v.id}`,
      kind: 'doctor',
      status: v.startMs <= nowMs && v.busyEndMs >= nowMs ? 'live' : 'planned',
      timeMs: v.startMs,
      endTimeMs: v.startMs + 45 * 60000,
      title: v.title,
      shortLabel: 'Врач',
      subtitle: `${v.specialist}${v.clinic ? ` • ${v.clinic}` : ''}`,
      badgeText: 'Сборы за 40 мин',
      reasonSummary: `Занято примерно ${formatClockFromMs(v.busyStartMs)}–${formatClockFromMs(v.busyEndMs)} (с дорогой)`,
      isLive: v.startMs <= nowMs && v.busyEndMs >= nowMs,
      details: {
        headline: `Приём к врачу в ${v.timeStr} влияет на весь остальной план дня`,
        causalChain: [
          `Выход из дома и дорога займут время ориентировочно с ${formatClockFromMs(v.busyStartMs)} до ${formatClockFromMs(v.busyEndMs)}.`,
          'Сны и кормления, попадающие в этот промежуток, сдвигаются, чтобы малыш не был голодным или сонным в кабинете.',
          'Отдельную прогулку в этот день план отменяет — поездка в клинику уже даёт достаточно впечатлений и свежего воздуха.'
        ],
        calculationRows: [
          { label: 'Время приёма', value: v.timeStr, source: 'раздел «Здоровье»' },
          { label: 'Окно с дорогой', value: `${formatClockFromMs(v.busyStartMs)}–${formatClockFromMs(v.busyEndMs)}`, source: '−40 мин сборы / +70 мин приём' },
          ...(v.doctorName ? [{ label: 'Врач', value: v.doctorName, source: 'запись на приём' }] : []),
          ...(v.clinic ? [{ label: 'Клиника', value: v.clinic, source: 'запись на приём' }] : [])
        ],
        quietHoursNote: null,
        doctorNote: v.questions ? `Вопросы врачу: ${v.questions}` : 'Возьмите с собой перекус/бутылочку, запасной подгузник и любимую спокойную игрушку.',
        tips: [
          'Покормите малыша заранее — за 30–40 минут до выхода из дома.',
          'Если по дороге малыш уснёт в коляске или автокресле, не будите его резко: засчитайте это как дневной сон.'
        ],
        action: { type: 'open_doctors', label: 'Открыть календарь врачей' }
      }
    });
  }

  // 1. Дневные сны до конца дня (считаем ДО кормлений, чтобы кормление никогда не попадало внутрь сна)
  const sleepTimer = appState?.timers?.sleep;
  const sleepActive = Boolean(sleepTimer?.active && sleepTimer.startTime);
  const activeKind = sleepActive ? resolveActiveSleepTimerKind(sleepTimer, appState) : 'day';
  const plannedNaps = [];
  const sleepBlocks = []; // все интервалы сна (активный дневной + плановые), куда нельзя ставить кормление и купание
  let activeWakeEstMs = null;
  let cursorWakeMs = null;
  let lastSleepReason = '';

  if (sleepActive) {
    if (activeKind === 'night') {
      events.push({
        id: 'plan_night_active',
        kind: 'bedtime',
        status: 'live',
        timeMs: sleepTimer.startTime,
        endTimeMs: null,
        title: 'Ночной сон идёт',
        shortLabel: 'Ночной сон',
        subtitle: `Подъём по графику около ${win.endClock}`,
        badgeText: 'Сейчас спит',
        reasonSummary: `Ночное окно по вашим настройкам: ${win.label}`,
        isLive: true,
        details: {
          headline: `Ночной сон начался в ${formatClockFromMs(sleepTimer.startTime)}`,
          causalChain: [
            `Сейчас активен таймер ночного сна.`,
            `Ориентир утреннего пробуждения — около ${win.endClock} (по вашим настройкам ночи ${win.label}).`,
            'Плановые дневные кормления во время ночного сна не ставятся — ночные кормления отмечаются по факту.'
          ],
          calculationRows: [
            { label: 'Начало ночи', value: formatClockFromMs(sleepTimer.startTime), source: 'активный таймер' },
            { label: 'Обычный подъём', value: formatClockMinutes(personal.avgWakeTimeMin), source: formatSourceTag(personal.wakeTimeSource, personal.wakeSamplesCount, 'утро') },
            { label: 'Настроенная ночь', value: win.label, source: 'профиль' }
          ],
          quietHoursNote: quietHours.summary,
          doctorNote: null,
          tips: ['Ночные пробуждения на кормление можно отмечать прямо в ночном режиме с мягким ночником.'],
          action: null
        }
      });
    } else {
      const estEnd = Math.max(nowMs + 10 * 60000, sleepTimer.startTime + avgNapMin * 60000);
      activeWakeEstMs = estEnd;
      sleepBlocks.push({ startMs: sleepTimer.startTime, endMs: estEnd, isLive: true, nap: null });
      events.push({
        id: 'plan_wake_live',
        kind: 'wake_up',
        status: 'live',
        timeMs: estEnd,
        endTimeMs: null,
        title: 'Ожидаемое пробуждение',
        shortLabel: 'Пробужд.',
        subtitle: `Ориентир длит. ~${avgNapMin} мин`,
        badgeText: 'Сейчас спит',
        reasonSummary: `Начался в ${formatClockFromMs(sleepTimer.startTime)} • ср. сон ${avgNapMin} мин`,
        isLive: true,
        details: {
          headline: `Малыш спит — ожидаемый подъём около ${formatClockFromMs(estEnd)}`,
          causalChain: [
            `Сон начался в ${formatClockFromMs(sleepTimer.startTime)}.`,
            `При вашей обычной длительности дневного сна (${avgNapMin} мин) пробуждение ожидается около ${formatClockFromMs(estEnd)}.`,
            'Ближайшее кормление и дела поставлены строго после пробуждения, чтобы не будить малыша.'
          ],
          calculationRows: [
            { label: 'Начало сна', value: formatClockFromMs(sleepTimer.startTime), source: 'активный таймер' },
            { label: 'Обычная длительность', value: `${avgNapMin} мин`, source: formatSourceTag(personal.napDurSource, personal.napSamplesCount, 'снов') }
          ],
          quietHoursNote: quietHours.summary,
          doctorNote: null,
          tips: ['Если малыш проснётся короче обычного (< 40 мин), следующее окно бодрствования сократится автоматически.'],
          action: null
        }
      });
      cursorWakeMs = estEnd;
      lastSleepReason = `После пробуждения от текущего сна (~${formatClockFromMs(estEnd)})`;
    }
  } else {
    const lastSleep = sortedLogs.find(l => l && l.type === 'sleep');
    let firstWwMin = wakeWindowMin;
    if (lastSleep) {
      const s = Number(lastSleep.startTime) || 0;
      const wakeTs = Number(lastSleep.endTime) || s;
      const lastDur = Number(lastSleep.durationMin) || Math.round((wakeTs - s) / 60000);
      const wasDay = resolveSleepLogKind(lastSleep, s, wakeTs, appState) === 'day';
      if (wasDay && lastDur > 0 && lastDur < norms.shortNapThresholdMin) {
        firstWwMin = Math.max(30, wakeWindowMin - norms.napShortenMin);
        lastSleepReason = `Прошлый сон был коротким (${lastDur} мин < ${norms.shortNapThresholdMin} мин), поэтому ВБ сокращено на ${norms.napShortenMin} мин — до ${formatMinHumanRu(firstWwMin)}.`;
      } else if (!wasDay) {
        lastSleepReason = `Утреннее пробуждение в ${formatClockFromMs(wakeTs)}` + (wakeShiftMin >= 15 ? ` (на ${formatMinHumanRu(wakeShiftMin)} позже обычного ${formatClockMinutes(personal.avgWakeTimeMin)})` : wakeShiftMin <= -15 ? ` (на ${formatMinHumanRu(Math.abs(wakeShiftMin))} раньше обычного ${formatClockMinutes(personal.avgWakeTimeMin)})` : '') + '.';
      } else {
        lastSleepReason = `Предыдущий сон завершился в ${formatClockFromMs(wakeTs)} (${lastDur} мин).`;
      }
      cursorWakeMs = wakeTs;
    } else {
      cursorWakeMs = nowMs;
      lastSleepReason = 'Записей сна сегодня пока нет — старт расчёта от текущего времени.';
    }

    const minBufferBeforeBed = Math.max(55, Math.round(wakeWindowMin * 0.65));
    let stepCursor = Math.max(nowMs, cursorWakeMs + firstWwMin * 60000);
    let napIdx = 1;

    while (napIdx <= 4 && stepCursor + avgNapMin * 60000 + minBufferBeforeBed * 60000 <= tonightBedtimeMs) {
      let napStart = stepCursor;
      let napEnd = napStart + avgNapMin * 60000;
      let doctorNote = null;
      let napStatus = 'planned';

      const hitVisit = collidesWithVisit(napStart, napEnd, doctorVisits);
      if (hitVisit) {
        // Если сон попадает на визит — пробуем сдвинуть до него или сразу после
        const tryBefore = hitVisit.busyStartMs - avgNapMin * 60000;
        if (tryBefore >= nowMs + 10 * 60000 && tryBefore >= cursorWakeMs + Math.round(wakeWindowMin * 0.72) * 60000) {
          napStart = tryBefore;
          napEnd = napStart + avgNapMin * 60000;
          napStatus = 'adjusted';
          doctorNote = `Сдвинут раньше, чтобы успеть поспать до визита к врачу (${hitVisit.timeStr}).`;
        } else {
          napStart = hitVisit.busyEndMs + 10 * 60000;
          napEnd = napStart + avgNapMin * 60000;
          if (napEnd + minBufferBeforeBed * 60000 > tonightBedtimeMs) {
            break;
          }
          napStatus = 'adjusted';
          doctorNote = `Сдвинут на после приёма у врача (${hitVisit.timeStr}) — следите за признаками усталости.`;
        }
      }

      const noiseEval = evaluateNoiseForInterval(napStart, napEnd, quietHours, dayMidnightMs);
      let noiseBadge = '';
      let noiseText = quietHours.summary;
      if (noiseEval.status === 'quiet_hour') {
        noiseBadge = 'Тихий час дома';
        noiseText = `Попадает в тихий час (${noiseEval.windowLabel}) — дома должно быть тихо, удобно укладывать в кроватке.`;
      } else if (noiseEval.status === 'noisy') {
        noiseBadge = 'Шумное окно';
        noiseText = `Попадает в разрешённое для шума окно (${noiseEval.windowLabel}). Этот сон удобно совместить с прогулкой в коляске или включить белый шум.`;
      }

      const napTitle = napIdx === 1 ? 'Ближайший дневной сон' : `Дневной сон №${todayDayNaps.length + napIdx}`;
      const causal = [
        napIdx === 1 ? lastSleepReason : `Расчёт от конца прошлого сна (${formatClockFromMs(plannedNaps[plannedNaps.length - 1].endTimeMs)}) + ВБ ${formatMinHumanRu(wakeWindowMin)}.`,
        ...(napIdx === 1 && wakeShiftLabel && wakeShiftMin >= 15 ? ['Из-за позднего старта дня этот сон тоже сместился позже обычного.'] : []),
        ...(doctorNote ? [doctorNote] : []),
        ...(noiseEval.status === 'noisy' || noiseEval.status === 'quiet_hour' ? [noiseText] : [])
      ];

      const napObj = {
        id: `plan_nap_${napIdx}`,
        kind: 'nap',
        status: napStatus,
        timeMs: napStart,
        endTimeMs: napEnd,
        title: napTitle,
        shortLabel: 'Сон',
        subtitle: `~${avgNapMin} мин • подъём ~${formatClockFromMs(napEnd)}`,
        badgeText: doctorNote ? 'Под врача' : (noiseBadge || ''),
        reasonSummary: doctorNote || (noiseEval.status === 'quiet_hour' ? 'В тихий час — спокойно спать дома' : noiseEval.status === 'noisy' ? 'Шумное окно — можно в коляске' : `ВБ ~${formatMinHumanRu(napIdx === 1 ? firstWwMin : wakeWindowMin)}`),
        isLive: false,
        noiseEval,
        details: {
          headline: `${napTitle}: ${formatClockFromMs(napStart)}–${formatClockFromMs(napEnd)} (~${avgNapMin} мин)`,
          causalChain: causal,
          calculationRows: [
            { label: 'Окно бодрствования', value: formatMinHumanRu(napIdx === 1 ? firstWwMin : wakeWindowMin), source: formatSourceTag(personal.wakeWindowSource, personal.wakeWindowSamplesCount, 'интерв.') },
            { label: 'Обычная длит. сна', value: `${avgNapMin} мин`, source: formatSourceTag(personal.napDurSource, personal.napSamplesCount, 'снов') },
            ...(personal.shortNapSharePct !== null ? [{ label: 'Доля коротких снов', value: `${personal.shortNapSharePct}%`, source: 'за последние 14 дн.' }] : []),
            { label: 'Возрастная норма ВБ', value: formatMinHumanRu(norms.wakeWindowMin), source: `возраст ${norms.ageLabel}` }
          ],
          quietHoursNote: noiseText,
          doctorNote,
          tips: [
            noiseEval.status === 'noisy'
              ? 'Начните спокойные сборы за 15–20 минут до времени сна, чтобы малыш уснул до пика перегула.'
              : 'За 10–15 минут приглушите свет и уберите активные игры — в тишине дома малыш легче пройдёт фазу сна.'
          ],
          action: { type: 'start_sleep', label: 'Начать сон сейчас' }
        }
      };

      plannedNaps.push(napObj);
      sleepBlocks.push({ startMs: napStart, endMs: napEnd, isLive: false, nap: napObj });
      events.push(napObj);
      stepCursor = napEnd + wakeWindowMin * 60000;
      napIdx++;
    }
  }

  // Если сейчас идёт дневной сон — добавляем следующие сны после пробуждения
  if (sleepActive && activeKind === 'day' && cursorWakeMs) {
    const minBufferBeforeBed = Math.max(55, Math.round(wakeWindowMin * 0.65));
    let stepCursor = cursorWakeMs + wakeWindowMin * 60000;
    let napIdx = 1;
    while (napIdx <= 3 && stepCursor + avgNapMin * 60000 + minBufferBeforeBed * 60000 <= tonightBedtimeMs) {
      let napStart = stepCursor;
      let napEnd = napStart + avgNapMin * 60000;
      let doctorNote = null;
      const hitVisit = collidesWithVisit(napStart, napEnd, doctorVisits);
      if (hitVisit) {
        napStart = hitVisit.busyEndMs + 10 * 60000;
        napEnd = napStart + avgNapMin * 60000;
        if (napEnd + minBufferBeforeBed * 60000 > tonightBedtimeMs) break;
        doctorNote = `Сдвинут на после приёма у врача (${hitVisit.timeStr}).`;
      }
      const noiseEval = evaluateNoiseForInterval(napStart, napEnd, quietHours, dayMidnightMs);
      const napObj = {
        id: `plan_nap_after_${napIdx}`,
        kind: 'nap',
        status: doctorNote ? 'adjusted' : 'planned',
        timeMs: napStart,
        endTimeMs: napEnd,
        title: 'Следующий дневной сон',
        shortLabel: 'Сон',
        subtitle: `~${avgNapMin} мин • подъём ~${formatClockFromMs(napEnd)}`,
        badgeText: doctorNote ? 'Под врача' : (noiseEval.status === 'quiet_hour' ? 'Тихий час дома' : noiseEval.status === 'noisy' ? 'Шумное окно' : ''),
        reasonSummary: doctorNote || (noiseEval.status === 'quiet_hour' ? 'В тихий час — спать дома' : noiseEval.status === 'noisy' ? 'Шумное окно — можно в коляске' : `ВБ ~${formatMinHumanRu(wakeWindowMin)}`),
        isLive: false,
        noiseEval,
        details: {
          headline: `Следующий сон: ${formatClockFromMs(napStart)}–${formatClockFromMs(napEnd)}`,
          causalChain: [
            lastSleepReason,
            `Плюс ваше обычное окно бодрствования ${formatMinHumanRu(wakeWindowMin)}.`,
            ...(doctorNote ? [doctorNote] : [])
          ],
          calculationRows: [
            { label: 'Окно бодрствования', value: formatMinHumanRu(wakeWindowMin), source: formatSourceTag(personal.wakeWindowSource, personal.wakeWindowSamplesCount, 'интерв.') },
            { label: 'Длительность сна', value: `${avgNapMin} мин`, source: formatSourceTag(personal.napDurSource, personal.napSamplesCount, 'снов') }
          ],
          quietHoursNote: quietHours.summary,
          doctorNote,
          tips: ['Подстраивайте точное время по первым признакам усталости (зевота, потирание глаз, затихание).'],
          action: null
        }
      };
      plannedNaps.push(napObj);
      sleepBlocks.push({ startMs: napStart, endMs: napEnd, isLive: false, nap: napObj });
      events.push(napObj);
      stepCursor = napEnd + wakeWindowMin * 60000;
      napIdx++;
    }
  }

  // 2. Кормления до конца дня (не ставим кормление внутрь активного или планового сна и визита к врачу!)
  const feedTimer = appState?.timers?.feeding;
  const feedActive = Boolean(feedTimer?.active && feedTimer.startTime);
  const lastFeedLog = sortedLogs.find(l => l && (l.type === 'feeding' || l.type === 'feeding_solids'));
  let nextFeedMs = null;
  let feedAnchorNote = '';

  if (!(sleepActive && activeKind === 'night')) {
    if (feedActive) {
      nextFeedMs = feedTimer.startTime + feedIntervalMin * 60000;
      feedAnchorNote = `Кормление идёт сейчас (началось в ${formatClockFromMs(feedTimer.startTime)}), следующее отсчитано от него.`;
    } else if (lastFeedLog) {
      const refTs = Number(lastFeedLog.endTime) || Number(lastFeedLog.startTime);
      const rawNext = refTs + feedIntervalMin * 60000;
      nextFeedMs = Math.max(nowMs, rawNext);
      feedAnchorNote = `Последнее кормление было в ${formatClockFromMs(refTs)}.`;
      if (wakeShiftLabel && wakeShiftMin >= 15) {
        feedAnchorNote += ` Из-за позднего пробуждения (${formatClockFromMs(todayMorningWakeMs)}) весь график кормлений сдвинулся примерно на ${formatSignedMinRu(wakeShiftMin)}.`;
      }
    } else if (todayMorningWakeMs) {
      nextFeedMs = Math.max(nowMs, todayMorningWakeMs + 20 * 60000);
      feedAnchorNote = `Сегодня кормлений ещё не отмечено — ставим ориентир после пробуждения (${formatClockFromMs(todayMorningWakeMs)}).`;
    }
  }

  const plannedFeeds = [];
  if (nextFeedMs) {
    let fCursor = nextFeedMs;
    let fCount = 0;
    const feedHorizonMs = tonightBedtimeMs + 30 * 60000;
    while (fCursor <= feedHorizonMs && fCount < 5) {
      let adjustedFeedMs = fCursor;
      let feedDoctorNote = null;
      let feedSleepNote = null;
      let feedBadge = '';
      let feedStatus = 'planned';
      const prevFeedEndMs = plannedFeeds.length > 0 ? plannedFeeds[plannedFeeds.length - 1].endTimeMs : 0;

      // До 2 проходов разрешения конфликтов (сон ↔ врач), чтобы сдвиг не привёл к новому пересечению
      for (let pass = 0; pass < 2; pass++) {
        const hitVisit = collidesWithVisit(adjustedFeedMs - 10 * 60000, adjustedFeedMs + 20 * 60000, doctorVisits);
        if (hitVisit) {
          const beforeVisitMs = hitVisit.busyStartMs - 15 * 60000;
          const hitsSleepBefore = sleepBlocks.some(b => getIntervalOverlapMin(beforeVisitMs, beforeVisitMs + 20 * 60000, b.startMs, b.endMs) > 0);
          if (beforeVisitMs >= Math.max(nowMs + 10 * 60000, prevFeedEndMs + 40 * 60000) && !hitsSleepBefore) {
            adjustedFeedMs = beforeVisitMs;
            feedStatus = 'adjusted';
            feedDoctorNote = `Сдвинуто раньше, чтобы спокойно покормить до выхода к врачу (${hitVisit.timeStr}).`;
            feedBadge = 'Под врача';
          } else {
            adjustedFeedMs = hitVisit.busyEndMs + 10 * 60000;
            feedStatus = 'adjusted';
            feedDoctorNote = `Сдвинуто сразу после возвращения от врача (${hitVisit.timeStr}).`;
            feedBadge = 'Под врача';
          }
        }

        // Проверяем пересечение с активным дневным сном или плановым сном
        // (кормление в середине/конце сна или за < 5 мин до пробуждения разбудит малыша!)
        const hitSleep = sleepBlocks.find(b => adjustedFeedMs < b.endMs + 5 * 60000 && adjustedFeedMs + 20 * 60000 > b.startMs);
        if (hitSleep) {
          if (hitSleep.isLive) {
            adjustedFeedMs = hitSleep.endMs + 5 * 60000;
            feedStatus = 'adjusted';
            feedSleepNote = `По расчёту кормление попадало на текущий сон — сдвинуто на после ожидаемого пробуждения (${formatClockFromMs(hitSleep.endMs)}), чтобы не будить малыша.`;
            feedBadge = feedDoctorNote ? 'Под врача · после сна' : 'После сна';
          } else {
            const tryBeforeNapMs = hitSleep.startMs - 20 * 60000;
            const nearStart = adjustedFeedMs <= hitSleep.startMs + 15 * 60000;
            const canBefore = nearStart
              && tryBeforeNapMs >= Math.max(nowMs + 5 * 60000, prevFeedEndMs + 45 * 60000)
              && !collidesWithVisit(tryBeforeNapMs - 5 * 60000, tryBeforeNapMs + 20 * 60000, doctorVisits);
            if (canBefore) {
              adjustedFeedMs = tryBeforeNapMs;
              feedStatus = 'adjusted';
              feedSleepNote = `Сдвинуто немного раньше (${formatClockFromMs(adjustedFeedMs)}), чтобы спокойно покормить до дневного сна (${formatClockFromMs(hitSleep.startMs)}).`;
              feedBadge = feedDoctorNote ? 'Под врача · до сна' : 'До сна';
            } else {
              adjustedFeedMs = hitSleep.endMs + 5 * 60000;
              feedStatus = 'adjusted';
              feedSleepNote = `Сдвинуто на после дневного сна (${formatClockFromMs(hitSleep.endMs)}), чтобы кормление не попало на время сна и не разбудило малыша.`;
              feedBadge = feedDoctorNote ? 'Под врача · после сна' : 'После сна';
            }
          }
        }
      }

      // Если после сдвига кормление уехало далеко за ночной отбой — не добавляем
      if (adjustedFeedMs > feedHorizonMs) {
        break;
      }

      // Дополнительная страховка: если сейчас идёт дневной сон, ни одно кормление не раньше ожидаемого пробуждения + 5 мин
      if (activeWakeEstMs && adjustedFeedMs < activeWakeEstMs + 5 * 60000) {
        adjustedFeedMs = activeWakeEstMs + 5 * 60000;
        feedStatus = 'adjusted';
        if (!feedSleepNote) {
          feedSleepNote = `Поставлено после ожидаемого пробуждения (${formatClockFromMs(activeWakeEstMs)}), чтобы не будить малыша.`;
        }
        if (!feedBadge) feedBadge = 'После сна';
      }

      const feedEv = {
        id: `plan_feed_${fCount}`,
        kind: 'feeding',
        status: feedStatus,
        timeMs: adjustedFeedMs,
        endTimeMs: adjustedFeedMs + 20 * 60000,
        title: fCount === 0 ? 'Ближайшее кормление' : 'Кормление',
        shortLabel: 'Кормление',
        subtitle: `Интервал ~${formatMinHumanRu(feedIntervalMin)}`,
        badgeText: feedBadge || (fCount === 0 && wakeShiftMin >= 15 ? `Сдвиг ${formatSignedMinRu(wakeShiftMin)}` : ''),
        reasonSummary: feedSleepNote || feedDoctorNote || (fCount === 0 ? feedAnchorNote : `Через ${formatMinHumanRu(feedIntervalMin)} после предыдущего`),
        isLive: false,
        details: {
          headline: `${fCount === 0 ? 'Ближайшее кормление' : 'Следующее кормление'} около ${formatClockFromMs(adjustedFeedMs)}`,
          causalChain: [
            fCount === 0 ? feedAnchorNote : `Расчёт от предыдущего планового кормления в ${formatClockFromMs(plannedFeeds[fCount - 1].timeMs)} + интервал ${formatMinHumanRu(feedIntervalMin)}.`,
            ...(wakeShiftLabel && fCount === 0 ? [wakeShiftLabel] : []),
            ...(feedDoctorNote ? [feedDoctorNote] : []),
            ...(feedSleepNote ? [feedSleepNote] : [])
          ],
          calculationRows: [
            { label: 'Интервал кормлений', value: formatMinHumanRu(feedIntervalMin), source: formatSourceTag(personal.feedIntervalSource, personal.feedSamplesCount, 'интерв.') },
            ...(lastFeedLog ? [{ label: 'Последнее кормление', value: formatClockFromMs(Number(lastFeedLog.endTime) || Number(lastFeedLog.startTime)), source: 'журнал' }] : []),
            { label: 'Ориентир по возрасту', value: formatMinHumanRu(norms.feedIntervalMin), source: `возраст ${norms.ageLabel}` }
          ],
          quietHoursNote: null,
          doctorNote: feedDoctorNote,
          tips: [
            'Ориентируйтесь прежде всего на сигналы голода малыша — план служит мягким ориентиром.',
            'Перед выходом на прогулку или сном лучше кормить спокойно за 15–25 минут до сборов.'
          ],
          action: { type: 'start_feed', label: 'Открыть таймер кормления' }
        }
      };
      plannedFeeds.push(feedEv);
      events.push(feedEv);
      fCursor = adjustedFeedMs + feedIntervalMin * 60000;
      fCount++;
    }
  }

  // 3. ПРОГУЛКА (умное планирование по закону о тишине, совмещению со сном и визитам к врачу)
  const isBeforeEvening = !(sleepActive && activeKind === 'night') && nowMs < tonightBedtimeMs - 70 * 60000;
  if (walkActive) {
    const estWalkEnd = Math.max(nowMs + 10 * 60000, walkTimer.startTime + personal.avgWalkMin * 60000);
    events.push({
      id: 'plan_walk_live',
      kind: 'walk',
      status: 'live',
      timeMs: walkTimer.startTime,
      endTimeMs: estWalkEnd,
      title: 'Прогулка идёт',
      shortLabel: 'Прогулка',
      subtitle: `Возвращение ~${formatClockFromMs(estWalkEnd)}`,
      badgeText: 'Сейчас гуляете',
      reasonSummary: `Ср. длительность прогулки: ${personal.avgWalkMin} мин`,
      isLive: true,
      details: {
        headline: `Прогулка идёт с ${formatClockFromMs(walkTimer.startTime)}`,
        causalChain: [
          `Ориентир возвращения — около ${formatClockFromMs(estWalkEnd)} (ваша средняя длительность прогулки ${personal.avgWalkMin} мин).`
        ],
        calculationRows: [
          { label: 'Начало прогулки', value: formatClockFromMs(walkTimer.startTime), source: 'активный таймер' },
          { label: 'Средняя длительность', value: `${personal.avgWalkMin} мин`, source: personal.walkSamplesCount >= 2 ? `по ${personal.walkSamplesCount} прогулкам` : 'возрастная норма' }
        ],
        quietHoursNote: quietHours.summary,
        doctorNote: null,
        tips: ['После возвращения с улицы удобно спокойно помыть руки/лицо и предложить воду или кормление.'],
        action: null
      }
    });
  } else if (todayWalkLogs.length > 0 && todayWalkTotalMin >= 25) {
    const lastWalk = todayWalkLogs[0];
    events.push({
      id: 'plan_walk_done',
      kind: 'walk',
      status: 'done',
      timeMs: Number(lastWalk.startTime) || nowMs,
      endTimeMs: Number(lastWalk.endTime) || null,
      title: 'Прогулка уже была',
      shortLabel: 'Прогулка ✓',
      subtitle: `Сегодня ${todayWalkTotalMin} мин на улице`,
      badgeText: 'Выполнено',
      reasonSummary: `Свежий воздух на сегодня уже есть (${todayWalkLogs.length} вых.)`,
      isLive: false,
      details: {
        headline: `Сегодня уже погуляли ${todayWalkTotalMin} мин`,
        causalChain: [
          `В журнале отмечена прогулка (${todayWalkLogs.length} шт., суммарно ${todayWalkTotalMin} мин).`,
          hasDoctorVisitToday
            ? 'Повторную прогулку сегодня лучше не добавлять, чтобы не было перегула.'
            : (quietHours.allDayQuiet
                ? 'Сегодня тихий день — вторую прогулку можно добавить только по желанию и погоде.'
                : 'Если дома станет шумно в окно ' + quietHours.noisyWindows.map(w => w.label).join(' или ') + ', можно выйти на короткую вторую прогулку.')
        ],
        calculationRows: [
          { label: 'Гуляли сегодня', value: `${todayWalkTotalMin} мин`, source: 'журнал' },
          { label: 'Обычная длительность', value: `${personal.avgWalkMin} мин`, source: personal.walkSamplesCount >= 2 ? `по ${personal.walkSamplesCount} прогулкам` : 'возрастная норма' }
        ],
        quietHoursNote: quietHours.summary,
        doctorNote: hasDoctorVisitToday ? `Сегодня ещё запланирован визит к врачу (${doctorVisits[0].timeStr}).` : null,
        tips: ['Короткая вечерняя прогулка должна завершаться минимум за 45–60 минут до купания и ночного сна.'],
        action: null
      }
    });
  } else if (hasDoctorVisitToday) {
    // В день визита к врачу прогулку отменяем, чтобы не перегулять
    const v = doctorVisits[0];
    events.push({
      id: 'plan_walk_cancelled',
      kind: 'walk',
      status: 'cancelled_doctor',
      timeMs: v.startMs,
      endTimeMs: null,
      title: 'Прогулка отменена на сегодня',
      shortLabel: 'Без прогулки',
      subtitle: `Из-за визита к врачу (${v.timeStr})`,
      badgeText: 'Отменена · врач',
      reasonSummary: 'Поездка к врачу заменяет выход, чтобы не перегулять',
      isLive: false,
      details: {
        headline: 'Отдельную прогулку сегодня лучше отменить',
        causalChain: [
          `На сегодня запланирован визит к врачу: «${v.title}» в ${v.timeStr}.`,
          `Дорога, сборы и сам приём (примерно ${formatClockFromMs(v.busyStartMs)}–${formatClockFromMs(v.busyEndMs)}) уже дают малышу ощутимую нагрузку и свежий воздух.`,
          'Если добавить сверху полноценную прогулку, велик риск перегула, капризов вечером и сбоя ночного сна.'
        ],
        calculationRows: [
          { label: 'Визит к врачу', value: v.timeStr, source: 'раздел «Здоровье»' },
          { label: 'Занятое окно', value: `${formatClockFromMs(v.busyStartMs)}–${formatClockFromMs(v.busyEndMs)}`, source: 'сборы + приём + дорога' },
          { label: 'Закон о тишине', value: quietHours.shortLabel, source: quietHours.dayLabel }
        ],
        quietHoursNote: quietHours.allDayQuiet
          ? quietHours.summary
          : `${quietHours.summary} Если в шумное окно станет некомфортно дома, вместо прогулки лучше включить белый шум или проветрить комнату.`,
        doctorNote: `Если до клиники можно дойти пешком с коляской, используйте дорогу как спокойную прогулку (${Math.min(40, personal.avgWalkMin)} мин).`,
        tips: [
          'Сделайте остаток дня спокойным: больше объятий, тихие игры и привычный ритуал перед сном.',
          'Если малыш перевозбудился после поликлиники, уложите на ночь на 20–30 минут раньше обычного.'
        ],
        action: { type: 'open_doctors', label: 'Открыть запись к врачу' }
      }
    });
  } else if (isBeforeEvening) {
    // Подбираем оптимальный слот прогулки среди предстоящих снов и комфортных окон бодрствования
    const walkDur = personal.avgWalkMin;
    const latestWalkEndMs = Math.min(tonightBedtimeMs - 70 * 60000, dayMidnightMs + 20 * 3600000);
    const candidates = [];

    // Кандидаты A: совместить с дневным сном (выйти за 15 мин до сна)
    for (const nap of plannedNaps) {
      const start = Math.max(nowMs + 10 * 60000, nap.timeMs - 15 * 60000);
      const end = Math.min(Math.max(nap.endTimeMs, start + walkDur * 60000), nap.endTimeMs + 10 * 60000);
      if (start >= latestWalkEndMs - 25 * 60000 || end - start < 25 * 60000) continue;

      const noise = evaluateNoiseForInterval(nap.timeMs, nap.endTimeMs, quietHours, dayMidnightMs);
      let score = 55; // базовый бонус за удобное совмещение со сном
      if (!quietHours.allDayQuiet) {
        if (noise.status === 'noisy') score += 45; // отлично: спим на улице, пока дома может быть шумно!
        if (noise.status === 'quiet_hour') score -= 45; // в тихий час лучше спать дома
        if (noise.status === 'calm') score -= 10;
      } else {
        // В воскресенье и праздники предпочитаем дневной свет (11:00–16:30)
        const hf = new Date(start).getHours();
        if (hf >= 11 && hf <= 16) score += 20;
      }

      if (personal.typicalWalkStartMin !== null) {
        const diff = Math.abs(getMinutesOfDay(start) - personal.typicalWalkStartMin);
        if (diff <= 60) score += 12;
      }

      // Проверяем близость кормления перед прогулкой
      const feedBefore = plannedFeeds.find(f => f.timeMs >= start - 45 * 60000 && f.timeMs <= start + 15 * 60000);
      if (feedBefore) score += 5;

      candidates.push({
        mode: 'with_nap',
        startMs: start,
        endMs: end,
        nap,
        noise,
        score,
        feedBefore
      });
    }

    // Кандидаты B: прогулка во время бодрствования в шумном окне (если все сны попадают в тихий час или снов больше нет)
    const fallbackAwakeStarts = [];
    if (!quietHours.allDayQuiet) {
      for (const w of quietHours.noisyWindows) {
        const wStart = dayMidnightMs + w.startMin * 60000;
        const wEnd = dayMidnightMs + w.endMin * 60000;
        const candStart = Math.max(nowMs + 10 * 60000, wStart + 5 * 60000);
        if (candStart + 35 * 60000 <= Math.min(wEnd, latestWalkEndMs)) {
          fallbackAwakeStarts.push({ start: candStart, wLabel: w.label });
        }
      }
    } else {
      const noonCand = Math.max(nowMs + 10 * 60000, dayMidnightMs + 11.5 * 3600000);
      if (noonCand + 40 * 60000 <= latestWalkEndMs) {
        fallbackAwakeStarts.push({ start: noonCand, wLabel: 'тихий день' });
      }
    }

    for (const fa of fallbackAwakeStarts) {
      const end = Math.min(latestWalkEndMs, fa.start + walkDur * 60000);
      if (end - fa.start < 30 * 60000) continue;
      const overlapsNap = plannedNaps.some(n => getIntervalOverlapMin(fa.start, end, n.timeMs, n.endTimeMs) >= 20);
      if (overlapsNap) continue;
      const noise = evaluateNoiseForInterval(fa.start, end, quietHours, dayMidnightMs);
      let score = 38;
      if (!quietHours.allDayQuiet && noise.status === 'noisy') score += 28;
      if (!quietHours.allDayQuiet && noise.status === 'quiet_hour') score -= 35;
      candidates.push({
        mode: 'awake',
        startMs: fa.start,
        endMs: end,
        nap: null,
        noise,
        score,
        feedBefore: plannedFeeds.find(f => f.timeMs >= fa.start - 45 * 60000 && f.timeMs <= fa.start + 15 * 60000) || null
      });
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score || a.startMs - b.startMs);
      const best = candidates[0];
      const quietHourSkippedNap = !quietHours.allDayQuiet
        ? plannedNaps.find(n => n.noiseEval?.status === 'quiet_hour')
        : null;

      const causalChain = [];
      if (wakeShiftLabel && wakeShiftMin >= 15) {
        causalChain.push(`Сегодня пробуждение было позже обычного (${formatClockFromMs(todayMorningWakeMs)}, ${formatSignedMinRu(wakeShiftMin)} к среднему ${formatClockMinutes(personal.avgWakeTimeMin)}).`);
      } else if (todayMorningWakeMs) {
        causalChain.push(`Утреннее пробуждение было в ${formatClockFromMs(todayMorningWakeMs)}.`);
      }

      if (best.feedBefore) {
        causalChain.push(`Ближайшее кормление выпадает на ~${formatClockFromMs(best.feedBefore.timeMs)} — удобно покормить перед сборами.`);
      } else if (plannedFeeds.length > 0) {
        causalChain.push(`Ориентир кормления: ~${formatClockFromMs(plannedFeeds[0].timeMs)}.`);
      }

      if (best.mode === 'with_nap' && best.nap) {
        causalChain.push(`Дневной сон выпадает на ${formatClockFromMs(best.nap.timeMs)}–${formatClockFromMs(best.nap.endTimeMs)} — прогулку лучше совместить со сном в коляске (выйти за 15 мин до сна).`);
      } else {
        causalChain.push(`Свободное окно бодрствования для прогулки: ${formatClockFromMs(best.startMs)}–${formatClockFromMs(best.endMs)}.`);
      }

      let quietHoursNote = quietHours.summary;
      if (!quietHours.allDayQuiet && best.noise.status === 'noisy') {
        quietHoursNote = `По закону о тишине (${quietHours.dayLabel}) с ${best.noise.windowLabel} соседи могут шуметь — поэтому прогулку поставили именно на это окно, чтобы малыш спокойно побыл на улице.`;
        causalChain.push(quietHoursNote);
      } else if (quietHours.allDayQuiet) {
        quietHoursNote = `${quietHours.dayLabel}: шумные работы запрещены весь день — прогулка выбрана просто по самому удобному сну и времени дня.`;
        causalChain.push(quietHoursNote);
      } else if (best.noise.status === 'quiet_hour') {
        quietHoursNote = `Других удобных окон сегодня не осталось — прогулка частично задевает тихий час (${best.noise.windowLabel}). При желании можно остаться дома на сон.`;
      }

      if (quietHourSkippedNap && best.mode === 'with_nap' && best.nap.id !== quietHourSkippedNap.id) {
        causalChain.push(`Сон в ${formatClockFromMs(quietHourSkippedNap.timeMs)} попадает в тихий час (13:00–15:00) — его лучше оставить дома в тишине.`);
      }

      const walkBadge = best.mode === 'with_nap'
        ? (best.noise.status === 'noisy' ? 'Со сном · шумное окно' : 'Совместить со сном')
        : (best.noise.status === 'noisy' ? 'Шумное окно' : 'На бодрствовании');

      const walkHeadline = best.mode === 'with_nap' && wakeShiftMin >= 15
        ? `Прогулка сдвинута на ${formatClockFromMs(best.startMs)} — лучше совместить со сном`
        : best.mode === 'with_nap'
          ? `Прогулка в ${formatClockFromMs(best.startMs)}–${formatClockFromMs(best.endMs)} вместе со сном`
          : `Прогулка на бодрствовании в ${formatClockFromMs(best.startMs)}–${formatClockFromMs(best.endMs)}`;

      const shortReason = best.mode === 'with_nap' && best.noise.status === 'noisy'
        ? `Шумно ${best.noise.windowLabel} — спим на улице`
        : best.mode === 'with_nap'
          ? `Выход за 15 мин до сна (${formatClockFromMs(best.nap.timeMs)})`
          : quietHours.allDayQuiet
            ? 'Тихий день — комфортное окно'
            : `Выход в шумное окно (${best.noise.windowLabel})`;

      events.push({
        id: 'plan_walk_best',
        kind: 'walk',
        status: wakeShiftMin >= 15 ? 'adjusted' : 'planned',
        timeMs: best.startMs,
        endTimeMs: best.endMs,
        title: best.mode === 'with_nap' ? 'Прогулка + сон в коляске' : 'Прогулка на улице',
        shortLabel: 'Прогулка',
        subtitle: `~${Math.round((best.endMs - best.startMs) / 60000)} мин • до ${formatClockFromMs(best.endMs)}`,
        badgeText: walkBadge,
        reasonSummary: shortReason,
        isLive: false,
        details: {
          headline: walkHeadline,
          causalChain,
          calculationRows: [
            { label: 'Закон о тишине', value: quietHours.shortLabel, source: quietHours.dayLabel },
            { label: 'Длительность прогулки', value: `~${Math.round((best.endMs - best.startMs) / 60000)} мин`, source: personal.walkSamplesCount >= 2 ? `среднее по ${personal.walkSamplesCount} прог.` : `возрастная норма (${norms.ageLabel})` },
            ...(personal.typicalWalkStartMin !== null ? [{ label: 'Обычно гуляете около', value: formatClockMinutes(personal.typicalWalkStartMin), source: 'ваши прошлые прогулки' }] : []),
            ...(best.nap ? [{ label: 'Связанный сон', value: `${formatClockFromMs(best.nap.timeMs)}–${formatClockFromMs(best.nap.endTimeMs)}`, source: 'план снов' }] : [])
          ],
          quietHoursNote,
          doctorNote: null,
          tips: [
            best.mode === 'with_nap'
              ? 'Оденьте малыша чуть теплее для сна в коляске (проверьте вкладку «Советы → Одежда и погода»).'
              : 'Если на прогулке малыш неожиданно задремал, не будите резко — просто скорректируйте следующий сон.',
            'После возвращения сделайте 10–15 минут спокойной разминки и проверьте подгузник.'
          ],
          action: { type: 'start_walk', label: 'Начать прогулку сейчас' }
        }
      });
    }
  }

  // 4. КУПАНИЕ И ВЕЧЕРНИЙ РИТУАЛ + ОТБОЙ (с реалистичным запасом времени: 25 мин купание + мин. 5 мин до ритуала)
  if (!(sleepActive && activeKind === 'night')) {
    const BATH_DURATION_MIN = 25;
    const MIN_BATH_TO_RITUAL_GAP_MIN = 5;
    const MIN_BATH_LEAD_BEFORE_RITUAL_MIN = BATH_DURATION_MIN + MIN_BATH_TO_RITUAL_GAP_MIN; // 30 мин
    const DEFAULT_RITUAL_DURATION_MIN = 25;
    const MIN_RITUAL_DURATION_MIN = 15;

    let ritualMs = tonightBedtimeMs - DEFAULT_RITUAL_DURATION_MIN * 60000;
    const latestBathStartBeforeRitualMs = ritualMs - MIN_BATH_LEAD_BEFORE_RITUAL_MIN * 60000; // за 55 мин до отбоя
    let scheduledBathEndMs = null;

    if (todayBathLog) {
      events.push({
        id: 'plan_bath_done',
        kind: 'bath',
        status: 'done',
        timeMs: Number(todayBathLog.startTime) || nowMs,
        endTimeMs: null,
        title: 'Купание уже было',
        shortLabel: 'Купание ✓',
        subtitle: `В ${formatClockFromMs(Number(todayBathLog.startTime) || nowMs)}`,
        badgeText: 'Выполнено',
        reasonSummary: 'Вечерняя процедура уже отмечена в журнале',
        isLive: false,
        details: {
          headline: `Купание сегодня уже проведено в ${formatClockFromMs(Number(todayBathLog.startTime) || nowMs)}`,
          causalChain: ['Перед ночным сном достаточно спокойного умывания, смены подгузника и приглушённого света.'],
          calculationRows: [
            { label: 'Время купания', value: formatClockFromMs(Number(todayBathLog.startTime) || nowMs), source: 'журнал' }
          ],
          quietHoursNote: null,
          doctorNote: null,
          tips: ['После тёплой ванны кожа хорошо впитывает увлажняющий крем/эмолент.'],
          action: null
        }
      });
    } else if (nowMs <= tonightBedtimeMs - 30 * 60000) {
      let bathStartMs = tonightBedtimeMs - 60 * 60000; // напр., 20:00 при отбое 21:00
      let bathSourceNote = `За 1 час до ночного отбоя (${win.startClock}): ~${BATH_DURATION_MIN} мин на купание, вытирание и крем, затем спокойный ритуал перед сном.`;
      let bathClampedNote = null;

      if (personal.typicalBathStartMin !== null) {
        const personalBathMs = dayMidnightMs + personal.typicalBathStartMin * 60000;
        if (personalBathMs >= tonightBedtimeMs - 110 * 60000 && personalBathMs <= latestBathStartBeforeRitualMs && personalBathMs > nowMs - 10 * 60000) {
          bathStartMs = personalBathMs;
          bathSourceNote = `По вашей привычке за последние 14 дней (обычно около ${formatClockMinutes(personal.typicalBathStartMin)}, отмечено ${personal.bathDaysCount14d} дн.).`;
        } else if (personalBathMs > latestBathStartBeforeRitualMs && personalBathMs <= tonightBedtimeMs - 30 * 60000) {
          bathStartMs = Math.max(nowMs, latestBathStartBeforeRitualMs);
          bathSourceNote = `Обычно купаете около ${formatClockMinutes(personal.typicalBathStartMin)}, но сегодня начало сдвинуто пораньше, чтобы хватило времени и на купание (${BATH_DURATION_MIN} мин), и на спокойный ритуал перед отбоем (${win.startClock}).`;
          bathClampedNote = `Чтобы успеть без спешки до ритуала (${formatClockFromMs(ritualMs)})`;
        }
      }

      // Не ставим купание поверх активного или планового сна
      let bathSleepNote = null;
      const bathHitSleep = sleepBlocks.find(b => bathStartMs < b.endMs + 5 * 60000 && bathStartMs + BATH_DURATION_MIN * 60000 > b.startMs);
      if (bathHitSleep) {
        const afterNapMs = bathHitSleep.endMs + 5 * 60000;
        if (afterNapMs <= tonightBedtimeMs - 30 * 60000) {
          bathStartMs = afterNapMs;
          bathSleepNote = `Сдвинуто на после сна (~${formatClockFromMs(bathHitSleep.endMs)}), чтобы не будить малыша.`;
        }
      }

      // Проверяем близость к вечернему кормлению (лучше не купать сразу после плотного кормления)
      let bathFeedNote = null;
      const nearbyFeed = plannedFeeds.find(f => f.timeMs >= bathStartMs - 20 * 60000 && f.timeMs <= bathStartMs + BATH_DURATION_MIN * 60000);
      if (nearbyFeed) {
        const shiftedAfterFeed = nearbyFeed.timeMs + 30 * 60000;
        const shiftedBeforeFeed = nearbyFeed.timeMs - (BATH_DURATION_MIN + 5) * 60000;
        if (shiftedAfterFeed <= latestBathStartBeforeRitualMs) {
          bathStartMs = shiftedAfterFeed;
          bathFeedNote = `Сдвинуто на 30 минут после кормления (${formatClockFromMs(nearbyFeed.timeMs)}), чтобы малышу было комфортно в воде и оставалось время на ритуал.`;
        } else if (shiftedBeforeFeed >= Math.max(nowMs, (activeWakeEstMs || 0) + 5 * 60000)) {
          bathStartMs = shiftedBeforeFeed;
          bathFeedNote = `Поставлено до вечернего кормления (~${formatClockFromMs(nearbyFeed.timeMs)}): сначала спокойное купание, затем пижама и кормление на ночь.`;
        } else {
          bathFeedNote = `Кормление близко (~${formatClockFromMs(nearbyFeed.timeMs)}) — лучше сначала спокойно искупать, а потом покормить на ночь.`;
        }
      }

      // Проверяем пересечение с поздним визитом к врачу
      let bathDoctorNote = null;
      const hitVisit = collidesWithVisit(bathStartMs, bathStartMs + BATH_DURATION_MIN * 60000, doctorVisits);
      if (hitVisit) {
        bathDoctorNote = `Совпадает с визитом к врачу (${hitVisit.timeStr}) — сегодня можно заменить ванну быстрым тёплым подмыванием.`;
      }

      const actualBathStartMs = Math.max(nowMs, bathStartMs);
      if (actualBathStartMs <= tonightBedtimeMs - 30 * 60000) {
        const actualBathEndMs = actualBathStartMs + BATH_DURATION_MIN * 60000;
        scheduledBathEndMs = actualBathEndMs;

        // Гарантируем, что спокойный ритуал никогда не начинается через 5 минут после старта купания
        const minRitualStartAfterBathMs = actualBathEndMs + MIN_BATH_TO_RITUAL_GAP_MIN * 60000;
        if (ritualMs < minRitualStartAfterBathMs) {
          ritualMs = minRitualStartAfterBathMs;
        }
        const mergesWithRitual = tonightBedtimeMs - ritualMs < MIN_RITUAL_DURATION_MIN * 60000;

        events.push({
          id: 'plan_bath',
          kind: 'bath',
          status: bathFeedNote || bathDoctorNote || bathSleepNote || bathClampedNote || mergesWithRitual ? 'adjusted' : 'planned',
          timeMs: actualBathStartMs,
          endTimeMs: actualBathEndMs,
          title: mergesWithRitual ? 'Купание и переход ко сну' : 'Купание перед сном',
          shortLabel: 'Купание',
          subtitle: `~${BATH_DURATION_MIN} мин • до ${formatClockFromMs(actualBathEndMs)}`,
          badgeText: bathDoctorNote ? 'Можно пропустить' : mergesWithRitual ? 'Вместо ритуала' : (bathFeedNote ? 'С учётом еды' : 'Вечерний ритуал'),
          reasonSummary: bathDoctorNote || bathSleepNote || (mergesWithRitual ? `Переходит сразу в укладывание к ${win.startClock}` : bathClampedNote || (bathFeedNote ? 'С учётом вечернего кормления' : `За ${Math.max(30, Math.round((tonightBedtimeMs - actualBathStartMs) / 60000))} мин до отбоя (~${BATH_DURATION_MIN} мин)`)),
          isLive: false,
          details: {
            headline: `Купание: ${formatClockFromMs(actualBathStartMs)}–${formatClockFromMs(actualBathEndMs)} (~${BATH_DURATION_MIN} мин)`,
            causalChain: [
              bathSourceNote,
              ...(bathSleepNote ? [bathSleepNote] : []),
              ...(bathFeedNote ? [bathFeedNote] : []),
              ...(bathDoctorNote ? [bathDoctorNote] : []),
              mergesWithRitual
                ? `До ночного отбоя (${win.startClock}) остаётся немного времени, поэтому после купания (~${formatClockFromMs(actualBathEndMs)}) сразу переходите к пижаме, кормлению и сну — отдельный ритуал не дублируется.`
                : `На купание, вытирание и переодевание заложено ${BATH_DURATION_MIN} мин — спокойный ритуал начнётся только после завершения (${formatClockFromMs(ritualMs)}).`
            ],
            calculationRows: [
              { label: 'Отбой на ночь', value: win.startClock, source: 'ваши настройки ночи' },
              { label: 'Время на купание', value: `~${BATH_DURATION_MIN} мин`, source: 'ванна + вытирание + крем' },
              { label: 'Привычное время', value: personal.typicalBathStartMin !== null ? formatClockMinutes(personal.typicalBathStartMin) : 'не накоплено', source: personal.bathSamplesCount >= 2 ? `${personal.bathSamplesCount} купаний за 14 дн.` : 'ориентир −60 мин до сна' },
              ...(nearbyFeed ? [{ label: 'Ближайшее кормление', value: formatClockFromMs(nearbyFeed.timeMs), source: 'план кормлений' }] : [])
            ],
            quietHoursNote: null,
            doctorNote: bathDoctorNote,
            tips: [
              'Оптимальная температура воды 36–37 °C — перед сном лучше спокойное купание без бурных брызг.',
              'Если малыш очень устал или плохо себя чувствует после врача, купание спокойно можно пропустить.'
            ],
            action: { type: 'log_bath', label: 'Отметить купание' }
          }
        });
      }
    }

    const ritualDurationMin = Math.round((tonightBedtimeMs - ritualMs) / 60000);
    if (ritualMs > nowMs && ritualDurationMin >= MIN_RITUAL_DURATION_MIN) {
      events.push({
        id: 'plan_ritual',
        kind: 'ritual',
        status: 'planned',
        timeMs: ritualMs,
        endTimeMs: tonightBedtimeMs,
        title: 'Спокойный ритуал перед сном',
        shortLabel: 'Ритуал',
        subtitle: `~${ritualDurationMin} мин • приглушить свет, тихие игры`,
        badgeText: '',
        reasonSummary: scheduledBathEndMs
          ? `После купания (~${formatClockFromMs(scheduledBathEndMs)}), за ${ritualDurationMin} мин до сна`
          : `За ${ritualDurationMin} мин до ночного отбоя (${win.startClock})`,
        isLive: false,
        details: {
          headline: `С ${formatClockFromMs(ritualMs)} пора замедляться к ночному сну`,
          causalChain: [
            `Ваше настроенное начало ночного сна: ${win.startClock}.`,
            ...(scheduledBathEndMs ? [`Старт поставлен после завершения купания (~${formatClockFromMs(scheduledBathEndMs)}), чтобы всё шло спокойно и без спешки.`] : []),
            'Повторяющаяся цепочка (приглушённый свет → пижама → кормление/колыбельная) помогает мозгу малыша легче перейти в сон.'
          ],
          calculationRows: [
            { label: 'Длительность ритуала', value: `${ritualDurationMin} мин`, source: 'рекомендация консультантов по сну' },
            ...(scheduledBathEndMs ? [{ label: 'Окончание купания', value: formatClockFromMs(scheduledBathEndMs), source: 'план купания (+25 мин)' }] : []),
            { label: 'Начало ночи', value: win.startClock, source: 'ваши настройки' }
          ],
          quietHoursNote: quietHours.allDayQuiet ? null : 'После 20:00 шуметь по закону нельзя — самое спокойное время для засыпания.',
          doctorNote: null,
          tips: ['Включите ночной режим приложения с тёплым красным/янтарным светом, чтобы не сбивать выработку мелатонина.'],
          action: { type: 'open_night_mode', label: 'Открыть ночной режим' }
        }
      });
    }

    const lastPlannedNap = plannedNaps[plannedNaps.length - 1];
    const eveningWakeMin = lastPlannedNap
      ? Math.round((tonightBedtimeMs - lastPlannedNap.endTimeMs) / 60000)
      : null;

    events.push({
      id: 'plan_bedtime',
      kind: 'bedtime',
      status: 'planned',
      timeMs: tonightBedtimeMs,
      endTimeMs: null,
      title: 'Укладывание на ночь',
      shortLabel: 'На ночь',
      subtitle: `Ночь по графику ${win.label}`,
      badgeText: hasDoctorVisitToday ? 'Можно чуть раньше' : '',
      reasonSummary: eveningWakeMin !== null ? `ВБ перед ночью: ~${formatMinHumanRu(eveningWakeMin)}` : `По настройкам ночи (${win.label})`,
      isLive: false,
      details: {
        headline: `Ночное укладывание около ${win.startClock}`,
        causalChain: [
          `Граница ночного сна в вашем профиле установлена на ${win.label}.`,
          ...(lastPlannedNap ? [`После последнего дневного сна (~${formatClockFromMs(lastPlannedNap.endTimeMs)}) останется около ${formatMinHumanRu(eveningWakeMin)} бодрствования.`] : []),
          ...(hasDoctorVisitToday ? ['После визита к врачу малыш может устать сильнее — смело начинайте укладывать на 20–30 минут раньше.'] : [])
        ],
        calculationRows: [
          { label: 'Настроенная ночь', value: win.label, source: 'профиль (можно изменить)' },
          { label: 'Целевое ВБ (возраст)', value: formatMinHumanRu(wakeWindowMin), source: formatSourceTag(personal.wakeWindowSource, personal.wakeWindowSamplesCount, 'интерв.') },
          ...(eveningWakeMin !== null ? [{ label: 'Ожидаемое ВБ до ночи', value: formatMinHumanRu(eveningWakeMin), source: 'по последнему сну плана' }] : [])
        ],
        quietHoursNote: quietHours.allDayQuiet ? null : 'По закону о тишине после 20:00 ремонтные работы запрещены.',
        doctorNote: hasDoctorVisitToday ? 'В дни осмотров и прививок более ранний отбой помогает легче восстановиться.' : null,
        tips: ['Постоянное время отбоя в пределах ±30 минут укрепляет циркадные ритмы малыша.'],
        action: { type: 'start_sleep', label: 'Начать ночной сон' }
      }
    });
  }

  // Сортируем хронологически (отменённая прогулка остаётся на месте визита, но чуть ниже карточки врача)
  events.sort((a, b) => {
    if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
    const order = { doctor: 0, wake_up: 1, nap: 2, walk: 3, feeding: 4, bath: 5, ritual: 6, bedtime: 7 };
    return (order[a.kind] ?? 9) - (order[b.kind] ?? 9);
  });

  // Сводка «Откуда взялись данные»
  const dataBasisParts = [
    `ВБ ~${formatMinHumanRu(wakeWindowMin)}`,
    `сон ~${avgNapMin} мин`,
    `корм. ~${formatMinHumanRu(feedIntervalMin)}`
  ];
  const hasPersonalData = personal.wakeWindowSource !== 'age_norm' || personal.napDurSource !== 'age_norm' || personal.feedIntervalSource !== 'age_norm';

  return {
    events,
    bedtimeMs: tonightBedtimeMs,
    bedtimeClock: win.startClock,
    windowLabel: win.label,
    avgNapMin,
    feedIntervalMin,
    wakeWindowMin,
    quietHours,
    doctorVisits,
    hasDoctorVisitToday,
    wakeShiftMin,
    wakeShiftLabel,
    todayMorningWakeMs,
    personal,
    hasPersonalData,
    dataBasisText: dataBasisParts.join(' · '),
    dataBasisSourceLabel: hasPersonalData ? 'по вашей статистике за 14 дн.' : `по нормам возраста (${norms.ageLabel})`
  };
}
