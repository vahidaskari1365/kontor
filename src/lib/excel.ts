"use client";

import { normalizeIdentifier, toEnglishDigits } from "@/lib/format";
import type { IdentifierType, MeterDTO } from "@/lib/types";

export type ParsedRow = {
  identifier: string;
  identifierType: IdentifierType;
  label: string | null;
  groupName: string | null;
};

export type ParseResult = {
  fileName: string;
  sheetName: string;
  rows: ParsedRow[];
  totalRows: number;
  invalidRows: { row: number; identifier: string; reason: string }[];
  duplicateInFile: number;
  preview: { identifier: string; identifierType: IdentifierType; label: string; groupName: string }[];
  detectedIdentifierColumn: string;
  headerFound: boolean;
};

function normalizeHeader(value: unknown): string {
  return toEnglishDigits(String(value ?? ""))
    .toLowerCase()
    .replace(/[\s_\-.():،/\\]/g, "")
    .replace(/\u200c/g, "")
    .trim();
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    return Number.isInteger(value) ? value.toFixed(0) : String(value);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "boolean") return value ? "بله" : "خیر";
  return String(value).trim();
}

const METER_HEADERS = [
  "شمارهبدنهکنتور",
  "شمارهبدنه",
  "بدنهکنتور",
  "شمارهکنتور",
  "شناسهکنتور",
  "کنتور",
  "شمارهاشتراک",
  "شناسهاشتراک",
  "meterid",
  "meternumber",
  "meterno",
  "meterserial",
  "meternum",
  "meter",
  "serial",
];

const BILL_HEADERS = [
  "شناسهقبض",
  "شمارهقبض",
  "شناسهپرداخت",
  "قبض",
  "billid",
  "billno",
  "billnumber",
  "bill",
  "paymentid",
];

const GENERIC_HEADERS = ["شناسه", "شماره", "identifier", "id", "code", "کد"];

const TYPE_HEADERS = ["نوعشناسه", "نوع", "type", "identifiertype", "kind"];
const LABEL_HEADERS = ["برچسب", "عنوان", "نامکنتور", "ناممشترک", "مشترک", "label", "title", "name", "alias"];
const GROUP_HEADERS = [
  "گروه",
  "دسته",
  "گروهساختمان",
  "ساختمان",
  "موقعیت",
  "مکان",
  "group",
  "groupname",
  "category",
  "location",
];

function findColumn(headers: string[], candidates: string[]): number {
  for (let i = 0; i < headers.length; i += 1) {
    if (headers[i] && candidates.includes(headers[i])) return i;
  }
  return -1;
}

function findColumnLoose(headers: string[], candidates: string[]): number {
  for (let i = 0; i < headers.length; i += 1) {
    if (!headers[i]) continue;
    if (candidates.some((candidate) => headers[i].includes(candidate) || candidate.includes(headers[i]))) {
      return i;
    }
  }
  return -1;
}

function detectType(value: string): IdentifierType | null {
  const normalized = normalizeHeader(value);
  if (!normalized) return null;
  if (normalized.includes("قبض") || normalized.includes("پرداخت") || normalized.includes("bill")) {
    return "bill";
  }
  if (normalized.includes("کنتور") || normalized.includes("بدنه") || normalized.includes("meter")) {
    return "meter";
  }
  return null;
}

