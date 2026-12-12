import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense, type SetStateAction } from 'react';
import {
  ViewMode,
  CalendarEvent,
  EventCategory,
  AppSettings,
  ActiveNotification,
  ThemeMode,
  ReminderOffset,
} from './types/calendar';
import { WeatherLocation } from './types/weather';
import { CountdownItem } from './types/countdown';
import {
  loadEventsFromStorage,
  saveEventsToStorage,
  loadCategoriesFromStorage,
  saveCategoriesToStorage,
  loadSettingsFromStorage,
  saveSettingsToStorage,
} from './utils/storage';
import {
  loadCountdownsFromStorage,
  saveCountdownsToStorage,
} from './utils/countdownStorage';
import { refreshAll, syncAllAppData } from './utils/liveDataSync';
import {
  getSavedLocation,
  saveSavedLocation,
  fetchWeatherData,
  getLocalizedDefaultLocation,
} from './utils/weatherService';
import { getHolidayForDate, syncRegionalHolidaysOnline } from './utils/holidayParser';
import {
  detectSystemLanguage,
  getTranslation,
  getExtraLabels,
  isRtlLanguage,
} from './utils/i18n';
import { toDateString, parseDate, getEventsForDate } from './utils/dateUtils';
import { advanceRecurringTaskOnComplete } from './utils/ticktickEngine';
import { triggerHaptic } from './utils/haptics';
import {
  BACK_PRIORITY,
  canSystemBack,
  getTopSystemBackLayer,
  triggerSystemBack,
  useSystemBackHost,
  useSystemBackLayer,
} from './utils/systemBack';
import { runSharedTransition, sharedTransitionStyle } from './utils/viewTransitions';
import { isSmartTvEnvironment, useSpatialNavigation } from './utils/spatialNavigation';
import {
  BellRing,
  Calendar as CalendarIcon,
  Check,
  Clock,
  GraduationCap,
  Heart,
  Plus,
  RotateCcw,
  Scale,
  X,
} from 'lucide-react';
import { SystemBackEdgeIndicator } from './components/SystemBackEdgeIndicator';
import { ModuleErrorBoundary } from './components/ModuleErrorBoundary';

// Eager Core Components
import { Header } from './components/Header';
import { BottomDock, MainNavTab } from './components/BottomDock';
import { MonthView } from './components/MonthView';
import type { ToolSubTab } from './components/ToolsView';

// Eager Light Chrome & Notification Helpers
import { CrossTimezoneSidebar } from './components/CrossTimezoneSidebar';
import { NotificationToast, playReminderSound } from './components/NotificationToast';
import {
  dispatchSystemNotification,
  hasFiredNotificationKey,
  markFiredNotificationKey,
} from './utils/systemNotifications';
import type { LawsInitialTarget } from './components/LawsModal';
import {
  type NoteOpenIntent,
  type UnifiedNote,
  getDueNoteRemindersIdb,
  saveNoteIdb,
  getNotePreviewText,
} from './utils/notesDb';
import {
  loadCountdownsIdb,
  replaceAllCountdownsIdb,
  scheduleIdleOfflineDbPrewarm,
  syncTasksToTodosIdb,
} from './utils/offlineDb';
import { normalizeCountdownList } from './utils/countdownEngine';

