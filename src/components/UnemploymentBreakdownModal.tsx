import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  MonthlyUnempRecord,
  buildScopeComparisonSnapshots,
  getMergedUnempMap,
  syncLiveUnemploymentData,
} from '../utils/unemploymentData';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface UnemploymentBreakdownModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

type ChartMode = 'delta' | 'compare';

function formatSignedPp(val: number): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}`;
}

export const UnemploymentBreakdownModal: React.FC<UnemploymentBreakdownModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [dataMap, setDataMap] = useState<Record<string, MonthlyUnempRecord>>(() => getMergedUnempMap());
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>('');
  const [chartMode, setChartMode] = useState<ChartMode>('delta');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'unemployment-breakdown-modal'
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
    setChartMode('delta');
    setHoveredKey(null);
    setSelectedPeriodKey('');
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

  const snapshots = useMemo(() => buildScopeComparisonSnapshots(dataMap), [dataMap]);
  const activeSnap = useMemo(() => {
    if (snapshots.length === 0) return null;
    if (selectedPeriodKey) {
      const found = snapshots.find((s) => s.periodKey === selectedPeriodKey);
      if (found) return found;
    }
    return snapshots[0];
  }, [snapshots, selectedPeriodKey]);

  if (!open || !activeSnap) return null;

  const title = isTw
    ? `${activeSnap.month}月各口徑失業率同期變化`
    : isZh
    ? `${activeSnap.month}月各口径失业率同期变化`
    : `Unemployment Breakdown YoY (${activeSnap.year}-${String(activeSnap.month).padStart(2, '0')})`;

  const subtitle = isTw
    ? `國家統計局 · ${activeSnap.year}年${activeSnap.month}月 對比 ${activeSnap.year - 1}年${activeSnap.month}月（百分點）`
    : isZh
    ? `国家统计局 · ${activeSnap.year}年${activeSnap.month}月 对比 ${activeSnap.year - 1}年${activeSnap.month}月（百分点）`
    : `NBS China · ${activeSnap.periodKey} vs ${activeSnap.prevYearPeriodKey}`;

  const age16 = activeSnap.items.find((x) => x.key === 'age16_24');
  const age25 = activeSnap.items.find((x) => x.key === 'age25_29');
  const age30 = activeSnap.items.find((x) => x.key === 'age30_59');

  // SVG Geometry
  const VB_W = 640;
  const VB_H = 224;
  const PAD_L = 42;
  const PAD_R = 16;
  const PAD_T = 24;
  const PAD_B = 34;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;
  const items = activeSnap.items;
  const slotW = PLOT_W / Math.max(1, items.length);

  // Scale for diverging YoY change chart (percentage points)
  const maxAbsDelta = Math.max(
    0.4,
    ...items.map((x) => Math.abs(x.yoyDiffPt))
  );
  const deltaStep = maxAbsDelta > 0.6 ? 0.2 : 0.1;
  const deltaBound = Math.ceil((maxAbsDelta + 0.08) / deltaStep) * deltaStep;
  const mapDeltaY = (val: number) => PAD_T + ((deltaBound - val) / (deltaBound * 2)) * PLOT_H;
  const deltaZeroY = mapDeltaY(0);
  const deltaTicks = [-deltaBound, -deltaBound / 2, 0, deltaBound / 2, deltaBound].map((v) =>
    Number(v.toFixed(1))
  );

  // Scale for paired comparison chart (%)
  const maxRate = Math.max(18, ...items.map((x) => Math.max(x.current, x.prevYear)));
  const rateStep = 5;
  const rateMax = Math.ceil((maxRate + 1) / rateStep) * rateStep;
  const mapRateY = (val: number) => PAD_T + ((rateMax - val) / rateMax) * PLOT_H;
  const rateZeroY = mapRateY(0);
  const rateTicks: number[] = [];
  for (let t = 0; t <= rateMax + 0.001; t += rateStep) {
    rateTicks.push(t);
  }

  const labelFor = (item: (typeof items)[number]) =>
    isTw ? item.labelTw : isZh ? item.labelZh : item.labelEn;
  const shortLabelFor = (item: (typeof items)[number]) =>
    isTw ? item.shortLabelTw : isZh ? item.shortLabelZh : item.shortLabelEn;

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
        className="econ-modal-cq w-full max-w-2xl lg:max-w-4xl xl:max-w-5xl landscape:my-0 landscape:max-w-[min(96vw,1240px)] h-[calc(100dvh-1.1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:h-[min(700px,calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col overflow-hidden landscape:overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.09] shadow-2xl p-2 sm:p-3.5 landscape:p-2.5 lg:landscape:p-3.5 gap-1.5 landscape:gap-1.5 lg:landscape:gap-2 animate-modal-sheet"
      >
        {/* Header */}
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

        {/* Single-Row KPI Strip: 3 Core Age Groups (ex-students) — portrait only; landscape lives inside right col-span-5 panel */}
        <div className="shrink-0 grid grid-cols-3 gap-1 sm:gap-1.5 text-center landscape:hidden">
          {[
            { item: age16, label: isTw ? '16–24歲' : isZh ? '16–24岁' : '16–24' },
            { item: age25, label: isTw ? '25–29歲' : isZh ? '25–29岁' : '25–29' },
            { item: age30, label: isTw ? '30–59歲' : isZh ? '30–59岁' : '30–59' },
          ].map(({ item, label }, idx) => (
            <div
              key={label}
              className={`min-w-0 rounded-xl px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5 border ${
                idx === 0
                  ? 'bg-rose-500/8 dark:bg-rose-500/12 border-rose-500/20'
                  : 'bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.09]'
              }`}
            >
              <div className="text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 font-semibold truncate leading-tight">
                {label}
              </div>
              <div className="flex items-baseline justify-center gap-1 mt-0.5 font-mono tabular-nums leading-tight truncate">
                <span className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold text-neutral-900 dark:text-neutral-50">
                  {item ? `${item.current.toFixed(1)}%` : '--'}
                </span>
                {item && (
                  <span
                    className={`text-[9px] sm:text-[10px] font-bold ${
                      item.yoyDiffPt > 0
                        ? palette.up.textClass
                        : item.yoyDiffPt < 0
                        ? palette.down.textClass
                        : palette.flatTextClass
                    }`}
                  >
                    {formatSignedPp(item.yoyDiffPt)}pp
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Main White Content Card */}
        <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2 sm:p-2.5 [@media(max-height:540px)]:p-1.5 flex flex-col gap-1.5 [@media(max-height:540px)]:gap-1 overflow-hidden">
          {/* Controls row: Chart Mode + Month Switcher */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5">
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.08]">
              <button
                type="button"
                onClick={() => setChartMode('delta')}
                className={`px-2 py-0.5 rounded-md text-[10px] sm:text-[10.5px] font-semibold transition-colors cursor-pointer ${
                  chartMode === 'delta'
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white font-bold shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                }`}
              >
                {isTw ? '同比變化(pp)' : isZh ? '同比变化(pp)' : 'YoY Diff (pp)'}
              </button>
              <button
                type="button"
                onClick={() => setChartMode('compare')}
                className={`px-2 py-0.5 rounded-md text-[10px] sm:text-[10.5px] font-semibold transition-colors cursor-pointer ${
                  chartMode === 'compare'
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white font-bold shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                }`}
              >
                {isTw ? '同期對比(%)' : isZh ? '同期对比(%)' : 'Level (%)'}
              </button>
            </div>

            {snapshots.length > 1 && (
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.08] font-mono tabular-nums">
                {snapshots.slice(0, 3).map((snap) => {
                  const selected = snap.periodKey === activeSnap.periodKey;
                  return (
                    <button
                      key={snap.periodKey}
                      type="button"
                      onClick={() => setSelectedPeriodKey(snap.periodKey)}
                      className={`px-1.5 py-0.5 rounded-md text-[9.5px] sm:text-[10px] font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'bg-white dark:bg-[#3A3A3C] text-sky-700 dark:text-sky-300 font-bold shadow-xs'
                          : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                      }`}
                    >
                      {snap.year}.{String(snap.month).padStart(2, '0')}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Chart + Table Container (stacked portrait / side-by-side landscape) */}
          <div className="flex-1 min-h-0 flex flex-col landscape:flex-1 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch gap-1.5 overflow-hidden landscape:overflow-hidden">
          {/* Chart SVG Area */}
          <div
            className="flex-1 min-h-0 landscape:col-span-7 landscape:h-full landscape:min-h-0 landscape:flex landscape:flex-col flex items-center justify-center overflow-hidden landscape:overflow-hidden"
            onMouseLeave={() => setHoveredKey(null)}
          >
            <svg
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-full max-h-full"
            >
              {chartMode === 'delta' ? (
                <>
                  {/* Horizontal Gridlines & Zero Baseline */}
                  {deltaTicks.map((tick) => {
                    const ty = mapDeltaY(tick);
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
                              : 'text-neutral-200/90 dark:text-neutral-700/65'
                          }
                          strokeWidth={isZero ? 1.25 : 0.8}
                          strokeDasharray={isZero ? undefined : '2.5 3'}
                        />
                        <text
                          x={PAD_L - 7}
                          y={ty + 3.5}
                          textAnchor="end"
                          className="fill-neutral-500 dark:fill-neutral-400 text-[9.5px] font-mono tabular-nums"
                        >
                          {tick > 0 ? `+${tick.toFixed(1)}` : tick.toFixed(1)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Diverging YoY Change Bars */}
                  {items.map((item, idx) => {
                    const cx = PAD_L + (idx + 0.5) * slotW;
                    const barW = Math.min(42, slotW * 0.58);
                    const val = item.yoyDiffPt;
                    const isUp = val > 0;
                    const isFlat = val === 0;
                    const by = isUp ? mapDeltaY(val) : deltaZeroY;
                    const bh = isFlat ? 3 : Math.max(4, Math.abs(mapDeltaY(val) - deltaZeroY));
                    const color = isUp ? palette.up.barHex : isFlat ? palette.flatHex : palette.down.barHex;
                    const isHovered = hoveredKey === item.key;
                    const dim = hoveredKey !== null && !isHovered;
                    const labelY = isUp ? by - 6 : isFlat ? deltaZeroY - 6 : by + bh + 12;

                    return (
                      <g
                        key={item.key}
                        onMouseEnter={() => setHoveredKey(item.key)}
                        onClick={() => setHoveredKey((k) => (k === item.key ? null : item.key))}
                        className="cursor-pointer"
                      >
                        <rect
                          x={PAD_L + idx * slotW}
                          y={PAD_T}
                          width={slotW}
                          height={PLOT_H + 6}
                          fill="transparent"
                        />
                        <rect
                          x={cx - barW / 2}
                          y={isFlat ? deltaZeroY - 1.5 : by}
                          width={barW}
                          height={bh}
                          rx={2.5}
                          fill={color}
                          fillOpacity={dim ? 0.35 : 0.96}
                          className="transition-opacity duration-150"
                        />
                        <text
                          x={cx}
                          y={labelY}
                          textAnchor="middle"
                          className={`text-[10px] font-mono font-bold tabular-nums pointer-events-none ${
                            isUp
                              ? palette.up.fillTextClass
                              : isFlat
                              ? palette.flatFillTextClass
                              : palette.down.fillTextClass
                          }`}
                        >
                          {formatSignedPp(val)}
                        </text>
                        <text
                          x={cx}
                          y={PAD_T + PLOT_H + 17}
                          textAnchor="middle"
                          className={`text-[9.5px] font-semibold ${
                            isHovered
                              ? 'fill-neutral-950 dark:fill-white font-bold'
                              : 'fill-neutral-700 dark:fill-neutral-300'
                          }`}
                        >
                          {shortLabelFor(item)}
                        </text>
                      </g>
                    );
                  })}
                </>
              ) : (
                <>
                  {/* Paired Level Comparison (%) */}
                  {rateTicks.map((tick) => {
                    const ty = mapRateY(tick);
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
                              : 'text-neutral-200/90 dark:text-neutral-700/65'
                          }
                          strokeWidth={isZero ? 1.25 : 0.8}
                          strokeDasharray={isZero ? undefined : '2.5 3'}
                        />
                        <text
                          x={PAD_L - 7}
                          y={ty + 3.5}
                          textAnchor="end"
                          className="fill-neutral-500 dark:fill-neutral-400 text-[9.5px] font-mono tabular-nums"
                        >
                          {tick}%
                        </text>
                      </g>
                    );
                  })}

                  {/* Inline legend for paired bars */}
                  <g className="pointer-events-none">
                    <rect x={VB_W - PAD_R - 150} y={6} width={9} height={9} rx={2} fill="#94A3B8" />
                    <text
                      x={VB_W - PAD_R - 137}
                      y={14}
                      className="fill-neutral-600 dark:fill-neutral-300 text-[9.5px] font-semibold"
                    >
                      {activeSnap.year - 1}年{activeSnap.month}月
                    </text>
                    <rect x={VB_W - PAD_R - 72} y={6} width={9} height={9} rx={2} fill="#3B82F6" />
                    <text
                      x={VB_W - PAD_R - 59}
                      y={14}
                      className="fill-neutral-900 dark:fill-neutral-100 text-[9.5px] font-bold"
                    >
                      {activeSnap.year}年{activeSnap.month}月
                    </text>
                  </g>

                  {items.map((item, idx) => {
                    const cx = PAD_L + (idx + 0.5) * slotW;
                    const singleW = Math.min(22, slotW * 0.34);
                    const gap = 3;
                    const prevY = mapRateY(item.prevYear);
                    const curY = mapRateY(item.current);
                    const isHovered = hoveredKey === item.key;
                    const dim = hoveredKey !== null && !isHovered;

                    return (
                      <g
                        key={item.key}
                        onMouseEnter={() => setHoveredKey(item.key)}
                        onClick={() => setHoveredKey((k) => (k === item.key ? null : item.key))}
                        className="cursor-pointer"
                      >
                        <rect
                          x={PAD_L + idx * slotW}
                          y={PAD_T}
                          width={slotW}
                          height={PLOT_H + 6}
                          fill="transparent"
                        />
                        <rect
                          x={cx - singleW - gap / 2}
                          y={prevY}
                          width={singleW}
                          height={Math.max(2, rateZeroY - prevY)}
                          rx={2}
                          fill="#94A3B8"
                          fillOpacity={dim ? 0.35 : 0.9}
                        />
                        <rect
                          x={cx + gap / 2}
                          y={curY}
                          width={singleW}
                          height={Math.max(2, rateZeroY - curY)}
                          rx={2}
                          fill="#3B82F6"
                          fillOpacity={dim ? 0.35 : 0.98}
                        />
                        <text
                          x={cx + gap / 2 + singleW / 2}
                          y={curY - 5}
                          textAnchor="middle"
                          className="fill-blue-700 dark:fill-blue-300 text-[8.8px] font-mono font-bold tabular-nums pointer-events-none"
                        >
                          {item.current.toFixed(1)}
                        </text>
                        <text
                          x={cx}
                          y={PAD_T + PLOT_H + 17}
                          textAnchor="middle"
                          className={`text-[9.5px] font-semibold ${
                            isHovered
                              ? 'fill-neutral-950 dark:fill-white font-bold'
                              : 'fill-neutral-700 dark:fill-neutral-300'
                          }`}
                        >
                          {shortLabelFor(item)}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}
            </svg>
          </div>

          {/* Compact Reference Table (landscape right col-span-5 rail also houses KPIs + footnote) */}
          <div className="shrink-0 landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1 landscape:flex landscape:flex-col landscape:gap-2 overflow-x-auto rounded-xl border border-black/[0.06] dark:border-white/[0.09] landscape:border-0 landscape:rounded-none landscape:overflow-x-visible">
            <p className="hidden landscape:block shrink-0 text-[10px] font-semibold text-neutral-600 dark:text-neutral-300 tabular-nums pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
              {subtitle}
            </p>
            {/* Landscape-only 3-card KPI strip */}
            <div className="hidden landscape:grid shrink-0 grid-cols-3 gap-1 text-center">
              {[
                { item: age16, label: isTw ? '16–24歲' : isZh ? '16–24岁' : '16–24' },
                { item: age25, label: isTw ? '25–29歲' : isZh ? '25–29岁' : '25–29' },
                { item: age30, label: isTw ? '30–59歲' : isZh ? '30–59岁' : '30–59' },
              ].map(({ item, label }, idx) => (
                <div
                  key={label}
                  className={`min-w-0 rounded-xl px-1.5 py-1 border ${
                    idx === 0
                      ? 'bg-rose-500/8 dark:bg-rose-500/12 border-rose-500/20'
                      : 'bg-black/[0.025] dark:bg-white/[0.04] border-black/[0.06] dark:border-white/[0.09]'
                  }`}
                >
                  <div className="text-[9.5px] text-neutral-500 dark:text-neutral-400 font-semibold truncate leading-tight">
                    {label}
                  </div>
                  <div className="flex flex-wrap items-baseline justify-center gap-x-1 mt-0.5 font-mono tabular-nums leading-tight">
                    <span className="text-xs font-extrabold text-neutral-900 dark:text-neutral-50">
                      {item ? `${item.current.toFixed(1)}%` : '--'}
                    </span>
                    {item && (
                      <span
                        className={`text-[9px] font-bold ${
                          item.yoyDiffPt > 0
                            ? palette.up.textClass
                            : item.yoyDiffPt < 0
                            ? palette.down.textClass
                            : palette.flatTextClass
                        }`}
                      >
                        {formatSignedPp(item.yoyDiffPt)}pp
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto landscape:rounded-xl landscape:border landscape:border-black/[0.06] dark:landscape:border-white/[0.09]">
            <table className="w-full text-[9.5px] sm:text-[10.5px] [@media(max-height:540px)]:text-[8.8px] font-mono tabular-nums border-collapse">
              <thead>
                <tr className="bg-black/[0.03] dark:bg-white/[0.06] text-neutral-600 dark:text-neutral-300 font-sans">
                  <th className="py-0.5 sm:py-1 px-1.5 text-start font-semibold whitespace-nowrap">
                    {isZh ? '口径' : 'Scope'}
                  </th>
                  <th className="py-0.5 sm:py-1 px-1 text-center font-semibold whitespace-nowrap">
                    {activeSnap.year - 1}.{String(activeSnap.month).padStart(2, '0')}
                  </th>
                  <th className="py-0.5 sm:py-1 px-1 text-center font-semibold whitespace-nowrap">
                    {activeSnap.year}.{String(activeSnap.month).padStart(2, '0')}
                  </th>
                  <th className="py-0.5 sm:py-1 px-1.5 text-end font-semibold whitespace-nowrap">
                    {isTw ? '同比變化' : isZh ? '同比变化' : 'YoY (pp)'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isHovered = hoveredKey === item.key;
                  return (
                    <tr
                      key={item.key}
                      onMouseEnter={() => setHoveredKey(item.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      className={`border-t border-black/[0.05] dark:border-white/[0.09] transition-colors cursor-pointer ${
                        isHovered ? 'bg-black/[0.03] dark:bg-white/[0.06]' : ''
                      }`}
                    >
                      <td className="py-0.5 px-1.5 font-sans font-semibold text-neutral-800 dark:text-neutral-200 whitespace-nowrap">
                        {labelFor(item)}
                      </td>
                      <td className="py-0.5 px-1 text-center text-neutral-500 dark:text-neutral-400">
                        {item.prevYear.toFixed(1)}%
                      </td>
                      <td className="py-0.5 px-1 text-center font-bold text-neutral-900 dark:text-white">
                        {item.current.toFixed(1)}%
                      </td>
                      <td
                        className={`py-0.5 px-1.5 text-end font-bold ${
                          item.yoyDiffPt > 0
                            ? palette.up.textClass
                            : item.yoyDiffPt < 0
                            ? palette.down.textClass
                            : palette.flatTextClass
                        }`}
                      >
                        {formatSignedPp(item.yoyDiffPt)}pp
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            <p className="hidden landscape:block shrink-0 text-[9.5px] text-neutral-500 dark:text-neutral-400 leading-relaxed px-0.5">
              {isTw
                ? `註：分年齡段為不含在校生口徑；配色隨系統區域自動切換（${palette.schemeLabel}）；進入頁面自動聯網更新。`
                : isZh
                ? `注：分年龄段为不含在校生口径；配色随系统区域自动切换（${palette.schemeLabel}）；进入页面自动联网更新。`
                : `Note: Age cohorts exclude enrolled students; color follows OS region (${palette.schemeLabel}); auto-synced live.`}
            </p>
          </div>
          </div>

          <p className="shrink-0 landscape:hidden text-[9px] sm:text-[9.5px] text-neutral-500 dark:text-neutral-400 leading-snug truncate">
            {isTw
              ? `註：分年齡段為不含在校生口徑；配色隨系統區域自動切換（${palette.schemeLabel}）；進入頁面自動聯網更新。`
              : isZh
              ? `注：分年龄段为不含在校生口径；配色随系统区域自动切换（${palette.schemeLabel}）；进入页面自动联网更新。`
              : `Note: Age cohorts exclude enrolled students; color follows OS region (${palette.schemeLabel}); auto-synced live.`}
          </p>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
