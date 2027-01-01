import {
  fetchJsonp,
  fetchWithTimeout,
  isNativeCapacitor,
  nativeHttpGetJson,
} from './network';
import { fetchHousePrice70Live } from './housePrice70';

export interface ResaleBreadth70Point {
  d: string; // YYYY-MM
  up: number;
  flat: number;
  down: number;
  topCity: string;
  topYoY: number;
}

export interface ResaleBreadth70Snapshot {
  ok: boolean;
  syncedAt: number;
  source: string;
  items: ResaleBreadth70Point[];
}

export interface ZeroUpStreakInfo {
  startIdx: number;
  endIdx: number;
  length: number;
  startLabel: string; // e.g. 2024.1
  endLabel: string; // e.g. 2026.8
  breakIdx: number | null;
  breakPoint: ResaleBreadth70Point | null;
}

const CACHE_KEY = 'macro_resale_breadth_70_v1';
const CACHE_TTL_MS = 10 * 60 * 1000;

const EASTMONEY_BREADTH_URL =
  'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_HOUSE_PRICE&columns=REPORT_DATE,CITY,SECOND_HOUSE_SAME&pageSize=500&sortColumns=REPORT_DATE&sortTypes=-1';

const DIRECT_HEADERS: Record<string, string> = {
  Referer: 'https://data.eastmoney.com/',
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  Accept: 'application/json, text/plain, */*',
};

function round1Clean(n: number): number {
  const r = Number(n.toFixed(1));
  return Object.is(r, -0) ? 0 : r;
}

export function loadCachedResaleBreadth70(): ResaleBreadth70Snapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResaleBreadth70Snapshot;
    if (parsed && parsed.ok && Array.isArray(parsed.items) && parsed.items.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedResaleBreadth70(snapshot: ResaleBreadth70Snapshot): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {}
}

async function loadStaticBaseline(): Promise<ResaleBreadth70Point[]> {
  try {
    const res = await fetchWithTimeout('./data/house_price_70_breadth.json', {}, 5000);
    if (res.ok) {
      const items = (await res.json()) as ResaleBreadth70Point[];
      if (Array.isArray(items) && items.length > 0) {
        return items.filter(
          (x) =>
            x &&
            typeof x.d === 'string' &&
            /^\d{4}-\d{2}$/.test(x.d) &&
            Number.isFinite(Number(x.up)) &&
            Number.isFinite(Number(x.down))
        );
      }
    }
  } catch {}
  return [];
}

function mergeEastmoneyRowsIntoMap(
  rows: Record<string, unknown>[],
  baseMap: Map<string, ResaleBreadth70Point>
): number {
  const byMonth = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const d = typeof r.REPORT_DATE === 'string' ? r.REPORT_DATE.slice(0, 7) : '';
    const city = typeof r.CITY === 'string' ? r.CITY.trim() : '';
    const idxVal = Number(r.SECOND_HOUSE_SAME);
    if (!/^\d{4}-\d{2}$/.test(d) || !city || !Number.isFinite(idxVal)) continue;
    let cityMap = byMonth.get(d);
    if (!cityMap) {
      cityMap = new Map<string, number>();
      byMonth.set(d, cityMap);
    }
    cityMap.set(city, round1Clean(idxVal - 100));
  }

  let updatedCount = 0;
  for (const [d, cityMap] of byMonth.entries()) {
    if (cityMap.size < 60) continue;
    let up = 0;
    let flat = 0;
    let down = 0;
    let topCity = '';
    let topYoY = -999;
    for (const [city, yoy] of cityMap.entries()) {
      if (yoy > 0) up++;
      else if (yoy === 0) flat++;
      else down++;
      if (yoy > topYoY || (yoy === topYoY && city.localeCompare(topCity, 'zh-CN') < 0)) {
        topYoY = yoy;
        topCity = city;
      }
    }
    baseMap.set(d, { d, up, flat, down, topCity, topYoY });
    updatedCount++;
  }
  return updatedCount;
}

