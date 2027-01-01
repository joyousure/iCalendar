import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  OnlineRetailCategoryPoint,
  OnlineRetailViews,
  buildOnlineRetailViews,
  fetchOnlineRetailViews,
  loadCachedNbsExtras,
} from '../utils/macroSubCharts';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface OnlineRetailCategoriesModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

type ViewMode = '3y_cat' | '1y_trend' | '5y_same' | 'since_2016';

const FOOD_COLOR = '#10B981';
const CLOTHING_COLOR = '#6366F1';
const DAILY_COLOR = '#F59E0B';
const YEAR_RAMP_5 = ['#CBD5E1', '#93C5FD', '#60A5FA', '#3B82F6', '#1D4ED8'];
const YEAR_RAMP_3 = ['#93C5FD', '#3B82F6', '#1D4ED8'];

function formatSignedPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '--';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}%`;
}

function formatShortPeriod(pt: OnlineRetailCategoryPoint, isZh: boolean, includeYear: boolean): string {
  if (pt.throughMonth >= 12) {
    return isZh ? `${pt.year}年` : `${pt.year}`;
  }
  const tag = pt.throughMonth <= 2 ? (isZh ? '1-2月' : 'J-F') : isZh ? `1-${pt.throughMonth}月` : `J-${pt.throughMonth}`;
  return includeYear ? `${String(pt.year).slice(-2)}/${tag}` : tag;
}

export const OnlineRetailCategoriesModal: React.FC<OnlineRetailCategoriesModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [views, setViews] = useState<OnlineRetailViews>(() =>
    buildOnlineRetailViews(loadCachedNbsExtras())
  );
  const [mode, setMode] = useState<ViewMode>('3y_cat');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'online-retail-categories-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const loadLive = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    try {
      const res = await fetchOnlineRetailViews(forceRefresh);
      if (res.views) {
        setViews(res.views);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(null);
    setMode('3y_cat');
    setViews(buildOnlineRetailViews(loadCachedNbsExtras()));
    void loadLive(true);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadLive(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [open, loadLive]);

  const activeSeries = useMemo<OnlineRetailCategoryPoint[]>(() => {
    if (mode === '3y_cat') return views.threeYearSameMonth;
    if (mode === '5y_same') return views.fiveYearSameMonth;
    if (mode === '1y_trend') return views.recentYearMonthly;
    return views.since2016Annual;
  }, [mode, views]);

  const isBarMode = mode === '3y_cat' || mode === '5y_same';
  const count = activeSeries.length;
  const shownIdx = activeIdx !== null && activeIdx < count ? activeIdx : Math.max(0, count - 1);
  const activePt = activeSeries[shownIdx] || activeSeries[count - 1];

  // Shared SVG plot coordinates
  const VB_W = 640;
  const VB_H = 264;
  const PAD_L = 44;
  const PAD_R = 20;
  const PAD_T = 22;
  const PAD_B = isBarMode ? 30 : 38;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const handleLinePointer = useCallback(
    (clientX: number) => {
      if (!svgRef.current || count <= 1) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * VB_W;
      const ratio = (svgX - PAD_L) / PLOT_W;
      const idx = Math.round(ratio * (count - 1));
      setActiveIdx(Math.max(0, Math.min(count - 1, idx)));
    },
    [count, PLOT_W]
  );

  if (!open || !activePt) return null;

  const foodLabel = isTw ? '吃類' : isZh ? '吃类' : 'Food';
  const clothingLabel = isTw ? '穿類' : isZh ? '穿类' : 'Clothing';
  const dailyLabel = isTw ? '用類' : isZh ? '用类' : 'Daily';
  const totalLabel = isTw ? '整體' : isZh ? '整体' : 'Overall';

  const monthTag =
    views.latestThroughMonth >= 12
      ? isZh
        ? '12月'
        : 'Dec'
      : isZh
      ? `${views.latestThroughMonth}月`
      : `M${views.latestThroughMonth}`;

  const title = isTw
    ? `網上吃穿用增速（${monthTag}）`
    : isZh
    ? `网上吃穿用增速（${monthTag}）`
    : `Online Goods YoY (${monthTag})`;

  const subtitleRange = (() => {
    const first = activeSeries[0];
    const last = activeSeries[count - 1];
    if (!first || !last) return '';
    if (mode === '3y_cat' || mode === '5y_same') {
      return isZh
        ? `${first.year}–${last.year}年${views.latestPeriodTagZh} · 同月累计同比`
        : `${first.year}–${last.year} ${views.latestPeriodTagEn} · Same-period YoY`;
    }
    if (mode === '1y_trend') {
      return isZh
        ? `近一年各月累计同比（${first.year}.${first.throughMonth}–${last.year}.${last.throughMonth}）`
        : `Past year cumulative YoY (${first.year}.${first.throughMonth}–${last.year}.${last.throughMonth})`;
    }
    return isZh
      ? `${first.year}–${last.year}年${last.isPartial ? `(${last.periodTagZh})` : ''} · 年度累计同比`
      : `${first.year}–${last.year}${last.isPartial ? ` (${last.periodTagEn})` : ''} · Annual YoY`;
  })();

  const sourceLabel = isTw ? '國家統計局' : isZh ? '国家统计局' : 'NBS';
  const subtitle = `${sourceLabel} · ${subtitleRange}`;

  // Dynamic Y axis bounds covering negative values cleanly
  const allVals = activeSeries.flatMap((p) => [p.foodYoY, p.clothingYoY, p.dailyYoY, 0]);
  const rawMin = Math.min(...allVals, 0);
  const rawMax = Math.max(...allVals, 10);
  const rawSpan = rawMax - rawMin;
  const yStep = rawSpan > 26 ? 10 : rawSpan > 14 ? 5 : 4;
  const yMin = Math.floor((rawMin < 0 ? rawMin - 1.5 : rawMin) / yStep) * yStep;
  const yMax = Math.ceil((rawMax + 2) / yStep) * yStep;
  const ySpan = Math.max(1, yMax - yMin);

  const yTicks: number[] = [];
  for (let t = yMin; t <= yMax + 0.001; t += yStep) {
    yTicks.push(Math.abs(t) < 1e-6 ? 0 : t);
  }
  if (!yTicks.includes(0)) {
    yTicks.push(0);
    yTicks.sort((a, b) => a - b);
  }

  const mapY = (val: number) => PAD_T + ((yMax - val) / ySpan) * PLOT_H;
  const zeroY = mapY(0);

  // Active point period label for KPI/status bar
  const activePeriodText =
    activePt.throughMonth >= 12
      ? isZh
        ? `${activePt.year}年全年`
        : `${activePt.year} FY`
      : isZh
      ? `${activePt.year}年${activePt.periodTagZh}`
      : `${activePt.year} ${activePt.periodTagEn}`;

  const tabs: Array<{ id: ViewMode; label: string }> = [
    { id: '3y_cat', label: isTw ? '近三年同月' : isZh ? '近三年同月' : '3Y Same' },
    { id: '1y_trend', label: isTw ? '近一年走勢' : isZh ? '近一年走势' : '1Y Trend' },
    { id: '5y_same', label: isTw ? '近五年同月' : isZh ? '近五年同月' : '5Y Same' },
    { id: 'since_2016', label: isTw ? '2016至今' : isZh ? '2016至今' : 'Since 2016' },
  ];

  // Grouped-by-Category Bar Chart geometry (吃类 / 穿类 / 用类)
  const categories = [
    { key: 'food' as const, label: foodLabel, field: 'foodYoY' as const },
    { key: 'clothing' as const, label: clothingLabel, field: 'clothingYoY' as const },
    { key: 'daily' as const, label: dailyLabel, field: 'dailyYoY' as const },
  ];
  const barRamp = mode === '3y_cat' ? YEAR_RAMP_3 : YEAR_RAMP_5;
  const catSlotW = PLOT_W / 3;
  const barGap = mode === '3y_cat' ? 10 : 4;
  const barW = Math.min(mode === '3y_cat' ? 38 : 26, (catSlotW * 0.72 - barGap * Math.max(0, count - 1)) / Math.max(1, count));
  const clusterW = barW * count + barGap * Math.max(0, count - 1);

  // Line Chart geometry (1Y Monthly & 2016–present Annual)
  const mapLineX = (idx: number) =>
    count <= 1 ? PAD_L + PLOT_W / 2 : PAD_L + 12 + (idx / (count - 1)) * (PLOT_W - 24);
  const buildPath = (field: 'foodYoY' | 'clothingYoY' | 'dailyYoY') =>
    activeSeries
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapLineX(idx).toFixed(2)} ${mapY(pt[field]).toFixed(2)}`)
      .join(' ');

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-hidden px-2 sm:px-4 pt-[max(0.55rem,calc(env(safe-area-inset-top)+0.25rem))] pb-[max(0.55rem,calc(env(safe-area-inset-bottom)+0.25rem))] [@media(max-height:540px)]:px-2.5 [@media(max-height:540px)]:py-1.5 landscape:pt-[max(0.45rem,calc(env(safe-area-inset-top)+0.2rem))] landscape:pb-[max(0.45rem,calc(env(safe-area-inset-bottom)+0.2rem))] landscape:pl-[max(0.6rem,calc(env(safe-area-inset-left)+0.25rem))] landscape:pr-[max(0.6rem,calc(env(safe-area-inset-right)+0.25rem))] bg-black/55 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="econ-modal-cq w-full max-w-2xl lg:max-w-4xl xl:max-w-5xl landscape:max-w-[min(96vw,1240px)] h-[calc(100dvh-1.1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:h-[min(680px,calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.09] shadow-2xl p-2 sm:p-3.5 landscape:p-2.5 lg:landscape:p-3.5 gap-1.5 landscape:gap-1.5 lg:landscape:gap-2 animate-modal-sheet"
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

        {/* Compact Single-Row 3-Card KPI Strip (吃 / 穿 / 用) — portrait only; landscape lives inside right col-span-5 panel */}
        <div className="shrink-0 grid grid-cols-3 gap-1 sm:gap-1.5 text-center landscape:hidden">
          <div className="min-w-0 rounded-xl bg-emerald-500/8 dark:bg-emerald-500/12 border border-emerald-500/20 px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold truncate leading-tight">
              {foodLabel}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 leading-tight truncate mt-0.5">
              {formatSignedPct(activePt.foodYoY)}
            </div>
          </div>

          <div className="min-w-0 rounded-xl bg-indigo-500/8 dark:bg-indigo-500/12 border border-indigo-500/20 px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-indigo-700 dark:text-indigo-300 font-semibold truncate leading-tight">
              {clothingLabel}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums text-indigo-700 dark:text-indigo-300 leading-tight truncate mt-0.5">
              {formatSignedPct(activePt.clothingYoY)}
            </div>
          </div>

          <div className="min-w-0 rounded-xl bg-amber-500/8 dark:bg-amber-500/12 border border-amber-500/20 px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-amber-700 dark:text-amber-300 font-semibold truncate leading-tight">
              {dailyLabel}
            </div>
            <div
              className={`text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums leading-tight truncate mt-0.5 ${
                activePt.dailyYoY < 0
                  ? palette.down.textClass
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {formatSignedPct(activePt.dailyYoY)}
            </div>
          </div>
        </div>

        {/* Main White Content Card (Full-Viewport Adaptive, zero vertical overflow) */}
        <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2 sm:p-2.5 landscape:p-2 lg:landscape:p-3 flex flex-col gap-1.5 [@media(max-height:540px)]:gap-1 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch overflow-hidden landscape:overflow-hidden">
          <div className="contents landscape:flex landscape:flex-col landscape:gap-1.5 landscape:col-span-7 landscape:min-h-0 landscape:h-full landscape:overflow-hidden">
          {/* 4-View Segmented Switcher */}
          <div className="shrink-0 grid grid-cols-4 gap-0.5 p-1 rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09]">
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
                  className={`py-1 [@media(max-height:540px)]:py-0.5 px-1 rounded-full text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] whitespace-nowrap truncate transition-all cursor-pointer ${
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

          {/* Sub-row: active period readout + Legend */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] sm:text-[10.5px] [@media(max-height:540px)]:text-[9px] text-neutral-600 dark:text-neutral-300 leading-tight">
            <div className="min-w-0 flex items-center gap-1.5 tabular-nums truncate">
              <span className="font-semibold text-neutral-900 dark:text-neutral-100">{activePeriodText}</span>
              {activePt.totalYoY !== null && (
                <span className="text-neutral-500 dark:text-neutral-400 font-mono">
                  ({totalLabel} {formatSignedPct(activePt.totalYoY)})
                </span>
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

            {isBarMode ? (
              <div className="shrink-0 flex items-center gap-2 font-mono tabular-nums">
                {activeSeries.map((pt, idx) => (
                  <span key={`${pt.year}-${pt.throughMonth}`} className="inline-flex items-center gap-1">
                    <span
                      className="w-2 h-2 rounded-[2px] shrink-0"
                      style={{
                        backgroundColor: barRamp[Math.max(0, barRamp.length - count + idx)] || '#3B82F6',
                      }}
                    />
                    <span className={idx === shownIdx ? 'font-bold text-neutral-900 dark:text-white' : ''}>
                      {pt.year}
                    </span>
                  </span>
                ))}
              </div>
            ) : (
              <div className="shrink-0 flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <span className="w-2.5 h-2 rounded-[2px]" style={{ backgroundColor: FOOD_COLOR }} />
                  <span>{foodLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  <span className="w-2.5 h-2 rounded-[2px]" style={{ backgroundColor: CLOTHING_COLOR }} />
                  <span>{clothingLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  <span className="w-2.5 h-2 rounded-[2px]" style={{ backgroundColor: DAILY_COLOR }} />
                  <span>{dailyLabel}</span>
                </span>
              </div>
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
              onMouseMove={
                isBarMode ? undefined : (e) => handleLinePointer(e.clientX)
              }
              onClick={
                isBarMode ? undefined : (e) => handleLinePointer(e.clientX)
              }
              onTouchStart={
                isBarMode
                  ? undefined
                  : (e) => {
                      if (e.touches[0]) handleLinePointer(e.touches[0].clientX);
                    }
              }
              onTouchMove={
                isBarMode
                  ? undefined
                  : (e) => {
                      if (e.touches[0]) handleLinePointer(e.touches[0].clientX);
                    }
              }
            >
              {/* Horizontal Gridlines & Zero Baseline */}
              {yTicks.map((tick) => {
                const ty = mapY(tick);
                const isZero = tick === 0;
                return (
                  <g key={tick}>
                    <line
                      x1={PAD_L}
                      x2={VB_W - PAD_R}
                      y1={ty}
                      y2={ty}
                      stroke="currentColor"
                      className={
                        isZero
                          ? 'text-neutral-800/85 dark:text-neutral-200/85'
                          : 'text-neutral-200/85 dark:text-neutral-700/65'
                      }
                      strokeWidth={isZero ? 1.2 : 0.8}
                      strokeDasharray={isZero ? undefined : '2.5 3'}
                    />
                    <text
                      x={PAD_L - 7}
                      y={ty + 3.5}
                      textAnchor="end"
                      className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {isBarMode ? (
                /* Category-grouped Bar Chart: 吃类 / 穿类 / 用类 */
                categories.map((cat, catIdx) => {
                  const cx = PAD_L + (catIdx + 0.5) * catSlotW;
                  const startX = cx - clusterW / 2;
                  return (
                    <g key={cat.key}>
                      {activeSeries.map((pt, yrIdx) => {
                        const val = pt[cat.field];
                        const bx = startX + yrIdx * (barW + barGap);
                        const isNeg = val < 0;
                        const by = isNeg ? zeroY : mapY(val);
                        const bh = Math.max(2.5, Math.abs(mapY(val) - zeroY));
                        const color =
                          barRamp[Math.max(0, barRamp.length - count + yrIdx)] || '#3B82F6';
                        const isSelected = yrIdx === shownIdx;
                        const dim = activeIdx !== null && !isSelected;
                        const labelY = isNeg ? by + bh + 11 : by - 4;
                        return (
                          <g
                            key={`${cat.key}-${pt.year}-${pt.throughMonth}`}
                            onMouseEnter={() => setActiveIdx(yrIdx)}
                            onTouchStart={() => setActiveIdx(yrIdx)}
                            onClick={() =>
                              setActiveIdx((prev) => (prev === yrIdx ? null : yrIdx))
                            }
                            className="cursor-pointer"
                          >
                            <rect
                              x={bx - 2}
                              y={PAD_T}
                              width={barW + 4}
                              height={PLOT_H + 8}
                              fill="transparent"
                            />
                            <rect
                              x={bx}
                              y={by}
                              width={barW}
                              height={bh}
                              rx={2.5}
                              fill={color}
                              fillOpacity={dim ? 0.36 : 0.96}
                              className="transition-opacity duration-150"
                            />
                            <text
                              x={bx + barW / 2}
                              y={labelY}
                              textAnchor="middle"
                              className={`${
                                mode === '3y_cat' ? 'text-[9.8px]' : 'text-[8.2px]'
                              } font-mono font-bold tabular-nums pointer-events-none ${
                                isNeg
                                  ? palette.down.fillTextClass
                                  : isSelected
                                  ? 'fill-neutral-900 dark:fill-white'
                                  : 'fill-neutral-600 dark:fill-neutral-300'
                              }`}
                            >
                              {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                            </text>
                          </g>
                        );
                      })}
                      {/* Category Axis Label */}
                      <text
                        x={cx}
                        y={PAD_T + PLOT_H + 19}
                        textAnchor="middle"
                        className="fill-neutral-900 dark:fill-neutral-100 text-[12px] font-bold"
                      >
                        {cat.label}
                      </text>
                    </g>
                  );
                })
              ) : (
                /* Multi-line Trend Chart: 1Y Monthly or 2016–present Annual */
                <>
                  {/* Active vertical crosshair */}
                  {activeSeries[shownIdx] && (
                    <line
                      x1={mapLineX(shownIdx)}
                      x2={mapLineX(shownIdx)}
                      y1={PAD_T}
                      y2={PAD_T + PLOT_H}
                      stroke="currentColor"
                      className="text-neutral-400/50 dark:text-neutral-500/50 pointer-events-none"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  )}

                  {/* Lines */}
                  <path
                    d={buildPath('foodYoY')}
                    fill="none"
                    stroke={FOOD_COLOR}
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <path
                    d={buildPath('clothingYoY')}
                    fill="none"
                    stroke={CLOTHING_COLOR}
                    strokeWidth="2.3"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <path
                    d={buildPath('dailyYoY')}
                    fill="none"
                    stroke={DAILY_COLOR}
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />

                  {/* Data points */}
                  {activeSeries.map((pt, idx) => {
                    const cx = mapLineX(idx);
                    const isFocused = idx === shownIdx;
                    const showXLabel =
                      mode === '1y_trend'
                        ? true
                        : true;
                    return (
                      <g key={`${pt.year}-${pt.throughMonth}`}>
                        {[
                          { val: pt.foodYoY, color: FOOD_COLOR },
                          { val: pt.clothingYoY, color: CLOTHING_COLOR },
                          { val: pt.dailyYoY, color: DAILY_COLOR },
                        ].map((dot, di) => (
                          <circle
                            key={di}
                            cx={cx}
                            cy={mapY(dot.val)}
                            r={isFocused ? 4.6 : 2.8}
                            fill={dot.color}
                            className="stroke-white dark:stroke-[#2C2C2E] transition-all duration-100"
                            strokeWidth={isFocused ? 1.8 : 1.1}
                          />
                        ))}
                        {isFocused && (
                          <>
                            <text
                              x={cx}
                              y={Math.max(PAD_T - 4, mapY(pt.foodYoY) - 8)}
                              textAnchor="middle"
                              className="fill-emerald-700 dark:fill-emerald-300 text-[9px] font-mono font-bold tabular-nums pointer-events-none"
                            >
                              {formatSignedPct(pt.foodYoY)}
                            </text>
                            <text
                              x={cx}
                              y={Math.min(PAD_T + PLOT_H - 2, mapY(pt.dailyYoY) + 14)}
                              textAnchor="middle"
                              className={`text-[9px] font-mono font-bold tabular-nums pointer-events-none ${
                                pt.dailyYoY < 0
                                  ? palette.down.fillTextClass
                                  : 'fill-amber-700 dark:fill-amber-300'
                              }`}
                            >
                              {formatSignedPct(pt.dailyYoY)}
                            </text>
                          </>
                        )}
                        {showXLabel && (
                          <>
                            <text
                              x={cx}
                              y={PAD_T + PLOT_H + 15}
                              textAnchor="middle"
                              className={`${
                                mode === 'since_2016' ? 'text-[9.5px]' : 'text-[8.8px]'
                              } font-mono tabular-nums ${
                                isFocused
                                  ? 'fill-neutral-950 dark:fill-white font-bold'
                                  : 'fill-neutral-500 dark:fill-neutral-400 font-medium'
                              }`}
                            >
                              {mode === 'since_2016'
                                ? pt.year
                                : formatShortPeriod(pt, isZh, idx === 0 || pt.throughMonth === 2 || pt.throughMonth === 12)}
                            </text>
                            {mode === 'since_2016' && pt.isPartial && (
                              <text
                                x={cx}
                                y={PAD_T + PLOT_H + 26}
                                textAnchor="middle"
                                className="fill-sky-600 dark:fill-sky-400 text-[8px] font-semibold tabular-nums"
                              >
                                {pt.periodTagZh}
                              </text>
                            )}
                          </>
                        )}
                      </g>
                    );
                  })}
                </>
              )}
            </svg>
          </div>
          </div>

          <div className="contents landscape:flex landscape:flex-col landscape:justify-start landscape:gap-2 landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1">
          <p className="hidden landscape:block shrink-0 text-[10px] font-semibold text-neutral-600 dark:text-neutral-300 tabular-nums pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
            {subtitle}
          </p>
          {/* Landscape-only 3-Card KPI Strip */}
          <div className="hidden landscape:grid shrink-0 grid-cols-3 gap-1 text-center">
            <div className="min-w-0 rounded-xl bg-emerald-500/8 dark:bg-emerald-500/12 border border-emerald-500/20 px-1.5 py-1">
              <div className="text-[9.5px] text-emerald-700 dark:text-emerald-300 font-semibold truncate leading-tight">
                {foodLabel}
              </div>
              <div className="text-xs font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 leading-tight truncate mt-0.5">
                {formatSignedPct(activePt.foodYoY)}
              </div>
            </div>
            <div className="min-w-0 rounded-xl bg-indigo-500/8 dark:bg-indigo-500/12 border border-indigo-500/20 px-1.5 py-1">
              <div className="text-[9.5px] text-indigo-700 dark:text-indigo-300 font-semibold truncate leading-tight">
                {clothingLabel}
              </div>
              <div className="text-xs font-extrabold font-mono tabular-nums text-indigo-700 dark:text-indigo-300 leading-tight truncate mt-0.5">
                {formatSignedPct(activePt.clothingYoY)}
              </div>
            </div>
            <div className="min-w-0 rounded-xl bg-amber-500/8 dark:bg-amber-500/12 border border-amber-500/20 px-1.5 py-1">
              <div className="text-[9.5px] text-amber-700 dark:text-amber-300 font-semibold truncate leading-tight">
                {dailyLabel}
              </div>
              <div
                className={`text-xs font-extrabold font-mono tabular-nums leading-tight truncate mt-0.5 ${
                  activePt.dailyYoY < 0
                    ? palette.down.textClass
                    : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                {formatSignedPct(activePt.dailyYoY)}
              </div>
            </div>
          </div>
          {/* Compact Reference Table for 3Y & 5Y Same-Month Views */}
          {isBarMode && (
            <div className="shrink-0 overflow-x-auto rounded-xl border border-black/[0.06] dark:border-white/[0.09]">
              <table className="w-full text-[9.5px] sm:text-[10.5px] [@media(max-height:540px)]:text-[9px] font-mono tabular-nums border-collapse">
                <thead>
                  <tr className="bg-black/[0.03] dark:bg-white/[0.06] text-neutral-600 dark:text-neutral-300 font-sans">
                    <th className="py-0.5 sm:py-1 px-1.5 text-start font-semibold whitespace-nowrap">
                      {isZh ? '品类' : 'Cat'}
                    </th>
                    {activeSeries.map((pt, idx) => (
                      <th
                        key={`${pt.year}-${pt.throughMonth}`}
                        onClick={() => setActiveIdx(idx)}
                        className={`py-0.5 sm:py-1 px-1 text-center font-semibold cursor-pointer whitespace-nowrap ${
                          idx === shownIdx ? 'text-blue-600 dark:text-blue-400' : ''
                        }`}
                      >
                        {pt.year}
                        {pt.isPartial ? `(${pt.throughMonth}月)` : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {categories.map((cat) => (
                    <tr
                      key={cat.key}
                      className="border-t border-black/[0.05] dark:border-white/[0.09]"
                    >
                      <td
                        className={`py-0.5 sm:py-1 px-1.5 font-sans font-semibold whitespace-nowrap ${
                          cat.key === 'food'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : cat.key === 'clothing'
                            ? 'text-indigo-700 dark:text-indigo-300'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {cat.label}
                      </td>
                      {activeSeries.map((pt, idx) => {
                        const val = pt[cat.field];
                        return (
                          <td
                            key={`${cat.key}-${pt.year}`}
                            onClick={() => setActiveIdx(idx)}
                            className={`py-0.5 sm:py-1 px-1 text-center cursor-pointer ${
                              val < 0
                                ? `${palette.down.textClass} font-bold`
                                : idx === shownIdx
                                ? 'font-bold text-neutral-900 dark:text-white bg-black/[0.03] dark:bg-white/[0.06]'
                                : 'text-neutral-700 dark:text-neutral-200'
                            }`}
                          >
                            {formatSignedPct(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!isBarMode && (
            <div className="hidden landscape:flex flex-col gap-1.5 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2.5 text-xs tabular-nums">
              <div className="flex items-center justify-between font-semibold text-neutral-900 dark:text-neutral-100">
                <span>{activePeriodText}</span>
                {activePt.totalYoY !== null && (
                  <span className="font-mono text-neutral-500 dark:text-neutral-400">
                    {totalLabel} {formatSignedPct(activePt.totalYoY)}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                <span>{foodLabel}</span>
                <span className="font-mono font-bold">{formatSignedPct(activePt.foodYoY)}</span>
              </div>
              <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-300">
                <span>{clothingLabel}</span>
                <span className="font-mono font-bold">{formatSignedPct(activePt.clothingYoY)}</span>
              </div>
              <div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
                <span>{dailyLabel}</span>
                <span className="font-mono font-bold">{formatSignedPct(activePt.dailyYoY)}</span>
              </div>
            </div>
          )}

          {/* Concise footer note */}
          <p className="shrink-0 text-[9px] sm:text-[9.5px] text-neutral-500 dark:text-neutral-400 leading-snug truncate landscape:whitespace-normal">
            {isTw
              ? `口徑：實物商品網上零售額累計同比名義增速（1–2月合併統計）；進入頁面自動聯網更新 · ${sourceLabel}`
              : isZh
              ? `口径：实物商品网上零售额累计同比名义增速（1–2月合并统计）；进入页面自动联网更新 · ${sourceLabel}`
              : `Scope: Cumulative YoY nominal growth of online physical goods (Jan–Feb combined); auto-synced live · ${sourceLabel}`}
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
