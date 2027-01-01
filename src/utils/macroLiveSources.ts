/**
 * Zero-cycle leaf module for live official macro bundles & global 10Y yields.
 * - NBS & PBOC unified live bundle: /api/macro/nbs-live-bundle (cached in localStorage)
 * - Global 10-economy 10Y sovereign yields: /api/macro/global-10y-yields
 *   with direct CORS-enabled WallstreetCN OTC fallback for static/APK WebView builds.
 */

import { fetchWithTimeout } from './network';

const NBS_LIVE_BUNDLE_CACHE_KEY = 'macro_nbs_live_bundle_v1';
const GLOBAL_10Y_CACHE_KEY = 'macro_global_10y_v1';

export interface NbsFaiLivePayload {
  year: number;
  throughMonth: number;
  periodLabel: string;
  faiAccumYi?: number;
  faiYoY: number;
  mfgYoY?: number;
  infraYoY?: number;
  privYoY: number;
  sourceUrl?: string;
}

export interface NbsRealEstateLivePayload {
  year: number;
  throughMonth: number;
  periodLabel: string;
  reDevInvYoY: number;
  housingStartsYoY?: number;
  homeSalesYoY?: number;
  sourceUrl?: string;
}

export interface NbsUnemploymentLivePayload {
  year: number;
  month: number;
  periodKey: string;
  rate: number;
  sourceUrl?: string;
}

export interface NbsUnemploymentBreakdownPayload {
  year: number;
  month: number;
  periodKey: string;
  national?: number;
  cities31?: number;
  age16_24?: number;
  age25_29?: number;
  age30_59?: number;
  localHukou?: number;
  nonLocalHukou?: number;
  nonLocalAgriHukou?: number;
  sourceUrl?: string;
  ageSourceUrl?: string;
}

export interface NbsOnlineRetailLivePayload {
  year: number;
  throughMonth: number;
  periodLabel: string;
  totalAccumYi?: number;
  totalYoY?: number;
  foodYoY: number;
  clothingYoY: number;
  dailyYoY: number;
  sourceUrl?: string;
}

export interface NbsRetailCategoryRaw {
  monthTotalYi: number;
  headlineYoY: number;
  goodsAboveYi?: number;
  cateringAboveYi?: number;
  cateringAboveYoY?: number;
  autoYi: number;
  autoYoY: number;
  commEquipYi: number;
  commEquipYoY: number;
  grainOilYi: number;
  grainOilYoY: number;
  tobaccoYi: number;
  tobaccoYoY: number;
}

export interface NbsRetailBreakdownLivePayload {
  periodKey: string;
  year: number;
  month: number;
  periodLabel: string;
  data: NbsRetailCategoryRaw;
  sourceUrl?: string;
}

export interface NbsConsumptionExpPayload {
  periodKey: string;
  year: number;
  quarter: number;
  periodLabel: string;
  overallAmount?: number;
  overallNominalYoY: number;
  categories: {
    food_tobacco: number;
    clothing: number;
    housing: number;
    household_goods: number;
    transport_comm: number;
    edu_culture: number;
    healthcare: number;
    other: number;
  };
  sourceUrl?: string;
}

export interface PbocReportPayload {
  periodKey: string;
  year: number;
  month: number;
  publishDate?: string;
  tsfStockTrillion?: number;
  tsfStockYoY?: number;
  tsfAccumTrillion?: number;
  tsfMonthTrillion?: number;
  govtBondAccumTrillion?: number;
  govtBondMonthTrillion?: number;
  corpBondAccumTrillion?: number;
  corpBondMonthTrillion?: number;
  rmbLoanEntityAccumTrillion?: number;
  m2YoY?: number;
  m1YoY?: number;
  m0YoY?: number;
  rmbLoanAccumTrillion?: number;
  householdLoanAccumTrillion?: number;
  householdShortAccumTrillion?: number;
  householdMediumLongAccumYi?: number;
  householdLoanMonthYi?: number;
  householdShortMonthYi?: number;
  householdMediumLongMonthYi?: number;
  sourceUrl?: string;
}

