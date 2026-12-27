import { MajorMacroMatrixDataset, MajorMacroRow } from './financeService';
import { Language } from '../types/calendar';

export interface PanoramaSectorScore {
  id: string;
  label: string;
  score: number; // 0..100 normalized position across observed window
  momentum3m: number; // delta over last 3 periods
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
  spark: number[]; // recent trailing normalized values 0..1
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
  growthX: number; // -1..1 (centered around trend)
  inflationY: number; // -1..1 (centered around neutral)
  isLatest: boolean;
}

export interface PanoramaTransmissionLink {
  id: string;
  fromLabel: string;
  fromVal: string;
  toLabel: string;
  toVal: string;
  status: 'flowing' | 'blocked' | 'diverging';
  statusLabel: string;
  spreadText: string;
  mechanism: string;
  watchTrigger: string;
}

export type ForecastSeriesKey = 'composite' | 'exports' | 'ppi' | 'cpi' | 'tsf' | 'cn10y';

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
  prob: number; // sums to 100
  accentHex: string;
  tag: string;
  targets: Array<{ label: string; value: string }>;
  narrative: string;
  trigger: string;
}

export interface PanoramaPolicyLever {
  id: string;
  domain: string;
  urgency: number; // 0..100
  stance: string;
  tools: string;
  lagText: string;
  detail: string;
}

