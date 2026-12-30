// Главная точка входа: связывание модулей, навигация по вкладкам, регистрация обработчиков и запуск приложения

import {
  store,
  hooks,
  mergeStateWithDefaults,
  readLocalAccounts,
  readLocalSession
} from './state.js';
import {
  getTodayIso,
  bindRuDateInputs,
  closeModal,
  scrollPageToTop,
  initGlobalHapticFeedback,
  setHapticsEnabled,
  replayAnimationClass
} from './utils.js';
import {
  setupPwaManifestAndIcons,
  downloadAppIconPng,
  warmOfflineCache,
  updateNetworkStatusUI,
  showNetworkStatusToast,
  renderPwaInstallUI,
  triggerPwaInstall,
  dismissPwaBanner,
  initPwaListeners,
  registerAppServiceWorker,
  ensureWebPushSubscription
} from './pwa.js';
import {
  flushPendingSync,
  flushSyncOnBackground,
  syncSavedSessionFromCloud,
  refreshAccountFromCloud,
  ensureRealtimeWatchdog,
  switchAuthMode,
  selectAuthInviteRole,
  handleAuthSubmit,
  toggleAuthPasswordVisibility,
  logoutAccount
} from './firebase.js';
import {
  renderHeaderBabyInfo,
  toggleSleepDebtDetails,
  toggleScheduleForecast,
  openPlanEventDetail,
  runPlanEventAction,
  openSleepDebtInfoModal,
  renderHereAndNowWidget,
  evaluateSmartNotifications,
  handleSmartNotifAction,
  snoozeSmartNotif,
  openNotificationsModal,
  toggleNotifSetting,
  requestBrowserPushPermission,
  clearNotifHistory,
  applyThemeMode,
  setThemeMode,
  cycleThemeMode,
  openProfileModal,
  selectProfileGender,
  selectProfileCaregiverRole,
  selectInviteTtl,
  generateFamilyInviteUI,
  revokeFamilyInviteUI,
  copyFamilyInviteCode,
  previewHapticsSetting,
  updateProfileNightSleepPreview,
  applyProfileNightSleepPreset,
  saveProfileSettings
} from './ui-shell.js';
import {
  renderSolidsMatrixSummary,
  openSolidsMatrixModal,
  setSolidsMatrixCategory,
  setSolidsMatrixStatusFilter,
  setSolidsMatrixAllergenFilter,
  setSolidsMatrixSearch,
  toggleSolidsMatrixCustomForm,
  addCustomSolidsFood,
  selectSolidsMatrixFood,
  quickToggleSolidsFoodTried,
  updateSolidsFoodField,
  logSolidsFoodToJournalFromMatrix,
  syncSolidsMatrixFromLog
} from './tabs/solids-matrix.js';
import {
  renderMilkBankSummary,
  renderMilkBankModal,
  openMilkBankModal,
  toggleMilkPumpForm,
  toggleMilkFeedingEnded,
  setMilkBankFilter,
  selectMilkPumpStorage,
  adjustPumpMl,
  updatePumpTotalPreview,
  togglePumpingTimer,
  updatePumpingTimerClock,
  savePumpingSession,
  useMilkBatchForFeeding,
  markMilkBatchUsed,
  moveMilkBatchStorage,
  restoreMilkBatch,
  deleteMilkBatch
} from './tabs/milk-bank.js';
import {
  openNightMode,
  closeNightMode,
  toggleNightLightScreen,
  setNightLightWarmth,
  setNightLightBrightness,
  toggleNightLightWakeLock,
  cycleNightDimLevel,
  nightSelectFeedingSubtype,
  nightSelectFirstBreast,
  nightToggleTimer,
  nightQuickCare,
  updateNightModeClock,
  renderNightMode,
  maybeAutoOpenNightMode
} from './night-mode.js';
import {
  filterWeekRange,
  jumpToWeekNumber,
  jumpToCurrentBabyWeek,
  selectWeek,
  toggleMilestone,
  renderDevelopmentTab
} from './tabs/development.js';
import {
  acceptBreastfeedingWeanPrompt,
  dismissBreastfeedingWeanPrompt,
  setFeedingSubtype,
  setFeedingFirstBreast,
  switchFeedingToBothDuringTimer,
  setSolidsCategory,
  pickSolidsQuickProduct,
  saveSolidsFeedingNow,
  toggleActiveSleepType,
  toggleTimer,
  addQuickCareLog,
  openManualLogModal,
  openEditJournalLogModal,
  onManualLogTypeChange,
  onManualLogSubtypeChange,
  onManualLogLiveToggle,
  syncManualLogEndFromStartOrDuration,
  syncManualLogDurationFromEnd,
  saveManualLog,
  deleteJournalLog,
  confirmDeleteJournalLog,
  cancelDeleteJournalLog,
  shiftJournalDate,
  resetJournalDateToToday,
  jumpToLatestJournalDate,
  setRhythmDays,
  setRhythmFilter,
  openRhythmDayDetail,
  setRhythmDayModalFilter,
  setRhythmDayZoom,
  shiftRhythmDayDetail,
  jumpToJournalDayFromRhythm,
  updateLiveTimersClock,
  renderRhythmAnalytics,
  renderJournalDayStats,
  renderJournalLogsList,
  openWeeklyDigestDetail,
  openJournalMetricDetail,
  renderJournalTab
} from './tabs/journal.js';
import {
  openHealthTeethSection,
  renderTeethChart,
  openToothModal,
  toggleTempToothSymptom,
  saveToothRecord,
  setVaccineFilter,
  renderVaccinesList,
  openVaccineModal,
  saveVaccineRecord,
  setDoctorFilter,
  renderDoctorsSection,
  openCheckupModal,
  toggleCheckupSpecialist,
  markAllCheckupSpecialists,
  clearCheckupScheduledDate,
  saveCheckupRecord,
  openCustomVisitModal,
  pickCustomVisitSpecialist,
  saveCustomVisit,
  toggleCustomVisitDone,
  deleteCustomVisitFromModal
} from './tabs/health.js';
import {
  setGrowthMetric,
  setGrowthZoom,
  shiftGrowthChartScroll,
  scrollGrowthChartToCurrentAge,
  onGrowthChartScroll,
  selectGrowthPoint,
  addGrowthRecord,
  deleteGrowthRecord,
  renderGrowthTab
} from './tabs/growth.js';
import {
  renderSymptoms,
  setAdviceSubtab,
  setAdviceCategory,
  setAdviceAgeFilter,
  setDailyExerciseStage,
  resetDailyExerciseStageToBabyAge,
  setDailyExerciseCategory,
  toggleDailyExercise,
  resetTodayDailyExercises
} from './tabs/symptoms.js';
import {
  setVisionStage,
  resetVisionStageToBabyAge,
  setVisionScene,
  setVisionDistanceCm
} from './tabs/vision.js';
import {
  setHomeSafetyStage,
  resetHomeSafetyStageToBabyAge,
  toggleHomeSafetyItem,
  setSleepInsightsDays,
  setWeatherTemp,
  setWeatherMode,
  toggleWeatherWind,
  fetchLocalWeatherByGeo,
  toggleWardrobeSizeGuide,
  saveWardrobeSizes,
  setPackingListId,
  togglePackingItem,
  resetPackingListChecks,
  addPackingCustomItem,
  deletePackingCustomItem
} from './tabs/advice-tools.js';
import {
  renderQuietNapCalculator,
  updateQuietNapLiveClock,
  setQuietNapScenario,
  setQuietNapCustomMinutes,
  setQuietNapPlanStartMode,
  setQuietNapPlanStartTime,
  toggleQuietNapSleepTimer,
  toggleQuietNapActivityCheck
} from './tabs/quiet-nap.js';
import { addDiaryEntry, deleteDiaryEntry, renderDiaryTab } from './tabs/diary.js';
import {
  renderMonthlyRecapCard,
  shiftMonthlyRecapMonth,
  downloadMonthlyRecapPng
} from './monthly-card.js';
import {
  exportAccountBackupJson,
  exportJournalCsv,
  exportHealthCalendarIcs
} from './export-tools.js';
import {
  syncAchievementsState,
  renderProfileAchievementsCard,
  openAchievementsModal,
  setAchievementsFilter,
  openAchievementDetail,
  closeAchievementDetail,
  openAchievementFromToast
} from './achievements.js';
import {
  openVoiceJournalModal,
  closeVoiceJournalModal,
  toggleVoiceListening,
  onVoiceCommandTextInput,
  onVoiceCommandKeyDown,
  toggleVoiceAutoExecute,
  pickVoiceExample,
  applyParsedVoiceCommand,
  undoLastVoiceCommand
} from './tabs/voice-input.js';

