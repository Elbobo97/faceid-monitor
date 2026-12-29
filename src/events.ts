// Hikvision kirish nazorati hodisalarini tasniflash.
// major 5 = "Event". minor kodlari Hikvision ISAPI hujjatidagi MINOR_* qiymatlari.
// Proshivkaga qarab kodlar farq qilishi mumkin: noma'lum kod ham saqlanadi va
// "kod 5/xx" deb ko'rsatiladi, shunda keyin jadvalga qo'shish oson.

import type { Direction, EventResult, RawAccessEvent } from "./types.ts";

const MINOR: Record<number, { result: EventResult; label: string }> = {
  0x01: { result: "PASS", label: "Karta bilan o'tdi" },
  0x02: { result: "PASS", label: "Karta va parol bilan o'tdi" },
  0x03: { result: "FAIL", label: "Karta va parol xato" },
  0x06: { result: "FAIL", label: "Kartaga ruxsat yo'q" },
  0x07: { result: "FAIL", label: "Karta vaqti mos emas" },
  0x08: { result: "FAIL", label: "Karta muddati tugagan" },
  0x09: { result: "FAIL", label: "Karta ro'yxatda yo'q" },
  0x15: { result: "OTHER", label: "Eshik ochildi" },
  0x16: { result: "OTHER", label: "Eshik yopildi" },
  0x26: { result: "PASS", label: "Barmoq izi bilan o'tdi" },
  0x27: { result: "FAIL", label: "Barmoq izi mos kelmadi" },
  0x4b: { result: "PASS", label: "Yuz bilan o'tdi" },
  0x4c: { result: "FAIL", label: "Yuz tanilmadi" },
};

export function classify(ev: Pick<RawAccessEvent, "major" | "minor">): { result: EventResult; label: string } {
  if (ev.major === 5 && MINOR[ev.minor]) return MINOR[ev.minor];
  return { result: "OTHER", label: `Hodisa (kod ${ev.major}/${ev.minor})` };
}

/**
 * O'tish yo'nalishini aniqlaydi, ustuvorlik tartibida:
 * 1) qurilmaning davomat holati (checkIn/checkOut), 2) qurilma yo'nalishi,
 * 3) BOTH bo'lsa, o'quvchi raqami. Aniqlab bo'lmasa null (davomatda vaqt tartibi bo'yicha hisoblanadi).
 */
export function resolveDirection(
  ev: Pick<RawAccessEvent, "attendanceStatus" | "readerNo">,
  device: { direction: Direction; inReaderNo: number },
): "IN" | "OUT" | null {
  const a = ev.attendanceStatus?.toLowerCase();
  if (a === "checkin" || a === "breakin" || a === "overtimein") return "IN";
  if (a === "checkout" || a === "breakout" || a === "overtimeout") return "OUT";
  if (device.direction === "IN") return "IN";
  if (device.direction === "OUT") return "OUT";
  if (ev.readerNo != null) return ev.readerNo === device.inReaderNo ? "IN" : "OUT";
  return null;
}
