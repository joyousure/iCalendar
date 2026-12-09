import { fetchText } from './http';
import { cleanArticleHtml } from './parser';
import { ChannelStatus, CollectResult, OpinionArticle, SingleArticleResult } from './types';

const CACHE_KEY = 'opinions_cache_v1';
const ARTICLE_CACHE_PREFIX = 'opinion_article_';

interface SourceConfig {
  url: string;
  id: string;
  name: string;
  column: string;
  author: string;
  includeRegex: RegExp;
  excludeRegex?: RegExp;
}

const HTML_SOURCES: SourceConfig[] = [
  {
    url: 'https://qstheory.cn',
    id: 'qiushi',
    name: '《求是》本刊编辑部',
    column: '本刊编辑部',
    author: '本刊编辑部',
    includeRegex: /dukan|yaowen|c_\d+\.htm/i,
  },
  {
    url: 'https://zjol.com.cn',
    id: 'zjxc',
    name: '浙江宣传',
    column: '浙江宣传',
    author: '浙江宣传',
    includeRegex: /浙江宣传|zjol\.com\.cn.*\/\d+\.html/i,
  },
  {
    url: 'https://zaobao.com',
    id: 'zaobao',
    name: '《联合早报》社论',
    column: '早报社论',
    author: '联合早报社论',
    includeRegex: /zaobao\.com\/forum\/editorial\/story|社论[:：]/i,
    excludeRegex: /\/forum\/editorial\/?$/,
  },
  {
    url: 'https://lifeweek.com.cn',
    id: 'lifeweek',
    name: '《三联生活周刊》专栏',
    column: '卷首语 · 专栏',
    author: '三联生活周刊',
    includeRegex: /lifeweek\.com\.cn\/article\/\d+/i,
  },
  {
    url: 'https://news.cn',
    id: 'liaowang',
    name: '《瞭望》瞭望评',
    column: '瞭望评',
    author: '瞭望周刊社',
    includeRegex: /lw\.news\.cn.*\/c\.htm|lw\.xinhuanet\.com|瞭望评/i,
  },
];

function detectSourceMeta(url: string): { id: string; author: string } {
  if (url.includes('lifeweek.com.cn')) return { id: 'lifeweek', author: '三联生活周刊' };
  if (url.includes('zaobao.com')) return { id: 'zaobao', author: '联合早报社论' };
  if (url.includes('yicai.com')) return { id: 'yicai', author: '第一财经' };
  if (url.includes('zjol.com.cn')) return { id: 'zjxc', author: '浙江宣传' };
  if (url.includes('news.cn') || url.includes('xinhuanet.com')) {
    return { id: 'liaowang', author: '瞭望周刊社' };
  }
  return { id: 'qiushi', author: '《求是》本刊编辑部' };
}

async function scanHtmlSource(
  cfg: SourceConfig,
  now: number,
  today: string
): Promise<{ status: ChannelStatus; articles: OpinionArticle[] }> {
  const start = Date.now();
  try {
    const html = await fetchText(cfg.url);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const seen = new Set<string>();
    const articles: OpinionArticle[] = [];

    doc.querySelectorAll('a[href]').forEach((a) => {
      if (articles.length >= 10) return;
      const href = a.getAttribute('href') || '';
      const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
      let fullUrl = '';
      try {
        fullUrl = new URL(href, cfg.url).href;
      } catch {
        return;
      }

      if (
        fullUrl &&
        (!cfg.excludeRegex || !cfg.excludeRegex.test(fullUrl)) &&
        cfg.includeRegex.test(`${fullUrl} ${text}`) &&
        text.length > 8 &&
        !seen.has(fullUrl)
      ) {
        seen.add(fullUrl);
        const cleanTitle = text.replace(/^(?:【?瞭望评】?|社论[:：])\s*/, '');
        articles.push({
          id: `${cfg.id}-${articles.length}-${now}`,
          sourceId: cfg.id,
          sourceName: cfg.name,
          column: cfg.column,
          author: cfg.author,
          title: cleanTitle,
          publishedAt: today,
          issueLabel: `${today} ${cfg.column}`,
          tier: 'live_cache',
          summary: cleanTitle,
          paragraphs: [],
          keyTakeaways: [],
          sourceUrl: fullUrl,
          method: 'selector',
          cachedAt: now,
        });
      }
    });

    return {
      status: {
        sourceId: cfg.id,
        sourceName: cfg.name,
        ok: articles.length > 0,
        fetchedCount: articles.length,
        latencyMs: Date.now() - start,
      },
      articles,
    };
  } catch {
    return {
      status: {
        sourceId: cfg.id,
        sourceName: cfg.name,
        ok: false,
        fetchedCount: 0,
        latencyMs: Date.now() - start,
      },
      articles: [],
    };
  }
}

