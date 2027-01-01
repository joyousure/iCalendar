import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Language } from '../types/calendar';
import {
  BANK_NIM_QUARTERLY_SERIES,
  BANK_NIM_TYPE_BREAKDOWN_LATEST,
  BANK_NIM_TYPE_PERIOD,
  BankNimQuarterPoint,
  getBankNimAnnualSeries,
} from '../utils/bankNimAndLprData';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface BankNimModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

type NimViewMode = 'quarterly' | 'annual';

const NIM_LINE_COLOR = '#007AFF';

function fmtBps(deltaPct: number): string {
  const bps = Math.round(deltaPct * 100);
  if (bps === 0) return '0bp';
  return `${bps > 0 ? '+' : ''}${bps}bp`;
}

export const BankNimModal: React.FC<BankNimModalProps> = ({ open, language, onClose }) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [viewMode, setViewMode] = useState<NimViewMode>('quarterly');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'bank-nim-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(null);
  }, [open, viewMode]);

  const series: BankNimQuarterPoint[] = useMemo(() => {
    return viewMode === 'quarterly' ? BANK_NIM_QUARTERLY_SERIES : getBankNimAnnualSeries();
  }, [viewMode]);

  const allQuarterly = BANK_NIM_QUARTERLY_SERIES;
  const latest = allQuarterly[allQuarterly.length - 1];
  const prevQ = allQuarterly[allQuarterly.length - 2];
  const qoqDelta = latest.nimPct - prevQ.nimPct;

  const stats = useMemo(() => {
    let high = allQuarterly[0];
    let low = allQuarterly[0];
    for (const pt of allQuarterly) {
      if (pt.nimPct > high.nimPct) high = pt;
      if (pt.nimPct < low.nimPct) low = pt;
    }
    const y2021q4 = allQuarterly.find((p) => p.period === '2021Q4') ?? allQuarterly[0];
    const diffVs2021 = latest.nimPct - y2021q4.nimPct;
    return { high, low, diffVs2021 };
  }, [allQuarterly, latest.nimPct]);

  const getSignedTextClass = (val: number) => {
    if (val > 0) return palette.up.textClass;
    if (val < 0) return palette.down.textClass;
    return palette.flatTextClass;
  };

  // Chart geometry
  const W = 640;
  const H = 250;
  const padL = 44;
  const padR = 18;
  const padT = 22;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const yMin = 1.25;
  const yMax = 2.45;
  const yTicks = [1.4, 1.6, 1.8, 2.0, 2.2, 2.4];

  const xOf = (idx: number) => {
    if (series.length <= 1) return padL + innerW / 2;
    return padL + (idx / (series.length - 1)) * innerW;
  };
  const yOf = (val: number) => padT + ((yMax - val) / (yMax - yMin)) * innerH;

  const linePath = useMemo(() => {
    return series
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${xOf(idx).toFixed(1)},${yOf(pt.nimPct).toFixed(1)}`)
      .join(' ');
  }, [series]);

  const areaPath = useMemo(() => {
    if (series.length === 0) return '';
    const baseY = padT + innerH;
    return `${linePath} L${xOf(series.length - 1).toFixed(1)},${baseY.toFixed(1)} L${xOf(0).toFixed(1)},${baseY.toFixed(1)} Z`;
  }, [linePath, series.length]);

  const xTicks = useMemo(() => {
    if (viewMode === 'annual') {
      return series.map((pt, idx) => ({ idx, label: String(pt.year) }));
    }
    const ticks: Array<{ idx: number; label: string }> = [];
    series.forEach((pt, idx) => {
      if (pt.quarter === 1 && pt.year % 2 === 0) {
        ticks.push({ idx, label: String(pt.year) });
      }
    });
    const lastIdx = series.length - 1;
    if (ticks.length === 0 || lastIdx - ticks[ticks.length - 1].idx >= 3) {
      ticks.push({ idx: lastIdx, label: series[lastIdx].shortLabel });
    }
    return ticks;
  }, [series, viewMode]);

  const milestones = useMemo(() => {
    if (viewMode !== 'quarterly') return [];
    return series
      .map((pt, idx) => ({ pt, idx }))
      .filter((item) => Boolean(item.pt.milestoneZh));
  }, [series, viewMode]);

  const focusedIdx = activeIdx !== null ? activeIdx : series.length - 1;
  const focusedPt = series[focusedIdx] ?? latest;
  const focusedPrev = focusedIdx > 0 ? series[focusedIdx - 1] : null;
  const focusedDelta = focusedPrev ? focusedPt.nimPct - focusedPrev.nimPct : 0;

  const updatePointerIdx = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg || series.length === 0) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const vbX = ((clientX - rect.left) / rect.width) * W;
      const rawIdx = Math.round(((vbX - padL) / innerW) * (series.length - 1));
      const clamped = Math.max(0, Math.min(series.length - 1, rawIdx));
      setActiveIdx(clamped);
    },
    [series.length]
  );

  if (!open) return null;

  const title = isTw ? '商業銀行淨息差' : isZh ? '商业银行净息差' : 'Commercial Bank NIM';
  const subtitle = isTw
    ? `2016年至今 · 最新 ${latest.labelZh.replace('季度', '季度')}`
    : isZh
    ? `2016年至今 · 最新 ${latest.labelZh}`
    : `2016–Present · Latest ${latest.period}`;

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
        className="econ-modal-cq w-full max-w-[780px] landscape:my-0 landscape:max-w-[min(96vw,1240px)] max-h-[94dvh] sm:max-h-[88vh] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col gap-1.5 sm:gap-2 landscape:gap-1.5 lg:landscape:gap-2 rounded-[22px] sm:rounded-[28px] bg-[#F5F5F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#09090B]/96 backdrop-blur-2xl border border-black/[0.08] dark:border-white/[0.1] shadow-[0_24px_60px_rgba(0,0,0,0.28)] p-3 sm:p-3.5 landscape:p-2.5 lg:landscape:p-3.5 overflow-y-auto landscape:overflow-hidden overscroll-contain animate-modal-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-0.5 [@media(max-height:540px)]:pb-0.5">
          <div className="min-w-0">
            <h3 className="econ-modal-title text-[15px] sm:text-[17px] [@media(max-height:540px)]:text-[13.5px] font-bold tracking-tight text-neutral-900 dark:text-neutral-50 truncate leading-tight">
              {title}
            </h3>
            <div className="flex items-center gap-1.5 text-[10.5px] sm:text-xs [@media(max-height:540px)]:text-[9.5px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5 landscape:hidden">
              <span>{subtitle}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">
                {isTw ? '國家金融監管總局' : isZh ? '国家金融监管总局' : 'NFRA'}
              </span>
            </div>
          </div>
          <CircleCloseButton onClick={handleClose} dataBack ariaLabel={isZh ? '关闭' : 'Close'} />
        </div>

        {/* View Toggle */}
        <div className="shrink-0 grid grid-cols-2 gap-0.5 p-1 [@media(max-height:540px)]:h-7 [@media(max-height:540px)]:p-0.5 items-center rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09]">
          {(
            [
              { id: 'quarterly' as const, label: isTw ? '季度走勢（2016Q1–最新）' : isZh ? '季度走势（2016Q1–最新）' : 'Quarterly (2016Q1–Now)' },
              { id: 'annual' as const, label: isTw ? '年度年末（2016–2026）' : isZh ? '年度年末（2016–2026）' : 'Annual (2016–2026)' },
            ]
          ).map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`py-1 sm:py-1.5 [@media(max-height:540px)]:py-0 [@media(max-height:540px)]:h-full [@media(max-height:540px)]:flex [@media(max-height:540px)]:items-center [@media(max-height:540px)]:justify-center rounded-full text-[11px] sm:text-xs transition-all cursor-pointer whitespace-nowrap truncate ${
                  active
                    ? 'bg-white dark:bg-[#3A3A3C] text-[#1D1D1F] dark:text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-white font-medium'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body Grid: Stacked on portrait, 7:5 dual-column on landscape */}
        <div className="flex flex-col gap-1.5 sm:gap-2 landscape:flex-1 landscape:min-h-0 landscape:grid landscape:grid-cols-12 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch landscape:overflow-hidden">
        <div className="flex flex-col gap-1.5 sm:gap-2 landscape:col-span-7 landscape:h-full landscape:min-h-0 landscape:flex landscape:flex-col landscape:overflow-hidden">
        {/* KPI Strip (portrait: above chart; landscape: moved into right col-span-5 panel) */}
        <div className="shrink-0 grid grid-cols-4 gap-1.5 [@media(max-height:540px)]:gap-1 tabular-nums landscape:hidden">
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '最新淨息差' : isZh ? '最新净息差' : 'Latest NIM'}
            </div>
            <div className="text-[13.5px] sm:text-base [@media(max-height:540px)]:text-xs font-extrabold text-[#007AFF] dark:text-[#0A84FF] leading-tight mt-0.5">
              {latest.nimPct.toFixed(2)}%
            </div>
            <div className={`text-[9.5px] font-semibold leading-tight ${getSignedTextClass(qoqDelta)}`}>
              {isZh ? '环比 ' : 'QoQ '}
              {fmtBps(qoqDelta)}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '2016至今高點' : isZh ? '2016至今高点' : '2016+ High'}
            </div>
            <div className="text-[13.5px] sm:text-base [@media(max-height:540px)]:text-xs font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight mt-0.5">
              {stats.high.nimPct.toFixed(2)}%
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate leading-tight">
              {stats.high.period}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '區間低點' : isZh ? '区间低点' : 'Period Low'}
            </div>
            <div className="text-[13.5px] sm:text-base [@media(max-height:540px)]:text-xs font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight mt-0.5">
              {stats.low.nimPct.toFixed(2)}%
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate leading-tight">
              {stats.low.period}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '較2021末' : isZh ? '较2021末' : 'vs 2021Q4'}
            </div>
            <div className={`text-[13.5px] sm:text-base [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5 ${getSignedTextClass(stats.diffVs2021)}`}>
              {fmtBps(stats.diffVs2021)}
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate leading-tight">
              {isZh ? '累计收窄' : 'Cum. shift'}
            </div>
          </div>
        </div>

        {/* Chart Card */}
        <div className="rounded-2xl bg-white/90 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2.5 sm:p-3.5 [@media(max-height:540px)]:p-2 landscape:flex-1 landscape:min-h-0 landscape:flex landscape:flex-col landscape:overflow-hidden">
          {/* Interactive focused readout */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs [@media(max-height:540px)]:text-[10.5px] tabular-nums mb-1">
            <span className="font-bold text-neutral-900 dark:text-neutral-50">
              {viewMode === 'annual' ? `${focusedPt.year}年 (${focusedPt.shortLabel})` : focusedPt.labelZh}
            </span>
            <div className="flex items-center gap-3 font-bold">
              <span className="text-[#007AFF] dark:text-[#64D2FF]">
                {isTw ? '淨息差' : isZh ? '净息差' : 'NIM'} {focusedPt.nimPct.toFixed(2)}%
              </span>
              {focusedPrev && (
                <span className={getSignedTextClass(focusedDelta)}>
                  {viewMode === 'annual'
                    ? isZh ? '较上年 ' : 'YoY '
                    : isZh ? '较上季 ' : 'QoQ '}
                  {fmtBps(focusedDelta)}
                </span>
              )}
            </div>
          </div>

          <div className="econ-chart-cq landscape:flex-1 landscape:min-h-0 landscape:flex landscape:items-center landscape:justify-center landscape:overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full portrait:h-[155px] portrait:sm:h-[212px] landscape:h-full landscape:max-h-full touch-none select-none portrait:overflow-visible landscape:overflow-hidden"
            onPointerMove={(e) => updatePointerIdx(e.clientX)}
            onPointerDown={(e) => updatePointerIdx(e.clientX)}
            onPointerLeave={() => setActiveIdx(null)}
          >
            <defs>
              <linearGradient id="bankNimAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={NIM_LINE_COLOR} stopOpacity="0.28" />
                <stop offset="100%" stopColor={NIM_LINE_COLOR} stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Y Grid & Labels */}
            {yTicks.map((tv) => {
              const y = yOf(tv);
              const isThreshold = tv === 2.0;
              return (
                <g key={tv}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={y}
                    y2={y}
                    stroke={isThreshold ? '#EF4444' : 'currentColor'}
                    strokeOpacity={isThreshold ? 0.38 : 0.08}
                    strokeWidth={isThreshold ? 1.15 : 1}
                    strokeDasharray={isThreshold ? '5 4' : undefined}
                  />
                  <text
                    x={padL - 7}
                    y={y + 3.5}
                    textAnchor="end"
                    className={`text-[10px] font-mono tabular-nums ${
                      isThreshold ? 'fill-rose-500/80 font-bold' : 'fill-neutral-400 dark:fill-neutral-500'
                    }`}
                  >
                    {tv.toFixed(1)}%
                  </text>
                </g>
              );
            })}

            {/* Threshold tag */}
            <text
              x={padL + 6}
              y={yOf(2.0) - 5}
              className="text-[9.5px] font-semibold fill-rose-500/80"
            >
              {isTw ? '2.0% 關注線' : isZh ? '2.0% 关键参考线' : '2.0% Ref'}
            </text>

            {/* X Ticks */}
            {xTicks.map((tk) => (
              <text
                key={`${tk.idx}-${tk.label}`}
                x={xOf(tk.idx)}
                y={H - 12}
                textAnchor="middle"
                className="text-[10px] font-mono fill-neutral-500 dark:fill-neutral-400"
              >
                {tk.label}
              </text>
            ))}

            {/* Area & Line */}
            <path d={areaPath} fill="url(#bankNimAreaGrad)" />
            <path
              d={linePath}
              fill="none"
              stroke={NIM_LINE_COLOR}
              strokeWidth={2.4}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Milestone Markers (quarterly view) */}
            {milestones.map(({ pt, idx }) => {
              const cx = xOf(idx);
              const cy = yOf(pt.nimPct);
              const isLow = pt.period === '2026Q1';
              const isRebound = pt.period === '2026Q2';
              const label = isTw ? pt.milestoneTw : isZh ? pt.milestoneZh : pt.milestoneEn;
              const dy = isLow ? 22 : isRebound ? -16 : -14;
              const anchor = isRebound ? 'end' : isLow ? 'end' : 'start';
              return (
                <g key={pt.period}>
                  <circle cx={cx} cy={cy} r={3.5} fill={NIM_LINE_COLOR} stroke="#fff" strokeWidth={1.3} />
                  <text
                    x={cx + (anchor === 'end' ? -2 : 4)}
                    y={cy + dy}
                    textAnchor={anchor}
                    className="text-[9.5px] font-bold fill-[#007AFF] dark:fill-[#64D2FF]"
                  >
                    {label}
                  </text>
                </g>
              );
            })}

            {/* Annual dots */}
            {viewMode === 'annual' &&
              series.map((pt, idx) => (
                <circle
                  key={pt.period}
                  cx={xOf(idx)}
                  cy={yOf(pt.nimPct)}
                  r={idx === focusedIdx ? 4.8 : 3.2}
                  fill={NIM_LINE_COLOR}
                  stroke="#fff"
                  strokeWidth={1.4}
                />
              ))}

            {/* Active Scrub Cursor */}
            <line
              x1={xOf(focusedIdx)}
              x2={xOf(focusedIdx)}
              y1={padT}
              y2={padT + innerH}
              stroke={NIM_LINE_COLOR}
              strokeOpacity={0.45}
              strokeWidth={1.1}
              strokeDasharray="3 3"
            />
            <circle
              cx={xOf(focusedIdx)}
              cy={yOf(focusedPt.nimPct)}
              r={5.2}
              fill={NIM_LINE_COLOR}
              stroke="#fff"
              strokeWidth={2}
            />
          </svg>
          </div>
        </div>
        </div>

        {/* Right 5 Cols on landscape: KPI 2x2 Grid + Bank-Type Breakdown Strip + Source Note */}
        <div className="flex flex-col gap-1.5 sm:gap-2 landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1">
        {/* Landscape-only subtitle & source */}
        <div className="hidden landscape:flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-neutral-600 dark:text-neutral-300 pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
          <span className="font-semibold text-neutral-800 dark:text-neutral-100">{subtitle}</span>
          <span aria-hidden="true">·</span>
          <span>{isTw ? '國家金融監管總局' : isZh ? '国家金融监管总局' : 'NFRA'}</span>
        </div>
        {/* Landscape KPI 2x2 Grid */}
        <div className="hidden landscape:grid shrink-0 grid-cols-2 gap-1.5 tabular-nums">
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '最新淨息差' : isZh ? '最新净息差' : 'Latest NIM'}
            </div>
            <div className="flex items-baseline justify-between gap-1 mt-0.5">
              <span className="text-sm font-extrabold text-[#007AFF] dark:text-[#0A84FF] leading-tight">
                {latest.nimPct.toFixed(2)}%
              </span>
              <span className={`text-[9.5px] font-semibold truncate ${getSignedTextClass(qoqDelta)}`}>
                {fmtBps(qoqDelta)}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '較2021末' : isZh ? '较2021末' : 'vs 2021Q4'}
            </div>
            <div className="flex items-baseline justify-between gap-1 mt-0.5">
              <span className={`text-sm font-extrabold leading-tight ${getSignedTextClass(stats.diffVs2021)}`}>
                {fmtBps(stats.diffVs2021)}
              </span>
              <span className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {isZh ? '累计' : 'Cum.'}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '2016至今高點' : isZh ? '2016至今高点' : '2016+ High'}
            </div>
            <div className="flex items-baseline justify-between gap-1 mt-0.5">
              <span className="text-sm font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight">
                {stats.high.nimPct.toFixed(2)}%
              </span>
              <span className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {stats.high.period}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '區間低點' : isZh ? '区间低点' : 'Period Low'}
            </div>
            <div className="flex items-baseline justify-between gap-1 mt-0.5">
              <span className="text-sm font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight">
                {stats.low.nimPct.toFixed(2)}%
              </span>
              <span className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                {stats.low.period}
              </span>
            </div>
          </div>
        </div>
        {/* Bank-Type Breakdown Strip (2026Q3 NFRA) */}
        <div className="shrink-0 rounded-2xl bg-white/85 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2.5">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11.5px] sm:text-xs font-bold text-neutral-800 dark:text-neutral-100">
              {isTw ? '各類型商業銀行淨息差' : isZh ? '各类型商业银行净息差' : 'NIM by Bank Category'}
            </span>
            <span className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
              {isTw ? BANK_NIM_TYPE_PERIOD.tw : isZh ? BANK_NIM_TYPE_PERIOD.zh : BANK_NIM_TYPE_PERIOD.en}
            </span>
          </div>
          <div className="space-y-1 tabular-nums">
            {BANK_NIM_TYPE_BREAKDOWN_LATEST.map((item) => {
              const barPct = Math.max(12, Math.min(100, ((item.nimPct - 1.0) / 0.75) * 100));
              const qoq = item.nimPct - item.prevNimPct;
              return (
                <div key={item.id} className="grid grid-cols-[96px_1fr_84px] sm:grid-cols-[112px_1fr_92px] landscape:grid-cols-[88px_1fr_76px] items-center gap-2 text-[11px]">
                  <span
                    className={`truncate ${
                      item.id === 'all'
                        ? 'font-bold text-[#007AFF] dark:text-[#64D2FF]'
                        : 'font-medium text-neutral-700 dark:text-neutral-300'
                    }`}
                  >
                    {isTw ? item.nameTw : isZh ? item.nameZh : item.nameEn}
                  </span>
                  <div className="h-2 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${barPct.toFixed(1)}%`, backgroundColor: item.id === 'all' ? '#007AFF' : item.color }}
                    />
                  </div>
                  <div className="flex items-center justify-end gap-1.5 font-mono">
                    <span className="font-bold text-neutral-900 dark:text-neutral-50">
                      {item.nimPct.toFixed(2)}%
                    </span>
                    <span
                      className={`text-[9.5px] font-semibold w-8 text-right ${
                        qoq === 0 ? 'text-neutral-400' : getSignedTextClass(qoq)
                      }`}
                    >
                      {qoq === 0 ? '持平' : fmtBps(qoq)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Source Note */}
        <div className="shrink-0 text-[10px] text-neutral-500 dark:text-neutral-400 px-1 flex flex-wrap items-center justify-between gap-1">
          <span>
            {isTw
              ? '來源：國家金融監督管理總局（原銀保監會）商業銀行主要監管指標'
              : isZh
              ? '来源：国家金融监督管理总局（原银保监会）商业银行主要监管指标'
              : 'Source: NFRA Commercial Bank Supervisory Indicators'}
          </span>
          <span className="font-mono">{isZh ? '单位：%' : 'Unit: %'}</span>
        </div>
        </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
