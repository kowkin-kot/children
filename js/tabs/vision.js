// Визуальный симулятор «Как малыш видит сейчас»: возрастной прогресс зрения и подсказка оптимальной дистанции

import {
  VISION_SCENES,
  BABY_VISION_STAGES,
  getVisionStageByMonths,
  computeVisionOpticalParams
} from '../data/vision-data.js';
import { store, calculateBabyAge } from '../state.js';
import { escapeHtml, triggerHaptic } from '../utils.js';

let selectedVisionStageId = null;
let selectedVisionSceneId = 'face';
let selectedVisionDistanceCm = null;

// Кэш исходных ImageData, чтобы ползунок дистанции и переключение этапов перерисовывались мгновенно
const scenePixelCache = new Map();

function getActiveVisionStage(babyMonths) {
  if (selectedVisionStageId) {
    const found = BABY_VISION_STAGES.find(s => s.id === selectedVisionStageId);
    if (found) return found;
  }
  return getVisionStageByMonths(babyMonths);
}

function getActiveVisionScene() {
  return VISION_SCENES.find(s => s.id === selectedVisionSceneId) || VISION_SCENES[0];
}

function clampChannel(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function drawSimulatedCanvas(canvas, img, params, customSource = null) {
  const srcWidth = customSource ? customSource.width : (img?.naturalWidth || 0);
  const srcHeight = customSource ? customSource.height : (img?.naturalHeight || 0);
  if (!canvas || !srcWidth || !srcHeight) return;

  const targetW = Math.min(640, srcWidth);
  const targetH = Math.max(120, Math.round((srcHeight / srcWidth) * targetW));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const cacheKey = img?.src || `custom:${targetW}x${targetH}`;
  let baseData = scenePixelCache.get(cacheKey);
  if (!baseData || baseData.width !== targetW || baseData.height !== targetH) {
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(customSource || img, 0, 0, targetW, targetH);
    try {
      baseData = ctx.getImageData(0, 0, targetW, targetH);
      scenePixelCache.set(cacheKey, baseData);
    } catch (_) {
      return;
    }
  }

  const src = baseData.data;
  const out = new Uint8ClampedArray(src.length);
  const { redRetention, greenRetention, blueRetention, contrastBoost } = params;

  for (let i = 0; i < src.length; i += 4) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];

    // Перцепционная яркость (Rec.709)
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    // Постепенное «включение» колбочек сетчатки (сначала красный, потом жёлто-зелёный, затем синий)
    let nr = lum + redRetention * (r - lum);
    let ng = lum + greenRetention * (g - lum);
    let nb = lum + blueRetention * (b - lum);

    if (contrastBoost !== 1) {
      nr = (nr - 128) * contrastBoost + 128;
      ng = (ng - 128) * contrastBoost + 128;
      nb = (nb - 128) * contrastBoost + 128;
    }

    out[i] = clampChannel(nr);
    out[i + 1] = clampChannel(ng);
    out[i + 2] = clampChannel(nb);
    out[i + 3] = src[i + 3];
  }

  const outImg = new ImageData(out, targetW, targetH);
  ctx.putImageData(outImg, 0, 0);
}

