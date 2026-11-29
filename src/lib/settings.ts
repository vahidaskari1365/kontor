import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import type { ProviderConfig, ProviderMode, SettingsDTO } from "@/lib/types";

const DEFAULT_TIMEOUT_MS = 12000;

function parseMode(value: string | undefined | null): ProviderMode {
  if (value === "demo") return "demo";
  if (value === "live") return "live";
  return "public";
}

function envDefaults(): ProviderConfig {
  const envMode = parseMode(process.env.ELECTRICITY_API_MODE);
  return {
    providerMode: envMode,
    apiBaseUrl: process.env.ELECTRICITY_API_BASE_URL ?? "",
    apiKey: process.env.ELECTRICITY_API_KEY ?? "",
    proxyUrl: process.env.SAAPA_PROXY_URL ?? process.env.HTTPS_PROXY ?? process.env.HTTP_PROXY ?? "",
    httpMethod: process.env.ELECTRICITY_API_METHOD === "GET" ? "GET" : "POST",
    amountUnit: process.env.ELECTRICITY_AMOUNT_UNIT === "rial" ? "rial" : "toman",
    timeoutMs: Number(process.env.ELECTRICITY_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  };
}

export function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 6) return "••••••";
  return `${key.slice(0, 3)}••••${key.slice(-3)}`;
}

export async function getProviderConfig(): Promise<ProviderConfig> {
  const env = envDefaults();
  try {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
    if (!row) return env;
    const mode: ProviderMode = parseMode(row.providerMode);
    return {
      providerMode: mode,
      apiBaseUrl: row.apiBaseUrl ?? env.apiBaseUrl,
      apiKey: row.apiKey ?? env.apiKey,
      proxyUrl: row.proxyUrl ?? env.proxyUrl,
      httpMethod: row.httpMethod === "GET" ? "GET" : "POST",
      amountUnit: row.amountUnit === "rial" ? "rial" : "toman",
      timeoutMs: Math.min(60000, Math.max(2000, row.timeoutMs || DEFAULT_TIMEOUT_MS)),
    };
  } catch {
    return env;
  }
}

export async function getSettingsDTO(): Promise<SettingsDTO> {
  const config = await getProviderConfig();
  let updatedAt: string | null = null;
  try {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
    updatedAt = row?.updatedAt ? row.updatedAt.toISOString() : null;
  } catch {
    updatedAt = null;
  }
  return {
    providerMode: config.providerMode,
    apiBaseUrl: config.apiBaseUrl,
    httpMethod: config.httpMethod,
    amountUnit: config.amountUnit,
    timeoutMs: config.timeoutMs,
    hasApiKey: Boolean(config.apiKey),
    apiKeyHint: maskApiKey(config.apiKey),
    proxyUrl: config.proxyUrl,
    updatedAt,
    envConfigured: Boolean(process.env.ELECTRICITY_API_BASE_URL),
  };
}

export type SettingsInput = {
  providerMode?: string;
  apiBaseUrl?: string;
  apiKey?: string;
  proxyUrl?: string;
  clearApiKey?: boolean;
  httpMethod?: string;
  amountUnit?: string;
  timeoutMs?: number;
};

export async function saveSettings(input: SettingsInput): Promise<SettingsDTO> {
  const current = await getProviderConfig();
  const mode: ProviderMode = parseMode(input.providerMode ?? current.providerMode);
  const baseUrl = (input.apiBaseUrl ?? current.apiBaseUrl).trim();
  let apiKey = current.apiKey;
  if (input.clearApiKey) apiKey = "";
  else if (typeof input.apiKey === "string" && input.apiKey.trim()) apiKey = input.apiKey.trim();

  const timeoutMs = Math.min(
    60000,
    Math.max(2000, Number(input.timeoutMs) || current.timeoutMs || DEFAULT_TIMEOUT_MS),
  );
  const httpMethod = input.httpMethod === "GET" ? "GET" : input.httpMethod === "POST" ? "POST" : current.httpMethod;
  const amountUnit =
    input.amountUnit === "rial" ? "rial" : input.amountUnit === "toman" ? "toman" : current.amountUnit;

  if (mode === "live" && baseUrl) {
    try {
      new URL(baseUrl);
    } catch {
      throw new Error("آدرس سرویس معتبر نیست.");
    }
  }

  await db
    .insert(appSettings)
    .values({
      id: 1,
      providerMode: mode,
      apiBaseUrl: baseUrl,
      apiKey,
      proxyUrl: (input.proxyUrl ?? current.proxyUrl).trim(),
      httpMethod,
      amountUnit,
      timeoutMs,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: appSettings.id,
      set: {
        providerMode: mode,
        apiBaseUrl: baseUrl,
        apiKey,
        proxyUrl: (input.proxyUrl ?? current.proxyUrl).trim(),
        httpMethod,
        amountUnit,
        timeoutMs,
        updatedAt: new Date(),
      },
    });

  return getSettingsDTO();
}
