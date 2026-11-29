import "server-only";
import { fetch as undiciFetch, ProxyAgent, type Dispatcher } from "undici";
import { looksLikeGeoBlock } from "@/lib/electricity/saapa-shared";

/* ------------------------------------------------------------------ *
 * استخر رله‌های عمومی ایرانی برای عبور از فیلتر جغرافیایی برق من
 *
 * سرویس برق من (uiapi2.saapa.ir) درخواست‌های سرورهای خارج از ایران را
 * با ۴۰۳ آروان‌کلاد مسدود می‌کند. برخی پروکسی‌های عمومی داخل ایران این
 * درخواست‌ها را به‌صورت تونل CONNECT (رمزشده سرور-به-سرور) رله می‌کنند.
 *
 * این ماژول فهرست پروکسی‌های ایرانی را از چند منبع عمومی می‌خواند،
 * همه را به‌صورت هم‌زمان برای یک درخواست می‌آزماید و اولین پاسخ JSON
 * سالم را برمی‌گرداند. پروکسی برنده برای instance در حافظه می‌ماند.
 *
 * نکته فنی: باید از fetch خود پکیج undici استفاده شود؛ dispatcher
 * (ProxyAgent) با fetch داخلی Node سازگار نیست.
 *
 * خاموش‌کردن: متغیر محیطی SAAPA_RELAY_ENABLED=0
 * ------------------------------------------------------------------ */

export const RELAY_DISABLED = /^(0|false|off)$/i.test(process.env.SAAPA_RELAY_ENABLED ?? "");

const LIST_SOURCES: { url: string; kind: "text" | "geonode" }[] = [
  {
    url: "https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=10000&country=IR&ssl=all&anonymity=all",
    kind: "text",
  },
  {
    url: "https://www.proxy-list.download/api/v1/get?type=http&country=IR",
    kind: "text",
  },
  {
    url: "https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=7000&country=IR&ssl=yes&anonymity=elite",
    kind: "text",
  },
  {
    url: "https://proxylist.geonode.com/api/proxy-list?limit=500&page=1&sort_by=lastChecked&sort_type=desc&country=IR&filterUpTime=30",
    kind: "geonode",
  },
];

const LIST_TTL_MS = 10 * 60 * 1000;
const WINNER_TTL_MS = 12 * 60 * 1000;
const MAX_CANDIDATES = 32;
const PER_ATTEMPT_TIMEOUT_MS = 7000;

type ListCache = { candidates: string[]; at: number };
type WinnerCache = { url: string; at: number };

const globalForRelay = globalThis as typeof globalThis & {
  __barghinoRelayList?: ListCache;
  __barghinoRelayWinner?: WinnerCache;
  __barghinoRelayAgents?: Map<string, ProxyAgent>;
};

function agentFor(proxyUrl: string): Dispatcher {
  const agents = (globalForRelay.__barghinoRelayAgents ??= new Map<string, ProxyAgent>());
  const cached = agents.get(proxyUrl);
  if (cached) return cached;
  const agent = new ProxyAgent({ uri: proxyUrl, requestTls: { rejectUnauthorized: false } });
  if (agents.size > 40) agents.clear();
  agents.set(proxyUrl, agent);
  return agent;
}