async function fetchDirectBreadthSnapshot(
  cached: ResaleBreadth70Snapshot | null,
  forceRefresh: boolean
): Promise<ResaleBreadth70Snapshot | null> {
  const baseMap = new Map<string, ResaleBreadth70Point>();
  const baseline = await loadStaticBaseline();
  for (const pt of baseline) baseMap.set(pt.d, pt);
  if (cached?.items?.length) {
    for (const pt of cached.items) baseMap.set(pt.d, pt);
  }

  const url = forceRefresh
    ? `${EASTMONEY_BREADTH_URL}&_t=${Date.now()}`
    : EASTMONEY_BREADTH_URL;
  let updated = 0;

  try {
    const payload = await nativeHttpGetJson<{ result?: { data?: Record<string, unknown>[] } }>(
      url,
      { headers: DIRECT_HEADERS, timeoutMs: 12000 }
    );
    const rows = payload?.result?.data;
    if (Array.isArray(rows) && rows.length > 0) {
      updated = mergeEastmoneyRowsIntoMap(rows, baseMap);
    }
  } catch {}

  if (updated === 0) {
    try {
      const payload = await fetchJsonp<{ result?: { data?: Record<string, unknown>[] } }>(
        url,
        'callback',
        10000
      );
      const rows = payload?.result?.data;
      if (Array.isArray(rows) && rows.length > 0) {
        updated = mergeEastmoneyRowsIntoMap(rows, baseMap);
      }
    } catch {}
  }

  // Fallback: merge latest single month from housePrice70 live helper (covers NBS HTML fallback on APK)
  if (updated === 0) {
    try {
      const latestResale = await fetchHousePrice70Live(forceRefresh, 'resale');
      if (latestResale && latestResale.items.length >= 60) {
        const d = latestResale.reportDate.slice(0, 7);
        let up = 0;
        let flat = 0;
        let down = 0;
        for (const item of latestResale.items) {
          if (item.yoyPct > 0) up++;
          else if (item.yoyPct === 0) flat++;
          else down++;
        }
        const top = latestResale.items[0];
        baseMap.set(d, { d, up, flat, down, topCity: top.city, topYoY: top.yoyPct });
      }
    } catch {}
  }

  const items = Array.from(baseMap.values()).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  if (items.length === 0) return null;
  const snap: ResaleBreadth70Snapshot = {
    ok: true,
    syncedAt: Date.now(),
    source: '国家统计局',
    items,
  };
  saveCachedResaleBreadth70(snap);
  return snap;
}

export async function fetchResaleBreadth70Live(
  forceRefresh: boolean = false
): Promise<ResaleBreadth70Snapshot | null> {
  const cached = loadCachedResaleBreadth70();
  if (!forceRefresh && cached && Date.now() - cached.syncedAt < CACHE_TTL_MS) {
    return cached;
  }

  if (!isNativeCapacitor()) {
    try {
      const params = new URLSearchParams();
      if (forceRefresh) params.set('force', '1');
      if (forceRefresh) params.set('_t', String(Date.now()));
      const qs = params.toString();
      const url = qs
        ? `/api/macro/house-price-70-breadth?${qs}`
        : '/api/macro/house-price-70-breadth';
      const res = await fetchWithTimeout(url, { cache: 'no-store' }, 15000);
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as ResaleBreadth70Snapshot;
          if (data && data.ok && Array.isArray(data.items) && data.items.length > 0) {
            saveCachedResaleBreadth70(data);
            return data;
          }
        }
      }
    } catch {}
  }

  const direct = await fetchDirectBreadthSnapshot(cached, forceRefresh);
  if (direct) return direct;

  return cached;
}

export function formatYmDot(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  return `${m[1]}.${Number(m[2])}`;
}

export function formatYmLabel(ym: string, isZh: boolean): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  const yr = m[1];
  const mo = Number(m[2]);
  if (isZh) return `${yr}年${mo}月`;
  const enMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${enMonths[mo - 1] || mo} ${yr}`;
}

/**
 * Finds the most recent substantial streak (>= 6 months) where zero cities had positive YoY resale price growth,
 * along with the turning-point month that ended the streak (if any).
 */
export function findRecentZeroUpStreak(items: ResaleBreadth70Point[]): ZeroUpStreakInfo | null {
  let best: { startIdx: number; endIdx: number; length: number } | null = null;
  let i = items.length - 1;
  while (i >= 0) {
    if (items[i].up === 0) {
      const endIdx = i;
      while (i >= 0 && items[i].up === 0) i--;
      const startIdx = i + 1;
      const length = endIdx - startIdx + 1;
      if (length >= 6) {
        best = { startIdx, endIdx, length };
        break;
      }
    } else {
      i--;
    }
  }
  if (!best) return null;
  const breakIdx = best.endIdx + 1 < items.length ? best.endIdx + 1 : null;
  return {
    ...best,
    startLabel: formatYmDot(items[best.startIdx].d),
    endLabel: formatYmDot(items[best.endIdx].d),
    breakIdx,
    breakPoint: breakIdx !== null ? items[breakIdx] : null,
  };
}
