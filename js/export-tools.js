// Экспорт данных: резервная копия (JSON), таблица журнала (CSV) и календарь прививок/визитов (.ics)

import { VACCINE_SCHEDULE, DOCTOR_CHECKUPS_SCHEDULE } from './data.js';
import { store, calculateBabyAge } from './state.js';
import { escapeHtml, getTodayIso, formatDateRu, formatClockHHMM, showToast, triggerHaptic } from './utils.js';

function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function escapeCsvCell(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  if (/[;"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function extractMlFromFeedingLog(log) {
  if (!log) return 0;
  const direct = Number(log.amountMl);
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct);
  const title = String(log.title || '');
  const m = title.match(/(\d{1,4})\s*мл/i);
  if (m) {
    const parsed = Number(m[1]);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 3000) return parsed;
  }
  return 0;
}

const LOG_TYPE_LABEL_RU = {
  feeding: 'Кормление',
  feeding_solids: 'Прикорм',
  sleep: 'Сон',
  awake: 'Бодрствование',
  diaper_wet: 'Подгузник (мокрый)',
  diaper_dirty: 'Подгузник (стул)',
  walk: 'Прогулка',
  bath: 'Купание',
  medicine: 'Витамины / лекарство',
  pumping: 'Сцеживание',
  note: 'Заметка'
};

export function buildJournalCsv(appState) {
  const logs = [...(appState?.journalLogs || [])].sort(
    (a, b) => (Number(b?.startTime) || 0) - (Number(a?.startTime) || 0)
  );
  const header = [
    'Дата',
    'Начало',
    'Конец',
    'Длительность (мин)',
    'Тип',
    'Событие',
    'Объём (мл)',
    'Реакция / комментарий',
    'Автор'
  ];
  const lines = [header.map(escapeCsvCell).join(';')];

  for (const log of logs) {
    if (!log || !log.startTime) continue;
    const startTs = Number(log.startTime);
    const durMin = Math.max(0, Number(log.durationMin) || 0);
    const endTs = Number(log.endTime) || (durMin > 0 ? startTs + durMin * 60000 : startTs);
    const sd = new Date(startTs);
    const dateIso = `${sd.getFullYear()}-${pad2(sd.getMonth() + 1)}-${pad2(sd.getDate())}`;
    const startClock = formatClockHHMM(startTs);
    const endClock = endTs > startTs ? formatClockHHMM(endTs) : '';
    const computedDur = durMin > 0 ? durMin : (endTs > startTs ? Math.round((endTs - startTs) / 60000) : 0);
    const ml = extractMlFromFeedingLog(log);
    const noteParts = [
      log.solidsProduct ? `Продукт: ${log.solidsProduct}` : '',
      log.reaction ? `Реакция: ${log.reaction}` : '',
      log.note || ''
    ].filter(Boolean);

    const row = [
      formatDateRu(dateIso),
      startClock,
      endClock,
      computedDur > 0 ? String(computedDur) : '',
      LOG_TYPE_LABEL_RU[log.type] || log.type || 'Событие',
      log.title || '',
      ml > 0 ? String(ml) : '',
      noteParts.join(' • '),
      log.author || ''
    ];
    lines.push(row.map(escapeCsvCell).join(';'));
  }

  return '\uFEFF' + lines.join('\r\n');
}

