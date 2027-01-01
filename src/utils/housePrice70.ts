import {
  fetchJsonp,
  fetchWithTimeout,
  isNativeCapacitor,
  nativeHttpGetJson,
  nativeHttpGetText,
} from './network';

export type HousePrice70Kind = 'resale' | 'new';

export interface HousePrice70Item {
  rank: number;
  city: string;
  yoyPct: number;
  momPct: number | null;
}

export interface HousePrice70Snapshot {
  ok: boolean;
  kind?: HousePrice70Kind;
  reportDate: string;
  periodLabel: string;
  syncedAt: number;
  source: string;
  medianRank: number;
  items: HousePrice70Item[];
}

const CACHE_KEYS: Record<HousePrice70Kind, string> = {
  resale: 'macro_house_price_70_resale_v1',
  new: 'macro_house_price_70_new_v1',
};
const LEGACY_RESALE_CACHE_KEY = 'macro_house_price_70_v1';
const CACHE_TTL_MS = 10 * 60 * 1000;

const EASTMONEY_HOUSE_PRICE_URL =
  'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_HOUSE_PRICE&columns=REPORT_DATE,CITY,FIRST_COMHOUSE_SAME,FIRST_COMHOUSE_SEQUENTIAL,SECOND_HOUSE_SAME,SECOND_HOUSE_SEQUENTIAL&pageSize=210&sortColumns=REPORT_DATE&sortTypes=-1';

const DIRECT_HEADERS: Record<string, string> = {
  Referer: 'https://data.eastmoney.com/',
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  Accept: 'application/json, text/plain, */*',
};

const NBS_HEADERS: Record<string, string> = {
  Referer: 'https://www.stats.gov.cn/sj/zxfb/',
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  Accept: 'text/html, application/xhtml+xml, text/plain, */*',
};

function round1Clean(n: number): number {
  const r = Number(n.toFixed(1));
  return Object.is(r, -0) ? 0 : r;
}

function buildSnapshotFromItems(
  rawItems: Array<{ city: string; yoyPct: number; momPct: number | null }>,
  kind: HousePrice70Kind,
  reportDate: string,
  syncedAt: number
): HousePrice70Snapshot | null {
  const cityMap = new Map<string, { city: string; yoyPct: number; momPct: number | null }>();
  for (const item of rawItems) {
    const city = item.city.trim();
    if (!city || !Number.isFinite(item.yoyPct)) continue;
    cityMap.set(city, {
      city,
      yoyPct: round1Clean(item.yoyPct),
      momPct: item.momPct !== null && Number.isFinite(item.momPct) ? round1Clean(item.momPct) : null,
    });
  }

  const sorted = Array.from(cityMap.values()).sort((a, b) => {
    if (b.yoyPct !== a.yoyPct) return b.yoyPct - a.yoyPct;
    const ma = a.momPct ?? -999;
    const mb = b.momPct ?? -999;
    if (mb !== ma) return mb - ma;
    return a.city.localeCompare(b.city, 'zh-CN');
  });

  if (sorted.length === 0) return null;

  const dm = /^(\d{4})-(\d{2})/.exec(reportDate);
  const periodLabel = dm ? `${dm[1]}年${Number(dm[2])}月` : reportDate;
  const items: HousePrice70Item[] = sorted.map((item, idx) => ({
    rank: idx + 1,
    city: item.city,
    yoyPct: item.yoyPct,
    momPct: item.momPct,
  }));
  const medianRank = Math.max(1, Math.floor(items.length / 2));

  return {
    ok: true,
    kind,
    reportDate,
    periodLabel,
    syncedAt,
    source: '国家统计局',
    medianRank,
    items,
  };
}

function buildSnapshotFromEastmoneyRows(
  rows: Record<string, unknown>[],
  kind: HousePrice70Kind,
  syncedAt: number
): HousePrice70Snapshot | null {
  const yoyField = kind === 'new' ? 'FIRST_COMHOUSE_SAME' : 'SECOND_HOUSE_SAME';
  const momField = kind === 'new' ? 'FIRST_COMHOUSE_SEQUENTIAL' : 'SECOND_HOUSE_SEQUENTIAL';

  const byDate = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const rawDate = typeof row.REPORT_DATE === 'string' ? row.REPORT_DATE.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) continue;
    const list = byDate.get(rawDate);
    if (list) list.push(row);
    else byDate.set(rawDate, [row]);
  }

  const sortedDates = Array.from(byDate.keys()).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  let chosenDate = '';
  let chosenRows: Record<string, unknown>[] = [];
  for (const d of sortedDates) {
    const group = byDate.get(d) || [];
    const validCount = group.filter((r) => {
      const v = Number(r[yoyField]);
      return typeof r.CITY === 'string' && r.CITY.trim() && Number.isFinite(v);
    }).length;
    if (validCount >= 60) {
      chosenDate = d;
      chosenRows = group;
      break;
    }
  }
  if (!chosenDate && sortedDates.length > 0) {
    chosenDate = sortedDates[0];
    chosenRows = byDate.get(chosenDate) || [];
  }

  const rawItems: Array<{ city: string; yoyPct: number; momPct: number | null }> = [];
  for (const r of chosenRows) {
    const city = typeof r.CITY === 'string' ? r.CITY.trim() : '';
    const yoyIdx = Number(r[yoyField]);
    if (!city || !Number.isFinite(yoyIdx)) continue;
    const momIdx = Number(r[momField]);
    rawItems.push({
      city,
      yoyPct: yoyIdx - 100,
      momPct: Number.isFinite(momIdx) ? momIdx - 100 : null,
    });
  }

  return buildSnapshotFromItems(rawItems, kind, chosenDate, syncedAt);
}

