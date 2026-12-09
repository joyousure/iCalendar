import { collectAllOpinions, fetchSingleArticle, getCachedOpinions } from './scraper';

async function handleOpinionsApi(urlStr: string, bodyStr?: string): Promise<unknown> {
  try {
    const parsedUrl = new URL(urlStr, window.location.origin);

    // 1. 单篇文章正文抓取
    if (urlStr.includes('/fetch') || parsedUrl.searchParams.has('url')) {
      let targetUrl = parsedUrl.searchParams.get('url') || '';
      if (!targetUrl && bodyStr) {
        try {
          targetUrl = JSON.parse(bodyStr).url || '';
        } catch {
          // 忽略非 JSON body
        }
      }
      if (targetUrl) {
        return await fetchSingleArticle(targetUrl);
      }
    }

    // 2. 列表抓取（兼容 ?source=xxx 单频道过滤）
    const sourceFilter = parsedUrl.searchParams.get('source') || undefined;
    const liveData = await collectAllOpinions(sourceFilter);
    if (liveData.articles.length > 0) {
      return liveData;
    }

    return getCachedOpinions(sourceFilter) || liveData;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '抓取异常',
      articles: [],
      paragraphs: [],
    };
  }
}

export function mountOpinionsInterceptor(): void {
  if (window.__opinionsHooked) return;
  window.__nativeFetch = window.fetch.bind(window);
  window.__opinionsHooked = true;

  // 1. 拦截 Fetch
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (urlStr.includes('/api/opinions')) {
      let bodyStr = typeof init?.body === 'string' ? init.body : undefined;
      if (!bodyStr && input instanceof Request && input.body) {
        try {
          bodyStr = await input.clone().text();
        } catch {
          // 忽略读取失败
        }
      }
      const data = await handleOpinionsApi(urlStr, bodyStr);
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return window.__nativeFetch!(input, init);
  };

  // 2. 拦截 XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest & { __opUrl?: string },
    _method: string,
    url: string | URL
  ) {
    this.__opUrl = String(url || '');
    return origOpen.apply(this, arguments as unknown as Parameters<typeof origOpen>);
  };

  XMLHttpRequest.prototype.send = function (
    this: XMLHttpRequest & { __opUrl?: string },
    body?: Document | XMLHttpRequestBodyInit | null
  ) {
    if (this.__opUrl && this.__opUrl.includes('/api/opinions')) {
      const bodyStr = typeof body === 'string' ? body : undefined;
      handleOpinionsApi(this.__opUrl, bodyStr).then((data) => {
        const responseText = JSON.stringify(data);
        Object.defineProperties(this, {
          status: { value: 200 },
          readyState: { value: 4 },
          responseText: { value: responseText },
          response: { value: responseText },
        });
        this.dispatchEvent(new Event('readystatechange'));
        this.dispatchEvent(new Event('load'));
        this.dispatchEvent(new Event('loadend'));
      });
      return;
    }
    return origSend.apply(this, arguments as unknown as Parameters<typeof origSend>);
  };
}
