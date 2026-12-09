import { SingleArticleResult } from './types';

const NOISE_REGEX =
  /^(版权|免责|Copyright|ICP|备案|扫一扫|分享|责编|编辑[:：]|校对[:：]|审核[:：]|监制[:：]|点击|登录|注册|下载|延伸|相关|关注|未经授权|转载|打开APP|广告|热门|返回|上一篇|下一篇|开通|来源[:：]?$|原标题|记者|通讯员|新报业|早报俱乐部|订阅)/i;

const REMOVE_SELECTORS =
  'script,style,noscript,iframe,svg,header,footer,nav,aside,form,button,.nav,.footer,.header,.sidebar,.ad,.related,.recommend,.comment,.share,.qrcode,.paywall,.copyright';

const ARTICLE_SELECTORS =
  'article,main,.article-content,.acticle-content,.content,#detailContent,#detail,.clipboard_text,.m-txt,#content,.news_content';

/**
 * 优先从 Meta 标签、时间节点或正文头部提取真实的 YYYY-MM-DD 发布日期
 */
export function extractPublishDate(doc: Document): string {
  const metaSelectors = [
    'meta[property="article:published_time"]',
    'meta[property="og:published_time"]',
    'meta[name="publishdate"]',
    'meta[name="pubdate"]',
    'meta[name="PublishDate"]',
    'meta[itemprop="datePublished"]',
  ];

  for (const sel of metaSelectors) {
    const content = doc.querySelector(sel)?.getAttribute('content');
    const match = content?.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
    if (match) {
      return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
    }
  }

  const timeEl = doc.querySelector('time[datetime], .time, .date, .pub-time, .article-time');
  const timeText = timeEl?.getAttribute('datetime') || timeEl?.textContent || '';
  const timeMatch = timeText.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
  if (timeMatch) {
    return `${timeMatch[1]}-${timeMatch[2].padStart(2, '0')}-${timeMatch[3].padStart(2, '0')}`;
  }

  // 缩小正文匹配范围至前 600 字符，避免误匹配文末推荐或页脚年份
  const bodySnippet = (doc.body?.textContent || '').slice(0, 600);
  const bodyMatch = bodySnippet.match(/(20\d{2})[-/年](\d{1,2})[-/月](\d{1,2})/);
  if (bodyMatch) {
    return `${bodyMatch[1]}-${bodyMatch[2].padStart(2, '0')}-${bodyMatch[3].padStart(2, '0')}`;
  }

  return new Date().toISOString().slice(0, 10);
}

export function cleanArticleHtml(
  html: string,
  url: string,
  defaultSourceId = 'qiushi',
  defaultAuthor = '权威媒体评论'
): SingleArticleResult {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const publishDate = extractPublishDate(doc);

  const h1 = doc.querySelector('h1');
  const rawTitle = h1?.textContent || doc.title || '';
  const title = rawTitle
    .split(/[-|_—–]\s*(?:求是|浙江|潮新闻|三联|第一财经|瞭望|新华|联合早报)/)[0]
    .replace(/^社论[:：]\s*/, '')
    .trim();

  doc.querySelectorAll(REMOVE_SELECTORS).forEach((el) => el.remove());

  let container: Element | null = doc.querySelector(ARTICLE_SELECTORS);
  if (!container || (container.textContent || '').trim().length < 150) {
    let bestEl: Element = doc.body;
    let bestScore = 0;

    doc.querySelectorAll('div,section').forEach((el) => {
      const pCount = el.querySelectorAll('p').length;
      const textLen = (el.textContent || '').trim().length;
      if (pCount >= 2 && textLen > 200 && textLen < 80000) {
        const score = textLen * (1 + pCount * 0.1);
        if (score > bestScore) {
          bestScore = score;
          bestEl = el;
        }
      }
    });
    container = bestEl;
  }

  const seen = new Set<string>();
  const paragraphs: string[] = [];

  container?.querySelectorAll('p,h2,h3,blockquote').forEach((el) => {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length >= 8 && !NOISE_REGEX.test(text) && !seen.has(text)) {
      seen.add(text);
      paragraphs.push(text);
    }
  });

  const fullText = paragraphs.join(' ');
  return {
    ok: paragraphs.length > 0,
    sourceId: defaultSourceId,
    url,
    title,
    author: defaultAuthor,
    publishDate,
    summary: fullText.slice(0, 120),
    cleanHtml: paragraphs.map((p) => `<p>${p}</p>`).join(''),
    markdown: paragraphs.join('\n\n'),
    paragraphs,
    contentLen: paragraphs.join('').length,
    method: 'selector',
  };
}
