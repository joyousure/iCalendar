import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  HousePrice70Item,
  HousePrice70Kind,
  HousePrice70Snapshot,
  fetchHousePrice70Live,
  formatSignedPct,
  loadCachedHousePrice70,
} from '../utils/housePrice70';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { MarketColorScheme } from '../utils/financeService';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface SecondHandHomePrice70ModalProps {
  open: boolean;
  kind?: HousePrice70Kind;
  language: Language;
  onClose: () => void;
  onKindChange?: (kind: HousePrice70Kind) => void;
}

interface ColorStop {
  v: number;
  r: number;
  g: number;
  b: number;
}

// Regional color ramps for positive/negative YoY home price changes
const RED_POS_STOPS: ColorStop[] = [
  { v: 0.1, r: 244, g: 106, b: 120 },
  { v: 1.5, r: 225, g: 59, b: 82 },
  { v: 3.5, r: 190, g: 18, b: 60 },
];

const GREEN_POS_STOPS: ColorStop[] = [
  { v: 0.1, r: 110, g: 231, b: 183 },
  { v: 1.5, r: 16, g: 185, b: 129 },
  { v: 3.5, r: 4, g: 120, b: 87 },
];

const GREEN_NEG_STOPS: ColorStop[] = [
  { v: 0, r: 220, g: 252, b: 231 },
  { v: -2.0, r: 134, g: 239, b: 172 },
  { v: -4.0, r: 52, g: 211, b: 153 },
  { v: -6.0, r: 16, g: 150, b: 104 },
  { v: -9.0, r: 6, g: 95, b: 70 },
];

const BLUE_NEG_STOPS: ColorStop[] = [
  { v: 0, r: 224, g: 242, b: 254 },
  { v: -2.0, r: 174, g: 215, b: 246 },
  { v: -4.0, r: 104, g: 166, b: 218 },
  { v: -6.0, r: 56, g: 114, b: 170 },
  { v: -9.0, r: 24, g: 62, b: 102 },
];

const RED_NEG_STOPS: ColorStop[] = [
  { v: 0, r: 255, g: 228, b: 230 },
  { v: -2.0, r: 253, g: 164, b: 175 },
  { v: -4.0, r: 244, g: 106, b: 120 },
  { v: -6.0, r: 220, g: 53, b: 69 },
  { v: -9.0, r: 159, g: 18, b: 57 },
];

const EN_SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function lerp(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function interpolateStops(stops: ColorStop[], value: number, descending: boolean): [number, number, number] {
  let lower = stops[0];
  let upper = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const inRange = descending ? value <= a.v && value >= b.v : value >= a.v && value <= b.v;
    if (inRange) {
      lower = a;
      upper = b;
      break;
    }
  }
  const span = upper.v - lower.v;
  const t = span !== 0 ? (value - lower.v) / span : 0;
  return [lerp(lower.r, upper.r, t), lerp(lower.g, upper.g, t), lerp(lower.b, upper.b, t)];
}

function getTileStyle(yoyPct: number, scheme: MarketColorScheme): {
  isFlat: boolean;
  bg?: string;
  text?: string;
  rankText?: string;
} {
  if (yoyPct > 0) {
    const clamped = Math.max(0.1, Math.min(3.5, yoyPct));
    const posStops = scheme === 'green_up_red_down' ? GREEN_POS_STOPS : RED_POS_STOPS;
    const [r, g, b] = interpolateStops(posStops, clamped, false);
    const useLightText = relativeLuminance(r, g, b) < 0.34;
    return {
      isFlat: false,
      bg: `rgb(${r}, ${g}, ${b})`,
      text: useLightText ? '#FFFFFF' : '#0F172A',
      rankText: useLightText ? 'rgba(255,255,255,0.84)' : 'rgba(15,23,42,0.58)',
    };
  }
  if (yoyPct === 0) {
    return { isFlat: true };
  }

  const clamped = Math.max(-9, Math.min(0, yoyPct));
  const negStops =
    scheme === 'red_up_green_down'
      ? GREEN_NEG_STOPS
      : scheme === 'red_up_blue_down'
      ? BLUE_NEG_STOPS
      : RED_NEG_STOPS;
  const [r, g, b] = interpolateStops(negStops, clamped, true);
  // Choose crisp white vs dark slate dynamically by WCAG luminance
  const useLightText = relativeLuminance(r, g, b) < 0.25;
  return {
    isFlat: false,
    bg: `rgb(${r}, ${g}, ${b})`,
    text: useLightText ? '#FFFFFF' : '#0F172A',
    rankText: useLightText ? 'rgba(255,255,255,0.82)' : 'rgba(15,23,42,0.58)',
  };
}