async function fetchList(source: { url: string; kind: string }, timeoutMs = 8000): Promise<string[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(source.url, {
      cache: "no-store",
      signal: controller.signal,
      headers: { accept: "application/json, text/plain", "user-agent": "Barghino/1.2 (+relay)" },
    });
    if (!response.ok) return [];
    const raw = await response.text();
    if (source.kind === "geonode") {
      try {
        const parsed = JSON.parse(raw) as { data?: { ip?: string; port?: number | string }[] };
        return (parsed.data ?? [])
          .filter((row) => row.ip && row.port)
          .map((row) => `http://${row.ip}:${row.port}`);
      } catch {
        return [];
      }
    }
    return (raw.match(/\b\d{1,3}(?:\.\d{1,3}){3}:\d{2,5}\b/g) ?? []).map((m) => `http://${m}`);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function shuffle(list: string[]): string[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** فهرست گزینه‌های رله — با حافظهٔ ۱۰ دقیقه‌ای و درهم‌ریزی ترتیب */
export async function relayCandidates(force = false): Promise<string[]> {
  if (RELAY_DISABLED) return [];
  const cached = globalForRelay.__barghinoRelayList;
  if (!force && cached && Date.now() - cached.at < LIST_TTL_MS) return cached.candidates;

  const groups = await Promise.all(LIST_SOURCES.map((source) => fetchList(source)));
  const candidates = shuffle([...new Set(groups.flat())]).slice(0, MAX_CANDIDATES);
  if (candidates.length) globalForRelay.__barghinoRelayList = { candidates, at: Date.now() };
  return candidates;
}

export type RelayResult = {
  status: number;
  text: string;
  proxy: string;
};

type RelayInit = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
};

function isUseful(status: number, text: string): boolean {
  if (status >= 500) return false;
  const head = text.slice(0, 2000);
  if (looksLikeGeoBlock(status, head)) return false;
  return head.trimStart().startsWith("{");
}

async function attempt(proxyUrl: string, url: string, init: RelayInit): Promise<RelayResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(2000, init.timeoutMs ?? PER_ATTEMPT_TIMEOUT_MS));
  try {
    const response = await undiciFetch(url, {
      method: init.method ?? "POST",
      headers: init.headers ?? {},
      body: init.body,
      signal: controller.signal,
      dispatcher: agentFor(proxyUrl),
    });
    const text = await response.text();
    if (!isUseful(response.status, text)) {
      throw new Error(`relay-unusable-http-${response.status}`);
    }
    return { status: response.status, text, proxy: proxyUrl };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * درخواست از طریق استخر رله — اولین پاسخ JSON سالم برنده است.
 * اگر همه گزینه‌های لیست فعلی شکست بخورند، فهرست تازه می‌گیریم و یک
 * دور دیگر امتحان می‌کنیم (پروکسی‌های عمومی مدام بالا/پایین می‌شوند).
 */
export async function relayFetch(url: string, init: RelayInit = {}): Promise<RelayResult> {
  const attemptAll = async (candidates: string[]): Promise<RelayResult> => {
    if (!candidates.length) throw new Error("relay-no-candidates");
    const attempts = candidates.map((proxy) =>
      attempt(proxy, url, init).then((result) => {
        globalForRelay.__barghinoRelayWinner = { url: proxy, at: Date.now() };
        return result;
      }),
    );
    try {
      return await Promise.any(attempts);
    } catch (error) {
      if (error instanceof AggregateError) {
        throw new Error(`relay-all-failed (${error.errors.length} تلاش)`);
      }
      throw error;
    }
  };

  const candidates = await relayCandidates();
  if (!candidates.length) throw new Error("relay-no-candidates");

  const winner = globalForRelay.__barghinoRelayWinner;
  if (winner && Date.now() - winner.at < WINNER_TTL_MS) {
    // پروکسی برندهٔ اخیر را اول و جداگانه امتحان می‌کنیم (مسیر سریع)
    const rest = candidates.filter((p) => p !== winner.url);
    try {
      const result = await attempt(winner.url, url, init);
      globalForRelay.__barghinoRelayWinner = { url: winner.url, at: Date.now() };
      return result;
    } catch {
      globalForRelay.__barghinoRelayWinner = undefined;
      try {
        return await attemptAll(rest);
      } catch {
        // دور دوم با فهرست تازه ادامه داده می‌شود
      }
    }
  } else {
    try {
      return await attemptAll(candidates);
    } catch {
      // دور دوم با فهرست تازه ادامه داده می‌شود
    }
  }

  // دور دوم — فهرست تازه (پروکسی‌ها ناپایدارند؛ شانس دوباره منطقی است)
  const fresh = await relayCandidates(true);
  return attemptAll(fresh.length ? fresh : candidates);
}

/** وضعیت استخر برای صفحهٔ عیب‌یابی */
export async function relayStatus(): Promise<{
  enabled: boolean;
  poolSize: number;
  winner: string | null;
  winnerAgeSec: number | null;
}> {
  const candidates = await relayCandidates();
  const winner = globalForRelay.__barghinoRelayWinner;
  return {
    enabled: !RELAY_DISABLED,
    poolSize: candidates.length,
    winner: winner?.url ?? null,
    winnerAgeSec: winner ? Math.round((Date.now() - winner.at) / 1000) : null,
  };
}
