import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  LprPricingSnapshot,
  buildLprLoanShareSeries,
  fetchLiveLprPricingSnapshot,
  findFirstLprCrossover,
  loadCachedLprPricingSnapshot,
} from '../utils/bankNimAndLprData';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface LprPricingModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

const ABOVE_COLOR = '#38A8E5'; // Sky blue matching reference chart
const BELOW_COLOR = '#D94356'; // Rose crimson matching reference chart
const LPR_STEP_COLOR = '#8A8F98'; // Neutral gray step-line matching reference
const CALLOUT_ACCENT = '#8D7BB8'; // Soft purple callout arrow/border matching reference

export const LprPricingModal: React.FC<LprPricingModalProps> = ({ open, language, onClose }) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [snapshot, setSnapshot] = useState<LprPricingSnapshot | null>(() =>
    loadCachedLprPricingSnapshot()
  );
  const [isLoading, setIsLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isDraggingRef = useRef(false);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'lpr-pricing-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const syncLiveLpr = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    try {
      const snap = await fetchLiveLprPricingSnapshot(forceRefresh);
      setSnapshot(snap);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Auto-sync live on open & visibility return (matches other macro analysis modals)
  useEffect(() => {
    if (!open) return;
    setActiveIdx(null);
    setSnapshot(loadCachedLprPricingSnapshot());
    void syncLiveLpr(true);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncLiveLpr(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [open, syncLiveLpr]);

  const { points, lastAdjust, lastShareIdx, unchangedMonths, latestLprYm } = useMemo(
    () => buildLprLoanShareSeries(snapshot),
    [snapshot]
  );
  const sharePoints = useMemo(
    () => points.slice(0, lastShareIdx + 1).filter((p) => p.aboveLprPct !== null && p.belowLprPct !== null),
    [points, lastShareIdx]
  );
  const crossover = useMemo(() => findFirstLprCrossover(points), [points]);

  const firstPt = points[0];
  const latestSharePt = points[lastShareIdx] ?? points[points.length - 1];
  const latestLprPt = points[points.length - 1];
  const focusedIdx = activeIdx !== null ? activeIdx : lastShareIdx;
  const focusedPt = points[focusedIdx] ?? latestSharePt;

  const latestBelow = latestSharePt.belowLprPct ?? 52.45;
  const latestAbove = latestSharePt.aboveLprPct ?? 39.35;
  const firstBelow = firstPt.belowLprPct ?? 15.55;
  const firstAbove = firstPt.aboveLprPct ?? 84.13;

  const spreadPct = latestBelow - latestAbove;
  const getSignedTextClass = (val: number) => {
    if (val > 0) return palette.up.textClass;
    if (val < 0) return palette.down.textClass;
    return palette.flatTextClass;
  };

  // Dynamic "last unchanged" annotation for bottom LPR panel
  const lastAdjustLabel = useMemo(() => {
    const [yStr, mStr] = lastAdjust.ym.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    if (unchangedMonths <= 0) {
      if (isTw) return `${latestLprPt.lpr1Y.toFixed(2)}%，${y}年${m}月最新調整`;
      if (isZh) return `${latestLprPt.lpr1Y.toFixed(2)}%，${y}年${m}月最新调整`;
      return `${latestLprPt.lpr1Y.toFixed(2)}%, adjusted ${y}-${String(m).padStart(2, '0')}`;
    }
    if (isTw) return `${latestLprPt.lpr1Y.toFixed(2)}%，${y}年${m}月後連續${unchangedMonths}個月未調整`;
    if (isZh) return `${latestLprPt.lpr1Y.toFixed(2)}%，${y}年${m}月后连续${unchangedMonths}个月未调整`;
    return `${latestLprPt.lpr1Y.toFixed(2)}%, unchanged ${unchangedMonths}m since ${y}-${String(m).padStart(2, '0')}`;
  }, [lastAdjust.ym, latestLprPt.lpr1Y, unchangedMonths, isTw, isZh]);

  const latestLprYmDisplay = useMemo(() => {
    const [yStr, mStr] = latestLprYm.split('-');
    return isZh ? `${yStr}年${Number(mStr)}月` : latestLprYm;
  }, [latestLprYm, isZh]);

  // Unified SVG coordinate system for synchronized top + bottom panels
  const W = 660;
  const H = 372;
  const padL = 44;
  const padR = 48;

  // Top panel (Loan share %)
  const topY0 = 22;
  const topH = 226;
  const topMin = 10;
  const topMax = 90;
  const topTicks = [20, 40, 60, 80];

  // Divider gap between panels
  const divY = topY0 + topH + 14;

  // Bottom panel (1Y LPR %)
  const botY0 = divY + 14;
  const botH = 68;
  const botMin = 2.8;
  const botMax = 4.55;
  const botTicks = [3.0, 3.5, 4.0, 4.5];

  const innerW = W - padL - padR;

  const xOf = (idx: number) => {
    if (points.length <= 1) return padL + innerW / 2;
    return padL + (idx / (points.length - 1)) * innerW;
  };
  const yTop = (val: number) => topY0 + ((topMax - val) / (topMax - topMin)) * topH;
  const yBot = (val: number) => botY0 + ((botMax - val) / (botMax - botMin)) * botH;

  const abovePath = useMemo(() => {
    const cmds: string[] = [];
    let started = false;
    points.forEach((p, i) => {
      if (p.aboveLprPct === null) return;
      cmds.push(`${started ? 'L' : 'M'}${xOf(i).toFixed(1)},${yTop(p.aboveLprPct).toFixed(1)}`);
      started = true;
    });
    return cmds.join(' ');
  }, [points]);

  const belowPath = useMemo(() => {
    const cmds: string[] = [];
    let started = false;
    points.forEach((p, i) => {
      if (p.belowLprPct === null) return;
      cmds.push(`${started ? 'L' : 'M'}${xOf(i).toFixed(1)},${yTop(p.belowLprPct).toFixed(1)}`);
      started = true;
    });
    return cmds.join(' ');
  }, [points]);

  // Translucent ribbon polygon between the two lines (up to latest loan share point)
  const ribbonPath = useMemo(() => {
    if (sharePoints.length === 0) return '';
    const indices: number[] = [];
    points.forEach((p, i) => {
      if (p.aboveLprPct !== null && p.belowLprPct !== null) indices.push(i);
    });
    if (indices.length === 0) return '';
    const fwd = indices
      .map((i, pos) => `${pos === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yTop(points[i].aboveLprPct!).toFixed(1)}`)
      .join(' ');
    const rev = [...indices]
      .reverse()
      .map((i) => `L${xOf(i).toFixed(1)},${yTop(points[i].belowLprPct!).toFixed(1)}`)
      .join(' ');
    return `${fwd} ${rev} Z`;
  }, [points, sharePoints.length]);

  // Step-line path for 1Y LPR (spans ALL months through latest live LPR reading!)
  const lprStepPath = useMemo(() => {
    if (points.length === 0) return '';
    const cmds: string[] = [`M${xOf(0).toFixed(1)},${yBot(points[0].lpr1Y).toFixed(1)}`];
    for (let i = 1; i < points.length; i++) {
      const prevY = yBot(points[i - 1].lpr1Y).toFixed(1);
      const currX = xOf(i).toFixed(1);
      const currY = yBot(points[i].lpr1Y).toFixed(1);
      if (points[i].lpr1Y !== points[i - 1].lpr1Y) {
        cmds.push(`L${currX},${prevY}`, `L${currX},${currY}`);
      } else {
        cmds.push(`L${currX},${currY}`);
      }
    }
    return cmds.join(' ');
  }, [points]);

  // Shared year ticks (2020–latest year) placed near January of each year
  const yearTicks = useMemo(() => {
    const seen = new Set<number>();
    const list: Array<{ idx: number; year: number }> = [];
    points.forEach((p, idx) => {
      if (p.year >= 2020 && p.month === 1 && !seen.has(p.year)) {
        seen.add(p.year);
        list.push({ idx, year: p.year });
      }
    });
    return list;
  }, [points]);

  const updatePointerIdx = useCallback(
    (clientX: number) => {
      const svg = svgRef.current;
      if (!svg || points.length === 0) return;
      let vbX: number | null = null;
      const ctm = svg.getScreenCTM();
      if (ctm) {
        const pt = svg.createSVGPoint();
        pt.x = clientX;
        pt.y = 0;
        vbX = pt.matrixTransform(ctm.inverse()).x;
      } else {
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0) return;
        vbX = ((clientX - rect.left) / rect.width) * W;
      }
      const rawIdx = Math.round(((vbX - padL) / innerW) * (points.length - 1));
      setActiveIdx(Math.max(0, Math.min(points.length - 1, rawIdx)));
    },
    [points.length]
  );

  const handleSvgPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      isDraggingRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      updatePointerIdx(e.clientX);
    },
    [updatePointerIdx]
  );

  const handleSvgPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.pointerType === 'mouse' || isDraggingRef.current) {
        updatePointerIdx(e.clientX);
      }
    },
    [updatePointerIdx]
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

  const heading = isTw
    ? '中國低於與高於LPR定價的貸款佔比走勢'
    : isZh
    ? '中国低于与高于LPR定价的贷款占比走势'
    : 'China Loans Priced Below vs. Above LPR';

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 landscape:overflow-hidden landscape:pt-[max(0.45rem,calc(env(safe-area-inset-top)+0.2rem))] landscape:pb-[max(0.45rem,calc(env(safe-area-inset-bottom)+0.2rem))] landscape:pl-[max(0.6rem,calc(env(safe-area-inset-left)+0.25rem))] landscape:pr-[max(0.6rem,calc(env(safe-area-inset-right)+0.25rem))] bg-black/45 dark:bg-black/65 backdrop-blur-md animate-fade-in"
      onClick={handleClose}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        className="econ-modal-cq w-full max-w-[820px] landscape:my-0 landscape:max-w-[min(96vw,1240px)] max-h-[93vh] sm:max-h-[90vh] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col gap-2 landscape:gap-1.5 lg:landscape:gap-2 rounded-[24px] sm:rounded-[28px] bg-[#F5F5F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#09090B]/96 backdrop-blur-2xl border border-black/[0.08] dark:border-white/[0.1] shadow-[0_24px_60px_rgba(0,0,0,0.28)] p-3 sm:p-4 landscape:p-2.5 lg:landscape:p-3.5 overflow-y-auto landscape:overflow-hidden overscroll-contain animate-modal-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-2 px-0.5 [@media(max-height:540px)]:pb-0.5">
          <div className="min-w-0">
            <h3 className="econ-modal-title text-[15px] sm:text-[17px] [@media(max-height:540px)]:text-[13.5px] font-bold tracking-tight text-neutral-900 dark:text-neutral-50 leading-snug truncate">
              {heading}
            </h3>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs [@media(max-height:540px)]:text-[9.5px] text-neutral-500 dark:text-neutral-400 mt-0.5 landscape:hidden">
              <span>{isZh ? `占比最新 ${latestSharePt.year}年${latestSharePt.month}月` : `Share ${latestSharePt.ym}`}</span>
              <span aria-hidden="true">·</span>
              <span>{isZh ? `1Y LPR 最新 ${latestLprYmDisplay}` : `LPR ${latestLprYmDisplay}`}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{isZh ? '单位：%' : 'Unit: %'}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void syncLiveLpr(true)}
              disabled={isLoading}
              className="w-8 h-8 [@media(max-height:540px)]:w-7 [@media(max-height:540px)]:h-7 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              aria-label={isZh ? '联网刷新最新LPR' : 'Sync live LPR'}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <CircleCloseButton onClick={handleClose} dataBack ariaLabel={isZh ? '关闭' : 'Close'} />
          </div>
        </div>

        <div className="contents landscape:flex-1 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch landscape:overflow-hidden">
        <div className="contents landscape:flex landscape:flex-col landscape:justify-between landscape:gap-2 landscape:col-span-5 landscape:order-2 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:rounded-2xl landscape:bg-white/65 dark:landscape:bg-white/[0.03] landscape:border landscape:border-black/[0.05] dark:landscape:border-white/[0.07] landscape:p-2.5 lg:landscape:p-3">
        {/* Landscape-only latest reading date & unit summary */}
        <div className="hidden landscape:flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-neutral-600 dark:text-neutral-300 tabular-nums pb-1.5 border-b border-black/[0.05] dark:border-white/[0.08]">
          <span className="font-semibold text-neutral-800 dark:text-neutral-100">
            {isZh ? `占比最新 ${latestSharePt.year}年${latestSharePt.month}月` : `Share ${latestSharePt.ym}`}
          </span>
          <span aria-hidden="true">·</span>
          <span>{isZh ? `1Y LPR 最新 ${latestLprYmDisplay}` : `LPR ${latestLprYmDisplay}`}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{isZh ? '单位：%' : 'Unit: %'}</span>
        </div>
        {/* KPI Strip (dynamically follows dragged month) */}
        <div className="shrink-0 grid grid-cols-4 landscape:grid-cols-2 gap-1.5 [@media(max-height:540px)]:gap-1 tabular-nums">
          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '低於LPR佔比' : isZh ? '低于LPR占比' : 'Below LPR'}
            </div>
            <div className="text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5" style={{ color: BELOW_COLOR }}>
              {focusedPt.belowLprPct !== null ? `${focusedPt.belowLprPct.toFixed(2)}%` : isZh ? '待披露' : 'N/A'}
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {focusedPt.belowLprPct !== null
                ? isZh
                  ? `较起点 ${focusedPt.belowLprPct - firstBelow >= 0 ? '+' : ''}${(focusedPt.belowLprPct - firstBelow).toFixed(2)}`
                  : `${focusedPt.belowLprPct - firstBelow >= 0 ? '+' : ''}${(focusedPt.belowLprPct - firstBelow).toFixed(2)}pp`
                : isZh
                ? `最新 ${latestBelow.toFixed(2)}%`
                : `Latest ${latestBelow.toFixed(2)}%`}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '高於LPR佔比' : isZh ? '高于LPR占比' : 'Above LPR'}
            </div>
            <div className="text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5" style={{ color: ABOVE_COLOR }}>
              {focusedPt.aboveLprPct !== null ? `${focusedPt.aboveLprPct.toFixed(2)}%` : isZh ? '待披露' : 'N/A'}
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {focusedPt.aboveLprPct !== null
                ? isZh
                  ? `较起点 ${focusedPt.aboveLprPct - firstAbove >= 0 ? '+' : ''}${(focusedPt.aboveLprPct - firstAbove).toFixed(2)}`
                  : `${focusedPt.aboveLprPct - firstAbove >= 0 ? '+' : ''}${(focusedPt.aboveLprPct - firstAbove).toFixed(2)}pp`
                : isZh
                ? `最新 ${latestAbove.toFixed(2)}%`
                : `Latest ${latestAbove.toFixed(2)}%`}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isTw ? '首現交叉' : isZh ? '首次交叉' : 'First Cross'}
            </div>
            <div className="text-[12.5px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold leading-tight mt-0.5 truncate" style={{ color: CALLOUT_ACCENT }}>
              {crossover ? (isTw ? crossover.labelTw : isZh ? crossover.labelZh : crossover.labelEn) : '--'}
            </div>
            {(() => {
              const curGap =
                focusedPt.belowLprPct !== null && focusedPt.aboveLprPct !== null
                  ? focusedPt.belowLprPct - focusedPt.aboveLprPct
                  : spreadPct;
              return (
                <div className={`text-[9.5px] font-semibold truncate ${getSignedTextClass(curGap)}`}>
                  {isZh ? `差值 ${curGap > 0 ? '+' : ''}${curGap.toFixed(2)}pp` : `Gap ${curGap > 0 ? '+' : ''}${curGap.toFixed(2)}pp`}
                </div>
              );
            })()}
          </div>

          <div className="rounded-xl bg-white/85 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1 [@media(max-height:540px)]:px-1.5">
            <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {activeIdx !== null
                ? isTw ? '當月1年期LPR' : isZh ? '当月1年期LPR' : '1Y LPR'
                : isTw ? '最新1年期LPR' : isZh ? '最新1年期LPR' : '1Y LPR'}
            </div>
            <div className="text-sm sm:text-base [@media(max-height:540px)]:text-xs font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight mt-0.5">
              {focusedPt.lpr1Y.toFixed(2)}%
            </div>
            <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
              {isZh ? `5年期 ${(snapshot?.latestLpr5Y ?? 3.5).toFixed(2)}%` : `5Y ${(snapshot?.latestLpr5Y ?? 3.5).toFixed(2)}%`}
            </div>
          </div>
        </div>

        {/* Source Footer (in landscape, lives inside right col-span-5 rail; on portrait, hidden here and rendered below chart) */}
        <div className="hidden landscape:flex shrink-0 text-[10px] text-neutral-500 dark:text-neutral-400 pt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex-col gap-1 leading-relaxed">
          <span>
            {isTw
              ? '來源：央行《貨幣政策執行報告》（2026Q3）及全國銀行間同業拆借中心，已接入聯網自動同步'
              : isZh
              ? '来源：央行《货币政策执行报告》（2026Q3）及全国银行间同业拆借中心，已接入联网自动同步'
              : 'Source: PBOC Monetary Policy Report (2026Q3) & NIFC LPR feed (auto-synced)'}
          </span>
          <span className="font-mono text-[9.5px] text-neutral-400 dark:text-neutral-500">
            {isZh ? '拖动或悬停左侧图表查看逐月数值' : 'Hover/drag chart to scrub'}
          </span>
        </div>
        </div>

        {/* Synchronized Dual-Panel SVG Chart */}
        <div className="rounded-2xl bg-white/90 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2.5 sm:p-3.5 [@media(max-height:540px)]:p-2 landscape:col-span-7 landscape:order-1 landscape:min-h-0 landscape:h-full landscape:flex landscape:flex-col landscape:overflow-hidden">
          {/* Dynamic scrubbing readout bar */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs [@media(max-height:540px)]:text-[10.5px] tabular-nums mb-1 px-0.5">
            <span className="font-bold text-neutral-900 dark:text-neutral-100">
              {isZh ? `${focusedPt.year}年${focusedPt.month}月` : focusedPt.ym}
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-bold">
              <span className="inline-flex items-center gap-1" style={{ color: ABOVE_COLOR }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ABOVE_COLOR }} />
                {isZh ? '高于LPR' : 'Above'}{' '}
                {focusedPt.aboveLprPct !== null ? `${focusedPt.aboveLprPct.toFixed(2)}%` : isZh ? '待披露' : 'N/A'}
              </span>
              <span className="inline-flex items-center gap-1" style={{ color: BELOW_COLOR }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: BELOW_COLOR }} />
                {isZh ? '低于LPR' : 'Below'}{' '}
                {focusedPt.belowLprPct !== null ? `${focusedPt.belowLprPct.toFixed(2)}%` : isZh ? '待披露' : 'N/A'}
              </span>
              <span className="inline-flex items-center gap-1 text-neutral-600 dark:text-neutral-300">
                <span className="w-2.5 h-[2px] rounded-full bg-neutral-500" />
                LPR {focusedPt.lpr1Y.toFixed(2)}%
              </span>
            </div>
          </div>

          <div className="econ-chart-cq landscape:flex-1 landscape:min-h-0 landscape:flex landscape:items-center landscape:justify-center landscape:overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full portrait:h-[290px] portrait:sm:h-[340px] landscape:h-full landscape:max-h-full touch-none select-none portrait:overflow-visible landscape:overflow-hidden cursor-crosshair"
            onPointerDown={handleSvgPointerDown}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onPointerCancel={handleSvgPointerUp}
            onPointerLeave={() => {
              if (!isDraggingRef.current) setActiveIdx(null);
            }}
          >
            <defs>
              <marker
                id="lprCrossArrow"
                markerWidth="6"
                markerHeight="6"
                refX="5"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L6,3 L0,6 Z" fill={CALLOUT_ACCENT} />
              </marker>
            </defs>

            {/* Top Panel Y-Grid */}
            {topTicks.map((tv) => {
              const y = yTop(tv);
              return (
                <g key={`t-${tv}`}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={0.08}
                    strokeWidth={1}
                  />
                  <text
                    x={padL - 7}
                    y={y + 3.5}
                    textAnchor="end"
                    className="text-[10.5px] font-mono fill-neutral-500 dark:fill-neutral-400"
                  >
                    {tv}%
                  </text>
                </g>
              );
            })}

            {/* Translucent Neutral-Indigo Ribbon Between Lines (matches frosted-glass theme) */}
            <path d={ribbonPath} fill="#6366F1" fillOpacity={0.09} className="dark:fill-[#818CF8]/14" />

            {/* Dual Lines */}
            <path
              d={abovePath}
              fill="none"
              stroke={ABOVE_COLOR}
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={belowPath}
              fill="none"
              stroke={BELOW_COLOR}
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* In-chart Curve Titles */}
            <text
              x={xOf(Math.floor(points.length * 0.2))}
              y={yTop(77.5)}
              textAnchor="middle"
              fill={ABOVE_COLOR}
              className="text-[11px] font-bold"
            >
              {isTw ? '高於LPR定價的貸款佔比' : isZh ? '高于LPR定价的贷款占比' : 'Above LPR Share'}
            </text>
            <text
              x={xOf(Math.floor(points.length * 0.2))}
              y={yTop(15.5)}
              textAnchor="middle"
              fill={BELOW_COLOR}
              className="text-[11px] font-bold"
            >
              {isTw ? '低於LPR定價的貸款佔比' : isZh ? '低于LPR定价的贷款占比' : 'Below LPR Share'}
            </text>

            {/* Start Point Dots & Exact Labels */}
            <circle cx={xOf(0)} cy={yTop(firstAbove)} r={4.2} fill={ABOVE_COLOR} />
            <text
              x={xOf(0) + 4}
              y={yTop(firstAbove) - 9}
              fill={ABOVE_COLOR}
              className="text-[10.5px] font-mono font-bold"
            >
              {firstAbove.toFixed(2)}
            </text>
            <circle cx={xOf(0)} cy={yTop(firstBelow)} r={4.2} fill={BELOW_COLOR} />
            <text
              x={xOf(0) + 4}
              y={yTop(firstBelow) + 17}
              fill={BELOW_COLOR}
              className="text-[10.5px] font-mono font-bold"
            >
              {firstBelow.toFixed(2)}
            </text>

            {/* Latest Share End Dots & Exact Labels */}
            <circle
              cx={xOf(lastShareIdx)}
              cy={yTop(latestAbove)}
              r={5.2}
              fill={ABOVE_COLOR}
              stroke="#fff"
              strokeWidth={1.3}
            />
            <text
              x={xOf(lastShareIdx) + 8}
              y={yTop(latestAbove) + 4}
              fill={ABOVE_COLOR}
              className="text-[11px] font-mono font-bold"
            >
              {latestAbove.toFixed(2)}
            </text>
            <circle
              cx={xOf(lastShareIdx)}
              cy={yTop(latestBelow)}
              r={5.2}
              fill={BELOW_COLOR}
              stroke="#fff"
              strokeWidth={1.3}
            />
            <text
              x={xOf(lastShareIdx) + 8}
              y={yTop(latestBelow) + 4}
              fill={BELOW_COLOR}
              className="text-[11px] font-mono font-bold"
            >
              {latestBelow.toFixed(2)}
            </text>

            {/* Dynamic First Crossover Callout Box + Curved Arrow */}
            {crossover && (() => {
              const cx = xOf(crossover.exactIndex);
              const cy = yTop(crossover.exactValue);
              const boxW = 86;
              const boxH = 34;
              const boxX = Math.max(padL + 10, cx - 170);
              const boxY = topY0 + 18;
              return (
                <g>
                  <path
                    d={`M${boxX + boxW},${boxY + boxH - 4} Q${cx - 32},${boxY + 26} ${cx - 3},${cy - 6}`}
                    fill="none"
                    stroke={CALLOUT_ACCENT}
                    strokeWidth={1.35}
                    markerEnd="url(#lprCrossArrow)"
                  />
                  <rect
                    x={boxX}
                    y={boxY}
                    width={boxW}
                    height={boxH}
                    rx={6}
                    fill="#FFFFFF"
                    stroke={CALLOUT_ACCENT}
                    strokeWidth={1.15}
                    className="dark:fill-[#2C2C2E]"
                  />
                  <text
                    x={boxX + boxW / 2}
                    y={boxY + 14}
                    textAnchor="middle"
                    fill={CALLOUT_ACCENT}
                    className="text-[10.5px] font-bold"
                  >
                    {isTw ? crossover.labelTw : isZh ? crossover.labelZh : crossover.labelEn}
                  </text>
                  <text
                    x={boxX + boxW / 2}
                    y={boxY + 27}
                    textAnchor="middle"
                    fill={CALLOUT_ACCENT}
                    className="text-[10.5px] font-bold"
                  >
                    {isZh ? '首次交叉' : 'First Cross'}
                  </text>
                </g>
              );
            })()}

            {/* Panel Separator */}
            <line
              x1={padL - 30}
              x2={W - padR + 28}
              y1={divY}
              y2={divY}
              stroke="currentColor"
              strokeOpacity={0.18}
              strokeWidth={1}
            />

            {/* Bottom Panel Y-Grid */}
            {botTicks.map((tv) => {
              const y = yBot(tv);
              return (
                <g key={`b-${tv}`}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={0.07}
                    strokeWidth={1}
                  />
                  <text
                    x={padL - 7}
                    y={y + 3.5}
                    textAnchor="end"
                    className="text-[10px] font-mono fill-neutral-500 dark:fill-neutral-400"
                  >
                    {tv.toFixed(1)}%
                  </text>
                </g>
              );
            })}

            {/* Bottom Panel 1Y LPR Step Line */}
            <path
              d={lprStepPath}
              fill="none"
              stroke={LPR_STEP_COLOR}
              strokeWidth={2.3}
              strokeLinejoin="miter"
            />
            <circle
              cx={xOf(points.length - 1)}
              cy={yBot(latestLprPt.lpr1Y)}
              r={3.5}
              fill="#52525B"
              stroke="#fff"
              strokeWidth={1.2}
            />
            <text
              x={xOf(2)}
              y={yBot(4.25) - 7}
              className="text-[10.5px] font-semibold fill-neutral-600 dark:fill-neutral-300"
            >
              {isTw ? `1年期LPR ${firstPt.lpr1Y.toFixed(2)}%` : isZh ? `1年期LPR ${firstPt.lpr1Y.toFixed(2)}%` : `1Y LPR ${firstPt.lpr1Y.toFixed(2)}%`}
            </text>
            <text
              x={xOf(points.length - 1) - 4}
              y={yBot(latestLprPt.lpr1Y) + 14}
              textAnchor="end"
              className="text-[10px] font-semibold fill-neutral-600 dark:fill-neutral-300"
            >
              {lastAdjustLabel}
            </text>

            {/* Shared X-Axis Years (2020–latest) */}
            {yearTicks.map((tk) => (
              <text
                key={tk.year}
                x={xOf(tk.idx)}
                y={H - 8}
                textAnchor="middle"
                className="text-[11px] font-mono fill-neutral-600 dark:fill-neutral-300"
              >
                {tk.year}
              </text>
            ))}

            {/* Synchronized Hover/Touch Crosshair Across BOTH Panels */}
            {activeIdx !== null && (
              <g>
                <line
                  x1={xOf(focusedIdx)}
                  x2={xOf(focusedIdx)}
                  y1={topY0}
                  y2={botY0 + botH}
                  stroke="currentColor"
                  strokeOpacity={0.32}
                  strokeWidth={1.1}
                  strokeDasharray="3 3"
                />
                {focusedPt.aboveLprPct !== null && (
                  <circle
                    cx={xOf(focusedIdx)}
                    cy={yTop(focusedPt.aboveLprPct)}
                    r={4.2}
                    fill={ABOVE_COLOR}
                    stroke="#fff"
                    strokeWidth={1.5}
                  />
                )}
                {focusedPt.belowLprPct !== null && (
                  <circle
                    cx={xOf(focusedIdx)}
                    cy={yTop(focusedPt.belowLprPct)}
                    r={4.2}
                    fill={BELOW_COLOR}
                    stroke="#fff"
                    strokeWidth={1.5}
                  />
                )}
                <circle
                  cx={xOf(focusedIdx)}
                  cy={yBot(focusedPt.lpr1Y)}
                  r={3.8}
                  fill="#52525B"
                  stroke="#fff"
                  strokeWidth={1.5}
                />
              </g>
            )}
          </svg>
          </div>
        </div>

        {/* Source Footer (portrait-only; landscape version sits inside right col-span-5 rail) */}
        <div className="shrink-0 landscape:hidden text-[10px] text-neutral-500 dark:text-neutral-400 px-1 flex flex-wrap items-center justify-between gap-1">
          <span>
            {isTw
              ? '來源：央行《貨幣政策執行報告》（2026Q3）及全國銀行間同業拆借中心，已接入聯網自動同步'
              : isZh
              ? '来源：央行《货币政策执行报告》（2026Q3）及全国银行间同业拆借中心，已接入联网自动同步'
              : 'Source: PBOC Monetary Policy Report (2026Q3) & NIFC LPR feed (auto-synced)'}
          </span>
          <span className="font-mono">
            {isZh ? '拖动或悬停查看逐月数值' : 'Hover/drag to scrub'}
          </span>
        </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
