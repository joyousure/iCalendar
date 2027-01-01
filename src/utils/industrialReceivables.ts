import { fetchWithTimeout } from './network';

export type ReceivablesMonthKey = 10 | 11 | 12;

export interface IndustrialReceivablesPoint {
  year: number;
  month: number;
  balanceTrillion: number; // 万亿元
  balanceYoYPct: number | null; // %
  collectionDays: number; // 天
  daysYoYDelta: number | null; // 天
  privateDays?: number | null; // 天 (live-parsed from NBS Table 2 when available)
  soeDays?: number | null;
  foreignDays?: number | null;
  publishDate?: string;
  isLiveOverride?: boolean;
}

export interface IndustrialReceivablesLiveEntry {
  year: number;
  month: number;
  periodLabel: string;
  publishDate?: string;
  balanceTrillion: number;
  balanceYoYPct: number | null;
  collectionDays: number;
  daysYoYDelta: number | null;
  privateDays?: number | null;
  soeDays?: number | null;
  foreignDays?: number | null;
  sourceUrl?: string;
}

export interface IndustrialReceivablesResponse {
  ok: boolean;
  syncedAt: number;
  source: string;
  latestLive?: IndustrialReceivablesLiveEntry;
  history?: IndustrialReceivablesLiveEntry[];
}

const CACHE_KEY = 'macro_industrial_receivables_v3';
const CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * Official NBS (国家统计局) verified historical same-month baselines (stats.gov.cn):
 *   - 10月末 (2020–2026)
 *   - 11月末 (2020–2026; 2026-11 verified from stats.gov.cn t20261227_1966160)
 *   - 12月末 (2020–2025; ready to auto-snap when 2026-12 is released)
 *
 * Note: 2024年10月末 verified from official stats.gov.cn release:
 *       26.33万亿元 (+7.8%), 平均回收期 66.7天 (+3.9天).
 */
export const INDUSTRIAL_RECEIVABLES_BASELINES: Record<
  ReceivablesMonthKey,
  IndustrialReceivablesPoint[]
> = {
  10: [
    { year: 2020, month: 10, balanceTrillion: 16.77, balanceYoYPct: 15.9, collectionDays: 54.7, daysYoYDelta: 7.1 },
    { year: 2021, month: 10, balanceTrillion: 18.90, balanceYoYPct: 11.3, collectionDays: 51.6, daysYoYDelta: -3.4 },
    { year: 2022, month: 10, balanceTrillion: 21.88, balanceYoYPct: 13.6, collectionDays: 54.6, daysYoYDelta: 3.1 },
    { year: 2023, month: 10, balanceTrillion: 24.21, balanceYoYPct: 8.4, collectionDays: 63.2, daysYoYDelta: 5.3 },
    { year: 2024, month: 10, balanceTrillion: 26.33, balanceYoYPct: 7.8, collectionDays: 66.7, daysYoYDelta: 3.9 },
    { year: 2025, month: 10, balanceTrillion: 27.69, balanceYoYPct: 5.1, collectionDays: 69.8, daysYoYDelta: 3.4 },
    {
      year: 2026,
      month: 10,
      balanceTrillion: 30.45,
      balanceYoYPct: 10.5,
      collectionDays: 72.2,
      daysYoYDelta: 1.4,
      privateDays: 76.7,
      soeDays: 56.0,
      foreignDays: 82.7,
      publishDate: '2026-11-27',
    },
  ],
  11: [
    { year: 2020, month: 11, balanceTrillion: 17.28, balanceYoYPct: 16.5, collectionDays: 54.4, daysYoYDelta: 6.9 },
    { year: 2021, month: 11, balanceTrillion: 19.54, balanceYoYPct: 11.6, collectionDays: 51.7, daysYoYDelta: -3.0 },
    { year: 2022, month: 11, balanceTrillion: 22.32, balanceYoYPct: 12.2, collectionDays: 54.8, daysYoYDelta: 3.3 },
    { year: 2023, month: 11, balanceTrillion: 24.59, balanceYoYPct: 8.1, collectionDays: 63.0, daysYoYDelta: 4.9 },
    { year: 2024, month: 11, balanceTrillion: 26.92, balanceYoYPct: 8.5, collectionDays: 66.7, daysYoYDelta: 4.2 },
    { year: 2025, month: 11, balanceTrillion: 28.40, balanceYoYPct: 5.5, collectionDays: 70.4, daysYoYDelta: 3.7 },
    {
      year: 2026,
      month: 11,
      balanceTrillion: 30.86,
      balanceYoYPct: 9.1,
      collectionDays: 72.2,
      daysYoYDelta: 1.1,
      privateDays: 76.8,
      soeDays: 55.5,
      foreignDays: 82.4,
      publishDate: '2026-12-27',
    },
  ],
  12: [
    { year: 2020, month: 12, balanceTrillion: 16.41, balanceYoYPct: 15.1, collectionDays: 51.2, daysYoYDelta: 5.8 },
    { year: 2021, month: 12, balanceTrillion: 18.87, balanceYoYPct: 13.3, collectionDays: 49.5, daysYoYDelta: -2.0 },
    { year: 2022, month: 12, balanceTrillion: 21.65, balanceYoYPct: 12.3, collectionDays: 52.8, daysYoYDelta: 3.5 },
    { year: 2023, month: 12, balanceTrillion: 23.72, balanceYoYPct: 7.6, collectionDays: 60.6, daysYoYDelta: 4.4 },
    { year: 2024, month: 12, balanceTrillion: 26.06, balanceYoYPct: 8.6, collectionDays: 64.1, daysYoYDelta: 3.9 },
    { year: 2025, month: 12, balanceTrillion: 27.43, balanceYoYPct: 4.7, collectionDays: 67.9, daysYoYDelta: 3.6 },
  ],
};

