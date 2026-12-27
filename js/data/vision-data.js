// Справочник возрастного развития зрения малыша (0–12+ мес.) и расчёт оптических параметров симуляции

export const VISION_SCENES = [
  {
    id: 'face',
    label: 'Лицо мамы рядом',
    src: './assets/vision/vision_scene_face.jpg',
    fallbackSrcs: [
      '/assets/vision/vision_scene_face.jpg',
      './src/assets/images/vision_scene_face_1798370044593.jpg',
      '/src/assets/images/vision_scene_face_1798370044593.jpg'
    ],
    alt: 'Мама улыбается малышу рядом и держит чёрно-белую погремушку и красное кольцо',
    defaultDistanceCm: 25,
    caption: 'Крупный план: черты лица, контрастная погремушка и красное колечко'
  },
  {
    id: 'room',
    label: 'Комната и игрушки',
    src: './assets/vision/vision_scene_room.jpg',
    fallbackSrcs: [
      '/assets/vision/vision_scene_room.jpg',
      './src/assets/images/vision_scene_room_1798370045538.jpg',
      '/src/assets/images/vision_scene_room_1798370045538.jpg'
    ],
    alt: 'Солнечная детская с радужными кубиками, жёлтой уткой, зелёным растением и мамой на коврике',
    defaultDistanceCm: 95,
    caption: 'Пространство детской: цвета радуги, игрушки на коврике и мама дальше'
  }
];

export const BABY_VISION_STAGES = [
  {
    id: 'v_0_1',
    minMonths: 0,
    maxMonths: 1,
    shortLabel: '0–1 мес.',
    title: 'Мир контрастов и теней вблизи',
    optimalRangeLabel: '20–30 см',
    recommendedDistanceCm: 25,
    focusMaxCm: 35,
    acuityLabel: 'около 5% от взрослого',
    colorAbilityLabel: 'оттенки серого, свет и тень',
    baseBlurPx: 9.5,
    redRetention: 0.05,
    greenRetention: 0.04,
    blueRetention: 0.04,
    contrastBoost: 1.22,
    howCloseTip: 'Наклоняйтесь лицом на 20–30 см — это ровно расстояние от груди или локтевого сгиба до вашего лица. Дальше 35–40 см черты уже расплываются в мягкое пятно.',
    whatBabySees: 'Сетчатка только учится передавать сигнал: малыш почти не различает пастельные тона, зато чётко ловит границу чёрного и белого, линию роста волос, глаза и контур улыбки.',
    playIdeas: [
      'Показывайте чёрно-белые карточки на расстоянии 25 см и ждите 4–5 секунд, пока взгляд сфокусируется.',
      'Слегка двигайте своим лицом влево-вправо: живая мимика привлекает сильнее любых мобилей.',
      'Приглушайте резкий верхний свет — полумрак помогает глазкам легче раскрываться.'
    ]
  },
  {
    id: 'v_1_2',
    minMonths: 1,
    maxMonths: 2.8,
    shortLabel: '1–2 мес.',
    title: 'Первые тёплые краски и улыбка',
    optimalRangeLabel: '25–45 см',
    recommendedDistanceCm: 35,
    focusMaxCm: 50,
    acuityLabel: 'около 8–10%',
    colorAbilityLabel: 'проступает красный и оранжевый',
    baseBlurPx: 6.0,
    redRetention: 0.56,
    greenRetention: 0.16,
    blueRetention: 0.08,
    contrastBoost: 1.14,
    howCloseTip: 'Оптимально общаться с 25–45 см: от груди до вытянутого предплечья. С другого конца комнаты малыш слышит голос, но ещё не видит вашего выражения лица.',
    whatBabySees: 'Красные и тёплые оранжевые предметы начинают выделяться на сером фоне. Глаза уже удерживают ваше лицо и отвечают первой осознанной улыбкой.',
    playIdeas: [
      'Держите красную или контрастную погремушку на 30–35 см и медленно ведите по дуге.',
      'Чередуйте наклон к левой и правой стороне кроватки, чтобы обе стороны тренировались равномерно.'
    ]
  },
  {
    id: 'v_3_4',
    minMonths: 2.8,
    maxMonths: 5,
    shortLabel: '3–4 мес.',
    title: 'Яркий центр комнаты и сочные цвета',
    optimalRangeLabel: '40–75 см',
    recommendedDistanceCm: 55,
    focusMaxCm: 85,
    acuityLabel: 'около 15–20%',
    colorAbilityLabel: 'красный, жёлтый, зелёный',
    baseBlurPx: 3.4,
    redRetention: 0.86,
    greenRetention: 0.72,
    blueRetention: 0.34,
    contrastBoost: 1.08,
    howCloseTip: 'Теперь малыш хорошо узнаёт вас с 40–75 см (на коврике или над шезлонгом), но для знакомства с новой игрушкой по-прежнему подносите её ближе 50 см.',
    whatBabySees: 'Оба глаза всё точнее смотрят синхронно. К красному добавляются жёлтый и зелёный, игрушки на дуге больше не выглядят плоскими пятнами.',
    playIdeas: [
      'Вешайте игрушки на дуге коврика на уровне груди (около 30–40 см), а не высоко над головой.',
      'Поддерживайте игру в «гляделки» — в 3–4 месяца малыш учится тянуться к цели по зрению.'
    ]
  },
  {
    id: 'v_5_6',
    minMonths: 5,
    maxMonths: 7,
    shortLabel: '5–6 мес.',
    title: 'Полный спектр и чувство глубины',
    optimalRangeLabel: 'до 1–1.5 м',
    recommendedDistanceCm: 95,
    focusMaxCm: 150,
    acuityLabel: 'около 30–35%',
    colorAbilityLabel: 'почти все цвета, включая синий',
    baseBlurPx: 1.7,
    redRetention: 0.95,
    greenRetention: 0.91,
    blueRetention: 0.84,
    contrastBoost: 1.04,
    howCloseTip: 'Ребёнок уверенно видит вас на расстоянии 1–1.5 метра по комнате и оборачивается, когда вы подходите. Мелкие детали книги лучше показывать на 35–45 см.',
    whatBabySees: 'Включается полноценное 3D-зрение (оценка глубины и расстояния до игрушки). Проявляются синие, голубые и нежные пастельные оттенки.',
    playIdeas: [
      'Кладитe яркую игрушку чуть дальше вытянутой руки (60–80 см), чтобы стимулировать перевороты и подползание.',
      'Рассматривайте крупные книжки из плотного картона с простыми цветными рисунками.'
    ]
  },
  {
    id: 'v_7_9',
    minMonths: 7,
    maxMonths: 10,
    shortLabel: '7–9 мес.',
    title: 'Вся комната и зоркость к мелочам',
    optimalRangeLabel: '2–3 м (вся комната)',
    recommendedDistanceCm: 120,
    focusMaxCm: 260,
    acuityLabel: 'около 45–55%',
    colorAbilityLabel: 'богатая палитра и оттенки',
    baseBlurPx: 0.7,
    redRetention: 0.98,
    greenRetention: 0.97,
    blueRetention: 0.95,
    contrastBoost: 1.02,
    howCloseTip: 'Подходить вплотную уже не обязательно — малыш замечает вашу улыбку с другого конца комнаты и ищет взглядом игрушки, упавшие с высокого стульчика.',
    whatBabySees: 'Детальное ближнее зрение позволяет находить крошки на столике и отрабатывать пинцетный захват, а дальние предметы лишь слегка мягче, чем у взрослого.',
    playIdeas: [
      'Играйте в «ку-ку» из-за угла или за платком на расстоянии 1–2 метров.',
      'Следите за безопасностью пола: малыш уже замечает самые мелкие соринки и пуговицы.'
    ]
  },
  {
    id: 'v_10_12',
    minMonths: 10,
    maxMonths: 60,
    shortLabel: '10–12+ мес.',
    title: 'Чёткий мир вблизи и вдали',
    optimalRangeLabel: 'как у взрослого (3 м+)',
    recommendedDistanceCm: 135,
    focusMaxCm: 500,
    acuityLabel: 'приближается к 70–100%',
    colorAbilityLabel: 'полный цветовой спектр',
    baseBlurPx: 0,
    redRetention: 1.0,
    greenRetention: 1.0,
    blueRetention: 1.0,
    contrastBoost: 1.0,
    howCloseTip: 'Ребёнок чётко видит вас и через всю комнату, и на прогулке, точно оценивая высоту ступеньки или расстояние до дивана при первых шагах.',
    whatBabySees: 'Высокая острота вдаль и вблизи, уверенное различение полутонов и быстрое переключение фокуса с близкой игрушки на взрослого у двери.',
    playIdeas: [
      'Ищите знакомые предметы на картинках и называйте оттенки на прогулке.',
      'Перекатывайте мяч друг другу на 2–3 метра, тренируя слежение в движении.'
    ]
  }
];