export interface PbocCreditSheetSeries {
  hh_ml_consumer: (number | null)[];
  hh_st_consumer: (number | null)[];
  hh_st_business: (number | null)[];
  hh_ml_business: (number | null)[];
}

export interface PbocCreditSheetPayload {
  latestPeriodKey: string;
  latestYear: number;
  latestMonth: number;
  publishDate?: string;
  sourceUrl?: string;
  balances: Record<string, PbocCreditSheetSeries>;
}

export interface NbsLiveBundlePayload {
  ok: boolean;
  syncedAt: number;
  fai?: NbsFaiLivePayload;
  realEstate?: NbsRealEstateLivePayload;
  unemployment?: NbsUnemploymentLivePayload;
  unemploymentBreakdown?: NbsUnemploymentBreakdownPayload;
  onlineRetail?: NbsOnlineRetailLivePayload;
  retailBreakdown?: NbsRetailBreakdownLivePayload;
  consumptionExpenditure?: NbsConsumptionExpPayload;
  pboc?: PbocReportPayload;
  householdCreditSheet?: PbocCreditSheetPayload;
}

export interface Global10yYieldsPayload {
  ok: boolean;
  syncedAt: number;
  latest: Record<string, number>;
  monthly?: Record<string, Record<string, number>>;
}

const GLOBAL_10Y_MAP: Record<string, string> = {
  'US10YR.OTC': 'us',
  'UK10YR.OTC': 'uk',
  'AU10YR.OTC': 'au',
  'IT10YR.OTC': 'it',
  'CA10YR.OTC': 'ca',
  'FR10YR.OTC': 'fr',
  'SK10YR.OTC': 'kr',
  'DE10YR.OTC': 'de',
  'CN10YR.OTC': 'cn',
  'JP10YR.OTC': 'jp',
};

function isNewerYearMonth(
  next: { year: number; month: number },
  prev?: { year: number; month: number }
): boolean {
  if (!prev) return true;
  if (next.year > prev.year) return true;
  if (next.year === prev.year && next.month >= prev.month) return true;
  return false;
}

