import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { importBatches, meters, readings, type Reading } from "@/db/schema";
import { lookupMeter } from "@/lib/electricity";
import { validateIdentifier } from "@/lib/format";
import { getProviderConfig } from "@/lib/settings";
import type {
  IdentifierType,
  ImportResponse,
  MeterDTO,
  MeterListResponse,
  MeterSnapshot,
  MeterStatus,
  MetersSummary,
  ProviderMode,
  ReadingDTO,
  RefreshItemResult,
} from "@/lib/types";

const REFRESH_CONCURRENCY = 6;

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function toReadingDTO(row: Reading): ReadingDTO {
  return {
    id: row.id,
    meterNumber: row.meterNumber ?? "",
    billId: row.billId ?? "",
    paymentId: row.paymentId ?? "",
    companyName: row.companyName ?? "",
    customerName: row.customerName ?? "",
    customerCode: row.customerCode ?? "",
    address: row.address ?? "",
    city: row.city ?? "",
    province: row.province ?? "",
    tariffType: row.tariffType ?? "",
    phase: row.phase ?? "",
    debtAmount: row.debtAmount,
    paidAmount: row.paidAmount,
    consumptionKwh: row.consumptionKwh,
    previousConsumptionKwh: row.previousConsumptionKwh,
    readingCurrent: row.readingCurrent,
    readingPrevious: row.readingPrevious,
    periodLabel: row.periodLabel ?? "",
    billStatus:
      row.billStatus === "paid" || row.billStatus === "overdue" ? row.billStatus : "unpaid",
    issueDate: iso(row.issueDate),
    dueDate: iso(row.dueDate),
    lastReadingAt: iso(row.lastReadingAt),
    lastPaymentAt: iso(row.lastPaymentAt),
    history: Array.isArray(row.history) ? row.history : [],
    source: row.source,
    fetchedAt: row.fetchedAt.toISOString(),
  };
}

export function buildSummary(list: MeterDTO[]): MetersSummary {
  let totalDebt = 0;
  let totalConsumption = 0;
  let unpaidCount = 0;
  let overdueCount = 0;
  let errorCount = 0;
  let fetchedCount = 0;
  let lastFetchedAt: string | null = null;

  for (const meter of list) {
    if (meter.status === "error") errorCount += 1;
    if (meter.reading) {
      fetchedCount += 1;
      totalDebt += meter.reading.debtAmount;
      totalConsumption += meter.reading.consumptionKwh;
      if (meter.reading.billStatus === "unpaid") unpaidCount += 1;
      if (meter.reading.billStatus === "overdue") overdueCount += 1;
    }
    if (meter.lastFetchedAt && (!lastFetchedAt || meter.lastFetchedAt > lastFetchedAt)) {
      lastFetchedAt = meter.lastFetchedAt;
    }
  }

  return {
    totalMeters: list.length,
    totalDebt,
    totalConsumption,
    unpaidCount,
    overdueCount,
    errorCount,
    fetchedCount,
    lastFetchedAt,
  };
}

export async function listMeters(): Promise<{
  meters: MeterDTO[];
  summary: MetersSummary;
  providerMode: ProviderMode;
}> {
  const config = await getProviderConfig();
  const meterRows = await db.select().from(meters).orderBy(desc(meters.createdAt));
  if (!meterRows.length) {
    return { meters: [], summary: buildSummary([]), providerMode: config.providerMode };
  }

  const latest = await db
    .select({ meterId: readings.meterId, maxId: sql<number>`max(${readings.id})`.mapWith(Number) })
    .from(readings)
    .where(
      inArray(
        readings.meterId,
        meterRows.map((m) => m.id),
      ),
    )
    .groupBy(readings.meterId);

  const readingIds = latest.map((row) => row.maxId).filter((id): id is number => typeof id === "number");
  const readingRows = readingIds.length
    ? await db.select().from(readings).where(inArray(readings.id, readingIds))
    : [];
  const byMeter = new Map<number, ReadingDTO>();
  for (const row of readingRows) {
    byMeter.set(row.meterId, toReadingDTO(row));
  }

  const list: MeterDTO[] = meterRows.map((meter) => ({
    id: meter.id,
    identifier: meter.identifier,
    identifierType: meter.identifierType === "bill" ? "bill" : "meter",
    label: meter.label,
    groupName: meter.groupName,
    status: (meter.status as MeterStatus) ?? "pending",
    lastError: meter.lastError,
    lastFetchedAt: iso(meter.lastFetchedAt),
    createdAt: meter.createdAt.toISOString(),
    reading: byMeter.get(meter.id) ?? null,
  }));

  return { meters: list, summary: buildSummary(list), providerMode: config.providerMode };
}