function switchTab(tabName, options = {}) {
  const changedTab = store.activeTab !== tabName;
  store.activeTab = tabName;
  let activeSection = null;
  document.querySelectorAll('.tab-section').forEach(sec => {
    const isMatch = sec.id === `tab-${tabName}`;
    sec.classList.toggle('hidden', !isMatch);
    if (isMatch) activeSection = sec;
  });
  if (activeSection && (changedTab || options?.animate)) {
    replayAnimationClass(activeSection, 'tab-enter-anim');
  }

  document.querySelectorAll('.desktop-nav-btn').forEach(btn => {
    const isCurrent = btn.getAttribute('data-tab') === tabName;
    btn.className = isCurrent
      ? 'desktop-nav-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 text-rose-500 shadow-2xs transition'
      : 'desktop-nav-btn px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition';
  });

  document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
    const isCurrent = btn.getAttribute('data-tab') === tabName;
    btn.className = isCurrent
      ? 'mobile-nav-btn min-h-[60px] min-w-[60px] flex-1 shrink-0 flex flex-col items-center justify-center px-2 py-2 rounded-2xl text-[11px] leading-tight font-extrabold bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 transition'
      : 'mobile-nav-btn min-h-[60px] min-w-[60px] flex-1 shrink-0 flex flex-col items-center justify-center px-2 py-2 rounded-2xl text-[11px] leading-tight font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition';
  });

  if (tabName === 'development') renderDevelopmentTab();
  if (tabName === 'journal') renderJournalTab();
  if (tabName === 'health') {
    renderTeethChart();
    renderVaccinesList();
    renderDoctorsSection();
  }
  if (tabName === 'growth') renderGrowthTab();
  if (tabName === 'symptoms') renderSymptoms();
  if (tabName === 'diary') renderDiaryTab();

  if (!options?.preserveScroll) {
    scrollPageToTop();
  }
}