async function fetchYicaiArticles(
  now: number,
  today: string
): Promise<{ status: ChannelStatus; articles: OpinionArticle[] }> {
  const start = Date.now();
  try {
    // 修正：请求一财移动端公开 JSON 列表接口
    const raw = await fetchText(
      'https://yicai.com',
      'application/json'
    );
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : parsed?.data || [];

    const mapped = rows.map((r: Record<string, string>) => {
      const id = String(r.NewsID || r.newsid || '');
      const rawUrl = r.url || `/news/${id}.html`;
      return {
        id,
        title: r.NewsTitle || r.newstitle || '',
        notes: r.NewsNotes || r.newsnotes || '',
        author: r.Author || r.creatername || '第一财经',
        pubDate: (r.CreateDate || '').slice(0, 10) || today,
        url: rawUrl.startsWith('http') ? rawUrl : `https://yicai.com${rawUrl}`,
      };
    });

    const filtered = mapped.filter((r: { title: string; notes: string }) =>
      /编者按|社论|评论|一财社论/.test(`${r.title}${r.notes}`)
    );
    const targetList = (filtered.length > 0 ? filtered : mapped).slice(0, 10);

    if (targetList.length > 0) {
      const articles: OpinionArticle[] = targetList.map(
        (r: {
          id: string;
          title: string;
          notes: string;
          author: string;
          pubDate: string;
          url: string;
        }) => ({
          id: `yc-${r.id}`,
          sourceId: 'yicai',
          sourceName: '《第一财经》',
          column: '编者按 · 评论',
          author: r.author,
          title: r.title,
          publishedAt: r.pubDate,
          issueLabel: `${r.pubDate} 第一财经`,
          tier: 'live_cache',
          summary: r.notes || r.title,
          paragraphs: r.notes ? [r.notes] : [],
          keyTakeaways: r.notes ? [r.notes] : [],
          sourceUrl: r.url,
          method: 'api',
          cachedAt: now,
        })
      );

      return {
        status: {
          sourceId: 'yicai',
          sourceName: '《第一财经》评论',
          ok: true,
          fetchedCount: articles.length,
          latencyMs: Date.now() - start,
        },
        articles,
      };
    }
  } catch {
    // JSON 接口不可用时走下方 HTML 兜底扫描
  }

  return scanHtmlSource(
    {
      url: 'https://yicai.com',
      id: 'yicai',
      name: '《第一财经》评论',
      column: '编者按 · 评论',
      author: '第一财经',
      includeRegex: /yicai\.com\/news\/\d+\.html/i,
    },
    now,
    today
  );
}

export async function fetchSingleArticle(url: string): Promise<SingleArticleResult> {
  try {
    const cached = sessionStorage.getItem(ARTICLE_CACHE_PREFIX + url);
    if (cached) return JSON.parse(cached);
  } catch {
    // 忽略 storage 异常
  }

  const html = await fetchText(url);
  const meta = detectSourceMeta(url);
  let result = cleanArticleHtml(html, url, meta.id, meta.author);

  if (meta.id === 'lifeweek') {
    const authorMatch = html.match(/"aritcleAuthors"\s*:\s*"([^"]+)"/);
    if (authorMatch) result.author = authorMatch[1];
  } else if (meta.id === 'zaobao') {
    const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch && result.paragraphs.length < 3) {
      try {
        const bodyMatch = JSON.stringify(JSON.parse(nextDataMatch[1])).match(
          /"content":"([^"]{200,})"/
        );
        if (bodyMatch) {
          const fallback = cleanArticleHtml(
            JSON.parse(`"${bodyMatch[1]}"`),
            url,
            'zaobao',
            '联合早报社论'
          );
          if (fallback.paragraphs.length > result.paragraphs.length) {
            result = fallback;
          }
        }
      } catch {
        // 忽略 JSON 解析异常
      }
    }
  }

  if (result.ok) {
    try {
      sessionStorage.setItem(ARTICLE_CACHE_PREFIX + url, JSON.stringify(result));
    } catch {
      // 忽略超出配额异常
    }
  }

  return result;
}

export async function collectAllOpinions(filterSourceId?: string): Promise<CollectResult> {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);

  const targetHtmlSources = filterSourceId
    ? HTML_SOURCES.filter((s) => s.id === filterSourceId)
    : HTML_SOURCES;

  const tasks: Promise<{ status: ChannelStatus; articles: OpinionArticle[] }>[] =
    targetHtmlSources.map((cfg) => scanHtmlSource(cfg, now, today));

  if (!filterSourceId || filterSourceId === 'yicai') {
    tasks.push(fetchYicaiArticles(now, today));
  }

  const settled = await Promise.allSettled(tasks);
  const allArticles: OpinionArticle[] = [];
  const channelStatuses: ChannelStatus[] = [];

  settled.forEach((res) => {
    if (res.status === 'fulfilled') {
      channelStatuses.push(res.value.status);
      allArticles.push(...res.value.articles);
    }
  });

  const result: CollectResult = {
    ok: allArticles.length > 0,
    syncedAt: now,
    articles: allArticles,
    channelStatuses,
  };

  // 仅在全量抓取且有数据时写入全局缓存，防止单频道覆盖全量缓存
  if (!filterSourceId && allArticles.length > 0) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(result));
    } catch {
      // 忽略 storage 异常
    }
  }

  return result;
}

export function getCachedOpinions(filterSourceId?: string): CollectResult | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cached: CollectResult = JSON.parse(raw);
    if (filterSourceId) {
      return {
        ...cached,
        articles: cached.articles.filter((a) => a.sourceId === filterSourceId),
      };
    }
    return cached;
  } catch {
    return null;
  }
}