export async function fetchMeterList(): Promise<MeterListResponse> {
  const data = await listMeters();
  return { ...data, history: [] };
}

export async function getMeterById(id: number): Promise<MeterDTO | null> {
  const [meter] = await db.select().from(meters).where(eq(meters.id, id)).limit(1);
  if (!meter) return null;
  const [reading] = await db
    .select()
    .from(readings)
    .where(eq(readings.meterId, id))
    .orderBy(desc(readings.id))
    .limit(1);
  return {
    id: meter.id,
    identifier: meter.identifier,
    identifierType: meter.identifierType === "bill" ? "bill" : "meter",
    label: meter.label,
    groupName: meter.groupName,
    status: (meter.status as MeterStatus) ?? "pending",
    lastError: meter.lastError,
    lastFetchedAt: iso(meter.lastFetchedAt),
    createdAt: meter.createdAt.toISOString(),
    reading: reading ? toReadingDTO(reading) : null,
  };
}

export async function getMeterHistory(id: number): Promise<ReadingDTO[]> {
  const rows = await db
    .select()
    .from(readings)
    .where(eq(readings.meterId, id))
    .orderBy(desc(readings.id))
    .limit(20);
  return rows.map(toReadingDTO);
}

export async function findMeterByIdentifier(identifier: string) {
  const [meter] = await db.select().from(meters).where(eq(meters.identifier, identifier)).limit(1);
  return meter ?? null;
}

export async function upsertMeter(input: {
  identifier: string;
  identifierType?: IdentifierType;
  label?: string | null;
  groupName?: string | null;
}): Promise<{ meter: typeof meters.$inferSelect; created: boolean }> {
  const existing = await findMeterByIdentifier(input.identifier);
  if (existing) {
    const [updated] = await db
      .update(meters)
      .set({
        label: input.label ?? existing.label,
        groupName: input.groupName ?? existing.groupName,
        identifierType: input.identifierType ?? existing.identifierType,
        updatedAt: new Date(),
      })
      .where(eq(meters.id, existing.id))
      .returning();
    return { meter: updated, created: false };
  }

  const [created] = await db
    .insert(meters)
    .values({
      identifier: input.identifier,
      identifierType: input.identifierType === "bill" ? "bill" : "meter",
      label: input.label ?? null,
      groupName: input.groupName ?? null,
      status: "pending",
    })
    .returning();
  return { meter: created, created: true };
}

async function saveSnapshot(meterId: number, snapshot: MeterSnapshot) {
  await db.insert(readings).values({
    meterId,
    meterNumber: snapshot.meterNumber,
    billId: snapshot.billId,
    paymentId: snapshot.paymentId ?? null,
    companyName: snapshot.companyName ?? null,
    customerName: snapshot.customerName,
    customerCode: snapshot.customerCode,
    address: snapshot.address,
    city: snapshot.city,
    province: snapshot.province,
    tariffType: snapshot.tariffType,
    phase: snapshot.phase,
    debtAmount: snapshot.debtAmount,
    paidAmount: snapshot.paidAmount,
    consumptionKwh: snapshot.consumptionKwh,
    previousConsumptionKwh: snapshot.previousConsumptionKwh,
    readingCurrent: snapshot.readingCurrent,
    readingPrevious: snapshot.readingPrevious,
    periodLabel: snapshot.periodLabel,
    billStatus: snapshot.billStatus,
    issueDate: snapshot.issueDate ? new Date(snapshot.issueDate) : null,
    dueDate: snapshot.dueDate ? new Date(snapshot.dueDate) : null,
    lastReadingAt: snapshot.lastReadingAt ? new Date(snapshot.lastReadingAt) : null,
    lastPaymentAt: snapshot.lastPaymentAt ? new Date(snapshot.lastPaymentAt) : null,
    history: snapshot.history,
    source: snapshot.source,
    raw: snapshot.raw ?? null,
  });
}

