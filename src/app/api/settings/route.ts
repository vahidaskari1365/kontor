import { NextResponse } from "next/server";
import { errorMessage, jsonError, readJson } from "@/lib/http";
import { getSettingsDTO, saveSettings, type SettingsInput } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getSettingsDTO();
    return NextResponse.json({ settings });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}

export async function PUT(request: Request) {
  const body = await readJson<SettingsInput>(request);
  if (!body) return jsonError("داده‌های ارسالی معتبر نیست.");
  if (body.apiBaseUrl && !/^https?:\/\//i.test(String(body.apiBaseUrl).trim())) {
    return jsonError("آدرس سرویس باید با http:// یا https:// شروع شود.");
  }
  try {
    const settings = await saveSettings(body);
    return NextResponse.json({ settings });
  } catch (error) {
    return jsonError(errorMessage(error), 500);
  }
}
