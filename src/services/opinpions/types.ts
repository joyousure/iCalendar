export interface OpinionArticle {
  id: string;
  sourceId: string;
  sourceName: string;
  column: string;
  author: string;
  title: string;
  publishedAt: string;
  issueLabel: string;
  tier: 'live_cache';
  summary: string;
  paragraphs: string[];
  keyTakeaways: string[];
  sourceUrl: string;
  method: 'selector' | 'api';
  cachedAt: number;
}

export interface ChannelStatus {
  sourceId: string;
  sourceName: string;
  ok: boolean;
  fetchedCount: number;
  latencyMs: number;
}

export interface CollectResult {
  ok: boolean;
  syncedAt: number;
  articles: OpinionArticle[];
  channelStatuses: ChannelStatus[];
  error?: string;
}

export interface SingleArticleResult {
  ok: boolean;
  sourceId: string;
  url: string;
  title: string;
  author: string;
  publishDate: string;
  summary: string;
  cleanHtml: string;
  markdown: string;
  paragraphs: string[];
  contentLen: number;
  method: 'selector';
  error?: string;
}
