import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import {
  INDUSTRIAL_RECEIVABLES_BASELINES,
  IndustrialReceivablesResponse,
  ReceivablesMonthKey,
  buildIndustrialReceivablesSeries,
  fetchIndustrialReceivablesLive,
  loadCachedIndustrialReceivables,
  resolveLatestAvailableMonth,
} from '../utils/industrialReceivables';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';

interface IndustrialReceivablesModalProps {
  open: boolean;
  language: Language;
  onClose: () => void;
}

const BAR_COLOR_HIST = '#60A5FA';
const BAR_COLOR_LATEST = '#2563EB';
const LINE_COLOR = '#E11D48';
const MONTH_KEYS: ReceivablesMonthKey[] = [10, 11, 12];

export const IndustrialReceivablesModal: React.FC<IndustrialReceivablesModalProps> = ({
  open,
  language,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);

  const [liveResp, setLiveResp] = useState<IndustrialReceivablesResponse | null>(() =>
    loadCachedIndustrialReceivables()
  );
  const [selectedMonth, setSelectedMonth] = useState<ReceivablesMonthKey | 'auto'>('auto');
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const activeMonthKey: ReceivablesMonthKey = useMemo(
    () => (selectedMonth === 'auto' ? resolveLatestAvailableMonth(liveResp) : selectedMonth),
    [selectedMonth, liveResp]
  );

  const points = useMemo(
    () => buildIndustrialReceivablesSeries(liveResp, activeMonthKey),
    [liveResp, activeMonthKey]
  );

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'industrial-receivables-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const loadLive = useCallback(async (forceRefresh: boolean = false) => {
    setIsLoading(true);
    try {
      const resp = await fetchIndustrialReceivablesLive(forceRefresh);
      if (resp) setLiveResp(resp);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setHoveredYear(null);
    setSelectedMonth('auto');
    setLiveResp(loadCachedIndustrialReceivables());
    void loadLive(true);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadLive(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [open, loadLive]);

  const stats = useMemo(() => {
    if (points.length === 0) return null;
    const first = points[0];
    const latest = points[points.length - 1];
    let trough = points[0];
    for (const p of points) {
      if (p.collectionDays < trough.collectionDays) trough = p;
    }
    const yearsSinceFirst = Math.max(1, latest.year - first.year);
    const yearsSinceTrough = Math.max(1, latest.year - trough.year);
    const balGain = Number((latest.balanceTrillion - first.balanceTrillion).toFixed(2));
    const balGainPct = Number(((balGain / first.balanceTrillion) * 100).toFixed(1));
    const daysRise = Number((latest.collectionDays - trough.collectionDays).toFixed(1));
    const firstCross30 = points.find((p) => p.balanceTrillion >= 30) || null;
    const prevYearNov = INDUSTRIAL_RECEIVABLES_BASELINES[11].find((p) => p.year === 2025) || null;
    return {
      first,
      latest,
      trough,
      yearsSinceFirst,
      yearsSinceTrough,
      balGain,
      balGainPct,
      daysRise,
      firstCross30,
      prevYearNov,
    };
  }, [points]);

  if (!open || points.length === 0 || !stats) return null;

  const activePt =
    hoveredYear !== null
      ? points.find((p) => p.year === hoveredYear) || stats.latest
      : stats.latest;

  const formatPeriodShort = (yr: number, mo: number) => {
    if (isZh) return mo === 12 ? `${yr}年末` : `${yr}年${mo}月末`;
    return mo === 12 ? `${yr} YE` : `${yr}-M${mo}`;
  };

  const titleMonthTag =
    activeMonthKey === 12
      ? isZh
        ? '12月'
        : 'Dec'
      : isZh
      ? `${activeMonthKey}月`
      : `M${activeMonthKey}`;

  const title = isTw
    ? `規上工業應收帳款規模與回收期（${titleMonthTag}）`
    : isZh
    ? `规上工业应收账款规模与回收期（${titleMonthTag}）`
    : `Industrial Receivables & Collection (${titleMonthTag})`;

  const latestLiveTag = liveResp?.latestLive
    ? `${isZh ? '最新公布' : 'Latest'}: ${liveResp.latestLive.periodLabel}`
    : `${stats.first.year}–${stats.latest.year}${isZh ? `年${activeMonthKey === 12 ? '末' : `${activeMonthKey}月末`}` : ` M${activeMonthKey}`}`;

  const subtitle = isTw
    ? `國家統計局 · ${latestLiveTag}`
    : isZh
    ? `国家统计局 · ${latestLiveTag}`
    : `NBS · ${latestLiveTag}`;

  // Dynamic caliber note derived from live series (no stale hardcoded thresholds)
  const caliberParts: string[] = [];
  if (isTw) {
    caliberParts.push('口徑：統計局自2020年起單列“應收帳款”');
    if (stats.prevYearNov) {
      caliberParts.push(`2025年11月末達${stats.prevYearNov.balanceTrillion.toFixed(2)}萬億元`);
    }
    if (stats.firstCross30) {
      caliberParts.push(
        `${formatPeriodShort(stats.firstCross30.year, stats.firstCross30.month)}首破30萬億關口（${stats.firstCross30.balanceTrillion.toFixed(2)}萬億元）`
      );
    }
  } else if (isZh) {
    caliberParts.push('口径：统计局自2020年起单列“应收账款”');
    if (stats.prevYearNov) {
      caliberParts.push(`2025年11月末达${stats.prevYearNov.balanceTrillion.toFixed(2)}万亿元`);
    }
    if (stats.firstCross30) {
      caliberParts.push(
        `${formatPeriodShort(stats.firstCross30.year, stats.firstCross30.month)}首破30万亿关口（${stats.firstCross30.balanceTrillion.toFixed(2)}万亿元）`
      );
    }
  } else {
    caliberParts.push('Scope: NBS reports accounts receivable separately since 2020');
    if (stats.prevYearNov) {
      caliberParts.push(`Nov 2025: ${stats.prevYearNov.balanceTrillion.toFixed(2)}T`);
    }
    if (stats.firstCross30) {
      caliberParts.push(
        `First >30T in ${formatPeriodShort(stats.firstCross30.year, stats.firstCross30.month)} (${stats.firstCross30.balanceTrillion.toFixed(2)}T)`
      );
    }
  }
  const caliberNote = caliberParts.join(isZh ? '；' : '; ') + (isZh ? '。' : '.');

  // Dual-axis SVG geometry harmonized with PrivateInvShareModal / MacroAnalysisModal
  const VB_W = 660;
  const VB_H = 310;
  const PAD_L = 54;
  const PAD_R = 48;
  const PAD_T = 56;
  const PAD_B = 42;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const rawMaxBal = Math.max(30, ...points.map((p) => p.balanceTrillion));
  const leftMax = Math.ceil((rawMaxBal + 4) / 5) * 5;
  const leftTicks: number[] = [];
  for (let v = 0; v <= leftMax; v += 10) leftTicks.push(v);

  const rawMaxDays = Math.max(75, ...points.map((p) => p.collectionDays));
  const rightMax = Math.ceil((rawMaxDays + 5) / 20) * 20;
  const rightTicks: number[] = [];
  for (let v = 0; v <= rightMax; v += 20) rightTicks.push(v);

  const mapLeftY = (val: number) => PAD_T + ((leftMax - val) / leftMax) * PLOT_H;
  const mapRightY = (val: number) => PAD_T + ((rightMax - val) / rightMax) * PLOT_H;

  const count = points.length;
  const slotW = PLOT_W / Math.max(1, count);
  const barW = Math.min(50, slotW * 0.56);
  const mapX = (idx: number) => PAD_L + slotW * idx + slotW / 2;

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(idx).toFixed(2)} ${mapRightY(p.collectionDays).toFixed(2)}`)
    .join(' ');

  const threshold30Y = mapLeftY(30);
  const baseLineY = PAD_T + PLOT_H;
  const troughIdx = points.findIndex((p) => p.year === stats.trough.year);
  const midIdx = Math.min(count - 2, Math.max(1, Math.floor(count / 2)));
  const lastIdx = count - 1;

  const getDayLabelOffset = (idx: number): number => {
    if (idx === 0) return -11;
    if (idx === troughIdx) return 16;
    if (idx === lastIdx) return -14;
    if (idx === midIdx) return 16;
    return -11;
  };

  const shouldShowDayLabel = (idx: number): boolean =>
    idx === 0 ||
    idx === troughIdx ||
    idx === midIdx ||
    idx === lastIdx ||
    (hoveredYear !== null && points[idx].year === hoveredYear);

  const fmtSigned = (val: number | null, suffix: string) => {
    if (val === null || !Number.isFinite(val)) return '--';
    return `${val > 0 ? '+' : ''}${val.toFixed(1)}${suffix}`;
  };

  // Dynamic 4th KPI tile: show live private-firm days if available on active point, else cumulative gain vs base year
  const showActivePrivateDays =
    typeof activePt.privateDays === 'number' && Number.isFinite(activePt.privateDays);

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto landscape:overflow-hidden px-2.5 sm:px-5 pt-[max(1.15rem,calc(env(safe-area-inset-top)+0.6rem))] pb-[max(1.15rem,calc(env(safe-area-inset-bottom)+0.6rem))] sm:pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] sm:pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] [@media(max-height:560px)]:py-2.5 [@media(max-height:560px)]:px-3 landscape:pt-[max(0.45rem,calc(env(safe-area-inset-top)+0.2rem))] landscape:pb-[max(0.45rem,calc(env(safe-area-inset-bottom)+0.2rem))] landscape:pl-[max(0.6rem,calc(env(safe-area-inset-left)+0.25rem))] landscape:pr-[max(0.6rem,calc(env(safe-area-inset-right)+0.25rem))] bg-black/60 backdrop-blur-md select-none animate-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="econ-modal-cq my-auto landscape:my-0 w-full max-w-2xl lg:max-w-4xl xl:max-w-5xl landscape:max-w-[min(96vw,1240px)] max-h-[calc(100dvh-2.4rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] sm:max-h-[min(860px,calc(100dvh-3.2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] landscape:h-full landscape:max-h-[min(820px,100%)] landscape:min-h-0 flex flex-col overflow-hidden rounded-2xl bg-[#F2F2F7]/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-black backdrop-blur-2xl backdrop-saturate-180 border border-black/[0.06] dark:border-white/[0.09] shadow-2xl p-2.5 sm:p-4 landscape:p-2.5 lg:landscape:p-3.5 gap-1.5 sm:gap-2 landscape:gap-1.5 lg:landscape:gap-2 animate-modal-sheet"
      >
        {/* Header (unified with MacroAnalysisModal, no red vertical bar) */}
        <div className="shrink-0 flex items-center justify-between gap-2 pb-1.5 border-b border-black/[0.08] dark:border-white/[0.1]">
          <div className="min-w-0 flex-1">
            <h2 className="econ-modal-title [@media(max-height:560px)]:text-sm font-bold tracking-tight text-neutral-900 dark:text-neutral-50 leading-tight truncate">
              {title}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10.5px] sm:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums landscape:hidden">
              <span className="font-mono tracking-wide">Industrial Accounts Receivable</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{subtitle}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadLive(true)}
              disabled={isLoading}
              title={isTw ? '實時同步數據' : isZh ? '实时同步数据' : 'Sync Live Data'}
              aria-label={isTw ? '實時同步數據' : isZh ? '实时同步数据' : 'Sync Live Data'}
              className="w-8 h-8 sm:w-9 sm:h-9 [@media(max-height:560px)]:w-8 [@media(max-height:560px)]:h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <CircleCloseButton onClick={handleClose} dataBack ariaLabel={isZh ? '关闭' : 'Close'} />
          </div>
        </div>

        {/* Compact Single-Row KPI Summary Strip (portrait only; landscape lives inside right col-span-5 panel) */}
        <div className="shrink-0 grid grid-cols-3 gap-1 sm:gap-1.5 text-center landscape:hidden">
          <div className="min-w-0 rounded-xl bg-blue-500/8 dark:bg-blue-500/12 border border-blue-500/20 px-1.5 sm:px-2 py-1 sm:py-1.5">
            <div className="text-[9.5px] sm:text-[10px] text-blue-700 dark:text-blue-300 truncate leading-tight">
              {isTw ? '應收帳款餘額' : isZh ? '应收账款余额' : 'Balance'}
            </div>
            <div className="text-[11px] sm:text-sm font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-300 leading-tight truncate mt-0.5">
              {activePt.balanceTrillion.toFixed(2)}{isZh ? '万亿' : 'T'}
              <span className="hidden sm:inline ms-1 text-[10px] font-semibold opacity-80">
                ({fmtSigned(activePt.balanceYoYPct, '%')})
              </span>
            </div>
            <div className="sm:hidden text-[9px] font-semibold font-mono tabular-nums text-blue-700/80 dark:text-blue-300/80 leading-none mt-0.5 truncate">
              {fmtSigned(activePt.balanceYoYPct, '%')}
            </div>
          </div>
          <div className="min-w-0 rounded-xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/20 px-1.5 sm:px-2 py-1 sm:py-1.5">
            <div className="text-[9.5px] sm:text-[10px] text-rose-700 dark:text-rose-300 truncate leading-tight">
              {isTw ? '平均回收期' : isZh ? '平均回收期' : 'Avg Days'}
            </div>
            <div className="text-[11px] sm:text-sm font-extrabold font-mono tabular-nums text-rose-700 dark:text-rose-300 leading-tight truncate mt-0.5">
              {activePt.collectionDays.toFixed(1)}{isZh ? '天' : 'd'}
              <span className="hidden sm:inline ms-1 text-[10px] font-semibold opacity-80">
                ({fmtSigned(activePt.daysYoYDelta, isZh ? '天' : 'd')})
              </span>
            </div>
            <div className="sm:hidden text-[9px] font-semibold font-mono tabular-nums text-rose-700/80 dark:text-rose-300/80 leading-none mt-0.5 truncate">
              {fmtSigned(activePt.daysYoYDelta, isZh ? '天' : 'd')}
            </div>
          </div>
          <div className="min-w-0 rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] px-1.5 sm:px-2 py-1 sm:py-1.5">
            <div className="text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
              {showActivePrivateDays
                ? isTw
                  ? '私企 / 國企'
                  : isZh
                  ? '私企 / 国企'
                  : 'Priv / SOE'
                : isTw
                ? `較${stats.first.year}淨增`
                : isZh
                ? `较${stats.first.year}净增`
                : `vs ${stats.first.year}`}
            </div>
            <div className="text-[10.5px] sm:text-xs font-bold font-mono tabular-nums text-neutral-800 dark:text-neutral-200 leading-tight truncate mt-0.5">
              {showActivePrivateDays
                ? `${activePt.privateDays!.toFixed(1)}${isZh ? '天' : 'd'}${
                    typeof activePt.soeDays === 'number'
                      ? ` / ${activePt.soeDays.toFixed(1)}${isZh ? '天' : 'd'}`
                      : ''
                  }`
                : (
                  <>
                    +{stats.balGain.toFixed(2)}{isZh ? '万亿' : 'T'}
                    <span className="hidden sm:inline ms-1 text-[10px] font-semibold opacity-80">
                      (+{stats.balGainPct.toFixed(1)}%)
                    </span>
                  </>
                )}
            </div>
            {!showActivePrivateDays && (
              <div className="sm:hidden text-[9px] font-semibold font-mono tabular-nums text-neutral-500 dark:text-neutral-400 leading-none mt-0.5 truncate">
                +{stats.balGainPct.toFixed(1)}%
              </div>
            )}
          </div>
        </div>

        {/* Main White Chart Card */}
        <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2 sm:p-3 landscape:p-2 lg:landscape:p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] landscape:pb-2 lg:landscape:pb-3 flex flex-col gap-1.5 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch overflow-y-auto overscroll-contain relative landscape:overflow-hidden">
          {isLoading && (
            <div className="absolute top-2 end-2 z-10 w-4 h-4 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
          )}

          <div className="contents landscape:flex landscape:flex-col landscape:gap-1.5 landscape:col-span-7 landscape:min-h-0 landscape:h-full landscape:overflow-hidden">
          {/* Legend + Same-Month Period Switcher */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-[10.5px] sm:text-[11px] text-neutral-700 dark:text-neutral-200">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="inline-flex items-center gap-0.5">
                  <span className="w-2 h-2.5 rounded-[1.5px]" style={{ backgroundColor: BAR_COLOR_HIST }} />
                  <span className="w-2 h-2.5 rounded-[1.5px]" style={{ backgroundColor: BAR_COLOR_LATEST }} />
                </span>
                <span>{isTw ? '應收帳款餘額 (左軸·萬億)' : isZh ? '应收账款余额 (左轴·万亿)' : 'Balance (Left·T)'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className="inline-flex items-center relative w-4 h-2.5">
                  <span className="w-full h-[2.5px] rounded-full" style={{ backgroundColor: LINE_COLOR }} />
                  <span
                    className="w-2 h-2 rounded-full absolute left-1/2 -translate-x-1/2 border border-white dark:border-[#2C2C2E]"
                    style={{ backgroundColor: LINE_COLOR }}
                  />
                </span>
                <span>{isTw ? '平均回收期 (右軸·天)' : isZh ? '平均回收期 (右轴·天)' : 'Avg Days (Right·d)'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] text-neutral-500 dark:text-neutral-400">
                <span className="w-3.5 h-0 border-t-[1.5px] border-dashed border-neutral-500 dark:border-neutral-400" />
                <span>{isTw ? '30萬億關口' : isZh ? '30万亿关口' : '30T Line'}</span>
              </span>
            </div>

            {/* Same-month seasonal comparison selector (auto-tracks latest live NBS release) */}
            <div className="inline-flex items-center rounded-lg bg-black/[0.04] dark:bg-white/[0.08] p-0.5 text-[10px] font-semibold">
              {MONTH_KEYS.map((mk) => {
                const isSelected = activeMonthKey === mk;
                return (
                  <button
                    key={mk}
                    type="button"
                    onClick={() => {
                      setSelectedMonth(mk);
                      setHoveredYear(null);
                    }}
                    className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-xs'
                        : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                    }`}
                  >
                    {isZh ? (mk === 12 ? '年末' : `${mk}月末`) : mk === 12 ? 'YE' : `M${mk}`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dual-Axis Combo SVG Chart */}
          <div
            className="econ-chart-cq flex-1 min-h-[190px] [@media(max-height:540px)]:min-h-[145px] flex items-center justify-center overflow-hidden landscape:min-h-0"
            onMouseLeave={() => setHoveredYear(null)}
          >
            <svg
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="econ-svg-responsive econ-svg-tall touch-none cursor-pointer"
            >
              {/* Left Y-axis gridlines & labels */}
              {leftTicks.map((tick) => {
                const y = mapLeftY(tick);
                const isZero = tick === 0;
                const is30 = tick === 30;
                return (
                  <g key={`l-${tick}`}>
                    {!is30 && (
                      <line
                        x1={PAD_L}
                        x2={VB_W - PAD_R}
                        y1={y}
                        y2={y}
                        stroke="currentColor"
                        className={
                          isZero
                            ? 'text-neutral-500/80 dark:text-neutral-400/80'
                            : 'text-neutral-300/70 dark:text-neutral-700/70'
                        }
                        strokeWidth={isZero ? 1.2 : 0.8}
                        strokeDasharray={isZero ? undefined : '2 3'}
                      />
                    )}
                    <text
                      x={PAD_L - 7}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-blue-600/90 dark:fill-blue-400/90 text-[10px] font-semibold font-mono tabular-nums"
                    >
                      {tick}
                      {isZh ? '万亿' : 'T'}
                    </text>
                  </g>
                );
              })}

              {/* Right Y-axis labels */}
              {rightTicks.map((tick) => {
                const y = mapRightY(tick);
                return (
                  <text
                    key={`r-${tick}`}
                    x={VB_W - PAD_R + 7}
                    y={y + 3.5}
                    textAnchor="start"
                    className="fill-rose-600/90 dark:fill-rose-400/90 text-[10px] font-semibold font-mono tabular-nums"
                  >
                    {tick}
                    {isZh ? '天' : 'd'}
                  </text>
                );
              })}

              {/* 30 Trillion Threshold Dashed Line */}
              {leftMax >= 30 && (
                <g>
                  <line
                    x1={PAD_L}
                    x2={VB_W - PAD_R}
                    y1={threshold30Y}
                    y2={threshold30Y}
                    stroke="currentColor"
                    className="text-neutral-500/85 dark:text-neutral-400/85"
                    strokeWidth="1.25"
                    strokeDasharray="5 3"
                  />
                  <text
                    x={PAD_L + 6}
                    y={threshold30Y - 5}
                    textAnchor="start"
                    className="fill-neutral-600 dark:fill-neutral-300 text-[9.5px] font-semibold"
                  >
                    {isTw ? '30萬億元關口' : isZh ? '30万亿元关口' : '30T Threshold'}
                  </text>
                </g>
              )}

              {/* Dynamic Callout Annotations */}
              {points.length >= 4 && (
                <>
                  <g className="pointer-events-none">
                    <path
                      d={`M ${mapX(midIdx) - 46} ${PAD_T - 10} Q ${mapX(midIdx) - 8} ${PAD_T + 10} ${mapX(midIdx)} ${mapRightY(points[midIdx].collectionDays) - 6}`}
                      fill="none"
                      stroke="currentColor"
                      className="text-rose-500/60 dark:text-rose-400/60"
                      strokeWidth="1"
                    />
                    <text
                      x={mapX(midIdx) - 54}
                      y={PAD_T - 34}
                      textAnchor="middle"
                      className="fill-rose-600 dark:fill-rose-300 text-[9.5px] font-bold"
                    >
                      {isTw
                        ? `${stats.trough.year}年低點後連升${stats.yearsSinceTrough}年 · +${stats.daysRise.toFixed(1)}天`
                        : isZh
                        ? `${stats.trough.year}年低点后连升${stats.yearsSinceTrough}年 · +${stats.daysRise.toFixed(1)}天`
                        : `Up ${stats.yearsSinceTrough}y since ${stats.trough.year} · +${stats.daysRise.toFixed(1)}d`}
                    </text>
                    {typeof stats.latest.privateDays === 'number' && (
                      <text
                        x={mapX(midIdx) - 54}
                        y={PAD_T - 19}
                        textAnchor="middle"
                        className="fill-rose-600/85 dark:fill-rose-300/85 text-[9px] font-semibold"
                      >
                        {isTw
                          ? `私企回收期達${stats.latest.privateDays.toFixed(1)}天`
                          : isZh
                          ? `私企回收期达${stats.latest.privateDays.toFixed(1)}天`
                          : `Private firms: ${stats.latest.privateDays.toFixed(1)}d`}
                      </text>
                    )}
                  </g>

                  <g className="pointer-events-none">
                    <path
                      d={`M ${mapX(lastIdx) - 62} ${PAD_T - 10} Q ${mapX(lastIdx) - 34} ${PAD_T + 12} ${mapX(lastIdx) - barW * 0.3} ${mapLeftY(stats.latest.balanceTrillion) - 4}`}
                      fill="none"
                      stroke="currentColor"
                      className="text-blue-500/60 dark:text-blue-400/60"
                      strokeWidth="1"
                    />
                    <text
                      x={mapX(lastIdx) - 68}
                      y={PAD_T - 34}
                      textAnchor="middle"
                      className="fill-blue-600 dark:fill-blue-300 text-[9.5px] font-bold"
                    >
                      {stats.latest.balanceTrillion >= 30
                        ? isTw
                          ? '首破30萬億關口'
                          : isZh
                          ? '首破30万亿关口'
                          : 'First break >30T'
                        : `${stats.latest.balanceTrillion.toFixed(2)}${isZh ? '万亿' : 'T'}`}
                    </text>
                    <text
                      x={mapX(lastIdx) - 68}
                      y={PAD_T - 19}
                      textAnchor="middle"
                      className="fill-blue-600/85 dark:fill-blue-300/85 text-[9px] font-semibold"
                    >
                      {isTw
                        ? `${stats.yearsSinceFirst}年淨增${stats.balGain.toFixed(2)}萬億 (+${stats.balGainPct.toFixed(1)}%)`
                        : isZh
                        ? `${stats.yearsSinceFirst}年净增${stats.balGain.toFixed(2)}万亿 (+${stats.balGainPct.toFixed(1)}%)`
                        : `+${stats.balGain.toFixed(2)}T (+${stats.balGainPct.toFixed(1)}%)`}
                    </text>
                  </g>
                </>
              )}

              {/* Bars */}
              {points.map((pt, idx) => {
                const cx = mapX(idx);
                const barY = mapLeftY(pt.balanceTrillion);
                const barH = Math.max(0, baseLineY - barY);
                const isLatest = idx === lastIdx;
                const isActive = activePt.year === pt.year;
                const fill = isLatest ? BAR_COLOR_LATEST : BAR_COLOR_HIST;

                return (
                  <g
                    key={`bar-${pt.year}-${pt.month}`}
                    onMouseEnter={() => setHoveredYear(pt.year)}
                    onTouchStart={() => setHoveredYear(pt.year)}
                    onClick={() =>
                      setHoveredYear((prev) => (prev === pt.year ? null : pt.year))
                    }
                    className="cursor-pointer"
                  >
                    <rect
                      x={cx - slotW / 2}
                      y={PAD_T - 8}
                      width={slotW}
                      height={PLOT_H + PAD_B + 8}
                      fill="transparent"
                    />
                    <rect
                      x={cx - barW / 2}
                      y={barY}
                      width={barW}
                      height={barH}
                      rx={3}
                      fill={fill}
                      opacity={hoveredYear !== null && !isActive ? 0.55 : 1}
                      className="transition-opacity duration-150"
                    />
                    <text
                      x={cx}
                      y={barY + 17}
                      textAnchor="middle"
                      className={`text-[10.5px] font-bold font-mono tabular-nums pointer-events-none ${
                        isLatest ? 'fill-white' : 'fill-blue-950/90 dark:fill-slate-950'
                      }`}
                    >
                      {pt.balanceTrillion.toFixed(2)}
                    </text>

                    <text
                      x={cx}
                      y={baseLineY + 16}
                      textAnchor="middle"
                      className={`text-[10.5px] font-mono tabular-nums ${
                        isActive
                          ? 'fill-neutral-950 dark:fill-white font-bold'
                          : 'fill-neutral-700 dark:fill-neutral-300 font-medium'
                      }`}
                    >
                      {pt.year}
                    </text>
                    <text
                      x={cx}
                      y={baseLineY + 29}
                      textAnchor="middle"
                      className="fill-neutral-500 dark:fill-neutral-400 text-[9px] tabular-nums"
                    >
                      {isZh ? (pt.month === 12 ? '年末' : `${pt.month}月末`) : pt.month === 12 ? 'YE' : `M${pt.month}`}
                    </text>
                  </g>
                );
              })}

              {/* Collection Period Line */}
              <path
                d={linePath}
                fill="none"
                stroke={LINE_COLOR}
                strokeWidth="2.6"
                strokeLinejoin="round"
                strokeLinecap="round"
                className="pointer-events-none"
              />

              {/* Dots & Key Labels */}
              {points.map((pt, idx) => {
                const cx = mapX(idx);
                const cy = mapRightY(pt.collectionDays);
                const isLatest = idx === lastIdx;
                const isActive = activePt.year === pt.year;
                const showLabel = shouldShowDayLabel(idx);
                const dy = getDayLabelOffset(idx);

                return (
                  <g key={`dot-${pt.year}-${pt.month}`} className="pointer-events-none">
                    {isLatest && (
                      <circle cx={cx} cy={cy} r={9.5} fill={LINE_COLOR} fillOpacity="0.2" />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isLatest ? 5.2 : isActive ? 4.8 : 3.6}
                      fill={LINE_COLOR}
                      className="stroke-white dark:stroke-[#2C2C2E]"
                      strokeWidth={isLatest ? 2 : 1.5}
                    />
                    {showLabel && (
                      <text
                        x={cx}
                        y={cy + dy}
                        textAnchor="middle"
                        className={`font-mono tabular-nums ${
                          isLatest
                            ? 'fill-rose-600 dark:fill-rose-400 text-[11.5px] font-extrabold'
                            : 'fill-rose-600/90 dark:fill-rose-300 text-[10px] font-bold'
                        }`}
                      >
                        {pt.collectionDays.toFixed(1)}
                        {isZh ? '天' : 'd'}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          </div>

          <div className="contents landscape:flex landscape:flex-col landscape:justify-start landscape:gap-2 landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1">
          <p className="hidden landscape:block shrink-0 text-[10px] font-semibold text-neutral-600 dark:text-neutral-300 tabular-nums pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
            {subtitle}
          </p>
          {/* Landscape-only 3-Card KPI Strip */}
          <div className="hidden landscape:grid shrink-0 grid-cols-3 gap-1 text-center">
            <div className="min-w-0 rounded-xl bg-blue-500/8 dark:bg-blue-500/12 border border-blue-500/20 px-1.5 py-1">
              <div className="text-[9.5px] text-blue-700 dark:text-blue-300 truncate leading-tight">
                {isTw ? '應收帳款餘額' : isZh ? '应收账款余额' : 'Balance'}
              </div>
              <div className="text-xs font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-300 leading-tight truncate mt-0.5">
                {activePt.balanceTrillion.toFixed(2)}{isZh ? '万亿' : 'T'}
              </div>
              <div className="text-[9px] font-semibold font-mono tabular-nums text-blue-700/80 dark:text-blue-300/80 leading-none mt-0.5 truncate">
                {fmtSigned(activePt.balanceYoYPct, '%')}
              </div>
            </div>
            <div className="min-w-0 rounded-xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/20 px-1.5 py-1">
              <div className="text-[9.5px] text-rose-700 dark:text-rose-300 truncate leading-tight">
                {isTw ? '平均回收期' : isZh ? '平均回收期' : 'Avg Days'}
              </div>
              <div className="text-xs font-extrabold font-mono tabular-nums text-rose-700 dark:text-rose-300 leading-tight truncate mt-0.5">
                {activePt.collectionDays.toFixed(1)}{isZh ? '天' : 'd'}
              </div>
              <div className="text-[9px] font-semibold font-mono tabular-nums text-rose-700/80 dark:text-rose-300/80 leading-none mt-0.5 truncate">
                {fmtSigned(activePt.daysYoYDelta, isZh ? '天' : 'd')}
              </div>
            </div>
            <div className="min-w-0 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.09] px-1.5 py-1">
              <div className="text-[9.5px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
                {showActivePrivateDays
                  ? isTw
                    ? '私企 / 國企'
                    : isZh
                    ? '私企 / 国企'
                    : 'Priv / SOE'
                  : isTw
                  ? `較${stats.first.year}淨增`
                  : isZh
                  ? `较${stats.first.year}净增`
                  : `vs ${stats.first.year}`}
              </div>
              <div className="text-[10.5px] font-bold font-mono tabular-nums text-neutral-800 dark:text-neutral-200 leading-tight truncate mt-0.5">
                {showActivePrivateDays
                  ? `${activePt.privateDays!.toFixed(1)}${isZh ? '天' : 'd'}${
                      typeof activePt.soeDays === 'number'
                        ? `/${activePt.soeDays.toFixed(1)}${isZh ? '天' : 'd'}`
                        : ''
                    }`
                  : `+${stats.balGain.toFixed(2)}${isZh ? '万亿' : 'T'}`}
              </div>
              {!showActivePrivateDays && (
                <div className="text-[9px] font-semibold font-mono tabular-nums text-neutral-500 dark:text-neutral-400 leading-none mt-0.5 truncate">
                  +{stats.balGainPct.toFixed(1)}%
                </div>
              )}
            </div>
          </div>
          {/* Compact Scrollable Data Table */}
          <div className="shrink-0 overflow-x-auto rounded-xl border border-black/[0.06] dark:border-white/[0.09]">
            <table className="w-full min-w-[460px] landscape:min-w-0 text-[10.5px] sm:text-[11px] landscape:text-[10px] font-mono tabular-nums border-collapse">
              <thead>
                <tr className="bg-black/[0.03] dark:bg-white/[0.06] text-neutral-600 dark:text-neutral-300 font-sans">
                  <th className="py-1 px-2 landscape:py-0.5 landscape:px-1.5 text-start font-semibold">
                    {isZh ? '统计期' : 'Period'}
                  </th>
                  {points.map((pt) => (
                    <th
                      key={`${pt.year}-${pt.month}`}
                      onClick={() => setHoveredYear(pt.year)}
                      className={`py-1 px-1 landscape:py-0.5 landscape:px-0.5 text-center font-semibold cursor-pointer whitespace-nowrap ${
                        activePt.year === pt.year ? 'text-blue-600 dark:text-blue-400' : ''
                      }`}
                    >
                      {pt.year}({pt.month === 12 ? (isZh ? '年末' : 'YE') : `${pt.month}月`})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-black/[0.05] dark:border-white/[0.09]">
                  <td className="py-1 px-2 landscape:py-0.5 landscape:px-1.5 font-sans font-semibold text-blue-700 dark:text-blue-300 whitespace-nowrap">
                    {isZh ? '余额(万亿)' : 'Bal(T)'}
                  </td>
                  {points.map((pt) => (
                    <td
                      key={`${pt.year}-${pt.month}`}
                      className={`py-1 px-1 landscape:py-0.5 landscape:px-0.5 text-center ${
                        activePt.year === pt.year
                          ? 'font-bold text-blue-700 dark:text-blue-300 bg-blue-500/10'
                          : 'text-neutral-800 dark:text-neutral-200'
                      }`}
                    >
                      {pt.balanceTrillion.toFixed(2)}
                    </td>
                  ))}
                </tr>
                <tr className="border-t border-black/[0.05] dark:border-white/[0.09]">
                  <td className="py-1 px-2 landscape:py-0.5 landscape:px-1.5 font-sans font-semibold text-rose-700 dark:text-rose-300 whitespace-nowrap">
                    {isZh ? '回收期(天)' : 'Days'}
                  </td>
                  {points.map((pt) => (
                    <td
                      key={`${pt.year}-${pt.month}`}
                      className={`py-1 px-1 landscape:py-0.5 landscape:px-0.5 text-center ${
                        activePt.year === pt.year
                          ? 'font-bold text-rose-700 dark:text-rose-300 bg-rose-500/10'
                          : 'text-neutral-800 dark:text-neutral-200'
                      }`}
                    >
                      {pt.collectionDays.toFixed(1)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>

          <p className="shrink-0 text-[10px] text-neutral-500 dark:text-neutral-400 leading-snug">
            {caliberNote}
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