export interface PanoramaStrategyCard {
  id: string;
  assetClass: string;
  stanceLabel: string;
  stanceSign: 1 | 0 | -1;
  conviction: string; // 高 / 中高 / 中性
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

export interface MacroPanoramaReport {
  latestPeriodLabel: string;
  regimeTag: string;
  cycleQuadrant: 'recovery' | 'overheat' | 'stagflation' | 'slowdown';
  cycleQuadrantLabel: string;
  regimeHeadline: string;
  regimeSubline: string;
  executiveVerdict: string;
  compositeIndex: number; // 0..100
  compositeDelta3m: number; // signed momentum
  diffusionBreadth: number; // 0..100 (% of monitored series improving)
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
}

function findRow(dataset: MajorMacroMatrixDataset, rowId: string): MajorMacroRow | null {
  for (const g of dataset.groups) {
    const hit = g.rows.find((r) => r.id === rowId);
    if (hit) return hit;
  }
  return null;
}

function getLatestVal(row: MajorMacroRow | null, fallback: number): number {
  if (!row) return fallback;
  for (let i = row.values.length - 1; i >= 0; i--) {
    const v = row.values[i];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return fallback;
}

function getNumericSeries(row: MajorMacroRow | null): number[] {
  if (!row) return [];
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
  language: Language
): MacroPanoramaReport {
  const isTw = language === 'zh-TW';
  const isEn = !isTw && language !== 'zh-CN';

  // Read all 19 live macro rows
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
  const v10y = getLatestVal(cn10y, 1.58);

  // Structural econometric spreads (Chief Economist signature metrics)
  const ppiCpiScissors = Number((vPpi - vCpi).toFixed(1));
  const realYield10y = Number((v10y - vCoreCpi).toFixed(2));
  const termSpreadBps = Math.round((v10y - v1y) * 100);
  const prodDemandGap = Number((vInd - vRetail).toFixed(1));
  const creditActivationGap = Number((vM1 - vTsf).toFixed(1));
  const privateCapexGap = Number((vPrivInv - vFai).toFixed(1));
  const tradeSpread = Number((vExp - vImp).toFixed(1));

  // Period metadata
  const latestCol =
    dataset.columns[dataset.highlightColIndex] ||
    dataset.columns[dataset.columns.length - 1] ||
    '';
  const latestYear = dataset.yearGroups[dataset.yearGroups.length - 1]?.year || '';
  const latestPeriodLabel = `${latestYear}${latestCol}`.trim() || (isEn ? 'Latest' : '最新一期');

  // Breadth Diffusion Index across 12 directional cyclical indicators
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

  // 8-Sector normalized scores with true percentile & 3M momentum
  const sectors: PanoramaSectorScore[] = [
    {
      id: 'prod_emp',
      label: isTw ? '生產就業' : isEn ? 'Production' : '生产就业',
      score: Math.round(
        (normalizeRowScore(indVa, 52) + normalizeRowScore(mfgPmi, 48) + normalizeRowScore(unemp, 62)) / 3
      ),
      momentum3m: Number(((getRow3mMomentum(indVa) + getRow3mMomentum(mfgPmi) * 2) / 3).toFixed(2)),
      latestDisplay: `${isEn ? 'Ind' : '工增'} ${fmtSigned(vInd, 1, '%')} · PMI ${vPmi.toFixed(1)}`,
      deltaText: fmtSigned(getRowDelta(indVa), 1, 'pp'),
      deltaSign: signOf(getRowDelta(indVa)),
      percentileText: `${isEn ? 'P' : '分位 '}${Math.round(
        (computePercentileRank(indVa) + computePercentileRank(mfgPmi)) / 2
      )}`,
      summary:
        vInd >= 4.5 && vUnemp <= 5.2
          ? isEn
            ? `Industrial output holds firm despite PMI ${vPmi.toFixed(1)} hovering near neutral; employment (${vUnemp.toFixed(1)}%) buffers household tail risk.`
            : isTw
            ? `工增維持 ${fmtSigned(vInd, 1, '%')} 韌性，失業率 ${vUnemp.toFixed(1)}% 相對平穩，但 PMI（${vPmi.toFixed(1)}）仍在榮枯線下方拉鋸。`
            : `工增维持 ${fmtSigned(vInd, 1, '%')} 韧性，失业率 ${vUnemp.toFixed(1)}% 相对平稳，但 PMI（${vPmi.toFixed(1)}）仍在荣枯线下方拉锯。`
          : isEn
          ? 'Production pace moderating near trend while labor market absorbs structural reallocation.'
          : isTw
          ? '生產端擴張邊際趨緩，結構性就業壓力與訂單接續力需密切追蹤。'
          : '生产端扩张边际趋缓，结构性就业压力与订单接续力需密切追踪。',
      accentHex: '#D97757',
    },
    {
      id: 'consumption',
      label: isTw ? '社會消費' : isEn ? 'Consumption' : '社会消费',
      score: normalizeRowScore(retail, 42),
      momentum3m: getRow3mMomentum(retail),
      latestDisplay: `${isEn ? 'Retail' : '社零'} ${fmtSigned(vRetail, 1, '%')}`,
      deltaText: fmtSigned(getRowDelta(retail), 1, 'pp'),
      deltaSign: signOf(getRowDelta(retail)),
      percentileText: `${isEn ? 'P' : '分位 '}${computePercentileRank(retail)}`,
      summary:
        vRetail < 2
          ? isEn
            ? `Retail trails output by ${prodDemandGap.toFixed(1)}pp; precautionary saving dominates until wealth effect & income expectations recover.`
            : isTw
            ? `社零落後工增 ${prodDemandGap.toFixed(1)}pp，預防性儲蓄傾向仍強，服務與商品消費分化顯著。`
            : `社零落后工增 ${prodDemandGap.toFixed(1)}pp，预防性储蓄倾向仍强，服务与商品消费分化显著。`
          : isEn
          ? 'Household demand regaining traction alongside improving labor income expectations.'
          : isTw
          ? '居民消費斜率溫和改善，內需內生動能開始修復。'
          : '居民消费斜率温和改善，内需内生动能开始修复。',
      accentHex: '#E16582',
    },
    {
      id: 'investment',
      label: isTw ? '固定投資' : isEn ? 'Investment' : '固定投资',
      score: Math.round(
        (normalizeRowScore(fai, 24) +
          normalizeRowScore(privInv, 20) +
          normalizeRowScore(mfgInv, 40) +
          normalizeRowScore(infraInv, 56)) /
          4
      ),
      momentum3m: getRow3mMomentum(fai),
      latestDisplay: `${isEn ? 'FAI' : '固投'} ${fmtSigned(vFai, 1, '%')} · ${isEn ? 'Priv' : '民间'} ${fmtSigned(vPrivInv, 1, '%')}`,
      deltaText: fmtSigned(getRowDelta(fai), 1, 'pp'),
      deltaSign: signOf(getRowDelta(fai)),
      percentileText: `${isEn ? 'P' : '分位 '}${computePercentileRank(fai)}`,
      summary:
        vFai < 0
          ? isEn
            ? `Capex relies on fiscal infra (${fmtSigned(vInfraInv, 1, '%')}); private-minus-headline gap at ${privateCapexGap.toFixed(1)}pp signals weak risk appetite.`
            : isTw
            ? `固投高度依賴基建託底（${fmtSigned(vInfraInv, 1, '%')}），民間投資較廣義固投低 ${Math.abs(privateCapexGap).toFixed(1)}pp，企業資本開支仍偏審慎。`
            : `固投高度依赖基建托底（${fmtSigned(vInfraInv, 1, '%')}），民间投资较广义固投低 ${Math.abs(privateCapexGap).toFixed(1)}pp，企业扩产意愿偏审慎。`
          : isEn
          ? 'Manufacturing & infrastructure investment anchor capital formation.'
          : isTw
          ? '製造業升級與基建形成支撐，投資動能趨穩回升。'
          : '制造业升级与基建形成支撑，投资动能趋稳回升。',
      accentHex: '#4E97D8',
    },
    {
      id: 'trade',
      label: isTw ? '外貿景氣' : isEn ? 'Trade' : '外贸景气',
      score: Math.round((normalizeRowScore(exportsRow, 88) + normalizeRowScore(importsRow, 90)) / 2),
      momentum3m: Number(((getRow3mMomentum(exportsRow) + getRow3mMomentum(importsRow)) / 2).toFixed(2)),
      latestDisplay: `${isEn ? 'Exp' : '出口'} ${fmtSigned(vExp, 1, '%')} · ${isEn ? 'Imp' : '进口'} ${fmtSigned(vImp, 1, '%')}`,
      deltaText: fmtSigned(getRowDelta(exportsRow), 1, 'pp'),
      deltaSign: signOf(getRowDelta(exportsRow)),
      percentileText: `${isEn ? 'P' : '分位 '}${computePercentileRank(exportsRow)}`,
      summary:
        vExp > 10
          ? isEn
            ? `Dual surge in exports & imports reflects global restocking + AI/tech capex cycle; watch base-effect normalization over +2Q.`
            : isTw
            ? `進出口強勢共振印證全球補庫與科技資本開支週期，外貿已成為對沖地產下行的核心引擎，但需前瞻高基數斜率。`
            : `进出口强势共振印证全球补库与科技资本开支周期，外贸已成为对冲地产下行的核心引擎，但需前瞻高基数斜率。`
          : isEn
          ? 'External demand steady, providing a balanced cushion to manufacturing utilization.'
          : isTw
          ? '外需整體平穩，為製造業產能利用率提供穩定支撐。'
          : '外需整体平稳，为制造业产能利用率提供稳定支撑。',
      accentHex: '#2EB89A',
    },
    {
      id: 'prices',
      label: isTw ? '物價結構' : isEn ? 'Inflation' : '物价结构',
      score: Math.round((normalizeRowScore(ppiRow, 74) + normalizeRowScore(cpiRow, 38)) / 2),
      momentum3m: Number(((getRow3mMomentum(ppiRow) + getRow3mMomentum(cpiRow)) / 2).toFixed(2)),
      latestDisplay: `PPI ${fmtSigned(vPpi, 1, '%')} · CPI ${fmtSigned(vCpi, 1, '%')}`,
      deltaText: `${isEn ? 'Gap' : '剪刀差'} ${fmtSigned(ppiCpiScissors, 1, 'pp')}`,
      deltaSign: signOf(ppiCpiScissors),
      percentileText: `${isEn ? 'P' : '分位 '}${computePercentileRank(ppiRow)}`,
      summary:
        ppiCpiScissors > 2
          ? isEn
            ? `Severe PPI–CPI wedge (+${ppiCpiScissors.toFixed(1)}pp) transfers margin upstream; core CPI (${vCoreCpi.toFixed(1)}%) confirms weak consumer pricing power.`
            : isTw
            ? `PPI–CPI 剪刀差達 ${fmtSigned(ppiCpiScissors, 1, 'pp')}，利潤明顯向上游資源與硬科技集中；核心 CPI（${vCoreCpi.toFixed(1)}%）印證終端提價乏力。`
            : `PPI–CPI 剪刀差达 ${fmtSigned(ppiCpiScissors, 1, 'pp')}，利润明显向上游资源与硬科技集中；核心 CPI（${vCoreCpi.toFixed(1)}%）印证终端提价乏力。`
          : isEn
          ? 'Upstream-downstream price transmission remains relatively balanced.'
          : isTw
          ? '上下游價格剪刀差相對溫和，終端盈利空間未見顯著擠壓。'
          : '上下游价格剪刀差相对温和，终端盈利空间未见显著挤压。',
      accentHex: '#A78BFA',
    },
    {
      id: 'real_estate',
      label: isTw ? '地產出清' : isEn ? 'Property' : '地产周期',
      score: Math.round((normalizeRowScore(reDev, 18) + normalizeRowScore(homeSales, 22)) / 2),
      momentum3m: getRow3mMomentum(homeSales),
      latestDisplay: `${isEn ? 'Dev' : '开发'} ${fmtSigned(vReDev, 1, '%')} · ${isEn ? 'Sales' : '销售'} ${fmtSigned(vHomeSales, 1, '%')}`,
      deltaText: fmtSigned(getRowDelta(homeSales), 1, 'pp'),
      deltaSign: signOf(getRowDelta(homeSales)),
      percentileText: `${isEn ? 'P' : '分位 '}${computePercentileRank(homeSales)}`,
      summary:
        vReDev < -10
          ? isEn
            ? 'Deep balance-sheet clearing persists; housing remains the primary drag on household wealth, land-fiscal revenue, and long-term credit.'
            : isTw
            ? `資產負債表深度出清仍在演繹，地產同時壓制居民財富效應、地方土地財政與中長期信貸需求。`
            : `资产负债表深度出清仍在演绎，地产同时压制居民财富效应、地方土地财政与中长期信贷需求。`
          : isEn
          ? 'Property activity showing early signs of bottoming around core urban clusters.'
          : isTw
          ? '核心城市銷售邊際企穩，地產拖累斜率呈現收斂跡象。'
          : '核心城市销售边际企稳，地产拖累斜率呈现收敛迹象。',
      accentHex: '#D99B52',
    },
    {
      id: 'social_fin',
      label: isTw ? '貨幣信貸' : isEn ? 'Credit' : '货币信贷',
      score: Math.round((normalizeRowScore(tsfRow, 36) + normalizeRowScore(m1Row, 48)) / 2),
      momentum3m: Number(((getRow3mMomentum(tsfRow) + getRow3mMomentum(m1Row)) / 2).toFixed(2)),
      latestDisplay: `${isEn ? 'TSF' : '社融'} ${fmtSigned(vTsf, 1, '%')} · M1 ${fmtSigned(vM1, 1, '%')}`,
      deltaText: `${isEn ? 'M1-TSF' : '活化差'} ${fmtSigned(creditActivationGap, 1, 'pp')}`,
      deltaSign: signOf(creditActivationGap),
      percentileText: `${isEn ? 'P' : '分位 '}${computePercentileRank(tsfRow)}`,
      summary:
        creditActivationGap < -1
          ? isEn
            ? `M1 lags TSF by ${Math.abs(creditActivationGap).toFixed(1)}pp — liquidity stays ample in funding markets yet slow to convert into real capex & transactions.`
            : isTw
            ? `M1 落後社融 ${Math.abs(creditActivationGap).toFixed(1)}pp，反映貨幣乘數與資金活化仍受制於實體回報預期，「寬貨幣向寬信用」傳導待疏通。`
            : `M1 落后社融 ${Math.abs(creditActivationGap).toFixed(1)}pp，反映货币乘数与资金活化仍受制于实体回报预期，“宽货币向宽信用”传导待疏通。`
          : isEn
          ? 'Active transaction money picking up faster than broad debt stock — constructive for equity liquidity.'
          : isTw
          ? '貨幣活化斜率抬升快於存量債務擴張，有助於風險偏好與企業周轉改善。'
          : '货币活化斜率抬升快于存量债务扩张，有助于风险偏好与企业周转改善。',
      accentHex: '#2DD4BF',
    },
    {
      id: 'bond_yield',
      label: isTw ? '利率定價' : isEn ? 'Rates' : '利率环境',
      score: normalizeRowScore(cn10y, 26),
      momentum3m: getRow3mMomentum(cn10y),
      latestDisplay: `10Y ${v10y.toFixed(2)}% · 1Y ${v1y.toFixed(2)}%`,
      deltaText: `${isEn ? 'Slope' : '利差'} ${termSpreadBps}bp`,
      deltaSign: signOf(getRowDelta(cn10y)),
      percentileText: `${isEn ? 'P' : '分位 '}${computePercentileRank(cn10y)}`,
      summary:
        v10y < 1.85
          ? isEn
            ? `Real 10Y yield (${fmtSigned(realYield10y, 2, '%')}) prices persistent easing; sovereign curve reflects scarcity of high-grade yielding assets.`
            : isTw
            ? `剔除核心CPI後的實際 10Y 利率僅 ${fmtSigned(realYield10y, 2, '%')}，無風險收益率處於歷史低位區，資產荒與高股息替代邏輯穩固。`
            : `剔除核心CPI后的实际 10Y 利率仅 ${fmtSigned(realYield10y, 2, '%')}，无风险收益率处于历史低位区，资产荒与高股息替代逻辑稳固。`
          : isEn
          ? 'Sovereign yields broadly aligned with nominal growth expectations.'
          : isTw
          ? '長債收益率定價與名義增長中樞大體匹配。'
          : '长债收益率定价与名义增长中枢大体匹配。',
      accentHex: '#38BDF8',
    },
  ];

  // Composite pillar indices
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

  // Estimate 3M delta of composite index from key macro momenta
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

  // Three-Engine FAI Decomposition
  const faiEngines: PanoramaFaiEngineBar[] = [
    {
      id: 'infra',
      label: isTw ? '基建投資' : isEn ? 'Infrastructure' : '基建投资',
      value: vInfraInv,
      delta: getRowDelta(infraInv),
      deltaSign: signOf(getRowDelta(infraInv)),
      color: '#2EB89A',
      role: isTw ? '財政逆週期壓艙石' : isEn ? 'Fiscal stabilizer' : '财政逆周期压舱石',
    },
    {
      id: 'mfg',
      label: isTw ? '製造業投資' : isEn ? 'Manufacturing' : '制造业投资',
      value: vMfgInv,
      delta: getRowDelta(mfgInv),
      deltaSign: signOf(getRowDelta(mfgInv)),
      color: '#4E97D8',
      role: isTw ? '設備更新與新動能' : isEn ? 'Capex upgrading' : '设备更新与新动能',
    },
    {
      id: 'fai_all',
      label: isTw ? '廣義固投' : isEn ? 'Headline FAI' : '广义固投',
      value: vFai,
      delta: getRowDelta(fai),
      deltaSign: signOf(getRowDelta(fai)),
      color: '#D9B068',
      role: isTw ? '投資總量中樞' : isEn ? 'Total capex anchor' : '投资总量中枢',
    },
    {
      id: 'priv',
      label: isTw ? '民間投資' : isEn ? 'Private Capex' : '民间投资',
      value: vPrivInv,
      delta: getRowDelta(privInv),
      deltaSign: signOf(getRowDelta(privInv)),
      color: '#E16582',
      role: isTw ? '內生風險偏好溫度計' : isEn ? 'Private risk appetite' : '内生风险偏好温度计',
    },
    {
      id: 're',
      label: isTw ? '房地產開發' : isEn ? 'Property Dev.' : '房地产开发',
      value: vReDev,
      delta: getRowDelta(reDev),
      deltaSign: signOf(getRowDelta(reDev)),
      color: '#D99B52',
      role: isTw ? '資產負債表出清端' : isEn ? 'Balance-sheet drag' : '资产负债表出清端',
    },
  ];

  // Key Structural Spreads Diagnostics
  const spreads: PanoramaSpreadDiagnostic[] = [
    {
      id: 'ppi_cpi',
      label: isTw ? 'PPI–CPI 剪刀差' : isEn ? 'PPI–CPI Wedge' : 'PPI–CPI 剪刀差',
      valueText: `${fmtSigned(ppiCpiScissors, 1, 'pp')}`,
      sign: signOf(ppiCpiScissors),
      interpretation:
        ppiCpiScissors > 2
          ? isTw ? '利潤向上游資源/硬體傾斜' : isEn ? 'Upstream margin dominance' : '利润向上游资源/硬件倾斜'
          : isTw ? '上下游價格相對均衡' : isEn ? 'Balanced pass-through' : '上下游价格相对均衡',
      implication:
        ppiCpiScissors > 2
          ? isTw ? '中下游毛利率承壓，關注漲價傳導拐點' : isEn ? 'Watch downstream margin squeeze' : '中下游毛利率承压，关注涨价传导拐点'
          : isTw ? '盈利分配趋于正常化' : isEn ? 'Normalizing corporate margins' : '盈利分配趋于正常化',
    },
    {
      id: 'prod_demand',
      label: isTw ? '工增–社零產需裂口' : isEn ? 'Output–Demand Gap' : '工增–社零产需裂口',
      valueText: `${fmtSigned(prodDemandGap, 1, 'pp')}`,
      sign: signOf(-prodDemandGap),
      interpretation:
        prodDemandGap > 2
          ? isTw ? '供給強於內需，高度依賴外需消化' : isEn ? 'Supply outpacing domestic demand' : '供给强于内需，高度依赖外需消化'
          : isTw ? '內需對產能吸收相對充沛' : isEn ? 'Domestic demand absorbing output' : '内需对产能吸收相对充沛',
      implication:
        prodDemandGap > 2
          ? isTw ? '核心矛盾在於「反內卷」與擴內需' : isEn ? 'Policy pivot toward demand & anti-involution' : '核心矛盾在于“反内卷”与扩内需'
          : isTw ? '庫存週期有望邁向主動補庫' : isEn ? 'Supports active restocking' : '库存周期有望迈向主动补库',
    },
    {
      id: 'm1_tsf',
      label: isTw ? 'M1–社融活化差' : isEn ? 'M1–TSF Activation' : 'M1–社融活化差',
      valueText: `${fmtSigned(creditActivationGap, 1, 'pp')}`,
      sign: signOf(creditActivationGap),
      interpretation:
        creditActivationGap < 0
          ? isTw ? '資金沉澱於定期/金融體系' : isEn ? 'Idle liquidity in deposits/assets' : '资金沉淀于定期/金融体系'
          : isTw ? '活期交易性資金加速周轉' : isEn ? 'Accelerating transaction velocity' : '活期交易性资金加速周转',
      implication:
        creditActivationGap < 0
          ? isTw ? '寬貨幣需搭配財政支出加速落地' : isEn ? 'Fiscal execution key to credit velocity' : '宽货币需搭配财政支出加速落地'
          : isTw ? '風險資產流動性溢價走闊' : isEn ? 'Supportive for risk-asset multiples' : '风险资产流动性溢价走阔',
    },
    {
      id: 'real_yield',
      label: isTw ? '實際10Y國債利率' : isEn ? 'Real 10Y Yield' : '实际10Y国债利率',
      valueText: `${fmtSigned(realYield10y, 2, '%')}`,
      sign: signOf(-realYield10y),
      interpretation:
        realYield10y < 1.0
          ? isTw ? '實際融資成本偏低但實體預期偏謹慎' : isEn ? 'Low real rate vs cautious capex return' : '实际融资成本偏低但实体预期谨慎'
          : isTw ? '實際利率處於中性偏緊區間' : isEn ? 'Slightly restrictive real yield' : '实际利率处于中性偏紧区间',
      implication:
        realYield10y < 1.0
          ? isTw ? `期限利差 ${termSpreadBps}bp，票息優於單邊博弈資本利得` : isEn ? `Slope ${termSpreadBps}bp; carry over duration chase` : `期限利差 ${termSpreadBps}bp，票息优于单边博弈久期`
          : isTw ? '貨幣政策具備進一步降息空間' : isEn ? 'Room for further rate cuts' : '货币政策具备进一步降息空间',
    },
  ];

  // Historical 6-step Macro Cycle Clock Trajectory (x = growth, y = inflation)
  const colLen = dataset.columns.length;
  const cycleOffsets = [5, 4, 3, 2, 1, 0];
  const cycleTrail: PanoramaCyclePoint[] = cycleOffsets.map((off) => {
    const pmiT = getValAtOffset(mfgPmi, off, vPmi);
    const indT = getValAtOffset(indVa, off, vInd);
    const retT = getValAtOffset(retail, off, vRetail);
    const ppiT = getValAtOffset(ppiRow, off, vPpi);
    const cpiT = getValAtOffset(cpiRow, off, vCpi);
    const gx = clamp(((pmiT - 50) * 0.36 + (indT - 4.2) * 0.14 + (retT - 2.5) * 0.08), -0.92, 0.92);
    const iy = clamp(((ppiT - 1.2) * 0.13 + (cpiT - 1.0) * 0.25), -0.92, 0.92);
    const colIdx = Math.max(0, colLen - 1 - off);
    return {
      label: dataset.columns[colIdx] || `T-${off}`,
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
      ? isTw ? '復甦象限' : isEn ? 'Recovery' : '复苏象限'
      : cycleQuadrant === 'overheat'
      ? isTw ? '過熱象限' : isEn ? 'Overheat' : '过热象限'
      : cycleQuadrant === 'stagflation'
      ? isTw ? '類滯脹象限' : isEn ? 'Stagflation Tilt' : '类滞胀象限'
      : isTw ? '放緩 / 再通脹象限' : isEn ? 'Reflation / Slowdown' : '放缓 / 再通胀象限';

  // 5-Link Causal Transmission Graph
  const transmissions: PanoramaTransmissionLink[] = [
    {
      id: 'ext_ppi',
      fromLabel: isTw ? '外需 / 全球補庫' : isEn ? 'External Demand' : '外需 / 全球补库',
      fromVal: `${isEn ? 'Exp' : '出口'} ${fmtSigned(vExp, 1, '%')}`,
      toLabel: isTw ? '工業品價格 PPI' : isEn ? 'Factory PPI' : '工业品价格 PPI',
      toVal: fmtSigned(vPpi, 1, '%'),
      status: vExp > 8 && vPpi > 0 ? 'flowing' : vExp > 0 && vPpi <= 0 ? 'blocked' : 'diverging',
      statusLabel:
        vExp > 8 && vPpi > 0
          ? isTw ? '順暢共振' : isEn ? 'Flowing' : '顺畅共振'
          : isTw ? '傳導偏弱' : isEn ? 'Muted' : '传导偏弱',
      spreadText: `${isEn ? 'Trade gap' : '进出口差'} ${fmtSigned(tradeSpread, 1, 'pp')}`,
      mechanism: isTw
        ? '出口高景氣與全球算力/再工業化拉動大宗需求，率先推升上游有色、能源與中間品報價。'
        : isEn
        ? 'Strong exports and global tech/industrial capex lift upstream commodity & intermediate goods pricing first.'
        : '出口高景气与全球算力/再工业化拉动大宗需求，率先推升上游有色、能源与中间品报价。',
      watchTrigger: isTw ? '若出口跌破 +8% 或購進價連續回落，上游再通脹將退潮。' : isEn ? 'Watch exports < +8% or falling input prices.' : '若出口跌破 +8% 或购进价连续回落，上游再通胀将退潮。',
    },
    {
      id: 'ppi_cpi',
      fromLabel: isTw ? '上游成本 PPI' : isEn ? 'Upstream PPI' : '上游成本 PPI',
      fromVal: fmtSigned(vPpi, 1, '%'),
      toLabel: isTw ? '核心 CPI / 終端' : isEn ? 'Core CPI' : '核心 CPI / 终端',
      toVal: `${vCoreCpi.toFixed(1)}%`,
      status: ppiCpiScissors > 2.2 ? 'blocked' : 'flowing',
      statusLabel:
        ppiCpiScissors > 2.2
          ? isTw ? '傳導受阻' : isEn ? 'Blocked' : '传导受阻'
          : isTw ? '正常傳導' : isEn ? 'Flowing' : '正常传导',
      spreadText: `${isEn ? 'Wedge' : '剪刀差'} ${fmtSigned(ppiCpiScissors, 1, 'pp')}`,
      mechanism: isTw
        ? '終端需求彈性偏弱與產能充沛阻礙企業向下游順價，形成上游資源強、中下游毛利受擠的結構分化。'
        : isEn
        ? 'Soft domestic demand prevents firms from passing cost hikes downstream, skewing profits upstream.'
        : '终端需求弹性偏弱与产能充沛阻碍企业向下游顺价，形成上游资源强、中下游毛利受挤的结构分化。',
      watchTrigger: isTw ? '核心 CPI 突破 +1.2% 是順價能力恢復的關鍵信號。' : isEn ? 'Core CPI > +1.2% signals restored pricing power.' : '核心 CPI 突破 +1.2% 是顺价能力恢复的关键信号。',
    },
    {
      id: 'rates_m1',
      fromLabel: isTw ? '無風險利率' : isEn ? 'Policy / 10Y' : '无风险利率',
      fromVal: `10Y ${v10y.toFixed(2)}%`,
      toLabel: isTw ? '實體活化 M1' : isEn ? 'Active Money M1' : '实体活化 M1',
      toVal: fmtSigned(vM1, 1, '%'),
      status: creditActivationGap < -1.2 ? 'blocked' : 'flowing',
      statusLabel:
        creditActivationGap < -1.2
          ? isTw ? '淤積待疏' : isEn ? 'Bottleneck' : '淤积待疏'
          : isTw ? '傳導修復' : isEn ? 'Improving' : '传导修复',
      spreadText: `${isEn ? 'M1-TSF' : '活化差'} ${fmtSigned(creditActivationGap, 1, 'pp')}`,
      mechanism: isTw
        ? '低利率有效緩釋償債壓力，但若企業 ROIC 預期低於資金成本，寬鬆流動性易停留在金融體系空轉。'
        : isEn
        ? 'Low rates ease debt service, yet weak expected ROIC keeps liquidity parked in financial assets rather than capex.'
        : '低利率有效缓释偿债压力，但若企业 ROIC 预期低于资金成本，宽松流动性易停留在金融体系空转。',
      watchTrigger: isTw ? 'M1 增速反超社融存量將標誌企業現金流與風險偏好真正反轉。' : isEn ? 'M1 overtaking TSF confirms real credit acceleration.' : 'M1 增速反超社融存量将标志企业现金流与风险偏好真正反转。',
    },
    {
      id: 're_priv',
      fromLabel: isTw ? '地產資產負債表' : isEn ? 'Property Cycle' : '地产资产负债表',
      fromVal: `${isEn ? 'Sales' : '销售'} ${fmtSigned(vHomeSales, 1, '%')}`,
      toLabel: isTw ? '民間投資 / 財富' : isEn ? 'Private Capex' : '民间投资 / 财富',
      toVal: fmtSigned(vPrivInv, 1, '%'),
      status: vReDev < -10 && vPrivInv < -5 ? 'diverging' : 'flowing',
      statusLabel:
        vReDev < -10
          ? isTw ? '負反饋拖累' : isEn ? 'Dragging' : '负反馈拖累'
          : isTw ? '企穩修復' : isEn ? 'Stabilizing' : '企稳修复',
      spreadText: `${isEn ? 'Priv-FAI' : '信心缺口'} ${fmtSigned(privateCapexGap, 1, 'pp')}`,
      mechanism: isTw
        ? '房價與銷售下行削弱抵押品價值，既壓制居民加槓桿消費意願，也抑制中小企業信用派生。'
        : isEn
        ? 'Lower property prices erode collateral values, constraining both household consumption and SME credit.'
        : '房价与销售下行削弱抵押品价值，既压制居民加杠杆消费意愿，也抑制中小企业信用派生。',
      watchTrigger: isTw ? '商品房銷售同比收窄至 -5% 以內或一線二手房連續3月環比轉正。' : isEn ? 'Sales narrowing inside -5% signals bottoming.' : '商品房销售同比收窄至 -5% 以内或核心城市房价连续3月企稳。',
    },
    {
      id: 'ind_retail',
      fromLabel: isTw ? '工業生產端' : isEn ? 'Industrial Output' : '工业生产端',
      fromVal: `${fmtSigned(vInd, 1, '%')}`,
      toLabel: isTw ? '就業與終端社零' : isEn ? 'Jobs & Retail' : '就业与终端社零',
      toVal: `${isEn ? 'Retail' : '社零'} ${fmtSigned(vRetail, 1, '%')}`,
      status: prodDemandGap > 2.2 ? 'diverging' : 'flowing',
      statusLabel:
        prodDemandGap > 2.2
          ? isTw ? '供強需弱' : isEn ? 'Split Gap' : '供强需弱'
          : isTw ? '產銷平衡' : isEn ? 'Balanced' : '产销平衡',
      spreadText: `${isEn ? 'Gap' : '产需裂口'} ${fmtSigned(prodDemandGap, 1, 'pp')}`,
      mechanism: isTw
        ? '生產端依靠出口與裝備製造維持穩健，但居民可支配收入增速與消費傾向仍滯後於產出擴張。'
        : isEn
        ? 'Output holds up via exports & equipment upgrade, yet income growth lags industrial expansion.'
        : '生产端依靠出口与装备制造维持稳健，但居民可支配收入增速与消费倾向仍滞后于产出扩张。',
      watchTrigger: isTw ? '工增–社零裂口收窄至 1.5pp 以內代表內需實現實質接棒。' : isEn ? 'Gap narrowing < 1.5pp confirms domestic handoff.' : '工增–社零裂口收窄至 1.5pp 以内代表内需实现实质接棒。',
    },
  ];

  // Strongest & weakest sectors
  const sortedByScore = [...sectors].sort((a, b) => b.score - a.score);
  const strongestDriver = sortedByScore[0]?.label || (isEn ? 'Trade' : '外贸景气');
  const primaryDrag = sortedByScore[sortedByScore.length - 1]?.label || (isEn ? 'Investment' : '固定投资');

  // Executive Chief Economist Regime Verdict
  const isSplitExpansion = vExp > 10 && vFai < 0;
  const regimeTag = isSplitExpansion
    ? isTw ? 'K型再平衡週期' : isEn ? 'K-Shaped Rebalancing' : 'K型再平衡周期'
    : compositeIndex >= 64
    ? isTw ? '主動擴張週期' : isEn ? 'Expansion Regime' : '主动扩张周期'
    : isTw ? '溫和復甦築底' : isEn ? 'Early Stabilization' : '温和复苏筑底';

  const regimeHeadline = isSplitExpansion
    ? isTw
      ? '外需全速對沖地產出清，上游再通脹與終端低迷深度分化'
      : isEn
      ? 'External Engine Offsets Property Clearing Amid Sharp Margin Split'
      : '外需全速对冲地产出清，上游再通胀与终端低迷深度分化'
    : isTw
    ? '總量動能震盪修復，寬貨幣向寬信用傳導迎關鍵窗口'
    : isEn
    ? 'Broad Momentum Stabilizing; Credit Transmission Enters Pivot Window'
    : '总量动能震荡修复，宽货币向宽信用传导迎关键窗口';

  const regimeSubline = isTw
    ? `基於 ${latestPeriodLabel} 全部19項實時宏觀序列：景氣擴散度 ${diffusionBreadth}%（${improvingCount}/${totalChecked}項邊際改善），${strongestDriver}領跑、${primaryDrag}承壓。`
    : isEn
    ? `Derived from all 19 live macro series (${latestPeriodLabel}): diffusion breadth ${diffusionBreadth}% (${improvingCount}/${totalChecked} improving), led by ${strongestDriver}, weighed by ${primaryDrag}.`
    : `基于 ${latestPeriodLabel} 全部19项实时宏观序列：景气扩散度 ${diffusionBreadth}%（${improvingCount}/${totalChecked}项边际改善），${strongestDriver}领跑、${primaryDrag}承压。`;

  const executiveVerdict = isTw
    ? `當前並非傳統總量衰退，而是典型的「舊動能出清 + 新動能出海」資產負債表切換期。核心矛盾不在供給不足，而在 PPI（${fmtSigned(vPpi, 1, '%')}）向核心 CPI（${vCoreCpi.toFixed(1)}%）傳導受阻、民間資本回報預期偏弱（缺口 ${privateCapexGap.toFixed(1)}pp）。未來2–3季決勝變數在於財政能否實質性承接信用派生。`
    : isEn
    ? `This is not a classic broad recession, but a balance-sheet regime shift: clearing old property leverage while globalizing tech & industrial capacity. The binding constraint is blocked pass-through from PPI (${fmtSigned(vPpi, 1, '%')}) to Core CPI (${vCoreCpi.toFixed(1)}%) and weak private risk appetite (${privateCapexGap.toFixed(1)}pp gap).`
    : `当前并非传统总量衰退，而是典型的“旧动能出清 + 新动能出海”资产负债表切换期。核心矛盾不在供给不足，而在 PPI（${fmtSigned(vPpi, 1, '%')}）向核心 CPI（${vCoreCpi.toFixed(1)}%）传导受阻、民间资本回报预期偏弱（缺口 ${privateCapexGap.toFixed(1)}pp）。未来2–3季决胜变量在于财政能否实质性承接信用派生。`;

  // 4 Hero telemetry anchor metrics with live sparklines
  const anchors: PanoramaAnchorMetric[] = [
    {
      id: 'exp',
      label: isTw ? '出口當月同比' : isEn ? 'Exports YoY' : '出口当月同比',
      value: vExp,
      decimals: 1,
      prefix: vExp > 0 ? '+' : '',
      suffix: '%',
      deltaText: `${fmtSigned(getRowDelta(exportsRow), 1, 'pp')} · P${computePercentileRank(exportsRow)}`,
      deltaSign: signOf(getRowDelta(exportsRow)),
      note: isTw ? '核心外需引擎' : isEn ? 'Lead growth engine' : '核心外需引擎',
      spark: makeSpark(exportsRow),
    },
    {
      id: 'scissors',
      label: isTw ? 'PPI–CPI 剪刀差' : isEn ? 'PPI–CPI Spread' : 'PPI–CPI 剪刀差',
      value: ppiCpiScissors,
      decimals: 1,
      prefix: ppiCpiScissors > 0 ? '+' : '',
      suffix: 'pp',
      deltaText: `PPI ${fmtSigned(vPpi, 1, '%')} · CPI ${vCpi.toFixed(1)}%`,
      deltaSign: signOf(ppiCpiScissors),
      note: isTw ? '利潤傾斜上游' : isEn ? 'Upstream margin tilt' : '利润倾斜上游',
      spark: makeSpark(ppiRow),
    },
    {
      id: 'tsf',
      label: isTw ? '社融存量同比' : isEn ? 'TSF Stock YoY' : '社融存量同比',
      value: vTsf,
      decimals: 1,
      prefix: '',
      suffix: '%',
      deltaText: `M1 ${fmtSigned(vM1, 1, '%')} · 差 ${fmtSigned(creditActivationGap, 1, 'pp')}`,
      deltaSign: signOf(getRowDelta(tsfRow)),
      note: isTw ? '信用傳導溫度計' : isEn ? 'Credit transmission' : '信用传导温度计',
      spark: makeSpark(tsfRow),
    },
    {
      id: 'cn10y',
      label: isTw ? '10Y國債收益率' : isEn ? 'China 10Y Yield' : '10Y国债收益率',
      value: v10y,
      decimals: 2,
      prefix: '',
      suffix: '%',
      deltaText: `實際 ${fmtSigned(realYield10y, 2, '%')} · ${termSpreadBps}bp`,
      deltaSign: signOf(getRowDelta(cn10y)),
      note: isTw ? '無風險資產錨' : isEn ? 'Risk-free anchor' : '无风险资产锚',
      spark: makeSpark(cn10y),
    },
  ];

  // Interactive Forecast Fan Cone Series (T-2, T-1, T0 -> +1Q, +2Q, +3Q, +4Q)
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
    histRow: MajorMacroRow | null,
    latest: number,
    target: number,
    mom: number,
    stepSigma: number,
    minBound: number,
    maxBound: number,
    thesis: string
  ): ForecastSeriesData => {
    const h2 = histRow ? getValAtOffset(histRow, 2, latest - mom * 0.4) : Number((latest - 2.4).toFixed(decimals));
    const h1 = histRow ? getValAtOffset(histRow, 1, latest - mom * 0.2) : Number((latest - 1.1).toFixed(decimals));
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

  const forecastSeries: Record<ForecastSeriesKey, ForecastSeriesData> = {
    composite: buildFan(
      'composite',
      isTw ? '景氣合成' : isEn ? 'Composite' : '景气合成',
      '',
      0,
      null,
      compositeIndex,
      isSplitExpansion ? clamp(compositeIndex + 8, 45, 78) : clamp(compositeIndex + 5, 45, 82),
      compositeDelta3m * 0.5,
      5.2,
      18,
      96,
      isTw
        ? '基準情形下，財政加速落地對沖外需高基數回落，合成景氣中樞呈「前穩後升」溫和斜率。'
        : isEn
        ? 'Under base case, fiscal execution offsets export base effects, nudging composite momentum mildly higher.'
        : '基准情形下，财政加速落地对冲外需高基数回落，合成景气中枢呈“前稳后升”温和斜率。'
    ),
    exports: buildFan(
      'exports',
      isTw ? '出口同比' : isEn ? 'Exports' : '出口同比',
      '%',
      1,
      exportsRow,
      vExp,
      11.5,
      getRow3mMomentum(exportsRow) * 0.4,
      4.5,
      -10,
      48,
      isTw
        ? '全球製造業補庫與 AI 資本開支支撐上半年韌性，但基數效應將推動同比斜率向中樞回歸。'
        : isEn
        ? 'Global restocking & AI capex support near-term exports before base effects pull YoY growth toward trend.'
        : '全球制造业补库与 AI 资本开支支撑上半年韧性，但基数效应将推动同比斜率向中枢回归。'
    ),
    ppi: buildFan(
      'ppi',
      'PPI',
      '%',
      1,
      ppiRow,
      vPpi,
      2.4,
      getRow3mMomentum(ppiRow) * 0.5,
      1.3,
      -5,
      10,
      isTw
        ? '隨著產能治理與大宗高基數切換，PPI 預期自高位溫和回落，剪刀差逐步收斂。'
        : isEn
        ? 'Capacity discipline & commodity base effects gradually moderate PPI, narrowing the PPI–CPI wedge.'
        : '随着产能治理与大宗高基数切换，PPI 预期自高位温和回落，上下游剪刀差逐步收敛。'
    ),
    cpi: buildFan(
      'cpi',
      'CPI',
      '%',
      1,
      cpiRow,
      vCpi,
      1.3,
      getRow3mMomentum(cpiRow) * 0.35,
      0.45,
      -1,
      3.5,
      isTw
        ? '服務價格與豬肉週期溫和抬升中樞，但居民預防性儲蓄仍限制 CPI 彈性上限。'
        : isEn
        ? 'Services & pork cycle lift CPI modestly, though household saving bias caps upside elasticity.'
        : '服务价格与猪周期温和抬升中枢，但居民预防性储蓄仍限制 CPI 弹性上限。'
    ),
    tsf: buildFan(
      'tsf',
      isTw ? '社融存量' : isEn ? 'TSF' : '社融存量',
      '%',
      1,
      tsfRow,
      vTsf,
      7.7,
      getRow3mMomentum(tsfRow) * 0.4,
      0.45,
      5.5,
      10.5,
      isTw
        ? '政府債發行前置驅動社融增速築底企穩，私人部門信用擴張拐點取決於地產收儲規模。'
        : isEn
        ? 'Front-loaded sovereign bond issuance stabilizes TSF; private credit awaits a housing inflection.'
        : '政府债发行前置驱动社融增速筑底企稳，私人部门信用扩张拐点取决于地产收储与贴息规模。'
    ),
    cn10y: buildFan(
      'cn10y',
      isTw ? '10Y國債' : isEn ? 'CN 10Y' : '10Y国债',
      '%',
      2,
      cn10y,
      v10y,
      1.74,
      getRow3mMomentum(cn10y) * 0.5,
      0.16,
      1.15,
      2.6,
      isTw
        ? '政策利率錨定曲線短端，供給放量與再通脹預期決定長端區間上限，整體呈低位震盪微陡。'
        : isEn
        ? 'Policy rates anchor the front end while fiscal supply and mild reflation guide long-end steepening.'
        : '政策利率锚定曲线短端，供给放量与再通胀预期决定长端区间上限，整体呈低位震荡微陡。'
    ),
  };

  // Dynamic Scenario Probabilities (sum to 100%)
  const upsideProb = Math.round(clamp(18 + (diffusionBreadth - 45) * 0.25 + (vExp > 15 ? 4 : 0), 12, 32));
  const tailProb = Math.round(clamp(20 + (vReDev < -18 ? 6 : 0) + (prodDemandGap > 3.5 ? 4 : 0) - (vExp > 15 ? 3 : 0), 14, 34));
  const baseProb = Math.max(40, 100 - upsideProb - tailProb);
  const normBase = 100 - upsideProb - tailProb;

  const scenarios: PanoramaScenarioCard[] = [
    {
      id: 'base',
      title: isTw ? '基準 · 韌性再平衡' : isEn ? 'Base · Resilient Rebalance' : '基准 · 韧性再平衡',
      prob: normBase || baseProb,
      accentHex: '#D9B068',
      tag: isTw ? '核心定價情景' : isEn ? 'Consensus Core' : '核心定价情景',
      targets: [
        { label: isEn ? 'Ind VA' : '工增中枢', value: '4.8%–5.3%' },
        { label: 'CPI / PPI', value: '1.1% / 2.2%' },
        { label: isEn ? 'TSF' : '社融', value: '7.5%–7.9%' },
        { label: '10Y', value: '1.55%–1.80%' },
      ],
      narrative: isTw
        ? '財政發力與設備更新托底內需，外需高基數平穩回歸；貨幣維持寬鬆但避免大水漫灌，權益延續結構性慢牛。'
        : isEn
        ? 'Fiscal execution cushions exports normalizing off high base; targeted easing anchors a barbell equity regime.'
        : '财政发力与设备更新托底内需，外需高基数平稳回归；货币维持宽松但保持克制，权益延续结构性慢牛。',
      trigger: isTw ? '特別國債與消費支持落地節奏符合預期，PMI 圍繞 50 震盪。' : isEn ? 'Fiscal deployment meets plan; PMI oscillates near 50.' : '财政投放符合预期，制造业PMI围绕50荣枯线震荡修复。',
    },
    {
      id: 'upside',
      title: isTw ? '上行 · 內外需共振' : isEn ? 'Upside · Dual Reflation' : '上行 · 内外需共振',
      prob: upsideProb,
      accentHex: '#2EB89A',
      tag: isTw ? '右側期權情景' : isEn ? 'Reflation Breakout' : '右侧突破情景',
      targets: [
        { label: isEn ? 'Ind VA' : '工增中枢', value: '5.5%–6.2%' },
        { label: 'CPI / PPI', value: '1.6% / 3.8%' },
        { label: isEn ? 'TSF' : '社融', value: '8.2%–8.6%' },
        { label: '10Y', value: '1.90%–2.20%' },
      ],
      narrative: isTw
        ? '一線地產實質止跌疊加超預期財政擴張，M1 迅速反超社融，順週期與可選消費迎來盈利與估值雙擊。'
        : isEn
        ? 'Core housing stabilization + larger fiscal impulse lift M1 past TSF, sparking cyclical earnings re-rating.'
        : '核心地产实质止跌叠加超预期财政扩张，M1迅速反超社融，顺周期与可选消费迎来盈利估值双击。',
      trigger: isTw ? '社零重返 +4% 且 M1 連續兩季高於社融存量增速。' : isEn ? 'Retail > +4% and M1 exceeds TSF for 2 quarters.' : '社零重返 +4% 且 M1 连续两季反超社融存量增速。',
    },
    {
      id: 'tail',
      title: isTw ? '尾部 · 外需失速衝擊' : isEn ? 'Tail · External Shock' : '尾部 · 外需失速冲击',
      prob: tailProb,
      accentHex: '#E16582',
      tag: isTw ? '風控防禦情景' : isEn ? 'Risk-Off Hedge' : '风控防御情景',
      targets: [
        { label: isEn ? 'Ind VA' : '工增中枢', value: '3.2%–4.0%' },
        { label: 'CPI / PPI', value: '0.2% / -0.5%' },
        { label: isEn ? 'TSF' : '社融', value: '6.4%–6.9%' },
        { label: '10Y', value: '1.25%–1.45%' },
      ],
      narrative: isTw
        ? '海外關稅摩擦升級或全球 AI 資本開支放緩導致出口急速降速，疊加地產出清延長，長債與黃金避險價值飆升。'
        : isEn
        ? 'Tariff escalation or AI capex pause slows exports abruptly alongside prolonged property drag; duration & gold surge.'
        : '海外关税摩擦升级或全球资本开支放缓导致出口失速，叠加地产出清拉长，长债与黄金避险价值突出。',
      trigger: isTw ? '出口同比連續兩月跌破 +5% 且製造業 PMI 落入 48.0 下方。' : isEn ? 'Exports < +5% for 2m and PMI drops below 48.' : '出口同比连续两月跌破 +5% 且制造业 PMI 落入 48.0 下方。',
    },
  ];

  // Central Bank & Fiscal Policy Reaction Function
  const policyLevers: PanoramaPolicyLever[] = [
    {
      id: 'monetary',
      domain: isTw ? '貨幣政策' : isEn ? 'Monetary Policy' : '货币政策',
      urgency: Math.round(clamp(78 - (v10y - 1.3) * 15, 45, 92)),
      stance: isTw ? '適度寬鬆 · 穩匯防空轉' : isEn ? 'Supportive · Guard FX' : '适度宽松 · 稳汇防空转',
      tools: isTw ? '降準 / 買斷式逆回購 / 結構性再貸款' : isEn ? 'RRR cut / Outright repo / Targeted relending' : '降准 / 买断式逆回购 / 结构性再贷款',
      lagText: isTw ? '時滯 1–2 季' : isEn ? 'Lag: 1–2Q' : '传导时滞 1–2 季',
      detail: isTw
        ? `當前實際10Y利率處於 ${fmtSigned(realYield10y, 2, '%')}，政策將兼顧銀行淨息差與匯率底盤，優先保障政府債平穩發行。`
        : isEn
        ? `Policy balances bank NIM protection and FX stability while keeping sovereign bond funding smooth.`
        : `政策兼顾银行净息差底线与汇率稳态，优先以数量型工具保障政府债低成本平稳发行。`,
    },
    {
      id: 'fiscal',
      domain: isTw ? '財政政策' : isEn ? 'Fiscal Policy' : '财政政策',
      urgency: Math.round(clamp(82 + (vFai < -3 ? 10 : 0), 55, 96)),
      stance: isTw ? '更加積極 · 轉向促消費' : isEn ? 'Expansionary · Pivot Demand' : '更加积极 · 扩需惠民',
      tools: isTw ? '赤字率抬升 / 超長期特別國債 / 化債置換' : isEn ? 'Special CGBs / Debt swap / Consumer subsidies' : '赤字率提升 / 超长期特别国债 / 地方化债',
      lagText: isTw ? '時滯 2–3 季' : isEn ? 'Lag: 2–3Q' : '传导时滞 2–3 季',
      detail: isTw
        ? `廣義固投處於 ${fmtSigned(vFai, 1, '%')} 低位，財政增量資金須從「純基建投資」向居民服務消費與就業補貼傾斜。`
        : isEn
        ? `With headline FAI weak (${fmtSigned(vFai, 1, '%')}), fiscal thrust must shift from pure infra to household demand.`
        : `广义固投处于 ${fmtSigned(vFai, 1, '%')} 低位，财政增量资金正从纯基建向居民消费补贴与民生保障倾斜。`,
    },
    {
      id: 'property',
      domain: isTw ? '地產與債務' : isEn ? 'Property & Debt' : '地产与信用',
      urgency: Math.round(clamp(80 + (vReDev < -15 ? 12 : 0), 50, 96)),
      stance: isTw ? '托底止跌 · 去庫修復' : isEn ? 'Floor Prices · Destock' : '托底止跌 · 加速收储',
      tools: isTw ? '存量房收儲 / 利率貼息 / 白名單擴圍' : isEn ? 'Inventory buyouts / Mortgage subsidies' : '存量房收储 / 房贷贴息 / 白名单扩围',
      lagText: isTw ? '時滯 3–4 季' : isEn ? 'Lag: 3–4Q' : '传导时滞 3–4 季',
      detail: isTw
        ? '核心目標在於阻斷房價與抵押品負反饋，修復居民資產負債表與商業銀行中長期信貸投放信心。'
        : isEn
        ? 'Primary aim is breaking the collateral-price negative loop to restore private balance sheets.'
        : '核心目标在于阻断房价与抵押品负反馈，修复居民资产负债表与商业银行中长期信贷信心。',
    },
    {
      id: 'industrial',
      domain: isTw ? '產業與貿易' : isEn ? 'Industrial & Trade' : '产业与外贸',
      urgency: 74,
      stance: isTw ? '反內卷 · 強定價權' : isEn ? 'Anti-Involution · Upgrade' : '反内卷 · 全球定价',
      tools: isTw ? '產能自律 / AI與高端製造 / 貿易多元化' : isEn ? 'Capacity discipline / Tech upgrading' : '产能自律 / 算力高端制造 / 市场多元',
      lagText: isTw ? '時滯 2–4 季' : isEn ? 'Lag: 2–4Q' : '传导时滞 2–4 季',
      detail: isTw
        ? `工增領先社零 ${prodDemandGap.toFixed(1)}pp 要求供給端強化自律出清，推動製造業由「量增價跌」轉向「利潤率修復」。`
        : isEn
        ? `Persistent output–demand gap (${prodDemandGap.toFixed(1)}pp) requires supply discipline to lift ROIC.`
        : `工增领先社零 ${prodDemandGap.toFixed(1)}pp 要求供给端强化自律出清，推动制造业由“量增价跌”转向“利润率修复”。`,
    },
  ];

  // Institutional 4-Asset Playbook with Conviction & Explicit Invalidation Triggers
  const strategies: PanoramaStrategyCard[] = [
    {
      id: 'equity',
      assetClass: isTw ? '權益資產' : isEn ? 'Equities' : '权益资产',
      stanceLabel: isTw ? '啞鈴結構超配' : isEn ? 'Barbell OW' : '哑铃结构超配',
      stanceSign: 1,
      conviction: isTw ? '中高' : isEn ? 'Med-High' : '中高',
      actionTitle: isTw ? '出海科技硬體 + 現金流高股息底倉' : isEn ? 'Global Tech Exporters + Dividend Core' : '出海科技硬件 + 高股息红利底仓',
      expression: isTw ? '算力/高端製造 + 公用電信/央企紅利' : isEn ? 'AI hardware / Industrials + SOE yield' : '算力高端制造 + 自由现金流红利',
      detail: isTw
        ? '低無風險利率（10Y 低於 1.8%）壓低股權貼現率，高景氣外需與科技產業提供 α 彈性，高股息提供確定性票息防禦。'
        : isEn
        ? 'Low sovereign yields support multiples; export/tech leaders capture alpha while dividend payers hedge domestic drag.'
        : '低无风险利率压低股权贴现率，外需高景气科技制造贡献 α 弹性，高股息资产提供确定性底仓防御。',
      invalidation: isTw ? '證偽條件：10Y國債快速突破 2.15% 或出口同比跌破 +5%。' : isEn ? 'Invalidated if 10Y > 2.15% or exports < +5%.' : '证伪锚点：10Y国债急升破 2.15% 或出口同比跌破 +5%。',
    },
    {
      id: 'rates',
      assetClass: isTw ? '固收利率' : isEn ? 'Rates' : '固收利率',
      stanceLabel: isTw ? '票息優先 · 逢調買' : isEn ? 'Carry / Buy Dips' : '票息为盾 · 逢调配',
      stanceSign: 0,
      conviction: isTw ? '高' : isEn ? 'High' : '高',
      actionTitle: isTw ? '中短端高等級信用 + 波段控制超長久期' : isEn ? 'Belly Carry; Fade Crowded Ultra-Long' : '中短端票息为主，严控超长久期追高',
      expression: isTw ? '3–5Y 利率/高等級二永債 · 適度曲線陡峭化' : isEn ? '3–5Y sovereign / IG credit · steepener' : '3–5Y 高等级债 · 把握供给冲击回调',
      detail: isTw
        ? `10Y國債 ${v10y.toFixed(2)}% 已定價充分寬鬆預期，期限利差 ${termSpreadBps}bp，建議防範特別國債發行帶來的階段性陡峭化回撤。`
        : isEn
        ? `At ${v10y.toFixed(2)}% (${termSpreadBps}bp slope), favor carry and accumulate only on fiscal-supply selloffs.`
        : `10Y国债 ${v10y.toFixed(2)}% 已计入充分宽松预期（利差 ${termSpreadBps}bp），警惕增量财政供给带来的曲线陡峭化扰动。`,
      invalidation: isTw ? '證偽條件：PMI 跌破 48.0 觸發超預期大幅降息（打開超長端空間）。' : isEn ? 'Invalidated if PMI < 48 forces aggressive cuts.' : '证伪锚点：PMI跌破 48.0 触发超预期大幅降息（打开长端空间）。',
    },
    {
      id: 'commodities',
      assetClass: isTw ? '大宗商品' : isEn ? 'Commodities' : '大宗商品',
      stanceLabel: ppiCpiScissors > 2 ? (isTw ? '偏多輪動' : isEn ? 'Constructive' : '偏多配置') : (isTw ? '中性輪動' : isEn ? 'Neutral' : '中性轮动'),
      stanceSign: ppiCpiScissors > 2 ? 1 : 0,
      conviction: isTw ? '中高' : isEn ? 'Med-High' : '中高',
      actionTitle: isTw ? '有色金屬 + 黃金雙輪，黑色系區間交易' : isEn ? 'Copper/Aluminum & Gold; Ferrous Range' : '供给约束有色 + 黄金双主线',
      expression: isTw ? '多銅鋁 / 黃金 · 謹慎追高地產鏈螺紋' : isEn ? 'Long Cu/Al & XAU · Tactical Fe' : '多铜铝 / 黄金 · 黑色系维持区间思维',
      detail: isTw
        ? 'PPI 走強與全球電網/AI 資本開支疊加礦端約束利好銅鋁；貨幣信用重估支撐黃金中樞；地產未轉正前黑色系難有大趨勢。'
        : isEn
        ? 'Tight mine supply & grid/AI capex boost Cu/Al; global debt dynamics anchor gold; ferrous lags housing.'
        : '上游涨价与全球电网/算力资本开支叠加矿端约束利好铜铝；信用重估支撑黄金；地产企稳前黑色系难现大趋势。',
      invalidation: isTw ? '證偽條件：美元指數強勢破位上行或全球製造業PMI轉弱。' : isEn ? 'Invalidated on sharp USD spike or global PMI drop.' : '证伪锚点：美元强势破位走高或全球制造业PMI集体转弱。',
    },
    {
      id: 'fx_cash',
      assetClass: isTw ? '匯率與風控' : isEn ? 'FX & Risk' : '汇率与现金管理',
      stanceLabel: isTw ? '動態鎖匯留機動' : isEn ? 'Active FX Hedge' : '动态锁汇留机动',
      stanceSign: 0,
      conviction: isTw ? '高' : isEn ? 'High' : '高',
      actionTitle: isTw ? '逢反彈鎖匯，內需拐點前嚴控單邊槓桿' : isEn ? 'Hedge FX Rallies; Preserve Dry Powder' : '逢高分批锁汇，保持机动仓位',
      expression: isTw ? '遠期結匯分批對沖 · 保留15–20%機動現金' : isEn ? 'Staggered FX forwards · 15–20% cash buffer' : '跨境敞口远期锁汇 · 严控顺周期杠杆',
      detail: isTw
        ? '貿易順差構築匯率底盤，但關稅言論與海外利差仍易誘發雙向急波動；保留流動性便於右側確認時果斷切換。'
        : isEn
        ? 'Trade surplus anchors FX, yet tariff headlines create sharp two-way swings; dry powder captures regime pivots.'
        : '贸易盈余托底汇率底盘，但外部关税与利差波动仍易诱发双向急震；预留机动现金等待内需右侧确认。',
      invalidation: isTw ? '證偽條件：中美利差顯著收窄且外資趨勢性大規模回流。' : isEn ? 'Invalidated on sharp US-CN spread compression.' : '证伪锚点：中外利差大幅收窄且跨境资金连续趋势性流入。',
    },
  ];

  // Falsifiable Leading Watchlist
  const watchlist: PanoramaWatchItem[] = [
    {
      id: 'w_pmi',
      metric: isTw ? '製造業 PMI' : isEn ? 'Mfg PMI' : '制造业 PMI',
      current: vPmi.toFixed(1),
      threshold: '≥ 50.5 (2M)',
      signalMeaning: isTw ? '確認景氣跨過榮枯線並邁向主動擴張' : isEn ? 'Confirms durable expansion phase' : '确认景气实质迈过荣枯线并走向主动扩张',
    },
    {
      id: 'w_m1',
      metric: isTw ? 'M1–社融活化差' : isEn ? 'M1–TSF Gap' : 'M1–社融活化差',
      current: fmtSigned(creditActivationGap, 1, 'pp'),
      threshold: '≥ 0.0 pp',
      signalMeaning: isTw ? '標誌寬貨幣真正轉化為企業活期交易動能' : isEn ? 'Marks genuine credit activation' : '标志宽货币真正转化为企业活期交易动能',
    },
    {
      id: 'w_core',
      metric: isTw ? '核心 CPI 同比' : isEn ? 'Core CPI YoY' : '核心 CPI 同比',
      current: `${vCoreCpi.toFixed(1)}%`,
      threshold: '≥ 1.2%',
      signalMeaning: isTw ? '印證終端消費與順價能力實質修復' : isEn ? 'Confirms consumer pricing power' : '印证终端消费需求与企业顺价能力实质修复',
    },
    {
      id: 'w_sales',
      metric: isTw ? '商品房銷售額' : isEn ? 'Home Sales YoY' : '商品房销售额',
      current: fmtSigned(vHomeSales, 1, '%'),
      threshold: '≥ -5.0%',
      signalMeaning: isTw ? '宣告地產資產負債表負反饋見底' : isEn ? 'Signals housing drag bottoming' : '宣告地产资产负债表负反馈进入尾声',
    },
  ];

  const keyRiskLine = isTw
    ? '尾部風險監測：外貿高基數回落超預期 · 民間投資與地產銷售底部反覆 · PPI向終端傳導受阻 · 海外關稅與利率波動'
    : isEn
    ? 'Tail Risks: Export slowdown > base · Property/private capex drag · Blocked PPI→CPI pass-through · Tariff & global rate shocks'
    : '尾部风险监测：外贸高基数回落超预期 · 民间投资与地产销售底部反复 · 上游涨价向终端传导受阻 · 海外关税与利率扰动';

  const dataQualityBadge = isTw
    ? `19項實時序列 · 擴散度 ${diffusionBreadth}%`
    : isEn
    ? `19 Live Series · Breadth ${diffusionBreadth}%`
    : `19项实时序列 · 扩散度 ${diffusionBreadth}%`;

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
  };
}
