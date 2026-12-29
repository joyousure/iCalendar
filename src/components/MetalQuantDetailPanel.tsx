import React, { useMemo, useState, useRef } from 'react';
import type { MarketColorPalette } from '../utils/financeService';
import {
  buildMetalQuantForecast,
  type ComputedMetalMetrics,
  type CopperComexUnit,
  type ForecastHorizonDays,
  type Matrix5x5Cell,
  type MetalCode,
  type MetalEngineParams,
  type MetalLiveTelemetry,
} from '../utils/metalQuantForecast';

const LB_TO_MT = 2204.62262185;

export interface MetalQuantThemeTokens {
  surface: string;
  surfaceSubtle: string;
  textMuted: string;
  textSoft: string;
  input: string;
  controlNeutral: string;
  divider: string;
}

export interface MetalQuantHedgeCalc {
  totalDomQty: number;
  domUnitLabel: string;
  physicalForeignUnitQty: number;
  foreignUnitLabel: string;
  foreignContractLabel: string;
  exactPhysicalForeignLots: number;
  exactSpreadForeignLots: number;
  physicalWholeNote: string;
  spreadWholeNote: string;
  vatFactor: number;
  domNotionalRmb: number;
  domInitialMarginRmb: number;
  foreignNotionalPhysicalUsd: number;
  foreignNotionalSpreadUsd: number;
  foreignInitialMarginPhysicalUsd: number;
  foreignInitialMarginSpreadUsd: number;
  bilateralCommissionRmb: number;
  fxSlippageRmb: number;
  totalFrictionRmb: number;
  adverse10ReservePhysicalUsd: number;
  adverse10ReserveSpreadUsd: number;
  adverse10ReserveSpreadRmb: number;
}

export interface MetalQuantDetailPanelProps {
  selectedMetrics: ComputedMetalMetrics;
  engineParams: MetalEngineParams;
  telemetry?: MetalLiveTelemetry;
  hedgeCalculation: MetalQuantHedgeCalc;
  hedgeDomLots: number;
  domMarginRatePct: number;
  comexCuUnit: CopperComexUnit;
  darkMode: boolean;
  theme: MetalQuantThemeTokens;
  marketPalette: MarketColorPalette;
  onUpdateMetalField: (
    code: MetalCode,
    field:
      | 'domSpotPrice'
      | 'domFutPrice'
      | 'mainPrice'
      | 'subPrice'
      | 'cifPremium'
      | 'brandSwapUsd'
      | 'lmeCash3M',
    value: number
  ) => void;
  onToggleComexCuUnit: () => void;
  onChangeHedgeDomLots: (v: number) => void;
  onChangeDomMarginRatePct: (v: number) => void;
  renderDecimalInput: (props: {
    ariaLabel?: string;
    value: number;
    decimals?: number;
    allowNegative?: boolean;
    minVal?: number;
    maxVal?: number;
    onChange: (nextVal: number) => void;
    className?: string;
  }) => React.ReactNode;
}

type WorkbenchTab = 'forecast' | 'risk' | 'matrix' | 'params';
type ConeMetricMode = 'premium' | 'price';

function fmtPrice(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtSignedPct(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return `0.${'0'.repeat(digits)}%`;
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(digits)}%`;
}

function fmtSignedRmb(value: number): string {
  if (!Number.isFinite(value)) return '¥0';
  const abs = Math.abs(Math.round(value));
  const prefix = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${prefix}¥${abs.toLocaleString('en-US')}`;
}

function fmtCompactRmb(value: number): string {
  if (!Number.isFinite(value)) return '¥0';
  const abs = Math.abs(value);
  const prefix = value > 0 ? '+' : value < 0 ? '-' : '';
  if (abs >= 100000000) return `${prefix}¥${(abs / 100000000).toFixed(2)}亿`;
  if (abs >= 10000) return `${prefix}¥${(abs / 10000).toFixed(1)}万`;
  return `${prefix}¥${Math.round(abs).toLocaleString('en-US')}`;
}