export async function parseSpreadsheet(file: File): Promise<ParseResult> {
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("حجم فایل بیش از ۸ مگابایت است. فایل کوچک‌تری انتخاب کنید.");
  }
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!["xlsx", "xls", "csv", "txt"].includes(extension)) {
    throw new Error("فقط فایل‌های Excel (xlsx/xls) و CSV پشتیبانی می‌شوند.");
  }

  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: false });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("فایل انتخاب‌شده هیچ شیتی ندارد.");
  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    blankrows: false,
    defval: null,
    raw: true,
  });

  if (!matrix.length) throw new Error("فایل خالی است یا داده‌ای برای خواندن ندارد.");

  const scanLimit = Math.min(matrix.length, 8);
  let headerIndex = -1;
  let meterCol = -1;
  let billCol = -1;
  let genericCol = -1;
  let typeCol = -1;
  let labelCol = -1;
  let groupCol = -1;

  for (let i = 0; i < scanLimit; i += 1) {
    const headers = (matrix[i] ?? []).map((cell) => normalizeHeader(cell));
    const meter = findColumn(headers, METER_HEADERS);
    const bill = findColumn(headers, BILL_HEADERS);
    const meterLoose = meter >= 0 ? meter : findColumnLoose(headers, ["کنتور", "بدنه", "meter"]);
    const billLoose = bill >= 0 ? bill : findColumnLoose(headers, ["قبض", "پرداخت", "bill"]);
    if (meter >= 0 || bill >= 0 || meterLoose >= 0 || billLoose >= 0) {
      headerIndex = i;
      meterCol = meter >= 0 ? meter : meterLoose;
      billCol = bill >= 0 ? bill : billLoose;
      genericCol = findColumn(headers, GENERIC_HEADERS);
      typeCol = findColumn(headers, TYPE_HEADERS);
      labelCol = findColumn(headers, LABEL_HEADERS);
      groupCol = findColumn(headers, GROUP_HEADERS);
      break;
    }
  }

  let headerFound = headerIndex >= 0;
  let dataStart = headerFound ? headerIndex + 1 : 0;
  let headers: string[] = headerFound
    ? (matrix[headerIndex] ?? []).map((cell) => cellText(cell))
    : (matrix[0] ?? []).map((_, index) => `ستون ${index + 1}`);

  if (!headerFound) {
    // سرستون پیدا نشد: ستونی که بیشترین مقدار رقمی دارد به‌عنوان شناسه انتخاب می‌شود
    const sample = matrix.slice(0, 40);
    const width = Math.max(...sample.map((row) => (row ?? []).length));
    let bestCol = -1;
    let bestScore = 0;
    for (let col = 0; col < width; col += 1) {
      const score = sample.reduce((acc, row) => {
        const value = normalizeIdentifier(cellText((row ?? [])[col]));
        return acc + (value.length >= 6 ? 1 : 0);
      }, 0);
      if (score > bestScore) {
        bestScore = score;
        bestCol = col;
      }
    }
    if (bestCol < 0) {
      throw new Error(
        "ستون شناسه پیدا نشد. فایل باید ستونی با عنوان «شماره بدنه کنتور» یا «شناسه قبض» داشته باشد.",
      );
    }
    genericCol = bestCol;
    headers = headers.map((title, index) => (index === bestCol ? "شناسه (تشخیص خودکار)" : title));
  }

  if (meterCol < 0 && billCol < 0 && genericCol < 0) {
    throw new Error(
      "ستون شناسه پیدا نشد. عنوان ستون را به «شماره بدنه کنتور» یا «شناسه قبض» تغییر دهید.",
    );
  }

  const rows: ParsedRow[] = [];
  const invalidRows: { row: number; identifier: string; reason: string }[] = [];
  const seen = new Set<string>();
  let duplicateInFile = 0;

  for (let i = dataStart; i < matrix.length; i += 1) {
    const row = matrix[i] ?? [];
    const meterValue = meterCol >= 0 ? normalizeIdentifier(cellText(row[meterCol])) : "";
    const billValue = billCol >= 0 ? normalizeIdentifier(cellText(row[billCol])) : "";
    const genericValue = genericCol >= 0 ? normalizeIdentifier(cellText(row[genericCol])) : "";

    let identifier = "";
    let identifierType: IdentifierType = "meter";

    if (meterValue) {
      identifier = meterValue;
      identifierType = "meter";
    } else if (billValue) {
      identifier = billValue;
      identifierType = "bill";
    } else if (genericValue) {
      identifier = genericValue;
      identifierType = genericValue.length > 13 ? "bill" : "meter";
    }

    if (!identifier) {
      const rawAny = [meterCol, billCol, genericCol]
        .filter((col) => col >= 0)
        .map((col) => cellText(row[col]))
        .find((value) => value.length > 0);
      if (rawAny) {
        invalidRows.push({ row: i + 1, identifier: rawAny, reason: "شناسه فقط باید شامل رقم باشد." });
      }
      continue;
    }

    if (identifier.length < 6 || identifier.length > 20) {
      invalidRows.push({
        row: i + 1,
        identifier,
        reason: "طول شناسه باید بین ۶ تا ۲۰ رقم باشد.",
      });
      continue;
    }
    if (seen.has(identifier)) {
      duplicateInFile += 1;
      continue;
    }
    seen.add(identifier);

    const explicitType = typeCol >= 0 ? detectType(cellText(row[typeCol])) : null;

    rows.push({
      identifier,
      identifierType: explicitType ?? identifierType,
      label: labelCol >= 0 ? cellText(row[labelCol]) || null : null,
      groupName: groupCol >= 0 ? cellText(row[groupCol]) || null : null,
    });
  }

  if (!rows.length && !invalidRows.length) {
    throw new Error("در فایل هیچ شناسه‌ای پیدا نشد. ستون‌ها را بررسی کنید.");
  }

  const detectedColumns = [meterCol, billCol, genericCol]
    .filter((col) => col >= 0)
    .map((col) => headers[col] || `ستون ${col + 1}`);

  return {
    fileName: file.name,
    sheetName,
    rows,
    totalRows: rows.length + invalidRows.length + duplicateInFile,
    invalidRows: invalidRows.slice(0, 30),
    duplicateInFile,
    preview: rows.slice(0, 5).map((row) => ({
      identifier: row.identifier,
      identifierType: row.identifierType,
      label: row.label ?? "",
      groupName: row.groupName ?? "",
    })),
    detectedIdentifierColumn: detectedColumns.join(" / ") || "—",
    headerFound,
  };
}

