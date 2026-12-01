import "server-only";
import dns from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";
import { outboundFetch } from "@/lib/outbound";

export type NetworkStage = {
  stage: "dns" | "tcp" | "tls" | "http";
  ok: boolean;
  detail: string;
  ms: number;
};

export type NetworkReport = {
  host: string;
  port: number;
  proxyUrl: string;
  usedProxy: boolean;
  reachable: boolean;
  blockedReason: "geo-block" | "proxy-error" | "timeout" | "dns" | "http-error" | null;
  advice: string;
  stages: NetworkStage[];
};

function toHostPort(baseUrl: string): { host: string; port: number; protocol: string } {
  try {
    const parsed = new URL(baseUrl);
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : parsed.protocol === "http:" ? 80 : 443,
      protocol: parsed.protocol,
    };
  } catch {
    return { host: "uiapi2.saapa.ir", port: 443, protocol: "https:" };
  }
}

async function timed<T>(fn: () => Promise<T>): Promise<{ ok: boolean; value?: T; error?: string; ms: number }> {
  const start = Date.now();
  try {
    const value = await fn();
    return { ok: true, value, ms: Date.now() - start };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "خطای نامشخص", ms: Date.now() - start };
  }
}

function tcpProbe(host: string, port: number, timeoutMs = 6000): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    const cleanup = () => {
      socket.removeAllListeners();
      socket.destroy();
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => {
      cleanup();
      resolve();
    });
    socket.once("timeout", () => {
      cleanup();
      reject(new Error("زمان اتصال TCP به پایان رسید"));
    });
    socket.once("error", (error) => {
      cleanup();
      reject(error);
    });
  });
}

function tlsProbe(host: string, port: number, timeoutMs = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: false });
    const cleanup = () => {
      socket.removeAllListeners();
      socket.destroy();
    };
    socket.setTimeout(timeoutMs);
    socket.once("secureConnect", () => {
      const protocol = socket.getProtocol() ?? "TLS";
      cleanup();
      resolve(protocol);
    });
    socket.once("timeout", () => {
      cleanup();
      reject(new Error("دست‌دادن TLS ناتمام ماند (اتصال ساکت قطع شد)"));
    });
    socket.once("error", (error) => {
      cleanup();
      reject(error);
    });
  });
}

/**
 * بررسی مرحله‌به‌مرحله دسترسی به سرویس برق من:
 * DNS → TCP → TLS → HTTP
 * اگر DNS و TCP موفق باشند اما TLS قطع شود، نشانه فیلتر جغرافیایی است.
 */
export async function checkProviderNetwork(baseUrl: string, proxyUrl = ""): Promise<NetworkReport> {
  const { host, port } = toHostPort(baseUrl);
  const stages: NetworkStage[] = [];

  if (proxyUrl.trim()) {
    const probe = await timed(async () => {
      const { response } = await outboundFetch(`${baseUrl.replace(/\/+$/, "")}/api/ebills/GetPowerBillData`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ bill_identifier: "0" }),
        proxyUrl,
        timeoutMs: 15000,
      });
      return response.status;
    });
    stages.push({
      stage: "http",
      ok: probe.ok,
      detail: probe.ok
        ? `پاسخ از طریق پروکسی دریافت شد (HTTP ${probe.value})`
        : `اتصال از طریق پروکسی برقرار نشد: ${probe.error}`,
      ms: probe.ms,
    });
    return {
      host,
      port,
      proxyUrl,
      usedProxy: true,
      reachable: probe.ok,
      blockedReason: probe.ok ? null : "proxy-error",
      advice: probe.ok
        ? "پروکسی خروجی کار می‌کند؛ استعلام‌ها از همین مسیر انجام می‌شود."
        : "پروکسی خروجی پاسخ نداد. آدرس و اعتبار پروکسی را بررسی کنید.",
      stages,
    };
  }

  const dnsProbe = await timed(() => dns.lookup(host));
  stages.push({
    stage: "dns",
    ok: dnsProbe.ok,
    detail: dnsProbe.ok ? `آدرس IP: ${dnsProbe.value?.address}` : `DNS ناموفق: ${dnsProbe.error}`,
    ms: dnsProbe.ms,
  });
  if (!dnsProbe.ok) {
    return {
      host,
      port,
      proxyUrl,
      usedProxy: false,
      reachable: false,
      blockedReason: "dns",
      advice: "نام دامنه حل نشد؛ DNS سرور یا آدرس سرویس را بررسی کنید.",
      stages,
    };
  }

  const tcpProbeResult = await timed(() => tcpProbe(host, port));
  stages.push({
    stage: "tcp",
    ok: tcpProbeResult.ok,
    detail: tcpProbeResult.ok ? `اتصال TCP به پورت ${port} برقرار شد` : `TCP ناموفق: ${tcpProbeResult.error}`,
    ms: tcpProbeResult.ms,
  });
  if (!tcpProbeResult.ok) {
    return {
      host,
      port,
      proxyUrl,
      usedProxy: false,
      reachable: false,
      blockedReason: "timeout",
      advice: "پورت خروجی مسدود است. از پروکسی خروجی یا سرور داخل ایران استفاده کنید.",
      stages,
    };
  }

  const tlsProbeResult = await timed(() => tlsProbe(host, port));
  stages.push({
    stage: "tls",
    ok: tlsProbeResult.ok,
    detail: tlsProbeResult.ok
      ? `دست‌دادن TLS برقرار شد (${tlsProbeResult.value})`
      : `TLS ناموفق: ${tlsProbeResult.error}`,
    ms: tlsProbeResult.ms,
  });

  if (!tlsProbeResult.ok) {
    return {
      host,
      port,
      proxyUrl,
      usedProxy: false,
      reachable: false,
      blockedReason: "geo-block",
      advice:
        "اتصال TCP برقرار می‌شود اما دست‌دادن TLS از سمت سرور برق من قطع می‌شود؛ این نشانه فیلتر جغرافیایی (دسترسی فقط از داخل ایران) است. نرم‌افزار در این حالت به‌طور خودکار استعلام را مستقیماً از مرورگر کاربر (IP ایران) تکرار می‌کند؛ اگر کاربر داخل ایران باشد استعلام از مسیر مرورگر انجام می‌شود. برای مسیر سرور هم می‌توانید «پروکسی خروجی» تنظیم کنید یا برنامه را روی هاست داخل ایران اجرا کنید.",
      stages,
    };
  }

  const httpProbe = await timed(async () => {
    const { response } = await outboundFetch(`${baseUrl.replace(/\/+$/, "")}/api/ebills/GetPowerBillData`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ bill_identifier: "0" }),
      timeoutMs: 12000,
    });
    return response.status;
  });
  stages.push({
    stage: "http",
    ok: httpProbe.ok,
    detail: httpProbe.ok ? `سرویس پاسخ داد (HTTP ${httpProbe.value})` : `درخواست HTTP ناموفق: ${httpProbe.error}`,
    ms: httpProbe.ms,
  });

  return {
    host,
    port,
    proxyUrl,
    usedProxy: false,
    reachable: httpProbe.ok,
    blockedReason: httpProbe.ok ? null : "http-error",
    advice: httpProbe.ok
      ? "دسترسی شبکه به سرویس برق من برقرار است."
      : "شبکه برقرار است اما سرویس پاسخ نداد؛ دوباره تلاش کنید.",
    stages,
  };
}
