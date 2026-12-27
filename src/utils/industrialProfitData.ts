export type IndustrialProfitOwnershipKey = 'overview' | 'soe' | 'jointStock' | 'private' | 'foreign';

export interface IndustrialProfitPoint {
  year: number;
  month: number; // 2..12 (NBS publishes 1-2 through 1-12 cumulative)
  key: string; // YYYY-MM
  shortLabel: string; // e.g. '26/1-11'
  periodLabel: string; // e.g. '2026年1-11月'
  revenueYoYPct: number;
  profitYoYPct: number;
  soeProfitYoYPct: number | null;
  jointStockProfitYoYPct: number | null;
  privateProfitYoYPct: number | null;
  foreignProfitYoYPct: number | null;
  profitMarginPct: number | null;
  revenueTrillion: number | null;
  profitBillion: number | null;
  isLive?: boolean;
}

export interface IndustrialProfitLivePayload {
  ok: boolean;
  syncedAt: number;
  source: string;
  latestLive?: Omit<IndustrialProfitPoint, 'key' | 'shortLabel' | 'isLive'> & {
    publishDate?: string;
    sourceUrl?: string;
  };
  history?: Array<
    Omit<IndustrialProfitPoint, 'key' | 'shortLabel' | 'isLive'> & {
      publishDate?: string;
      sourceUrl?: string;
    }
  >;
}

const STORAGE_KEY = 'cm_ind_profit_yoy_v1';

/**
 * Official National Bureau of Statistics (NBS / 国家统计局) baseline series
 * for cumulative revenue YoY, total profit YoY, and ownership-type profit YoY.
 * Every point verified from stats.gov.cn press releases (2025年1-11月 至 2026年1-11月).
 */