// Backwards-compatible alias for October-end baseline
export const INDUSTRIAL_RECEIVABLES_BASELINE = INDUSTRIAL_RECEIVABLES_BASELINES[10];

export function loadCachedIndustrialReceivables(): IndustrialReceivablesResponse | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as IndustrialReceivablesResponse;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function mergeCachedResponses(
  prev: IndustrialReceivablesResponse | null,
  fresh: IndustrialReceivablesResponse
): IndustrialReceivablesResponse {
  const byKey = new Map<string, IndustrialReceivablesLiveEntry>();
  const ingest = (entry?: IndustrialReceivablesLiveEntry) => {
    if (!entry || entry.year < 2020 || entry.month < 1 || entry.month > 12) return;
    const k = `${entry.year}-${String(entry.month).padStart(2, '0')}`;
    const existing = byKey.get(k);
    byKey.set(k, {
      ...(existing || {}),
      ...entry,
      privateDays: entry.privateDays ?? existing?.privateDays ?? null,
      soeDays: entry.soeDays ?? existing?.soeDays ?? null,
      foreignDays: entry.foreignDays ?? existing?.foreignDays ?? null,
    });
  };
  prev?.history?.forEach(ingest);
  ingest(prev?.latestLive);
  fresh.history?.forEach(ingest);
  ingest(fresh.latestLive);

  const history = Array.from(byKey.values()).sort((a, b) => a.year - b.year || a.month - b.month);
  return {
    ok: fresh.ok || Boolean(prev?.ok),
    syncedAt: fresh.syncedAt || Date.now(),
    source: '国家统计局',
    latestLive: history[history.length - 1] ?? fresh.latestLive ?? prev?.latestLive,
    history,
  };
}

export async function fetchIndustrialReceivablesLive(
  forceRefresh: boolean = false
): Promise<IndustrialReceivablesResponse | null> {
  const cached = loadCachedIndustrialReceivables();
  if (!forceRefresh && cached && Date.now() - cached.syncedAt < CACHE_TTL_MS) {
    return cached;
  }
  const tryFetch = async (force: boolean): Promise<IndustrialReceivablesResponse | null> => {
    try {
      const url = force
        ? '/api/macro/industrial-receivables?force=1'
        : '/api/macro/industrial-receivables';
      const res = await fetchWithTimeout(url, { cache: 'no-store' }, 15000);
      if (res.ok) {
        const json = (await res.json()) as IndustrialReceivablesResponse;
        if (json && json.ok && (json.latestLive || (json.history && json.history.length > 0))) {
          return json;
        }
      }
    } catch {}
    return null;
  };
  const json = (await tryFetch(forceRefresh)) ?? (forceRefresh ? await tryFetch(false) : null);
  if (json) {
    const merged = mergeCachedResponses(cached, json);
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(merged));
    } catch {}
    return merged;
  }
  return cached;
}

