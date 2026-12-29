import React, { useState, useMemo } from 'react';
import {
  CalendarEvent,
  EventCategory,
  HabitItem,
  HabitLogEntry,
  Language,
  PomodoroSession,
} from '../types/calendar';
import {
  buildSummaryMarkdown,
  computeTickTickAnalytics,
  getTickTickLabels,
  HeatmapDayCell,
} from '../utils/ticktickEngine';
import { getCategoryDisplayName } from '../utils/storage';
import { toDateString } from '../utils/dateUtils';
import {
  Award,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  Circle,
  FilePlus2,
  Pencil,
  Eye,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';

interface TickTickStatsPanelProps {
  events: CalendarEvent[];
  categories: EventCategory[];
  habits: HabitItem[];
  habitLogs: HabitLogEntry[];
  focusSessions: PomodoroSession[];
  language: Language;
  onSaveSummaryAsNote: (title: string, markdownBody: string) => void;
}

export const TickTickStatsPanel: React.FC<TickTickStatsPanelProps> = ({
  events,
  categories,
  habits,
  habitLogs,
  focusSessions,
  language,
  onSaveSummaryAsNote,
}) => {
  const tt = getTickTickLabels(language);
  const isZh = language === 'zh-CN' || language === 'zh-TW';
  const todayStr = toDateString(new Date());

  const analytics = useMemo(
    () => computeTickTickAnalytics(events, habits, habitLogs, focusSessions, todayStr),
    [events, habits, habitLogs, focusSessions, todayStr]
  );

  const catMap = useMemo(() => {
    const m = new Map<string, EventCategory>();
    categories.forEach((c) => m.set(c.id, c));
    return m;
  }, [categories]);

  const [hoveredCell, setHoveredCell] = useState<HeatmapDayCell | null>(null);
  const [summaryPeriod, setSummaryPeriod] = useState<'daily' | 'weekly'>('daily');
  const [summaryDraft, setSummaryDraft] = useState<string>(() =>
    buildSummaryMarkdown('daily', events, habits, habitLogs, focusSessions, todayStr, categories, language)
  );
  const [copied, setCopied] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [isEditingSummary, setIsEditingSummary] = useState(false);

  const parsedSummary = useMemo(() => {
    let title = '';
    const metrics: string[] = [];
    const sections: Array<{
      heading: string;
      items: Array<{ kind: 'checked' | 'unchecked' | 'bullet'; text: string }>;
    }> = [];
    let currentSection: {
      heading: string;
      items: Array<{ kind: 'checked' | 'unchecked' | 'bullet'; text: string }>;
    } | null = null;

    const lines = summaryDraft.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith('# ')) {
        title = line.replace(/^#+\s*/, '').trim();
        continue;
      }
      if (line.startsWith('## ')) {
        currentSection = {
          heading: line.replace(/^#+\s*/, '').trim(),
          items: [],
        };
        sections.push(currentSection);
        continue;
      }
      if (line.startsWith('> ')) {
        const cleaned = line.replace(/^>\s*/, '').trim();
        cleaned
          .split(/[｜|]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((part) => metrics.push(part));
        continue;
      }

      const itemText = line.replace(/^[-*]\s*/, '').trim();
      let entry: { kind: 'checked' | 'unchecked' | 'bullet'; text: string };
      if (/^\[[xX]\]\s+/.test(itemText)) {
        entry = { kind: 'checked', text: itemText.replace(/^\[[xX]\]\s+/, '').trim() };
      } else if (/^\[\s?\]\s+/.test(itemText)) {
        entry = { kind: 'unchecked', text: itemText.replace(/^\[\s?\]\s+/, '').trim() };
      } else {
        entry = { kind: 'bullet', text: itemText.replace(/^#+\s*/, '').trim() };
      }

      if (!currentSection) {
        currentSection = { heading: '', items: [] };
        sections.push(currentSection);
      }
      currentSection.items.push(entry);
    }

    return { title, metrics, sections };
  }, [summaryDraft]);

  const handleSwitchPeriod = (period: 'daily' | 'weekly') => {
    setSummaryPeriod(period);
    setSummaryDraft(
      buildSummaryMarkdown(period, events, habits, habitLogs, focusSessions, todayStr, categories, language)
    );
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(summaryDraft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const maxWeeklyDone = Math.max(1, ...analytics.weeklyVelocity.map((v) => v.completed));

  const levelFillClass = (level: HeatmapDayCell['level']) => {
    switch (level) {
      case 0:
        return 'fill-neutral-100 dark:fill-white/[0.06]';
      case 1:
        return 'fill-[#007AFF]/20 dark:fill-[#0A84FF]/25';
      case 2:
        return 'fill-[#007AFF]/42 dark:fill-[#0A84FF]/48';
      case 3:
        return 'fill-[#007AFF]/72 dark:fill-[#0A84FF]/78';
      case 4:
        return 'fill-[#007AFF] dark:fill-[#64D2FF]';
    }
  };

  return (
    <div className="space-y-4">
      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-3xl bg-[#007AFF]/[0.04] dark:bg-[#0A84FF]/[0.06] border border-[#007AFF]/[0.10] dark:border-[#0A84FF]/[0.14] p-4">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
            <Award className="w-4 h-4 text-[#007AFF] dark:text-[#64D2FF]" />
            <span>{tt.achievementScore}</span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-neutral-900 dark:text-neutral-100 tabular-nums">
            {analytics.achievementScore}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-400 tabular-nums">
            {isZh ? `累计完成 ${analytics.completedTotal} 项` : `${analytics.completedTotal} total done`}
          </div>
        </div>

        <div className="rounded-3xl bg-white/95 dark:bg-neutral-900/95 [.amoled-mode_&]:bg-neutral-950 border border-neutral-200/80 dark:border-white/10 p-4">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            <span>{isZh ? '本周完成' : 'Done This Week'}</span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-neutral-900 dark:text-neutral-100 tabular-nums">
            {analytics.completedThisWeek}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-400 tabular-nums">
            {isZh ? `今日已完成 ${analytics.completedToday} 项` : `${analytics.completedToday} done today`}
          </div>
        </div>

        <div className="rounded-3xl bg-white/95 dark:bg-neutral-900/95 [.amoled-mode_&]:bg-neutral-950 border border-neutral-200/80 dark:border-white/10 p-4">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-blue-500" />
            <span>{isZh ? '按时完成率' : 'On-Time Rate'}</span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-neutral-900 dark:text-neutral-100 tabular-nums">
            {analytics.onTimeRate}%
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-400 tabular-nums">
            {isZh ? `当前逾期 ${analytics.overdueCount} 项` : `${analytics.overdueCount} overdue`}
          </div>
        </div>

        <div className="rounded-3xl bg-white/95 dark:bg-neutral-900/95 [.amoled-mode_&]:bg-neutral-950 border border-neutral-200/80 dark:border-white/10 p-4">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-rose-500" />
            <span>{isZh ? '7日专注 & 打卡' : '7d Focus & Habits'}</span>
          </div>
          <div className="mt-2 text-2xl font-extrabold text-neutral-900 dark:text-neutral-100 tabular-nums">
            {analytics.focusMinutes7Days}
            <span className="text-xs font-semibold text-neutral-400 ml-1">{isZh ? '分' : 'm'}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-400 tabular-nums">
            {isZh ? `习惯打卡 ${analytics.habitCheckins7Days} 次` : `${analytics.habitCheckins7Days} habit check-ins`}
          </div>
        </div>
      </div>

      {/* 16-Week Activity Contribution Heatmap */}
      <div className="rounded-3xl bg-white/95 dark:bg-neutral-900/95 [.amoled-mode_&]:bg-neutral-950 border border-black/[0.06] dark:border-white/[0.09] p-4 sm:p-5">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <h3 className="text-sm font-extrabold text-neutral-900 dark:text-neutral-100">
            {tt.heatmapTitle}
          </h3>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            {hoveredCell
              ? `${hoveredCell.date} · ${isZh ? '任务' : 'Tasks'} ${hoveredCell.tasksCompleted} · ${isZh ? '习惯' : 'Habits'} ${hoveredCell.habitsDone} · ${hoveredCell.focusMinutes}m`
              : isZh
              ? '悬停或点击方格查看当日明细'
              : 'Hover or tap any square for daily breakdown'}
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${analytics.heatmapWeeks.length * 16 + 4} ${7 * 16 + 4}`}
            className="w-full min-w-[340px] max-w-[680px] h-auto"
          >
            {analytics.heatmapWeeks.map((week, wIdx) =>
              week.map((cell, dIdx) => (
                <rect
                  key={cell.date}
                  x={wIdx * 16 + 2}
                  y={dIdx * 16 + 2}
                  width={12}
                  height={12}
                  rx={3}
                  className={`${levelFillClass(cell.level)} cursor-pointer transition-opacity hover:opacity-80`}
                  onMouseEnter={() => setHoveredCell(cell)}
                  onClick={() => setHoveredCell(cell)}
                />
              ))
            )}
          </svg>
        </div>
      </div>

      {/* Category Distribution + 7-Day Completion Velocity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-3xl bg-white/95 dark:bg-neutral-900/95 [.amoled-mode_&]:bg-neutral-950 border border-neutral-200/80 dark:border-white/10 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-neutral-900 dark:text-neutral-100">
            {isZh ? '清单完成分布' : 'Completion by List'}
          </h3>
          {analytics.categoryBreakdown.length === 0 ? (
            <p className="text-xs text-neutral-400 py-6 text-center">
              {isZh ? '完成任务后自动统计清单占比' : 'Complete tasks to see list breakdown'}
            </p>
          ) : (
            <div className="space-y-2.5">
              {analytics.categoryBreakdown.map((row) => {
                const cat = catMap.get(row.categoryId);
                const name = cat ? getCategoryDisplayName(cat, language) : row.categoryId;
                const color = cat?.color || '#F57C00';
                return (
                  <div key={row.categoryId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
                        <span>{name}</span>
                      </span>
                      <span className="text-neutral-500 tabular-nums">
                        {row.count} ({row.percent}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-neutral-100 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${row.percent}%`, backgroundColor: color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-3xl bg-white/95 dark:bg-neutral-900/95 [.amoled-mode_&]:bg-neutral-950 border border-neutral-200/80 dark:border-white/10 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-neutral-900 dark:text-neutral-100">
            {isZh ? '近 7 天推进节奏' : '7-Day Velocity'}
          </h3>
          <div className="grid grid-cols-7 gap-2 items-end h-36 pt-4">
            {analytics.weeklyVelocity.map((day) => {
              const barPct = Math.round((day.completed / maxWeeklyDone) * 100);
              return (
                <div key={day.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 tabular-nums">
                    {day.completed}
                  </span>
                  <div className="w-full max-w-[28px] flex-1 flex items-end rounded-lg bg-neutral-100/80 dark:bg-white/5 overflow-hidden">
                    <div
                      className="w-full rounded-t-lg bg-gradient-to-t from-[#007AFF] to-[#64D2FF] transition-all duration-300"
                      style={{ height: `${Math.max(day.completed > 0 ? 14 : 4, barPct)}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-neutral-400 tabular-nums">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Daily / Weekly Summary Generator */}
      <div className="rounded-3xl bg-white/95 dark:bg-neutral-900/95 [.amoled-mode_&]:bg-neutral-950 border border-neutral-200/80 dark:border-white/10 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-extrabold text-neutral-900 dark:text-neutral-100">
              {tt.summaryTitle}
            </h3>
            <div className="inline-flex gap-0.5 p-1 rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09]">
              <button
                type="button"
                onClick={() => handleSwitchPeriod('daily')}
                className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                  summaryPeriod === 'daily'
                    ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                }`}
              >
                {isZh ? '每日总结' : 'Daily'}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchPeriod('weekly')}
                className={`px-3 py-1 rounded-full text-xs cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                  summaryPeriod === 'weekly'
                    ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                }`}
              >
                {isZh ? '每周复盘' : 'Weekly'}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setIsEditingSummary((prev) => !prev)}
              className="min-h-[36px] px-3 rounded-full bg-black/[0.045] dark:bg-white/[0.08] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {isEditingSummary ? <Eye className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
              <span>{isEditingSummary ? (isZh ? '卡片预览' : 'Preview') : (isZh ? '编辑文本' : 'Edit')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchPeriod(summaryPeriod)}
              className="min-h-[36px] px-3 rounded-full bg-black/[0.045] dark:bg-white/[0.08] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isZh ? '刷新采集' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="min-h-[36px] px-3 rounded-full bg-black/[0.045] dark:bg-white/[0.08] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? (isZh ? '已复制' : 'Copied') : tt.copySummary}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const title =
                  summaryPeriod === 'daily'
                    ? isZh
                      ? `每日总结 ${todayStr}`
                      : `Daily Summary ${todayStr}`
                    : isZh
                    ? `每周复盘 ${todayStr}`
                    : `Weekly Review ${todayStr}`;
                onSaveSummaryAsNote(title, summaryDraft);
                setSavedFlash(true);
                window.setTimeout(() => setSavedFlash(false), 1800);
              }}
              className="min-h-[36px] px-4 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] hover:brightness-105 text-white text-xs font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_8px_rgba(0,122,255,0.22)] flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>{savedFlash ? (isZh ? '已存为笔记' : 'Saved!') : tt.saveSummaryAsNote}</span>
            </button>
          </div>
        </div>

        {isEditingSummary ? (
          <textarea
            value={summaryDraft}
            onChange={(e) => setSummaryDraft(e.target.value)}
            rows={10}
            className="w-full rounded-2xl border border-black/[0.06] dark:border-white/[0.09] bg-[#F2F2F7]/70 dark:bg-white/[0.04] p-3.5 text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/20 resize-y"
          />
        ) : (
          <div className="rounded-[20px] bg-[#F2F2F7]/70 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-3.5 sm:p-4 space-y-3">
            {(parsedSummary.title || parsedSummary.metrics.length > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-black/[0.05] dark:border-white/[0.07]">
                {parsedSummary.title && (
                  <h4 className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-tight">
                    {parsedSummary.title}
                  </h4>
                )}
                {parsedSummary.metrics.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {parsedSummary.metrics.map((metric, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-0.5 rounded-full bg-[#007AFF]/[0.08] dark:bg-[#0A84FF]/[0.16] text-[#007AFF] dark:text-[#64D2FF] text-[11px] font-semibold tabular-nums"
                      >
                        {metric}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {parsedSummary.sections.map((sec, sIdx) => (
                <div
                  key={sIdx}
                  className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.05] dark:border-white/[0.07] p-3 space-y-2"
                >
                  {sec.heading && (
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {sec.heading}
                      </h5>
                      <span className="text-[10px] font-semibold text-[#86868B] dark:text-[#98989D] tabular-nums">
                        {sec.items.length}
                      </span>
                    </div>
                  )}
                  <ul className="space-y-1.5">
                    {sec.items.map((item, iIdx) => (
                      <li
                        key={iIdx}
                        className="flex items-start gap-2 text-xs leading-relaxed text-[#1D1D1F]/90 dark:text-[#F5F5F7]/90"
                      >
                        {item.kind === 'checked' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        ) : item.kind === 'unchecked' ? (
                          <Circle className="w-3.5 h-3.5 text-[#007AFF]/70 dark:text-[#64D2FF]/80 shrink-0 mt-0.5" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#8E8E93]/70 shrink-0 mt-1.5" />
                        )}
                        <span className="min-w-0 break-words tabular-nums">{item.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
