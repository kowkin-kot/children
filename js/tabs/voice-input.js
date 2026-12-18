// Голосовой ввод событий в журнал: Web Speech API (ru-RU), разбор фраз на русском и быстрое выполнение/отмена

import { store, hooks, getCurrentCaregiverName, markDeletedId, resolveActiveSleepTimerKind } from '../state.js';
import {
  escapeHtml,
  generateEntityId,
  getTodayIso,
  formatClockHHMM,
  formatMinutesHuman,
  openModal,
  closeModal,
  showToast
} from '../utils.js';
import { saveAppState } from '../firebase.js';
import {
  toggleTimer,
  addQuickCareLog,
  renderJournalTab,
  getBothBreastsLabel,
  detectSleepTypeByHour,
  maybeAutoInsertAwakeGapBeforeSleep,
  maybeAutoInsertAwakeGapBeforeNextSleep
} from './journal.js';

const VOICE_AUTO_EXEC_KEY = 'malysh_voice_auto_exec_v1';

const VOICE_EXAMPLES = [
  'Левая грудь 15 минут',
  'Обе груди, сначала правая, 20 минут',
  'Бутылочка смесь 120 мл',
  'Малыш уснул',
  'Проснулся',
  'Дневной сон 1 час 20 минут',
  'Спал с 14:00 до 15:10',
  'Прогулка 45 минут',
  'Мокрый подгузник',
  'Грязный подгузник',
  'Купание',
  'Витамин D3'
];

const VOICE_EXAMPLES_NO_BF = [
  'Бутылочка смесь 150 мл',
  'Прикорм каша 150 г',
  'Пюре яблоко 80 г',
  'Малыш уснул',
  'Проснулся',
  'Дневной сон 1 час 20 минут',
  'Спал с 14:00 до 15:10',
  'Прогулка 45 минут',
  'Мокрый подгузник',
  'Грязный подгузник',
  'Купание',
  'Витамин D3'
];

const RU_NUM_WORDS = {
  'ноль': 0, 'нуль': 0,
  'один': 1, 'одна': 1, 'одну': 1, 'одно': 1, 'первый': 1, 'первого': 1,
  'два': 2, 'две': 2, 'двух': 2,
  'три': 3, 'трех': 3,
  'четыре': 4, 'четырех': 4,
  'пять': 5, 'пяти': 5,
  'шесть': 6, 'шести': 6,
  'семь': 7, 'семи': 7,
  'восемь': 8, 'восьми': 8,
  'девять': 9, 'девяти': 9,
  'десять': 10, 'десяти': 10,
  'одиннадцать': 11, 'одиннадцати': 11,
  'двенадцать': 12, 'двенадцати': 12,
  'тринадцать': 13, 'тринадцати': 13,
  'четырнадцать': 14, 'четырнадцати': 14,
  'пятнадцать': 15, 'пятнадцати': 15,
  'шестнадцать': 16, 'шестнадцати': 16,
  'семнадцать': 17, 'семнадцати': 17,
  'восемнадцать': 18, 'восемнадцати': 18,
  'девятнадцать': 19, 'девятнадцати': 19,
  'двадцать': 20, 'двадцати': 20,
  'тридцать': 30, 'тридцати': 30,
  'сорок': 40, 'сорока': 40,
  'пятьдесят': 50, 'пятидесяти': 50,
  'шестьдесят': 60, 'шестидесяти': 60,
  'семьдесят': 70, 'семидесяти': 70,
  'восемьдесят': 80, 'восьмидесяти': 80,
  'девяносто': 90, 'девяноста': 90,
  'сто': 100, 'ста': 100,
  'двести': 200, 'двухсот': 200,
  'триста': 300, 'трехсот': 300,
  'четыреста': 400, 'четырехсот': 400,
  'пятьсот': 500, 'пятисот': 500
};

function getVoiceAutoExecute() {
  try {
    const raw = localStorage.getItem(VOICE_AUTO_EXEC_KEY);
    return raw === null ? true : raw === '1';
  } catch (_) {
    return true;
  }
}

function setVoiceAutoExecute(val) {
  try {
    localStorage.setItem(VOICE_AUTO_EXEC_KEY, val ? '1' : '0');
  } catch (_) {}
}

