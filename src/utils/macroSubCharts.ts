/**
 * Live-synced annual comparison datasets for Macro Analysis drill-downs:
 *  1) Private vs Non-Private Fixed Asset Investment share of total FAI (2016–present)
 *  2) Online physical goods retail YoY growth by category: 吃类 / 穿类 / 用类 (2024–present)
 *
 * Historical baselines are calibrated to National Bureau of Statistics (NBS / 国家统计局)
 * published releases; live updates are synced from /api/macro/nbs-extras and cached locally.
 */

import { fetchWithTimeout } from './network';
import {
  MajorMacroMatrixDataset,
  fetchLiveMajorMacroMatrix,
  loadCachedMajorMacroMatrix,
} from './financeService';
import { fetchNbsLiveBundle } from './macroLiveSources';

const NBS_EXTRAS_CACHE_KEY = 'macro_nbs_extras_v1';

export interface NbsExtrasData {
  ok: boolean;
  syncedAt: number;
  fai?: {
    year: number;
    throughMonth: number;
    periodLabel: string;
    faiAccumYi?: number;
    faiYoY: number;
    privYoY: number;
    sourceUrl?: string;
  };
  onlineRetail?: {
    year: number;
    throughMonth: number;
    periodLabel: string;
    totalAccumYi?: number;
    totalYoY?: number;
    foodYoY: number;
    clothingYoY: number;
    dailyYoY: number;
    sourceUrl?: string;
  };
}

export interface PrivateInvSharePoint {
  year: number;
  throughMonth: number; // 12 = full year, <12 = YTD cumulative months
  isPartial: boolean;
  periodTagZh: string; // e.g. '全年' or '1-11月'
  periodTagEn: string; // e.g. 'Full Year' or 'Jan–Nov'
  privateSharePct: number;
  nonPrivateSharePct: number;
  privateYoY: number | null;
  faiYoY: number | null;
  privateAccumYi: number | null;
  faiAccumYi: number | null;
  deltaPrivatePt: number | null; // vs prior year in percentage points
  isDerivedFromYoY: boolean;
}

export interface OnlineRetailCategoryPoint {
  year: number;
  throughMonth: number;
  isPartial: boolean;
  periodTagZh: string;
  periodTagEn: string;
  foodYoY: number;
  clothingYoY: number;
  dailyYoY: number;
  totalYoY: number | null;
  totalAccumYi: number | null;
}

// Official NBS annual published amounts (亿元, 不含农户固定资产投资口径, 统计公报公布值)
// Note: 2019 onward reflects NBS comparable-caliber base revisions; YoY uses official published comparable-caliber rates.
const PRIVATE_INV_SHARE_HISTORY: Array<{
  year: number;
  privateAccumYi: number;
  faiAccumYi: number;
  privateYoY: number;
  faiYoY: number;
}> = [
  { year: 2016, privateAccumYi: 365219, faiAccumYi: 596501, privateYoY: 3.2, faiYoY: 8.1 },
  { year: 2017, privateAccumYi: 381510, faiAccumYi: 631684, privateYoY: 6.0, faiYoY: 7.2 },
  { year: 2018, privateAccumYi: 394051, faiAccumYi: 635636, privateYoY: 8.7, faiYoY: 5.9 },
  { year: 2019, privateAccumYi: 311159, faiAccumYi: 551478, privateYoY: 4.7, faiYoY: 5.4 },
  { year: 2020, privateAccumYi: 289264, faiAccumYi: 518907, privateYoY: 1.0, faiYoY: 2.9 },
  { year: 2021, privateAccumYi: 307659, faiAccumYi: 544547, privateYoY: 7.0, faiYoY: 4.9 },
  { year: 2022, privateAccumYi: 310145, faiAccumYi: 572138, privateYoY: 0.9, faiYoY: 5.1 },
  { year: 2023, privateAccumYi: 253544, faiAccumYi: 503036, privateYoY: -0.4, faiYoY: 3.0 },
  { year: 2024, privateAccumYi: 257574, faiAccumYi: 514374, privateYoY: -0.1, faiYoY: 3.2 },
];

// Comparable-caliber YoY anchors for years published after 2024 annual release
const PRIVATE_INV_YOY_BASELINE: Record<
  number,
  { throughMonth: number; faiYoY: number; privYoY: number; faiAccumYi: number | null }
