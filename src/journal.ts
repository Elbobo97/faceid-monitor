// Davomat jurnali: har bir xodim uchun kun holati (vaqtida, kech, erta ketdi, kelmadi, ta'til ...)
// va davr bo'yicha yig'indilar (trend, intizom, bo'limlar reytingi, oylik tabel).
// Smena, bayram va ta'til hisobga olinadi. Faqat PASS va xodim raqami bor o'tishlar sanaladi.

import type { Admin, DaySchedule, Person } from "./admin/store.ts";
import type { Repo } from "./repo/types.ts";
import { localDate, localDayRange } from "./time.ts";
import type { EventRow } from "./types.ts";

export type DayStatus =
  | "TOLIQ"        // vaqtida keldi va vaqtida ketdi
  | "ISHDA"        // bugun, vaqtida kelgan, hali ishda
  | "KECH"         // kech keldi
  | "ERTA"         // erta ketdi
  | "TOLIQMAS"     // ham kech keldi, ham erta ketdi
  | "CHIQISH_YOQ"  // keldi, ketgani yozilmagan (ish vaqti tugagan)
  | "KELMADI"
  | "HALI_KELMADI" // bugun, ish vaqti hali tugamagan
  | "TATIL"        // ta'til, kasallik, safar ...
  | "DAM"          // dam olish yoki bayram kuni
  ;

export const STATUS_NAMES: Record<DayStatus, string> = {
  TOLIQ: "Ish kuni to'liq", ISHDA: "Ishda", KECH: "Kech keldi", ERTA: "Erta ketdi", TOLIQMAS: "Kech keldi, erta ketdi",
  CHIQISH_YOQ: "Chiqish yozilmagan", KELMADI: "Kelmadi", HALI_KELMADI: "Hali kelmadi", TATIL: "Ta'til/kasallik", DAM: "Dam olish",
};

/** Tabel uchun bir harfli belgi. */
export const STATUS_CODE: Record<DayStatus, string> = {
  TOLIQ: "+", ISHDA: "+", KECH: "K", ERTA: "E", TOLIQMAS: "KE", CHIQISH_YOQ: "?", KELMADI: "—", HALI_KELMADI: "", TATIL: "T", DAM: "D",
};

export interface JournalRow {
  date: string;
  employeeNo: string;
  name: string;
  departmentId: string | null;
  department: string | null;
  position: string;
  shiftName: string;
  status: DayStatus;
  /** DAM bo'lsa: bayram nomi; TATIL bo'lsa: ta'til turi. */
  note: string | null;
  firstIn: Date | null;
  lastOut: Date | null;
  insideMs: number;
  passes: number;
  lateMin: number;
  earlyMin: number;
  late: boolean;
  early: boolean;
  stillInside: boolean;
  /** Kirgan va chiqqan terminal: "Asosiy kirish → Asosiy chiqish". */
  doors: string;
  workday: boolean;
}

export interface DayJournal {
  date: string;
  /** Hamma uchun dam olish yoki bayram (asosiy smena bo'yicha). */
  dayOff: boolean;
  holiday: string | null;
  rows: JournalRow[];
  /** O'tgan kun, lekin hech bir terminaldan o'tish yo'q (tizim hali ishlamagan yoki terminallar o'chiq): hisobga olinmaydi. */
  noData: boolean;
  counts: Record<DayStatus, number> & { kelgan: number; kech: number; erta: number; jami: number; ichkarida: number };
  /** Xodim raqami yo'q yoki tanilmagan urinishlar. */
  unknown: number;
}

export interface JournalOptions {
  now: Date;
  /** Faqat shu bo'limlar (rahbar uchun). */
  departmentIds?: Set<string> | null;
  employeeNo?: string | null;
}

const MIN = 60_000;