function drawProceduralFallbackScene(sceneId, canvas) {
  if (!canvas) return null;
  const w = 640;
  const h = 480;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#FDF5EC');
  bg.addColorStop(1, '#EFE5D6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (sceneId === 'face') {
    // Тёплый портрет улыбающейся мамы с чёрно-белой погремушкой и красным кольцом
    ctx.fillStyle = '#E6B89C';
    ctx.beginPath();
    ctx.arc(320, 225, 118, 0, Math.PI * 2);
    ctx.fill();

    // Волосы
    ctx.fillStyle = '#4A3428';
    ctx.beginPath();
    ctx.arc(320, 180, 122, Math.PI, Math.PI * 2);
    ctx.fill();

    // Глаза
    ctx.fillStyle = '#2B1F1B';
    ctx.beginPath();
    ctx.arc(276, 212, 11, 0, Math.PI * 2);
    ctx.arc(364, 212, 11, 0, Math.PI * 2);
    ctx.fill();

    // Улыбка
    ctx.strokeStyle = '#B84A44';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(320, 245, 42, 0.2, Math.PI - 0.2);
    ctx.stroke();

    // Чёрно-белая контрастная погремушка
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(140, 275, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.fillRect(102, 258, 76, 12);
    ctx.fillRect(102, 282, 76, 12);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(140, 275, 46, 0, Math.PI * 2);
    ctx.stroke();

    // Яркое красное кольцо
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(500, 275, 38, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Детская комната: радуга, жёлтая утка и зелёное растение
    const colors = ['#DC2626', '#F97316', '#EAB308', '#16A34A', '#2563EB'];
    colors.forEach((col, idx) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(210, 360, 125 - idx * 20, Math.PI, Math.PI * 2);
      ctx.stroke();
    });

    // Жёлтая утка
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(415, 330, 50, 0, Math.PI * 2);
    ctx.arc(385, 282, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F97316';
    ctx.beginPath();
    ctx.ellipse(354, 288, 16, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Зелёный лист слева
    ctx.fillStyle = '#15803D';
    ctx.beginPath();
    ctx.ellipse(105, 160, 48, 72, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Силуэт родителя справа
    ctx.fillStyle = '#D99B78';
    ctx.beginPath();
    ctx.arc(505, 145, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9A3412';
    ctx.beginPath();
    ctx.roundRect(450, 195, 110, 130, 28);
    ctx.fill();
  }

  return canvas;
}

function loadSceneImageWithFallback(scene, onSuccess, onAllFailed) {
  const candidates = [scene.src, ...(Array.isArray(scene.fallbackSrcs) ? scene.fallbackSrcs : [])]
    .filter((u, idx, arr) => u && arr.indexOf(u) === idx);

  let idx = 0;
  const tryNext = () => {
    if (idx >= candidates.length) {
      if (typeof onAllFailed === 'function') onAllFailed();
      return;
    }
    const url = candidates[idx++];
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0) {
        onSuccess(img, url);
      } else {
        tryNext();
      }
    };
    img.onerror = () => tryNext();
    img.src = url;
  };
  tryNext();
}

function hydrateVisionSimulationCanvas(scene, params) {
  const canvas = document.getElementById('baby-vision-sim-canvas');
  const fallbackImg = document.getElementById('baby-vision-sim-fallback');
  const adultImg = document.getElementById('baby-vision-adult-img');
  const adultCanvas = document.getElementById('baby-vision-adult-canvas');
  if (!canvas) return;

  loadSceneImageWithFallback(
    scene,
    (img, resolvedUrl) => {
      if (adultImg) {
        if (adultImg.getAttribute('src') !== resolvedUrl) {
          adultImg.src = resolvedUrl;
        }
        adultImg.classList.remove('hidden', 'opacity-0');
      }
      if (adultCanvas) adultCanvas.classList.add('hidden');
      drawSimulatedCanvas(canvas, img, params);
      canvas.classList.remove('hidden');
      if (fallbackImg) fallbackImg.classList.add('hidden');
    },
    () => {
      // Если ни один URL не загрузился (например, офлайн без кэша), рисуем процедурную сцену
      const offCanvas = document.createElement('canvas');
      if (drawProceduralFallbackScene(scene.id, offCanvas)) {
        if (adultCanvas) {
          drawProceduralFallbackScene(scene.id, adultCanvas);
          adultCanvas.classList.remove('hidden');
        }
        if (adultImg) adultImg.classList.add('hidden');
        drawSimulatedCanvas(canvas, { naturalWidth: offCanvas.width, naturalHeight: offCanvas.height, src: `procedural:${scene.id}` }, params, offCanvas);
        canvas.classList.remove('hidden');
        if (fallbackImg) fallbackImg.classList.add('hidden');
      }
    }
  );
}

export function setVisionStage(stageId) {
  const found = BABY_VISION_STAGES.find(s => s.id === stageId);
  if (!found) return;
  selectedVisionStageId = found.id;
  selectedVisionDistanceCm = found.recommendedDistanceCm;
  triggerHaptic('soft');
  renderBabyVisionHelper();
}

export function resetVisionStageToBabyAge() {
  selectedVisionStageId = null;
  selectedVisionDistanceCm = null;
  triggerHaptic('soft');
  renderBabyVisionHelper();
}

export function setVisionScene(sceneId) {
  const found = VISION_SCENES.find(s => s.id === sceneId);
  if (!found) return;
  selectedVisionSceneId = found.id;
  if (sceneId === 'room' && (selectedVisionDistanceCm === null || selectedVisionDistanceCm < 60)) {
    selectedVisionDistanceCm = 95;
  } else if (sceneId === 'face') {
    const age = calculateBabyAge(store.appState?.babyDob);
    const stage = getActiveVisionStage(age.monthsFloat);
    selectedVisionDistanceCm = stage.recommendedDistanceCm;
  }
  triggerHaptic('soft');
  renderBabyVisionHelper();
}

export function setVisionDistanceCm(cm) {
  const val = Number(cm);
  selectedVisionDistanceCm = Number.isFinite(val) ? Math.max(20, Math.min(180, Math.round(val))) : 35;

  const container = document.getElementById('advice-vision-container');
  const rangeEl = document.getElementById('vision-distance-slider');
  if (!container || !rangeEl) {
    renderBabyVisionHelper();
    return;
  }

  const age = calculateBabyAge(store.appState?.babyDob);
  const stage = getActiveVisionStage(age.monthsFloat);
  const params = computeVisionOpticalParams(stage, selectedVisionDistanceCm);
  const cssBlurFilter = `blur(${params.totalBlurPx}px)`;
  const fallbackSat = Math.round(((params.redRetention + params.greenRetention + params.blueRetention) / 3) * 100);
  const fallbackCssFilter = `blur(${params.totalBlurPx}px) saturate(${fallbackSat}%) contrast(${Math.round(params.contrastBoost * 100)}%)`;

  if (Number(rangeEl.value) !== params.distanceCm) {
    rangeEl.value = String(params.distanceCm);
  }

  const canvas = document.getElementById('baby-vision-sim-canvas');
  if (canvas) canvas.style.filter = cssBlurFilter;

  const fallbackImg = document.getElementById('baby-vision-sim-fallback');
  if (fallbackImg) fallbackImg.style.filter = fallbackCssFilter;

  const sharpEl = document.getElementById('vision-sharpness-text');
  if (sharpEl) {
    sharpEl.innerHTML = `Чёткость на ${params.distanceCm} см: <strong class="text-slate-800 dark:text-slate-100">${params.sharpnessScorePct}%</strong>`;
  }

  const statusEl = document.getElementById('vision-status-label');
  if (statusEl) {
    statusEl.className = `text-[11px] font-semibold tabular-nums shrink-0 ${params.inFocusZone ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`;
    statusEl.textContent = params.inFocusZone ? 'В фокусе' : 'Размыто';
  }

  const focusOverlayEl = document.getElementById('vision-overlay-focus-text');
  if (focusOverlayEl) {
    focusOverlayEl.textContent = params.inFocusZone
      ? `В фокусе (${params.distanceCm} см — хорошо различимо)`
      : `Дальше зоны фокуса (${params.distanceCm} см — контуры размываются)`;
  }

  const headingEl = document.getElementById('vision-distance-heading');
  if (headingEl) {
    headingEl.textContent = `Проверьте дистанцию общения: ${params.distanceCm} см`;
  }

  const rulerWrap = document.getElementById('vision-distance-ruler');
  if (rulerWrap) {
    rulerWrap.innerHTML = buildDistanceRulerSvg(stage, params.distanceCm);
  }

  document.querySelectorAll('[data-vision-dist-btn]').forEach(btn => {
    const btnCm = Number(btn.getAttribute('data-vision-dist-btn'));
    const isActive = Math.abs(params.distanceCm - btnCm) <= 5;
    btn.className = `min-h-[36px] px-2.5 py-1 rounded-xl text-[11px] font-bold tabular-nums transition cursor-pointer ${
      isActive
        ? 'bg-indigo-600 text-white shadow-2xs'
        : 'bg-warmgray/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
    }`;
  });
}

function buildDistanceRulerSvg(stage, distCm) {
  const maxScaleCm = 180;
  const focusEndPct = Math.min(100, Math.round((stage.focusMaxCm / maxScaleCm) * 100));
  const recPct = Math.min(96, Math.max(8, Math.round((stage.recommendedDistanceCm / maxScaleCm) * 100)));
  const curPct = Math.min(96, Math.max(8, Math.round((distCm / maxScaleCm) * 100)));
  const inZone = distCm <= stage.focusMaxCm;

  return `
    <div class="space-y-1.5">
      <div class="relative h-9 rounded-2xl bg-stone-100 dark:bg-slate-800 border border-stone-200/80 dark:border-slate-700 overflow-hidden select-none">
        <div class="absolute inset-y-0 left-0 bg-emerald-500/18 dark:bg-emerald-500/20 border-r border-emerald-500/40" style="width:${focusEndPct}%"></div>
        <div class="absolute inset-y-0 left-2 flex items-center text-[10px] font-bold text-slate-600 dark:text-slate-300 z-10">
          Малыш (0 см)
        </div>
        <div class="absolute top-1 bottom-1 w-0.5 bg-emerald-500/70 z-10" style="left:${recPct}%" title="Оптимальная дистанция: ${stage.recommendedDistanceCm} см"></div>
        <div class="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 px-2 py-0.5 rounded-lg text-[10px] font-extrabold tabular-nums shadow-sm transition-all ${
          inZone
            ? 'bg-emerald-600 text-white'
            : 'bg-amber-500 text-white'
        }" style="left:${curPct}%">
          ${distCm} см
        </div>
      </div>
      <div class="flex items-center justify-between text-[10px] text-slate-400 tabular-nums px-0.5">
        <span>20 см (у груди)</span>
        <span class="text-emerald-600 dark:text-emerald-400 font-semibold">Фокус до ${stage.focusMaxCm >= 300 ? '3+ м' : `${stage.focusMaxCm} см`}</span>
        <span>180 см</span>
      </div>
    </div>
  `;
}

export function renderBabyVisionHelper() {
  const container = document.getElementById('advice-vision-container');
  if (!container) return;

  const appState = store.appState;
  const age = calculateBabyAge(appState?.babyDob);
  const babyStage = getVisionStageByMonths(age.monthsFloat);
  const stage = getActiveVisionStage(age.monthsFloat);
  const isBabyStage = stage.id === babyStage.id;
  const scene = getActiveVisionScene();

  const currentDist = selectedVisionDistanceCm !== null
    ? selectedVisionDistanceCm
    : (scene.id === 'room' ? Math.max(85, stage.recommendedDistanceCm) : stage.recommendedDistanceCm);

  const params = computeVisionOpticalParams(stage, currentDist);
  const babyName = (appState?.babyName || 'малыш').trim();

  const stageButtonsHtml = BABY_VISION_STAGES.map(st => {
    const isSel = st.id === stage.id;
    const isCurrentAge = st.id === babyStage.id;
    return `
      <button type="button" onclick="setVisionStage('${st.id}')" class="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 whitespace-nowrap cursor-pointer ${
        isSel
          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-2xs'
          : isCurrentAge
            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60'
            : 'bg-warmgray/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
      }">
        ${escapeHtml(st.shortLabel)}${isCurrentAge ? ' • сейчас' : ''}
      </button>
    `;
  }).join('');

  const sceneButtonsHtml = VISION_SCENES.map(sc => {
    const isSel = sc.id === scene.id;
    return `
      <button type="button" onclick="setVisionScene('${sc.id}')" class="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
        isSel
          ? 'bg-rose-500 text-white shadow-2xs'
          : 'bg-warmgray/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
      }">
        ${escapeHtml(sc.label)}
      </button>
    `;
  }).join('');

  const presetDistances = [25, 45, 75, 120, 160];
  const distanceButtonsHtml = presetDistances.map(cm => {
    const isActive = Math.abs(currentDist - cm) <= 5;
    return `
      <button type="button" data-vision-dist-btn="${cm}" onclick="setVisionDistanceCm(${cm})" class="min-h-[36px] px-2.5 py-1 rounded-xl text-[11px] font-bold tabular-nums transition cursor-pointer ${
        isActive
          ? 'bg-indigo-600 text-white shadow-2xs'
          : 'bg-warmgray/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
      }">
        ${cm} см
      </button>
    `;
  }).join('');

  const progressionCardsHtml = BABY_VISION_STAGES.map(st => {
    const isSel = st.id === stage.id;
    const isCurrentAge = st.id === babyStage.id;
    return `
      <button type="button" onclick="setVisionStage('${st.id}')" class="text-left p-3.5 rounded-2xl border transition cursor-pointer space-y-1.5 ${
        isSel
          ? 'bg-indigo-50/70 dark:bg-indigo-950/35 border-indigo-300 dark:border-indigo-700'
          : 'bg-white dark:bg-slate-900 border-stone-200/70 dark:border-slate-800 hover:border-stone-300 dark:hover:border-slate-700'
      }">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-extrabold text-slate-900 dark:text-slate-100">${escapeHtml(st.shortLabel)}</span>
          <span class="text-[11px] font-bold tabular-nums ${isCurrentAge ? 'text-rose-500' : 'text-indigo-600 dark:text-indigo-300'}">${escapeHtml(st.optimalRangeLabel)}</span>
        </div>
        <div class="text-xs font-bold text-slate-800 dark:text-slate-200 leading-snug">${escapeHtml(st.title)}</div>
        <div class="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">${escapeHtml(st.colorAbilityLabel)}</div>
      </button>
    `;
  }).join('');

  const focusBadgeText = params.inFocusZone
    ? `В фокусе (${currentDist} см — хорошо различимо)`
    : `Дальше зоны фокуса (${currentDist} см — контуры размываются)`;

  const cssBlurFilter = `blur(${params.totalBlurPx}px)`;
  const fallbackSat = Math.round(((params.redRetention + params.greenRetention + params.blueRetention) / 3) * 100);
  const fallbackCssFilter = `blur(${params.totalBlurPx}px) saturate(${fallbackSat}%) contrast(${Math.round(params.contrastBoost * 100)}%)`;

  container.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-2xs">
      <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div class="space-y-1 min-w-0">
          <div class="text-xs text-slate-500 dark:text-slate-400">
            Возраст малыша: ${escapeHtml(age.humanText)} · Оптимально сейчас: <strong class="text-slate-800 dark:text-slate-100">${escapeHtml(babyStage.optimalRangeLabel)}</strong>
          </div>
          <h2 class="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 leading-snug">
            ${escapeHtml(stage.shortLabel)} — ${escapeHtml(stage.title)}
          </h2>
        </div>
        ${!isBabyStage ? `
          <button type="button" onclick="resetVisionStageToBabyAge()" class="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-600 dark:text-rose-300 text-xs font-bold transition shrink-0 self-start cursor-pointer">
            К возрасту малыша
          </button>
        ` : ''}
      </div>

      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <span class="text-[11px] font-semibold text-slate-400 shrink-0 pr-0.5">Возраст:</span>
        ${stageButtonsHtml}
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-[11px] font-semibold text-slate-400 pr-0.5">Сцена:</span>
          ${sceneButtonsHtml}
        </div>
        <span id="vision-sharpness-text" class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          Чёткость на ${currentDist} см: <strong class="text-slate-800 dark:text-slate-100">${params.sharpnessScorePct}%</strong>
        </span>
      </div>

      <!-- Сравнение: как видит взрослый и как видит ребёнок -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-stretch">
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-xs px-0.5">
            <span class="font-bold text-slate-700 dark:text-slate-200">Как видит взрослый</span>
            <span class="text-[11px] text-slate-400">100% цвета и резкости</span>
          </div>
          <div class="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-stone-100 dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
            <img id="baby-vision-adult-img" src="${escapeHtml(scene.src)}" alt="${escapeHtml(scene.alt)}" onload="this.classList.remove('opacity-0')" onerror="this.classList.add('opacity-0')" class="w-full h-full object-cover" />
            <canvas id="baby-vision-adult-canvas" class="hidden w-full h-full object-cover"></canvas>
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-xs px-0.5 gap-2">
            <span class="font-bold text-slate-900 dark:text-slate-100 truncate">Как видит ${escapeHtml(babyName)} (${escapeHtml(stage.shortLabel)})</span>
            <span id="vision-status-label" class="text-[11px] font-semibold tabular-nums shrink-0 ${params.inFocusZone ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}">
              ${params.inFocusZone ? 'В фокусе' : 'Размыто'}
            </span>
          </div>
          <div class="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-stone-200 dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
            <canvas id="baby-vision-sim-canvas" class="hidden w-full h-full object-cover scale-[1.07] transition-all duration-150" style="filter:${cssBlurFilter};"></canvas>
            <img id="baby-vision-sim-fallback" src="${escapeHtml(scene.src)}" alt="Симуляция зрения малыша: ${escapeHtml(stage.title)}" onload="this.classList.remove('opacity-0')" onerror="this.classList.add('opacity-0')" class="w-full h-full object-cover scale-[1.07] transition-all duration-150" style="filter:${fallbackCssFilter};" />
            <div class="absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-black/80 via-black/45 to-transparent text-white text-[11px] leading-snug flex items-center justify-between gap-2">
              <span id="vision-overlay-focus-text" class="font-semibold">${escapeHtml(focusBadgeText)}</span>
              <span class="opacity-85 shrink-0 tabular-nums">${escapeHtml(stage.acuityLabel)}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Интерактивный подбор расстояния: как близко подходить -->
      <div class="pt-2 border-t border-stone-100 dark:border-slate-800 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div id="vision-distance-heading" class="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100">Проверьте дистанцию общения: ${currentDist} см</div>
            <div class="text-[11px] text-slate-500 dark:text-slate-400">Двигайте ползунок — посмотрите, на каком расстоянии лицо и игрушки теряют чёткость</div>
          </div>
          <div class="flex items-center gap-1 flex-wrap">
            ${distanceButtonsHtml}
          </div>
        </div>

        <input id="vision-distance-slider" type="range" min="20" max="180" step="5" value="${currentDist}" oninput="setVisionDistanceCm(this.value)" aria-label="Расстояние до малыша в сантиметрах" class="w-full accent-indigo-600 cursor-pointer" />

        <div id="vision-distance-ruler">
          ${buildDistanceRulerSvg(stage, currentDist)}
        </div>
      </div>
    </div>

    <!-- Как близко подходить и что видит малыш на этом этапе -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
      <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-2.5 shadow-2xs">
        <div class="text-xs text-slate-500 dark:text-slate-400">Дистанция общения · ${escapeHtml(stage.optimalRangeLabel)}</div>
        <h3 class="font-display font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100">Как близко нужно подходить</h3>
        <p class="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">${escapeHtml(stage.howCloseTip)}</p>
        <div class="pt-2 border-t border-stone-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          <strong class="text-slate-700 dark:text-slate-200">Восприятие цвета:</strong> ${escapeHtml(stage.colorAbilityLabel)}. ${escapeHtml(stage.whatBabySees)}
        </div>
      </div>

      <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-2.5 shadow-2xs">
        <div class="text-xs text-slate-500 dark:text-slate-400">Поддержка развития · ${escapeHtml(stage.shortLabel)}</div>
        <h3 class="font-display font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100">Как играть и показывать предметы</h3>
        <ul class="space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
          ${stage.playIdeas.map(tip => `<li>${escapeHtml(tip)}</li>`).join('')}
        </ul>
      </div>
    </div>

    <!-- Прогресс зрения от рождения до 1 года -->
    <div class="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-3 shadow-2xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-display font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100">Прогресс зрения от 0 до 12+ месяцев</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400">Нажмите на любой этап, чтобы сравнить чёткость, цвета и дистанцию</p>
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        ${progressionCardsHtml}
      </div>
    </div>
  `;

  hydrateVisionSimulationCanvas(scene, params);
}