> = {
  2025: { throughMonth: 12, faiYoY: -3.8, privYoY: -6.4, faiAccumYi: 485186 },
  2026: { throughMonth: 11, faiYoY: -8.9, privYoY: -12.1, faiAccumYi: 395107 },
};

// Official NBS online physical goods retail YoY growth — Full-Year (2016–2025, 100% stats.gov.cn)
const ONLINE_RETAIL_ANNUAL_BASELINE: Array<{
  year: number;
  throughMonth: number;
  foodYoY: number;
  clothingYoY: number;
  dailyYoY: number;
  totalYoY: number;
  totalAccumYi: number;
}> = [
  { year: 2016, throughMonth: 12, foodYoY: 28.5, clothingYoY: 18.1, dailyYoY: 28.8, totalYoY: 25.6, totalAccumYi: 41944 },
  { year: 2017, throughMonth: 12, foodYoY: 28.6, clothingYoY: 20.3, dailyYoY: 30.8, totalYoY: 28.0, totalAccumYi: 54806 },
  { year: 2018, throughMonth: 12, foodYoY: 33.8, clothingYoY: 22.0, dailyYoY: 25.9, totalYoY: 25.4, totalAccumYi: 70198 },
  { year: 2019, throughMonth: 12, foodYoY: 30.9, clothingYoY: 15.4, dailyYoY: 19.8, totalYoY: 19.5, totalAccumYi: 85239 },
  { year: 2020, throughMonth: 12, foodYoY: 30.6, clothingYoY: 5.8, dailyYoY: 16.2, totalYoY: 14.8, totalAccumYi: 97590 },
  { year: 2021, throughMonth: 12, foodYoY: 17.8, clothingYoY: 8.3, dailyYoY: 12.5, totalYoY: 12.0, totalAccumYi: 108042 },
  { year: 2022, throughMonth: 12, foodYoY: 16.1, clothingYoY: 3.5, dailyYoY: 5.7, totalYoY: 6.2, totalAccumYi: 119642 },
  { year: 2023, throughMonth: 12, foodYoY: 11.2, clothingYoY: 10.8, dailyYoY: 7.1, totalYoY: 8.4, totalAccumYi: 130174 },
  { year: 2024, throughMonth: 12, foodYoY: 16.0, clothingYoY: 1.5, dailyYoY: 6.3, totalYoY: 6.5, totalAccumYi: 130816 },
  { year: 2025, throughMonth: 12, foodYoY: 14.5, clothingYoY: 1.9, dailyYoY: 4.1, totalYoY: 5.2, totalAccumYi: 130923 },
];

// Official NBS cumulative monthly releases (吃类/穿类/用类/网上商品整体, 2025-11 through 2026-11 + historical 1-11月)
interface OnlineRetailMonthlyEntry {
  year: number;
  throughMonth: number;
  foodYoY: number;
  clothingYoY: number;
  dailyYoY: number;
  totalYoY: number | null;
  totalAccumYi: number | null;
}

