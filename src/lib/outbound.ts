import "server-only";
import { ProxyAgent, type Dispatcher } from "undici";

/**
 * درخواست‌های خروجی به سرویس برق من.
 *
 * سرویس برق من (ساپا) از خارج ایران در دسترس نیست (اتصال TLS قطع می‌شود).
 * با تنظیم «پروکسی خروجی» می‌توان همان درخواست‌ها را از یک واسط/سرور داخل
 * ایران عبور داد؛ سپس همه مسیرها بدون تغییر آدرس کار می‌کنند.
 */

let cachedProxy: { url: string; agent: ProxyAgent } | null = null;

function proxyAgentFor(proxyUrl: string): Dispatcher | undefined {
  const url = proxyUrl.trim();
  if (!url) return undefined;
  if (!/^https?:\/\//i.test(url)) {
    throw new Error("آدرس پروکسی باید با http:// یا https:// شروع شود (مثلاً http://127.0.0.1:8080).");
  }
  if (cachedProxy?.url === url) return cachedProxy.agent;
  const agent = new ProxyAgent({ uri: url, requestTls: { rejectUnauthorized: false } });
  cachedProxy = { url, agent };
  return agent;
}

export type OutboundResult = {
  response: Response;
  usedProxy: boolean;
};

export async function outboundFetch(
  url: string,
  init: RequestInit & { proxyUrl?: string; timeoutMs?: number } = {},
): Promise<OutboundResult> {
  const { proxyUrl = "", timeoutMs = 20000, ...rest } = init;
  const agent = proxyAgentFor(proxyUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(3000, timeoutMs));

  try {
    const requestInit = {
      ...rest,
      cache: "no-store" as RequestCache,
      signal: controller.signal,
      ...(agent ? { dispatcher: agent } : {}),
    } as RequestInit;

    const response = await fetch(url, requestInit);
    return { response, usedProxy: Boolean(agent) };
  } finally {
    clearTimeout(timer);
  }
}
