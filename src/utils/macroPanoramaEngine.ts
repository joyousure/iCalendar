import { MajorMacroMatrixDataset, MajorMacroRow } from './financeService';
import { Language } from '../types/calendar';
import { fetchGlobal10yYields } from './macroLiveSources';

export interface PanoramaLiveBenchmarks {
  us10y?: number;
  cn10y?: number;
  de10y?: number;
  jp10y?: number;
  goldUsdOz?: number;
  copperUsdTon?: number;
  usdcnh?: number;
  fetchedAt?: number;
  sources?: string[];
}

const LIVE_BENCHMARKS_CACHE_KEY = 'macro_panorama_live_benchmarks_v1';

// Verified late-December 2026 fallbacks (used ONLY when offline / before first live response)
const FALLBACK_US10Y = 5.06;
const FALLBACK_CN10Y = 1.54;
const FALLBACK_GOLD_USD_OZ = 3550;
const FALLBACK_COPPER_USD_TON = 11990;

export function loadCachedPanoramaLiveBenchmarks(): PanoramaLiveBenchmarks | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LIVE_BENCHMARKS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PanoramaLiveBenchmarks;
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {}
  return null;
}

function savePanoramaLiveBenchmarks(data: PanoramaLiveBenchmarks): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LIVE_BENCHMARKS_CACHE_KEY, JSON.stringify(data));
  } catch {}
}

function parseSinaQuotePrice(
  rawText: string,
  code: string,
  min: number,
  max: number
): number | undefined {
  if (!rawText) return undefined;
  const re = new RegExp(`hq_str_${code}="([^"]*)"`);
  const m = rawText.match(re);
  if (!m?.[1]) return undefined;
  const fields = m[1].split(',');
  for (const idx of [0, 7, 1, 8]) {
    const val = Number(fields[idx]);
    if (Number.isFinite(val) && val >= min && val <= max) {
      return val;
    }
  }
  return undefined;
}

/**
 * Real-time fetcher for sovereign 10Y yields (US/CN/DE/JP) + COMEX Gold (hf_GC) + LME Copper 3M (hf_CAD) + USD/CNH.
 * Reuses existing /api/macro/global-10y-yields and /api/metal/live backend proxy routes.
 */
