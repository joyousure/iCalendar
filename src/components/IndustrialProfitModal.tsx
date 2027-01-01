import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  IndustrialProfitLivePayload,
  IndustrialProfitOwnershipKey,
  IndustrialProfitPoint,
  buildIndustrialProfitSeries,
  fetchIndustrialProfitLive,
  getOwnershipProfitValue,
  loadCachedIndustrialProfit,
} from '../utils/industrialProfitData';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import { useMarketColorPalette } from '../utils/useMarketColorScheme';

interface IndustrialProfitModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

const REV_COLOR = '#0EA5E9'; // Sky blue for Revenue YoY
const PROFIT_COLOR_FALLBACK = '#E11D48';

const OWNERSHIP_META: Record<
  Exclude<IndustrialProfitOwnershipKey, 'overview'>,
  {
    btnZh: string;
    btnTw: string;
    btnEn: string;
    titleZh: string;
    titleTw: string;
    titleEn: string;
    accentHex: string;
  }
> = {
  soe: {
    btnZh: '国有',
    btnTw: '國有',
    btnEn: 'SOE',
    titleZh: '国有控股企业利润总额累计同比',
    titleTw: '國有控股企業利潤總額累計同比',
    titleEn: 'SOE Profit YoY (YTD)',
    accentHex: '#6366F1',
  },
  jointStock: {
    btnZh: '股份',
    btnTw: '股份',
    btnEn: 'Joint',
    titleZh: '股份制企业利润总额累计同比',
    titleTw: '股份制企業利潤總額累計同比',
    titleEn: 'Joint-Stock Profit YoY (YTD)',
    accentHex: '#0EA5E9',
  },
  private: {
    btnZh: '私营',
    btnTw: '私營',
    btnEn: 'Private',
    titleZh: '私营企业利润总额累计同比',
    titleTw: '私營企業利潤總額累計同比',
    titleEn: 'Private Firm Profit YoY (YTD)',
    accentHex: '#F59E0B',
  },
  foreign: {
    btnZh: '外商',
    btnTw: '外商',
    btnEn: 'Foreign',
    titleZh: '外商及港澳台投资企业利润总额累计同比',
    titleTw: '外商及港澳台投資企業利潤總額累計同比',
    titleEn: 'Foreign & HMT Profit YoY (YTD)',
    accentHex: '#8B5CF6',
  },
};

