export type MetalCode = 'AU' | 'AG' | 'PT' | 'CU' | 'AL' | 'ZN' | 'SN' | 'NI' | 'LC' | 'SI';
export type TradeMode = 'DUTY_PAID' | 'BONDED';
export type TaxRegime = 'FTA' | 'MFN';
export type GlobalAnchorMode = 'PRIMARY' | 'SECONDARY';
export type CopperComexUnit = 'usd_t' | 'cents_lb';

export interface MetalConfigInput {
  code: MetalCode;
  name: string;
  category: 'precious' | 'industrial';
  domSpotName: string;
  domSpotPrice: number;
  domFutName: string;
  domFutPrice: number;
  domUnit: string;
  mainName: string;
  mainPrice: number;
  mainUnit: '$/oz' | '$/t';
  subName?: string;
  subPrice?: number;
  subUnit?: '$/oz' | '$/t';
  cifPremium: number;
  cifUnit: '$/oz' | '$/t';
  brandSwapUsd: number;
  lmeCash3M: number;
  importVat: number;
  importDutyFTA: number;
  importDutyMFN: number;
  exportVatLoss: number;
  exportDuty: number;
  domContractSize: number;
  domContractUnit: 'g' | 'kg' | 't';
  domContractLabel: string;
  foreignContractSize: number;
  foreignContractUnit: 'oz' | 't';
  foreignContractLabel: string;
  foreignUsContractSize?: number;
  foreignUsContractLabel?: string;
  taxNote: string;
}

export interface MetalLiveTelemetry {
  domPct?: number;
  foreignPct?: number;
  domHigh?: number;
  domLow?: number;
}

export interface MetalEngineParams {
  spotFx: number;
  swapPips3M: number;
  dteDays: number;
  usdRate: number;
  cnyRate: number;
  carryDays: number;
  nightGapBuffer: boolean;
  tradeMode: TradeMode;
  taxRegime: TaxRegime;
  globalAnchor: GlobalAnchorMode;
}

export interface ComputedMetalMetrics {
  config: MetalConfigInput;
  contractFx: number;
  activeAnchorKind: 'PRIMARY' | 'SECONDARY';
  activeAnchorName: string;
  rawGlobalQuote: number;
  globalAlignedPrice: number;
  isPromptAligned: boolean;
  isSqueezeAlert: boolean;
  activeGlobalUnit: '$/oz' | '$/t';
  unitFactor: number;
  globalPureUsdUnit: number;
  globalAllInUsdUnit: number;
  fobUsdUnit: number;
  activeImportDuty: number;
  activeImportVat: number;
  activeExportVatLoss: number;
  activeExportDuty: number;
  baseImpParity: number;
  carryCost: number;
  gapCost: number;
  importParity: number;
  exportParity: number;
  deadbandLowerPct: number;
  futPremiumPct: number;
  spotPremiumPct: number;
  premiumZScore: number;
  isTwoSigma: boolean;
  domBasis: number;
  signal: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN';
  pureImpliedFx: number;
  fxDevBps: number;
  priceDecimals: number;
}

export type ForecastHorizonDays = 30 | 60 | 90;

export interface MetalQuantPrior {
  sigmaDomAnnual: number;
  sigmaFxAnnual: number;
  sigmaSpreadAnnual: number;
  rhoDomForeign: number;
  halfLifeDays: number;
  equilibriumBias: number;
  excessKurtosis: number;
  skewness: number;
  liquidityHaircutBps: number;
  regimeNote: string;
}

export const METAL_QUANT_PRIORS: Record<MetalCode, MetalQuantPrior> = {
  AU: {
    sigmaDomAnnual: 0.145,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.026,
    rhoDomForeign: 0.96,
    halfLifeDays: 11,
    equilibriumBias: 0.18,
    excessKurtosis: 1.8,
    skewness: -0.15,
    liquidityHaircutBps: 4,
    regimeNote: '高流动性免税锚定，汇率弹性极高',
  },
  AG: {
    sigmaDomAnnual: 0.285,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.048,
    rhoDomForeign: 0.92,
    halfLifeDays: 14,
    equilibriumBias: 0.28,
    excessKurtosis: 2.9,
    skewness: -0.25,
    liquidityHaircutBps: 8,
    regimeNote: '双属性高弹性品种，增值税造成宽带收敛',
  },
  PT: {
    sigmaDomAnnual: 0.245,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.042,
    rhoDomForeign: 0.89,
    halfLifeDays: 16,
    equilibriumBias: 0.22,
    excessKurtosis: 2.4,
    skewness: -0.2,
    liquidityHaircutBps: 10,
    regimeNote: '免税窄通道但外盘盘口深度相对有限',
  },
  CU: {
    sigmaDomAnnual: 0.195,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.036,
    rhoDomForeign: 0.94,
    halfLifeDays: 15,
    equilibriumBias: 0.35,
    excessKurtosis: 2.1,
    skewness: -0.18,
    liquidityHaircutBps: 6,
    regimeNote: '全球宏观定价核心，COMEX-LME 价差易扰动',
  },
  AL: {
    sigmaDomAnnual: 0.175,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.041,
    rhoDomForeign: 0.87,
    halfLifeDays: 22,
    equilibriumBias: 0.38,
    excessKurtosis: 2.3,
    skewness: -0.22,
    liquidityHaircutBps: 7,
    regimeNote: '15%出口关税拉宽反套死区，回归周期偏长',
  },
  ZN: {
    sigmaDomAnnual: 0.22,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.044,
    rhoDomForeign: 0.89,
    halfLifeDays: 19,
    equilibriumBias: 0.36,
    excessKurtosis: 2.5,
    skewness: -0.25,
    liquidityHaircutBps: 8,
    regimeNote: '矿冶周期与库存仓单错配驱动脉冲式溢价',
  },
  SN: {
    sigmaDomAnnual: 0.285,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.056,
    rhoDomForeign: 0.86,
    halfLifeDays: 17,
    equilibriumBias: 0.35,
    excessKurtosis: 3.4,
    skewness: -0.32,
    liquidityHaircutBps: 14,
    regimeNote: '小金属供给脆弱，尾部跳跃风险显著',
  },
  NI: {
    sigmaDomAnnual: 0.31,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.062,
    rhoDomForeign: 0.84,
    halfLifeDays: 21,
    equilibriumBias: 0.4,
    excessKurtosis: 4.1,
    skewness: -0.35,
    liquidityHaircutBps: 16,
    regimeNote: '高波动叠加15%出口关税，严防极端挤仓',
  },
  LC: {
    sigmaDomAnnual: 0.42,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.075,
    rhoDomForeign: 0.76,
    halfLifeDays: 25,
    equilibriumBias: 0.35,
    excessKurtosis: 3.8,
    skewness: -0.3,
    liquidityHaircutBps: 18,
    regimeNote: '新能源高贝塔品种，跨市相关性相对偏弱',
  },
  SI: {
    sigmaDomAnnual: 0.34,
    sigmaFxAnnual: 0.048,
    sigmaSpreadAnnual: 0.064,
    rhoDomForeign: 0.78,
    halfLifeDays: 23,
    equilibriumBias: 0.36,
    excessKurtosis: 3.2,
    skewness: -0.28,
    liquidityHaircutBps: 15,
    regimeNote: '国内定价权重主导，外盘基准以参考折算为主',
  },
};

