// Vaqt yordamchilari. Tizim Asia/Samarkand (UTC+05:00) vaqtida ishlaydi,
// yozgi vaqt yo'q, shuning uchun qat'iy siljish yetarli.

export const TZ_OFFSET_MIN = Number(process.env.TZ_OFFSET_MIN ?? 300);

const pad = (n: number, l = 2) => String(Math.trunc(Math.abs(n))).padStart(l, "0");

function offsetString(min = TZ_OFFSET_MIN): string {
  const sign = min >= 0 ? "+" : "-";
  return `${sign}${pad(Math.abs(min) / 60)}:${pad(Math.abs(min) % 60)}`;
}

/** Sanani mahalliy vaqtda bo'laklarga ajratadi. */
function localParts(d: Date) {
  const t = new Date(d.getTime() + TZ_OFFSET_MIN * 60_000);
  return {
    y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(),
    h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds(),
  };
}

/** "2026-12-28" ko'rinishidagi mahalliy sana. */
export function localDate(d: Date): string {
  const p = localParts(d);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
}

/** "09:05" ko'rinishidagi mahalliy vaqt. */
export function localTime(d: Date, withSeconds = false): string {
  const p = localParts(d);
  return withSeconds ? `${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}` : `${pad(p.h)}:${pad(p.mi)}`;
}

/** Mahalliy sutkaning boshidan beri o'tgan daqiqalar. */
export function localMinutesOfDay(d: Date): number {
  const p = localParts(d);
  return p.h * 60 + p.mi;
}

/** Hikvision ISAPI kutadigan format: 2026-12-28T09:00:00+05:00 */
export function isapiTime(d: Date): string {
  const p = localParts(d);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}${offsetString()}`;
}

/** Mahalliy sana uchun [boshi, oxiri) oralig'i, UTC Date sifatida. */
export function localDayRange(date: string): [Date, Date] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Noto'g'ri sana: ${date}`);
  const start = new Date(`${date}T00:00:00${offsetString()}`);
  return [start, new Date(start.getTime() + 86_400_000)];
}

/** "09:00" -> 540 */
export function parseHHMM(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) throw new Error(`Vaqt HH:MM ko'rinishida bo'lishi kerak: ${s}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** "2026-12-28" -> 1. Hafta kuni: 1 dushanba ... 7 yakshanba. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

/** "1-6" yoki "1,2,3,6" -> ish kunlari to'plami (1 dushanba ... 7 yakshanba). */
export function parseWorkDays(s: string): Set<number> {
  const days = new Set<number>();
  for (const part of s.split(",")) {
    const m = /^\s*([1-7])(?:\s*-\s*([1-7]))?\s*$/.exec(part);
    const a = Number(m?.[1]), b = Number(m?.[2] ?? m?.[1]);
    if (!m || b < a) throw new Error(`WORK_DAYS: "1-6" yoki "1,2,3" ko'rinishida bo'lishi kerak (1 dushanba, 7 yakshanba), berilgani "${s}"`);
    for (let d = a; d <= b; d++) days.add(d);
  }
  return days;
}

/** 125 daqiqa -> "2 soat 5 daq" */
export function humanDuration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "1 daqiqadan kam";
  const h = Math.floor(min / 60), m = min % 60;
  if (h === 0) return `${m} daq`;
  if (h < 24) return m ? `${h} soat ${m} daq` : `${h} soat`;
  const days = Math.floor(h / 24);
  return `${days} kun ${h % 24} soat`;
}

/** Hikvision vaqt satrini o'qiydi. Siljish yo'q bo'lsa, mahalliy vaqt deb hisoblaydi. */
export function parseDeviceTime(s: string): Date {
  const hasZone = /([+-]\d{2}:?\d{2}|Z)$/.test(s);
  const d = new Date(hasZone ? s : `${s}${offsetString()}`);
  if (Number.isNaN(d.getTime())) throw new Error(`Qurilma vaqtini o'qib bo'lmadi: ${s}`);
  return d;
}