export function getVisionStageByMonths(monthsFloat) {
  const m = Math.max(0, Number(monthsFloat) || 0);
  for (const st of BABY_VISION_STAGES) {
    if (m >= st.minMonths && m < st.maxMonths) return st;
  }
  return BABY_VISION_STAGES[BABY_VISION_STAGES.length - 1];
}

export function computeVisionOpticalParams(stage, distanceCm = 35) {
  const st = stage || BABY_VISION_STAGES[0];
  const dist = Math.max(20, Math.min(200, Number(distanceCm) || st.recommendedDistanceCm));
  const excessCm = Math.max(0, dist - st.focusMaxCm);
  // За пределами зоны фокуса расплывчатость нарастает пропорционально дистанции
  const distanceBlurFactor = st.focusMaxCm >= 300
    ? 0
    : excessCm > 0
      ? Math.min(10, (excessCm / Math.max(30, st.focusMaxCm)) * 4.8)
      : 0;

  const closeAdvantageRatio = dist <= st.focusMaxCm ? Math.max(0.45, dist / Math.max(25, st.focusMaxCm)) : 1;
  const effectiveBaseBlur = st.baseBlurPx * (0.65 + 0.35 * closeAdvantageRatio);
  const totalBlurPx = Number(Math.min(16, effectiveBaseBlur + distanceBlurFactor).toFixed(1));
  const inFocusZone = dist <= st.focusMaxCm;
  const sharpnessScorePct = Math.max(8, Math.min(100, Math.round(100 - totalBlurPx * 6.2)));

  return {
    distanceCm: dist,
    totalBlurPx,
    inFocusZone,
    sharpnessScorePct,
    redRetention: st.redRetention,
    greenRetention: st.greenRetention,
    blueRetention: st.blueRetention,
    contrastBoost: st.contrastBoost
  };
}