function extractNbsLinks(html: string): Array<{ rel: string; title: string }> {
  const out: Array<{ rel: string; title: string }> = [];
  const seen = new Set<string>();
  const anchorRe = /<a\b[^>]*href=['"](\.\/[^'"]+\.html)['"][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null) {
    const fullTag = m[0];
    const rel = m[1].slice(2);
    const titleAttrM = fullTag.match(/\btitle=['"]([^'"]+)['"]/i);
    const title = (titleAttrM ? titleAttrM[1] : m[2].replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (!rel || !title || seen.has(rel)) continue;
    seen.add(rel);
    out.push({ rel, title });
  }
  return out;
}

function parseNbs70CityTableHtml(
  html: string,
  kind: HousePrice70Kind,
  reportDate: string,
  syncedAt: number
): HousePrice70Snapshot | null {
  const trs = Array.from(html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi))
    .map((m) =>
      Array.from(m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)).map((c) =>
        c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, '').replace(/\s+/g, '').trim()
      )
    )
    .filter((r) => r.some(Boolean));

  const headerIndices: number[] = [];
  for (let i = 0; i < trs.length; i++) {
    if (trs[i][0] === '城市' && trs[i].length >= 7 && trs[i].slice(1).includes('城市')) {
      headerIndices.push(i);
      if (headerIndices.length >= 2) break;
    }
  }

  const targetHeaderIdx = kind === 'new' ? headerIndices[0] : headerIndices[1];
  if (targetHeaderIdx === undefined) return null;

  const rawItems: Array<{ city: string; yoyPct: number; momPct: number | null }> = [];
  for (let i = targetHeaderIdx + 1; i < Math.min(trs.length, targetHeaderIdx + 45); i++) {
    const row = trs[i];
    if (row.length < 7) {
      if (rawItems.length >= 30) break;
      continue;
    }
    if (row[0] === '城市') break;
    const parseSide = (offset: number) => {
      const city = (row[offset] || '').replace(/\s+/g, '');
      const momIdx = Number(row[offset + 1]);
      const yoyIdx = Number(row[offset + 2]);
      if (
        !city ||
        /上月|表|注/.test(city) ||
        !/^[\u4e00-\u9fa5]{2,6}$/.test(city) ||
        !Number.isFinite(yoyIdx) ||
        yoyIdx < 50 ||
        yoyIdx > 180
      ) {
        return;
      }
      rawItems.push({
        city,
        yoyPct: yoyIdx - 100,
        momPct: Number.isFinite(momIdx) && momIdx >= 50 && momIdx <= 150 ? momIdx - 100 : null,
      });
    };
    parseSide(0);
    parseSide(4);
  }

  return rawItems.length >= 60
    ? buildSnapshotFromItems(rawItems, kind, reportDate, syncedAt)
    : null;
}

async function fetchHousePrice70DirectEastmoney(
  kind: HousePrice70Kind,
  forceRefresh: boolean
): Promise<HousePrice70Snapshot | null> {
  const url = forceRefresh
    ? `${EASTMONEY_HOUSE_PRICE_URL}&_t=${Date.now()}`
    : EASTMONEY_HOUSE_PRICE_URL;
  const now = Date.now();

  // Primary direct path: CapacitorHttp on native Android APK (no CORS) / CORS fetch on web
  try {
    const payload = await nativeHttpGetJson<{ result?: { data?: Record<string, unknown>[] } }>(
      url,
      { headers: DIRECT_HEADERS, timeoutMs: 12000 }
    );
    const rows = payload?.result?.data;
    if (Array.isArray(rows) && rows.length > 0) {
      const snap = buildSnapshotFromEastmoneyRows(rows, kind, now);
      if (snap && snap.items.length > 0) return snap;
    }
  } catch {}

  // Fallback direct path: JSONP (bypasses strict WebView CORS restrictions)
  try {
    const payload = await fetchJsonp<{ result?: { data?: Record<string, unknown>[] } }>(
      url,
      'callback',
      10000
    );
    const rows = payload?.result?.data;
    if (Array.isArray(rows) && rows.length > 0) {
      const snap = buildSnapshotFromEastmoneyRows(rows, kind, now);
      if (snap && snap.items.length > 0) return snap;
    }
  } catch {}

  return null;
}

