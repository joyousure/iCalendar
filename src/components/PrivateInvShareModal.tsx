import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  PrivateInvSharePoint,
  buildPrivateInvShareSeries,
  fetchPrivateInvShareSeries,
  loadCachedNbsExtras,
} from '../utils/macroSubCharts';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';

interface PrivateInvShareModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

const PRIV_COLOR = '#3B82F6';
const NON_PRIV_COLOR = '#F59E0B';

export const PrivateInvShareModal: React.FC<PrivateInvShareModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);

  const [points, setPoints] = useState<PrivateInvSharePoint[]>(() =>
    buildPrivateInvShareSeries(loadCachedNbsExtras())
  );
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'private-inv-share-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const loadLive = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    try {
      const res = await fetchPrivateInvShareSeries(forceRefresh);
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
    setPoints(buildPrivateInvShareSeries(loadCachedNbsExtras()));
    void loadLive(true);
  }, [open, loadLive]);

  if (!open || points.length === 0) return null;

  const title = isTw
    ? '民間與非民間投資佔固投比重'
    : isZh
    ? '民间与非民间投资占固投比重'
    : 'Private vs Non-Private Share of Total FAI';

  const latestPt = points[points.length - 1];
  const activePt =
    hoveredYear !== null
      ? points.find((p) => p.year === hoveredYear) || latestPt
      : latestPt;

  const formatPeriod = (pt: PrivateInvSharePoint) =>
    isZh ? `${pt.year}年(${pt.periodTagZh})` : `${pt.year} (${pt.periodTagEn})`;

  const subtitle = isTw
    ? `數據來源：國家統計局（不含農戶固定資產投資） · 2016–${latestPt.year}${latestPt.isPartial ? `(${latestPt.periodTagZh})` : ''}`
    : isZh
    ? `数据来源：国家统计局（不含农户固定资产投资） · 2016–${latestPt.year}${latestPt.isPartial ? `(${latestPt.periodTagZh})` : ''}`
    : `Source: NBS (excl. rural households) · 2016–${latestPt.year}${latestPt.isPartial ? ` (${latestPt.periodTagEn})` : ''}`;

  const noteText = isTw
    ? '當年未滿12個月按已過累計月份計算；2016–2024年採國家統計局公報公布絕對額計算（2019年起統計局調整基數口徑，故佔比出現台階回落），2025年起依官方可比口徑累計增速遞推。'
    : isZh
    ? '当年未满12个月按已过累计月份计算；2016–2024年采国家统计局公报公布绝对额计算（2019年起统计局调整基数口径，故占比出现台阶回落），2025年起依官方可比口径累计增速递推。'
    : 'Incomplete current years use latest YTD months; 2016–2024 use NBS Statistical Communiqué published amounts (note 2019 base-caliber revision), 2025+ chain-linked via official comparable-caliber YoY growth.';

  const VB_W = 640;
  const VB_H = 290;
  const PAD_L = 46;
  const PAD_R = 32;
  const PAD_T = 26;
  const PAD_B = 46;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  // Symmetric Y-axis centered strictly on 50% so the two complementary share lines mirror cleanly
  const maxDev = points.reduce(
    (acc, p) =>
      Math.max(acc, Math.abs(p.privateSharePct - 50), Math.abs(p.nonPrivateSharePct - 50)),
    4
  );
  const tickStep = maxDev <= 5 ? 2 : maxDev <= 9 ? 4 : 5;
  const alignedHalfSpan = Math.min(50, Math.ceil((maxDev + 2) / tickStep) * tickStep);
  const yMin = 50 - alignedHalfSpan;
  const yMax = 50 + alignedHalfSpan;
  const mapY = (pct: number) => PAD_T + ((yMax - pct) / Math.max(1, yMax - yMin)) * PLOT_H;

  const yTicks = [50];
  for (let d = tickStep; d <= alignedHalfSpan; d += tickStep) {
    yTicks.push(50 - d, 50 + d);
  }
  yTicks.sort((a, b) => a - b);

  const count = points.length;
  const stepW = PLOT_W / Math.max(1, count);
  const mapX = (idx: number) =>
    count <= 1 ? PAD_L + PLOT_W / 2 : PAD_L + 12 + (idx / (count - 1)) * (PLOT_W - 24);

  const privPath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(idx).toFixed(2)} ${mapY(pt.privateSharePct).toFixed(2)}`)
    .join(' ');
  const nonPrivPath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(idx).toFixed(2)} ${mapY(pt.nonPrivateSharePct).toFixed(2)}`)
    .join(' ');
  const privAreaPath =
    points.length >= 2
      ? `${privPath} L ${mapX(points.length - 1).toFixed(2)} ${mapY(50).toFixed(2)} L ${mapX(0).toFixed(2)} ${mapY(50).toFixed(2)} Z`
      : '';

  const fmtDelta = (val: number | null) => {
    if (val === null || !Number.isFinite(val)) return '--';
    const sign = val > 0 ? '+' : '';
    return `${sign}${val.toFixed(1)}pt`;
  };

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

        {/* Active Year KPI Summary */}
        <div className="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center">
          <div className="rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-2 py-1.5">
            <div className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '當前檢視' : isZh ? '当前检视' : 'Period'}
            </div>
            <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 truncate">
              {formatPeriod(activePt)}
            </div>
          </div>
          <div className="rounded-xl bg-blue-500/8 dark:bg-blue-500/12 border border-blue-500/20 px-2 py-1.5">
            <div className="text-[10px] text-blue-700 dark:text-blue-300 truncate">
              {isTw ? '民間投資佔比' : isZh ? '民间投资占比' : 'Private Share'}
            </div>
            <div className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-300">
              {activePt.privateSharePct.toFixed(1)}%
              <span className="ms-1 text-[10px] font-semibold opacity-80">
                ({fmtDelta(activePt.deltaPrivatePt)})
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-amber-500/8 dark:bg-amber-500/12 border border-amber-500/20 px-2 py-1.5">
            <div className="text-[10px] text-amber-700 dark:text-amber-300 truncate">
              {isTw ? '非民間投資佔比' : isZh ? '非民间投资占比' : 'Non-Private Share'}
            </div>
            <div className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-amber-700 dark:text-amber-300">
              {activePt.nonPrivateSharePct.toFixed(1)}%
            </div>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-2 py-1.5">
            <div className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '民間 / 固投累計同比' : isZh ? '民间 / 固投累计同比' : 'Priv / FAI YoY'}
            </div>
            <div className="text-[11px] sm:text-xs font-bold font-mono tabular-nums text-neutral-800 dark:text-neutral-200">
              {activePt.privateYoY !== null ? `${activePt.privateYoY > 0 ? '+' : ''}${activePt.privateYoY.toFixed(1)}%` : '--'}
              {' / '}
              {activePt.faiYoY !== null ? `${activePt.faiYoY > 0 ? '+' : ''}${activePt.faiYoY.toFixed(1)}%` : '--'}
            </div>
          </div>
        </div>

        {/* Chart Card */}
        <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-2 sm:p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-col gap-1.5 overflow-y-auto overscroll-contain relative">
          {isLoading && (
            <div className="absolute top-2 end-2 z-10 w-4 h-4 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
          )}

          {/* Legend */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[10.5px] sm:text-[11px] text-neutral-700 dark:text-neutral-200">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="inline-flex items-center relative w-4 h-2.5">
                  <span className="w-full h-[2.5px] rounded-full" style={{ backgroundColor: PRIV_COLOR }} />
                  <span
                    className="w-2 h-2 rounded-full absolute left-1/2 -translate-x-1/2 border border-white dark:border-[#2C2C2E]"
                    style={{ backgroundColor: PRIV_COLOR }}
                  />
                </span>
                <span>{isTw ? '民間投資佔比' : isZh ? '民间投资占比' : 'Private FAI'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="inline-flex items-center relative w-4 h-2.5">
                  <span className="w-full h-[2.5px] rounded-full" style={{ backgroundColor: NON_PRIV_COLOR }} />
                  <span
                    className="w-2 h-2 rounded-full absolute left-1/2 -translate-x-1/2 border border-white dark:border-[#2C2C2E]"
                    style={{ backgroundColor: NON_PRIV_COLOR }}
                  />
                </span>
                <span>{isTw ? '非民間投資佔比' : isZh ? '非民间投资占比' : 'Non-Private FAI'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] text-neutral-500 dark:text-neutral-400">
                <span className="w-3.5 h-0 border-t-[1.5px] border-dashed border-neutral-500 dark:border-neutral-400" />
                <span>{isTw ? '中線 50%' : isZh ? '中线 50%' : '50% Midline'}</span>
              </span>
            </div>
            <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
              {isZh ? '点击或悬停年份查看明细' : 'Tap point to inspect'}
            </span>
          </div>

          {/* Symmetric Dual Line Chart Centered on 50% */}
          <div className="econ-chart-cq flex-1 min-h-[175px] [@media(max-height:540px)]:min-h-[140px] flex items-center justify-center overflow-hidden">
            <svg
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="econ-svg-responsive econ-svg-tall touch-none cursor-pointer"
              onMouseLeave={() => setHoveredYear(null)}
            >
              {/* Subtle translucent shading between Private share line and 50% midline */}
              {privAreaPath && (
                <path d={privAreaPath} fill={PRIV_COLOR} fillOpacity="0.06" className="pointer-events-none" />
              )}

              {/* Horizontal Gridlines (centered on 50%) */}
              {yTicks.map((tick) => {
                const ty = mapY(tick);
                const isMid = tick === 50;
                return (
                  <g key={tick}>
                    <line
                      x1={PAD_L}
                      x2={VB_W - PAD_R}
                      y1={ty}
                      y2={ty}
                      stroke="currentColor"
                      className={
                        isMid
                          ? 'text-neutral-600/90 dark:text-neutral-300/90'
                          : 'text-neutral-300/70 dark:text-neutral-700/70'
                      }
                      strokeWidth={isMid ? '1.4' : '0.8'}
                      strokeDasharray={isMid ? '5 3' : '2 3'}
                    />
                    <text
                      x={PAD_L - 6}
                      y={ty + 3.5}
                      textAnchor="end"
                      className={`text-[10px] font-mono tabular-nums ${
                        isMid
                          ? 'fill-neutral-900 dark:fill-neutral-100 font-bold'
                          : 'fill-neutral-500 dark:fill-neutral-400'
                      }`}
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {/* 50% Midline Right Label */}
              <text
                x={VB_W - PAD_R + 4}
                y={mapY(50) + 3.5}
                textAnchor="start"
                className="fill-neutral-700 dark:fill-neutral-300 text-[9.5px] font-mono font-bold tabular-nums pointer-events-none"
              >
                50%
              </text>

              {/* Active Year Vertical Guide Line */}
              {points.map((pt, idx) => {
                if (activePt.year !== pt.year) return null;
                const cx = mapX(idx);
                return (
                  <line
                    key={`guide-${pt.year}`}
                    x1={cx}
                    x2={cx}
                    y1={PAD_T}
                    y2={PAD_T + PLOT_H}
                    stroke="currentColor"
                    className="text-blue-500/35 dark:text-blue-400/35 pointer-events-none"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                );
              })}

              {/* Complementary Share Lines */}
              <path
                d={nonPrivPath}
                fill="none"
                stroke={NON_PRIV_COLOR}
                strokeWidth="2.4"
                strokeLinejoin="round"
                strokeLinecap="round"
                className="pointer-events-none"
              />
              <path
                d={privPath}
                fill="none"
                stroke={PRIV_COLOR}
                strokeWidth="2.6"
                strokeLinejoin="round"
                strokeLinecap="round"
                className="pointer-events-none"
              />

              {/* Data Dots, Non-Overlapping Labels & Hit Areas */}
              {points.map((pt, idx) => {
                const cx = mapX(idx);
                const privY = mapY(pt.privateSharePct);
                const nonPrivY = mapY(pt.nonPrivateSharePct);
                const isActive = activePt.year === pt.year;
                const privIsHigher = pt.privateSharePct >= pt.nonPrivateSharePct;
                const privLabelY = privIsHigher ? privY - 10 : privY + 16;
                const nonPrivLabelY = privIsHigher ? nonPrivY + 16 : nonPrivY - 10;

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
                      x={cx - stepW / 2}
                      y={PAD_T - 8}
                      width={stepW}
                      height={PLOT_H + PAD_B + 8}
                      fill="transparent"
                    />

                    {/* Non-Private Dot */}
                    <circle
                      cx={cx}
                      cy={nonPrivY}
                      r={isActive ? 5 : 3.2}
                      fill={NON_PRIV_COLOR}
                      stroke="white"
                      strokeWidth={isActive ? 2 : 1.3}
                      className="transition-all duration-150"
                    />
                    {/* Private Dot */}
                    <circle
                      cx={cx}
                      cy={privY}
                      r={isActive ? 5.2 : 3.4}
                      fill={PRIV_COLOR}
                      stroke="white"
                      strokeWidth={isActive ? 2 : 1.3}
                      className="transition-all duration-150"
                    />

                    {/* Value Labels positioned strictly away from midline crossing */}
                    <text
                      x={cx}
                      y={privLabelY}
                      textAnchor="middle"
                      className={`font-mono tabular-nums pointer-events-none ${
                        isActive
                          ? 'fill-blue-700 dark:fill-blue-300 text-[10px] font-bold'
                          : 'fill-blue-600/85 dark:fill-blue-400/85 text-[9px] font-semibold'
                      }`}
                    >
                      {pt.privateSharePct.toFixed(1)}
                    </text>
                    <text
                      x={cx}
                      y={nonPrivLabelY}
                      textAnchor="middle"
                      className={`font-mono tabular-nums pointer-events-none ${
                        isActive
                          ? 'fill-amber-700 dark:fill-amber-300 text-[10px] font-bold'
                          : 'fill-amber-600/85 dark:fill-amber-400/85 text-[9px] font-semibold'
                      }`}
                    >
                      {pt.nonPrivateSharePct.toFixed(1)}
                    </text>

                    {/* X-axis Year + Partial-year cumulative months badge */}
                    <text
                      x={cx}
                      y={PAD_T + PLOT_H + 16}
                      textAnchor="middle"
                      className={`text-[10.5px] font-mono tabular-nums ${
                        isActive
                          ? 'fill-neutral-950 dark:fill-white font-bold'
                          : 'fill-neutral-700 dark:fill-neutral-300 font-medium'
                      }`}
                    >
                      {pt.year}
                    </text>
                    {pt.isPartial && (
                      <text
                        x={cx}
                        y={PAD_T + PLOT_H + 29}
                        textAnchor="middle"
                        className="fill-sky-600 dark:fill-sky-400 text-[8.8px] font-semibold tabular-nums"
                      >
                        {pt.periodTagZh}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Compact Scrollable Data Table */}
          <div className="shrink-0 overflow-x-auto rounded-xl border border-black/[0.06] dark:border-white/[0.08]">
            <table className="w-full min-w-[480px] text-[10.5px] sm:text-[11px] font-mono tabular-nums border-collapse">
              <thead>
                <tr className="bg-black/[0.03] dark:bg-white/[0.06] text-neutral-600 dark:text-neutral-300 font-sans">
                  <th className="py-1 px-2 text-start font-semibold">
                    {isZh ? '统计期' : 'Period'}
                  </th>
                  {points.map((pt) => (
                    <th
                      key={pt.year}
                      onClick={() => setHoveredYear(pt.year)}
                      className={`py-1 px-1 text-center font-semibold cursor-pointer whitespace-nowrap ${
                        activePt.year === pt.year ? 'text-blue-600 dark:text-blue-400' : ''
                      }`}
                    >
                      {pt.year}
                      {pt.isPartial ? `(${pt.periodTagZh})` : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-black/[0.05] dark:border-white/[0.06]">
                  <td className="py-1 px-2 font-sans font-semibold text-blue-700 dark:text-blue-300 whitespace-nowrap">
                    {isZh ? '民间%' : 'Priv%'}
                  </td>
                  {points.map((pt) => (
                    <td
                      key={pt.year}
                      className={`py-1 px-1 text-center ${
                        activePt.year === pt.year
                          ? 'font-bold text-blue-700 dark:text-blue-300 bg-blue-500/10'
                          : 'text-neutral-800 dark:text-neutral-200'
                      }`}
                    >
                      {pt.privateSharePct.toFixed(1)}
                    </td>
                  ))}
                </tr>
                <tr className="border-t border-black/[0.05] dark:border-white/[0.06]">
                  <td className="py-1 px-2 font-sans font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                    {isZh ? '非民间%' : 'Non%'}
                  </td>
                  {points.map((pt) => (
                    <td
                      key={pt.year}
                      className={`py-1 px-1 text-center ${
                        activePt.year === pt.year
                          ? 'font-bold text-amber-700 dark:text-amber-300 bg-amber-500/10'
                          : 'text-neutral-800 dark:text-neutral-200'
                      }`}
                    >
                      {pt.nonPrivateSharePct.toFixed(1)}
                    </td>
                  ))}
                </tr>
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
