import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  scrapeAllOpinionsConcurrent,
  fetchOpinionDetailNative,
} from './src/services/opinions/scraper';
import { isAllowlistedOpinionUrl } from './src/services/opinions/http';
import type { OpinionArticle, OpinionSourceId } from './src/services/opinions/types';
import { taxCopilotRouter } from './server/taxCopilotRouter';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const getCliArg = (flag: string): string | undefined => {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const eq = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : undefined;
};

const cliPort = getCliArg('--port');
const envPort =
  process.env.PORT && process.env.PORT !== process.env.NGINX_PORT
    ? process.env.PORT
    : process.env.DEFAULT_APP_PORT;
const PORT = Number(cliPort || envPort) || 3000;
const HOST = getCliArg('--host') || process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

// Strict server-side allowlisted upstream data endpoints (no user-supplied URLs)
const OFFICIAL_ENDPOINTS = {
  cpi: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_CPI&columns=REPORT_DATE,TIME,NATIONAL_SAME,NATIONAL_SEQUENTIAL,CITY_SAME,RURAL_SAME&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  ppi: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_PPI&columns=REPORT_DATE,TIME,BASE,BASE_SAME&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  pmi: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_PMI&columns=REPORT_DATE,TIME,MAKE_INDEX,NMAKE_INDEX&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  rscg: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_TOTAL_RETAIL&columns=REPORT_DATE,TIME,RETAIL_TOTAL,RETAIL_TOTAL_SAME,RETAIL_TOTAL_ACCUMULATE&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  indVa: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_INDUS_GROW&columns=REPORT_DATE,TIME,BASE_SAME,BASE_ACCUMULATE&pageSize=140&sortColumns=REPORT_DATE&sortTypes=-1',
  treasury: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_WEB_TREASURYYIELD&columns=SOLAR_DATE,EMM00166462,EMM00166466,EMM00166469,EMG00001306,EMG00001310,EMG00001312&pageSize=300&sortColumns=SOLAR_DATE&sortTypes=-1',
  rmbLoan: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_RMB_LOAN&columns=REPORT_DATE,LOAN_TOTAL,LOAN_SAME&pageSize=48&sortColumns=REPORT_DATE&sortTypes=-1',
  moneySupply: 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_CURRENCY_SUPPLY&columns=REPORT_DATE,BASIC_CURRENCY_SAME,CURRENCY_SAME&pageSize=48&sortColumns=REPORT_DATE&sortTypes=-1',
  pbcReportsIndex: 'https://www.pbc.gov.cn/diaochatongjisi/116219/116225/index.html',
  pbcShrzIndex2026: 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/2026ntjsj/shrzgm/index.html',
  pbcStatsArchiveIndex: 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/index.html',
  usTreasuryCsv: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2026/all?type=daily_treasury_yield_curve&field_tdr_date_value=2026&_format=csv',
} as const;

const MEDIA_ENDPOINTS = {
  yicaiLatest: 'https://www.yicai.com/api/ajax/getlatest?page=1&pagesize=25',
  yicaiMacroSearch: 'https://www.yicai.com/api/ajax/getsearch?type=0&key=%E7%A4%BE%E8%9E%8D',
  wsjChinaRss: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain',
  wsjEconomyRss: 'https://feeds.a.dj.com/rss/RSSWorldNews.xml',
} as const;

export interface TriSourceChannelStatus {
  id: 'official' | 'yicai' | 'wsj_cn';
  name: string;
  ok: boolean;
  latencyMs: number;
  headline?: string;
}

export interface TriSourceSeriesPoint {
  period: string;
  value: number;
  secondaryValue?: number;
}

export interface TriSourceSnapshot {
  timestampUtc: number;
  utcIso: string;
  channels: TriSourceChannelStatus[];
  cpi?: {
    period: string;
    yoy: number;
    mom?: number;
    citySame?: number;
    ruralSame?: number;
    history: TriSourceSeriesPoint[];
  };
  ppi?: {
    period: string;
    yoy: number;
    momDelta?: number;
    baseIdx?: number;
    history: TriSourceSeriesPoint[];
  };
  pmi?: {
    period: string;
    mfg: number;
    nonMfg?: number;
    momDiff?: number;
    yoyDiff?: number;
    history: TriSourceSeriesPoint[];
  };
  rscg?: {
    period: string;
    totalTrillion?: number;
    accTrillion?: number;
    yoy: number;
    history: TriSourceSeriesPoint[];
  };
  indVa?: {
    period: string;
    yoy: number;
    accYoy?: number;
    history: TriSourceSeriesPoint[];
  };
  tsf?: {
    period: string;
    releaseDate?: string;
    stockTrillion?: number;
    yoy?: number;
    prevYoy?: number;
    momPctPts?: number;
    sourceChannel: string;
    history?: TriSourceSeriesPoint[];
    stockHistory?: TriSourceSeriesPoint[];
  };
  cn10y?: {
    date: string;
    yieldPct: number;
    bpsDiff: number;
    y5?: number;
    y30?: number;
    history: TriSourceSeriesPoint[];
  };
  us10y?: {
    date: string;
    yieldPct: number;
    bpsDiff: number;
    y2?: number;
    y30?: number;
    history: TriSourceSeriesPoint[];
  };
  mediaInsights: {
    yicaiHeadlines: string[];
    wsjCnHeadlines: string[];
  };
}

let cachedTriSource: { ts: number; data: TriSourceSnapshot } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

function inRange(n: number | null, min: number, max: number): n is number {
  return n !== null && Number.isFinite(n) && n >= min && n <= max;
}

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function fetchJsonSafe(
  url: string,
  timeoutMs = 5500,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; data: unknown; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'application/json, text/plain, */*',
        ...(extraHeaders || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) return { ok: false, data: null, latencyMs };
    const text = await res.text();
    try {
      return { ok: true, data: JSON.parse(text), latencyMs };
    } catch {
      return { ok: false, data: null, latencyMs };
    }
  } catch {
    return { ok: false, data: null, latencyMs: Date.now() - t0 };
  }
}

async function fetchTextSafe(
  url: string,
  timeoutMs = 5500,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; text: string; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'application/rss+xml, application/xml, text/xml, text/csv, text/plain, */*',
        ...(extraHeaders || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) return { ok: false, text: '', latencyMs };
    const text = await res.text();
    return { ok: true, text, latencyMs };
  } catch {
    return { ok: false, text: '', latencyMs: Date.now() - t0 };
  }
}