const ONLINE_RETAIL_MONTHLY_BASELINE: OnlineRetailMonthlyEntry[] = [
  // Historical same-month (1-11月) anchors (stats.gov.cn)
  { year: 2021, throughMonth: 11, foodYoY: 18.8, clothingYoY: 11.1, dailyYoY: 13.1, totalYoY: 13.2, totalAccumYi: 98056 },
  { year: 2022, throughMonth: 11, foodYoY: 15.1, clothingYoY: 3.4, dailyYoY: 6.1, totalYoY: 6.4, totalAccumYi: 108098 },
  { year: 2023, throughMonth: 11, foodYoY: 12.0, clothingYoY: 9.2, dailyYoY: 7.5, totalYoY: 8.3, totalAccumYi: 117709 },
  { year: 2024, throughMonth: 11, foodYoY: 16.2, clothingYoY: 2.8, dailyYoY: 6.3, totalYoY: 6.8, totalAccumYi: 118059 },
  // Recent 12 official cumulative releases (2025-11 to 2026-11; Jan-Feb combined per NBS convention)
  { year: 2025, throughMonth: 11, foodYoY: 14.9, clothingYoY: 3.5, dailyYoY: 4.4, totalYoY: 5.7, totalAccumYi: 118193 },
  { year: 2025, throughMonth: 12, foodYoY: 14.5, clothingYoY: 1.9, dailyYoY: 4.1, totalYoY: 5.2, totalAccumYi: 130923 },
  { year: 2026, throughMonth: 2, foodYoY: 20.7, clothingYoY: 18.0, dailyYoY: 4.7, totalYoY: 10.3, totalAccumYi: null },
  { year: 2026, throughMonth: 3, foodYoY: 17.2, clothingYoY: 11.6, dailyYoY: 3.6, totalYoY: 7.5, totalAccumYi: 31614 },
  { year: 2026, throughMonth: 4, foodYoY: 15.6, clothingYoY: 6.8, dailyYoY: 2.6, totalYoY: 5.7, totalAccumYi: 41185 },
  { year: 2026, throughMonth: 5, foodYoY: 15.5, clothingYoY: 7.2, dailyYoY: 1.6, totalYoY: 5.0, totalAccumYi: 52718 },
  { year: 2026, throughMonth: 6, foodYoY: 16.8, clothingYoY: 6.2, dailyYoY: 1.3, totalYoY: 4.8, totalAccumYi: 64296 },
  { year: 2026, throughMonth: 7, foodYoY: 16.9, clothingYoY: 5.8, dailyYoY: 1.1, totalYoY: 4.6, totalAccumYi: 73965 },
  { year: 2026, throughMonth: 8, foodYoY: 15.9, clothingYoY: 4.9, dailyYoY: 1.1, totalYoY: 4.3, totalAccumYi: 84195 },
  { year: 2026, throughMonth: 9, foodYoY: 15.8, clothingYoY: 3.4, dailyYoY: 0.8, totalYoY: 3.8, totalAccumYi: 95060 },
  { year: 2026, throughMonth: 10, foodYoY: 15.3, clothingYoY: 1.8, dailyYoY: 0.1, totalYoY: 2.9, totalAccumYi: 107274 },
  { year: 2026, throughMonth: 11, foodYoY: 14.7, clothingYoY: 1.7, dailyYoY: -0.4, totalYoY: 2.5, totalAccumYi: 118710 },
];

const ONLINE_RETAIL_MONTHLY_CACHE_KEY = 'macro_online_retail_monthly_v1';

// Legacy 3-point annual summary anchor used by buildOnlineRetailCategorySeries
const ONLINE_RETAIL_BASELINE: Array<{
  year: number;
  throughMonth: number;
  foodYoY: number;
  clothingYoY: number;
  dailyYoY: number;
  totalYoY: number;
  totalAccumYi: number;
}> = [
  { year: 2024, throughMonth: 12, foodYoY: 16.0, clothingYoY: 1.5, dailyYoY: 6.3, totalYoY: 6.5, totalAccumYi: 130816 },
  { year: 2025, throughMonth: 12, foodYoY: 14.5, clothingYoY: 1.9, dailyYoY: 4.1, totalYoY: 5.2, totalAccumYi: 130923 },
  { year: 2026, throughMonth: 11, foodYoY: 14.7, clothingYoY: 1.7, dailyYoY: -0.4, totalYoY: 2.5, totalAccumYi: 118710 },
];

const MONTHS_SHORT_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatPeriodTags(throughMonth: number): { periodTagZh: string; periodTagEn: string } {
  if (throughMonth >= 12) {
    return { periodTagZh: '全年', periodTagEn: 'Full Year' };
  }
  if (throughMonth <= 1) {
    return { periodTagZh: '1月', periodTagEn: 'Jan' };
  }
  return {
    periodTagZh: `1-${throughMonth}月`,
    periodTagEn: `Jan–${MONTHS_SHORT_EN[throughMonth - 1] || throughMonth}`,
  };
}

