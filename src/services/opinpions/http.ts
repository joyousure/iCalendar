const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REQUEST_TIMEOUT_MS = 10000;

declare global {
  interface Window {
    Capacitor?: {
      Plugins?: {
        CapacitorHttp?: {
          request: (options: Record<string, unknown>) => Promise<{
            status: number;
            data: unknown;
            headers?: Record<string, string>;
          }>;
        };
      };
    };
    __nativeFetch?: typeof window.fetch;
    __opinionsHooked?: boolean;
  }
}

function decodeBuffer(buffer: ArrayBuffer, contentType = ''): string {
  const arr = new Uint8Array(buffer);
  const headAscii = new TextDecoder('ascii').decode(arr.slice(0, 2048));
  const match = (contentType + headAscii).match(/charset=["']?([a-z0-9_-]+)/i);
  const charset = match && /gb/i.test(match[1]) ? 'gb18030' : 'utf-8';
  return new TextDecoder(charset).decode(arr);
}

export async function fetchText(url: string, accept = '*/*'): Promise<string> {
  const capHttp = window.Capacitor?.Plugins?.CapacitorHttp;

  if (capHttp?.request) {
    const res = await capHttp.request({
      url,
      method: 'GET',
      headers: { 'User-Agent': DEFAULT_UA, Accept: accept },
      responseType: 'arraybuffer',
      connectTimeout: REQUEST_TIMEOUT_MS,
      readTimeout: REQUEST_TIMEOUT_MS,
    });

    if (res.status >= 400) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }

    if (typeof res.data === 'string') {
      const cleanedB64 = res.data.replace(/\s+/g, '');
      // 若插件直接返回了明文而非 Base64，直接返回
      if (!/^[A-Za-z0-9+/=]{100,}$/.test(cleanedB64)) {
        return res.data;
      }
      const bin = atob(cleanedB64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        arr[i] = bin.charCodeAt(i);
      }
      const contentType =
        Object.entries(res.headers || {}).find(([k]) => /^content-type$/i.test(k))?.[1] || '';
      return decodeBuffer(arr.buffer, contentType);
    }
  }

  // 浏览器环境或非 Capacitor 原生环境的降级请求
  const nativeFetch = window.__nativeFetch || window.fetch.bind(window);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await nativeFetch(url, {
      signal: controller.signal,
      headers: { Accept: accept },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') || '';
    const buf = await res.arrayBuffer();
    return decodeBuffer(buf, contentType);
  } finally {
    clearTimeout(timer);
  }
}