async function fetchHousePrice70DirectNbs(
  kind: HousePrice70Kind
): Promise<HousePrice70Snapshot | null> {
  // Only practical on native Capacitor APK (browsers block stats.gov.cn via CORS)
  if (!isNativeCapacitor()) return null;
  try {
    const pages = ['index.html', 'index_1.html', 'index_2.html', 'index_3.html'];
    const idxResults = await Promise.all(
      pages.map((p) =>
        nativeHttpGetText(`https://www.stats.gov.cn/sj/zxfb/${p}`, {
          headers: NBS_HEADERS,
          timeoutMs: 8000,
        })
      )
    );
    let targetUrl = '';
    let targetTitle = '';
    for (const html of idxResults) {
      if (!html) continue;
      for (const { rel, title } of extractNbsLinks(html)) {
        if (/70个大中城市商品住宅销售价格变动情况/.test(title)) {
          targetUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
          targetTitle = title;
          break;
        }
      }
      if (targetUrl) break;
    }
    if (!targetUrl) return null;
    const pm = /(20\d{2})\s*年\s*(\d{1,2})\s*月份?/.exec(targetTitle);
    if (!pm) return null;
    const reportDate = `${pm[1]}-${String(Number(pm[2])).padStart(2, '0')}-01`;
    const artHtml = await nativeHttpGetText(targetUrl, {
      headers: NBS_HEADERS,
      timeoutMs: 14000,
    });
    if (!artHtml) return null;
    return parseNbs70CityTableHtml(artHtml, kind, reportDate, Date.now());
  } catch {
    return null;
  }
}

export function loadCachedHousePrice70(
  kind: HousePrice70Kind = 'resale'
): HousePrice70Snapshot | null {
  try {
    const raw =
      localStorage.getItem(CACHE_KEYS[kind]) ??
      (kind === 'resale' ? localStorage.getItem(LEGACY_RESALE_CACHE_KEY) : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HousePrice70Snapshot;
    if (
      parsed &&
      parsed.ok &&
      Array.isArray(parsed.items) &&
      parsed.items.length > 0 &&
      (!parsed.kind || parsed.kind === kind)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedHousePrice70(
  kind: HousePrice70Kind,
  snapshot: HousePrice70Snapshot
): HousePrice70Snapshot {
  const prev = loadCachedHousePrice70(kind);
  // Prevent overwriting a newer official period with an older cached/lagging response
  if (
    prev &&
    prev.reportDate &&
    snapshot.reportDate &&
    snapshot.reportDate < prev.reportDate &&
    prev.items.length >= 60
  ) {
    return prev;
  }
  const normalized: HousePrice70Snapshot = { ...snapshot, kind };
  try {
    localStorage.setItem(CACHE_KEYS[kind], JSON.stringify(normalized));
  } catch {}
  return normalized;
}

export async function fetchHousePrice70Live(
  forceRefresh: boolean = false,
  kind: HousePrice70Kind = 'resale'
): Promise<HousePrice70Snapshot | null> {
  const cached = loadCachedHousePrice70(kind);
  if (!forceRefresh && cached && Date.now() - cached.syncedAt < CACHE_TTL_MS) {
    return cached;
  }

  // On pure web (Express backend available), try backend proxy first
  if (!isNativeCapacitor()) {
    try {
      const params = new URLSearchParams();
      params.set('type', kind);
      if (forceRefresh) params.set('force', '1');
      if (forceRefresh) params.set('_t', String(Date.now()));
      const res = await fetchWithTimeout(
        `/api/macro/house-price-70?${params.toString()}`,
        { cache: 'no-store' },
        15000
      );
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as HousePrice70Snapshot;
          if (data && data.ok && Array.isArray(data.items) && data.items.length > 0) {
            return saveCachedHousePrice70(kind, data);
          }
        }
      }
    } catch {}
  }

  // Real-device Capacitor APK path & static-web fallback: direct Eastmoney -> JSONP -> NBS HTML
  const directEm = await fetchHousePrice70DirectEastmoney(kind, forceRefresh);
  if (directEm && directEm.items.length > 0) {
    return saveCachedHousePrice70(kind, directEm);
  }

  const directNbs = await fetchHousePrice70DirectNbs(kind);
  if (directNbs && directNbs.items.length > 0) {
    return saveCachedHousePrice70(kind, directNbs);
  }

  return cached && (!cached.kind || cached.kind === kind) ? cached : null;
}

export function formatSignedPct(val: number, withPercentSign = false): string {
  const normalized = Object.is(val, -0) ? 0 : val;
  const fixed = Math.abs(normalized).toFixed(1);
  if (normalized > 0) return `+${fixed}${withPercentSign ? '%' : ''}`;
  if (normalized < 0) return `-${fixed}${withPercentSign ? '%' : ''}`;
  return `0.0${withPercentSign ? '%' : ''}`;
}
