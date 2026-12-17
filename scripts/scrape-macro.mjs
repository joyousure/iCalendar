import fs from 'node:fs';
import path from 'node:path';

const OUTPUT_PATH = 'public/data/macro.json';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeBuffer(buf, contentType) {
  const headLen = Math.min(buf.length, 2048);
  let headAscii = '';
  for (let i = 0; i < headLen; i += 1) {
    const b = buf[i];
    headAscii += b >= 32 && b < 127 ? String.fromCharCode(b) : ' ';
  }
  const m = `${String(contentType || '')} ${headAscii}`.match(/charset=["']?\s*([a-z0-9_-]+)/i);
  const declared = m?.[1]?.toLowerCase() || '';
  const enc = declared === 'gbk' || declared === 'gb2312' || declared === 'gb18030' ? 'gb18030' : 'utf-8';
  try {
    return new TextDecoder(enc, { fatal: false }).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

function decodeHtmlEntities(raw) {
  return String(raw || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchText(url, referer, timeoutMs = 10000) {
  const headers = {
    'User-Agent': UA,
    Accept: 'application/json,text/csv,application/xml,text/plain,*/*',
  };
  if (referer) headers.Referer = referer;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return decodeBuffer(buf, res.headers.get('content-type'));
}

async function fetchJsonSafe(url, referer, timeoutMs = 10000) {
  const text = await fetchText(url, referer, timeoutMs);
  return JSON.parse(text);
}

function formatYmdFromDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toFiniteNumber(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const cleaned = typeof raw === 'string' ? raw.replace(/[,%\s]/g, '') : raw;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function toMonthlyKey(rawDate) {
  const s = String(rawDate || '').trim();
  const m = s.match(/(\d{4})[-/.年](\d{1,2})/);
  if (!m) return null;
  const yyyy = m[1];
  const mm = m[2].padStart(2, '0');
  return `${yyyy}-${mm}`;
}

function parseFredCsv(csvText) {
  const lines = String(csvText || '').trim().split(/\r?\n/).slice(1);
  const points = [];
  for (const line of lines) {
    const parts = line.split(',');
    if (parts.length < 2 || parts[1] === '.') continue;
    const period = parts[0].trim().slice(0, 7);
    const value = Number(parts[1].trim());
    if (/^\d{4}-\d{2}$/.test(period) && Number.isFinite(value)) {
      points.push({ period, value });
    }
  }
  return points;
}

function pushSeriesPoint(seriesMap, key, period, value, decimals = 1) {
  if (!period || !/^\d{4}-\d{2}$/.test(period) || value === null || !Number.isFinite(value)) return;
  if (!seriesMap[key]) seriesMap[key] = new Map();
  seriesMap[key].set(period, Number(value.toFixed(decimals)));
}

async function fetchEastmoneyOfficialSeries(seriesMap, sourcesUsed) {
  const jobs = [
    // CPI
    async () => {
      const json = await fetchJsonSafe(
        'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_CPI&columns=REPORT_DATE,NATIONAL_SAME,CITY_SAME,RURAL_SAME&pageSize=36&sortColumns=REPORT_DATE&sortTypes=-1',
        'https://data.eastmoney.com/',
        8000
      );
      const rows = Array.isArray(json?.result?.data) ? json.result.data : [];
      let count = 0;
      for (const r of rows) {
        const pk = toMonthlyKey(r.REPORT_DATE);
        const v = toFiniteNumber(r.NATIONAL_SAME);
        if (pk && v !== null) {
          pushSeriesPoint(seriesMap, 'cpi_row', pk, v, 1);
          pushSeriesPoint(seriesMap, 'cn_cpi_yoy', pk, v, 1);
          count += 1;
        }
      }
      return count > 0;
    },
    // PPI
    async () => {
      const json = await fetchJsonSafe(
        'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_PPI&columns=REPORT_DATE,BASE_SAME&pageSize=36&sortColumns=REPORT_DATE&sortTypes=-1',
        'https://data.eastmoney.com/',
        8000
      );
      const rows = Array.isArray(json?.result?.data) ? json.result.data : [];
      let count = 0;
      for (const r of rows) {
        const pk = toMonthlyKey(r.REPORT_DATE);
        const v = toFiniteNumber(r.BASE_SAME);
        if (pk && v !== null) {
          pushSeriesPoint(seriesMap, 'ppi_row', pk, v, 1);
          count += 1;
        }
      }
      return count > 0;
    },
    // PMI
    async () => {
      const json = await fetchJsonSafe(
        'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_PMI&columns=REPORT_DATE,MAKE_INDEX,NMAKE_INDEX&pageSize=36&sortColumns=REPORT_DATE&sortTypes=-1',
        'https://data.eastmoney.com/',
        8000
      );
      const rows = Array.isArray(json?.result?.data) ? json.result.data : [];
      let count = 0;
      for (const r of rows) {
        const pk = toMonthlyKey(r.REPORT_DATE);
        const v = toFiniteNumber(r.MAKE_INDEX);
        if (pk && v !== null) {
          pushSeriesPoint(seriesMap, 'mfg_pmi', pk, v, 1);
          count += 1;
        }
      }
      return count > 0;
    },
    // Industrial Value-Added
    async () => {
      const json = await fetchJsonSafe(
        'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_INDUS_GROW&columns=REPORT_DATE,BASE_SAME&pageSize=36&sortColumns=REPORT_DATE&sortTypes=-1',
        'https://data.eastmoney.com/',
        8000
      );
      const rows = Array.isArray(json?.result?.data) ? json.result.data : [];
      let count = 0;
      for (const r of rows) {
        const pk = toMonthlyKey(r.REPORT_DATE);
        const v = toFiniteNumber(r.BASE_SAME);
        if (pk && v !== null) {
          pushSeriesPoint(seriesMap, 'ind_va', pk, v, 1);
          count += 1;
        }
      }
      return count > 0;
    },
    // Retail Sales
    async () => {
      const json = await fetchJsonSafe(
        'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_TOTAL_RETAIL&columns=REPORT_DATE,RETAIL_TOTAL_SAME&pageSize=36&sortColumns=REPORT_DATE&sortTypes=-1',
        'https://data.eastmoney.com/',
        8000
      );
      const rows = Array.isArray(json?.result?.data) ? json.result.data : [];
      let count = 0;
      for (const r of rows) {
        const pk = toMonthlyKey(r.REPORT_DATE);
        const v = toFiniteNumber(r.RETAIL_TOTAL_SAME);
        if (pk && v !== null) {
          pushSeriesPoint(seriesMap, 'retail_sales', pk, v, 1);
          count += 1;
        }
      }
      return count > 0;
    },
    // Customs Exports & Imports YoY
    async () => {
      const json = await fetchJsonSafe(
        'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_CUSTOMS&columns=REPORT_DATE,EXIT_BASE_SAME,IMPORT_BASE_SAME&pageSize=36&sortColumns=REPORT_DATE&sortTypes=-1',
        'https://data.eastmoney.com/',
        8000
      );
      const rows = Array.isArray(json?.result?.data) ? json.result.data : [];
      let count = 0;
      for (const r of rows) {
        const pk = toMonthlyKey(r.REPORT_DATE);
        const ex = toFiniteNumber(r.EXIT_BASE_SAME);
        const im = toFiniteNumber(r.IMPORT_BASE_SAME);
        if (pk && ex !== null && ex >= -65 && ex <= 180) {
          pushSeriesPoint(seriesMap, 'exports', pk, ex, 1);
          count += 1;
        }
        if (pk && im !== null && im >= -65 && im <= 180) {
          pushSeriesPoint(seriesMap, 'imports', pk, im, 1);
          count += 1;
        }
      }
      return count > 0;
    },
    // Money Supply M1 / M2
    async () => {
      const json = await fetchJsonSafe(
        'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ECONOMY_CURRENCY_SUPPLY&columns=REPORT_DATE,CURRENCY_SAME,FREE_CURRENCY_SAME&pageSize=36&sortColumns=REPORT_DATE&sortTypes=-1',
        'https://data.eastmoney.com/',
        8000
      );
      const rows = Array.isArray(json?.result?.data) ? json.result.data : [];
      let count = 0;
      for (const r of rows) {
        const pk = toMonthlyKey(r.REPORT_DATE);
        const m1 = toFiniteNumber(r.CURRENCY_SAME);
        const m2 = toFiniteNumber(r.FREE_CURRENCY_SAME);
        if (pk && m1 !== null) {
          pushSeriesPoint(seriesMap, 'm1_row', pk, m1, 1);
          pushSeriesPoint(seriesMap, 'cn_m1_yoy', pk, m1, 1);
          count += 1;
        }
        if (pk && m2 !== null) {
          pushSeriesPoint(seriesMap, 'cn_m2_yoy', pk, m2, 1);
          count += 1;
        }
      }
      return count > 0;
    },
    // Treasury Yields (10Y / 1Y via latest daily closing per month)
    async () => {
      const json = await fetchJsonSafe(
        'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_WEB_TREASURYYIELD&columns=SOLAR_DATE,EMM00166466,EMM00166462,EMG00001310&pageSize=260&sortColumns=SOLAR_DATE&sortTypes=-1',
        'https://data.eastmoney.com/',
        8000
      );
      const rows = Array.isArray(json?.result?.data) ? json.result.data : [];
      // Reverse chronological -> iterate ascending so latest day of month wins
      let count = 0;
      for (const r of [...rows].reverse()) {
        const pk = toMonthlyKey(r.SOLAR_DATE);
        const y10 = toFiniteNumber(r.EMM00166466);
        const y1 = toFiniteNumber(r.EMM00166462);
        if (pk && y10 !== null && y10 > 0) {
          pushSeriesPoint(seriesMap, 'cn10y_row', pk, y10, 2);
          pushSeriesPoint(seriesMap, 'cn_10y_yield', pk, y10, 2);
          count += 1;
        }
        if (pk && y1 !== null && y1 > 0) {
          pushSeriesPoint(seriesMap, 'cn1y_row', pk, y1, 2);
          pushSeriesPoint(seriesMap, 'cn_1y_yield', pk, y1, 2);
          count += 1;
        }
      }
      return count > 0;
    },
  ];

  const settled = await Promise.allSettled(jobs.map((fn) => fn()));
  if (settled.some((r) => r.status === 'fulfilled' && r.value)) {
    sourcesUsed.add('Eastmoney/NBS');
  }
}

async function fetchFredSeries(seriesMap, sourcesUsed) {
  const fredSeries = [
    ['cn_cpi_yoy', 'CPALTT01CNM659N'],
    ['cn_m2_yoy', 'MYAGM2CNM189S'],
    ['cn_10y_yield', 'IRLTLT01CNM156N'],
    ['cn_export_val', 'XTEXVA01CNM667S'],
    ['cn_import_val', 'XTIMVA01CNM667S'],
  ];

  const settled = await Promise.allSettled(
    fredSeries.map(async ([key, fredId]) => {
      const csv = await fetchText(
        `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(fredId)}`,
        'https://fred.stlouisfed.org/',
        9000
      );
      const parsed = parseFredCsv(csv);
      if (parsed.length > 0) {
        for (const pt of parsed.slice(-24)) {
          // Only seed FRED when official Eastmoney hasn't already provided that period
          if (!seriesMap[key]?.has(pt.period)) {
            pushSeriesPoint(seriesMap, key, pt.period, pt.value, 2);
          }
        }
        return true;
      }
      return false;
    })
  );

  if (settled.some((r) => r.status === 'fulfilled' && r.value)) {
    sourcesUsed.add('FRED/OECD');
  }
}

async function fetchYicaiHeadlines(headlines, sourcesUsed) {
  try {
    const raw = await fetchJsonSafe(
      'https://www.yicai.com/api/ajax/getlatest?page=1&pagesize=25',
      'https://www.yicai.com/',
      8000
    );
    if (!Array.isArray(raw)) return;
    const cleaned = raw
      .map((item) => {
        const title = decodeHtmlEntities(item?.NewsTitle || item?.Title || '');
        const notes = decodeHtmlEntities(item?.NewsNotes || '');
        const dateRaw = String(item?.CreateDate || item?.ShowTime || '').trim();
        const parsedDate = dateRaw ? new Date(dateRaw.replace(' ', 'T')) : null;
        const pubDate =
          parsedDate && !Number.isNaN(parsedDate.getTime())
            ? formatYmdFromDate(parsedDate)
            : formatYmdFromDate(new Date());
        return { title, notes, pubDate };
      })
      .filter((x) => x.title.length >= 6);

    const macroFocused = cleaned.filter((x) =>
      /宏观|CPI|PPI|PMI|社零|社融|央行|LPR|利率|GDP|国债|外汇|贸易|进出口|就业|失业|美联储|通胀|消费|投资/i.test(
        `${x.title} ${x.notes}`
      )
    );
    const chosen = (macroFocused.length >= 3 ? macroFocused : cleaned).slice(0, 6);
    for (const item of chosen) {
      headlines.push({
        media: '第一财经 Yicai',
        title: item.title,
        pubDate: item.pubDate,
      });
    }
    if (chosen.length > 0) {
      sourcesUsed.add('第一财经 Yicai');
    }
  } catch {}
}

async function fetchRssHeadlines(headlines, sourcesUsed) {
  const rssList = [
    ['WSJ Markets', 'https://feeds.a.dj.com/rss/RSSMarketsMain.xml', 'https://www.wsj.com/'],
    ['WSJ Economy', 'https://feeds.a.dj.com/rss/WSJcomUSBusiness.xml', 'https://www.wsj.com/'],
    ['WSJ World', 'https://feeds.a.dj.com/rss/RSSWorldNews.xml', 'https://www.wsj.com/'],
    ['Federal Reserve', 'https://www.federalreserve.gov/feeds/press_all.xml', 'https://www.federalreserve.gov/'],
    ['BIS', 'https://www.bis.org/doclist/rss_all_categories.rss', 'https://www.bis.org/'],
    ['CNBC Economy', 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', 'https://www.cnbc.com/'],
    ['Google Business', 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en', 'https://news.google.com/'],
  ];

  await Promise.allSettled(
    rssList.map(async ([mediaName, rssUrl, referer]) => {
      try {
        const xml = await fetchText(rssUrl, referer, 8500);
        const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
        let m;
        let count = 0;
        while ((m = itemRe.exec(xml)) && count < 4) {
          const titleMatch = m[1].match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
          const dateMatch = m[1].match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);
          const rawTitle = decodeHtmlEntities(titleMatch ? titleMatch[1] : '');
          if (rawTitle) {
            count += 1;
            const parsedDate = dateMatch ? new Date(dateMatch[1]) : null;
            const pubDate =
              parsedDate && !Number.isNaN(parsedDate.getTime())
                ? formatYmdFromDate(parsedDate)
                : formatYmdFromDate(new Date());
            headlines.push({
              media: mediaName,
              title: rawTitle,
              pubDate,
            });
          }
        }
        if (count > 0) sourcesUsed.add(mediaName);
      } catch {}
    })
  );
}

async function fetchAllMacroConcurrent() {
  const seriesMap = {};
  const sourcesUsed = new Set();
  const headlines = [];

  await Promise.allSettled([
    fetchEastmoneyOfficialSeries(seriesMap, sourcesUsed),
    fetchFredSeries(seriesMap, sourcesUsed),
    fetchYicaiHeadlines(headlines, sourcesUsed),
    fetchRssHeadlines(headlines, sourcesUsed),
  ]);

  const series = {};
  for (const [key, map] of Object.entries(seriesMap)) {
    const sorted = Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-36)
      .map(([period, value]) => ({ period, value }));
    if (sorted.length > 0) {
      series[key] = sorted;
    }
  }

  return {
    ok: Object.keys(series).length > 0 || headlines.length > 0,
    syncedAt: Date.now(),
    sourcesUsed: Array.from(sourcesUsed),
    series,
    headlines,
  };
}

function mergeFiniteSeries(prevSeries = {}, freshSeries = {}) {
  const merged = {};
  const allKeys = new Set([...Object.keys(prevSeries), ...Object.keys(freshSeries)]);
  for (const key of allKeys) {
    const byPeriod = new Map();
    const ingest = (list) => {
      if (Array.isArray(list)) {
        for (const pt of list) {
          const p = String(pt?.period || '').slice(0, 7);
          const v = Number(pt?.value);
          if (/^\d{4}-\d{2}$/.test(p) && Number.isFinite(v)) {
            byPeriod.set(p, v);
          }
        }
      } else if (list && typeof list === 'object') {
        for (const [p, rawV] of Object.entries(list)) {
          const v = Number(rawV);
          if (/^\d{4}-\d{2}$/.test(p) && Number.isFinite(v)) {
            byPeriod.set(p, v);
          }
        }
      }
    };
    ingest(prevSeries[key]);
    ingest(freshSeries[key]);
    const sorted = Array.from(byPeriod.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-36)
      .map(([period, value]) => ({ period, value }));
    if (sorted.length > 0) {
      merged[key] = sorted;
    }
  }
  return merged;
}

async function main() {
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });

  let prev = { ok: true, series: {}, headlines: [], sourcesUsed: [] };
  try {
    prev = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
  } catch {}

  const fresh = await fetchAllMacroConcurrent();
  const mergedSeries = mergeFiniteSeries(prev.series || {}, fresh.series || {});
  const finalData = {
    ok: true,
    syncedAt: Date.now(),
    sourcesUsed: fresh.sourcesUsed.length > 0 ? fresh.sourcesUsed : (prev.sourcesUsed || []),
    series: mergedSeries,
    headlines: fresh.headlines.length > 0 ? fresh.headlines : (prev.headlines || []),
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(finalData, null, 2));
  console.log(
    `Macro synced to ${OUTPUT_PATH}. Sources:`,
    finalData.sourcesUsed.join(', '),
    'Series:',
    Object.keys(finalData.series).length,
    'Headlines:',
    finalData.headlines.length
  );
}

main().catch((e) => {
  console.error('Macro scrape error:', e);
  process.exitCode = 1;
});