function escapeIcsText(val) {
  return String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsDateCompact(dateIso) {
  return String(dateIso || '').replace(/-/g, '');
}

function addDaysIso(dateIso, daysOffset) {
  const [y, m, d] = String(dateIso || getTodayIso()).split('-').map(Number);
  const dt = new Date(y || 2025, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + (Number(daysOffset) || 0));
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function formatIcsLocalDateTime(dateIso, timeStr = '10:00') {
  const cleanDate = formatIcsDateCompact(dateIso);
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr || '') ? timeStr : '10:00';
  const [hh, mm] = safeTime.split(':').map(Number);
  return `${cleanDate}T${pad2(hh)}${pad2(mm)}00`;
}

function addMinutesToClock(timeStr = '10:00', addMin = 60) {
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr || '') ? timeStr : '10:00';
  const [hh, mm] = safeTime.split(':').map(Number);
  const total = hh * 60 + mm + addMin;
  const wrapped = ((total % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`;
}

export function buildHealthIcs(appState, { includePastDays = 7 } = {}) {
  const dobIso = appState?.babyDob || getTodayIso();
  const babyName = (appState?.babyName || 'Малыш').trim();
  const vaccinesMap = appState?.vaccinesMap || {};
  const checkupsMap = appState?.checkupsMap || {};
  const customVisits = Array.isArray(appState?.customVisits) ? appState.customVisits : [];

  const todayIso = getTodayIso();
  const minIso = addDaysIso(todayIso, -Math.abs(includePastDays));
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MalyshPlus//BabyTracker//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`Малыш+ — ${babyName}: прививки и врачи`)}`
  ];

  let eventCount = 0;

  const pushAllDayEvent = ({ uid, dateIso, summary, description, category }) => {
    const startCompact = formatIcsDateCompact(dateIso);
    const endCompact = formatIcsDateCompact(addDaysIso(dateIso, 1));
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}@malysh-plus`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${startCompact}`,
      `DTEND;VALUE=DATE:${endCompact}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      description ? `DESCRIPTION:${escapeIcsText(description)}` : null,
      category ? `CATEGORIES:${escapeIcsText(category)}` : null,
      'BEGIN:VALARM',
      'TRIGGER:-P1D',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(summary)}`,
      'END:VALARM',
      'END:VEVENT'
    );
    eventCount++;
  };

  const pushTimedEvent = ({ uid, dateIso, timeStr, summary, description, location, category }) => {
    const safeTime = /^\d{2}:\d{2}$/.test(timeStr || '') ? timeStr : '10:00';
    const startDt = formatIcsLocalDateTime(dateIso, safeTime);
    const endClock = addMinutesToClock(safeTime, 60);
    const crossesMidnight = (parseInt(safeTime.slice(0, 2), 10) * 60 + parseInt(safeTime.slice(3, 5), 10) + 60) >= 1440;
    const endDateIso = crossesMidnight ? addDaysIso(dateIso, 1) : dateIso;
    const endDt = formatIcsLocalDateTime(endDateIso, endClock);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}@malysh-plus`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${startDt}`,
      `DTEND:${endDt}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      location ? `LOCATION:${escapeIcsText(location)}` : null,
      description ? `DESCRIPTION:${escapeIcsText(description)}` : null,
      category ? `CATEGORIES:${escapeIcsText(category)}` : null,
      'BEGIN:VALARM',
      'TRIGGER:-PT2H',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(summary)}`,
      'END:VALARM',
      'END:VEVENT'
    );
    eventCount++;
  };

  // 1. Предстоящие невыполненные прививки
  for (const v of VACCINE_SCHEDULE) {
    if (vaccinesMap[v.id]?.done) continue;
    const plannedIso = addDaysIso(dobIso, v.daysOffset);
    if (plannedIso < minIso) continue;
    pushAllDayEvent({
      uid: `vac-${v.id}`,
      dateIso: plannedIso,
      summary: `${babyName}: ${v.title}`,
      description: `Национальный календарь прививок (${v.ageLabel}). Рекомендуемая дата от рождения ${formatDateRu(dobIso)}.`,
      category: 'Прививки'
    });
  }

  // 2. Плановые диспансеризации (назначенные на конкретную дату/время или будущие ориентиры)
  for (const c of DOCTOR_CHECKUPS_SCHEDULE) {
    const rec = checkupsMap[c.id] || {};
    if (rec.done) continue;

    if (rec.scheduledDate) {
      if (rec.scheduledDate < minIso) continue;
      const specsList = (c.specialists || []).map(s => `• ${s.label}`).join('\n');
      const desc = [
        c.summary || '',
        rec.doctorName ? `Врач: ${rec.doctorName}` : '',
        rec.questions ? `Вопросы: ${rec.questions}` : '',
        specsList ? `Специалисты:\n${specsList}` : ''
      ].filter(Boolean).join('\n\n');
      pushTimedEvent({
        uid: `checkup-${c.id}`,
        dateIso: rec.scheduledDate,
        timeStr: rec.scheduledTime || '10:00',
        summary: `${babyName}: ${c.title}`,
        location: rec.clinic || '',
        description: desc,
        category: 'Диспансеризация'
      });
    } else {
      const plannedIso = addDaysIso(dobIso, c.daysOffset);
      if (plannedIso < minIso) continue;
      pushAllDayEvent({
        uid: `checkup-plan-${c.id}`,
        dateIso: plannedIso,
        summary: `${babyName}: ${c.title} (${c.ageLabel})`,
        description: c.summary || 'Плановый осмотр специалистов по возрасту.',
        category: 'Диспансеризация'
      });
    }
  }

  // 3. Личные визиты к врачам
  for (const visit of customVisits) {
    if (!visit || visit.status === 'done' || !visit.date || visit.date < minIso) continue;
    const desc = [
      visit.specialist ? `Специалист: ${visit.specialist}` : '',
      visit.doctorName ? `Врач: ${visit.doctorName}` : '',
      visit.questions ? `Вопросы врачу: ${visit.questions}` : '',
      visit.notes ? `Заметка: ${visit.notes}` : ''
    ].filter(Boolean).join('\n');
    pushTimedEvent({
      uid: `visit-${visit.id || visit.date}`,
      dateIso: visit.date,
      timeStr: visit.time || '10:00',
      summary: `${babyName}: ${visit.title || visit.specialist || 'Визит к врачу'}`,
      location: visit.clinic || '',
      description: desc,
      category: 'Визиты к врачу'
    });
  }

  lines.push('END:VCALENDAR');
  return {
    icsText: lines.filter(Boolean).join('\r\n'),
    eventCount
  };
}

function triggerFileDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportAccountBackupJson() {
  try {
    const today = getTodayIso();
    const age = calculateBabyAge(store.appState?.babyDob);
    const payload = {
      exportedAt: new Date().toISOString(),
      accountLogin: store.currentAccountLogin || '',
      babyAge: age.humanText,
      state: store.appState
    };
    const json = JSON.stringify(payload, null, 2);
    triggerFileDownload(`malysh-backup-${today}.json`, json, 'application/json;charset=utf-8');
    triggerHaptic('success');
    showToast('Полная резервная копия (JSON) скачана');
  } catch (err) {
    showToast('Не удалось сформировать архив: ' + (err?.message || 'ошибка'));
  }
}

export function exportJournalCsv() {
  const logs = store.appState?.journalLogs || [];
  if (logs.length === 0) {
    showToast('В журнале пока нет записей для выгрузки');
    return;
  }
  const today = getTodayIso();
  const csv = buildJournalCsv(store.appState);
  triggerFileDownload(`malysh-journal-${today}.csv`, csv, 'text/csv;charset=utf-8');
  triggerHaptic('success');
  showToast(`Таблица журнала (${logs.length} записей) скачана`);
}

export function exportHealthCalendarIcs() {
  const { icsText, eventCount } = buildHealthIcs(store.appState);
  if (eventCount === 0) {
    showToast('Нет предстоящих прививок или визитов для календаря');
    return;
  }
  const today = getTodayIso();
  triggerFileDownload(`malysh-health-calendar-${today}.ics`, icsText, 'text/calendar;charset=utf-8');
  triggerHaptic('success');
  showToast(`Файл календаря (${eventCount} событий) скачан`);
}

export { escapeHtml };
