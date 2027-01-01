import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Language } from '../types/calendar';
import {
  COLLEGE_GRADUATES_OVERVIEW_NOTE,
  COLLEGE_GRADUATES_SERIES,
  GRADUATE_PHASES,
  GRADUATE_PHASE_MAP,
  GraduatePhaseId,
} from '../utils/collegeGraduatesData';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface CollegeGraduatesModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

const ACTUAL_STROKE = '#0EA5E9';
const FORECAST_STROKE = '#6366F1';
const PEAK_YEAR = 2038;

function fmtWan(val: number, isZh: boolean): string {
  return isZh ? `${val.toLocaleString('zh-CN')}万` : `${(val / 100).toFixed(2)}M`;
}

function fmtSignedWan(delta: number, isZh: boolean): string {
  const sign = delta > 0 ? '+' : '';
  return isZh ? `${sign}${delta.toLocaleString('zh-CN')}万` : `${sign}${(delta / 100).toFixed(2)}M`;
}

export const CollegeGraduatesModal: React.FC<CollegeGraduatesModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const series = COLLEGE_GRADUATES_SERIES;
  const count = series.length;
  const defaultIdx = useMemo(() => {
    const idx2026 = series.findIndex((p) => p.year === 2026);
    return idx2026 >= 0 ? idx2026 : 0;
  }, [series]);

  const [activeIdx, setActiveIdx] = useState<number>(defaultIdx);
  const [selectedPhaseId, setSelectedPhaseId] = useState<GraduatePhaseId | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isDraggingRef = useRef(false);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'college-graduates-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(defaultIdx);
    setSelectedPhaseId(null);
  }, [open, defaultIdx]);

  const getSignedTextClass = (val: number) => {
    if (val > 0) return palette.up.textClass;
    if (val < 0) return palette.down.textClass;
    return palette.flatTextClass;
  };

  // Chart geometry
  const W = 680;
  const H = 262;
  const padL = 48;
  const padR = 20;
  const padT = 26;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const yMin = 650;
  const yMax = 1650;
  const yTicks = [800, 1000, 1200, 1400, 1600];

  const xOf = (idx: number) => {
    if (count <= 1) return padL + innerW / 2;
    return padL + (idx / (count - 1)) * innerW;
  };
  const yOf = (val: number) => padT + ((yMax - val) / (yMax - yMin)) * innerH;

  const actualSplitIdx = useMemo(() => {
    let last = 0;
    series.forEach((p, i) => {
      if (p.isActual) last = i;
    });
    return last;
  }, [series]);

  const actualPath = useMemo(
    () =>
      series
        .slice(0, actualSplitIdx + 1)
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.graduatesWan).toFixed(1)}`)
        .join(' '),
    [series, actualSplitIdx]
  );

  const forecastPath = useMemo(
    () =>
      series
        .slice(actualSplitIdx)
        .map((p, offset) => {
          const i = actualSplitIdx + offset;
          return `${offset === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.graduatesWan).toFixed(1)}`;
        })
        .join(' '),
    [series, actualSplitIdx]
  );

  const fullAreaPath = useMemo(() => {
    const line = series
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.graduatesWan).toFixed(1)}`)
      .join(' ');
    const baseY = padT + innerH;
    return `${line} L${xOf(count - 1).toFixed(1)},${baseY.toFixed(1)} L${xOf(0).toFixed(1)},${baseY.toFixed(1)} Z`;
  }, [series, count]);

  const xTicks = useMemo(() => {
    const targetYears = [2016, 2022, 2026, 2032, 2038, 2042, 2046, 2050];
    return series
      .map((p, idx) => ({ idx, year: p.year }))
      .filter((item) => targetYears.includes(item.year));
  }, [series]);

  const peakPt = useMemo(
    () => series.reduce((best, p) => (p.graduatesWan > best.graduatesWan ? p : best), series[0]),
    [series]
  );
  const peakIdx = useMemo(() => series.findIndex((p) => p.year === PEAK_YEAR), [series]);

  const handlePointer = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg || count <= 1) return;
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
      const rawIdx = Math.round(((svgX - padL) / innerW) * (count - 1));
      const clamped = Math.max(0, Math.min(count - 1, rawIdx));
      setActiveIdx(clamped);
      setSelectedPhaseId(null);
    },
    [count]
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

  const focusedPt = series[activeIdx] ?? series[defaultIdx];
  const prevPt = activeIdx > 0 ? series[activeIdx - 1] : null;
  const yoyDelta = prevPt ? focusedPt.graduatesWan - prevPt.graduatesWan : 0;
  const yoyPct = prevPt && prevPt.graduatesWan > 0 ? (yoyDelta / prevPt.graduatesWan) * 100 : 0;
  const focusedPhase = GRADUATE_PHASE_MAP[focusedPt.phaseId];
  const vsPeak = focusedPt.graduatesWan - peakPt.graduatesWan;
  const activePhaseForHighlight = selectedPhaseId ?? focusedPt.phaseId;

  const title = isTw
    ? '高校畢業生規模趨勢與拐點（2016–2050）'
    : isZh
    ? '高校毕业生规模趋势与拐点（2016–2050）'
    : 'College Graduates Trend & Inflections (2016–2050)';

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
        className="econ-modal-cq w-full max-w-[820px] landscape:my-0 landscape:max-w-[min(96vw,1240px)] max-h-[93vh] sm:max-h-[90vh] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col gap-2 landscape:gap-1.5 lg:landscape:gap-2 rounded-[24px] sm:rounded-[28px] bg-[#F5F5F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#09090B]/96 backdrop-blur-2xl border border-black/[0.08] dark:border-white/[0.1] shadow-[0_24px_60px_rgba(0,0,0,0.28)] p-3 sm:p-4 landscape:p-2.5 lg:landscape:p-3.5 overflow-y-auto landscape:overflow-hidden overscroll-contain animate-modal-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-0.5 [@media(max-height:540px)]:pb-0.5">
          <div className="min-w-0">
            <h3 className="econ-modal-title text-[15px] sm:text-[17px] [@media(max-height:540px)]:text-[13.5px] font-bold tracking-tight text-neutral-900 dark:text-neutral-50 truncate">
              {title}
            </h3>
            <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] sm:text-xs [@media(max-height:540px)]:text-[9.5px] text-neutral-500 dark:text-neutral-400 mt-0.5 landscape:hidden">
              <span>{isZh ? '2016–2026 教育部实绩/预计' : '2016–2026 MOE'}</span>
              <span aria-hidden="true">·</span>
              <span>{isZh ? '2027–2050 出生人口队列推算' : '2027–2050 Cohort Model'}</span>
            </div>
          </div>
          <CircleCloseButton onClick={handleClose} dataBack ariaLabel={isZh ? '关闭' : 'Close'} />
        </div>

        {/* Dynamic KPI Strip (portrait: above chart; landscape: moved into right col-span-5 panel) */}
        <div className="shrink-0 grid grid-cols-4 gap-1.5 [@media(max-height:540px)]:gap-1 tabular-nums landscape:hidden">
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {focusedPt.year}
              {isZh ? (focusedPt.isActual ? '年 规模' : '年 推算') : focusedPt.isActual ? ' Scale' : ' Est.'}
            </div>
            <div
              className="text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5"
              style={{ color: focusedPt.isActual ? ACTUAL_STROKE : FORECAST_STROKE }}
            >
              {fmtWan(focusedPt.graduatesWan, isZh)}
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isZh ? `约${focusedPt.birthYearRef}年出生` : `${focusedPt.birthYearRef} cohort`}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '較上年增減' : isZh ? '较上年增减' : 'YoY Change'}
            </div>
            <div className={`text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5 ${prevPt ? getSignedTextClass(yoyDelta) : 'text-neutral-400'}`}>
              {prevPt ? fmtSignedWan(yoyDelta, isZh) : '--'}
            </div>
            <div className={`text-[9.5px] font-semibold truncate ${prevPt ? getSignedTextClass(yoyPct) : 'text-neutral-400'}`}>
              {prevPt ? `${yoyPct > 0 ? '+' : ''}${yoyPct.toFixed(1)}%` : isZh ? '基准首年' : 'Base'}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '歷史峰值' : isZh ? '历史峰值' : 'Peak Scale'}
            </div>
            <div className="text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold text-amber-600 dark:text-amber-400 leading-tight mt-0.5">
              {fmtWan(peakPt.graduatesWan, isZh)}
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {vsPeak === 0
                ? isZh ? `${peakPt.year}年 触顶` : `${peakPt.year} Peak`
                : isZh
                ? `较峰值 ${fmtSignedWan(vsPeak, true)}`
                : `${fmtSignedWan(vsPeak, false)}`}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '所屬階段' : isZh ? '所属阶段' : 'Cycle Phase'}
            </div>
            <div
              className="text-[13px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5 truncate"
              style={{ color: focusedPhase.accentHex }}
            >
              {isTw ? focusedPhase.labelTw : isZh ? focusedPhase.labelZh : focusedPhase.labelEn}
            </div>
            <div className="text-[9.5px] font-mono font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {focusedPhase.rangeLabel}
            </div>
          </div>
        </div>

        <div className="contents landscape:flex-1 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch landscape:overflow-hidden">
        {/* Interactive Chart Card */}
        <div className="rounded-2xl bg-white/90 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2.5 sm:p-3.5 [@media(max-height:540px)]:p-2 landscape:col-span-7 landscape:min-h-0 landscape:h-full landscape:flex landscape:flex-col landscape:overflow-hidden">
          {/* Dynamic scrubbing readout + legend */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs [@media(max-height:540px)]:text-[10.5px] tabular-nums mb-1.5 [@media(max-height:540px)]:mb-1">
            <div className="flex items-center gap-2 font-bold">
              <span className="text-neutral-900 dark:text-neutral-50">
                {focusedPt.year}
                {isZh ? '年' : ''}
              </span>
              <span
                className="text-[10px] font-bold px-1.5 py-0.5 rounded-md"
                style={{
                  color: focusedPhase.accentHex,
                  backgroundColor: `${focusedPhase.accentHex}18`,
                }}
              >
                {isTw ? focusedPhase.labelTw : isZh ? focusedPhase.labelZh : focusedPhase.labelEn}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] font-medium text-neutral-600 dark:text-neutral-300">
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-[2.5px] rounded-full" style={{ backgroundColor: ACTUAL_STROKE }} />
                {isZh ? '官方实绩' : 'Actual'}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-0 border-t-2 border-dashed" style={{ borderColor: FORECAST_STROKE }} />
                {isZh ? '人口推算' : 'Projected'}
              </span>
            </div>
          </div>

          <div className="econ-chart-cq landscape:flex-1 landscape:min-h-0 landscape:flex landscape:items-center landscape:justify-center landscape:overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full portrait:h-[200px] portrait:sm:h-[235px] landscape:h-full landscape:max-h-full touch-none select-none portrait:overflow-visible landscape:overflow-hidden cursor-crosshair"
            onPointerDown={handleSvgPointerDown}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onPointerCancel={handleSvgPointerUp}
          >
            {/* Full-canvas transparent capture rect so dragging never drops */}
            <rect x={0} y={0} width={W} height={H} fill="transparent" />

            <defs>
              <linearGradient id="gradScaleArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={FORECAST_STROKE} stopOpacity="0.16" />
                <stop offset="100%" stopColor={FORECAST_STROKE} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Shaded Phase Bands */}
            {GRADUATE_PHASES.map((ph) => {
              const sIdx = series.findIndex((p) => p.year === ph.startYear);
              const eIdx = series.findIndex((p) => p.year === ph.endYear);
              if (sIdx < 0 || eIdx < 0) return null;
              const x0 = xOf(sIdx);
              const x1 = xOf(eIdx);
              const isActive = activePhaseForHighlight === ph.id;
              return (
                <g key={ph.id}>
                  <rect
                    x={x0}
                    y={padT}
                    width={Math.max(4, x1 - x0)}
                    height={innerH}
                    fill={ph.accentHex}
                    fillOpacity={isActive ? ph.bandLightOpacity + 0.06 : ph.bandLightOpacity * 0.45}
                  />
                  <text
                    x={(x0 + x1) / 2}
                    y={padT + 12}
                    textAnchor="middle"
                    fill={ph.accentHex}
                    fillOpacity={isActive ? 0.95 : 0.65}
                    className="text-[9.5px] font-bold"
                  >
                    {isTw ? ph.labelTw : isZh ? ph.labelZh : ph.labelEn}
                  </text>
                </g>
              );
            })}

            {/* Y Grid */}
            {yTicks.map((tv) => {
              const y = yOf(tv);
              return (
                <g key={tv}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={tv === 1000 ? 0.16 : 0.08}
                    strokeDasharray={tv === 1000 ? '4 4' : undefined}
                    strokeWidth={1}
                  />
                  <text
                    x={padL - 7}
                    y={y + 3.5}
                    textAnchor="end"
                    className="text-[10px] font-mono fill-neutral-500 dark:fill-neutral-400"
                  >
                    {isZh ? `${tv}` : `${(tv / 100).toFixed(0)}M`}
                  </text>
                </g>
              );
            })}

            {/* Actual / Projected divider */}
            <line
              x1={xOf(actualSplitIdx)}
              x2={xOf(actualSplitIdx)}
              y1={padT}
              y2={padT + innerH}
              stroke="currentColor"
              strokeOpacity={0.22}
              strokeDasharray="3 3"
              strokeWidth={1}
            />

            {/* Soft Area + Actual Solid Line + Projected Dashed Line */}
            <path d={fullAreaPath} fill="url(#gradScaleArea)" />
            <path
              d={actualPath}
              fill="none"
              stroke={ACTUAL_STROKE}
              strokeWidth={2.7}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={forecastPath}
              fill="none"
              stroke={FORECAST_STROKE}
              strokeWidth={2.5}
              strokeDasharray="5 3.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* Key Inflection Peak Dot (2038) */}
            {peakIdx >= 0 && (
              <g>
                <circle
                  cx={xOf(peakIdx)}
                  cy={yOf(peakPt.graduatesWan)}
                  r={4}
                  fill="#D97706"
                  stroke="#fff"
                  strokeWidth={1.4}
                />
                <text
                  x={xOf(peakIdx)}
                  y={yOf(peakPt.graduatesWan) - 10}
                  textAnchor="middle"
                  className="text-[10px] font-bold fill-amber-700 dark:fill-amber-300"
                >
                  {isZh ? `峰值 ${peakPt.graduatesWan}万` : `Peak 15.45M`}
                </text>
              </g>
            )}

            {/* Active Scrub Vertical Cursor */}
            <line
              x1={xOf(activeIdx)}
              x2={xOf(activeIdx)}
              y1={padT}
              y2={padT + innerH}
              stroke={focusedPhase.accentHex}
              strokeOpacity={0.55}
              strokeWidth={1.25}
              strokeDasharray="3 3"
            />
            <circle
              cx={xOf(activeIdx)}
              cy={yOf(focusedPt.graduatesWan)}
              r={5.4}
              fill={focusedPt.isActual ? ACTUAL_STROKE : FORECAST_STROKE}
              stroke="#fff"
              strokeWidth={2}
            />

            {/* X Ticks */}
            {xTicks.map((tk) => (
              <text
                key={tk.year}
                x={xOf(tk.idx)}
                y={H - 11}
                textAnchor="middle"
                className={`text-[10px] font-mono ${
                  tk.year === focusedPt.year
                    ? 'fill-neutral-900 dark:fill-neutral-50 font-bold'
                    : 'fill-neutral-500 dark:fill-neutral-400'
                }`}
              >
                {tk.year}
              </text>
            ))}
          </svg>
          </div>
        </div>

        <div className="contents landscape:flex landscape:flex-col landscape:gap-2 landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1">
        {/* Landscape-only subtitle & range */}
        <div className="hidden landscape:flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-neutral-600 dark:text-neutral-300 pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
          <span className="font-semibold text-neutral-800 dark:text-neutral-100">{isZh ? '2016–2026 教育部实绩/预计' : '2016–2026 MOE'}</span>
          <span aria-hidden="true">·</span>
          <span>{isZh ? '2027–2050 出生人口队列推算' : '2027–2050 Cohort Model'}</span>
        </div>
        {/* Landscape Dynamic 2x2 KPI Grid */}
        <div className="hidden landscape:grid shrink-0 grid-cols-2 gap-1.5 tabular-nums">
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {focusedPt.year}
              {isZh ? (focusedPt.isActual ? '年 规模' : '年 推算') : focusedPt.isActual ? ' Scale' : ' Est.'}
            </div>
            <div
              className="text-sm font-extrabold leading-tight mt-0.5 truncate"
              style={{ color: focusedPt.isActual ? ACTUAL_STROKE : FORECAST_STROKE }}
            >
              {fmtWan(focusedPt.graduatesWan, isZh)}
            </div>
            <div className="text-[9px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isZh ? `约${focusedPt.birthYearRef}年出生` : `${focusedPt.birthYearRef} cohort`}
            </div>
          </div>
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '較上年增減' : isZh ? '较上年增减' : 'YoY Change'}
            </div>
            <div className={`text-sm font-extrabold leading-tight mt-0.5 truncate ${prevPt ? getSignedTextClass(yoyDelta) : 'text-neutral-400'}`}>
              {prevPt ? fmtSignedWan(yoyDelta, isZh) : '--'}
            </div>
            <div className={`text-[9px] font-semibold truncate ${prevPt ? getSignedTextClass(yoyPct) : 'text-neutral-400'}`}>
              {prevPt ? `${yoyPct > 0 ? '+' : ''}${yoyPct.toFixed(1)}%` : isZh ? '基准首年' : 'Base'}
            </div>
          </div>
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '歷史峰值' : isZh ? '历史峰值' : 'Peak Scale'}
            </div>
            <div className="text-sm font-extrabold text-amber-600 dark:text-amber-400 leading-tight mt-0.5 truncate">
              {fmtWan(peakPt.graduatesWan, isZh)}
            </div>
            <div className="text-[9px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {vsPeak === 0
                ? isZh ? `${peakPt.year}年 触顶` : `${peakPt.year} Peak`
                : isZh
                ? `较峰值 ${fmtSignedWan(vsPeak, true)}`
                : `${fmtSignedWan(vsPeak, false)}`}
            </div>
          </div>
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '所屬階段' : isZh ? '所属阶段' : 'Cycle Phase'}
            </div>
            <div
              className="text-[13px] font-extrabold leading-tight mt-0.5 truncate"
              style={{ color: focusedPhase.accentHex }}
            >
              {isTw ? focusedPhase.labelTw : isZh ? focusedPhase.labelZh : focusedPhase.labelEn}
            </div>
            <div className="text-[9px] font-mono font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {focusedPhase.rangeLabel}
            </div>
          </div>
        </div>
        {/* Four Cycle Phase Cards (Climbing / Plateau / Retreat / Decline) */}
        <div className="shrink-0 grid grid-cols-1 sm:grid-cols-2 gap-1.5 [@media(max-height:540px)]:gap-1">
          {GRADUATE_PHASES.map((ph) => {
            const isActive = activePhaseForHighlight === ph.id;
            return (
              <button
                key={ph.id}
                type="button"
                onClick={() => {
                  const anchorIdx = series.findIndex((p) => p.year === ph.anchorYear);
                  if (anchorIdx >= 0) setActiveIdx(anchorIdx);
                  setSelectedPhaseId(ph.id);
                }}
                className={`text-left rounded-xl px-2.5 py-2 border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white dark:bg-[#2C2C2E] shadow-xs'
                    : 'bg-white/65 dark:bg-white/[0.04] hover:bg-white/90 dark:hover:bg-white/[0.07]'
                }`}
                style={{
                  borderColor: isActive ? `${ph.accentHex}70` : 'rgba(128,128,128,0.14)',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] sm:text-xs font-bold">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: ph.accentHex }}
                    />
                    <span style={{ color: ph.accentHex }}>
                      {isTw ? ph.labelTw : isZh ? ph.labelZh : ph.labelEn}
                    </span>
                  </span>
                  <span className="text-[10.5px] font-mono font-semibold text-neutral-500 dark:text-neutral-400">
                    {ph.rangeLabel}
                  </span>
                </div>
                <p className="text-[10.5px] leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {isTw ? ph.summaryTw : isZh ? ph.summaryZh : ph.summaryEn}
                </p>
              </button>
            );
          })}
        </div>

        {/* Overall Summary + Source */}
        <div className="shrink-0 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] px-2.5 py-2 text-[10.5px] leading-relaxed text-neutral-600 dark:text-neutral-300">
          <span className="font-bold text-neutral-800 dark:text-neutral-100 mr-1">
            {isTw ? '簡要總結：' : isZh ? '简要总结：' : 'Summary: '}
          </span>
          {isTw
            ? COLLEGE_GRADUATES_OVERVIEW_NOTE.tw
            : isZh
            ? COLLEGE_GRADUATES_OVERVIEW_NOTE.zh
            : COLLEGE_GRADUATES_OVERVIEW_NOTE.en}
          <div className="mt-1 text-[9.5px] text-neutral-400 dark:text-neutral-500 flex flex-wrap items-center justify-between gap-1">
            <span>
              {isZh
                ? '来源：教育部（2016–2026）；2027–2050为基于国家统计局出生人口队列与毛入学率测算'
                : 'Source: MOE (2016–2026); 2027–2050 projected from NBS birth cohorts'}
            </span>
            <span className="font-mono">{isZh ? '拖动走势图查看逐年数值 · 单位：万人' : 'Drag chart to scrub'}</span>
          </div>
        </div>
        </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