export function loadCachedNbsLiveBundle(): NbsLiveBundlePayload | null {
  try {
    const raw = localStorage.getItem(NBS_LIVE_BUNDLE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NbsLiveBundlePayload;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function mergeAndSaveNbsLiveBundle(fresh: NbsLiveBundlePayload): NbsLiveBundlePayload {
  const prev = loadCachedNbsLiveBundle();
  const merged: NbsLiveBundlePayload = {
    ok: fresh.ok || Boolean(prev?.ok),
    syncedAt: fresh.syncedAt || Date.now(),
    fai: prev?.fai,
    realEstate: prev?.realEstate,
    unemployment: prev?.unemployment,
    onlineRetail: prev?.onlineRetail,
    retailBreakdown: prev?.retailBreakdown,
    consumptionExpenditure: prev?.consumptionExpenditure,
    pboc: prev?.pboc,
    householdCreditSheet: prev?.householdCreditSheet,
  };

  if (
    fresh.fai &&
    isNewerYearMonth(
      { year: fresh.fai.year, month: fresh.fai.throughMonth },
      prev?.fai ? { year: prev.fai.year, month: prev.fai.throughMonth } : undefined
    )
  ) {
    merged.fai = fresh.fai;
  }

  if (
    fresh.realEstate &&
    isNewerYearMonth(
      { year: fresh.realEstate.year, month: fresh.realEstate.throughMonth },
      prev?.realEstate
        ? { year: prev.realEstate.year, month: prev.realEstate.throughMonth }
        : undefined
    )
  ) {
    merged.realEstate = fresh.realEstate;
  }

  if (
    fresh.unemployment &&
    isNewerYearMonth(
      { year: fresh.unemployment.year, month: fresh.unemployment.month },
      prev?.unemployment
        ? { year: prev.unemployment.year, month: prev.unemployment.month }
        : undefined
    )
  ) {
    merged.unemployment = fresh.unemployment;
  }

  if (
    fresh.onlineRetail &&
    isNewerYearMonth(
      { year: fresh.onlineRetail.year, month: fresh.onlineRetail.throughMonth },
      prev?.onlineRetail
        ? { year: prev.onlineRetail.year, month: prev.onlineRetail.throughMonth }
        : undefined
    )
  ) {
    merged.onlineRetail = fresh.onlineRetail;
  }

  if (
    fresh.retailBreakdown &&
    isNewerYearMonth(
      { year: fresh.retailBreakdown.year, month: fresh.retailBreakdown.month },
      prev?.retailBreakdown
        ? { year: prev.retailBreakdown.year, month: prev.retailBreakdown.month }
        : undefined
    )
  ) {
    merged.retailBreakdown = fresh.retailBreakdown;
  }

  if (
    fresh.consumptionExpenditure &&
    isNewerYearMonth(
      { year: fresh.consumptionExpenditure.year, month: fresh.consumptionExpenditure.quarter * 3 },
      prev?.consumptionExpenditure
        ? {
            year: prev.consumptionExpenditure.year,
            month: prev.consumptionExpenditure.quarter * 3,
          }
        : undefined
    )
  ) {
    merged.consumptionExpenditure = fresh.consumptionExpenditure;
  }

  if (
    fresh.pboc &&
    isNewerYearMonth(
      { year: fresh.pboc.year, month: fresh.pboc.month },
      prev?.pboc ? { year: prev.pboc.year, month: prev.pboc.month } : undefined
    )
  ) {
    merged.pboc = fresh.pboc;
  }

  if (
    fresh.householdCreditSheet &&
    isNewerYearMonth(
      {
        year: fresh.householdCreditSheet.latestYear,
        month: fresh.householdCreditSheet.latestMonth,
      },
      prev?.householdCreditSheet
        ? {
            year: prev.householdCreditSheet.latestYear,
            month: prev.householdCreditSheet.latestMonth,
          }
        : undefined
    )
  ) {
    merged.householdCreditSheet = {
      ...fresh.householdCreditSheet,
      balances: {
        ...(prev?.householdCreditSheet?.balances || {}),
        ...fresh.householdCreditSheet.balances,
      },
    };
  }

  try {
    localStorage.setItem(NBS_LIVE_BUNDLE_CACHE_KEY, JSON.stringify(merged));
  } catch {}
  return merged;
}

let inFlightNbsBundle: Promise<NbsLiveBundlePayload | null> | null = null;

export async function fetchNbsLiveBundle(
  forceRefresh: boolean = false
): Promise<NbsLiveBundlePayload | null> {
  const cached = loadCachedNbsLiveBundle();
  if (
    !forceRefresh &&
    cached &&
    cached.householdCreditSheet &&
    cached.fai &&
    cached.onlineRetail &&
    Date.now() - cached.syncedAt < 10 * 60 * 1000
  ) {
    return cached;
  }
  if (!forceRefresh && inFlightNbsBundle) {
    return inFlightNbsBundle;
  }

  const task = (async () => {
    try {
      const url = forceRefresh
        ? `/api/macro/nbs-live-bundle?force=1&_t=${Date.now()}`
        : '/api/macro/nbs-live-bundle';
      const res = await fetchWithTimeout(url, { cache: 'no-store' }, 15000);
      if (res.ok) {
        const json = (await res.json()) as NbsLiveBundlePayload;
        if (json && json.ok) {
          return mergeAndSaveNbsLiveBundle(json);
        }
      }
    } catch {}
    return cached;
  })();

  if (!forceRefresh) {
    inFlightNbsBundle = task;
    task.finally(() => {
      if (inFlightNbsBundle === task) inFlightNbsBundle = null;
    });
  }
  return task;
}

export function loadCachedGlobal10yYields(): Global10yYieldsPayload | null {
  try {
    const raw = localStorage.getItem(GLOBAL_10Y_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Global10yYieldsPayload;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function mergeAndSaveGlobal10y(fresh: Global10yYieldsPayload): Global10yYieldsPayload {
  const prev = loadCachedGlobal10yYields();
  const latest: Record<string, number> = { ...(prev?.latest || {}), ...(fresh.latest || {}) };
  const monthly: Record<string, Record<string, number>> = { ...(prev?.monthly || {}) };
  if (fresh.monthly) {
    for (const [id, series] of Object.entries(fresh.monthly)) {
      if (series && typeof series === 'object') {
        monthly[id] = { ...(monthly[id] || {}), ...series };
      }
    }
  }
  const merged: Global10yYieldsPayload = {
    ok: Object.keys(latest).length >= 5,
    syncedAt: fresh.syncedAt || Date.now(),
    latest,
    monthly: Object.keys(monthly).length > 0 ? monthly : undefined,
  };
  try {
    localStorage.setItem(GLOBAL_10Y_CACHE_KEY, JSON.stringify(merged));
  } catch {}
  return merged;
}

async function fetchGlobal10yDirectWscn(withHistory: boolean): Promise<Global10yYieldsPayload | null> {
  try {
    const codes = Object.keys(GLOBAL_10Y_MAP);
    const realRes = await fetchWithTimeout(
      `https://api-ddc-wscn.awtmt.com/market/real?prod_code=${codes.join(',')}&fields=prod_name,last_px,update_time`,
      { cache: 'no-store' },
      7000
    );
    if (!realRes.ok) return null;
    const realJson = (await realRes.json()) as {
      data?: { snapshot?: Record<string, unknown[]> };
    };
    const snap = realJson?.data?.snapshot;
    const latest: Record<string, number> = {};
    if (snap) {
      for (const [prod, id] of Object.entries(GLOBAL_10Y_MAP)) {
        const row = snap[prod];
        const px = Array.isArray(row) ? Number(row[1]) : NaN;
        if (Number.isFinite(px) && px > -2 && px < 15) {
          latest[id] = Number(px.toFixed(2));
        }
      }
    }
    const monthly: Record<string, Record<string, number>> = {};
    if (withHistory) {
      await Promise.all(
        codes.map(async (prod) => {
          const id = GLOBAL_10Y_MAP[prod];
          try {
            const kRes = await fetchWithTimeout(
              `https://api-ddc-wscn.awtmt.com/market/kline?prod_code=${prod}&tick_count=20&period_type=2592000&fields=tick_at,close_px`,
              { cache: 'no-store' },
              6000
            );
            if (!kRes.ok) return;
            const kJson = (await kRes.json()) as {
              data?: { candle?: Record<string, { lines?: number[][] }> };
            };
            const lines = kJson?.data?.candle?.[prod]?.lines;
            if (!Array.isArray(lines)) return;
            const out: Record<string, number> = {};
            for (const pair of lines) {
              if (!Array.isArray(pair) || pair.length < 2) continue;
              const a = Number(pair[0]);
              const b = Number(pair[1]);
              const ts = a > 1e8 ? a : b > 1e8 ? b : NaN;
              const px = a > 1e8 ? b : a;
              if (!Number.isFinite(px) || !Number.isFinite(ts) || px <= -2 || px >= 15) continue;
              const d = new Date(ts * 1000);
              const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
              out[ym] = Number(px.toFixed(2));
            }
            if (Object.keys(out).length > 0) monthly[id] = out;
          } catch {}
        })
      );
    }
    if (Object.keys(latest).length >= 5) {
      return {
        ok: true,
        syncedAt: Date.now(),
        latest,
        monthly: withHistory && Object.keys(monthly).length > 0 ? monthly : undefined,
      };
    }
  } catch {}
  return null;
}

export async function fetchGlobal10yYields(
  forceRefresh: boolean = false,
  withHistory: boolean = false
): Promise<Global10yYieldsPayload | null> {
  const cached = loadCachedGlobal10yYields();
  const hasHistory = Boolean(cached?.monthly && Object.keys(cached.monthly).length >= 6);
  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.syncedAt < 5 * 60 * 1000 &&
    (!withHistory || hasHistory)
  ) {
    return cached;
  }

  try {
    const params = new URLSearchParams();
    if (forceRefresh) params.set('force', '1');
    if (withHistory) params.set('withHistory', '1');
    const qs = params.toString();
    const res = await fetchWithTimeout(
      qs ? `/api/macro/global-10y-yields?${qs}` : '/api/macro/global-10y-yields',
      { cache: 'no-store' },
      8500
    );
    if (res.ok) {
      const json = (await res.json()) as Global10yYieldsPayload;
      if (json && json.ok && json.latest && Object.keys(json.latest).length >= 5) {
        return mergeAndSaveGlobal10y(json);
      }
    }
  } catch {}

  const direct = await fetchGlobal10yDirectWscn(withHistory);
  if (direct) {
    return mergeAndSaveGlobal10y(direct);
  }
  return cached;
}

/**
 * Exact contribution-point formula from NBS monthly retail category table:
 *   delta_i = C_i - C_i / (1 + g_i / 100)
 *   baseTotal = T / (1 + g_T / 100)
 *   contrib_i (pct pt) = (delta_i / baseTotal) * 100
 * Residual categories balance strictly to headlineYoY.
 */
export function computeRetailContributionsFromNbs(raw: NbsRetailCategoryRaw): {
  auto: number;
  comm_equip: number;
  grain_oil_food: number;
  tobacco_liquor: number;
  other_12_above: number;
  above_catering: number;
  below_quota: number;
  rscg_yoy: number;
} {
  const headline = Number(raw.headlineYoY.toFixed(1));
  const denomTotal = 1 + raw.headlineYoY / 100;
  const baseTotal = denomTotal > 0.1 ? raw.monthTotalYi / denomTotal : raw.monthTotalYi;

  const contrib = (currYi: number, yoyPct: number): number => {
    const denom = 1 + yoyPct / 100;
    if (denom <= 0.1 || baseTotal <= 0) return 0;
    return Number((((currYi - currYi / denom) / baseTotal) * 100).toFixed(2));
  };

  const auto = contrib(raw.autoYi, raw.autoYoY);
  const comm_equip = contrib(raw.commEquipYi, raw.commEquipYoY);
  const grain_oil_food = contrib(raw.grainOilYi, raw.grainOilYoY);
  const tobacco_liquor = contrib(raw.tobaccoYi, raw.tobaccoYoY);
  const above_catering =
    typeof raw.cateringAboveYi === 'number' && typeof raw.cateringAboveYoY === 'number'
      ? contrib(raw.cateringAboveYi, raw.cateringAboveYoY)
      : 0;

  // Approximate remaining above-quota goods contribution proportionally against baseline residual
  const listedGoodsYi = raw.autoYi + raw.commEquipYi + raw.grainOilYi + raw.tobaccoYi;
  const otherGoodsYi =
    typeof raw.goodsAboveYi === 'number' && raw.goodsAboveYi > listedGoodsYi
      ? raw.goodsAboveYi - listedGoodsYi
      : 0;
  const knownGoodsContrib = auto + comm_equip + grain_oil_food + tobacco_liquor;
  const residualHeadline = headline - knownGoodsContrib - above_catering;
  const goodsWeight =
    otherGoodsYi > 0 && raw.monthTotalYi > 0
      ? Math.min(0.45, Math.max(0.12, otherGoodsYi / raw.monthTotalYi))
      : 0.22;
  const other_12_above = Number((residualHeadline * goodsWeight).toFixed(2));
  const below_quota = Number((residualHeadline - other_12_above).toFixed(2));

  return {
    auto,
    comm_equip,
    grain_oil_food,
    tobacco_liquor,
    other_12_above,
    above_catering,
    below_quota,
    rscg_yoy: headline,
  };
}