async function fetchTextBufferAware(
  url: string,
  timeoutMs = 6000,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; text: string; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'text/html, application/xhtml+xml, text/plain, */*',
        ...(extraHeaders || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) return { ok: false, text: '', latencyMs };
    const buf = await res.arrayBuffer();
    const contentType = res.headers.get('content-type') || '';
    const utf8 = new TextDecoder('utf-8').decode(buf);
    const metaHead = utf8.slice(0, 1500);
    const declaresGb = /charset\s*=\s*["']?\s*(?:gb2312|gbk|gb18030)/i.test(contentType + ' ' + metaHead);
    const declaresUtf8 = /charset\s*=\s*["']?\s*utf-?8/i.test(contentType + ' ' + metaHead);
    let text = utf8;
    if (declaresGb || (!declaresUtf8 && (utf8.includes('\ufffd') || !/[\u4e00-\u9fa5]/.test(utf8)))) {
      text = new TextDecoder('gb18030').decode(buf);
    }
    return { ok: true, text, latencyMs };
  } catch {
    return { ok: false, text: '', latencyMs: Date.now() - t0 };
  }
}

interface ParsedPbcTsfResult {
  period: string;
  stockTrillion: number;
  yoy: number;
  prevYoy?: number;
  momPctPts?: number;
  history: TriSourceSeriesPoint[];
  stockHistory: TriSourceSeriesPoint[];
}

function parsePbcTsfStockTable(html: string): ParsedPbcTsfResult | null {
  if (!html || !/社会融资规模存量|AFRE\s*\(stock\)/i.test(html)) return null;
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
    [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
    )
  );
  const hdrRow = rows.find((r) => r.some((c) => /20\d\d\.\d{1,2}/.test(c)));
  const dataRow = rows.find((r) => r[0] && /社会融资规模存量/.test(r[0]) && !/统计表/.test(r[0]));
  if (!hdrRow || !dataRow) return null;

  const months = hdrRow
    .map((c) => c.match(/(20\d\d)\.(\d{1,2})/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => `${m[1]}-${m[2].padStart(2, '0')}`);

  const vals = dataRow
    .slice(1)
    .map((v) => v.trim())
    .filter((v) => v !== '');

  if (months.length === 0 || vals.length < 2) return null;

  const history: TriSourceSeriesPoint[] = [];
  const stockHistory: TriSourceSeriesPoint[] = [];

  for (let idx = 0; idx < months.length; idx++) {
    const period = months[idx];
    const stockVal = toNum(vals[idx * 2]);
    const yoyVal = toNum(vals[idx * 2 + 1]);
    if (inRange(stockVal, 100, 900) && inRange(yoyVal, 1, 30)) {
      const cleanStock = Number(stockVal.toFixed(2));
      const cleanYoy = Number(yoyVal.toFixed(1));
      stockHistory.push({ period, value: cleanStock });
      history.push({ period, value: cleanYoy });
    }
  }

  if (history.length === 0 || stockHistory.length === 0) return null;
  const latestYoy = history[history.length - 1];
  const latestStock = stockHistory[stockHistory.length - 1];
  const prevYoy = history.length >= 2 ? history[history.length - 2].value : undefined;
  const momPctPts =
    prevYoy !== undefined ? Number((latestYoy.value - prevYoy).toFixed(1)) : undefined;

  return {
    period: latestYoy.period,
    stockTrillion: latestStock.value,
    yoy: latestYoy.value,
    prevYoy,
    momPctPts,
    history,
    stockHistory,
  };
}

function extractXmlTitles(xml: string, limit = 15): string[] {
  if (!xml) return [];
  const titles: string[] = [];
  const itemRegex = /<item[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && titles.length < limit) {
    const clean = match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (clean) titles.push(clean);
  }
  return titles;
}

function extractMacroSnippetsFromTexts(texts: string[]): {
  tsfPeriod?: string;
  tsfStock?: number;
  tsfYoY?: number;
  cpiYoY?: number;
  ppiYoY?: number;
  pmiMfg?: number;
  rscgYoY?: number;
} {
  const out: {
    tsfPeriod?: string;
    tsfStock?: number;
    tsfYoY?: number;
    cpiYoY?: number;
    ppiYoY?: number;
    pmiMfg?: number;
    rscgYoY?: number;
  } = {};

  for (const raw of texts) {
    const t = raw.replace(/\s+/g, '');
    if (out.tsfStock === undefined && /社会融资规模存量|社融存量/.test(t)) {
      const mPeriod = t.match(/(20\d{2})年(\d{1,2})月/);
      if (mPeriod) {
        const yy = Number(mPeriod[1]);
        const mm = Number(mPeriod[2]);
        if (yy >= 2016 && mm >= 1 && mm <= 12) {
          out.tsfPeriod = `${yy}-${String(mm).padStart(2, '0')}`;
        }
      }
      const mStock = t.match(/([4-7]\d{2}(?:\.\d{1,2})?)万亿/);
      if (mStock) {
        const v = Number(mStock[1]);
        if (inRange(v, 400, 750)) out.tsfStock = Number(v.toFixed(2));
      }
      const mYoY = t.match(/同比(?:增长|增)?([0-9]+(?:\.[0-9])?)%/);
      if (mYoY) {
        const v = Number(mYoY[1]);
        if (inRange(v, 3, 20)) out.tsfYoY = Number(v.toFixed(1));
      }
    }
    if (out.cpiYoY === undefined && /CPI/i.test(t)) {
      const mCpi = t.match(/CPI[^0-9\-+]{0,12}(?:同比(?:上涨|增长|下降|回落)?)\s*([-+]?\d+(?:\.\d)?)%/i);
      if (mCpi) {
        const v = Number(mCpi[1]);
        if (inRange(v, -3, 8)) out.cpiYoY = Number(v.toFixed(1));
      }
    }
    if (out.ppiYoY === undefined && /PPI/i.test(t)) {
      const mPpi = t.match(/PPI[^0-9\-+]{0,12}(?:同比(?:上涨|增长|下降)?)\s*([-+]?\d+(?:\.\d)?)%/i);
      if (mPpi) {
        const v = Number(mPpi[1]);
        if (inRange(v, -8, 15)) out.ppiYoY = Number(v.toFixed(1));
      }
    }
    if (out.pmiMfg === undefined && /制造业PMI/i.test(t)) {
      const mPmi = t.match(/制造业PMI[^\d]{0,10}(\d{2}(?:\.\d)?)/i);
      if (mPmi) {
        const v = Number(mPmi[1]);
        if (inRange(v, 35, 62)) out.pmiMfg = Number(v.toFixed(1));
      }
    }
    if (out.rscgYoY === undefined && /社会消费品零售总额|社零/.test(t)) {
      const mRscg = t.match(/同比(?:增长|下降)?\s*([-+]?\d+(?:\.\d)?)%/);
      if (mRscg) {
        const v = Number(mRscg[1]);
        if (inRange(v, -25, 35)) out.rscgYoY = Number(v.toFixed(1));
      }
    }
  }
  return out;
}

async function buildTriSourceSnapshot(): Promise<TriSourceSnapshot> {
  const now = Date.now();

  const [
    cpiRes,
    ppiRes,
    pmiRes,
    rscgRes,
    indVaRes,
    treasuryRes,
    usTreasuryCsvRes,
    pbcShrzIndexRes,
    pbcReportsIndexRes,
    yicaiLatestRes,
    yicaiSearchRes,
    wsjCnRes,
    wsjEcoRes,
  ] = await Promise.all([
    fetchJsonSafe(OFFICIAL_ENDPOINTS.cpi),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.ppi),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.pmi),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.rscg),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.indVa),
    fetchJsonSafe(OFFICIAL_ENDPOINTS.treasury),
    fetchTextSafe(OFFICIAL_ENDPOINTS.usTreasuryCsv),
    fetchTextBufferAware(OFFICIAL_ENDPOINTS.pbcShrzIndex2026, 4000),
    fetchTextBufferAware(OFFICIAL_ENDPOINTS.pbcReportsIndex, 4000),
    fetchJsonSafe(MEDIA_ENDPOINTS.yicaiLatest, 4000),
    fetchJsonSafe(MEDIA_ENDPOINTS.yicaiMacroSearch, 4000),
    fetchTextSafe(MEDIA_ENDPOINTS.wsjChinaRss, 4000),
    fetchTextSafe(MEDIA_ENDPOINTS.wsjEconomyRss, 4000),
  ]);

  const officialOk =
    cpiRes.ok ||
    ppiRes.ok ||
    pmiRes.ok ||
    rscgRes.ok ||
    indVaRes.ok ||
    treasuryRes.ok ||
    usTreasuryCsvRes.ok ||
    pbcShrzIndexRes.ok ||
    pbcReportsIndexRes.ok;

  // Parse Yicai items
  const yicaiItems: string[] = [];
  for (const res of [yicaiLatestRes, yicaiSearchRes]) {
    if (res.ok && res.data && typeof res.data === 'object') {
      const list = Array.isArray(res.data)
        ? res.data
        : Array.isArray((res.data as Record<string, unknown>).data)
        ? ((res.data as Record<string, unknown>).data as unknown[])
        : [];
      for (const item of list) {
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const title = String(obj.NewsTitle || obj.title || '').trim();
          const notes = String(obj.NewsNotes || obj.desc || '').trim();
          if (title) yicaiItems.push(notes ? `${title}：${notes}` : title);
        }
      }
    }
  }
  const yicaiOk = yicaiLatestRes.ok || yicaiSearchRes.ok;

  // Parse WSJ Chinese headlines
  const wsjCnHeadlines = [
    ...extractXmlTitles(wsjCnRes.text, 12),
    ...extractXmlTitles(wsjEcoRes.text, 12),
  ].slice(0, 15);
  const wsjOk = (wsjCnRes.ok && wsjCnHeadlines.length > 0) || (wsjEcoRes.ok && wsjCnHeadlines.length > 0);

  const yicaiExtracted = extractMacroSnippetsFromTexts(yicaiItems);
  const wsjExtracted = extractMacroSnippetsFromTexts(wsjCnHeadlines);

  const snapshot: TriSourceSnapshot = {
    timestampUtc: now,
    utcIso: new Date(now).toISOString(),
    channels: [
      {
        id: 'official',
        name: '官方权威数据源 (统计局/央行/财政部)',
        ok: officialOk,
        latencyMs: Math.min(
          cpiRes.latencyMs,
          treasuryRes.latencyMs,
          usTreasuryCsvRes.latencyMs
        ),
      },
      {
        id: 'yicai',
        name: '第一财经 (Yicai)',
        ok: yicaiOk,
        latencyMs: Math.min(yicaiLatestRes.latencyMs, yicaiSearchRes.latencyMs),
        headline: yicaiItems[0]?.slice(0, 80),
      },
      {
        id: 'wsj_cn',
        name: '华尔街日报中文网 (WSJ Chinese)',
        ok: wsjOk,
        latencyMs: Math.min(wsjCnRes.latencyMs, wsjEcoRes.latencyMs),
        headline: wsjCnHeadlines[0]?.slice(0, 80),
      },
    ],
    mediaInsights: {
      yicaiHeadlines: yicaiItems.slice(0, 8),
      wsjCnHeadlines: wsjCnHeadlines.slice(0, 8),
    },
  };

  // Official CPI
  const cpiRows = ((cpiRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.NATIONAL_SAME), -4, 10));
  if (cpiRows.length > 0) {
    const latest = cpiRows[0];
    const yoy = toNum(latest.NATIONAL_SAME)!;
    const mom = toNum(latest.NATIONAL_SEQUENTIAL);
    const citySame = toNum(latest.CITY_SAME);
    const ruralSame = toNum(latest.RURAL_SAME);
    snapshot.cpi = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      yoy: Number(yoy.toFixed(1)),
      mom: mom !== null ? Number(mom.toFixed(1)) : undefined,
      citySame: citySame !== null ? Number(citySame.toFixed(1)) : undefined,
      ruralSame: ruralSame !== null ? Number(ruralSame.toFixed(1)) : undefined,
      history: [...cpiRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.NATIONAL_SAME)!.toFixed(1)),
      })),
    };
  }

  // Official PPI
  const ppiRows = ((ppiRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.BASE_SAME), -10, 20));
  if (ppiRows.length > 0) {
    const latest = ppiRows[0];
    const prev = ppiRows[1];
    const yoy = toNum(latest.BASE_SAME)!;
    const prevYoy = prev ? toNum(prev.BASE_SAME) : yoy;
    const baseIdx = toNum(latest.BASE);
    snapshot.ppi = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      yoy: Number(yoy.toFixed(1)),
      momDelta: prevYoy !== null ? Number((yoy - prevYoy).toFixed(1)) : undefined,
      baseIdx: baseIdx !== null ? Number(baseIdx.toFixed(1)) : undefined,
      history: [...ppiRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.BASE_SAME)!.toFixed(1)),
      })),
    };
  }

  // Official PMI
  const pmiRows = ((pmiRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.MAKE_INDEX), 30, 65));
  if (pmiRows.length > 0) {
    const latest = pmiRows[0];
    const prev = pmiRows[1];
    const prevYear = pmiRows[12];
    const mfg = toNum(latest.MAKE_INDEX)!;
    const nonMfg = toNum(latest.NMAKE_INDEX);
    const prevMfg = prev ? toNum(prev.MAKE_INDEX) : mfg;
    const prevYearMfg = prevYear ? toNum(prevYear.MAKE_INDEX) : mfg;
    snapshot.pmi = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      mfg: Number(mfg.toFixed(1)),
      nonMfg: nonMfg !== null ? Number(nonMfg.toFixed(1)) : undefined,
      momDiff: prevMfg !== null ? Number((mfg - prevMfg).toFixed(1)) : undefined,
      yoyDiff: prevYearMfg !== null ? Number((mfg - prevYearMfg).toFixed(1)) : undefined,
      history: [...pmiRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.MAKE_INDEX)!.toFixed(1)),
      })),
    };
  }

  // Official RSCG
  const rscgRows = ((rscgRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.RETAIL_TOTAL_SAME), -30, 45));
  if (rscgRows.length > 0) {
    const latest = rscgRows[0];
    const yoy = toNum(latest.RETAIL_TOTAL_SAME)!;
    const totalYi = toNum(latest.RETAIL_TOTAL);
    const accYi = toNum(latest.RETAIL_TOTAL_ACCUMULATE);
    snapshot.rscg = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      totalTrillion: totalYi && totalYi > 0 ? Number((totalYi / 10000).toFixed(2)) : undefined,
      accTrillion: accYi && accYi > 0 ? Number((accYi / 10000).toFixed(2)) : undefined,
      yoy: Number(yoy.toFixed(1)),
      history: [...rscgRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.RETAIL_TOTAL_SAME)!.toFixed(1)),
      })),
    };
  }

  // Official Industrial Value Added (YoY)
  const indVaRows = ((indVaRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.REPORT_DATE || '').slice(0, 7) >= '2016-01' && inRange(toNum(r.BASE_SAME), -30, 45));
  if (indVaRows.length > 0) {
    const latest = indVaRows[0];
    const yoy = toNum(latest.BASE_SAME)!;
    const accYoy = toNum(latest.BASE_ACCUMULATE);
    snapshot.indVa = {
      period: String(latest.REPORT_DATE || '').slice(0, 7),
      yoy: Number(yoy.toFixed(1)),
      accYoy: accYoy !== null ? Number(accYoy.toFixed(1)) : undefined,
      history: [...indVaRows].reverse().map((r) => ({
        period: String(r.REPORT_DATE || '').slice(0, 7),
        value: Number(toNum(r.BASE_SAME)!.toFixed(1)),
      })),
    };
  }

  // Official PBOC TSF Stock & YoY extraction (with Yicai + WSJ Chinese media corroboration)
  let officialPbcTsf: ParsedPbcTsfResult | null = null;
  let officialPbcReleaseDate: string | undefined;
  let latestReportHref: string | undefined;
  let latestReportPeriod: string | undefined;

  if (pbcReportsIndexRes.ok && pbcReportsIndexRes.text) {
    const repMatch = [
      ...pbcReportsIndexRes.text.matchAll(
        /<a[^>]+href=["']([^"']+)["'][^>]*>([^<]*(20\d{2})年(\d{1,2})月金融统计数据报告[^<]*)<\/a>/gi
      ),
    ][0];
    if (repMatch) {
      const dm = repMatch[1].match(/\/(20\d\d)(\d{2})(\d{2})\d+/);
      if (dm) {
        officialPbcReleaseDate = `${dm[1]}年${dm[2]}月${dm[3]}日`;
      }
      if (/^\/diaochatongjisi\/[a-zA-Z0-9/_.-]+$/.test(repMatch[1]) && !repMatch[1].includes('..')) {
        latestReportHref = repMatch[1];
      }
      const repYear = Number(repMatch[3]);
      const repMonth = Number(repMatch[4]);
      if (repYear >= 2016 && repMonth >= 1 && repMonth <= 12) {
        latestReportPeriod = `${repYear}-${String(repMonth).padStart(2, '0')}`;
      }
    }
  }

  if (pbcShrzIndexRes.ok && pbcShrzIndexRes.text) {
    const htmPaths = [
      ...new Set(
        [...pbcShrzIndexRes.text.matchAll(/href=["'](\/diaochatongjisi\/attachDir\/[^"']+\.htm)["']/gi)].map(
          (m) => m[1]
        )
      ),
    ].filter((p) => !p.includes('..'));
    if (htmPaths.length > 0) {
      const htmPages = await Promise.all(
        htmPaths.slice(0, 4).map((p) => fetchTextBufferAware(`https://www.pbc.gov.cn${p}`, 4000))
      );
      for (const page of htmPages) {
        if (!page.ok) continue;
        const parsed = parsePbcTsfStockTable(page.text);
        if (parsed) {
          officialPbcTsf = parsed;
          break;
        }
      }
    }
  }

  // Year-rollover resilience: if PBOC index links a newer 金融统计数据报告 (e.g. 2027-01+) than the 2026 table, parse that official report
  if (
    latestReportHref &&
    latestReportPeriod &&
    (!officialPbcTsf || latestReportPeriod > officialPbcTsf.period)
  ) {
    const repArticle = await fetchTextBufferAware(`https://www.pbc.gov.cn${latestReportHref}`, 4000);
    if (repArticle.ok && repArticle.text) {
      const cleanTxt = repArticle.text.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
      const mRepStock = cleanTxt.match(
        /(20\d{2})年(\d{1,2})月末社会融资规模存量为([4-7]\d{2}(?:\.\d{1,2})?)万亿元[，,]同比(?:增长|增)([0-9]+(?:\.[0-9])?)%/
      );
      if (mRepStock) {
        const repPeriod = `${mRepStock[1]}-${mRepStock[2].padStart(2, '0')}`;
        const repStock = Number(Number(mRepStock[3]).toFixed(2));
        const repYoY = Number(Number(mRepStock[4]).toFixed(1));
        if (inRange(repStock, 400, 900) && inRange(repYoY, 1, 30)) {
          if (officialPbcTsf && repPeriod > officialPbcTsf.period) {
            const prevYoy = officialPbcTsf.yoy;
            const momPctPts = Number((repYoY - prevYoy).toFixed(1));
            officialPbcTsf = {
              period: repPeriod,
              stockTrillion: repStock,
              yoy: repYoY,
              prevYoy,
              momPctPts,
              history: [...officialPbcTsf.history, { period: repPeriod, value: repYoY }],
              stockHistory: [...officialPbcTsf.stockHistory, { period: repPeriod, value: repStock }],
            };
          } else if (!officialPbcTsf) {
            officialPbcTsf = {
              period: repPeriod,
              stockTrillion: repStock,
              yoy: repYoY,
              history: [{ period: repPeriod, value: repYoY }],
              stockHistory: [{ period: repPeriod, value: repStock }],
            };
          }
        }
      }
    }
  }

  const mediaTsfStock = yicaiExtracted.tsfStock ?? wsjExtracted.tsfStock;
  const mediaTsfYoY = yicaiExtracted.tsfYoY ?? wsjExtracted.tsfYoY;
  const mediaTsfPeriod = yicaiExtracted.tsfPeriod ?? wsjExtracted.tsfPeriod;

  if (officialPbcTsf) {
    snapshot.tsf = {
      period: officialPbcTsf.period,
      releaseDate: officialPbcReleaseDate,
      stockTrillion: officialPbcTsf.stockTrillion,
      yoy: officialPbcTsf.yoy,
      prevYoy: officialPbcTsf.prevYoy,
      momPctPts: officialPbcTsf.momPctPts,
      sourceChannel: '中国人民银行',
      history: officialPbcTsf.history,
      stockHistory: officialPbcTsf.stockHistory,
    };
  } else if (mediaTsfPeriod && (mediaTsfStock !== undefined || mediaTsfYoY !== undefined)) {
    snapshot.tsf = {
      period: mediaTsfPeriod,
      stockTrillion: mediaTsfStock,
      yoy: mediaTsfYoY,
      sourceChannel:
        yicaiExtracted.tsfStock !== undefined || yicaiExtracted.tsfYoY !== undefined
          ? '第一财经'
          : '华尔街日报中文网',
    };
  }

  // Official CN & US 10Y Treasury yields
  const yieldRows = ((treasuryRes.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || [])
    .filter((r) => String(r.SOLAR_DATE || '').slice(0, 10) >= '2016-01-01');
  const cnRows = yieldRows.filter((r) => inRange(toNum(r.EMM00166466), 0.5, 6.0));
  const usRows = yieldRows.filter((r) => inRange(toNum(r.EMG00001310), 0.2, 8.0));

  if (cnRows.length > 0) {
    const latest = cnRows[0];
    const prev = cnRows[1];
    const val = toNum(latest.EMM00166466)!;
    const prevVal = prev ? toNum(prev.EMM00166466) : val;
    snapshot.cn10y = {
      date: String(latest.SOLAR_DATE || '').slice(0, 10),
      yieldPct: Number(val.toFixed(2)),
      bpsDiff: prevVal !== null ? Math.round((val - prevVal) * 100) : 0,
      y5: toNum(latest.EMM00166462) ?? undefined,
      y30: toNum(latest.EMM00166469) ?? undefined,
      history: [...cnRows].reverse().map((r) => ({
        period: String(r.SOLAR_DATE || '').slice(0, 7),
        value: Number(toNum(r.EMM00166466)!.toFixed(2)),
      })),
    };
  }

  if (usRows.length > 0) {
    const latest = usRows[0];
    const prev = usRows[1];
    const val = toNum(latest.EMG00001310)!;
    const prevVal = prev ? toNum(prev.EMG00001310) : val;
    snapshot.us10y = {
      date: String(latest.SOLAR_DATE || '').slice(0, 10),
      yieldPct: Number(val.toFixed(2)),
      bpsDiff: prevVal !== null ? Math.round((val - prevVal) * 100) : 0,
      y2: toNum(latest.EMG00001306) ?? undefined,
      y30: toNum(latest.EMG00001312) ?? undefined,
      history: [...usRows].reverse().map((r) => ({
        period: String(r.SOLAR_DATE || '').slice(0, 7),
        value: Number(toNum(r.EMG00001310)!.toFixed(2)),
      })),
    };
  } else if (usTreasuryCsvRes.ok && usTreasuryCsvRes.text) {
    // Parse US Treasury official CSV if Eastmoney US yield column is absent
    const lines = usTreasuryCsvRes.text.trim().split(/\r?\n/);
    if (lines.length >= 2) {
      const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
      const dateIdx = headers.findIndex((h) => /date/i.test(h));
      const y10Idx = headers.findIndex((h) => /^10\s*yr/i.test(h));
      const y2Idx = headers.findIndex((h) => /^2\s*yr/i.test(h));
      const y30Idx = headers.findIndex((h) => /^30\s*yr/i.test(h));
      if (dateIdx >= 0 && y10Idx >= 0) {
        const parsed: Array<{ date: string; y10: number; y2?: number; y30?: number }> = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
          const y10 = toNum(cols[y10Idx]);
          const rawDate = cols[dateIdx];
          if (rawDate && inRange(y10, 0.2, 8.0)) {
            const mdy = rawDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
            const isoDate = mdy ? `${mdy[3]}-${mdy[1]}-${mdy[2]}` : rawDate.slice(0, 10);
            parsed.push({
              date: isoDate,
              y10: Number(y10.toFixed(2)),
              y2: y2Idx >= 0 ? toNum(cols[y2Idx]) ?? undefined : undefined,
              y30: y30Idx >= 0 ? toNum(cols[y30Idx]) ?? undefined : undefined,
            });
          }
        }
        parsed.sort((a, b) => b.date.localeCompare(a.date));
        if (parsed.length > 0) {
          const latest = parsed[0];
          const prev = parsed[1] || latest;
          snapshot.us10y = {
            date: latest.date,
            yieldPct: latest.y10,
            bpsDiff: Math.round((latest.y10 - prev.y10) * 100),
            y2: latest.y2,
            y30: latest.y30,
            history: [...parsed].reverse().map((p) => ({
              period: p.date.slice(0, 7),
              value: p.y10,
            })),
          };
        }
      }
    }
  }

  return snapshot;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(taxCopilotRouter);
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    const now = Date.now();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      timestampUtc: now,
      utcMs: now,
      utcIso: new Date(now).toISOString(),
    });
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Server-Side Opinions Scraping & Detail Denoising
  // -------------------------------------------------------------------------
  const ALLOWED_OPINION_SOURCES = new Set<OpinionSourceId>([
    'qiushi',
    'zjxc',
    'liaowang',
    'yicai',
    'lifeweek',
    'zaobao',
  ]);
  let cachedOpinionsLive: {
    ts: number;
    data: {
      ok: boolean;
      articles: OpinionArticle[];
      channelStatuses: unknown[];
      fetchedAt: number;
    };
  } | null = null;
  const OPINIONS_LIVE_CACHE_TTL_MS = 10 * 60 * 1000;
  const cachedOpinionDetailMap = new Map<
    string,
    { ts: number; detail: Awaited<ReturnType<typeof fetchOpinionDetailNative>> }
  >();
  const OPINION_DETAIL_CACHE_TTL_MS = 30 * 60 * 1000;

  app.get('/api/opinions/live', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    const page = Math.max(1, Math.min(10, Number(req.query.page) || 1));
    const zjxcPage = Math.max(2, Math.min(30, Number(req.query.zjxcPage) || 2));
    const yicaiPage = Math.max(2, Math.min(15, Number(req.query.yicaiPage) || 2));

    if (
      !force &&
      page === 1 &&
      cachedOpinionsLive &&
      Date.now() - cachedOpinionsLive.ts < OPINIONS_LIVE_CACHE_TTL_MS
    ) {
      res.json(cachedOpinionsLive.data);
      return;
    }

    try {
      const scraped = await scrapeAllOpinionsConcurrent({
        page,
        zjxcPage,
        yicaiPage,
        includeCloudOutlets: true,
        timestamp: Date.now(),
      });

      const merged = [...scraped.articles];
      try {
        const snapshotPath = path.resolve(__dirname, 'public', 'data', 'opinions.json');
        if (fs.existsSync(snapshotPath)) {
          const raw = fs.readFileSync(snapshotPath, 'utf-8');
          const snap = JSON.parse(raw) as { articles?: OpinionArticle[] };
          if (Array.isArray(snap?.articles)) {
            const seenUrls = new Set(merged.map((a) => (a.sourceUrl || '').replace(/\/+$/, '').toLowerCase()));
            for (const item of snap.articles) {
              const key = (item.sourceUrl || '').replace(/\/+$/, '').toLowerCase();
              if (key && !seenUrls.has(key)) {
                seenUrls.add(key);
                merged.push(item);
              }
            }
          }
        }
      } catch {}

      const payload = {
        ok: merged.length > 0,
        articles: merged,
        channelStatuses: scraped.channelStatuses,
        fetchedAt: Date.now(),
      };
      if (payload.ok && page === 1) {
        cachedOpinionsLive = { ts: Date.now(), data: payload };
      }
      res.json(payload);
    } catch {
      if (cachedOpinionsLive) {
        res.json(cachedOpinionsLive.data);
        return;
      }
      res.status(502).json({ ok: false, articles: [], channelStatuses: [], fetchedAt: Date.now() });
    }
  });

  app.get('/api/opinions/detail', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const rawSourceId = typeof req.query.sourceId === 'string' ? req.query.sourceId.trim() : '';

    if (
      !ALLOWED_OPINION_SOURCES.has(rawSourceId as OpinionSourceId) ||
      !isAllowlistedOpinionUrl(rawUrl, rawSourceId)
    ) {
      res.status(400).json({ ok: false, error: 'Invalid or non-allowlisted opinion URL' });
      return;
    }

    const cacheKey = `${rawSourceId}:${rawUrl}`;
    const hit = cachedOpinionDetailMap.get(cacheKey);
    if (hit && Date.now() - hit.ts < OPINION_DETAIL_CACHE_TTL_MS && hit.detail) {
      res.json({ ok: true, detail: hit.detail });
      return;
    }

    try {
      const stubArticle: OpinionArticle = {
        id: cacheKey,
        sourceId: rawSourceId as OpinionSourceId,
        sourceName: rawSourceId,
        title: typeof req.query.title === 'string' ? req.query.title.slice(0, 140) : '',
        summary: '',
        paragraphs: [],
        publishedAt: '',
        sourceUrl: rawUrl,
        fetchedAt: Date.now(),
      };
      const detail = await fetchOpinionDetailNative(stubArticle, {
        allowDirectCloudOutlets: true,
      });
      if (!detail || !Array.isArray(detail.paragraphs) || detail.paragraphs.length < 1) {
        res.json({ ok: false, detail: null });
        return;
      }
      if (cachedOpinionDetailMap.size >= 120) {
        const oldestKey = cachedOpinionDetailMap.keys().next().value;
        if (oldestKey) cachedOpinionDetailMap.delete(oldestKey);
      }
      cachedOpinionDetailMap.set(cacheKey, { ts: Date.now(), detail });
      res.json({ ok: true, detail });
    } catch {
      res.status(502).json({ ok: false, detail: null });
    }
  });

  app.get('/api/macro/tri-source', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    try {
      if (!force && cachedTriSource && Date.now() - cachedTriSource.ts < CACHE_TTL_MS) {
        res.json(cachedTriSource.data);
        return;
      }
      const data = await buildTriSourceSnapshot();
      cachedTriSource = { ts: Date.now(), data };
      res.json(data);
    } catch {
      if (cachedTriSource) {
        res.json(cachedTriSource.data);
        return;
      }
      res.status(200).json({
        timestampUtc: Date.now(),
        utcIso: new Date().toISOString(),
        channels: [
          { id: 'official', name: '官方权威数据源', ok: false, latencyMs: 0 },
          { id: 'yicai', name: '第一财经 (Yicai)', ok: false, latencyMs: 0 },
          { id: 'wsj_cn', name: '华尔街日报中文网 (WSJ Chinese)', ok: false, latencyMs: 0 },
        ],
        mediaInsights: { yicaiHeadlines: [], wsjCnHeadlines: [] },
      });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Eastmoney DataCenter Macro Proxy (avoids web JSONP/CORS)
  // -------------------------------------------------------------------------
  const ALLOWED_EASTMONEY_REPORTS = new Set([
    'RPT_ECONOMY_CPI',
    'RPT_ECONOMY_PPI',
    'RPT_ECONOMY_PMI',
    'RPT_ECONOMY_TOTAL_RETAIL',
    'RPT_ECONOMY_INDUS_GROW',
    'RPT_ECONOMY_ASSET_INVEST',
    'RPT_ECONOMY_CUSTOMS',
    'RPT_ECONOMY_CURRENCY_SUPPLY',
    'RPT_ECONOMY_RMB_LOAN',
    'RPT_ECONOMY_GDP',
    'RPT_ECONOMY_HOUSE_PRICE',
    'RPTA_WEB_TREASURYYIELD',
    'RPTA_WEB_RATE',
  ]);
  const cachedEastmoneyDcMap = new Map<string, { ts: number; data: unknown }>();
  const EASTMONEY_DC_CACHE_TTL_MS = 2 * 60 * 1000;

  app.get('/api/eastmoney/datacenter', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const reportName = typeof req.query.reportName === 'string' ? req.query.reportName.trim() : '';
    const columns = typeof req.query.columns === 'string' ? req.query.columns.trim() : '';
    const sortColumns = typeof req.query.sortColumns === 'string' ? req.query.sortColumns.trim() : '';
    const sortTypes = typeof req.query.sortTypes === 'string' ? req.query.sortTypes.trim() : '-1';
    const rawPageSize = Number(req.query.pageSize);
    const pageSize = Number.isFinite(rawPageSize)
      ? Math.max(1, Math.min(3000, Math.trunc(rawPageSize)))
      : 140;
    const force = req.query.force === '1' || typeof req.query._utc === 'string';

    if (
      !ALLOWED_EASTMONEY_REPORTS.has(reportName) ||
      !/^[A-Za-z0-9_,]{1,260}$/.test(columns) ||
      (sortColumns && !/^[A-Za-z0-9_,]{1,64}$/.test(sortColumns)) ||
      !/^-?1(?:,-?1)*$/.test(sortTypes)
    ) {
      res.status(400).json({ success: false, result: null, error: 'Invalid report parameters' });
      return;
    }

    const cacheKey = `${reportName}|${columns}|${pageSize}|${sortColumns}|${sortTypes}`;
    const hit = cachedEastmoneyDcMap.get(cacheKey);
    if (!force && hit && Date.now() - hit.ts < EASTMONEY_DC_CACHE_TTL_MS) {
      res.json(hit.data);
      return;
    }

    const qs = new URLSearchParams({
      reportName,
      columns,
      pageSize: String(pageSize),
      ...(sortColumns ? { sortColumns } : {}),
      sortTypes,
    });
    const upstreamRes = await fetchJsonSafe(
      `https://datacenter-web.eastmoney.com/api/data/v1/get?${qs.toString()}`,
      7500
    );
    if (upstreamRes.ok && upstreamRes.data && typeof upstreamRes.data === 'object') {
      if (cachedEastmoneyDcMap.size >= 64) {
        const oldestKey = cachedEastmoneyDcMap.keys().next().value;
        if (oldestKey) cachedEastmoneyDcMap.delete(oldestKey);
      }
      cachedEastmoneyDcMap.set(cacheKey, { ts: Date.now(), data: upstreamRes.data });
      res.json(upstreamRes.data);
      return;
    }

    if (hit) {
      res.json(hit.data);
      return;
    }
    res.status(502).json({ success: false, result: null });
  });

  // -------------------------------------------------------------------------
  // Live NBS (stats.gov.cn) Press-Release Extras:
  //   1) Private vs Total FAI cumulative YoY (for private/non-private share)
  //   2) Online physical goods retail YoY breakdown (吃类 / 穿类 / 用类)
  // -------------------------------------------------------------------------
  interface NbsRetailCategoryRaw {
    monthTotalYi: number;
    headlineYoY: number;
    goodsAboveYi?: number;
    cateringAboveYi?: number;
    cateringAboveYoY?: number;
    autoYi?: number;
    autoYoY?: number;
    commEquipYi?: number;
    commEquipYoY?: number;
    grainOilYi?: number;
    grainOilYoY?: number;
    tobaccoYi?: number;
    tobaccoYoY?: number;
  }

  interface NbsConsumptionExpPayload {
    periodKey: string;
    year: number;
    quarter: number;
    periodLabel: string;
    overallAmount?: number;
    overallNominalYoY: number;
    categories: Record<
      | 'food_tobacco'
      | 'clothing'
      | 'housing'
      | 'household_goods'
      | 'transport_comm'
      | 'edu_culture'
      | 'healthcare'
      | 'other',
      number
    >;
    sourceUrl: string;
  }

  interface PbocReportPayload {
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
    sourceUrl: string;
  }

  interface PbocCreditSheetSeries {
    hh_ml_consumer: (number | null)[];
    hh_st_consumer: (number | null)[];
    hh_st_business: (number | null)[];
    hh_ml_business: (number | null)[];
  }

  interface PbocCreditSheetPayload {
    latestPeriodKey: string;
    latestYear: number;
    latestMonth: number;
    publishDate?: string;
    sourceUrl: string;
    balances: Record<string, PbocCreditSheetSeries>;
  }

  interface NbsLiveBundlePayload {
    ok: boolean;
    syncedAt: number;
    fai?: {
      year: number;
      throughMonth: number;
      periodLabel: string;
      faiAccumYi?: number;
      faiYoY: number;
      mfgYoY?: number;
      infraYoY?: number;
      privYoY: number;
      sourceUrl: string;
    };
    realEstate?: {
      year: number;
      throughMonth: number;
      periodLabel: string;
      reDevInvYoY: number;
      housingStartsYoY?: number;
      homeSalesYoY?: number;
      sourceUrl: string;
    };
    unemployment?: {
      year: number;
      month: number;
      periodKey: string;
      rate: number;
      sourceUrl: string;
    };
    unemploymentBreakdown?: {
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
      sourceUrl: string;
    };
    retailBreakdown?: {
      periodKey: string;
      year: number;
      month: number;
      periodLabel: string;
      data: NbsRetailCategoryRaw;
      sourceUrl: string;
    };
    consumptionExpenditure?: NbsConsumptionExpPayload;
    pboc?: PbocReportPayload;
    householdCreditSheet?: PbocCreditSheetPayload;
  }

  let cachedNbsBundle: { ts: number; data: NbsLiveBundlePayload } | null = null;
  let cachedPbocCreditSheet: { ts: number; data: PbocCreditSheetPayload } | null = null;
  const NBS_EXTRAS_TTL_MS = 10 * 60 * 1000;

  function parseNbsPeriod(text: string): { year: number; throughMonth: number; periodLabel: string } | null {
    const m = text.match(/(20\d{2})年(?:(\d{1,2})[—–-])?(\d{1,2})月份/);
    if (m) {
      const year = Number(m[1]);
      const throughMonth = Number(m[3]);
      if (year >= 2020 && throughMonth >= 1 && throughMonth <= 12) {
        return {
          year,
          throughMonth,
          periodLabel: throughMonth >= 12 ? `${year}年全年` : `${year}年1-${throughMonth}月`,
        };
      }
    }
    const ym = text.match(/(20\d{2})年全年/);
    if (ym) {
      const year = Number(ym[1]);
      return { year, throughMonth: 12, periodLabel: `${year}年全年` };
    }
    return null;
  }

  function stripHtmlForNbs(html: string): string {
    return html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c)))
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseSignedNbsVerb(verb: string, rawNum?: string): number | null {
    if (verb === '持平') return 0;
    const n = Number(rawNum);
    if (!Number.isFinite(n)) return null;
    const neg = /下降|减少|负/.test(verb);
    return Number((neg ? -n : n).toFixed(1));
  }

  function parseOnlineCategoryRates(sentence: string): {
    foodYoY: number | null;
    clothingYoY: number | null;
    dailyYoY: number | null;
  } {
    const out: { foodYoY: number | null; clothingYoY: number | null; dailyYoY: number | null } = {
      foodYoY: null,
      clothingYoY: null,
      dailyYoY: null,
    };
    const body = sentence.includes('中，') ? sentence.split('中，').slice(1).join('中，') : sentence;
    const clauses = body.split(/[，,；;。]/);
    for (const rawClause of clauses) {
      const clause = rawClause.trim();
      if (!clause) continue;
      const cats: Array<keyof typeof out> = [];
      const catRe = /(吃类|穿类|用类)/g;
      let cm: RegExpExecArray | null;
      while ((cm = catRe.exec(clause)) !== null) {
        if (cm[1] === '吃类') cats.push('foodYoY');
        else if (cm[1] === '穿类') cats.push('clothingYoY');
        else if (cm[1] === '用类') cats.push('dailyYoY');
      }
      if (cats.length === 0) continue;
      const isNeg = /下降|减少|负增长/.test(clause) && !/增长/.test(clause);
      const nums = Array.from(clause.matchAll(/(\d+(?:\.\d+)?)\s*%/g)).map((nm) => Number(nm[1]));
      if (nums.length >= cats.length) {
        cats.forEach((key, idx) => {
          const val = nums[idx];
          if (Number.isFinite(val)) {
            out[key] = Number((isNeg ? -val : val).toFixed(1));
          }
        });
      }
    }
    return out;
  }

  function parseRetailTablePair(
    plain: string,
    labelRe: RegExp
  ): { monthYi: number; monthYoY: number } | null {
    const m = plain.match(
      new RegExp(`${labelRe.source}\\s+([\\d,]+(?:\\.\\d+)?)\\s+(-?\\d+(?:\\.\\d+)?)`)
    );
    if (!m) return null;
    const yi = Number(m[1].replace(/,/g, ''));
    const yoy = Number(m[2]);
    if (!Number.isFinite(yi) || !Number.isFinite(yoy)) return null;
    return { monthYi: yi, monthYoY: Number(yoy.toFixed(1)) };
  }

  function parsePbocSignedUnit(rawNum: string, verb: string, unit: string): number | undefined {
    const n = Number(rawNum);
    if (!Number.isFinite(n)) return undefined;
    const signed = verb === '减少' ? -n : n;
    if (unit === '万亿元' || unit === '万亿') return Number(signed.toFixed(2));
    if (unit === '亿元' || unit === '亿') return Number((signed / 10000).toFixed(4));
    return undefined;
  }

  function parsePbocReportText(plain: string, reportUrl: string, reportTitle: string): PbocReportPayload | undefined {
    const pm = reportTitle.match(/(20\d{2})年(\d{1,2})月/);
    if (!pm) return undefined;
    const year = Number(pm[1]);
    const month = Number(pm[2]);
    const periodKey = `${year}-${String(month).padStart(2, '0')}`;
    const urlDateM = reportUrl.match(/\/(20\d{2})(\d{2})(\d{2})\d+\//);
    const publishDate = urlDateM
      ? `${urlDateM[1]}年${Number(urlDateM[2])}月${Number(urlDateM[3])}日`
      : undefined;

    const sec2Idx = plain.indexOf('二、');
    const sec3Idx = plain.indexOf('三、');
    const sec2 = sec2Idx >= 0 ? plain.slice(sec2Idx, sec3Idx > sec2Idx ? sec3Idx : undefined) : plain;
    const tsfStockM = plain.match(
      /社会融资规模存量为\s*([\d.]+)\s*万亿元，同比(增长|下降|持平)\s*([\d.]+)?\s*%/
    );
    const tsfAccumM = sec2.match(/社会融资规模增量(?:累计)?为\s*([\d.]+)\s*(万亿元|亿元)/);
    const rmbEntityM = sec2.match(/对实体经济发放的人民币贷款(增加|减少)\s*([\d.]+)\s*(万亿元|亿元)/);
    const govtBondM = sec2.match(/政府债券净融资\s*(增加|减少)?\s*([\d.]+)\s*(万亿元|亿元)/);
    const corpBondM = sec2.match(/企业债券净融资\s*(增加|减少)?\s*([\d.]+)\s*(万亿元|亿元)/);
    const m2M = plain.match(/广义货币\(M2\)余额[\d.]+万亿元，同比(增长|下降|持平)\s*([\d.]+)?\s*%/);
    const m1M = plain.match(/狭义货币\(M1\)余额[\d.]+万亿元，同比(增长|下降|持平)\s*([\d.]+)?\s*%/);
    const m0M = plain.match(/流通中货币\(M0\)余额[\d.]+万亿元，同比(增长|下降|持平)\s*([\d.]+)?\s*%/);
    const sec5Idx = plain.indexOf('五、');
    const sec5 = sec5Idx >= 0 ? plain.slice(sec5Idx) : plain;
    const rmbLoanM = sec5.match(/(?:前[一二三四五六七八九十]+个月|上半年|前三季度|全年)?人民币贷款(增加|减少)\s*([\d.]+)\s*(万亿元|亿元)/);
    const hhM = sec5.match(
      /住户贷款(增加|减少)\s*([\d.]+)\s*(万亿元|亿元)，其中，短期贷款(增加|减少)\s*([\d.]+)\s*(万亿元|亿元)，中长期贷款(增加|减少)\s*([\d.]+)\s*(万亿元|亿元)/
    );

    const payload: PbocReportPayload = {
      periodKey,
      year,
      month,
      publishDate,
      sourceUrl: reportUrl,
    };
    if (tsfStockM) {
      payload.tsfStockTrillion = Number(tsfStockM[1]);
      payload.tsfStockYoY = parseSignedNbsVerb(tsfStockM[2], tsfStockM[3]) ?? undefined;
    }
    if (tsfAccumM) payload.tsfAccumTrillion = parsePbocSignedUnit(tsfAccumM[1], '增加', tsfAccumM[2]);
    if (rmbEntityM) payload.rmbLoanEntityAccumTrillion = parsePbocSignedUnit(rmbEntityM[2], rmbEntityM[1], rmbEntityM[3]);
    if (govtBondM) payload.govtBondAccumTrillion = parsePbocSignedUnit(govtBondM[2], govtBondM[1] || '增加', govtBondM[3]);
    if (corpBondM) payload.corpBondAccumTrillion = parsePbocSignedUnit(corpBondM[2], corpBondM[1] || '增加', corpBondM[3]);
    if (m2M) payload.m2YoY = parseSignedNbsVerb(m2M[1], m2M[2]) ?? undefined;
    if (m1M) payload.m1YoY = parseSignedNbsVerb(m1M[1], m1M[2]) ?? undefined;
    if (m0M) payload.m0YoY = parseSignedNbsVerb(m0M[1], m0M[2]) ?? undefined;
    if (rmbLoanM) payload.rmbLoanAccumTrillion = parsePbocSignedUnit(rmbLoanM[2], rmbLoanM[1], rmbLoanM[3]);
    if (hhM) {
      payload.householdLoanAccumTrillion = parsePbocSignedUnit(hhM[2], hhM[1], hhM[3]);
      payload.householdShortAccumTrillion = parsePbocSignedUnit(hhM[5], hhM[4], hhM[6]);
      const mlTrillion = parsePbocSignedUnit(hhM[8], hhM[7], hhM[9]);
      if (mlTrillion !== undefined) payload.householdMediumLongAccumYi = Math.round(mlTrillion * 10000);
    }
    return payload;
  }

  async function fetchPbocLatestReport(): Promise<PbocReportPayload | undefined> {
    const [statIdxRes, pressIdxRes] = await Promise.all([
      fetchTextSafe('https://www.pbc.gov.cn/diaochatongjisi/116219/116225/index.html', 6000),
      fetchTextSafe('https://www.pbc.gov.cn/goutongjiaoliu/113456/113469/index.html', 6000),
    ]);

    const found: Array<{ url: string; title: string; year: number; month: number }> = [];
    const seen = new Set<string>();
    const collect = (html: string, re: RegExp) => {
      let match: RegExpExecArray | null;
      while ((match = re.exec(html)) !== null) {
        const title = match[2].trim();
        const pm = title.match(/(20\d{2})年(\d{1,2})月金融统计数据报告/);
        if (pm) {
          const url = match[1].startsWith('http') ? match[1] : `https://www.pbc.gov.cn${match[1]}`;
          const key = `${pm[1]}-${pm[2].padStart(2, '0')}`;
          if (!seen.has(key)) {
            seen.add(key);
            found.push({ url, title, year: Number(pm[1]), month: Number(pm[2]) });
          }
        }
      }
    };

    if (statIdxRes.ok && statIdxRes.text) {
      collect(statIdxRes.text, /<a[^>]*href="([^"]*\/116225\/[^"]*\.html)"[^>]*>([^<]+)<\/a>/g);
    }
    if (pressIdxRes.ok && pressIdxRes.text) {
      collect(pressIdxRes.text, /<a[^>]*href="([^"]*\/113469\/[^"]*\.html)"[^>]*>([^<]+)<\/a>/g);
    }

    const monthlyOnly = found.sort((a, b) => (b.year !== a.year ? b.year - a.year : b.month - a.month));
    if (monthlyOnly.length === 0) return undefined;

    const latestMeta = monthlyOnly[0];
    const prevMeta = monthlyOnly.length >= 2 ? monthlyOnly[1] : null;
    const [latestRes, prevRes] = await Promise.all([
      fetchTextSafe(latestMeta.url, 6500),
      prevMeta ? fetchTextSafe(prevMeta.url, 6000) : Promise.resolve({ ok: false, text: '', latencyMs: 0 }),
    ]);
    if (!latestRes.ok || !latestRes.text) return undefined;

    const payload = parsePbocReportText(stripHtmlForNbs(latestRes.text), latestMeta.url, latestMeta.title);
    if (!payload) return undefined;

    // January single-month report equals the YTD cumulative figure
    if (payload.month === 1) {
      if (typeof payload.tsfAccumTrillion === 'number') payload.tsfMonthTrillion = payload.tsfAccumTrillion;
      if (typeof payload.govtBondAccumTrillion === 'number') payload.govtBondMonthTrillion = payload.govtBondAccumTrillion;
      if (typeof payload.corpBondAccumTrillion === 'number') payload.corpBondMonthTrillion = payload.corpBondAccumTrillion;
      if (typeof payload.householdLoanAccumTrillion === 'number') payload.householdLoanMonthYi = Math.round(payload.householdLoanAccumTrillion * 10000);
      if (typeof payload.householdShortAccumTrillion === 'number') payload.householdShortMonthYi = Math.round(payload.householdShortAccumTrillion * 10000);
      if (typeof payload.householdMediumLongAccumYi === 'number') payload.householdMediumLongMonthYi = payload.householdMediumLongAccumYi;
    }

    // Compute exact single-month changes when prior month is in the same calendar year
    if (prevMeta && prevRes.ok && prevRes.text) {
      const prevPayload = parsePbocReportText(stripHtmlForNbs(prevRes.text), prevMeta.url, prevMeta.title);
      if (
        prevPayload &&
        prevPayload.year === payload.year &&
        prevPayload.month === payload.month - 1
      ) {
        if (
          typeof payload.tsfAccumTrillion === 'number' &&
          typeof prevPayload.tsfAccumTrillion === 'number'
        ) {
          payload.tsfMonthTrillion = Number((payload.tsfAccumTrillion - prevPayload.tsfAccumTrillion).toFixed(2));
        }
        if (
          typeof payload.govtBondAccumTrillion === 'number' &&
          typeof prevPayload.govtBondAccumTrillion === 'number'
        ) {
          payload.govtBondMonthTrillion = Number((payload.govtBondAccumTrillion - prevPayload.govtBondAccumTrillion).toFixed(2));
        }
        if (
          typeof payload.corpBondAccumTrillion === 'number' &&
          typeof prevPayload.corpBondAccumTrillion === 'number'
        ) {
          payload.corpBondMonthTrillion = Number((payload.corpBondAccumTrillion - prevPayload.corpBondAccumTrillion).toFixed(2));
        }
        if (
          typeof payload.householdLoanAccumTrillion === 'number' &&
          typeof prevPayload.householdLoanAccumTrillion === 'number'
        ) {
          payload.householdLoanMonthYi = Math.round(
            (payload.householdLoanAccumTrillion - prevPayload.householdLoanAccumTrillion) * 10000
          );
        }
        if (
          typeof payload.householdShortAccumTrillion === 'number' &&
          typeof prevPayload.householdShortAccumTrillion === 'number'
        ) {
          payload.householdShortMonthYi = Math.round(
            (payload.householdShortAccumTrillion - prevPayload.householdShortAccumTrillion) * 10000
          );
        }
        if (
          typeof payload.householdMediumLongAccumYi === 'number' &&
          typeof prevPayload.householdMediumLongAccumYi === 'number'
        ) {
          payload.householdMediumLongMonthYi = Math.round(
            payload.householdMediumLongAccumYi - prevPayload.householdMediumLongAccumYi
          );
        }
      }
    }

    return payload;
  }

  async function fetchNbsConsumptionExpenditure(): Promise<NbsConsumptionExpPayload | undefined> {
    let url = '';
    let title = '';
    for (const page of ['index.html', 'index_1.html', 'index_2.html', 'index_3.html']) {
      const idxRes = await fetchTextSafe(`https://www.stats.gov.cn/sj/zxfb/${page}`, 5500);
      if (!idxRes.ok || !idxRes.text) continue;
      const m = idxRes.text.match(
        /href=['"](\.\/[^'"]+\.html)['"][^>]*title=['"]([^'"]*居民收入和消费支出[^'"]*)['"]/
      );
      if (m) {
        url = `https://www.stats.gov.cn/sj/zxfb/${m[1].slice(2)}`;
        title = m[2];
        break;
      }
    }
    if (!url) return undefined;
    const res = await fetchTextSafe(url, 6500);
    if (!res.ok || !res.text) return undefined;
    const plain = stripHtmlForNbs(res.text);

    const yearM = title.match(/(20\d{2})年/);
    if (!yearM) return undefined;
    const year = Number(yearM[1]);
    let quarter = 4;
    let monthNum = 12;
    let periodLabel = `${year}年全年`;
    if (/一季度/.test(title)) {
      quarter = 1;
      monthNum = 3;
      periodLabel = `${year}年一季度`;
    } else if (/上半年/.test(title)) {
      quarter = 2;
      monthNum = 6;
      periodLabel = `${year}年上半年`;
    } else if (/前三季度/.test(title)) {
      quarter = 3;
      monthNum = 9;
      periodLabel = `${year}年前三季度`;
    }
    const periodKey = `${year}-${String(monthNum).padStart(2, '0')}`;

    const overallM = plain.match(
      /全国居民人均消费支出\s*([\d,]+)\s*元，(?:比上年同期)?名义(增长|下降|持平)\s*([\d.]+)?\s*%/
    );
    const overallNominalYoY = overallM ? parseSignedNbsVerb(overallM[2], overallM[3]) : null;
    if (overallNominalYoY === null) return undefined;

    const parseCat = (re: RegExp): number | null => {
      const m = plain.match(re);
      return m ? parseSignedNbsVerb(m[1], m[2]) : null;
    };

    const food = parseCat(/人均食品烟酒支出\s*[\d,]+\s*元，(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%/);
    const clothing = parseCat(/人均衣着支出\s*[\d,]+\s*元，(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%/);
    const housing = parseCat(/人均居住支出\s*[\d,]+\s*元，(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%/);
    const household = parseCat(
      /人均生活用品及服务支出\s*[\d,]+\s*元，(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%/
    );
    const transport = parseCat(
      /人均交通通信支出\s*[\d,]+\s*元，(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%/
    );
    const edu = parseCat(
      /人均教育文化娱乐支出\s*[\d,]+\s*元，(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%/
    );
    const health = parseCat(
      /人均医疗保健支出\s*[\d,]+\s*元，(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%/
    );
    const other = parseCat(
      /人均其他用品及服务支出\s*[\d,]+\s*元，(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%/
    );

    if (
      food === null ||
      clothing === null ||
      housing === null ||
      household === null ||
      transport === null ||
      edu === null ||
      health === null ||
      other === null
    ) {
      return undefined;
    }

    return {
      periodKey,
      year,
      quarter,
      periodLabel,
      overallAmount: overallM ? Number(overallM[1].replace(/,/g, '')) : undefined,
      overallNominalYoY,
      categories: {
        food_tobacco: food,
        clothing,
        housing,
        household_goods: household,
        transport_comm: transport,
        edu_culture: edu,
        healthcare: health,
        other,
      },
      sourceUrl: url,
    };
  }

  async function fetchPbocHtmlDecoded(url: string, timeoutMs = 8000): Promise<{ ok: boolean; text: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MacroSync/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: controller.signal,
      });
      if (!res.ok) return { ok: false, text: '' };
      const buf = await res.arrayBuffer();
      const utf8 = new TextDecoder('utf-8').decode(buf);
      if (/charset=["']?\s*(gb2312|gbk|gb18030)/i.test(utf8.slice(0, 2000))) {
        return { ok: true, text: new TextDecoder('gb18030').decode(buf) };
      }
      return { ok: true, text: utf8 };
    } catch {
      return { ok: false, text: '' };
    } finally {
      clearTimeout(timer);
    }
  }

  function parsePbocHouseholdCreditSheetHtml(html: string): PbocCreditSheetSeries | null {
    const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((m) =>
        [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
          c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
        )
      )
      .filter((r) => r.some(Boolean));

    const parseNums = (cells: string[]): (number | null)[] =>
      Array.from({ length: 12 }, (_, idx) => {
        const raw = (cells[idx + 1] || '').replace(/,/g, '').trim();
        if (!raw) return null;
        const n = Number(raw);
        return Number.isFinite(n) && n > 1000 ? n : null;
      });

    let inHousehold = false;
    let section: 'st' | 'ml' | null = null;
    const out: Partial<PbocCreditSheetSeries> = {};

    for (const r of rows) {
      const label = r[0] || '';
      if (/1\.\s*住户贷款|Loans to Households/i.test(label)) {
        inHousehold = true;
        section = null;
        continue;
      }
      if (inHousehold && /2\.\s*企（事）业|Non-financial Enterprises|Loans to Non-financial/i.test(label)) {
        break;
      }
      if (!inHousehold) continue;
      if (/短期贷款|Short-term Loans/i.test(label)) {
        section = 'st';
        continue;
      }
      if (/中长期贷款|Mid &|Medium &|Long-term Loans/i.test(label)) {
        section = 'ml';
        continue;
      }
      if (section === 'st' && /消费贷款|Consumption Loans/i.test(label)) out.hh_st_consumer = parseNums(r);
      if (section === 'st' && /经营贷款|Operating Loans/i.test(label)) out.hh_st_business = parseNums(r);
      if (section === 'ml' && /消费贷款|Consumption Loans/i.test(label)) out.hh_ml_consumer = parseNums(r);
      if (section === 'ml' && /经营贷款|Operating Loans/i.test(label)) out.hh_ml_business = parseNums(r);
    }

    if (
      out.hh_ml_consumer &&
      out.hh_st_consumer &&
      out.hh_st_business &&
      out.hh_ml_business &&
      out.hh_ml_consumer.some((v) => v !== null)
    ) {
      return out as PbocCreditSheetSeries;
    }
    return null;
  }

  function extractRmbCreditSheetHtmUrl(indexHtml: string): string | null {
    const chunks = indexHtml.split(/<\/tr>|<\/li>|<br\s*\/?>/i);
    for (const chunk of chunks) {
      if (!chunk.includes('.htm')) continue;
      if (
        /人民币信贷收支表|Financial Institutions\s*\(RMB\)|Financial Institutions\s*\(in RMB\)/i.test(chunk) &&
        !/本外币|Depository|large-sized|4 largest|small-sized|Foreign Currency|存款类/i.test(chunk)
      ) {
        const m = chunk.match(/href=["']([^"']+\.htm)["']/i);
        if (m) {
          return m[1].startsWith('http') ? m[1] : `https://www.pbc.gov.cn${m[1]}`;
        }
      }
    }
    return null;
  }

  async function fetchPbocCreditSheet(force = false): Promise<PbocCreditSheetPayload | undefined> {
    if (!force && cachedPbocCreditSheet && Date.now() - cachedPbocCreditSheet.ts < NBS_EXTRAS_TTL_MS) {
      return cachedPbocCreditSheet.data;
    }
    const dirRes = await fetchPbocHtmlDecoded(
      'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/index.html',
      7000
    );
    const yearFolders: Array<{ year: number; url: string }> = [];
    if (dirRes.ok && dirRes.text) {
      const seen = new Set<number>();
      for (const m of dirRes.text.matchAll(/href=["']([^"']+)["'][^>]*>([^<]*(20\d{2})年统计数据[^<]*)<\/a>/gi)) {
        const yr = Number(m[3]);
        if (yr >= 2025 && !seen.has(yr)) {
          seen.add(yr);
          const url = m[1].startsWith('http') ? m[1] : `https://www.pbc.gov.cn${m[1]}`;
          yearFolders.push({ year: yr, url });
        }
      }
      yearFolders.sort((a, b) => b.year - a.year);
    }
    if (yearFolders.length === 0) {
      yearFolders.push(
        { year: 2026, url: 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/2026ntjsj/index.html' },
        { year: 2025, url: 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/5570903/index.html' }
      );
    }

    const targets = yearFolders.slice(0, 2);
    const balances: Record<string, PbocCreditSheetSeries> = {};
    let latestYear = 0;
    let latestMonth = 0;
    let latestUrl = '';
    let latestPublishDate: string | undefined;

    await Promise.all(
      targets.map(async ({ year, url }) => {
        const subDirUrl = url.includes('2026ntjsj')
          ? 'https://www.pbc.gov.cn/diaochatongjisi/116219/116319/2026ntjsj/jrjgxdsztj/index.html'
          : await (async () => {
              const yrHtml = await fetchPbocHtmlDecoded(url, 6500);
              if (!yrHtml.ok) return '';
              const m = yrHtml.text.match(
                /href=["']([^"']+)["'][^>]*>[^<]*(?:金融机构信贷收支|Credit Funds)[^<]*<\/a>/i
              );
              if (!m) return '';
              return m[1].startsWith('http') ? m[1] : `https://www.pbc.gov.cn${m[1]}`;
            })();
        if (!subDirUrl) return;
        const subIdx = await fetchPbocHtmlDecoded(subDirUrl, 6500);
        if (!subIdx.ok) return;
        const htmUrl = extractRmbCreditSheetHtmUrl(subIdx.text);
        if (!htmUrl) return;
        const sheetRes = await fetchPbocHtmlDecoded(htmUrl, 8500);
        if (!sheetRes.ok) return;
        const parsed = parsePbocHouseholdCreditSheetHtml(sheetRes.text);
        if (!parsed) return;
        balances[String(year)] = parsed;

        let maxIdx = -1;
        for (let i = 11; i >= 0; i--) {
          if (
            parsed.hh_ml_consumer[i] !== null &&
            parsed.hh_st_consumer[i] !== null &&
            parsed.hh_st_business[i] !== null &&
            parsed.hh_ml_business[i] !== null
          ) {
            maxIdx = i;
            break;
          }
        }
        if (maxIdx >= 0) {
          const mo = maxIdx + 1;
          if (year > latestYear || (year === latestYear && mo > latestMonth)) {
            latestYear = year;
            latestMonth = mo;
            latestUrl = htmUrl;
            const dateM = htmUrl.match(/\/(20\d{2})(\d{2})(\d{2})\d+\.htm$/i);
            latestPublishDate = dateM
              ? `${Number(dateM[1])}年${Number(dateM[2])}月${Number(dateM[3])}日`
              : undefined;
          }
        }
      })
    );

    if (latestYear > 0 && latestMonth > 0) {
      const payload: PbocCreditSheetPayload = {
        latestPeriodKey: `${latestYear}-${String(latestMonth).padStart(2, '0')}`,
        latestYear,
        latestMonth,
        publishDate: latestPublishDate,
        sourceUrl: latestUrl,
        balances,
      };
      cachedPbocCreditSheet = { ts: Date.now(), data: payload };
      return payload;
    }
    return cachedPbocCreditSheet?.data;
  }

  function extractNbsZxfbLinks(html: string): Array<{ rel: string; title: string }> {
    const out: Array<{ rel: string; title: string }> = [];
    const seen = new Set<string>();
    const anchorRe = /<a\b[^>]*href=['"](\.\/[^'"]+\.html)['"][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = anchorRe.exec(html)) !== null) {
      const fullTag = m[0];
      const rel = m[1].slice(2);
      const titleAttrM = fullTag.match(/\btitle=['"]([^'"]+)['"]/i);
      const title = (titleAttrM ? titleAttrM[1] : m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!rel || !title || seen.has(rel)) continue;
      seen.add(rel);
      out.push({ rel, title });
    }
    return out;
  }

  async function fetchNbsLiveBundle(force = false): Promise<NbsLiveBundlePayload> {
    const payload: NbsLiveBundlePayload = { ok: false, syncedAt: Date.now() };
    const zxfbPages = ['index.html', 'index_1.html', 'index_2.html', 'index_3.html', 'index_4.html'];
    const [zxfbResults, expRes, pbocRes, creditSheetRes] = await Promise.all([
      Promise.all(
        zxfbPages.map((p) => fetchTextBufferAware(`https://www.stats.gov.cn/sj/zxfb/${p}`, 6500))
      ),
      fetchNbsConsumptionExpenditure().catch(() => undefined),
      fetchPbocLatestReport().catch(() => undefined),
      fetchPbocCreditSheet(force).catch(() => undefined),
    ]);

    if (expRes) {
      payload.consumptionExpenditure = expRes;
      payload.ok = true;
    }
    if (pbocRes) {
      payload.pboc = pbocRes;
      payload.ok = true;
    }
    if (creditSheetRes) {
      payload.householdCreditSheet = creditSheetRes;
      payload.ok = true;
    }

    const allLinks: Array<{ rel: string; title: string }> = [];
    for (const r of zxfbResults) {
      if (r.ok && r.text) {
        allLinks.push(...extractNbsZxfbLinks(r.text));
      }
    }
    if (allLinks.length === 0) return payload;

    let faiUrl = '';
    let faiTitle = '';
    let reUrl = '';
    let reTitle = '';
    let retailUrl = '';
    let retailTitle = '';
    let summaryUrl = '';
    let summaryTitle = '';
    let ageUnempUrl = '';
    let ageUnempTitle = '';
    for (const { rel, title } of allLinks) {
      if (!faiUrl && /全国固定资产投资/.test(title)) {
        faiUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
        faiTitle = title;
      }
      if (!reUrl && /全国房地产市场/.test(title)) {
        reUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
        reTitle = title;
      }
      if (!retailUrl && /社会消费品零售总额/.test(title)) {
        retailUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
        retailTitle = title;
      }
      if (!summaryUrl && /\d+月份.*经济运行|国民经济运行/.test(title)) {
        summaryUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
        summaryTitle = title;
      }
      if (!ageUnempUrl && /分年龄组失业率/.test(title)) {
        ageUnempUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
        ageUnempTitle = title;
      }
      if (faiUrl && reUrl && retailUrl && summaryUrl && ageUnempUrl) break;
    }

    const [faiRes, reRes, retailRes, sumRes, ageUnempRes] = await Promise.all([
      faiUrl ? fetchTextBufferAware(faiUrl, 7000) : Promise.resolve({ ok: false, text: '', latencyMs: 0 }),
      reUrl ? fetchTextBufferAware(reUrl, 7000) : Promise.resolve({ ok: false, text: '', latencyMs: 0 }),
      retailUrl ? fetchTextBufferAware(retailUrl, 7000) : Promise.resolve({ ok: false, text: '', latencyMs: 0 }),
      summaryUrl ? fetchTextBufferAware(summaryUrl, 7000) : Promise.resolve({ ok: false, text: '', latencyMs: 0 }),
      ageUnempUrl ? fetchTextBufferAware(ageUnempUrl, 7000) : Promise.resolve({ ok: false, text: '', latencyMs: 0 }),
    ]);

    if (faiRes.ok && faiRes.text) {
      const plain = stripHtmlForNbs(faiRes.text);
      const period = parseNbsPeriod(faiTitle) || parseNbsPeriod(plain);
      const faiM = plain.match(
        /全国固定资产投资（不含农户）\s*([\d,]+(?:\.\d+)?)\s*亿元[，,]\s*同比(增长|下降|持平)\s*([\d.]+)?\s*%?/
      );
      const privM = plain.match(/民间固定资产投资(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%?/);
      const mfgM = plain.match(/制造业投资(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%?/);
      const infraM = plain.match(/基础设施投资[^。]{0,28}同比(增长|下降|持平)\s*([\d.]+)?\s*%?/);
      if (period && faiM && privM) {
        const faiAbs = faiM[1] ? Number(faiM[1].replace(/,/g, '')) : undefined;
        const faiVal = parseSignedNbsVerb(faiM[2], faiM[3]);
        const privVal = parseSignedNbsVerb(privM[1], privM[2]);
        const mfgVal = mfgM ? parseSignedNbsVerb(mfgM[1], mfgM[2]) : null;
        const infraVal = infraM ? parseSignedNbsVerb(infraM[1], infraM[2]) : null;
        if (faiVal !== null && privVal !== null) {
          payload.fai = {
            ...period,
            faiAccumYi: Number.isFinite(faiAbs) ? faiAbs : undefined,
            faiYoY: faiVal,
            mfgYoY: mfgVal ?? undefined,
            infraYoY: infraVal ?? undefined,
            privYoY: privVal,
            sourceUrl: faiUrl,
          };
          payload.ok = true;
        }
      }
    }

    if (reRes.ok && reRes.text) {
      const plain = stripHtmlForNbs(reRes.text);
      const period = parseNbsPeriod(reTitle) || parseNbsPeriod(plain);
      const devM = plain.match(
        /全国房地产开发投资\s*[\d,]+(?:\.\d+)?\s*亿元[，,]\s*同比(增长|下降|持平)\s*([\d.]+)?\s*%?/
      );
      const startsM = plain.match(
        /房屋新开工面积\s*[\d,]+(?:\.\d+)?\s*万平方米[，,]\s*(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%?/
      );
      const salesM = plain.match(
        /新建商品房销售面积\s*[\d,]+(?:\.\d+)?\s*万平方米[，,]\s*(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%?/
      );
      if (period && devM) {
        const reDev = parseSignedNbsVerb(devM[1], devM[2]);
        const starts = startsM ? parseSignedNbsVerb(startsM[1], startsM[2]) : null;
        const sales = salesM ? parseSignedNbsVerb(salesM[1], salesM[2]) : null;
        if (reDev !== null) {
          payload.realEstate = {
            ...period,
            reDevInvYoY: reDev,
            housingStartsYoY: starts ?? undefined,
            homeSalesYoY: sales ?? undefined,
            sourceUrl: reUrl,
          };
          payload.ok = true;
        }
      }
    }

    if (sumRes.ok && sumRes.text) {
      const plain = stripHtmlForNbs(sumRes.text);
      const urlYearM = summaryUrl.match(/\/(20\d{2})\d{2}\//);
      const titleMonthM = summaryTitle.match(/(\d{1,2})\s*月份/);
      const unempM = plain.match(
        /(\d{1,2})\s*月份[，,]\s*全国城镇调查失业率为\s*(\d+(?:\.\d+)?)\s*%/
      );
      if (unempM) {
        const rate = Number(unempM[2]);
        const month = Number(unempM[1]) || (titleMonthM ? Number(titleMonthM[1]) : 0);
        const yearGuess = urlYearM ? Number(urlYearM[1]) : new Date().getFullYear();
        const year = month === 12 && summaryUrl.includes(`${yearGuess}01/`) ? yearGuess - 1 : yearGuess;
        if (month >= 1 && month <= 12 && rate >= 3.0 && rate <= 8.5) {
          const periodKey = `${year}-${String(month).padStart(2, '0')}`;
          payload.unemployment = {
            year,
            month,
            periodKey,
            rate: Number(rate.toFixed(1)),
            sourceUrl: summaryUrl,
          };
          const cities31M = plain.match(/31\s*个大城市城镇调查失业率为\s*(\d+(?:\.\d+)?)\s*%/);
          const localM = plain.match(/本地户籍劳动力调查失业率为\s*(\d+(?:\.\d+)?)\s*%/);
          const nonLocalM = plain.match(/外来户籍劳动力调查失业率为\s*(\d+(?:\.\d+)?)\s*%/);
          const nonLocalAgriM = plain.match(/外来农业户籍劳动力调查失业率为\s*(\d+(?:\.\d+)?)\s*%/);
          const parseRate = (m: RegExpMatchArray | null) => {
            if (!m) return undefined;
            const n = Number(m[1]);
            return Number.isFinite(n) && n >= 1.5 && n <= 35 ? Number(n.toFixed(1)) : undefined;
          };
          payload.unemploymentBreakdown = {
            year,
            month,
            periodKey,
            national: Number(rate.toFixed(1)),
            cities31: parseRate(cities31M),
            localHukou: parseRate(localM),
            nonLocalHukou: parseRate(nonLocalM),
            nonLocalAgriHukou: parseRate(nonLocalAgriM),
            sourceUrl: summaryUrl,
          };
          payload.ok = true;
        }
      }
    }

    if (ageUnempRes.ok && ageUnempRes.text) {
      const plain = stripHtmlForNbs(ageUnempRes.text);
      const urlYearM = ageUnempUrl.match(/\/(20\d{2})\d{2}\//);
      const titlePeriodM =
        ageUnempTitle.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月份/) ||
        plain.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月份/);
      const titleMonthOnlyM =
        ageUnempTitle.match(/(\d{1,2})\s*月份/) || plain.match(/(\d{1,2})\s*月份/);
      const month = titlePeriodM ? Number(titlePeriodM[2]) : titleMonthOnlyM ? Number(titleMonthOnlyM[1]) : 0;
      const yearGuess = titlePeriodM
        ? Number(titlePeriodM[1])
        : urlYearM
        ? Number(urlYearM[1])
        : new Date().getFullYear();
      const year =
        !titlePeriodM && month === 12 && ageUnempUrl.includes(`${yearGuess}01/`)
          ? yearGuess - 1
          : yearGuess;
      const parseAge = (re: RegExp) => {
        const m = plain.match(re);
        if (!m) return undefined;
        const n = Number(m[1]);
        return Number.isFinite(n) && n >= 1 && n <= 40 ? Number(n.toFixed(1)) : undefined;
      };
      const age16_24 = parseAge(/16\s*[—–\-]\s*24\s*岁劳动力失业率为\s*(\d+(?:\.\d+)?)\s*%/);
      const age25_29 = parseAge(/25\s*[—–\-]\s*29\s*岁劳动力失业率为\s*(\d+(?:\.\d+)?)\s*%/);
      const age30_59 = parseAge(/30\s*[—–\-]\s*59\s*岁劳动力失业率为\s*(\d+(?:\.\d+)?)\s*%/);
      if (month >= 1 && month <= 12 && (age16_24 !== undefined || age25_29 !== undefined || age30_59 !== undefined)) {
        const periodKey = `${year}-${String(month).padStart(2, '0')}`;
        if (payload.unemploymentBreakdown && payload.unemploymentBreakdown.periodKey === periodKey) {
          payload.unemploymentBreakdown = {
            ...payload.unemploymentBreakdown,
            age16_24: age16_24 ?? payload.unemploymentBreakdown.age16_24,
            age25_29: age25_29 ?? payload.unemploymentBreakdown.age25_29,
            age30_59: age30_59 ?? payload.unemploymentBreakdown.age30_59,
            ageSourceUrl: ageUnempUrl,
          };
        } else if (!payload.unemploymentBreakdown || periodKey >= payload.unemploymentBreakdown.periodKey) {
          payload.unemploymentBreakdown = {
            year,
            month,
            periodKey,
            age16_24,
            age25_29,
            age30_59,
            ageSourceUrl: ageUnempUrl,
          };
        }
        payload.ok = true;
      }
    }

    if (retailRes.ok && retailRes.text) {
      const plain = stripHtmlForNbs(retailRes.text);
      const period = parseNbsPeriod(retailTitle) || parseNbsPeriod(plain);
      const onlineTotalM = plain.match(
        /(?:实物商品|网上商品)零售额\s*([\d,]+(?:\.\d+)?)\s*亿元[，,]\s*(?:同比)?(增长|下降|持平)\s*([\d.]+)?\s*%?/
      );
      // Anchor specifically on "在网上商品零售额中" / "在实物商品网上零售额中" so footnotes at top of article are skipped
      const clauseM = plain.match(
        /在(?:实物商品)?网上(?:商品)?零售额中[^。]{0,140}/
      );
      if (period && clauseM) {
        const parsed = parseOnlineCategoryRates(clauseM[0]);
        if (parsed.foodYoY !== null && parsed.clothingYoY !== null && parsed.dailyYoY !== null) {
          const totalAccumYi = onlineTotalM?.[1] ? Number(onlineTotalM[1].replace(/,/g, '')) : undefined;
          const totalYoY = onlineTotalM ? parseSignedNbsVerb(onlineTotalM[2], onlineTotalM[3]) : null;
          payload.onlineRetail = {
            ...period,
            totalAccumYi: Number.isFinite(totalAccumYi) ? totalAccumYi : undefined,
            totalYoY: totalYoY ?? undefined,
            foodYoY: parsed.foodYoY,
            clothingYoY: parsed.clothingYoY,
            dailyYoY: parsed.dailyYoY,
            sourceUrl: retailUrl,
          };
          payload.ok = true;
        }
      }

      const tableStart = plain.indexOf('绝对量');
      const tablePlain = tableStart >= 0 ? plain.slice(tableStart) : plain;
      const totalPair = parseRetailTablePair(tablePlain, /社会消费品零售总额/);
      const goodsAbovePair = parseRetailTablePair(tablePlain, /其中：限额以上单位商品零售额/);
      const cateringAbovePair = parseRetailTablePair(tablePlain, /其中：限额以上单位餐饮收入/);
      const autoPair = parseRetailTablePair(tablePlain, /汽车类/);
      const commPair = parseRetailTablePair(tablePlain, /通讯器材类/);
      const grainPair = parseRetailTablePair(tablePlain, /粮油、食品类/);
      const tobaccoPair = parseRetailTablePair(tablePlain, /烟酒类/);
      const monthFromTitle = retailTitle.match(/(20\d{2})年(?:1[—–-])?(\d{1,2})月份/);
      if (totalPair && monthFromTitle && autoPair && commPair && grainPair && tobaccoPair) {
        const ry = Number(monthFromTitle[1]);
        const rm = Number(monthFromTitle[2]);
        const isMergedJanFeb = rm === 2 && /1[—–-]2月/.test(retailTitle);
        const periodKey = isMergedJanFeb ? `${ry}-01~02` : `${ry}-${String(rm).padStart(2, '0')}`;
        payload.retailBreakdown = {
          periodKey,
          year: ry,
          month: rm,
          periodLabel: isMergedJanFeb ? `${ry}年1-2月` : `${ry}年${rm}月`,
          data: {
            monthTotalYi: totalPair.monthYi,
            headlineYoY: totalPair.monthYoY,
            goodsAboveYi: goodsAbovePair?.monthYi,
            cateringAboveYi: cateringAbovePair?.monthYi,
            cateringAboveYoY: cateringAbovePair?.monthYoY,
            autoYi: autoPair.monthYi,
            autoYoY: autoPair.monthYoY,
            commEquipYi: commPair.monthYi,
            commEquipYoY: commPair.monthYoY,
            grainOilYi: grainPair.monthYi,
            grainOilYoY: grainPair.monthYoY,
            tobaccoYi: tobaccoPair.monthYi,
            tobaccoYoY: tobaccoPair.monthYoY,
          },
          sourceUrl: retailUrl,
        };
        payload.ok = true;
      }
    }

    return payload;
  }

  async function getCachedOrFreshNbsBundle(force: boolean): Promise<NbsLiveBundlePayload> {
    if (!force && cachedNbsBundle && Date.now() - cachedNbsBundle.ts < NBS_EXTRAS_TTL_MS) {
      return cachedNbsBundle.data;
    }
    const fresh = await fetchNbsLiveBundle(force);
    if (fresh.ok) {
      cachedNbsBundle = { ts: Date.now(), data: fresh };
      return fresh;
    }
    return cachedNbsBundle ? cachedNbsBundle.data : fresh;
  }

  app.get('/api/macro/pboc-credit-sheet', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    try {
      const sheet = await fetchPbocCreditSheet(force);
      if (sheet) {
        res.json({ ok: true, syncedAt: Date.now(), ...sheet });
      } else {
        res.status(200).json({ ok: false, syncedAt: Date.now() });
      }
    } catch {
      res.status(200).json({ ok: false, syncedAt: Date.now() });
    }
  });

  app.get('/api/macro/nbs-extras', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    try {
      const bundle = await getCachedOrFreshNbsBundle(force);
      res.json({
        ok: Boolean(bundle.fai || bundle.onlineRetail),
        syncedAt: bundle.syncedAt,
        fai: bundle.fai,
        onlineRetail: bundle.onlineRetail,
      });
    } catch {
      res.status(200).json({ ok: false, syncedAt: Date.now() });
    }
  });

  app.get('/api/macro/nbs-live-bundle', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    try {
      const bundle = await getCachedOrFreshNbsBundle(force);
      res.json(bundle);
    } catch {
      res.status(200).json({ ok: false, syncedAt: Date.now() });
    }
  });

  // -------------------------------------------------------------------------
  // Live NBS 70-City Home Price YoY (New & Second-Hand via RPT_ECONOMY_HOUSE_PRICE)
  // -------------------------------------------------------------------------
  const HOUSE_PRICE_70_URL =
    'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_HOUSE_PRICE&columns=REPORT_DATE,CITY,FIRST_COMHOUSE_SAME,FIRST_COMHOUSE_SEQUENTIAL,SECOND_HOUSE_SAME,SECOND_HOUSE_SEQUENTIAL&pageSize=160&sortColumns=REPORT_DATE&sortTypes=-1';
  type HousePrice70Kind = 'resale' | 'new';
  interface HousePrice70ItemPayload {
    rank: number;
    city: string;
    yoyPct: number;
    momPct: number | null;
  }
  interface HousePrice70Payload {
    ok: boolean;
    kind: HousePrice70Kind;
    reportDate: string;
    periodLabel: string;
    syncedAt: number;
    source: string;
    medianRank: number;
    items: HousePrice70ItemPayload[];
  }
  let cachedHousePrice70Bundle: {
    ts: number;
    resale: HousePrice70Payload | null;
    new: HousePrice70Payload | null;
  } | null = null;
  const HOUSE_PRICE_70_TTL_MS = 10 * 60 * 1000;

  const round1Clean = (n: number): number => {
    const r = Number(n.toFixed(1));
    return Object.is(r, -0) ? 0 : r;
  };

  function buildHousePrice70Payload(
    rows: Record<string, unknown>[],
    kind: HousePrice70Kind,
    syncedAt: number
  ): HousePrice70Payload | null {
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

    const cityMap = new Map<string, { city: string; yoyPct: number; momPct: number | null }>();
    for (const r of chosenRows) {
      const city = typeof r.CITY === 'string' ? r.CITY.trim() : '';
      const yoyIdx = Number(r[yoyField]);
      if (!city || !Number.isFinite(yoyIdx)) continue;
      const momIdx = Number(r[momField]);
      cityMap.set(city, {
        city,
        yoyPct: round1Clean(yoyIdx - 100),
        momPct: Number.isFinite(momIdx) ? round1Clean(momIdx - 100) : null,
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

    const dm = /^(\d{4})-(\d{2})/.exec(chosenDate);
    const periodLabel = dm ? `${dm[1]}年${Number(dm[2])}月` : chosenDate;
    const items: HousePrice70ItemPayload[] = sorted.map((item, idx) => ({
      rank: idx + 1,
      city: item.city,
      yoyPct: item.yoyPct,
      momPct: item.momPct,
    }));
    const medianRank = Math.max(1, Math.floor(items.length / 2));

    return {
      ok: true,
      kind,
      reportDate: chosenDate,
      periodLabel,
      syncedAt,
      source: '国家统计局',
      medianRank,
      items,
    };
  }

  function buildHousePrice70FromItems(
    rawItems: Array<{ city: string; yoyPct: number; momPct: number | null }>,
    kind: HousePrice70Kind,
    reportDate: string,
    syncedAt: number
  ): HousePrice70Payload | null {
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
    const items: HousePrice70ItemPayload[] = sorted.map((item, idx) => ({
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

  function parseNbs70CityTables(
    html: string,
    reportDate: string,
    syncedAt: number
  ): { new: HousePrice70Payload | null; resale: HousePrice70Payload | null } {
    const trs = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((m) =>
        [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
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

    const extractDoubleCol = (startIdx: number) => {
      const out: Array<{ city: string; yoyPct: number; momPct: number | null }> = [];
      for (let i = startIdx + 1; i < Math.min(trs.length, startIdx + 45); i++) {
        const row = trs[i];
        if (row.length < 7) {
          if (out.length >= 30) break;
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
          out.push({
            city,
            yoyPct: yoyIdx - 100,
            momPct: Number.isFinite(momIdx) && momIdx >= 50 && momIdx <= 150 ? momIdx - 100 : null,
          });
        };
        parseSide(0);
        parseSide(4);
      }
      return out;
    };

    const newRows = headerIndices[0] !== undefined ? extractDoubleCol(headerIndices[0]) : [];
    const resaleRows = headerIndices[1] !== undefined ? extractDoubleCol(headerIndices[1]) : [];
    return {
      new: newRows.length >= 60 ? buildHousePrice70FromItems(newRows, 'new', reportDate, syncedAt) : null,
      resale: resaleRows.length >= 60 ? buildHousePrice70FromItems(resaleRows, 'resale', reportDate, syncedAt) : null,
    };
  }

  async function fetchHousePrice70FromNbs(
    syncedAt: number
  ): Promise<{ new: HousePrice70Payload | null; resale: HousePrice70Payload | null } | null> {
    const pages = ['index.html', 'index_1.html', 'index_2.html', 'index_3.html'];
    const idxResults = await Promise.all(
      pages.map((p) => fetchTextBufferAware(`https://www.stats.gov.cn/sj/zxfb/${p}`, 6500))
    );
    let targetUrl = '';
    let targetTitle = '';
    for (const r of idxResults) {
      if (!r.ok || !r.text) continue;
      for (const { rel, title } of extractNbsZxfbLinks(r.text)) {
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
    const artRes = await fetchTextBufferAware(targetUrl, 12000);
    if (!artRes.ok || !artRes.text) return null;
    const parsed = parseNbs70CityTables(artRes.text, reportDate, syncedAt);
    return parsed.new || parsed.resale ? parsed : null;
  }

  app.get('/api/macro/house-price-70', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    const kind: HousePrice70Kind = req.query.type === 'new' ? 'new' : 'resale';

    if (
      !force &&
      cachedHousePrice70Bundle &&
      Date.now() - cachedHousePrice70Bundle.ts < HOUSE_PRICE_70_TTL_MS
    ) {
      const hit = cachedHousePrice70Bundle[kind];
      if (hit) {
        res.json(hit);
        return;
      }
    }
    const now = Date.now();
    try {
      const upstream = await fetchJsonSafe(HOUSE_PRICE_70_URL, 9000, {
        Referer: 'https://data.eastmoney.com/',
      });
      const rows = (
        (upstream.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || []
      );
      let resalePayload: HousePrice70Payload | null =
        Array.isArray(rows) && rows.length > 0 ? buildHousePrice70Payload(rows, 'resale', now) : null;
      let newPayload: HousePrice70Payload | null =
        Array.isArray(rows) && rows.length > 0 ? buildHousePrice70Payload(rows, 'new', now) : null;

      // Fallback directly to official NBS 70-city HTML release when Eastmoney fails or is incomplete
      if (!resalePayload || !newPayload || resalePayload.items.length < 60 || newPayload.items.length < 60) {
        const nbsFallback = await fetchHousePrice70FromNbs(now).catch(() => null);
        if (nbsFallback) {
          if (nbsFallback.resale && (!resalePayload || nbsFallback.resale.reportDate >= resalePayload.reportDate)) {
            resalePayload = nbsFallback.resale;
          }
          if (nbsFallback.new && (!newPayload || nbsFallback.new.reportDate >= newPayload.reportDate)) {
            newPayload = nbsFallback.new;
          }
        }
      }

      if (resalePayload || newPayload) {
        cachedHousePrice70Bundle = {
          ts: now,
          resale: resalePayload ?? cachedHousePrice70Bundle?.resale ?? null,
          new: newPayload ?? cachedHousePrice70Bundle?.new ?? null,
        };
      }
      const out = cachedHousePrice70Bundle?.[kind];
      if (out) {
        res.json(out);
        return;
      }
      res.status(200).json({ ok: false, kind, syncedAt: now, items: [] });
    } catch {
      const nbsFallback = await fetchHousePrice70FromNbs(now).catch(() => null);
      if (nbsFallback?.[kind]) {
        cachedHousePrice70Bundle = {
          ts: now,
          resale: nbsFallback.resale ?? cachedHousePrice70Bundle?.resale ?? null,
          new: nbsFallback.new ?? cachedHousePrice70Bundle?.new ?? null,
        };
        res.json(nbsFallback[kind]);
        return;
      }
      const fallback = cachedHousePrice70Bundle?.[kind];
      if (fallback) {
        res.json(fallback);
        return;
      }
      res.status(200).json({ ok: false, kind, syncedAt: now, items: [] });
    }
  });

  // -------------------------------------------------------------------------
  // Live NBS 70-City Resale Home Price YoY Up/Down City Counts (2014–present)
  // -------------------------------------------------------------------------
  interface ResaleBreadth70Point {
    d: string; // YYYY-MM
    up: number;
    flat: number;
    down: number;
    topCity: string;
    topYoY: number;
  }
  interface ResaleBreadth70Payload {
    ok: boolean;
    syncedAt: number;
    source: string;
    items: ResaleBreadth70Point[];
  }
  const HOUSE_PRICE_70_BREADTH_LATEST_URL =
    'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_HOUSE_PRICE&columns=REPORT_DATE,CITY,SECOND_HOUSE_SAME&pageSize=500&sortColumns=REPORT_DATE&sortTypes=-1';
  let cachedResaleBreadth70: ResaleBreadth70Payload | null = null;
  const RESALE_BREADTH_TTL_MS = 10 * 60 * 1000;

  function loadResaleBreadthBaseline(): ResaleBreadth70Point[] {
    try {
      const filePath = path.resolve(__dirname, 'public', 'data', 'house_price_70_breadth.json');
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (x): x is ResaleBreadth70Point =>
            x &&
            typeof x.d === 'string' &&
            /^\d{4}-\d{2}$/.test(x.d) &&
            Number.isFinite(Number(x.up)) &&
            Number.isFinite(Number(x.down))
        );
      }
    } catch {}
    return [];
  }

  app.get('/api/macro/house-price-70-breadth', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';

    if (
      !force &&
      cachedResaleBreadth70 &&
      Date.now() - cachedResaleBreadth70.syncedAt < RESALE_BREADTH_TTL_MS
    ) {
      res.json(cachedResaleBreadth70);
      return;
    }

    const baseMap = new Map<string, ResaleBreadth70Point>();
    for (const pt of cachedResaleBreadth70?.items?.length
      ? cachedResaleBreadth70.items
      : loadResaleBreadthBaseline()) {
      baseMap.set(pt.d, pt);
    }

    let gotFreshEastmoney = false;
    try {
      const upstream = await fetchJsonSafe(HOUSE_PRICE_70_BREADTH_LATEST_URL, 9000, {
        Referer: 'https://data.eastmoney.com/',
      });
      const rows = (
        (upstream.data as { result?: { data?: Record<string, unknown>[] } })?.result?.data || []
      );
      if (Array.isArray(rows) && rows.length > 0) {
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
          gotFreshEastmoney = true;
        }
      }
    } catch {}

    // Fallback to official NBS 70-city resale HTML table if Eastmoney failed
    if (!gotFreshEastmoney) {
      const nbsResale = (await fetchHousePrice70FromNbs(Date.now()).catch(() => null))?.resale;
      if (nbsResale && nbsResale.items.length >= 60) {
        const d = nbsResale.reportDate.slice(0, 7);
        let up = 0;
        let flat = 0;
        let down = 0;
        for (const item of nbsResale.items) {
          if (item.yoyPct > 0) up++;
          else if (item.yoyPct === 0) flat++;
          else down++;
        }
        const top = nbsResale.items[0];
        baseMap.set(d, { d, up, flat, down, topCity: top.city, topYoY: top.yoyPct });
      }
    }

    const items = Array.from(baseMap.values()).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    const payload: ResaleBreadth70Payload = {
      ok: items.length > 0,
      syncedAt: Date.now(),
      source: '国家统计局',
      items,
    };
    if (items.length > 0) {
      cachedResaleBreadth70 = payload;
    }
    res.json(payload);
  });

  // -------------------------------------------------------------------------
  // Live NBS Industrial Enterprises Accounts Receivable & Avg Collection Days
  // -------------------------------------------------------------------------
  interface IndustrialReceivablesLiveEntry {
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
    sourceUrl: string;
  }
  interface IndustrialReceivablesLivePayload {
    ok: boolean;
    syncedAt: number;
    source: string;
    latestLive?: IndustrialReceivablesLiveEntry;
    history?: IndustrialReceivablesLiveEntry[];
  }
  const industrialReceivablesHistoryMap = new Map<string, IndustrialReceivablesLiveEntry>();
  let cachedIndustrialReceivables: { ts: number; data: IndustrialReceivablesLivePayload } | null = null;
  const INDUSTRIAL_RECEIVABLES_TTL_MS = 10 * 60 * 1000;

  const isWafChallengeHtml = (html: string): boolean =>
    !html || html.includes('Please enable JavaScript') || html.length < 400;

  app.get('/api/macro/industrial-receivables', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (
      !force &&
      cachedIndustrialReceivables &&
      Date.now() - cachedIndustrialReceivables.ts < INDUSTRIAL_RECEIVABLES_TTL_MS
    ) {
      res.json(cachedIndustrialReceivables.data);
      return;
    }

    try {
      const indexPages = [
        'https://www.stats.gov.cn/sj/zxfb/index.html',
        'https://www.stats.gov.cn/sj/zxfb/index_1.html',
        'https://www.stats.gov.cn/sj/zxfb/index_2.html',
        'https://www.stats.gov.cn/sj/zxfb/index_3.html',
        'https://www.stats.gov.cn/sj/zxfb/index_4.html',
      ];
      let articleUrl = '';
      let articleTitle = '';

      const resolveNbsArticleUrl = (hrefRaw: string): string => {
        const href = hrefRaw.trim();
        if (/^https?:\/\//i.test(href)) return href;
        if (href.startsWith('./')) return `https://www.stats.gov.cn/sj/zxfb/${href.slice(2)}`;
        if (href.startsWith('/')) return `https://www.stats.gov.cn${href}`;
        try {
          return new URL(href, 'https://www.stats.gov.cn/sj/zxfb/').toString();
        } catch {
          return '';
        }
      };

      for (const pageUrl of indexPages) {
        const idxRes = await fetchTextBufferAware(pageUrl, 6500);
        if (!idxRes.ok || isWafChallengeHtml(idxRes.text)) continue;
        const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
        let am: RegExpExecArray | null;
        while ((am = anchorRe.exec(idxRes.text)) !== null) {
          const attrs = am[1] || '';
          const inner = (am[2] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
          const titleM = /\btitle=['"]([^'"]+)['"]/i.exec(attrs);
          const candidateTitle = (titleM?.[1] || inner).trim();
          if (!candidateTitle.includes('全国规模以上工业企业利润')) continue;
          const hrefM = /\bhref=['"]([^'"]+\.html)['"]/i.exec(attrs);
          if (!hrefM) continue;
          const resolved = resolveNbsArticleUrl(hrefM[1]);
          if (resolved) {
            articleUrl = resolved;
            articleTitle = candidateTitle;
            break;
          }
        }
        if (articleUrl) break;
      }

      if (!articleUrl) {
        res.json(
          cachedIndustrialReceivables?.data ?? {
            ok: false,
            syncedAt: Date.now(),
            source: '国家统计局',
            history: Array.from(industrialReceivablesHistoryMap.values()),
          }
        );
        return;
      }

      const artRes = await fetchTextBufferAware(articleUrl, 7500);
      if (!artRes.ok || isWafChallengeHtml(artRes.text)) {
        res.json(
          cachedIndustrialReceivables?.data ?? {
            ok: false,
            syncedAt: Date.now(),
            source: '国家统计局',
            history: Array.from(industrialReceivablesHistoryMap.values()),
          }
        );
        return;
      }

      const plain = stripHtmlForNbs(artRes.text);
      const ymMonthMatch = /(\d{4})\s*年\s*(?:1\s*[—\-–~至]\s*)?(\d{1,2})\s*月份?/.exec(articleTitle);
      const ymFullYearMatch = /(\d{4})\s*年\s*全国规模以上工业企业利润/.exec(articleTitle);
      const bodyMonthMatch = /(\d{4})\s*年\s*(\d{1,2})\s*月末/.exec(plain);

      let year = 0;
      let month = 0;
      if (ymMonthMatch) {
        year = Number(ymMonthMatch[1]);
        month = Number(ymMonthMatch[2]);
      } else if (ymFullYearMatch) {
        year = Number(ymFullYearMatch[1]);
        month = 12;
      } else if (bodyMonthMatch) {
        year = Number(bodyMonthMatch[1]);
        month = Number(bodyMonthMatch[2]);
      }

      const balM =
        /应收账款[^\d]{0,12}([\d.]+)\s*万亿元(?:[，,]\s*(?:同比|比上年末)(增长|下降|持平)\s*([\d.]+)?\s*%)?/.exec(
          plain
        );
      const daysM =
        /应收账款平均回收期(?:为)?\s*([\d.]+)\s*天(?:[，,]\s*(?:同比|比上年末)(增加|减少|持平)\s*([\d.]+)?\s*天)?/.exec(
          plain
        );

      // Parse Table 2 ownership breakdown collection days (last numeric column per row)
      const table2Idx = plain.indexOf('表 2');
      const table2AltIdx = table2Idx >= 0 ? table2Idx : plain.indexOf('表2');
      const table2Slice =
        table2AltIdx >= 0 ? plain.slice(table2AltIdx, table2AltIdx + 2400) : plain;
      const extractRowLastNum = (labelRe: RegExp): string | undefined => {
        const m = labelRe.exec(table2Slice);
        if (!m) return undefined;
        const tail = m[1] || '';
        const nums = tail.match(/[\d.]+/g);
        if (!nums || nums.length < 6) return undefined;
        return nums[nums.length - 1];
      };
      const privRaw = extractRowLastNum(/其中[：:]\s*私营企业\s+((?:[\d.]+\s+){5,9}[\d.]+)/);
      const soeRaw = extractRowLastNum(/国有控股企业\s+((?:[\d.]+\s+){5,9}[\d.]+)/);
      const foreignRaw = extractRowLastNum(/外商及港澳台(?:投资|商投资)?企业\s+((?:[\d.]+\s+){5,9}[\d.]+)/);
      const privRowM = privRaw ? [privRaw, privRaw] : null;
      const soeRowM = soeRaw ? [soeRaw, soeRaw] : null;
      const foreignRowM = foreignRaw ? [foreignRaw, foreignRaw] : null;
      const parseDaysVal = (raw?: string): number | null => {
        if (!raw) return null;
        const v = Number(raw);
        return Number.isFinite(v) && v > 10 && v < 200 ? Number(v.toFixed(1)) : null;
      };

      const pubDateM = /\/t(\d{4})(\d{2})(\d{2})_/.exec(articleUrl);
      const publishDate = pubDateM ? `${pubDateM[1]}-${pubDateM[2]}-${pubDateM[3]}` : undefined;

      if (year >= 2020 && month >= 1 && month <= 12 && balM && daysM) {
        const balanceTrillion = Number(balM[1]);
        const collectionDays = Number(daysM[1]);
        const balanceYoYPct = balM[2] ? parseSignedNbsVerb(balM[2], balM[3]) : null;
        let daysYoYDelta: number | null = null;
        if (daysM[2]) {
          if (daysM[2] === '持平') daysYoYDelta = 0;
          else if (daysM[3]) {
            const v = Number(daysM[3]);
            daysYoYDelta = Number.isFinite(v) ? (daysM[2] === '减少' ? -v : v) : null;
          }
        }

        if (
          Number.isFinite(balanceTrillion) &&
          balanceTrillion > 5 &&
          balanceTrillion < 100 &&
          Number.isFinite(collectionDays) &&
          collectionDays > 10 &&
          collectionDays < 200
        ) {
          const entry: IndustrialReceivablesLiveEntry = {
            year,
            month,
            periodLabel: month === 12 ? `${year}年末` : `${year}年${month}月末`,
            publishDate,
            balanceTrillion: Number(balanceTrillion.toFixed(2)),
            balanceYoYPct,
            collectionDays: Number(collectionDays.toFixed(1)),
            daysYoYDelta,
            privateDays: parseDaysVal(privRowM?.[1]),
            soeDays: parseDaysVal(soeRowM?.[1]),
            foreignDays: parseDaysVal(foreignRowM?.[1]),
            sourceUrl: articleUrl,
          };
          const key = `${year}-${String(month).padStart(2, '0')}`;
          industrialReceivablesHistoryMap.set(key, entry);

          const history = Array.from(industrialReceivablesHistoryMap.values()).sort(
            (a, b) => a.year - b.year || a.month - b.month
          );
          const payload: IndustrialReceivablesLivePayload = {
            ok: true,
            syncedAt: Date.now(),
            source: '国家统计局',
            latestLive: history[history.length - 1] || entry,
            history,
          };
          cachedIndustrialReceivables = { ts: Date.now(), data: payload };
          res.json(payload);
          return;
        }
      }

      res.json(
        cachedIndustrialReceivables?.data ?? {
          ok: false,
          syncedAt: Date.now(),
          source: '国家统计局',
          history: Array.from(industrialReceivablesHistoryMap.values()),
        }
      );
    } catch {
      res.json(
        cachedIndustrialReceivables?.data ?? {
          ok: false,
          syncedAt: Date.now(),
          source: '国家统计局',
          history: Array.from(industrialReceivablesHistoryMap.values()),
        }
      );
    }
  });

  // -------------------------------------------------------------------------
  // Industrial Enterprise Cumulative Revenue & Profit YoY (by Ownership)
  // Parses latest NBS "全国规模以上工业企业利润" press release
  // -------------------------------------------------------------------------
  interface IndustrialProfitLiveEntry {
    year: number;
    month: number;
    periodLabel: string;
    publishDate?: string;
    revenueYoYPct: number;
    profitYoYPct: number;
    soeProfitYoYPct: number | null;
    jointStockProfitYoYPct: number | null;
    privateProfitYoYPct: number | null;
    foreignProfitYoYPct: number | null;
    profitMarginPct: number | null;
    revenueTrillion: number | null;
    profitBillion: number | null;
    sourceUrl: string;
  }
  interface IndustrialProfitLivePayload {
    ok: boolean;
    syncedAt: number;
    source: string;
    latestLive?: IndustrialProfitLiveEntry;
    history?: IndustrialProfitLiveEntry[];
  }
  const industrialProfitHistoryMap = new Map<string, IndustrialProfitLiveEntry>();
  let cachedIndustrialProfit: { ts: number; data: IndustrialProfitLivePayload } | null = null;
  const INDUSTRIAL_PROFIT_TTL_MS = 10 * 60 * 1000;

  const parseOwnershipProfitYoY = (plain: string, labelPattern: RegExp): number | null => {
    const m = labelPattern.exec(plain);
    if (!m) return null;
    const verb = m[1];
    const numStr = m[2];
    const val = parseSignedNbsVerb(verb, numStr);
    if (val === null || !Number.isFinite(val) || Math.abs(val) > 300) return null;
    return Number(val.toFixed(1));
  };

  app.get('/api/macro/industrial-profit', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (
      !force &&
      cachedIndustrialProfit &&
      Date.now() - cachedIndustrialProfit.ts < INDUSTRIAL_PROFIT_TTL_MS
    ) {
      res.json(cachedIndustrialProfit.data);
      return;
    }

    try {
      const indexPages = [
        'https://www.stats.gov.cn/sj/zxfb/index.html',
        'https://www.stats.gov.cn/sj/zxfb/index_1.html',
        'https://www.stats.gov.cn/sj/zxfb/index_2.html',
        'https://www.stats.gov.cn/sj/zxfb/index_3.html',
        'https://www.stats.gov.cn/sj/zxfb/index_4.html',
      ];
      let articleUrl = '';
      let articleTitle = '';

      const idxResults = await Promise.all(
        indexPages.map((pageUrl) => fetchTextBufferAware(pageUrl, 6500))
      );
      for (const idxRes of idxResults) {
        if (!idxRes.ok || isWafChallengeHtml(idxRes.text)) continue;
        for (const { rel, title } of extractNbsZxfbLinks(idxRes.text)) {
          if (/全国规模以上工业企业利润/.test(title)) {
            articleUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
            articleTitle = title;
            break;
          }
        }
        if (articleUrl) break;
      }

      if (!articleUrl) {
        res.json(
          cachedIndustrialProfit?.data ?? {
            ok: false,
            syncedAt: Date.now(),
            source: '国家统计局',
            history: Array.from(industrialProfitHistoryMap.values()),
          }
        );
        return;
      }

      const artRes = await fetchTextBufferAware(articleUrl, 7500);
      if (!artRes.ok || isWafChallengeHtml(artRes.text)) {
        res.json(
          cachedIndustrialProfit?.data ?? {
            ok: false,
            syncedAt: Date.now(),
            source: '国家统计局',
            history: Array.from(industrialProfitHistoryMap.values()),
          }
        );
        return;
      }

      const plain = stripHtmlForNbs(artRes.text);
      const ymMonthMatch = /(\d{4})\s*年\s*(?:1\s*[—\-–~至]\s*)?(\d{1,2})\s*月份?/.exec(articleTitle);
      const ymFullYearMatch = /(\d{4})\s*年\s*全国规模以上工业企业利润/.exec(articleTitle);
      const bodyMonthMatch = /(\d{4})\s*年\s*(?:1\s*[—\-–~至]\s*)?(\d{1,2})\s*月份/.exec(plain);

      let year = 0;
      let month = 0;
      if (ymMonthMatch) {
        year = Number(ymMonthMatch[1]);
        month = Number(ymMonthMatch[2]);
      } else if (ymFullYearMatch) {
        year = Number(ymFullYearMatch[1]);
        month = 12;
      } else if (bodyMonthMatch) {
        year = Number(bodyMonthMatch[1]);
        month = Number(bodyMonthMatch[2]);
      }

      // Total profit YoY & value
      const profitM =
        /实现利润总额\s*([\d.]+)\s*亿元[，,]\s*(?:按可比口径计算[，,]\s*)?(?:同比|比上年)?(增长|下降|持平)\s*([\d.]+)?\s*%/.exec(
          plain
        );
      // Revenue YoY & value
      const revM =
        /实现营业收入\s*([\d.]+)\s*万亿元[，,]\s*(?:同比|比上年)?(增长|下降|持平)\s*([\d.]+)?\s*%/.exec(
          plain
        );
      // Profit margin
      const marginM = /营业收入利润率为\s*([\d.]+)\s*%/.exec(plain);

      const soeProfitYoYPct = parseOwnershipProfitYoY(
        plain,
        /国有控股企业实现利润总额\s*[\d.]+\s*亿元[，,]\s*(?:同比|比上年)?(增长|下降|持平)\s*([\d.]+)?\s*%/
      );
      const jointStockProfitYoYPct = parseOwnershipProfitYoY(
        plain,
        /股份制企业实现利润总额\s*[\d.]+\s*亿元[，,]\s*(?:同比|比上年)?(增长|下降|持平)\s*([\d.]+)?\s*%/
      );
      const privateProfitYoYPct = parseOwnershipProfitYoY(
        plain,
        /私营企业实现利润总额\s*[\d.]+\s*亿元[，,]\s*(?:同比|比上年)?(增长|下降|持平)\s*([\d.]+)?\s*%/
      );
      const foreignProfitYoYPct = parseOwnershipProfitYoY(
        plain,
        /外商及港澳台(?:商)?投资企业实现利润总额\s*[\d.]+\s*亿元[，,]\s*(?:同比|比上年)?(增长|下降|持平)\s*([\d.]+)?\s*%/
      );

      const pubDateM = /\/t(\d{4})(\d{2})(\d{2})_/.exec(articleUrl);
      const publishDate = pubDateM ? `${pubDateM[1]}-${pubDateM[2]}-${pubDateM[3]}` : undefined;

      const revenueYoYPct = revM ? parseSignedNbsVerb(revM[2], revM[3]) : null;
      const profitYoYPct = profitM ? parseSignedNbsVerb(profitM[2], profitM[3]) : null;

      if (
        year >= 2024 &&
        month >= 2 &&
        month <= 12 &&
        revenueYoYPct !== null &&
        profitYoYPct !== null &&
        Number.isFinite(revenueYoYPct) &&
        Number.isFinite(profitYoYPct)
      ) {
        const revVal = revM ? Number(revM[1]) : null;
        const profVal = profitM ? Number(profitM[1]) : null;
        const marginVal = marginM ? Number(marginM[1]) : null;

        const entry: IndustrialProfitLiveEntry = {
          year,
          month,
          periodLabel: month === 12 ? `${year}年1-12月` : `${year}年1-${month}月`,
          publishDate,
          revenueYoYPct: Number(revenueYoYPct.toFixed(1)),
          profitYoYPct: Number(profitYoYPct.toFixed(1)),
          soeProfitYoYPct,
          jointStockProfitYoYPct,
          privateProfitYoYPct,
          foreignProfitYoYPct,
          profitMarginPct: marginVal !== null && Number.isFinite(marginVal) ? Number(marginVal.toFixed(2)) : null,
          revenueTrillion: revVal !== null && Number.isFinite(revVal) ? Number(revVal.toFixed(2)) : null,
          profitBillion: profVal !== null && Number.isFinite(profVal) ? Number(profVal.toFixed(1)) : null,
          sourceUrl: articleUrl,
        };
        const key = `${year}-${String(month).padStart(2, '0')}`;
        industrialProfitHistoryMap.set(key, entry);

        const history = Array.from(industrialProfitHistoryMap.values()).sort(
          (a, b) => a.year - b.year || a.month - b.month
        );
        const payload: IndustrialProfitLivePayload = {
          ok: true,
          syncedAt: Date.now(),
          source: '国家统计局',
          latestLive: history[history.length - 1] || entry,
          history,
        };
        cachedIndustrialProfit = { ts: Date.now(), data: payload };
        res.json(payload);
        return;
      }

      res.json(
        cachedIndustrialProfit?.data ?? {
          ok: false,
          syncedAt: Date.now(),
          source: '国家统计局',
          history: Array.from(industrialProfitHistoryMap.values()),
        }
      );
    } catch {
      res.json(
        cachedIndustrialProfit?.data ?? {
          ok: false,
          syncedAt: Date.now(),
          source: '国家统计局',
          history: Array.from(industrialProfitHistoryMap.values()),
        }
      );
    }
  });

  // -------------------------------------------------------------------------
  // Live LPR Pricing & Loan Share Distribution (/api/macro/lpr-pricing)
  // Primary: ChinaMoney LprHis + Eastmoney RPTA_WEB_RATE_LIST fallback
  // Secondary: Best-effort PBOC monetary policy report loan share parser
  // -------------------------------------------------------------------------
  interface LprHisEntry {
    ym: string; // 'YYYY-MM'
    date: string; // 'YYYY-MM-DD'
    lpr1Y: number;
    lpr5Y: number | null;
  }
  interface LprLoanShareUpdate {
    ym: string;
    aboveLprPct: number;
    belowLprPct: number;
    sourceUrl?: string;
  }
  interface LprPricingLivePayload {
    ok: boolean;
    syncedAt: number;
    isLive: boolean;
    source: string;
    latestLpr1Y: number;
    latestLpr5Y: number;
    latestLprDate: string;
    latestLprYm: string;
    lastAdjustYm: string;
    lastAdjustDate: string;
    unchangedMonths: number;
    lprHistory: LprHisEntry[];
    loanShareUpdates: LprLoanShareUpdate[];
  }

  let cachedLprPricing: { ts: number; data: LprPricingLivePayload } | null = null;
  const LPR_PRICING_TTL_MS = 15 * 60 * 1000;
  const lprLoanShareLiveMap = new Map<string, LprLoanShareUpdate>();

  app.get('/api/macro/lpr-pricing', async (req, res) => {
    const force = req.query.force === '1';
    const nowMs = Date.now();
    if (!force && cachedLprPricing && nowMs - cachedLprPricing.ts < LPR_PRICING_TTL_MS) {
      res.json(cachedLprPricing.data);
      return;
    }

    try {
      const [cmRes, emRes, pbocReportRes] = await Promise.all([
        fetchJsonSafe(
          'https://www.chinamoney.com.cn/ags/ms/cm-u-bk-currency/LprHis?lang=CN&pageNum=1&pageSize=120',
          6500,
          { Referer: 'https://www.chinamoney.com.cn/chinese/bklpr/' }
        ),
        fetchJsonSafe(
          'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_WEB_RATE&columns=TRADE_DATE,LPR1Y,LPR5Y&sortColumns=TRADE_DATE&sortTypes=-1&pageSize=120',
          6500,
          { Referer: 'https://data.eastmoney.com/' }
        ),
        fetchTextBufferAware(
          'https://www.pbc.gov.cn/zhengcehuobisi/125207/125227/125957/index.html',
          5000
        ),
      ]);

      const mergedByYm = new Map<string, LprHisEntry>();
      let sourceLabel = '';

      // 1) Parse ChinaMoney official LprHis records
      if (cmRes.ok && cmRes.data && typeof cmRes.data === 'object') {
        const records = Array.isArray((cmRes.data as { records?: unknown[] }).records)
          ? ((cmRes.data as { records: Array<Record<string, unknown>> }).records)
          : [];
        let cmCount = 0;
        for (const r of records) {
          const rawDate = String(r['showDateCN'] ?? r['date'] ?? '').trim();
          const m = rawDate.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
          if (!m) continue;
          const lpr1Y = toNum(r['1Y']);
          if (!inRange(lpr1Y, 1.0, 8.0)) continue;
          const lpr5YRaw = toNum(r['5Y']);
          const lpr5Y = inRange(lpr5YRaw, 1.0, 8.0) ? Number(lpr5YRaw.toFixed(2)) : null;
          const ym = `${m[1]}-${String(Number(m[2])).padStart(2, '0')}`;
          const date = `${ym}-${String(Number(m[3])).padStart(2, '0')}`;
          mergedByYm.set(ym, { ym, date, lpr1Y: Number(lpr1Y.toFixed(2)), lpr5Y });
          cmCount++;
        }
        if (cmCount > 0) sourceLabel = '全国银行间同业拆借中心';
      }

      // 2) Merge/fallback Eastmoney RPTA_WEB_RATE_LIST LPR history
      if (emRes.ok && emRes.data && typeof emRes.data === 'object') {
        const resultObj = (emRes.data as { result?: { data?: unknown[] } }).result;
        const rows = Array.isArray(resultObj?.data)
          ? (resultObj.data as Array<Record<string, unknown>>)
          : [];
        let emCount = 0;
        for (const r of rows) {
          const rawDate = String(r['TRADE_DATE'] ?? '').trim();
          const m = rawDate.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
          if (!m) continue;
          const lpr1Y = toNum(r['LPR1Y']);
          if (!inRange(lpr1Y, 1.0, 8.0)) continue;
          const lpr5YRaw = toNum(r['LPR5Y']);
          const lpr5Y = inRange(lpr5YRaw, 1.0, 8.0) ? Number(lpr5YRaw.toFixed(2)) : null;
          const ym = `${m[1]}-${String(Number(m[2])).padStart(2, '0')}`;
          const date = `${ym}-${String(Number(m[3])).padStart(2, '0')}`;
          if (!mergedByYm.has(ym)) {
            mergedByYm.set(ym, { ym, date, lpr1Y: Number(lpr1Y.toFixed(2)), lpr5Y });
          }
          emCount++;
        }
        if (!sourceLabel && emCount > 0) sourceLabel = '东方财富 · LPR数据中心';
      }

      // 3) Best-effort scan latest PBOC Monetary Policy Report page for LPR loan share
      if (pbocReportRes.ok && pbocReportRes.text) {
        const linkRe = /href="([^"]*\/zhengcehuobisi\/125207\/125227\/125957\/[^"]+\.html)"/gi;
        const firstMatch = linkRe.exec(pbocReportRes.text);
        if (firstMatch?.[1]) {
          const reportUrl = firstMatch[1].startsWith('http')
            ? firstMatch[1]
            : `https://www.pbc.gov.cn${firstMatch[1]}`;
          const detail = await fetchTextBufferAware(reportUrl, 5000);
          if (detail.ok && detail.text) {
            const plain = detail.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
            const ymMatch = plain.match(/(202[6-9]|203\d)\s*年\s*(\d{1,2})\s*月[\s\S]{0,80}?一般贷款中利率/);
            const belowMatch = plain.match(/低于\s*LPR[^0-9]{0,20}(\d{1,2}\.\d{1,2})\s*%/i);
            const aboveMatch = plain.match(/高于\s*LPR[^0-9]{0,20}(\d{1,2}\.\d{1,2})\s*%/i);
            const below = belowMatch ? Number(belowMatch[1]) : null;
            const above = aboveMatch ? Number(aboveMatch[1]) : null;
            if (
              ymMatch &&
              inRange(below, 15, 85) &&
              inRange(above, 10, 85) &&
              below + above <= 100.5
            ) {
              const ym = `${ymMatch[1]}-${String(Number(ymMatch[2])).padStart(2, '0')}`;
              lprLoanShareLiveMap.set(ym, {
                ym,
                aboveLprPct: Number(above.toFixed(2)),
                belowLprPct: Number(below.toFixed(2)),
                sourceUrl: reportUrl,
              });
            }
          }
        }
      }

      const lprHistory = Array.from(mergedByYm.values()).sort((a, b) => a.ym.localeCompare(b.ym));
      const isLive = lprHistory.length > 0;

      let latestLpr1Y = 3.0;
      let latestLpr5Y = 3.5;
      let latestLprDate = '2026-12-21';
      let latestLprYm = '2026-12';
      let lastAdjustYm = '2025-05';
      let lastAdjustDate = '2025-05-20';

      if (isLive) {
        const latest = lprHistory[lprHistory.length - 1];
        latestLpr1Y = latest.lpr1Y;
        latestLpr5Y = latest.lpr5Y ?? 3.5;
        latestLprDate = latest.date;
        latestLprYm = latest.ym;

        // Walk backward to find the exact month when 1Y LPR last changed
        let adjEntry = latest;
        for (let i = lprHistory.length - 2; i >= 0; i--) {
          if (Math.abs(lprHistory[i].lpr1Y - latest.lpr1Y) >= 0.005) {
            break;
          }
          adjEntry = lprHistory[i];
        }
        lastAdjustYm = adjEntry.ym;
        lastAdjustDate = adjEntry.date;
      }

      const [ly, lm] = latestLprYm.split('-').map(Number);
      const [ay, am] = lastAdjustYm.split('-').map(Number);
      const unchangedMonths = Math.max(0, (ly - ay) * 12 + (lm - am));

      const payload: LprPricingLivePayload = {
        ok: true,
        syncedAt: nowMs,
        isLive,
        source: sourceLabel || '全国银行间同业拆借中心',
        latestLpr1Y,
        latestLpr5Y,
        latestLprDate,
        latestLprYm,
        lastAdjustYm,
        lastAdjustDate,
        unchangedMonths,
        lprHistory,
        loanShareUpdates: Array.from(lprLoanShareLiveMap.values()).sort((a, b) =>
          a.ym.localeCompare(b.ym)
        ),
      };

      cachedLprPricing = { ts: nowMs, data: payload };
      res.json(payload);
    } catch {
      res.json(
        cachedLprPricing?.data ?? {
          ok: false,
          syncedAt: nowMs,
          isLive: false,
          source: '全国银行间同业拆借中心',
          latestLpr1Y: 3.0,
          latestLpr5Y: 3.5,
          latestLprDate: '2026-12-21',
          latestLprYm: '2026-12',
          lastAdjustYm: '2025-05',
          lastAdjustDate: '2025-05-20',
          unchangedMonths: 19,
          lprHistory: [],
          loanShareUpdates: Array.from(lprLoanShareLiveMap.values()),
        }
      );
    }
  });

  // -------------------------------------------------------------------------
  // Live Private-Sector Industry Annual Wage Growth (/api/macro/private-wages)
  // -------------------------------------------------------------------------
  interface PrivateWageUpdateEntry {
    year: number;
    totalAvgWageYuan: number;
    totalNominalGrowthPct: number;
    totalRealGrowthPct: number | null;
    sectors: Array<{ sectorId: string; nominalGrowthPct: number; avgWageYuan: number | null }>;
  }
  let cachedPrivateWages: { ts: number; data: { ok: boolean; syncedAt: number; source: string; latestYear: number; updates: PrivateWageUpdateEntry[] } } | null = null;
  const PRIVATE_WAGES_TTL_MS = 60 * 60 * 1000;

  const PRIVATE_WAGE_NAME_MATCHERS: Array<{ id: string; re: RegExp }> = [
    { id: 'agri', re: /农[、,]?林[、,]?牧[、,]?渔业/ },
    { id: 'mining', re: /采矿业/ },
    { id: 'mfg', re: /制造业/ },
    { id: 'power', re: /电力[、,]?热力[、,]?燃气/ },
    { id: 'constr', re: /建筑业/ },
    { id: 'wholesale', re: /批发和零售业/ },
    { id: 'transport', re: /交通运输[、,]?仓储/ },
    { id: 'hotel', re: /住宿和餐饮业/ },
    { id: 'it', re: /信息传输[、,]?软件/ },
    { id: 'finance', re: /金融业/ },
    { id: 'realty', re: /房地产业/ },
    { id: 'leasing', re: /租赁和商务服务业/ },
    { id: 'sci', re: /科学研究和技术服务业/ },
    { id: 'water', re: /水利[、,]?环境/ },
    { id: 'edu', re: /教育/ },
    { id: 'health', re: /卫生和社会工作/ },
    { id: 'culture', re: /文化[、,]?体育和娱乐业/ },
  ];

  app.get('/api/macro/private-wages', async (req, res) => {
    const force = req.query.force === '1';
    const nowMs = Date.now();
    if (!force && cachedPrivateWages && nowMs - cachedPrivateWages.ts < PRIVATE_WAGES_TTL_MS) {
      res.json(cachedPrivateWages.data);
      return;
    }

    const updates: PrivateWageUpdateEntry[] = [];
    try {
      const listResults = await Promise.all(
        ['index.html', 'index_1.html', 'index_2.html', 'index_3.html', 'index_4.html'].map((p) =>
          fetchTextBufferAware(`https://www.stats.gov.cn/sj/zxfb/${p}`, 5500)
        )
      );
      let wageUrl = '';
      let wageYear = 0;
      for (const lr of listResults) {
        if (!lr.ok || !lr.text) continue;
        for (const { rel, title } of extractNbsZxfbLinks(lr.text)) {
          const ym = /(202[6-9]|203\d)年城镇单位就业人员年平均工资情况/.exec(title);
          if (ym) {
            wageUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
            wageYear = Number(ym[1]);
            break;
          }
        }
        if (wageUrl) break;
      }
      if (wageUrl && wageYear >= 2026) {
        const year = wageYear;
        const href = wageUrl;
        const detail = await fetchTextBufferAware(href, 6000);
        if (detail.ok && detail.text) {
            const plain = detail.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
            const totalWageMatch = plain.match(/城镇私营单位就业人员年平均工资为?\s*([\d,]+)\s*元/);
            const totalNomMatch = plain.match(/城镇私营单位就业人员年平均工资[\s\S]{0,60}?名义增长\s*([+-]?\d+(?:\.\d+)?)\s*%/);
            const totalRealMatch = plain.match(/城镇私营单位就业人员年平均工资[\s\S]{0,120}?实际增长\s*([+-]?\d+(?:\.\d+)?)\s*%/);
            const totalAvgWageYuan = totalWageMatch ? Number(totalWageMatch[1].replace(/,/g, '')) : null;
            const totalNominalGrowthPct = totalNomMatch ? Number(totalNomMatch[1]) : null;
            if (inRange(totalAvgWageYuan, 30000, 300000) && inRange(totalNominalGrowthPct, -20, 30)) {
              const sectors: Array<{ sectorId: string; nominalGrowthPct: number; avgWageYuan: number | null }> = [];
              // Attempt to parse Table 5 rows if present
              const table5Idx = plain.indexOf('城镇私营单位分行业');
              const slice = table5Idx >= 0 ? plain.slice(table5Idx, table5Idx + 3500) : '';
              if (slice) {
                for (const mdef of PRIVATE_WAGE_NAME_MATCHERS) {
                  const rowRe = new RegExp(`${mdef.re.source}[^\\d-]{0,20}([\\d,]+)\\s+([\\d,]+)\\s+([+-]?\\d+(?:\\.\\d+)?)`);
                  const rm = slice.match(rowRe);
                  if (rm) {
                    const avg = Number(rm[1].replace(/,/g, ''));
                    const g = Number(rm[3]);
                    if (inRange(g, -30, 40)) {
                      sectors.push({
                        sectorId: mdef.id,
                        nominalGrowthPct: Number(g.toFixed(1)),
                        avgWageYuan: inRange(avg, 20000, 500000) ? avg : null,
                      });
                    }
                  }
                }
              }
              updates.push({
                year,
                totalAvgWageYuan,
                totalNominalGrowthPct: Number(totalNominalGrowthPct.toFixed(1)),
                totalRealGrowthPct: totalRealMatch ? Number(totalRealMatch[1]) : null,
                sectors,
              });
            }
          }
      }
    } catch {}

    const latestYear = updates.length > 0 ? Math.max(2025, ...updates.map((u) => u.year)) : 2025;
    const payload = {
      ok: true,
      syncedAt: nowMs,
      source: '国家统计局',
      latestYear,
      updates,
    };
    cachedPrivateWages = { ts: nowMs, data: payload };
    res.json(payload);
  });

  // -------------------------------------------------------------------------
  // Live Manufacturing PMI Panorama (/api/macro/pmi-panorama)
  // Parses latest NBS "中国采购经理指数运行情况" release (headline + 13 sub-indices)
  // -------------------------------------------------------------------------
  interface PmiLiveSnapshot {
    ym: string; // 'YYYY-MM'
    values: Record<string, number>;
    deltas: Record<string, number>;
    sourceUrl?: string;
  }
  let cachedPmiPanorama: { ts: number; data: { ok: boolean; syncedAt: number; source: string; updates: PmiLiveSnapshot[] } } | null = null;
  const PMI_PANORAMA_TTL_MS = 30 * 60 * 1000;
  const pmiPanoramaLiveMap = new Map<string, PmiLiveSnapshot>();

  const PMI_COMPONENT_MATCHERS: Array<{ id: string; patterns: RegExp[] }> = [
    { id: 'pmi', patterns: [/制造业采购经理指数（PMI）为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'prod', patterns: [/生产指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'new_orders', patterns: [/新订单指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'export_orders', patterns: [/新出口订单指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'backlog', patterns: [/在手订单指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'finished_inv', patterns: [/产成品库存指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'purch_qty', patterns: [/采购量指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'imports', patterns: [/进口指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'input_price', patterns: [/主要原材料购进价格指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'output_price', patterns: [/出厂价格指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'raw_inv', patterns: [/原材料库存指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'emp', patterns: [/从业人员指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'delivery', patterns: [/供应商配送时间指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
    { id: 'expect', patterns: [/生产经营活动预期指数为\s*(\d{2}\.\d)\s*%[^。]{0,30}?(上升|下降|持平)(?:了)?\s*(\d+(?:\.\d+)?)?/] },
  ];

  app.get('/api/macro/pmi-panorama', async (req, res) => {
    const force = req.query.force === '1';
    const nowMs = Date.now();
    if (!force && cachedPmiPanorama && nowMs - cachedPmiPanorama.ts < PMI_PANORAMA_TTL_MS) {
      res.json(cachedPmiPanorama.data);
      return;
    }

    try {
      const listResults = await Promise.all(
        ['index.html', 'index_1.html', 'index_2.html'].map((p) =>
          fetchTextBufferAware(`https://www.stats.gov.cn/sj/zxfb/${p}`, 5500)
        )
      );
      let ym = '';
      let detailUrl = '';
      for (const lr of listResults) {
        if (!lr.ok || !lr.text) continue;
        for (const { rel, title } of extractNbsZxfbLinks(lr.text)) {
          const pm = /(202[6-9]|203\d)\s*年\s*(\d{1,2})\s*月中国采购经理指数运行情况/.exec(title);
          if (pm) {
            ym = `${pm[1]}-${String(Number(pm[2])).padStart(2, '0')}`;
            detailUrl = `https://www.stats.gov.cn/sj/zxfb/${rel}`;
            break;
          }
        }
        if (detailUrl) break;
      }

      if (ym && detailUrl) {
        const detailRes = await fetchTextBufferAware(detailUrl, 6500);
        if (detailRes.ok && detailRes.text) {
          const values: Record<string, number> = {};
          const deltas: Record<string, number> = {};

          // 1) Parse Table 1 (6 core) and Table 2 (8 extra) directly for complete 14/14 coverage
          const trs = [...detailRes.text.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
            .map((m) =>
              [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
                c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, '').replace(/\s+/g, '').trim()
              )
            )
            .filter((r) => r.some(Boolean));

          const [tYear, tMonth] = ym.split('-').map(Number);
          const prevDate = new Date(Date.UTC(tYear, tMonth - 2, 1));
          const targetLabel = `${tYear}年${tMonth}月`;
          const prevLabel = `${prevDate.getUTCFullYear()}年${prevDate.getUTCMonth() + 1}月`;

          const fillFromTable = (headerMarker: string, keys: string[]) => {
            const hIdx = trs.findIndex((r) => r.join('').includes(headerMarker));
            if (hIdx < 0) return;
            let curRow: string[] | null = null;
            let prevRow: string[] | null = null;
            for (let i = hIdx + 1; i < Math.min(trs.length, hIdx + 24); i++) {
              const label = trs[i][0] || '';
              if (label === targetLabel && trs[i].length >= keys.length + 1) curRow = trs[i];
              if (label === prevLabel && trs[i].length >= keys.length + 1) prevRow = trs[i];
              if (curRow && prevRow) break;
            }
            if (!curRow) return;
            keys.forEach((key, idx) => {
              const v = Number(curRow![idx + 1]);
              if (inRange(v, 25, 75)) {
                values[key] = Number(v.toFixed(1));
                const pv = prevRow ? Number(prevRow[idx + 1]) : NaN;
                if (inRange(pv, 25, 75)) {
                  deltas[key] = Number((v - pv).toFixed(1));
                }
              }
            });
          };

          fillFromTable('供应商配送时间', ['pmi', 'prod', 'new_orders', 'raw_inv', 'emp', 'delivery']);
          fillFromTable('主要原材料购进价格', [
            'export_orders',
            'imports',
            'purch_qty',
            'input_price',
            'output_price',
            'finished_inv',
            'backlog',
            'expect',
          ]);

          // 2) Prose regex fallback / delta backfill
          const plain = detailRes.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, '');
          const combinedPriceMatch = plain.match(
            /主要原材料购进价格指数和出厂价格指数分别为(\d{2}\.\d)%和(\d{2}\.\d)%[^。]{0,20}?(上升|下降|持平)(?:了)?(\d+(?:\.\d+)?)?个?和(?:(\d+(?:\.\d+)?)?个?百分点)?/
          );
          if (combinedPriceMatch) {
            const inVal = Number(combinedPriceMatch[1]);
            const outVal = Number(combinedPriceMatch[2]);
            const dir = combinedPriceMatch[3];
            const inMag = combinedPriceMatch[4] ? Number(combinedPriceMatch[4]) : 0;
            const outMag = combinedPriceMatch[5] ? Number(combinedPriceMatch[5]) : inMag;
            const sign = dir === '上升' ? 1 : dir === '下降' ? -1 : 0;
            if (typeof values.input_price !== 'number' && inRange(inVal, 25, 75)) {
              values.input_price = Number(inVal.toFixed(1));
              deltas.input_price = Number((sign * inMag).toFixed(1));
            }
            if (typeof values.output_price !== 'number' && inRange(outVal, 25, 75)) {
              values.output_price = Number(outVal.toFixed(1));
              deltas.output_price = Number((sign * outMag).toFixed(1));
            }
          }
          for (const comp of PMI_COMPONENT_MATCHERS) {
            if (typeof values[comp.id] === 'number' && typeof deltas[comp.id] === 'number') continue;
            for (const pat of comp.patterns) {
              const m = plain.match(pat);
              if (m) {
                const val = Number(m[1]);
                if (inRange(val, 25, 75)) {
                  if (typeof values[comp.id] !== 'number') values[comp.id] = Number(val.toFixed(1));
                  if (typeof deltas[comp.id] !== 'number') {
                    const dir = m[2];
                    const mag = m[3] ? Number(m[3]) : 0;
                    deltas[comp.id] =
                      dir === '上升' ? Number(mag.toFixed(1)) : dir === '下降' ? Number((-mag).toFixed(1)) : 0;
                  }
                  break;
                }
              }
            }
          }
          if (Object.keys(values).length >= 5) {
            pmiPanoramaLiveMap.set(ym, { ym, values, deltas, sourceUrl: detailUrl });
          }
        }
      }
    } catch {}

    const payload = {
      ok: true,
      syncedAt: nowMs,
      source: '国家统计局',
      updates: Array.from(pmiPanoramaLiveMap.values()).sort((a, b) => a.ym.localeCompare(b.ym)),
    };
    cachedPmiPanorama = { ts: nowMs, data: payload };
    res.json(payload);
  });

  // -------------------------------------------------------------------------
  // Live 10-Economy 10Y Sovereign Bond Yields (WallstreetCN OTC + Monthly Klines)
  // -------------------------------------------------------------------------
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
  let cachedGlobal10y: {
    ts: number;
    latest: Record<string, number>;
    monthly: Record<string, Record<string, number>>;
    syncedAt: number;
  } | null = null;
  const GLOBAL_10Y_TTL_MS = 5 * 60 * 1000;

  app.get('/api/macro/global-10y-yields', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    const withHistory = req.query.withHistory === '1';
    try {
      if (
        !force &&
        cachedGlobal10y &&
        Date.now() - cachedGlobal10y.ts < GLOBAL_10Y_TTL_MS &&
        (!withHistory || Object.keys(cachedGlobal10y.monthly).length >= 6)
      ) {
        res.json({
          ok: true,
          syncedAt: cachedGlobal10y.syncedAt,
          latest: cachedGlobal10y.latest,
          monthly: withHistory ? cachedGlobal10y.monthly : undefined,
        });
        return;
      }

      const codes = Object.keys(GLOBAL_10Y_MAP);
      const realRes = await fetchJsonSafe(
        `https://api-ddc-wscn.awtmt.com/market/real?prod_code=${codes.join(',')}&fields=prod_name,last_px,update_time`,
        6500
      );
      const latest: Record<string, number> = { ...(cachedGlobal10y?.latest || {}) };
      if (realRes.ok && realRes.data && typeof realRes.data === 'object') {
        const snap = (realRes.data as { data?: { snapshot?: Record<string, unknown[]> } })?.data?.snapshot;
        if (snap) {
          for (const [prod, id] of Object.entries(GLOBAL_10Y_MAP)) {
            const row = snap[prod];
            const px = Array.isArray(row) ? Number(row[1]) : NaN;
            if (Number.isFinite(px) && px > -2 && px < 15) {
              latest[id] = Number(px.toFixed(2));
            }
          }
        }
      }

      const monthly: Record<string, Record<string, number>> = { ...(cachedGlobal10y?.monthly || {}) };
      if (withHistory) {
        await Promise.all(
          codes.map(async (prod) => {
            const id = GLOBAL_10Y_MAP[prod];
            const kRes = await fetchJsonSafe(
              `https://api-ddc-wscn.awtmt.com/market/kline?prod_code=${prod}&tick_count=20&period_type=2592000&fields=tick_at,close_px`,
              8000
            );
            const lines = (
              kRes.data as { data?: { candle?: Record<string, { lines?: number[][] }> } }
            )?.data?.candle?.[prod]?.lines;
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
          })
        );
      }

      const now = Date.now();
      if (Object.keys(latest).length >= 5) {
        cachedGlobal10y = { ts: now, latest, monthly, syncedAt: now };
        res.json({
          ok: true,
          syncedAt: now,
          latest,
          monthly: withHistory ? monthly : undefined,
        });
        return;
      }
      res.status(200).json({ ok: false, syncedAt: now, latest, monthly: withHistory ? monthly : undefined });
    } catch {
      res.status(200).json({
        ok: Boolean(cachedGlobal10y),
        syncedAt: cachedGlobal10y?.syncedAt ?? Date.now(),
        latest: cachedGlobal10y?.latest ?? {},
        monthly: withHistory ? cachedGlobal10y?.monthly : undefined,
      });
    }
  });

  // -------------------------------------------------------------------------
  // Big-4 State-Owned Banks Live RMB Deposit Rates + PBOC LPR Sync
  // -------------------------------------------------------------------------
  const BIG4_BASELINE_RATES = {
    demand: 0.05,
    '3m': 0.65,
    '6m': 0.85,
    '1y': 0.95,
    '2y': 1.05,
    '3y': 1.25,
    '5y': 1.3,
    cd3y: 1.55,
  };

  type Big4DepositRateTable = typeof BIG4_BASELINE_RATES;

  let cachedBig4Rates: { ts: number; data: Record<string, unknown> } | null = null;

  function parseRmbDepositTableFromHtml(html: string): Partial<Big4DepositRateTable> | null {
    if (!html) return null;
    const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
      [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
        c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
      )
    );
    const out: Partial<Big4DepositRateTable> = {};
    const extractPct = (cells: string[]): number | null => {
      for (let i = 1; i < cells.length; i++) {
        const m = cells[i].match(/(\d+(?:\.\d{1,3})?)/);
        if (m) {
          const val = Number(m[1]);
          if (Number.isFinite(val) && val > 0 && val < 6) return Number(val.toFixed(2));
        }
      }
      return null;
    };

    for (const cells of rows) {
      if (cells.length < 2) continue;
      const joined = cells.join(' ');
      if (/活期/.test(cells[0]) && !/协定|通知/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.01, 1.0)) out.demand = v;
      } else if (/三个月|3个月/.test(cells[0]) && !/零存|通知/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.2, 2.5)) out['3m'] = v;
      } else if (/半年|六个月|6个月/.test(cells[0]) && !/零存/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.3, 3.0)) out['6m'] = v;
      } else if (/^一年|整存整取.*一年|1年/.test(cells[0]) && !/零存/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.4, 3.5)) out['1y'] = v;
      } else if (/^二年|两年|整存整取.*二年|2年/.test(cells[0]) && !/零存/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.5, 4.0)) out['2y'] = v;
      } else if (/^三年|整存整取.*三年|3年/.test(cells[0]) && !/零存|大额/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.6, 4.5)) out['3y'] = v;
      } else if (/^五年|整存整取.*五年|5年/.test(cells[0]) && !/零存/.test(joined)) {
        const v = extractPct(cells);
        if (inRange(v, 0.6, 4.5)) out['5y'] = v;
      }
    }

    // Fallback regex scan across stripped text if table cell layout uses paragraphs/divs
    if (out.demand === undefined && out['1y'] === undefined) {
      const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      const mDemand = plain.match(/活期(?:存款)?[^\d]{0,16}(0\.\d{2})/);
      const m3m = plain.match(/三个月[^\d]{0,16}(\d\.\d{2})/);
      const m6m = plain.match(/(?:半年|六个月)[^\d]{0,16}(\d\.\d{2})/);
      const m1y = plain.match(/一年(?:期)?[^\d]{0,16}(\d\.\d{2})/);
      const m2y = plain.match(/(?:二年|两年)(?:期)?[^\d]{0,16}(\d\.\d{2})/);
      const m3y = plain.match(/三年(?:期)?[^\d]{0,16}(\d\.\d{2})/);
      const m5y = plain.match(/五年(?:期)?[^\d]{0,16}(\d\.\d{2})/);
      if (mDemand && inRange(toNum(mDemand[1]), 0.01, 1.0)) out.demand = Number(mDemand[1]);
      if (m3m && inRange(toNum(m3m[1]), 0.2, 2.5)) out['3m'] = Number(m3m[1]);
      if (m6m && inRange(toNum(m6m[1]), 0.3, 3.0)) out['6m'] = Number(m6m[1]);
      if (m1y && inRange(toNum(m1y[1]), 0.4, 3.5)) out['1y'] = Number(m1y[1]);
      if (m2y && inRange(toNum(m2y[1]), 0.5, 4.0)) out['2y'] = Number(m2y[1]);
      if (m3y && inRange(toNum(m3y[1]), 0.6, 4.5)) out['3y'] = Number(m3y[1]);
      if (m5y && inRange(toNum(m5y[1]), 0.6, 4.5)) out['5y'] = Number(m5y[1]);
    }

    const hitCount = Object.keys(out).length;
    return hitCount >= 4 ? out : null;
  }

  function extractEffectiveDate(html: string): string | null {
    if (!html) return null;
    const m = html.match(/(202\d)[年\-./](\d{1,2})[月\-./](\d{1,2})/);
    if (!m) return null;
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }

  async function buildBig4DepositSnapshot() {
    const now = Date.now();
    const [bocRes, icbcRes, abcRes, ccbRes, lprRes] = await Promise.all([
      fetchTextBufferAware('https://www.boc.cn/fimarkets/lilv/fd31/', 5500),
      fetchTextBufferAware('https://www.icbc.com.cn/column/1438058341686722587.html', 5000),
      fetchTextBufferAware('https://www.abchina.com/cn/PersonalServices/SvcPara/DepositRate/', 5000),
      fetchTextBufferAware('https://www.ccb.com/cn/home/interest_rate.html', 5000),
      fetchJsonSafe('https://www.chinamoney.com.cn/ags/ms/cm-u-bk-currency/LprHis?lang=CN', 5000),
    ]);

    let lpr1Y = 3.0;
    let lpr5Y = 3.5;
    if (lprRes.ok && lprRes.data && typeof lprRes.data === 'object') {
      const records = Array.isArray((lprRes.data as { records?: unknown[] }).records)
        ? ((lprRes.data as { records: Array<Record<string, unknown>> }).records)
        : [];
      if (records.length > 0) {
        const r1 = toNum(records[0]['1Y']);
        const r5 = toNum(records[0]['5Y']);
        if (inRange(r1, 1.0, 8.0)) lpr1Y = Number(r1.toFixed(2));
        if (inRange(r5, 1.0, 8.0)) lpr5Y = Number(r5.toFixed(2));
      }
    }

    const parsedBoc = bocRes.ok ? parseRmbDepositTableFromHtml(bocRes.text) : null;
    const parsedIcbc = icbcRes.ok ? parseRmbDepositTableFromHtml(icbcRes.text) : null;
    const parsedAbc = abcRes.ok ? parseRmbDepositTableFromHtml(abcRes.text) : null;
    const parsedCcb = ccbRes.ok ? parseRmbDepositTableFromHtml(ccbRes.text) : null;

    const bocLiveSynced = Boolean(parsedBoc);

    const buildEntry = (
      bankCode: 'ICBC' | 'ABC' | 'CCB' | 'BOC',
      bankName: string,
      shortName: string,
      sourceUrl: string,
      parsed: Partial<Big4DepositRateTable> | null,
      rawHtml: string
    ) => {
      const mergedRates: Big4DepositRateTable = {
        ...BIG4_BASELINE_RATES,
        ...(parsedBoc || {}),
        ...(parsed || {}),
      };
      mergedRates.cd3y = Number(Math.max(mergedRates['3y'] + 0.3, BIG4_BASELINE_RATES.cd3y).toFixed(2));
      const cd1y = Number((mergedRates['1y'] + 0.25).toFixed(2));
      const cd2y = Number((mergedRates['2y'] + 0.25).toFixed(2));
      const effectiveDate = extractEffectiveDate(rawHtml) || '2026-11-27';
      return {
        bankCode,
        bankName,
        shortName,
        rates: mergedRates,
        cd1y,
        cd2y,
        cd3y: mergedRates.cd3y,
        isLive: Boolean(parsed) || (bankCode === 'BOC' && bocLiveSynced),
        sourceType: parsed ? 'live_html' : bocLiveSynced ? 'boc_sync' : 'verified_baseline',
        sourceUrl,
        effectiveDate,
      };
    };

    const banks = [
      buildEntry('ICBC', '中国工商银行', '工商银行', 'https://www.icbc.com.cn/', parsedIcbc, icbcRes.text),
      buildEntry('ABC', '中国农业银行', '农业银行', 'https://www.abchina.com/cn/', parsedAbc, abcRes.text),
      buildEntry('CCB', '中国建设银行', '建设银行', 'https://www.ccb.com/', parsedCcb, ccbRes.text),
      buildEntry('BOC', '中国银行', '中国银行', 'https://www.boc.cn/fimarkets/lilv/fd31/', parsedBoc, bocRes.text),
    ];

    const avgRate = (key: keyof Big4DepositRateTable) =>
      Number((banks.reduce((sum, b) => sum + b.rates[key], 0) / banks.length).toFixed(2));

    const consensusRates: Big4DepositRateTable = {
      demand: avgRate('demand'),
      '3m': avgRate('3m'),
      '6m': avgRate('6m'),
      '1y': avgRate('1y'),
      '2y': avgRate('2y'),
      '3y': avgRate('3y'),
      '5y': avgRate('5y'),
      cd3y: avgRate('cd3y'),
    };

    return {
      ok: true,
      banks,
      consensusRates,
      lpr1Y,
      lpr5Y,
      bocLiveSynced,
      syncedAt: now,
      utcIso: new Date(now).toISOString(),
    };
  }

  app.get('/api/rates/deposit-big4', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    try {
      if (!force && cachedBig4Rates && Date.now() - cachedBig4Rates.ts < CACHE_TTL_MS) {
        res.json(cachedBig4Rates.data);
        return;
      }
      const data = await buildBig4DepositSnapshot();
      cachedBig4Rates = { ts: Date.now(), data };
      res.json(data);
    } catch {
      if (cachedBig4Rates) {
        res.json(cachedBig4Rates.data);
        return;
      }
      const now = Date.now();
      res.status(200).json({
        ok: true,
        banks: [
          {
            bankCode: 'ICBC',
            bankName: '中国工商银行',
            shortName: '工商银行',
            rates: BIG4_BASELINE_RATES,
            cd1y: 1.2,
            cd2y: 1.3,
            cd3y: 1.55,
            isLive: false,
            sourceUrl: 'https://www.icbc.com.cn/',
            effectiveDate: '2026-11-27',
          },
          {
            bankCode: 'ABC',
            bankName: '中国农业银行',
            shortName: '农业银行',
            rates: BIG4_BASELINE_RATES,
            cd1y: 1.2,
            cd2y: 1.3,
            cd3y: 1.55,
            isLive: false,
            sourceUrl: 'https://www.abchina.com/cn/',
            effectiveDate: '2026-11-27',
          },
          {
            bankCode: 'CCB',
            bankName: '中国建设银行',
            shortName: '建设银行',
            rates: BIG4_BASELINE_RATES,
            cd1y: 1.2,
            cd2y: 1.3,
            cd3y: 1.55,
            isLive: false,
            sourceUrl: 'https://www.ccb.com/',
            effectiveDate: '2026-11-27',
          },
          {
            bankCode: 'BOC',
            bankName: '中国银行',
            shortName: '中国银行',
            rates: BIG4_BASELINE_RATES,
            cd1y: 1.2,
            cd2y: 1.3,
            cd3y: 1.55,
            isLive: false,
            sourceUrl: 'https://www.boc.cn/fimarkets/lilv/fd31/',
            effectiveDate: '2026-11-27',
          },
        ],
        consensusRates: BIG4_BASELINE_RATES,
        lpr1Y: 3.0,
        lpr5Y: 3.5,
        bocLiveSynced: false,
        syncedAt: now,
        utcIso: new Date(now).toISOString(),
      });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Offline Resource Collectors (English & LawRefBook)
  // -------------------------------------------------------------------------
  const GITHUB_HEADERS = {
    'User-Agent': 'SmartCal-OfflineCollector/1.0',
    Accept: 'application/vnd.github+json, text/plain, */*',
  };

  async function fetchGithubRaw(url: string, timeoutMs = 8500): Promise<{ ok: boolean; text: string; status: number }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { headers: GITHUB_HEADERS, signal: controller.signal });
      const text = await resp.text();
      return { ok: resp.ok, text, status: resp.status };
    } catch {
      return { ok: false, text: '', status: 0 };
    } finally {
      clearTimeout(timer);
    }
  }

  function sanitizeLawRelPath(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/^\/+/, '');
    if (!trimmed || trimmed.length > 180 || trimmed.includes('..') || trimmed.includes('\\')) {
      return null;
    }
    if (!/^[\u4e00-\u9fa5A-Za-z0-9_\-()（）·./]+\.md$/.test(trimmed)) {
      return null;
    }
    return trimmed;
  }

  let cachedLawRefTree: { ts: number; paths: string[] } | null = null;
  const LAW_TREE_CACHE_TTL_MS = 30 * 60 * 1000;

  function isValidLawRefBlobPath(p: string): boolean {
    if (!p.endsWith('.md')) return false;
    const base = p.split('/').pop() || '';
    if (
      p.startsWith('scripts/') ||
      p.startsWith('DLC/') ||
      p.startsWith('.') ||
      p === '法律法规模版.md' ||
      base.startsWith('_') ||
      /README|LICENSE/i.test(base)
    ) {
      return false;
    }
    return true;
  }

  async function getLawRefTreePaths(): Promise<string[]> {
    if (cachedLawRefTree && Date.now() - cachedLawRefTree.ts < LAW_TREE_CACHE_TTL_MS) {
      return cachedLawRefTree.paths;
    }
    const treeRes = await fetchGithubRaw(
      'https://api.github.com/repos/LawRefBook/Laws/git/trees/master?recursive=1',
      9000
    );
    if (treeRes.ok) {
      try {
        const parsed = JSON.parse(treeRes.text) as { tree?: Array<{ path?: string; type?: string }> };
        const validPaths = (parsed.tree || [])
          .filter((node) => node.type === 'blob' && typeof node.path === 'string' && isValidLawRefBlobPath(node.path))
          .map((node) => node.path as string);
        if (validPaths.length > 0) {
          cachedLawRefTree = { ts: Date.now(), paths: validPaths };
          return validPaths;
        }
      } catch {}
    }
    return cachedLawRefTree?.paths || [];
  }

  async function fetchLawRefMarkdown(relPath: string): Promise<{ ok: boolean; markdown: string; resolvedPath: string }> {
    const folderAliases: Array<[string, string]> = [
      ['民商法/', '民法商法/'],
      ['民法商法/', '民商法/'],
      ['民法/', '民法典/'],
      ['行政法/', '社会法/'],
      ['诉讼与非诉讼程序法/', '程序法/'],
    ];
    const candidatePaths = [relPath];
    for (const [from, to] of folderAliases) {
      if (relPath.startsWith(from)) {
        candidatePaths.push(relPath.replace(from, to));
      }
    }

    // If direct path misses (e.g. dated filenames like 宪法/宪法(2018-03-11).md), match latest file in cached tree
    const baseName = (relPath.split('/').pop() || relPath).replace(/\.md$/i, '');
    const treePaths = await getLawRefTreePaths();
    if (treePaths.length > 0 && baseName) {
      const escaped = baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const exactOrDatedRe = new RegExp(`(?:^|/)${escaped}(?:\\([^)]+\\))?\\.md$`);
      const matched = treePaths
        .filter((p) => exactOrDatedRe.test(p))
        .sort((a, b) => b.localeCompare(a, 'zh-Hans-CN'));
      for (const m of matched.slice(0, 3)) {
        if (!candidatePaths.includes(m)) {
          candidatePaths.push(m);
        }
      }
    }

    const branches = ['master', 'main'];
    for (const cand of candidatePaths) {
      const encoded = cand.split('/').map((seg) => encodeURIComponent(seg)).join('/');
      for (const branch of branches) {
        const res = await fetchGithubRaw(`https://raw.githubusercontent.com/LawRefBook/Laws/${branch}/${encoded}`, 7500);
        if (res.ok && res.text.trim().length > 40) {
          return { ok: true, markdown: res.text, resolvedPath: cand };
        }
      }
    }
    return { ok: false, markdown: '', resolvedPath: relPath };
  }

  app.get('/api/offline-pack/law-text', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cleanPath = sanitizeLawRelPath(req.query.path);
    if (!cleanPath) {
      res.status(400).json({ ok: false, error: 'Invalid statute markdown path' });
      return;
    }
    const fetched = await fetchLawRefMarkdown(cleanPath);
    if (!fetched.ok) {
      res.status(200).json({ ok: false, path: cleanPath, markdown: '', bytes: 0 });
      return;
    }
    res.json({
      ok: true,
      path: fetched.resolvedPath,
      markdown: fetched.markdown,
      bytes: Buffer.byteLength(fetched.markdown, 'utf8'),
      fetchedAt: Date.now(),
    });
  });

  let cachedLawsHarvest: { ts: number; data: unknown } | null = null;
  const HARVEST_CACHE_TTL_MS = 10 * 60 * 1000;

  app.get('/api/offline-pack/laws-harvest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedLawsHarvest && Date.now() - cachedLawsHarvest.ts < HARVEST_CACHE_TTL_MS) {
      res.json(cachedLawsHarvest.data);
      return;
    }

    const discoveredCatalog: Array<{ path: string; title: string; folder: string }> = [];
    const seenBaseTitles = new Map<string, { path: string; title: string; folder: string }>();
    const folderPriority: Record<string, number> = {
      宪法: 1,
      宪法相关法: 2,
      民法典: 3,
      民法商法: 4,
      经济法: 5,
      社会法: 6,
      行政法: 7,
      刑法: 8,
      诉讼与非诉讼程序法: 9,
      生态环境法: 10,
      行政法规: 11,
      司法解释: 12,
      法律解释: 13,
      有关法律问题和重大问题的决定: 14,
    };

    // Step 1: Discover core national statutes from LawRefBook/Laws tree (deduplicating older historical versions)
    const treePaths = await getLawRefTreePaths();
    for (const p of treePaths) {
      const parts = p.split('/');
      const folder = parts.length > 1 ? parts[0] : '法律汇编';
      const rawName = (parts[parts.length - 1] || p).replace(/\.md$/i, '');
      const baseTitle = rawName.replace(/\(\d{4}[-.]\d{2}[-.]\d{2}\)$/, '').trim();
      const dedupeKey = `${folder}::${baseTitle}`;
      const prev = seenBaseTitles.get(dedupeKey);
      // Prefer the undated canonical file or the latest dated revision alphabetically
      if (!prev || (!/\(\d{4}/.test(rawName) && /\(\d{4}/.test(prev.title)) || rawName > prev.title) {
        seenBaseTitles.set(dedupeKey, { path: p, title: baseTitle, folder });
      }
    }

    discoveredCatalog.push(
      ...Array.from(seenBaseTitles.values()).sort((a, b) => {
        const pa = folderPriority[a.folder] ?? 99;
        const pb = folderPriority[b.folder] ?? 99;
        if (pa !== pb) return pa - pb;
        return a.title.localeCompare(b.title, 'zh-Hans-CN');
      })
    );

    if (discoveredCatalog.length === 0) {
      const readmeRes = await fetchGithubRaw(
        'https://raw.githubusercontent.com/LawRefBook/Laws/master/README.md',
        7500
      );
      if (readmeRes.ok) {
        const seenReadme = new Set<string>();
        const linkRe = /\[([^\]]+)\]\(([^)]+\.md)\)/g;
        let m: RegExpExecArray | null;
        while ((m = linkRe.exec(readmeRes.text)) !== null) {
          const clean = sanitizeLawRelPath(decodeURIComponent(m[2].replace(/^\.\//, '')));
          if (clean && !seenReadme.has(clean)) {
            seenReadme.add(clean);
            const folder = clean.includes('/') ? clean.split('/')[0] : '法律汇编';
            discoveredCatalog.push({ path: clean, title: m[1].trim(), folder });
          }
        }
      }
    }

    // Step 2: Pull representative core statutes across diverse legal domains
    const pickedPerFolder = new Map<string, number>();
    const sampleTargets: Array<{ path: string; title: string; folder: string }> = [];
    for (const item of discoveredCatalog) {
      const count = pickedPerFolder.get(item.folder) || 0;
      if (count < 2 && sampleTargets.length < 14) {
        sampleTargets.push(item);
        pickedPerFolder.set(item.folder, count + 1);
      }
    }

    const fullTexts: Record<string, string> = {};
    for (let i = 0; i < sampleTargets.length; i += 4) {
      const slice = sampleTargets.slice(i, i + 4);
      const batch = await Promise.all(
        slice.map(async (entry) => ({ entry, res: await fetchLawRefMarkdown(entry.path) }))
      );
      for (const item of batch) {
        if (item.res.ok) {
          fullTexts[item.entry.path] = item.res.markdown;
        }
      }
    }

    const payload = {
      ok: discoveredCatalog.length > 0 || Object.keys(fullTexts).length > 0,
      source: 'github.com/LawRefBook/Laws',
      fetchedAt: Date.now(),
      catalogCount: discoveredCatalog.length,
      catalog: discoveredCatalog.slice(0, 260),
      fullTexts,
    };
    if (payload.ok) {
      cachedLawsHarvest = { ts: Date.now(), data: payload };
    }
    res.json(payload);
  });



  // -------------------------------------------------------------------------
  // Strictly Allowlisted cn-math-taxonomy Sync Endpoints
  // -------------------------------------------------------------------------
  const TAXONOMY_OWNER_REPO = 'xiaoyang111222/cn-math-taxonomy';
  const TAXONOMY_FIXED_PATHS = new Set<string>([
    'data/topics.json',
    'data/dependencies.json',
    'data/cn-curriculum-standards.json',
    'data/id-aliases.json',
    'data/english/days.json',
    'data/questions/index.json',
    'data/questions/math.json',
    'data/questions/chinese.json',
    'data/questions/english.json',
    'data/questions/physics.json',
    'data/questions/chemistry.json',
    'data/questions/biology.json',
    'data/questions/history.json',
    'data/questions/geography.json',
    'data/questions/morality.json',
    'data/questions/science.json',
    'data/questions/politics.json',
  ]);

  function sanitizeTaxonomyRelPath(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/^\/+/, '');
    if (TAXONOMY_FIXED_PATHS.has(trimmed)) return trimmed;
    if (/^data\/mappings\/[a-zA-Z0-9_-]+\.json$/.test(trimmed)) return trimmed;
    return null;
  }

  function sanitizeTaxonomyRef(raw: unknown): string {
    if (typeof raw !== 'string') return 'main';
    const trimmed = raw.trim();
    if (trimmed === 'main' || /^[0-9a-f]{7,40}$/i.test(trimmed)) return trimmed;
    return 'main';
  }

  let cachedTaxonomyManifest: { ts: number; data: Record<string, unknown> } | null = null;
  const TAXONOMY_MANIFEST_TTL_MS = 3 * 60 * 1000;

  app.get('/api/offline-pack/taxonomy-manifest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedTaxonomyManifest && Date.now() - cachedTaxonomyManifest.ts < TAXONOMY_MANIFEST_TTL_MS) {
      res.json(cachedTaxonomyManifest.data);
      return;
    }

    const [commitRes, releasesRes, qIdxRes, mappingsListRes] = await Promise.all([
      fetchGithubRaw(`https://api.github.com/repos/${TAXONOMY_OWNER_REPO}/commits/main`, 8000),
      fetchGithubRaw(`https://api.github.com/repos/${TAXONOMY_OWNER_REPO}/releases?per_page=1`, 8000),
      fetchGithubRaw(`https://raw.githubusercontent.com/${TAXONOMY_OWNER_REPO}/main/data/questions/index.json`, 8000),
      fetchGithubRaw(`https://api.github.com/repos/${TAXONOMY_OWNER_REPO}/contents/data/mappings?ref=main`, 8000),
    ]);

    if (!commitRes.ok && !qIdxRes.ok) {
      res.status(502).json({ ok: false, error: '无法连接 GitHub 仓库检查最新版本' });
      return;
    }

    let commitSha = '';
    let commitDate = '';
    let commitMessage = '';
    if (commitRes.ok) {
      try {
        const c = JSON.parse(commitRes.text) as {
          sha?: string;
          commit?: { committer?: { date?: string }; author?: { date?: string }; message?: string };
        };
        commitSha = String(c.sha || '');
        commitDate = String(c.commit?.committer?.date || c.commit?.author?.date || '');
        commitMessage = String(c.commit?.message || '').split('\n')[0];
      } catch {}
    }

    let latestReleaseTag = '';
    let latestReleaseName = '';
    if (releasesRes.ok) {
      try {
        const arr = JSON.parse(releasesRes.text) as Array<{ tag_name?: string; name?: string }>;
        if (Array.isArray(arr) && arr[0]) {
          latestReleaseTag = String(arr[0].tag_name || '');
          latestReleaseName = String(arr[0].name || '');
        }
      } catch {}
    }

    let questionsTotal = 0;
    let questionsBySubject: Record<string, { file: string; count: number }> = {};
    if (qIdxRes.ok) {
      try {
        const idx = JSON.parse(qIdxRes.text) as {
          total?: number;
          subjects?: Record<string, { file: string; count: number }>;
        };
        questionsTotal = Number(idx.total || 0);
        if (idx.subjects && typeof idx.subjects === 'object') {
          questionsBySubject = idx.subjects;
        }
      } catch {}
    }

    let mappingFiles: string[] = [];
    if (mappingsListRes.ok) {
      try {
        const arr = JSON.parse(mappingsListRes.text) as Array<{ name?: string; type?: string }>;
        if (Array.isArray(arr)) {
          mappingFiles = arr
            .filter((item) => item.type === 'file' && typeof item.name === 'string' && /^[a-zA-Z0-9_-]+\.json$/.test(item.name))
            .map((item) => item.name as string);
        }
      } catch {}
    }

    const payload = {
      ok: Boolean(commitSha || questionsTotal > 0),
      repo: TAXONOMY_OWNER_REPO,
      branch: 'main',
      commitSha,
      shortSha: commitSha ? commitSha.slice(0, 7) : '',
      commitDate,
      commitMessage,
      latestReleaseTag,
      latestReleaseName,
      questionsTotal,
      questionsBySubject,
      mappingFiles,
      checkedAt: Date.now(),
    };
    if (payload.ok) {
      cachedTaxonomyManifest = { ts: Date.now(), data: payload };
    }
    res.json(payload);
  });

  app.get('/api/offline-pack/taxonomy-file', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cleanPath = sanitizeTaxonomyRelPath(req.query.path);
    if (!cleanPath) {
      res.status(400).json({ ok: false, error: 'Invalid taxonomy file path' });
      return;
    }
    const ref = sanitizeTaxonomyRef(req.query.ref);
    const url = `https://raw.githubusercontent.com/${TAXONOMY_OWNER_REPO}/${ref}/${cleanPath}`;
    const fetched = await fetchGithubRaw(url, 22000);
    if (!fetched.ok || !fetched.text) {
      res.status(502).json({ ok: false, error: `Upstream fetch failed (${fetched.status})`, path: cleanPath });
      return;
    }
    try {
      const parsed = JSON.parse(fetched.text);
      res.json(parsed);
    } catch {
      res.status(502).json({ ok: false, error: 'Invalid upstream JSON', path: cleanPath });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Polymarket Read-Only & Batch Translation Proxy Routes
  // -------------------------------------------------------------------------
  let cachedPolymarketEvents: { ts: number; data: unknown[] } | null = null;
  const POLYMARKET_CACHE_TTL_MS = 60 * 1000;

  // Bounded RAM translation cache & in-flight deduplication for ultra-fast zh-CN/zh-TW delivery
  const PM_SERVER_TRANS_MAX = 4000;
  const pmServerTransCache = new Map<string, string>();
  const pmServerTransInflight = new Map<string, Promise<string | null>>();
  let pmPrewarmRunning = false;
  let pmLastPrewarmAt = 0;

  const normalizePmKey = (raw: string): string => raw.replace(/\s+/g, ' ').trim();
  const isValidPmZh = (en: string, zh: string): boolean => {
    const c = zh.trim();
    const k = en.trim();
    return Boolean(c && c !== k && /[\u4e00-\u9fa5]/.test(c));
  };

  const setPmServerTransCache = (enKey: string, zh: string): void => {
    if (!isValidPmZh(enKey, zh)) return;
    if (pmServerTransCache.has(enKey)) {
      pmServerTransCache.delete(enKey);
    } else if (pmServerTransCache.size >= PM_SERVER_TRANS_MAX) {
      const oldest = pmServerTransCache.keys().next().value;
      if (oldest !== undefined) pmServerTransCache.delete(oldest);
    }
    pmServerTransCache.set(enKey, zh);
  };

  const fetchGoogleSingleTranslate = async (
    text: string,
    timeoutMs: number
  ): Promise<string | null> => {
    try {
      const formBody = new URLSearchParams({
        client: 'gtx',
        sl: 'en',
        tl: 'zh-CN',
        dt: 't',
        q: text,
      });
      const upstream = await fetch('https://translate.googleapis.com/translate_a/single', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'Mozilla/5.0 (compatible; MacroPulseBot/1.0)',
        },
        body: formBody.toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!upstream.ok) return null;
      const json = (await upstream.json()) as unknown;
      if (!Array.isArray(json) || !Array.isArray(json[0])) return null;
      const translatedText = (json[0] as Array<unknown>)
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('');
      return translatedText.trim() || null;
    } catch {
      return null;
    }
  };

  const fetchGoogleMultiQTranslate = async (
    texts: string[],
    timeoutMs: number
  ): Promise<string[] | null> => {
    if (texts.length === 0) return [];
    try {
      const formBody = new URLSearchParams();
      formBody.append('client', 'dict-chrome-ex');
      formBody.append('sl', 'en');
      formBody.append('tl', 'zh-CN');
      for (const t of texts) {
        formBody.append('q', t);
      }
      const upstream = await fetch('https://clients5.google.com/translate_a/t', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'Mozilla/5.0 (compatible; MacroPulseBot/1.0)',
        },
        body: formBody.toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!upstream.ok) return null;
      const json = (await upstream.json()) as unknown;
      if (!Array.isArray(json)) return null;
      if (texts.length === 1 && typeof json[0] === 'string') {
        return [json[0]];
      }
      if (json.length !== texts.length) return null;
      const out: string[] = [];
      for (const item of json) {
        if (typeof item === 'string') {
          out.push(item);
        } else if (Array.isArray(item) && typeof item[0] === 'string') {
          out.push(item[0]);
        } else {
          return null;
        }
      }
      return out;
    } catch {
      return null;
    }
  };

  const translateChunkOnServer = async (chunk: string[]): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    if (chunk.length === 0) return out;

    // Fast path 1: clients5 multi-q returns an exact array with zero delimiter-loss risk
    const multiRes = await fetchGoogleMultiQTranslate(chunk, 3200);
    if (multiRes && multiRes.length === chunk.length) {
      let okCount = 0;
      for (let i = 0; i < chunk.length; i += 1) {
        const cleaned = (multiRes[i] || '').trim();
        if (isValidPmZh(chunk[i], cleaned)) {
          out.set(chunk[i], cleaned);
          setPmServerTransCache(chunk[i], cleaned);
          okCount += 1;
        }
      }
      if (okCount >= Math.max(1, Math.floor(chunk.length * 0.6))) {
        return out;
      }
    }

    // Fast path 2: newline-joined translate_a/single (single HTTP round-trip)
    const remaining = chunk.filter((t) => !out.has(t));
    if (remaining.length > 0) {
      const joined = remaining.join('\n');
      const batchZh = await fetchGoogleSingleTranslate(joined, 3200);
      if (batchZh) {
        const lines = batchZh.split(/\r?\n/).map((l) => l.trim());
        if (lines.length === remaining.length) {
          for (let i = 0; i < remaining.length; i += 1) {
            if (isValidPmZh(remaining[i], lines[i])) {
              out.set(remaining[i], lines[i]);
              setPmServerTransCache(remaining[i], lines[i]);
            }
          }
          return out;
        }
      }
    }

    // Safety fallback: translate remaining items individually with high concurrency (cap 8)
    const stillMissing = chunk.filter((t) => !out.has(t));
    if (stillMissing.length > 0) {
      let cursor = 0;
      const workers = Array.from({ length: Math.min(8, stillMissing.length) }, async () => {
        while (cursor < stillMissing.length) {
          const idx = cursor++;
          const key = stillMissing[idx];
          let inflight = pmServerTransInflight.get(key);
          if (!inflight) {
            inflight = fetchGoogleSingleTranslate(key, 2800).finally(() => {
              pmServerTransInflight.delete(key);
            });
            pmServerTransInflight.set(key, inflight);
          }
          const zh = await inflight;
          if (zh && isValidPmZh(key, zh)) {
            out.set(key, zh);
            setPmServerTransCache(key, zh);
          }
        }
      });
      await Promise.all(workers);
    }

    return out;
  };

  const translateTextsBatchOnServer = async (
    rawTexts: string[],
    chunkSize = 24,
    concurrency = 4
  ): Promise<{ translations: Record<string, string>; cacheHits: number; fetchedCount: number }> => {
    const translations: Record<string, string> = {};
    const seen = new Set<string>();
    const toFetch: string[] = [];
    let cacheHits = 0;

    for (const raw of rawTexts) {
      if (typeof raw !== 'string') continue;
      const key = normalizePmKey(raw);
      if (!key || key.length > 500 || seen.has(key)) continue;
      seen.add(key);
      const cached = pmServerTransCache.get(key);
      if (cached && isValidPmZh(key, cached)) {
        translations[key] = cached;
        cacheHits += 1;
      } else {
        toFetch.push(key);
      }
    }

    if (toFetch.length === 0) {
      return { translations, cacheHits, fetchedCount: 0 };
    }

    const chunks: string[][] = [];
    for (let i = 0; i < toFetch.length; i += chunkSize) {
      chunks.push(toFetch.slice(i, i + chunkSize));
    }

    let nextChunkIdx = 0;
    let fetchedCount = 0;
    const workers = Array.from({ length: Math.min(concurrency, chunks.length) }, async () => {
      while (nextChunkIdx < chunks.length) {
        const idx = nextChunkIdx++;
        const chunkMap = await translateChunkOnServer(chunks[idx]);
        for (const [k, v] of chunkMap.entries()) {
          translations[k] = v;
          fetchedCount += 1;
        }
      }
    });
    await Promise.all(workers);

    return { translations, cacheHits, fetchedCount };
  };

  const prewarmPolymarketEventTranslations = async (eventsRaw: unknown[]): Promise<void> => {
    if (pmPrewarmRunning || Date.now() - pmLastPrewarmAt < 15_000) return;
    pmPrewarmRunning = true;
    pmLastPrewarmAt = Date.now();
    try {
      const titles: string[] = [];
      const optionLabels: string[] = [];
      const sorted = eventsRaw
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .slice()
        .sort((a, b) => Number(b.volume24hr || 0) - Number(a.volume24hr || 0))
        .slice(0, 60);

      for (const ev of sorted) {
        if (typeof ev.title === 'string') {
          const t = normalizePmKey(ev.title);
          if (t && !pmServerTransCache.has(t)) titles.push(t);
        }
        const markets = Array.isArray(ev.markets) ? (ev.markets as Array<Record<string, unknown>>) : [];
        for (const m of markets.slice(0, 4)) {
          if (!m || m.closed === true) continue;
          const lbl =
            typeof m.groupItemTitle === 'string' && m.groupItemTitle.trim()
              ? normalizePmKey(m.groupItemTitle)
              : typeof m.question === 'string'
              ? normalizePmKey(m.question).replace(/\?$/, '').slice(0, 96)
              : '';
          if (lbl && !pmServerTransCache.has(lbl)) optionLabels.push(lbl);
        }
      }

      const priorityTexts = [...titles, ...optionLabels].slice(0, 120);
      if (priorityTexts.length > 0) {
        await translateTextsBatchOnServer(priorityTexts, 24, 4);
      }
    } catch {
      // Non-critical background warm-up; ignore failures
    } finally {
      pmPrewarmRunning = false;
    }
  };

  app.get('/api/polymarket/events', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedPolymarketEvents && Date.now() - cachedPolymarketEvents.ts < POLYMARKET_CACHE_TTL_MS) {
      res.json(cachedPolymarketEvents.data);
      void prewarmPolymarketEventTranslations(cachedPolymarketEvents.data);
      return;
    }
    try {
      const upstream = await fetch(
        'https://gamma-api.polymarket.com/events?active=true&closed=false&order=volume24hr&ascending=false&limit=100',
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; MacroPulseBot/1.0)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(6000),
        }
      );
      if (!upstream.ok) {
        if (cachedPolymarketEvents) {
          res.json(cachedPolymarketEvents.data);
          return;
        }
        res.status(502).json({ ok: false, error: `Upstream HTTP ${upstream.status}` });
        return;
      }
      const data = (await upstream.json()) as unknown;
      if (!Array.isArray(data)) {
        res.status(502).json({ ok: false, error: 'Unexpected Polymarket payload' });
        return;
      }
      cachedPolymarketEvents = { ts: Date.now(), data };
      res.json(data);
      // Warm translation cache asynchronously without delaying events delivery
      void prewarmPolymarketEventTranslations(data);
    } catch {
      if (cachedPolymarketEvents) {
        res.json(cachedPolymarketEvents.data);
        return;
      }
      res.status(502).json({ ok: false, error: 'Polymarket proxy request failed' });
    }
  });

  app.get('/api/polymarket/prices-history', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const market = typeof req.query.market === 'string' ? req.query.market.trim() : '';
    const intervalRaw = typeof req.query.interval === 'string' ? req.query.interval.trim() : '1d';
    const allowedIntervals = new Set(['1d', '1w', '1m', 'max']);
    const interval = allowedIntervals.has(intervalRaw) ? intervalRaw : '1d';
    const fidelityNum = Number(req.query.fidelity);
    const fidelity =
      Number.isFinite(fidelityNum) && fidelityNum >= 1 && fidelityNum <= 1440
        ? Math.round(fidelityNum)
        : interval === '1d'
        ? 60
        : interval === '1w'
        ? 360
        : 720;

    if (!market || !/^[A-Za-z0-9_-]{4,128}$/.test(market)) {
      res.status(400).json({ ok: false, error: 'Invalid market token id' });
      return;
    }

    try {
      const target = new URL('https://clob.polymarket.com/prices-history');
      target.searchParams.set('market', market);
      target.searchParams.set('interval', interval);
      target.searchParams.set('fidelity', String(fidelity));
      const upstream = await fetch(target.toString(), {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MacroPulseBot/1.0)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(3500),
      });
      if (!upstream.ok) {
        res.status(502).json({ ok: false, error: `Prices history HTTP ${upstream.status}` });
        return;
      }
      const json = (await upstream.json()) as unknown;
      res.json(json);
    } catch {
      res.status(502).json({ ok: false, error: 'Prices history proxy unavailable' });
    }
  });

  app.post('/api/polymarket/translate-batch', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawTexts = Array.isArray(req.body?.texts) ? req.body.texts : null;
    if (!rawTexts || rawTexts.length === 0) {
      res.status(400).json({ ok: false, error: 'Invalid texts array' });
      return;
    }
    const capped = rawTexts
      .filter((t): t is string => typeof t === 'string')
      .map((t) => normalizePmKey(t))
      .filter((t) => t.length > 0 && t.length <= 500)
      .slice(0, 120);
    if (capped.length === 0) {
      res.json({ ok: true, translations: {}, cacheHits: 0, fetchedCount: 0 });
      return;
    }
    const totalChars = capped.reduce((sum, s) => sum + s.length, 0);
    if (totalChars > 24000) {
      res.status(400).json({ ok: false, error: 'Batch payload too large' });
      return;
    }
    try {
      const result = await translateTextsBatchOnServer(capped, 24, 4);
      res.json({ ok: true, ...result });
    } catch {
      res.status(502).json({ ok: false, error: 'Batch translation proxy unavailable' });
    }
  });

  app.post('/api/polymarket/translate', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const trimmed = normalizePmKey(rawText);
    if (!trimmed || trimmed.length > 12000) {
      res.status(400).json({ ok: false, error: 'Invalid translation payload' });
      return;
    }
    const cached = pmServerTransCache.get(trimmed);
    if (cached && isValidPmZh(trimmed, cached)) {
      res.json({ ok: true, translatedText: cached });
      return;
    }
    try {
      const translatedText =
        (await fetchGoogleSingleTranslate(trimmed, 4500)) ||
        (await fetchGoogleMultiQTranslate([trimmed], 4000))?.[0] ||
        '';
      if (!translatedText) {
        res.status(502).json({ ok: false, error: 'Empty translation output' });
        return;
      }
      setPmServerTransCache(trimmed, translatedText);
      res.json({ ok: true, translatedText });
    } catch {
      res.status(502).json({ ok: false, error: 'Translation proxy unavailable' });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted 4-Source FX Desk Snapshot Route (Sina / CFETS / BOC / ER-API)
  // -------------------------------------------------------------------------
  let cachedFxDeskPayload: {
    ts: number;
    hasBilateral: boolean;
    data: {
      sinaText: string;
      cfetsJson: unknown;
      bocHtml: string;
      erApiJson: unknown;
      yahooUsdcnh?: number | null;
      yahooUsdcny?: number | null;
      fetchedAt: number;
    };
  } | null = null;
  const FX_DESK_CACHE_TTL_MS = 25 * 1000;
  const FX_DESK_DEGRADED_TTL_MS = 4 * 1000;

  app.get('/api/forex/desk-snapshot', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (cachedFxDeskPayload && !force) {
      const ttl = cachedFxDeskPayload.hasBilateral ? FX_DESK_CACHE_TTL_MS : FX_DESK_DEGRADED_TTL_MS;
      if (Date.now() - cachedFxDeskPayload.ts < ttl) {
        res.json(cachedFxDeskPayload.data);
        return;
      }
    }

    const fxList =
      'fx_susdcnh,fx_susdcny,fx_seurcny,fx_sgbpcny,fx_sjpycny,fx_shkdcny,fx_saudcny,fx_scadcny,fx_schfcny,fx_ssgdcny';
    const fetchSinaFxOnce = async (url: string): Promise<string> => {
      try {
        const resp = await fetch(url, {
          headers: {
            Referer: 'https://finance.sina.com.cn',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: '*/*',
          },
          signal: AbortSignal.timeout(5200),
        });
        if (!resp.ok) return '';
        const buf = await resp.arrayBuffer();
        return new TextDecoder('gb18030', { fatal: false }).decode(buf);
      } catch {
        return '';
      }
    };

    const fetchSinaFx = async (): Promise<string> => {
      const first = await fetchSinaFxOnce(`https://hq.sinajs.cn/list=${fxList}`);
      if (first.includes('fx_susdcnh=') && first.includes('fx_susdcny=')) {
        return first;
      }
      const second = await fetchSinaFxOnce(`https://hq.sinajs.cn/rn=${Date.now()}/list=${fxList}`);
      return second.length >= first.length ? second : first;
    };

    const fetchYahooSpot = async (symbol: 'CNH=X' | 'CNY=X'): Promise<number | null> => {
      try {
        const resp = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=5m&range=1d`,
          {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(4000),
          }
        );
        if (!resp.ok) return null;
        const json = (await resp.json()) as {
          chart?: { result?: Array<{ meta?: { regularMarketPrice?: unknown } }> };
        };
        const raw = Number(json?.chart?.result?.[0]?.meta?.regularMarketPrice);
        return Number.isFinite(raw) && raw > 4 && raw < 12 ? raw : null;
      } catch {
        return null;
      }
    };

    const [sinaTextInitial, cfetsRes, bocRes, erApiRes] = await Promise.all([
      fetchSinaFx(),
      fetchJsonSafe('https://www.chinamoney.com.cn/ags/ms/cm-u-bk-ccpr/CcprHisNew', 5500),
      fetchTextBufferAware('https://www.boc.cn/sourcedb/whpj/', 6000),
      fetchJsonSafe('https://open.er-api.com/v6/latest/CNY', 5500),
    ]);

    let sinaText = sinaTextInitial;
    let yahooUsdcnh: number | null = null;
    let yahooUsdcny: number | null = null;

    const hasUsdcnhInSina = /hq_str_fx_susdcnh\s*=\s*"[^"]*\d/i.test(sinaText);
    const hasUsdcnyInSina = /hq_str_fx_susdcny\s*=\s*"[^"]*\d/i.test(sinaText);

    if (!hasUsdcnhInSina || !hasUsdcnyInSina) {
      const [yCnh, yCny] = await Promise.all([
        !hasUsdcnhInSina ? fetchYahooSpot('CNH=X') : Promise.resolve(null),
        !hasUsdcnyInSina ? fetchYahooSpot('CNY=X') : Promise.resolve(null),
      ]);
      yahooUsdcnh = yCnh;
      yahooUsdcny = yCny;
      const d = new Date().toISOString().slice(0, 10);
      const t = new Date().toISOString().slice(11, 19);
      if (!hasUsdcnhInSina && yahooUsdcnh !== null) {
        sinaText += `\nvar hq_str_fx_susdcnh="${t},${yahooUsdcnh.toFixed(4)},${yahooUsdcnh.toFixed(4)},${yahooUsdcnh.toFixed(4)},0,0,0,0,${yahooUsdcnh.toFixed(4)},USD/CNH,0,0,0,0,0,0,0,${d}";`;
      }
      if (!hasUsdcnyInSina && yahooUsdcny !== null) {
        sinaText += `\nvar hq_str_fx_susdcny="${t},${yahooUsdcny.toFixed(4)},${yahooUsdcny.toFixed(4)},${yahooUsdcny.toFixed(4)},0,0,0,0,${yahooUsdcny.toFixed(4)},USD/CNY,0,0,0,0,0,0,0,${d}";`;
      }
    }

    const hasBilateral =
      /hq_str_fx_susdcnh\s*=\s*"[^"]*\d/i.test(sinaText) &&
      /hq_str_fx_susdcny\s*=\s*"[^"]*\d/i.test(sinaText);

    const payload = {
      sinaText,
      cfetsJson: cfetsRes.ok ? cfetsRes.data : null,
      bocHtml: bocRes.ok ? bocRes.text : '',
      erApiJson: erApiRes.ok ? erApiRes.data : null,
      yahooUsdcnh,
      yahooUsdcny,
      fetchedAt: Date.now(),
    };

    if (sinaText || cfetsRes.ok || bocRes.ok || erApiRes.ok) {
      cachedFxDeskPayload = { ts: Date.now(), hasBilateral, data: payload };
    }
    res.json(payload);
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Sina Metal & FX Live Quote Route (Referer Protected)
  // -------------------------------------------------------------------------
  const SINA_METAL_LIVE_URL =
    'https://hq.sinajs.cn/list=fx_susdcnh,nf_AU0,nf_AG0,nf_CU0,nf_AL0,nf_ZN0,nf_NI0,nf_SN0,nf_LC0,nf_SI0,hf_GC,hf_SI,hf_XPT,hf_HG,hf_CAD,hf_AHD,hf_ZSD,hf_NID,hf_SND';
  const TENCENT_GFEX_METAL_URL = 'https://qt.gtimg.cn/q=r_LC0,r_SI0';
  let cachedMetalLivePayload: {
    ts: number;
    data: { ok: boolean; sinaText: string; tencentText: string; fetchedAt: number };
  } | null = null;
  const METAL_LIVE_CACHE_TTL_MS = 20 * 1000;

  app.get('/api/metal/live', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const force = req.query.force === '1';
    if (!force && cachedMetalLivePayload && Date.now() - cachedMetalLivePayload.ts < METAL_LIVE_CACHE_TTL_MS) {
      res.json(cachedMetalLivePayload.data);
      return;
    }
    try {
      const [sinaRes, tencentRes] = await Promise.allSettled([
        fetch(SINA_METAL_LIVE_URL, {
          headers: {
            Referer: 'https://finance.sina.com.cn',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: '*/*',
          },
          signal: AbortSignal.timeout(8000),
        }),
        fetch(TENCENT_GFEX_METAL_URL, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: '*/*',
          },
          signal: AbortSignal.timeout(6500),
        }),
      ]);

      let sinaText = '';
      if (sinaRes.status === 'fulfilled' && sinaRes.value.ok) {
        const buf = await sinaRes.value.arrayBuffer();
        sinaText = new TextDecoder('gb18030', { fatal: false }).decode(buf);
      }
      let tencentText = '';
      if (tencentRes.status === 'fulfilled' && tencentRes.value.ok) {
        const buf = await tencentRes.value.arrayBuffer();
        tencentText = new TextDecoder('gb18030', { fatal: false }).decode(buf);
      }

      if (!sinaText.trim() && !tencentText.trim()) {
        if (cachedMetalLivePayload) {
          res.json(cachedMetalLivePayload.data);
          return;
        }
        res.status(502).json({ ok: false, sinaText: '', tencentText: '', fetchedAt: Date.now() });
        return;
      }

      const payload = {
        ok: Boolean(sinaText.trim() || tencentText.trim()),
        sinaText,
        tencentText,
        fetchedAt: Date.now(),
      };
      if (payload.ok) {
        cachedMetalLivePayload = { ts: Date.now(), data: payload };
      }
      res.json(payload);
    } catch {
      if (cachedMetalLivePayload) {
        res.json(cachedMetalLivePayload.data);
        return;
      }
      res.status(502).json({ ok: false, sinaText: '', tencentText: '', fetchedAt: Date.now() });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted Energy Chain Live Quote & Yahoo Chart Routes
  // -------------------------------------------------------------------------
  app.get('/api/energy/live', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawSina = typeof req.query.sina === 'string' ? req.query.sina : '';
    const rawTencent = typeof req.query.tencent === 'string' ? req.query.tencent : '';

    const sanitizeCodes = (raw: string, pattern: RegExp): string[] =>
      raw
        .split(',')
        .map((c) => c.trim())
        .filter((c) => pattern.test(c))
        .slice(0, 60);

    const sinaCodes = sanitizeCodes(rawSina, /^(hf_[A-Z0-9_]+|nf_[A-Z0-9_]+|gb_[a-z0-9_.]+|(sh|sz)\d{6})$/i);
    const tencentCodes = sanitizeCodes(rawTencent, /^(r_[A-Z0-9_]+|(sh|sz)\d{6})$/i);

    if (sinaCodes.length === 0 && tencentCodes.length === 0) {
      res.status(400).json({ ok: false, sinaText: '', tencentText: '' });
      return;
    }

    const fetchDecoded = async (url: string, referer?: string): Promise<string> => {
      try {
        const resp = await fetch(url, {
          headers: {
            ...(referer ? { Referer: referer } : {}),
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: '*/*',
          },
          signal: AbortSignal.timeout(7000),
        });
        if (!resp.ok) return '';
        const buf = await resp.arrayBuffer();
        return new TextDecoder('gb18030', { fatal: false }).decode(buf);
      } catch {
        return '';
      }
    };

    const [sinaText, tencentText] = await Promise.all([
      sinaCodes.length > 0
        ? fetchDecoded(`https://hq.sinajs.cn/rn=${Date.now()}/list=${sinaCodes.join(',')}`, 'https://finance.sina.com.cn/')
        : Promise.resolve(''),
      tencentCodes.length > 0
        ? fetchDecoded(`https://qt.gtimg.cn/q=${tencentCodes.join(',')}`)
        : Promise.resolve(''),
    ]);

    res.json({
      ok: Boolean(sinaText.trim() || tencentText.trim()),
      sinaText,
      tencentText,
      fetchedAt: Date.now(),
    });
  });

  app.get('/api/yahoo/chart/:symbol', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const symbol = typeof req.params.symbol === 'string' ? req.params.symbol.trim() : '';
    if (!/^[A-Za-z0-9.=^-]{1,24}$/.test(symbol)) {
      res.status(400).json({ error: 'Invalid symbol' });
      return;
    }
    try {
      const upstream = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=15m&range=1d`,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (!upstream.ok) {
        res.status(502).json({ error: `Yahoo HTTP ${upstream.status}` });
        return;
      }
      const data = await upstream.json();
      res.json(data);
    } catch {
      res.status(502).json({ error: 'Yahoo chart unavailable' });
    }
  });

  // -------------------------------------------------------------------------
  // Strictly Allowlisted 12306 & Civil Aviation Web Preview Proxy Routes
  // -------------------------------------------------------------------------
  let cached12306Init: { ts: number; queryPath: string; cookieHeader: string } | null = null;
  const cached12306Routes = new Map<string, { ts: number; data: unknown }>();
  const TRAVEL_12306_INIT_TTL_MS = 2 * 60 * 1000;
  const TRAVEL_12306_ROUTE_TTL_MS = 30 * 1000;

  app.get('/api/travel/12306', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const fromCode = typeof req.query.from === 'string' ? req.query.from.trim().toUpperCase() : '';
    const toCode = typeof req.query.to === 'string' ? req.query.to.trim().toUpperCase() : '';
    const travelDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const force = req.query.force === '1';

    if (!/^[A-Z]{3}$/.test(fromCode) || !/^[A-Z]{3}$/.test(toCode) || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) {
      res.status(400).json({ ok: false, error: 'Invalid station code or date format' });
      return;
    }

    const routeKey = `${fromCode}:${toCode}:${travelDate}`;
    const routeHit = cached12306Routes.get(routeKey);
    if (!force && routeHit && Date.now() - routeHit.ts < TRAVEL_12306_ROUTE_TTL_MS) {
      res.json({ ok: true, data: routeHit.data });
      return;
    }

    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    let queryPath = 'leftTicket/queryG';
    let cookieHeader = '';

    if (
      !force &&
      cached12306Init &&
      Date.now() - cached12306Init.ts < TRAVEL_12306_INIT_TTL_MS &&
      cached12306Init.cookieHeader
    ) {
      queryPath = cached12306Init.queryPath;
      cookieHeader = cached12306Init.cookieHeader;
    } else {
      try {
        const initRes = await fetch('https://kyfw.12306.cn/otn/leftTicket/init?linktypeid=dc', {
          headers: {
            'User-Agent': ua,
            Referer: 'https://kyfw.12306.cn/otn/index/index.html',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9',
          },
          signal: AbortSignal.timeout(4500),
        });
        if (initRes.ok) {
          const html = await initRes.text();
          const m = html.match(/var\s+CLeftTicketUrl\s*=\s*'([^']+)'/);
          if (m && /^leftTicket\/query[A-Z]?$/i.test(m[1])) {
            queryPath = m[1];
          }
        }
        const getSetCookie = (initRes.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
        const cookieArr = typeof getSetCookie === 'function' ? getSetCookie.call(initRes.headers) : [];
        if (Array.isArray(cookieArr) && cookieArr.length > 0) {
          cookieHeader = cookieArr.map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');
        } else {
          const rawCookie = initRes.headers.get('set-cookie');
          if (rawCookie) {
            cookieHeader = rawCookie
              .split(/,(?=\s*[^;=]+=)/)
              .map((seg) => seg.split(';')[0].trim())
              .filter(Boolean)
              .join('; ');
          }
        }
        if (cookieHeader || queryPath) {
          cached12306Init = { ts: Date.now(), queryPath, cookieHeader };
        }
      } catch {
        // Proceed with fallback query paths
      }
    }

    const candidatePaths = Array.from(
      new Set([queryPath, 'leftTicket/queryG', 'leftTicket/queryZ', 'leftTicket/queryA', 'leftTicket/query'])
    );

    for (const candidate of candidatePaths) {
      if (!/^leftTicket\/query[A-Z]?$/i.test(candidate)) continue;
      try {
        const qs = new URLSearchParams({
          'leftTicketDTO.train_date': travelDate,
          'leftTicketDTO.from_station': fromCode,
          'leftTicketDTO.to_station': toCode,
          purpose_codes: 'ADULT',
        });
        const headers: Record<string, string> = {
          'User-Agent': ua,
          Referer: 'https://kyfw.12306.cn/otn/leftTicket/init',
          'X-Requested-With': 'XMLHttpRequest',
          'Accept-Language': 'zh-CN,zh;q=0.9',
          Accept: 'application/json, text/javascript, */*; q=0.01',
        };
        if (cookieHeader) headers.Cookie = cookieHeader;

        const qRes = await fetch(`https://kyfw.12306.cn/otn/${candidate}?${qs.toString()}`, {
          headers,
          signal: AbortSignal.timeout(4800),
        });
        if (!qRes.ok) continue;
        const json = (await qRes.json()) as {
          status?: boolean;
          data?: { result?: unknown[]; map?: Record<string, string> };
        };
        if (json?.status && Array.isArray(json.data?.result) && json.data.result.length > 0) {
          if (cached12306Routes.size >= 40) {
            const oldestKey = cached12306Routes.keys().next().value;
            if (oldestKey) cached12306Routes.delete(oldestKey);
          }
          cached12306Routes.set(routeKey, { ts: Date.now(), data: json.data });
          res.json({ ok: true, data: json.data });
          return;
        }
      } catch {
        // Try next candidate
      }
    }

    if (routeHit) {
      res.json({ ok: true, data: routeHit.data });
      return;
    }
    res.json({ ok: false, data: null, error: '12306 upstream unavailable' });
  });

  app.get('/api/travel/flights', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const fromIata = typeof req.query.from === 'string' ? req.query.from.trim().toUpperCase() : '';
    const toIata = typeof req.query.to === 'string' ? req.query.to.trim().toUpperCase() : '';
    const travelDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';

    if (!/^[A-Z]{3}$/.test(fromIata) || !/^[A-Z]{3}$/.test(toIata) || !/^\d{4}-\d{2}-\d{2}$/.test(travelDate)) {
      res.status(400).json({ ok: false, flights: [], error: 'Invalid IATA or date' });
      return;
    }

    // Read-only fallback hook when no unauthenticated public schedule feed returns live flights
    res.json({ ok: false, flights: [] });
  });

  if (!IS_PROD) {
    type ViteDevServer = import('vite').ViteDevServer;
    let viteInstance: ViteDevServer | null = null;
    const vitePromise: Promise<ViteDevServer> = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
            ws: false,
          },
          appType: 'custom',
        })
      )
      .then((vite) => {
        viteInstance = vite;
        return vite;
      })
      .catch((err) => {
        console.error('Failed to initialize Vite dev server:', err);
        throw err;
      });

    app.use(async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const vite = viteInstance ?? (await vitePromise);
        vite.middlewares(req, res, (err?: unknown) => {
          if (err) {
            next(err);
            return;
          }
          next();
        });
      } catch (err) {
        next(err);
      }
    });

    app.use(async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const vite = viteInstance ?? (await vitePromise);
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res
          .status(200)
          .set({ 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          .end(template);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
  httpServer.on('error', (err) => {
    console.error(`Server failed to listen on ${HOST}:${PORT}:`, err);
    process.exitCode = 1;
  });
}

startServer();
