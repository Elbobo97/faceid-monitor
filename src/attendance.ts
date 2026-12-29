// Kunlik davomat hisobi. Faqat muvaffaqiyatli (PASS) va xodim raqami bor o'tishlar hisobga olinadi.

import { localMinutesOfDay, weekday } from "./time.ts";
import type { EventRow, PersonRow } from "./types.ts";

export interface AttendanceRow {
  employeeNo: string;
  name: string;
  department: string | null;
  firstIn: Date | null;
  lastOut: Date | null;
  /** Ichkarida bo'lgan taxminiy vaqt (kirish-chiqish juftliklari bo'yicha), ms. */
  insideMs: number;
  passes: number;
  late: boolean;
  lateMin: number;
  /** Oxirgi o'tish kirish bo'lsa: hali binoda. */
  stillInside: boolean;
  devices: string[];
}

export interface AttendanceReport {
  date: string;
  /** Dam olish kuni: kelganlar ko'rinadi, kechikish va "kelmadi" hisoblanmaydi. */
  dayOff: boolean;
  rows: AttendanceRow[];
  absent: PersonRow[];
  totals: { present: number; late: number; absent: number; stillInside: number; failed: number };
}

export interface AttendanceOptions {
  /** Ish boshlanishi, sutka boshidan daqiqalarda (09:00 = 540). */
  workStartMin: number;
  /** Necha daqiqa kechikish "kechikdi" hisoblanmaydi. */
  graceMin: number;
  /** Ish kunlari (1 dushanba ... 7 yakshanba). Berilmasa, har kuni ish kuni. */
  workDays?: Set<number>;
  /** Davomatga kirmaydigan qurilmalar (masalan yotoqxona). */
  excludeDeviceIds?: Set<number>;
}

/** events: o'sha kunning hamma hodisalari (vaqt bo'yicha tartiblangan bo'lishi shart emas). */
export function buildAttendance(
  date: string, events: EventRow[], persons: PersonRow[], o: AttendanceOptions,
): AttendanceReport {
  const dayOff = o.workDays ? !o.workDays.has(weekday(date)) : false;
  const counted = o.excludeDeviceIds?.size ? events.filter((e) => !o.excludeDeviceIds!.has(e.deviceId)) : events;
  const passes = counted.filter((e) => e.result === "PASS" && e.employeeNo)
    .sort((a, b) => a.time.getTime() - b.time.getTime());
  const failed = counted.filter((e) => e.result === "FAIL").length;

  const byEmp = new Map<string, EventRow[]>();
  for (const e of passes) {
    const k = e.employeeNo!;
    (byEmp.get(k) ?? byEmp.set(k, []).get(k)!).push(e);
  }
  const personMap = new Map(persons.map((p) => [p.employeeNo, p]));

  const rows: AttendanceRow[] = [];
  for (const [emp, list] of byEmp) {
    const p = personMap.get(emp);
    const ins = list.filter((e) => e.direction === "IN");
    const outs = list.filter((e) => e.direction === "OUT");
    const firstIn = (ins[0] ?? list[0]).time;
    // Yo'nalish noma'lum bo'lsa, oxirgi o'tish chiqish deb olinadi (faqat birinchidan keyin bo'lsa).
    const lastOutEv = outs.length ? outs[outs.length - 1] : (list.length > 1 ? list[list.length - 1] : null);
    const lastOut = lastOutEv && lastOutEv.time > firstIn ? lastOutEv.time : null;

    // Ichkarida bo'lgan vaqt: har bir IN dan keyingi birinchi OUT gacha.
    let insideMs = 0;
    let openIn: Date | null = null;
    const hasDirections = list.some((e) => e.direction);
    if (hasDirections) {
      for (const e of list) {
        if (e.direction === "IN" && !openIn) openIn = e.time;
        else if (e.direction === "OUT" && openIn) { insideMs += e.time.getTime() - openIn.getTime(); openIn = null; }
      }
    } else if (lastOut) {
      insideMs = lastOut.getTime() - firstIn.getTime();
    }
    const lastDirectional = [...list].reverse().find((e) => e.direction);
    const stillInside = hasDirections ? lastDirectional?.direction === "IN" : list.length === 1;

    // Kunning birinchi o'tishi chiqish bo'lsa, xodim avvaldan ichkarida bo'lgan: kechikish yo'q.
    const startMin = localMinutesOfDay(firstIn);
    const lateMin = dayOff || list[0].direction === "OUT" ? 0 : Math.max(0, startMin - o.workStartMin);
    rows.push({
      employeeNo: emp,
      name: p?.name || list.find((e) => e.name)?.name || `ID ${emp}`,
      department: p?.department ?? null,
      firstIn, lastOut, insideMs, passes: list.length,
      late: lateMin > o.graceMin, lateMin,
      stillInside,
      devices: [...new Set(list.map((e) => e.deviceName))],
    });
  }
  rows.sort((a, b) => a.firstIn!.getTime() - b.firstIn!.getTime());

  const absent = dayOff ? [] : persons.filter((p) => p.active && !byEmp.has(p.employeeNo));
  return {
    date, dayOff, rows, absent,
    totals: {
      present: rows.length,
      late: rows.filter((r) => r.late).length,
      absent: absent.length,
      stillInside: rows.filter((r) => r.stillInside).length,
      failed,
    },
  };
}
