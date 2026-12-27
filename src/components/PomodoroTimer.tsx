import React, { useEffect, useState } from 'react';
import { CalendarEvent, AppSettings, AmbientSoundType } from '../types/calendar';
import { getTranslation } from '../utils/i18n';
import { getTodoFocusLabels } from '../utils/todoFocusI18n';
import {
  pomodoroController,
  usePomodoroTimerState,
} from '../utils/pomodoroController';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Volume2,
  ListTodo,
  ShieldAlert,
  ArrowUpRight,
} from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';

interface PomodoroTimerProps {
  events: CalendarEvent[];
  onUpdateEvent: (event: CalendarEvent) => void;
  settings: AppSettings;
  activeTaskId?: string;
  onSelectTask?: (taskId: string) => void;
  onOpenFullFocus?: (taskId?: string) => void;
  onCloseSheet?: () => void;
  isTopBackLayer?: boolean;
  compactSheet?: boolean;
  headerTouchHandlers?: {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchMove: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => void;
    onTouchCancel: () => void;
  };
}

export const PomodoroTimer: React.FC<PomodoroTimerProps> = ({
  events,
  onUpdateEvent,
  settings,
  activeTaskId,
  onSelectTask,
  onOpenFullFocus,
  onCloseSheet,
  isTopBackLayer = false,
  compactSheet = false,
  headerTouchHandlers,
}) => {
  const t = getTranslation(settings.language);
  const tf = getTodoFocusLabels(settings.language);
  const isZh = settings.language === 'zh-CN' || settings.language === 'zh-TW';

  const snap = usePomodoroTimerState();
  const [customInput, setCustomInput] = useState<string>(String(snap.customWorkMinutes));

  useEffect(() => {
    setCustomInput(String(snap.customWorkMinutes));
  }, [snap.customWorkMinutes]);

  useEffect(() => {
    if (activeTaskId) {
      const target = events.find((e) => e.id === activeTaskId);
      pomodoroController.bindTask(activeTaskId, target?.title);
    }
  }, [activeTaskId, events]);

  useEffect(() => {
    return pomodoroController.onWorkSessionComplete((completedTaskId) => {
      if (!completedTaskId) return;
      const target = events.find((e) => e.id === completedTaskId);
      if (target) {
        onUpdateEvent({
          ...target,
          completedPomodoros: (target.completedPomodoros || 0) + 1,
          updatedAt: Date.now(),
        });
      }
    });
  }, [events, onUpdateEvent]);

  const activeTask = events.find((e) => e.id === snap.taskId);
  const minutes = Math.floor(snap.remainingSeconds / 60);
  const seconds = snap.remainingSeconds % 60;
  const timeFormatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const progressPercent =
    ((snap.durationSeconds - snap.remainingSeconds) / Math.max(1, snap.durationSeconds)) * 100;

  const incompleteTasks = events.filter(
    (e) =>
      (!e.recordType || e.recordType === 'task') &&
      !e.isCompleted &&
      !e.isInTrash &&
      !e.isDeleted &&
      !e.isWontDo &&
      e.kind !== 'note' &&
      !e.id.startsWith('evt-acc-') &&
      e.categoryId !== 'cat-expense' &&
      e.categoryId !== 'cat-income'
  );

  const applyCustomMinutes = () => {
    const parsed = parseInt(customInput, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 120) {
      pomodoroController.setCustomWorkMinutes(parsed);
    }
  };

  return (
    <div
      className={`relative transition-all duration-300 ${
        compactSheet
          ? 'rounded-t-3xl sm:rounded-3xl flex flex-col max-h-[90dvh] overflow-hidden'
          : 'rounded-3xl p-5 sm:p-6'
      } bg-white/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl border border-black/[0.08] dark:border-white/[0.08] shadow-xl`}
    >
      {/* Grab Handle & Header Bar (Exclusive Swipe-Down Region in Sheet Mode) */}
      <div
        {...(compactSheet ? headerTouchHandlers : {})}
        className={
          compactSheet
            ? 'shrink-0 px-4 pt-3 sm:px-5 sm:pt-4 select-none cursor-grab active:cursor-grabbing'
            : ''
        }
      >
        {compactSheet && (
          <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto mb-3" />
        )}

        {/* Top Header */}
        <div className="w-full flex items-center justify-between gap-2 pb-3 border-b border-neutral-200/70 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2 truncate">
              <span>🍅 {t.pomodoroTitle}</span>
              <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                {snap.todayMinutes}m · {snap.todayCount}
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenFullFocus && (
              <button
                type="button"
                onClick={() => onOpenFullFocus(snap.taskId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-100 dark:bg-white/[0.08] hover:bg-neutral-200 dark:hover:bg-white/[0.14] text-xs font-semibold text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{tf.openFocusStudio}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onCloseSheet && (
              <CircleCloseButton
                onClick={onCloseSheet}
                ariaLabel="关闭"
                dataBack={isTopBackLayer}
              />
            )}
          </div>
        </div>
      </div>

      {/* Scrollable Body (Isolated from Swipe-Down Close, Safe-Area Bottom Clearance) */}
      <div
        className={
          compactSheet
            ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3.5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-5 sm:pb-5'
            : ''
        }
      >
        {/* Mode Switcher Tabs (iOS Frosted Groove) */}
        <div className={`flex items-center justify-center gap-2 ${compactSheet ? 'mb-3.5' : 'my-3.5'}`}>
          <div className="grid grid-cols-3 p-[3px] rounded-[12px] bg-black/[0.05] dark:bg-white/[0.08] w-full max-w-md">
            <button
              type="button"
              onClick={() => pomodoroController.switchMode('work')}
              className={`px-1.5 sm:px-2.5 py-1.5 rounded-[9px] text-xs text-center whitespace-nowrap transition-all cursor-pointer ${
                snap.mode === 'work'
                  ? 'bg-white dark:bg-[#2C2C2E] text-neutral-900 dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-medium'
              }`}
            >
              {t.pomoWork}
            </button>
            <button
              type="button"
              onClick={() => pomodoroController.switchMode('short_break')}
              className={`px-1.5 sm:px-2.5 py-1.5 rounded-[9px] text-xs text-center whitespace-nowrap transition-all cursor-pointer ${
                snap.mode === 'short_break'
                  ? 'bg-white dark:bg-[#2C2C2E] text-emerald-600 dark:text-emerald-400 font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-medium'
              }`}
            >
              {t.pomoShortBreak}
            </button>
            <button
              type="button"
              onClick={() => pomodoroController.switchMode('long_break')}
              className={`px-1.5 sm:px-2.5 py-1.5 rounded-[9px] text-xs text-center whitespace-nowrap transition-all cursor-pointer ${
                snap.mode === 'long_break'
                  ? 'bg-white dark:bg-[#2C2C2E] text-[var(--ios-accent)] font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-medium'
              }`}
            >
              {t.pomoLongBreak}
            </button>
          </div>
        </div>

      {/* Custom Focus Duration Presets */}
      {!snap.isRunning && snap.mode === 'work' && (
        <div className="flex items-center justify-center gap-1.5 flex-wrap mb-3">
          {[15, 25, 45, 60].map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => pomodoroController.setCustomWorkMinutes(mins)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border tabular-nums cursor-pointer transition-all ${
                snap.customWorkMinutes === mins
                  ? 'bg-[var(--ios-accent-soft)] border-[var(--ios-accent-ring)] text-[var(--ios-accent)] font-semibold'
                  : 'bg-[#F8F8FA] dark:bg-[#2C2C2E] border-black/[0.05] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.12]'
              }`}
            >
              {mins}m
            </button>
          ))}
          <div className="inline-flex items-center gap-1">
            <input
              type="number"
              min={1}
              max={120}
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              onBlur={applyCustomMinutes}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyCustomMinutes();
              }}
              aria-label={isZh ? '自定义专注分钟数' : 'Custom focus minutes'}
              className="w-14 rounded-full border border-transparent bg-black/[0.04] dark:bg-white/[0.07] px-1.5 py-1 text-center text-base sm:text-xs font-semibold tabular-nums text-neutral-800 dark:text-neutral-200 focus:outline-none focus:bg-white dark:focus:bg-[#2C2C2E] focus:border-[var(--ios-accent)]/40 focus:ring-4 focus:ring-[var(--ios-accent)]/12"
            />
            <span className="text-[11px] text-neutral-400">{isZh ? '分' : 'm'}</span>
          </div>
        </div>
      )}

      {/* Linked Task Selector */}
      <div className="w-full max-w-md mx-auto mb-3">
        <div className="flex items-center gap-2 p-2 px-3 rounded-[14px] bg-[#F8F8FA] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.08] text-xs">
          <ListTodo className="w-4 h-4 text-[var(--ios-accent)]/85 shrink-0" />
          <select
            value={snap.taskId || ''}
            onChange={(e) => {
              const val = e.target.value || undefined;
              const found = events.find((item) => item.id === val);
              pomodoroController.bindTask(val, found?.title);
              if (onSelectTask && val) onSelectTask(val);
            }}
            className="flex-1 bg-transparent text-neutral-800 dark:text-neutral-200 focus:outline-none truncate font-medium"
          >
            <option value="">{t.pomoNoTask}</option>
            {incompleteTasks.map((tItem) => (
              <option key={tItem.id} value={tItem.id}>
                {tItem.title} {tItem.completedPomodoros ? `(${tItem.completedPomodoros}🍅)` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Optical Circular Countdown Display */}
      <div className="relative my-2 flex flex-col items-center justify-center">
        {(() => {
          const ringRadius = 43.5;
          const circumference = 2 * Math.PI * ringRadius;
          const clampedPct = Math.max(0, Math.min(100, progressPercent));
          const dashOffset = circumference - (circumference * clampedPct) / 100;
          const angleRad = ((clampedPct / 100) * 360 - 90) * (Math.PI / 180);
          const knobX = 50 + ringRadius * Math.cos(angleRad);
          const knobY = 50 + ringRadius * Math.sin(angleRad);
          const gradientId =
            snap.mode === 'work'
              ? 'pomoOptGradWork'
              : snap.mode === 'short_break'
              ? 'pomoOptGradShort'
              : 'pomoOptGradLong';
          const haloClass =
            snap.mode === 'work'
              ? 'bg-[#FF3B30]/12 dark:bg-[#FF453A]/16'
              : snap.mode === 'short_break'
              ? 'bg-[#34C759]/12 dark:bg-[#30D158]/16'
              : 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/18';
          const knobColor =
            snap.mode === 'work'
              ? '#FF3B30'
              : snap.mode === 'short_break'
              ? '#34C759'
              : '#007AFF';
          return (
            <div className="relative w-48 sm:w-56 h-48 sm:h-56 rounded-full flex items-center justify-center">
              {/* Soft Optical Ambient Halo */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-4 rounded-full blur-2xl transition-colors duration-500 ${haloClass}`}
              />
              {/* Precision Inner Glass Disc */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-5 rounded-full bg-white/75 dark:bg-[#2C2C2E]/65 border border-black/[0.04] dark:border-white/[0.07] shadow-[inset_0_1px_1px_rgba(255,255,255,0.85),0_8px_24px_rgba(0,0,0,0.04)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_10px_28px_rgba(0,0,0,0.35)]"
              />
              <svg className="relative z-10 w-full h-full" viewBox="0 0 100 100">
                <defs>
                  <linearGradient id="pomoOptGradWork" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#FF6B5E" />
                    <stop offset="100%" stopColor="#FF3B30" />
                  </linearGradient>
                  <linearGradient id="pomoOptGradShort" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#32D74B" />
                    <stop offset="100%" stopColor="#28B49A" />
                  </linearGradient>
                  <linearGradient id="pomoOptGradLong" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#5AC8FA" />
                    <stop offset="100%" stopColor="#007AFF" />
                  </linearGradient>
                  <filter id="pomoOptGlow" x="-25%" y="-25%" width="150%" height="150%">
                    <feGaussianBlur stdDeviation="1.4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {/* Hairline Outer Optical Bezel */}
                <circle
                  cx="50"
                  cy="50"
                  r="47.2"
                  stroke="currentColor"
                  className="text-black/[0.045] dark:text-white/[0.07]"
                  strokeWidth="0.6"
                  fill="transparent"
                />
                {/* Recessed Track */}
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  stroke="currentColor"
                  className="text-black/[0.055] dark:text-white/[0.09]"
                  strokeWidth="3.2"
                  fill="transparent"
                />
                {/* Dynamic Optical Progress Arc */}
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  transform="rotate(-90 50 50)"
                  stroke={`url(#${gradientId})`}
                  filter={clampedPct > 0 ? 'url(#pomoOptGlow)' : undefined}
                  strokeWidth="4.2"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  fill="transparent"
                  className="transition-[stroke-dashoffset] duration-500 ease-out"
                />
                {/* Specular Endpoint Bead */}
                {clampedPct > 0.5 && (
                  <circle
                    cx={knobX}
                    cy={knobY}
                    r="2.4"
                    fill="#FFFFFF"
                    stroke={knobColor}
                    strokeWidth="1.2"
                  />
                )}
              </svg>

              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center text-center px-6">
                <span className="text-4xl sm:text-[42px] font-semibold tracking-tight text-neutral-900 dark:text-white tabular-nums leading-none">
                  {timeFormatted}
                </span>
                <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mt-1.5">
                  {snap.mode === 'work'
                    ? t.pomoWork
                    : snap.mode === 'short_break'
                    ? t.pomoShortBreak
                    : t.pomoLongBreak}
                </span>
                {activeTask && (
                  <span className="text-[11px] font-medium text-[var(--ios-accent)]/85 max-w-[132px] truncate mt-0.5">
                    {activeTask.title}
                  </span>
                )}
              </div>
            </div>
          );
        })()}

        {/* Primary Controls */}
        <div className="flex items-center gap-3 mt-3.5">
          <button
            type="button"
            onClick={() => pomodoroController.reset()}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[#F8F8FA] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.12] active:scale-[0.95] transition-all cursor-pointer"
            title={t.pomoReset}
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => pomodoroController.toggleStartPause()}
            className={`min-h-[46px] px-8 py-2.5 rounded-full text-white font-semibold flex items-center gap-2 transition-all active:scale-[0.97] text-sm cursor-pointer ${
              snap.isRunning
                ? 'bg-[#FF9500] dark:bg-[#FF9F0A] shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_4px_14px_rgba(255,149,0,0.3)] hover:brightness-105'
                : 'bg-[var(--ios-accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_4px_14px_var(--ios-accent-ring)] hover:brightness-105'
            }`}
          >
            {snap.isRunning ? (
              <>
                <Pause className="w-4 h-4" />
                <span>{t.pomoPause}</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-white" />
                <span>{t.pomoStart}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => pomodoroController.completeNow()}
            disabled={snap.isRunning && snap.strictMode}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[#F8F8FA] dark:bg-[#2C2C2E] border border-black/[0.05] dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.12] active:scale-[0.95] transition-all cursor-pointer disabled:opacity-35"
            title={t.done}
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Ambient Sound & Strict Mode Controls */}
      <div className="w-full pt-3 mt-3 border-t border-neutral-200/70 dark:border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 sm:pb-0">
          <span className="text-neutral-500 font-medium shrink-0">{t.ambientSoundLabel}:</span>
          {[
            { id: 'none' as AmbientSoundType, label: t.priorityNone || 'Off' },
            { id: 'rain' as AmbientSoundType, label: t.ambientRain || 'Rain' },
            { id: 'waves' as AmbientSoundType, label: t.ambientWaves || 'Waves' },
            { id: 'forest' as AmbientSoundType, label: t.ambientForest || 'Forest' },
            { id: 'cafe' as AmbientSoundType, label: t.ambientCafe || 'Cafe' },
            { id: 'campfire' as AmbientSoundType, label: t.ambientCampfire || 'Campfire' },
            { id: 'whitenoise' as AmbientSoundType, label: t.ambientWhiteNoise || 'White' },
          ].map((snd) => (
            <button
              key={snd.id}
              type="button"
              onClick={() => pomodoroController.setAmbientSound(snd.id)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                snap.ambientSound === snd.id
                  ? 'bg-[var(--ios-accent)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_6px_var(--ios-accent-ring)]'
                  : 'bg-[#F8F8FA] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.12]'
              }`}
            >
              {snd.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {snap.ambientSound !== 'none' && (
            <div className="flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-neutral-400" />
              <input
                type="range"
                min="0.05"
                max="1"
                step="0.05"
                value={snap.ambientVolume}
                onChange={(e) => pomodoroController.setAmbientVolume(parseFloat(e.target.value))}
                className="w-16 accent-[var(--ios-accent)]"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => pomodoroController.setStrictMode(!snap.strictMode)}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
              snap.strictMode
                ? 'bg-[#FF3B30]/10 text-[#FF3B30] dark:text-[#FF453A] border border-[#FF3B30]/20'
                : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{t.strictModeLabel}</span>
          </button>
        </div>
      </div>
      </div>
    </div>
  );
};
