import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  MonthlyUnempRecord,
  YouthYearSeries,
  buildYouthUnempViews,
  getMergedUnempMap,
  syncLiveUnemploymentData,
} from '../utils/unemploymentData';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface YouthUnemploymentModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

type ViewMode = '1y' | '3y' | '5y';

const COLOR_3Y = ['#94A3B8', '#0EA5E9', '#E11D48'];
const COLOR_5Y = ['#A8A29E', '#D97706', '#64748B', '#0EA5E9', '#E11D48'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDiffPp(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '--';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}pp`;
}

/** Build SVG path segments splitting across null gaps and old/new methodology boundary */
function buildSeriesSegments(
  series: YouthYearSeries,
  mapX: (monthIdx: number) => number,
  mapY: (val: number) => number
): Array<{ d: string; dashed: boolean }> {
  const segs: Array<{ d: string; dashed: boolean }> = [];
  let curD = '';
  let curDashed: boolean | null = null;

  for (let i = 0; i < series.months.length; i++) {
    const pt = series.months[i];
    if (pt.rate === null) {
      if (curD) {
        segs.push({ d: curD, dashed: Boolean(curDashed) });
        curD = '';
        curDashed = null;
      }
      continue;
    }
    const x = mapX(i).toFixed(2);
    const y = mapY(pt.rate).toFixed(2);
    if (curDashed === null || curDashed !== pt.isOldMethod) {
      if (curD) {
        segs.push({ d: curD, dashed: Boolean(curDashed) });
      }
      curD = `M ${x} ${y}`;
      curDashed = pt.isOldMethod;
    } else {
      curD += ` L ${x} ${y}`;
    }
  }
  if (curD) {
    segs.push({ d: curD, dashed: Boolean(curDashed) });
  }
  return segs;
}

export const YouthUnemploymentModal: React.FC<YouthUnemploymentModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [dataMap, setDataMap] = useState<Record<string, MonthlyUnempRecord>>(() => getMergedUnempMap());
  const [mode, setMode] = useState<ViewMode>('1y');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'youth-unemployment-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const loadLive = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    try {
      const merged = await syncLiveUnemploymentData(forceRefresh);
      setDataMap(merged);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setMode('1y');
    setActiveIdx(null);
    setDataMap(getMergedUnempMap());
    void loadLive(true);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadLive(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [open, loadLive]);

  const views = useMemo(() => buildYouthUnempViews(dataMap), [dataMap]);

  const xCount = mode === '1y' ? views.recent12.length : 12;
  const VB_W = 640;
  const VB_H = 264;
  const PAD_L = 44;
  const PAD_R = 22;
  const PAD_T = 22;
  const PAD_B = 34;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const mapX = useCallback(
    (idx: number) =>
      xCount <= 1 ? PAD_L + PLOT_W / 2 : PAD_L + 12 + (idx / (xCount - 1)) * (PLOT_W - 24),
    [xCount, PLOT_W]
  );

  const handlePointer = useCallback(
    (clientX: number) => {
      if (!svgRef.current || xCount <= 1) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * VB_W;
      const ratio = (svgX - (PAD_L + 12)) / (PLOT_W - 24);
      const idx = Math.round(ratio * (xCount - 1));
      setActiveIdx(Math.max(0, Math.min(xCount - 1, idx)));
    },
    [xCount, PLOT_W]
  );

  const defaultIdx = mode === '1y' ? Math.max(0, views.recent12.length - 1) : Math.max(0, views.latestMonth - 1);
  const shownIdx = activeIdx !== null && activeIdx < xCount ? activeIdx : defaultIdx;

  const momDiff =
    views.prevMonthRate !== null ? Number((views.latestRate - views.prevMonthRate).toFixed(1)) : null;
  const yoyDiff =
    views.prevYearSameMonthRate !== null
      ? Number((views.latestRate - views.prevYearSameMonthRate).toFixed(1))
      : null;

  const momColorClass =
    momDiff === null ? palette.flatTextClass : momDiff > 0 ? palette.up.textClass : momDiff < 0 ? palette.down.textClass : palette.flatTextClass;
  const yoyColorClass =
    yoyDiff === null ? palette.flatTextClass : yoyDiff > 0 ? palette.up.textClass : yoyDiff < 0 ? palette.down.textClass : palette.flatTextClass;

  if (!open) return null;

  const activeSeriesList = mode === '3y' ? views.compare3Years : mode === '5y' ? views.compare5Years : [];
  const seriesPalette = mode === '3y' ? COLOR_3Y : COLOR_5Y;

  // Dynamic Y axis bounds
  const allVals: number[] =
    mode === '1y'
      ? views.recent12.map((p) => p.rate)
      : activeSeriesList.flatMap((s) =>
          s.months.map((m) => m.rate).filter((v): v is number => v !== null)
        );
  const rawMin = allVals.length > 0 ? Math.min(...allVals) : 13;
  const rawMax = allVals.length > 0 ? Math.max(...allVals) : 20;
  const yStep = rawMax - rawMin > 7 ? 2 : 1;
  const yMin = Math.floor((rawMin - 0.8) / yStep) * yStep;
  const yMax = Math.ceil((rawMax + 0.8) / yStep) * yStep;
  const ySpan = Math.max(1, yMax - yMin);

  const yTicks: number[] = [];
  for (let t = yMin; t <= yMax + 0.001; t += yStep) {
    yTicks.push(Number(t.toFixed(1)));
  }
  const mapY = (val: number) => PAD_T + ((yMax - val) / ySpan) * PLOT_H;

  const title = isTw
    ? `${views.latestMonth}月16–24歲青年失業率（不含在校生）`
    : isZh
    ? `${views.latestMonth}月16–24岁青年失业率（不含在校生）`
    : `Youth Unemployment 16–24 (${MONTHS_EN[views.latestMonth - 1]})`;

  const subtitle = isTw
    ? `國家統計局 · 不含在校生口徑 · 最新 ${views.latestYear}年${views.latestMonth}月`
    : isZh
    ? `国家统计局 · 不含在校生口径 · 最新 ${views.latestYear}年${views.latestMonth}月`
    : `NBS China · Excl. students · Latest ${views.latestYear}-${String(views.latestMonth).padStart(2, '0')}`;

  const tabs: Array<{ id: ViewMode; label: string }> = [
    { id: '1y', label: isTw ? '近一年逐月' : isZh ? '近一年逐月' : '1Y Monthly' },
    { id: '3y', label: isTw ? '近三年對比' : isZh ? '近三年对比' : '3Y Compare' },
    { id: '5y', label: isTw ? '近五年對比' : isZh ? '近五年对比' : '5Y Compare' },
  ];

  // 1Y area + line path
  const line1Y = views.recent12
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(i).toFixed(2)} ${mapY(p.rate).toFixed(2)}`)
    .join(' ');
  const area1Y =
    views.recent12.length > 1
      ? `${line1Y} L ${mapX(views.recent12.length - 1).toFixed(2)} ${(PAD_T + PLOT_H).toFixed(2)} L ${mapX(0).toFixed(2)} ${(PAD_T + PLOT_H).toFixed(2)} Z`
      : '';

  const focused1Y = views.recent12[shownIdx];
  const focusedMonth = shownIdx + 1;

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-hidden px-2 sm:px-4 pt-[max(0.55rem,calc(env(safe-area-inset-top)+0.25rem))] pb-[max(0.55rem,calc(env(safe-area-inset-bottom)+0.25rem))] landscape:overflow-hidden landscape:pt-[max(0.45rem,calc(env(safe-area-inset-top)+0.2rem))] landscape:pb-[max(0.45rem,calc(env(safe-area-inset-bottom)+0.2rem))] landscape:pl-[max(0.6rem,calc(env(safe-area-inset-left)+0.25rem))] landscape:pr-[max(0.6rem,calc(env(safe-area-inset-right)+0.25rem))] bg-black/55 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="econ-modal-cq w-full max-w-2xl lg:max-w-4xl xl:max-w-5xl landscape:my-0 landscape:max-w-[min(96vw,1240px)] h-[calc(100dvh-1.1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:h-[min(680px,calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col overflow-hidden landscape:overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.09] shadow-2xl p-2 sm:p-3.5 landscape:p-2.5 lg:landscape:p-3.5 gap-1.5 landscape:gap-1.5 lg:landscape:gap-2 animate-modal-sheet"
      >
        {/* Header — unified frosted-glass modal chrome */}
        <div className="shrink-0 flex items-center justify-between gap-2 pb-1.5 [@media(max-height:540px)]:pb-1 border-b border-black/[0.08] dark:border-white/[0.1]">
          <div className="min-w-0 flex-1">
            <h2 className="econ-modal-title [@media(max-height:540px)]:text-[13.5px] font-bold tracking-tight text-neutral-900 dark:text-neutral-50 leading-tight truncate">
              {title}
            </h2>
            <p className="text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 mt-0.5 leading-tight truncate tabular-nums landscape:hidden">
              {subtitle}
            </p>
          </div>
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadLive(true)}
              disabled={isLoading}
              title={isTw ? '實時同步數據' : isZh ? '实时同步数据' : 'Sync Live Data'}
              aria-label={isTw ? '實時同步數據' : isZh ? '实时同步数据' : 'Sync Live Data'}
              className="w-7 h-7 sm:w-8 sm:h-8 [@media(max-height:540px)]:w-6.5 [@media(max-height:540px)]:h-6.5 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <CircleCloseButton onClick={handleClose} dataBack ariaLabel={isZh ? '关闭' : 'Close'} />
          </div>
        </div>

        {/* Compact Single-Row 3-Card KPI Strip (portrait only; landscape shows inside right col-span-5 panel) */}
        <div className="shrink-0 grid grid-cols-3 gap-1 sm:gap-1.5 text-center landscape:hidden">
          <div className="min-w-0 rounded-xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/20 px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-rose-700 dark:text-rose-300 font-semibold truncate leading-tight">
              {isTw ? '最新讀數' : isZh ? '最新读数' : 'Latest'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums text-rose-700 dark:text-rose-300 leading-tight truncate mt-0.5">
              {views.latestRate.toFixed(1)}%
            </div>
          </div>

          <div className="min-w-0 rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 font-semibold truncate leading-tight">
              {isTw ? '較上月' : isZh ? '较上月' : 'MoM'}
            </div>
            <div className={`text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums leading-tight truncate mt-0.5 ${momColorClass}`}>
              {formatDiffPp(momDiff)}
            </div>
          </div>

          <div className="min-w-0 rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 font-semibold truncate leading-tight">
              {isTw ? '較上年同月' : isZh ? '较上年同月' : 'YoY'}
            </div>
            <div className={`text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums leading-tight truncate mt-0.5 ${yoyColorClass}`}>
              {formatDiffPp(yoyDiff)}
            </div>
          </div>
        </div>

        {/* Main White Content Card */}
        <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2 sm:p-2.5 [@media(max-height:540px)]:p-1.5 flex flex-col gap-1.5 [@media(max-height:540px)]:gap-1 landscape:flex-1 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch overflow-hidden landscape:overflow-hidden">
          <div className="contents landscape:flex landscape:flex-col landscape:gap-1.5 landscape:col-span-7 landscape:min-h-0 landscape:h-full landscape:overflow-hidden">
          {/* 3-View Segmented Switcher */}
          <div className="shrink-0 grid grid-cols-3 gap-0.5 p-1 rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09]">
            {tabs.map((tab) => {
              const selected = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMode(tab.id);
                    setActiveIdx(null);
                  }}
                  className={`py-1 [@media(max-height:540px)]:py-0.5 px-1 rounded-full text-[10.5px] sm:text-[11.5px] [@media(max-height:540px)]:text-[9.5px] whitespace-nowrap truncate transition-all cursor-pointer ${
                    selected
                      ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Focused readout + Legend row */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] sm:text-[10.5px] [@media(max-height:540px)]:text-[9px] text-neutral-600 dark:text-neutral-300 leading-tight">
            {mode === '1y' && focused1Y ? (
              <div className="flex items-center gap-1.5 font-mono tabular-nums">
                <span className="font-sans font-bold text-neutral-900 dark:text-white">
                  {isZh
                    ? `${focused1Y.year}年${focused1Y.month}月`
                    : `${MONTHS_EN[focused1Y.month - 1]} ${focused1Y.year}`}
                </span>
                <span className="font-extrabold text-rose-600 dark:text-rose-400">
                  {focused1Y.rate.toFixed(1)}%
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
                <span className="font-sans font-bold text-neutral-900 dark:text-white">
                  {isZh ? `${focusedMonth}月` : MONTHS_EN[focusedMonth - 1]}
                </span>
                {activeSeriesList.map((s, idx) => {
                  const pt = s.months[shownIdx];
                  const color = seriesPalette[idx] || '#0EA5E9';
                  return (
                    <span key={s.year} className="inline-flex items-center gap-1">
                      <span
                        className="w-2.5 h-[2.5px] rounded-full shrink-0"
                        style={{
                          backgroundColor: s.isOldMethod ? 'transparent' : color,
                          borderTop: s.isOldMethod ? `2px dashed ${color}` : undefined,
                        }}
                      />
                      <span
                        className={
                          idx === activeSeriesList.length - 1
                            ? 'font-bold text-neutral-900 dark:text-white'
                            : 'text-neutral-600 dark:text-neutral-300'
                        }
                      >
                        {s.year}
                        {pt?.rate !== null && pt?.rate !== undefined ? ` ${pt.rate.toFixed(1)}%` : ' --'}
                      </span>
                    </span>
                  );
                })}
              </div>
            )}

            {activeIdx !== null && (
              <button
                type="button"
                onClick={() => setActiveIdx(null)}
                className="shrink-0 px-1.5 py-0.5 rounded-md bg-neutral-200/80 dark:bg-neutral-700/80 text-neutral-700 dark:text-neutral-200 text-[9px] font-semibold cursor-pointer"
              >
                {isZh ? '还原' : 'Reset'}
              </button>
            )}
          </div>

          {/* Chart SVG Area */}
          <div
            className="flex-1 min-h-0 flex items-center justify-center overflow-hidden"
            onMouseLeave={() => setActiveIdx(null)}
          >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-full max-h-full touch-none cursor-crosshair"
              onMouseMove={(e) => handlePointer(e.clientX)}
              onClick={(e) => handlePointer(e.clientX)}
              onTouchStart={(e) => {
                if (e.touches[0]) handlePointer(e.touches[0].clientX);
              }}
              onTouchMove={(e) => {
                if (e.touches[0]) handlePointer(e.touches[0].clientX);
              }}
            >
              <defs>
                <linearGradient id="youth1YGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#E11D48" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#E11D48" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Horizontal Gridlines */}
              {yTicks.map((tick) => {
                const ty = mapY(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={PAD_L}
                      x2={VB_W - PAD_R}
                      y1={ty}
                      y2={ty}
                      stroke="currentColor"
                      className="text-neutral-200/90 dark:text-neutral-700/65"
                      strokeWidth="0.8"
                      strokeDasharray="2.5 3"
                    />
                    <text
                      x={PAD_L - 7}
                      y={ty + 3.5}
                      textAnchor="end"
                      className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                    >
                      {tick.toFixed(0)}%
                    </text>
                  </g>
                );
              })}

              {/* Vertical crosshair */}
              <line
                x1={mapX(shownIdx)}
                x2={mapX(shownIdx)}
                y1={PAD_T}
                y2={PAD_T + PLOT_H}
                stroke="currentColor"
                className="text-neutral-400/55 dark:text-neutral-500/55 pointer-events-none"
                strokeWidth="1"
                strokeDasharray="3 3"
              />

              {mode === '1y' ? (
                <>
                  {area1Y && <path d={area1Y} fill="url(#youth1YGrad)" />}
                  <path
                    d={line1Y}
                    fill="none"
                    stroke="#E11D48"
                    strokeWidth="2.6"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {views.recent12.map((pt, idx) => {
                    const cx = mapX(idx);
                    const cy = mapY(pt.rate);
                    const isFocused = idx === shownIdx;
                    const isMax = pt.rate === Math.max(...views.recent12.map((p) => p.rate));
                    const isMin = pt.rate === Math.min(...views.recent12.map((p) => p.rate));
                    const showVal = isFocused || isMax || isMin;
                    const xTag =
                      idx === 0 || pt.month === 1
                        ? isZh
                          ? `${String(pt.year).slice(-2)}/${pt.month}月`
                          : `${MONTHS_EN[pt.month - 1]} '${String(pt.year).slice(-2)}`
                        : isZh
                        ? `${pt.month}月`
                        : MONTHS_EN[pt.month - 1];
                    return (
                      <g key={pt.periodKey}>
                        <circle
                          cx={cx}
                          cy={cy}
                          r={isFocused ? 4.8 : 3.2}
                          fill="#E11D48"
                          className="stroke-white dark:stroke-[#2C2C2E] transition-all duration-100"
                          strokeWidth={isFocused ? 2 : 1.2}
                        />
                        {showVal && (
                          <text
                            x={cx}
                            y={isMin && !isMax ? cy + 14 : cy - 8}
                            textAnchor="middle"
                            className={`text-[9.5px] font-mono font-bold tabular-nums pointer-events-none ${
                              isFocused
                                ? 'fill-rose-700 dark:fill-rose-300'
                                : 'fill-neutral-600 dark:fill-neutral-300'
                            }`}
                          >
                            {pt.rate.toFixed(1)}%
                          </text>
                        )}
                        <text
                          x={cx}
                          y={PAD_T + PLOT_H + 17}
                          textAnchor="middle"
                          className={`text-[9px] font-mono tabular-nums ${
                            isFocused
                              ? 'fill-neutral-950 dark:fill-white font-bold'
                              : 'fill-neutral-500 dark:fill-neutral-400 font-medium'
                          }`}
                        >
                          {xTag}
                        </text>
                      </g>
                    );
                  })}
                </>
              ) : (
                <>
                  {/* Multi-year curves (3Y or 5Y) */}
                  {activeSeriesList.map((series, sIdx) => {
                    const color = seriesPalette[sIdx] || '#0EA5E9';
                    const isLatestYear = sIdx === activeSeriesList.length - 1;
                    const segs = buildSeriesSegments(series, mapX, mapY);
                    return (
                      <g key={series.year}>
                        {segs.map((seg, gi) => (
                          <path
                            key={gi}
                            d={seg.d}
                            fill="none"
                            stroke={color}
                            strokeWidth={isLatestYear ? 2.8 : 1.85}
                            strokeDasharray={seg.dashed ? '4.5 3.5' : undefined}
                            strokeOpacity={isLatestYear ? 1 : seg.dashed ? 0.8 : 0.9}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                        ))}
                        {series.months.map((pt, mIdx) => {
                          if (pt.rate === null) return null;
                          const isFocused = mIdx === shownIdx;
                          if (!isFocused && !isLatestYear) return null;
                          const cx = mapX(mIdx);
                          const cy = mapY(pt.rate);
                          return (
                            <circle
                              key={mIdx}
                              cx={cx}
                              cy={cy}
                              r={isFocused ? (isLatestYear ? 4.8 : 3.8) : 2.6}
                              fill={color}
                              className="stroke-white dark:stroke-[#2C2C2E]"
                              strokeWidth={isFocused ? 1.8 : 1.1}
                            />
                          );
                        })}
                        {/* End-of-line year tag on latest available point */}
                        {(() => {
                          let lastIdx = -1;
                          for (let i = series.months.length - 1; i >= 0; i--) {
                            if (series.months[i].rate !== null) {
                              lastIdx = i;
                              break;
                            }
                          }
                          if (lastIdx < 0) return null;
                          const lastRate = series.months[lastIdx].rate as number;
                          const tx = Math.min(VB_W - PAD_R + 4, mapX(lastIdx) + 6);
                          const ty = mapY(lastRate) + 3.5;
                          return isLatestYear ? (
                            <text
                              x={tx}
                              y={ty}
                              textAnchor="start"
                              className="text-[9.5px] font-mono font-extrabold tabular-nums fill-rose-600 dark:fill-rose-400 pointer-events-none"
                            >
                              {lastRate.toFixed(1)}
                            </text>
                          ) : null;
                        })()}
                      </g>
                    );
                  })}

                  {/* X-axis 1月–12月 */}
                  {Array.from({ length: 12 }, (_, mIdx) => (
                    <text
                      key={mIdx}
                      x={mapX(mIdx)}
                      y={PAD_T + PLOT_H + 17}
                      textAnchor="middle"
                      className={`text-[9.5px] font-mono tabular-nums ${
                        mIdx === shownIdx
                          ? 'fill-neutral-950 dark:fill-white font-bold'
                          : 'fill-neutral-500 dark:fill-neutral-400 font-medium'
                      }`}
                    >
                      {isZh ? `${mIdx + 1}月` : MONTHS_EN[mIdx]}
                    </text>
                  ))}
                </>
              )}
            </svg>
          </div>
          </div>

          <div className="contents landscape:flex landscape:flex-col landscape:justify-start landscape:gap-2 landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1">
          <p className="hidden landscape:block shrink-0 text-[10px] font-semibold text-neutral-600 dark:text-neutral-300 tabular-nums pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
            {subtitle}
          </p>
          <div className="hidden landscape:flex flex-col gap-1.5 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2.5 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-neutral-500 dark:text-neutral-400">{isTw ? '最新讀數' : isZh ? '最新读数' : 'Latest'}</span>
              <span className="font-mono font-extrabold text-rose-700 dark:text-rose-300">{views.latestRate.toFixed(1)}%</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-neutral-500 dark:text-neutral-400">{isTw ? '較上月' : isZh ? '较上月' : 'MoM'}</span>
              <span className={`font-mono font-bold ${momColorClass}`}>{formatDiffPp(momDiff)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-neutral-500 dark:text-neutral-400">{isTw ? '較上年同月' : isZh ? '较上年同月' : 'YoY'}</span>
              <span className={`font-mono font-bold ${yoyColorClass}`}>{formatDiffPp(yoyDiff)}</span>
            </div>
          </div>

          {/* Concise Methodology Note */}
          <p className="shrink-0 text-[9px] sm:text-[9.5px] text-neutral-500 dark:text-neutral-400 leading-snug truncate landscape:whitespace-normal landscape:leading-relaxed">
            {mode === '5y'
              ? isTw
                ? '註：2023年12月起國家統計局切換「不含在校生」新口徑；虛線（2022及2023年1–6月）為舊口徑，2023年7–11月暫停發布。'
                : isZh
                ? '注：2023年12月起国家统计局切换“不含在校生”新口径；虚线（2022及2023年1–6月）为旧口径，2023年7–11月暂停发布。'
                : 'Note: Dec 2023+ excludes enrolled students; dashed lines (2022–Jun 2023) use prior student-included scope; Jul–Nov 2023 suspended.'
              : isTw
              ? '口徑：全國城鎮不包含在校生的16–24歲勞動力調查失業率；進入頁面自動聯網同步國家統計局最新月度發布。'
              : isZh
              ? '口径：全国城镇不包含在校生的16–24岁劳动力调查失业率；进入页面自动联网同步国家统计局最新月度发布。'
              : 'Scope: Urban labor force aged 16–24 excluding enrolled students; auto-synced from NBS monthly releases.'}
          </p>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
