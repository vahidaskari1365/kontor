"use client";

/**
 * لایه ارتباط امن با API نرم‌افزار.
 *
 * مشکلات رایجی که این لایه حل می‌کند:
 *  1) پاسخ HTML به‌جای JSON (صفحه خطای سرور، صفحه راه‌اندازی پیش‌نمایش، دروازه
 *     دسترسی، یا مسیر ناموجود) که در حالت عادی خطای مبهم
 *     «Unexpected token '<'» می‌دهد.
 *  2) پاسخ HTML با کد ۲۰۰ که معمولاً موقتی است (برنامه در حال ریاستارت/کامپایل)
 *     → تلاش مجدد خودکار با پارامتر ضدفقی و تأخیر کوتاه.
 *  3) عبور توکن دسترسی محیط پیش‌نمایش.
 */

export type JsonBody = Record<string, any>;
export type ApiJson<T = JsonBody> = T & { error?: string; warning?: string };

export type TransportFailureKind = "sandbox-expired" | "html" | "network" | "server";

export type TransportFailure = {
  kind: TransportFailureKind;
  title: string;
  message: string;
  status?: number;
};

const failureListeners = new Set<(failure: TransportFailure) => void>();

/** اشتراک در رویدادهای قطع ارتباط (برای نمایش بنر بازیابی) */
export function onTransportFailure(listener: (failure: TransportFailure) => void): () => void {
  failureListeners.add(listener);
  return () => {
    failureListeners.delete(listener);
  };
}

function emitFailure(failure: TransportFailure) {
  for (const listener of failureListeners) {
    try {
      listener(failure);
    } catch {
      // نادیده بگیر
    }
  }
}

export class ApiError extends Error {
  status: number;
  url: string;
  contentType: string;
  snippet: string;
  isHtml: boolean;
  isSandboxExpired: boolean;

  constructor(input: {
    message: string;
    status: number;
    url: string;
    contentType: string;
    snippet: string;
    isHtml: boolean;
    isSandboxExpired?: boolean;
  }) {
    super(input.message);
    this.name = "ApiError";
    this.status = input.status;
    this.url = input.url;
    this.contentType = input.contentType;
    this.snippet = input.snippet;
    this.isHtml = input.isHtml;
    this.isSandboxExpired = Boolean(input.isSandboxExpired);
  }
}

/** تشخیص صفحه «Sandbox Expired» پلتفرم اجرا */
export function detectSandboxExpired(text: string): boolean {
  const sample = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").toLowerCase();
  return (
    sample.includes("sandbox expired") ||
    sample.includes("sandbox has expired") ||
    (sample.includes("sandbox") && (sample.includes("expired") || sample.includes("منقضی"))) ||
    sample.includes("preview expired") ||
    sample.includes("sandbox is not running")
  );
}

const TOKEN_PARAM = "e2b-traffic-access-token";
const STORAGE_KEY = "barghino:trace-token";
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 700;

function rememberTrafficToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const fromUrl = new URLSearchParams(window.location.search).get(TOKEN_PARAM);
    if (fromUrl) {
      window.sessionStorage.setItem(STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function withTrafficToken(url: string, attempt: number): string {
  const token = rememberTrafficToken();
  try {
    const parsed = new URL(url, window.location.origin);
    if (token && !parsed.searchParams.has(TOKEN_PARAM)) parsed.searchParams.set(TOKEN_PARAM, token);
    if (attempt > 0) parsed.searchParams.set("_ts", `${Date.now()}-${attempt}`);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

function looksLikeHtml(contentType: string, text: string): boolean {
  if (contentType.includes("text/html") || contentType.includes("application/xhtml")) return true;
  const head = text.trimStart().slice(0, 60).toLowerCase();
  return head.startsWith("<!doctype") || head.startsWith("<html") || head.startsWith("<head");
}

function htmlTitle(text: string): string {
  const match = text.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
  if (match?.[1]) return match[1].trim();
  const visible = text
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return visible.slice(0, 120);
}

function messageForStatus(status: number, url: string): string | null {
  if (status === 401) return "دسترسی به سرویس رد شد (۴۰۱). صفحه را ببندید و از لینک اصلی دوباره باز کنید.";
  if (status === 403)
    return "دسترسی به سرویس رد شد (۴۰۳). اگر از لینک پیش‌نمایش استفاده می‌کنید، همان لینک را با توکن دسترسی باز کنید.";
  if (status === 404)
    return `مسیر سرویس پیدا نشد (۴۰۴): ${url}. نسخه اجراشده احتمالاً قدیمی است؛ برنامه را دوباره build و start کنید.`;
  if (status === 405) return "این نوع درخواست مجاز نیست (۴۰۵). نسخه برنامه را به‌روز کنید.";
  if (status === 413) return "حجم داده ارسالی بیش از حد مجاز سرور است (۴۱۳). فایل را به بخش‌های کوچک‌تر تقسیم کنید.";
  if (status === 504)
    return "سرور در زمان مقرر پاسخ نداد (۵۰۴). وقتی سرویس برق من در دسترس نباشد رخ می‌دهد؛ دوباره تلاش کنید.";
  if (status >= 500)
    return `خطای داخلی سرور (${status}). اگر برنامه تازه نصب شده، «npx drizzle-kit push» را اجرا کنید و لاگ سرور را ببینید.`;
  return null;
}

async function delay(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** fetch با هدر JSON، عبور توکن پیش‌نمایش و تلاش مجدد خودکار در برابر پاسخ HTML */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = rememberTrafficToken();
  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const headers = new Headers(init.headers ?? {});
    headers.set("accept", "application/json, text/plain;q=0.5");
    headers.set("x-barghino-request", "1");
    if (token) headers.set(TOKEN_PARAM, token);
    if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");

    let response: Response;
    try {
      response = await fetch(withTrafficToken(input, attempt), {
        ...init,
        headers,
        cache: "no-store",
        credentials: "same-origin",
      });
    } catch (networkError) {
      const message =
        "ارتباط با سرور برنامه برقرار نشد. اگر از پیش‌نمایش استفاده می‌کنید، ممکن است محیط اجرا متوقف شده باشد؛ از پنل پلتفرم آن را دوباره راه‌اندازی کنید.";
      emitFailure({ kind: "network", title: "قطع ارتباط", message });
      throw new ApiError({
        message,
        status: 0,
        url: input,
        contentType: "-",
        snippet: networkError instanceof Error ? networkError.message : "",
        isHtml: false,
      });
    }

    const contentType = response.headers.get("content-type") ?? "";
    // اگر پاسخ HTML است، متن را می‌خوانیم و با ضدفقی دوباره تلاش می‌کنیم
    if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
      const text = await response.text().catch(() => "");
      lastResponse = new Response(text, {
        status: response.status,
        statusText: response.statusText,
        headers: { "content-type": contentType || "text/html" },
      });
      if (attempt < MAX_ATTEMPTS - 1) {
        await delay(RETRY_DELAY_MS * (attempt + 1));
        continue;
      }
      return lastResponse;
    }

    return response;
  }

  return lastResponse ?? new Response("", { status: 599 });
}

export async function readJsonResponse<T = JsonBody>(response: Response): Promise<ApiJson<T>> {
  const contentType = response.headers.get("content-type") ?? "";
  let text = "";
  try {
    text = await response.text();
  } catch {
    text = "";
  }

  if (looksLikeHtml(contentType, text)) {
    const title = htmlTitle(text);
    const sandboxExpired = detectSandboxExpired(text) || /sandbox/i.test(title);

    if (sandboxExpired) {
      const message =
        "محیط اجرای پیش‌نمایش منقضی شده است (Sandbox Expired). این پیام از پلتفرم میزبانی می‌آید، نه از نرم‌افزار؛ یعنی سندباکس متوقف شده و درخواست‌ها به برنامه نمی‌رسند. از پنل پلتفرم گزینه Restart/Reboot preview را بزنید (یا صفحه پیش‌نمایش را دوباره باز کنید). داده‌های شما در پایگاه‌داده همان محیط ذخیره شده‌اند و با راه‌اندازی مجدد برمی‌گردند. برای استفاده دائمی، برنامه را روی سیستم خودتان اجرا کنید: npm run build و سپس npm run start.";
      emitFailure({ kind: "sandbox-expired", title: title || "Sandbox Expired", message, status: response.status });
      throw new ApiError({
        message,
        status: response.status,
        url: response.url,
        contentType,
        snippet: text.replace(/\s+/g, " ").slice(0, 200),
        isHtml: true,
        isSandboxExpired: true,
      });
    }
    const statusHint = messageForStatus(response.status, response.url || "API");
    const parts = [
      statusHint ??
        `پاسخ سرور به‌جای JSON یک صفحه HTML بود (کد ${response.status}). این حالت معمولاً وقتی رخ می‌دهد که برنامه در حال راه‌اندازی/ریاستارت است یا درخواست به‌جای API به یک صفحه رسیده است.`,
    ];
    if (title) parts.push(`عنوان صفحه دریافتی: «${title}»`);
    if (response.status === 200) {
      parts.push("چند لحظه صبر کنید و دوباره تلاش کنید؛ اگر تکرار شد دکمه «بررسی اتصال» را بزنید.");
    }
    const failureMessage = parts.join(" — ");
    emitFailure({
      kind: "html",
      title: title || `HTTP ${response.status}`,
      message: failureMessage,
      status: response.status,
    });
    throw new ApiError({
      message: failureMessage,
      status: response.status,
      url: response.url,
      contentType,
      snippet: text.replace(/\s+/g, " ").slice(0, 240),
      isHtml: true,
    });
  }

  if (!text) {
    if (response.ok) return {} as ApiJson<T>;
    throw new ApiError({
      message: messageForStatus(response.status, response.url) ?? `پاسخ خالی از سرور (کد ${response.status}).`,
      status: response.status,
      url: response.url,
      contentType,
      snippet: "",
      isHtml: false,
    });
  }

  try {
    const parsed = JSON.parse(text) as ApiJson<T>;
    if (!response.ok && !parsed?.error) {
      throw new ApiError({
        message: messageForStatus(response.status, response.url) ?? `درخواست با کد ${response.status} رد شد.`,
        status: response.status,
        url: response.url,
        contentType,
        snippet: text.slice(0, 200),
        isHtml: false,
      });
    }
    return parsed;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError({
      message:
        messageForStatus(response.status, response.url) ??
        `پاسخ سرور JSON معتبر نبود (کد ${response.status}). متن پاسخ: ${text.replace(/\s+/g, " ").slice(0, 120)}`,
      status: response.status,
      url: response.url,
      contentType,
      snippet: text.replace(/\s+/g, " ").slice(0, 200),
      isHtml: false,
    });
  }
}

/**
 * درخواست JSON با مسیر جایگزین GET.
 * اگر پاسخ HTML باشد (مثلاً پروکسی درخواست POST با بدنه JSON را نپذیرد)،
 * همین استعلام به‌صورت GET تکرار می‌شود.
 */
export async function requestJson<T = JsonBody>(options: {
  path: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  getFallback?: string;
}): Promise<ApiJson<T>> {
  const method = options.method ?? "GET";
  const init: RequestInit = { method };
  if (options.body !== undefined && method !== "GET") init.body = JSON.stringify(options.body);

  try {
    const response = await apiFetch(options.path, init);
    return await readJsonResponse<T>(response);
  } catch (error) {
    const canFallback = options.getFallback && method !== "GET" && error instanceof ApiError && error.isHtml;
    if (!canFallback) throw error;
    const response = await apiFetch(options.getFallback as string, { method: "GET" });
    return await readJsonResponse<T>(response);
  }
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) {
    if (/Failed to fetch|NetworkError|Load failed/i.test(error.message)) {
      return "ارتباط با سرور برقرار نشد. اتصال شبکه/سرور را بررسی کنید.";
    }
    if (/Unexpected token|not valid JSON/i.test(error.message)) {
      return "پاسخ سرور قابل خواندن نبود (HTML به‌جای JSON). صفحه را رفرش کنید و اگر تکرار شد «بررسی اتصال» را بزنید.";
    }
    return error.message;
  }
  return "خطای نامشخصی رخ داد.";
}

export type TransportCheck = {
  path: string;
  status: number;
  contentType: string;
  isJson: boolean;
  isHtml: boolean;
  bodyPreview: string;
  ok: boolean;
};

/** بررسی خام یک مسیر API از سمت مرورگر (برای تشخیص HTML/JSON) */
export async function checkTransport(path = "/api/health"): Promise<TransportCheck> {
  try {
    const response = await apiFetch(path);
    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();
    const isHtml = looksLikeHtml(contentType, text);
    let isJson = false;
    try {
      JSON.parse(text);
      isJson = !isHtml;
    } catch {
      isJson = false;
    }
    return {
      path,
      status: response.status,
      contentType: contentType || "(بدون هدر)",
      isJson,
      isHtml,
      bodyPreview: (isHtml ? htmlTitle(text) || text : text).replace(/\s+/g, " ").slice(0, 200),
      ok: response.ok && isJson,
    };
  } catch (error) {
    return {
      path,
      status: 0,
      contentType: "-",
      isJson: false,
      isHtml: false,
      bodyPreview: describeError(error),
      ok: false,
    };
  }
}
