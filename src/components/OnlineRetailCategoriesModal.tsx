import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  OnlineRetailCategoryPoint,
  buildOnlineRetailCategorySeries,
  fetchOnlineRetailCategorySeries,
  loadCachedNbsExtras,
} from '../utils/macroSubCharts';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';

interface OnlineRetailCategoriesModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

const FOOD_COLOR = '#10B981';
const CLOTHING_COLOR = '#6366F1';
const DAILY_COLOR = '#F59E0B';

function formatSignedPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '--';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}%`;
}

export const OnlineRetailCategoriesModal: React.FC<OnlineRetailCategoriesModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);

  const [points, setPoints] = useState<OnlineRetailCategoryPoint[]>(() =>
    buildOnlineRetailCategorySeries(loadCachedNbsExtras())
  );
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);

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
      const res = await fetchOnlineRetailCategorySeries(forceRefresh);
      if (res.points.length > 0) {
        setPoints(res.points);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setHoveredYear(null);
    setPoints(buildOnlineRetailCategorySeries(loadCachedNbsExtras()));
    void loadLive(true);
  }, [open, loadLive]);

  if (!open || points.length === 0) return null;

  const title = isTw
    ? '網上吃穿用商品零售額增速對比'
    : isZh
    ? '网上吃穿用商品零售额增速对比'
    : 'Online Retail Growth: Food, Clothing & Daily Goods';

  const latestPt = points[points.length - 1];
  const activePt =
    hoveredYear !== null
      ? points.find((p) => p.year === hoveredYear) || latestPt
      : latestPt;

  const subtitle = isTw
    ? `數據來源：國家統計局（實物商品網上零售額） · 2024–${latestPt.year}${latestPt.isPartial ? `(${latestPt.periodTagZh})` : ''}`
    : isZh
    ? `数据来源：国家统计局（实物商品网上零售额） · 2024–${latestPt.year}${latestPt.isPartial ? `(${latestPt.periodTagZh})` : ''}`
    : `Source: NBS (Physical Goods Online Retail) · 2024–${latestPt.year}${latestPt.isPartial ? ` (${latestPt.periodTagEn})` : ''}`;

  const noteText = isTw
    ? '當年未滿12個月按已過累計月份計算；「吃類、穿類、用類」為國家統計局每月隨社零同步公布的累計同比名義增速。'
    : isZh
    ? '当年未满12个月按已过累计月份计算；“吃类、穿类、用类”为国家统计局每月随社零同步公布的累计同比名义增速。'
    : 'Incomplete current years reflect latest YTD cumulative months published monthly by NBS alongside total retail sales.';

  const foodLabel = isTw ? '吃類' : isZh ? '吃类' : 'Food';
  const clothingLabel = isTw ? '穿類' : isZh ? '穿类' : 'Clothing';
  const dailyLabel = isTw ? '用類' : isZh ? '用类' : 'Daily Goods';
  const totalLabel = isTw ? '網上商品整體' : isZh ? '网上商品整体' : 'Online Goods';

  // Dynamic Y bounds handling negative values cleanly (e.g. -0.4% in 2026)
  const allVals = points.flatMap((p) => [p.foodYoY, p.clothingYoY, p.dailyYoY, 0]);
  const rawMin = Math.min(...allVals, -1);
  const rawMax = Math.max(...allVals, 16);
  const yStep = rawMax - rawMin > 24 ? 5 : 4;
  const yMin = Math.floor((rawMin - 1) / yStep) * yStep;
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

  const VB_W = 620;
  const VB_H = 300;
  const PAD_L = 48;
  const PAD_R = 18;
  const PAD_T = 22;
  const PAD_B = 48;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const mapY = (val: number) => PAD_T + ((yMax - val) / ySpan) * PLOT_H;
  const zeroY = mapY(0);

  const groupStepW = PLOT_W / Math.max(1, points.length);
  const barW = Math.min(44, (groupStepW * 0.62) / 3);
  const barGap = Math.min(10, barW * 0.28);
  const clusterW = barW * 3 + barGap * 2;
  const mapGroupCenterX = (idx: number) => PAD_L + (idx + 0.5) * groupStepW;

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto px-2.5 sm:px-5 pt-[max(1.15rem,calc(env(safe-area-inset-top)+0.6rem))] pb-[max(1.15rem,calc(env(safe-area-inset-bottom)+0.6rem))] sm:pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] sm:pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] [@media(max-height:560px)]:py-2.5 [@media(max-height:560px)]:px-3 bg-black/60 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="econ-modal-cq my-auto w-full max-w-2xl lg:max-w-4xl xl:max-w-5xl [@media(max-height:560px)]:max-w-5xl max-h-[calc(100dvh-2.4rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:max-h-[min(860px,calc(100dvh-3.2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] [@media(max-height:560px)]:max-h-[calc(100dvh-1.3rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex flex-col overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.08] shadow-2xl p-2.5 sm:p-4 [@media(max-height:560px)]:p-2.5 gap-1.5 sm:gap-2 animate-modal-sheet"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 pb-1.5 border-b border-black/[0.08] dark:border-white/[0.1]">
          <div className="min-w-0 flex-1">
            <h2 className="econ-modal-title [@media(max-height:560px)]:text-sm font-bold tracking-tight text-neutral-900 dark:text-neutral-50 leading-tight truncate">
              {title}
            </h2>
            <p className="text-[10px] sm:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mt-0.5 truncate tabular-nums">
              {subtitle}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadLive(true)}
              disabled={isLoading}
              title={isZh ? '实时同步数据' : 'Sync Live Data'}
              aria-label={isZh ? '实时同步数据' : 'Sync Live Data'}
              className="w-8 h-8 sm:w-9 sm:h-9 [@media(max-height:560px)]:w-8 [@media(max-height:560px)]:h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <CircleCloseButton onClick={handleClose} dataBack ariaLabel="关闭" />
          </div>
        </div>

        {/* Active Year KPI Cards */}
        <div className="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center">
          <div className="rounded-xl bg-emerald-500/8 dark:bg-emerald-500/12 border border-emerald-500/20 px-2 py-1.5">
            <div className="text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold truncate">
              {foodLabel} ({activePt.year}{activePt.isPartial ? ` ${activePt.periodTagZh}` : ''})
            </div>
            <div className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
              {formatSignedPct(activePt.foodYoY)}
            </div>
          </div>
          <div className="rounded-xl bg-indigo-500/8 dark:bg-indigo-500/12 border border-indigo-500/20 px-2 py-1.5">
            <div className="text-[10px] text-indigo-700 dark:text-indigo-300 font-semibold truncate">
              {clothingLabel}
            </div>
            <div className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
              {formatSignedPct(activePt.clothingYoY)}
            </div>
          </div>
          <div className="rounded-xl bg-amber-500/8 dark:bg-amber-500/12 border border-amber-500/20 px-2 py-1.5">
            <div className="text-[10px] text-amber-700 dark:text-amber-300 font-semibold truncate">
              {dailyLabel}
            </div>
            <div
              className={`text-xs sm:text-sm font-extrabold font-mono tabular-nums ${
                activePt.dailyYoY < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {formatSignedPct(activePt.dailyYoY)}
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-2 py-1.5">
            <div className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
              {totalLabel}
            </div>
            <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
              {formatSignedPct(activePt.totalYoY)}
            </div>
          </div>
        </div>

        {/* Grouped Vertical Bar Chart Card */}
        <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-2 sm:p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-col gap-1.5 overflow-y-auto overscroll-contain relative">
          {isLoading && (
            <div className="absolute top-2 end-2 z-10 w-4 h-4 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
          )}

          {/* Legend */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[10.5px] sm:text-[11px] text-neutral-700 dark:text-neutral-200">
            <div className="flex items-center gap-3.5">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="w-3 h-2.5 rounded-[2px]" style={{ backgroundColor: FOOD_COLOR }} />
                <span>{foodLabel}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="w-3 h-2.5 rounded-[2px]" style={{ backgroundColor: CLOTHING_COLOR }} />
                <span>{clothingLabel}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="w-3 h-2.5 rounded-[2px]" style={{ backgroundColor: DAILY_COLOR }} />
                <span>{dailyLabel}</span>
              </span>
            </div>
            <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
              {isZh ? '点击或悬停年份查看对比' : 'Tap year to inspect'}
            </span>
          </div>

          <div className="econ-chart-cq flex-1 min-h-[180px] [@media(max-height:540px)]:min-h-[145px] flex items-center justify-center overflow-hidden">
            <svg
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="econ-svg-responsive econ-svg-tall touch-none cursor-pointer"
              onMouseLeave={() => setHoveredYear(null)}
            >
              {/* Gridlines & Zero Baseline */}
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
                          ? 'text-neutral-800 dark:text-neutral-200'
                          : 'text-neutral-300/75 dark:text-neutral-700/75'
                      }
                      strokeWidth={isZero ? '1.25' : '0.85'}
                      strokeDasharray={isZero ? undefined : '2.5 3'}
                    />
                    <text
                      x={PAD_L - 8}
                      y={ty + 3.5}
                      textAnchor="end"
                      className="fill-neutral-500 dark:fill-neutral-400 text-[10.5px] font-mono tabular-nums"
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {/* Grouped Bars per Year */}
              {points.map((pt, idx) => {
                const cx = mapGroupCenterX(idx);
                const startX = cx - clusterW / 2;
                const isActive = activePt.year === pt.year;
                const dim = hoveredYear !== null && !isActive;

                const bars = [
                  {
                    key: 'food',
                    val: pt.foodYoY,
                    color: FOOD_COLOR,
                    textCls: 'fill-emerald-700 dark:fill-emerald-300',
                  },
                  {
                    key: 'clothing',
                    val: pt.clothingYoY,
                    color: CLOTHING_COLOR,
                    textCls: 'fill-indigo-700 dark:fill-indigo-300',
                  },
                  {
                    key: 'daily',
                    val: pt.dailyYoY,
                    color: DAILY_COLOR,
                    textCls:
                      pt.dailyYoY < 0
                        ? 'fill-rose-600 dark:fill-rose-400'
                        : 'fill-amber-700 dark:fill-amber-300',
                  },
                ];

                return (
                  <g
                    key={pt.year}
                    onMouseEnter={() => setHoveredYear(pt.year)}
                    onTouchStart={() => setHoveredYear(pt.year)}
                    onClick={() =>
                      setHoveredYear((prev) => (prev === pt.year ? null : pt.year))
                    }
                    className="cursor-pointer"
                  >
                    <rect
                      x={cx - groupStepW / 2}
                      y={PAD_T}
                      width={groupStepW}
                      height={PLOT_H + PAD_B}
                      fill={isActive ? 'currentColor' : 'transparent'}
                      className="text-black/[0.02] dark:text-white/[0.03]"
                      rx="8"
                    />
                    {bars.map((b, bi) => {
                      const bx = startX + bi * (barW + barGap);
                      const isNeg = b.val < 0;
                      const by = isNeg ? zeroY : mapY(b.val);
                      const bh = Math.max(3, Math.abs(mapY(b.val) - zeroY));
                      const labelY = isNeg ? by + bh + 12 : by - 5;
                      return (
                        <g key={b.key}>
                          <rect
                            x={bx}
                            y={by}
                            width={barW}
                            height={bh}
                            rx="2.5"
                            fill={b.color}
                            fillOpacity={dim ? 0.4 : 0.95}
                            className="transition-opacity duration-150"
                          />
                          <text
                            x={bx + barW / 2}
                            y={labelY}
                            textAnchor="middle"
                            className={`text-[10.5px] font-mono font-bold tabular-nums ${b.textCls}`}
                          >
                            {b.val > 0 ? `+${b.val.toFixed(1)}` : b.val.toFixed(1)}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Year + YTD label */}
                    <text
                      x={cx}
                      y={PAD_T + PLOT_H + 17}
                      textAnchor="middle"
                      className={`text-[12px] font-mono tabular-nums ${
                        isActive
                          ? 'fill-neutral-950 dark:fill-white font-bold'
                          : 'fill-neutral-700 dark:fill-neutral-300 font-semibold'
                      }`}
                    >
                      {pt.year}
                      {isZh ? '年' : ''}
                    </text>
                    <text
                      x={cx}
                      y={PAD_T + PLOT_H + 31}
                      textAnchor="middle"
                      className={`text-[9.5px] font-medium tabular-nums ${
                        pt.isPartial
                          ? 'fill-sky-600 dark:fill-sky-400 font-semibold'
                          : 'fill-neutral-500 dark:fill-neutral-400'
                      }`}
                    >
                      {isZh ? pt.periodTagZh : pt.periodTagEn}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Summary Table */}
          <div className="shrink-0 overflow-x-auto rounded-xl border border-black/[0.06] dark:border-white/[0.08]">
            <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
              <thead>
                <tr className="bg-black/[0.03] dark:bg-white/[0.06] text-neutral-600 dark:text-neutral-300 font-sans">
                  <th className="py-1.5 px-2.5 text-start font-semibold">
                    {isZh ? '年份/统计期' : 'Year / Period'}
                  </th>
                  <th className="py-1.5 px-2 text-center font-semibold text-emerald-700 dark:text-emerald-300">
                    {foodLabel}
                  </th>
                  <th className="py-1.5 px-2 text-center font-semibold text-indigo-700 dark:text-indigo-300">
                    {clothingLabel}
                  </th>
                  <th className="py-1.5 px-2 text-center font-semibold text-amber-700 dark:text-amber-300">
                    {dailyLabel}
                  </th>
                  <th className="py-1.5 px-2 text-center font-semibold">
                    {totalLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {points.map((pt) => {
                  const selected = activePt.year === pt.year;
                  return (
                    <tr
                      key={pt.year}
                      onClick={() => setHoveredYear(pt.year)}
                      className={`border-t border-black/[0.05] dark:border-white/[0.06] cursor-pointer ${
                        selected ? 'bg-black/[0.03] dark:bg-white/[0.05]' : ''
                      }`}
                    >
                      <td className="py-1.5 px-2.5 font-sans font-semibold text-neutral-800 dark:text-neutral-200 whitespace-nowrap">
                        {pt.year}
                        {isZh ? `年（${pt.periodTagZh}）` : ` (${pt.periodTagEn})`}
                      </td>
                      <td className="py-1.5 px-2 text-center font-bold text-emerald-700 dark:text-emerald-300">
                        {formatSignedPct(pt.foodYoY)}
                      </td>
                      <td className="py-1.5 px-2 text-center font-bold text-indigo-700 dark:text-indigo-300">
                        {formatSignedPct(pt.clothingYoY)}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-center font-bold ${
                          pt.dailyYoY < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {formatSignedPct(pt.dailyYoY)}
                      </td>
                      <td className="py-1.5 px-2 text-center text-neutral-800 dark:text-neutral-200 font-semibold">
                        {formatSignedPct(pt.totalYoY)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="shrink-0 text-[10px] text-neutral-500 dark:text-neutral-400 leading-snug">
            {noteText}
          </p>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
