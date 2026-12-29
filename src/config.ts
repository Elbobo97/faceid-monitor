// Sozlamalar muhit o'zgaruvchilaridan (.env) va qurilmalar ro'yxati devices.json dan o'qiladi.

import { readFileSync } from "node:fs";
import { parseHHMM, parseWorkDays } from "./time.ts";
import type { DeviceConfig } from "./types.ts";

export interface AppConfig {
  /** Panel va xabarlarda ko'rinadigan tashkilot nomi. */
  orgName: string;
  /** Berilsa PostgreSQL, aks holda SQLite fayli (dbFile). */
  databaseUrl?: string;
  dbFile: string;
  devicesFile: string;
  webPort: number;
  webUser: string;
  webPassword: string;
  telegramToken?: string;
  telegramChatIds: string[];
  statusIntervalSec: number;
  eventsIntervalSec: number;
  offlineAfterFails: number;
  workStartMin: number;
  /** Ish tugashi (asosiy smena). Erta ketish va "chiqish yozilmagan" shu bo'yicha hisoblanadi. */
  workEndMin: number;
  /** Ish kunlari: 1 dushanba ... 7 yakshanba. */
  workDays: Set<number>;
  lateGraceMin: number;
  dailyReportMin: number | null;
  /** Birinchi ishga tushishda necha kun orqaga hodisalar tortiladi. */
  backfillDays: number;
  syncPersonsHours: number;
}

const env = (k: string, d?: string) => process.env[k] ?? d;

/** Musbat son. Bo'sh bo'lsa odatiy qiymat, noto'g'ri bo'lsa aniq xato (aks holda terminallarga to'xtovsiz so'rov ketardi). */
function num(k: string, d: number, min: number): number {
  const s = process.env[k]?.trim();
  if (!s) return d;
  const n = Number(s);
  if (!Number.isFinite(n) || n < min) throw new Error(`${k}: ${min} yoki undan katta son bo'lishi kerak, berilgani "${s}"`);
  return n;
}

export function loadConfig(): AppConfig {
  return {
    orgName: env("ORG_NAME", "")!.trim(),
    databaseUrl: env("DATABASE_URL") || undefined,
    dbFile: env("DB_FILE") || "./data/faceid.db",
    devicesFile: env("DEVICES_FILE", "./devices.json")!,
    webPort: num("WEB_PORT", 8090, 1),
    webUser: env("WEB_USER", "admin")!,
    webPassword: env("WEB_PASSWORD", "")!,
    telegramToken: env("TELEGRAM_BOT_TOKEN") || undefined,
    telegramChatIds: (env("TELEGRAM_CHAT_ID", "") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    statusIntervalSec: num("STATUS_INTERVAL_SEC", 30, 5),
    eventsIntervalSec: num("EVENTS_INTERVAL_SEC", 60, 5),
    offlineAfterFails: num("OFFLINE_AFTER_FAILS", 3, 1),
    workStartMin: parseHHMM(env("WORK_START") || "09:00"),
    workEndMin: parseHHMM(env("WORK_END") || "18:00"),
    workDays: parseWorkDays(env("WORK_DAYS") || "1-6"),
    lateGraceMin: num("LATE_GRACE_MIN", 10, 0),
    dailyReportMin: env("DAILY_REPORT_TIME", "18:30") ? parseHHMM(env("DAILY_REPORT_TIME", "18:30")!) : null,
    backfillDays: num("BACKFILL_DAYS", 3, 0),
    syncPersonsHours: num("SYNC_PERSONS_HOURS", 6, 1),
  };
}

export function loadDevices(file: string): DeviceConfig[] {
  const raw = JSON.parse(readFileSync(file, "utf8")) as DeviceConfig[];
  if (!Array.isArray(raw)) throw new Error(`${file}: qurilmalar ro'yxati (massiv) bo'lishi kerak`);
  const codes = new Set<string>();
  for (const d of raw) {
    if (!d.code || !d.name || !d.host) throw new Error(`${file}: har bir qurilmada code, name va host bo'lishi shart`);
    if (codes.has(d.code)) throw new Error(`${file}: "${d.code}" kodi takrorlangan`);
    codes.add(d.code);
    d.adapter ??= "hikvision";
    d.direction ??= "BOTH";
    if (!["IN", "OUT", "BOTH"].includes(d.direction)) throw new Error(`${d.code}: direction IN, OUT yoki BOTH bo'lishi kerak`);
  }
  return raw;
}