function renderAll() {
  syncAchievementsState({ silent: !store.appState.achievementsInitialized });
  renderHeaderBabyInfo();
  renderHereAndNowWidget();
  evaluateSmartNotifications();
  renderNightMode();
  renderMilkBankModal();
  switchTab(store.activeTab, { preserveScroll: true });
}

function enterMainApp() {
  store.activeTab = 'journal';
  const gate = document.getElementById('auth-gate-screen');
  if (gate) gate.classList.add('hidden');
  applyThemeMode(store.appState.themeMode || 'auto');
  setHapticsEnabled(store.appState.hapticsEnabled !== false);
  renderPwaInstallUI();
  syncAchievementsState({ silent: true });
  renderAll();
  scrollPageToTop();
  maybeAutoOpenNightMode({ forceOnLaunch: true });
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    ensureWebPushSubscription(store.currentAccountLogin || '', null).catch(() => {});
  }
}

// Привязываем кросс-модульные хуки
Object.assign(hooks, {
  renderAll,
  renderHereAndNowWidget,
  evaluateSmartNotifications,
  updateNetworkStatusUI,
  renderPwaInstallUI,
  applyThemeMode,
  switchTab,
  toggleTimer,
  addQuickCareLog,
  flushPendingSync,
  refreshAccountFromCloud,
  enterMainApp,
  openNightMode,
  renderNightMode,
  maybeAutoOpenNightMode,
  renderSolidsMatrixSummary,
  syncSolidsMatrixFromLog,
  renderMilkBankSummary,
  renderMilkBankModal,
  renderMonthlyRecapCard,
  renderJournalLogsList,
  renderProfileAchievementsCard,
  renderQuietNapCalculator,
  syncAchievementsBeforeSave: () => syncAchievementsState({ silent: !store.appState.achievementsInitialized })
});