function formatPeriodText(reportDate: string, fallback: string, language: Language): string {
  const m = /^(\d{4})-(\d{2})/.exec(reportDate);
  if (!m) return fallback;
  const yr = m[1];
  const mo = Number(m[2]);
  if (language === 'zh-TW' || isChineseLocale(language)) {
    return `${yr}年${mo}月`;
  }
  return `${EN_SHORT_MONTHS[mo - 1] || mo} ${yr}`;
}

function formatMonthTag(reportDate: string, language: Language): string {
  const m = /^(\d{4})-(\d{2})/.exec(reportDate);
  if (!m) return '';
  const mo = Number(m[2]);
  if (!mo || mo < 1 || mo > 12) return '';
  if (language === 'zh-TW' || isChineseLocale(language)) {
    return `${mo}月`;
  }
  return EN_SHORT_MONTHS[mo - 1] || `M${mo}`;
}

export const SecondHandHomePrice70Modal: React.FC<SecondHandHomePrice70ModalProps> = ({
  open,
  kind = 'resale',
  language,
  onClose,
  onKindChange,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);

  const [internalKind, setInternalKind] = useState<HousePrice70Kind>(kind);
  useEffect(() => {
    setInternalKind(kind);
  }, [kind]);

  const activeKind: HousePrice70Kind = onKindChange ? kind : internalKind;
  const isNew = activeKind === 'new';

  const [data, setData] = useState<HousePrice70Snapshot | null>(() => loadCachedHousePrice70(activeKind));
  const [isLoading, setIsLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeRank, setActiveRank] = useState<number | null>(null);
  const marketPalette = useMarketColorPalette(language);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    `house-price-70-${activeKind}-modal`
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const handleSwitchKind = useCallback(
    (next: HousePrice70Kind) => {
      if (next === activeKind) return;
      setActiveRank(null);
      if (onKindChange) {
        onKindChange(next);
      } else {
        setInternalKind(next);
      }
    },
    [activeKind, onKindChange]
  );

  const reqIdRef = useRef(0);

  const loadLive = useCallback(
    async (forceRefresh: boolean = false) => {
      const seq = ++reqIdRef.current;
      setIsLoading(true);
      setFailed(false);
      try {
        const res = await fetchHousePrice70Live(forceRefresh, activeKind);
        if (seq !== reqIdRef.current) return;
        if (res && res.items.length > 0) {
          setData(res);
          setFailed(false);
        } else {
          setFailed(true);
        }
      } catch {
        if (seq === reqIdRef.current) {
          setFailed(true);
        }
      } finally {
        if (seq === reqIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [activeKind]
  );

  useEffect(() => {
    if (!open) {
      reqIdRef.current++;
      return;
    }
    setActiveRank(null);
    const cached = loadCachedHousePrice70(activeKind);
    setData(cached);
    setFailed(false);
    void loadLive(true);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadLive(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      reqIdRef.current++;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open, activeKind, loadLive]);

  const summary = useMemo(() => {
    if (!data?.items?.length) return null;
    let up = 0;
    let flat = 0;
    let down = 0;
    let medianItem: HousePrice70Item | null = null;
    for (const item of data.items) {
      if (item.yoyPct > 0) up++;
      else if (item.yoyPct === 0) flat++;
      else down++;
      if (item.rank === data.medianRank) medianItem = item;
    }
    return { up, flat, down, medianItem };
  }, [data]);

  const activeItem = useMemo(() => {
    if (!data?.items?.length || activeRank === null) return null;
    return data.items.find((item) => item.rank === activeRank) || null;
  }, [data, activeRank]);

  if (!open) return null;

  const monthTag = data ? formatMonthTag(data.reportDate, language) : '';
  const periodText = data ? formatPeriodText(data.reportDate, data.periodLabel, language) : '';

  const baseTitle = isTw
    ? '70城房價對比'
    : isZh
    ? '70城房价对比'
    : '70-City Home Price Compare';

  const title = monthTag
    ? isZh
      ? `${monthTag}${baseTitle}`
      : `${monthTag} ${baseTitle}`
    : baseTitle;
  const codeLabel = isNew ? 'New Home Prices (YoY)' : 'Resale Home Prices (YoY)';
  const sourceLabel = isTw ? '國家統計局' : isZh ? '国家统计局' : 'NBS';
  const subtitleTail = periodText
    ? `${sourceLabel} · ${periodText}`
    : sourceLabel;

  const labelFlat = isTw ? '持平' : isZh ? '持平' : 'Flat';
  const labelMedian = isTw ? '中位城市' : isZh ? '中位城市' : 'Median';
  const labelNew = isTw ? '新房' : isZh ? '新房' : 'New';
  const labelResale = isTw ? '二手房' : isZh ? '二手房' : 'Resale';
  const unitHint = isTw
    ? '單位：% · 從高到低排列，左上角為排名'
    : isZh
    ? '单位：% · 从高到低排列，左上角为排名'
    : 'Unit: % YoY · Ranked high to low · Top-left is rank';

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
        className="econ-modal-cq w-full max-w-2xl lg:max-w-4xl xl:max-w-5xl landscape:max-w-[min(96vw,1240px)] h-[calc(100dvh-1.1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:h-[min(700px,calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.09] shadow-2xl p-2 sm:p-3.5 landscape:p-2.5 lg:landscape:p-3.5 gap-1.5 landscape:gap-1.5 lg:landscape:gap-2 animate-modal-sheet"
      >
        {/* Header — unified with MacroAnalysisModal / IndustrialReceivablesModal / PrivateInvShareModal */}
        <div className="shrink-0 flex items-center justify-between gap-2 pb-1.5 [@media(max-height:540px)]:pb-1 border-b border-black/[0.08] dark:border-white/[0.1]">
          <div className="min-w-0 flex-1">
            <h2 className="econ-modal-title [@media(max-height:540px)]:text-[13.5px] font-bold tracking-tight text-neutral-900 dark:text-neutral-50 leading-tight truncate">
              {title}
            </h2>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0 mt-0.5 text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums leading-tight">
              <span className="font-mono tracking-wide truncate hidden sm:inline">{codeLabel}</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="truncate">{subtitleTail}</span>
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
        {/* Compact Single-Row 3-Card KPI Strip (consistent across drill-down modals) */}
        <div className="shrink-0 grid grid-cols-3 landscape:grid-cols-1 gap-1 sm:gap-1.5 text-center landscape:text-left">
          <div className={`min-w-0 rounded-xl border px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5 ${marketPalette.up.softCardClass}`}>
            <div className="text-[9.5px] sm:text-[10px] truncate leading-tight opacity-90">
              {isTw ? '上漲城市' : isZh ? '上涨城市' : 'Cities Up'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums leading-tight truncate mt-0.5">
              {summary ? `${summary.up}${isZh ? '城' : ''}` : '--'}
              {summary && (
                <span className="hidden sm:inline ms-1 text-[10px] font-semibold opacity-80">
                  ({labelFlat} {summary.flat})
                </span>
              )}
            </div>
            {summary && (
              <div className="sm:hidden text-[9px] font-semibold font-mono tabular-nums opacity-80 leading-none mt-0.5 truncate">
                {labelFlat} {summary.flat}{isZh ? '城' : ''}
              </div>
            )}
          </div>

          <div className={`min-w-0 rounded-xl border px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5 ${marketPalette.down.softCardClass}`}>
            <div className="text-[9.5px] sm:text-[10px] truncate leading-tight opacity-90">
              {isTw ? '下跌城市' : isZh ? '下跌城市' : 'Cities Down'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums leading-tight truncate mt-0.5">
              {summary ? `${summary.down}${isZh ? '城' : ''}` : '--'}
              {data && (
                <span className="hidden sm:inline ms-1 text-[10px] font-semibold opacity-80">
                  / {data.items.length}{isZh ? '城' : ''}
                </span>
              )}
            </div>
            {data && (
              <div className="sm:hidden text-[9px] font-semibold font-mono tabular-nums opacity-80 leading-none mt-0.5 truncate">
                {isZh ? `共${data.items.length}城` : `of ${data.items.length}`}
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
              {labelMedian}
            </div>
            <div className="text-[10.5px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums text-violet-600 dark:text-violet-400 leading-tight truncate mt-0.5">
              {summary?.medianItem ? (
                <>
                  <span className="font-sans font-bold text-neutral-900 dark:text-neutral-100 me-1">
                    {summary.medianItem.city}
                  </span>
                  <span className="hidden sm:inline">
                    {formatSignedPct(summary.medianItem.yoyPct, true)}
                  </span>
                </>
              ) : (
                '--'
              )}
            </div>
            {summary?.medianItem && (
              <div className="sm:hidden text-[9px] font-semibold font-mono tabular-nums text-violet-600/90 dark:text-violet-400/90 leading-none mt-0.5 truncate">
                {formatSignedPct(summary.medianItem.yoyPct, true)}
              </div>
            )}
          </div>
        </div>
        {activeItem && (
          <div className="hidden landscape:flex flex-col gap-1 rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2.5 text-xs tabular-nums">
            <div className="font-bold text-neutral-900 dark:text-neutral-50">
              #{activeItem.rank} {activeItem.city}
            </div>
            <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-300">
              <span>{isZh ? '同比' : 'YoY'}</span>
              <span className={`font-mono font-bold ${activeItem.yoyPct > 0 ? marketPalette.up.textClass : activeItem.yoyPct < 0 ? marketPalette.down.textClass : ''}`}>
                {formatSignedPct(activeItem.yoyPct, true)}
              </span>
            </div>
            {activeItem.momPct !== null && (
              <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-300">
                <span>{isTw ? '環比' : isZh ? '环比' : 'MoM'}</span>
                <span className="font-mono font-bold">{formatSignedPct(activeItem.momPct, true)}</span>
              </div>
            )}
          </div>
        )}
        </div>

        {/* Main White Frosted Content Card — Single-Screen Adaptive Heatmap */}
        <div className="flex-1 min-h-0 landscape:col-span-8 landscape:order-1 landscape:h-full rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2 sm:p-2.5 landscape:p-2 lg:landscape:p-3 flex flex-col gap-1.5 [@media(max-height:540px)]:gap-1 overflow-hidden">
          {/* Card Top Bar: Active City Readout / Unit Hint + New/Resale Segmented Toggle */}
          <div className="shrink-0 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] text-neutral-500 dark:text-neutral-400 leading-tight">
            <div className="min-w-0 flex items-center gap-x-2 truncate tabular-nums">
              {activeItem ? (
                <div className="flex items-center gap-x-2 font-semibold truncate text-neutral-900 dark:text-neutral-100">
                  <span className="font-mono">
                    #{activeItem.rank} {activeItem.city}
                  </span>
                  <span className="text-neutral-500 dark:text-neutral-400 font-normal">
                    {isZh ? '同比' : 'YoY'}{' '}
                    <strong className={`font-mono ${activeItem.yoyPct > 0 ? marketPalette.up.textClass : activeItem.yoyPct < 0 ? marketPalette.down.textClass : 'text-neutral-700 dark:text-neutral-200'}`}>
                      {formatSignedPct(activeItem.yoyPct, true)}
                    </strong>
                  </span>
                  {activeItem.momPct !== null && (
                    <span className="text-neutral-500 dark:text-neutral-400 font-normal">
                      {isTw ? '環比' : isZh ? '环比' : 'MoM'}{' '}
                      <strong className="font-mono text-neutral-800 dark:text-neutral-200">
                        {formatSignedPct(activeItem.momPct, true)}
                      </strong>
                    </span>
                  )}
                </div>
              ) : (
                <span className="truncate">{unitHint}</span>
              )}
            </div>

            {/* Segmented Switcher — matches IndustrialReceivablesModal period switcher */}
            <div className="shrink-0 inline-flex items-center rounded-lg bg-black/[0.04] dark:bg-white/[0.08] p-0.5 text-[10px] sm:text-[10.5px] [@media(max-height:540px)]:text-[9.5px] font-semibold">
              <button
                type="button"
                onClick={() => handleSwitchKind('new')}
                className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  isNew
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                }`}
              >
                {labelNew}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchKind('resale')}
                className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  !isNew
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                }`}
              >
                {labelResale}
              </button>
            </div>
          </div>

          {/* Adaptive 70-City Heatmap Grid (5×14 portrait / 10×7 short landscape / 7×10 desktop) */}
          <div
            className="flex-1 min-h-0 overflow-hidden"
            onMouseLeave={() => setActiveRank(null)}
          >
            {!data || data.items.length === 0 ? (
              <div className="h-full w-full flex flex-col items-center justify-center gap-2.5 text-center px-4">
                {isLoading ? (
                  <>
                    <RefreshCw className="w-5 h-5 animate-spin text-[var(--ios-accent)]" />
                    <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      {isTw ? '正在載入70城最新房價數據…' : isZh ? '正在加载70城最新房价数据…' : 'Loading latest 70-city data…'}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      {failed
                        ? isTw
                          ? '暫時無法獲取最新數據，請點擊重試'
                          : isZh
                          ? '暂时无法获取最新数据，请点击重试'
                          : 'Unable to load latest data. Please retry.'
                        : isZh
                        ? '暂无数据'
                        : 'No data available'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void loadLive(true)}
                      className="px-3.5 py-1.5 rounded-xl bg-[var(--ios-accent)] text-white text-xs font-semibold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                    >
                      {isTw ? '重新載入' : isZh ? '重新加载' : 'Retry'}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="h-full w-full grid grid-cols-5 grid-rows-[repeat(14,minmax(0,1fr))] sm:grid-cols-7 sm:grid-rows-[repeat(10,minmax(0,1fr))] [@media(max-height:540px)_and_(min-width:560px)]:grid-cols-10 [@media(max-height:540px)_and_(min-width:560px)]:grid-rows-[repeat(7,minmax(0,1fr))] gap-[2.5px] sm:gap-[3.5px] [@media(max-height:540px)]:gap-[2.5px]">
                {data.items.map((item) => {
                  const tile = getTileStyle(item.yoyPct, marketPalette.scheme);
                  const isMedian = item.rank === data.medianRank;
                  const isActive = activeRank === item.rank;
                  return (
                    <button
                      key={`${activeKind}-${item.rank}-${item.city}`}
                      type="button"
                      onMouseEnter={() => setActiveRank(item.rank)}
                      onClick={() =>
                        setActiveRank((prev) => (prev === item.rank ? null : item.rank))
                      }
                      style={
                        tile.isFlat
                          ? undefined
                          : {
                              backgroundColor: tile.bg,
                              color: tile.text,
                            }
                      }
                      className={`relative h-full w-full min-h-0 min-w-0 flex flex-col items-center justify-center overflow-hidden rounded-[5px] sm:rounded-[7px] px-0.5 pt-2 pb-0.5 [@media(max-height:540px)]:pt-1.5 [@media(max-height:540px)]:pb-0 transition-transform duration-100 active:scale-[0.96] cursor-pointer text-center ${
                        tile.isFlat
                          ? 'bg-neutral-200/90 dark:bg-neutral-600/80 text-neutral-800 dark:text-neutral-100'
                          : ''
                      } ${
                        isMedian
                          ? 'ring-2 ring-inset ring-violet-500 dark:ring-violet-400'
                          : isActive
                          ? 'ring-2 ring-inset ring-neutral-900/70 dark:ring-white/85'
                          : ''
                      }`}
                      aria-label={`${item.rank} ${item.city} ${formatSignedPct(item.yoyPct, true)}`}
                    >
                      <span
                        style={tile.isFlat ? undefined : { color: tile.rankText }}
                        className={`absolute top-[1.5px] left-[3px] [@media(max-height:540px)]:top-[1px] [@media(max-height:540px)]:left-[2.5px] text-[7.5px] sm:text-[9px] [@media(max-height:540px)]:text-[7px] font-semibold leading-none font-mono tabular-nums ${
                          tile.isFlat ? 'text-neutral-500 dark:text-neutral-300' : ''
                        }`}
                      >
                        {item.rank}
                      </span>
                      <span className="text-[10.5px] sm:text-[12.5px] [@media(max-height:540px)]:text-[10px] font-bold leading-none tracking-tight truncate max-w-full">
                        {item.city}
                      </span>
                      <span className="text-[9.5px] sm:text-[11px] [@media(max-height:540px)]:text-[9px] font-medium font-mono tabular-nums leading-none mt-[2px] [@media(max-height:540px)]:mt-[1.5px]">
                        {formatSignedPct(item.yoyPct, false)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};