export async function downloadTemplate() {
  const XLSX = await import("xlsx");
  const data = [
    {
      "شماره بدنه کنتور": "1819412638343",
      "شناسه قبض": "",
      برچسب: "کنتور دفتر مرکزی",
      گروه: "اداری",
    },
    {
      "شماره بدنه کنتور": "",
      "شناسه قبض": "1234567890123",
      برچسب: "واحد ۲ - طبقه دوم",
      گروه: "ساختمان اصلی",
    },
    {
      "شماره بدنه کنتور": "2456789012345",
      "شناسه قبض": "",
      برچسب: "کارگاه",
      گروه: "تولید",
    },
  ];
  const sheet = XLSX.utils.json_to_sheet(data);
  sheet["!cols"] = [{ wch: 22 }, { wch: 20 }, { wch: 26 }, { wch: 18 }];
  const workbook = XLSX.utils.book_new();
  workbook.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(workbook, sheet, "کنتورها");
  XLSX.writeFile(workbook, "barghino-template.xlsx");
}

export async function exportMetersToExcel(meters: MeterDTO[]) {
  const XLSX = await import("xlsx");
  const typeLabel = (type: string) => (type === "bill" ? "شناسه قبض" : "شماره بدنه کنتور");
  const statusLabel: Record<string, string> = {
    paid: "پرداخت‌شده",
    unpaid: "پرداخت‌نشده",
    overdue: "معوق",
  };
  const rows = meters.map((meter, index) => {
    const reading = meter.reading;
    return {
      ردیف: index + 1,
      برچسب: meter.label ?? "",
      گروه: meter.groupName ?? "",
      "شناسه واردشده": meter.identifier,
      "نوع شناسه": typeLabel(meter.identifierType),
      "شماره بدنه کنتور": reading?.meterNumber ?? "",
      "شناسه قبض": reading?.billId ?? "",
      "نام مشترک": reading?.customerName ?? "",
      استان: reading?.province ?? "",
      شهر: reading?.city ?? "",
      "بدهی (تومان)": reading?.debtAmount ?? "",
      "مصرف دوره (kWh)": reading?.consumptionKwh ?? "",
      "مصرف دوره قبل (kWh)": reading?.previousConsumptionKwh ?? "",
      "وضعیت قبض": reading ? statusLabel[reading.billStatus] ?? reading.billStatus : "استعلام نشده",
      دوره: reading?.periodLabel ?? "",
      "مهلت پرداخت": reading?.dueDate ? reading.dueDate.slice(0, 10) : "",
      آدرس: reading?.address ?? "",
      "خطای استعلام": meter.lastError ?? "",
    };
  });
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet["!cols"] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 16 },
    { wch: 18 },
    { wch: 20 },
    { wch: 18 },
    { wch: 18 },
    { wch: 20 },
    { wch: 12 },
    { wch: 12 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 34 },
    { wch: 30 },
  ];
  const workbook = XLSX.utils.book_new();
  workbook.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(workbook, sheet, "گزارش کنتورها");
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate(),
  ).padStart(2, "0")}`;
  XLSX.writeFile(workbook, `barghino-report-${stamp}.xlsx`);
}