export async function fetchPanoramaLiveBenchmarks(
  forceRefresh = false
): Promise<PanoramaLiveBenchmarks> {
  const prev = loadCachedPanoramaLiveBenchmarks() || {};
  const next: PanoramaLiveBenchmarks = { ...prev };
  const sources = new Set<string>(Array.isArray(prev.sources) ? prev.sources : []);
  let updated = false;

  const metalTask = (async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 7500);
      try {
        const resp = await fetch(`/api/metal/live${forceRefresh ? '?force=1' : ''}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          ok?: boolean;
          sinaText?: string;
          fetchedAt?: number;
        };
        if (!json?.ok || !json.sinaText) return;
        const gc = parseSinaQuotePrice(json.sinaText, 'hf_GC', 500, 20000);
        const cad = parseSinaQuotePrice(json.sinaText, 'hf_CAD', 2000, 50000);
        const cnh = parseSinaQuotePrice(json.sinaText, 'fx_susdcnh', 5, 10);
        if (gc !== undefined) {
          next.goldUsdOz = Math.round(gc);
          updated = true;
        }
        if (cad !== undefined) {
          next.copperUsdTon = Math.round(cad);
          updated = true;
        }
        if (cnh !== undefined) {
          next.usdcnh = Number(cnh.toFixed(4));
          updated = true;
        }
        if (gc !== undefined || cad !== undefined) {
          sources.add('metal-live');
        }
      } finally {
        window.clearTimeout(timer);
      }
    } catch {}
  })();

  const yieldsTask = (async () => {
    try {
      const yData = await fetchGlobal10yYields(forceRefresh, false);
      const lat = yData?.latest;
      if (!lat) return;
      if (typeof lat.us === 'number' && Number.isFinite(lat.us) && lat.us > 0 && lat.us < 15) {
        next.us10y = Number(lat.us.toFixed(2));
        updated = true;
      }
      if (typeof lat.cn === 'number' && Number.isFinite(lat.cn) && lat.cn > 0 && lat.cn < 15) {
        next.cn10y = Number(lat.cn.toFixed(2));
        updated = true;
      }
      if (typeof lat.de === 'number' && Number.isFinite(lat.de) && lat.de > -2 && lat.de < 15) {
        next.de10y = Number(lat.de.toFixed(2));
      }
      if (typeof lat.jp === 'number' && Number.isFinite(lat.jp) && lat.jp > -2 && lat.jp < 15) {
        next.jp10y = Number(lat.jp.toFixed(2));
      }
      if (typeof lat.us === 'number' || typeof lat.cn === 'number') {
        sources.add('global-10y');
      }
    } catch {}
  })();

  await Promise.allSettled([metalTask, yieldsTask]);

  if (updated) {
    next.fetchedAt = Date.now();
    next.sources = Array.from(sources);
    savePanoramaLiveBenchmarks(next);
  }
  return next;
}

export interface PanoramaSectorScore {
  id: string;
  label: string;
  score: number;
  momentum3m: number;
  latestDisplay: string;
  deltaText: string;
  deltaSign: 1 | 0 | -1;
  percentileText: string;
  summary: string;
  accentHex: string;
}

export interface PanoramaAnchorMetric {
  id: string;
  label: string;
  value: number;
  decimals: number;
  prefix: string;
  suffix: string;
  deltaText: string;
  deltaSign: 1 | 0 | -1;
  note: string;
  spark: number[];
}

export interface PanoramaSpreadDiagnostic {
  id: string;
  label: string;
  valueText: string;
  sign: 1 | 0 | -1;
  interpretation: string;
  implication: string;
}

export interface PanoramaFaiEngineBar {
  id: string;
  label: string;
  value: number;
  delta: number;
  deltaSign: 1 | 0 | -1;
  color: string;
  role: string;
}

export interface PanoramaCyclePoint {
  label: string;
  growthX: number;
  inflationY: number;
  isLatest: boolean;
}

export interface PanoramaTransmissionLink {
  id: string;
  fromLabel: string;
  fromVal: string;
  toLabel: string;
  toVal: string;
  channelTag: string;
  status: 'flowing' | 'blocked' | 'diverging';
  statusLabel: string;
  spreadText: string;
  mechanism: string;
  watchTrigger: string;
  parameterHint: string;
}

export type ForecastSeriesKey =
  | 'composite'
  | 'r_minus_g'
  | 'exports'
  | 'ppi'
  | 'cpi'
  | 'tsf'
  | 'cn10y';

export interface ForecastSeriesData {
  key: ForecastSeriesKey;
  label: string;
  unit: string;
  decimals: number;
  points: Array<{
    stepLabel: string;
    isForecast: boolean;
    low: number;
    base: number;
    high: number;
  }>;
  thesis: string;
}

export interface PanoramaScenarioCard {
  id: 'base' | 'upside' | 'tail';
  title: string;
  prob: number;
  accentHex: string;
  tag: string;
  targets: Array<{ label: string; value: string }>;
  narrative: string;
  trigger: string;
}

export interface PanoramaPolicyLever {
  id: string;
  domain: string;
  channel: string;
  urgency: number;
  stance: string;
  tools: string;
  lagText: string;
  multiplierTag: string;
  tradeoff: string;
  detail: string;
}

export interface PanoramaStrategyCard {
  id: string;
  assetClass: string;
  pricingLens: string;
  stanceLabel: string;
  stanceSign: 1 | 0 | -1;
  conviction: string;
  actionTitle: string;
  expression: string;
  detail: string;
  invalidation: string;
}

export interface PanoramaWatchItem {
  id: string;
  metric: string;
  current: string;
  threshold: string;
  signalMeaning: string;
}

export interface BlanchardShockFactor {
  id: 'ad' | 'as' | 'nx';
  label: string;
  shortTag: string;
  sharePct: number;
  impulse: number;
  directionLabel: string;
  accentHex: string;
  driverNote: string;
}

export interface BlanchardMicroAgentCard {
  id: 'households' | 'firms' | 'banks' | 'gov';
  agent: string;
  tag: string;
  tempScore: number;
  headlineMetric: string;
  friction: string;
  diagnosis: string;
  lever: string;
  accentHex: string;
}

export interface AccountingBalanceItem {
  id: 'private_gap' | 'fiscal_gap' | 'external_gap';
  label: string;
  formula: string;
  pressureLevel: number;
  stanceTag: string;
  accentHex: string;
  reading: string;
}

export interface MicroCleavageGroup {
  id: 'hh_cleavage' | 'firm_cleavage' | 'fin_fiscal_cleavage';
  title: string;
  subtitle: string;
  accentHex: string;
  segments: Array<{
    cohort: string;
    effectTag: string;
    effectSign: 1 | 0 | -1;
    mechanism: string;
  }>;
}

export interface HorizonOutlookCard {
  id: 'short' | 'medium' | 'long';
  horizon: string;
  focus: string;
  accentHex: string;
  coreTension: string;
  dominantPath: string;
  pivotCondition: string;
}

export interface RegimeBreakCard {
  id: 'tariff_squeeze' | 'rg_flip' | 'fisher_drag' | 'credible_pivot';
  title: string;
  kindLabel: string;
  likelihoodTag: string;
  accentHex: string;
  chain: string;
  blindSpot: string;
}

export interface ChinaChapterCard {
  id: 'today_split' | 'future_pivot';
  eraTag: string;
  title: string;
  accentHex: string;
  bullets: string[];
  constraintLine: string;
}

export interface MissingDataPillarCard {
  id: 'fiscal_ammo' | 'private_pulse' | 'household_wealth' | 'new_quality';
  badge: string;
  title: string;
  metrics: string;
  accentHex: string;
  whyCritical: string;
}

export interface UsChinaCompareItem {
  id: 'us' | 'cn';
  country: string;
  keyStats: string;
  balanceTag: string;
  accentHex: string;
  reading: string;
}

export interface UsChinaFutureVector {
  id: 'tariff_reroute' | 'compute_power' | 'ai_roi';
  num: string;
  title: string;
  accentHex: string;
  summary: string;
  hardConstraint: string;
}

export interface WorldSignalCard {
  id: 'gold' | 'copper' | 'efficiency_shift' | 'fiscal_dom';
  metric: string;
  priceTag: string;
  title: string;
  accentHex: string;
  reading: string;
}

export interface WorldDivisionCard {
  id: 'eu_jp' | 'global_south' | 'hard_assets';
  regionTag: string;
  title: string;
  accentHex: string;
  summary: string;
}

export interface HouseholdPlaybookCard {
  id: 'debt_deposit' | 'skill_moat' | 'purchasing_power';
  num: string;
  title: string;
  accentHex: string;
  principle: string;
  action: string;
}

export interface BeyondDataForceCard {
  id:
    | 'demographics'
    | 'ai_jobs'
    | 'global_debt'
    | 'global_rules'
    | 'safety_net'
    | 'trust_rules';
  title: string;
  horizon: string;
  directionLabel: string;
  accentHex: string;
  plainInsight: string;
  whyItMatters: string;
}

export interface CredibilityPillar {
  id: 'consistent' | 'aligned' | 'structural';
  title: string;
  statusLabel: string;
  accentHex: string;
  detail: string;
  proofSignal: string;
}

export interface MacroMastersSnapshot {
  rMinusG: number;
  rSafe: number;
  gRealProxy: number;
  gNomProxy: number;
  piExpected: number;
  uStar: number;
  uGap: number;
  yGap: number;
  piGap: number;
  isShift: number;
  lmStance: number;
  pcRegimeLabel: string;
  pcRegimeNote: string;
  fiscalMultiplierRange: string;
  fiscalMultiplierLabel: string;
  fiscalSpaceLabel: string;
  debtDynamicsTone: 'favorable' | 'balanced' | 'tight';
  scarringIndex: number;
  scarringLabel: string;
  okunNote: string;
  equationStrip: Array<{
    id: 'is' | 'pc' | 'rg';
    code: string;
    formula: string;
    headline: string;
    valueText: string;
    accentHex: string;
    note: string;
  }>;
  chinaDualNarrative: ChinaChapterCard[];
  missingDataPillars: MissingDataPillarCard[];
  accountingFlow: AccountingBalanceItem[];
  accountingHeadline: string;
  usChinaTodayHeadline: string;
  usChinaMatrix: UsChinaCompareItem[];
  usChinaFuture: UsChinaFutureVector[];
  worldEraShiftLine: string;
  worldSignals: WorldSignalCard[];
  worldDivisions: WorldDivisionCard[];
  householdPlaybook: HouseholdPlaybookCard[];
  shocks: BlanchardShockFactor[];
  dominantShockHeadline: string;
  knownUnknowns: string[];
  twoFacts: [string, string];
  centralTradeoff: string;
  macroTempScore: number;
  microTempScore: number;
  macroMicroGap: number;
  macroMicroLabel: string;
  macroMicroNote: string;
  fiscalCompositionNote: string;
  microAgents: BlanchardMicroAgentCard[];
  microCleavages: MicroCleavageGroup[];
  multiHorizon: HorizonOutlookCard[];
  regimeRisks: RegimeBreakCard[];
  beyondDataForces: BeyondDataForceCard[];
  credibilityPillars: CredibilityPillar[];
  credibilityHeadline: string;
}

export interface MacroPanoramaReport {
  latestPeriodLabel: string;
  regimeTag: string;
  cycleQuadrant: 'recovery' | 'overheat' | 'stagflation' | 'slowdown';
  cycleQuadrantLabel: string;
  regimeHeadline: string;
  regimeSubline: string;
  executiveVerdict: string;
  compositeIndex: number;
  compositeDelta3m: number;
  diffusionBreadth: number;
  growthMomentum: number;
  inflationPressure: number;
  liquidityEase: number;
  externalStrength: number;
  ppiCpiScissors: number;
  realYield10y: number;
  termSpreadBps: number;
  prodDemandGap: number;
  creditActivationGap: number;
  privateCapexGap: number;
  strongestDriver: string;
  primaryDrag: string;
  blanchard: MacroMastersSnapshot;
  anchors: PanoramaAnchorMetric[];
  sectors: PanoramaSectorScore[];
  faiEngines: PanoramaFaiEngineBar[];
  spreads: PanoramaSpreadDiagnostic[];
  cycleTrail: PanoramaCyclePoint[];
  transmissions: PanoramaTransmissionLink[];
  forecastSeries: Record<ForecastSeriesKey, ForecastSeriesData>;
  scenarios: PanoramaScenarioCard[];
  policyLevers: PanoramaPolicyLever[];
  strategies: PanoramaStrategyCard[];
  watchlist: PanoramaWatchItem[];
  keyRiskLine: string;
  dataQualityBadge: string;
  liveUs10y: number;
  liveCn10y: number;
  liveGoldUsdOz: number;
  liveCopperUsdTon: number;
  liveUsCnSpreadBps: number;
  liveSyncedAt: number | null;
  isMarketLive: boolean;
}

function findRow(
  dataset: MajorMacroMatrixDataset | null | undefined,
  rowId: string
): MajorMacroRow | null {
  if (!dataset || !Array.isArray(dataset.groups)) return null;
  for (const g of dataset.groups) {
    if (!g || !Array.isArray(g.rows)) continue;
    const hit = g.rows.find((r) => r && r.id === rowId);
    if (hit) return hit;
  }
  return null;
}

function getLatestVal(row: MajorMacroRow | null, fallback: number): number {
  if (!row || !Array.isArray(row.values)) return fallback;
  for (let i = row.values.length - 1; i >= 0; i--) {
    const v = row.values[i];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return fallback;
}

function getNumericSeries(row: MajorMacroRow | null): number[] {
  if (!row || !Array.isArray(row.values)) return [];
  return row.values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

function getValAtOffset(row: MajorMacroRow | null, offsetFromEnd: number, fallback: number): number {
  const nums = getNumericSeries(row);
  if (nums.length === 0) return fallback;
  const idx = Math.max(0, Math.min(nums.length - 1, nums.length - 1 - offsetFromEnd));
  return nums[idx];
}

function getRowDelta(row: MajorMacroRow | null): number {
  if (!row) return 0;
  if (typeof row.momDelta === 'number' && Number.isFinite(row.momDelta)) return row.momDelta;
  const nums = getNumericSeries(row);
  if (nums.length >= 2) return Number((nums[nums.length - 1] - nums[nums.length - 2]).toFixed(2));
  return 0;
}

function getRow3mMomentum(row: MajorMacroRow | null): number {
  const nums = getNumericSeries(row);
  if (nums.length >= 4) return Number((nums[nums.length - 1] - nums[nums.length - 4]).toFixed(2));
  if (nums.length >= 2) return Number((nums[nums.length - 1] - nums[0]).toFixed(2));
  return 0;
}

function computeMedian(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computePercentileRank(row: MajorMacroRow | null, fallback = 50): number {
  if (!row) return fallback;
  const nums = getNumericSeries(row);
  if (nums.length < 3) return fallback;
  const latest = nums[nums.length - 1];
  const le = nums.filter((x) => x <= latest).length;
  let pct = Math.round((le / nums.length) * 100);
  if (row.invertColor) pct = 100 - pct;
  return clamp(pct, 2, 98);
}

function normalizeRowScore(row: MajorMacroRow | null, fallback = 50): number {
  if (!row) return fallback;
  const nums = getNumericSeries(row);
  if (nums.length === 0) return fallback;
  const latest = nums[nums.length - 1];
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (max - min < 0.001) return fallback;
  let ratio = (latest - min) / (max - min);
  if (row.invertColor) ratio = 1 - ratio;
  return Math.round(clamp(12 + ratio * 84, 12, 96));
}

function makeSpark(row: MajorMacroRow | null, count = 8): number[] {
  const nums = getNumericSeries(row);
  if (nums.length < 2) return [0.5, 0.52, 0.49, 0.54, 0.53, 0.56];
  const slice = nums.slice(-count);
  const min = Math.min(...slice);
  const max = Math.max(...slice);
  const span = Math.max(0.001, max - min);
  return slice.map((v) => clamp((v - min) / span, 0.08, 0.96));
}

function makeSparkFromValues(vals: number[]): number[] {
  if (vals.length < 2) return [0.5, 0.48, 0.46, 0.45, 0.44, 0.43];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(0.001, max - min);
  return vals.map((v) => clamp((v - min) / span, 0.08, 0.96));
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function signOf(v: number): 1 | 0 | -1 {
  if (v > 0.0001) return 1;
  if (v < -0.0001) return -1;
  return 0;
}

function fmtSigned(v: number, decimals: number, suffix = ''): string {
  const s = v > 0 ? '+' : '';
  return `${s}${v.toFixed(decimals)}${suffix}`;
}

export function buildMacroPanoramaReport(
  dataset: MajorMacroMatrixDataset,
  language: Language,
  liveBenchmarks?: PanoramaLiveBenchmarks | null
): MacroPanoramaReport {
  const isTw = language === 'zh-TW';
  const isEn = !isTw && language !== 'zh-CN';
  const safeCols = Array.isArray(dataset?.columns) ? dataset.columns : [];
  const safeYearGroups = Array.isArray(dataset?.yearGroups) ? dataset.yearGroups : [];

  // Live matrix indicator anchors
  const indVa = findRow(dataset, 'ind_va');
  const mfgPmi = findRow(dataset, 'mfg_pmi');
  const unemp = findRow(dataset, 'urban_unemp');
  const retail = findRow(dataset, 'retail_sales');
  const fai = findRow(dataset, 'fai');
  const mfgInv = findRow(dataset, 'mfg_inv');
  const infraInv = findRow(dataset, 'infra_inv');
  const privInv = findRow(dataset, 'priv_inv');
  const exportsRow = findRow(dataset, 'exports');
  const importsRow = findRow(dataset, 'imports');
  const cpiRow = findRow(dataset, 'cpi_row');
  const coreCpiRow = findRow(dataset, 'core_cpi_row');
  const ppiRow = findRow(dataset, 'ppi_row');
  const reDev = findRow(dataset, 're_dev_inv');
  const homeSales = findRow(dataset, 'home_sales');
  const tsfRow = findRow(dataset, 'tsf_row');
  const m1Row = findRow(dataset, 'm1_row');
  const cn1y = findRow(dataset, 'cn1y_row');
  const cn10y = findRow(dataset, 'cn10y_row');

  const vInd = getLatestVal(indVa, 4.6);
  const vPmi = getLatestVal(mfgPmi, 49.4);
  const vUnemp = getLatestVal(unemp, 5.1);
  const vRetail = getLatestVal(retail, 0.5);
  const vFai = getLatestVal(fai, -8.9);
  const vMfgInv = getLatestVal(mfgInv, -1.2);
  const vInfraInv = getLatestVal(infraInv, 2.8);
  const vPrivInv = getLatestVal(privInv, -12.1);
  const vExp = getLatestVal(exportsRow, 30.2);
  const vImp = getLatestVal(importsRow, 41.8);
  const vCpi = getLatestVal(cpiRow, 0.6);
  const vCoreCpi = getLatestVal(coreCpiRow, 0.8);
  const vPpi = getLatestVal(ppiRow, 5.3);
  const vReDev = getLatestVal(reDev, -22.1);
  const vHomeSales = getLatestVal(homeSales, -14.6);
  const vTsf = getLatestVal(tsfRow, 7.0);
  const vM1 = getLatestVal(m1Row, 4.2);
  const v1y = getLatestVal(cn1y, 1.2);
  const matrixCn10y = getLatestVal(cn10y, FALLBACK_CN10Y);
  const v10y =
    liveBenchmarks?.cn10y && Number.isFinite(liveBenchmarks.cn10y)
      ? liveBenchmarks.cn10y
      : matrixCn10y;
  const vUs10y =
    liveBenchmarks?.us10y && Number.isFinite(liveBenchmarks.us10y)
      ? liveBenchmarks.us10y
      : FALLBACK_US10Y;
  const vGold =
    liveBenchmarks?.goldUsdOz && Number.isFinite(liveBenchmarks.goldUsdOz)
      ? Math.round(liveBenchmarks.goldUsdOz)
      : FALLBACK_GOLD_USD_OZ;
  const vCopper =
    liveBenchmarks?.copperUsdTon && Number.isFinite(liveBenchmarks.copperUsdTon)
      ? Math.round(liveBenchmarks.copperUsdTon)
      : FALLBACK_COPPER_USD_TON;
  const isMarketLive = Boolean(liveBenchmarks?.fetchedAt);
  const liveUsCnSpreadBps = Math.round((vUs10y - v10y) * 100);
  const us10yStr = `${vUs10y.toFixed(2)}%`;
  const cn10yStr = `${v10y.toFixed(2)}%`;
  const goldStr = `$${vGold.toLocaleString('en-US')}/oz`;
  const goldShort = `$${vGold.toLocaleString('en-US')}`;
  const copperStr = `$${vCopper.toLocaleString('en-US')}/t`;
  const copperK = `$${(vCopper / 1000).toFixed(1)}k/t`;

  const ppiCpiScissors = Number((vPpi - vCpi).toFixed(1));
  const ppiCoreWedge = Number((vPpi - vCoreCpi).toFixed(1));
  const realYield10y = Number((v10y - vCoreCpi).toFixed(2));
  const termSpreadBps = Math.round((v10y - v1y) * 100);
  const prodDemandGap = Number((vInd - vRetail).toFixed(1));
  const creditActivationGap = Number((vM1 - vTsf).toFixed(1));
  const privateCapexGap = Number((vPrivInv - vFai).toFixed(1));
  const tradeSpread = Number((vExp - vImp).toFixed(1));

  // Core debt dynamics: Δb = (r − g)b − primary_surplus
  const computeRMinusGAtOffset = (off: number) => {
    const indO = getValAtOffset(indVa, off, vInd);
    const retO = getValAtOffset(retail, off, vRetail);
    const pmiO = getValAtOffset(mfgPmi, off, vPmi);
    const cpiO = getValAtOffset(cpiRow, off, vCpi);
    const coreO = getValAtOffset(coreCpiRow, off, vCoreCpi);
    const ppiO = getValAtOffset(ppiRow, off, vPpi);
    const y10O = getValAtOffset(cn10y, off, v10y);

    const gRealO = clamp(
      0.45 * indO + 0.35 * clamp(retO, -2, 10) + 0.2 * (5.0 + (pmiO - 50) * 0.6),
      0.6,
      8.8
    );
    const deflatorO = 0.6 * cpiO + 0.4 * clamp(ppiO, -4, 6);
    const gNomO = gRealO + deflatorO;
    const piExpO = 0.65 * coreO + 0.35 * 1.2;
    return {
      rMinusG: Number((y10O - gNomO).toFixed(2)),
      rSafe: Number((y10O - piExpO).toFixed(2)),
      gReal: Number(gRealO.toFixed(2)),
      gNom: Number(gNomO.toFixed(2)),
      piExp: Number(piExpO.toFixed(2)),
    };
  };

  const rgNow = computeRMinusGAtOffset(0);
  const rgHistSeries = [7, 6, 5, 4, 3, 2, 1, 0].map((off) => computeRMinusGAtOffset(off).rMinusG);
  const rgDelta1 = Number(
    (rgHistSeries[rgHistSeries.length - 1] - rgHistSeries[rgHistSeries.length - 2]).toFixed(2)
  );

  const unempSeries = getNumericSeries(unemp);
  const uStar = Number(clamp(computeMedian(unempSeries, 5.1), 4.9, 5.4).toFixed(2));
  const uGap = Number((vUnemp - uStar).toFixed(2));

  const yGap = Number(
    clamp(
      -1.8 * uGap + (vPmi - 50) * 0.45 + (clamp(vRetail, -4, 10) - 4.0) * 0.16,
      -4.0,
      4.0
    ).toFixed(2)
  );
  const piGap = Number((vCoreCpi - 1.5).toFixed(2));

  const isShift = Number(
    clamp(
      (vRetail - 3.0) * 0.11 +
        (vPrivInv + 2.0) * 0.032 +
        (vHomeSales + 4.0) * 0.025 +
        (vInfraInv - 2.0) * 0.03 +
        clamp(vExp - 6.0, -10, 20) * 0.015,
      -0.88,
      0.88
    ).toFixed(2)
  );
  const lmStance = Number(
    clamp((v10y - 2.2) * 0.72 + (creditActivationGap < -1.5 ? -0.15 : 0.08), -0.85, 0.85).toFixed(2)
  );

  const scarringIndex = Math.round(
    clamp(
      34 +
        Math.max(0, -vPrivInv) * 1.45 +
        Math.max(0, -vReDev) * 0.85 +
        Math.max(0, -creditActivationGap) * 3.8 +
        Math.max(0, 3.0 - vRetail) * 4.2 -
        Math.max(0, vExp - 10) * 0.35,
      18,
      92
    )
  );
  const scarringLabel =
    scarringIndex >= 68
      ? isTw ? '遲滯損耗偏高' : isEn ? 'High Hysteresis Risk' : '迟滞损耗偏高'
      : scarringIndex >= 45
      ? isTw ? '慢修復磨損期' : isEn ? 'Slow Repair Zone' : '慢修复磨损期'
      : isTw ? '損耗可控' : isEn ? 'Contained Risk' : '损耗可控';

  const isLowBoundLike = v10y < 2.0 && yGap < -0.25 && creditActivationGap < -0.5;
  const fiscalMultiplierRange = isLowBoundLike
    ? '1.1–1.5倍'
    : yGap < 0
    ? '0.8–1.2倍'
    : '0.5–0.8倍';
  const fiscalMultiplierRangeEn = isLowBoundLike ? '1.1–1.5×' : yGap < 0 ? '0.8–1.2×' : '0.5–0.8×';
  const multDisplay = isEn ? fiscalMultiplierRangeEn : fiscalMultiplierRange;

  const fiscalMultiplierLabel = isLowBoundLike
    ? isTw ? '低利率與產出缺口下乘數偏強' : isEn ? 'High Multiplier Regime' : '低利率与缺口下带动较强'
    : yGap < 0
    ? isTw ? '財政帶動高於常態' : isEn ? 'Above-Normal Lift' : '财政带动高于常态'
    : isTw ? '謹防擠出私人資本' : isEn ? 'Crowding-Out Caution' : '谨防挤出私人资本';

  const debtDynamicsTone: MacroMastersSnapshot['debtDynamicsTone'] =
    rgNow.rMinusG <= -1.2 ? 'favorable' : rgNow.rMinusG < 0 ? 'balanced' : 'tight';

  const fiscalSpaceLabel =
    debtDynamicsTone === 'favorable'
      ? isTw ? 'r < g 緩衝明確 · 須盯基本赤字' : isEn ? 'r < g Buffer · Watch Primary Deficit' : 'r < g 缓冲明确 · 须盯基本赤字'
      : debtDynamicsTone === 'balanced'
      ? isTw ? '緩衝有限 · 強化支出效率' : isEn ? 'Moderate Room · Discipline Key' : '缓冲有限 · 强化支出效率'
      : isTw ? '成本倒掛 · 滾動約束收緊' : isEn ? 'Tightening Debt Arithmetic' : '成本倒挂 · 滚动约束趋紧';

  const pcRegimeLabel =
    piGap < -0.35 && uGap >= -0.08
      ? isTw ? '貨幣推繩子 · 偏通縮約束' : isEn ? 'Pushing on a String · Cool Core' : '货币推绳子 · 偏通缩压力'
      : ppiCoreWedge > 2.2 && piGap < 0
      ? isTw ? '供給衝擊與內需偏冷並存' : isEn ? 'Input Spike vs Weak Core' : '上游脉冲与内需偏冷并存'
      : piGap >= 0.2 && uGap < 0
      ? isTw ? '要素偏緊 · 通脹抬升' : isEn ? 'Tight Slack · Price Risk' : '要素偏紧 · 通胀风险抬升'
      : isTw ? '就業與物價大體均衡' : isEn ? 'Balanced Slack & Prices' : '就业与物价大体均衡';

  const pcRegimeNote =
    piGap < -0.35
      ? isTw
        ? `核心物價 ${vCoreCpi.toFixed(1)}% 與 10Y 國債壓在 ${v10y.toFixed(2)}% 並存，呈現典型「資產負債表修復期」：私人部門加槓桿疲弱，低利率推不動需求。`
        : isEn
        ? `Core CPI (${vCoreCpi.toFixed(1)}%) alongside ${v10y.toFixed(2)}% 10Y yields marks a classic balance-sheet repair phase where rate cuts push on a string.`
        : `核心物价 ${vCoreCpi.toFixed(1)}% 与 ${v10y.toFixed(2)}% 长债利率并存，是典型“资产负债表修复期”：私人部门不愿加杠杆，单纯降息难以点燃需求。`
      : ppiCoreWedge > 2.2
      ? isTw
        ? `出廠價較核心物價高出 ${fmtSigned(ppiCoreWedge, 1, '點')}，實質是全球物理補庫衝擊撞上國內內捲式價格戰，利潤在中下游被劇烈擠壓。`
        : isEn
        ? `PPI leads core by ${fmtSigned(ppiCoreWedge, 1, 'pp')} as global physical restocking collides with domestic price wars, crushing midstream profits.`
        : `出厂价高出核心物价 ${fmtSigned(ppiCoreWedge, 1, '点')}，实质是全球资源与电网补库撞上国内内卷式价格战，利润在中下游被剧烈压缩。`
      : isTw
      ? '失業率與核心物價大體協調，雙向失衡壓力暫不明顯。'
      : isEn
      ? 'Labor slack and core inflation remain broadly balanced.'
      : '失业率与核心物价大体协调，双向失衡压力暂不显著。';

  const indMom3 = getRow3mMomentum(indVa);
  const unempMom3 = getRow3mMomentum(unemp);
  const okunConsistent = indMom3 * unempMom3 <= 0.05;
  const okunNote = okunConsistent
    ? isTw
      ? `奧肯校驗一致：工業增速（${fmtSigned(indMom3, 1, '點')}）與失業率（${fmtSigned(unempMom3, 2, '點')}）反向聯動，但均值遮蔽青年與靈活就業結構壓力。`
      : isEn
      ? `Okun check holds: output (${fmtSigned(indMom3, 1, 'pp')}) and joblessness (${fmtSigned(unempMom3, 2, 'pp')}) move inversely, though averages mask youth strain.`
      : `奥肯校验一致：工业增速（${fmtSigned(indMom3, 1, '点')}）与失业率（${fmtSigned(unempMom3, 2, '点')}）反向对应；但总量均值掩盖青年与灵活用工压力。`
    : isTw
    ? `奧肯背離：工業（${fmtSigned(indMom3, 1, '點')}）與失業率（${fmtSigned(unempMom3, 2, '點')}）同向動，印證自動化與資本深化削弱了單位工業產出的就業彈性。`
    : isEn
    ? `Okun divergence: output (${fmtSigned(indMom3, 1, 'pp')}) and joblessness (${fmtSigned(unempMom3, 2, 'pp')}) moved together — automation lowers jobs per output unit.`
    : `奥肯出现背离：工业（${fmtSigned(indMom3, 1, '点')}）与失业率（${fmtSigned(unempMom3, 2, '点')}）同向变动，印证自动化正削弱单位工业增长的就业弹性。`;

  // ONE: China Today (2026-12) vs China Tomorrow (Dual Narrative + 10Y Window)
  const chinaDualNarrative: ChinaChapterCard[] = [
    {
      id: 'today_split',
      eraTag: isTw ? '今天的中國 · 2026年12月' : isEn ? 'China Today · Dec 2026' : '今天的中国 · 2026年12月',
      title: isTw ? '冰火兩重天的「雙重敘事」' : isEn ? 'A Tale of Two Economies' : '冰火两重天的“双重叙事”',
      accentHex: '#E16582',
      bullets: isTw
        ? [
            '製造與技術突圍：製造業增加值佔全球約 26%–30%（UNIDO/世行口徑），機電產品佔出口約六成、「新三樣」延續高增；2025 年 R&D 強度達 2.80%（首超 OECD 均值 2.72%）。',
            `內部資產負債表出清：地產下行餘波延續，居民消費佔 GDP 長期徘徊 39.9%–40%；10Y 國債壓在 ${cn10yStr}、核心物價 ${vCoreCpi.toFixed(1)}%，呈現典型「貨幣推繩子」。`,
            `分配與流動性堵點：低利率（${cn10yStr}）壓低淨儲蓄家庭利息收入反而推升預防性儲蓄，資金更多流向出口製造與政府化債，「生產強、體感冷」並存。`,
          ]
        : isEn
        ? [
            'Industrial depth: ~26–30% of global manufacturing value-added (UNIDO/WB); electromechanical goods hold ~60% of exports as EVs/batteries/solar surge; 2025 R&D hit 2.80% (topping OECD 2.72%).',
            `Balance-sheet repair: housing drag lingers, household consumption sits at ~39.9–40% of GDP, 10Y holds ${cn10yStr} and core CPI ${vCoreCpi.toFixed(1)}% — classic pushing on a string.`,
            `Liquidity bottleneck: ${cn10yStr} safe yields trim saver interest cash flow while credit pools into exports and debt swaps — strong output beside cool street sentiment.`,
          ]
        : [
            '制造与技术突围：制造业增加值占全球约 26%–30%（UNIDO/世行口径），机电产品占出口约六成、“新三样”延续高增；2025 年 R&D/GDP 已达 2.80%（首超 OECD 均值 2.72%）。',
            `内部资产负债表出清：地产余波未尽，居民消费占 GDP 徘徊 39.9%–40%；10Y 国债 ${cn10yStr}、核心物价 ${vCoreCpi.toFixed(1)}%，私人部门加杠杆意愿偏弱。`,
            `分配与流动性堵点：无风险利率压至 ${cn10yStr} 令净储蓄家庭财产性收入缩水、预防性储蓄反升，资金流向出口与化债，“生产强”与“体感冷”并存。`,
          ],
      constraintLine: isTw
        ? '本質：全門類工業大國正從「土地金融＋地產舊引擎」切換至「高端製造＋新能源電網＋AI 應用新引擎」。'
        : isEn
        ? 'Core shift: pivoting from land-finance & property to advanced manufacturing, clean grids, and AI-enabled services.'
        : '本质：全门类工业大国正经历“土地金融＋地产旧引擎”向“高端制造＋新能源电网＋AI 应用新引擎”的剧烈换挡。',
    },
    {
      id: 'future_pivot',
      eraTag: isTw ? '未來的中國 · 2027–2036' : isEn ? 'China Ahead · 2027–2036' : '未来的中国 · 十年跃迁窗口',
      title: isTw ? '從「世界工廠」躍遷至「內需與全球供應鏈樞紐」' : isEn ? 'From World Factory to Global Hub' : '从“世界工厂”到“内需与供应链枢纽”',
      accentHex: '#2EB89A',
      bullets: isTw
        ? [
            '內部破局靠財政直達民生：降息邊際效應遞減，未來 2–3 年重心須轉向社保、育兒、養老、農業轉移人口市民化與消費端，配合破除內捲式價格戰，實質抬升消費率。',
            '外部破局靠產能全球化出海：升級版 1980 年代日本路徑——「研發與高壁壘核心部件留本土＋組裝與終端產能嵌入東盟、拉美、中東與歐洲」，同步推進人民幣區域化。',
            '結構回報重塑：以 FDI 與供應鏈賦能穿透關稅壁壘，將單一貿易順差轉化為全球跨國資產收益與標準輸出。',
          ]
        : isEn
        ? [
            'Internal pivot: monetary cuts fade; over 2–3 years deficits must pivot directly to pensions, childcare, healthcare, migrant-worker integration, and ending price wars.',
            'External pivot: an upgraded 1980s Japan playbook — keep R&D & core parts domestic while embedding assembly across ASEAN, LatAm, Middle East & Europe with RMB settlement.',
            'Return shift: convert trade surpluses into global FDI earnings and industrial standards rather than tariff-exposed exports alone.',
          ]
        : [
            '内部破局靠财政直达民生：未来 2–3 年重心须从“重投资、重供给”转向赤字直达社保、育儿、养老、消费与农业转移人口市民化，并破除内卷式价格战。',
            '外部破局靠产能全球化出海：升级版 1980 年代日本出海路径——“研发与高壁垒核心部件留本土＋组装产能嵌入东盟、拉美、中东与欧洲”，伴随人民币区域化。',
            '回报形态跃迁：通过对外直接投资（FDI）穿透关税壁垒，将单一货物顺差转化为全球供应链枢纽与跨国资本回报。',
          ],
      constraintLine: isTw
        ? '硬慢變數警告：2025 年 65 歲+ 佔比已達 15.9%（首超 0–14 歲少兒 15.1%），留給中國完成 TFP 躍升與築牢社保網的窗口僅約十年。'
        : isEn
        ? 'Hard clock: 65+ aging hit 15.9% in 2025 (surpassing under-15 at 15.1%) — leaving roughly one decade to lift TFP and anchor social safety nets.'
        : '不可逆慢变量：2025 年 65 岁+ 占比已达 15.9%（首超 0–14 岁少儿 15.1%），留给中国完成 TFP 跃升与筑牢社保网的窗口仅剩十年左右。',
    },
  ];

  // Four Critical Dashboard Missing Indicators ("What monthly rows don't show!")
  const missingDataPillars: MissingDataPillarCard[] = [
    {
      id: 'fiscal_ammo',
      badge: isTw ? '補完 01 · 財政彈藥' : isEn ? 'Gap 01 · Fiscal Ammo' : '补完 01 · 财政弹药',
      title: isTw ? '廣義財政與稅收含金量' : isEn ? 'Broad Deficit & Tax Quality' : '广义财政与税收含金量',
      metrics: isTw ? '廣義赤字率 · 專項/特別國債進度 · 一般公共預算收入' : isEn ? 'Broad deficit · Bond pace · Tax revenue YoY' : '广义赤字率 · 专项/特别国债进度 · 公共预算收入',
      accentHex: '#7DD3FC',
      whyCritical: isTw
        ? '中國不同於純市場經濟，地方與財政資產負債表是第一驅動力；缺了它，就看不清真實赤字彈藥與化債進度。'
        : isEn
        ? 'Fiscal balance sheets are the primary engine; without tax quality and issuance pace, true stimulus ammo stays invisible.'
        : '中国不同于西方纯市场经济，财政与地方资产负债表是第一驱动力；缺了税收含金量与发债进度，就看不清真实弹药与化债进展。',
    },
    {
      id: 'private_pulse',
      badge: isTw ? '補完 02 · 市場活力' : isEn ? 'Gap 02 · Private Pulse' : '补完 02 · 市场活力',
      title: isTw ? '民間投資與中小企剪刀差' : isEn ? 'Private Capex & SME PMI' : '民间投资与中小企剪刀差',
      metrics: isTw
        ? '民間固投同比 · 官方 vs RatingDog 中國製造業 PMI（標普全球編製）'
        : isEn
        ? 'Private FAI · Official vs RatingDog China Mfg PMI (S&P Global)'
        : '民间固投同比 · 官方 vs RatingDog中国制造业PMI（标普全球）',
      accentHex: '#D9B068',
      whyCritical: isTw
        ? '國企投資往往逆週期托底；真正反映市場自發信心與約八成城鎮就業壓力的，是民間投資與標普全球 RatingDog 中小企業景氣剪刀差。'
        : isEn
        ? 'SOEs stabilize countercyclically; organic confidence and ~80% urban job security live inside private capex and the S&P Global RatingDog China Mfg PMI.'
        : '国企投资多逆周期托底，真正反映市场自发活力与城镇就业体感的是民间投资与标普全球 RatingDog 中小企景气剪刀差。',
    },
    {
      id: 'household_wealth',
      badge: isTw ? '補完 03 · 家庭身家' : isEn ? 'Gap 03 · Family Wealth' : '补完 03 · 家庭财富',
      title: isTw ? '存量房價與權益財富錨' : isEn ? 'Resale Homes & Mortgages' : '存量房价与杠杆意愿',
      metrics: isTw ? '70城二手房價同比 · 滬深300 · 住戶中長期貸款' : isEn ? '70-city resale · CSI 300 · Household LT loans' : '70城二手房价 · 沪深300 · 住户中长期贷款',
      accentHex: '#E16582',
      whyCritical: isTw
        ? '居民近 60% 財富沉澱在房產中，僅看開發投資遠遠不夠；存量房價與按揭意願不企穩，消費佔比難以真正跳升。'
        : isEn
        ? 'With ~60% of wealth in homes, resale prices and mortgage demand dictate whether household consumption shares can break out.'
        : '居民近 60% 财富沉淀于房产，仅看开发投资远远不够；二手房价与房贷意愿不企稳，消费占比很难真正跳升。',
    },
    {
      id: 'new_quality',
      badge: isTw ? '補完 04 · 新質底牌' : isEn ? 'Gap 04 · Physical Truth' : '补完 04 · 新质底牌',
      title: isTw ? '抗關稅結構與實體開工鐵證' : isEn ? 'Export Mix & Electricity' : '抗关税结构与用电铁证',
      metrics: isTw ? '機電/「新三樣」出口佔比 · 全社會用電量同比' : isEn ? 'High-tech/EV export share · Power usage YoY' : '高技术/机电/“新三样”占比 · 全社会用电量',
      accentHex: '#2EB89A',
      whyCritical: isTw
        ? '單看出口總增速看不出抗打擊能力；高技術產品佔比與剔除統計水分的用電量，才是實體開工率與韌性的硬指標。'
        : isEn
        ? 'Headline export totals mask resilience; high-tech shares and raw electricity output verify authentic factory utilization.'
        : '单看出口总增速看不出抗冲击底牌；高技术出口占比与剔除水分的全社会用电量，才是实体开工率与产业升级的铁证。',
    },
  ];

  // HARD GODLEY SECTORAL BALANCES IDENTITY: (S − I) + (T − G) ≡ (X − M)
  const privateExcessPressure = Math.round(
    clamp(
      54 +
        Math.max(0, 3.0 - vRetail) * 7 +
        Math.max(0, -vPrivInv) * 1.9 +
        Math.max(0, -creditActivationGap) * 4.5,
      25,
      96
    )
  );
  const fiscalOffsetPressure = Math.round(
    clamp(42 + Math.max(0, vInfraInv) * 4.2 + Math.max(0, -vReDev) * 1.1, 22, 92)
  );
  const externalAbsorbPressure = Math.round(
    clamp(38 + Math.max(0, vExp) * 1.7 + Math.max(0, -prodDemandGap) * -2.2, 20, 96)
  );

  const accountingFlow: AccountingBalanceItem[] = [
    {
      id: 'private_gap',
      label: isTw ? '私人部門超額儲蓄' : isEn ? 'Private Net Saving' : '私人部门超额储蓄',
      formula: 'S − I',
      pressureLevel: privateExcessPressure,
      stanceTag: isTw ? '盈餘高企' : isEn ? 'Excess Surplus' : '储蓄过剩',
      accentHex: '#E16582',
      reading: isTw
        ? `民間投資收縮（${fmtSigned(vPrivInv, 1, '%')}）疊加消費佔比僅 39%–40%，形成巨量「儲蓄減投資」盈餘；無承接則產出被迫下行。`
        : isEn
        ? `Weak private capex (${fmtSigned(vPrivInv, 1, '%')}) and 39–40% consumption share leave huge unabsorbed savings seeking outlets.`
        : `民间投资收缩（${fmtSigned(vPrivInv, 1, '%')}）叠加消费占比 39%–40%，生成巨额储蓄盈余；若无外部或财政承接，产出被迫下降。`,
    },
    {
      id: 'fiscal_gap',
      label: isTw ? '合併財政淨赤字' : isEn ? 'Consolidated Deficit' : '合并财政净赤字',
      formula: 'G − T',
      pressureLevel: fiscalOffsetPressure,
      stanceTag: isTw ? '央行與中央承接' : isEn ? 'Central Offset' : '央地分化对冲',
      accentHex: '#7DD3FC',
      reading: isTw
        ? '地方賣地萎縮引發順週期延付欠款（隱性緊縮），須由中央財政直接向民生與化債擴張，阻斷「私人＋地方」共振萎縮。'
        : isEn
        ? 'Land-finance shortfalls induce stealth local tightening; central deficits must pivot toward households and swaps.'
        : '地方土地财政下滑形成延付账款的隐性紧缩，亟需中央依托低成本举债向居民与化债端扩张，阻断共振下行。',
    },
    {
      id: 'external_gap',
      label: isTw ? '經常項目順差吸收' : isEn ? 'Current Account' : '经常项目顺差承接',
      formula: 'X − M',
      pressureLevel: externalAbsorbPressure,
      stanceTag: isTw ? '觸及夥伴容忍上限' : isEn ? 'Tariff Ceiling' : '受制海外上限',
      accentHex: '#2EB89A',
      reading: isTw
        ? `出口（${fmtSigned(vExp, 1, '%')}）替國內消化巨大供給盈餘，但受制於全球貿易夥伴逆差承受力與關稅反制，難以無限擴張。`
        : isEn
        ? `Exports (${fmtSigned(vExp, 1, '%')}) vent domestic surplus abroad — hitting rising partner deficit and tariff limits.`
        : `出口（${fmtSigned(vExp, 1, '%')}）本质是将国内供给盈余转为海外吸收，但受限于贸易伙伴政治承受力与关税壁垒，难作永久依赖。`,
    },
  ];

  const accountingHeadline = isTw
    ? '戈德利部門收支恆等式 (S − I) + (T − G) ≡ (X − M)：美國高消費高赤字內生對應巨額逆差，中國高儲蓄高製造內生對應巨額順差——這是數學約束，絕非單靠關稅口號能改變。'
    : isEn
    ? 'Godley sectoral identity (S−I) + (T−G) ≡ (X−M): US consumption & deficits mathematically generate external deficits, while China’s surplus saving & manufacturing generate trade surpluses — tariffs alone cannot erase accounting.'
    : '戈德利部门收支恒等式 (S−I) + (T−G) ≡ (X−M)：美国高消费与联邦赤字内生对应逆差，中国高储蓄与全链制造内生对应顺差——这是冷峻的核算约束，关税无法绕过会计真相。';

  // TWO: US–China Today (Dec 2026) & Future (AI Compute × Physical Energy)
  const usChinaTodayHeadline = isTw
    ? `2026年12月：11月3日美國中期選舉民主黨奪回參眾兩院（第120屆國會），2027年1月開啟府會分治下的財政、債務上限與關稅博弈；美債 ${us10yStr} vs 中債 ${cn10yStr}（利差 ${liveUsCnSpreadBps} bps）撕扯跨洋資本流。`
    : isEn
    ? `Dec 2026: after Democrats won both chambers in the Nov 3 midterms (120th Congress), Jan 2027 opens divided-government fiscal, debt-ceiling & tariff clashes; ${us10yStr} US vs ${cn10yStr} CN yields (${liveUsCnSpreadBps} bps) pull capital flows sharply apart.`
    : `2026年12月：11月3日美国中期选举民主党重掌参众两院（第120届国会），2027年1月开启府会分治下的财政、债务上限与关税博弈；美债 ${us10yStr} vs 中债 ${cn10yStr}（利差 ${liveUsCnSpreadBps} bps）撕扯跨洋资本流。`;

  const usChinaMatrix: UsChinaCompareItem[] = [
    {
      id: 'us',
      country: isTw ? '美國 · 內生逆差端' : isEn ? 'United States' : '美国 · 内生逆差端',
      keyStats: isTw
        ? `消費佔 GDP ~67.5% · R&D 3.4%–3.5% · 10Y 美債 ${us10yStr}`
        : isEn
        ? `PCE ~67.5% · R&D 3.4–3.5% · 10Y ${us10yStr}`
        : `消费占GDP ~67.5% · R&D 3.4%–3.5% · 美债 ${us10yStr}`,
      balanceTag: isTw ? '高赤字利息黑洞' : isEn ? 'Deficit & Interest Drag' : '赤字与利息黑洞',
      accentHex: '#7DD3FC',
      reading: isTw
        ? '聯邦利息支出已成財政剛性約束，只要不實質削減赤字就內生必然維持逆差；低通脹生活成本與美債融資仍高度依賴全球供給與資本回流。'
        : isEn
        ? 'Rising sovereign interest locks in structural deficits and external shortfalls — even as Washington relies on global goods and capital to contain living costs & bond yields.'
        : '联邦债务利息已成刚性约束，不削减赤字就内生必然维持巨额逆差；低通胀生活与美债融资仍高度依赖全球供给与资本回流。',
    },
    {
      id: 'cn',
      country: isTw ? '中國 · 內生順差端' : isEn ? 'China' : '中国 · 内生顺差端',
      keyStats: isTw
        ? `消費佔 GDP 39.9%–40% · 製造 ~26%–30% · 中債 ${cn10yStr}`
        : isEn
        ? `Cons ~39.9–40% · Mfg ~26–30% · 10Y ${cn10yStr}`
        : `消费占GDP 39.9%–40% · 制造~26%–30% · 中债 ${cn10yStr}`,
      balanceTag: isTw ? '高儲蓄製造盈餘' : isEn ? 'Surplus & Scale Peak' : '储蓄与供给盈余',
      accentHex: '#D9B068',
      reading: isTw
        ? '高儲蓄率與全球最完備的電力及全門類製造優勢疊加 2.80% 研發強度，在內需完全吸收前內生表現為巨額順差；考驗在於啟動內需與出海。'
        : isEn
        ? 'Deep manufacturing scale, grid capacity, and 2.80% R&D generate huge surpluses pending domestic demand lift; the pivot is channeling savings into households & global FDI.'
        : '高储蓄率叠加全门类制造与电力优势、2.80% 研发强度，在内部消费充分吸收前内生表现为巨额顺差；核心考验是启动内需并完成出海跃迁。',
    },
  ];

  const usChinaFuture: UsChinaFutureVector[] = [
    {
      id: 'tariff_reroute',
      num: '01',
      title: isTw ? '關稅消滅不了逆差，只會重塑轉口版圖' : isEn ? 'Tariffs Reroute, Never Erase Deficits' : '关税难消逆差，仅重塑转口版图',
      accentHex: '#E16582',
      summary: isTw
        ? '只要美國財政赤字不降，加徵關稅只會讓美國終端物價維持黏性、延長高利率尾部，中美直連轉化為經由東盟、墨西哥、中東的間接供應鏈連接。'
        : isEn
        ? 'Without US deficit cuts, tariffs entrench sticky US inflation and higher-for-longer rates while shifting bilateral trade through ASEAN, Mexico & the Middle East.'
        : '只要美国不削减财政赤字，关税只会令美国终端通胀维持粘性、拉长高利率周期，中美直连转化为经东盟、墨西哥、中东的间接网络。',
      hardConstraint: isTw ? '結論：轉口成本最終由全球消費者與企業利潤分擔。' : isEn ? 'Bottom line: consumers & margins absorb routing overhead.' : '冷峻结论：冗余成本由终端通胀与跨国企业毛利共同消化。',
    },
    {
      id: 'compute_power',
      num: '02',
      title: isTw ? '主戰場轉向：AI 算力 × 物理能源與礦產' : isEn ? 'AI Compute × Physics & Grid Race' : '主战场升级：AI 算力 × 物理能源',
      accentHex: '#2EB89A',
      summary: isTw
        ? '過去比大模型演算法，未來三年全面撞上電網容量、變壓器、銅、鋰、銀等物理硬約束——美國 3.4%–3.5% 研發優勢與中國電力裝機展開正面硬核競速。'
        : isEn
        ? 'Competition pivots from software models to grid capacity, transformers, copper, lithium & silver — US 3.4–3.5% R&D vs China’s unmatched power buildout.'
        : '竞争正从算法模型撞向电网容量、变压器、铜、锂、银等物理硬约束——美国 3.4%–3.5% 研发强度与中国电力装机和装备优势展开正面竞速。',
      hardConstraint: isTw ? '鐵律：沒有無限的電力與關鍵金屬，就沒有無限的算力。' : isEn ? 'Hard law: no infinite electricity & metals, no infinite compute.' : '铁律：没有无限的电力与关键金属，就没有无限的算力。',
    },
    {
      id: 'ai_roi',
      num: '03',
      title: isTw ? 'AI 商業變現大考與雙邊就業重塑' : isEn ? 'AI ROI Reckoning & Job Shift' : 'AI 变现大考与就业结构重塑',
      accentHex: '#7DD3FC',
      summary: isTw
        ? '中美科技巨頭均將面臨龐大資本開支的投資回報率（ROI）清算，同時自動化加速重塑兩國初階白領與熟練藍領的崗位結構與工資議價權。'
        : isEn
        ? 'Tech leaders face a looming ROI test on massive capex waves while automation reshapes white- and blue-collar bargaining power on both sides.'
        : '两国科技巨头均面临巨额 AI 资本开支的商业回报率（ROI）清算，同时自动化正深刻重塑白领与蓝领的就业结构和议价能力。',
      hardConstraint: isTw ? '關鍵：技術紅利能否從資本端平滑擴散至勞動端收入。' : isEn ? 'Key: diffusing productivity from capital back to wages.' : '核心观察：生产率红利能否由资本端有效扩散至劳动收入。',
    },
  ];

  // THREE: World Today (Dec 2026) & Tomorrow (2027-2030)
  const worldEraShiftLine = isTw
    ? '1991–2020「亞當·斯密效率優先」落幕，2026 年全球第一原則切換為「安全與韌性優先」——企業寧願多付 15%–20% 冗餘成本，也要就近分散佈局。'
    : isEn
    ? 'The 1991–2020 efficiency era has ended. In 2026 security & resilience rule — firms gladly pay 15–20% redundancy overhead to diversify supply chains.'
    : '1991–2020“效率优先”时代落幕，全球第一原则切换为“安全与韧性优先”——企业宁可多付 15%–20% 冗余成本，也要近岸分散布局。';

  const worldSignals: WorldSignalCard[] = [
    {
      id: 'gold',
      metric: isTw ? '黃金實時定價錨' : isEn ? 'Gold Benchmark' : '黄金实时定价锚',
      priceTag: goldStr,
      title: isTw ? '高位震盪下的主權信用對衝' : isEn ? 'Reserve Hedge Amid High Yields' : '高位震荡与储备多元化',
      accentHex: '#D9B068',
      reading: isTw
        ? `年底受強美元與美債 ${us10yStr} 壓制自年內高點回調，但各國央行仍持續多元儲備，降低對單一主權信用貨幣與持續赤字的過度依賴。`
        : isEn
        ? `Year-end firmness in USD & ${us10yStr} US yields trimmed earlier 2026 highs, yet central banks keep diversifying away from single-sovereign fiat & chronic deficits.`
        : `年末受强美元与美债 ${us10yStr} 牵制自年内高点回落，但主权央行仍在持续多元化配置，对冲单一信用货币与长期赤字风险。`,
    },
    {
      id: 'copper',
      metric: isTw ? '倫銅實時實體錨' : isEn ? 'LME Copper' : '伦铜实时实体锚',
      priceTag: copperStr,
      title: isTw ? '再工業化與電氣化投票' : isEn ? 'Physical Grid Restock' : '再工业化与矿端刚性',
      accentHex: '#D97757',
      reading: isTw
        ? '守穩萬二美元關口附近，是全球電網擴容、AI 算力中心建設與南美主要礦山供給約束最誠實的實體經濟投票。'
        : isEn
        ? 'Firm near $12k/t marks the honest physical vote for grid buildouts, AI data centers & mine-supply disruptions.'
        : '锚定 1.2 万美元/吨附近，是全球电网扩容、AI 算力设施建设与南美矿山供给刚性最诚实的实体投票。',
    },
    {
      id: 'efficiency_shift',
      metric: isTw ? '供應鏈重組溢價' : isEn ? 'Supply Redundancy' : '供应链冗余',
      priceTag: '+15% ~ +20%',
      title: isTw ? '全球裂變為三極生態' : isEn ? 'Tri-Polar Global Split' : '裂变为三极格局',
      accentHex: '#7DD3FC',
      reading: isTw
        ? '扁平市場分裂為：消費中心（美歐）、能源與礦產中心（中東/拉美/澳非）及中間組裝樞紐（東盟/墨西哥/東歐）。'
        : isEn
        ? 'Flat trade fractures into demand hubs (US/EU), resource hubs (ME/LatAm/Aus/Africa) & assembly hubs (ASEAN/MX/E. EU).'
        : '扁平市场裂变为消费中心（美欧）、能源矿产中心（中东/拉美/澳非）与中间组装枢纽（东盟/墨西哥/东欧）。',
    },
    {
      id: 'fiscal_dom',
      metric: isTw ? '西方貨幣體制轉向' : isEn ? 'Monetary Regime' : '西方货币转向',
      priceTag: isTw ? '財政主導時代' : isEn ? 'Fiscal Dominance' : '财政主导时代',
      title: isTw ? '法幣溫和稀釋成底色' : isEn ? 'Gradual Fiat Erosion' : '法币温和稀释成底色',
      accentHex: '#A78BFA',
      reading: isTw
        ? '美歐日高債務存量決定央行在「保主權償債」與「嚴控通脹」衝突時必向財政妥協，法幣購買力溫和稀釋成底色。'
        : isEn
        ? 'Heavy debt stocks force Western central banks to prioritize sovereign solvency over strict inflation caps — gently eroding fiat.'
        : '美欧日高债务存量决定央行在“保主权偿债”与“严格控通胀”冲突时必向财政妥协，法币温和稀释成长期底色。',
    },
  ];

  const worldDivisions: WorldDivisionCard[] = [
    {
      id: 'eu_jp',
      regionTag: isTw
        ? '歐元區與日本 · 65+老齡化 22.2% / 29.6%'
        : isEn
        ? 'EU & Japan · 22.2% / 29.6% Aged 65+'
        : '欧日 · 65+老龄化 22.2% / 29.6%',
      title: isTw ? '高端節點與套息資金池' : isEn ? 'Niche Tech & Carry Pool' : '局部高端与套息资金池',
      accentHex: '#7DD3FC',
      summary: isTw
        ? '受制深度老齡化與低內生增長，難以獨立重塑全球週期，逐步退居全球高端製造節點與套息資金來源地。'
        : isEn
        ? 'Deep aging and muted growth steer Europe and Japan toward specialized manufacturing niches and global carry-funding roles.'
        : '受制深度老龄化与低增长，逐步演变为全球高端制造局部节点与低成本套息交易资金池。',
    },
    {
      id: 'global_south',
      regionTag: isTw ? '全球南方 · 東盟 / 拉美 / 中東' : isEn ? 'Global South · ASEAN/LatAm/ME' : '全球南方 · 东盟/拉美/中东',
      title: isTw ? '供應鏈重組最大贏家' : isEn ? 'Reshoring Winners' : '供应链重组核心赢家',
      accentHex: '#2EB89A',
      summary: isTw
        ? '憑藉年輕人口、關鍵礦產資源與地緣緩衝地位，同時承接美國訂單溢出與中國產業鏈出海投資。'
        : isEn
        ? 'Younger demographics, critical minerals, and neutral hubs absorb both US demand spillover and Chinese outbound FDI.'
        : '凭年轻人口、关键矿产与地缘枢纽优势，双向承接欧美订单溢出与中国全产业链本土化产能出海。',
    },
    {
      id: 'hard_assets',
      regionTag: isTw ? '2027–2030 財富定價錨' : isEn ? '2027–2030 Real Anchor' : '2027–2030 真实锚点',
      title: isTw ? '物理硬資產與高壁壘技能回歸' : isEn ? 'Hard Assets & Complex Skills' : '物理硬资产与高壁垒技能',
      accentHex: '#D9B068',
      summary: isTw
        ? '在法幣溫和稀釋與算法氾濫時代，不可複製的能源、電網、關鍵金屬與不可替代的複雜實體技能重為硬通貨。'
        : isEn
        ? 'When fiat dilutes and software commoditizes, scarce power, grids, metals & complex hands-on expertise re-emerge as real wealth.'
        : '在货币温和稀释与算法泛滥时代，不可复制的能源、电网、关键金属与不可替代的复杂实体技能回归硬通货。',
    },
  ];

  // Household & Individual Practical Playbook (Directly addressing user's 3 life questions!)
  const householdPlaybook: HouseholdPlaybookCard[] = [
    {
      id: 'debt_deposit',
      num: '01',
      title: isTw ? '重整家庭債務與存款結構' : isEn ? 'Rebalance Debt & Deposits' : '重整家庭债务与存款结构',
      accentHex: '#7DD3FC',
      principle: isTw ? '低利率＋低通脹環境下，高息負債仍是確定性損耗，單一短定存難跑贏長期購買力稀釋。' : isEn ? 'In low-rate, low-CPI regimes, high-rate debt drains certainty while plain deposits lose real optionality.' : '低利率低通胀下，高于无风险利率的存量负债仍是确定性损耗；单一短存款难以对冲长期法币购买力稀释。',
      action: isTw ? '優先降高息與脆性槓桿；存款採「流動性備用金＋中短債梯次＋核心分紅/硬資產」三層結構，忌追擁擠超長債。' : isEn ? 'Pay down expensive debt first; tier cash across emergency reserve, 3–5Y bonds & cash-flow/real assets. Avoid crowded ultra-long bonds.' : '优先压缩高息负债与脆性杠杆；现金改配“备用金＋3–5年中短梯次＋现金流与硬资产底仓”，严控超长债拥挤风险。',
    },
    {
      id: 'skill_moat',
      num: '02',
      title: isTw ? '個人技能護城河向哪遷移' : isEn ? 'Where Skill Moats Move' : '个人技能护城河迁移',
      accentHex: '#2EB89A',
      principle: isTw ? '純文字、初階分析與標準化仲介環節最易被 AI 壓低溢價；不可複製的物理交付與跨文化協同溢價上升。' : isEn ? 'Standardized desk intermediation faces AI deflation; physical execution and cross-border orchestration command premiums.' : '标准化文案、初级信息处理与简单中介最易受 AI 压缩溢价；复杂物理交付与跨市场协同价值加速重估。',
      action: isTw ? '主動靠攏「AI 工具槓桿＋複雜實體工程/電力製造/醫療養老高信任服務＋全球南方出海供應鏈管理」複合領域。' : isEn ? 'Pair AI fluency with physical engineering, power/manufacturing ops, high-trust healthcare/eldercare, or outbound supply-chain ops.' : '向“AI 工具协同＋复杂实体工程/电力装备/医疗养老高信任服务＋出海供应链本地化管理”三大抗替代赛道迁移。',
    },
    {
      id: 'purchasing_power',
      num: '03',
      title: isTw ? '用真實比價守住跨期購買力' : isEn ? 'Guard Real Purchasing Power' : '用真实比价守住购买力',
      accentHex: '#D9B068',
      principle: isTw ? '名義本金安全不等於真實購買力安全；全球財政主導意味著核心資產相對紙幣長期具稀缺溢價。' : isEn ? 'Nominal safety is not real safety; global fiscal dominance steadily prices scarce real assets above paper cash.' : '名义本金稳妥不等于真实购买力安全；全球财政主导下，不可稀释的实物与全球现金流资产长期跑赢名义法币。',
      action: isTw ? '改用「資產/黃金、資產/電網銅鋁、資產/優質自由現金流」衡量財富保值，拒絕在低通脹裡因名義縮水而恐慌追漲殺跌。' : isEn ? 'Benchmark wealth against gold, grid metals & global free cash flow — keep 15–20% liquidity to act on clarity.' : '用黄金、关键金属与全球自由现金流作真实锚，结合 15%–20% 机动流动性，在全球定价重塑中保持从容再平衡。',
    },
  ];

  // Shock / impulse decomposition
  const adRaw = clamp(
    (vRetail - 3.5) * 0.14 +
      (vPrivInv + 2.0) * 0.032 +
      (vHomeSales + 4.0) * 0.025 +
      (creditActivationGap + 0.5) * 0.075,
    -1,
    1
  );
  const asRaw = clamp(
    (ppiCoreWedge - 1.0) * 0.14 + getRow3mMomentum(ppiRow) * 0.08 + (prodDemandGap - 1.5) * 0.04,
    -1,
    1
  );
  const nxRaw = clamp(
    (vExp - 6.0) * 0.032 + (vImp - 6.0) * 0.016 - (vExp - vImp) * 0.005,
    -1,
    1
  );
  const magAd = Math.max(0.18, Math.abs(adRaw));
  const magAs = Math.max(0.16, Math.abs(asRaw));
  const magNx = Math.max(0.16, Math.abs(nxRaw));
  const magSum = magAd + magAs + magNx;
  const shareAd = Math.round((magAd / magSum) * 100);
  const shareAs = Math.round((magAs / magSum) * 100);
  const shareNx = Math.max(10, 100 - shareAd - shareAs);

  const shocks: BlanchardShockFactor[] = [
    {
      id: 'ad',
      label: isTw ? '內生需求缺口' : isEn ? 'Domestic Demand' : '内生需求缺口',
      shortTag: isTw ? '內需' : isEn ? 'Demand' : '内需',
      sharePct: shareAd,
      impulse: Number(adRaw.toFixed(2)),
      directionLabel:
        adRaw < -0.15
          ? isTw ? '主導下行壓力' : isEn ? 'Primary Drag' : '主导下行压力'
          : adRaw > 0.15
          ? isTw ? '正向拉動' : isEn ? 'Lifting' : '正向拉动'
          : isTw ? '動能中性' : isEn ? 'Flat' : '动能中性',
      accentHex: '#E16582',
      driverNote: isTw
        ? `社零 ${fmtSigned(vRetail, 1, '%')} · 民間投資 ${fmtSigned(vPrivInv, 1, '%')} · 房銷 ${fmtSigned(vHomeSales, 1, '%')}`
        : isEn
        ? `Retail ${fmtSigned(vRetail, 1, '%')} · Private ${fmtSigned(vPrivInv, 1, '%')} · Housing ${fmtSigned(vHomeSales, 1, '%')}`
        : `社零 ${fmtSigned(vRetail, 1, '%')} · 民间投资 ${fmtSigned(vPrivInv, 1, '%')} · 房销 ${fmtSigned(vHomeSales, 1, '%')}`,
    },
    {
      id: 'as',
      label: isTw ? '供給衝擊與定價分化' : isEn ? 'Supply & Incidence' : '供给冲击与定价分化',
      shortTag: isTw ? '成本' : isEn ? 'Costs' : '成本',
      sharePct: shareAs,
      impulse: Number(asRaw.toFixed(2)),
      directionLabel:
        asRaw > 0.18
          ? isTw ? '擠壓中游利潤' : isEn ? 'Margin Squeeze' : '挤压中游利润'
          : asRaw < -0.18
          ? isTw ? '成本壓力回落' : isEn ? 'Easing Costs' : '成本压力回落'
          : isTw ? '整體平穩' : isEn ? 'Balanced' : '整体平稳',
      accentHex: '#D9B068',
      driverNote: isTw
        ? `出廠減核心 ${fmtSigned(ppiCoreWedge, 1, '點')} · 產銷差 ${fmtSigned(prodDemandGap, 1, '點')}`
        : isEn
        ? `PPI−Core ${fmtSigned(ppiCoreWedge, 1, 'pp')} · Output−Retail ${fmtSigned(prodDemandGap, 1, 'pp')}`
        : `出厂减核心 ${fmtSigned(ppiCoreWedge, 1, '点')} · 产销差 ${fmtSigned(prodDemandGap, 1, '点')}`,
    },
    {
      id: 'nx',
      label: isTw ? '外部貿易順差吸收' : isEn ? 'External Absorption' : '外部贸易吸收',
      shortTag: isTw ? '外需' : isEn ? 'External' : '外需',
      sharePct: shareNx,
      impulse: Number(nxRaw.toFixed(2)),
      directionLabel:
        nxRaw > 0.15
          ? isTw ? '週期性緩衝' : isEn ? 'Cyclical Buffer' : '周期性缓冲'
          : nxRaw < -0.15
          ? isTw ? '轉為外生逆風' : isEn ? 'Headwind' : '转为外生逆风'
          : isTw ? '貢獻均衡' : isEn ? 'Balanced' : '贡献均衡',
      accentHex: '#2EB89A',
      driverNote: isTw
        ? `出口 ${fmtSigned(vExp, 1, '%')} · 進口 ${fmtSigned(vImp, 1, '%')}（受制關稅與轉口）`
        : isEn
        ? `Exports ${fmtSigned(vExp, 1, '%')} · Imports ${fmtSigned(vImp, 1, '%')} (tariffs/rerouting)`
        : `出口 ${fmtSigned(vExp, 1, '%')} · 进口 ${fmtSigned(vImp, 1, '%')}（受制关税与转口）`,
    },
  ];

  const dominantShockHeadline =
    adRaw < -0.2 && nxRaw > 0.2
      ? isTw
        ? '冷峻診斷：高順差置換來的是珍貴時間，不是永久終態。若不能趁機啟動財政直達民生與產能全球化出海，外需一旦降溫將暴露更深缺口。'
        : isEn
        ? 'Blunt read: surplus-driven stability buys borrowed time. Pivot to household fiscal support and global FDI before tariff friction cools the bridge.'
        : '冷峻诊断：高顺差换来的是调整时间而非永久均衡。必须在窗口期内完成财政直达民生与供应链全球化出海，方能对冲外需降温风险。'
      : asRaw > 0.25
      ? isTw
        ? '冷峻診斷：上游全球物理補庫與國內內捲價格戰並存，利潤極度集中於資源端與出海龍頭；切忌因上游脈衝而盲目踩剎車。'
        : isEn
        ? 'Blunt read: global physical scarcity collides with domestic price wars; avoid tightening on imported input noise.'
        : '冷峻诊断：全球物理补库推升上游而国内内卷锁死终端价格，利润高度向资源与出海端集中，切忌误判为全面过热而踩刹车。'
      : isTw
      ? '冷峻診斷：總量處於脆弱均衡，勝負手已轉向中央財政替居民加槓桿、破除惡性內捲與築牢跨期規則信譽。'
      : isEn
      ? 'Blunt read: a fragile equilibrium where fiscal composition, anti-involution, and credible long-run rules decide the next turn.'
      : '冷峻诊断：总量停留在脆弱均衡，决定周期拐点的是中央财政向民生加杠杆、破除内卷竞争与锚定跨期规则信誉。';

  const latestCol =
    safeCols[dataset?.highlightColIndex ?? safeCols.length - 1] ||
    safeCols[safeCols.length - 1] ||
    '';
  const latestYear = safeYearGroups[safeYearGroups.length - 1]?.year || '';
  const latestPeriodLabel = `${latestYear}${latestCol}`.trim() || (isEn ? 'Dec 2026' : '2026年12月');

  const cyclicalRows: Array<{ row: MajorMacroRow | null; invert?: boolean }> = [
    { row: indVa },
    { row: mfgPmi },
    { row: unemp, invert: true },
    { row: retail },
    { row: fai },
    { row: mfgInv },
    { row: infraInv },
    { row: privInv },
    { row: exportsRow },
    { row: importsRow },
    { row: homeSales },
    { row: m1Row },
  ];
  let improvingCount = 0;
  let totalChecked = 0;
  for (const item of cyclicalRows) {
    if (!item.row) continue;
    totalChecked++;
    const mom = getRow3mMomentum(item.row);
    if ((item.invert ? -mom : mom) > 0.05) improvingCount++;
  }
  const diffusionBreadth = totalChecked > 0 ? Math.round((improvingCount / totalChecked) * 100) : 50;

  // 8-Sector calibrated diagnostic
  const sectors: PanoramaSectorScore[] = [
    {
      id: 'prod_emp',
      label: isTw ? '生產與就業' : isEn ? 'Output & Labor' : '生产与就业',
      score: Math.round(
        (normalizeRowScore(indVa, 52) + normalizeRowScore(mfgPmi, 48) + normalizeRowScore(unemp, 62)) / 3
      ),
      momentum3m: Number(((getRow3mMomentum(indVa) + getRow3mMomentum(mfgPmi) * 2) / 3).toFixed(2)),
      latestDisplay: `${isEn ? 'Output' : '工业'} ${fmtSigned(vInd, 1, '%')} · ${isEn ? 'Jobless' : '失业'} ${vUnemp.toFixed(1)}%`,
      deltaText: `${isEn ? 'Slack' : '偏离'} ${fmtSigned(uGap, 2, isEn ? 'pp' : '点')}`,
      deltaSign: signOf(-uGap),
      percentileText: `${isEn ? 'Pct ' : '分位 '}${Math.round(
        (computePercentileRank(indVa) + computePercentileRank(mfgPmi)) / 2
      )}%`,
      summary:
        vInd >= 4.5 && vUnemp <= 5.2
          ? isEn
            ? `~26–30% global manufacturing value-added supports headlines while averages mask youth placement lags & automation displacement.`
            : isTw
            ? `製造業增加值佔全球約 26%–30%，支撐總量韌性，但均數掩蓋青年求職週期拉長與自動化對初階崗位的替代。`
            : `全球约 26%–30% 的制造份额支撑总量稳健，但总体失业率（${vUnemp.toFixed(1)}%）遮蔽青年求职与工时结构压力。`
          : isEn
          ? 'Production softened; persistent slack raises lasting wage-scarring risks.'
          : isTw
          ? '生產放緩，若就業吸收長期偏弱將加劇遲滯損耗。'
          : '生产动能放缓，就业吸纳偏弱加剧跨年收入折损风险。',
      accentHex: '#D97757',
    },
    {
      id: 'consumption',
      label: isTw ? '居民消費' : isEn ? 'Consumption' : '居民消费',
      score: normalizeRowScore(retail, 42),
      momentum3m: getRow3mMomentum(retail),
      latestDisplay: `${isEn ? 'Retail' : '社零'} ${fmtSigned(vRetail, 1, '%')}`,
      deltaText: fmtSigned(getRowDelta(retail), 1, isEn ? 'pp' : '点'),
      deltaSign: signOf(getRowDelta(retail)),
      percentileText: `${isEn ? 'Pct ' : '分位 '}${computePercentileRank(retail)}%`,
      summary:
        vRetail < 2
          ? isEn
            ? `Stuck at ~39.9–40% of GDP (vs US ~67.5%) as households self-insure against housing losses & aging bills.`
            : isTw
            ? `消費佔 GDP 長期徘徊 39.9%–40%（對比美國 ~67.5%）；${cn10yStr} 低息縮減利息收益反而強化預防性儲蓄。`
            : `消费占 GDP 长期徘徊 39.9%–40%（对比美国 ~67.5%）；${cn10yStr} 低息压缩储蓄利息收益，预防性储蓄反升。`
          : isEn
          ? 'Spending heals gradually as permanent-income expectations mend.'
          : isTw
          ? '消費隨永久收入預期修復呈現漸進回溫。'
          : '消费随收入预期与保障完善呈现温和修复。',
      accentHex: '#E16582',
    },
    {
      id: 'investment',
      label: isTw ? '資本開支' : isEn ? 'Capital Spend' : '资本开支',
      score: Math.round(
        (normalizeRowScore(fai, 24) +
          normalizeRowScore(privInv, 20) +
          normalizeRowScore(mfgInv, 40) +
          normalizeRowScore(infraInv, 56)) /
          4
      ),
      momentum3m: getRow3mMomentum(fai),
      latestDisplay: `${isEn ? 'Total' : '总投资'} ${fmtSigned(vFai, 1, '%')} · ${isEn ? 'Private' : '民间'} ${fmtSigned(vPrivInv, 1, '%')}`,
      deltaText: fmtSigned(getRowDelta(fai), 1, isEn ? 'pp' : '点'),
      deltaSign: signOf(getRowDelta(fai)),
      percentileText: `${isEn ? 'Pct ' : '分位 '}${computePercentileRank(fai)}%`,
      summary:
        vFai < 0
          ? isEn
            ? `Private capex lags by ${Math.abs(privateCapexGap).toFixed(1)} pts — R&D hit 2.80%, yet broad domestic expansion awaits clearer demand.`
            : isTw
            ? `民間投資弱於整體 ${Math.abs(privateCapexGap).toFixed(1)} 點；R&D 達 2.80% 顯示技術升級不斷，但一般內需擴產高度克制。`
            : `民间投资弱于总盘 ${Math.abs(privateCapexGap).toFixed(1)} 点；R&D 达 2.80% 支撑技术突围，但传统内需扩产高度谨慎。`
          : isEn
          ? 'Tech upgrades and public capital jointly sustain capex.'
          : isTw
          ? '新質設備升級與公共投資托住資本盤面。'
          : '新质设备升级与公共资本共同托住投资。',
      accentHex: '#4E97D8',
    },
    {
      id: 'trade',
      label: isTw ? '外貿平衡' : isEn ? 'External Trade' : '外贸平衡',
      score: Math.round((normalizeRowScore(exportsRow, 88) + normalizeRowScore(importsRow, 90)) / 2),
      momentum3m: Number(((getRow3mMomentum(exportsRow) + getRow3mMomentum(importsRow)) / 2).toFixed(2)),
      latestDisplay: `${isEn ? 'Exp' : '出口'} ${fmtSigned(vExp, 1, '%')} · ${isEn ? 'Imp' : '进口'} ${fmtSigned(vImp, 1, '%')}`,
      deltaText: fmtSigned(getRowDelta(exportsRow), 1, isEn ? 'pp' : '点'),
      deltaSign: signOf(getRowDelta(exportsRow)),
      percentileText: `${isEn ? 'Pct ' : '分位 '}${computePercentileRank(exportsRow)}%`,
      summary:
        vExp > 10
          ? isEn
            ? 'EVs, grids, ships & autos hit peak global share; next phase shifts from pure exports to localized outbound FDI.'
            : isTw
            ? '新能源、電網裝備、船舶、汽車達歷史巔峰；下一步由「本土出口」轉向「東盟/拉美/中東本地化產能出海」。'
            : '新能源、电网装备、船舶与汽车站上历史巅峰；下一步正由本土出口转向东盟、拉美与中东本地化产能出海。'
          : isEn
          ? 'Balanced external flows anchor industrial stability.'
          : isTw
          ? '外貿流動整體均衡，提供穩定緩衝。'
          : '外贸整体均衡，提供平稳缓冲。',
      accentHex: '#2EB89A',
    },
    {
      id: 'prices',
      label: isTw ? '價格傳導' : isEn ? 'Price Dynamics' : '价格传导',
      score: Math.round((normalizeRowScore(ppiRow, 74) + normalizeRowScore(cpiRow, 38)) / 2),
      momentum3m: Number(((getRow3mMomentum(ppiRow) + getRow3mMomentum(cpiRow)) / 2).toFixed(2)),
      latestDisplay: `${isEn ? 'PPI' : '出厂'} ${fmtSigned(vPpi, 1, '%')} · ${isEn ? 'Core' : '核心'} ${vCoreCpi.toFixed(1)}%`,
      deltaText: `${isEn ? 'Wedge' : '剪刀差'} ${fmtSigned(ppiCoreWedge, 1, isEn ? 'pp' : '点')}`,
      deltaSign: signOf(ppiCoreWedge),
      percentileText: `${isEn ? 'Pct ' : '分位 '}${computePercentileRank(ppiRow)}%`,
      summary:
        ppiCoreWedge > 2
          ? isEn
            ? `LME copper (${copperK}) pushes PPI while price wars pin core CPI near zero — crushing midstream margins.`
            : isTw
            ? `倫銅（${copperK}）高位推升上游，內捲式價格戰鎖死終端，中下游利潤與工資雙重受壓（剪刀差 ${fmtSigned(ppiCoreWedge, 1, '點')}）。`
            : `伦铜（${copperK}）高位推升上游成本，内卷式价格战锁死终端零售，中下游毛利与薪资双承压（剪刀差 ${fmtSigned(ppiCoreWedge, 1, '点')}）。`
          : isEn
          ? 'Input and retail prices align smoothly.'
          : isTw
          ? '上下游價格與利潤分配趨於均衡。'
          : '上下游定价与利润传导趋于正常。',
      accentHex: '#A78BFA',
    },
    {
      id: 'real_estate',
      label: isTw ? '地產與財富' : isEn ? 'Housing Wealth' : '地产与财富',
      score: Math.round((normalizeRowScore(reDev, 18) + normalizeRowScore(homeSales, 22)) / 2),
      momentum3m: getRow3mMomentum(homeSales),
      latestDisplay: `${isEn ? 'Build' : '开发'} ${fmtSigned(vReDev, 1, '%')} · ${isEn ? 'Sales' : '销售'} ${fmtSigned(vHomeSales, 1, '%')}`,
      deltaText: fmtSigned(getRowDelta(homeSales), 1, isEn ? 'pp' : '点'),
      deltaSign: signOf(getRowDelta(homeSales)),
      percentileText: `${isEn ? 'Pct ' : '分位 '}${computePercentileRank(homeSales)}%`,
      summary:
        vReDev < -10
          ? isEn
            ? `Housing represents ~60% of family wealth; until resale floors & mortgage credit mend, consumption lags (${scarringIndex}/100).`
            : isTw
            ? `近 60% 家庭財富沉澱於房產，重估同步衝擊淨值、抵押品與土地財力（損耗指數 ${scarringIndex}/100）。`
            : `近 60% 家庭财富沉淀于房产，长周期出清同步冲击净值、抵押品与土地财力（损耗 ${scarringIndex}/100）。`
          : isEn
          ? 'Tier-1 resale prices begin finding a floor.'
          : isTw
          ? '核心城市二手成交呈現初步止跌訊號。'
          : '核心城市二手成交出现初步止跌迹象。',
      accentHex: '#D99B52',
    },
    {
      id: 'social_fin',
      label: isTw ? '信用與資金活化' : isEn ? 'Credit Velocity' : '信用与资金活化',
      score: Math.round((normalizeRowScore(tsfRow, 36) + normalizeRowScore(m1Row, 48)) / 2),
      momentum3m: Number(((getRow3mMomentum(tsfRow) + getRow3mMomentum(m1Row)) / 2).toFixed(2)),
      latestDisplay: `${isEn ? 'TSF' : '社融'} ${fmtSigned(vTsf, 1, '%')} · ${isEn ? 'M1' : '活钱'} ${fmtSigned(vM1, 1, '%')}`,
      deltaText: `${isEn ? 'M1−TSF' : '活化差'} ${fmtSigned(creditActivationGap, 1, isEn ? 'pp' : '点')}`,
      deltaSign: signOf(creditActivationGap),
      percentileText: `${isEn ? 'Pct ' : '分位 '}${computePercentileRank(tsfRow)}%`,
      summary:
        creditActivationGap < -1
          ? isEn
            ? `M1 lags credit by ${Math.abs(creditActivationGap).toFixed(1)} pts — liquidity parks in bonds & deposits amid weak private leverage.`
            : isTw
            ? `活期資金落後總融資 ${Math.abs(creditActivationGap).toFixed(1)} 點，資金沉澱於化債與定存，呈現低息鈍化。`
            : `活期资金落后总融资 ${Math.abs(creditActivationGap).toFixed(1)} 点，增量资金沉淀于化债与存款，传导钝化。`
          : isEn
          ? 'Active money outpaces credit — risk appetite is genuinely returning.'
          : isTw
          ? '活期資金領先總融資，內生循環開始加速。'
          : '活期资金领先总融资，风险偏好实质转暖。',
      accentHex: '#2DD4BF',
    },
    {
      id: 'bond_yield',
      label: isTw ? '利率與跨洋倒掛' : isEn ? 'Yields & Spread' : '利率与跨洋倒挂',
      score: normalizeRowScore(cn10y, 26),
      momentum3m: getRow3mMomentum(cn10y),
      latestDisplay: `CN ${cn10yStr} · US ${us10yStr}`,
      deltaText: `r−g ${fmtSigned(rgNow.rMinusG, 2, isEn ? 'pp' : '点')}`,
      deltaSign: signOf(getRowDelta(cn10y)),
      percentileText: `${isEn ? 'Pct ' : '分位 '}${computePercentileRank(cn10y)}%`,
      summary:
        rgNow.rMinusG < 0
          ? isEn
            ? `CN ${cn10yStr} vs US ${us10yStr} reflects deep domestic saving versus US deficits; negative r−g is conditional, not permanent.`
            : isTw
            ? `中債 ${cn10yStr} vs 美債 ${us10yStr} 反映截然不同的儲蓄與赤字結構；r < g 是條件窗口，須警惕供給衝擊。`
            : `中债 ${cn10yStr} vs 美债 ${us10yStr} 映照中美截然相反的储蓄与赤字格局；低 r−g 属有条件窗口。`
          : isEn
          ? 'Positive r−g demands immediate primary-surplus discipline.'
          : isTw
          ? 'r > g 意味著必須嚴守基本盈餘紀律。'
          : 'r > g 意味着须强化基本盈余与债务纪律。',
      accentHex: '#38BDF8',
    },
  ];

  const externalStrength = Math.round(clamp((vExp + 10) * 1.4 + 32, 20, 98));
  const inflationPressure = Math.round(clamp(48 + vPpi * 6.2 + (vCpi - 1) * 7.5, 15, 95));
  const liquidityEase = Math.round(clamp(92 - (v10y - 1.1) * 24 + (vM1 - 2) * 2.5, 25, 95));
  const growthMomentum = Math.round(
    clamp(
      sectors[0].score * 0.25 +
        sectors[1].score * 0.2 +
        sectors[2].score * 0.2 +
        sectors[3].score * 0.25 +
        sectors[5].score * 0.1,
      18,
      95
    )
  );
  const compositeIndex = Math.round(
    clamp(growthMomentum * 0.44 + externalStrength * 0.2 + liquidityEase * 0.2 + inflationPressure * 0.16, 20, 96)
  );

  const compositeDelta3m = Number(
    clamp(
      getRow3mMomentum(mfgPmi) * 1.8 +
        getRow3mMomentum(retail) * 0.9 +
        getRow3mMomentum(exportsRow) * 0.14 +
        getRow3mMomentum(m1Row) * 0.6 +
        getRow3mMomentum(homeSales) * 0.25,
      -12,
      12
    ).toFixed(1)
  );

  const equationStrip: MacroMastersSnapshot['equationStrip'] = [
    {
      id: 'is',
      code: isTw ? '產出缺口與需求' : isEn ? 'Demand Balance' : '产出缺口与需求',
      formula: isTw ? '實際需求偏離潛在產能幅度' : isEn ? 'Actual vs Potential Output' : '实际需求偏离潜在产出幅度',
      headline:
        yGap < -0.35
          ? isTw ? '有效需求不足 · 存在閒置' : isEn ? 'Negative Output Gap' : '有效需求不足 · 存在闲置'
          : isTw ? '接近潛在均衡產出' : isEn ? 'Near Potential Output' : '接近潜在均衡产出',
      valueText: `${fmtSigned(yGap, 2, '%')}`,
      accentHex: '#E16582',
      note: isTw
        ? `民間投資差 ${fmtSigned(privateCapexGap, 1, '點')} · 乘數估 ${multDisplay}`
        : isEn
        ? `Private gap ${fmtSigned(privateCapexGap, 1, 'pp')} · Mult ~${multDisplay}`
        : `民间投资差 ${fmtSigned(privateCapexGap, 1, '点')} · 乘数估 ${multDisplay}`,
    },
    {
      id: 'pc',
      code: isTw ? '就業與物價權衡' : isEn ? 'Slack & Core CPI' : '就业与物价权衡',
      formula: isTw ? '勞動力閒置度 vs 通脹預期錨' : isEn ? 'Labor Slack vs Anchored Core' : '劳动力闲置度 vs 通胀预期锚',
      headline: pcRegimeLabel,
      valueText: `${fmtSigned(uGap, 2, isEn ? 'pp' : '点')}`,
      accentHex: '#D9B068',
      note: isTw
        ? `失業 ${vUnemp.toFixed(1)}%（中樞 ${uStar.toFixed(1)}%）· 核心 ${vCoreCpi.toFixed(1)}%`
        : isEn
        ? `u ${vUnemp.toFixed(1)}% (u* ${uStar.toFixed(1)}%) · Core ${vCoreCpi.toFixed(1)}%`
        : `失业 ${vUnemp.toFixed(1)}%（中枢 ${uStar.toFixed(1)}%）· 核心 ${vCoreCpi.toFixed(1)}%`,
    },
    {
      id: 'rg',
      code: isTw ? '跨期債務算術 (r−g)' : isEn ? 'Debt Math (r−g)' : '跨期债务算术 (r−g)',
      formula: 'Δb = (r − g)b − s',
      headline: fiscalSpaceLabel,
      valueText: `${fmtSigned(rgNow.rMinusG, 2, isEn ? 'pp' : '点')}`,
      accentHex: '#38BDF8',
      note: isTw
        ? `實際安全利率 ${fmtSigned(rgNow.rSafe, 2, '%')} · 實際增速估 ${rgNow.gReal.toFixed(1)}%`
        : isEn
        ? `Real safe ${fmtSigned(rgNow.rSafe, 2, '%')} · Real g ~${rgNow.gReal.toFixed(1)}%`
        : `实际利率 ${fmtSigned(rgNow.rSafe, 2, '%')} · 实际增速估 ${rgNow.gReal.toFixed(1)}%`,
    },
  ];

  const twoFacts: [string, string] = isTw
    ? [
        `Blanchard 視角（2026年底核算）：中國憑藉全鏈條製造（全球 ~26%–30%）與低利率（${cn10yStr}）撐起總量韌性，r−g = ${fmtSigned(rgNow.rMinusG, 2, '點')} 提供窗口；但低利率部分內生於私人避險與地產重估，若不轉向民生赤字與壞帳確認，滯後損耗仍將積累。`,
        `Sargent 視角（跨期與全球體制）：西方深陷「財政主導」高債週期，黃金（${goldShort}）雖受美債 ${us10yStr} 壓制仍獲央行多元支撐，倫銅 ${copperK} 定價出「物理硬資產回歸」；中國民間資本是否重返十年期投資，取決於財稅、社保與法治承諾的可逆性約束。`,
      ]
    : isEn
    ? [
        `Blanchard’s ledger: ~26–30% global manufacturing share & ${cn10yStr} yields hold aggregates steady while r−g (${fmtSigned(rgNow.rMinusG, 2, 'pp')}) buys room — yet negative r−g reflects private caution that erodes potential growth if repair stalls.`,
        `Sargent’s regime lens: global fiscal dominance supports reserve gold (${goldShort}) despite ${us10yStr} US yields while copper (${copperK}) prices physical bottlenecks; domestic ten-year private investment returns only when tax, pension, and legal commitments read as binding.`,
      ]
    : [
        `Blanchard 视角（2026年底核算）：全球约 26%–30% 的制造份额与 ${cn10yStr} 低利率托住了总量，r−g = ${fmtSigned(rgNow.rMinusG, 2, '点')} 给出缓冲窗口；但低利率内生于私人避险，若资金不转向民生赤字与损失确认，长期迟滞损耗仍会累积。`,
        `Sargent 视角（跨期与全球体制）：西方步入“财政主导”高债周期，黄金（${goldShort}）虽受美债 ${us10yStr} 压制仍具央行储备支撑，伦铜 ${copperK} 定价出“物理硬资产回归”；中国私人资本是否重启十年期投资，取决于财税、社保与法治承诺的可验证性。`,
      ];

  const centralTradeoff = isTw
    ? `十年倒計時權衡：2025 年 65 歲+ 老齡化已達 15.9%（首超少兒），窗口期僅約十年。若拖延出清，損耗指數（${scarringIndex}/100）將拉低長期 TFP；若僅靠重複基建而不重構分配與制度錨，政策效力將迅速歸零。`
    : isEn
    ? `Ten-year clock: 65+ aging hit 15.9% in 2025 (above under-15). Delaying balance-sheet cleanup locks in hysteresis (${scarringIndex}/100); repeating old infrastructure without redistribution & rule anchors yields zero durable lift.`
    : `十年倒计时权衡：2025 年 65 岁+ 老龄化已达 15.9%（首超少儿），结构跃迁窗口仅约十年。拖延出清将固化损耗（${scarringIndex}/100）；而缺乏分配重塑与制度锚的旧基建刺激，只会迅速丧失边际效力。`;

  const macroTempScore = Math.round(
    clamp(
      normalizeRowScore(indVa, 56) * 0.34 +
        normalizeRowScore(exportsRow, 76) * 0.34 +
        normalizeRowScore(tsfRow, 48) * 0.16 +
        (100 - Math.min(100, Math.max(0, (vUnemp - 4.5) * 35))) * 0.16,
      20,
      95
    )
  );
  const microTempScore = Math.round(
    clamp(
      normalizeRowScore(retail, 38) * 0.25 +
        normalizeRowScore(privInv, 26) * 0.25 +
        normalizeRowScore(homeSales, 22) * 0.2 +
        normalizeRowScore(coreCpiRow, 36) * 0.15 +
        clamp(50 + creditActivationGap * 9, 12, 88) * 0.15,
      14,
      92
    )
  );
  const macroMicroGap = Math.round(macroTempScore - microTempScore);
  const macroMicroLabel =
    macroMicroGap >= 16
      ? isTw ? '生產強 · 體感冷（劇烈分化）' : isEn ? 'Strong Output, Cold Street' : '生产强 · 体感冷'
      : macroMicroGap >= 6
      ? isTw ? '宏微溫差顯著' : isEn ? 'Visible Macro–Micro Gap' : '宏微温差显著'
      : macroMicroGap <= -6
      ? isTw ? '微觀領先修復' : isEn ? 'Micro Leads Macro' : '微观领先修复'
      : isTw ? '宏微大體同步' : isEn ? 'Broadly Aligned' : '宏微大体同步';

  const macroMicroNote =
    macroMicroGap >= 12
      ? isTw
        ? `宏觀總量（${macroTempScore}）領先微觀體感（${microTempScore}）達 ${macroMicroGap} 分，正是 2026 年底「全產業鏈製造與順差創高，而儲蓄家庭利息縮水、中小企承壓」的真實寫照。`
        : isEn
        ? `Macro (${macroTempScore}) leads micro (${microTempScore}) by ${macroMicroGap} pts — capturing Dec 2026’s reality: peak manufacturing & exports beside saver-yield squeeze and SME stress.`
        : `宏观总量（${macroTempScore}）领先微观体感（${microTempScore}）达 ${macroMicroGap} 分，精准刻画了 2026 年底“制造与顺差巅峰”并存“家庭利息缩水、内需中小企承压”的双重叙事。`
      : isTw
      ? `總量（${macroTempScore}）與微觀（${microTempScore}）分差收斂，傳導趨於均衡。`
      : isEn
      ? `Macro (${macroTempScore}) and street-level (${microTempScore}) indicators move broadly together.`
      : `总量（${macroTempScore}）与微观（${microTempScore}）分差有限，景气传导趋于均衡。`;

  const fiscalCompositionNote = isTw
    ? '乘數取決於投向：向育兒、養老、醫療與農業轉移人口市民化傾斜的赤字，乘數比重複性基建高 30%–50%，且能系統性修復 39%–40% 的偏低消費率。'
    : isEn
    ? 'Who receives spending governs the multiplier: pensions, childcare, healthcare & urbanization lift demand 30–50% more than repetitive works — structurally lifting 39–40% consumption.'
    : '支出投向决定乘数：直达社保、育儿、养老与农业转移人口市民化的财政赤字，拉动效率比重复基建高 30%–50%，且能系统性修复 39%–40% 的偏低消费占比。';

  const microAgents: BlanchardMicroAgentCard[] = [
    {
      id: 'households',
      agent: isTw ? '居民部門' : isEn ? 'Households' : '居民部门',
      tag: isTw ? '近60%資產在房產' : isEn ? '~60% Home Wealth' : '近60%资产在房产',
      tempScore: Math.round(clamp(normalizeRowScore(retail, 36) * 0.65 + normalizeRowScore(homeSales, 24) * 0.35, 14, 92)),
      headlineMetric: `${isEn ? 'Share' : '占GDP'} 39–40% · ${isEn ? 'Retail' : '社零'} ${fmtSigned(vRetail, 1, '%')}`,
      friction: isTw ? `${cn10yStr} 低息壓縮利息收入 · 預防性儲蓄反升` : isEn ? `${cn10yStr} yield squeeze & saving rise` : `${cn10yStr}低息缩水利息 · 预防性储蓄反升`,
      diagnosis: isTw
        ? `降息在居民端產生撕裂：高負債按揭戶獲有限減負，而淨儲蓄家庭財產性收入縮水，疊加房價重估，反而推升「多存少花」的防禦心理。`
        : isEn
        ? `${cn10yStr} safe yields squeeze interest-earning savers while mortgages adjust slowly, amplifying precautionary hoarding alongside housing repricing.`
        : `${cn10yStr} 低息对净储蓄家庭形成财产性收入缩水效应，叠加房产重估与养老担忧，反而强化了“先存后花”的防御惯性。`,
      lever: isTw ? '財政直達社保、育兒與醫療兜底，優於單邊降息' : isEn ? 'Direct fiscal safety nets beat rate cuts' : '财政直达社保、育儿与养老兜底，优于单边降息',
      accentHex: '#E16582',
    },
    {
      id: 'firms',
      agent: isTw ? '企業部門' : isEn ? 'Firms' : '企业部门',
      tag: isTw ? '出海強 · 內捲痛' : isEn ? 'Global vs Domestic' : '出海强 · 内卷痛',
      tempScore: Math.round(clamp(normalizeRowScore(privInv, 26) * 0.55 + normalizeRowScore(mfgInv, 44) * 0.45, 14, 92)),
      headlineMetric: `${isEn ? 'Private' : '民间投'} ${fmtSigned(vPrivInv, 1, '%')} · R&D 2.80%`,
      friction: isTw ? '內捲式價格戰擠壓利潤 · 下游帳期拖長' : isEn ? 'Price wars & slow vendor payouts' : '内卷式价格战挤压利润 · 账期拖长',
      diagnosis: isTw
        ? '掌握全產業鏈與技術壁壘的出海龍頭盈利強勁並加速全球建廠；大量內需中小配套企業卻深陷價格戰與應收帳款拉長，自由現金流緊張。'
        : isEn
        ? 'R&D-backed exporters thrive and build plants abroad, while domestic subcontractors suffer price wars and delayed customer receivables.'
        : '出海龙头握有技术与全球定价权并加速海外建厂；内需配套中小民企却受困于内卷价格战与应收账款淤积，扩产雇佣克制。',
      lever: isTw ? '破除低價內捲、清償欠款、穩固長期法治與產權錨' : isEn ? 'Curb price wars, clear arrears, anchor law' : '破除低价内卷、清偿欠款、稳固长期产权规则',
      accentHex: '#D9B068',
    },
    {
      id: 'banks',
      agent: isTw ? '銀行體系' : isEn ? 'Banking System' : '银行体系',
      tag: isTw ? '息差與長債擁擠' : isEn ? 'NIM & Bond Crowd' : '息差与长债拥挤',
      tempScore: Math.round(clamp(clamp(50 + creditActivationGap * 8, 18, 86) * 0.55 + clamp(42 + termSpreadBps * 0.55, 22, 86) * 0.45, 18, 92)),
      headlineMetric: `10Y ${v10y.toFixed(2)}% · ${isEn ? 'M1−TSF' : '活化差'} ${fmtSigned(creditActivationGap, 1, isEn ? 'pp' : '点')}`,
      friction: isTw ? '資產端過度集中長債 · 抵押品折扣上升' : isEn ? 'Long-bond crowding & collateral hair' : '长债拥挤配置 · 抵押品折扣抬升',
      diagnosis: isTw
        ? '低利率壓縮風險緩衝並誘發隱性信貸配給，機構扎堆買入國債造成非對稱久期風險，而真正缺血的小微主體仍難低成本融資。'
        : isEn
        ? 'Thin spreads drive silent SME credit rationing and heavy crowding into long sovereigns, building hidden rate-reversal risk.'
        : '低息收窄盈利缓冲诱发隐性配给，机构扎堆长端国债形成非对称久期风险，真正缺血的小微主体反而面临高隐性门槛。',
      lever: isTw ? '補充核心資本、優化負債成本並建立小微風險分擔' : isEn ? 'Bank capital support & SME backstops' : '优化负债定价、补充资本并完善小微风险共担',
      accentHex: '#7DD3FC',
    },
    {
      id: 'gov',
      agent: isTw ? '中央與地方財政' : isEn ? 'Fiscal Sector' : '中央与地方财政',
      tag: isTw ? '替居民地方加槓桿' : isEn ? 'Lead Balance Sheet' : '替居民地方加杠杆',
      tempScore: Math.round(clamp(normalizeRowScore(infraInv, 56) * 0.45 + (debtDynamicsTone === 'favorable' ? 82 : debtDynamicsTone === 'balanced' ? 66 : 42) * 0.55, 22, 95)),
      headlineMetric: `${isEn ? 'r−g' : 'r−g'} ${fmtSigned(rgNow.rMinusG, 2, isEn ? 'pp' : '点')} · ${isEn ? 'Infra' : '基建'} ${fmtSigned(vInfraInv, 1, '%')}`,
      friction: isTw ? '地方土地財力萎縮 · 中央具備低息空間' : isEn ? 'Local land drag vs central headroom' : '地方土地财力萎缩 · 中央低息空间充足',
      diagnosis: isTw
        ? '私人與地方同步收縮下，中央政府是目前唯一能低成本加槓桿的主體；重點在於把化債置換與民生擴張統籌進透明的跨期總帳。'
        : isEn
        ? 'With households & cities deleveraging, central government is the sole low-cost balance sheet able to anchor demand while reforming taxes.'
        : '在居民与地方同步修复资产负债表之际，中央财政是唯一具备低成本加杠杆能力的主体，须统筹化债置换与民生直达。',
      lever: isTw ? '低息置換隱債，並重構央地長期財稅與社保劃分' : isEn ? 'Debt swaps + durable tax/pension reform' : '低息置换隐债，重构央地长期财税与社保划分',
      accentHex: '#2EB89A',
    },
  ];

  const microCleavages: MicroCleavageGroup[] = [
    {
      id: 'hh_cleavage',
      title: isTw ? '居民內部的三層斷裂' : isEn ? '3-Way Household Cleavage' : '居民内部的三层断裂',
      subtitle: isTw ? `為何 ${cn10yStr} 低息帶來截然相反的體感` : isEn ? `Why ${cn10yStr} yields hit cohorts differently` : '为何同一低息环境引发截然相反体感',
      accentHex: '#E16582',
      segments: [
        {
          cohort: isTw ? '高負債房貸與中堅層' : isEn ? 'Leveraged Mid-Career' : '高负债按揭中坚层',
          effectTag: isTw ? '優先還貸' : isEn ? 'Deleveraging' : '去杠杆承压',
          effectSign: -1,
          mechanism: isTw
            ? '近 60% 財富錨定房產，估值下跌而負債本金剛性，理性選擇是提前還貸而非消費擴張。'
            : isEn
            ? 'Rigid debt against softer home equity drives early prepayments over discretionary outlays.'
            : '资产缩水而本金刚性，理性选择是提前还贷而非扩大耐用品消费。',
        },
        {
          cohort: isTw ? '淨儲蓄與退休群體' : isEn ? 'Net Savers / Retirees' : '净储蓄与退休群体',
          effectTag: isTw ? '收益縮水' : isEn ? 'Yield Squeeze' : '财产收入缩水',
          effectSign: -1,
          mechanism: isTw
            ? `無風險利率跌至 ${cn10yStr} 附近直接削減利息現金流，反而誘發「存得更多保安全」的反向收入效應。`
            : isEn
            ? `${cn10yStr} deposit/bond yields shrink safe retirement cash flow — reinforcing defensive saving.`
            : `利率压至 ${cn10yStr} 左右直接削减稳健利息收入，触发“为锁未来开支而增储蓄”的反向效应。`,
        },
        {
          cohort: isTw ? '青年、靈活與轉移人口' : isEn ? 'Youth & Migrants' : '青年与农业转移人口',
          effectTag: isTw ? '保障薄弱' : isEn ? 'Thin Safety Net' : '市民化关键群',
          effectSign: 0,
          mechanism: isTw
            ? '受 AI 替代與招工放緩雙擠且保障較薄，是最依賴市民化、教育醫療育兒補貼的高邊際消費群體。'
            : isEn
            ? 'Highest marginal spending propensity — unlocking demand via urban hukou, housing & social insurance.'
            : '面临技术替代与保障偏薄双重压力，是边际消费倾向最高、最受益市民化与社保扩面的人群。',
        },
      ],
    },
    {
      id: 'firm_cleavage',
      title: isTw ? '企業內部的三大生態' : isEn ? '3-Tier Firm Ecosystem' : '企业内部的三大生态',
      subtitle: isTw ? '製造業巔峰背面的利潤與現金流斷層' : isEn ? 'Profits vs cash-flow reality beneath peak output' : '制造巅峰背面的盈利与账期断层',
      accentHex: '#D9B068',
      segments: [
        {
          cohort: isTw ? '研發驅動出海龍頭' : isEn ? 'Global Tech Exporters' : '研发驱动出海龙头',
          effectTag: isTw ? '全球擴張' : isEn ? 'Expanding Abroad' : '产能全球化',
          effectSign: 1,
          mechanism: isTw
            ? '核心研發與部件留守本土，組裝產能加速嵌入東盟、拉美、中東與歐洲，穿越單邊關稅牆。'
            : isEn
            ? 'Keep R&D/core parts at home while localizing assembly in ASEAN, LatAm, Middle East & Europe.'
            : '核心研发留守本土，组装与终端产能加速嵌入东盟、拉美、中东与欧洲，穿透关税壁垒。',
        },
        {
          cohort: isTw ? '內需配套中小民企' : isEn ? 'Domestic SMEs' : '内需配套中小民企',
          effectTag: isTw ? '內捲承壓' : isEn ? 'Margin Crunch' : '账期与内卷',
          effectSign: -1,
          mechanism: isTw
            ? '夾在上游金屬高價、終端價格戰與下游帳期拉長之間，自由現金流遠差於帳面營收。'
            : isEn
            ? 'Squeezed between copper/input costs, domestic price wars & overdue receivables.'
            : '夹在资源高价、内卷式价格战与账期拉长之间，自由现金流明显弱于账面营收。',
        },
        {
          cohort: isTw ? '公共部門與國有平台' : isEn ? 'State Platforms' : '国有平台与公用部门',
          effectTag: isTw ? '低息托底' : isEn ? 'Low ROIC Floor' : '低息但回报递减',
          effectSign: 0,
          mechanism: isTw
            ? '融資成本低廉並承擔逆週期托底，但增量回報趨降，須從規模擴張轉向資產運營與化債。'
            : isEn
            ? 'Cheap credit supports floors, yet diminishing marginal returns demand efficiency & asset sales.'
            : '坐拥低成本信用托底大盘，但增量回报递减，亟需转向存量盘活与效率考核。',
        },
      ],
    },
    {
      id: 'fin_fiscal_cleavage',
      title: isTw ? '金融與財政的隱性傳導斷點' : isEn ? 'Hidden Financial–Fiscal Loops' : '金融与财政的隐性传导断点',
      subtitle: isTw ? '常規報表之外最易被忽略的共振風險' : isEn ? 'Chokepoints outside monthly releases' : '月度报表之外最易低估的断点',
      accentHex: '#7DD3FC',
      segments: [
        {
          cohort: isTw ? '長端債券擁擠交易' : isEn ? 'Long-Bond Crowding' : '长端国债拥挤交易',
          effectTag: isTw ? '非對稱風險' : isEn ? 'Asymmetric Skew' : '非对称波动',
          effectSign: -1,
          mechanism: isTw
            ? '優質資產稀缺推高長債擁擠度，一旦財政加速或全球溢價上移，久期回撤將放大波動。'
            : isEn
            ? 'Asset scarcity crowds balance sheets into long yields — vulnerable to fiscal or global yield pops.'
            : '资产稀缺推动机构集中久期拉长，一旦预期转向或供给放量，回撤将放大波动。',
        },
        {
          cohort: isTw ? '地方隱性緊縮效應' : isEn ? 'Local Cash Drag' : '地方隐性紧缩',
          effectTag: isTw ? '對衝寬鬆' : isEn ? 'Blunts Stimulus' : '抵消中央刺激',
          effectSign: -1,
          mechanism: isTw
            ? '土地財力收縮引發延付工程款與非稅加碼，實質抽乾民間現金流並對衝中央積極信號。'
            : isEn
            ? 'Delayed vendor payments & local fees act as unmeasured fiscal tightening on SMEs.'
            : '土地出让下滑导致的延付账款，在微观层面等同于未计入赤字的顺周期紧缩。',
        },
        {
          cohort: isTw ? '抵押品通縮配給' : isEn ? 'Collateral Wedge' : '抵押品收缩配给',
          effectTag: isTw ? '信用分層' : isEn ? 'Credit Tiering' : '信用分层加剧',
          effectSign: 0,
          mechanism: isTw
            ? '房產與土地折扣率提高，即便基準利率創低，中小企業感知的真實融資門檻依然偏高。'
            : isEn
            ? `Weaker collateral keeps true risk-adjusted financing tight for SMEs despite ${cn10yStr} sovereign yields.`
            : '抵押物估值折扣上升，即便无风险利率创低，中小主体真实融资门槛依然偏高。',
        },
      ],
    },
  ];

  // Multi-Horizon Outlook (2027-2030+)
  const multiHorizon: HorizonOutlookCard[] = [
    {
      id: 'short',
      horizon: isTw ? '0–12 個月 · 2027 博弈窗口' : isEn ? '0–12M · 2027 Clash' : '0–12个月 · 2027博弈期',
      focus: isTw ? '美新國會財稅關稅博弈 × 中央財政接棒' : isEn ? 'US Congress Clashes × Central Pivot' : '美新国会博弈 × 中央财政接棒',
      accentHex: '#D9B068',
      coreTension: isTw
        ? `2027 年初民主黨主導的第 120 屆美新國會啟動債務上限與關稅博弈，美中利差（${us10yStr} vs ${cn10yStr}）拉扯匯率，中央化債與民生撥付決定總量底盤。`
        : isEn
        ? `Divided 120th US Congress opens debt-ceiling & tariff tests alongside ${us10yStr} vs ${cn10yStr} spreads as China rolls out debt swaps & fiscal support.`
        : `2027年初府会分治的美国第120届国会开启债务上限与关税博弈，${us10yStr} vs ${cn10yStr} 利差拉扯资本流，中央化债与民生拨付决定底盘弹性。`,
      dominantPath: isTw
        ? '黃金與銅維持強勢震盪，國內物價低位修復、短端錨定低位，呈現有底但不爆衝的結構市。'
        : isEn
        ? 'Gold & copper stay supported; domestic CPI inches up with anchored short yields and sharp sector dispersion.'
        : '黄金与铜铝维持强势支撑，国内物价温和修复、短端低位锚定，呈现底部有托但极度分化的结构行情。',
      pivotCondition: isTw
        ? '追蹤：廣義赤字撥付斜率、M1 追平社融、清償欠款與美關稅實際稅率。'
        : isEn
        ? 'Track: fiscal rollout speed, M1 vs TSF, arrears clearance & enacted US tariff scope.'
        : '跟踪：广义赤字拨付斜率、活期追平总融资、账款清欠进度与美国实际关税范围。',
    },
    {
      id: 'medium',
      horizon: isTw ? '1–3 年 · 2027–2029 換擋期' : isEn ? '1–3Y · 2027–2029 Pivot' : '1–3年 · 产融出海换挡',
      focus: isTw ? '從本土出口轉向全球 FDI × AI 變現大考' : isEn ? 'Outbound FDI × AI ROI Test' : '产能出海跃迁 × AI 变现大考',
      accentHex: '#7DD3FC',
      coreTension: isTw
        ? '中國製造在東盟/拉美/中東站穩本土產能，同時中美雙雙經歷 AI 巨額資本開支的商業回報清算與白領/藍領就業再分配。'
        : isEn
        ? 'Chinese supply chains embed across the Global South while US & China face AI capex ROI reckoning and labor reallocation.'
        : '中国供应链完成东盟/拉美/中东本土化扎根，同时中美迎战 AI 资本开支 ROI 大考与就业结构再分配。',
      dominantPath: isTw
        ? '二手房價率先在核心城市築底，內捲競爭緩解，財政直達民生推升消費佔比緩步抬離 39%–40% 谷底。'
        : isEn
        ? 'Core-city resale housing stabilizes, price wars ease & fiscal transfers nudge consumption off its 39–40% floor.'
        : '核心城市二手房价率先止跌，反内卷改善企业毛利，财政直达民生推动消费占比缓步脱离 39%–40% 底部。',
      pivotCondition: isTw
        ? '追蹤：70 城二手房止穩、核心物價站上 1.5%、高技術/新三樣佔比與 AI 變現增速。'
        : isEn
        ? 'Track: 70-city resale floor, core CPI > 1.5%, high-tech export share & AI cash-flow ROI.'
        : '跟踪：70城二手房止稳、核心物价靠拢 1.5%、新三样出口占比与 AI 真实变现率。',
    },
    {
      id: 'long',
      horizon: isTw ? '3–10 年 · 2030+ 終局框架' : isEn ? '3–10Y · 2030+ Regime' : '3–10年 · 财政主导终局',
      focus: isTw ? '老齡化十年窗口 × 全球硬資產重估' : isEn ? 'Aging Clock × Hard-Asset Regime' : '十年老龄窗口 × 硬资产重估',
      accentHex: '#2EB89A',
      coreTension: isTw
        ? '中國在 65 歲+ 逼近 20% 前完成 TFP 躍升與社保築底；西方則在「財政主導」下接受法幣長期購買力溫和稀釋。'
        : isEn
        ? 'China races to lift TFP & safety nets before rapid aging peaks while the West adapts to fiscal dominance & mild fiat erosion.'
        : '中国须在老龄化加速攀升前完成 TFP 跃升与社保筑底；西方则在财政主导下走向法币长期温和稀释。',
      dominantPath: isTw
        ? '多極儲備（黃金＋區域貨幣）、物理約束資產（電力/電網/銅鋰銀）與不可替代複雜技能成為真實財富硬錨。'
        : isEn
        ? 'Multipolar reserves (gold + regional FX), power/grid/metals & complex physical skills redefine real wealth.'
        : '多极储备（黄金＋区域货币）、物理硬资产（电网/关键金属）与高壁垒实体技能重塑长期财富定价锚。',
      pivotCondition: isTw
        ? '決定性變數：生產率驅動的實際增速能否持續跑贏主權債真實利率（g > r）。'
        : isEn
        ? 'Decisive test: sustaining productivity-led growth above sovereign real yields.'
        : '终极检验：依托技术与制度改革保持真实增速长期跑赢无风险利率（g > r）。',
    },
  ];

  // Four Nonlinear Regime-Break Pathways
  const regimeRisks: RegimeBreakCard[] = [
    {
      id: 'tariff_squeeze',
      title: isTw ? '關稅升級 × 轉口堵截共振' : isEn ? 'Tariff Wall × Reroute Block' : '关税升级 × 转口堵截',
      kindLabel: isTw ? '外生斷崖' : isEn ? 'External Shock' : '非对称下行',
      likelihoodTag: isTw ? '重點防範' : isEn ? 'High Watch' : '重点防范',
      accentHex: '#E16582',
      chain: isTw
        ? '美歐聯手限制第三方轉口 → 順差通道驟然收窄 → 過剩產能顯性化與價格戰加劇 → 迫使財政更大規模接盤內需。'
        : isEn
        ? 'Curbs on third-country transshipment choke the surplus vent → excess capacity surfaces → forcing steeper domestic fiscal pivots.'
        : '若美欧同步封堵第三方转口 → 顺差承接骤然收窄 → 制造产能显性过剩并加剧价格战 → 倒逼财政超预期转向内需。',
      blindSpot: isTw ? '盲點：把經由東盟/墨的間接連接視作永久免稅通道。' : isEn ? 'Blind spot: assuming indirect routing stays tariff-free.' : '常见误判：误把转口通道视为不受规则约束的永久避风港。',
    },
    {
      id: 'rg_flip',
      title: isTw ? '全球期限溢價衝擊與 r−g 反轉' : isEn ? 'Term-Premia & r−g Flip' : '全球溢价重估与 r−g 反转',
      kindLabel: isTw ? '利率風險' : isEn ? 'Rate Shock' : '债务算术风险',
      likelihoodTag: isTw ? '中期警惕' : isEn ? 'Medium-Term' : '中期警惕',
      accentHex: '#A78BFA',
      chain: isTw
        ? `美債 ${us10yStr} 與全球赤字供給推高溢價 → 國內長債擁擠盤遭拋售重估 → 若名義增速不及預期，財政空間快速收緊。`
        : isEn
        ? `US ${us10yStr} deficits reprice global term premia → crowded domestic long bonds reverse → debt math turns nonlinear fast.`
        : `美债 ${us10yStr} 与全球高赤字推升期限溢价 → 国内拥挤长债盘遭遇反转重估 → 叠加名义增速偏慢令财政算术收紧。`,
      blindSpot: isTw
        ? `盲點：誤把 ${cn10yStr} 長債利率視作永不反彈的常數。`
        : isEn
        ? `Blind spot: treating ${cn10yStr} yields as a permanent floor.`
        : `常见误判：误把 ${cn10yStr} 长债收益率当作永不反转的恒定参数。`,
    },
    {
      id: 'fisher_drag',
      title: isTw ? '費雪債務通縮 × 利息收入萎縮' : isEn ? 'Fisher Drag × Saver Squeeze' : '费雪债务通缩 × 储蓄缩水',
      kindLabel: isTw ? '預期陷阱' : isEn ? 'Deflation Drift' : '预期陷阱',
      likelihoodTag: isTw ? '持續追蹤' : isEn ? 'Active Track' : '持续监测',
      accentHex: '#D99B52',
      chain: isTw
        ? 'CPI 長期貼零＋存款利率再降 → 真實債務負擔自動抬高＋退休儲蓄收益縮水 → 形成「低息卻更愛存錢」僵局。'
        : isEn
        ? 'Near-zero CPI raises real debt burdens while lower deposit yields shrink saver cash flow — entrenching hoarding.'
        : 'CPI 贴零被动抬高真实偿债负担，存款再降息又压缩净储蓄家庭收入，锁死“利率越低越爱存钱”的通缩僵局。',
      blindSpot: isTw ? '盲點：只盯名義降息次數，忽視真實利率與儲蓄收入效應。' : isEn ? 'Blind spot: counting rate cuts while ignoring saver income loss.' : '常见误判：只看名义降息幅度，忽视实际利率与利息收入缩水。',
    },
    {
      id: 'credible_pivot',
      title: isTw ? '財政直達民生 × 出海與 AI 破局' : isEn ? 'Fiscal Pivot × FDI & AI Lift' : '民生财政 × 出海与AI破局',
      kindLabel: isTw ? '上行躍遷' : isEn ? 'Upside Break' : '上行破局',
      likelihoodTag: isTw ? '關鍵期權' : isEn ? 'Key Option' : '关键期权',
      accentHex: '#2EB89A',
      chain: isTw
        ? '赤字轉向社保育兒市民化＋反內捲法治承諾＋出海產能賺全球利潤 → 消費佔比脫離 40% 谷底，TFP 跑贏老齡化。'
        : isEn
        ? 'Transfers + anti-involution laws + profitable global FDI unlock 39–40% consumption and keep TFP ahead of aging.'
        : '财政直达社保育儿市民化＋破除内卷与规则锚＋海外本地产能回流利润 → 消费占比跃升、TFP 跑赢老龄化斜率。',
      blindSpot: isTw ? '關鍵：必須落實為「有制度約束的長期預算承諾」。' : isEn ? 'Key: requires binding multi-year fiscal commitments.' : '核心前提：必须体现为写入中期预算与法治框架的可信行动。',
    },
  ];

  // Six Beyond-Data Structural Constraints (balanced 3×2 grid)
  const beyondDataForces: BeyondDataForceCard[] = [
    {
      id: 'demographics',
      title: isTw ? '人口結構與十年時間窗' : isEn ? '10Y Aging Window' : '老龄化与十年窗口',
      horizon: isTw ? '65+ 已達 15.9%' : isEn ? '65+ at 15.9%' : '65+ 已达 15.9%',
      directionLabel: isTw ? '剛性約束' : isEn ? 'Hard Clock' : '刚性约束',
      accentHex: '#D99B52',
      plainInsight: isTw
        ? '2025 年 65 歲+ 首超 0–14 歲少兒（15.1%），正加速逼近歐元區（22.2%）與日本（29.6%），壓低住房需求並推高養老剛性負債。'
        : isEn
        ? '65+ surpassed under-15 (15.1%) in 2025, trending toward EU (22.2%) & Japan (29.6%) — curbing housing while raising pension claims.'
        : '2025 年 65+ 已首超少儿（15.1%），正加速向欧元区（22.2%）与日本（29.6%）演进，压低住房中枢并锁定养老刚性负债。',
      whyItMatters: isTw ? '倒逼社保改革與養老體系必須前置。' : isEn ? 'Forces urgent pension & safety-net reform.' : '倒逼社会保障与人口红利转轨前置。',
    },
    {
      id: 'ai_jobs',
      title: isTw ? 'AI 算力 × 物理能源硬約束' : isEn ? 'AI × Power & Metals' : 'AI 算力 × 物理能源',
      horizon: isTw ? '美 R&D 3.4%–3.5% vs 中電力' : isEn ? 'US R&D vs CN Grid' : '美研发3.4–3.5% vs 中电力',
      directionLabel: isTw ? '物理硬約束' : isEn ? 'Physical Cap' : '硬核约束',
      accentHex: '#7DD3FC',
      plainInsight: isTw
        ? '未來三年競爭核心從演算法轉向電網容量、變壓器與銅鋰銀供給，並伴隨 AI 資本開支的商業回報率（ROI）大考與就業重塑。'
        : isEn
        ? 'Next 3Y collide with grid capacity, transformers, copper/lithium/silver, plus a looming AI ROI & white-collar job reckoning.'
        : '未来三年角逐转向电网容量、变压器及铜锂银供给硬约束，同时直面 AI 巨额投入的 ROI 清算与白领就业替代。',
      whyItMatters: isTw ? '沒有無限電力與金屬，就沒有無限算力。' : isEn ? 'No infinite power & metals, no infinite compute.' : '没有无限电力与金属，就没有无限算力。',
    },
    {
      id: 'global_debt',
      title: isTw ? '西方「財政主導」新常態' : isEn ? 'Fiscal Dominance' : '西方财政主导新常态',
      horizon: isTw ? `美債 ${us10yStr}` : isEn ? `US 10Y ${us10yStr}` : `美债 ${us10yStr}`,
      directionLabel: isTw ? '法幣稀釋底色' : isEn ? 'Fiat Erosion' : '法币稀释',
      accentHex: '#A78BFA',
      plainInsight: isTw
        ? `美歐日高債務存量與剛性利息迫使央行向財政妥協，黃金（${goldShort}）在高息環境下仍獲全球央行多元儲備配置支撐。`
        : isEn
        ? `Heavy sovereign debt forces central banks toward fiscal solvency, keeping reserve demand for gold (${goldShort}) resilient despite high yields.`
        : `美欧日高存量债务与刚性利息迫使央行向财政妥协，黄金（${goldShort}）在高息环境中仍获主权央行持续多元配置支撑。`,
      whyItMatters: isTw ? '物理硬資產與黃金重回財富壓艙石。' : isEn ? 'Gold & physical assets reclaim reserve roles.' : '黄金与不可复制硬资产回归底仓锚。',
    },
    {
      id: 'global_rules',
      title: isTw ? '從效率優先到安全韌性' : isEn ? 'Security > Efficiency' : '安全与韧性优先',
      horizon: isTw ? '冗餘成本 +15–20%' : isEn ? '+15–20% Cost' : '冗余成本 +15–20%',
      directionLabel: isTw ? '三極重構' : isEn ? 'Tri-Polar' : '三极重构',
      accentHex: '#2EB89A',
      plainInsight: isTw
        ? '1991–2020 斯密扁平市場終結，全球裂變為美歐消費、中東拉美資源與東盟墨西哥組裝三極；中國企業須靠 FDI 出海破局。'
        : isEn
        ? '1991–2020 efficiency fades into US/EU consumption, resource hubs & neutral assembly nodes — rewarding outbound FDI.'
        : '1991–2020 斯密时代落幕，全球裂变为消费、资源与组装三极；中国企业借力研发本土化＋组装出海实现跃迁。',
      whyItMatters: isTw ? '單純低成本出口模型讓位於全球供應鏈樞紐。' : isEn ? 'Pure export yields to global supply-chain hubs.' : '由本土单纯出口跃迁至全球供应链枢纽。',
    },
    {
      id: 'safety_net',
      title: isTw ? '民生兜底與農業人口市民化' : isEn ? 'Safety Nets & Urbanize' : '社保兜底与市民化',
      horizon: isTw ? '消費佔比 39%–40%' : isEn ? '39–40% Share' : '消费占比 39%–40%',
      directionLabel: isTw ? '消費治本項' : isEn ? 'Core Unlock' : '治本抓手',
      accentHex: '#E16582',
      plainInsight: isTw
        ? '把公共風險池（醫療、養老、失業、育兒）與農業轉移人口市民化做實，遠勝發放臨時消費券，是抬升消費中樞的唯一治本解。'
        : isEn
        ? 'Pooling health, pension, job & childcare risks plus migrant urbanization structurally lifts low consumption shares.'
        : '将医疗、养老、育儿兜底与农业转移人口市民化落到实处，是系统性抬升 39%–40% 消费占比的唯一治本之策。',
      whyItMatters: isTw ? '從根源卸下高儲蓄的「自我投保」負擔。' : isEn ? 'Ends costly household self-insurance.' : '卸下居民“自我投保”的高储蓄包袱。',
    },
    {
      id: 'trust_rules',
      title: isTw ? '破除內捲與跨期法治信譽' : isEn ? 'Anti-Involution & Law' : '破除内卷与规则锚',
      horizon: isTw ? '民間資本定心丸' : isEn ? 'Regime Anchor' : '预期定心丸',
      directionLabel: isTw ? '盧卡斯錨' : isEn ? 'Credibility' : '制度锚定',
      accentHex: '#D9B068',
      plainInsight: isTw
        ? '收斂扭曲補貼、鼓勵市場出清並守住產權保護與公平執法，才是讓民間資本重新承擔十年期風險投資的唯一可信承諾。'
        : isEn
        ? 'Retiring distorting subsidies, curbing price wars & enforcing fair property laws bring 10Y private capital back.'
        : '收敛低效补贴、破除内卷价格战并筑牢公平产权法治，是重启十年期民间风险投资的唯一可信前提。',
      whyItMatters: isTw ? '口頭宣示折價，制度硬約束方能重錨預期。' : isEn ? 'Rhetoric discounts; binding rules re-anchor.' : '口头宣示被折价，硬约束方能重锚预期。',
    },
  ];

  // Three Sargent Policy Credibility Tests
  const credibilityPillars: CredibilityPillar[] = [
    {
      id: 'consistent',
      title: isTw ? '跨期規則一致性' : isEn ? 'Time-Consistent Regime' : '跨期规则一致性',
      statusLabel: isTw ? '破除觀望' : isEn ? 'Breaks Wait-See' : '破除观望',
      accentHex: '#D9B068',
      detail: isTw
        ? '若市場預期「略穩即收緊、轉冷再補救」，所有措施都會被視作脈衝；寫入中期預算的連續承諾，才能真正改寫當期儲蓄決策。'
        : isEn
        ? 'Stop-go pivots teach agents to hoard; codified multi-year fiscal paths genuinely alter current household & firm decisions.'
        : '若市场形成“略稳即收、转冷再补”的预期，工具便沦为短期脉冲；唯有固化为中期预算与法治规则，方能改写行为。',
      proofSignal: isTw ? '驗證：可量化、按季覆核的民生與財政三年路線圖。' : isEn ? 'Proof: audited 3-year household & deficit roadmap.' : '验证信号：可量化、可逐季审计的中期民生与财政路线图。',
    },
    {
      id: 'aligned',
      title: isTw ? '廣義財政—貨幣統一帳本' : isEn ? 'Unified Budget Ledger' : '广义财政—货币总账',
      statusLabel: isTw ? '守住信用' : isEn ? 'Protects Credit' : '守住信用',
      accentHex: '#7DD3FC',
      detail: isTw
        ? '坦誠納入地方隱債與老齡化養老缺口，明確中央舉債如何轉化為未來稅基、資產盤活與海外 FDI 投資收益回流。'
        : isEn
        ? 'Include local obligations & pension claims honestly, mapping borrowing directly to future tax bases & global FDI returns.'
        : '坦诚纳入地方隐债与老龄化养老缺口，明确中央举债如何转化为未来税基、效率提升与海外投资收益。',
      proofSignal: isTw ? '驗證：廣義赤字透明度提高＋央地財稅劃分落地。' : isEn ? 'Proof: transparent broad deficits & tax-sharing rules.' : '验证信号：广义赤字透明度提升＋央地长期财税划分落地。',
    },
    {
      id: 'structural',
      title: isTw ? '出清低效與保護創新' : isEn ? 'Exit & Productivity Lift' : '出清低效与效率跃升',
      statusLabel: isTw ? '跑贏老齡化' : isEn ? 'Beats Aging' : '跑赢老龄化',
      accentHex: '#2EB89A',
      detail: isTw
        ? '低息若演變為僵屍產能續命，會把寶貴儲蓄鎖死於低回報端；唯有「兜底人、出清產能、保護創新」，TFP 才能守住十年窗口。'
        : isEn
        ? 'Backstopping people while letting unviable capacity exit frees savings for AI, energy & services ahead of the aging clock.'
        : '低息若变成低效主体无限续命，将锁死宝贵储蓄；唯有“兜底人、出清产能、保护创新”，TFP 方能跑赢十年老龄窗口。',
      proofSignal: isTw ? '驗證：產能利用率回升、內捲價格戰收斂、服務業擴招。' : isEn ? 'Proof: higher utilization, easing price wars & services hiring.' : '验证信号：产能利用率回升、价格战收敛、高价值服务业扩招。',
    },
  ];

  const credibilityHeadline = isTw
    ? '薩金特終極檢驗：市場對任何政策的定價只看一件事——「未來五年的稅基、制度與激勵約束，是否足以支撐今天的承諾不反悔？」'
    : isEn
    ? 'Sargent’s decisive test: markets price policy by one question — “do future taxes, rules & incentives genuinely back today’s commitment?”'
    : 'Sargent 终极检验：市场面对宏观方案只追问一件事——“未来五年的税基、规则与激励结构，是否足以支撑今天的承诺不逆转？”';

  const faiEngines: PanoramaFaiEngineBar[] = [
    {
      id: 'infra',
      label: isTw ? '基建投資' : isEn ? 'Infrastructure' : '基建投资',
      value: vInfraInv,
      delta: getRowDelta(infraInv),
      deltaSign: signOf(getRowDelta(infraInv)),
      color: '#2EB89A',
      role: isTw ? '逆週期托底主項' : isEn ? 'Public cushion' : '逆周期对冲主项',
    },
    {
      id: 'mfg',
      label: isTw ? '製造業投資' : isEn ? 'Manufacturing' : '制造业投资',
      value: vMfgInv,
      delta: getRowDelta(mfgInv),
      deltaSign: signOf(getRowDelta(mfgInv)),
      color: '#4E97D8',
      role: isTw ? '效率與設備升級' : isEn ? 'Tech upgrade' : '设备与算力升级',
    },
    {
      id: 'fai_all',
      label: isTw ? '固定資產總投資' : isEn ? 'Total Capex' : '固定资产总投资',
      value: vFai,
      delta: getRowDelta(fai),
      deltaSign: signOf(getRowDelta(fai)),
      color: '#D9B068',
      role: isTw ? '全盤基準' : isEn ? 'Aggregate base' : '整体基准水平',
    },
    {
      id: 'priv',
      label: isTw ? '民間投資' : isEn ? 'Private Capex' : '民间投资',
      value: vPrivInv,
      delta: getRowDelta(privInv),
      deltaSign: signOf(getRowDelta(privInv)),
      color: '#E16582',
      role: isTw ? '信心與80%就業錨' : isEn ? 'Jobs & trust gauge' : '活力与80%就业锚',
    },
    {
      id: 're',
      label: isTw ? '房地產開發' : isEn ? 'Real Estate' : '房地产开发',
      value: vReDev,
      delta: getRowDelta(reDev),
      deltaSign: signOf(getRowDelta(reDev)),
      color: '#D99B52',
      role: isTw ? '資產負債出清項' : isEn ? 'Balance-sheet drag' : '资产负债出清项',
    },
  ];

  const spreads: PanoramaSpreadDiagnostic[] = [
    {
      id: 'r_minus_g',
      label: isTw ? '利率減增速 (r−g)' : isEn ? 'Safe Rate − Growth' : '利率减增速 (r−g)',
      valueText: `${fmtSigned(rgNow.rMinusG, 2, isEn ? 'pp' : '点')}`,
      sign: signOf(-rgNow.rMinusG),
      interpretation:
        rgNow.rMinusG < 0
          ? isTw ? '短期低成本緩衝' : isEn ? 'Conditional buffer' : '短期低成本缓冲'
          : isTw ? '債務算術轉緊' : isEn ? 'Tighter debt math' : '债务滚动约束转紧',
      implication:
        rgNow.rMinusG < 0
          ? isTw ? '應用於直達民生與出清壞帳' : isEn ? 'Spend on safety nets & cleanup' : '应用于直达民生与出清坏账'
          : isTw ? '須強化基本盈餘紀律' : isEn ? 'Tighten primary deficits' : '须强化基本盈余与效率纪律',
    },
    {
      id: 'ppi_cpi',
      label: isTw ? '出廠減核心物價' : isEn ? 'PPI − Core CPI' : '出厂减核心物价',
      valueText: `${fmtSigned(ppiCoreWedge, 1, isEn ? 'pp' : '点')}`,
      sign: signOf(ppiCoreWedge),
      interpretation:
        ppiCoreWedge > 2
          ? isTw ? '利潤擠壓在中游' : isEn ? 'Midstream squeezed' : '成本滞留、挤压中游'
          : isTw ? '定價鏈條順暢' : isEn ? 'Aligned pass-through' : '定价链条大体均衡',
      implication:
        ppiCoreWedge > 2
          ? isTw ? '全球補庫＋國內內捲並存' : isEn ? 'Global copper + local price wars' : '全球补库＋国内内卷并存'
          : isTw ? '中下游毛利空間修復' : isEn ? 'Margins stabilizing' : '中下游毛利趋于修复',
    },
    {
      id: 'prod_demand',
      label: isTw ? '生產減消費差' : isEn ? 'Output − Retail' : '生产减消费差',
      valueText: `${fmtSigned(prodDemandGap, 1, isEn ? 'pp' : '点')}`,
      sign: signOf(-prodDemandGap),
      interpretation:
        prodDemandGap > 2
          ? isTw ? '消費佔比39–40%偏弱' : isEn ? '39–40% share lags' : '依赖外需消化产能'
          : isTw ? '內外節奏均衡' : isEn ? 'Balanced absorption' : '产销结构趋于均衡',
      implication:
        prodDemandGap > 2
          ? isTw ? '亟需財政直達與市民化' : isEn ? 'Need transfers & urbanization' : '亟需民生转移与市民化提振'
          : isTw ? '具備主動補庫基礎' : isEn ? 'Healthy restocking' : '具备内生补库基础',
    },
    {
      id: 'm1_tsf',
      label: isTw ? '活期資金減總融資' : isEn ? 'M1 − Credit' : '活期资金减总融资',
      valueText: `${fmtSigned(creditActivationGap, 1, isEn ? 'pp' : '点')}`,
      sign: signOf(creditActivationGap),
      interpretation:
        creditActivationGap < 0
          ? isTw ? '貨幣推繩子鈍化' : isEn ? 'Pushing on a string' : '低息钝化、资金沉淀'
          : isTw ? '風險偏好回暖' : isEn ? 'Velocity accelerating' : '风险偏好实质转暖',
      implication:
        creditActivationGap < 0
          ? isTw ? `${cn10yStr} 利率難獨啟信用循環` : isEn ? `${cn10yStr} rates alone stall` : `${cn10yStr}利率难独启信用循环`
          : isTw ? '內生循環開始加速' : isEn ? 'Self-sustaining turn' : '实体内生循环重拾动能',
    },
  ];

  // Historical 6-step Cycle Clock Trajectory
  const cycleOffsets = [5, 4, 3, 2, 1, 0];
  const cycleTrail: PanoramaCyclePoint[] = cycleOffsets.map((off) => {
    const pmiT = getValAtOffset(mfgPmi, off, vPmi);
    const indT = getValAtOffset(indVa, off, vInd);
    const retT = getValAtOffset(retail, off, vRetail);
    const ppiT = getValAtOffset(ppiRow, off, vPpi);
    const cpiT = getValAtOffset(cpiRow, off, vCpi);
    const gx = clamp((pmiT - 50) * 0.36 + (indT - 4.2) * 0.14 + (retT - 2.5) * 0.08, -0.92, 0.92);
    const iy = clamp((ppiT - 1.2) * 0.13 + (cpiT - 1.0) * 0.25, -0.92, 0.92);
    const colIdx = Math.max(0, safeCols.length - 1 - off);
    return {
      label: safeCols[colIdx] || `T-${off}`,
      growthX: Number(gx.toFixed(2)),
      inflationY: Number(iy.toFixed(2)),
      isLatest: off === 0,
    };
  });

  const latestPt = cycleTrail[cycleTrail.length - 1];
  const cycleQuadrant: MacroPanoramaReport['cycleQuadrant'] =
    latestPt.growthX >= 0 && latestPt.inflationY < 0
      ? 'recovery'
      : latestPt.growthX >= 0 && latestPt.inflationY >= 0
      ? 'overheat'
      : latestPt.growthX < 0 && latestPt.inflationY >= 0
      ? 'stagflation'
      : 'slowdown';

  const cycleQuadrantLabel =
    cycleQuadrant === 'recovery'
      ? isTw ? '溫和復甦' : isEn ? 'Disinflationary Lift' : '温和复苏'
      : cycleQuadrant === 'overheat'
      ? isTw ? '景氣偏熱' : isEn ? 'Overheat Risk' : '景气偏热'
      : cycleQuadrant === 'stagflation'
      ? isTw ? '弱增長伴成本抬升' : isEn ? 'Soft Growth, Firm Costs' : '弱增长伴成本偏高'
      : isTw ? '低物價築底期' : isEn ? 'Cool Bottoming' : '低物价筑底期';

  // Five structural transmission links
  const transmissions: PanoramaTransmissionLink[] = [
    {
      id: 'ext_ppi',
      fromLabel: isTw ? '全球補庫與出口' : isEn ? 'Global & Exports' : '全球补库与出口',
      fromVal: fmtSigned(vExp, 1, '%'),
      toLabel: isTw ? '上游工業價格' : isEn ? 'Upstream PPI' : '上游工业价格',
      toVal: fmtSigned(vPpi, 1, '%'),
      channelTag: isTw ? '外→內' : isEn ? 'Global' : '外→内',
      status: vExp > 8 && vPpi > 0 ? 'flowing' : vExp > 0 && vPpi <= 0 ? 'blocked' : 'diverging',
      statusLabel:
        vExp > 8 && vPpi > 0
          ? isTw ? '傳導順暢' : isEn ? 'Flowing' : '传导顺畅'
          : isTw ? '傳導偏弱' : isEn ? 'Muted' : '传导偏弱',
      spreadText: `${isEn ? 'Exp−Imp' : '进出口差'} ${fmtSigned(tradeSpread, 1, isEn ? 'pp' : '点')}`,
      mechanism: isTw
        ? `倫銅（${copperStr}）與 AI 算力電網建設率先推升上游金屬與能源報價；由於驅動源於境外與全球補庫，並不等同於國內終端全面復甦。`
        : isEn
        ? `LME copper (${copperStr}) and global grid/AI capex lift PPI upstream — without confirming broad domestic recovery.`
        : `伦铜（${copperStr}）与全球电网/算力补库抬升上游价格；由于驱动源自海外，PPI 上行并未证明内需全面复苏。`,
      watchTrigger: isTw ? '若出口降至 +8% 以下，輸入性成本驅動將迅速收斂。' : isEn ? 'Exports below +8% would cool imported pressure.' : '若出口降至 +8% 以下，输入性成本脉冲将迅速收敛。',
      parameterHint: isTw ? '結構警示：海外搶購前置效應可能在 2027 年轉為負貢獻' : isEn ? 'Warning: front-loading can reverse sharply in 2027' : '结构警示：关税前置备货透支后或于 2027 年转负',
    },
    {
      id: 'ppi_cpi',
      fromLabel: isTw ? '工業出廠價' : isEn ? 'Factory Price' : '工业出厂价',
      fromVal: fmtSigned(vPpi, 1, '%'),
      toLabel: isTw ? '核心消費價' : isEn ? 'Core Retail' : '核心消费价',
      toVal: `${vCoreCpi.toFixed(1)}%`,
      channelTag: isTw ? '內捲斷層' : isEn ? 'Margins' : '内卷断层',
      status: ppiCoreWedge > 2.2 ? 'blocked' : 'flowing',
      statusLabel:
        ppiCoreWedge > 2.2
          ? isTw ? '傳導斷裂' : isEn ? 'Blocked' : '传导断裂'
          : isTw ? '傳導順暢' : isEn ? 'Smooth' : '传导顺畅',
      spreadText: `${isEn ? 'Wedge' : '价差'} ${fmtSigned(ppiCoreWedge, 1, isEn ? 'pp' : '点')}`,
      mechanism: isTw
        ? '產能過剩與內捲式價格戰剝奪終端定價權，上游漲價無法傳導，直接壓縮中小企業毛利與員工漲薪空間。'
        : isEn
        ? 'Excess capacity and price wars destroy retail pass-through, shifting input costs directly onto midstream wages & profits.'
        : '产能冗余与内卷式价格战剥夺终端定价权，上游成本直接转为中下游毛利侵蚀与薪资冻结。',
      watchTrigger: isTw ? '核心物價穩站 1.2% 以上，標誌內捲緩解與定價權修復。' : isEn ? 'Core CPI > 1.2% confirms easing price wars.' : '核心物价稳站 1.2% 以上，标志内卷缓解与定价权修复。',
      parameterHint: isTw ? '關鍵槓桿：收斂低效產能補貼，讓市場化兼併重組發生' : isEn ? 'Lever: curb distortionary subsidies & let excess exit' : '关键杠杆：收敛扭曲性供给补贴，推动市场化出清',
    },
    {
      id: 'rates_m1',
      fromLabel: isTw ? `${cn10yStr} 低利率環境` : isEn ? `${cn10yStr} Low Yields` : `${cn10yStr}低利率`,
      fromVal: `10Y ${v10y.toFixed(2)}%`,
      toLabel: isTw ? '活期交易資金' : isEn ? 'Active Money' : '活期交易资金',
      toVal: fmtSigned(vM1, 1, '%'),
      channelTag: isTw ? '推繩子' : isEn ? 'Credit' : '推绳子',
      status: creditActivationGap < -1.2 ? 'blocked' : 'flowing',
      statusLabel:
        creditActivationGap < -1.2
          ? isTw ? '鈍化淤積' : isEn ? 'Stalled' : '钝化淤积'
          : isTw ? '趨於活躍' : isEn ? 'Active' : '趋于活跃',
      spreadText: `${isEn ? 'M1−TSF' : '活化差'} ${fmtSigned(creditActivationGap, 1, isEn ? 'pp' : '点')}`,
      mechanism: isTw
        ? '利率壓低卻無法憑空創造商業回報預期，增量資金沉澱於化債與安全長債；且儲蓄家庭利息縮水進一步推升防禦心態。'
        : isEn
        ? 'Cheap money alone cannot create investment return certainty — trapping balances in bonds and deposits.'
        : '低息无法凭空制造商业回报预期，资金滞留化债与长债，叠加储蓄收益缩水反而强化防御心态。',
      watchTrigger: isTw ? '活期資金增速跑贏總融資增速，方確認走出流動性鈍化。' : isEn ? 'M1 outpacing TSF marks real credit reactivation.' : '活期资金跑赢总融资，方确认走出货币推绳子困局。',
      parameterHint: isTw ? '核心瓶頸：缺的不是基礎貨幣，而是風險調整後預期收益' : isEn ? 'Bottleneck: expected return certainty, not liquidity' : '核心瓶颈：缺的不是货币总量，而是风险调整后预期回报',
    },
    {
      id: 're_priv',
      fromLabel: isTw ? '存量房產重估' : isEn ? 'Housing Wealth' : '存量房产重估',
      fromVal: `${isEn ? 'Sales' : '房销'} ${fmtSigned(vHomeSales, 1, '%')}`,
      toLabel: isTw ? '民間資本開支' : isEn ? 'Private Inv.' : '民间资本开支',
      toVal: fmtSigned(vPrivInv, 1, '%'),
      channelTag: isTw ? '60%財富' : isEn ? 'Wealth' : '60%财富',
      status: vReDev < -10 && vPrivInv < -5 ? 'diverging' : 'flowing',
      statusLabel:
        vReDev < -10
          ? isTw ? '負反饋未盡' : isEn ? 'Ongoing Drag' : '负反馈未尽'
          : isTw ? '邊際見底' : isEn ? 'Flooring' : '边际企稳',
      spreadText: `${isEn ? 'Gap' : '投资差'} ${fmtSigned(privateCapexGap, 1, isEn ? 'pp' : '点')}`,
      mechanism: isTw
        ? '近六成居民財富與小微抵押品綁定房產；價格調整同步觸發家庭還貸、銀行提高折扣與地方財力緊縮的三重負反饋。'
        : isEn
        ? '~60% home wealth binds family equity, SME collateral & local land revenue in one synchronized adjustment.'
        : '近六成居民财富与抵押品绑定房产；估值下移同步触发提前还贷、银行惜贷与地方紧缩三重共振。',
      watchTrigger: isTw ? '70 城二手房價止穩且商品房銷售降幅收斂至 -5% 內。' : isEn ? '70-city resale floor & sales narrowing inside -5%.' : '70城二手房价止稳且销售降幅收窄至 -5% 以内。',
      parameterHint: isTw ? '歷史經驗：主動確認並分攤損失遠比漫長展期省成本' : isEn ? 'Lesson: upfront loss repair beats prolonged drag' : '历史铁律：及时确认并分摊损失，总成本远低于拖延',
    },
    {
      id: 'ind_retail',
      fromLabel: isTw ? '全鏈條工業產出' : isEn ? 'Industrial' : '全链工业产出',
      fromVal: fmtSigned(vInd, 1, '%'),
      toLabel: isTw ? '居民消費(39–40%)' : isEn ? 'Consumption' : '消费占比39–40%',
      toVal: fmtSigned(vRetail, 1, '%'),
      channelTag: isTw ? '雙重敘事' : isEn ? 'Split' : '双重叙事',
      status: prodDemandGap > 2.2 ? 'diverging' : 'flowing',
      statusLabel:
        prodDemandGap > 2.2
          ? isTw ? '產強消弱' : isEn ? 'Wide Gap' : '产强消弱'
          : isTw ? '大致匹配' : isEn ? 'Aligned' : '大致匹配',
      spreadText: `${isEn ? 'Gap' : '差值'} ${fmtSigned(prodDemandGap, 1, isEn ? 'pp' : '点')}`,
      mechanism: isTw
        ? '資本密集製造與出口的繁榮尚未等比例轉化為居民可支配收入份額，造成「世界工廠極強」與「內需體感偏冷」並存。'
        : isEn
        ? 'Manufacturing scale has yet to raise household disposable income share proportionally — creating peak output vs cool consumption.'
        : '全链制造红利尚未等比例转为居民可支配收入份额，酿成“世界工厂巅峰”与“内需体感偏冷”的撕裂。',
      watchTrigger: isTw ? '兩者差值收窄至 1.5 點內，代表消費占比邁向結構抬升。' : isEn ? 'Gap inside 1.5 pts proves consumption is rebalancing.' : '两者差值收窄至 1.5 点内，标志消费占比开启实质抬升。',
      parameterHint: isTw ? '治本路徑：財政直達育兒養老醫療＋農業轉移人口市民化' : isEn ? 'Remedy: fiscal transfers + migrant urbanization' : '治本路径：财政直达育儿养老医疗＋推进市民化',
    },
  ];

  const sortedByScore = [...sectors].sort((a, b) => b.score - a.score);
  const strongestDriver = sortedByScore[0]?.label || (isEn ? 'External Trade' : '外贸平衡');
  const primaryDrag = sortedByScore[sortedByScore.length - 1]?.label || (isEn ? 'Capital Spend' : '资本开支');

  const isSplitExpansion = vExp > 10 && vFai < 0;
  const regimeTag = isSplitExpansion
    ? isTw ? '效率落幕 · 換擋重塑期' : isEn ? 'Security Era · Regime Pivot' : '双轨撕裂 · 动能换挡期'
    : compositeIndex >= 64
    ? isTw ? '溫和擴張期' : isEn ? 'Broad Expansion' : '温和扩张期'
    : isTw ? '低物價出清 · 預期重錨' : isEn ? 'Clearing & Re-Anchoring' : '低物价出清 · 预期重锚';

  const regimeHeadline = isSplitExpansion
    ? isTw
      ? '效率時代落幕，中國十年換擋遇上全球財政主導與物理重估'
      : isEn
      ? 'Efficiency Ends — China’s 10Y Pivot Meets Fiscal Dominance & Physics'
      : '效率时代落幕，中国十年换挡遇上全球财政主导与物理重估'
    : isTw
    ? '總量進入弱均衡，修復斜率取決於民生財政與制度錨'
    : isEn
    ? 'Weak Equilibrium Holds; Fiscal Pivot & Rules Drive Recovery'
    : '总量进入弱均衡，修复斜率取决于民生财政与制度锚';

  const regimeSubline = isTw
    ? `2026年12月${isMarketLive ? '實時聯動' : '校準基準'} · 黃金 ${goldShort} · 倫銅 ${copperK} · 美債 ${us10yStr} vs 中債 ${cn10yStr} · 近3月 ${improvingCount}/${totalChecked} 項改善`
    : isEn
    ? `Dec 2026 ${isMarketLive ? 'Live' : 'Baseline'} · Gold ${goldShort} · Copper ${copperK} · US ${us10yStr} vs CN ${cn10yStr} · ${improvingCount}/${totalChecked} improving`
    : `2026年12月${isMarketLive ? '实时联动' : '校准基准'} · 黄金 ${goldShort} · 伦铜 ${copperK} · 美债 ${us10yStr} vs 中债 ${cn10yStr} · 近3月 ${improvingCount}/${totalChecked} 项改善`;

  const executiveVerdict = isTw
    ? `2026年底的世界已告別亞當·斯密效率時代，轉入「安全優先＋財政主導＋物理硬約束」新體制。中國以約 26%–30% 全球製造份額與 2.80% 研發強度支撐供給端，卻直面 39.9%–40% 消費率、近 60% 房產財富重估與 15.9% 老齡化的十年窗口；破局唯一解是趁 r−g = ${fmtSigned(rgNow.rMinusG, 2, '點')} 將赤字直達民生社保、破除內捲並推動產能全球化出海。`
    : isEn
    ? `Dec 2026 exits the pure-efficiency era for security, fiscal dominance & physical bottlenecks. China commands ~26–30% of global manufacturing and 2.80% R&D yet faces ~39.9–40% consumption, ~60% housing wealth repair & a ~10Y aging window (65+ at 15.9%). The durable exit pairs negative r−g (${fmtSigned(rgNow.rMinusG, 2, 'pp')}) fiscal transfers to households, anti-involution reform & localized outbound FDI.`
    : `2026年底的世界已告别效率优先，步入“安全韧性＋财政主导＋物理硬约束”新体制。中国以约 26%–30% 制造份额与 2.80% 研发强度撑起供给端，却直面 39.9%–40% 消费占比、近 60% 房产财富重估与 15.9% 老龄化的十年窗口；唯一破局在于趁 r−g = ${fmtSigned(rgNow.rMinusG, 2, '点')} 将赤字直达民生社保、破除内卷并完成产能全球化出海。`;

  const anchors: PanoramaAnchorMetric[] = [
    {
      id: 'rg',
      label: isTw ? '利率 − 增速 (r−g)' : isEn ? 'Rate − Growth (r−g)' : '利率 − 增速 (r−g)',
      value: rgNow.rMinusG,
      decimals: 2,
      prefix: rgNow.rMinusG > 0 ? '+' : '',
      suffix: isEn ? 'pp' : '点',
      deltaText:
        debtDynamicsTone === 'favorable'
          ? isEn ? 'Conditional buffer' : '有条件缓冲窗口'
          : isEn ? 'Tightening math' : '滚动约束趋紧',
      deltaSign: signOf(-rgNow.rMinusG),
      note: isTw ? '跨期債務算術錨' : isEn ? 'Debt arithmetic' : '跨期债务算术锚',
      spark: makeSparkFromValues(rgHistSeries),
    },
    {
      id: 'scissors',
      label: isTw ? '出廠 − 核心物價' : isEn ? 'PPI − Core CPI' : '出厂 − 核心物价',
      value: ppiCoreWedge,
      decimals: 1,
      prefix: ppiCoreWedge > 0 ? '+' : '',
      suffix: isEn ? 'pp' : '点',
      deltaText: `${isEn ? 'PPI' : '出厂'} ${fmtSigned(vPpi, 1, '%')} · ${isEn ? 'Core' : '核心'} ${vCoreCpi.toFixed(1)}%`,
      deltaSign: signOf(ppiCoreWedge),
      note: isTw ? '定價權斷裂度' : isEn ? 'Pass-through gap' : '定价权断裂度',
      spark: makeSpark(ppiRow),
    },
    {
      id: 'm1_tsf',
      label: isTw ? '活期 − 總融資' : isEn ? 'M1 − Credit' : '活钱 − 总融资',
      value: creditActivationGap,
      decimals: 1,
      prefix: creditActivationGap > 0 ? '+' : '',
      suffix: isEn ? 'pp' : '点',
      deltaText: `${isEn ? 'M1' : '活期'} ${fmtSigned(vM1, 1, '%')} · ${isEn ? 'TSF' : '社融'} ${vTsf.toFixed(1)}%`,
      deltaSign: signOf(creditActivationGap),
      note: isTw ? '推繩子鈍化度' : isEn ? 'Velocity gauge' : '流动性沉淀度',
      spark: makeSpark(m1Row),
    },
    {
      id: 'exp',
      label: isTw ? '外貿出口增速' : isEn ? 'Exports YoY' : '外贸出口增速',
      value: vExp,
      decimals: 1,
      prefix: vExp > 0 ? '+' : '',
      suffix: '%',
      deltaText: `${fmtSigned(getRowDelta(exportsRow), 1, isEn ? 'pp' : '点')} · ${isEn ? 'Pct ' : '分位 '}${computePercentileRank(exportsRow)}%`,
      deltaSign: signOf(getRowDelta(exportsRow)),
      note: isTw ? '全球供應鏈巔峰' : isEn ? 'Global share peak' : '外部储蓄承接',
      spark: makeSpark(exportsRow),
    },
  ];

  // Forecast Fan Cones
  const stepLabels = isEn
    ? ['T-2', 'T-1', 'Now', '+1Q', '+2Q', '+3Q', '+4Q']
    : isTw
    ? ['T-2', 'T-1', '當前', '+1季', '+2季', '+3季', '+4季']
    : ['T-2', 'T-1', '当前', '+1季', '+2季', '+3季', '+4季'];

  const buildFan = (
    key: ForecastSeriesKey,
    label: string,
    unit: string,
    decimals: number,
    histOverride: [number, number] | null,
    histRow: MajorMacroRow | null,
    latest: number,
    target: number,
    mom: number,
    stepSigma: number,
    minBound: number,
    maxBound: number,
    thesis: string
  ): ForecastSeriesData => {
    const h2 = histOverride
      ? histOverride[0]
      : histRow
      ? getValAtOffset(histRow, 2, latest - mom * 0.4)
      : Number((latest - 2.4).toFixed(decimals));
    const h1 = histOverride
      ? histOverride[1]
      : histRow
      ? getValAtOffset(histRow, 1, latest - mom * 0.2)
      : Number((latest - 1.1).toFixed(decimals));
    const pts = [
      { stepLabel: stepLabels[0], isForecast: false, low: h2, base: h2, high: h2 },
      { stepLabel: stepLabels[1], isForecast: false, low: h1, base: h1, high: h1 },
      { stepLabel: stepLabels[2], isForecast: false, low: latest, base: latest, high: latest },
    ];
    for (let s = 1; s <= 4; s++) {
      const decay = Math.pow(0.7, s);
      const baseRaw = latest + (target - latest) * (1 - decay) + mom * 0.12 * decay;
      const base = Number(clamp(baseRaw, minBound, maxBound).toFixed(decimals));
      const band = stepSigma * Math.sqrt(s);
      pts.push({
        stepLabel: stepLabels[2 + s],
        isForecast: true,
        low: Number(clamp(base - band, minBound, maxBound).toFixed(decimals)),
        base,
        high: Number(clamp(base + band, minBound, maxBound).toFixed(decimals)),
      });
    }
    return { key, label, unit, decimals, points: pts, thesis };
  };

  const rgH2 = rgHistSeries[rgHistSeries.length - 3] ?? rgNow.rMinusG;
  const rgH1 = rgHistSeries[rgHistSeries.length - 2] ?? rgNow.rMinusG;

  const forecastSeries: Record<ForecastSeriesKey, ForecastSeriesData> = {
    composite: buildFan(
      'composite',
      isTw ? '綜合景氣' : isEn ? 'Composite' : '综合景气',
      '',
      0,
      null,
      null,
      compositeIndex,
      isSplitExpansion ? clamp(compositeIndex + 8, 45, 78) : clamp(compositeIndex + 5, 45, 82),
      compositeDelta3m * 0.5,
      5.2,
      18,
      96,
      isTw
        ? '扇形代表條件分佈而非保證路徑：能否上移取決於民生財政落地與 2027 年外部關稅博弈結果。'
        : isEn
        ? 'Conditional distribution, not destiny: upside hinges on household fiscal pivots and 2027 trade outcomes.'
        : '扇形代表条件分布而非线性保证：能否上移取决于民生财政直达与 2027 年美新国会博弈。'
    ),
    r_minus_g: buildFan(
      'r_minus_g',
      isTw ? '利率−增速' : isEn ? 'r − g' : '利率−增速',
      isEn ? 'pp' : '点',
      2,
      [rgH2, rgH1],
      null,
      rgNow.rMinusG,
      clamp(rgNow.rMinusG + 0.45, -6.5, 1.5),
      rgDelta1 * 0.35,
      0.55,
      -8.0,
      2.5,
      isTw
        ? `基準維持負值窗口，但美債 ${us10yStr} 與全球溢價重估意味著長端波動呈非對稱上跳風險。`
        : isEn
        ? `Negative base persists, though ${us10yStr} US yields & term premia create asymmetric upside risk.`
        : `基准维持负值窗口，但美债 ${us10yStr} 与全球期限溢价意味着 r−g 呈非对称上行尾部风险。`
    ),
    exports: buildFan(
      'exports',
      isTw ? '出口' : isEn ? 'Exports' : '出口',
      '%',
      1,
      null,
      exportsRow,
      vExp,
      11.5,
      getRow3mMomentum(exportsRow) * 0.4,
      4.5,
      -10,
      48,
      isTw
        ? '高基數＋2027 年關稅博弈拉闊不確定區間，出海本地化產能（FDI）是跨週期真正答案。'
        : isEn
        ? 'High bases & 2027 tariff debates widen the cone; localized outbound FDI is the durable bridge.'
        : '高基数与 2027 年关税博弈拓宽区间，本地化产能出海（FDI）才是穿越周期答案。'
    ),
    ppi: buildFan(
      'ppi',
      isTw ? '工業出廠價' : isEn ? 'PPI' : '出厂价',
      '%',
      1,
      null,
      ppiRow,
      vPpi,
      2.4,
      getRow3mMomentum(ppiRow) * 0.5,
      1.3,
      -5,
      10,
      isTw
        ? `倫銅（${copperK}）托住資源價格下沿，供應彈性調整則約束全面過熱。`
        : isEn
        ? `Copper (${copperK}) floors input prices while supply caps runaway surges.`
        : `伦铜（${copperK}）托住上游成本底线，供给弹性约束全面失控。`
    ),
    cpi: buildFan(
      'cpi',
      isTw ? '消費物價' : isEn ? 'CPI' : '消费物价',
      '%',
      1,
      null,
      cpiRow,
      vCpi,
      1.3,
      getRow3mMomentum(cpiRow) * 0.35,
      0.45,
      -1,
      3.5,
      isTw
        ? '短期通脹失控風險極低；核心考驗是擺脫貼零慣性、降低真實償債壓力。'
        : isEn
        ? 'Low overheating risk; the real challenge is lifting core off zero to ease Fisher real-debt drag.'
        : '短期无通胀失控风险；真正考验是摆脱贴零惯性、缓解费雪实际债务压力。'
    ),
    tsf: buildFan(
      'tsf',
      isTw ? '總融資' : isEn ? 'TSF Credit' : '总融资',
      '%',
      1,
      null,
      tsfRow,
      vTsf,
      7.7,
      getRow3mMomentum(tsfRow) * 0.4,
      0.45,
      5.5,
      10.5,
      isTw
        ? '政府債發行托住總量，私人信用是否真正重啟仍以活期資金活化差與住戶中長期貸款為準。'
        : isEn
        ? 'Sovereign issuance props TSF; authentic revival shows in M1 velocity & household mortgage demand.'
        : '政府债支撑总量平稳，真实私人信用重启仍以 M1 活化差与住户中长期贷款为准。'
    ),
    cn10y: buildFan(
      'cn10y',
      isTw ? '10年國債' : isEn ? '10Y Yield' : '10年国债',
      '%',
      2,
      null,
      cn10y,
      v10y,
      1.74,
      getRow3mMomentum(cn10y) * 0.5,
      0.16,
      1.15,
      2.6,
      isTw
        ? `${cn10yStr} 已充分計入謹慎預期，疊加美債 ${us10yStr} 牽引，超長端賠率顯著非對稱。`
        : isEn
        ? `At ${cn10yStr}, pessimism is priced while ${us10yStr} US yields pull externally — asymmetric long-end skew.`
        : `${cn10yStr} 计入极度谨慎预期，叠合美债 ${us10yStr} 牵引，超长端呈显著非对称风险。`
    ),
  };

  const upsideProb = Math.round(clamp(16 + (diffusionBreadth - 45) * 0.25 + (vExp > 15 ? 4 : 0), 12, 30));
  const tailProb = Math.round(clamp(22 + (vReDev < -18 ? 6 : 0) + (prodDemandGap > 3.5 ? 4 : 0) - (vExp > 15 ? 3 : 0), 16, 36));
  const baseProb = 100 - upsideProb - tailProb;

  const scenarios: PanoramaScenarioCard[] = [
    {
      id: 'base',
      title: isTw ? '基準情境 · 磨底換擋' : isEn ? 'Baseline · Grinding Transition' : '基准情境 · 磨底换挡',
      prob: baseProb,
      accentHex: '#D9B068',
      tag: isTw ? '主導路徑' : isEn ? 'Base Case' : '主导路径',
      targets: [
        { label: isEn ? 'r − g' : '利率−增速', value: `${fmtSigned(clamp(rgNow.rMinusG + 0.35, -5.5, 0.2), 1, isEn ? 'pp' : '点')}` },
        { label: isEn ? 'Core CPI' : '核心物价', value: '1.0%–1.3%' },
        { label: isEn ? 'TSF' : '总融资', value: '7.5%–7.9%' },
        { label: isEn ? '10Y Yield' : '10年国债', value: '1.55%–1.80%' },
      ],
      narrative: isTw
        ? '中央財政對衝地方收縮與 2027 年外需降溫，黃金與銅維持強勢，消費佔比緩步抬離底部但全面復甦仍需時間。'
        : isEn
        ? 'Central fiscal offsets local drag & softer exports; gold/copper hold strong while domestic consumption heals slowly.'
        : '中央财政对冲地方收缩与外需放缓，黄金铜铝坚挺，消费占比缓步抬离底部，全面反弹尚待催化。',
      trigger: isTw ? '政策漸進落地、美關稅溫和加碼，PMI 圍繞 50 拉鋸。' : isEn ? 'Gradual policy delivery; PMI hovers near 50.' : '政策延续渐进节奏，关税博弈温和拉锯，PMI 在 50 附近波动。',
    },
    {
      id: 'upside',
      title: isTw ? '破局情境 · 民生＋出海共振' : isEn ? 'Upside · Fiscal & FDI Lift' : '破局情境 · 民生＋出海共振',
      prob: upsideProb,
      accentHex: '#2EB89A',
      tag: isTw ? '制度期權' : isEn ? 'Regime Lift' : '制度期权',
      targets: [
        { label: isEn ? 'r − g' : '利率−增速', value: `${fmtSigned(clamp(rgNow.rMinusG - 0.6, -6.5, -1.0), 1, isEn ? 'pp' : '点')}` },
        { label: isEn ? 'Core CPI' : '核心物价', value: '1.4%–1.8%' },
        { label: isEn ? 'M1−TSF' : '活化差', value: isEn ? '≥ +0.5pp' : '≥ +0.5点' },
        { label: isEn ? '10Y Yield' : '10年国债', value: '1.90%–2.20%' },
      ],
      narrative: isTw
        ? '財政大規模直達育兒養老市民化、反內捲法治錨確立，加上出海產能贏得全球利潤回流，解鎖十年高質量躍遷。'
        : isEn
        ? 'Decisive fiscal transfers, anti-involution laws & profitable global FDI unlock consumption & productivity above aging drag.'
        : '财政直达社保育儿市民化、破除内卷与法治锚定落地，叠加出海盈利回流，解锁十年高质量发展窗口。',
      trigger: isTw ? '核心物價穩過 1.3%、70 城二手房止穩、活期跑贏社融。' : isEn ? 'Core > 1.3%, 70-city resale floor, M1 > TSF.' : '核心物价站稳 1.3%、70城二手房止稳、活期持续跑赢社融。',
    },
    {
      id: 'tail',
      title: isTw ? '尾部情境 · 外生斷崖 × 滯後' : isEn ? 'Downside · Tariff Cliff × Lag' : '尾部情境 · 断崖冲击 × 滞后',
      prob: tailProb,
      accentHex: '#E16582',
      tag: isTw ? '重點防範' : isEn ? 'Tail Risk' : '重点防范',
      targets: [
        { label: isEn ? 'Job Slack' : '失业偏离', value: isEn ? '+0.4~0.8pp' : '+0.4~0.8点' },
        { label: isEn ? 'Core CPI' : '核心物价', value: '0.1%–0.5%' },
        { label: isEn ? 'TSF' : '总融资', value: '6.4%–6.9%' },
        { label: isEn ? '10Y Yield' : '10年国债', value: '1.25%–1.45%' },
      ],
      narrative: isTw
        ? '美歐同步封堵轉口壓垮順差緩衝，疊加國內應對遲疑與費雪債務通縮慣性，演變為跨年度資產負債表收縮。'
        : isEn
        ? 'Coordinated tariff curbs choke surpluses while delayed repair lets Fisher real-debt drag linger.'
        : '若美欧协同封堵转口压垮顺差缓冲，叠加国内应对滞后与费雪通缩惯性，引发跨年度资产负债表收缩。',
      trigger: isTw ? '出口跌破 +5% 且 PMI 連兩月破 48。' : isEn ? 'Exports < +5% and PMI < 48 for two months.' : '出口跌破 +5%，同时制造业景气连续两月跌破 48。',
    },
  ];

  // Policy levers
  const policyLevers: PanoramaPolicyLever[] = [
    {
      id: 'fiscal',
      domain: isTw ? '財政直達民生' : isEn ? 'Fiscal to People' : '财政直达民生',
      channel: isTw ? '主導' : isEn ? 'Lead' : '主导',
      urgency: Math.round(clamp(88 + (vFai < -3 ? 6 : 0), 55, 96)),
      stance: isTw ? '社保育兒養老＋市民化' : isEn ? 'Pensions, Kids & Urbanize' : '社保养老育儿＋市民化',
      tools: isTw ? '廣義赤字擴容 · 特別國債直達 · 清償企業欠款' : isEn ? 'Transfers, urban hukou, pay arrears' : '特别国债直达 · 市民化 · 清欠',
      lagText: isTw ? '時滯 2–3 季' : isEn ? '2–3Q lag' : '时滞 2–3 季',
      multiplierTag: `${isEn ? 'Lift' : '乘数'} ${multDisplay}`,
      tradeoff: isTw ? '代價：須接受短期顯性赤字上升並壓減低效基建' : isEn ? 'Cost: higher headline deficits & cutting vanity works' : '代价：接受短期显性赤字抬升并压减低效工程',
      detail: isTw
        ? `在 r−g = ${fmtSigned(rgNow.rMinusG, 2, '點')} 窗口內，由中央替居民與地方加槓桿是修復 39%–40% 消費佔比與破局「推繩子」的核心抓手。`
        : isEn
        ? `With r−g at ${fmtSigned(rgNow.rMinusG, 2, 'pp')}, central deficits lifting households & clearing arrears break pushing-on-a-string dynamics.`
        : `在 r−g = ${fmtSigned(rgNow.rMinusG, 2, '点')} 窗口内，中央替居民与地方加杠杆是提振 39%–40% 消费占比、打破推绳子的核心抓手。`,
    },
    {
      id: 'monetary',
      domain: isTw ? '貨幣與久期穩定' : isEn ? 'Monetary & Banks' : '货币与久期稳定',
      channel: isTw ? '護航' : isEn ? 'Backstop' : '护航',
      urgency: Math.round(clamp(74 - (v10y - 1.3) * 15, 45, 90)),
      stance: isTw ? '平穩曲線 · 顧息差' : isEn ? 'Guard Floor & NIM' : '平稳曲线 · 护息差',
      tools: isTw ? `協同發債 · 銀行補資本 · 應對 ${us10yStr} 美債利差` : isEn ? 'Curve ops, bank capital, FX anchor' : '国债协同 · 银行补资本 · 稳汇率',
      lagText: isTw ? '時滯 1–2 季' : isEn ? '1–2Q lag' : '时滞 1–2 季',
      multiplierTag: creditActivationGap < -1 ? (isEn ? 'Muted solo' : '单用钝化') : (isEn ? 'Active' : '传导有效'),
      tradeoff: isTw ? '代價：過度壓低名義息傷及儲蓄家庭收入與利差' : isEn ? 'Cost: ultra-low yields hurt savers & FX spread' : '代价：单边大幅降息伤及储蓄收益、息差与利差',
      detail: isTw
        ? `${cn10yStr} 已驗證單靠貨幣難破通縮；核心在於穩住融資預期、補充銀行資本緩衝並防範長債反轉衝擊。`
        : isEn
        ? `${cn10yStr} yields prove money alone stalls; focus shifts to bank buffers, curve stability & managing the ${us10yStr} US gap.`
        : `${cn10yStr} 利率证明货币难以独挑大梁；重心应转向协同发债、守护银行资本缓冲与防范长债反转。`,
    },
    {
      id: 'property',
      domain: isTw ? '地產與隱債出清' : isEn ? 'Debt & Housing' : '地产与隐债出清',
      channel: isTw ? '止血' : isEn ? 'Resolve' : '止血',
      urgency: Math.round(clamp(84 + (vReDev < -15 ? 10 : 0), 55, 96)),
      stance: isTw ? '穩住 60% 財富錨' : isEn ? 'Floor 60% Wealth' : '稳住60%财富锚',
      tools: isTw ? '低息國債置換 · 市場化收儲 · 降按揭負擔' : isEn ? 'Debt swaps, buyouts, mortgage relief' : '低息置换 · 市场化收储 · 减房贷',
      lagText: isTw ? '時滯 3–4 季' : isEn ? '3–4Q lag' : '时滞 3–4 季',
      multiplierTag: `${isEn ? 'Erosion' : '损耗'} ${scarringIndex}/100`,
      tradeoff: isTw ? '代價：明確權責邊界，嚴防救市異化為道德風險' : isEn ? 'Cost: strict burden-sharing vs moral hazard' : '代价：划清权责，严防道德风险',
      detail: isTw
        ? '70 城二手房價一日不止穩，家庭淨值感與抵押信用便難完全修復；早確認損失總成本遠低於長期拖延。'
        : isEn
        ? 'Until 70-city resale prices floor, family equity & collateral lag; prompt loss recognition cuts total cost.'
        : '70城二手房一日未止稳，家庭净值与抵押信用便难修复；及时确认分摊损失远优于漫长拖延。',
    },
    {
      id: 'industrial',
      domain: isTw ? '破內捲與出海賦能' : isEn ? 'Anti-Involution & FDI' : '破内卷与出海赋能',
      channel: isTw ? '治本' : isEn ? 'Long Run' : '治本',
      urgency: 80,
      stance: isTw ? '保研發 · 推全球化' : isEn ? 'R&D & Global Hubs' : '保研发 · 推全球化',
      tools: isTw ? '遏制價格戰 · 產能本地化出海 · 人民幣區域化' : isEn ? 'End excess subsidies, FDI, RMB hub' : '遏制价格战 · 本地化出海 · 人民币区域化',
      lagText: isTw ? '週期 2–5 年以上' : isEn ? '2–5Y+' : '周期 2–5 年以上',
      multiplierTag: isTw ? '搶十年窗口' : isEn ? '10Y window' : '抢十年窗口',
      tradeoff: isTw ? '代價：短期承受低效產能淘汰與本地化轉移摩擦' : isEn ? 'Cost: near-term exits & relocation friction' : '代价：短期承受低效产能出清与转型摩擦',
      detail: isTw
        ? '趁 65+ 全面邁向深度老齡化前，以 2.80% 研發強度＋全球 FDI 樞紐＋公平法治將製造優勢轉化為持續的 TFP 躍升。'
        : isEn
        ? 'Convert 2.80% R&D & global FDI hubs into lasting TFP gains before rapid aging closes the ~10Y window.'
        : '抢抓老龄化加速前的十年窗口，以 2.80% 研发强度与全球 FDI 枢纽将制造优势沉淀为持久 TFP 增长。',
    },
  ];

  // Institutional cross-asset strategies
  const strategies: PanoramaStrategyCard[] = [
    {
      id: 'equity',
      assetClass: isTw ? '權益資產' : isEn ? 'Equities' : '权益资产',
      pricingLens: isTw ? '出海定價權 + 類債高股息' : isEn ? 'Global moat + cash floor' : '全球定价权 + 类债现金流',
      stanceLabel: isTw ? '鮮明啞鈴配置' : isEn ? 'Sharp Barbell' : '鲜明哑铃配置',
      stanceSign: 1,
      conviction: isTw ? '中高' : isEn ? 'Med-High' : '中高',
      actionTitle: isTw ? '全球供應鏈出海龍頭 + 低槓桿高分紅底倉' : isEn ? 'Global Supply Leaders + Dividend Anchors' : '全球供应链出海龙头 + 低杠杆高分红',
      expression: isTw ? '電網/算力/新能源出海 · 公用事業自由現金流' : isEn ? 'Grid/AI/EV leaders · cash-cow utilities' : '电网/算力/出海龙头 · 高股息现金牛',
      detail: isTw
        ? '規避夾在「倫銅高價＋國內內捲」的中游同質股；兼顧全球 FDI 擴張紅利與抗通縮穩定現金流。'
        : isEn
        ? 'Avoid midstream price-takers; pair outbound FDI winners with disinflation-resilient dividends.'
        : '规避受“铜价高位＋国内内卷”双杀的同质中游；兼顾全球化出海红利与类债自由现金流。',
      invalidation: isTw ? '證偽：10Y 急升破 2.15% 或海外全面封鎖轉口與 FDI。' : isEn ? 'Invalidate: 10Y > 2.15% or sweeping FDI bans.' : '证伪：10Y 急升破 2.15%，或海外实质封锁出海与转口。',
    },
    {
      id: 'rates',
      assetClass: isTw ? '利率與信用債' : isEn ? 'Fixed Income' : '利率与信用债',
      pricingLens: isTw ? `${cn10yStr} 擁擠賠率 + 美債 ${us10yStr}` : isEn ? `${cn10yStr} skew vs ${us10yStr} US` : '低息拥挤度 + 跨洋牵引',
      stanceLabel: isTw ? '中短端票息防守' : isEn ? 'Defend with Belly' : '中短端票息防守',
      stanceSign: 0,
      conviction: isTw ? '高' : isEn ? 'High' : '高',
      actionTitle: isTw ? '嚴控超長久期擁擠，偏重 3–5 年高等級' : isEn ? 'Cap Long Duration; Favor 3–5Y IG' : '严控超长久期风险，聚焦 3–5 年',
      expression: isTw ? '中短端高等級債 · 供給衝擊時分批承接' : isEn ? 'Short-belly IG · buy supply spikes' : '中短端高等级信用 · 回调分批承接',
      detail: isTw
        ? `中債 ${cn10yStr} 已充分計入謹慎預期，疊加美債 ${us10yStr} 與國內財政加碼潛力，超長端面臨顯著非對稱回撤風險。`
        : isEn
        ? `At ${cn10yStr} beside ${us10yStr} US yields, ultra-long bonds offer thin cushion against fiscal acceleration.`
        : `在 ${cn10yStr} 拥挤水位叠合美债 ${us10yStr} 牵引，超长端对财政加码或预期反转几乎缺乏安全垫。`,
      invalidation: isTw ? '證偽：外生斷崖致 PMI 連兩月破 48 並觸發緊急寬鬆。' : isEn ? 'Invalidate: shock pushes PMI < 48 forcing deep cuts.' : '证伪：外生断崖令 PMI 连续两月破 48 迫使应急降息。',
    },
    {
      id: 'commodities',
      assetClass: isTw ? '黃金與物理硬資產' : isEn ? 'Gold & Metals' : '黄金与物理硬资产',
      pricingLens: isTw ? '財政主導對衝 + 算力物理約束' : isEn ? 'Fiscal hedge + AI physics' : '财政主导对冲 + 算力约束',
      stanceLabel: ppiCoreWedge > 2 ? (isTw ? '戰略核心配置' : isEn ? 'Core Strategic' : '战略核心配置') : (isTw ? '區間均衡' : isEn ? 'Neutral Range' : '区间均衡'),
      stanceSign: ppiCoreWedge > 2 ? 1 : 0,
      conviction: isTw ? '高' : isEn ? 'High' : '高',
      actionTitle: isTw
        ? `黃金（${goldShort}）對衝主權信用 · 倫銅（${copperK}）承接電網算力`
        : isEn
        ? `Gold (${goldShort}) Hedge · Copper (${copperK}) for Grids`
        : `黄金(${goldShort})对冲主权信用 · 伦铜(${copperK})承接电网算力`,
      expression: isTw ? '黃金底倉 + 銅/鋰/銀物理約束資產' : isEn ? 'Core gold + copper/lithium/silver' : '黄金核心底仓 + 铜锂银物理硬约束资产',
      detail: isTw
        ? '全球央行降依賴撐起黃金長邏輯；沒有無限電力與金屬就沒有無限算力，倫銅高位印證物理硬資產重估。'
        : isEn
        ? 'Reserve diversification backs gold while grid & AI compute buildouts anchor copper, lithium & silver.'
        : '主权央行分散储备撑起黄金长逻辑；AI 算力撞上电网金属硬约束，伦铜高位印证硬资产重估。',
      invalidation: isTw ? '證偽：主要經濟體大幅削減財政赤字並啟動超預期緊縮。' : isEn ? 'Invalidate: sharp global fiscal austerity & tightening.' : '证伪：主要经济体同步大幅削赤并超预期收紧。',
    },
    {
      id: 'fx_cash',
      assetClass: isTw ? '匯率與機動頭寸' : isEn ? 'FX & Optionality' : '汇率与机动头寸',
      pricingLens: isTw ? `${us10yStr} vs ${cn10yStr} 利差拉扯` : isEn ? `${us10yStr} vs ${cn10yStr} pull` : '跨洋利差撕扯 + 期权价值',
      stanceLabel: isTw ? '對衝波動 · 留餘量' : isEn ? 'Hedge & Preserve' : '对冲波动 · 留期权',
      stanceSign: 0,
      conviction: isTw ? '高' : isEn ? 'High' : '高',
      actionTitle: isTw ? '順勢關注人民幣區域化，保留 15%–20% 機動現金' : isEn ? 'Hedge FX; Keep 15–20% Dry Powder' : '纪律对冲利差波动，保有 15%–20% 机动头寸',
      expression: isTw ? '分批鎖定外幣敞口 · 杜絕脆性高槓桿' : isEn ? 'Stagger FX hedges · zero fragile leverage' : '外币敞口分批锁定 · 远离脆弱高杠杆',
      detail: isTw
        ? '2027 美國第 120 屆國會債務上限與關稅博弈勢必放大雙向波動；流動性本質上是對清晰拐點的看漲期權。'
        : isEn
        ? '2027 US debt-ceiling & tariff clashes amplify swings; dry powder acts as a call option on clarity.'
        : '2027 年美国国会债务与关税博弈势必放大汇率双向波动；高流动性现金是面向明朗拐点的看涨期权。',
      invalidation: isTw ? '證偽：跨洋利差大幅收窄且全球貿易摩擦系統性緩和。' : isEn ? 'Invalidate: rate spread narrows & trade friction eases.' : '证伪：跨洋利差骤然收窄且关税摩擦系统性降温。',
    },
  ];

  const watchlist: PanoramaWatchItem[] = [
    {
      id: 'w_pmi',
      metric: isTw
        ? '製造業景氣 (官方 / RatingDog)'
        : isEn
        ? 'PMI (Official / RatingDog)'
        : '制造业PMI (官方/RatingDog)',
      current: `${vPmi.toFixed(1)}`,
      threshold: isEn ? '≥ 50.5 (2m)' : '≥ 50.5 (连2月)',
      signalMeaning: isTw
        ? '留意 RatingDog 中小企景氣同步改善（標普全球編製）'
        : isEn
        ? 'Verify S&P Global RatingDog SME PMI convergence'
        : '关注 RatingDog 中小企景气同步走强（标普全球编制）',
    },
    {
      id: 'w_m1',
      metric: isTw ? '活期 − 總融資' : isEn ? 'M1 − Credit' : '活钱 − 总融资',
      current: fmtSigned(creditActivationGap, 1, isEn ? 'pp' : '点'),
      threshold: isEn ? '≥ 0.0 pp' : '≥ 0.0 点',
      signalMeaning: isTw ? `確認走出 ${cn10yStr} 貨幣推繩子困局` : isEn ? 'Exits pushing-on-a-string phase' : `确认走出 ${cn10yStr} 货币推绳子钝化`,
    },
    {
      id: 'w_core',
      metric: isTw ? '核心消費物價' : isEn ? 'Core CPI' : '核心消费物价',
      current: `${vCoreCpi.toFixed(1)}%`,
      threshold: '≥ 1.2%',
      signalMeaning: isTw ? '標誌內捲緩解、費雪慣性解除' : isEn ? 'Price wars ease; real-debt drag falls' : '标志内卷缓解、费雪惯性解除',
    },
    {
      id: 'w_sales',
      metric: isTw ? '商品房與 70城二手' : isEn ? 'Home Sales & Resale' : '商品房与70城二手',
      current: fmtSigned(vHomeSales, 1, '%'),
      threshold: '≥ -5.0%',
      signalMeaning: isTw ? '確認 60% 居民財富錨止跌見底' : isEn ? '60% family-wealth anchor floors' : '确认 60% 居民财富锚企稳见底',
    },
  ];

  const knownUnknowns = isTw
    ? [
        '盧卡斯批判帶來的參數漂移：建構於「地產單邊上漲與斯密效率時代」的消費投資彈性，無法機械代入當下安全優先新體制。',
        '廣義隱性負債邊界模糊：地方平台隱債、15.9% 老齡化養老缺口與金融機構潛在損失，壓縮真實財政空間低於帳面顯性數字。',
        `自然實際利率（r*）不可觀測：無法精確區分眼下 ${cn10yStr} 低息有多少源自暫時避險，多少反映老齡化永久下移。`,
        'AI 資本開支 ROI 與勞動份額過渡期未定：技術紅利終將擴散，但陣痛持續三年還是十年將深刻左右消費與社會穩定。',
        '2027 年美國第 120 屆國會與轉口圍堵具非線性突變性：歷史關稅彈性無法線性預測結盟式壁壘與全球供給鏈重構斷崖。',
      ]
    : isEn
    ? [
        'Lucas Critique drift: elasticities built on rising housing & pure-efficiency decades break in today’s security-first regime.',
        'Opaque broad liabilities: local debts, 15.9% aging pension claims & bank losses shrink true fiscal room below headline numbers.',
        `Unobservable neutral rate (r*): decomposing ${cn10yStr} yields between temporary caution and aging-driven secular shift remains impossible.`,
        'AI ROI & labor transition lag: whether displacement lasts 3 or 10 years reshapes wages, politics & household demand.',
        'Nonlinear 2027 120th US Congress & tariff retaliation: past elasticities cannot price bloc-level barriers or transshipment blocks.',
      ]
    : [
        '卢卡斯批判参数失效：建立在“地产单边上行与效率时代”的消费与投资弹性，无法机械套用至当前安全优先新体制。',
        '广义隐性负债边界模糊：地方平台隐债、15.9% 老龄化养老缺口与潜在金融损失，使有效财政空间低于账面显性数字。',
        `自然实际利率（r*）不可观测：无法精确区分 ${cn10yStr} 低息中多少源于短期避险，多少源于老龄化导致的永久下移。`,
        'AI ROI 清算与就业替代周期未定：生产率红利终将扩散，但过渡阵痛究竟持续三年还是十年，深刻决定中期消费与预期。',
        '2027 美国第120届国会与转口博弈非线性突变：传统关税弹性无法捕捉阵营化壁垒与跨国供应链重塑引发的断崖风险。',
      ];

  const keyRiskLine = isTw
    ? '核心風險：2027 美第120屆國會關稅與轉口博弈 · 十年老齡窗口 · 費雪債務通縮慣性 · 全球財政主導溢價衝擊'
    : isEn
    ? 'Key Risks: 2027 US tariff/reroute clash · 10Y aging window · Fisher real-debt drag · Fiscal-dominance yield shocks'
    : '核心风险：2027 美第120届国会关税博弈 · 十年老龄窗口 · 费雪通缩惯性 · 全球财政主导溢价冲击';

  const dataQualityBadge = isMarketLive
    ? isTw ? '實時聯動：國債·黃金·倫銅·宏觀矩陣' : isEn ? 'Live Sync · Yields · Gold · Copper' : '实时联动：国债·黄金·伦铜·宏观矩阵'
    : isTw ? '離線校準：2026年12月基準' : isEn ? 'Baseline · Dec 2026 Verified' : '校准基准：2026年12月核验';

  const blanchard: MacroMastersSnapshot = {
    rMinusG: rgNow.rMinusG,
    rSafe: rgNow.rSafe,
    gRealProxy: rgNow.gReal,
    gNomProxy: rgNow.gNom,
    piExpected: rgNow.piExp,
    uStar,
    uGap,
    yGap,
    piGap,
    isShift,
    lmStance,
    pcRegimeLabel,
    pcRegimeNote,
    fiscalMultiplierRange: multDisplay,
    fiscalMultiplierLabel,
    fiscalSpaceLabel,
    debtDynamicsTone,
    scarringIndex,
    scarringLabel,
    okunNote,
    equationStrip,
    chinaDualNarrative,
    missingDataPillars,
    accountingFlow,
    accountingHeadline,
    usChinaTodayHeadline,
    usChinaMatrix,
    usChinaFuture,
    worldEraShiftLine,
    worldSignals,
    worldDivisions,
    householdPlaybook,
    shocks,
    dominantShockHeadline,
    knownUnknowns,
    twoFacts,
    centralTradeoff,
    macroTempScore,
    microTempScore,
    macroMicroGap,
    macroMicroLabel,
    macroMicroNote,
    fiscalCompositionNote,
    microAgents,
    microCleavages,
    multiHorizon,
    regimeRisks,
    beyondDataForces,
    credibilityPillars,
    credibilityHeadline,
  };

  return {
    latestPeriodLabel,
    regimeTag,
    cycleQuadrant,
    cycleQuadrantLabel,
    regimeHeadline,
    regimeSubline,
    executiveVerdict,
    compositeIndex,
    compositeDelta3m,
    diffusionBreadth,
    growthMomentum,
    inflationPressure,
    liquidityEase,
    externalStrength,
    ppiCpiScissors,
    realYield10y,
    termSpreadBps,
    prodDemandGap,
    creditActivationGap,
    privateCapexGap,
    strongestDriver,
    primaryDrag,
    blanchard,
    anchors,
    sectors,
    faiEngines,
    spreads,
    cycleTrail,
    transmissions,
    forecastSeries,
    scenarios,
    policyLevers,
    strategies,
    watchlist,
    keyRiskLine,
    dataQualityBadge,
    liveUs10y: vUs10y,
    liveCn10y: v10y,
    liveGoldUsdOz: vGold,
    liveCopperUsdTon: vCopper,
    liveUsCnSpreadBps,
    liveSyncedAt: liveBenchmarks?.fetchedAt ?? null,
    isMarketLive,
  };
}
