import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { Language } from '../types/calendar';
import { isChineseLocale, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';

interface FranchiseProfitModalProps {
  open: boolean;
  language: Language;
  latestRetailVal?: string;
  latestRetailPeriod?: string;
  onRefreshMacro?: () => void | Promise<void>;
  onClose: () => void;
}

const SALES_TIERS = [25, 30, 35, 40] as const;
const BASE_SALES = 30;
const BASE_GROSS_MARGIN = 19.5;
const PREV_GROSS_MARGIN = 18.5;
const BASE_OPEX = 4.0;
const INIT_INV_MIN = 80;
const INIT_INV_MAX = 90;
const FIRST_STOCK = 40;
const INIT_INV_MID = (INIT_INV_MIN + INIT_INV_MAX) / 2; // 85万
const EX_STOCK_MID = INIT_INV_MID - FIRST_STOCK; // 45万

const BLUE = '#4598DC';
const GREEN = '#4AC885';
const ROSE = '#C95A77';

type MarginMode = 'current' | 'previous';

interface UnitEconomics {
  sales: number;
  grossMarginPct: number;
  cogs: number;
  grossProfit: number;
  opex: number;
  netProfit: number;
  netMarginPct: number;
  exStockYears: number | null;
  inclStockYears: number | null;
}

function calcEconomics(sales: number, grossMarginPct: number): UnitEconomics {
  const grossProfit = Number(((sales * grossMarginPct) / 100).toFixed(2));
  const cogs = Number((sales - grossProfit).toFixed(2));
  const opex = BASE_OPEX;
  const netProfit = Number((grossProfit - opex).toFixed(2));
  const netMarginPct = sales > 0 ? Number(((netProfit / sales) * 100).toFixed(1)) : 0;
  const exStockYears =
    netProfit > 0 ? Number((EX_STOCK_MID / (netProfit * 12)).toFixed(1)) : null;
  const inclStockYears =
    netProfit > 0 ? Number((INIT_INV_MID / (netProfit * 12)).toFixed(1)) : null;

  return {
    sales,
    grossMarginPct,
    cogs,
    grossProfit,
    opex,
    netProfit,
    netMarginPct,
    exStockYears,
    inclStockYears,
  };
}

function formatWan(val: number, isBaselineApprox: boolean, isZh: boolean): string {
  const rounded = isBaselineApprox ? Math.round(val) : Number(val.toFixed(1));
  const txt = Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
  return isBaselineApprox ? (isZh ? `约${txt}` : `~${txt}`) : txt;
}

export const FranchiseProfitModal: React.FC<FranchiseProfitModalProps> = ({
  open,
  language,
  latestRetailVal,
  latestRetailPeriod,
  onRefreshMacro,
  onClose,
}) => {
  const isZh = isChineseLocale(language);
  const isTw = language === 'zh-TW';
  const isRtl = isRtlLanguage(language);

  const [salesTier, setSalesTier] = useState<number>(BASE_SALES);
  const [marginMode, setMarginMode] = useState<MarginMode>('current');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const unregisterBackSync = useSystemBackLayer(
    open,
    onClose,
    BACK_PRIORITY.INNER_OVERLAY + 10,
    'franchise-profit-modal'
  );

  const handleClose = useCallback(() => {
    unregisterBackSync();
    onClose();
  }, [unregisterBackSync, onClose]);

  const handleRefresh = useCallback(async () => {
    if (!onRefreshMacro || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefreshMacro();
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 380);
    }
  }, [onRefreshMacro, isRefreshing]);

  useEffect(() => {
    if (!open) return;
    setSalesTier(BASE_SALES);
    setMarginMode('current');
  }, [open]);

  const activeMarginPct = marginMode === 'current' ? BASE_GROSS_MARGIN : PREV_GROSS_MARGIN;
  const isBaseline = salesTier === BASE_SALES && marginMode === 'current';

  const econ = useMemo(
    () => calcEconomics(salesTier, activeMarginPct),
    [salesTier, activeMarginPct]
  );

  if (!open) return null;

  // Title & Copy
  const title = isTw
    ? '中國量販零食加盟店單店盈利與回本週期'
    : isZh
    ? '中国量贩零食加盟店单店盈利与回本周期'
    : 'Snack Franchise Unit Economics & Payback';

  const sourceLabel = isTw ? '數據來源：高盛' : isZh ? '数据来源：高盛' : 'Source: Goldman Sachs';
  const retailCtx =
    latestRetailVal && latestRetailVal !== '--'
      ? isTw
        ? `社零最新${latestRetailPeriod ? `(${latestRetailPeriod})` : ''} ${latestRetailVal}`
        : isZh
        ? `社零最新${latestRetailPeriod ? `(${latestRetailPeriod})` : ''} ${latestRetailVal}`
        : `Retail Sales${latestRetailPeriod ? ` (${latestRetailPeriod})` : ''} ${latestRetailVal}`
      : '';
  const subtitle = retailCtx ? `${sourceLabel} · ${retailCtx}` : sourceLabel;

  // Match Goldman Sachs rounded display values cleanly at exact baseline (30万, 19.5%)
  // Exact calc: 30 * 19.5% = 5.85 (≈6), COGS = 24.15 (≈-24), OpEx = 4, Net = 1.85 (≈2, 6.2%–6.7%),
  // Ex-stock payback = 45 / (1.85 * 12) = 2.0y, Incl-stock = 85 / (1.85 * 12) = 3.8y (≈4y)
  const displaySales = isBaseline ? 30 : econ.sales;
  const displayCogs = isBaseline ? 24 : econ.cogs;
  const displayGross = isBaseline ? 6 : econ.grossProfit;
  const displayOpex = isBaseline ? 4 : econ.opex;
  const displayNet = isBaseline ? 2 : econ.netProfit;
  const displayNetMargin = isBaseline ? 6.7 : econ.netMarginPct;
  const displayExStockLabel =
    econ.exStockYears === null
      ? isZh
        ? '无法回本'
        : 'N/A'
      : isBaseline
      ? isZh
        ? '约2年'
        : '~2y'
      : isZh
      ? `约${econ.exStockYears.toFixed(1)}年`
      : `~${econ.exStockYears.toFixed(1)}y`;
  const displayInclStockLabel =
    econ.inclStockYears === null
      ? isZh
        ? '无法回本'
        : 'N/A'
      : isBaseline
      ? isZh
        ? '约4年'
        : '~4y'
      : isZh
      ? `约${econ.inclStockYears.toFixed(1)}年`
      : `~${econ.inclStockYears.toFixed(1)}y`;

  // Waterfall SVG Geometry
  const VB_W = 640;
  const VB_H = 228;
  const PAD_L = 40;
  const PAD_R = 16;
  const PAD_T = 26;
  const PAD_B = 34;
  const PLOT_W = VB_W - PAD_L - PAD_R;
  const PLOT_H = VB_H - PAD_T - PAD_B;

  const yMaxRaw = Math.max(35, Math.ceil((salesTier + 5) / 5) * 5);
  const yMinRaw = econ.netProfit < 0 ? Math.floor((econ.netProfit - 2) / 5) * 5 : 0;
  const ySpan = Math.max(10, yMaxRaw - yMinRaw);
  const yStep = yMaxRaw > 40 ? 10 : 5;
  const yTicks: number[] = [];
  for (let t = yMinRaw; t <= yMaxRaw + 0.001; t += yStep) {
    yTicks.push(Math.abs(t) < 1e-6 ? 0 : t);
  }
  if (!yTicks.includes(0)) {
    yTicks.push(0);
    yTicks.sort((a, b) => a - b);
  }

  const mapY = (val: number) => PAD_T + ((yMaxRaw - val) / ySpan) * PLOT_H;
  const zeroY = mapY(0);

  const slotW = PLOT_W / 5;
  const barW = Math.min(68, slotW * 0.62);
  const centerOf = (i: number) => PAD_L + (i + 0.5) * slotW;

  const wfBars = [
    {
      key: 'sales',
      x: centerOf(0) - barW / 2,
      yTop: mapY(displaySales),
      yBot: zeroY,
      color: BLUE,
      valueText: formatWan(displaySales, isBaseline, isZh),
      labelColorClass: 'fill-neutral-900 dark:fill-neutral-100',
      labelLines: isTw ? ['月銷售額'] : isZh ? ['月销售额'] : ['Monthly Sales'],
      valueAbove: true,
    },
    {
      key: 'cogs',
      x: centerOf(1) - barW / 2,
      yTop: mapY(displaySales),
      yBot: mapY(displaySales - displayCogs),
      color: GREEN,
      valueText: `-${isBaseline ? '24' : displayCogs.toFixed(1)}`,
      labelColorClass: 'fill-emerald-600 dark:fill-emerald-400',
      labelLines: isTw ? ['商品成本'] : isZh ? ['商品成本'] : ['COGS'],
      valueAbove: true,
    },
    {
      key: 'gross',
      x: centerOf(2) - barW / 2,
      yTop: mapY(displayGross),
      yBot: zeroY,
      color: BLUE,
      valueText: formatWan(displayGross, isBaseline, isZh),
      labelColorClass: 'fill-neutral-900 dark:fill-neutral-100',
      labelLines: isTw ? ['月毛利'] : isZh ? ['月毛利'] : ['Gross Profit'],
      valueAbove: true,
    },
    {
      key: 'opex',
      x: centerOf(3) - barW / 2,
      yTop: mapY(displayGross),
      yBot: mapY(Math.min(displayGross, displayGross - displayOpex)),
      color: GREEN,
      valueText: `-${isBaseline ? '4' : displayOpex.toFixed(1)}`,
      labelColorClass: 'fill-emerald-600 dark:fill-emerald-400',
      labelLines: isTw
        ? ['人工房租', '水電等']
        : isZh
        ? ['人工房租', '水电等']
        : ['Labor, Rent', '& Utilities'],
      valueAbove: true,
    },
    {
      key: 'net',
      x: centerOf(4) - barW / 2,
      yTop: displayNet >= 0 ? mapY(displayNet) : zeroY,
      yBot: displayNet >= 0 ? zeroY : mapY(displayNet),
      color: ROSE,
      valueText: formatWan(displayNet, isBaseline, isZh),
      labelColorClass: 'fill-rose-600 dark:fill-rose-400',
      labelLines: isTw ? ['月淨利'] : isZh ? ['月净利'] : ['Net Profit'],
      valueAbove: displayNet >= 0,
    },
  ];

  // Payback horizontal bars scale (max 5.5 years for crisp comparison)
  const paybackMaxYears = 5.0;
  const exStockPct =
    econ.exStockYears === null
      ? 100
      : Math.min(100, Math.max(20, ((isBaseline ? 2.0 : econ.exStockYears) / paybackMaxYears) * 100));
  const inclStockPct =
    econ.inclStockYears === null
      ? 100
      : Math.min(100, Math.max(24, ((isBaseline ? 4.0 : econ.inclStockYears) / paybackMaxYears) * 100));

  const grossCalloutX = centerOf(2);
  const grossCalloutY = Math.max(PAD_T + 20, mapY(displayGross) - 46);
  const netCalloutW = 104;
  const netCalloutH = 38;
  const netCalloutX = VB_W - PAD_R - netCalloutW - 2;
  const netCalloutY = Math.max(PAD_T + 26, Math.min(zeroY - netCalloutH - 36, mapY(yMaxRaw * 0.45)));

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
        {/* Header — unified frosted-glass modal chrome (no red vertical bar) */}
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
            {onRefreshMacro && (
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={isRefreshing}
                title={isTw ? '實時同步數據' : isZh ? '实时同步数据' : 'Sync Live Data'}
                aria-label={isTw ? '實時同步數據' : isZh ? '实时同步数据' : 'Sync Live Data'}
                className="w-7 h-7 sm:w-8 sm:h-8 [@media(max-height:540px)]:w-6.5 [@media(max-height:540px)]:h-6.5 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
            <CircleCloseButton onClick={handleClose} dataBack ariaLabel={isZh ? '关闭' : 'Close'} />
          </div>
        </div>

        {/* Single-Row Compact 3-Card KPI Strip (portrait only; landscape lives inside right col-span-5 panel) */}
        <div className="shrink-0 grid grid-cols-3 gap-1 sm:gap-1.5 text-center landscape:hidden">
          <div className="min-w-0 rounded-xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/20 px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-rose-700 dark:text-rose-300 font-semibold truncate leading-tight">
              {isTw ? '月淨利' : isZh ? '月净利' : 'Monthly Net'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums text-rose-700 dark:text-rose-300 leading-tight truncate mt-0.5">
              {isBaseline
                ? isZh
                  ? '约2万'
                  : '~20k'
                : isZh
                ? `${displayNet.toFixed(1)}万`
                : `${displayNet.toFixed(1)}w`}
            </div>
            <div className="hidden sm:block [@media(max-height:540px)]:hidden text-[9px] text-rose-600/85 dark:text-rose-300/80 font-mono tabular-nums truncate mt-0.5">
              {isZh ? `净利率约${displayNetMargin.toFixed(1)}%` : `Net ${displayNetMargin.toFixed(1)}%`}
            </div>
          </div>

          <div className="min-w-0 rounded-xl bg-sky-500/8 dark:bg-sky-500/12 border border-sky-500/20 px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-sky-700 dark:text-sky-300 font-semibold truncate leading-tight">
              {isZh ? '毛利率' : 'Gross Margin'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums text-sky-700 dark:text-sky-300 leading-tight truncate mt-0.5">
              {activeMarginPct.toFixed(1)}%
            </div>
            <div className="hidden sm:block [@media(max-height:540px)]:hidden text-[9px] text-sky-600/85 dark:text-sky-300/80 font-mono tabular-nums truncate mt-0.5">
              {marginMode === 'current'
                ? isZh
                  ? `此前 ${PREV_GROSS_MARGIN.toFixed(1)}%`
                  : `Prev ${PREV_GROSS_MARGIN.toFixed(1)}%`
                : isZh
                ? `最新 ${BASE_GROSS_MARGIN.toFixed(1)}%`
                : `Latest ${BASE_GROSS_MARGIN.toFixed(1)}%`}
            </div>
          </div>

          <div className="min-w-0 rounded-xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] px-1.5 sm:px-2 py-1 [@media(max-height:540px)]:py-0.5">
            <div className="text-[9.5px] sm:text-[10px] text-neutral-500 dark:text-neutral-400 font-semibold truncate leading-tight">
              {isTw ? '含貨回本' : isZh ? '含货回本' : 'Payback (Incl.)'}
            </div>
            <div className="text-[11px] sm:text-sm [@media(max-height:540px)]:text-xs font-extrabold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 leading-tight truncate mt-0.5">
              {displayInclStockLabel}
            </div>
            <div className="hidden sm:block [@media(max-height:540px)]:hidden text-[9px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums truncate mt-0.5">
              {isTw ? `不含貨 ${displayExStockLabel}` : isZh ? `不含货 ${displayExStockLabel}` : `Ex-stock ${displayExStockLabel}`}
            </div>
          </div>
        </div>

        {/* Main White Content Card (Full Single-Screen Adaptive) */}
        <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#2C2C2E] [.amoled-mode_&]:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.09] p-2 sm:p-3 landscape:p-2 lg:landscape:p-3 flex flex-col gap-1.5 [@media(max-height:540px)]:gap-1 landscape:grid landscape:grid-cols-12 landscape:min-h-0 landscape:gap-2.5 lg:landscape:gap-3.5 landscape:items-stretch overflow-hidden landscape:overflow-hidden">
          <div className="contents landscape:flex landscape:flex-col landscape:gap-1.5 landscape:col-span-7 landscape:min-h-0 landscape:h-full landscape:overflow-hidden">
          {/* Interactive Scenario Controls (Monthly Sales Tier + Gross Margin Toggle) */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] font-bold text-rose-700 dark:text-rose-300 truncate">
                {isTw
                  ? `單店月度損益（月銷${isBaseline ? '約' : ''}${salesTier}萬元）`
                  : isZh
                  ? `单店月度损益（月销${isBaseline ? '约' : ''}${salesTier}万元）`
                  : `Monthly P&L (${salesTier}0k RMB sales)`}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.08]">
                {SALES_TIERS.map((tier) => {
                  const selected = salesTier === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setSalesTier(tier)}
                      className={`px-1.5 py-0.5 rounded-md text-[9.5px] sm:text-[10px] font-mono font-semibold tabular-nums transition-colors cursor-pointer ${
                        selected
                          ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white font-bold shadow-xs'
                          : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                      }`}
                    >
                      {tier}万
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-black/[0.04] dark:bg-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setMarginMode('current')}
                  className={`px-1.5 py-0.5 rounded-md text-[9.5px] sm:text-[10px] font-mono font-semibold tabular-nums transition-colors cursor-pointer ${
                    marginMode === 'current'
                      ? 'bg-white dark:bg-[#3A3A3C] text-sky-700 dark:text-sky-300 font-bold shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                  }`}
                >
                  {BASE_GROSS_MARGIN}%
                </button>
                <button
                  type="button"
                  onClick={() => setMarginMode('previous')}
                  className={`px-1.5 py-0.5 rounded-md text-[9.5px] sm:text-[10px] font-mono font-semibold tabular-nums transition-colors cursor-pointer ${
                    marginMode === 'previous'
                      ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white font-bold shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                  }`}
                >
                  {PREV_GROSS_MARGIN}%
                </button>
              </div>
            </div>
          </div>

          {/* Upper Chart: Single-Store Monthly P&L Waterfall SVG */}
          <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden">
            <svg
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-full max-h-full"
            >
              {/* Horizontal Gridlines & Zero Baseline */}
              {yTicks.map((tick) => {
                const ty = mapY(tick);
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
                      x={PAD_L - 8}
                      y={ty + 3.5}
                      textAnchor="end"
                      className="fill-neutral-500 dark:fill-neutral-400 text-[10px] font-mono tabular-nums"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Dashed Waterfall Step Connectors */}
              <line
                x1={wfBars[0].x + barW}
                x2={wfBars[1].x}
                y1={mapY(displaySales)}
                y2={mapY(displaySales)}
                stroke="currentColor"
                className="text-neutral-400 dark:text-neutral-500"
                strokeWidth="1"
                strokeDasharray="2 2.5"
              />
              <line
                x1={wfBars[1].x + barW}
                x2={wfBars[2].x}
                y1={mapY(displayGross)}
                y2={mapY(displayGross)}
                stroke="currentColor"
                className="text-neutral-400 dark:text-neutral-500"
                strokeWidth="1"
                strokeDasharray="2 2.5"
              />
              <line
                x1={wfBars[2].x + barW}
                x2={wfBars[3].x}
                y1={mapY(displayGross)}
                y2={mapY(displayGross)}
                stroke="currentColor"
                className="text-neutral-400 dark:text-neutral-500"
                strokeWidth="1"
                strokeDasharray="2 2.5"
              />
              <line
                x1={wfBars[3].x + barW}
                x2={wfBars[4].x}
                y1={mapY(displayNet)}
                y2={mapY(displayNet)}
                stroke="currentColor"
                className="text-neutral-400 dark:text-neutral-500"
                strokeWidth="1"
                strokeDasharray="2 2.5"
              />

              {/* Waterfall Bars + Values + X-axis Labels */}
              {wfBars.map((bar, idx) => {
                const bh = Math.max(2, bar.yBot - bar.yTop);
                const cx = bar.x + barW / 2;
                const valY = bar.valueAbove ? bar.yTop - 6 : bar.yBot + 13;
                return (
                  <g key={bar.key}>
                    <rect
                      x={bar.x}
                      y={bar.yTop}
                      width={barW}
                      height={bh}
                      rx={2}
                      fill={bar.color}
                      className="transition-all duration-300"
                    />
                    <text
                      x={cx}
                      y={valY}
                      textAnchor="middle"
                      className={`text-[12px] font-bold font-mono tabular-nums ${bar.labelColorClass}`}
                    >
                      {bar.valueText}
                    </text>
                    {bar.labelLines.map((line, li) => (
                      <text
                        key={li}
                        x={cx}
                        y={zeroY + 15 + li * 13}
                        textAnchor="middle"
                        className="fill-neutral-800 dark:fill-neutral-200 text-[10.8px] font-semibold"
                      >
                        {line}
                      </text>
                    ))}
                    {idx === 2 && (
                      <g className="pointer-events-none">
                        <text
                          x={grossCalloutX}
                          y={grossCalloutY}
                          textAnchor="middle"
                          className="fill-sky-600 dark:fill-sky-400 text-[10px] font-bold"
                        >
                          {isZh
                            ? `毛利率${activeMarginPct.toFixed(1)}%`
                            : `GM ${activeMarginPct.toFixed(1)}%`}
                        </text>
                        <text
                          x={grossCalloutX}
                          y={grossCalloutY + 13}
                          textAnchor="middle"
                          className="fill-sky-600/90 dark:fill-sky-400/90 text-[9.5px] font-semibold"
                        >
                          {marginMode === 'current'
                            ? isZh
                              ? `（此前${PREV_GROSS_MARGIN.toFixed(1)}%）`
                              : `(prev ${PREV_GROSS_MARGIN.toFixed(1)}%)`
                            : isZh
                            ? `（最新${BASE_GROSS_MARGIN.toFixed(1)}%）`
                            : `(latest ${BASE_GROSS_MARGIN.toFixed(1)}%)`}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Right-side Rose-outlined Callout: Net Margin & Closure Rate */}
              <g className="pointer-events-none">
                <rect
                  x={netCalloutX}
                  y={netCalloutY}
                  width={netCalloutW}
                  height={netCalloutH}
                  rx={4}
                  className="fill-rose-50/90 dark:fill-rose-950/55 stroke-rose-400/80 dark:stroke-rose-500/70"
                  strokeWidth="1"
                />
                <text
                  x={netCalloutX + netCalloutW / 2}
                  y={netCalloutY + 15}
                  textAnchor="middle"
                  className="fill-rose-700 dark:fill-rose-300 text-[10px] font-bold tabular-nums"
                >
                  {isTw
                    ? `淨利率約${displayNetMargin.toFixed(1)}%`
                    : isZh
                    ? `净利率约${displayNetMargin.toFixed(1)}%`
                    : `Net margin ${displayNetMargin.toFixed(1)}%`}
                </text>
                <text
                  x={netCalloutX + netCalloutW / 2}
                  y={netCalloutY + 29}
                  textAnchor="middle"
                  className="fill-rose-700/90 dark:fill-rose-300/90 text-[9.5px] font-semibold"
                >
                  {isTw ? '關店率不到5%' : isZh ? '关店率不到5%' : 'Closure rate <5%'}
                </text>
              </g>
            </svg>
          </div>
          </div>

          <div className="contents landscape:flex landscape:flex-col landscape:justify-start landscape:gap-2 landscape:col-span-5 landscape:h-full landscape:min-h-0 landscape:max-h-full landscape:overflow-y-auto landscape:overscroll-contain landscape:pb-1">
          <p className="hidden landscape:block shrink-0 text-[10px] font-semibold text-neutral-600 dark:text-neutral-300 tabular-nums pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
            {subtitle}
          </p>
          {/* Landscape-only 3-Card KPI Strip */}
          <div className="hidden landscape:grid shrink-0 grid-cols-3 gap-1 text-center">
            <div className="min-w-0 rounded-xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/20 px-1.5 py-1">
              <div className="text-[9.5px] text-rose-700 dark:text-rose-300 font-semibold truncate leading-tight">
                {isTw ? '月淨利' : isZh ? '月净利' : 'Monthly Net'}
              </div>
              <div className="text-xs font-extrabold font-mono tabular-nums text-rose-700 dark:text-rose-300 leading-tight truncate mt-0.5">
                {isBaseline
                  ? isZh
                    ? '约2万'
                    : '~20k'
                  : isZh
                  ? `${displayNet.toFixed(1)}万`
                  : `${displayNet.toFixed(1)}w`}
              </div>
              <div className="text-[8.5px] text-rose-600/85 dark:text-rose-300/80 font-mono tabular-nums truncate mt-0.5">
                {isZh ? `净利率${displayNetMargin.toFixed(1)}%` : `${displayNetMargin.toFixed(1)}%`}
              </div>
            </div>
            <div className="min-w-0 rounded-xl bg-sky-500/8 dark:bg-sky-500/12 border border-sky-500/20 px-1.5 py-1">
              <div className="text-[9.5px] text-sky-700 dark:text-sky-300 font-semibold truncate leading-tight">
                {isZh ? '毛利率' : 'Gross Margin'}
              </div>
              <div className="text-xs font-extrabold font-mono tabular-nums text-sky-700 dark:text-sky-300 leading-tight truncate mt-0.5">
                {activeMarginPct.toFixed(1)}%
              </div>
              <div className="text-[8.5px] text-sky-600/85 dark:text-sky-300/80 font-mono tabular-nums truncate mt-0.5">
                {marginMode === 'current'
                  ? isZh
                    ? `此前${PREV_GROSS_MARGIN.toFixed(1)}%`
                    : `Prev ${PREV_GROSS_MARGIN.toFixed(1)}%`
                  : isZh
                  ? `最新${BASE_GROSS_MARGIN.toFixed(1)}%`
                  : `New ${BASE_GROSS_MARGIN.toFixed(1)}%`}
              </div>
            </div>
            <div className="min-w-0 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.09] px-1.5 py-1">
              <div className="text-[9.5px] text-neutral-500 dark:text-neutral-400 font-semibold truncate leading-tight">
                {isTw ? '含貨回本' : isZh ? '含货回本' : 'Payback'}
              </div>
              <div className="text-xs font-extrabold font-mono tabular-nums text-neutral-900 dark:text-neutral-100 leading-tight truncate mt-0.5">
                {displayInclStockLabel}
              </div>
              <div className="text-[8.5px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums truncate mt-0.5">
                {isTw ? `不含貨${displayExStockLabel}` : isZh ? `不含货${displayExStockLabel}` : `Ex ${displayExStockLabel}`}
              </div>
            </div>
          </div>
          {/* Lower Chart: Horizontal Payback Period Bars */}
          <div className="shrink-0 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.09] px-2.5 sm:px-3 py-2 [@media(max-height:540px)]:py-1.5 flex flex-col gap-1.5 [@media(max-height:540px)]:gap-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              <span className="text-[10.5px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] font-bold text-rose-700 dark:text-rose-300">
                {isTw
                  ? `回本週期（初始投資${INIT_INV_MIN}-${INIT_INV_MAX}萬元，其中首批貨約${FIRST_STOCK}萬元）`
                  : isZh
                  ? `回本周期（初始投资${INIT_INV_MIN}-${INIT_INV_MAX}万元，其中首批货约${FIRST_STOCK}万元）`
                  : `Payback Period (Initial capex 800–900k RMB incl. ~400k stock)`}
              </span>
              <span className="text-[9px] sm:text-[9.5px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                {isZh ? '单位：年' : 'Unit: years'}
              </span>
            </div>

            <div className="flex flex-col gap-1.5 [@media(max-height:540px)]:gap-1">
              {/* Bar 1: Ex-first-stock */}
              <div className="flex items-center gap-2 sm:gap-3">
                <span className="w-[68px] sm:w-[76px] shrink-0 text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] font-semibold text-neutral-800 dark:text-neutral-200 text-end">
                  {isTw ? '不含首批貨' : isZh ? '不含首批货' : 'Ex-stock'}
                </span>
                <div className="flex-1 h-5 sm:h-6 [@media(max-height:540px)]:h-4 rounded-[3px] bg-black/[0.05] dark:bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full rounded-[3px] flex items-center justify-end pr-2 transition-all duration-300"
                    style={{ width: `${exStockPct}%`, backgroundColor: BLUE }}
                  >
                    <span className="text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9px] font-bold text-white font-mono tabular-nums whitespace-nowrap">
                      {displayExStockLabel}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bar 2: Incl. first stock */}
              <div className="flex items-center gap-2 sm:gap-3">
                <span className="w-[68px] sm:w-[76px] shrink-0 text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9.5px] font-semibold text-neutral-800 dark:text-neutral-200 text-end">
                  {isTw ? '含首批貨' : isZh ? '含首批货' : 'Incl. stock'}
                </span>
                <div className="flex-1 h-5 sm:h-6 [@media(max-height:540px)]:h-4 rounded-[3px] bg-black/[0.05] dark:bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full rounded-[3px] flex items-center justify-end pr-2 transition-all duration-300"
                    style={{ width: `${inclStockPct}%`, backgroundColor: ROSE }}
                  >
                    <span className="text-[10px] sm:text-[11px] [@media(max-height:540px)]:text-[9px] font-bold text-white font-mono tabular-nums whitespace-nowrap">
                      {displayInclStockLabel}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Concise Note Line */}
          <p className="shrink-0 text-[9px] sm:text-[9.5px] text-neutral-500 dark:text-neutral-400 leading-snug truncate landscape:whitespace-normal">
            {isTw
              ? '註：高盛據湖南加盟商專家估算，均為約數；不含門面轉讓費。點擊上方檔位與毛利率可動態測算回本週期。'
              : isZh
              ? '注：高盛据湖南加盟商专家估算，均为约数；不含门面转让费。点击上方档位与毛利率可动态测算回本周期。'
              : 'Note: Goldman Sachs Hunan franchisee expert estimate; excl. transfer fee. Adjust sales tier or margin to recalculate.'}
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