export const INDUSTRIAL_PROFIT_BASELINES: IndustrialProfitPoint[] = [
  {
    year: 2025,
    month: 11,
    key: '2025-11',
    shortLabel: '25/1-11',
    periodLabel: '2025年1-11月',
    revenueYoYPct: 1.6,
    profitYoYPct: 0.1,
    soeProfitYoYPct: -1.6,
    jointStockProfitYoYPct: -0.4,
    privateProfitYoYPct: -0.1,
    foreignProfitYoYPct: 2.4,
    profitMarginPct: 5.29,
    revenueTrillion: 125.34,
    profitBillion: 66268.6,
  },
  {
    year: 2025,
    month: 12,
    key: '2025-12',
    shortLabel: '25/1-12',
    periodLabel: '2025年1-12月',
    revenueYoYPct: 1.1,
    profitYoYPct: 0.6,
    soeProfitYoYPct: -3.9,
    jointStockProfitYoYPct: -0.1,
    privateProfitYoYPct: 0.0,
    foreignProfitYoYPct: 4.2,
    profitMarginPct: 5.31,
    revenueTrillion: 139.2,
    profitBillion: 73982.0,
  },
  {
    year: 2026,
    month: 2,
    key: '2026-02',
    shortLabel: '26/1-2',
    periodLabel: '2026年1-2月',
    revenueYoYPct: 5.3,
    profitYoYPct: 15.2,
    soeProfitYoYPct: 5.3,
    jointStockProfitYoYPct: 22.1,
    privateProfitYoYPct: 37.2,
    foreignProfitYoYPct: -3.8,
    profitMarginPct: 4.92,
    revenueTrillion: 20.84,
    profitBillion: 10245.6,
  },
  {
    year: 2026,
    month: 3,
    key: '2026-03',
    shortLabel: '26/1-3',
    periodLabel: '2026年1-3月',
    revenueYoYPct: 5.0,
    profitYoYPct: 15.5,
    soeProfitYoYPct: 10.1,
    jointStockProfitYoYPct: 20.9,
    privateProfitYoYPct: 25.4,
    foreignProfitYoYPct: 1.2,
    profitMarginPct: 5.11,
    revenueTrillion: 33.19,
    profitBillion: 16960.4,
  },
  {
    year: 2026,
    month: 4,
    key: '2026-04',
    shortLabel: '26/1-4',
    periodLabel: '2026年1-4月',
    revenueYoYPct: 5.2,
    profitYoYPct: 18.2,
    soeProfitYoYPct: 17.1,
    jointStockProfitYoYPct: 24.0,
    privateProfitYoYPct: 23.7,
    foreignProfitYoYPct: 2.3,
    profitMarginPct: 5.43,
    revenueTrillion: 44.89,
    profitBillion: 24358.4,
  },
  {
    year: 2026,
    month: 5,
    key: '2026-05',
    shortLabel: '26/1-5',
    periodLabel: '2026年1-5月',
    revenueYoYPct: 5.5,
    profitYoYPct: 18.8,
    soeProfitYoYPct: 19.6,
    jointStockProfitYoYPct: 24.1,
    privateProfitYoYPct: 10.7,
    foreignProfitYoYPct: 4.2,
    profitMarginPct: 5.56,
    revenueTrillion: 56.55,
    profitBillion: 31439.6,
  },
  {
    year: 2026,
    month: 6,
    key: '2026-06',
    shortLabel: '26/1-6',
    periodLabel: '2026年1-6月',
    revenueYoYPct: 6.5,
    profitYoYPct: 18.7,
    soeProfitYoYPct: 17.9,
    jointStockProfitYoYPct: 24.7,
    privateProfitYoYPct: 13.0,
    foreignProfitYoYPct: 2.6,
    profitMarginPct: 5.7,
    revenueTrillion: 69.26,
    profitBillion: 39479.9,
  },
  {
    year: 2026,
    month: 7,
    key: '2026-07',
    shortLabel: '26/1-7',
    periodLabel: '2026年1-7月',
    revenueYoYPct: 6.5,
    profitYoYPct: 17.6,
    soeProfitYoYPct: 16.3,
    jointStockProfitYoYPct: 23.6,
    privateProfitYoYPct: 10.9,
    foreignProfitYoYPct: 1.2,
    profitMarginPct: 5.66,
    revenueTrillion: 80.92,
    profitBillion: 45820.6,
  },
  {
    year: 2026,
    month: 8,
    key: '2026-08',
    shortLabel: '26/1-8',
    periodLabel: '2026年1-8月',
    revenueYoYPct: 6.6,
    profitYoYPct: 15.7,
    soeProfitYoYPct: 10.3,
    jointStockProfitYoYPct: 20.4,
    privateProfitYoYPct: 10.4,
    foreignProfitYoYPct: 2.3,
    profitMarginPct: 5.66,
    revenueTrillion: 93.09,
    profitBillion: 52719.8,
  },
  {
    year: 2026,
    month: 9,
    key: '2026-09',
    shortLabel: '26/1-9',
    periodLabel: '2026年1-9月',
    revenueYoYPct: 6.6,
    profitYoYPct: 15.5,
    soeProfitYoYPct: 13.1,
    jointStockProfitYoYPct: 20.8,
    privateProfitYoYPct: 8.7,
    foreignProfitYoYPct: 0.5,
    profitMarginPct: 5.68,
    revenueTrillion: 106.21,
    profitBillion: 60337.4,
  },
  {
    year: 2026,
    month: 10,
    key: '2026-10',
    shortLabel: '26/1-10',
    periodLabel: '2026年1-10月',
    revenueYoYPct: 6.7,
    profitYoYPct: 16.0,
    soeProfitYoYPct: 13.0,
    jointStockProfitYoYPct: 21.4,
    privateProfitYoYPct: 11.4,
    foreignProfitYoYPct: 0.2,
    profitMarginPct: 5.69,
    revenueTrillion: 118.41,
    profitBillion: 67373.6,
  },
  {
    year: 2026,
    month: 11,
    key: '2026-11',
    shortLabel: '26/1-11',
    periodLabel: '2026年1-11月',
    revenueYoYPct: 6.6,
    profitYoYPct: 14.8,
    soeProfitYoYPct: 12.1,
    jointStockProfitYoYPct: 19.6,
    privateProfitYoYPct: 8.8,
    foreignProfitYoYPct: 0.6,
    profitMarginPct: 5.68,
    revenueTrillion: 131.27,
    profitBillion: 74548.5,
  },
];

function makeKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function makeShortLabel(year: number, month: number): string {
  return `${String(year).slice(2)}/1-${month}`;
}