/** Bir kishining bir kundagi o'tishlaridan holat chiqaradi. */
export function dayRow(date: string, p: Person, s: DaySchedule, list: EventRow[], now: Date,
  leave: { typeName: string } | null): JournalRow {
  const [d0] = localDayRange(date);
  const rel = (t: Date) => Math.round((t.getTime() - d0.getTime()) / MIN);
  const ins = list.filter((e) => e.direction === "IN");
  const outs = list.filter((e) => e.direction === "OUT");
  const base = {
    date, employeeNo: p.employeeNo, name: p.name, departmentId: p.departmentId, department: p.department, position: p.position,
    shiftName: s.shift.name, workday: s.workday,
  };
  if (!list.length) {
    const nowRel = rel(now);
    const status: DayStatus = leave ? "TATIL" : !s.workday ? "DAM" : nowRel < s.endMin ? "HALI_KELMADI" : "KELMADI";
    return { ...base, status, note: leave?.typeName ?? s.holiday ?? null, firstIn: null, lastOut: null, insideMs: 0, passes: 0,
      lateMin: 0, earlyMin: 0, late: false, early: false, stillInside: false, doors: "" };
  }
  const firstEv = ins[0] ?? list[0];
  const firstIn = firstEv.time;
  const lastOutEv = outs.length ? outs[outs.length - 1] : (list.length > 1 ? list[list.length - 1] : null);
  const lastOut = lastOutEv && lastOutEv.time > firstIn ? lastOutEv.time : null;

  let insideMs = 0;
  const hasDir = list.some((e) => e.direction);
  if (hasDir) {
    let open: Date | null = null;
    for (const e of list) {
      if (e.direction === "IN" && !open) open = e.time;
      else if (e.direction === "OUT" && open) { insideMs += e.time.getTime() - open.getTime(); open = null; }
    }
  } else if (lastOut) insideMs = lastOut.getTime() - firstIn.getTime();
  const lastDir = [...list].reverse().find((e) => e.direction);
  const stillInside = hasDir ? lastDir?.direction === "IN" : list.length === 1;

  // Kun chiqish bilan boshlangan bo'lsa, xodim avvaldan ichkarida bo'lgan: kechikish yo'q.
  const lateMin = s.workday && list[0].direction !== "OUT" ? Math.max(0, rel(firstIn) - s.startMin) : 0;
  const ended = rel(now) >= s.endMin;
  const left = !!lastOut && !stillInside;
  const earlyMin = s.workday && left ? Math.max(0, s.endMin - rel(lastOut!)) : 0;
  const late = lateMin > s.graceMin, early = earlyMin > s.graceMin;
  let status: DayStatus;
  if (leave) status = "TATIL";
  else if (!s.workday) status = "DAM";
  else if (!left && ended) status = "CHIQISH_YOQ";
  else if (late && early) status = "TOLIQMAS";
  else if (late) status = "KECH";
  else if (early) status = "ERTA";
  else status = left ? "TOLIQ" : "ISHDA";
  const doorIn = firstEv.deviceName, doorOut = lastOutEv && lastOut ? lastOutEv.deviceName : null;
  return {
    ...base, status, note: leave?.typeName ?? s.holiday ?? null, firstIn, lastOut, insideMs, passes: list.length,
    lateMin, earlyMin, late, early, stillInside, doors: doorOut ? `${doorIn} → ${doorOut}` : doorIn,
  };
}

function emptyCounts(): DayJournal["counts"] {
  const c: any = { kelgan: 0, kech: 0, erta: 0, jami: 0, ichkarida: 0 };
  for (const k of Object.keys(STATUS_NAMES)) c[k] = 0;
  return c;
}

