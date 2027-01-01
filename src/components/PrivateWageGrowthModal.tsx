import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  PRIVATE_WAGE_SECTOR_MAP,
  PrivateWageLivePayload,
  PrivateWageYearDataset,
  fetchLivePrivateWageData,
  loadCachedPrivateWageLive,
  mergePrivateWageDatasets,
} from '../utils/privateWageData';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface PrivateWageGrowthModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

function fmtSignedPct(val: number, digits = 1): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

export const PrivateWageGrowthModal: React.FC<PrivateWageGrowthModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [livePayload, setLivePayload] = useState<PrivateWageLivePayload | null>(() =>
    loadCachedPrivateWageLive()
  );
  const [isLoading, setIsLoading] = useState(false);

  const datasets: PrivateWageYearDataset[] = useMemo(
    () => mergePrivateWageDatasets(livePayload),
    [livePayload]
  );
  const latestYear = datasets[datasets.length - 1]?.year ?? 2025;

  const [selectedYear, setSelectedYear] = useState<number>(latestYear);
  const [activeIdx, setActiveIdx] = useState<number>(0);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isDraggingRef = useRef(false);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'private-wage-growth-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const syncLive = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    try {
      const resp = await fetchLivePrivateWageData(forceRefresh);
      if (resp) setLivePayload(resp);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelectedYear(latestYear);
    setActiveIdx(0);
    void syncLive(false);
  }, [open, latestYear, syncLive]);

  const currentYearData = useMemo(() => {
    return datasets.find((d) => d.year === selectedYear) ?? datasets[datasets.length - 1];
  }, [datasets, selectedYear]);

  // Sorted descending by nominal growth rate for crisp visual comparison
  const sortedBars = useMemo(() => {
    return [...currentYearData.sectors].sort((a, b) => b.nominalGrowthPct - a.nominalGrowthPct);
  }, [currentYearData]);

  const count = sortedBars.length;
  const shownIdx = Math.max(0, Math.min(count - 1, activeIdx));
  const focusedBar = sortedBars[shownIdx] ?? sortedBars[0];
  const focusedDef = PRIVATE_WAGE_SECTOR_MAP[focusedBar.sectorId];

  const getSignedTextClass = (val: number) => {
    if (val > 0) return palette.up.textClass;
    if (val < 0) return palette.down.textClass;
    return palette.flatTextClass;
  };

  // Chart SVG dimensions
  const W = 720;
  const H = 268;
  const padL = 44;
  const padR = 16;
  const padT = 24;
  const padB = 64; // room for vertical/angled short industry names
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const { yMin, yMax, yTicks } = useMemo(() => {
    const vals = sortedBars.map((b) => b.nominalGrowthPct);
    vals.push(currentYearData.totalNominalGrowthPct, 0);
    const minRaw = Math.min(...vals);
    const maxRaw = Math.max(...vals);
    const step = maxRaw - minRaw > 14 ? 4 : 2;
    const minV = Math.floor((minRaw - 1) / step) * step;
    const maxV = Math.ceil((maxRaw + 1.2) / step) * step;
    const ticks: number[] = [];
    for (let t = minV; t <= maxV + 0.001; t += step) ticks.push(Number(t.toFixed(0)));
    return { yMin: minV, yMax: maxV, yTicks: ticks };
  }, [sortedBars, currentYearData.totalNominalGrowthPct]);

  const yOf = (val: number) => padT + ((yMax - val) / Math.max(1, yMax - yMin)) * innerH;
  const zeroY = yOf(0);
  const slotW = count > 0 ? innerW / count : innerW;
  const barW = Math.max(12, Math.min(28, slotW * 0.64));
  const xCenterOf = (i: number) => padL + slotW * (i + 0.5);

  const handlePointer = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg || count <= 0) return;
      let svgX: number;
      const ctm = svg.getScreenCTM();
      if (ctm) {
        const pt = svg.createSVGPoint();
        pt.x = clientX;
        pt.y = 0;
        svgX = pt.matrixTransform(ctm.inverse()).x;
      } else {
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0) return;
        svgX = ((clientX - rect.left) / rect.width) * W;
      }
      const rawIdx = Math.floor((svgX - padL) / slotW);
      setActiveIdx(Math.max(0, Math.min(count - 1, rawIdx)));
    },
    [count, slotW]
  );

  const handleSvgPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      isDraggingRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      handlePointer(e.clientX);
    },
    [handlePointer]
  );

  const handleSvgPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.pointerType === 'mouse' || isDraggingRef.current) {
        handlePointer(e.clientX);
      }
    },
    [handlePointer]
  );

  const handleSvgPointerUp = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    isDraggingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
  }, []);

  if (!open) return null;

  const diffVsTotal = Number(
    (focusedBar.nominalGrowthPct - currentYearData.totalNominalGrowthPct).toFixed(1)
  );
  const title = isTw
    ? `${currentYearData.year}年私營單位·行業工資名義增長率`
    : isZh
    ? `${currentYearData.year}年私营单位·行业工资名义增长率`
    : `${currentYearData.year} Private Sector Industry Wage Growth`;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 landscape:overflow-hidden landscape:pt-[max(0.45rem,calc(env(safe-area-inset-top)+0.2rem))] landscape:pb-[max(0.45rem,calc(env(safe-area-inset-bottom)+0.2rem))] landscape:pl-[max(0.6rem,calc(env(safe-area-inset-left)+0.25rem))] landscape:pr-[max(0.6rem,calc(env(safe-area-inset-right)+0.25rem))] bg-black/45 dark:bg-black/65 backdrop-blur-md animate-fade-in"
      onClick={handleClose}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="econ-modal-cq w-full max-w-[840px] landscape:my-0 landscape:max-w-[min(96vw,1240px)] max-h-[93vh] sm:max-h-[90vh] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col gap-2 landscape:gap-1.5 lg:landscape:gap-2 rounded-[24px] sm:rounded-[28px] bg-[#F5F5F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#09090B]/96 backdrop-blur-2xl border border-black/[0.08] dark:border-white/[0.1] shadow-[0_24px_60px_rgba(0,0,0,0.28)] p-3 sm:p-4 landscape:p-2.5 lg:landscape:p-3.5 overflow-y-auto landscape:overflow-hidden overscroll-contain animate-modal-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-0.5 [@media(max-height:540px)]:pb-0.5">
          <div className="min-w-0">
            <h3 className="econ-modal-title text-[15px] sm:text-[17px] [@media(max-height:540px)]:text-[13.5px] font-bold tracking-tight text-neutral-900 dark:text-neutral-50 truncate">
              {title}
            </h3>
            <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] sm:text-xs [@media(max-height:540px)]:text-[9.5px] text-neutral-500 dark:text-neutral-400 mt-0.5 landscape:hidden">
              <span>{isZh ? '国家统计局 · 城镇私营单位' : 'NBS · Urban Private Units'}</span>
              <span aria-hidden="true">·</span>
              <span>{isZh ? `可选年份 ${datasets[0].year}–${latestYear}` : `${datasets[0].year}–${latestYear}`}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void syncLive(true)}
              disabled={isLoading}
              className="w-8 h-8 [@media(max-height:540px)]:w-7 [@media(max-height:540px)]:h-7 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              aria-label={isZh ? '刷新最新年度工资数据' : 'Refresh annual wage data'}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <CircleCloseButton onClick={handleClose} dataBack ariaLabel={isZh ? '关闭' : 'Close'} />
          </div>
        </div>

        {/* Selectable Year Strip (2016–latest) */}
        <div className="shrink-0 flex items-center gap-0.5 overflow-x-auto no-scrollbar p-1 [@media(max-height:540px)]:p-0.5 [@media(max-height:540px)]:h-7 rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09]">
          {datasets.map((ds) => {
            const active = ds.year === currentYearData.year;
            return (
              <button
                key={ds.year}
                type="button"
                onClick={() => {
                  setSelectedYear(ds.year);
                  setActiveIdx(0);
                }}
                className={`shrink-0 px-2.5 sm:px-3 py-1 [@media(max-height:540px)]:py-0 [@media(max-height:540px)]:h-full [@media(max-height:540px)]:flex [@media(max-height:540px)]:items-center rounded-full text-[11.5px] [@media(max-height:540px)]:text-[10.5px] font-mono whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                }`}
              >
                {ds.year}
              </button>
            );
          })}
        </div>

        <div className="contents landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch landscape:flex-1 landscape:overflow-hidden">
        <div className="contents landscape:flex landscape:flex-col landscape:justify-between landscape:gap-2 landscape:col-span-5 landscape:order-2 landscape:h-full landscape:min-h-0 landscape:overflow-y-auto landscape:overscroll-contain landscape:max-h-full landscape:rounded-2xl landscape:bg-white/65 dark:landscape:bg-white/[0.03] landscape:border landscape:border-black/[0.05] dark:landscape:border-white/[0.07] landscape:p-2.5 lg:landscape:p-3">
        {/* Landscape-only source & range subtitle */}
        <div className="hidden landscape:flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-neutral-600 dark:text-neutral-300 pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
          <span className="font-semibold text-neutral-800 dark:text-neutral-100">
            {isZh ? '国家统计局 · 城镇私营单位' : 'NBS · Urban Private Units'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{isZh ? `可选年份 ${datasets[0].year}–${latestYear}` : `${datasets[0].year}–${latestYear}`}</span>
        </div>
        {/* Dynamic KPI Strip (follows dragged industry bar) */}
        <div className="shrink-0 grid grid-cols-4 landscape:grid-cols-2 gap-1.5 [@media(max-height:540px)]:gap-1 tabular-nums">
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? focusedDef.shortTw : isZh ? focusedDef.shortZh : focusedDef.shortEn}
              {isZh ? ' 增速' : ' YoY'}
            </div>
            <div className={`text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5 ${getSignedTextClass(focusedBar.nominalGrowthPct)}`}>
              {fmtSignedPct(focusedBar.nominalGrowthPct)}
            </div>
            <div className={`text-[9.5px] font-semibold truncate ${getSignedTextClass(diffVsTotal)}`}>
              {isZh ? `较合计 ${diffVsTotal > 0 ? '+' : ''}${diffVsTotal.toFixed(1)}pp` : `vs All ${diffVsTotal > 0 ? '+' : ''}${diffVsTotal.toFixed(1)}pp`}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '行業年均工資' : isZh ? '行业年均工资' : 'Avg Wage'}
            </div>
            <div className="text-[13px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight mt-0.5 truncate">
              {focusedBar.avgWageYuan !== null
                ? isZh
                  ? `${focusedBar.avgWageYuan.toLocaleString('zh-CN')}元`
                  : `¥${focusedBar.avgWageYuan.toLocaleString('en-US')}`
                : isZh
                ? '见公报'
                : 'N/A'}
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {currentYearData.year}
              {isZh ? '年税前全口径' : ' Pre-tax'}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {currentYearData.year}
              {isZh ? '私营合计' : ' Total'}
            </div>
            <div className={`text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5 ${getSignedTextClass(currentYearData.totalNominalGrowthPct)}`}>
              {fmtSignedPct(currentYearData.totalNominalGrowthPct)}
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {currentYearData.totalAvgWageYuan.toLocaleString('zh-CN')}
              {isZh ? '元' : ' CNY'}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '增速排名' : isZh ? '增速排名' : 'Rank'}
            </div>
            <div className="text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold text-amber-600 dark:text-amber-400 leading-tight mt-0.5">
              #{shownIdx + 1} / {count}
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {currentYearData.totalRealGrowthPct !== null
                ? isZh
                  ? `实际增长 ${fmtSignedPct(currentYearData.totalRealGrowthPct)}`
                  : `Real ${fmtSignedPct(currentYearData.totalRealGrowthPct)}`
                : isZh
                ? '可比口径 4.0%'
                : 'Comp. 4.0%'}
            </div>
          </div>
        </div>

        {/* Footer Note (in landscape, lives inside right col-span-5 rail; portrait renders below chart) */}
        <div className="hidden landscape:flex shrink-0 text-[10px] text-neutral-500 dark:text-neutral-400 pt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex-col gap-1 leading-relaxed">
          <span>
            {isTw
              ? currentYearData.noteTw || '來源：國家統計局《城鎮單位就業人員年平均工資情況》（表5）'
              : isZh
              ? currentYearData.noteZh || '来源：国家统计局《城镇单位就业人员年平均工资情况》（表5）'
              : 'Source: NBS Annual Average Wage Report (Table 5)'}
          </span>
          <span className="font-mono text-[9.5px] text-neutral-400 dark:text-neutral-500">
            {isZh ? '拖动左侧柱状图查看各行业数值 · 单位：%' : 'Drag bars to scrub'}
          </span>
        </div>
        </div>

        {/* Interactive Column Bar Chart Card */}
        <div className="rounded-2xl bg-white/90 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2.5 sm:p-3.5 landscape:p-2.5 lg:landscape:p-3.5 [@media(max-height:540px)]:p-2 landscape:col-span-7 landscape:order-1 landscape:min-h-0 landscape:h-full landscape:flex landscape:flex-col landscape:overflow-hidden">
          {/* Dynamic scrubbing readout bar */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs [@media(max-height:540px)]:text-[10.5px] tabular-nums mb-1.5 landscape:mb-1">
            <span className="font-bold text-neutral-900 dark:text-neutral-50 truncate">
              {isTw ? focusedDef.nameTw : isZh ? focusedDef.nameZh : focusedDef.nameEn}
            </span>
            <div className="flex items-center gap-3 font-bold shrink-0">
              <span className={getSignedTextClass(focusedBar.nominalGrowthPct)}>
                {fmtSignedPct(focusedBar.nominalGrowthPct)}
              </span>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-neutral-500 dark:text-neutral-400">
                <span className="w-3 h-0 border-t border-dashed border-amber-500" />
                {isZh ? `私营合计 ${fmtSignedPct(currentYearData.totalNominalGrowthPct)}` : `Total ${fmtSignedPct(currentYearData.totalNominalGrowthPct)}`}
              </span>
            </div>
          </div>

          <div className="econ-chart-cq landscape:flex-1 landscape:min-h-0 landscape:flex landscape:items-center landscape:justify-center landscape:overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full portrait:h-[225px] portrait:sm:h-[260px] portrait:[@media(max-height:540px)]:h-[165px] landscape:h-full landscape:max-h-full touch-none select-none portrait:overflow-visible landscape:overflow-hidden cursor-crosshair"
            onPointerDown={handleSvgPointerDown}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onPointerCancel={handleSvgPointerUp}
          >
            {/* Full-canvas transparent capture rect so dragging works across empty gaps */}
            <rect x={0} y={0} width={W} height={H} fill="transparent" />

            {/* Y Grid */}
            {yTicks.map((tv) => {
              const y = yOf(tv);
              const isZero = tv === 0;
              return (
                <g key={tv}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={isZero ? 0.34 : 0.08}
                    strokeWidth={isZero ? 1.25 : 1}
                  />
                  <text
                    x={padL - 7}
                    y={y + 3.5}
                    textAnchor="end"
                    className="text-[10px] font-mono fill-neutral-500 dark:fill-neutral-400"
                  >
                    {tv > 0 ? `+${tv}%` : `${tv}%`}
                  </text>
                </g>
              );
            })}

            {/* Highlighted Column Background Band */}
            <rect
              x={xCenterOf(shownIdx) - slotW / 2 + 1}
              y={padT}
              width={Math.max(4, slotW - 2)}
              height={innerH}
              rx={5}
              fill="currentColor"
              fillOpacity={0.05}
              className="text-neutral-900 dark:text-white"
            />

            {/* Bars */}
            {sortedBars.map((bar, i) => {
              const def = PRIVATE_WAGE_SECTOR_MAP[bar.sectorId];
              const cx = xCenterOf(i);
              const yVal = yOf(bar.nominalGrowthPct);
              const isPos = bar.nominalGrowthPct >= 0;
              const barY = isPos ? yVal : zeroY;
              const barH = Math.max(2, Math.abs(yVal - zeroY));
              const isFocused = i === shownIdx;
              const fillHex = isPos ? palette.up.hex : palette.down.hex;
              const labelText = isTw ? def.shortTw : isZh ? def.shortZh : def.shortEn;

              return (
                <g key={bar.sectorId}>
                  <rect
                    x={cx - barW / 2}
                    y={barY}
                    width={barW}
                    height={barH}
                    rx={4}
                    fill={fillHex}
                    fillOpacity={isFocused ? 1 : 0.62}
                  />
                  {/* Value label above/below focused bar + peak/bottom */}
                  {(isFocused || i === 0 || i === count - 1) && (
                    <text
                      x={cx}
                      y={isPos ? barY - 6 : barY + barH + 11}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="700"
                      fill={fillHex}
                      className="font-mono tabular-nums"
                    >
                      {bar.nominalGrowthPct > 0
                        ? `+${bar.nominalGrowthPct.toFixed(1)}`
                        : bar.nominalGrowthPct.toFixed(1)}
                    </text>
                  )}
                  {/* Rotated sector short label */}
                  <text
                    transform={`translate(${cx + 2}, ${padT + innerH + 10}) rotate(-38)`}
                    textAnchor="end"
                    fontSize="9.5"
                    fontWeight={isFocused ? '700' : '500'}
                    className={
                      isFocused
                        ? 'fill-neutral-900 dark:fill-neutral-50'
                        : 'fill-neutral-500 dark:fill-neutral-400'
                    }
                  >
                    {labelText}
                  </text>
                </g>
              );
            })}

            {/* Dashed Benchmark Line for National Private Sector Total */}
            <line
              x1={padL}
              x2={W - padR}
              y1={yOf(currentYearData.totalNominalGrowthPct)}
              y2={yOf(currentYearData.totalNominalGrowthPct)}
              stroke="#D97706"
              strokeWidth={1.5}
              strokeDasharray="5 4"
            />
            <text
              x={W - padR - 4}
              y={yOf(currentYearData.totalNominalGrowthPct) - 5}
              textAnchor="end"
              className="text-[9.5px] font-bold fill-amber-600 dark:fill-amber-400"
            >
              {isZh
                ? `合计 ${fmtSignedPct(currentYearData.totalNominalGrowthPct)}`
                : `All ${fmtSignedPct(currentYearData.totalNominalGrowthPct)}`}
            </text>
          </svg>
          </div>
        </div>

        {/* Footer Note (portrait-only; landscape version sits inside right col-span-5 rail) */}
        <div className="shrink-0 landscape:hidden text-[10px] text-neutral-500 dark:text-neutral-400 px-1 flex flex-wrap items-center justify-between gap-1">
          <span>
            {isTw
              ? currentYearData.noteTw || '來源：國家統計局《城鎮單位就業人員年平均工資情況》（表5）'
              : isZh
              ? currentYearData.noteZh || '来源：国家统计局《城镇单位就业人员年平均工资情况》（表5）'
              : 'Source: NBS Annual Average Wage Report (Table 5)'}
          </span>
          <span className="font-mono">
            {isZh ? '拖动柱状图查看各行业数值 · 单位：%' : 'Drag bars to scrub'}
          </span>
        </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