function fmtAbsCompactRmb(value: number): string {
  if (!Number.isFinite(value)) return '¥0';
  const abs = Math.abs(value);
  if (abs >= 100000000) return `¥${(abs / 100000000).toFixed(2)}亿`;
  if (abs >= 10000) return `¥${(abs / 10000).toFixed(1)}万`;
  return `¥${Math.round(abs).toLocaleString('en-US')}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return `rgba(245,158,11,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}

export const MetalQuantDetailPanel: React.FC<MetalQuantDetailPanelProps> = ({
  selectedMetrics,
  engineParams,
  telemetry,
  hedgeCalculation,
  hedgeDomLots,
  domMarginRatePct,
  comexCuUnit,
  darkMode,
  theme,
  marketPalette,
  onUpdateMetalField,
  onToggleComexCuUnit,
  onChangeHedgeDomLots,
  onChangeDomMarginRatePct,
  renderDecimalInput,
}) => {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('forecast');
  const [horizonDays, setHorizonDays] = useState<ForecastHorizonDays>(60);
  const [coneMode, setConeMode] = useState<ConeMetricMode>('premium');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [selectedCell, setSelectedCell] = useState<{ r: number; c: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const forecast = useMemo(
    () =>
      buildMetalQuantForecast(selectedMetrics, engineParams, {
        horizonDays,
        hedgeDomLots,
        domMarginRatePct,
        telemetry,
      }),
    [selectedMetrics, engineParams, horizonDays, hedgeDomLots, domMarginRatePct, telemetry]
  );

  const isPreciousZeroVat =
    selectedMetrics.config.code === 'AU' || selectedMetrics.config.code === 'PT';

  const { verdict, cone, termStructure, greeks, tailRisk, stressScenarios, matrix5x5 } =
    forecast;

  const regimeToneStyle = useMemo(() => {
    if (verdict.regime === 'SQUEEZE_HOLD') {
      return {
        color: '#F59E0B',
        bg: 'rgba(245, 158, 11, 0.14)',
        border: 'rgba(245, 158, 11, 0.35)',
      };
    }
    if (verdict.directionSign === 1) {
      return {
        color: marketPalette.up.hex,
        bg: hexToRgba(marketPalette.up.hex, 0.13),
        border: hexToRgba(marketPalette.up.hex, 0.35),
      };
    }
    if (verdict.directionSign === -1) {
      return {
        color: marketPalette.down.hex,
        bg: hexToRgba(marketPalette.down.hex, 0.13),
        border: hexToRgba(marketPalette.down.hex, 0.35),
      };
    }
    return {
      color: darkMode ? '#94A3B8' : '#475569',
      bg: darkMode ? 'rgba(148,163,184,0.12)' : 'rgba(71,85,105,0.08)',
      border: darkMode ? 'rgba(148,163,184,0.28)' : 'rgba(71,85,105,0.2)',
    };
  }, [verdict.regime, verdict.directionSign, marketPalette, darkMode]);

  // SVG Fan Cone Geometry
  const chartGeom = useMemo(() => {
    const W = 420;
    const H = 196;
    const padL = 48;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const getVals = (pt: (typeof cone)[number]) =>
      coneMode === 'premium'
        ? {
            p5: pt.premP5,
            p25: pt.premP25,
            p50: pt.premP50,
            p75: pt.premP75,
            p95: pt.premP95,
            imp: 0,
            exp: pt.deadbandLowerPct,
          }
        : {
            p5: pt.priceP5,
            p25: pt.priceP25,
            p50: pt.priceP50,
            p75: pt.priceP75,
            p95: pt.priceP95,
            imp: pt.projectedImportParity,
            exp: pt.projectedExportParity,
          };

    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of cone) {
      const v = getVals(pt);
      minY = Math.min(minY, v.p5, v.exp, v.imp);
      maxY = Math.max(maxY, v.p95, v.exp, v.imp);
    }
    if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxY <= minY) {
      minY = -2;
      maxY = 2;
    }
    const padY = (maxY - minY) * 0.12;
    minY -= padY;
    maxY += padY;
    const spanY = Math.max(0.0001, maxY - minY);

    const xOf = (idx: number) => padL + (idx / Math.max(1, cone.length - 1)) * innerW;
    const yOf = (val: number) => padT + ((maxY - val) / spanY) * innerH;

    const buildLine = (pick: (v: ReturnType<typeof getVals>) => number) =>
      cone
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(pick(getVals(pt))).toFixed(1)}`)
        .join(' ');

    const buildBand = (
      pickLow: (v: ReturnType<typeof getVals>) => number,
      pickHigh: (v: ReturnType<typeof getVals>) => number
    ) => {
      const top = cone
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(pickHigh(getVals(pt))).toFixed(1)}`)
        .join(' ');
      const bot = [...cone]
        .reverse()
        .map((pt, ri) => {
          const i = cone.length - 1 - ri;
          return `L${xOf(i).toFixed(1)},${yOf(pickLow(getVals(pt))).toFixed(1)}`;
        })
        .join(' ');
      return `${top} ${bot} Z`;
    };

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
      const val = minY + spanY * (1 - frac);
      return { val, y: padT + innerH * frac };
    });

    const xTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
      const idx = Math.round((cone.length - 1) * frac);
      return { day: cone[idx]?.day ?? 0, x: xOf(idx) };
    });

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      innerW,
      innerH,
      xOf,
      yOf,
      yTicks,
      xTicks,
      outerBand: buildBand(
        (v) => v.p5,
        (v) => v.p95
      ),
      innerBand: buildBand(
        (v) => v.p25,
        (v) => v.p75
      ),
      medianPath: buildLine((v) => v.p50),
      impPath: buildLine((v) => v.imp),
      expPath: buildLine((v) => v.exp),
      getVals,
    };
  }, [cone, coneMode]);

  const activeHoverIdx =
    hoverIdx !== null ? Math.min(cone.length - 1, Math.max(0, hoverIdx)) : cone.length - 1;
  const activePoint = cone[activeHoverIdx];

  const handleConePointer = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * chartGeom.W;
    const frac = (svgX - chartGeom.padL) / Math.max(1, chartGeom.innerW);
    const clamped = Math.min(1, Math.max(0, frac));
    setHoverIdx(Math.round(clamped * (cone.length - 1)));
  };

  const activeMatrixCell: Matrix5x5Cell | null = useMemo(() => {
    if (selectedCell) {
      return matrix5x5[selectedCell.r]?.cells[selectedCell.c] ?? null;
    }
    return matrix5x5[2]?.cells[2] ?? null;
  }, [selectedCell, matrix5x5]);

  const signedColorStyle = (val: number) => {
    if (val > 0.0001) return { color: marketPalette.up.hex };
    if (val < -0.0001) return { color: marketPalette.down.hex };
    return undefined;
  };

  const signalLabel = (sig: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN') =>
    sig === 'IMPORT_OPEN' ? '正套开' : sig === 'EXPORT_OPEN' ? '反套开' : '死区';

  const tabs: Array<{ id: WorkbenchTab; label: string }> = [
    { id: 'forecast', label: '预测' },
    { id: 'risk', label: '风险' },
    { id: 'matrix', label: '矩阵' },
    { id: 'params', label: '精算' },
  ];

  const coneStrokeHex =
    verdict.directionSign === 1
      ? marketPalette.up.hex
      : verdict.directionSign === -1
      ? marketPalette.down.hex
      : '#F59E0B';

  return (
    <div className="space-y-3 tabular-nums">
      {/* 1. 机构级量化结论头 (Executive Verdict Header) */}
      <div
        className={`rounded-2xl border p-3 space-y-2.5 ${theme.surfaceSubtle}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="px-2 py-0.5 rounded-md border text-[10.5px] font-black tracking-tight"
                style={{
                  color: regimeToneStyle.color,
                  backgroundColor: regimeToneStyle.bg,
                  borderColor: regimeToneStyle.border,
                }}
              >
                {verdict.regimeLabel}
              </span>
              <span className={`text-[10.5px] font-bold ${theme.textMuted}`}>
                {verdict.directionLabel}
              </span>
            </div>
            <p className={`text-[10.5px] leading-snug ${theme.textSoft}`}>
              {verdict.rationaleLine}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <div className={`text-[9.5px] font-bold ${theme.textMuted}`}>
              置信评分
            </div>
            <div
              className="text-xl font-black leading-none mt-0.5"
              style={{ color: regimeToneStyle.color }}
            >
              {verdict.convictionScore}
              <span className={`text-[10px] font-bold ${theme.textMuted}`}>
                /100
              </span>
            </div>
          </div>
        </div>

        {/* 4维置信度拆解条 */}
        <div className="grid grid-cols-4 gap-1.5">
          {verdict.scoreBreakdown.map((item) => {
            const pct = Math.min(100, Math.max(0, (item.value / item.max) * 100));
            return (
              <div key={item.label} className="space-y-0.5">
                <div className="flex items-center justify-between text-[9.5px]">
                  <span className={theme.textMuted}>{item.label}</span>
                  <span className="font-bold">
                    {item.value}/{item.max}
                  </span>
                </div>
                <div
                  className={`h-1 rounded-full overflow-hidden ${
                    darkMode ? 'bg-white/10' : 'bg-black/8'
                  }`}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: regimeToneStyle.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* 核心机构 KPI 4宫格 */}
        <div className={`grid grid-cols-4 gap-1.5 pt-2 border-t ${theme.divider}`}>
          <div>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              扣费净期望
            </div>
            <div
              className="text-[12px] font-black mt-0.5"
              style={signedColorStyle(verdict.netEdgeBps)}
            >
              {verdict.netEdgeBps >= 0 ? '+' : ''}
              {Math.round(verdict.netEdgeBps)}bp
            </div>
            <div className={`text-[9px] truncate ${theme.textMuted}`}>
              {fmtCompactRmb(verdict.netEdgePerLotRmb)}/手
            </div>
          </div>
          <div>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              收敛胜率
            </div>
            <div className="text-[12px] font-black mt-0.5">
              {verdict.winProbabilityPct.toFixed(1)}%
            </div>
            <div className={`text-[9px] ${theme.textMuted}`}>
              T½ {verdict.halfLifeDays.toFixed(0)}天
            </div>
          </div>
          <div>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              期望夏普
            </div>
            <div
              className="text-[12px] font-black mt-0.5"
              style={signedColorStyle(verdict.expectedSharpe)}
            >
              {verdict.expectedSharpe >= 0 ? '+' : ''}
              {verdict.expectedSharpe.toFixed(2)}
            </div>
            <div className={`text-[9px] ${theme.textMuted}`}>
              {horizonDays}D年化
            </div>
          </div>
          <div>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              ¼ Kelly仓位
            </div>
            <div className="text-[12px] font-black mt-0.5 text-amber-500">
              {verdict.recommendedDomLots} 手
            </div>
            <div className={`text-[9px] ${theme.textMuted}`}>
              占比 {verdict.kellyFractionPct.toFixed(1)}%
            </div>
          </div>
        </div>

        {/* 关键执行价位 */}
        <div
          className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] pt-1.5 border-t ${theme.divider}`}
        >
          <span>
            <span className={theme.textMuted}>均衡位 </span>
            <span className="font-bold">
              {fmtSignedPct(verdict.equilibriumPremPct)}
            </span>
          </span>
          <span>
            <span className={theme.textMuted}>止盈目标 </span>
            <span
              className="font-extrabold"
              style={signedColorStyle(verdict.directionSign === 0 ? 0 : 1)}
            >
              {fmtSignedPct(verdict.targetPremPct)} (¥
              {fmtPrice(verdict.targetDomPrice, selectedMetrics.priceDecimals)})
            </span>
          </span>
          <span>
            <span className={theme.textMuted}>风控止损 </span>
            <span
              className="font-extrabold"
              style={signedColorStyle(verdict.directionSign === 0 ? 0 : -1)}
            >
              {fmtSignedPct(verdict.stopPremPct)} (¥
              {fmtPrice(verdict.stopDomPrice, selectedMetrics.priceDecimals)})
            </span>
          </span>
        </div>
      </div>

      {/* 2. 四维工作台分段切换 */}
      <div
        className={`grid grid-cols-4 gap-0.5 p-1 rounded-full ${darkMode ? 'bg-white/[0.08] border border-white/[0.09]' : 'bg-black/[0.055] border border-black/[0.05]'}`}
        role="tablist"
        aria-label="四维机构预测工作台视图"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`py-1.5 rounded-full text-[11.5px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? darkMode
                    ? 'bg-[#3A3A3C] text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'bg-white text-[#1D1D1F] font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)]'
                  : darkMode
                    ? 'text-[#98989D] hover:text-white font-medium'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F] font-medium'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 3A. 预测视图: OU 均值回归波动率扇形图 + 期限结构 */}
      {activeTab === 'forecast' && (
        <div className="space-y-3">
          <div className={`rounded-2xl border p-3 space-y-2.5 ${theme.surfaceSubtle}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold">
                  OU 均值回归概率锥 ({horizonDays}D)
                </div>
                <div className={`text-[9.5px] ${theme.textMuted}`}>
                  Cornish-Fisher 偏度峰度修正 · 含 P5–P95 尾部置信带
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {/* 期限切换 */}
                <div
                  className={`flex gap-0.5 p-1 rounded-full ${darkMode ? 'bg-white/[0.08] border border-white/[0.09]' : 'bg-black/[0.055] border border-black/[0.05]'}`}
                >
                  {([30, 60, 90] as ForecastHorizonDays[]).map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        setHorizonDays(h);
                        setHoverIdx(null);
                      }}
                      className={`px-2 py-0.5 rounded-full text-[10px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        horizonDays === h
                          ? darkMode
                            ? 'bg-[#3A3A3C] text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                            : 'bg-white text-[#1D1D1F] font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)]'
                          : darkMode
                            ? 'text-[#98989D] hover:text-white font-medium'
                            : 'text-[#6E6E73] hover:text-[#1D1D1F] font-medium'
                      }`}
                    >
                      {h}D
                    </button>
                  ))}
                </div>

                {/* 指标切换 */}
                <div
                  className={`flex gap-0.5 p-1 rounded-full ${darkMode ? 'bg-white/[0.08] border border-white/[0.09]' : 'bg-black/[0.055] border border-black/[0.05]'}`}
                >
                  {(
                    [
                      { k: 'premium', label: '溢价%' },
                      { k: 'price', label: '目标¥' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.k}
                      type="button"
                      onClick={() => setConeMode(m.k)}
                      className={`px-2 py-0.5 rounded-full text-[10px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        coneMode === m.k
                          ? darkMode
                            ? 'bg-[#3A3A3C] text-white font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)]'
                            : 'bg-white text-[#1D1D1F] font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.04)]'
                          : darkMode
                            ? 'text-[#98989D] hover:text-white font-medium'
                            : 'text-[#6E6E73] hover:text-[#1D1D1F] font-medium'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 交互式 SVG 扇形图 */}
            <div className={`rounded-xl border p-2 ${theme.surface}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] mb-1.5">
                <span className="font-extrabold">
                  T+{activePoint.day}日{' '}
                  <span className={theme.textMuted}>
                    {hoverIdx === null ? '(期满)' : '(检视)'}
                  </span>
                </span>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span>
                    <span className={theme.textMuted}>P50 </span>
                    <span className="font-black" style={{ color: coneStrokeHex }}>
                      {coneMode === 'premium'
                        ? fmtSignedPct(activePoint.premP50)
                        : `¥${fmtPrice(activePoint.priceP50, selectedMetrics.priceDecimals)}`}
                    </span>
                  </span>
                  <span>
                    <span className={theme.textMuted}>P25–75 </span>
                    <span className="font-bold">
                      {coneMode === 'premium'
                        ? `${activePoint.premP25.toFixed(1)}~${activePoint.premP75.toFixed(1)}%`
                        : `${fmtPrice(activePoint.priceP25, selectedMetrics.priceDecimals)}~${fmtPrice(activePoint.priceP75, selectedMetrics.priceDecimals)}`}
                    </span>
                  </span>
                  <span className={theme.textMuted}>
                    P5–95{' '}
                    {coneMode === 'premium'
                      ? `${activePoint.premP5.toFixed(1)}~${activePoint.premP95.toFixed(1)}%`
                      : `${fmtPrice(activePoint.priceP5, selectedMetrics.priceDecimals)}~${fmtPrice(activePoint.priceP95, selectedMetrics.priceDecimals)}`}
                  </span>
                </div>
              </div>

              <svg
                ref={svgRef}
                viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                className="w-full h-[178px] touch-none select-none overflow-visible"
                onPointerMove={(e) => handleConePointer(e.clientX)}
                onPointerDown={(e) => handleConePointer(e.clientX)}
                onPointerLeave={() => setHoverIdx(null)}
              >
                {/* 网格线与 Y 轴刻度 */}
                {chartGeom.yTicks.map((t, i) => (
                  <g key={i}>
                    <line
                      x1={chartGeom.padL}
                      x2={chartGeom.W - chartGeom.padR}
                      y1={t.y}
                      y2={t.y}
                      stroke={darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'}
                      strokeWidth="1"
                    />
                    <text
                      x={chartGeom.padL - 5}
                      y={t.y + 3}
                      textAnchor="end"
                      fontSize="9"
                      fill={darkMode ? '#9CA3AF' : '#6B7280'}
                    >
                      {coneMode === 'premium'
                        ? `${t.val.toFixed(1)}%`
                        : fmtPrice(t.val, selectedMetrics.priceDecimals)}
                    </text>
                  </g>
                ))}

                {/* P5-P95 外层置信带 */}
                <path
                  d={chartGeom.outerBand}
                  fill={hexToRgba(coneStrokeHex, darkMode ? 0.14 : 0.11)}
                />
                {/* P25-P75 内层置信带 */}
                <path
                  d={chartGeom.innerBand}
                  fill={hexToRgba(coneStrokeHex, darkMode ? 0.28 : 0.22)}
                />

                {/* 进口/出口平价界限 */}
                <path
                  d={chartGeom.impPath}
                  fill="none"
                  stroke={marketPalette.up.hex}
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                  opacity="0.85"
                />
                <path
                  d={chartGeom.expPath}
                  fill="none"
                  stroke={marketPalette.down.hex}
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                  opacity="0.85"
                />

                {/* P50 OU 均值回归主路径 */}
                <path
                  d={chartGeom.medianPath}
                  fill="none"
                  stroke={coneStrokeHex}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* 检视游标 */}
                <line
                  x1={chartGeom.xOf(activeHoverIdx)}
                  x2={chartGeom.xOf(activeHoverIdx)}
                  y1={chartGeom.padT}
                  y2={chartGeom.H - chartGeom.padB}
                  stroke={darkMode ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.28)'}
                  strokeWidth="1"
                  strokeDasharray="3 2"
                />
                <circle
                  cx={chartGeom.xOf(activeHoverIdx)}
                  cy={chartGeom.yOf(
                    coneMode === 'premium' ? activePoint.premP50 : activePoint.priceP50
                  )}
                  r="4"
                  fill={coneStrokeHex}
                  stroke={darkMode ? '#1C1C1E' : '#FFFFFF'}
                  strokeWidth="1.5"
                />

                {/* X 轴刻度 */}
                {chartGeom.xTicks.map((t, i) => (
                  <text
                    key={i}
                    x={t.x}
                    y={chartGeom.H - 8}
                    textAnchor={i === 0 ? 'start' : i === chartGeom.xTicks.length - 1 ? 'end' : 'middle'}
                    fontSize="9"
                    fill={darkMode ? '#9CA3AF' : '#6B7280'}
                  >
                    T+{t.day}D
                  </text>
                ))}
              </svg>

              {/* 图例 */}
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[9.5px] pt-1">
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-3 h-0.5 rounded"
                    style={{ backgroundColor: coneStrokeHex }}
                  />
                  P50回归中枢
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-3 h-2 rounded-xs"
                    style={{ backgroundColor: hexToRgba(coneStrokeHex, 0.3) }}
                  />
                  P25–75
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-3 h-2 rounded-xs"
                    style={{ backgroundColor: hexToRgba(coneStrokeHex, 0.14) }}
                  />
                  P5–95
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-3 h-0 border-t border-dashed"
                    style={{ borderColor: marketPalette.up.hex }}
                  />
                  进口平价
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-3 h-0 border-t border-dashed"
                    style={{ borderColor: marketPalette.down.hex }}
                  />
                  出口平价
                </span>
              </div>
            </div>

            {/* 期满状态分布概率条 */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className={`font-bold ${theme.textMuted}`}>
                  {horizonDays}D 期满区间概率分布
                </span>
                <div className="flex items-center gap-2 font-bold">
                  <span style={{ color: marketPalette.up.hex }}>
                    正套 {verdict.probImportOpenEndPct.toFixed(1)}%
                  </span>
                  <span className={theme.textMuted}>
                    死区 {verdict.probDeadbandEndPct.toFixed(1)}%
                  </span>
                  <span style={{ color: marketPalette.down.hex }}>
                    反套 {verdict.probExportOpenEndPct.toFixed(1)}%
                  </span>
                </div>
              </div>
              <div className="h-2 rounded-full overflow-hidden flex bg-neutral-500/20">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${verdict.probImportOpenEndPct}%`,
                    backgroundColor: marketPalette.up.hex,
                  }}
                />
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${verdict.probDeadbandEndPct}%`,
                    backgroundColor: darkMode ? '#52525B' : '#CBD5E1',
                  }}
                />
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${verdict.probExportOpenEndPct}%`,
                    backgroundColor: marketPalette.down.hex,
                  }}
                />
              </div>
            </div>
          </div>

          {/* 远期期限结构曲线表 (7D - 180D) */}
          <div className={`rounded-2xl border p-3 space-y-2 ${theme.surfaceSubtle}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold">远期期限结构预测 (ACT/360)</span>
              <span className={`text-[9.5px] font-bold ${theme.textMuted}`}>
                {forecast.prior.regimeNote}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[10.5px] border-collapse">
                <thead>
                  <tr className={`border-b ${theme.divider} ${theme.textMuted}`}>
                    <th className="py-1.5 text-left font-bold">期限</th>
                    <th className="py-1.5 text-right font-bold">远期汇率</th>
                    <th className="py-1.5 text-right font-bold">掉期点</th>
                    <th className="py-1.5 text-right font-bold">进口平价</th>
                    <th className="py-1.5 text-right font-bold">预期溢价</th>
                    <th className="py-1.5 text-right font-bold">Carry</th>
                  </tr>
                </thead>
                <tbody>
                  {termStructure.map((row) => (
                    <tr
                      key={row.tenorDays}
                      className={`border-b last:border-b-0 ${theme.divider}`}
                    >
                      <td className="py-1.5 font-extrabold text-amber-500">
                        {row.label}
                      </td>
                      <td className="py-1.5 text-right font-semibold">
                        {row.forwardFx.toFixed(4)}
                      </td>
                      <td
                        className="py-1.5 text-right font-semibold"
                        style={signedColorStyle(row.fxSwapPips)}
                      >
                        {row.fxSwapPips >= 0 ? '+' : ''}
                        {Math.round(row.fxSwapPips)}
                      </td>
                      <td className="py-1.5 text-right font-bold">
                        ¥{fmtPrice(row.importParity, selectedMetrics.priceDecimals)}
                      </td>
                      <td
                        className="py-1.5 text-right font-extrabold"
                        style={signedColorStyle(row.ouExpectedPremPct)}
                      >
                        {fmtSignedPct(row.ouExpectedPremPct)}
                      </td>
                      <td className={`py-1.5 text-right ${theme.textMuted}`}>
                        +{row.carryDragPct.toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3B. 风险视图: VaR/CVaR 尾部风险 + Greeks + 6情景宏观压力测试 */}
      {activeTab === 'risk' && (
        <div className="space-y-3">
          {/* VaR / CVaR 尾部风险矩阵 */}
          <div className={`rounded-2xl border p-3 space-y-2.5 ${theme.surfaceSubtle}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold">
                  尾部风险 VaR / CVaR（价差对冲组合）
                </div>
                <div className={`text-[9.5px] ${theme.textMuted}`}>
                  基准名义 {fmtAbsCompactRmb(tailRisk.spreadNotionalRmb)} · 价差年化波{' '}
                  {(tailRisk.realizedSpreadVolAnnual * 100).toFixed(2)}%
                  {tailRisk.volAdjustedByLive ? ' (日内高低校准)' : ' (先验校准)'}
                </div>
              </div>
              <span
                className="px-2 py-0.5 rounded-md border text-[10px] font-black"
                style={{
                  color:
                    tailRisk.marginHealthLabel === '充裕'
                      ? marketPalette.up.hex
                      : tailRisk.marginHealthLabel === '偏紧'
                      ? marketPalette.down.hex
                      : '#F59E0B',
                  borderColor:
                    tailRisk.marginHealthLabel === '充裕'
                      ? hexToRgba(marketPalette.up.hex, 0.35)
                      : tailRisk.marginHealthLabel === '偏紧'
                      ? hexToRgba(marketPalette.down.hex, 0.35)
                      : 'rgba(245,158,11,0.35)',
                  backgroundColor:
                    tailRisk.marginHealthLabel === '充裕'
                      ? hexToRgba(marketPalette.up.hex, 0.1)
                      : tailRisk.marginHealthLabel === '偏紧'
                      ? hexToRgba(marketPalette.down.hex, 0.1)
                      : 'rgba(245,158,11,0.12)',
                }}
              >
                保证金覆盖 {tailRisk.marginCoverageRatio.toFixed(1)}× ·{' '}
                {tailRisk.marginHealthLabel}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[10.5px] border-collapse">
                <thead>
                  <tr className={`border-b ${theme.divider} ${theme.textMuted}`}>
                    <th className="py-1.5 text-left font-bold">窗口</th>
                    <th className="py-1.5 text-right font-bold">VaR 95%</th>
                    <th className="py-1.5 text-right font-bold">VaR 99%</th>
                    <th className="py-1.5 text-right font-bold">CVaR 95%</th>
                    <th className="py-1.5 text-right font-bold">CVaR 99%</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    {
                      label: '1日',
                      v95: tailRisk.var95_1d,
                      v99: tailRisk.var99_1d,
                      c95: tailRisk.cvar95_1d,
                      c99: tailRisk.cvar99_1d,
                    },
                    {
                      label: '10日',
                      v95: tailRisk.var95_10d,
                      v99: tailRisk.var99_10d,
                      c95: tailRisk.cvar95_10d,
                      c99: tailRisk.cvar99_10d,
                    },
                    {
                      label: `${tailRisk.horizonDays}日`,
                      v95: tailRisk.var95_h,
                      v99: tailRisk.var99_h,
                      c95: tailRisk.cvar95_h,
                      c99: tailRisk.cvar99_h,
                    },
                  ].map((r) => (
                    <tr key={r.label} className={`border-b last:border-b-0 ${theme.divider}`}>
                      <td className="py-1.5 font-extrabold">{r.label}</td>
                      <td className="py-1.5 text-right font-semibold">
                        {fmtAbsCompactRmb(r.v95)}
                      </td>
                      <td className="py-1.5 text-right font-bold text-amber-500">
                        {fmtAbsCompactRmb(r.v99)}
                      </td>
                      <td className="py-1.5 text-right font-semibold">
                        {fmtAbsCompactRmb(r.c95)}
                      </td>
                      <td
                        className="py-1.5 text-right font-black"
                        style={{ color: marketPalette.down.hex }}
                      >
                        {fmtAbsCompactRmb(r.c99)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={`text-[9.5px] ${theme.textMuted}`}>
              注：单日 VaR 99% 占名义 {tailRisk.var99PctNotional_1d.toFixed(2)}%，
              {tailRisk.horizonDays}日 VaR 99% 占名义 {tailRisk.var99PctNotional_h.toFixed(2)}%；
              偏度 {forecast.prior.skewness.toFixed(2)} / 超额峰度{' '}
              {forecast.prior.excessKurtosis.toFixed(1)}。
            </div>
          </div>

          {/* 机构 Greeks 灵敏度拆解 */}
          <div className={`rounded-2xl border p-3 space-y-2 ${theme.surfaceSubtle}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold">平价 Greeks 敏感度拆解</span>
              <span className={`text-[9.5px] ${theme.textMuted}`}>
                单位：¥/单位（括号为单手影响）
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                {
                  label: 'Delta 外盘 (+1%)',
                  unitVal: greeks.deltaForeignPer1PctUnit,
                  lotVal: greeks.deltaForeignPer1PctLot,
                },
                {
                  label: 'FX-Delta (+100bp)',
                  unitVal: greeks.deltaFxPer100BpsUnit,
                  lotVal: greeks.deltaFxPer100BpsLot,
                },
                {
                  label: 'Rho CNY (+50bp)',
                  unitVal: greeks.rhoCnyPer50BpsUnit,
                  lotVal: greeks.rhoCnyPer50BpsLot,
                },
                {
                  label: 'Rho USD (+50bp)',
                  unitVal: greeks.rhoUsdPer50BpsUnit,
                  lotVal: greeks.rhoUsdPer50BpsLot,
                },
                {
                  label: 'Theta Carry (/日)',
                  unitVal: greeks.thetaCarryPerDayUnit,
                  lotVal: greeks.thetaCarryPerDayLot,
                },
                {
                  label: `CIF (${greeks.cifStepLabel})`,
                  unitVal: greeks.cifSensUnit,
                  lotVal: greeks.cifSensLot,
                },
              ].map((g) => (
                <div
                  key={g.label}
                  className={`p-2 rounded-xl border ${theme.surface}`}
                >
                  <div className={`text-[9.5px] font-bold ${theme.textMuted}`}>
                    {g.label}
                  </div>
                  <div
                    className="text-[12px] font-black mt-0.5"
                    style={signedColorStyle(g.unitVal)}
                  >
                    {g.unitVal >= 0 ? '+' : ''}
                    {fmtPrice(g.unitVal, selectedMetrics.priceDecimals)}
                  </div>
                  <div className={`text-[9px] mt-0.5 ${theme.textMuted}`}>
                    {fmtCompactRmb(g.lotVal)}/手
                  </div>
                </div>
              ))}
            </div>

            <div className={`text-[9.5px] flex flex-wrap justify-between gap-2 ${theme.textMuted}`}>
              <span>
                Cross-Gamma (FX×外盘 1%):{' '}
                <strong className={theme.textSoft}>
                  {greeks.crossGammaUnit >= 0 ? '+' : ''}
                  {fmtPrice(greeks.crossGammaUnit, Math.max(2, selectedMetrics.priceDecimals))}
                </strong>
              </span>
              <span>
                Spread Vega (+1%年波):{' '}
                <strong className={theme.textSoft}>
                  {fmtAbsCompactRmb(greeks.vegaSpread1PctLot)}/手
                </strong>
              </span>
            </div>
          </div>

          {/* 6 情景宏观压力测试 */}
          <div className={`rounded-2xl border p-3 space-y-2 ${theme.surfaceSubtle}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold">6情景宏观极端压力测试</span>
              <span className={`text-[9.5px] ${theme.textMuted}`}>
                按当前方向估算损益 ({hedgeDomLots || 1}手口径)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[10.5px] border-collapse">
                <thead>
                  <tr className={`border-b ${theme.divider} ${theme.textMuted}`}>
                    <th className="py-1.5 text-left font-bold">冲击情景</th>
                    <th className="py-1.5 text-right font-bold">冲击后溢价</th>
                    <th className="py-1.5 text-right font-bold">估算损益</th>
                    <th className="py-1.5 text-right font-bold">信号</th>
                  </tr>
                </thead>
                <tbody>
                  {stressScenarios.map((s) => (
                    <tr key={s.id} className={`border-b last:border-b-0 ${theme.divider}`}>
                      <td className="py-1.5">
                        <div className="font-bold leading-tight">{s.name}</div>
                        <div className={`text-[9px] ${theme.textMuted}`}>
                          {s.shockLabel}
                        </div>
                      </td>
                      <td className="py-1.5 text-right">
                        <div className="font-extrabold">
                          {fmtSignedPct(s.shockedFutPremiumPct)}
                        </div>
                        <div className={`text-[9px] ${theme.textMuted}`}>
                          Δ{fmtSignedPct(s.premiumDeltaPct)}
                        </div>
                      </td>
                      <td
                        className="py-1.5 text-right font-black"
                        style={signedColorStyle(s.estSpreadPnlRmb)}
                      >
                        {fmtCompactRmb(s.estSpreadPnlRmb)}
                      </td>
                      <td className="py-1.5 text-right">
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-extrabold border"
                          style={
                            s.signal === 'IMPORT_OPEN'
                              ? {
                                  color: marketPalette.up.hex,
                                  borderColor: hexToRgba(marketPalette.up.hex, 0.35),
                                  backgroundColor: hexToRgba(marketPalette.up.hex, 0.1),
                                }
                              : s.signal === 'EXPORT_OPEN'
                              ? {
                                  color: marketPalette.down.hex,
                                  borderColor: hexToRgba(marketPalette.down.hex, 0.35),
                                  backgroundColor: hexToRgba(marketPalette.down.hex, 0.1),
                                }
                              : {
                                  color: darkMode ? '#A1A1AA' : '#52525B',
                                  borderColor: darkMode
                                    ? 'rgba(255,255,255,0.12)'
                                    : 'rgba(0,0,0,0.12)',
                                  backgroundColor: 'transparent',
                                }
                          }
                        >
                          {signalLabel(s.signal)}
                          {s.flipped && <span className="text-amber-500">!</span>}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3C. 矩阵视图: 5×5 FX × 外盘价格敏感度热力图 */}
      {activeTab === 'matrix' && (
        <div className={`rounded-2xl border p-3 space-y-2.5 ${theme.surfaceSubtle}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold">
                5×5 汇率 × 外盘价格压力热力矩阵
              </div>
              <div className={`text-[9.5px] ${theme.textMuted}`}>
                点击任意单元格检视平价目标与价差估算损益
              </div>
            </div>
            <div className="flex items-center gap-2 text-[9.5px] font-bold">
              <span style={{ color: marketPalette.up.hex }}>■ 正套开</span>
              <span className={theme.textMuted}>■ 死区</span>
              <span style={{ color: marketPalette.down.hex }}>■ 反套开</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-center border-separate border-spacing-1 text-[10px]">
              <thead>
                <tr>
                  <th className={`p-1 text-left text-[9.5px] ${theme.textMuted}`}>
                    FX \ 外盘
                  </th>
                  {[-5, -2.5, 0, 2.5, 5].map((p) => (
                    <th
                      key={p}
                      className={`p-1 font-extrabold ${
                        p === 0 ? 'text-amber-500' : theme.textMuted
                      }`}
                    >
                      {p > 0 ? `+${p}%` : `${p}%`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix5x5.map((row, rIdx) => (
                  <tr key={row.fxDelta}>
                    <td className="p-1 text-left whitespace-nowrap">
                      <div
                        className={`font-extrabold ${
                          row.fxDelta === 0 ? 'text-amber-500' : ''
                        }`}
                      >
                        {row.fxDelta > 0
                          ? `+${(row.fxDelta * 100).toFixed(0)}%`
                          : `${(row.fxDelta * 100).toFixed(0)}%`}
                      </div>
                      <div className={`text-[8.5px] ${theme.textMuted}`}>
                        {row.fxValue.toFixed(3)}
                      </div>
                    </td>
                    {row.cells.map((cell, cIdx) => {
                      const isSel =
                        selectedCell
                          ? selectedCell.r === rIdx && selectedCell.c === cIdx
                          : cell.isCurrent;
                      const style: React.CSSProperties =
                        cell.signal === 'IMPORT_OPEN'
                          ? {
                              color: marketPalette.up.hex,
                              backgroundColor: hexToRgba(marketPalette.up.hex, 0.14),
                            }
                          : cell.signal === 'EXPORT_OPEN'
                          ? {
                              color: marketPalette.down.hex,
                              backgroundColor: hexToRgba(marketPalette.down.hex, 0.14),
                            }
                          : {
                              backgroundColor: darkMode
                                ? 'rgba(255,255,255,0.04)'
                                : 'rgba(0,0,0,0.04)',
                            };
                      return (
                        <td key={cell.priceDelta} className="p-0">
                          <button
                            type="button"
                            onClick={() => setSelectedCell({ r: rIdx, c: cIdx })}
                            style={style}
                            className={`w-full py-2 px-1 rounded-lg font-extrabold cursor-pointer transition-all ${
                              isSel ? 'ring-2 ring-amber-500' : 'hover:opacity-85'
                            }`}
                          >
                            {fmtSignedPct(cell.futPremiumPct, 1)}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {activeMatrixCell && (
            <div
              className={`rounded-xl border p-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] ${theme.surface}`}
            >
              <div>
                <div className={`text-[9.5px] font-bold ${theme.textMuted}`}>
                  选中情景：FX {activeMatrixCell.fxDelta >= 0 ? '+' : ''}
                  {(activeMatrixCell.fxDelta * 100).toFixed(0)}% · 外盘{' '}
                  {activeMatrixCell.priceDelta >= 0 ? '+' : ''}
                  {(activeMatrixCell.priceDelta * 100).toFixed(1)}%
                </div>
                <div className="font-black mt-0.5">
                  进口平价 ¥{fmtPrice(activeMatrixCell.importParity, selectedMetrics.priceDecimals)}{' '}
                  · 净溢价 {fmtSignedPct(activeMatrixCell.futPremiumPct)}
                </div>
              </div>
              <div className="text-right">
                <div className={`text-[9.5px] ${theme.textMuted}`}>
                  估算对冲损益
                </div>
                <div
                  className="font-black text-[12px]"
                  style={signedColorStyle(activeMatrixCell.spreadPnlRmb)}
                >
                  {fmtSignedRmb(activeMatrixCell.spreadPnlRmb)}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3D. 精算视图: 保留全部四维价格编辑与跨市对冲保证金风控计算器 */}
      {activeTab === 'params' && (
        <div className="space-y-3">
          {/* 1. 四维价格与调期编辑 */}
          <div className={`p-3 rounded-2xl border space-y-2.5 ${theme.surfaceSubtle}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold">四维价格与调期编辑</span>
              <span className="text-[11px] font-bold text-amber-500">
                期 {fmtSignedPct(selectedMetrics.futPremiumPct)} / 现{' '}
                {fmtSignedPct(selectedMetrics.spotPremiumPct)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  国内期货 ({selectedMetrics.config.domFutName})
                </label>
                {renderDecimalInput({
                  ariaLabel: '国内期货价',
                  value: selectedMetrics.config.domFutPrice,
                  decimals: selectedMetrics.priceDecimals,
                  onChange: (v) =>
                    onUpdateMetalField(selectedMetrics.config.code, 'domFutPrice', v),
                  className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                })}
              </div>

              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  国内现货 ({selectedMetrics.config.domSpotName})
                </label>
                {renderDecimalInput({
                  ariaLabel: '国内现货价',
                  value: selectedMetrics.config.domSpotPrice,
                  decimals: selectedMetrics.priceDecimals,
                  onChange: (v) =>
                    onUpdateMetalField(selectedMetrics.config.code, 'domSpotPrice', v),
                  className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                })}
              </div>

              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  外盘主锚 ({selectedMetrics.config.mainName})
                </label>
                {renderDecimalInput({
                  ariaLabel: '外盘主锚价',
                  value: selectedMetrics.config.mainPrice,
                  decimals: 2,
                  onChange: (v) =>
                    onUpdateMetalField(selectedMetrics.config.code, 'mainPrice', v),
                  className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                })}
              </div>

              {selectedMetrics.config.subPrice !== undefined ? (
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className={`text-[10px] font-bold truncate ${theme.textMuted}`}>
                      外盘次锚 ({selectedMetrics.config.subName} ·{' '}
                      {selectedMetrics.config.code === 'CU' && comexCuUnit === 'cents_lb'
                        ? '¢/lb'
                        : selectedMetrics.config.subUnit}
                      )
                    </label>
                    {selectedMetrics.config.code === 'CU' && (
                      <button
                        type="button"
                        onClick={onToggleComexCuUnit}
                        className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 text-[9.5px] font-extrabold shrink-0 cursor-pointer whitespace-nowrap"
                      >
                        {comexCuUnit === 'usd_t' ? '切¢/lb' : '切$/t'}
                      </button>
                    )}
                  </div>
                  {selectedMetrics.config.code === 'CU' && comexCuUnit === 'cents_lb'
                    ? renderDecimalInput({
                        ariaLabel: 'COMEX铜美分每磅',
                        value: (selectedMetrics.config.subPrice / LB_TO_MT) * 100,
                        decimals: 2,
                        onChange: (centsPerLb) =>
                          onUpdateMetalField('CU', 'subPrice', (centsPerLb / 100) * LB_TO_MT),
                        className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                      })
                    : renderDecimalInput({
                        ariaLabel: '外盘次锚价',
                        value: selectedMetrics.config.subPrice,
                        decimals: 2,
                        onChange: (v) =>
                          onUpdateMetalField(selectedMetrics.config.code, 'subPrice', v),
                        className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                      })}
                </div>
              ) : (
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                    LME Cash-3M 调期 ($/t)
                  </label>
                  {renderDecimalInput({
                    ariaLabel: 'LME Cash-3M 升贴水',
                    value: selectedMetrics.config.lmeCash3M,
                    decimals: 0,
                    allowNegative: true,
                    minVal: -5000,
                    maxVal: 5000,
                    onChange: (v) =>
                      onUpdateMetalField(selectedMetrics.config.code, 'lmeCash3M', v),
                    className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                  })}
                </div>
              )}

              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  CIF 升贴水 ({selectedMetrics.config.cifUnit})
                </label>
                {renderDecimalInput({
                  ariaLabel: 'CIF升贴水',
                  value: selectedMetrics.config.cifPremium,
                  decimals: selectedMetrics.config.category === 'precious' ? 2 : 0,
                  allowNegative: true,
                  minVal: -5000,
                  maxVal: 10000,
                  onChange: (v) =>
                    onUpdateMetalField(selectedMetrics.config.code, 'cifPremium', v),
                  className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                })}
              </div>

              {selectedMetrics.config.category === 'industrial' && (
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                    品牌置换费 Brand_Swap ($/t)
                  </label>
                  {renderDecimalInput({
                    ariaLabel: '品牌置换费',
                    value: selectedMetrics.config.brandSwapUsd,
                    decimals: 0,
                    minVal: 0,
                    maxVal: 5000,
                    onChange: (v) =>
                      onUpdateMetalField(selectedMetrics.config.code, 'brandSwapUsd', v),
                    className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                  })}
                </div>
              )}

              {selectedMetrics.config.code === 'CU' && (
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                    LME Cash-3M 调期 ($/t)
                  </label>
                  {renderDecimalInput({
                    ariaLabel: '铜 LME Cash-3M 升贴水',
                    value: selectedMetrics.config.lmeCash3M,
                    decimals: 0,
                    allowNegative: true,
                    minVal: -5000,
                    maxVal: 5000,
                    onChange: (v) => onUpdateMetalField('CU', 'lmeCash3M', v),
                    className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 2. 双口径跨市对冲与保证金风控计算器 */}
          <div className={`p-3 rounded-2xl border space-y-2.5 ${theme.surfaceSubtle}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold">跨市对冲与保证金风控</span>
              <span className={`text-[10px] font-bold ${theme.textMuted}`}>
                {selectedMetrics.config.domContractLabel} · {hedgeCalculation.foreignContractLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  国内目标手数 ({selectedMetrics.config.domContractLabel})
                </label>
                {renderDecimalInput({
                  ariaLabel: '国内目标手数',
                  value: hedgeDomLots,
                  decimals: 1,
                  minVal: 0,
                  maxVal: 10000,
                  onChange: onChangeHedgeDomLots,
                  className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                })}
              </div>

              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  国内保证金率 (%)
                </label>
                {renderDecimalInput({
                  ariaLabel: '国内保证金率',
                  value: domMarginRatePct,
                  decimals: 1,
                  minVal: 1,
                  maxVal: 100,
                  onChange: onChangeDomMarginRatePct,
                  className: `w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`,
                })}
              </div>
            </div>

            <div className={`text-[10.5px] ${theme.textMuted}`}>
              物理总量：{hedgeCalculation.totalDomQty.toLocaleString('en-US')}{' '}
              {hedgeCalculation.domUnitLabel} ≈{' '}
              {hedgeCalculation.physicalForeignUnitQty.toFixed(2)}{' '}
              {hedgeCalculation.foreignUnitLabel}
            </div>

            <div className={`grid grid-cols-1 ${isPreciousZeroVat ? '' : 'sm:grid-cols-2'} gap-2`}>
              <div className={`p-2.5 rounded-xl border ${theme.surface}`}>
                <div className="text-[10.5px] font-semibold text-[#007AFF] dark:text-[#64D2FF]">
                  ① 实物交割对冲 (1:1 物理重量)
                </div>
                <div className="text-base font-black mt-1 flex flex-wrap items-baseline gap-1.5">
                  <span>{hedgeCalculation.exactPhysicalForeignLots.toFixed(2)} 手</span>
                  <span className={`text-[11px] font-bold ${theme.textMuted}`}>
                    ({hedgeCalculation.physicalWholeNote})
                  </span>
                </div>
                <div className={`text-[10px] font-bold mt-1 ${theme.textMuted}`}>
                  外盘名义：${Math.round(hedgeCalculation.foreignNotionalPhysicalUsd).toLocaleString('en-US')}
                </div>
                {isPreciousZeroVat && (
                  <div className="mt-1.5 px-2.5 py-1 rounded-[10px] bg-[#007AFF]/[0.07] dark:bg-[#0A84FF]/[0.12] border border-[#007AFF]/15 text-[10.5px] font-medium text-[#007AFF] dark:text-[#64D2FF]">
                    交易所通道增值税 0%，建议搭配微型合约补齐敞口
                  </div>
                )}
              </div>

              {!isPreciousZeroVat && (
                <div className={`p-2.5 rounded-xl border ${theme.surface}`}>
                  <div
                    className="text-[10.5px] font-extrabold"
                    style={{ color: marketPalette.up.hex }}
                  >
                    ② 含税价差博弈 (×{hedgeCalculation.vatFactor.toFixed(2)} VAT)
                  </div>
                  <div className="text-base font-black mt-1 flex flex-wrap items-baseline gap-1.5">
                    <span>{hedgeCalculation.exactSpreadForeignLots.toFixed(2)} 手</span>
                    <span className={`text-[11px] font-bold ${theme.textMuted}`}>
                      ({hedgeCalculation.spreadWholeNote})
                    </span>
                  </div>
                  <div className={`text-[10px] font-bold mt-1 ${theme.textMuted}`}>
                    外盘名义：${Math.round(hedgeCalculation.foreignNotionalSpreadUsd).toLocaleString('en-US')}
                  </div>
                </div>
              )}
            </div>

            <div className={`p-2.5 rounded-xl border space-y-1.5 text-[11px] ${theme.surface}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={theme.textMuted}>
                  国内建仓保证金 ({domMarginRatePct.toFixed(1)}%)
                </span>
                <span className="font-extrabold">
                  ¥{Math.round(hedgeCalculation.domInitialMarginRmb).toLocaleString('en-US')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className={theme.textMuted}>
                  {isPreciousZeroVat
                    ? '外盘初始保证金 (10% 名义)'
                    : '外盘初始保证金 (10% 名义 · 1:1 / 含税)'}
                </span>
                <span className="font-extrabold">
                  {isPreciousZeroVat
                    ? `$${Math.round(hedgeCalculation.foreignInitialMarginPhysicalUsd).toLocaleString('en-US')}`
                    : `$${Math.round(hedgeCalculation.foreignInitialMarginPhysicalUsd).toLocaleString('en-US')} / $${Math.round(hedgeCalculation.foreignInitialMarginSpreadUsd).toLocaleString('en-US')}`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className={theme.textMuted}>
                  交易摩擦损耗 (双边2‱手续费 + 20bps锁汇滑点)
                </span>
                <span className="font-bold text-[#1D1D1F] dark:text-neutral-100">
                  ¥{Math.round(hedgeCalculation.totalFrictionRmb).toLocaleString('en-US')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className={theme.textMuted}>
                  {horizonDays}D CVaR 99% 覆盖率
                </span>
                <span
                  className="font-extrabold"
                  style={{
                    color:
                      tailRisk.marginHealthLabel === '充裕'
                        ? marketPalette.up.hex
                        : tailRisk.marginHealthLabel === '偏紧'
                        ? marketPalette.down.hex
                        : '#F59E0B',
                  }}
                >
                  {tailRisk.marginCoverageRatio.toFixed(1)}× ({tailRisk.marginHealthLabel})
                </span>
              </div>
              <div className={`pt-1.5 border-t flex items-center justify-between gap-2 ${theme.divider}`}>
                <span className="font-bold" style={{ color: marketPalette.down.hex }}>
                  {isPreciousZeroVat
                    ? '外盘反向波动 10% 追加备用金'
                    : '外盘反向波动 10% 追加备用金 (1:1 / 含税)'}
                </span>
                <span
                  className="font-black text-right"
                  style={{ color: marketPalette.down.hex }}
                >
                  {isPreciousZeroVat
                    ? `$${Math.round(hedgeCalculation.adverse10ReservePhysicalUsd).toLocaleString('en-US')}`
                    : `$${Math.round(hedgeCalculation.adverse10ReservePhysicalUsd).toLocaleString('en-US')} / $${Math.round(hedgeCalculation.adverse10ReserveSpreadUsd).toLocaleString('en-US')}`}
                  <span className={`block text-[9.5px] font-semibold ${theme.textMuted}`}>
                    (约 ¥{Math.round(hedgeCalculation.adverse10ReserveSpreadRmb).toLocaleString('en-US')})
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MetalQuantDetailPanel;