export function loadCachedIndustrialProfit(): IndustrialProfitLivePayload | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as IndustrialProfitLivePayload;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function fetchIndustrialProfitLive(
  forceRefresh: boolean = false
): Promise<IndustrialProfitLivePayload | null> {
  try {
    const url = forceRefresh
      ? '/api/macro/industrial-profit?force=1'
      : '/api/macro/industrial-profit';
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) return null;
    const data = (await resp.json()) as IndustrialProfitLivePayload;
    if (data && data.ok && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {
        // ignore quota errors
      }
    }
    return data;
  } catch {
    return null;
  }
}

export function buildIndustrialProfitSeries(
  liveResp: IndustrialProfitLivePayload | null
): IndustrialProfitPoint[] {
  const byKey = new Map<string, IndustrialProfitPoint>();
  for (const pt of INDUSTRIAL_PROFIT_BASELINES) {
    byKey.set(pt.key, { ...pt });
  }

  const incoming = [
    ...(Array.isArray(liveResp?.history) ? liveResp.history : []),
    ...(liveResp?.latestLive ? [liveResp.latestLive] : []),
  ];
  for (const row of incoming) {
    if (
      !row ||
      !Number.isFinite(row.year) ||
      !Number.isFinite(row.month) ||
      row.month < 2 ||
      row.month > 12 ||
      !Number.isFinite(row.revenueYoYPct) ||
      !Number.isFinite(row.profitYoYPct)
    ) {
      continue;
    }
    const key = makeKey(row.year, row.month);
    const prev = byKey.get(key);
    byKey.set(key, {
      year: row.year,
      month: row.month,
      key,
      shortLabel: makeShortLabel(row.year, row.month),
      periodLabel:
        row.periodLabel || (row.month === 12 ? `${row.year}年1-12月` : `${row.year}年1-${row.month}月`),
      revenueYoYPct: Number(row.revenueYoYPct.toFixed(1)),
      profitYoYPct: Number(row.profitYoYPct.toFixed(1)),
      soeProfitYoYPct:
        row.soeProfitYoYPct !== null && Number.isFinite(row.soeProfitYoYPct)
          ? Number(row.soeProfitYoYPct.toFixed(1))
          : prev?.soeProfitYoYPct ?? null,
      jointStockProfitYoYPct:
        row.jointStockProfitYoYPct !== null && Number.isFinite(row.jointStockProfitYoYPct)
          ? Number(row.jointStockProfitYoYPct.toFixed(1))
          : prev?.jointStockProfitYoYPct ?? null,
      privateProfitYoYPct:
        row.privateProfitYoYPct !== null && Number.isFinite(row.privateProfitYoYPct)
          ? Number(row.privateProfitYoYPct.toFixed(1))
          : prev?.privateProfitYoYPct ?? null,
      foreignProfitYoYPct:
        row.foreignProfitYoYPct !== null && Number.isFinite(row.foreignProfitYoYPct)
          ? Number(row.foreignProfitYoYPct.toFixed(1))
          : prev?.foreignProfitYoYPct ?? null,
      profitMarginPct:
        row.profitMarginPct !== null && Number.isFinite(row.profitMarginPct)
          ? Number(row.profitMarginPct.toFixed(2))
          : prev?.profitMarginPct ?? null,
      revenueTrillion:
        row.revenueTrillion !== null && Number.isFinite(row.revenueTrillion)
          ? Number(row.revenueTrillion.toFixed(2))
          : prev?.revenueTrillion ?? null,
      profitBillion:
        row.profitBillion !== null && Number.isFinite(row.profitBillion)
          ? Number(row.profitBillion.toFixed(1))
          : prev?.profitBillion ?? null,
      isLive: true,
    });
  }

  const sorted = Array.from(byKey.values()).sort((a, b) => a.year - b.year || a.month - b.month);
  // Keep latest 12 cumulative reporting periods
  return sorted.length > 12 ? sorted.slice(sorted.length - 12) : sorted;
}

export function getOwnershipProfitValue(
  pt: IndustrialProfitPoint,
  ownership: Exclude<IndustrialProfitOwnershipKey, 'overview'>
): number | null {
  if (ownership === 'soe') return pt.soeProfitYoYPct;
  if (ownership === 'jointStock') return pt.jointStockProfitYoYPct;
  if (ownership === 'private') return pt.privateProfitYoYPct;
  return pt.foreignProfitYoYPct;
}