const voiceState = {
  recognition: null,
  isListening: false,
  autoExecute: getVoiceAutoExecute(),
  transcript: '',
  interim: '',
  statusMessage: '',
  statusTone: 'neutral', // neutral | listening | error | success
  parsed: null,
  lastUndo: null
};

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function normalizeRussianSpeechText(rawText) {
  let text = String(rawText || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[—–]/g, '-')
    .replace(/[,;!?«»"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  text = text
    .replace(/(^|\s)полтора\s+часа(?=\s|$)/g, '$190 минут')
    .replace(/(^|\s)пол\s*часа(?=\s|$)/g, '$130 минут')
    .replace(/(^|\s)полчаса(?=\s|$)/g, '$130 минут')
    .replace(/(^|\s)четверть\s+часа(?=\s|$)/g, '$115 минут')
    .replace(/(^|\s)д\s*3(?=\s|$)/g, '$1д3')
    .replace(/(^|\s)d\s*3(?=\s|$)/g, '$1д3');

  const tokens = text.split(' ');
  const out = [];
  let acc = null;

  const canAppendNumber = (currentAcc, nextVal) => {
    if (currentAcc >= 100 && nextVal < 100 && nextVal > 0 && currentAcc % 100 === 0) return true;
    const rem = currentAcc % 100;
    if (rem >= 20 && rem % 10 === 0 && nextVal >= 1 && nextVal <= 9) return true;
    return false;
  };

  for (const tok of tokens) {
    if (Object.prototype.hasOwnProperty.call(RU_NUM_WORDS, tok)) {
      const val = RU_NUM_WORDS[tok];
      if (acc === null) {
        acc = val;
      } else if (canAppendNumber(acc, val)) {
        acc += val;
      } else {
        out.push(String(acc));
        acc = val;
      }
    } else {
      if (acc !== null) {
        out.push(String(acc));
        acc = null;
      }
      out.push(tok);
    }
  }
  if (acc !== null) out.push(String(acc));

  return out.join(' ');
}

function buildLocalDateForHourMin(nowTs, hour, minute = 0) {
  const d = new Date(nowTs);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

function resolvePastClockTime(nowTs, rawHour, rawMin = 0, hintText = '') {
  let h = Math.max(0, Math.min(23, Number(rawHour) || 0));
  const m = Math.max(0, Math.min(59, Number(rawMin) || 0));

  if (/(?:^|\s)(?:дня|вечера)(?=\s|$)/.test(hintText) && h >= 1 && h <= 11) {
    h += 12;
  } else if (/(?:^|\s)(?:ночи|утра)(?=\s|$)/.test(hintText) && h === 12) {
    h = 0;
  }

  let ts = buildLocalDateForHourMin(nowTs, h, m);
  if (ts > nowTs + 15 * 60000) {
    if (h >= 1 && h <= 11 && !/(?:^|\s)(?:утра|ночи)(?=\s|$)/.test(hintText)) {
      const pmTs = buildLocalDateForHourMin(nowTs, h + 12, m);
      if (pmTs <= nowTs + 15 * 60000) {
        return pmTs;
      }
    }
    ts -= 86400000;
  }
  return ts;
}

function extractTimeAndDuration(normText, nowTs) {
  let working = normText;
  let startTime = null;
  let endTime = null;
  let hasExplicitTimeRange = false;
  let hasClockTime = false;
  let agoMin = null;
  let volumeMl = 0;
  let leftMl = 0;
  let rightMl = 0;
  let solidsAmountText = '';

  // 1. Объёмы для сцеживания по сторонам: «левая 50 правая 60» или «левая 50 мл правая 60 мл»
  const pumpLeftMatch = working.match(/(?:^|\s)(?:лев[а-я]*|л)\s*[:-]?\s*(\d{1,3})\s*(?:мл)?(?=\s|$)/);
  const pumpRightMatch = working.match(/(?:^|\s)(?:прав[а-я]*|п)\s*[:-]?\s*(\d{1,3})\s*(?:мл)?(?=\s|$)/);
  if (/сцеж|молокоотсос/.test(working)) {
    if (pumpLeftMatch) leftMl = Math.min(600, parseInt(pumpLeftMatch[1], 10) || 0);
    if (pumpRightMatch) rightMl = Math.min(600, parseInt(pumpRightMatch[1], 10) || 0);
  }

  // 2. Общий объём (мл)
  const mlRegex = /(\d{1,4})\s*(?:мл|миллилитр[а-я]*)(?=\s|$)/g;
  const mlMatches = [...working.matchAll(mlRegex)];
  if (mlMatches.length > 0 && !(leftMl > 0 || rightMl > 0)) {
    volumeMl = Math.min(1000, parseInt(mlMatches[0][1], 10) || 0);
  }
  working = working.replace(mlRegex, ' ').replace(/\s+/g, ' ').trim();

  // 3. Граммы / ложки для прикорма
  const solidsAmtMatch = working.match(/(\d{1,4})\s*(г|гр|грамм[а-я]*|ч\.?\s*л\.?|лож[а-я]*|шт[а-я]*)(?=\s|$)/);
  if (solidsAmtMatch) {
    const num = solidsAmtMatch[1];
    const uRaw = solidsAmtMatch[2];
    const unit = /^ч|^лож/.test(uRaw) ? 'ч. л.' : /^шт/.test(uRaw) ? 'шт.' : 'г';
    solidsAmountText = `${num} ${unit}`;
    working = working.replace(solidsAmtMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }

  // 4. Явный интервал времени: «с 14:00 до 15:10», «с 14 20 до 15 00», «с 2 до 3»
  const rangeColonRe = /(?:^|\s)с\s+(\d{1,2})\s*[:.]\s*(\d{2})\s+(?:до|по|-)\s+(\d{1,2})\s*[:.]\s*(\d{2})(?=\s|$)/;
  const rangeWordsRe = /(?:^|\s)с\s+(\d{1,2})(?:\s+(\d{2}))?\s*(?:час(?:а|ов)?)?\s+(?:до|по|-)\s+(\d{1,2})(?:\s+(\d{2}))?\s*(?:час(?:а|ов)?)?(?=\s|$)/;
  let rangeMatch = working.match(rangeColonRe);
  if (!rangeMatch) rangeMatch = working.match(rangeWordsRe);

  if (rangeMatch) {
    const sh = parseInt(rangeMatch[1], 10);
    const sm = parseInt(rangeMatch[2] || '0', 10);
    const eh = parseInt(rangeMatch[3], 10);
    const em = parseInt(rangeMatch[4] || '0', 10);
    if (sh <= 23 && sm <= 59 && eh <= 23 && em <= 59) {
      hasExplicitTimeRange = true;
      endTime = resolvePastClockTime(nowTs, eh, em, working);
      startTime = buildLocalDateForHourMin(endTime, sh, sm);
      if (startTime >= endTime) {
        startTime -= 86400000;
      }
      working = working.replace(rangeMatch[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }

  // 5. Одиночное время суток: «в 13:30», «в 2 часа», «в час дня»
  if (!hasExplicitTimeRange) {
    const singleColonRe = /(?:^|\s)(?:в|с|около)\s+(\d{1,2})\s*[:.]\s*(\d{2})(?=\s|$)/;
    const singleHourRe = /(?:^|\s)(?:в|с|около)\s+(\d{1,2})\s+час(?:а|ов)?(?:\s+(\d{1,2})\s*(?:мин[а-я]*)?)?(?=\s|$)/;
    const singleChasWordRe = /(?:^|\s)в\s+час(?:\s+(дня|ночи))?(?=\s|$)/;
    let clockM = working.match(singleColonRe);
    if (clockM) {
      const h = parseInt(clockM[1], 10);
      const m = parseInt(clockM[2], 10);
      if (h <= 23 && m <= 59) {
        hasClockTime = true;
        startTime = resolvePastClockTime(nowTs, h, m, working);
        working = working.replace(clockM[0], ' ').replace(/\s+/g, ' ').trim();
      }
    } else if ((clockM = working.match(singleHourRe))) {
      const h = parseInt(clockM[1], 10);
      const m = parseInt(clockM[2] || '0', 10);
      if (h <= 23 && m <= 59) {
        hasClockTime = true;
        startTime = resolvePastClockTime(nowTs, h, m, working);
        working = working.replace(clockM[0], ' ').replace(/\s+/g, ' ').trim();
      }
    } else if ((clockM = working.match(singleChasWordRe))) {
      hasClockTime = true;
      const hint = clockM[1] || 'дня';
      startTime = resolvePastClockTime(nowTs, 1, 0, hint);
      working = working.replace(clockM[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }

  // 6. «N минут назад» / «час назад»
  const agoMinRe = /(\d{1,3})\s*(?:мин(?:ут[уы]?)?|м)\s+назад(?=\s|$)/;
  const agoHourRe = /(\d{1,2})\s*час(?:а|ов)?\s+назад(?=\s|$)/;
  const agoBareHourRe = /(?:^|\s)час\s+назад(?=\s|$)/;
  let agoM = working.match(agoMinRe);
  if (agoM) {
    agoMin = Math.min(720, parseInt(agoM[1], 10) || 0);
    working = working.replace(agoM[0], ' ').replace(/\s+/g, ' ').trim();
  } else if ((agoM = working.match(agoHourRe))) {
    agoMin = Math.min(720, (parseInt(agoM[1], 10) || 0) * 60);
    working = working.replace(agoM[0], ' ').replace(/\s+/g, ' ').trim();
  } else if (agoBareHourRe.test(working)) {
    agoMin = 60;
    working = working.replace(agoBareHourRe, ' ').replace(/\s+/g, ' ').trim();
  }

  // 7. Длительность: «1 час 20 минут», «40 минут», «час», «час 15 минут»
  let durationMin = 0;
  const hmRe = /(\d{1,2})\s*(?:ч|час|часа|часов)(?:\s*(?:и\s*)?(\d{1,2})\s*(?:мин|минут|минуту|минуты|м))?(?=\s|$)/;
  const minRe = /(\d{1,3})\s*(?:мин|минут|минуту|минуты)(?=\s|$)/;
  const bareHourRe = /(?:^|\s)час(?:\s+(?:и\s+)?(\d{1,2})\s*(?:мин|минут|минуту|минуты))?(?=\s|$)/;

  let durM = working.match(hmRe);
  if (durM) {
    const h = parseInt(durM[1], 10) || 0;
    const m = parseInt(durM[2] || '0', 10) || 0;
    durationMin = Math.min(960, h * 60 + m);
    working = working.replace(durM[0], ' ').replace(/\s+/g, ' ').trim();
  } else if ((durM = working.match(minRe))) {
    durationMin = Math.min(960, parseInt(durM[1], 10) || 0);
    working = working.replace(durM[0], ' ').replace(/\s+/g, ' ').trim();
  } else if ((durM = working.match(bareHourRe))) {
    const m = parseInt(durM[1] || '0', 10) || 0;
    durationMin = Math.min(960, 60 + m);
    working = working.replace(durM[0], ' ').replace(/\s+/g, ' ').trim();
  }

  if (hasExplicitTimeRange && startTime && endTime) {
    durationMin = Math.max(1, Math.round((endTime - startTime) / 60000));
  }

  return {
    cleanedText: working.replace(/\s+/g, ' ').trim(),
    startTime,
    endTime,
    hasExplicitTimeRange,
    hasClockTime,
    agoMin,
    durationMin,
    volumeMl,
    leftMl,
    rightMl,
    solidsAmountText
  };
}

function resolveLogBounds(parsedTime, nowTs, fallbackDurMin = 0) {
  const dur = parsedTime.durationMin > 0 ? parsedTime.durationMin : fallbackDurMin;
  if (parsedTime.hasExplicitTimeRange && parsedTime.startTime && parsedTime.endTime) {
    return {
      startTime: parsedTime.startTime,
      endTime: parsedTime.endTime,
      durationMin: Math.max(1, Math.round((parsedTime.endTime - parsedTime.startTime) / 60000))
    };
  }
  if (parsedTime.hasClockTime && parsedTime.startTime) {
    const st = parsedTime.startTime;
    const en = dur > 0 ? st + dur * 60000 : st;
    return { startTime: st, endTime: en, durationMin: dur };
  }
  if (parsedTime.agoMin !== null) {
    const refTs = nowTs - parsedTime.agoMin * 60000;
    if (dur > 0) {
      return { startTime: refTs, endTime: refTs + dur * 60000, durationMin: dur };
    }
    return { startTime: refTs, endTime: refTs, durationMin: 0 };
  }
  if (dur > 0) {
    return { startTime: nowTs - dur * 60000, endTime: nowTs, durationMin: dur };
  }
  return { startTime: nowTs, endTime: nowTs, durationMin: 0 };
}

function buildSolidsTitleFromSpeech(normText, solidsAmountText) {
  let clean = normText
    .replace(/(?:^|\s)(?:записать|добавить|отметить|дали|давали|съел|съела|поел|поела|кушал|кушала|прикорм)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) clean = 'прикорм';
  const capitalized = clean.charAt(0).toUpperCase() + clean.slice(1);
  const base = clean === 'прикорм' ? 'Прикорм' : `Прикорм: ${capitalized}`;
  return solidsAmountText ? `${base} (${solidsAmountText})` : base;
}

export function parseRussianVoiceCommand(rawText, appState = store.appState, nowTs = Date.now()) {
  const original = String(rawText || '').trim();
  if (!original || original.length < 2) return null;

  const norm = normalizeRussianSpeechText(original);
  const t = extractTimeAndDuration(norm, nowTs);
  const timers = appState?.timers || {};

  const isStopVerb = /(?:закончи|заверши|останови|стоп|выключи|прекрати)/.test(norm);
  const isStartVerb = /(?:нача|начни|запуст|включи|старт|пошел|пошла)/.test(norm);

  // 1. Завершение активных таймеров
  const isWakeUpPhrase = /(?:^|\s)(?:проснул[а-я]*|просыпа[а-я]*|встал[а-я]*|разбудил[а-я]*|хватит\s+спать)(?=\s|$)/.test(norm);
  if ((isWakeUpPhrase && !t.hasExplicitTimeRange && t.durationMin === 0) || (isStopVerb && /(?:^|\s)(?:сон|спат[а-я]*|спит)(?=\s|$)/.test(norm))) {
    const active = Boolean(timers.sleep?.active && timers.sleep.startTime);
    if (!active) {
      return {
        status: 'warning',
        kind: 'stop_timer',
        timerKey: 'sleep',
        actionLabel: 'Завершить сон',
        detailLine: 'Таймер сна сейчас не запущен',
        badgeColor: 'bg-indigo-500',
        original
      };
    }
    const elapsedMin = Math.max(1, Math.round((nowTs - timers.sleep.startTime) / 60000));
    return {
      status: 'ready',
      kind: 'stop_timer',
      timerKey: 'sleep',
      actionLabel: `Завершить ${resolveActiveSleepTimerKind(timers.sleep, store.appState) === 'night' ? 'ночной' : 'дневной'} сон`,
      detailLine: `Таймер идёт с ${formatClockHHMM(timers.sleep.startTime)} (${formatMinutesHuman(elapsedMin)})`,
      badgeColor: 'bg-indigo-500',
      original
    };
  }

  if ((isStopVerb && /(?:^|\s)(?:прогул[а-я]*|гуля[а-я]*)(?=\s|$)/.test(norm)) || /(?:^|\s)(?:пришл[иа]|вернул(?:ись|ась)|зашли)\s+(?:с\s+)?прогул[а-я]*(?=\s|$)/.test(norm)) {
    const active = Boolean(timers.walk?.active && timers.walk.startTime);
    if (!active) {
      return {
        status: 'warning',
        kind: 'stop_timer',
        timerKey: 'walk',
        actionLabel: 'Завершить прогулку',
        detailLine: 'Таймер прогулки сейчас не запущен',
        badgeColor: 'bg-emerald-500',
        original
      };
    }
    const elapsedMin = Math.max(1, Math.round((nowTs - timers.walk.startTime) / 60000));
    return {
      status: 'ready',
      kind: 'stop_timer',
      timerKey: 'walk',
      actionLabel: 'Завершить прогулку',
      detailLine: `Таймер идёт с ${formatClockHHMM(timers.walk.startTime)} (${formatMinutesHuman(elapsedMin)})`,
      badgeColor: 'bg-emerald-500',
      original
    };
  }

  if (isStopVerb && /(?:^|\s)(?:корм[а-я]*|груд[а-я]*|бутыл[а-я]*)(?=\s|$)/.test(norm)) {
    const active = Boolean(timers.feeding?.active && timers.feeding.startTime);
    if (!active) {
      return {
        status: 'warning',
        kind: 'stop_timer',
        timerKey: 'feeding',
        actionLabel: 'Завершить кормление',
        detailLine: 'Таймер кормления сейчас не запущен',
        badgeColor: 'bg-rose-500',
        original
      };
    }
    const elapsedMin = Math.max(1, Math.round((nowTs - timers.feeding.startTime) / 60000));
    return {
      status: 'ready',
      kind: 'stop_timer',
      timerKey: 'feeding',
      actionLabel: 'Завершить кормление',
      detailLine: `Таймер идёт с ${formatClockHHMM(timers.feeding.startTime)} (${formatMinutesHuman(elapsedMin)})`,
      badgeColor: 'bg-rose-500',
      original
    };
  }

  if (isStopVerb && /сцеж/.test(norm)) {
    const active = Boolean(timers.pumping?.active && timers.pumping.startTime);
    return {
      status: active ? 'ready' : 'warning',
      kind: 'open_pumping',
      actionLabel: 'Открыть окно сцеживания',
      detailLine: active ? 'Таймер сцеживания активен — можно указать миллилитры' : 'Таймер сцеживания не запущен, откроем форму',
      badgeColor: 'bg-rose-500',
      original
    };
  }

  // 2. Быстрые точечные отметки ухода
  if (/(?:^|\s)(?:грязн[а-я]*\s+подгуз[а-я]*|покакал[а-я]*|какал[а-я]*|обкакал[а-я]*|стул)(?=\s|$)/.test(norm)) {
    const bounds = resolveLogBounds(t, nowTs, 0);
    return {
      status: 'ready',
      kind: 'care',
      careType: 'diaper_dirty',
      title: 'Грязный подгузник',
      startTime: bounds.startTime,
      endTime: bounds.startTime,
      durationMin: 0,
      actionLabel: 'Отметить: Грязный подгузник',
      detailLine: `Время: ${formatClockHHMM(bounds.startTime)}`,
      badgeColor: 'bg-amber-500',
      original
    };
  }

  if (/(?:^|\s)(?:мокр[а-я]*\s+подгуз[а-я]*|пописал[а-я]*|писал[а-я]*|подгузник[а-я]*|мокрый|памперс[а-я]*)(?=\s|$)/.test(norm)) {
    const bounds = resolveLogBounds(t, nowTs, 0);
    return {
      status: 'ready',
      kind: 'care',
      careType: 'diaper_wet',
      title: 'Мокрый подгузник',
      startTime: bounds.startTime,
      endTime: bounds.startTime,
      durationMin: 0,
      actionLabel: 'Отметить: Мокрый подгузник',
      detailLine: `Время: ${formatClockHHMM(bounds.startTime)}`,
      badgeColor: 'bg-sky-500',
      original
    };
  }

  if (/(?:^|\s)(?:витамин[а-я]*|д3|d3|аквадетрим[а-я]*|вигантол[а-я]*)(?=\s|$)/.test(norm)) {
    const bounds = resolveLogBounds(t, nowTs, 0);
    return {
      status: 'ready',
      kind: 'care',
      careType: 'vitamin',
      title: 'Витамин D3',
      startTime: bounds.startTime,
      endTime: bounds.startTime,
      durationMin: 0,
      actionLabel: 'Отметить: Витамин D3',
      detailLine: `Время: ${formatClockHHMM(bounds.startTime)}`,
      badgeColor: 'bg-orange-500',
      original
    };
  }

  if (/(?:^|\s)(?:купа[а-я]*|искупа[а-я]*|ванн[а-я]*|помыл[а-я]*|душ)(?=\s|$)/.test(norm)) {
    const bounds = resolveLogBounds(t, nowTs, 0);
    const title = bounds.durationMin > 0 ? `Купание (${formatMinutesHuman(bounds.durationMin)})` : 'Купание';
    return {
      status: 'ready',
      kind: 'care',
      careType: 'bath',
      title,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      durationMin: bounds.durationMin,
      actionLabel: `Записать: ${title}`,
      detailLine: bounds.durationMin > 0
        ? `${formatClockHHMM(bounds.startTime)} – ${formatClockHHMM(bounds.endTime)}`
        : `Время: ${formatClockHHMM(bounds.startTime)}`,
      badgeColor: 'bg-cyan-500',
      original
    };
  }

  // 3. Сцеживание
  if (/(?:^|\s)(?:сцеж[а-я]*|сцедил[а-я]*|молокоотсос[а-я]*)(?=\s|$)/.test(norm)) {
    const totalMl = t.leftMl > 0 || t.rightMl > 0 ? (t.leftMl + t.rightMl) : t.volumeMl;
    const storage = /морозил/.test(norm) ? 'freezer' : /холодильн/.test(norm) ? 'fridge' : /стол/.test(norm) ? 'room' : '';
    if (totalMl > 0 || t.durationMin > 0 || t.hasExplicitTimeRange) {
      const bounds = resolveLogBounds(t, nowTs, 0);
      const parts = [];
      if (totalMl > 0) {
        const lr = [];
        if (t.leftMl > 0) lr.push(`Л: ${t.leftMl}`);
        if (t.rightMl > 0) lr.push(`П: ${t.rightMl}`);
        parts.push(`${totalMl} мл${lr.length ? ` (${lr.join(' • ')})` : ''}`);
      }
      if (storage === 'freezer') parts.push('морозилка');
      if (storage === 'fridge') parts.push('холодильник');
      if (storage === 'room') parts.push('на стол');
      let title = parts.length > 0 ? `Сцеживание: ${parts.join(' • ')}` : 'Сцеживание';
      if (bounds.durationMin > 0) title = `${title} (${formatMinutesHuman(bounds.durationMin)})`;
      return {
        status: 'ready',
        kind: 'log_entry',
        logType: 'pumping',
        leftMl: t.leftMl,
        rightMl: t.rightMl,
        totalMl,
        storage,
        title,
        startTime: bounds.startTime,
        endTime: bounds.endTime,
        durationMin: bounds.durationMin,
        actionLabel: `Записать: ${title}`,
        detailLine: `${formatClockHHMM(bounds.startTime)}${bounds.durationMin > 0 ? ` – ${formatClockHHMM(bounds.endTime)}` : ''}`,
        badgeColor: 'bg-rose-500',
        original
      };
    }
    return {
      status: 'ready',
      kind: 'open_pumping',
      actionLabel: 'Открыть трекер сцеживания',
      detailLine: 'Можно запустить таймер и указать объём в мл',
      badgeColor: 'bg-rose-500',
      original
    };
  }

  // 4. Прогулка
  if (/(?:^|\s)(?:прогул[а-я]*|гулят[а-я]*|гулял[а-я]*|погуля[а-я]*|на\s+улиц[а-я]*)(?=\s|$)/.test(norm)) {
    const isPastOrDur = t.durationMin > 0 || t.hasExplicitTimeRange;
    if (isPastOrDur) {
      const bounds = resolveLogBounds(t, nowTs, 0);
      const title = `Прогулка (${formatMinutesHuman(bounds.durationMin)})`;
      return {
        status: 'ready',
        kind: 'log_entry',
        logType: 'walk',
        title,
        startTime: bounds.startTime,
        endTime: bounds.endTime,
        durationMin: bounds.durationMin,
        actionLabel: `Записать: ${title}`,
        detailLine: `${formatClockHHMM(bounds.startTime)} – ${formatClockHHMM(bounds.endTime)}`,
        badgeColor: 'bg-emerald-500',
        original
      };
    }
    if (/(?:^|\s)(?:гулял[иа]?|погулял[иа]?)(?=\s|$)/.test(norm) && timers.walk?.active) {
      const elapsedMin = Math.max(1, Math.round((nowTs - timers.walk.startTime) / 60000));
      return {
        status: 'ready',
        kind: 'stop_timer',
        timerKey: 'walk',
        actionLabel: 'Завершить прогулку',
        detailLine: `Таймер идёт с ${formatClockHHMM(timers.walk.startTime)} (${formatMinutesHuman(elapsedMin)})`,
        badgeColor: 'bg-emerald-500',
        original
      };
    }
    if (timers.walk?.active) {
      return {
        status: 'warning',
        kind: 'start_timer',
        timerKey: 'walk',
        actionLabel: 'Запустить прогулку',
        detailLine: `Таймер прогулки уже идёт с ${formatClockHHMM(timers.walk.startTime)}`,
        badgeColor: 'bg-emerald-500',
        original
      };
    }
    const startTs = t.agoMin !== null
      ? nowTs - t.agoMin * 60000
      : (t.hasClockTime && t.startTime ? t.startTime : nowTs);
    return {
      status: 'ready',
      kind: 'start_timer',
      timerKey: 'walk',
      startTime: startTs,
      actionLabel: 'Запустить таймер: Прогулка',
      detailLine: `Старт с ${formatClockHHMM(startTs)}`,
      badgeColor: 'bg-emerald-500',
      original
    };
  }

  // 5. Сон (таймер или завершённая запись)
  if (/(?:^|\s)(?:уснул[а-я]*|заснул[а-я]*|уложил[а-я]*|укладыва[а-я]*|спат[а-я]*|спал[а-я]*|поспал[а-я]*|сон|сна|спит)(?=\s|$)/.test(norm)) {
    const explicitSleepType = /ночн/.test(norm) ? 'night' : /дневн/.test(norm) ? 'day' : 'auto';
    const sleepTypeManual = explicitSleepType !== 'auto';
    if (t.durationMin > 0 || t.hasExplicitTimeRange) {
      const bounds = resolveLogBounds(t, nowTs, 0);
      const sType = sleepTypeManual ? explicitSleepType : detectSleepTypeByHour(bounds.startTime);
      const sLabel = sType === 'night' ? 'Ночной сон' : 'Дневной сон';
      const title = `${sLabel} (${formatMinutesHuman(bounds.durationMin)})`;
      return {
        status: 'ready',
        kind: 'log_entry',
        logType: 'sleep',
        sleepType: sType,
        sleepTypeManual,
        title,
        startTime: bounds.startTime,
        endTime: bounds.endTime,
        durationMin: bounds.durationMin,
        actionLabel: `Записать: ${title}`,
        detailLine: `${formatClockHHMM(bounds.startTime)} – ${formatClockHHMM(bounds.endTime)}`,
        badgeColor: 'bg-indigo-500',
        original
      };
    }

    if (timers.sleep?.active) {
      return {
        status: 'warning',
        kind: 'start_timer',
        timerKey: 'sleep',
        actionLabel: 'Запустить сон',
        detailLine: `Таймер сна уже идёт с ${formatClockHHMM(timers.sleep.startTime)}`,
        badgeColor: 'bg-indigo-500',
        original
      };
    }

    const startTs = t.agoMin !== null
      ? nowTs - t.agoMin * 60000
      : (t.hasClockTime && t.startTime ? t.startTime : nowTs);
    const sType = sleepTypeManual ? explicitSleepType : detectSleepTypeByHour(startTs);
    const sLabel = sType === 'night' ? 'Ночной сон' : 'Дневной сон';
    return {
      status: 'ready',
      kind: 'start_timer',
      timerKey: 'sleep',
      sleepType: sType,
      sleepTypeManual,
      startTime: startTs,
      actionLabel: `Запустить таймер: ${sLabel}`,
      detailLine: `Старт с ${formatClockHHMM(startTs)}`,
      badgeColor: 'bg-indigo-500',
      original
    };
  }

  // 6. Прикорм
  if (/(?:^|\s)(?:прикорм[а-я]*|пюре|каш[аиуе]?|кабач[а-я]*|броккол[а-я]*|цветн[а-я]*\s+капуст[а-я]*|тыкв[а-я]*|творог[а-я]*|желт[а-я]*)(?=\s|$)/.test(norm)) {
    const bounds = resolveLogBounds(t, nowTs, 0);
    const title = buildSolidsTitleFromSpeech(t.cleanedText, t.solidsAmountText);
    return {
      status: 'ready',
      kind: 'log_entry',
      logType: 'feeding_solids',
      subtype: 'solids',
      title,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      durationMin: bounds.durationMin,
      actionLabel: `Записать: ${title}`,
      detailLine: bounds.durationMin > 0
        ? `${formatClockHHMM(bounds.startTime)} – ${formatClockHHMM(bounds.endTime)}`
        : `Время: ${formatClockHHMM(bounds.startTime)}`,
      badgeColor: 'bg-rose-500',
      original
    };
  }

  // 7. Бодрствование (запись длительности)
  if (/бодрствов/.test(norm) && (t.durationMin > 0 || t.hasExplicitTimeRange)) {
    const bounds = resolveLogBounds(t, nowTs, 0);
    const title = `Бодрствование (${formatMinutesHuman(bounds.durationMin)})`;
    return {
      status: 'ready',
      kind: 'log_entry',
      logType: 'awake',
      title,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      durationMin: bounds.durationMin,
      actionLabel: `Записать: ${title}`,
      detailLine: `${formatClockHHMM(bounds.startTime)} – ${formatClockHHMM(bounds.endTime)}`,
      badgeColor: 'bg-amber-500',
      original
    };
  }

  // 8. Кормление (грудь / обе груди / бутылочка)
  const hasFeedingSignal = /(?:^|\s)(?:кормл[а-я]*|корм[а-я]*|покорм[а-я]*|груд[а-я]*|бутыл[а-я]*|смес[а-я]*|водичк[а-я]*|лев[а-я]*|прав[а-я]*|обе|обеих|обеими|двумя|поел[а-я]*|съел[а-я]*|выпил[а-я]*)(?=\s|$)/.test(norm)
    || t.volumeMl > 0;

  if (hasFeedingSignal) {
    const bfEnded = Boolean(appState?.breastfeedingEnded);
    const rawTimerSub = timers.feeding?.subtype;
    let subtype = ['left', 'right', 'both', 'bottle'].includes(rawTimerSub)
      ? rawTimerSub
      : (bfEnded ? 'bottle' : 'left');
    if (bfEnded && ['left', 'right', 'both'].includes(subtype)) {
      subtype = 'bottle';
    }
    let firstBreast = timers.feeding?.firstBreast === 'right' ? 'right' : 'left';
    let bottleContent = 'Смесь';

    const hasLeft = /(?:^|\s)лев[а-я]*/.test(norm);
    const hasRight = /(?:^|\s)прав[а-я]*/.test(norm);

    if (/(?:^|\s)(?:обе|обеих|обеими|двумя)(?=\s|$)/.test(norm) || (hasLeft && hasRight)) {
      subtype = 'both';
      if (/сначала\s+прав/.test(norm)) {
        firstBreast = 'right';
      } else if (/сначала\s+лев/.test(norm)) {
        firstBreast = 'left';
      } else if (hasLeft && hasRight) {
        firstBreast = norm.indexOf('прав') < norm.indexOf('лев') ? 'right' : 'left';
      }
    } else if (/(?:^|\s)(?:бутыл[а-я]*|смес[а-я]*|водичк[а-я]*|чай|чаю)(?=\s|$)/.test(norm) || t.volumeMl > 0) {
      subtype = 'bottle';
      if (/сцежен|грудн/.test(norm)) bottleContent = 'Сцеженное молоко';
      else if (/(?:^|\s)(?:вод[а-я]*|чай|чаю)(?=\s|$)/.test(norm)) bottleContent = 'Вода / чай';
      else bottleContent = 'Смесь';
    } else if (hasLeft) {
      subtype = 'left';
    } else if (hasRight) {
      subtype = 'right';
    }

    const isPastFeedDone = !isStartVerb && /(?:^|\s)(?:покормил[а-я]*|поел[а-я]*|выпил[а-я]*)(?=\s|$)/.test(norm) && timers.feeding?.active && t.durationMin === 0 && t.volumeMl === 0 && !t.hasExplicitTimeRange;
    if (isPastFeedDone) {
      const elapsedMin = Math.max(1, Math.round((nowTs - timers.feeding.startTime) / 60000));
      return {
        status: 'ready',
        kind: 'stop_timer',
        timerKey: 'feeding',
        actionLabel: 'Завершить кормление',
        detailLine: `Таймер идёт с ${formatClockHHMM(timers.feeding.startTime)} (${formatMinutesHuman(elapsedMin)})`,
        badgeColor: 'bg-rose-500',
        original
      };
    }

    const isCompletedFeed = t.durationMin > 0 || t.volumeMl > 0 || t.hasExplicitTimeRange || (!isStartVerb && /(?:^|\s)(?:покормил[а-я]*|поел[а-я]*|выпил[а-я]*)(?=\s|$)/.test(norm));
    if (isCompletedFeed) {
      const bounds = resolveLogBounds(t, nowTs, 0);
      let title = 'Кормление';
      if (subtype === 'left') {
        title = bounds.durationMin > 0 ? `Левая грудь (${formatMinutesHuman(bounds.durationMin)})` : 'Левая грудь';
      } else if (subtype === 'right') {
        title = bounds.durationMin > 0 ? `Правая грудь (${formatMinutesHuman(bounds.durationMin)})` : 'Правая грудь';
      } else if (subtype === 'both') {
        const bothLbl = getBothBreastsLabel(firstBreast);
        title = bounds.durationMin > 0 ? `${bothLbl} (${formatMinutesHuman(bounds.durationMin)})` : bothLbl;
      } else if (subtype === 'bottle') {
        title = `Бутылочка: ${bottleContent}${t.volumeMl > 0 ? `, ${t.volumeMl} мл` : ''}${bounds.durationMin > 0 ? ` (${formatMinutesHuman(bounds.durationMin)})` : ''}`;
      }
      return {
        status: 'ready',
        kind: 'log_entry',
        logType: 'feeding',
        subtype,
        firstBreast: subtype === 'both' ? firstBreast : undefined,
        amountMl: t.volumeMl > 0 ? t.volumeMl : undefined,
        title,
        startTime: bounds.startTime,
        endTime: bounds.endTime,
        durationMin: bounds.durationMin,
        actionLabel: `Записать: ${title}`,
        detailLine: bounds.durationMin > 0
          ? `${formatClockHHMM(bounds.startTime)} – ${formatClockHHMM(bounds.endTime)}`
          : `Время: ${formatClockHHMM(bounds.startTime)}`,
        badgeColor: 'bg-rose-500',
        original
      };
    }

    if (timers.feeding?.active) {
      return {
        status: 'warning',
        kind: 'start_timer',
        timerKey: 'feeding',
        actionLabel: 'Запустить кормление',
        detailLine: `Таймер кормления уже идёт с ${formatClockHHMM(timers.feeding.startTime)}`,
        badgeColor: 'bg-rose-500',
        original
      };
    }

    const startTs = t.agoMin !== null
      ? nowTs - t.agoMin * 60000
      : (t.hasClockTime && t.startTime ? t.startTime : nowTs);
    const subLabel = subtype === 'left'
      ? 'Левая грудь'
      : subtype === 'right'
        ? 'Правая грудь'
        : subtype === 'both'
          ? getBothBreastsLabel(firstBreast)
          : `Бутылочка (${bottleContent})`;

    return {
      status: 'ready',
      kind: 'start_timer',
      timerKey: 'feeding',
      subtype,
      firstBreast,
      startTime: startTs,
      actionLabel: `Запустить таймер: ${subLabel}`,
      detailLine: `Старт с ${formatClockHHMM(startTs)}`,
      badgeColor: 'bg-rose-500',
      original
    };
  }

  return {
    status: 'unknown',
    kind: 'unknown',
    actionLabel: 'Команда не распознана',
    detailLine: 'Попробуйте сказать, например: «Левая грудь 15 минут», «Малыш уснул», «Проснулся» или «Мокрый подгузник»',
    badgeColor: 'bg-slate-400',
    original
  };
}

function executeVoiceParsedCommand(parsed) {
  if (!parsed || parsed.status !== 'ready') return false;
  const now = Date.now();

  if (parsed.kind === 'open_pumping') {
    closeVoiceJournalModal();
    if (typeof window.openMilkBankModal === 'function') {
      window.openMilkBankModal('pump');
    }
    return true;
  }

  if (parsed.kind === 'stop_timer') {
    const timerBefore = { ...(store.appState.timers?.[parsed.timerKey] || {}) };
    const prevIds = new Set((store.appState.journalLogs || []).map(l => l.id));
    toggleTimer(parsed.timerKey);
    const addedIds = (store.appState.journalLogs || [])
      .filter(l => !prevIds.has(l.id))
      .map(l => l.id);
    voiceState.lastUndo = {
      type: 'stop_timer',
      timerKey: parsed.timerKey,
      timerBefore,
      addedLogIds: addedIds,
      label: parsed.actionLabel
    };
    return true;
  }

  if (parsed.kind === 'start_timer') {
    const timer = store.appState.timers?.[parsed.timerKey];
    if (!timer || timer.active) return false;
    const timerBefore = { ...timer };
    const startTs = parsed.startTime || now;
    const isNearNow = Math.abs(now - startTs) <= 30000;

    if (parsed.timerKey === 'feeding') {
      if (parsed.subtype) timer.subtype = parsed.subtype;
      if (parsed.subtype === 'both' && parsed.firstBreast) {
        timer.firstBreast = parsed.firstBreast;
      }
    }

    if (isNearNow && !(parsed.timerKey === 'sleep' && parsed.sleepTypeManual)) {
      toggleTimer(parsed.timerKey);
      voiceState.lastUndo = {
        type: 'start_timer',
        timerKey: parsed.timerKey,
        timerBefore,
        addedLogIds: [],
        label: parsed.actionLabel
      };
      return true;
    }

    const prevIds = new Set((store.appState.journalLogs || []).map(l => l.id));
    timer.active = true;
    timer.startTime = startTs;
    timer.updatedAt = Math.max(now, (Number(timer.updatedAt) || 0) + 1);
    let autoAwake = null;
    if (parsed.timerKey === 'sleep') {
      timer.sleepTypeManual = Boolean(parsed.sleepTypeManual);
      timer.sleepType = parsed.sleepTypeManual ? parsed.sleepType : detectSleepTypeByHour(startTs);
      autoAwake = maybeAutoInsertAwakeGapBeforeSleep(startTs);
      if (autoAwake) {
        store.appState.journalLogs.sort((a, b) => (b.startTime || 0) - (a.startTime || 0));
      }
    }
    const addedIds = (store.appState.journalLogs || [])
      .filter(l => !prevIds.has(l.id))
      .map(l => l.id);
    voiceState.lastUndo = {
      type: 'start_timer',
      timerKey: parsed.timerKey,
      timerBefore,
      addedLogIds: addedIds,
      label: parsed.actionLabel
    };

    saveAppState();
    renderJournalTab();
    hooks.renderHereAndNowWidget();
    hooks.evaluateSmartNotifications();
    hooks.renderNightMode();
    showToast(autoAwake
      ? `${parsed.actionLabel} • Бодрствование ${formatClockHHMM(autoAwake.startTime)}–${formatClockHHMM(autoAwake.endTime)}`
      : `${parsed.actionLabel}`);
    return true;
  }

  if (parsed.kind === 'care') {
    const startTs = parsed.startTime || now;
    const isNearNow = Math.abs(now - startTs) <= 30000 && (!parsed.durationMin || parsed.durationMin === 0);
    if (isNearNow) {
      const prevIds = new Set((store.appState.journalLogs || []).map(l => l.id));
      addQuickCareLog(parsed.careType, parsed.title);
      const addedIds = (store.appState.journalLogs || [])
        .filter(l => !prevIds.has(l.id))
        .map(l => l.id);
      voiceState.lastUndo = {
        type: 'log',
        addedLogIds: addedIds,
        label: parsed.actionLabel
      };
      return true;
    }

    const newId = generateEntityId('log');
    store.appState.journalLogs.unshift({
      id: newId,
      type: parsed.careType,
      title: parsed.title,
      startTime: startTs,
      endTime: parsed.endTime || startTs,
      durationMin: parsed.durationMin || 0,
      author: getCurrentCaregiverName(),
      updatedAt: now
    });
    const prevIds = new Set(store.appState.journalLogs.map(l => l.id));
    maybeAutoInsertAwakeGapBeforeNextSleep(parsed.endTime || startTs, newId);
    const autoIds = store.appState.journalLogs.filter(l => !prevIds.has(l.id)).map(l => l.id);
    store.appState.journalLogs.sort((a, b) => (b.startTime || 0) - (a.startTime || 0));

    const dStart = new Date(startTs);
    store.selectedJournalDateIso = `${dStart.getFullYear()}-${String(dStart.getMonth() + 1).padStart(2, '0')}-${String(dStart.getDate()).padStart(2, '0')}`;
    voiceState.lastUndo = {
      type: 'log',
      addedLogIds: [newId, ...autoIds],
      label: parsed.actionLabel
    };

    saveAppState();
    renderJournalTab();
    hooks.renderHereAndNowWidget();
    hooks.evaluateSmartNotifications();
    hooks.renderNightMode();
    showToast(`Отмечено: ${parsed.title}`);
    return true;
  }

  if (parsed.kind === 'log_entry') {
    const newId = generateEntityId('log');
    const author = getCurrentCaregiverName();
    let milkBatchId = '';

    if (parsed.logType === 'pumping' && parsed.storage && parsed.totalMl > 0) {
      milkBatchId = `milk_${now}_${Math.random().toString(36).slice(2, 6)}`;
      if (!Array.isArray(store.appState.milkBank)) store.appState.milkBank = [];
      store.appState.milkBank.unshift({
        id: milkBatchId,
        pumpedAt: parsed.startTime,
        leftMl: parsed.leftMl || 0,
        rightMl: parsed.rightMl || 0,
        totalMl: parsed.totalMl,
        initialMl: parsed.totalMl,
        storage: parsed.storage,
        status: 'stored',
        usedAt: null,
        thawedAt: null,
        durationMin: parsed.durationMin || 0,
        note: '',
        author,
        journalLogId: newId,
        updatedAt: now
      });
      store.appState.milkBank.sort((a, b) => (b.pumpedAt || 0) - (a.pumpedAt || 0));
    }

    const entry = {
      id: newId,
      type: parsed.logType,
      title: parsed.title,
      startTime: parsed.startTime,
      endTime: parsed.endTime,
      durationMin: parsed.durationMin || 0,
      author,
      updatedAt: now
    };
    if (parsed.subtype) entry.subtype = parsed.subtype;
    if (parsed.firstBreast && parsed.subtype === 'both') entry.firstBreast = parsed.firstBreast;
    if (parsed.sleepType) entry.sleepType = parsed.sleepType;
    if (parsed.logType === 'sleep') entry.sleepTypeManual = Boolean(parsed.sleepTypeManual);
    if (parsed.amountMl > 0) entry.amountMl = parsed.amountMl;
    if (parsed.logType === 'pumping') {
      if (parsed.leftMl > 0) entry.leftMl = parsed.leftMl;
      if (parsed.rightMl > 0) entry.rightMl = parsed.rightMl;
      if (parsed.totalMl > 0) entry.totalMl = parsed.totalMl;
      if (parsed.storage) entry.storage = parsed.storage;
      if (milkBatchId) entry.milkBatchId = milkBatchId;
    }

    // Если это грудное кормление, переключаем подсказку чередования на таймере
    if (parsed.logType === 'feeding' && store.appState.timers?.feeding) {
      if (parsed.subtype === 'left') store.appState.timers.feeding.subtype = 'right';
      else if (parsed.subtype === 'right') store.appState.timers.feeding.subtype = 'left';
      else if (parsed.subtype === 'both' && parsed.firstBreast) {
        store.appState.timers.feeding.firstBreast = parsed.firstBreast === 'left' ? 'right' : 'left';
      }
    }

    store.appState.journalLogs.unshift(entry);
    const beforeAwakeIds = new Set(store.appState.journalLogs.map(l => l.id));
    let autoAwake = null;
    if (parsed.logType === 'sleep') {
      autoAwake = maybeAutoInsertAwakeGapBeforeSleep(parsed.startTime, newId);
    } else if (parsed.logType !== 'awake') {
      autoAwake = maybeAutoInsertAwakeGapBeforeNextSleep(parsed.endTime, newId);
    }
    const autoIds = store.appState.journalLogs.filter(l => !beforeAwakeIds.has(l.id)).map(l => l.id);

    store.appState.journalLogs.sort((a, b) => (b.startTime || 0) - (a.startTime || 0));
    const dStart = new Date(parsed.startTime);
    store.selectedJournalDateIso = `${dStart.getFullYear()}-${String(dStart.getMonth() + 1).padStart(2, '0')}-${String(dStart.getDate()).padStart(2, '0')}`;

    voiceState.lastUndo = {
      type: 'log',
      addedLogIds: [newId, ...autoIds],
      milkBatchId,
      label: parsed.actionLabel
    };

    saveAppState();
    renderJournalTab();
    hooks.renderHereAndNowWidget();
    hooks.evaluateSmartNotifications();
    hooks.renderNightMode();
    showToast(autoAwake
      ? `${parsed.title} • Бодрствование ${formatClockHHMM(autoAwake.startTime)}–${formatClockHHMM(autoAwake.endTime)}`
      : `Записано: ${parsed.title}`);
    return true;
  }

  return false;
}

export function undoLastVoiceCommand() {
  const undo = voiceState.lastUndo;
  if (!undo) return;

  const delTs = Date.now();
  if (Array.isArray(undo.addedLogIds) && undo.addedLogIds.length > 0) {
    const removeSet = new Set(undo.addedLogIds);
    for (const rid of removeSet) {
      markDeletedId('journal', rid, delTs);
    }
    store.appState.journalLogs = (store.appState.journalLogs || []).filter(l => !removeSet.has(l.id));
  }

  if (undo.milkBatchId) {
    markDeletedId('milkBank', undo.milkBatchId, delTs);
    store.appState.milkBank = (store.appState.milkBank || []).filter(b => b.id !== undo.milkBatchId);
  }

  if ((undo.type === 'start_timer' || undo.type === 'stop_timer') && undo.timerKey && undo.timerBefore) {
    store.appState.timers[undo.timerKey] = {
      ...undo.timerBefore,
      updatedAt: Math.max(delTs, (Number(undo.timerBefore.updatedAt) || 0) + 1)
    };
  }

  const label = undo.label;
  voiceState.lastUndo = null;
  saveAppState();
  renderJournalTab();
  hooks.renderHereAndNowWidget();
  hooks.evaluateSmartNotifications();
  hooks.renderNightMode();
  renderVoiceModalUI();
  showToast(`Отменено: ${label}`);
}

function stopRecognitionInstance() {
  if (voiceState.recognition) {
    try {
      voiceState.recognition.onresult = null;
      voiceState.recognition.onerror = null;
      voiceState.recognition.onend = null;
      voiceState.recognition.abort();
    } catch (_) {}
    voiceState.recognition = null;
  }
  voiceState.isListening = false;
}

function renderVoiceModalUI() {
  const micBtn = document.getElementById('voice-mic-circle-btn');
  const micPing = document.getElementById('voice-mic-ping');
  const statusEl = document.getElementById('voice-status-text');
  const inputEl = document.getElementById('voice-command-input');
  const interimEl = document.getElementById('voice-interim-text');
  const previewWrap = document.getElementById('voice-parsed-preview');
  const applyBtn = document.getElementById('voice-apply-btn');
  const autoChk = document.getElementById('voice-auto-exec-chk');
  const examplesWrap = document.getElementById('voice-examples-list');
  const undoWrap = document.getElementById('voice-last-undo-bar');
  const undoLabel = document.getElementById('voice-last-undo-label');

  if (micBtn) {
    micBtn.className = voiceState.isListening
      ? 'relative w-[72px] h-[72px] rounded-full bg-rose-500 hover:bg-rose-600 text-white shadow-lg shadow-rose-500/30 flex items-center justify-center transition active:scale-[0.96]'
      : 'relative w-[72px] h-[72px] rounded-full bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white shadow-md flex items-center justify-center transition active:scale-[0.96]';
  }
  if (micPing) {
    micPing.classList.toggle('hidden', !voiceState.isListening);
  }
  if (statusEl) {
    statusEl.textContent = voiceState.statusMessage || 'Нажмите на микрофон и произнесите событие';
    statusEl.className = voiceState.statusTone === 'error'
      ? 'text-xs font-semibold text-rose-600 dark:text-rose-400 text-center leading-relaxed'
      : voiceState.statusTone === 'listening'
        ? 'text-xs font-bold text-rose-600 dark:text-rose-400 text-center leading-relaxed'
        : 'text-xs font-medium text-slate-500 dark:text-slate-400 text-center leading-relaxed';
  }
  if (inputEl && document.activeElement !== inputEl && inputEl.value !== voiceState.transcript) {
    inputEl.value = voiceState.transcript;
  }
  if (interimEl) {
    if (voiceState.interim) {
      interimEl.textContent = `Слышу: «${voiceState.interim}»`;
      interimEl.classList.remove('hidden');
    } else {
      interimEl.textContent = '';
      interimEl.classList.add('hidden');
    }
  }
  if (autoChk) {
    autoChk.checked = Boolean(voiceState.autoExecute);
  }

  const parsed = voiceState.parsed;
  if (previewWrap) {
    if (!parsed) {
      previewWrap.classList.add('hidden');
      previewWrap.innerHTML = '';
    } else {
      previewWrap.classList.remove('hidden');
      const boxCls = parsed.status === 'ready'
        ? 'bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-200/80 dark:border-emerald-800/60'
        : parsed.status === 'warning'
          ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/60'
          : 'bg-warmgray/80 dark:bg-slate-800/70 border-stone-200/80 dark:border-slate-700';
      previewWrap.innerHTML = `
        <div class="p-3 rounded-2xl border ${boxCls} flex items-start gap-2.5">
          <span class="w-2.5 h-2.5 rounded-full ${parsed.badgeColor || 'bg-slate-400'} mt-1.5 shrink-0"></span>
          <div class="min-w-0 flex-1">
            <div class="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 break-words">${escapeHtml(parsed.actionLabel)}</div>
            <div class="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">${escapeHtml(parsed.detailLine)}</div>
          </div>
        </div>
      `;
    }
  }

  if (applyBtn) {
    const canApply = Boolean(parsed && parsed.status === 'ready');
    applyBtn.disabled = !canApply;
  }

  const bfEndedKey = String(Boolean(store.appState?.breastfeedingEnded));
  if (examplesWrap && examplesWrap.dataset.bfEnded !== bfEndedKey) {
    examplesWrap.dataset.bfEnded = bfEndedKey;
    const list = store.appState?.breastfeedingEnded ? VOICE_EXAMPLES_NO_BF : VOICE_EXAMPLES;
    examplesWrap.innerHTML = list.map(ex => `
      <button type="button" onclick="pickVoiceExample('${ex.replace(/'/g, "\\'")}')" class="px-2.5 py-1.5 rounded-xl bg-warmgray/80 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-stone-200/70 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition active:scale-[0.97]">
        ${escapeHtml(ex)}
      </button>
    `).join('');
  }

  if (undoWrap && undoLabel) {
    if (voiceState.lastUndo) {
      undoWrap.classList.remove('hidden');
      undoLabel.textContent = `Последнее действие: ${voiceState.lastUndo.label}`;
    } else {
      undoWrap.classList.add('hidden');
    }
  }
}

function startSpeechSession() {
  stopRecognitionInstance();
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    voiceState.isListening = false;
    voiceState.statusTone = 'neutral';
    voiceState.statusMessage = 'В этом браузере недоступен встроенный поток микрофона — нажмите микрофон на клавиатуре в поле ниже или введите фразу вручную';
    renderVoiceModalUI();
    const inp = document.getElementById('voice-command-input');
    if (inp) setTimeout(() => inp.focus(), 60);
    return;
  }

  try {
    const rec = new Ctor();
    rec.lang = 'ru-RU';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;

    let handledFinal = false;

    rec.onstart = () => {
      voiceState.isListening = true;
      voiceState.interim = '';
      voiceState.statusTone = 'listening';
      voiceState.statusMessage = store.appState?.breastfeedingEnded
        ? 'Слушаю… Скажите событие (например: «Бутылочка смесь 150 мл» или «Малыш уснул»)'
        : 'Слушаю… Скажите событие (например: «Левая грудь 15 минут» или «Малыш уснул»)';
      renderVoiceModalUI();
    };

    rec.onresult = (event) => {
      let finalStr = '';
      let interimStr = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const txt = res[0]?.transcript || '';
        if (res.isFinal) {
          finalStr += (finalStr ? ' ' : '') + txt;
        } else {
          interimStr += (interimStr ? ' ' : '') + txt;
        }
      }

      if (interimStr) {
        voiceState.interim = interimStr.trim();
        voiceState.parsed = parseRussianVoiceCommand(voiceState.interim, store.appState, Date.now());
        renderVoiceModalUI();
      }

      if (finalStr) {
        handledFinal = true;
        voiceState.interim = '';
        voiceState.transcript = finalStr.trim();
        const inputEl = document.getElementById('voice-command-input');
        if (inputEl) inputEl.value = voiceState.transcript;
        voiceState.parsed = parseRussianVoiceCommand(voiceState.transcript, store.appState, Date.now());
        voiceState.isListening = false;

        if (voiceState.autoExecute && voiceState.parsed?.status === 'ready') {
          const ok = executeVoiceParsedCommand(voiceState.parsed);
          if (ok) {
            closeVoiceJournalModal();
            return;
          }
        }

        voiceState.statusTone = voiceState.parsed?.status === 'unknown' ? 'error' : 'neutral';
        voiceState.statusMessage = voiceState.parsed?.status === 'ready'
          ? 'Команда распознана — проверьте и нажмите «Выполнить»'
          : (voiceState.parsed?.detailLine || 'Проверьте текст команды или выберите пример ниже');
        renderVoiceModalUI();
      }
    };

    rec.onerror = (event) => {
      const code = event?.error || '';
      voiceState.isListening = false;
      if (code === 'aborted') {
        renderVoiceModalUI();
        return;
      }
      const errMap = {
        'not-allowed': 'Нет доступа к микрофону. Разрешите доступ в настройках браузера или введите фразу с клавиатуры ниже.',
        'service-not-allowed': 'Голосовой сервис браузера заблокирован. Используйте микрофон на клавиатуре или ввод текста ниже.',
        'no-speech': 'Речь не распознана. Нажмите на микрофон и попробуйте снова.',
        'audio-capture': 'Микрофон не найден. Проверьте подключение или введите команду вручную.',
        'network': 'Нет сети для облачного распознавания речи. Вы можете ввести команду текстом ниже.'
      };
      voiceState.statusTone = 'error';
      voiceState.statusMessage = errMap[code] || `Не удалось запустить распознавание (${code || 'ошибка'}). Введите команду ниже.`;
      renderVoiceModalUI();
    };

    rec.onend = () => {
      voiceState.isListening = false;
      voiceState.recognition = null;
      if (!handledFinal && voiceState.statusTone === 'listening') {
        voiceState.statusTone = 'neutral';
        voiceState.statusMessage = voiceState.transcript
          ? 'Проверьте команду или нажмите микрофон снова'
          : 'Прослушивание завершено. Нажмите на микрофон или введите команду текстом.';
      }
      renderVoiceModalUI();
    };

    voiceState.recognition = rec;
    rec.start();
  } catch (_) {
    voiceState.isListening = false;
    voiceState.statusTone = 'error';
    voiceState.statusMessage = 'Не удалось включить микрофон автоматически — нажмите микрофон на клавиатуре или введите фразу ниже';
    renderVoiceModalUI();
  }
}

export function openVoiceJournalModal() {
  voiceState.transcript = '';
  voiceState.interim = '';
  voiceState.parsed = null;
  voiceState.statusTone = 'neutral';
  voiceState.statusMessage = 'Нажмите на микрофон и произнесите событие';
  const inputEl = document.getElementById('voice-command-input');
  if (inputEl) inputEl.value = '';
  openModal('modal-voice-log');
  renderVoiceModalUI();
  startSpeechSession();
}

export function closeVoiceJournalModal() {
  stopRecognitionInstance();
  closeModal('modal-voice-log');
}

export function toggleVoiceListening() {
  if (voiceState.isListening) {
    stopRecognitionInstance();
    voiceState.statusTone = 'neutral';
    voiceState.statusMessage = 'Пауза. Нажмите на микрофон, чтобы продиктовать снова';
    renderVoiceModalUI();
  } else {
    startSpeechSession();
  }
}

export function onVoiceCommandTextInput() {
  const inputEl = document.getElementById('voice-command-input');
  const val = inputEl ? inputEl.value : '';
  voiceState.transcript = val;
  voiceState.interim = '';
  voiceState.parsed = parseRussianVoiceCommand(val, store.appState, Date.now());
  if (!val.trim()) {
    voiceState.statusTone = 'neutral';
    voiceState.statusMessage = 'Нажмите на микрофон или выберите пример ниже';
  } else if (voiceState.parsed?.status === 'ready') {
    voiceState.statusTone = 'neutral';
    voiceState.statusMessage = 'Команда готова — нажмите «Выполнить»';
  }
  renderVoiceModalUI();
}

export function onVoiceCommandKeyDown(event) {
  if (event && event.key === 'Enter') {
    event.preventDefault();
    applyParsedVoiceCommand();
  }
}

export function toggleVoiceAutoExecute() {
  const chk = document.getElementById('voice-auto-exec-chk');
  voiceState.autoExecute = Boolean(chk?.checked);
  setVoiceAutoExecute(voiceState.autoExecute);
}

export function pickVoiceExample(phrase) {
  stopRecognitionInstance();
  voiceState.transcript = phrase;
  voiceState.interim = '';
  const inputEl = document.getElementById('voice-command-input');
  if (inputEl) inputEl.value = phrase;
  voiceState.parsed = parseRussianVoiceCommand(phrase, store.appState, Date.now());
  voiceState.statusTone = 'neutral';
  voiceState.statusMessage = 'Пример подставлен — при необходимости измените цифры и нажмите «Выполнить»';
  renderVoiceModalUI();
}

export function applyParsedVoiceCommand() {
  const inputEl = document.getElementById('voice-command-input');
  const txt = (inputEl?.value || voiceState.transcript || '').trim();
  const parsed = parseRussianVoiceCommand(txt, store.appState, Date.now());
  voiceState.parsed = parsed;
  if (!parsed || parsed.status !== 'ready') {
    voiceState.statusTone = 'error';
    voiceState.statusMessage = parsed?.detailLine || 'Введите или продиктуйте понятную команду';
    renderVoiceModalUI();
    return;
  }
  const ok = executeVoiceParsedCommand(parsed);
  if (ok) {
    closeVoiceJournalModal();
  }
}