// Регистрируем обработчики для inline-атрибутов HTML
Object.assign(window, {
  switchAuthMode,
  selectAuthInviteRole,
  handleAuthSubmit,
  toggleAuthPasswordVisibility,
  switchTab,
  showNetworkStatusToast,
  openNotificationsModal,
  cycleThemeMode,
  openProfileModal,
  filterWeekRange,
  jumpToWeekNumber,
  jumpToCurrentBabyWeek,
  selectWeek,
  toggleMilestone,
  acceptBreastfeedingWeanPrompt,
  dismissBreastfeedingWeanPrompt,
  setFeedingSubtype,
  setFeedingFirstBreast,
  switchFeedingToBothDuringTimer,
  setSolidsCategory,
  pickSolidsQuickProduct,
  saveSolidsFeedingNow,
  toggleActiveSleepType,
  toggleTimer,
  addQuickCareLog,
  openManualLogModal,
  openEditJournalLogModal,
  onManualLogTypeChange,
  onManualLogSubtypeChange,
  onManualLogLiveToggle,
  syncManualLogEndFromStartOrDuration,
  syncManualLogDurationFromEnd,
  saveManualLog,
  deleteJournalLog,
  confirmDeleteJournalLog,
  cancelDeleteJournalLog,
  shiftJournalDate,
  resetJournalDateToToday,
  jumpToLatestJournalDate,
  setRhythmDays,
  setRhythmFilter,
  openRhythmDayDetail,
  setRhythmDayModalFilter,
  setRhythmDayZoom,
  shiftRhythmDayDetail,
  jumpToJournalDayFromRhythm,
  openWeeklyDigestDetail,
  openJournalMetricDetail,
  setVaccineFilter,
  openToothModal,
  toggleTempToothSymptom,
  saveToothRecord,
  openVaccineModal,
  saveVaccineRecord,
  setDoctorFilter,
  openCheckupModal,
  toggleCheckupSpecialist,
  markAllCheckupSpecialists,
  clearCheckupScheduledDate,
  saveCheckupRecord,
  openCustomVisitModal,
  pickCustomVisitSpecialist,
  saveCustomVisit,
  toggleCustomVisitDone,
  deleteCustomVisitFromModal,
  setGrowthMetric,
  setGrowthZoom,
  shiftGrowthChartScroll,
  scrollGrowthChartToCurrentAge,
  onGrowthChartScroll,
  selectGrowthPoint,
  addGrowthRecord,
  deleteGrowthRecord,
  renderSymptoms,
  setAdviceSubtab,
  setAdviceCategory,
  setAdviceAgeFilter,
  setDailyExerciseStage,
  resetDailyExerciseStageToBabyAge,
  setDailyExerciseCategory,
  toggleDailyExercise,
  resetTodayDailyExercises,
  setVisionStage,
  resetVisionStageToBabyAge,
  setVisionScene,
  setVisionDistanceCm,
  setHomeSafetyStage,
  resetHomeSafetyStageToBabyAge,
  toggleHomeSafetyItem,
  setSleepInsightsDays,
  setWeatherTemp,
  setWeatherMode,
  toggleWeatherWind,
  fetchLocalWeatherByGeo,
  toggleWardrobeSizeGuide,
  saveWardrobeSizes,
  setPackingListId,
  togglePackingItem,
  resetPackingListChecks,
  addPackingCustomItem,
  deletePackingCustomItem,
  setQuietNapScenario,
  setQuietNapCustomMinutes,
  setQuietNapPlanStartMode,
  setQuietNapPlanStartTime,
  toggleQuietNapSleepTimer,
  toggleQuietNapActivityCheck,
  addDiaryEntry,
  deleteDiaryEntry,
  shiftMonthlyRecapMonth,
  downloadMonthlyRecapPng,
  exportAccountBackupJson,
  exportJournalCsv,
  exportHealthCalendarIcs,
  closeModal,
  previewHapticsSetting,
  updateProfileNightSleepPreview,
  applyProfileNightSleepPreset,
  saveProfileSettings,
  selectProfileGender,
  selectProfileCaregiverRole,
  selectInviteTtl,
  generateFamilyInviteUI,
  revokeFamilyInviteUI,
  copyFamilyInviteCode,
  setThemeMode,
  triggerPwaInstall,
  dismissPwaBanner,
  downloadAppIconPng,
  logoutAccount,
  toggleNotifSetting,
  requestBrowserPushPermission,
  clearNotifHistory,
  handleSmartNotifAction,
  snoozeSmartNotif,
  toggleSleepDebtDetails,
  toggleScheduleForecast,
  openPlanEventDetail,
  runPlanEventAction,
  openSleepDebtInfoModal,
  openHealthTeethSection,
  openSolidsMatrixModal,
  setSolidsMatrixCategory,
  setSolidsMatrixStatusFilter,
  setSolidsMatrixAllergenFilter,
  setSolidsMatrixSearch,
  toggleSolidsMatrixCustomForm,
  addCustomSolidsFood,
  selectSolidsMatrixFood,
  quickToggleSolidsFoodTried,
  updateSolidsFoodField,
  logSolidsFoodToJournalFromMatrix,
  openNightMode,
  closeNightMode,
  toggleNightLightScreen,
  setNightLightWarmth,
  setNightLightBrightness,
  toggleNightLightWakeLock,
  cycleNightDimLevel,
  nightSelectFeedingSubtype,
  nightSelectFirstBreast,
  nightToggleTimer,
  nightQuickCare,
  openMilkBankModal,
  toggleMilkPumpForm,
  toggleMilkFeedingEnded,
  setMilkBankFilter,
  selectMilkPumpStorage,
  adjustPumpMl,
  updatePumpTotalPreview,
  togglePumpingTimer,
  savePumpingSession,
  useMilkBatchForFeeding,
  markMilkBatchUsed,
  moveMilkBatchStorage,
  restoreMilkBatch,
  deleteMilkBatch,
  openAchievementsModal,
  setAchievementsFilter,
  openAchievementDetail,
  closeAchievementDetail,
  openAchievementFromToast,
  openVoiceJournalModal,
  closeVoiceJournalModal,
  toggleVoiceListening,
  onVoiceCommandTextInput,
  onVoiceCommandKeyDown,
  toggleVoiceAutoExecute,
  pickVoiceExample,
  applyParsedVoiceCommand,
  undoLastVoiceCommand
});