// Lazy-Loaded Non-First-Screen Views & Modals
const WeekView = lazy(() => import('./components/WeekView').then((m) => ({ default: m.WeekView })));
const DayView = lazy(() => import('./components/DayView').then((m) => ({ default: m.DayView })));
const DateScheduleModal = lazy(() => import('./components/DateScheduleModal').then((m) => ({ default: m.DateScheduleModal })));
const EventModal = lazy(() => import('./components/EventModal').then((m) => ({ default: m.EventModal })));
const EventDetailModal = lazy(() => import('./components/EventDetailModal').then((m) => ({ default: m.EventDetailModal })));
const SearchModal = lazy(() => import('./components/SearchModal').then((m) => ({ default: m.SearchModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const PrivacyBadgeModal = lazy(() => import('./components/PrivacyBadgeModal').then((m) => ({ default: m.PrivacyBadgeModal })));
const VoiceModal = lazy(() => import('./components/VoiceModal').then((m) => ({ default: m.VoiceModal })));
const AgendaView = lazy(() => import('./components/AgendaView').then((m) => ({ default: m.AgendaView })));
const ExploreLearningView = lazy(() => import('./components/ExploreLearningView').then((m) => ({ default: m.ExploreLearningView })));
const YearView = lazy(() => import('./components/YearView').then((m) => ({ default: m.YearView })));
const ToolsView = lazy(() => import('./components/ToolsView').then((m) => ({ default: m.ToolsView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const WorldClockModal = lazy(() => import('./components/WorldClockModal').then((m) => ({ default: m.WorldClockModal })));
const WeatherModal = lazy(() => import('./components/WeatherModal').then((m) => ({ default: m.WeatherModal })));
const KeepNotesModal = lazy(() => import('./components/KeepNotesModal').then((m) => ({ default: m.KeepNotesModal })));
const HealthModal = lazy(() => import('./components/HealthModal').then((m) => ({ default: m.HealthModal })));
const LawsModal = lazy(() => import('./components/LawsModal').then((m) => ({ default: m.LawsModal })));
const ExploreEnglishModal = lazy(() => import('./components/ExploreEnglishModal').then((m) => ({ default: m.ExploreEnglishModal })));

export function App() {
  // Core state
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  // Requirement 1: Restored 'settings' tab, moved countdowns to tools
  const [mainTab, setMainTab] = useState<MainNavTab>('calendar');
  const [tabHistory, setTabHistory] = useState<MainNavTab[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [viewModeHistory, setViewModeHistory] = useState<ViewMode[]>([]);

  const [events, setEvents] = useState<CalendarEvent[]>(() => loadEventsFromStorage());
  const [categories, setCategories] = useState<EventCategory[]>(() => loadCategoriesFromStorage());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettingsFromStorage());
  const [countdowns, setCountdowns] = useState<CountdownItem[]>(() => loadCountdownsFromStorage());

  // Location for Weather & Calendar Cross-Timezone (Localized fallback on fresh install)
  const [weatherLocation, setWeatherLocation] = useState<WeatherLocation>(() =>
    getSavedLocation() || getLocalizedDefaultLocation(settings.language)
  );

  // Modals state
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [selectedEventForModal, setSelectedEventForModal] = useState<Partial<CalendarEvent> | undefined>(undefined);

  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedEventForDetail, setSelectedEventForDetail] = useState<CalendarEvent | null>(null);

  const [isDateScheduleModalOpen, setIsDateScheduleModalOpen] = useState(false);
  const [selectedDateForSchedule, setSelectedDateForSchedule] = useState<string>(() => toDateString(new Date()));

  const [isWeatherModalOpen, setIsWeatherModalOpen] = useState(false);
  const [weatherTargetDate, setWeatherTargetDate] = useState<string>(() => toDateString(new Date()));

  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [isKeepNotesModalOpen, setIsKeepNotesModalOpen] = useState(false);
  const [isHealthModalOpen, setIsHealthModalOpen] = useState(false);
  const [isLawsModalOpen, setIsLawsModalOpen] = useState(false);
  const [lawsInitialTarget, setLawsInitialTarget] = useState<LawsInitialTarget | null>(null);
  const [isExploreModalOpen, setIsExploreModalOpen] = useState(false);
  const [showRootBackHint, setShowRootBackHint] = useState(false);
  const rootBackTimerRef = useRef<number | null>(null);

  // Calendar Floating "+" Quick-Create State
  const [isCalendarFabMenuOpen, setIsCalendarFabMenuOpen] = useState(false);
  const calendarFabRef = useRef<HTMLDivElement | null>(null);
  const calendarFabHoldTimerRef = useRef<number | null>(null);
  const calendarFabStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressCalendarFabClickRef = useRef(false);

  const clearCalendarFabHold = useCallback(() => {
    if (calendarFabHoldTimerRef.current !== null) {
      window.clearTimeout(calendarFabHoldTimerRef.current);
      calendarFabHoldTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearCalendarFabHold();
  }, [clearCalendarFabHold]);

  useSystemBackLayer(
    isCalendarFabMenuOpen,
    () => setIsCalendarFabMenuOpen(false),
    BACK_PRIORITY.MENU_POPOVER,
    'calendar-fab-quick-menu'
  );

  useEffect(() => {
    if (!isCalendarFabMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (calendarFabRef.current && !calendarFabRef.current.contains(e.target as Node)) {
        setIsCalendarFabMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isCalendarFabMenuOpen]);

  const [isWorldClockOpen, setIsWorldClockOpen] = useState(false);
  const [worldClockInitialCity, setWorldClockInitialCity] = useState<string | undefined>(undefined);
  const [miniFocusRequest, setMiniFocusRequest] = useState<{ taskId?: string; seq: number } | null>(null);
  const [requestedToolTab, setRequestedToolTab] = useState<{
    tab: ToolSubTab;
    seq: number;
    noteIntent?: NoteOpenIntent;
    articleId?: string;
    lifeGuideEntryId?: string;
  } | null>(null);
  const [keepNotesInitialIntent, setKeepNotesInitialIntent] = useState<NoteOpenIntent | null>(null);
  const [toolsResetSeq, setToolsResetSeq] = useState(0);
  const [isToolsDetailActive, setIsToolsDetailActive] = useState(false);
  const [isAgendaKeyboardOpen, setIsAgendaKeyboardOpen] = useState(false);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [syncFeedbackToast, setSyncFeedbackToast] = useState<string | null>(null);
  const syncToastTimerRef = useRef<number | null>(null);
  const hasAppliedThemeRef = useRef(false);
  const themeTransitionTimerRef = useRef<number | null>(null);
  const t = useMemo(() => getTranslation(settings.language), [settings.language]);
  const ui = useMemo(() => getExtraLabels(settings.language), [settings.language]);

  const [undoEntry, setUndoEntry] = useState<{
    id: number;
    label: string;
    restore: () => void;
  } | null>(null);
  const [undoRemainingSec, setUndoRemainingSec] = useState(30);
  const undoTimerRef = useRef<number | null>(null);
  const undoIntervalRef = useRef<number | null>(null);

  // Active Notifications & Due Note Reminders
  const [notifications, setNotifications] = useState<ActiveNotification[]>([]);
  const notifiedEventsRef = useRef<Set<string>>(new Set());
  const [dueNoteReminders, setDueNoteReminders] = useState<UnifiedNote[]>([]);
  const [noteReminderActionBusy, setNoteReminderActionBusy] = useState(false);

  // 1. Dynamic System Language Listener
  useEffect(() => {
    const handleLanguageChange = () => {
      const sysLang = detectSystemLanguage();
      setSettings((prev) => {
        const updated = { ...prev, language: sysLang };
        saveSettingsToStorage(updated);
        return updated;
      });
    };

    window.addEventListener('languagechange', handleLanguageChange);
    return () => window.removeEventListener('languagechange', handleLanguageChange);
  }, []);

  // 2. Persist state changes + sync unified IndexedDB todos store + listen for vault restore
  useEffect(() => {
    saveEventsToStorage(events);
    void syncTasksToTodosIdb(events as unknown as Array<Record<string, unknown>>);
  }, [events]);

  useEffect(() => {
    saveCategoriesToStorage(categories);
  }, [categories]);

  useEffect(() => {
    saveSettingsToStorage(settings);
  }, [settings]);

  const countdownsHydratedRef = useRef(false);
  const userEditedCountdownsRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadCountdownsIdb().then((idbRows) => {
      if (cancelled) return;
      if (userEditedCountdownsRef.current) {
        countdownsHydratedRef.current = true;
        return;
      }
      if (idbRows.length > 0) {
        setCountdowns((prev) => {
          const prevStr = JSON.stringify(prev);
          const nextStr = JSON.stringify(idbRows);
          return prevStr === nextStr ? prev : idbRows;
        });
      } else {
        const localRows = loadCountdownsFromStorage();
        if (localRows.length > 0) {
          void replaceAllCountdownsIdb(localRows);
        }
      }
      countdownsHydratedRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    saveCountdownsToStorage(countdowns);
    if (countdownsHydratedRef.current) {
      void replaceAllCountdownsIdb(countdowns);
    }
  }, [countdowns]);

  useEffect(() => {
    const onRestored = () => {
      setEvents(loadEventsFromStorage());
      setCategories(loadCategoriesFromStorage());
      setSettings(loadSettingsFromStorage());
      const localCountdowns = loadCountdownsFromStorage();
      setCountdowns(localCountdowns);
      void loadCountdownsIdb().then((idbRows) => {
        if (idbRows.length > 0) {
          const normalized = normalizeCountdownList(idbRows);
          setCountdowns(normalized);
          saveCountdownsToStorage(normalized);
        } else if (localCountdowns.length > 0) {
          void replaceAllCountdownsIdb(localCountdowns);
        }
        countdownsHydratedRef.current = true;
      });
    };
    window.addEventListener('app-data-restored', onRestored);
    return () => window.removeEventListener('app-data-restored', onRestored);
  }, []);

  useEffect(() => {
    if (mainTab !== 'agenda' && isAgendaKeyboardOpen) {
      setIsAgendaKeyboardOpen(false);
    }
    if (mainTab !== 'tools' && isToolsDetailActive) {
      setIsToolsDetailActive(false);
    }
  }, [mainTab, isAgendaKeyboardOpen, isToolsDetailActive]);

  // 3. Theme application + dynamic StatusBar / theme-color & --safe-top sync
  useEffect(() => {
    const root = document.documentElement;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (hasAppliedThemeRef.current && !prefersReducedMotion) {
      root.classList.add('theme-transitioning');
      if (themeTransitionTimerRef.current) {
        window.clearTimeout(themeTransitionTimerRef.current);
      }
      themeTransitionTimerRef.current = window.setTimeout(() => {
        root.classList.remove('theme-transitioning');
        themeTransitionTimerRef.current = null;
      }, 340);
    } else {
      hasAppliedThemeRef.current = true;
    }

    const mediaQuery =
      typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    const syncNativeStatusBarAndSafeTop = async (isDark: boolean, isAmoled: boolean) => {
      const bgHex = isAmoled || isDark ? '#000000' : '#F2F2F7';
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (meta) {
        meta.content = bgHex;
      }

      // Probe env(safe-area-inset-top) and apply 28px fallback inside Capacitor Android if inset resolves 0px
      try {
        const probe = document.createElement('div');
        probe.style.position = 'fixed';
        probe.style.top = '0';
        probe.style.height = 'env(safe-area-inset-top, 0px)';
        probe.style.pointerEvents = 'none';
        probe.style.visibility = 'hidden';
        document.body.appendChild(probe);
        const px = parseFloat(window.getComputedStyle(probe).height) || 0;
        probe.remove();
        const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
        if (cap?.isNativePlatform?.() && px <= 0) {
          root.style.setProperty('--safe-top', '28px');
        } else if (px > 0) {
          root.style.setProperty('--safe-top', 'env(safe-area-inset-top, 0px)');
        }
      } catch {}

      try {
        const capWin = window as unknown as {
          Capacitor?: {
            isNativePlatform?: () => boolean;
            Plugins?: {
              StatusBar?: {
                setOverlaysWebView?: (opts: { overlay: boolean }) => Promise<void>;
                setStyle?: (opts: { style: string }) => Promise<void>;
                setBackgroundColor?: (opts: { color: string }) => Promise<void>;
              };
            };
          };
        };
        if (!capWin.Capacitor?.isNativePlatform?.()) return;
        let statusBar = capWin.Capacitor?.Plugins?.StatusBar;
        if (!statusBar) {
          const sbPkg = '@capacitor/status-bar';
          const mod = (await import(/* @vite-ignore */ sbPkg)) as {
            StatusBar?: typeof statusBar;
          };
          statusBar = mod.StatusBar;
        }
        if (statusBar) {
          await statusBar.setOverlaysWebView?.({ overlay: true }).catch(() => {});
          await statusBar.setStyle?.({ style: isDark ? 'DARK' : 'LIGHT' }).catch(() => {});
          await statusBar.setBackgroundColor?.({ color: bgHex }).catch(() => {});
        }
      } catch {}
    };

    const applyThemeState = () => {
      const isDark =
        settings.themeMode === 'dark' ||
        settings.themeMode === 'amoled' ||
        (settings.themeMode === 'system' && Boolean(mediaQuery?.matches));
      const isAmoled = settings.themeMode === 'amoled';

      root.classList.toggle('dark', isDark);
      root.classList.toggle('amoled-mode', isAmoled);
      root.style.setProperty('--ios-accent', settings.accentColor || '#007AFF');
      void syncNativeStatusBarAndSafeTop(isDark, isAmoled);
    };

    applyThemeState();

    const onVisibilitySync = () => {
      if (document.visibilityState === 'visible') {
        applyThemeState();
      }
    };
    document.addEventListener('visibilitychange', onVisibilitySync);

    const syncTvModeClass = () => {
      root.classList.toggle('tv-mode', isSmartTvEnvironment(settings));
    };
    syncTvModeClass();
    window.addEventListener('resize', syncTvModeClass);

    root.dir = isRtlLanguage(settings.language) ? 'rtl' : 'ltr';
    root.lang = settings.language;

    if (settings.themeMode !== 'system' || !mediaQuery) {
      return () => {
        document.removeEventListener('visibilitychange', onVisibilitySync);
        window.removeEventListener('resize', syncTvModeClass);
      };
    }
    const onSystemThemeChange = () => applyThemeState();
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onSystemThemeChange);
      return () => {
        document.removeEventListener('visibilitychange', onVisibilitySync);
        window.removeEventListener('resize', syncTvModeClass);
        mediaQuery.removeEventListener('change', onSystemThemeChange);
      };
    }
    mediaQuery.addListener?.(onSystemThemeChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilitySync);
      window.removeEventListener('resize', syncTvModeClass);
      mediaQuery.removeListener?.(onSystemThemeChange);
    };
  }, [settings]);

  // 4. Immediate live data sync on launch via refreshAll UTC baseline (skipped when Offline Mode is enabled)
  const lastSyncRef = useRef<number>(0);
  useEffect(() => {
    let isMounted = true;
    if (!settings.offlineMode) {
      lastSyncRef.current = Date.now();
      refreshAll(settings.language, currentDate.getFullYear(), weatherLocation, true).then((loc) => {
        if (isMounted && loc) {
          setWeatherLocation(loc);
        }
      });
    }

    const handleLocationUpdated = (e: CustomEvent<WeatherLocation>) => {
      if (e.detail) {
        setWeatherLocation(e.detail);
      }
    };

    window.addEventListener('location-updated', handleLocationUpdated);
    return () => {
      isMounted = false;
      window.removeEventListener('location-updated', handleLocationUpdated);
    };
  }, []);

  // Sync regional holidays whenever language or detected location changes (if online)
  useEffect(() => {
    if (settings.offlineMode) return;
    syncRegionalHolidaysOnline(currentDate.getFullYear(), settings.language, weatherLocation, false).catch(() => {});
  }, [settings.language, settings.offlineMode, weatherLocation.country, weatherLocation.name]);

  // Idle-prefetch ExploreEnglishModal chunk & warm IndexedDB offline packs so full-offline launch always succeeds
  useEffect(() => {
    scheduleIdleOfflineDbPrewarm();
    const timer = window.setTimeout(() => {
      void import('./components/ExploreEnglishModal').catch(() => {});
      void import('./components/LawsModal').catch(() => {});
    }, 2000);
    return () => window.clearTimeout(timer);
  }, []);

  // 4.5 Scan active unarchived/non-trash note reminders on open, update & 30s interval
  const refreshDueNoteReminders = useCallback(async () => {
    try {
      const list = await getDueNoteRemindersIdb(Date.now());
      setDueNoteReminders(list);
    } catch {
      // ignore IndexedDB errors
    }
  }, []);

  useEffect(() => {
    void refreshDueNoteReminders();
    const timer = window.setInterval(() => {
      void refreshDueNoteReminders();
    }, 30_000);
    const onNotesUpdated = () => void refreshDueNoteReminders();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshDueNoteReminders();
      }
    };
    window.addEventListener('notes-updated', onNotesUpdated);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('notes-updated', onNotesUpdated);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshDueNoteReminders]);

  // 5. Notification & Reminder Engine + Optional Statutory Holiday Morning Reminder + Native OS Notifications
  useEffect(() => {
    const checkReminders = () => {
      const now = new Date();
      const nowMs = now.getTime();
      const todayStr = toDateString(now);
      const tomorrowDate = new Date(now);
      tomorrowDate.setDate(tomorrowDate.getDate() + 1);
      const tomorrowStr = toDateString(tomorrowDate);
      const systemNotifsEnabled = settings.enableSystemNotifications !== false;

      // Optional Holiday Morning Reminder (05:00 - 11:59 on statutory holidays)
      if (
        settings.showHolidays !== false &&
        settings.enableHolidayMorningReminder !== false &&
        now.getHours() >= 5 &&
        now.getHours() < 12
      ) {
        const holiday = getHolidayForDate(
          todayStr,
          settings.language,
          weatherLocation,
          settings.enableChineseWorkdays !== false
        );
        const holidayStorageKey = `holiday_morning_notified_${todayStr}_${holiday?.region || 'CN'}`;
        const alreadyNotifiedHoliday =
          notifiedEventsRef.current.has(holidayStorageKey) ||
          hasFiredNotificationKey(holidayStorageKey) ||
          Boolean(localStorage.getItem(holidayStorageKey));

        if (holiday && holiday.isOffDay && !alreadyNotifiedHoliday) {
          notifiedEventsRef.current.add(holidayStorageKey);
          markFiredNotificationKey(holidayStorageKey);
          try {
            localStorage.setItem(holidayStorageKey, '1');
          } catch {}
          const holidayName = holiday.localName || holiday.name;
          const holidayTitle = `${ui.holidayMorningTitle} · ${holidayName}`;
          const holidayBody = ui.holidayMorningBody.replace('{name}', holidayName);
          const holidayNotif: ActiveNotification = {
            id: `notif_holiday_${todayStr}`,
            eventId: `holiday_${todayStr}`,
            title: holidayTitle,
            message: holidayBody,
            timeString: ui.holidayMorningTitle,
          };
          setNotifications((prev) => [holidayNotif, ...prev]);
          if (settings.enableSoundAlerts) {
            playReminderSound();
          }
          if (systemNotifsEnabled) {
            void dispatchSystemNotification({
              title: holidayTitle,
              body: holidayBody,
              tag: holidayStorageKey,
              silent: !settings.enableSoundAlerts,
              vibrate: settings.enableHaptics !== false,
              onClick: () => {
                setSelectedDateForSchedule(todayStr);
                setIsDateScheduleModalOpen(true);
              },
            });
          }
        }
      }

      const candidateDates = [todayStr, tomorrowStr];
      const t = getTranslation(settings.language);

      events.forEach((evt) => {
        if (evt.isInTrash || evt.isCompleted || evt.isWontDo) return;

        const activeReminders: ReminderOffset[] =
          evt.multipleReminders && evt.multipleReminders.length > 0
            ? evt.multipleReminders.filter((r) => r !== 'none')
            : evt.reminder && evt.reminder !== 'none'
            ? [evt.reminder]
            : [];
        if (activeReminders.length === 0) return;

        for (const remOffset of activeReminders) {
          let reminderOffsetMinutes = 0;
          if (remOffset === 'at_time') reminderOffsetMinutes = 0;
          else if (remOffset === '10m') reminderOffsetMinutes = 10;
          else if (remOffset === '30m') reminderOffsetMinutes = 30;
          else if (remOffset === '1h') reminderOffsetMinutes = 60;
          else if (remOffset === '1d') reminderOffsetMinutes = 1440;

          for (const targetDateStr of candidateDates) {
            if (targetDateStr === tomorrowStr && reminderOffsetMinutes < 60) continue;
            if (getEventsForDate([evt], targetDateStr).length === 0) continue;

            let hours = 9;
            let mins = 0;
            if (evt.startTime) {
              const [h, m] = evt.startTime.split(':').map(Number);
              if (Number.isFinite(h) && Number.isFinite(m)) {
                hours = h;
                mins = m;
              }
            }

            const baseDate = parseDate(targetDateStr);
            baseDate.setHours(hours, mins, 0, 0);
            const targetAlertMs = baseDate.getTime() - reminderOffsetMinutes * 60_000;
            const diffMs = Math.abs(nowMs - targetAlertMs);

            // Within 75 second window and not already notified
            const notifyKey = `${evt.id}_${targetDateStr}_${remOffset}`;
            if (
              diffMs <= 75_000 &&
              !notifiedEventsRef.current.has(notifyKey) &&
              !hasFiredNotificationKey(notifyKey)
            ) {
              notifiedEventsRef.current.add(notifyKey);
              markFiredNotificationKey(notifyKey);

              const bodyText = evt.location
                ? `${t.location}: ${evt.location}`
                : evt.description || t.reminderAtTime;
              const timeLabel = evt.startTime || t.today;

              const newNotif: ActiveNotification = {
                id: `notif_${Date.now()}_${Math.random()}`,
                eventId: evt.id,
                title: evt.title,
                message: bodyText,
                timeString: timeLabel,
              };

              setNotifications((prev) => [newNotif, ...prev]);
              if (settings.enableSoundAlerts) {
                playReminderSound();
              }
              if (systemNotifsEnabled) {
                void dispatchSystemNotification({
                  title: evt.title,
                  body: `${bodyText} (${timeLabel})`,
                  tag: notifyKey,
                  silent: !settings.enableSoundAlerts,
                  vibrate: settings.enableHaptics !== false,
                  onClick: () => {
                    setSelectedEventForDetail(evt);
                    setIsDetailModalOpen(true);
                  },
                });
              }
            }
          }
        }
      });
    };

    checkReminders();
    const interval = setInterval(checkReminders, 30000);
    return () => clearInterval(interval);
  }, [
    events,
    settings.enableSoundAlerts,
    settings.enableSystemNotifications,
    settings.enableHaptics,
    settings.language,
    settings.showHolidays,
    settings.enableHolidayMorningReminder,
    settings.enableChineseWorkdays,
    weatherLocation,
    ui,
  ]);

  const hapticsEnabled = settings.enableHaptics !== false;

  const clearUndoTimers = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (undoIntervalRef.current) {
      window.clearInterval(undoIntervalRef.current);
      undoIntervalRef.current = null;
    }
  }, []);

  const pushUndo = useCallback(
    (label: string, restore: () => void) => {
      clearUndoTimers();
      setUndoEntry({
        id: Date.now(),
        label,
        restore,
      });
      setUndoRemainingSec(30);
      undoIntervalRef.current = window.setInterval(() => {
        setUndoRemainingSec((prev) => (prev > 1 ? prev - 1 : 0));
      }, 1000);
      undoTimerRef.current = window.setTimeout(() => {
        clearUndoTimers();
        setUndoEntry(null);
      }, 30000);
    },
    [clearUndoTimers]
  );

  const handleExecuteUndo = useCallback(() => {
    if (!undoEntry) return;
    triggerHaptic('selection', hapticsEnabled);
    const restoreFn = undoEntry.restore;
    clearUndoTimers();
    setUndoEntry(null);
    restoreFn();
  }, [undoEntry, hapticsEnabled, clearUndoTimers]);

  const handleDismissUndo = useCallback(() => {
    clearUndoTimers();
    setUndoEntry(null);
  }, [clearUndoTimers]);

  useEffect(() => {
    const onExternalUndo = (e: Event) => {
      const detail = (e as CustomEvent<{ label?: string; restore?: () => void }>).detail;
      if (detail?.restore && detail?.label) {
        pushUndo(detail.label, detail.restore);
      }
    };
    window.addEventListener('app-push-undo', onExternalUndo);
    return () => {
      window.removeEventListener('app-push-undo', onExternalUndo);
      clearUndoTimers();
    };
  }, [pushUndo, clearUndoTimers]);

  const handleTabChange = useCallback(
    (tab: MainNavTab) => {
      try {
        window.speechSynthesis?.cancel();
      } catch {}
      setShowRootBackHint(false);

      if (tab !== mainTab) {
        triggerHaptic('tab', hapticsEnabled);
        runSharedTransition(
          () => {
            setTabHistory((prev) => {
              if (tab === 'calendar') return [];
              const next = prev[prev.length - 1] === mainTab ? prev : [...prev, mainTab];
              return next.slice(-6);
            });
            setMainTab(tab);
          },
          { direction: 'tab' }
        );
      } else if (tab === 'tools') {
        triggerHaptic('selection', hapticsEnabled);
        setToolsResetSeq((s) => s + 1);
      } else {
        setMainTab(tab);
      }
      if (settings.offlineMode) return;
      const nowMs = Date.now();
      if (nowMs - lastSyncRef.current > 20000 || tab === 'tools') {
        lastSyncRef.current = nowMs;
        syncAllAppData(settings.language, currentDate.getFullYear(), weatherLocation).then((loc) => {
          if (loc) setWeatherLocation(loc);
        });
      }
    },
    [mainTab, hapticsEnabled, settings.language, settings.offlineMode, currentDate, weatherLocation]
  );

  const openMiniFocusForTask = useCallback(
    (taskId?: string) => {
      setMiniFocusRequest({ taskId, seq: Date.now() });
      handleTabChange('agenda');
    },
    [handleTabChange]
  );

  const handleCalendarViewChange = useCallback(
    (nextView: ViewMode) => {
      if (nextView === viewMode) return;
      runSharedTransition(
        () => {
          setViewModeHistory((prev) => {
            if (nextView === 'month' && mainTab === 'calendar' && viewMode !== 'year') {
              return [];
            }
            const next = prev[prev.length - 1] === viewMode ? prev : [...prev, viewMode];
            return next.slice(-4);
          });
          setViewMode(nextView);
        },
        { direction: nextView === 'month' ? 'back' : 'forward' }
      );
    },
    [viewMode, mainTab]
  );

  const handleCalendarViewBack = useCallback(() => {
    runSharedTransition(
      () => {
        const prevView = viewModeHistory[viewModeHistory.length - 1];
        if (prevView && prevView !== viewMode) {
          setViewModeHistory((prev) => prev.slice(0, -1));
          setViewMode(prevView);
        } else {
          setViewModeHistory([]);
          setViewMode('month');
        }
      },
      { direction: 'back' }
    );
  }, [viewModeHistory, viewMode]);

  const handleTabBack = useCallback(() => {
    runSharedTransition(
      () => {
        const prevTab = tabHistory[tabHistory.length - 1];
        if (prevTab && prevTab !== mainTab) {
          setTabHistory((prev) => prev.slice(0, -1));
          setMainTab(prevTab);
        } else {
          setTabHistory([]);
          setMainTab('calendar');
        }
      },
      { direction: 'back' }
    );
  }, [tabHistory, mainTab]);

  const closeDetailModal = useCallback(() => {
    setIsDetailModalOpen(false);
    setSelectedEventForDetail(null);
  }, []);

  // Global System Back Host (popstate, Escape/BrowserBack/Alt+Arrow, mouse side-back, edge-swipe)
  useSystemBackHost({
    hapticsEnabled,
    isRtl: isRtlLanguage(settings.language),
  });

  // Global Keyboard / TV D-Pad Remote Spatial Navigation
  useSpatialNavigation({
    onBack: () => triggerSystemBack('keyboard'),
    onSearch: () => setIsSearchModalOpen(true),
    onVoice: () => setIsVoiceModalOpen(true),
  });

  useEffect(() => {
    const onRootBack = () => {
      setShowRootBackHint(true);
      if (rootBackTimerRef.current) {
        window.clearTimeout(rootBackTimerRef.current);
      }
      rootBackTimerRef.current = window.setTimeout(() => {
        setShowRootBackHint(false);
        rootBackTimerRef.current = null;
      }, 1900);
    };
    window.addEventListener('app-system-back-at-root', onRootBack);
    return () => {
      window.removeEventListener('app-system-back-at-root', onRootBack);
      if (rootBackTimerRef.current) {
        window.clearTimeout(rootBackTimerRef.current);
      }
    };
  }, []);

  // Deduped Capacitor hardware backButton listener (checks top layer / [data-back="true"] -> calendar -> 2s double-back exit)
  const mainTabRef = useRef<MainNavTab>(mainTab);
  mainTabRef.current = mainTab;
  const handleTabChangeRef = useRef(handleTabChange);
  handleTabChangeRef.current = handleTabChange;
  const capRootBackAtRef = useRef<number>(0);

  useEffect(() => {
    let alive = true;
    let listenerHandle: { remove: () => Promise<void> | void } | null = null;

    const registerNativeBack = async () => {
      try {
        const capWin = window as unknown as {
          Capacitor?: {
            isNativePlatform?: () => boolean;
            Plugins?: {
              App?: {
                addListener?: (
                  event: string,
                  cb: () => void
                ) => Promise<{ remove: () => Promise<void> | void }>;
                exitApp?: () => Promise<void> | void;
              };
            };
          };
        };
        if (!capWin.Capacitor?.isNativePlatform?.()) return;

        let capApp = capWin.Capacitor?.Plugins?.App;
        if (!capApp?.addListener) {
          const appPkg = '@capacitor/app';
          const mod = (await import(/* @vite-ignore */ appPkg)) as {
            App?: typeof capApp;
          };
          capApp = mod.App;
        }
        if (!alive || !capApp?.addListener) return;

        const handle = await capApp.addListener('backButton', () => {
          const topLayer = getTopSystemBackLayer();
          if (topLayer && topLayer.priority >= BACK_PRIORITY.MODAL) {
            capRootBackAtRef.current = 0;
            triggerSystemBack('popstate');
            return;
          }

          const visibleBackBtns = Array.from(
            document.querySelectorAll<HTMLElement>('[data-back="true"]')
          ).filter((el) => el.offsetParent !== null || window.getComputedStyle(el).position === 'fixed');
          if (visibleBackBtns.length > 0) {
            capRootBackAtRef.current = 0;
            visibleBackBtns[visibleBackBtns.length - 1].click();
            return;
          }

          if (canSystemBack()) {
            capRootBackAtRef.current = 0;
            triggerSystemBack('popstate');
            return;
          }

          if (mainTabRef.current !== 'calendar') {
            capRootBackAtRef.current = 0;
            handleTabChangeRef.current('calendar');
            return;
          }

          const now = Date.now();
          if (now - capRootBackAtRef.current < 2000) {
            capRootBackAtRef.current = 0;
            void capApp?.exitApp?.();
            return;
          }
          capRootBackAtRef.current = now;
          window.dispatchEvent(new CustomEvent('app-system-back-at-root'));
        });

        if (!alive) {
          void handle.remove();
          return;
        }
        listenerHandle = handle;
      } catch {}
    };

    void registerNativeBack();
    return () => {
      alive = false;
      void listenerHandle?.remove();
      listenerHandle = null;
    };
  }, []);

  // Global mobile modal input focus auto-scroll (keeps soft keyboard from obscuring fields)
  const modalInputScrollTimerRef = useRef<number | null>(null);
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      if (window.innerWidth > 900) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
      if (!target.closest('[role="dialog"]')) return;

      if (modalInputScrollTimerRef.current !== null) {
        window.clearTimeout(modalInputScrollTimerRef.current);
      }
      modalInputScrollTimerRef.current = window.setTimeout(() => {
        modalInputScrollTimerRef.current = null;
        try {
          target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        } catch {}
      }, 250);
    };

    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      if (modalInputScrollTimerRef.current !== null) {
        window.clearTimeout(modalInputScrollTimerRef.current);
        modalInputScrollTimerRef.current = null;
      }
    };
  }, []);

  // Register navigation & all 13 root modal layers into global LIFO back stack
  useSystemBackLayer(
    mainTab === 'calendar' && viewMode !== 'month',
    handleCalendarViewBack,
    BACK_PRIORITY.VIEW_DRILLDOWN,
    'calendar-view-drilldown'
  );
  useSystemBackLayer(
    mainTab !== 'calendar',
    handleTabBack,
    BACK_PRIORITY.MAIN_TAB,
    'main-tab'
  );
  useSystemBackLayer(
    isDateScheduleModalOpen,
    () => setIsDateScheduleModalOpen(false),
    BACK_PRIORITY.MODAL,
    'date-schedule-modal'
  );
  useSystemBackLayer(
    isWorldClockOpen,
    () => setIsWorldClockOpen(false),
    BACK_PRIORITY.MODAL,
    'world-clock-modal'
  );
  useSystemBackLayer(
    isWeatherModalOpen,
    () => setIsWeatherModalOpen(false),
    BACK_PRIORITY.MODAL,
    'weather-modal'
  );
  useSystemBackLayer(
    isDetailModalOpen && Boolean(selectedEventForDetail),
    closeDetailModal,
    BACK_PRIORITY.MODAL,
    'event-detail-modal'
  );
  useSystemBackLayer(
    isEventModalOpen,
    () => setIsEventModalOpen(false),
    BACK_PRIORITY.MODAL,
    'event-modal'
  );
  useSystemBackLayer(
    isSearchModalOpen,
    () => setIsSearchModalOpen(false),
    BACK_PRIORITY.MODAL,
    'search-modal'
  );
  useSystemBackLayer(
    isSettingsModalOpen,
    () => setIsSettingsModalOpen(false),
    BACK_PRIORITY.MODAL,
    'settings-modal'
  );
  useSystemBackLayer(
    isPrivacyModalOpen,
    () => setIsPrivacyModalOpen(false),
    BACK_PRIORITY.MODAL,
    'privacy-modal'
  );
  useSystemBackLayer(
    isVoiceModalOpen,
    () => setIsVoiceModalOpen(false),
    BACK_PRIORITY.MODAL,
    'voice-modal'
  );
  useSystemBackLayer(
    isKeepNotesModalOpen,
    () => setIsKeepNotesModalOpen(false),
    BACK_PRIORITY.MODAL,
    'keep-notes-modal'
  );
  useSystemBackLayer(
    isHealthModalOpen,
    () => setIsHealthModalOpen(false),
    BACK_PRIORITY.MODAL,
    'health-modal'
  );
  useSystemBackLayer(
    isLawsModalOpen,
    () => setIsLawsModalOpen(false),
    BACK_PRIORITY.MODAL,
    'laws-modal'
  );
  useSystemBackLayer(
    isExploreModalOpen,
    () => setIsExploreModalOpen(false),
    BACK_PRIORITY.MODAL,
    'explore-english-modal'
  );

  const handleRefreshAll = useCallback(async () => {
    if (isRefreshingAll) return;
    triggerHaptic('selection', hapticsEnabled);
    if (settings.offlineMode) {
      setSyncFeedbackToast(ui.syncOfflineNotice);
      if (syncToastTimerRef.current) {
        window.clearTimeout(syncToastTimerRef.current);
      }
      syncToastTimerRef.current = window.setTimeout(() => {
        setSyncFeedbackToast(null);
      }, 2400);
      return;
    }
    setIsRefreshingAll(true);
    try {
      const loc = await refreshAll(
        settings.language,
        currentDate.getFullYear(),
        weatherLocation,
        true
      );
      if (loc) {
        setWeatherLocation(loc);
      }
      lastSyncRef.current = Date.now();
      setSyncFeedbackToast(ui.syncDoneNotice);
      if (syncToastTimerRef.current) {
        window.clearTimeout(syncToastTimerRef.current);
      }
      syncToastTimerRef.current = window.setTimeout(() => {
        setSyncFeedbackToast(null);
      }, 2600);
    } finally {
      setIsRefreshingAll(false);
    }
  }, [isRefreshingAll, hapticsEnabled, settings.language, settings.offlineMode, currentDate, weatherLocation, ui]);

  // Date Navigation
  const handlePrev = useCallback(() => {
    triggerHaptic('selection', hapticsEnabled);
    setCurrentDate((prev) => {
      const d = new Date(prev);
      if (viewMode === 'month') {
        d.setMonth(d.getMonth() - 1);
      } else if (viewMode === 'week') {
        d.setDate(d.getDate() - 7);
      } else if (viewMode === 'day') {
        d.setDate(d.getDate() - 1);
      } else if (viewMode === 'year') {
        d.setFullYear(d.getFullYear() - 1);
      }
      return d;
    });
  }, [viewMode, hapticsEnabled]);

  const handleNext = useCallback(() => {
    triggerHaptic('selection', hapticsEnabled);
    setCurrentDate((prev) => {
      const d = new Date(prev);
      if (viewMode === 'month') {
        d.setMonth(d.getMonth() + 1);
      } else if (viewMode === 'week') {
        d.setDate(d.getDate() + 7);
      } else if (viewMode === 'day') {
        d.setDate(d.getDate() + 1);
      } else if (viewMode === 'year') {
        d.setFullYear(d.getFullYear() + 1);
      }
      return d;
    });
  }, [viewMode, hapticsEnabled]);

  const handleToday = useCallback(() => {
    triggerHaptic('selection', hapticsEnabled);
    setCurrentDate(new Date());
  }, [hapticsEnabled]);

  // Event handlers
  const handleNewEvent = useCallback((initialDate?: string, initialTime?: string) => {
    triggerHaptic('create', hapticsEnabled);
    let defaultEndTime = '10:00';
    if (initialTime) {
      const [hPart, mPart = '00'] = initialTime.split(':');
      const startHour = parseInt(hPart, 10);
      if (Number.isFinite(startHour)) {
        defaultEndTime =
          startHour >= 23
            ? '23:59'
            : `${String(startHour + 1).padStart(2, '0')}:${mPart.padStart(2, '0')}`;
      }
    }
    setSelectedEventForModal({
      startDate: initialDate || toDateString(currentDate),
      endDate: initialDate || toDateString(currentDate),
      startTime: initialTime || '09:00',
      endTime: defaultEndTime,
    });
    setIsEventModalOpen(true);
  }, [currentDate, hapticsEnabled]);

  // Weather Modal
  const handleOpenWeather = useCallback((dateStr?: string) => {
    setWeatherTargetDate(dateStr || toDateString(currentDate));
    setIsWeatherModalOpen(true);
  }, [currentDate]);

  // Voice Command Handler
  const handleVoiceCommand = useCallback((action: string) => {
    if (action === 'calendar') {
      handleTabChange('calendar');
    } else if (action === 'agenda') {
      handleTabChange('agenda');
    } else if (action === 'explore') {
      handleTabChange('explore');
    } else if (action === 'focus') {
      openMiniFocusForTask();
    } else if (action === 'tools') {
      handleTabChange('tools');
    } else if (action === 'settings') {
      handleTabChange('settings');
    } else if (action === 'view_day') {
      handleCalendarViewChange('day');
      handleTabChange('calendar');
      handleToday();
    } else if (action === 'view_week') {
      handleCalendarViewChange('week');
      handleTabChange('calendar');
    } else if (action === 'view_month') {
      handleCalendarViewChange('month');
      handleTabChange('calendar');
    } else if (action === 'view_year') {
      handleCalendarViewChange('year');
      handleTabChange('calendar');
    } else if (action === 'next') {
      handleNext();
    } else if (action === 'prev') {
      handlePrev();
    } else if (action === 'new_event') {
      handleNewEvent();
    } else if (action === 'weather') {
      handleOpenWeather();
    } else if (action === 'world_clock') {
      setIsWorldClockOpen(true);
    } else if (action === 'laws') {
      setIsLawsModalOpen(true);
    } else if (action === 'search') {
      setIsSearchModalOpen(true);
    }
  }, [handleTabChange, handleCalendarViewChange, handleToday, handleNext, handlePrev, handleNewEvent, handleOpenWeather]);

  // 6. Keyboard & TV Remote Navigation (Back / Escape is handled globally via useSystemBackHost)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger when inside inputs or textareas
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) {
        return;
      }

      if (e.key === 'v' || e.key === 'V') {
        setIsVoiceModalOpen((prev) => !prev);
      } else if (e.key === 't' || e.key === 'T') {
        setCurrentDate(new Date());
      } else if (e.key === 'ArrowLeft' || e.keyCode === 21) {
        handlePrev();
      } else if (e.key === 'ArrowRight' || e.keyCode === 22) {
        handleNext();
      } else if (e.key === 'n' || e.key === 'N') {
        handleNewEvent();
      } else if (e.key === '1') {
        handleTabChange('calendar');
      } else if (e.key === '2') {
        handleTabChange('agenda');
      } else if (e.key === '3') {
        handleTabChange('explore');
      } else if (e.key === '4') {
        handleTabChange('tools');
      } else if (e.key === '5' || e.keyCode === 170) {
        handleTabChange('settings');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewMode, handlePrev, handleNext, handleNewEvent, handleTabChange]);

  const handleSaveEvent = useCallback((event: CalendarEvent) => {
    triggerHaptic('success', hapticsEnabled);
    setEvents((prev) => {
      const idx = prev.findIndex((e) => e.id === event.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = event;
        return next;
      } else {
        return [event, ...prev];
      }
    });
    setIsEventModalOpen(false);
  }, [hapticsEnabled]);

  const handleDeleteEvent = useCallback(
    (id: string) => {
      const prevEvents = events;
      const target = prevEvents.find((e) => e.id === id);
      if (target) {
        const label = `${ui.undoActionDelete}: ${target.title}`;
        pushUndo(label, () => setEvents(prevEvents));
      }
      setEvents((prev) => prev.filter((e) => e.id !== id));
      closeDetailModal();
      setIsEventModalOpen(false);
    },
    [events, ui, pushUndo, closeDetailModal]
  );

  const handleDuplicateEvent = useCallback((event: CalendarEvent) => {
    triggerHaptic('create', hapticsEnabled);
    const duplicated: CalendarEvent = {
      ...event,
      id: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: `${event.title} (${ui.undoActionCreate})`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setEvents((prev) => [duplicated, ...prev]);
    closeDetailModal();
  }, [hapticsEnabled, ui, closeDetailModal]);

  const handleUpdateEvent = useCallback(
    (updated: CalendarEvent) => {
      const prevEvents = events;
      const existing = prevEvents.find((e) => e.id === updated.id);
      if (existing) {
        const completionChanged = Boolean(existing.isCompleted) !== Boolean(updated.isCompleted);
        const checklistChanged =
          JSON.stringify(existing.checklist || []) !== JSON.stringify(updated.checklist || []);
        if (completionChanged || checklistChanged) {
          const label = `${ui.undoActionEdit}: ${updated.title}`;
          pushUndo(label, () => {
            setEvents(prevEvents);
            setSelectedEventForDetail((curr) => (curr?.id === existing.id ? existing : curr));
          });
        }
      }
      setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      if (selectedEventForDetail?.id === updated.id) {
        setSelectedEventForDetail(updated);
      }
    },
    [events, ui, selectedEventForDetail, pushUndo]
  );

  const handleToggleEventComplete = useCallback(
    (event: CalendarEvent) => {
      triggerHaptic('success', hapticsEnabled);
      const prevEvents = events;
      const { completedSnapshot, updatedEvent } = advanceRecurringTaskOnComplete(
        event,
        toDateString(new Date())
      );
      const label = `${ui.undoActionEdit}: ${event.title}`;
      pushUndo(label, () => {
        setEvents(prevEvents);
        setSelectedEventForDetail((curr) => (curr?.id === event.id ? event : curr));
      });
      setEvents((prev) => {
        const mapped = prev.map((e) => (e.id === updatedEvent.id ? updatedEvent : e));
        return completedSnapshot ? [completedSnapshot, ...mapped] : mapped;
      });
      if (selectedEventForDetail?.id === updatedEvent.id) {
        setSelectedEventForDetail(updatedEvent);
      }
    },
    [events, hapticsEnabled, ui, selectedEventForDetail, pushUndo]
  );

  const handleSelectEvent = useCallback((event: CalendarEvent) => {
    setSelectedEventForDetail(event);
    setIsDetailModalOpen(true);
  }, []);

  // Date schedule click
  const handleDateClick = useCallback((dateStr: string) => {
    triggerHaptic('selection', hapticsEnabled);
    setSelectedDateForSchedule(dateStr);
    setIsDateScheduleModalOpen(true);
  }, [hapticsEnabled]);



  // Open Notes / Opinions deep-links from Calendar & Reader
  const handleUpsertEventFromTools = useCallback((newEvt: CalendarEvent) => {
    setEvents((prev) => {
      const exists = prev.some((e) => e.id === newEvt.id);
      return exists ? prev.map((e) => (e.id === newEvt.id ? newEvt : e)) : [newEvt, ...prev];
    });
  }, []);

  const handleOpenNoteCreateForDate = useCallback((dateStr: string) => {
    setKeepNotesInitialIntent({
      type: 'create',
      linkedDate: dateStr,
      folderId: 'daily',
      seq: Date.now(),
    });
    setIsKeepNotesModalOpen(true);
  }, []);

  const handleOpenNoteById = useCallback((noteId: string) => {
    setKeepNotesInitialIntent({
      type: 'edit',
      noteId,
      seq: Date.now(),
    });
    setIsKeepNotesModalOpen(true);
  }, []);

  const handleCompleteNoteReminder = useCallback(
    async (note: UnifiedNote) => {
      if (noteReminderActionBusy) return;
      setNoteReminderActionBusy(true);
      try {
        triggerHaptic('success', hapticsEnabled);
        await saveNoteIdb({
          ...note,
          reminderAt: null,
          updatedAt: Date.now(),
        });
        await refreshDueNoteReminders();
      } finally {
        setNoteReminderActionBusy(false);
      }
    },
    [noteReminderActionBusy, hapticsEnabled, refreshDueNoteReminders]
  );

  const handleSnoozeNoteReminder = useCallback(
    async (note: UnifiedNote) => {
      if (noteReminderActionBusy) return;
      setNoteReminderActionBusy(true);
      try {
        triggerHaptic('selection', hapticsEnabled);
        const nextTs = Date.now() + 3600_000;
        await saveNoteIdb({
          ...note,
          reminderAt: nextTs,
          linkedDate: toDateString(new Date(nextTs)),
          updatedAt: Date.now(),
        });
        await refreshDueNoteReminders();
      } finally {
        setNoteReminderActionBusy(false);
      }
    },
    [noteReminderActionBusy, hapticsEnabled, refreshDueNoteReminders]
  );

  const handleOpenOpinionArticle = useCallback(
    (articleId: string) => {
      setIsKeepNotesModalOpen(false);
      setRequestedToolTab({ tab: 'opinions', articleId, seq: Date.now() });
      handleTabChange('tools');
    },
    [handleTabChange]
  );

  // World Clock Modal
  const handleOpenWorldClock = useCallback((city?: string) => {
    setWorldClockInitialCity(city);
    setIsWorldClockOpen(true);
  }, []);

  // Clear all events cleanly without seeding sample data
  const handleResetSampleEvents = useCallback(() => {
    setEvents([]);
  }, []);

  // Dismiss notification
  const handleDismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const handleOpenEventFromNotification = useCallback((eventId: string) => {
    if (eventId.startsWith('holiday_')) {
      setSelectedDateForSchedule(eventId.replace('holiday_', ''));
      setIsDateScheduleModalOpen(true);
      return;
    }
    const found = events.find((e) => e.id === eventId);
    if (found) {
      setSelectedEventForDetail(found);
      setIsDetailModalOpen(true);
    }
  }, [events]);

  // Theme toggle with deterministic state flipping
  const handleToggleTheme = useCallback(() => {
    setSettings((prev) => {
      const isCurrentlyDark =
        prev.themeMode === 'dark' ||
        prev.themeMode === 'amoled' ||
        (prev.themeMode === 'system' &&
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-color-scheme: dark)').matches);

      const nextTheme: ThemeMode = isCurrentlyDark ? 'light' : 'dark';
      const updated = { ...prev, themeMode: nextTheme };
      saveSettingsToStorage(updated);
      return updated;
    });
  }, []);

  // Toggle checklist inside DateScheduleModal
  const handleToggleChecklistFromSchedule = useCallback(
    (eventId: string, itemId: string) => {
      const prevEvents = events;
      const target = prevEvents.find((e) => e.id === eventId);
      if (target) {
        const label = `${ui.undoActionEdit}: ${target.title}`;
        pushUndo(label, () => setEvents(prevEvents));
      }
      setEvents((prev) =>
        prev.map((e) => {
          if (e.id !== eventId || !e.checklist) return e;
          const updatedChecklist = e.checklist.map((item) =>
            item.id === itemId ? { ...item, completed: !item.completed } : item
          );
          return { ...e, checklist: updatedChecklist, updatedAt: Date.now() };
        })
      );
    },
    [events, ui, pushUndo]
  );

  // Wrapped bulk / list updaters so deletes and status changes across Agenda, Settings, and Tools trigger Undo
  const eventsRef = useRef<CalendarEvent[]>(events);
  eventsRef.current = events;

  const handleUpdateEventsWithUndo = useCallback(
    (updater: SetStateAction<CalendarEvent[]>) => {
      const prevEvents = eventsRef.current;
      const nextEvents = typeof updater === 'function' ? updater(prevEvents) : updater;
      eventsRef.current = nextEvents;

      if (nextEvents.length < prevEvents.length) {
        const nextIds = new Set(nextEvents.map((e) => e.id));
        const removed = prevEvents.filter((e) => !nextIds.has(e.id));
        const label =
          removed.length === 1
            ? `${ui.undoActionDelete}: ${removed[0].title}`
            : `${ui.undoActionBatch} (${removed.length})`;
        pushUndo(label, () => setEvents(prevEvents));
      } else {
        const prevMap = new Map(prevEvents.map((e) => [e.id, e]));
        const changed = nextEvents.find((ne) => {
          const pe = prevMap.get(ne.id);
          return (
            pe &&
            (Boolean(pe.isCompleted) !== Boolean(ne.isCompleted) ||
              pe.priority !== ne.priority ||
              pe.startDate !== ne.startDate ||
              JSON.stringify(pe.checklist || []) !== JSON.stringify(ne.checklist || []))
          );
        });
        if (changed) {
          const label = `${ui.undoActionEdit}: ${changed.title}`;
          pushUndo(label, () => setEvents(prevEvents));
        }
      }
      setEvents(nextEvents);
    },
    [ui, pushUndo]
  );

  const handleUpdateCategoriesWithUndo = useCallback(
    (nextCategories: EventCategory[]) => {
      const prevCategories = categories;
      if (nextCategories.length < prevCategories.length) {
        const nextIds = new Set(nextCategories.map((c) => c.id));
        const removed = prevCategories.find((c) => !nextIds.has(c.id));
        const label = `${ui.undoActionCategories}: ${removed?.name || ''}`;
        pushUndo(label, () => setCategories(prevCategories));
      }
      setCategories(nextCategories);
    },
    [categories, ui, pushUndo]
  );

  const handleUpdateCountdownsWithUndo = useCallback(
    (nextCountdowns: CountdownItem[]) => {
      userEditedCountdownsRef.current = true;
      countdownsHydratedRef.current = true;
      const prevCountdowns = countdowns;
      if (nextCountdowns.length < prevCountdowns.length) {
        const nextIds = new Set(nextCountdowns.map((c) => c.id));
        const removed = prevCountdowns.find((c) => !nextIds.has(c.id));
        const label = `${ui.undoActionDelete}: ${removed?.title || ''}`;
        pushUndo(label, () => setCountdowns(prevCountdowns));
      } else {
        const prevMap = new Map(prevCountdowns.map((c) => [c.id, c]));
        const pinChanged = nextCountdowns.find((nc) => {
          const pc = prevMap.get(nc.id);
          return pc && Boolean(pc.isPinned) !== Boolean(nc.isPinned);
        });
        if (pinChanged) {
          const label = `${ui.undoActionEdit}: ${pinChanged.title}`;
          pushUndo(label, () => setCountdowns(prevCountdowns));
        }
      }
      setCountdowns(nextCountdowns);
    },
    [countdowns, ui, pushUndo]
  );

  const shouldHideDock =
    mainTab === 'settings' ||
    (mainTab === 'tools' && isToolsDetailActive) ||
    isKeepNotesModalOpen ||
    isHealthModalOpen ||
    isLawsModalOpen ||
    isExploreModalOpen ||
    isWeatherModalOpen ||
    isWorldClockOpen ||
    (mainTab === 'agenda' && isAgendaKeyboardOpen);

  return (
    <div
      dir={isRtlLanguage(settings.language) ? 'rtl' : 'ltr'}
      className={`min-h-screen h-[100dvh] overflow-hidden bg-[#F2F2F7] dark:bg-black text-neutral-900 dark:text-[#F5F5F7] flex flex-col font-sans transition-colors duration-200 antialiased selection:bg-[var(--ios-accent)]/20 selection:text-[var(--ios-accent)] ${
        shouldHideDock
          ? ''
          : '[@media(orientation:landscape)_and_(max-height:500px)]:ps-[76px]'
      }`}
    >
      {/* Top Header (Shown on Calendar tab; hidden on Agenda, Explore, Tools & Settings) */}
      {mainTab === 'calendar' && (
        <Header
          currentDate={currentDate}
          viewMode={viewMode}
          onViewModeChange={(v) => {
            triggerHaptic('tab', hapticsEnabled);
            handleCalendarViewChange(v);
            if (mainTab !== 'calendar') handleTabChange('calendar');
          }}
          canGoBack={mainTab !== 'calendar' || viewMode !== 'month'}
          onSystemBack={() => triggerSystemBack('button')}
          onPrev={handlePrev}
          onNext={handleNext}
          onToday={handleToday}
          onOpenSearch={() => setIsSearchModalOpen(true)}
          onOpenSettings={() => handleTabChange('settings')}
          onOpenPrivacy={() => setIsPrivacyModalOpen(true)}
          onOpenVoice={() => setIsVoiceModalOpen(true)}
          onOpenWeather={() => handleOpenWeather()}
          onOpenWorldClock={() => setIsWorldClockOpen(true)}
          location={weatherLocation}
          settings={settings}
          onUpdateSettings={setSettings}
          onToggleTheme={handleToggleTheme}
          onRefreshAll={handleRefreshAll}
          isRefreshingAll={isRefreshingAll}
        />
      )}

      {/* Main Content Area (iOS 27.2 Shared-Element Pane) */}
      <main className="flex-1 flex flex-col relative overflow-hidden">
        <div
          key={mainTab}
          style={sharedTransitionStyle('main-content-pane')}
          className="flex-1 flex flex-col min-h-0 animate-tab-crossfade"
        >
        <Suspense fallback={null}>
        {mainTab === 'calendar' && (
          <ModuleErrorBoundary moduleName={t.navCalendar || 'Calendar'}>
            {viewMode === 'day' && (
              <DayView
                currentDate={currentDate}
                events={events}
                categories={categories}
                settings={settings}
                location={weatherLocation}
                onSelectEvent={handleSelectEvent}
                onOpenWeather={(d) => handleOpenWeather(d)}
                onCreateEventAt={(d, t) => handleNewEvent(d, t)}
              />
            )}
            {viewMode === 'week' && (
              <WeekView
                currentDate={currentDate}
                events={events}
                categories={categories}
                settings={settings}
                location={weatherLocation}
                onSelectEvent={handleSelectEvent}
                onDateClick={handleDateClick}
                onCreateEventAt={(d, t) => handleNewEvent(d, t)}
              />
            )}
            {viewMode === 'month' && (
              <MonthView
                currentDate={currentDate}
                events={events}
                categories={categories}
                countdowns={countdowns}
                settings={settings}
                location={weatherLocation}
                onSelectEvent={handleSelectEvent}
                onToggleEventComplete={handleToggleEventComplete}
                onSelectDate={(d) => setCurrentDate(d)}
                onDateClick={handleDateClick}
                onCreateEventOnDate={(d) => handleNewEvent(d)}
                onOpenWorldClock={handleOpenWorldClock}
                onOpenWeather={(d) => handleOpenWeather(d)}
                onOpenAgenda={() => handleTabChange('agenda')}
                onOpenCountdowns={() => {
                  setRequestedToolTab({ tab: 'countdowns', seq: Date.now() });
                  handleTabChange('tools');
                }}
                onStartFocusForTask={(taskId) => openMiniFocusForTask(taskId)}
                onUpdateSettings={setSettings}
                onOpenNoteForDate={handleOpenNoteCreateForDate}
                onOpenNoteById={handleOpenNoteById}
                onOpenOpinionArticle={handleOpenOpinionArticle}
                onPrev={handlePrev}
                onNext={handleNext}
              />
            )}
            {viewMode === 'year' && (
              <YearView
                currentDate={currentDate}
                events={events}
                settings={settings}
                onNavigateToMonth={(y, m) => {
                  triggerHaptic('selection', hapticsEnabled);
                  const d = new Date(y, m, 1);
                  setCurrentDate(d);
                  handleCalendarViewChange('month');
                }}
                onNavigateToDay={(d) => {
                  triggerHaptic('selection', hapticsEnabled);
                  setCurrentDate(d);
                  handleCalendarViewChange('day');
                }}
              />
            )}
          </ModuleErrorBoundary>
        )}

        {/* Tab 2: To-Do / Agenda View (TickTick Pro) */}
        {mainTab === 'agenda' && (
          <ModuleErrorBoundary moduleName={t.navAgenda || 'Agenda'}>
            <AgendaView
              currentDate={currentDate}
              events={events}
              categories={categories}
              settings={settings}
              onSelectEvent={handleSelectEvent}
              onNewEvent={() => handleNewEvent()}
              onUpdateEvents={handleUpdateEventsWithUndo}
              onUpdateEventsDirect={setEvents}
              onUpdateCategories={handleUpdateCategoriesWithUndo}
              onNavigateToDate={(dStr) => {
                triggerHaptic('selection', hapticsEnabled);
                setCurrentDate(parseDate(dStr));
                setViewMode('month');
                handleTabChange('calendar');
              }}
              onStartFocusInTab={(taskId) => openMiniFocusForTask(taskId)}
              miniFocusRequest={miniFocusRequest}
              onKeyboardOpenChange={setIsAgendaKeyboardOpen}
            />
          </ModuleErrorBoundary>
        )}

        {/* Tab 3: Khan Academy-Inspired Explore Learning Studio */}
        {mainTab === 'explore' && (
          <ModuleErrorBoundary moduleName={t.navFocus || 'Explore'}>
            <ExploreLearningView settings={settings} />
          </ModuleErrorBoundary>
        )}

        {/* Tab 4: Tools (Contains Countdowns, Stock Indices, Metals, PMI/CPI, Date Calculators) */}
        {mainTab === 'tools' && (
          <ModuleErrorBoundary moduleName={t.navTools || 'Tools'}>
            <ToolsView
              settings={settings}
              events={events}
              countdowns={countdowns}
              onUpdateEvent={handleUpsertEventFromTools}
              onUpdateCountdowns={handleUpdateCountdownsWithUndo}
              onOpenWeather={() => handleOpenWeather()}
              onNavigateToCalendar={() => handleTabChange('calendar')}
              onOpenSettings={() => handleTabChange('settings')}
              requestedSubTab={requestedToolTab}
              toolsResetSeq={toolsResetSeq}
              onDetailModeChange={setIsToolsDetailActive}
            />
          </ModuleErrorBoundary>
        )}

        {/* Tab 5: Settings */}
        {mainTab === 'settings' && (
          <ModuleErrorBoundary moduleName={t.settingsTitle || 'Settings'}>
            <SettingsView
              settings={settings}
              onUpdateSettings={setSettings}
              categories={categories}
              onUpdateCategories={handleUpdateCategoriesWithUndo}
              events={events}
              onUpdateEvents={handleUpdateEventsWithUndo}
              onResetSampleEvents={handleResetSampleEvents}
              currentYear={currentDate.getFullYear()}
              onBack={() => triggerSystemBack('button')}
              onRefreshAll={handleRefreshAll}
              isRefreshingAll={isRefreshingAll}
            />
          </ModuleErrorBoundary>
        )}
        </Suspense>
        </div>

        {/* Auto Cross-Timezone Floating Sidebar inside calendar main */}
        <CrossTimezoneSidebar
          location={weatherLocation}
          settings={settings}
          isCalendarActive={mainTab === 'calendar'}
          onOpenWorldClock={handleOpenWorldClock}
        />
      </main>

      {/* Global 30-Second Floating Undo Overlay (Top-Center iOS 27.2 Liquid Glass Capsule) */}
      {undoEntry && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[calc(env(safe-area-inset-top)+12px)] left-1/2 -translate-x-1/2 z-[120] w-[min(92vw,420px)] px-3.5 py-2 rounded-full bg-white/86 dark:bg-[#1C1C1E]/88 text-neutral-900 dark:text-[#F5F5F7] backdrop-blur-2xl backdrop-saturate-180 border border-black/10 dark:border-white/15 shadow-[0_12px_36px_rgba(0,0,0,0.14),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_14px_40px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.16)] flex items-center justify-between gap-2.5 animate-fade-in"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-full bg-black/[0.06] dark:bg-white/12 flex items-center justify-center shrink-0 text-[10px] font-bold tabular-nums">
              {undoRemainingSec}s
            </span>
            <span className="text-xs font-semibold truncate">{undoEntry.label}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExecuteUndo}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--ios-accent)] text-white text-xs font-bold shadow-sm transition-all active:scale-95 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{ui.undoBtnLabel}</span>
            </button>
            <button
              type="button"
              onClick={handleDismissUndo}
              className="p-1 rounded-full text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
              aria-label="Dismiss undo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Global Live Sync Feedback Toast (Top-Center Liquid Glass Capsule) */}
      {syncFeedbackToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-[calc(env(safe-area-inset-top)+12px)] left-1/2 -translate-x-1/2 z-[125] px-4 py-2 rounded-full bg-white/86 dark:bg-[#1C1C1E]/88 text-neutral-900 dark:text-[#F5F5F7] text-xs font-semibold border border-black/10 dark:border-white/15 shadow-[0_10px_30px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl backdrop-saturate-180 animate-fade-in whitespace-nowrap pointer-events-none"
        >
          {syncFeedbackToast}
        </div>
      )}

      {/* Floating Bottom Dock */}
      <BottomDock
        currentTab={mainTab}
        onTabChange={handleTabChange}
        hideDock={shouldHideDock}
        settings={settings}
      />

      {/* Calendar Floating "+" Action Button (Short tap: New Event | Long press: Quick Menu) */}
      {mainTab === 'calendar' && !shouldHideDock && (
        <div
          ref={calendarFabRef}
          className="fixed end-4 sm:end-6 bottom-[calc(env(safe-area-inset-bottom)+84px)] [@media(orientation:landscape)_and_(max-height:500px)]:bottom-[calc(env(safe-area-inset-bottom)+16px)] z-30"
        >
          {isCalendarFabMenuOpen && (
            <div
              role="menu"
              aria-label={t.createEvent}
              className="absolute end-0 bottom-full mb-2.5 w-44 rounded-2xl bg-white/92 dark:bg-[#1C1C1E]/92 backdrop-blur-2xl backdrop-saturate-[180%] border border-black/[0.08] dark:border-white/[0.14] shadow-[0_14px_38px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_16px_44px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.16)] p-1.5 animate-fade-in space-y-0.5"
            >
              {[
                {
                  id: 'event',
                  label: t.createEvent,
                  icon: CalendarIcon,
                  action: () => handleNewEvent(),
                },
                {
                  id: 'laws',
                  label: ui.fabLaws,
                  icon: Scale,
                  action: () => setIsLawsModalOpen(true),
                },
                {
                  id: 'health',
                  label: ui.fabHealth,
                  icon: Heart,
                  action: () => setIsHealthModalOpen(true),
                },
                {
                  id: 'explore',
                  label: ui.fabExplore,
                  icon: GraduationCap,
                  action: () => setIsExploreModalOpen(true),
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      triggerHaptic('selection', hapticsEnabled);
                      setIsCalendarFabMenuOpen(false);
                      item.action();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-neutral-900 dark:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    <Icon className="w-4 h-4 text-neutral-600 dark:text-neutral-300 shrink-0 stroke-[1.75]" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              clearCalendarFabHold();
              suppressCalendarFabClickRef.current = false;
              calendarFabStartRef.current = { x: e.clientX, y: e.clientY };
              calendarFabHoldTimerRef.current = window.setTimeout(() => {
                calendarFabHoldTimerRef.current = null;
                suppressCalendarFabClickRef.current = true;
                triggerHaptic('selection', hapticsEnabled);
                setIsCalendarFabMenuOpen(true);
              }, 360);
            }}
            onPointerMove={(e) => {
              if (!calendarFabStartRef.current || calendarFabHoldTimerRef.current === null) return;
              if (
                Math.hypot(
                  e.clientX - calendarFabStartRef.current.x,
                  e.clientY - calendarFabStartRef.current.y
                ) > 10
              ) {
                clearCalendarFabHold();
              }
            }}
            onPointerUp={() => {
              clearCalendarFabHold();
              calendarFabStartRef.current = null;
            }}
            onPointerCancel={() => {
              clearCalendarFabHold();
              calendarFabStartRef.current = null;
            }}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (suppressCalendarFabClickRef.current) {
                suppressCalendarFabClickRef.current = false;
                return;
              }
              if (isCalendarFabMenuOpen) {
                setIsCalendarFabMenuOpen(false);
                return;
              }
              triggerHaptic('selection', hapticsEnabled);
              handleNewEvent();
            }}
            aria-label={t.createEvent}
            title={t.createEvent}
            aria-expanded={isCalendarFabMenuOpen}
            aria-haspopup="menu"
            className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--ios-accent)] hover:opacity-95 text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer touch-none select-none ${
              isCalendarFabMenuOpen ? 'rotate-45' : ''
            }`}
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Top Due Note Reminder Banner (iOS 27.2 Liquid Glass Capsule) */}
      {dueNoteReminders.length > 0 && (() => {
        const topReminder = dueNoteReminders[0];
        const remDate = topReminder.reminderAt ? new Date(topReminder.reminderAt) : null;
        const remTimeLabel = remDate
          ? `${String(remDate.getMonth() + 1).padStart(2, '0')}-${String(
              remDate.getDate()
            ).padStart(2, '0')} ${String(remDate.getHours()).padStart(2, '0')}:${String(
              remDate.getMinutes()
            ).padStart(2, '0')}`
          : '';
        return (
          <div
            role="alert"
            className="fixed top-[max(0.75rem,var(--safe-top,env(safe-area-inset-top)))] left-1/2 -translate-x-1/2 z-[140] w-[min(94vw,460px)] rounded-2xl bg-white/86 dark:bg-[#1C1C1E]/88 text-neutral-900 dark:text-[#F5F5F7] backdrop-blur-2xl backdrop-saturate-[180%] border border-black/[0.08] dark:border-white/[0.14] shadow-[0_14px_38px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_16px_44px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.16)] px-3.5 py-2.5 flex items-center justify-between gap-2.5 animate-fade-in"
          >
            <button
              type="button"
              onClick={() => handleOpenNoteById(topReminder.id)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <span className="w-8 h-8 rounded-xl bg-black/[0.06] dark:bg-white/[0.10] text-[var(--ios-accent)] flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold truncate">
                    {topReminder.title || '备忘录提醒'}
                  </span>
                  {dueNoteReminders.length > 1 && (
                    <span className="text-[10px] font-bold font-mono tabular-nums text-[var(--ios-accent)] shrink-0">
                      +{dueNoteReminders.length - 1}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-neutral-600 dark:text-neutral-300 truncate">
                  {remTimeLabel ? `${remTimeLabel} · ` : ''}
                  {getNotePreviewText(topReminder) || '点击查看备忘录详情'}
                </p>
              </div>
            </button>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={noteReminderActionBusy}
                onClick={() => void handleSnoozeNoteReminder(topReminder)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-[11px] font-bold text-neutral-800 dark:text-neutral-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Clock className="w-3 h-3" />
                <span>推迟 1 小时</span>
              </button>
              <button
                type="button"
                disabled={noteReminderActionBusy}
                onClick={() => void handleCompleteNoteReminder(topReminder)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--ios-accent)] hover:opacity-90 text-white text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3 h-3" />
                <span>完成</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Audio / Visual Notification Toast */}
      <NotificationToast
        notifications={notifications}
        onDismiss={handleDismissNotification}
        onOpenEvent={handleOpenEventFromNotification}
        language={settings.language}
      />

      {/* Modals (Lazy-Loaded On Demand) */}
      <Suspense fallback={null}>
        {/* 1. Date Schedule Modal */}
        {isDateScheduleModalOpen && (
          <DateScheduleModal
            isOpen={isDateScheduleModalOpen}
            onClose={() => setIsDateScheduleModalOpen(false)}
            dateStr={selectedDateForSchedule}
            events={events}
            categories={categories}
            countdowns={countdowns}
            settings={settings}
            location={weatherLocation}
            onSelectEvent={(e) => {
              setIsDateScheduleModalOpen(false);
              handleSelectEvent(e);
            }}
            onCreateEventOnDate={(d) => {
              setIsDateScheduleModalOpen(false);
              handleNewEvent(d);
            }}
            onNavigateToDayView={(d) => {
              triggerHaptic('selection', hapticsEnabled);
              setIsDateScheduleModalOpen(false);
              setCurrentDate(d);
              handleCalendarViewChange('day');
              handleTabChange('calendar');
            }}
            onOpenWeather={(d) => {
              setIsDateScheduleModalOpen(false);
              handleOpenWeather(d);
            }}
            onToggleChecklist={handleToggleChecklistFromSchedule}
            onStartFocus={(taskId) => {
              setIsDateScheduleModalOpen(false);
              openMiniFocusForTask(taskId);
            }}
            onCreateNoteOnDate={handleOpenNoteCreateForDate}
            onSelectNote={handleOpenNoteById}
          />
        )}

        {/* 2 & 3. World Clock & Weather Modals */}
        {isWorldClockOpen && (
          <WorldClockModal
            isOpen={isWorldClockOpen}
            onClose={() => setIsWorldClockOpen(false)}
            settings={settings}
            initialCity={worldClockInitialCity}
          />
        )}

        {isWeatherModalOpen && (
          <WeatherModal
            isOpen={isWeatherModalOpen}
            onClose={() => setIsWeatherModalOpen(false)}
            targetDateStr={weatherTargetDate}
            location={weatherLocation}
            offlineMode={settings.offlineMode}
            onUpdateLocation={(loc) => {
              setWeatherLocation(loc);
              saveSavedLocation(loc);
              if (!settings.offlineMode) {
                fetchWeatherData(loc, settings.language, true).catch(() => {});
              }
            }}
            language={settings.language}
            onNavigateToDay={(d) => {
              triggerHaptic('selection', hapticsEnabled);
              setIsWeatherModalOpen(false);
              setCurrentDate(d);
              handleCalendarViewChange('day');
              handleTabChange('calendar');
            }}
            onCreateEventOnDate={(d) => {
              setIsWeatherModalOpen(false);
              handleNewEvent(d);
            }}
          />
        )}

        {/* 4. Event Create / Edit Modal */}
        {isEventModalOpen && (
          <EventModal
            isOpen={isEventModalOpen}
            onClose={() => setIsEventModalOpen(false)}
            onSave={handleSaveEvent}
            onDelete={handleDeleteEvent}
            initialEvent={selectedEventForModal}
            categories={categories}
            settings={settings}
          />
        )}

        {/* 5. Event Detail Modal */}
        {isDetailModalOpen && selectedEventForDetail && (
          <EventDetailModal
            event={selectedEventForDetail}
            categories={categories}
            settings={settings}
            onClose={closeDetailModal}
            onEdit={(e) => {
              closeDetailModal();
              setSelectedEventForModal(e);
              setIsEventModalOpen(true);
            }}
            onDelete={handleDeleteEvent}
            onDuplicate={handleDuplicateEvent}
            onUpdateEvent={handleUpdateEvent}
            onStartFocus={(taskId) => {
              closeDetailModal();
              openMiniFocusForTask(taskId);
            }}
          />
        )}

        {/* 6. Search Modal */}
        {isSearchModalOpen && (
          <SearchModal
            isOpen={isSearchModalOpen}
            onClose={() => setIsSearchModalOpen(false)}
            events={events}
            categories={categories}
            settings={settings}
            onSelectEvent={(e) => {
              setIsSearchModalOpen(false);
              handleSelectEvent(e);
            }}
            onSelectLawResult={(target) => {
              setIsSearchModalOpen(false);
              setLawsInitialTarget({ ...target, seq: Date.now() });
              setIsLawsModalOpen(true);
            }}
            onSelectNoteResult={(noteId) => {
              setIsSearchModalOpen(false);
              handleOpenNoteById(noteId);
            }}
            onSelectLifeGuideResult={(entryId) => {
              setIsSearchModalOpen(false);
              setRequestedToolTab({ tab: 'life_guide', seq: Date.now(), lifeGuideEntryId: entryId });
              handleTabChange('tools');
            }}
            onSelectToolResult={(target) => {
              setIsSearchModalOpen(false);
              if (target === 'worldclock') {
                setIsWorldClockOpen(true);
              } else if (target === 'english') {
                setIsExploreModalOpen(true);
              } else if (target === 'health') {
                setIsHealthModalOpen(true);
              } else {
                setRequestedToolTab({ tab: target, seq: Date.now() });
                handleTabChange('tools');
              }
            }}
          />
        )}

        {/* 7. Settings Modal (Optional quick access) */}
        {isSettingsModalOpen && (
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={() => setIsSettingsModalOpen(false)}
            settings={settings}
            onUpdateSettings={setSettings}
            categories={categories}
            onUpdateCategories={handleUpdateCategoriesWithUndo}
            onResetSampleEvents={handleResetSampleEvents}
            currentYear={currentDate.getFullYear()}
          />
        )}

        {/* 8. Privacy Badge Modal */}
        {isPrivacyModalOpen && (
          <PrivacyBadgeModal
            isOpen={isPrivacyModalOpen}
            onClose={() => setIsPrivacyModalOpen(false)}
            settings={settings}
            eventCount={events.length}
          />
        )}

        {/* 9. Voice & Smart Accessibility Modal */}
        {isVoiceModalOpen && (
          <VoiceModal
            isOpen={isVoiceModalOpen}
            onClose={() => setIsVoiceModalOpen(false)}
            settings={settings}
            onCommand={handleVoiceCommand}
          />
        )}

        {/* 10-13. Tool & Utility Modals (Notes, Health, Laws, English) */}
        {isKeepNotesModalOpen && (
          <KeepNotesModal
            isOpen={isKeepNotesModalOpen}
            onClose={() => {
              setIsKeepNotesModalOpen(false);
              setKeepNotesInitialIntent(null);
            }}
            settings={settings}
            initialIntent={keepNotesInitialIntent}
            onAddScheduleEvent={handleUpsertEventFromTools}
            onOpenArticle={handleOpenOpinionArticle}
          />
        )}

        {isHealthModalOpen && (
          <HealthModal
            isOpen={isHealthModalOpen}
            onClose={() => setIsHealthModalOpen(false)}
            settings={settings}
            completedFocusSessionsToday={events.reduce(
              (sum, ev) => sum + (ev.completedPomodoros || 0),
              0
            )}
          />
        )}

        {isLawsModalOpen && (
          <LawsModal
            isOpen={isLawsModalOpen}
            onClose={() => {
              setIsLawsModalOpen(false);
              setLawsInitialTarget(null);
            }}
            settings={settings}
            initialTarget={lawsInitialTarget}
          />
        )}

        {isExploreModalOpen && (
          <ExploreEnglishModal
            isOpen={isExploreModalOpen}
            onClose={() => setIsExploreModalOpen(false)}
            settings={settings}
          />
        )}
      </Suspense>

      {/* Global Leading-Edge Swipe Back Visual Indicator */}
      <SystemBackEdgeIndicator />

      {/* Root Double-Back Exit Toast (Top-Center Liquid Glass Capsule) */}
      {showRootBackHint && (
        <div className="fixed top-[calc(env(safe-area-inset-top)+12px)] left-1/2 -translate-x-1/2 z-[125] px-4 py-2 rounded-full bg-white/86 dark:bg-[#1C1C1E]/88 text-neutral-900 dark:text-[#F5F5F7] text-xs font-semibold border border-black/10 dark:border-white/15 shadow-[0_10px_30px_rgba(0,0,0,0.14),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl backdrop-saturate-180 animate-fade-in whitespace-nowrap pointer-events-none">
          {ui.rootBackExitHint}
        </div>
      )}
    </div>
  );
}

export default App;