export interface ConePoint {
  day: number;
  premP5: number;
  premP25: number;
  premP50: number;
  premP75: number;
  premP95: number;
  priceP5: number;
  priceP25: number;
  priceP50: number;
  priceP75: number;
  priceP95: number;
  projectedImportParity: number;
  projectedExportParity: number;
  deadbandLowerPct: number;
}

export interface TermStructurePoint {
  tenorDays: number;
  label: string;
  forwardFx: number;
  fxSwapPips: number;
  importParity: number;
  exportParity: number;
  deadbandLowerPct: number;
  ouExpectedPremPct: number;
  ouExpectedPrice: number;
  carryDragPct: number;
}

export interface GreeksBreakdown {
  deltaForeignPer1PctUnit: number;
  deltaForeignPer1PctLot: number;
  deltaFxPer100BpsUnit: number;
  deltaFxPer100BpsLot: number;
  rhoCnyPer50BpsUnit: number;
  rhoCnyPer50BpsLot: number;
  rhoUsdPer50BpsUnit: number;
  rhoUsdPer50BpsLot: number;
  thetaCarryPerDayUnit: number;
  thetaCarryPerDayLot: number;
  cifSensUnit: number;
  cifSensLot: number;
  cifStepLabel: string;
  crossGammaUnit: number;
  vegaSpread1PctLot: number;
}

export interface TailRiskMetrics {
  horizonDays: number;
  spreadNotionalRmb: number;
  var95_1d: number;
  var99_1d: number;
  cvar95_1d: number;
  cvar99_1d: number;
  var95_10d: number;
  var99_10d: number;
  cvar95_10d: number;
  cvar99_10d: number;
  var95_h: number;
  var99_h: number;
  cvar95_h: number;
  cvar99_h: number;
  var99PctNotional_1d: number;
  var99PctNotional_h: number;
  marginCoverageRatio: number;
  marginHealthLabel: '充裕' | '适中' | '偏紧';
  realizedVolAnnual: number;
  realizedSpreadVolAnnual: number;
  volAdjustedByLive: boolean;
}

export interface MacroStressScenario {
  id: string;
  name: string;
  shockLabel: string;
  shockedFx: number;
  shockedGlobal: number;
  shockedImportParity: number;
  shockedFutPremiumPct: number;
  premiumDeltaPct: number;
  estSpreadPnlRmb: number;
  signal: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN';
  flipped: boolean;
}

export interface Matrix5x5Cell {
  fxDelta: number;
  priceDelta: number;
  futPremiumPct: number;
  importParity: number;
  spreadPnlRmb: number;
  signal: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN';
  isCurrent: boolean;
}

export interface Matrix5x5Row {
  fxDelta: number;
  fxValue: number;
  cells: Matrix5x5Cell[];
}

export type ConvictionRegime =
  | 'STRONG_IMPORT'
  | 'IMPORT_BIAS'
  | 'MEAN_REVERT'
  | 'EXPORT_BIAS'
  | 'STRONG_EXPORT'
  | 'SQUEEZE_HOLD';

export interface InstitutionalVerdict {
  regime: ConvictionRegime;
  regimeLabel: string;
  directionSign: 1 | 0 | -1; // 1 = 正套(做空国内/做多外盘), -1 = 反套(做多国内/做空外盘), 0 = 中性观望
  directionLabel: string;
  convictionScore: number; // 0-100
  equilibriumPremPct: number;
  targetPremPct: number;
  stopPremPct: number;
  targetDomPrice: number;
  stopDomPrice: number;
  grossEdgePct: number;
  frictionPct: number;
  netEdgeBps: number;
  netEdgePerLotRmb: number;
  expectedSharpe: number;
  winProbabilityPct: number;
  probImportOpenEndPct: number;
  probExportOpenEndPct: number;
  probDeadbandEndPct: number;
  kellyFractionPct: number;
  recommendedDomLots: number;
  halfLifeDays: number;
  rationaleLine: string;
  scoreBreakdown: { label: string; value: number; max: number }[];
}

