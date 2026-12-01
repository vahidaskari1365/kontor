import "server-only";
import { fetch as undiciFetch, ProxyAgent, type Dispatcher } from "undici";

/**
 * درخواست‌های خروجی به سرویس برق من.
 *
 * سرویس برق من (ساپا) از خارج ایران در دسترس نیست (فیلتر جغرافیایی
 * آروان‌کلاد). با تنظیم «پروکسی خروجی» می‌توان همان درخواست‌ها را از یک
 * واسط/سرور داخل ایران عبور داد؛ سپس همه مسیرها بدون تغییر آدرس کار می‌کنند.
 *
 * نکته فنی: وقتی dispatcher (ProxyAgent) لازم است باید از fetch خودِ
 * پکیج undici استفاده شود؛ dispatcher با fetch داخلی Node سازگار نیست.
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
    if (agent) {
      const response = await undiciFetch(url, {
        method: (rest.method as "GET" | "POST") ?? "GET",
        headers: rest.headers as Record<string, string> | undefined,
        body: (rest.body ?? undefined) as string | undefined,
        signal: controller.signal,
        dispatcher: agent,
      });
      return { response: response as unknown as Response, usedProxy: true };
    }

    const response = await fetch(url, {
      ...rest,
      cache: "no-store" as RequestCache,
      signal: controller.signal,
    } as RequestInit);
    return { response, usedProxy: false };
  } finally {
    clearTimeout(timer);
  }
}