export async function refreshMeters(ids: number[]): Promise<{
  results: RefreshItemResult[];
  providerMode: ProviderMode;
}> {
  const config = await getProviderConfig();
  const targets = ids.length
    ? await db.select().from(meters).where(inArray(meters.id, ids))
    : await db.select().from(meters);

  const results: RefreshItemResult[] = [];

  for (let i = 0; i < targets.length; i += REFRESH_CONCURRENCY) {
    const chunk = targets.slice(i, i + REFRESH_CONCURRENCY);
    const chunkResults = await Promise.all(
      chunk.map(async (meter): Promise<RefreshItemResult> => {
        try {
          const snapshot = await lookupMeter(meter.identifier, meter.identifierType === "bill" ? "bill" : "meter", config);
          await saveSnapshot(meter.id, snapshot);
          await db
            .update(meters)
            .set({ status: "ok", lastError: null, lastFetchedAt: new Date(), updatedAt: new Date() })
            .where(eq(meters.id, meter.id));
          return { id: meter.id, identifier: meter.identifier, ok: true };
        } catch (error) {
          const message = error instanceof Error ? error.message : "خطای نامشخص در استعلام";
          await db
            .update(meters)
            .set({
              status: "error",
              lastError: message.slice(0, 500),
              lastFetchedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(meters.id, meter.id));
          return { id: meter.id, identifier: meter.identifier, ok: false, error: message };
        }
      }),
    );
    results.push(...chunkResults);
  }

  return { results, providerMode: config.providerMode };
}

export async function addMeterAndFetch(input: {
  identifier: string;
  identifierType?: IdentifierType;
  label?: string | null;
  groupName?: string | null;
}): Promise<MeterDTO> {
  const { meter } = await upsertMeter(input);
  const { results } = await refreshMeters([meter.id]);
  const failure = results.find((result) => !result.ok);
  const dto = await getMeterById(meter.id);
  if (!dto) throw new Error("ثبت کنتور ناموفق بود.");
  if (failure) throw new MeterFetchPartialError(dto, failure.error ?? "استعلام ناموفق بود");
  return dto;
}

export class MeterFetchPartialError extends Error {
  meter: MeterDTO;
  constructor(meter: MeterDTO, message: string) {
    super(message);
    this.name = "MeterFetchPartialError";
    this.meter = meter;
  }
}

export async function deleteMeter(id: number): Promise<boolean> {
  const result = await db.delete(meters).where(eq(meters.id, id)).returning({ id: meters.id });
  return result.length > 0;
}

export async function updateMeter(
  id: number,
  patch: { label?: string | null; groupName?: string | null; identifierType?: IdentifierType },
): Promise<MeterDTO | null> {
  const [updated] = await db
    .update(meters)
    .set({
      ...(patch.label !== undefined ? { label: patch.label } : {}),
      ...(patch.groupName !== undefined ? { groupName: patch.groupName } : {}),
      ...(patch.identifierType !== undefined ? { identifierType: patch.identifierType } : {}),
      updatedAt: new Date(),
    })
    .where(eq(meters.id, id))
    .returning();
  if (!updated) return null;
  return getMeterById(id);
}

export async function deleteMeters(ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  const deleted = await db.delete(meters).where(inArray(meters.id, ids)).returning({ id: meters.id });
  return deleted.length;
}

export async function importMeters(input: {
  rows: { identifier: string; identifierType?: IdentifierType; label?: string | null; groupName?: string | null }[];
  fileName?: string;
  autoRefresh?: boolean;
}): Promise<{ response: ImportResponse; createdIds: number[] }> {
  const invalidRows: { row: number; identifier: string; reason: string }[] = [];
  const seen = new Set<string>();
  const duplicateInFile: string[] = [];
  const valid: {
    identifier: string;
    identifierType: IdentifierType;
    label: string | null;
    groupName: string | null;
  }[] = [];

  input.rows.forEach((row, index) => {
    const validation = validateIdentifier(row.identifier);
    if (!validation.ok) {
      invalidRows.push({
        row: index + 1,
        identifier: String(row.identifier ?? ""),
        reason: validation.error,
      });
      return;
    }
    if (seen.has(validation.value)) {
      duplicateInFile.push(validation.value);
      return;
    }
    seen.add(validation.value);
    valid.push({
      identifier: validation.value,
      identifierType: row.identifierType === "bill" ? "bill" : "meter",
      label: row.label?.trim() ? row.label.trim().slice(0, 160) : null,
      groupName: row.groupName?.trim() ? row.groupName.trim().slice(0, 120) : null,
    });
  });

  const identifiers = valid.map((row) => row.identifier);
  const existing: string[] = [];
  for (let i = 0; i < identifiers.length; i += 500) {
    const chunk = identifiers.slice(i, i + 500);
    const found = await db
      .select({ identifier: meters.identifier })
      .from(meters)
      .where(inArray(meters.identifier, chunk));
    for (const row of found) existing.push(row.identifier);
  }
  const existingSet = new Set(existing);
  const toInsert = valid.filter((row) => !existingSet.has(row.identifier));

  const createdIds: number[] = [];
  for (let i = 0; i < toInsert.length; i += 300) {
    const chunk = toInsert.slice(i, i + 300);
    const inserted = await db
      .insert(meters)
      .values(
        chunk.map((row) => ({
          identifier: row.identifier,
          identifierType: row.identifierType,
          label: row.label,
          groupName: row.groupName,
          status: "pending" as const,
        })),
      )
      .onConflictDoNothing({ target: meters.identifier })
      .returning({ id: meters.id });
    createdIds.push(...inserted.map((row) => row.id));
  }

  if (input.autoRefresh && createdIds.length) {
    await refreshMeters(createdIds);
  }

  let batchId: number | null = null;
  try {
    const [batch] = await db
      .insert(importBatches)
      .values({
        fileName: input.fileName?.slice(0, 240) ?? null,
        totalRows: input.rows.length,
        insertedRows: createdIds.length,
        duplicateRows: existingSet.size + duplicateInFile.length,
        invalidRows: invalidRows.length,
      })
      .returning({ id: importBatches.id });
    batchId = batch?.id ?? null;
  } catch {
    batchId = null;
  }

  return {
    response: {
      total: input.rows.length,
      inserted: createdIds.length,
      duplicate: existingSet.size + duplicateInFile.length,
      invalid: invalidRows.length,
      invalidRows: invalidRows.slice(0, 30),
      batchId,
      createdMeterIds: createdIds,
    },
    createdIds,
  };
}

export async function getLatestReadingsForSparkline(limit = 30) {
  const rows = await db
    .select({
      fetchedAt: readings.fetchedAt,
      debt: readings.debtAmount,
      consumption: readings.consumptionKwh,
    })
    .from(readings)
    .orderBy(desc(readings.id))
    .limit(limit);
  return rows.reverse();
}

export async function meterCount(): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(meters);
  return row?.count ?? 0;
}

export async function meterExists(identifier: string): Promise<boolean> {
  const [row] = await db
    .select({ id: meters.id })
    .from(meters)
    .where(and(eq(meters.identifier, identifier)))
    .limit(1);
  return Boolean(row);
}