/** Davr uchun hamma kunlar jurnali. Hodisalar bir marta o'qiladi. */
export async function buildJournal(repo: Repo, admin: Admin, dates: string[], o: JournalOptions): Promise<DayJournal[]> {
  if (!dates.length) return [];
  const sorted = [...dates].sort();
  const [from] = localDayRange(sorted[0]);
  const [, lastEnd] = localDayRange(sorted[sorted.length - 1]);
  const devices = await repo.listDevices();
  const excluded = new Set(devices.filter((d) => !d.forAttendance).map((d) => d.id));
  // Tungi smenalar ertasi kungi ketishni ham ko'rishi uchun 18 soat qo'shimcha olinadi.
  const events = (await repo.events({ from, to: new Date(lastEnd.getTime() + 18 * 3600_000) }))
    .filter((e) => !excluded.has(e.deviceId) && e.time <= o.now);
  const all = await admin.people();
  let people = all.filter((p) => p.tracked);
  if (o.departmentIds) people = people.filter((p) => p.departmentId && o.departmentIds!.has(p.departmentId));
  if (o.employeeNo) people = people.filter((p) => p.employeeNo === o.employeeNo);
  const sch = await admin.scheduler();
  const base = (await admin.shifts())[0];

  const byEmp = new Map<string, EventRow[]>();
  const unknownAll: EventRow[] = [];
  for (const e of events) {
    if (e.result === "PASS" && e.employeeNo) (byEmp.get(e.employeeNo) ?? byEmp.set(e.employeeNo, []).get(e.employeeNo)!).push(e);
    else if (e.result === "FAIL" || (e.result === "PASS" && !e.employeeNo)) unknownAll.push(e);
  }
  for (const l of byEmp.values()) l.sort((a, b) => a.time.getTime() - b.time.getTime());
  // Terminalda o'tgan, lekin xodimlar ro'yxatiga hali tushmagan odamlar ham jurnalda ko'rinsin
  // (ro'yxat har necha soatda yangilanadi). Bo'shagan va davomati yuritilmaydiganlar qo'shilmaydi.
  if (!o.departmentIds) {
    const known = new Set(all.map((p) => p.employeeNo));
    for (const [emp, list] of byEmp) {
      if (known.has(emp) || (o.employeeNo && emp !== o.employeeNo)) continue;
      people.push({ employeeNo: emp, name: list.find((e) => e.name)?.name || `ID ${emp}`, departmentId: null, department: null,
        position: "", shiftId: null, onTerminal: false, manual: false, dismissed: false, noTracking: false, tracked: true });
    }
  }
  const today = localDate(o.now);

  // Qaysi kunlarda umuman o'tish bo'lgan. Bo'lmagan o'tgan kunda hammani "kelmadi" deyish noto'g'ri bo'lardi.
  const activeDays = new Set(events.map((e) => localDate(e.time)));
  return sorted.map((date) => {
    const [d0, d1] = localDayRange(date);
    const rows: JournalRow[] = [];
    const noData = date < today && !activeDays.has(date);
    for (const p of date > today || noData ? [] : people) {
      const s = sch.schedule(p, date);
      // Kun oynasi: oddiy smena uchun sutka; tungi smena uchun boshlanishdan 4 soat oldin - tugashdan 6 soat keyin.
      const night = s.endMin > 1440;
      const wFrom = night ? new Date(d0.getTime() + (s.startMin - 240) * MIN) : d0;
      const wTo = night ? new Date(d0.getTime() + (s.endMin + 360) * MIN) : d1;
      const list = (byEmp.get(p.employeeNo) ?? []).filter((e) => e.time >= wFrom && e.time < wTo);
      rows.push(dayRow(date, p, s, list, o.now, sch.leaveOn(p.employeeNo, date)));
    }
    rows.sort((a, b) => (a.department ?? "￿").localeCompare(b.department ?? "￿") || a.name.localeCompare(b.name));
    const counts = emptyCounts();
    for (const r of rows) {
      counts[r.status]++;
      counts.jami++;
      if (r.passes) counts.kelgan++;
      if (r.late) counts.kech++;
      if (r.early) counts.erta++;
      if (r.stillInside && date === today) counts.ichkarida++;
    }
    const unknown = o.departmentIds || o.employeeNo ? 0 : unknownAll.filter((e) => e.time >= d0 && e.time < d1).length;
    const dayOff = !!sch.holidays.get(date) || base.daysOff.includes(new Date(`${date}T00:00:00Z`).getUTCDay() || 7);
    return { date, dayOff, holiday: sch.holidays.get(date) ?? null, rows, noData, counts, unknown };
  });
}

/** "2026-12-01" dan "2026-12-31" gacha sanalar ro'yxati (ko'pi bilan 366 kun). */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  let t = new Date(`${from}T00:00:00Z`).getTime();
  const end = new Date(`${to}T00:00:00Z`).getTime();
  while (t <= end && out.length < 366) { out.push(new Date(t).toISOString().slice(0, 10)); t += 86_400_000; }
  return out;
}