export interface MetalQuantForecastResult {
  horizonDays: ForecastHorizonDays;
  prior: MetalQuantPrior;
  verdict: InstitutionalVerdict;
  cone: ConePoint[];
  termStructure: TermStructurePoint[];
  greeks: GreeksBreakdown;
  tailRisk: TailRiskMetrics;
  stressScenarios: MacroStressScenario[];
  matrix5x5: Matrix5x5Row[];
}

/** High-precision standard normal CDF (Abramowitz & Stegun 26.2.17) */
function normalCdf(x: number): number {
  if (!Number.isFinite(x)) return 0.5;
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

/** Standard normal PDF */
function normalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Cornish-Fisher expansion quantile adjustment for fat-tail risk */
function cornishFisherZ(z: number, skewness: number, excessKurtosis: number): number {
  const s = skewness;
  const k = excessKurtosis;
  return (
    z +
    ((z * z - 1) * s) / 6 +
    ((z * z * z - 3 * z) * k) / 24 -
    ((2 * z * z * z - 5 * z) * s * s) / 36
  );
}

/** Exact forward FX formula (ACT/360) synced with main terminal */
export function calcForwardFx(
  spotFx: number,
  cnyRate: number,
  usdRate: number,
  dteDays: number
): number {
  const clamped = Math.min(180, Math.max(1, dteDays));
  const denom = Math.max(0.0001, 1 + usdRate * (clamped / 360));
  return spotFx * ((1 + cnyRate * (clamped / 360)) / denom);
}

export interface ParityEvalOptions {
  fxOverride?: number;
  globalPriceScale?: number;
  dteOverride?: number;
  cnyRateOverride?: number;
  usdRateOverride?: number;
  carryDaysOverride?: number;
  cifOverride?: number;
  lmeCash3MOverride?: number;
}

/** Pure deterministic parity evaluation matching MetalArbitrageTerminal.computeMetalMetrics */
export function evaluateParityPoint(
  metrics: ComputedMetalMetrics,
  params: MetalEngineParams,
  opts: ParityEvalOptions = {}
) {
  const cfg = metrics.config;
  const dte = Math.min(180, Math.max(1, opts.dteOverride ?? params.dteDays));
  const cnyRate = opts.cnyRateOverride ?? params.cnyRate;
  const usdRate = opts.usdRateOverride ?? params.usdRate;
  const carryDays = opts.carryDaysOverride ?? params.carryDays;
  const cifRaw = opts.cifOverride ?? cfg.cifPremium;
  const lmeCash3M = opts.lmeCash3MOverride ?? cfg.lmeCash3M;
  const globalPriceScale = opts.globalPriceScale ?? 1;

  const contractFx =
    opts.fxOverride !== undefined
      ? opts.fxOverride
      : calcForwardFx(params.spotFx, cnyRate, usdRate, dte);

  const useSecondary = metrics.activeAnchorKind === 'SECONDARY';
  const rawQuote =
    useSecondary && cfg.subPrice !== undefined ? cfg.subPrice : cfg.mainPrice;
  const isPromptAligned =
    !useSecondary && cfg.category === 'industrial' && cfg.code !== 'LC' && cfg.code !== 'SI';
  const baseAligned = isPromptAligned
    ? rawQuote + lmeCash3M * ((90 - dte) / 90)
    : rawQuote;
  const globalAlignedPrice = Math.max(0, baseAligned * globalPriceScale);

  const unitFactor = metrics.unitFactor;
  const globalPureUsdUnit = globalAlignedPrice * unitFactor;
  const globalAllInUsdUnit = (globalAlignedPrice + cifRaw + cfg.brandSwapUsd) * unitFactor;
  const fobUsdUnit = (cfg.code === 'AU' ? 0 : 0.5 * cifRaw) * unitFactor;

  const baseRmbPrice = globalAllInUsdUnit * contractFx;
  const baseImpParity =
    baseRmbPrice * (1 + metrics.activeImportDuty) * (1 + metrics.activeImportVat);
  const carryMultiplier = 1 + cnyRate * (carryDays / 360);
  const gapCost = params.nightGapBuffer ? baseImpParity * 0.003 : 0;
  const importParity = baseImpParity * carryMultiplier + gapCost;

  const exportNumerator = Math.max(0, globalPureUsdUnit - fobUsdUnit) * contractFx;
  const exportParity =
    exportNumerator / ((1 + metrics.activeExportVatLoss) * (1 + metrics.activeExportDuty));

  const deadbandLowerPct =
    importParity > 0 ? ((exportParity - importParity) / importParity) * 100 : 0;
  const futPremiumPct =
    importParity > 0 ? ((cfg.domFutPrice - importParity) / importParity) * 100 : 0;

  let signal: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN' = 'DEADBAND';
  if (cfg.domFutPrice > importParity) {
    signal = 'IMPORT_OPEN';
  } else if (cfg.domFutPrice < exportParity) {
    signal = 'EXPORT_OPEN';
  }

  return {
    contractFx,
    globalAlignedPrice,
    importParity,
    exportParity,
    deadbandLowerPct,
    futPremiumPct,
    carryMultiplier,
    signal,
  };
}

/**
 * Computes institutional-grade quantitative forecasts for a single metal:
 * - Closed-form Ornstein-Uhlenbeck mean-reversion fan cone (P5/P25/P50/P75/P95)
 * - Forward term structure curve (7D - 180D)
 * - First/Second-order Greeks decomposition
 * - Parametric & Cornish-Fisher VaR/CVaR tail risk
 * - 6 canonical macro stress tests & 5x5 sensitivity heatmap
 * - Conviction score, trade direction, fractional Kelly sizing & convergence probabilities
 */
export function buildMetalQuantForecast(
  metrics: ComputedMetalMetrics,
  params: MetalEngineParams,
  options: {
    horizonDays: ForecastHorizonDays;
    hedgeDomLots: number;
    domMarginRatePct: number;
    telemetry?: MetalLiveTelemetry;
  }
): MetalQuantForecastResult {
  const { horizonDays, hedgeDomLots, domMarginRatePct, telemetry } = options;
  const cfg = metrics.config;
  const prior = METAL_QUANT_PRIORS[cfg.code];
  const lots = Math.max(0, Number.isFinite(hedgeDomLots) ? hedgeDomLots : 0);
  const marginRate = Math.min(
    1,
    Math.max(0.01, (Number.isFinite(domMarginRatePct) ? domMarginRatePct : 12) / 100)
  );
  const lotSize = cfg.domContractSize;
  const totalDomQty = lots * lotSize;
  const domNotionalRmb = Math.max(1, totalDomQty * cfg.domFutPrice);
  const oneLotNotionalRmb = Math.max(1, lotSize * cfg.domFutPrice);

  // Blend Parkinson intraday range vol when live high/low ticks exist
  let volAdjustedByLive = false;
  let realizedVolAnnual = prior.sigmaDomAnnual;
  if (
    telemetry &&
    typeof telemetry.domHigh === 'number' &&
    typeof telemetry.domLow === 'number' &&
    telemetry.domHigh > telemetry.domLow &&
    telemetry.domLow > 0
  ) {
    const logHL = Math.log(telemetry.domHigh / telemetry.domLow);
    const parkinsonDaily = Math.sqrt((logHL * logHL) / (4 * Math.LN2));
    const parkinsonAnnual = parkinsonDaily * Math.sqrt(252);
    const clampedLive = Math.min(prior.sigmaDomAnnual * 1.9, Math.max(prior.sigmaDomAnnual * 0.55, parkinsonAnnual));
    realizedVolAnnual = prior.sigmaDomAnnual * 0.72 + clampedLive * 0.28;
    volAdjustedByLive = true;
  }

  // Spread vol scales slightly when realized domestic vol expands
  const volRatio = realizedVolAnnual / Math.max(0.01, prior.sigmaDomAnnual);
  const realizedSpreadVolAnnual =
    prior.sigmaSpreadAnnual * (0.65 + 0.35 * volRatio) +
    (metrics.isSqueezeAlert ? 0.012 : 0);

  // OU mean-reversion parameters (in calendar-day time units aligned with UI horizon)
  const effectiveHalfLife = metrics.isSqueezeAlert
    ? prior.halfLifeDays * 1.35
    : prior.halfLifeDays;
  const kappa = Math.LN2 / Math.max(3, effectiveHalfLife);
  const equilibriumPremPct = metrics.deadbandLowerPct * prior.equilibriumBias;
  const x0 = metrics.futPremiumPct;
  const sigmaDayPct = (realizedSpreadVolAnnual * 100) / Math.sqrt(252);

  // 1. Volatility Cone (25 deterministic time nodes from 0..horizonDays)
  const coneSteps = 24;
  const cone: ConePoint[] = [];
  for (let i = 0; i <= coneSteps; i++) {
    const day = Math.round((horizonDays * i) / coneSteps);
    const decay = Math.exp(-kappa * day);
    const meanPrem = equilibriumPremPct + (x0 - equilibriumPremPct) * decay;
    // Closed-form OU variance + gentle long-horizon macro FX drift term
    const ouVar =
      day === 0
        ? 0
        : ((sigmaDayPct * sigmaDayPct) / (2 * kappa)) * (1 - Math.exp(-2 * kappa * day));
    const fxDriftVar =
      day === 0 ? 0 : Math.pow(prior.sigmaFxAnnual * 100 * 0.12, 2) * (day / 252);
    const stdPrem = Math.sqrt(Math.max(0, ouVar + fxDriftVar));

    const z95 = cornishFisherZ(1.64485, prior.skewness, prior.excessKurtosis);
    const z05 = cornishFisherZ(-1.64485, prior.skewness, prior.excessKurtosis);
    const z75 = 0.67449;

    const projParity = evaluateParityPoint(metrics, params, {
      dteOverride: Math.min(180, Math.max(1, params.dteDays + day - 0)),
      carryDaysOverride: Math.min(180, Math.max(0, params.carryDays + day * 0.25)),
    });

    const p5 = meanPrem + z05 * stdPrem;
    const p25 = meanPrem - z75 * stdPrem;
    const p50 = meanPrem;
    const p75 = meanPrem + z75 * stdPrem;
    const p95 = meanPrem + z95 * stdPrem;

    cone.push({
      day,
      premP5: p5,
      premP25: p25,
      premP50: p50,
      premP75: p75,
      premP95: p95,
      priceP5: projParity.importParity * (1 + p5 / 100),
      priceP25: projParity.importParity * (1 + p25 / 100),
      priceP50: projParity.importParity * (1 + p50 / 100),
      priceP75: projParity.importParity * (1 + p75 / 100),
      priceP95: projParity.importParity * (1 + p95 / 100),
      projectedImportParity: projParity.importParity,
      projectedExportParity: projParity.exportParity,
      deadbandLowerPct: projParity.deadbandLowerPct,
    });
  }

  const terminalCone = cone[cone.length - 1];
  const terminalDecay = Math.exp(-kappa * horizonDays);
  const terminalMean = equilibriumPremPct + (x0 - equilibriumPremPct) * terminalDecay;
  const terminalOuVar =
    ((sigmaDayPct * sigmaDayPct) / (2 * kappa)) * (1 - Math.exp(-2 * kappa * horizonDays));
  const terminalFxDriftVar =
    Math.pow(prior.sigmaFxAnnual * 100 * 0.12, 2) * (horizonDays / 252);
  const terminalStd = Math.max(0.15, Math.sqrt(Math.max(0, terminalOuVar + terminalFxDriftVar)));

  // 2. Forward Term Structure (7D / 15D / 30D / 60D / 90D / 180D)
  const tenors = [7, 15, 30, 60, 90, 180];
  const termStructure: TermStructurePoint[] = tenors.map((tenorDays) => {
    const pt = evaluateParityPoint(metrics, params, {
      dteOverride: tenorDays,
      carryDaysOverride: tenorDays,
    });
    const d = Math.exp(-kappa * tenorDays);
    const ouPrem = pt.deadbandLowerPct * prior.equilibriumBias + (x0 - equilibriumPremPct) * d;
    const baseNoCarry = evaluateParityPoint(metrics, params, {
      dteOverride: tenorDays,
      carryDaysOverride: 0,
    });
    const carryDragPct =
      baseNoCarry.importParity > 0
        ? ((pt.importParity - baseNoCarry.importParity) / baseNoCarry.importParity) * 100
        : 0;
    return {
      tenorDays,
      label: `${tenorDays}D`,
      forwardFx: pt.contractFx,
      fxSwapPips: (pt.contractFx - params.spotFx) * 10000,
      importParity: pt.importParity,
      exportParity: pt.exportParity,
      deadbandLowerPct: pt.deadbandLowerPct,
      ouExpectedPremPct: ouPrem,
      ouExpectedPrice: pt.importParity * (1 + ouPrem / 100),
      carryDragPct,
    };
  });

  // 3. Institutional Greeks (exact central differences on the parity engine)
  const baseImp = metrics.importParity;
  const gPlus1 = evaluateParityPoint(metrics, params, { globalPriceScale: 1.01 });
  const gMinus1 = evaluateParityPoint(metrics, params, { globalPriceScale: 0.99 });
  const deltaForeignPer1PctUnit = (gPlus1.importParity - gMinus1.importParity) / 2;

  const fxPlus = evaluateParityPoint(metrics, params, {
    fxOverride: metrics.contractFx * 1.01,
  });
  const fxMinus = evaluateParityPoint(metrics, params, {
    fxOverride: metrics.contractFx * 0.99,
  });
  const deltaFxPer100BpsUnit = (fxPlus.importParity - fxMinus.importParity) / 2;

  const cnyPlus = evaluateParityPoint(metrics, params, {
    cnyRateOverride: params.cnyRate + 0.005,
  });
  const cnyMinus = evaluateParityPoint(metrics, params, {
    cnyRateOverride: Math.max(0, params.cnyRate - 0.005),
  });
  const rhoCnyPer50BpsUnit = (cnyPlus.importParity - cnyMinus.importParity) / 2;

  const usdPlus = evaluateParityPoint(metrics, params, {
    usdRateOverride: params.usdRate + 0.005,
  });
  const usdMinus = evaluateParityPoint(metrics, params, {
    usdRateOverride: Math.max(0, params.usdRate - 0.005),
  });
  const rhoUsdPer50BpsUnit = (usdPlus.importParity - usdMinus.importParity) / 2;

  const carryPlus1 = evaluateParityPoint(metrics, params, {
    carryDaysOverride: params.carryDays + 1,
  });
  const thetaCarryPerDayUnit = -(carryPlus1.importParity - baseImp);

  const cifStep = cfg.category === 'precious' ? 1 : 10;
  const cifPlus = evaluateParityPoint(metrics, params, {
    cifOverride: cfg.cifPremium + cifStep,
  });
  const cifSensUnit = cifPlus.importParity - baseImp;

  const jointUp = evaluateParityPoint(metrics, params, {
    fxOverride: metrics.contractFx * 1.01,
    globalPriceScale: 1.01,
  });
  const crossGammaUnit =
    jointUp.importParity - gPlus1.importParity - fxPlus.importParity + baseImp;

  const vegaSpread1PctLot =
    oneLotNotionalRmb * 0.01 * Math.sqrt(horizonDays / 252) * 0.4;

  const greeks: GreeksBreakdown = {
    deltaForeignPer1PctUnit,
    deltaForeignPer1PctLot: deltaForeignPer1PctUnit * lotSize,
    deltaFxPer100BpsUnit,
    deltaFxPer100BpsLot: deltaFxPer100BpsUnit * lotSize,
    rhoCnyPer50BpsUnit,
    rhoCnyPer50BpsLot: rhoCnyPer50BpsUnit * lotSize,
    rhoUsdPer50BpsUnit,
    rhoUsdPer50BpsLot: rhoUsdPer50BpsUnit * lotSize,
    thetaCarryPerDayUnit,
    thetaCarryPerDayLot: thetaCarryPerDayUnit * lotSize,
    cifSensUnit,
    cifSensLot: cifSensUnit * lotSize,
    cifStepLabel: cfg.category === 'precious' ? '+$1/oz' : '+$10/t',
    crossGammaUnit,
    vegaSpread1PctLot,
  };

  // 4. Parametric & Cornish-Fisher Tail Risk (VaR & CVaR)
  const effectiveNotionalRmb = Math.max(oneLotNotionalRmb, domNotionalRmb);
  // Hedged spread portfolio volatility (includes residual correlation mismatch + spread vol + minor FX leak)
  const sigma1dSpread = realizedSpreadVolAnnual / Math.sqrt(252);
  const sigma10dSpread = sigma1dSpread * Math.sqrt(10);
  const sigmaHSpread = terminalStd / 100;

  const z95 = Math.max(1.64485, cornishFisherZ(1.64485, -Math.abs(prior.skewness), prior.excessKurtosis));
  const z99 = Math.max(2.32635, cornishFisherZ(2.32635, -Math.abs(prior.skewness), prior.excessKurtosis));
  // Standard Normal ES multiplier φ(z)/(1-α), amplified slightly for kurtosis tail mass
  const esFactor95 = (normalPdf(1.64485) / 0.05) * (1 + prior.excessKurtosis * 0.06);
  const esFactor99 = (normalPdf(2.32635) / 0.01) * (1 + prior.excessKurtosis * 0.09);

  const var95_1d = effectiveNotionalRmb * sigma1dSpread * z95;
  const var99_1d = effectiveNotionalRmb * sigma1dSpread * z99;
  const cvar95_1d = effectiveNotionalRmb * sigma1dSpread * esFactor95;
  const cvar99_1d = effectiveNotionalRmb * sigma1dSpread * esFactor99;

  const var95_10d = effectiveNotionalRmb * sigma10dSpread * z95;
  const var99_10d = effectiveNotionalRmb * sigma10dSpread * z99;
  const cvar95_10d = effectiveNotionalRmb * sigma10dSpread * esFactor95;
  const cvar99_10d = effectiveNotionalRmb * sigma10dSpread * esFactor99;

  const var95_h = effectiveNotionalRmb * sigmaHSpread * z95;
  const var99_h = effectiveNotionalRmb * sigmaHSpread * z99;
  const cvar95_h = effectiveNotionalRmb * sigmaHSpread * esFactor95;
  const cvar99_h = effectiveNotionalRmb * sigmaHSpread * esFactor99;

  // Margin coverage: Domestic initial margin + foreign 10% margin + 10% adverse reserve
  const domMarginRmb = effectiveNotionalRmb * marginRate;
  const foreignMarginEstRmb = effectiveNotionalRmb * 0.1 * (1 + metrics.activeImportVat);
  const reserveEstRmb = effectiveNotionalRmb * 0.1;
  const totalCapitalBuffer = domMarginRmb + foreignMarginEstRmb + reserveEstRmb;
  const marginCoverageRatio = cvar99_h > 0 ? totalCapitalBuffer / cvar99_h : 99;
  const marginHealthLabel: '充裕' | '适中' | '偏紧' =
    marginCoverageRatio >= 3.2 ? '充裕' : marginCoverageRatio >= 1.9 ? '适中' : '偏紧';

  const tailRisk: TailRiskMetrics = {
    horizonDays,
    spreadNotionalRmb: effectiveNotionalRmb,
    var95_1d,
    var99_1d,
    cvar95_1d,
    cvar99_1d,
    var95_10d,
    var99_10d,
    cvar95_10d,
    cvar99_10d,
    var95_h,
    var99_h,
    cvar95_h,
    cvar99_h,
    var99PctNotional_1d: (var99_1d / effectiveNotionalRmb) * 100,
    var99PctNotional_h: (var99_h / effectiveNotionalRmb) * 100,
    marginCoverageRatio,
    marginHealthLabel,
    realizedVolAnnual,
    realizedSpreadVolAnnual,
    volAdjustedByLive,
  };

  // 5. Institutional Conviction Verdict & Probability Analytics
  const frictionBps = 2 * 2 + 20 + prior.liquidityHaircutBps; // bilateral 2‱ + 20bps FX slip + liq haircut
  const frictionPct = frictionBps / 100;

  const probImportOpenEndPct = (1 - normalCdf((0 - terminalMean) / terminalStd)) * 100;
  const probExportOpenEndPct =
    normalCdf((metrics.deadbandLowerPct - terminalMean) / terminalStd) * 100;
  const probDeadbandEndPct = Math.max(0, 100 - probImportOpenEndPct - probExportOpenEndPct);

  // Direction: if premium > equilibrium + threshold => 正套 (short dom / long foreign, expect reversion down)
  let directionSign: 1 | 0 | -1 = 0;
  if (metrics.signal === 'IMPORT_OPEN' || x0 > equilibriumPremPct + Math.max(0.8, terminalStd * 0.45)) {
    directionSign = 1;
  } else if (
    metrics.signal === 'EXPORT_OPEN' ||
    x0 < equilibriumPremPct - Math.max(0.8, terminalStd * 0.45)
  ) {
    directionSign = -1;
  }

  const expectedReversionPct = Math.abs(x0 - terminalMean);
  const grossEdgePct =
    directionSign === 0 ? expectedReversionPct * 0.5 : expectedReversionPct;
  const netEdgePct = Math.max(-frictionPct, grossEdgePct - frictionPct);
  const netEdgeBps = netEdgePct * 100;
  const netEdgePerLotRmb = oneLotNotionalRmb * (netEdgePct / 100);

  // Win probability = probability spread moves favorably by more than friction
  const cleanWinProb =
    directionSign === 1
      ? normalCdf((x0 - frictionPct - terminalMean) / terminalStd) * 100
      : directionSign === -1
      ? (1 - normalCdf((x0 + frictionPct - terminalMean) / terminalStd)) * 100
      : Math.min(62, Math.max(38, 50 + (Math.abs(x0 - equilibriumPremPct) - frictionPct) * 6));

  const annualizedFactor = Math.sqrt(252 / Math.max(5, horizonDays));
  const expectedSharpe =
    terminalStd > 0 ? ((netEdgePct / terminalStd) * annualizedFactor) : 0;

  // Fractional Kelly (0.25x) sizing capped safely at 25% capital
  const p = Math.min(0.92, Math.max(0.08, cleanWinProb / 100));
  const q = 1 - p;
  const rewardRisk =
    Math.max(0.3, Math.abs(x0 - equilibriumPremPct) / Math.max(0.4, terminalStd * 1.1));
  const rawKelly = (p * rewardRisk - q) / rewardRisk;
  const quarterKelly = Math.max(0, Math.min(0.25, rawKelly * 0.25));
  const recommendedDomLots =
    directionSign === 0 || metrics.isSqueezeAlert
      ? Math.max(0, Math.round(lots * 0.2))
      : Math.max(1, Math.round(lots * (0.35 + quarterKelly * 3.2)));

  // Score components (0–100)
  const zScorePts = Math.min(35, Math.round(Math.abs(metrics.premiumZScore) * 16));
  const edgePts = Math.min(30, Math.max(0, Math.round((netEdgeBps / 160) * 30)));
  const probPts = Math.min(20, Math.max(0, Math.round(((cleanWinProb - 45) / 40) * 20)));
  const fxAlignPts = Math.min(15, Math.max(0, Math.round((Math.abs(metrics.fxDevBps) / 140) * 15)));
  const squeezePenalty = metrics.isSqueezeAlert ? 18 : 0;
  const convictionScore = Math.max(
    8,
    Math.min(98, zScorePts + edgePts + probPts + fxAlignPts - squeezePenalty)
  );

  let regime: ConvictionRegime = 'MEAN_REVERT';
  let regimeLabel = '中性均值回归';
  let directionLabel = '观望 / 轻仓高抛低吸';
  if (metrics.isSqueezeAlert) {
    regime = 'SQUEEZE_HOLD';
    regimeLabel = '挤仓预警观望';
    directionLabel = '严控反套 · 等待调期缓和';
  } else if (metrics.signal === 'IMPORT_OPEN' && convictionScore >= 68) {
    regime = 'STRONG_IMPORT';
    regimeLabel = '强进口正套窗口';
    directionLabel = '空国内 / 多外盘（锁定正套）';
  } else if (directionSign === 1 && (metrics.signal === 'IMPORT_OPEN' || netEdgeBps > 15)) {
    regime = 'IMPORT_BIAS';
    regimeLabel = '顺风进口套利';
    directionLabel = '空国内 / 多外盘（均值回归）';
  } else if (metrics.signal === 'EXPORT_OPEN' && convictionScore >= 68) {
    regime = 'STRONG_EXPORT';
    regimeLabel = '强出口反套窗口';
    directionLabel = '多国内 / 空外盘（深度贴水）';
  } else if (directionSign === -1 && (metrics.signal === 'EXPORT_OPEN' || netEdgeBps > 15)) {
    regime = 'EXPORT_BIAS';
    regimeLabel = '顺风反套窗口';
    directionLabel = '多国内 / 空外盘（折价修复）';
  }

  const targetPremPct =
    directionSign === 1
      ? Math.min(x0 - 0.15, equilibriumPremPct + Math.max(0, x0 - equilibriumPremPct) * 0.25)
      : directionSign === -1
      ? Math.max(x0 + 0.15, equilibriumPremPct - Math.max(0, equilibriumPremPct - x0) * 0.25)
      : equilibriumPremPct;

  const stopBuffer = Math.max(0.9, terminalStd * 1.35);
  const stopPremPct =
    directionSign === 1
      ? x0 + stopBuffer
      : directionSign === -1
      ? x0 - stopBuffer
      : equilibriumPremPct - stopBuffer;

  const targetDomPrice = metrics.importParity * (1 + targetPremPct / 100);
  const stopDomPrice = metrics.importParity * (1 + stopPremPct / 100);

  const rationaleLine = metrics.isSqueezeAlert
    ? `LME Cash-3M 高升水 $${cfg.lmeCash3M.toFixed(0)}/t 触发挤仓风控，建议下调仓位系数并密切盯防调期回归。`
    : directionSign === 1
    ? `当前溢价 ${x0 >= 0 ? '+' : ''}${x0.toFixed(2)}% 高于均衡位 ${equilibriumPremPct.toFixed(2)}%，${horizonDays}日内向均值收敛概率约 ${cleanWinProb.toFixed(0)}%。`
    : directionSign === -1
    ? `当前贴水 ${x0 >= 0 ? '+' : ''}${x0.toFixed(2)}% 低于均衡位 ${equilibriumPremPct.toFixed(2)}%，${horizonDays}日内修复空间约 ${expectedReversionPct.toFixed(2)}%。`
    : `盘面位于死区均衡附近（偏离 ${Math.abs(x0 - equilibriumPremPct).toFixed(2)}%），扣费后净期望薄弱，等待极端 2σ 触发。`;

  const verdict: InstitutionalVerdict = {
    regime,
    regimeLabel,
    directionSign,
    directionLabel,
    convictionScore,
    equilibriumPremPct,
    targetPremPct,
    stopPremPct,
    targetDomPrice,
    stopDomPrice,
    grossEdgePct,
    frictionPct,
    netEdgeBps,
    netEdgePerLotRmb,
    expectedSharpe,
    winProbabilityPct: Number.isFinite(cleanWinProb) ? cleanWinProb : 50,
    probImportOpenEndPct,
    probExportOpenEndPct,
    probDeadbandEndPct,
    kellyFractionPct: quarterKelly * 100,
    recommendedDomLots,
    halfLifeDays: effectiveHalfLife,
    rationaleLine,
    scoreBreakdown: [
      { label: '偏离极值', value: zScorePts, max: 35 },
      { label: '净期望', value: edgePts, max: 30 },
      { label: '胜率置信', value: probPts, max: 20 },
      { label: '汇率错配', value: fxAlignPts, max: 15 },
    ],
  };

  // 6. Canonical Macro Stress Test Scenarios (6 shocks)
  const stressDefs: Array<{
    id: string;
    name: string;
    shockLabel: string;
    opts: ParityEvalOptions;
  }> = [
    {
      id: 'fx_up',
      name: '人民币骤贬',
      shockLabel: 'FX +2.0%',
      opts: { fxOverride: metrics.contractFx * 1.02 },
    },
    {
      id: 'fx_down',
      name: '人民币骤升',
      shockLabel: 'FX -2.0%',
      opts: { fxOverride: metrics.contractFx * 0.98 },
    },
    {
      id: 'ext_rally',
      name: '外盘急拉',
      shockLabel: '外盘 +5.0%',
      opts: { globalPriceScale: 1.05 },
    },
    {
      id: 'ext_crash',
      name: '外盘闪崩',
      shockLabel: '外盘 -5.0%',
      opts: { globalPriceScale: 0.95 },
    },
    {
      id: 'squeeze',
      name: cfg.category === 'industrial' ? 'LME 挤仓恶化' : 'CIF 升水飙升',
      shockLabel: cfg.category === 'industrial' ? 'C-3M +$120/t' : 'CIF +$4/oz',
      opts:
        cfg.category === 'industrial'
          ? { lmeCash3MOverride: cfg.lmeCash3M + 120 }
          : { cifOverride: cfg.cifPremium + 4 },
    },
    {
      id: 'rate_shift',
      name: '利差重定价',
      shockLabel: 'CNY+50 / USD-50bp',
      opts: {
        cnyRateOverride: params.cnyRate + 0.005,
        usdRateOverride: Math.max(0, params.usdRate - 0.005),
      },
    },
  ];

  const stressScenarios: MacroStressScenario[] = stressDefs.map((s) => {
    const res = evaluateParityPoint(metrics, params, s.opts);
    const premiumDeltaPct = res.futPremiumPct - x0;
    // PnL on active trade direction (dir=1 正套 空国内/多外盘 => 外盘/汇率涨即 importParity 上移为盈利)
    const dir = directionSign === 0 ? 1 : directionSign;
    const estSpreadPnlRmb =
      effectiveNotionalRmb *
      ((dir * (res.importParity - metrics.importParity)) / Math.max(1, metrics.importParity));
    return {
      id: s.id,
      name: s.name,
      shockLabel: s.shockLabel,
      shockedFx: res.contractFx,
      shockedGlobal: res.globalAlignedPrice,
      shockedImportParity: res.importParity,
      shockedFutPremiumPct: res.futPremiumPct,
      premiumDeltaPct,
      estSpreadPnlRmb,
      signal: res.signal,
      flipped: res.signal !== metrics.signal,
    };
  });

  // 7. Expanded 5x5 Scenario Heatmap
  const fxDeltas = [-0.02, -0.01, 0, 0.01, 0.02];
  const priceDeltas = [-0.05, -0.025, 0, 0.025, 0.05];
  const matrixDir = directionSign === 0 ? 1 : directionSign;
  const matrix5x5: Matrix5x5Row[] = fxDeltas.map((fxDelta) => ({
    fxDelta,
    fxValue: metrics.contractFx * (1 + fxDelta),
    cells: priceDeltas.map((priceDelta) => {
      const res = evaluateParityPoint(metrics, params, {
        fxOverride: metrics.contractFx * (1 + fxDelta),
        globalPriceScale: 1 + priceDelta,
      });
      const spreadPnlRmb =
        effectiveNotionalRmb *
        ((matrixDir * (res.importParity - metrics.importParity)) / Math.max(1, metrics.importParity));
      return {
        fxDelta,
        priceDelta,
        futPremiumPct: res.futPremiumPct,
        importParity: res.importParity,
        spreadPnlRmb,
        signal: res.signal,
        isCurrent: fxDelta === 0 && priceDelta === 0,
      };
    }),
  }));

  void terminalCone;

  return {
    horizonDays,
    prior,
    verdict,
    cone,
    termStructure,
    greeks,
    tailRisk,
    stressScenarios,
    matrix5x5,
  };
}