async function initApp() {
  const todayIso = getTodayIso();
  const authDob = document.getElementById('auth-baby-dob');
  const growthDate = document.getElementById('growth-date-input');
  const diaryDate = document.getElementById('diary-date-input');
  if (authDob && !authDob.value) authDob.value = todayIso;
  if (growthDate && !growthDate.value) growthDate.value = todayIso;
  if (diaryDate && !diaryDate.value) diaryDate.value = todayIso;

  bindRuDateInputs();
  initGlobalHapticFeedback();
  initPwaListeners();
  registerAppServiceWorker().catch(() => {});
  setupPwaManifestAndIcons();
  warmOfflineCache();
  updateNetworkStatusUI();
  applyThemeMode('auto');

  const savedLogin = readLocalSession();
  const localAccounts = readLocalAccounts();
  if (savedLogin && localAccounts[savedLogin]) {
    store.currentAccountLogin = savedLogin;
    store.currentAccountPassHash = localAccounts[savedLogin].passHash || '';
    store.currentAccountCreatedAt = localAccounts[savedLogin].createdAt || localAccounts[savedLogin].state?.accountCreatedAt || null;
    store.pendingSyncState = Boolean(localAccounts[savedLogin].pendingSync);
    store.initialCloudSyncDone = false;
    store.appState = mergeStateWithDefaults(localAccounts[savedLogin].state);
    enterMainApp();
    syncSavedSessionFromCloud(savedLogin);
  } else if (Object.keys(localAccounts).length > 0) {
    switchAuthMode('login');
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg && msg.type === 'NOTIF_CLICK' && store.currentAccountLogin) {
        switchTab(msg.tab || 'journal');
      }
    });
  }

  const refreshAndSyncNotifications = () => {
    if (!store.currentAccountLogin) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      flushSyncOnBackground();
      return;
    }
    renderHereAndNowWidget();
    evaluateSmartNotifications();
    renderNightMode();
    refreshAccountFromCloud();
  };

  document.addEventListener('visibilitychange', refreshAndSyncNotifications);
  window.addEventListener('focus', refreshAndSyncNotifications);
  window.addEventListener('pagehide', flushSyncOnBackground);
  window.addEventListener('beforeunload', flushSyncOnBackground);

  setInterval(() => {
    if (!store.currentAccountLogin) return;
    updateLiveTimersClock();
    updateNightModeClock();
    updatePumpingTimerClock();
    updateQuietNapLiveClock();
  }, 1000);

  setInterval(() => {
    if (!store.currentAccountLogin) return;
    renderHereAndNowWidget();
    evaluateSmartNotifications();
    maybeAutoOpenNightMode();
    renderNightMode();
    if (store.activeTab === 'journal') {
      renderRhythmAnalytics();
      renderJournalDayStats();
    }
    if (store.activeTab === 'diary') {
      renderMilkBankSummary();
    }
    if (store.activeTab === 'symptoms') {
      renderQuietNapCalculator();
    }
    renderMilkBankModal();
    ensureRealtimeWatchdog();
  }, 30000);
}

initApp();