export function shiftDate(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

export interface PersonTotals {
  employeeNo: string;
  name: string;
  department: string | null;
  workdays: number;
  present: number;
  lateCount: number;
  lateMin: number;
  earlyCount: number;
  earlyMin: number;
  absent: number;
  noExit: number;
  leave: number;
  workedMs: number;
}

/** Davr bo'yicha har bir xodimning yig'indisi (intizom hisoboti va tabel uchun). */
export function personTotals(days: DayJournal[]): PersonTotals[] {
  const m = new Map<string, PersonTotals>();
  for (const d of days) for (const r of d.rows) {
    let t = m.get(r.employeeNo);
    if (!t) m.set(r.employeeNo, t = { employeeNo: r.employeeNo, name: r.name, department: r.department, workdays: 0, present: 0,
      lateCount: 0, lateMin: 0, earlyCount: 0, earlyMin: 0, absent: 0, noExit: 0, leave: 0, workedMs: 0 });
    if (r.workday && r.status !== "TATIL" && r.status !== "HALI_KELMADI") t.workdays++;
    if (r.passes) t.present++;
    if (r.late) { t.lateCount++; t.lateMin += r.lateMin; }
    if (r.early) { t.earlyCount++; t.earlyMin += r.earlyMin; }
    if (r.status === "KELMADI") t.absent++;
    if (r.status === "CHIQISH_YOQ") t.noExit++;
    if (r.status === "TATIL") t.leave++;
    t.workedMs += r.insideMs;
  }
  return [...m.values()];
}

export interface DeptRating {
  department: string;
  people: number;
  /** Ish kunlarida kelgan kunlar ulushi, %. */
  rate: number;
  absent: number;
  lateCount: number;
  avgLateMin: number;
}

/** Bo'limlar reytingi: eng past davomat tepada. */
export function deptRating(days: DayJournal[]): DeptRating[] {
  const m = new Map<string, { people: Set<string>; expected: number; came: number; absent: number; late: number; lateMin: number }>();
  for (const d of days) for (const r of d.rows) {
    const k = r.department ?? "Bo'limsiz";
    let x = m.get(k);
    if (!x) m.set(k, x = { people: new Set(), expected: 0, came: 0, absent: 0, late: 0, lateMin: 0 });
    x.people.add(r.employeeNo);
    if (!r.workday || r.status === "TATIL" || r.status === "HALI_KELMADI") continue;
    x.expected++;
    if (r.passes) x.came++;
    if (r.status === "KELMADI") x.absent++;
    if (r.late) { x.late++; x.lateMin += r.lateMin; }
  }
  return [...m.entries()].map(([department, x]) => ({
    department, people: x.people.size, rate: x.expected ? Math.round((x.came / x.expected) * 1000) / 10 : 100,
    absent: x.absent, lateCount: x.late, avgLateMin: x.late ? Math.round(x.lateMin / x.late) : 0,
  })).sort((a, b) => a.rate - b.rate || b.absent - a.absent);
}

/** Ketma-ket necha ish kuni kelmagan (oxirgi kundan orqaga). */
export function absentStreaks(days: DayJournal[]): { employeeNo: string; name: string; department: string | null; days: number; lastSeen: string | null }[] {
  const byEmp = new Map<string, JournalRow[]>();
  for (const d of days) for (const r of d.rows) (byEmp.get(r.employeeNo) ?? byEmp.set(r.employeeNo, []).get(r.employeeNo)!).push(r);
  const out = [];
  for (const [emp, rows] of byEmp) {
    rows.sort((a, b) => b.date.localeCompare(a.date));
    let n = 0; let lastSeen: string | null = null;
    for (const r of rows) {
      if (r.passes) { lastSeen = r.date; break; }
      if (r.status === "KELMADI") n++;
      else if (r.status === "TATIL") break;
    }
    if (n) out.push({ employeeNo: emp, name: rows[0].name, department: rows[0].department, days: n, lastSeen });
  }
  return out.sort((a, b) => b.days - a.days);
}