export function loadCachedNbsExtras(): NbsExtrasData | null {
  try {
    const raw = localStorage.getItem(NBS_EXTRAS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NbsExtrasData;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveCachedNbsExtras(fresh: NbsExtrasData): NbsExtrasData {
  const prev = loadCachedNbsExtras();
  const merged: NbsExtrasData = {
    ok: fresh.ok || Boolean(prev?.ok),
    syncedAt: fresh.syncedAt || Date.now(),
    fai: prev?.fai,
    onlineRetail: prev?.onlineRetail,
  };
  if (fresh.fai) {
    if (
      !prev?.fai ||
      fresh.fai.year > prev.fai.year ||
      (fresh.fai.year === prev.fai.year && fresh.fai.throughMonth >= prev.fai.throughMonth)
    ) {
      merged.fai = fresh.fai;
    }
  }
  if (fresh.onlineRetail) {
    if (
      !prev?.onlineRetail ||
      fresh.onlineRetail.year > prev.onlineRetail.year ||
      (fresh.onlineRetail.year === prev.onlineRetail.year &&
        fresh.onlineRetail.throughMonth >= prev.onlineRetail.throughMonth)
    ) {
      merged.onlineRetail = fresh.onlineRetail;
    }
  }
  try {
    localStorage.setItem(NBS_EXTRAS_CACHE_KEY, JSON.stringify(merged));
  } catch {}
  return merged;
}

export async function fetchNbsExtrasLive(forceRefresh: boolean = false): Promise<NbsExtrasData | null> {
  const cached = loadCachedNbsExtras();
  if (!forceRefresh && cached && Date.now() - cached.syncedAt < 10 * 60 * 1000) {
    return cached;
  }
  const bundle = await fetchNbsLiveBundle(forceRefresh);
  if (bundle && (bundle.fai || bundle.onlineRetail)) {
    return saveCachedNbsExtras({
      ok: true,
      syncedAt: bundle.syncedAt,
      fai: bundle.fai
        ? {
            year: bundle.fai.year,
            throughMonth: bundle.fai.throughMonth,
            periodLabel: bundle.fai.periodLabel,
            faiAccumYi: bundle.fai.faiAccumYi,
            faiYoY: bundle.fai.faiYoY,
            privYoY: bundle.fai.privYoY,
            sourceUrl: bundle.fai.sourceUrl,
          }
        : undefined,
      onlineRetail: bundle.onlineRetail,
    });
  }
  try {
    const url = forceRefresh ? '/api/macro/nbs-extras?force=1' : '/api/macro/nbs-extras';
    const res = await fetchWithTimeout(url, { cache: 'no-store' }, 15000);
    if (res.ok) {
      const json = (await res.json()) as NbsExtrasData;
      if (json && json.ok) {
        return saveCachedNbsExtras(json);
      }
    }
  } catch {}
  return cached;
}

function extractLatestMatrixYoyByYear(
  matrix: MajorMacroMatrixDataset | null
): Map<number, { throughMonth: number; faiYoY: number; privYoY: number }> {
  const map = new Map<number, { throughMonth: number; faiYoY: number; privYoY: number }>();
  if (!matrix?.periodKeys?.length) return map;
  const allRows = matrix.groups.flatMap((g) => g.rows);
  const faiRow = allRows.find((r) => r.id === 'fai');
  const privRow = allRows.find((r) => r.id === 'priv_inv');
  if (!faiRow || !privRow) return map;

  matrix.periodKeys.forEach((pk, idx) => {
    const m = /^(\d{4})-(\d{2})/.exec(pk);
    if (!m) return;
    const yr = Number(m[1]);
    const mo = Number(m[2]);
    if (yr < 2025) return;
    const fv = faiRow.values[idx];
    const pv = privRow.values[idx];
    if (typeof fv !== 'number' || !Number.isFinite(fv) || typeof pv !== 'number' || !Number.isFinite(pv)) {
      return;
    }
    const existing = map.get(yr);
    if (!existing || mo >= existing.throughMonth) {
      map.set(yr, { throughMonth: mo, faiYoY: fv, privYoY: pv });
    }
  });
  return map;
}

export function buildPrivateInvShareSeries(
  extras?: NbsExtrasData | null,
  matrix?: MajorMacroMatrixDataset | null
): PrivateInvSharePoint[] {
  const points: PrivateInvSharePoint[] = [];

  for (const base of PRIVATE_INV_SHARE_HISTORY) {
    const prev = points[points.length - 1];
    const rawPct = (base.privateAccumYi / base.faiAccumYi) * 100;
    const privPct = Number(rawPct.toFixed(1));
    const nonPrivPct = Number((100 - privPct).toFixed(1));
    points.push({
      year: base.year,
      throughMonth: 12,
      isPartial: false,
      periodTagZh: '全年',
      periodTagEn: 'Full Year',
      privateSharePct: privPct,
      nonPrivateSharePct: nonPrivPct,
      privateYoY: base.privateYoY,
      faiYoY: base.faiYoY,
      privateAccumYi: base.privateAccumYi,
      faiAccumYi: base.faiAccumYi,
      deltaPrivatePt: prev ? Number((privPct - prev.privateSharePct).toFixed(1)) : null,
      isDerivedFromYoY: false,
    });
  }

  // Merge YoY anchors for 2025+ from baseline, matrix cache, and live NBS release (newest wins)
  const post2024 = new Map<
    number,
    { throughMonth: number; faiYoY: number; privYoY: number; faiAccumYi: number | null }
  >();
  for (const [yrStr, entry] of Object.entries(PRIVATE_INV_YOY_BASELINE)) {
    post2024.set(Number(yrStr), { ...entry });
  }

  const fromMatrix = extractLatestMatrixYoyByYear(matrix ?? loadCachedMajorMacroMatrix());
  for (const [yr, mEntry] of fromMatrix.entries()) {
    const curr = post2024.get(yr);
    if (!curr || mEntry.throughMonth > curr.throughMonth) {
      post2024.set(yr, {
        throughMonth: mEntry.throughMonth,
        faiYoY: mEntry.faiYoY,
        privYoY: mEntry.privYoY,
        faiAccumYi: curr?.faiAccumYi ?? null,
      });
    }
  }

  const nbsFai = extras?.fai;
  if (nbsFai && nbsFai.year >= 2025) {
    const curr = post2024.get(nbsFai.year);
    if (!curr || nbsFai.throughMonth >= curr.throughMonth) {
      post2024.set(nbsFai.year, {
        throughMonth: nbsFai.throughMonth,
        faiYoY: nbsFai.faiYoY,
        privYoY: nbsFai.privYoY,
        faiAccumYi: nbsFai.faiAccumYi ?? curr?.faiAccumYi ?? null,
      });
    }
  }

  // Chain exact unrounded private share using NBS comparable-caliber formula:
  //   S_t = S_{t-1} * (1 + g_priv_t) / (1 + g_fai_t)
  const lastHist = PRIVATE_INV_SHARE_HISTORY[PRIVATE_INV_SHARE_HISTORY.length - 1];
  let prevRawShare = (lastHist.privateAccumYi / lastHist.faiAccumYi) * 100;
  const sortedYears = Array.from(post2024.keys()).sort((a, b) => a - b);
  for (const yr of sortedYears) {
    const entry = post2024.get(yr)!;
    const denom = 1 + entry.faiYoY / 100;
    const rawShare =
      denom > 0.1
        ? Math.max(5, Math.min(95, prevRawShare * ((1 + entry.privYoY / 100) / denom)))
        : prevRawShare;
    const privPct = Number(rawShare.toFixed(1));
    const nonPrivPct = Number((100 - privPct).toFixed(1));
    const prevDisplay = points[points.length - 1]?.privateSharePct ?? privPct;
    const tags = formatPeriodTags(entry.throughMonth);
    const privAccumYi =
      entry.faiAccumYi !== null ? Math.round((entry.faiAccumYi * rawShare) / 100) : null;

    points.push({
      year: yr,
      throughMonth: entry.throughMonth,
      isPartial: entry.throughMonth < 12,
      periodTagZh: tags.periodTagZh,
      periodTagEn: tags.periodTagEn,
      privateSharePct: privPct,
      nonPrivateSharePct: nonPrivPct,
      privateYoY: Number(entry.privYoY.toFixed(1)),
      faiYoY: Number(entry.faiYoY.toFixed(1)),
      privateAccumYi: privAccumYi,
      faiAccumYi: entry.faiAccumYi,
      deltaPrivatePt: Number((privPct - prevDisplay).toFixed(1)),
      isDerivedFromYoY: true,
    });

    if (entry.throughMonth >= 12) {
      prevRawShare = rawShare;
    }
  }

  return points;
}

export async function fetchPrivateInvShareSeries(
  forceRefresh: boolean = false
): Promise<{ points: PrivateInvSharePoint[]; syncedAt: number | null }> {
  const [extras, matrix] = await Promise.all([
    fetchNbsExtrasLive(forceRefresh),
    forceRefresh
      ? fetchLiveMajorMacroMatrix(true).catch(() => loadCachedMajorMacroMatrix())
      : Promise.resolve(loadCachedMajorMacroMatrix()),
  ]);
  return {
    points: buildPrivateInvShareSeries(extras, matrix),
    syncedAt: extras?.syncedAt ?? null,
  };
}

export function buildOnlineRetailCategorySeries(
  extras?: NbsExtrasData | null
): OnlineRetailCategoryPoint[] {
  const byYear = new Map<
    number,
    {
      year: number;
      throughMonth: number;
      foodYoY: number;
      clothingYoY: number;
      dailyYoY: number;
      totalYoY: number | null;
      totalAccumYi: number | null;
    }
  >();

  for (const row of ONLINE_RETAIL_BASELINE) {
    byYear.set(row.year, { ...row });
  }

  const live = extras?.onlineRetail;
  if (live && live.year >= 2024) {
    const curr = byYear.get(live.year);
    if (!curr || live.throughMonth >= curr.throughMonth) {
      byYear.set(live.year, {
        year: live.year,
        throughMonth: live.throughMonth,
        foodYoY: Number(live.foodYoY.toFixed(1)),
        clothingYoY: Number(live.clothingYoY.toFixed(1)),
        dailyYoY: Number(live.dailyYoY.toFixed(1)),
        totalYoY:
          typeof live.totalYoY === 'number' && Number.isFinite(live.totalYoY)
            ? Number(live.totalYoY.toFixed(1))
            : curr?.totalYoY ?? null,
        totalAccumYi:
          typeof live.totalAccumYi === 'number' && Number.isFinite(live.totalAccumYi)
            ? live.totalAccumYi
            : curr?.totalAccumYi ?? null,
      });
    }
  }

  return Array.from(byYear.values())
    .sort((a, b) => a.year - b.year)
    .map((item) => {
      const tags = formatPeriodTags(item.throughMonth);
      return {
        ...item,
        isPartial: item.throughMonth < 12,
        periodTagZh: tags.periodTagZh,
        periodTagEn: tags.periodTagEn,
      };
    });
}

export async function fetchOnlineRetailCategorySeries(
  forceRefresh: boolean = false
): Promise<{ points: OnlineRetailCategoryPoint[]; syncedAt: number | null }> {
  const extras = await fetchNbsExtrasLive(forceRefresh);
  return {
    points: buildOnlineRetailCategorySeries(extras),
    syncedAt: extras?.syncedAt ?? null,
  };
}

export interface OnlineRetailViews {
  latestYear: number;
  latestThroughMonth: number;
  latestPeriodTagZh: string;
  latestPeriodTagEn: string;
  threeYearSameMonth: OnlineRetailCategoryPoint[];
  fiveYearSameMonth: OnlineRetailCategoryPoint[];
  recentYearMonthly: OnlineRetailCategoryPoint[];
  since2016Annual: OnlineRetailCategoryPoint[];
}

function loadCachedOnlineRetailMonthly(): OnlineRetailMonthlyEntry[] {
  try {
    const raw = localStorage.getItem(ONLINE_RETAIL_MONTHLY_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is OnlineRetailMonthlyEntry =>
        x &&
        Number.isFinite(x.year) &&
        Number.isFinite(x.throughMonth) &&
        Number.isFinite(x.foodYoY) &&
        Number.isFinite(x.clothingYoY) &&
        Number.isFinite(x.dailyYoY)
    );
  } catch {
    return [];
  }
}

function saveOnlineRetailMonthlyEntry(entry: OnlineRetailMonthlyEntry): void {
  try {
    const map = new Map<string, OnlineRetailMonthlyEntry>();
    for (const item of loadCachedOnlineRetailMonthly()) {
      map.set(`${item.year}-${String(item.throughMonth).padStart(2, '0')}`, item);
    }
    map.set(`${entry.year}-${String(entry.throughMonth).padStart(2, '0')}`, entry);
    localStorage.setItem(ONLINE_RETAIL_MONTHLY_CACHE_KEY, JSON.stringify(Array.from(map.values())));
  } catch {}
}

function toCategoryPoint(item: OnlineRetailMonthlyEntry): OnlineRetailCategoryPoint {
  const tags = formatPeriodTags(item.throughMonth);
  return {
    year: item.year,
    throughMonth: item.throughMonth,
    isPartial: item.throughMonth < 12,
    periodTagZh: tags.periodTagZh,
    periodTagEn: tags.periodTagEn,
    foodYoY: Number(item.foodYoY.toFixed(1)),
    clothingYoY: Number(item.clothingYoY.toFixed(1)),
    dailyYoY: Number(item.dailyYoY.toFixed(1)),
    totalYoY:
      typeof item.totalYoY === 'number' && Number.isFinite(item.totalYoY)
        ? Number(item.totalYoY.toFixed(1))
        : null,
    totalAccumYi:
      typeof item.totalAccumYi === 'number' && Number.isFinite(item.totalAccumYi)
        ? item.totalAccumYi
        : null,
  };
}

export function buildOnlineRetailViews(extras?: NbsExtrasData | null): OnlineRetailViews {
  // Merge annual baselines + monthly baselines + cached live entries + fresh live payload
  const monthlyMap = new Map<string, OnlineRetailMonthlyEntry>();
  const keyOf = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

  for (const row of ONLINE_RETAIL_ANNUAL_BASELINE) {
    monthlyMap.set(keyOf(row.year, 12), { ...row });
  }
  for (const row of ONLINE_RETAIL_MONTHLY_BASELINE) {
    monthlyMap.set(keyOf(row.year, row.throughMonth), { ...row });
  }
  for (const row of loadCachedOnlineRetailMonthly()) {
    monthlyMap.set(keyOf(row.year, row.throughMonth), { ...row });
  }

  const live = extras?.onlineRetail;
  if (live && live.year >= 2024 && live.throughMonth >= 1 && live.throughMonth <= 12) {
    const k = keyOf(live.year, live.throughMonth);
    const prev = monthlyMap.get(k);
    const liveEntry: OnlineRetailMonthlyEntry = {
      year: live.year,
      throughMonth: live.throughMonth,
      foodYoY: Number(live.foodYoY.toFixed(1)),
      clothingYoY: Number(live.clothingYoY.toFixed(1)),
      dailyYoY: Number(live.dailyYoY.toFixed(1)),
      totalYoY:
        typeof live.totalYoY === 'number' && Number.isFinite(live.totalYoY)
          ? Number(live.totalYoY.toFixed(1))
          : prev?.totalYoY ?? null,
      totalAccumYi:
        typeof live.totalAccumYi === 'number' && Number.isFinite(live.totalAccumYi)
          ? live.totalAccumYi
          : prev?.totalAccumYi ?? null,
    };
    monthlyMap.set(k, liveEntry);
    saveOnlineRetailMonthlyEntry(liveEntry);
  }

  const allSorted = Array.from(monthlyMap.values()).sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.throughMonth - b.throughMonth
  );
  const latestEntry = allSorted[allSorted.length - 1];
  const latestYear = latestEntry.year;
  const targetMonth = latestEntry.throughMonth;
  const latestTags = formatPeriodTags(targetMonth);

  // Helper to collect N years matching targetMonth (falling back to full-year only if exact month missing)
  const buildSameMonthYears = (spanYears: number): OnlineRetailCategoryPoint[] => {
    const res: OnlineRetailCategoryPoint[] = [];
    for (let yr = latestYear - spanYears + 1; yr <= latestYear; yr++) {
      const exact = monthlyMap.get(keyOf(yr, targetMonth));
      if (exact) {
        res.push(toCategoryPoint(exact));
      } else {
        const fullYear = monthlyMap.get(keyOf(yr, 12));
        if (fullYear) res.push(toCategoryPoint(fullYear));
      }
    }
    return res;
  };

  // Recent 12 published cumulative points
  const recentYearMonthly = allSorted.slice(-12).map(toCategoryPoint);

  // 2016 through latest statistical year (full-year for completed years, latest YTD for current incomplete year)
  const annualByYear = new Map<number, OnlineRetailMonthlyEntry>();
  for (const row of ONLINE_RETAIL_ANNUAL_BASELINE) {
    annualByYear.set(row.year, { ...row });
  }
  for (const row of allSorted) {
    if (row.year < 2016) continue;
    const prev = annualByYear.get(row.year);
    if (!prev || row.throughMonth >= prev.throughMonth) {
      annualByYear.set(row.year, { ...row });
    }
  }
  const since2016Annual = Array.from(annualByYear.values())
    .sort((a, b) => a.year - b.year)
    .map(toCategoryPoint);

  return {
    latestYear,
    latestThroughMonth: targetMonth,
    latestPeriodTagZh: latestTags.periodTagZh,
    latestPeriodTagEn: latestTags.periodTagEn,
    threeYearSameMonth: buildSameMonthYears(3),
    fiveYearSameMonth: buildSameMonthYears(5),
    recentYearMonthly,
    since2016Annual,
  };
}

export async function fetchOnlineRetailViews(
  forceRefresh: boolean = false
): Promise<{ views: OnlineRetailViews; syncedAt: number | null }> {
  const extras = await fetchNbsExtrasLive(forceRefresh);
  return {
    views: buildOnlineRetailViews(extras),
    syncedAt: extras?.syncedAt ?? null,
  };
}
