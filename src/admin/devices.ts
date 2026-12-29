// Qurilmalar ro'yxati bazada saqlanadi va paneldan boshqariladi.
// Birinchi ishga tushishda devices.json (bo'lsa) bazaga ko'chiriladi, keyin fayl o'qilmaydi.
// Terminal parollari shifrlangan holda yoziladi (secrets.ts).

import { existsSync } from "node:fs";
import { loadDevices } from "../config.ts";
import type { DeviceConfig, Direction } from "../types.ts";
import { decrypt, encrypt } from "./secrets.ts";
import type { Admin, StoredDevice } from "./store.ts";

export function toStored(d: DeviceConfig): StoredDevice {
  const { password, ...rest } = d;
  return { ...rest, passwordEnc: password ? encrypt(password) : null };
}

export function toConfig(d: StoredDevice): DeviceConfig {
  const { passwordEnc, ...rest } = d;
  return { ...rest, password: decrypt(passwordEnc) ?? "" };
}

/** Bazadagi qurilmalar. Baza bo'sh bo'lsa va fayl bo'lsa, fayldan bir marta ko'chiradi. */
export async function loadDeviceConfigs(admin: Admin, file?: string): Promise<{ devices: DeviceConfig[]; imported: boolean }> {
  const stored = await admin.storedDevices();
  if (stored) return { devices: stored.map(toConfig), imported: false };
  if (!file || !existsSync(file)) return { devices: [], imported: false };
  const list = loadDevices(file);
  await admin.saveStoredDevices(list.map(toStored));
  await admin.log("tizim", "Qurilmalar fayldan ko'chirildi", file, `${list.length} ta`);
  return { devices: list, imported: true };
}

export interface DeviceInput {
  code: string; name: string; location: string; host: string; port: number; https: boolean;
  username: string; password: string | null; direction: Direction; inReaderNo: number; attendance: boolean; enabled: boolean;
}

/** Paneldan kelgan qiymatlarni tekshiradi. Xato bo'lsa sababini qaytaradi. */
export function validateDevice(d: DeviceInput, others: StoredDevice[]): string | null {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(d.code)) return "Kod: 1-32 belgi, harf, raqam, - yoki _";
  if (others.some((o) => o.code === d.code)) return `"${d.code}" kodi band`;
  if (!d.name) return "Nomi bo'sh";
  if (!/^[A-Za-z0-9.:-]{1,253}$/.test(d.host)) return "IP manzil yoki nom noto'g'ri (http:// kerak emas)";
  if (!Number.isInteger(d.port) || d.port < 1 || d.port > 65535) return "Port 1-65535";
  if (!["IN", "OUT", "BOTH"].includes(d.direction)) return "Yo'nalishni tanlang";
  if (!Number.isInteger(d.inReaderNo) || d.inReaderNo < 1 || d.inReaderNo > 8) return "Kirish o'quvchisi raqami 1-8";
  if (others.some((o) => o.host === d.host && (o.port ?? 80) === d.port && o.enabled !== false)) return `${d.host}:${d.port} boshqa qurilmada yozilgan`;
  return null;
}
