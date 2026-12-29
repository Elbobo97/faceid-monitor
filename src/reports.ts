// Excel (CSV) hisobotlari: panel ham, Telegram bot ham shu yerdan foydalanadi.

import { dateRange, personTotals, STATUS_CODE, STATUS_NAMES, type DayJournal, type JournalRow, type PersonTotals } from "./journal.ts";
import { localTime } from "./time.ts";

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const tm = (d: Date | null) => (d ? localTime(d) : "");
/** BOM: Excel o'zbek va kirill harflarini to'g'ri ochadi. */
const BOM = "﻿";

/** Oyning hamma sanalari ("2026-12" -> 2026-12-01 ... 2026-12-31). */
export function monthDates(oy: string): string[] {
  const [y, m] = oy.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return dateRange(`${oy}-01`, `${oy}-${String(last).padStart(2, "0")}`);
}

export interface TabelData {
  list: [string, { name: string; dept: string | null; codes: Map<string, JournalRow> }][];
  totals: Map<string, PersonTotals>;
}

export function buildTabel(days: DayJournal[]): TabelData {
  const byEmp = new Map<string, { name: string; dept: string | null; codes: Map<string, JournalRow> }>();
  for (const d of days) for (const r of d.rows) {
    const e = byEmp.get(r.employeeNo) ?? byEmp.set(r.employeeNo, { name: r.name, dept: r.department, codes: new Map() }).get(r.employeeNo)!;
    e.codes.set(r.date, r);
  }
  const totals = new Map(personTotals(days).map((t) => [t.employeeNo, t]));
  const list = [...byEmp.entries()].sort((a, b) => (a[1].dept ?? "￿").localeCompare(b[1].dept ?? "￿") || a[1].name.localeCompare(b[1].name));
  return { list, totals };
}

export function tabelCsv(oy: string, dates: string[], t: TabelData): string {
  const lines = [["ID", "F.I.Sh", "Bo'lim", ...dates.map((d) => d.slice(8)), "Keldi", "Kelmadi", "Kechikishlar", "Ishlagan (soat)"].map(cell).join(";")];
  for (const [emp, e] of t.list) {
    const x = t.totals.get(emp)!;
    lines.push([emp, e.name, e.dept ?? "", ...dates.map((d) => { const r = e.codes.get(d); return r ? STATUS_CODE[r.status] : ""; }),
      x.present, x.absent, x.lateCount, (x.workedMs / 3600000).toFixed(1)].map(cell).join(";"));
  }
  return BOM + `${cell(`Tabel ${oy}`)}\r\n` + lines.join("\r\n");
}

export function journalCsv(days: DayJournal[]): string {
  const lines = [["Sana", "ID", "F.I.Sh", "Bo'lim", "Lavozim", "Smena", "Holat", "Keldi", "Ketdi", "Ichkarida (daq)", "Kechikish (daq)", "Erta ketish (daq)", "O'tishlar", "Izoh"].map(cell).join(";")];
  for (const d of days) for (const r of d.rows) lines.push([r.date, r.employeeNo, r.name, r.department ?? "", r.position, r.shiftName, STATUS_NAMES[r.status],
    tm(r.firstIn), r.stillInside ? "" : tm(r.lastOut), Math.round(r.insideMs / 60000), r.late ? r.lateMin : 0,
    r.early ? r.earlyMin : 0, r.passes, r.note ?? ""].map(cell).join(";"));
  return BOM + lines.join("\r\n");
}