function fmtSignedPct(val: number | null, digits = 1): string {
  if (val === null || !Number.isFinite(val)) return '--';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function fmtSignedPp(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '--';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(1)}pp`;
}

export const IndustrialProfitModal: React.FC<IndustrialProfitModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);
  const palette = useMarketColorPalette(language);

  const [liveResp, setLiveResp] = useState<IndustrialProfitLivePayload | null>(() =>
    loadCachedIndustrialProfit()
  );
  const [activeKey, setActiveKey] = useState<IndustrialProfitOwnershipKey>('overview');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const isDraggingRef = useRef(false);

  const points: IndustrialProfitPoint[] = useMemo(
    () => buildIndustrialProfitSeries(liveResp),
    [liveResp]
  );

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'industrial-profit-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const loadLive = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    try {
      const resp = await fetchIndustrialProfitLive(forceRefresh);
      if (resp) setLiveResp(resp);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setActiveKey('overview');
    setActiveIdx(null);
    setLiveResp(loadCachedIndustrialProfit());
    void loadLive(true);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadLive(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [open, loadLive]);

  const count = points.length;
  const VB_W = 660;
  const VB_H = 276;
  const PAD_L = 48;
  const PAD_R = 22;
  const PAD_T = 26;
  const PAD_B = 38;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const mapX = useCallback(
    (idx: number) =>
      count <= 1 ? PAD_L + PLOT_W / 2 : PAD_L + 14 + (idx / (count - 1)) * (PLOT_W - 28),
    [count, PLOT_W]
  );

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
        svgX = ((clientX - rect.left) / rect.width) * VB_W;
      }
      const ratio = (svgX - (PAD_L + 14)) / (PLOT_W - 28);
      const idx = Math.round(ratio * (count - 1));
      setActiveIdx(Math.max(0, Math.min(count - 1, idx)));
    },
    [count, PLOT_W]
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

  const getSignedTextClass = (val: number | null) => {
    if (val === null || !Number.isFinite(val)) return palette.flatTextClass;
    if (val > 0) return palette.up.textClass;
    if (val < 0) return palette.down.textClass;
    return palette.flatTextClass;
  };

  if (!open || count === 0) return null;

  const latestPt = points[count - 1];
  const shownIdx = activeIdx !== null && activeIdx < count ? activeIdx : count - 1;
  const focusedPt = points[shownIdx];
  const shownPrevPt = shownIdx >= 1 ? points[shownIdx - 1] : null;

  const profitLineColor = palette.up.hex || PROFIT_COLOR_FALLBACK;

  // Dynamic Y bounds covering active view series cleanly
  const primaryVals: number[] =
    activeKey === 'overview'
      ? points.flatMap((p) => [p.revenueYoYPct, p.profitYoYPct])
      : points.flatMap((p) => {
          const v = getOwnershipProfitValue(p, activeKey);
          const list: number[] = [p.profitYoYPct, p.revenueYoYPct];
          if (v !== null) list.push(v);
          return list;
        });

  const rawMin = Math.min(0, ...primaryVals);
  const rawMax = Math.max(5, ...primaryVals);
  const spanRaw = rawMax - rawMin;
  const yStep = spanRaw > 30 ? 10 : spanRaw > 14 ? 5 : 2;
  const yMin = Math.floor((rawMin - yStep * 0.45) / yStep) * yStep;
  const yMax = Math.ceil((rawMax + yStep * 0.55) / yStep) * yStep;
  const ySpan = Math.max(1, yMax - yMin);

  const yTicks: number[] = [];
  for (let t = yMin; t <= yMax + 0.001; t += yStep) {
    yTicks.push(Number(t.toFixed(1)));
  }
  const mapY = (val: number) => PAD_T + ((yMax - val) / ySpan) * PLOT_H;
  const zeroY = mapY(0);

  const buildPath = (getter: (p: IndustrialProfitPoint) => number | null): string => {
    let d = '';
    let started = false;
    for (let i = 0; i < count; i++) {
      const v = getter(points[i]);
      if (v === null || !Number.isFinite(v)) {
        started = false;
        continue;
      }
      d += `${started ? ' L' : 'M'} ${mapX(i).toFixed(2)} ${mapY(v).toFixed(2)}`;
      started = true;
    }
    return d.trim();
  };

  const buildAreaPath = (getter: (p: IndustrialProfitPoint) => number | null): string => {
    const valid: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < count; i++) {
      const v = getter(points[i]);
      if (v !== null && Number.isFinite(v)) {
        valid.push({ x: mapX(i), y: mapY(v) });
      }
    }
    if (valid.length < 2) return '';
    const line = valid
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
      .join(' ');
    const baseY = Math.min(PAD_T + PLOT_H, Math.max(PAD_T, zeroY));
    return `${line} L ${valid[valid.length - 1].x.toFixed(2)} ${baseY.toFixed(2)} L ${valid[0].x.toFixed(2)} ${baseY.toFixed(2)} Z`;
  };

  const revPath = buildPath((p) => p.revenueYoYPct);
  const profitPath = buildPath((p) => p.profitYoYPct);
  const ownerPath =
    activeKey !== 'overview' ? buildPath((p) => getOwnershipProfitValue(p, activeKey)) : '';
  const ownerAreaPath =
    activeKey !== 'overview' ? buildAreaPath((p) => getOwnershipProfitValue(p, activeKey)) : '';
  const profitAreaPath = buildAreaPath((p) => p.profitYoYPct);

  const ownerMeta = activeKey !== 'overview' ? OWNERSHIP_META[activeKey] : null;
  const activeStrokeColor = ownerMeta ? ownerMeta.accentHex : profitLineColor;

  const focusedPrimaryVal =
    activeKey === 'overview'
      ? focusedPt.profitYoYPct
      : getOwnershipProfitValue(focusedPt, activeKey);

  // KPI calculations for active view
  const activeSeriesVals =
    activeKey === 'overview'
      ? points.map((p) => p.profitYoYPct)
      : points
          .map((p) => getOwnershipProfitValue(p, activeKey))
          .filter((v): v is number => v !== null);
  const seriesHigh = activeSeriesVals.length > 0 ? Math.max(...activeSeriesVals) : null;
  const seriesLow = activeSeriesVals.length > 0 ? Math.min(...activeSeriesVals) : null;

  const focusedVal =
    activeKey === 'overview'
      ? focusedPt.profitYoYPct
      : getOwnershipProfitValue(focusedPt, activeKey);
  const shownPrevVal = shownPrevPt
    ? activeKey === 'overview'
      ? shownPrevPt.profitYoYPct
      : getOwnershipProfitValue(shownPrevPt, activeKey)
    : null;
  const deltaPp =
    focusedVal !== null && shownPrevVal !== null
      ? Number((focusedVal - shownPrevVal).toFixed(1))
      : null;

  const revDeltaPp = shownPrevPt
    ? Number((focusedPt.revenueYoYPct - shownPrevPt.revenueYoYPct).toFixed(1))
    : null;
  const scissorsPp = Number((focusedPt.profitYoYPct - focusedPt.revenueYoYPct).toFixed(1));

  const title = ownerMeta
    ? isTw
      ? ownerMeta.titleTw
      : isZh
      ? ownerMeta.titleZh
      : ownerMeta.titleEn
    : isTw
    ? '規上工業企業營收與利潤同比'
    : isZh
    ? '规上工业企业营收与利润同比'
    : 'Industrial Revenue & Profit YoY';

  const subtitle = isTw
    ? `國家統計局 · 各月累計口徑 · 最新 ${latestPt.periodLabel}`
    : isZh
    ? `国家统计局 · 各月累计口径 · 最新 ${latestPt.periodLabel}`
    : `NBS China · Cumulative YoY · Latest ${latestPt.periodLabel}`;

  const tabs: Array<{ id: IndustrialProfitOwnershipKey; label: string }> = [
    { id: 'overview', label: isTw ? '總覽' : isZh ? '总览' : 'All' },
    { id: 'soe', label: isTw ? OWNERSHIP_META.soe.btnTw : isZh ? OWNERSHIP_META.soe.btnZh : OWNERSHIP_META.soe.btnEn },
    {
      id: 'jointStock',
      label: isTw
        ? OWNERSHIP_META.jointStock.btnTw
        : isZh
        ? OWNERSHIP_META.jointStock.btnZh
        : OWNERSHIP_META.jointStock.btnEn,
    },
    {
      id: 'private',
      label: isTw
        ? OWNERSHIP_META.private.btnTw
        : isZh
        ? OWNERSHIP_META.private.btnZh
        : OWNERSHIP_META.private.btnEn,
    },
    {
      id: 'foreign',
      label: isTw
        ? OWNERSHIP_META.foreign.btnTw
        : isZh
        ? OWNERSHIP_META.foreign.btnZh
        : OWNERSHIP_META.foreign.btnEn,
    },
  ];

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
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadLive(true)}
              aria-label={isZh ? '刷新数据' : 'Refresh'}
              className="w-8 h-8 rounded-full flex items-center justify-center bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} strokeWidth={2} />
            </button>
            <CircleCloseButton
              dataBack
              onClick={handleClose}
              ariaLabel={isZh ? '关闭' : 'Close'}
            />
          </div>
        </div>

        {/* Ownership Switcher */}
        <div className="shrink-0 grid grid-cols-5 gap-0.5 p-1 rounded-full bg-black/[0.055] dark:bg-white/[0.08] border border-black/[0.05] dark:border-white/[0.09]">
          {tabs.map((tab) => {
            const active = activeKey === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveKey(tab.id)}
                className={`py-1.5 [@media(max-height:540px)]:py-1 rounded-full text-[11.5px] sm:text-xs transition-all cursor-pointer truncate ${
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

        {/* Body: single column portrait, 7:5 split landscape */}
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-y-auto overscroll-contain landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch landscape:overflow-hidden pb-[calc(env(safe-area-inset-bottom)+24px)] landscape:pb-0">
          {/* KPI Strip (4 compact metrics — dynamically follows scrubbed month) */}
          <div className="shrink-0 order-1 landscape:order-2 landscape:col-span-5 landscape:h-full landscape:min-h-0 min-h-0 flex flex-col justify-start gap-2 landscape:overflow-y-auto landscape:overscroll-contain landscape:max-h-full landscape:pb-1">
            <p className="hidden landscape:block shrink-0 text-[10px] font-semibold text-neutral-600 dark:text-neutral-300 tabular-nums pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
              {subtitle}
            </p>
            <div className="grid grid-cols-4 landscape:grid-cols-2 gap-1.5 [@media(max-height:540px)]:gap-1 tabular-nums">
          {activeKey === 'overview' ? (
            <>
              <div className="rounded-xl bg-white/80 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1">
                <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isTw ? '利潤總額同比' : isZh ? '利润总额同比' : 'Profit YoY'}
                </div>
                <div className={`text-sm sm:text-base font-extrabold leading-tight mt-0.5 ${getSignedTextClass(focusedPt.profitYoYPct)}`}>
                  {fmtSignedPct(focusedPt.profitYoYPct)}
                </div>
                <div className={`text-[9.5px] font-semibold ${getSignedTextClass(deltaPp)}`}>
                  {isZh ? '较上期 ' : 'Δ '}
                  {fmtSignedPp(deltaPp)}
                </div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1">
                <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isTw ? '營業收入同比' : isZh ? '营业收入同比' : 'Revenue YoY'}
                </div>
                <div className={`text-sm sm:text-base font-extrabold leading-tight mt-0.5 ${getSignedTextClass(focusedPt.revenueYoYPct)}`}>
                  {fmtSignedPct(focusedPt.revenueYoYPct)}
                </div>
                <div className={`text-[9.5px] font-semibold ${getSignedTextClass(revDeltaPp)}`}>
                  {isZh ? '较上期 ' : 'Δ '}
                  {fmtSignedPp(revDeltaPp)}
                </div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1">
                <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isTw ? '利潤-營收剪刀差' : isZh ? '利润-营收剪刀差' : 'Profit-Rev Gap'}
                </div>
                <div className={`text-sm sm:text-base font-extrabold leading-tight mt-0.5 ${getSignedTextClass(scissorsPp)}`}>
                  {fmtSignedPp(scissorsPp)}
                </div>
                <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {focusedPt.profitMarginPct !== null
                    ? `${isZh ? '利润率' : 'Margin'} ${focusedPt.profitMarginPct.toFixed(2)}%`
                    : '--'}
                </div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1">
                <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isTw ? '累計營收 / 利潤' : isZh ? '累计营收 / 利润' : 'YTD Rev / Prof'}
                </div>
                <div className="text-[12px] sm:text-sm font-extrabold text-neutral-900 dark:text-neutral-50 leading-tight mt-0.5 truncate">
                  {focusedPt.revenueTrillion !== null ? `${focusedPt.revenueTrillion.toFixed(1)}万亿` : '--'}
                </div>
                <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {focusedPt.profitBillion !== null
                    ? `${(focusedPt.profitBillion / 10000).toFixed(2)}万亿`
                    : '--'}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl bg-white/80 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1">
                <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {activeIdx !== null
                    ? isTw ? '當期累計同比' : isZh ? '当期累计同比' : 'Period YoY'
                    : isTw ? '最新累計同比' : isZh ? '最新累计同比' : 'Latest YoY'}
                </div>
                <div className={`text-sm sm:text-base font-extrabold leading-tight mt-0.5 ${getSignedTextClass(focusedVal)}`}>
                  {fmtSignedPct(focusedVal)}
                </div>
                <div className={`text-[9.5px] font-semibold ${getSignedTextClass(deltaPp)}`}>
                  {isZh ? '较上期 ' : 'Δ '}
                  {fmtSignedPp(deltaPp)}
                </div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1">
                <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isTw ? '對比總體利潤' : isZh ? '对比总体利润' : 'vs Total Profit'}
                </div>
                <div
                  className={`text-sm sm:text-base font-extrabold leading-tight mt-0.5 ${getSignedTextClass(
                    focusedVal !== null ? focusedVal - focusedPt.profitYoYPct : null
                  )}`}
                >
                  {fmtSignedPp(focusedVal !== null ? focusedVal - focusedPt.profitYoYPct : null)}
                </div>
                <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isZh ? `总体 ${fmtSignedPct(focusedPt.profitYoYPct)}` : `Tot ${fmtSignedPct(focusedPt.profitYoYPct)}`}
                </div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1">
                <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isTw ? '區間最高' : isZh ? '区间最高' : 'Period High'}
                </div>
                <div className={`text-sm sm:text-base font-extrabold leading-tight mt-0.5 ${getSignedTextClass(seriesHigh)}`}>
                  {fmtSignedPct(seriesHigh)}
                </div>
                <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isZh ? `近${count}期累计` : `${count} periods`}
                </div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.07] px-2 py-1.5 [@media(max-height:540px)]:py-1">
                <div className="text-[9.5px] sm:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isTw ? '區間最低' : isZh ? '区间最低' : 'Period Low'}
                </div>
                <div className={`text-sm sm:text-base font-extrabold leading-tight mt-0.5 ${getSignedTextClass(seriesLow)}`}>
                  {fmtSignedPct(seriesLow)}
                </div>
                <div className="text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                  {isZh ? '国家统计局' : 'NBS'}
                </div>
              </div>
            </>
          )}
            </div>
            <div className="hidden landscape:flex flex-col gap-1 rounded-xl bg-white/75 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] px-3 py-2 text-[10.5px] text-neutral-600 dark:text-neutral-300 leading-relaxed">
              <span>
                {isTw
                  ? '口徑：按可比口徑計算，國家統計局每月27日左右發布1—N月累計數據'
                  : isZh
                  ? '口径：按可比口径计算，国家统计局每月27日左右发布1—N月累计数据'
                  : 'Scope: Comparable basis, NBS releases cumulative 1-N month data around the 27th'}
              </span>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                {isZh ? '数据来源：国家统计局' : 'Source: NBS'}
              </span>
            </div>
          </div>

          {/* Chart Area */}
          <div className="flex-1 min-h-0 order-2 landscape:order-1 landscape:col-span-7 landscape:h-full flex flex-col rounded-2xl bg-white/85 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] p-2.5 sm:p-3.5 landscape:p-2 lg:landscape:p-3 overflow-hidden">
          {/* Interactive focused readout bar */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs tabular-nums mb-1">
            <span className="font-bold text-neutral-900 dark:text-neutral-50">
              {focusedPt.periodLabel}
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-bold">
              {activeKey === 'overview' ? (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="w-2.5 h-0.5 rounded-full inline-block"
                      style={{ backgroundColor: profitLineColor }}
                    />
                    <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                      {isZh ? '利润总额' : 'Profit'}
                    </span>
                    <span className={getSignedTextClass(focusedPt.profitYoYPct)}>
                      {fmtSignedPct(focusedPt.profitYoYPct)}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="w-2.5 h-0.5 rounded-full inline-block"
                      style={{ backgroundColor: REV_COLOR }}
                    />
                    <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                      {isZh ? '营业收入' : 'Rev.'}
                    </span>
                    <span className={getSignedTextClass(focusedPt.revenueYoYPct)}>
                      {fmtSignedPct(focusedPt.revenueYoYPct)}
                    </span>
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="w-2.5 h-0.5 rounded-full inline-block"
                      style={{ backgroundColor: activeStrokeColor }}
                    />
                    <span className="text-neutral-500 dark:text-neutral-400 font-medium">
                      {isTw ? ownerMeta?.btnTw : isZh ? ownerMeta?.btnZh : ownerMeta?.btnEn}
                    </span>
                    <span className={getSignedTextClass(focusedPrimaryVal)}>
                      {fmtSignedPct(focusedPrimaryVal)}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-neutral-500 dark:text-neutral-400 font-medium">
                    <span
                      className="w-2.5 h-0 border-t border-dashed inline-block"
                      style={{ borderColor: profitLineColor }}
                    />
                    {isZh ? '总体利润' : 'Total'} {fmtSignedPct(focusedPt.profitYoYPct)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-neutral-500 dark:text-neutral-400 font-medium">
                    <span
                      className="w-2.5 h-0 border-t border-dashed inline-block"
                      style={{ borderColor: REV_COLOR }}
                    />
                    {isZh ? '总体营收' : 'Rev.'} {fmtSignedPct(focusedPt.revenueYoYPct)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-full max-h-full touch-none select-none overflow-visible cursor-crosshair"
              onPointerDown={handleSvgPointerDown}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerCancel={handleSvgPointerUp}
              onPointerLeave={() => {
                if (!isDraggingRef.current) setActiveIdx(null);
              }}
            >
              {/* Full-canvas transparent capture rect so dragging works across empty gaps */}
              <rect x={0} y={0} width={VB_W} height={VB_H} fill="transparent" />
              <defs>
                <linearGradient id="indProfitGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={activeStrokeColor} stopOpacity="0.22" />
                  <stop offset="100%" stopColor={activeStrokeColor} stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* Horizontal grid & Y axis labels */}
              {yTicks.map((t) => {
                const y = mapY(t);
                const isZero = Math.abs(t) < 0.001;
                return (
                  <g key={t}>
                    <line
                      x1={PAD_L}
                      x2={VB_W - PAD_R}
                      y1={y}
                      y2={y}
                      stroke={isZero ? 'currentColor' : 'currentColor'}
                      strokeOpacity={isZero ? 0.28 : 0.08}
                      strokeWidth={isZero ? 1.25 : 1}
                      strokeDasharray={isZero ? '4 3' : undefined}
                      className="text-neutral-700 dark:text-neutral-200"
                    />
                    <text
                      x={PAD_L - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="10.5"
                      className="fill-neutral-500 dark:fill-neutral-400 tabular-nums"
                    >
                      {t > 0 ? `+${t}%` : `${t}%`}
                    </text>
                  </g>
                );
              })}

              {/* Vertical focus guide */}
              <line
                x1={mapX(shownIdx)}
                x2={mapX(shownIdx)}
                y1={PAD_T}
                y2={PAD_T + PLOT_H}
                stroke="currentColor"
                strokeOpacity="0.22"
                strokeWidth="1"
                strokeDasharray="3 3"
                className="text-neutral-600 dark:text-neutral-300"
              />

              {/* Area fill */}
              {activeKey === 'overview' && profitAreaPath && (
                <path d={profitAreaPath} fill="url(#indProfitGrad)" />
              )}
              {activeKey !== 'overview' && ownerAreaPath && (
                <path d={ownerAreaPath} fill="url(#indProfitGrad)" />
              )}

              {/* Overview View: Revenue & Profit solid curves */}
              {activeKey === 'overview' ? (
                <>
                  <path
                    d={revPath}
                    fill="none"
                    stroke={REV_COLOR}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={profitPath}
                    fill="none"
                    stroke={profitLineColor}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              ) : (
                <>
                  {/* Subtle dashed benchmarks */}
                  <path
                    d={revPath}
                    fill="none"
                    stroke={REV_COLOR}
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                    opacity="0.72"
                  />
                  <path
                    d={profitPath}
                    fill="none"
                    stroke={profitLineColor}
                    strokeWidth="1.7"
                    strokeDasharray="5 3"
                    opacity="0.78"
                  />
                  {/* Primary ownership profit YoY curve */}
                  <path
                    d={ownerPath}
                    fill="none"
                    stroke={activeStrokeColor}
                    strokeWidth="2.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {/* Data point markers */}
              {points.map((pt, i) => {
                const cx = mapX(i);
                const isActive = i === shownIdx;
                if (activeKey === 'overview') {
                  return (
                    <g key={pt.key}>
                      <circle
                        cx={cx}
                        cy={mapY(pt.revenueYoYPct)}
                        r={isActive ? 4.5 : 2.6}
                        fill={REV_COLOR}
                        stroke="#FFFFFF"
                        strokeWidth={isActive ? 1.8 : 1}
                      />
                      <circle
                        cx={cx}
                        cy={mapY(pt.profitYoYPct)}
                        r={isActive ? 5 : 2.9}
                        fill={profitLineColor}
                        stroke="#FFFFFF"
                        strokeWidth={isActive ? 1.8 : 1}
                      />
                      {(isActive || i === 0 || i === count - 1) && (
                        <text
                          x={cx}
                          y={mapY(pt.profitYoYPct) - 10}
                          textAnchor={i === 0 ? 'start' : i === count - 1 ? 'end' : 'middle'}
                          fontSize="10.5"
                          fontWeight="700"
                          fill={profitLineColor}
                        >
                          {fmtSignedPct(pt.profitYoYPct)}
                        </text>
                      )}
                    </g>
                  );
                }
                const v = getOwnershipProfitValue(pt, activeKey);
                if (v === null) return null;
                return (
                  <g key={pt.key}>
                    <circle
                      cx={cx}
                      cy={mapY(v)}
                      r={isActive ? 5.2 : 3}
                      fill={activeStrokeColor}
                      stroke="#FFFFFF"
                      strokeWidth={isActive ? 1.8 : 1}
                    />
                    {(isActive || i === 0 || i === count - 1) && (
                      <text
                        x={cx}
                        y={v >= 0 ? mapY(v) - 10 : mapY(v) + 16}
                        textAnchor={i === 0 ? 'start' : i === count - 1 ? 'end' : 'middle'}
                        fontSize="10.5"
                        fontWeight="700"
                        fill={activeStrokeColor}
                      >
                        {fmtSignedPct(v)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* X axis labels */}
              {points.map((pt, i) => {
                const showTick =
                  count <= 8 || i === 0 || i === count - 1 || i % 2 === 1 || i === shownIdx;
                if (!showTick) return null;
                return (
                  <text
                    key={`x-${pt.key}`}
                    x={mapX(i)}
                    y={VB_H - 12}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight={i === shownIdx ? '700' : '500'}
                    className={
                      i === shownIdx
                        ? 'fill-neutral-900 dark:fill-neutral-50'
                        : 'fill-neutral-500 dark:fill-neutral-400'
                    }
                  >
                    {pt.shortLabel}
                  </text>
                );
              })}
            </svg>
          </div>

          <div className="shrink-0 landscape:hidden pt-1 text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.05] dark:border-white/[0.07]">
            <span>
              {isTw
                ? '口徑：按可比口徑計算，國家統計局每月27日左右發布1—N月累計數據'
                : isZh
                ? '口径：按可比口径计算，国家统计局每月27日左右发布1—N月累计数据'
                : 'Scope: Comparable basis, NBS releases cumulative 1-N month data around the 27th'}
            </span>
            <span className="tabular-nums">
              {isZh ? '数据来源：国家统计局' : 'Source: NBS'}
            </span>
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

export default IndustrialProfitModal;
