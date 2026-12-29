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
          : 'flex-1 min-h-0 h-full max-h-[calc(100dvh-84px)] landscape:h-[100dvh] landscape:max-h-full landscape:min-h-0 flex flex-col justify-between py-3 px-4 sm:px-6 rounded-3xl overflow-hidden'
      } bg-white/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.09] shadow-[0_8px_30px_rgba(0,0,0,0.06)] dark:shadow-[0_10px_34px_rgba(0,0,0,0.4)]`}
    >
      {/* Grab Handle & Header Bar (Exclusive Swipe-Down Region in Sheet Mode) */}
      <div
        {...(compactSheet ? headerTouchHandlers : {})}
        className={
          compactSheet
            ? 'shrink-0 px-4 pt-3 sm:px-5 sm:pt-4 select-none cursor-grab active:cursor-grabbing'
            : 'shrink-0'
        }
      >
        {compactSheet && (
          <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto mb-3" />
        )}

        {/* Top Header */}
        <div className="w-full flex items-center justify-between gap-2 pb-2 border-b border-black/[0.06] dark:border-white/[0.09]">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-2 truncate">
              <span>{t.pomodoroTitle}</span>
              <span className="text-xs font-medium text-[#86868B] dark:text-[#98989D] tabular-nums">
                {snap.todayMinutes}m · {snap.todayCount}
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenFullFocus && (
              <button
                type="button"
                onClick={() => onOpenFullFocus(snap.taskId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/[0.045] dark:bg-white/[0.08] hover:bg-black/[0.08] dark:hover:bg-white/[0.14] text-xs font-medium text-[#1D1D1F]/85 dark:text-[#F5F5F7]/90 transition-colors cursor-pointer whitespace-nowrap"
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

      {/* Body: Single-screen portrait column OR left-ring / right-controls landscape grid */}
      <div
        className={
          compactSheet
            ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3.5 pb-[calc(env(safe-area-inset-bottom)+24px)] sm:px-5 sm:pb-5 flex flex-col justify-between items-center gap-3'
            : 'flex-1 min-h-0 pt-2.5 flex flex-col justify-between items-center gap-2.5 landscape:grid landscape:grid-cols-[auto_minmax(0,380px)] landscape:gap-x-10 landscape:gap-y-2 landscape:items-center landscape:content-center landscape:justify-center'
        }
      >
        {/* Top Controls Group: Mode Tabs + Presets + Linked Task */}
        <div
          className={`shrink-0 w-full max-w-md space-y-2 ${
            compactSheet ? '' : 'landscape:col-start-2 landscape:row-start-1 landscape:space-y-1.5'
          }`}
        >
          {/* Mode Switcher Tabs (Soft iOS Frosted Groove) */}
          <div className="flex items-center justify-center">
            <div className="grid grid-cols-3 gap-0.5 p-1 rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09] w-full max-w-md">
              <button
                type="button"
                onClick={() => pomodoroController.switchMode('work')}
                className={`px-2 py-1.5 rounded-full text-xs text-center whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  snap.mode === 'work'
                    ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                }`}
              >
                {t.pomoWork}
              </button>
              <button
                type="button"
                onClick={() => pomodoroController.switchMode('short_break')}
                className={`px-2 py-1.5 rounded-full text-xs text-center whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  snap.mode === 'short_break'
                    ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                }`}
              >
                {t.pomoShortBreak}
              </button>
              <button
                type="button"
                onClick={() => pomodoroController.switchMode('long_break')}
                className={`px-2 py-1.5 rounded-full text-xs text-center whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  snap.mode === 'long_break'
                    ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                }`}
              >
                {t.pomoLongBreak}
              </button>
            </div>
          </div>

          {/* Custom Focus Duration Presets */}
          {!snap.isRunning && snap.mode === 'work' && (
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              {[15, 25, 45, 60].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => pomodoroController.setCustomWorkMinutes(mins)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium tabular-nums cursor-pointer transition-all ${
                    snap.customWorkMinutes === mins
                      ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF] font-semibold ring-1 ring-[#007AFF]/20 dark:ring-[#0A84FF]/30'
                      : 'bg-black/[0.04] dark:bg-white/[0.07] text-[#6E6E73] dark:text-[#AEAEB2] hover:bg-black/[0.07] dark:hover:bg-white/[0.11]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
              <div className="inline-flex items-center gap-1">
                <input
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={120}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  onBlur={applyCustomMinutes}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') applyCustomMinutes();
                  }}
                  aria-label={isZh ? '自定义专注分钟数' : 'Custom focus minutes'}
                  className="w-14 rounded-full border border-transparent bg-black/[0.04] dark:bg-white/[0.07] px-1.5 py-1 text-center text-base sm:text-xs font-semibold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:bg-white dark:focus:bg-[#2C2C2E] focus:ring-2 focus:ring-[#007AFF]/20"
                />
                <span className="text-[11px] text-[#86868B]">{isZh ? '分' : 'm'}</span>
              </div>
            </div>
          )}

          {/* Linked Task Selector */}
          <div className="w-full max-w-md mx-auto">
            <div className="flex items-center gap-2 py-2 px-3 rounded-[14px] bg-black/[0.035] dark:bg-white/[0.06] text-xs">
              <ListTodo className="w-4 h-4 text-[#007AFF]/75 dark:text-[#64D2FF]/80 shrink-0" />
              <select
                value={snap.taskId || ''}
                onChange={(e) => {
                  const val = e.target.value || undefined;
                  const found = events.find((item) => item.id === val);
                  pomodoroController.bindTask(val, found?.title);
                  if (onSelectTask && val) onSelectTask(val);
                }}
                className="flex-1 bg-transparent text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none truncate font-medium"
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
        </div>

      {/* Main Optical Circular Countdown Display */}
      <div
        className={`relative flex flex-col items-center justify-center shrink-0 ${
          compactSheet ? '' : 'landscape:col-start-1 landscape:row-start-1 landscape:row-span-3'
        }`}
      >
        {(() => {
          const ringRadius = 43.2;
          const circumference = 2 * Math.PI * ringRadius;
          const remainingPct = Math.max(0, Math.min(100, 100 - progressPercent));
          const dashOffset = circumference - (circumference * remainingPct) / 100;
          const angleRad = ((remainingPct / 100) * 360 - 90) * (Math.PI / 180);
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
              ? 'bg-gradient-to-tr from-[#007AFF]/18 via-[#0A84FF]/14 to-[#64D2FF]/16 dark:from-[#007AFF]/26 dark:via-[#0A84FF]/18 dark:to-[#64D2FF]/18'
              : snap.mode === 'short_break'
              ? 'bg-gradient-to-tr from-[#4CD964]/16 via-[#30C4A5]/10 to-[#34C759]/14 dark:from-[#30D158]/22 dark:via-[#40C8E0]/12 dark:to-[#30D158]/16'
              : 'bg-gradient-to-tr from-[#64D2FF]/18 via-[#0A84FF]/12 to-[#5E5CE6]/12 dark:from-[#64D2FF]/22 dark:via-[#0A84FF]/16 dark:to-[#5E5CE6]/16';
          const knobColor =
            snap.mode === 'work'
              ? '#007AFF'
              : snap.mode === 'short_break'
              ? '#30C48D'
              : '#0A84FF';
          return (
            <div className="relative w-52 h-52 landscape:w-44 landscape:h-44 sm:w-56 sm:h-56 rounded-full flex items-center justify-center shrink-0">
              {/* Soft Multi-Stop Optical Ambient Halo */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-2 rounded-full blur-2xl transition-all duration-700 ${haloClass} ${
                  snap.isRunning ? 'opacity-100 scale-105' : 'opacity-75 scale-100'
                }`}
              />
              {/* Precision Inner Frosted Glass Disc */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-[22px] landscape:inset-[18px] rounded-full bg-white/80 dark:bg-[#2C2C2E]/65 backdrop-blur-xl border border-black/[0.04] dark:border-white/[0.09] shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.9),0_10px_28px_rgba(0,0,0,0.04)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.09),0_12px_32px_rgba(0,0,0,0.38)]"
              />
              <svg className="relative z-10 w-full h-full overflow-visible" viewBox="0 0 100 100">
                <defs>
                  <linearGradient id="pomoOptGradWork" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#64D2FF" />
                    <stop offset="52%" stopColor="#0A84FF" />
                    <stop offset="100%" stopColor="#007AFF" />
                  </linearGradient>
                  <linearGradient id="pomoOptGradShort" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#72E5A8" />
                    <stop offset="55%" stopColor="#34C759" />
                    <stop offset="100%" stopColor="#28B49A" />
                  </linearGradient>
                  <linearGradient id="pomoOptGradLong" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#70D7FF" />
                    <stop offset="55%" stopColor="#0A84FF" />
                    <stop offset="100%" stopColor="#5E5CE6" />
                  </linearGradient>
                  <filter id="pomoOptGlow" x="-30%" y="-30%" width="160%" height="160%">
                    <feGaussianBlur stdDeviation="1.8" result="blur" />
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
                  r="47.4"
                  stroke="currentColor"
                  className="text-black/[0.045] dark:text-white/[0.07]"
                  strokeWidth="0.55"
                  fill="transparent"
                />
                {/* 12 Precision Radial Optical Ticks */}
                {Array.from({ length: 12 }).map((_, i) => {
                  const rad = ((i * 30 - 90) * Math.PI) / 180;
                  const isQuarter = i % 3 === 0;
                  const r1 = isQuarter ? 38.8 : 39.8;
                  const r2 = 40.9;
                  return (
                    <line
                      key={i}
                      x1={50 + r1 * Math.cos(rad)}
                      y1={50 + r1 * Math.sin(rad)}
                      x2={50 + r2 * Math.cos(rad)}
                      y2={50 + r2 * Math.sin(rad)}
                      stroke="currentColor"
                      className={
                        isQuarter
                          ? 'text-black/[0.16] dark:text-white/[0.24]'
                          : 'text-black/[0.07] dark:text-white/[0.11]'
                      }
                      strokeWidth={isQuarter ? 0.9 : 0.6}
                      strokeLinecap="round"
                    />
                  );
                })}
                {/* Delicate Recessed Optical Groove */}
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  stroke="currentColor"
                  className="text-black/[0.045] dark:text-white/[0.075]"
                  strokeWidth="2.4"
                  fill="transparent"
                />
                {/* Dynamic Luminous Countdown Progress Arc */}
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  transform="rotate(-90 50 50)"
                  stroke={`url(#${gradientId})`}
                  filter={remainingPct > 0 ? 'url(#pomoOptGlow)' : undefined}
                  strokeWidth="3.6"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  fill="transparent"
                  className="transition-[stroke-dashoffset] duration-700 ease-out"
                />
                {/* Specular Endpoint Bead */}
                {remainingPct > 1 && (
                  <g>
                    <circle cx={knobX} cy={knobY} r="4.2" fill={knobColor} opacity="0.22" />
                    <circle
                      cx={knobX}
                      cy={knobY}
                      r="2.4"
                      fill="#FFFFFF"
                      stroke={knobColor}
                      strokeWidth="1.2"
                    />
                  </g>
                )}
              </svg>

              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center text-center px-5">
                <span className="text-[40px] landscape:text-[34px] sm:text-[44px] font-light tracking-[-0.03em] text-[#1D1D1F] dark:text-white tabular-nums leading-none">
                  {timeFormatted}
                </span>
                <span className="text-[11px] font-medium text-[#86868B] dark:text-[#98989D] mt-1.5">
                  {snap.mode === 'work'
                    ? t.pomoWork
                    : snap.mode === 'short_break'
                    ? t.pomoShortBreak
                    : t.pomoLongBreak}
                </span>
                {activeTask && (
                  <span className="text-[11px] font-medium text-[#007AFF]/80 dark:text-[#64D2FF]/85 max-w-[128px] truncate mt-0.5">
                    {activeTask.title}
                  </span>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Primary Controls */}
      <div
        className={`flex items-center justify-center gap-3.5 shrink-0 ${
          compactSheet ? '' : 'landscape:col-start-2 landscape:row-start-2'
        }`}
      >
        <button
          type="button"
          onClick={() => pomodoroController.reset()}
          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full bg-black/[0.045] dark:bg-white/[0.08] border border-black/[0.04] dark:border-white/[0.07] text-[#6E6E73] dark:text-[#AEAEB2] hover:bg-black/[0.07] dark:hover:bg-white/[0.12] active:scale-[0.95] transition-all cursor-pointer"
          title={t.pomoReset}
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => pomodoroController.toggleStartPause()}
          className={`min-h-[44px] px-8 py-2 rounded-full text-white font-semibold flex items-center gap-2 transition-all active:scale-[0.97] text-sm cursor-pointer bg-[#007AFF] dark:bg-[#0A84FF] hover:brightness-105 ${
            snap.isRunning
              ? 'shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_4px_16px_rgba(0,122,255,0.34)] ring-2 ring-[#007AFF]/20 dark:ring-[#64D2FF]/25'
              : 'shadow-[inset_0_1px_0_rgba(255,255,255,0.30),0_4px_14px_rgba(0,122,255,0.26)]'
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
          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full bg-black/[0.045] dark:bg-white/[0.08] border border-black/[0.04] dark:border-white/[0.07] text-[#6E6E73] dark:text-[#AEAEB2] hover:bg-black/[0.07] dark:hover:bg-white/[0.12] active:scale-[0.95] transition-all cursor-pointer disabled:opacity-35"
          title={t.done}
        >
          <SkipForward className="w-4 h-4" />
        </button>
      </div>

      {/* Ambient Sound & Strict Mode Controls */}
      <div
        className={`shrink-0 w-full pt-2 border-t border-black/[0.06] dark:border-white/[0.09] flex flex-col sm:flex-row landscape:flex-col items-center justify-between gap-1.5 text-xs ${
          compactSheet ? '' : 'landscape:col-start-2 landscape:row-start-3'
        }`}
      >
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5 sm:pb-0 scrollbar-none">
          <span className="text-[#86868B] dark:text-[#98989D] font-medium shrink-0">{t.ambientSoundLabel}:</span>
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
                  ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF] font-semibold ring-1 ring-[#007AFF]/18 dark:ring-[#64D2FF]/25'
                  : 'bg-black/[0.035] dark:bg-white/[0.06] text-[#6E6E73] dark:text-[#AEAEB2] hover:bg-black/[0.065] dark:hover:bg-white/[0.10]'
              }`}
            >
              {snd.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {snap.ambientSound !== 'none' && (
            <div className="flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#86868B]" />
              <input
                type="range"
                min="0.05"
                max="1"
                step="0.05"
                value={snap.ambientVolume}
                onChange={(e) => pomodoroController.setAmbientVolume(parseFloat(e.target.value))}
                className="w-16 accent-[#007AFF]"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => pomodoroController.setStrictMode(!snap.strictMode)}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
              snap.strictMode
                ? 'bg-rose-500/[0.09] dark:bg-rose-400/[0.14] text-rose-600/90 dark:text-rose-300 ring-1 ring-rose-500/[0.16]'
                : 'text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white'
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
