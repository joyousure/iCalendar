import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  ResaleBreadth70Snapshot,
  fetchResaleBreadth70Live,
  findRecentZeroUpStreak,
  formatYmLabel,
  loadCachedResaleBreadth70,
} from '../utils/resaleBreadth70';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface ResaleBreadth70ModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

const Y_MAX = 75;

function fmtSignedPct(val: number): string {
  const n = Object.is(val, -0) ? 0 : val;
  return `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toFixed(1)}%`;
}

export const ResaleBreadth70Modal: React.FC<ResaleBreadth70ModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);
  const upBarColor =
    palette.scheme === 'green_up_red_down'
      ? '#34D399'
      : palette.up.barHex;
  const downBarColor =
    palette.scheme === 'red_up_blue_down'
      ? '#60A5FA'
      : palette.scheme === 'red_up_green_down'
      ? '#34D399'
      : '#E28AA5';
  const latestBarColor =
    palette.scheme === 'green_up_red_down'
      ? '#C64068'
      : palette.scheme === 'red_up_blue_down'
      ? '#1D4ED8'
      : '#047857';

  const [data, setData] = useState<ResaleBreadth70Snapshot | null>(() =>
    loadCachedResaleBreadth70()
  );
  const [isLoading, setIsLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'resale-breadth-70-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const loadLive = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    setFailed(false);
    try {
      const res = await fetchResaleBreadth70Live(forceRefresh);
      if (res && res.items.length > 0) {
        setData(res);
      } else {
        setFailed(true);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(null);
    const cached = loadCachedResaleBreadth70();
    if (cached) setData(cached);
    void loadLive(true);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadLive(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [open, loadLive]);

  const items = data?.items ?? [];
  const streak = useMemo(() => (items.length > 0 ? findRecentZeroUpStreak(items) : null), [items]);
  // Dynamic regime span for Box 1: follows hovered/tapped month, defaults to most recent zero-up streak
  const focusBand = useMemo(() => {
    if (items.length === 0) return null;
    if (activeIdx === null || !items[activeIdx]) {
      return streak
        ? {
            kind: 'zero' as const,
            startIdx: streak.startIdx,
            endIdx: streak.endIdx,
            length: streak.length,
            startLabel: streak.startLabel,
            endLabel: streak.endLabel,
          }
        : null;
    }
    const isZero = items[activeIdx].up === 0;
    let startIdx = activeIdx;
    let endIdx = activeIdx;
    while (startIdx > 0 && (items[startIdx - 1].up === 0) === isZero) startIdx--;
    while (endIdx < items.length - 1 && (items[endIdx + 1].up === 0) === isZero) endIdx++;
    const fmtDot = (ym: string) => {
      const m = /^(\d{4})-(\d{2})$/.exec(ym);
      return m ? `${m[1]}.${Number(m[2])}` : ym;
    };
    return {
      kind: isZero ? ('zero' as const) : ('pos' as const),
      startIdx,
      endIdx,
      length: endIdx - startIdx + 1,
      startLabel: fmtDot(items[startIdx].d),
      endLabel: fmtDot(items[endIdx].d),
    };
  }, [items, activeIdx, streak]);

  const VB_W = 680;
  const VB_H = 316;
  const PAD_L = 42;
  const PAD_R = 18;
  const PAD_T = 26;
  const PAD_B = 34;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;
  const ZERO_Y = PAD_T + PLOT_H / 2;
  const HALF_H = PLOT_H / 2;

  const count = items.length;
  const stepW = count > 0 ? PLOT_W / count : PLOT_W;
  const barW = Math.max(1.6, stepW * 0.72);
  const mapX = (idx: number) => PAD_L + idx * stepW + stepW / 2;
  const mapUpH = (val: number) => (Math.max(0, Math.min(Y_MAX, val)) / Y_MAX) * HALF_H;
  const mapDownH = (val: number) => (Math.max(0, Math.min(Y_MAX, val)) / Y_MAX) * HALF_H;

  const handlePointerAt = useCallback(
    (clientX: number) => {
      if (!svgRef.current || count === 0) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * VB_W;
      const rawIdx = Math.floor((svgX - PAD_L) / stepW);
      if (rawIdx >= 0 && rawIdx < count) {
        setActiveIdx(rawIdx);
      } else if (svgX < PAD_L) {
        setActiveIdx(0);
      } else {
        setActiveIdx(count - 1);
      }
    },
    [count, stepW]
  );

  if (!open) return null;

  const latestIdx = count - 1;
  const latestPt = latestIdx >= 0 ? items[latestIdx] : null;
  const shownIdx = activeIdx !== null && items[activeIdx] ? activeIdx : latestIdx;
  const shownPt = shownIdx >= 0 ? items[shownIdx] : null;
  const firstPt = count > 0 ? items[0] : null;

  const title = isTw
    ? '70城二手房價格同比漲跌城市'
    : isZh
    ? '70城二手房价格同比涨跌城市'
    : '70-City Resale Up/Down Cities';

  const sourceLabel = isTw ? '國家統計局' : isZh ? '国家统计局' : 'NBS';
  const rangeText =
    firstPt && latestPt
      ? `${formatYmLabel(firstPt.d, isZh)}–${formatYmLabel(latestPt.d, isZh)}`
      : isZh
      ? '2014年至今'
      : '2014–Present';
  const subtitle = `${sourceLabel} · ${rangeText}`;

  // Year ticks (every January column)
  const yearTicks = items
    .map((pt, idx) => (pt.d.endsWith('-01') ? { year: pt.d.slice(0, 4), idx } : null))
    .filter((x): x is { year: string; idx: number } => x !== null);

  // Dynamic floating callout box (Box 2): always points directly at the inspected (or latest) bar
  const targetIdx = shownIdx;
  const targetPt = shownPt;
  const targetMonthNum = targetPt ? Number(targetPt.d.slice(5, 7)) : null;
  const targetYear = targetPt ? targetPt.d.slice(0, 4) : '';
  const latestYear = latestPt ? latestPt.d.slice(0, 4) : '';
  const calloutBoxW = 154;
  const calloutBoxH = 38;
  const targetBarX = targetIdx >= 0 ? mapX(targetIdx) : 0;
  const targetBarTopY = targetPt ? ZERO_Y - mapUpH(targetPt.up) : ZERO_Y;
  // Place box to the left near right edge, otherwise to the right or centered above bar
  const preferLeft = targetBarX > PAD_L + PLOT_W * 0.52;
  const rawCalloutX = targetPt && targetPt.up > 42
    ? preferLeft
      ? targetBarX - calloutBoxW - 14
      : targetBarX + 14
    : preferLeft
    ? targetBarX - calloutBoxW + 14
    : targetBarX - 14;
  const calloutX = Math.min(VB_W - PAD_R - calloutBoxW, Math.max(PAD_L + 4, rawCalloutX));
  const calloutY = PAD_T + 8;
  const arrowAnchorX = Math.min(calloutX + calloutBoxW - 14, Math.max(calloutX + 14, targetBarX));
  const arrowFromSide = targetPt && targetPt.up > 42;
  const arrowStartX = arrowFromSide
    ? preferLeft
      ? calloutX + calloutBoxW
      : calloutX
    : arrowAnchorX;
  const arrowStartY = arrowFromSide ? calloutY + calloutBoxH * 0.55 : calloutY + calloutBoxH;
  const arrowTipY = Math.max(PAD_T + 2, targetBarTopY - (arrowFromSide ? 0 : 4));

  const calloutLine1 = targetPt
    ? isZh
      ? targetPt.up > 0
        ? `${targetYear !== latestYear ? `${targetYear}年` : ''}${targetMonthNum}月${targetPt.topCity}同比${fmtSignedPct(targetPt.topYoY)}`
        : `${targetYear}年${targetMonthNum}月 · 0城${isTw ? '上漲' : '上涨'}`
      : targetPt.up > 0
      ? `${targetPt.d} ${targetPt.topCity} ${fmtSignedPct(targetPt.topYoY)}`
      : `${targetPt.d} · 0 cities up`
    : '';

  const calloutLine2 = (() => {
    if (!targetPt) return '';
    if (streak && streak.breakIdx !== null && targetIdx === streak.breakIdx) {
      return isTw
        ? `${streak.length}個月清零就此結束`
        : isZh
        ? `${streak.length}个月清零就此结束`
        : `Ends ${streak.length}mo zero streak`;
    }
    if (targetPt.up === 0) {
      return isTw
        ? `下跌${targetPt.down}城 · 領跑${targetPt.topCity} ${fmtSignedPct(targetPt.topYoY)}`
        : isZh
        ? `下跌${targetPt.down}城 · 领跑${targetPt.topCity} ${fmtSignedPct(targetPt.topYoY)}`
        : `${targetPt.down} down · Top ${targetPt.topCity} ${fmtSignedPct(targetPt.topYoY)}`;
    }
    return isTw
      ? `上漲${targetPt.up}城 · 下跌${targetPt.down}城${targetPt.flat > 0 ? ` · 持平${targetPt.flat}` : ''}`
      : isZh
      ? `上涨${targetPt.up}城 · 下跌${targetPt.down}城${targetPt.flat > 0 ? ` · 持平${targetPt.flat}` : ''}`
      : `${targetPt.up} up · ${targetPt.down} down${targetPt.flat > 0 ? ` · ${targetPt.flat} flat` : ''}`;
  })();

  // Dynamic summary sentence matching reference tone
  const latestLabel = latestPt ? formatYmLabel(latestPt.d, isZh) : '';
  const shownLabel = shownPt ? formatYmLabel(shownPt.d, isZh) : '';
  const shownSummary = shownPt
    ? isZh
      ? `${shownLabel}：${isTw ? '上漲' : '上涨'}${shownPt.up}城${
          shownPt.up > 0 ? `（${shownPt.topCity} ${fmtSignedPct(shownPt.topYoY)}）` : ''
        }，下跌${shownPt.down}城${shownPt.flat > 0 ? `，持平${shownPt.flat}城` : ''}`
      : `${shownLabel}: ${shownPt.up} up${
          shownPt.up > 0 ? ` (${shownPt.topCity} ${fmtSignedPct(shownPt.topYoY)})` : ''
        }, ${shownPt.down} down${shownPt.flat > 0 ? `, ${shownPt.flat} flat` : ''}`
    : '';

  const legendPos = isTw ? '同比為正' : isZh ? '同比为正' : 'YoY > 0';
  const legendNeg = isTw ? '同比為負' : isZh ? '同比为负' : 'YoY < 0';
  const legendLatest = latestPt
    ? isTw
      ? `最新(${latestLabel})`
      : isZh
      ? `最新(${latestLabel})`
      : `Latest (${latestLabel})`
    : isZh
    ? '最新值'
    : 'Latest';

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
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0 mt-0.5 text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums leading-tight landscape:hidden">
              <span className="font-mono tracking-wide truncate hidden sm:inline">
                70-City Resale YoY Breadth
              </span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="truncate">{subtitle}</span>
            </div>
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

        <div className="contents landscape:grid landscape:grid-cols-12 landscape:flex-1 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch landscape:overflow-hidden">
        <div className="contents landscape:flex landscape:flex-col landscape:gap-2 landscape:col-span-4 landscape:h-full landscape:order-2 landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1">
        <div className="hidden landscape:block shrink-0 text-[10px] font-medium text-neutral-600 dark:text-neutral-300 tabular-nums leading-relaxed pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
          {subtitle}
        </div>
        {/* Compact Single-Row 3-Card KPI Strip */}
        <div className="shrink-0 grid grid-cols-3 landscape:grid-cols-1 gap-1 sm:gap-1.5 text-center landscape:text-left">
          <div className={`min-w-0 rounded-xl border px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5 ${palette.up.softCardClass}`}>
            <div className="text-[9.5px] sm:text-[10px] truncate leading-tight opacity-90">
              {isTw ? '上漲城市' : isZh ? '上涨城市' : 'Cities Up'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums leading-tight truncate mt-0.5">
              {shownPt ? `${shownPt.up}${isZh ? '城' : ''}` : '--'}
              {shownPt && shownPt.up > 0 && (
                <span className="hidden sm:inline ms-1 text-[10px] font-semibold opacity-80">
                  ({shownPt.topCity} {fmtSignedPct(shownPt.topYoY)})
                </span>
              )}
            </div>
            <div className="sm:hidden text-[9px] font-semibold font-mono tabular-nums opacity-80 leading-none mt-0.5 truncate">
              {shownPt
                ? shownPt.up > 0
                  ? `${shownPt.topCity} ${fmtSignedPct(shownPt.topYoY)}`
                  : isZh
                  ? '全员下跌'
                  : 'Zero up'
                : ''}
            </div>
          </div>

          <div className={`min-w-0 rounded-xl border px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5 ${palette.down.softCardClass}`}>
            <div className="text-[9.5px] sm:text-[10px] truncate leading-tight opacity-90">
              {isTw ? '下跌城市' : isZh ? '下跌城市' : 'Cities Down'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums leading-tight truncate mt-0.5">
              {shownPt ? `${shownPt.down}${isZh ? '城' : ''}` : '--'}
              {shownPt && (
                <span className="hidden sm:inline ms-1 text-[10px] font-semibold opacity-80">
                  ({isZh ? '持平' : 'Flat'} {shownPt.flat})
                </span>
              )}
            </div>
            <div className="sm:hidden text-[9px] font-semibold font-mono tabular-nums opacity-80 leading-none mt-0.5 truncate">
              {shownPt ? `${isZh ? '持平' : 'Flat'} ${shownPt.flat}${isZh ? '城' : ''}` : ''}
            </div>
          </div>

          <div className="min-w-0 rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
              {isTw ? '連續零上漲' : isZh ? '连续零上涨' : 'Zero-Up Streak'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 leading-tight truncate mt-0.5">
              {streak ? `${streak.length}${isZh ? '个月' : 'mo'}` : '--'}
              {streak && (
                <span className="hidden sm:inline ms-1 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                  ({streak.startLabel}–{streak.endLabel})
                </span>
              )}
            </div>
            <div className="sm:hidden text-[9px] font-medium font-mono tabular-nums text-neutral-500 dark:text-neutral-400 leading-none mt-0.5 truncate">
              {streak ? `${streak.startLabel}–${streak.endLabel}` : ''}
            </div>
          </div>
        </div>
        <div className="hidden landscape:block rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2.5 text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-300 tabular-nums">
          {shownSummary}
        </div>
        </div>

        {/* Main White Content Card — Full-Viewport Single-Screen Diverging Bar Chart */}
        <div className="flex-1 min-h-0 landscape:col-span-8 landscape:order-1 landscape:h-full rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2 sm:p-3 landscape:p-2 lg:landscape:p-3 flex flex-col gap-1.5 [@media(max-height:540px)]:gap-1 overflow-hidden relative">
          {/* Top bar: active month summary + reset button + legend */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] leading-tight">
            <div className="min-w-0 flex items-center gap-1.5 text-neutral-700 dark:text-neutral-200 font-medium tabular-nums truncate">
              <span className="truncate">{shownSummary}</span>
              {activeIdx !== null && (
                <button
                  type="button"
                  onClick={() => setActiveIdx(null)}
                  className="shrink-0 px-1.5 py-0.5 rounded-md bg-neutral-200/80 dark:bg-neutral-700/80 text-neutral-700 dark:text-neutral-200 text-[9.5px] font-semibold hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors cursor-pointer"
                >
                  {isZh ? '还原' : 'Reset'}
                </button>
              )}
            </div>

            <div className="shrink-0 flex items-center gap-2.5 text-[9.5px] sm:text-[10.5px] [@media(max-height:540px)]:text-[9px] text-neutral-600 dark:text-neutral-300">
              <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap">
                <span className="w-2.5 h-2 rounded-[2px]" style={{ backgroundColor: upBarColor }} />
                <span>{legendPos}</span>
              </span>
              <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap">
                <span className="w-2.5 h-2 rounded-[2px]" style={{ backgroundColor: downBarColor }} />
                <span>{legendNeg}</span>
              </span>
              <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap">
                <span className="w-2.5 h-2 rounded-[2px]" style={{ backgroundColor: latestBarColor }} />
                <span>{legendLatest}</span>
              </span>
            </div>
          </div>

          {/* Diverging Bar Chart Container */}
          <div
            className="flex-1 min-h-0 flex items-center justify-center overflow-hidden"
            onMouseLeave={() => setActiveIdx(null)}
          >
            {count === 0 ? (
              <div className="h-full w-full flex flex-col items-center justify-center gap-2.5 text-center px-4">
                {isLoading ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin text-[var(--ios-accent)]" />
                    <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      {isZh ? '正在加载2014年至今走势数据…' : 'Loading 2014–present history…'}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      {failed
                        ? isZh
                          ? '暂时无法获取数据，请点击重试'
                          : 'Unable to load data. Please retry.'
                        : isZh
                        ? '暂无数据'
                        : 'No data available'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadLive(true)}
                      className="px-3.5 py-1.5 rounded-xl bg-[var(--ios-accent)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
                    >
                      {isZh ? '重新加载' : 'Retry'}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <svg
                ref={svgRef}
                viewBox={`0 0 ${VB_W} ${VB_H}`}
                preserveAspectRatio="xMidYMid meet"
                className="w-full h-full max-h-full touch-none cursor-crosshair"
                onMouseMove={(e) => handlePointerAt(e.clientX)}
                onClick={(e) => handlePointerAt(e.clientX)}
                onTouchStart={(e) => {
                  if (e.touches[0]) handlePointerAt(e.touches[0].clientX);
                }}
                onTouchMove={(e) => {
                  if (e.touches[0]) handlePointerAt(e.touches[0].clientX);
                }}
              >
                {/* Y-axis gridlines & symmetric ticks */}
                {[75, 50, 25, 0, -25, -50, -75].map((tick) => {
                  const y = ZERO_Y - (tick / Y_MAX) * HALF_H;
                  const isZero = tick === 0;
                  return (
                    <g key={tick}>
                      <line
                        x1={PAD_L}
                        x2={VB_W - PAD_R}
                        y1={y}
                        y2={y}
                        stroke="currentColor"
                        className={
                          isZero
                            ? 'text-neutral-800/80 dark:text-neutral-200/80'
                            : 'text-neutral-200/80 dark:text-neutral-700/60'
                        }
                        strokeWidth={isZero ? 1.2 : 0.75}
                        strokeDasharray={isZero ? undefined : '2 3'}
                      />
                      <text
                        x={PAD_L - 6}
                        y={y + 3.5}
                        textAnchor="end"
                        className="fill-neutral-500 dark:fill-neutral-400 text-[9.5px] font-mono tabular-nums"
                      >
                        {Math.abs(tick)}
                      </text>
                    </g>
                  );
                })}

                {/* Axis direction hints */}
                <text
                  x={PAD_L + 2}
                  y={PAD_T - 9}
                  textAnchor="start"
                  className={`${palette.up.fillTextClass} text-[9.5px] font-bold`}
                >
                  {isTw ? '上漲' : isZh ? '上涨' : 'Up'}
                </text>
                <text
                  x={PAD_L + 2}
                  y={VB_H - PAD_B - 4}
                  textAnchor="start"
                  className={`${palette.down.fillTextClass} text-[9.5px] font-bold`}
                >
                  {isZh ? '下跌' : 'Down'}
                </text>
                <text
                  x={12}
                  y={ZERO_Y}
                  textAnchor="middle"
                  transform={`rotate(-90 12 ${ZERO_Y})`}
                  className="fill-neutral-400 dark:fill-neutral-500 text-[9px] font-medium"
                >
                  {isTw ? '城市個數' : isZh ? '城市个数' : 'Cities'}
                </text>

                {/* Dynamic highlight band & regime label (Box 1): follows hovered month or latest zero-up streak */}
                {focusBand && (() => {
                  const sx = PAD_L + focusBand.startIdx * stepW;
                  const sw = Math.max(stepW, (focusBand.endIdx - focusBand.startIdx + 1) * stepW);
                  const isZeroBand = focusBand.kind === 'zero';
                  const bandTop = isZeroBand ? ZERO_Y - HALF_H * 0.54 : ZERO_Y + 4;
                  const bandH = isZeroBand ? HALF_H * 0.54 : HALF_H * 0.44;
                  const textW = 92;
                  const textCenterX = Math.min(
                    VB_W - PAD_R - textW / 2,
                    Math.max(PAD_L + textW / 2, sx + sw / 2)
                  );
                  return (
                    <g className="pointer-events-none">
                      <rect
                        x={sx}
                        y={bandTop}
                        width={sw}
                        height={bandH}
                        rx={3}
                        fill="currentColor"
                        className={
                          isZeroBand
                            ? 'text-neutral-200/60 dark:text-neutral-700/40'
                            : 'text-sky-200/35 dark:text-sky-500/15'
                        }
                      />
                      <rect
                        x={textCenterX - textW / 2}
                        y={bandTop + bandH / 2 - 22}
                        width={textW}
                        height={44}
                        rx={6}
                        className="fill-white/75 dark:fill-[#2C2C2E]/75"
                      />
                      <text
                        x={textCenterX}
                        y={bandTop + bandH / 2 - 8}
                        textAnchor="middle"
                        className="fill-neutral-800 dark:fill-neutral-100 text-[10.5px] font-extrabold tabular-nums"
                      >
                        {isTw
                          ? `連續${focusBand.length}個月`
                          : isZh
                          ? `连续${focusBand.length}个月`
                          : `${focusBand.length} mo streak`}
                      </text>
                      <text
                        x={textCenterX}
                        y={bandTop + bandH / 2 + 5}
                        textAnchor="middle"
                        className="fill-neutral-600 dark:fill-neutral-300 text-[8.8px] font-semibold"
                      >
                        {isZeroBand
                          ? isTw
                            ? '上漲城市數為0'
                            : isZh
                            ? '上涨城市数为0'
                            : '0 cities up'
                          : isTw
                          ? '有城市同比上漲'
                          : isZh
                          ? '有城市同比上涨'
                          : 'Cities up > 0'}
                      </text>
                      <text
                        x={textCenterX}
                        y={bandTop + bandH / 2 + 17}
                        textAnchor="middle"
                        className="fill-neutral-500 dark:fill-neutral-400 text-[8.2px] font-mono tabular-nums"
                      >
                        {focusBand.startLabel}–{focusBand.endLabel}
                      </text>
                    </g>
                  );
                })()}

                {/* Bars (up above 0, down below 0; latest highlighted in deep crimson) */}
                {items.map((pt, idx) => {
                  const cx = mapX(idx);
                  const isLatest = idx === latestIdx;
                  const isShown = idx === shownIdx;
                  const isDimmed = activeIdx !== null && !isShown;
                  const upH = mapUpH(pt.up);
                  const downH = mapDownH(pt.down);
                  const upColor = isLatest ? latestBarColor : upBarColor;
                  const downColor = isLatest ? latestBarColor : downBarColor;
                  return (
                    <g key={pt.d} opacity={isDimmed ? 0.38 : 1}>
                      {upH > 0 && (
                        <rect
                          x={cx - barW / 2}
                          y={ZERO_Y - upH}
                          width={barW}
                          height={upH}
                          fill={upColor}
                        />
                      )}
                      {downH > 0 && (
                        <rect
                          x={cx - barW / 2}
                          y={ZERO_Y}
                          width={barW}
                          height={downH}
                          fill={downColor}
                        />
                      )}
                    </g>
                  );
                })}

                {/* Active hover/tap crosshair */}
                {activeIdx !== null && items[activeIdx] && (
                  <line
                    x1={mapX(activeIdx)}
                    x2={mapX(activeIdx)}
                    y1={PAD_T}
                    y2={VB_H - PAD_B}
                    stroke="currentColor"
                    className="text-neutral-700/60 dark:text-neutral-200/60 pointer-events-none"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                )}

                {/* Re-draw zero baseline crisply over bars */}
                <line
                  x1={PAD_L}
                  x2={VB_W - PAD_R}
                  y1={ZERO_Y}
                  y2={ZERO_Y}
                  stroke="currentColor"
                  className="text-neutral-800/85 dark:text-neutral-200/85 pointer-events-none"
                  strokeWidth="1.2"
                />

                {/* Latest month numeric readout below bar */}
                {latestPt && (
                  <text
                    x={mapX(latestIdx)}
                    y={ZERO_Y + mapDownH(latestPt.down) + 12}
                    textAnchor="middle"
                    fill={latestBarColor}
                    className="text-[9.5px] font-bold font-mono tabular-nums pointer-events-none"
                  >
                    {latestPt.down}
                  </text>
                )}

                {/* Dynamic floating callout box (Box 2): always tracks hovered or latest bar */}
                {targetPt && targetIdx >= 0 && (
                  <g className="pointer-events-none">
                    <line
                      x1={arrowStartX}
                      y1={arrowStartY}
                      x2={targetBarX}
                      y2={arrowTipY}
                      stroke={latestBarColor}
                      strokeWidth="1.15"
                    />
                    <circle
                      cx={targetBarX}
                      cy={Math.max(PAD_T + 2, targetBarTopY)}
                      r="2.6"
                      fill={latestBarColor}
                    />
                    <rect
                      x={calloutX}
                      y={calloutY}
                      width={calloutBoxW}
                      height={calloutBoxH}
                      rx={7}
                      stroke={latestBarColor}
                      strokeOpacity={0.72}
                      className="fill-white/95 dark:fill-[#1C1C1E]/95"
                      strokeWidth="1"
                    />
                    <text
                      x={calloutX + calloutBoxW / 2}
                      y={calloutY + 15}
                      textAnchor="middle"
                      fill={latestBarColor}
                      className="text-[9.5px] font-bold tabular-nums"
                    >
                      {calloutLine1}
                    </text>
                    <text
                      x={calloutX + calloutBoxW / 2}
                      y={calloutY + 29}
                      textAnchor="middle"
                      className="fill-neutral-600 dark:fill-neutral-300 text-[8.8px] font-semibold tabular-nums"
                    >
                      {calloutLine2}
                    </text>
                  </g>
                )}

                {/* X-axis year ticks & labels */}
                {yearTicks.map((yt) => {
                  const x = mapX(yt.idx);
                  return (
                    <g key={yt.year} className="pointer-events-none">
                      <line
                        x1={x}
                        x2={x}
                        y1={VB_H - PAD_B}
                        y2={VB_H - PAD_B + 4}
                        stroke="currentColor"
                        className="text-neutral-400/70 dark:text-neutral-500/70"
                        strokeWidth="0.9"
                      />
                      <text
                        x={x}
                        y={VB_H - PAD_B + 16}
                        textAnchor="middle"
                        className="fill-neutral-600 dark:fill-neutral-300 text-[9.5px] font-mono tabular-nums"
                      >
                        {yt.year}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>

          {/* Concise footer scope note (NBS only, no Eastmoney mention) */}
          <p className="shrink-0 text-[9px] sm:text-[9.5px] text-neutral-500 dark:text-neutral-400 leading-snug truncate">
            {isTw
              ? `口徑：同比為相對去年同期；上方柱為上漲城市數，下方柱為下跌城市數（共70城） · ${sourceLabel}`
              : isZh
              ? `口径：同比为相对去年同期；上方柱为上涨城市数，下方柱为下跌城市数（共70城） · ${sourceLabel}`
              : `Scope: YoY vs same month last year; upper bars show cities up, lower bars show cities down (70 cities) · ${sourceLabel}`}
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