export function resolveLatestAvailableMonth(
  liveResp?: IndustrialReceivablesResponse | null
): ReceivablesMonthKey {
  const candidates: Array<{ year: number; month: ReceivablesMonthKey }> = [];
  for (const mk of [10, 11, 12] as ReceivablesMonthKey[]) {
    const list = INDUSTRIAL_RECEIVABLES_BASELINES[mk];
    const last = list[list.length - 1];
    if (last) candidates.push({ year: last.year, month: mk });
  }
  const entries = [
    ...(liveResp?.history || []),
    ...(liveResp?.latestLive ? [liveResp.latestLive] : []),
  ];
  for (const e of entries) {
    if (e.year >= 2026 && (e.month === 10 || e.month === 11 || e.month === 12)) {
      candidates.push({ year: e.year, month: e.month as ReceivablesMonthKey });
    }
  }
  candidates.sort((a, b) => b.year - a.year || b.month - a.month);
  return candidates[0]?.month ?? 11;
}

export function buildIndustrialReceivablesSeries(
  liveResp?: IndustrialReceivablesResponse | null,
  monthKey?: ReceivablesMonthKey
): IndustrialReceivablesPoint[] {
  const targetMonth: ReceivablesMonthKey = monthKey ?? resolveLatestAvailableMonth(liveResp);
  const byYear = new Map<number, IndustrialReceivablesPoint>();

  for (const base of INDUSTRIAL_RECEIVABLES_BASELINES[targetMonth]) {
    byYear.set(base.year, { ...base });
  }

  const liveEntries = [
    ...(liveResp?.history || []),
    ...(liveResp?.latestLive ? [liveResp.latestLive] : []),
  ];

  // Merge exact same-month live releases (keeps apples-to-apples seasonal comparison!)
  for (const entry of liveEntries) {
    if (entry.month !== targetMonth || entry.year < 2020) continue;
    const existing = byYear.get(entry.year);
    byYear.set(entry.year, {
      year: entry.year,
      month: entry.month,
      balanceTrillion: entry.balanceTrillion,
      balanceYoYPct: entry.balanceYoYPct ?? existing?.balanceYoYPct ?? null,
      collectionDays: entry.collectionDays,
      daysYoYDelta: entry.daysYoYDelta ?? existing?.daysYoYDelta ?? null,
      privateDays: entry.privateDays ?? existing?.privateDays ?? null,
      soeDays: entry.soeDays ?? existing?.soeDays ?? null,
      foreignDays: entry.foreignDays ?? existing?.foreignDays ?? null,
      publishDate: entry.publishDate ?? existing?.publishDate,
      isLiveOverride: true,
    });
  }

  // If latest live release is a brand-new month (e.g., 2027-02..09) not yet in 10/11/12 baselines,
  // append it cleanly so the user always sees the newest published figure
  const latestLive = liveResp?.latestLive;
  if (latestLive && latestLive.year >= 2026) {
    const isNewerThanLatestPoint = (() => {
      const current = Array.from(byYear.values()).sort((a, b) => a.year - b.year || a.month - b.month);
      const last = current[current.length - 1];
      if (!last) return true;
      return latestLive.year > last.year || (latestLive.year === last.year && latestLive.month > last.month);
    })();
    if (isNewerThanLatestPoint && latestLive.month !== targetMonth) {
      byYear.set(latestLive.year, {
        year: latestLive.year,
        month: latestLive.month,
        balanceTrillion: latestLive.balanceTrillion,
        balanceYoYPct: latestLive.balanceYoYPct,
        collectionDays: latestLive.collectionDays,
        daysYoYDelta: latestLive.daysYoYDelta,
        privateDays: latestLive.privateDays ?? null,
        soeDays: latestLive.soeDays ?? null,
        foreignDays: latestLive.foreignDays ?? null,
        publishDate: latestLive.publishDate,
        isLiveOverride: true,
      });
    }
  }

  return Array.from(byYear.values()).sort((a, b) => a.year - b.year || a.month - b.month);
}
