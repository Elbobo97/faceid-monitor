// Panel sahifalari (faqat o'qish). O'zgartiruvchi amallar actions.ts da.

import { toConfig } from "../admin/devices.ts";
import { httpScan, localNetworks, parseRange, sadpScan, type FoundDevice } from "../discover.ts";
import { PERMS, type RolePerms } from "../admin/perms.ts";
import { effectiveSettings, type EnvSettings } from "../admin/settings.ts";
import type { Admin, Person } from "../admin/store.ts";
import { ROLE_NAMES, type Role } from "../admin/types.ts";
import {
  absentStreaks, buildJournal, dateRange, deptRating, personTotals, shiftDate, STATUS_CODE, STATUS_NAMES,
  type DayJournal, type DayStatus, type JournalRow,
} from "../journal.ts";
import { diskFree, listBackups, type BackupInfo } from "../health.ts";
import { buildTabel, journalCsv, monthDates, tabelCsv as tabelCsvText } from "../reports.ts";
import type { Repo } from "../repo/types.ts";
import { botLinks } from "../telegram/bot.ts";
import { humanDuration, localDate, localDayRange, localTime } from "../time.ts";
import type { DeviceRow, EventRow } from "../types.ts";
import { can, scopeOf, type SessionUser } from "./auth.ts";
import { arrivalChart, donutChart, esc, kpi, legend, nt, page, statusCell, trendChart } from "./html.ts";

export interface WebOptions {
  port: number;
  orgName?: string;
  user: string;
  password: string;
  workStartMin: number;
  workEndMin?: number;
  workDays?: Set<number>;
  lateGraceMin: number;
  now?: () => Date;
  /** .env dagi Telegram va hisobot sozlamalari (paneldagi qiymat ustun turadi). */
  env?: Partial<EnvSettings>;
  /** Tizim holati sahifasi uchun: SQLite fayli (PostgreSQL bo'lsa yo'q) va zaxira papkasi. */
  dbFile?: string | null;
  backupDir?: string;
  /** Servis kodi uchun ochiq kalit (testlarda boshqasi beriladi). Yo'q bo'lsa: src/servis/kalit.ts dagisi. */
  servicePublicKey?: string;
}

export interface Ctx {
  repo: Repo;
  admin: Admin;
  o: WebOptions;
  user: SessionUser;
  q: URLSearchParams;
  now: Date;
  env: EnvSettings;
}

export const dt = (d: Date | null) => (d ? `${localDate(d)} ${localTime(d)}` : "—");
export const tm = (d: Date | null) => (d ? localTime(d) : "—");
export const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const mins = (n: number) => (n ? `${n} daq` : "—");
const hours = (ms: number) => (ms ? `${Math.round(ms / 3600000)} soat` : "—");
const opt = (v: string, t: string, sel: boolean) => `<option value="${esc(v)}" ${sel ? "selected" : ""}>${esc(t)}</option>`;
const flashOf = (q: URLSearchParams) => (q.get("xabar") ? { ok: true, text: q.get("xabar")! } : q.get("xato") ? { ok: false, text: q.get("xato")! } : null);

export function render(c: Ctx, title: string, active: string, body: string, refreshSec?: number) {
  return page(title, active, body, { org: c.o.orgName, user: c.user, refreshSec, flash: flashOf(c.q) });
}

const isDate = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(localDayRange(s)[0].getTime());
export function parseDate(c: Ctx, key = "sana"): string {
  const s = c.q.get(key);
  return isDate(s) ? s : localDate(c.now);
}
/** Davr: ?dan=...&gacha=..., odatiy - oy boshidan bugungacha. Ko'pi bilan 366 kun. */
export function parsePeriod(c: Ctx): [string, string] {
  const today = localDate(c.now);
  let from = c.q.get("dan"), to = c.q.get("gacha");
  if (!isDate(to) || to > today) to = today;
  if (!isDate(from) || from > to) from = `${to.slice(0, 7)}-01`;
  return [from, to];
}

/** Rahbar faqat o'z bo'limini ko'radi; boshqalar ?bolim= bilan tanlashi mumkin. */
async function scope(c: Ctx): Promise<{ ids: Set<string> | null; selected: string }> {
  const own = scopeOf(c.user);
  const sel = c.q.get("bolim") ?? "";
  if (own) return { ids: sel && own.has(sel) ? new Set([sel]) : own, selected: sel && own.has(sel) ? sel : "" };
  return { ids: sel ? new Set([sel]) : null, selected: sel };
}

async function deptSelect(c: Ctx, selected: string, name = "bolim", allLabel = "Barcha bo'limlar") {
  const own = scopeOf(c.user);
  const depts = (await c.admin.departments()).filter((d) => !own || own.has(d.id));
  return `<select name="${name}">${opt("", allLabel, !selected)}${depts.map((d) => opt(d.id, d.name, d.id === selected)).join("")}</select>`;
}

// ---------- Qurilmalar ----------

function stateCell(d: DeviceRow): string {
  if (!d.enabled) return `<span class="pill mut">nazoratda emas</span>`;
  if (d.state === "ONLINE" && d.lastError) return `<span class="pill warn">xato</span>`;
  if (d.state === "ONLINE") return `<span class="pill ok">ishlayapti</span>`;
  if (d.state === "OFFLINE") return `<span class="pill bad">o'chiq</span>`;
  return `<span class="pill mut">tekshirilmoqda</span>`;
}
const DIR: Record<string, string> = { IN: "kirish", OUT: "chiqish" };

function devicesTable(devices: DeviceRow[], now: Date, full: boolean, edit = false): string {
  const rows = devices.map((d) => `<tr>
    <td><b>${edit ? `<a href="/qurilma?kod=${encodeURIComponent(d.code)}">${esc(d.name)}</a>` : esc(d.name)}</b><div class="small mut">${esc(d.code)}${d.location ? " · " + esc(d.location) : ""}</div></td>
    <td>${stateCell(d)}${d.state === "OFFLINE" && d.stateSince ? `<div class="small bad">${now.getTime() - d.stateSince.getTime() < 60_000 ? "hozirgina o'chdi" : humanDuration(now.getTime() - d.stateSince.getTime()) + " dan beri"}</div>` : ""}
      ${d.lastError ? `<div class="small mut">${esc(d.lastError)}</div>` : ""}</td>
    ${full ? `<td class="num">${esc(d.host)}<div class="small mut">${d.latencyMs != null ? d.latencyMs + " ms" : ""}</div></td>
    <td>${esc(d.model ?? "—")}<div class="small mut">${esc(d.firmwareVersion ?? "")}</div></td>
    <td class="num">${dt(d.lastOkAt)}</td>` : ""}
    <td class="num">${dt(d.lastEventAt)}</td>
    <td>${esc(d.direction === "BOTH" ? "kirish va chiqish" : DIR[d.direction])}${d.forAttendance ? "" : `<div class="small mut">davomatga kirmaydi</div>`}</td></tr>`).join("");
  return `<table><thead><tr><th>Terminal</th><th>Holat</th>${full ? "<th>IP</th><th>Model</th><th>Oxirgi javob</th>" : ""}<th>Oxirgi o'tish</th><th>Yo'nalish</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="7" class="mut">devices.json da qurilma yo'q</td></tr>`}</tbody></table>`;
}

export async function devicesPage(c: Ctx): Promise<string> {
  const devices = await c.repo.listDevices();
  const changes = await c.repo.statusChanges(30);
  const active = devices.filter((d) => d.enabled);
  const on = active.filter((d) => d.state === "ONLINE" && !d.lastError).length;
  const off = active.filter((d) => d.state === "OFFLINE").length;
  const log = changes.map((x) => `<tr><td class="num">${dt(x.at)}</td><td>${esc(x.deviceName)}</td>
    <td>${x.state === "ONLINE" ? `<span class="ok">ishga tushdi</span>` : x.state === "OFFLINE" ? `<span class="bad">o'chdi</span>` : esc(x.state)}</td>
    <td class="small mut">${esc(x.note ?? "")}</td></tr>`).join("");
  return render(c, "Qurilmalar", "/qurilmalar", `
    <div class="cards">
      <div class="card"><div class="n ok">${on}</div><div class="l">ishlayotgan terminal</div></div>
      <div class="card"><div class="n ${off ? "bad" : ""}">${off}</div><div class="l">o'chiq terminal</div></div>
      <div class="card"><div class="n">${active.length}</div><div class="l">nazoratdagi terminal</div></div>
    </div>
    ${can.editDevices(c.user) ? `<p class="f"><a class="btn" href="/qurilma">+ Qurilma qo'shish</a><a class="btn ghost" href="/qurilmalar/qidirish">Tarmoqdan qidirish</a> <span class="small mut">Tahrirlash uchun terminal nomini bosing.</span></p>` : ""}
    ${devicesTable(devices.filter((d) => d.enabled || c.q.get("hammasi") === "1"), c.now, true, can.editDevices(c.user))}
    ${devices.some((d) => !d.enabled) && c.q.get("hammasi") !== "1" ? `<p class="small"><a href="/qurilmalar?hammasi=1">Ro'yxatdan olib tashlangan qurilmalarni ham ko'rsatish</a></p>` : ""}
    <h2>Holat o'zgarishlari</h2>
    <table><thead><tr><th>Vaqt</th><th>Terminal</th><th>Hodisa</th><th>Izoh</th></tr></thead>
    <tbody>${log || `<tr><td colspan="4" class="mut">Hali o'zgarish yo'q</td></tr>`}</tbody></table>
    <p class="small mut">Sahifa har 30 soniyada yangilanadi.</p>`, 30);
}

// ---------- Bosh sahifa ----------

const TREND_ORDER: DayStatus[] = ["TOLIQ", "ISHDA", "KECH", "ERTA", "TOLIQMAS", "CHIQISH_YOQ", "TATIL", "KELMADI"];

export async function dashboardPage(c: Ctx): Promise<string> {
  const today = localDate(c.now);
  const days = Math.min(30, Math.max(7, Number(c.q.get("kun")) || 14));
  const { ids, selected } = await scope(c);
  const journal = await buildJournal(c.repo, c.admin, dateRange(shiftDate(today, -(days - 1)), today), { now: c.now, departmentIds: ids });
  const t = journal[journal.length - 1];
  const k = t.counts;
  const left = t.rows.filter((r) => r.lastOut && !r.stillInside).length;
  const showDev = can.devices(c.user);
  const devices = showDev ? (await c.repo.listDevices()).filter((d) => d.enabled) : [];
  const offline = devices.filter((d) => d.state === "OFFLINE");
  const yesterday = journal.length > 1 ? journal[journal.length - 2] : null;
  const streaks = absentStreaks(journal).filter((s) => s.days >= 3);
  const people = await c.admin.people();
  const noDept = can.editPeople(c.user) ? people.filter((p) => p.tracked && !p.departmentId).length : 0;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const j = (status: string, date = today) => `/davomat?sana=${date}${selected ? `&bolim=${esc(selected)}` : ""}&holat=${status}`;

  const attention: string[] = [];
  for (const d of offline) attention.push(`<li><span class="bad">Terminal o'chiq:</span> ${esc(d.name)}${d.stateSince ? ` · o'chganiga ${humanDuration(c.now.getTime() - d.stateSince.getTime())}` : ""} <a href="/qurilmalar">ko'rish</a></li>`);
  if (t.unknown) attention.push(`<li>Bugun <b>${t.unknown}</b> ta tanilmagan yoki ro'yxatda yo'q urinish <a href="/hodisalar?sana=${today}&natija=FAIL">hodisalar</a></li>`);
  if (yesterday?.counts.CHIQISH_YOQ) attention.push(`<li>Kecha <b>${yesterday.counts.CHIQISH_YOQ}</b> kishining ketgani yozilmagan <a href="${j("CHIQISH_YOQ", yesterday.date)}">ro'yxat</a></li>`);
  if (streaks.length) attention.push(`<li><b>${streaks.length}</b> kishi 3 va undan ko'p ish kuni ketma-ket kelmagan: ${streaks.slice(0, 5).map((s) => `${nt(s.name)} (${s.days} kun)`).join(", ")}${streaks.length > 5 ? " ..." : ""} <a href="/hisobotlar">hisobot</a></li>`);
  if (noDept) attention.push(`<li><b>${noDept}</b> xodimga bo'lim biriktirilmagan <a href="/xodimlar?bolimsiz=1">xodimlar</a></li>`);

  const rating = deptRating(journal);
  const rateCls = (r: number) => (r >= 90 ? "rate-hi" : r >= 75 ? "rate-mid" : "rate-lo");
  const ratingRows = rating.slice(0, 10).map((r) => `<tr><td>${esc(r.department)}</td><td class="num">${r.people}</td>
    <td style="width:32%"><div class="st"><div class="bar ${rateCls(r.rate)}" style="flex:1"><i style="width:${r.rate}%"></i></div><span class="num">${r.rate}%</span></div></td>
    <td class="num ${r.absent ? "bad" : ""}">${r.absent}</td><td class="num ${r.lateCount ? "warn" : ""}">${r.lateCount}${r.avgLateMin ? ` <span class="small mut">o'rt. ${r.avgLateMin} daq</span>` : ""}</td></tr>`).join("");

  // Bugungi holatlar halqasi va kelish vaqtlari.
  const expected = k.jami - k.TATIL - k.DAM;
  const donut = donutChart((["TOLIQ", "ISHDA", "KECH", "ERTA", "TOLIQMAS", "CHIQISH_YOQ", "HALI_KELMADI", "KELMADI", "TATIL", "DAM"] as DayStatus[])
    .map((st) => ({ status: st, n: k[st] })), `${pct(k.kelgan, expected)}%`, `keldi · ${k.kelgan}/${expected}`);
  const base = (await c.admin.shifts())[0];
  const [d0] = localDayRange(today);
  const arrMin = (day: DayJournal | null, dayStart: Date) => (day?.rows ?? []).filter((r) => r.firstIn && r.workday).map((r) => Math.round((r.firstIn!.getTime() - dayStart.getTime()) / 60000));
  const arrivals = arrivalChart(arrMin(t, d0), base.startMin, base.graceMin ?? c.o.lateGraceMin,
    yesterday && !yesterday.dayOff && !yesterday.noData ? arrMin(yesterday, localDayRange(yesterday.date)[0]) : []);

  const trend = trendChart(journal.map((d) => ({ date: d.date, dayOff: d.dayOff || d.noData, parts: TREND_ORDER.map((s) => ({ status: s, n: d.counts[s] })) })));
  const sel = selected ? `&bolim=${esc(selected)}` : "";
  return render(c, "Bosh sahifa", "/", `
    <form class="f" method="get">${await deptSelect(c, selected)}
      <select name="kun">${[7, 14, 30].map((n) => opt(String(n), `${n} kunlik trend`, n === days)).join("")}</select><button>Ko'rsatish</button>
      <span class="small mut" style="margin-left:auto">${esc(today)} · sahifa har daqiqada yangilanadi</span></form>
    ${t.dayOff ? `<div class="notice">Bugun dam olish kuni${t.holiday ? ` (${esc(t.holiday)})` : ""}.</div>` : ""}
    <div class="kpis">
      ${kpi({ tone: "ok", icon: "keldi", n: k.kelgan, of: expected, label: "bugun keldi", meter: pct(k.kelgan, expected), href: j(""),
        sub: `<span class="ok">vaqtida ${k.kelgan - k.kech}</span><span class="warn">kech ${k.kech}</span>` })}
      ${kpi({ tone: "late", icon: "kech", n: k.kech, label: "kech keldi", href: j("KECH"), sub: `<span class="mut">ruxsat ${base.graceMin ?? c.o.lateGraceMin} daq</span>` })}
      ${kpi({ tone: "abs", icon: "yoq", n: k.HALI_KELMADI + k.KELMADI, label: "hali kelmadi", href: j("HALI_KELMADI"), sub: `<span class="mut">ta'tilda ${k.TATIL}</span>` })}
      ${kpi({ tone: "info", icon: "ichkari", n: k.ichkarida, label: "hozir ichkarida", sub: `<span class="mut">ketdi ${left}</span><span class="warn">erta ${k.erta}</span>` })}
      ${showDev ? kpi({ tone: offline.length ? "abs" : "teal", icon: "terminal", n: devices.length - offline.length, of: devices.length, label: "terminal ishlayapti", href: "/qurilmalar",
        sub: offline.length ? `<span class="bad">${offline.length} ta o'chiq</span>` : `<span class="ok">hammasi tarmoqda</span>` }) : ""}
    </div>
    <div class="dash">
      <div class="box"><h2>Bugungi holat</h2>${donut}</div>
      <div class="box"><h2>Kelish vaqtlari <span class="sub">15 daqiqalik oraliqlar${yesterday && !yesterday.dayOff ? ", och rang: kecha" : ""}</span></h2>${arrivals}
        <div class="legend"><span class="st"><span class="dot" style="background:var(--s-ok)"></span>vaqtida</span><span class="st"><span class="dot" style="background:var(--s-late)"></span>kechikib</span></div></div>
    </div>
    <div class="box"><h2>E'tibor kerak</h2>${attention.length ? `<ul style="margin:0;padding-left:18px;line-height:1.9">${attention.join("")}</ul>` : `<p class="ok" style="margin:0">Hozircha hammasi joyida.</p>`}</div>
    <div class="box"><h2>Davomat trendi <span class="sub">${days} kun</span></h2>${trend}${legend(["TOLIQ", "KECH", "ERTA", "CHIQISH_YOQ", "TATIL", "KELMADI"])}
      <p class="small mut" style="margin:6px 0 0">Kulrang fon: dam olish, bayram yoki ma'lumot yo'q kun. Ustun ustiga sichqonchani olib borsangiz soni chiqadi.</p></div>
    <h2>Bo'limlar reytingi <span class="small mut">${days} kun · eng past davomat tepada · <a href="/hisobotlar?dan=${shiftDate(today, -(days - 1))}&gacha=${today}${sel}">batafsil</a></span></h2>
    <table><thead><tr><th>Bo'lim</th><th>Xodim</th><th>Davomat</th><th>Kelmagan kunlar</th><th>Kechikishlar</th></tr></thead>
    <tbody>${ratingRows || `<tr><td colspan="5" class="mut">Ma'lumot yo'q</td></tr>`}</tbody></table>
    ${showDev ? `<h2>Terminallar</h2>${devicesTable(devices, c.now, false)}` : ""}`, 60);
}

// ---------- Davomat jurnali ----------

const CHIP_ORDER: DayStatus[] = ["TOLIQ", "ISHDA", "KECH", "ERTA", "TOLIQMAS", "CHIQISH_YOQ", "KELMADI", "HALI_KELMADI", "TATIL", "DAM"];
const PROBLEM: Set<DayStatus> = new Set(["KECH", "ERTA", "TOLIQMAS", "CHIQISH_YOQ", "KELMADI"]);

export function journalRowsHtml(rows: JournalRow[], showDate = false): string {
  return rows.map((r, i) => `<tr>
    <td class="num">${i + 1}</td>${showDate ? `<td class="num">${r.date}</td>` : ""}
    <td><b>${nt(r.name)}</b><div class="small mut">ID ${esc(r.employeeNo)}${r.position ? " · " + esc(r.position) : ""}</div></td>
    <td>${esc(r.department ?? "—")}<div class="small mut">${esc(r.shiftName)}</div></td>
    <td>${statusCell(r.status, r.note)}</td>
    <td class="num ${r.late ? "warn" : ""}">${tm(r.firstIn)}</td>
    <td class="num ${r.early ? "warn" : ""}">${r.stillInside ? `<span class="ok">ichkarida</span>` : tm(r.lastOut)}</td>
    <td class="num">${r.insideMs ? humanDuration(r.insideMs) : "—"}</td>
    <td class="num">${r.late ? mins(r.lateMin) : "—"}</td><td class="num">${r.early ? mins(r.earlyMin) : "—"}</td>
    <td class="small">${esc(r.doors)}</td></tr>`).join("");
}
const JOURNAL_HEAD = (showDate = false) => `<tr><th>#</th>${showDate ? "<th>Sana</th>" : ""}<th>Xodim</th><th>Bo'lim</th><th>Holat</th><th>Keldi</th><th>Ketdi</th><th>Ichkarida</th><th>Kechikish</th><th>Erta ketish</th><th>Terminal</th></tr>`;

export async function journalPage(c: Ctx): Promise<string> {
  const date = parseDate(c);
  const { ids, selected } = await scope(c);
  const [day] = await buildJournal(c.repo, c.admin, [date], { now: c.now, departmentIds: ids });
  const st = c.q.get("holat") ?? "";
  const qs = c.q.get("q")?.trim().toLowerCase() ?? "";
  let rows = day.rows;
  if (st === "MUAMMO") rows = rows.filter((r) => PROBLEM.has(r.status));
  else if (st && st in STATUS_NAMES) rows = rows.filter((r) => r.status === st);
  if (qs) rows = rows.filter((r) => `${r.name} ${r.employeeNo}`.toLowerCase().includes(qs));
  const link = (s: string) => {
    const p = new URLSearchParams({ sana: date }); if (selected) p.set("bolim", selected); if (s) p.set("holat", s); if (qs) p.set("q", qs);
    return `/davomat?${p}`;
  };
  const problems = day.rows.filter((r) => PROBLEM.has(r.status)).length;
  const chips = [`<a class="chip ${!st ? "on" : ""}" href="${link("")}">Barchasi <b>${day.counts.jami}</b></a>`,
    `<a class="chip ${st === "MUAMMO" ? "on" : ""}" href="${link("MUAMMO")}">Muammolar <b>${problems}</b></a>`,
    ...CHIP_ORDER.filter((s) => day.counts[s]).map((s) => `<a class="chip ${st === s ? "on" : ""}" href="${link(s)}">${statusCell(s)} <b>${day.counts[s]}</b></a>`)].join("");
  const [mFrom] = [`${date.slice(0, 7)}-01`];
  return render(c, "Davomat jurnali", "/davomat", `
    <form class="f" method="get"><label>Sana <input type="date" name="sana" value="${esc(date)}"></label>
      ${await deptSelect(c, selected)}<input name="q" placeholder="F.I.Sh yoki ID" value="${esc(qs)}">${st ? `<input type="hidden" name="holat" value="${esc(st)}">` : ""}
      <button>Ko'rsatish</button>
      ${can.export(c.user) ? `<a class="btn ghost" href="/davomat.csv?sana=${esc(date)}${selected ? `&bolim=${esc(selected)}` : ""}">Excel (CSV)</a>` : ""}</form>
    ${day.dayOff ? `<p class="warn">Dam olish kuni${day.holiday ? ` (${esc(day.holiday)})` : ""}: kechikish va kelmaganlar hisoblanmaydi.</p>` : ""}
    ${day.noData ? `<p class="warn">Bu kunda hech bir terminaldan o'tish yozilmagan (tizim hali ishlamagan yoki terminallar o'chiq bo'lgan), shuning uchun kun hisobga olinmaydi.</p>` : ""}
    <div class="chips">${chips}</div>
    <table><thead>${JOURNAL_HEAD()}</thead>
    <tbody>${journalRowsHtml(rows) || `<tr><td colspan="10" class="mut">Bu tanlovda yozuv yo'q</td></tr>`}</tbody></table>
    ${can.export(c.user) ? "" : "<!--"}<form class="f" method="get" action="/davomat-davr.csv"><span class="small mut">Davr bo'yicha Excel:</span>
      <input type="date" name="dan" value="${mFrom}"><input type="date" name="gacha" value="${esc(date)}">
      ${selected ? `<input type="hidden" name="bolim" value="${esc(selected)}">` : ""}<button class="ghost">Yuklab olish</button></form>${can.export(c.user) ? "" : "-->"}
    ${day.unknown ? `<p class="small mut">Tanilmagan yoki ro'yxatda yo'q urinishlar: ${day.unknown}. <a href="/hodisalar?sana=${date}&natija=FAIL">Hodisalar</a></p>` : ""}`);
}

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
export { journalCsv } from "../reports.ts";

export async function journalCsvFor(c: Ctx, dates: string[]): Promise<string> {
  const { ids } = await scope(c);
  return journalCsv(await buildJournal(c.repo, c.admin, dates, { now: c.now, departmentIds: ids }));
}

// ---------- Hisobotlar va tabel ----------

export async function reportsPage(c: Ctx): Promise<string> {
  const [from, to] = parsePeriod(c);
  const { ids, selected } = await scope(c);
  const days = await buildJournal(c.repo, c.admin, dateRange(from, to), { now: c.now, departmentIds: ids });
  const totals = personTotals(days).filter((t) => t.lateCount || t.absent || t.earlyCount || t.noExit)
    .sort((a, b) => (b.absent * 3 + b.lateCount + b.earlyCount + b.noExit) - (a.absent * 3 + a.lateCount + a.earlyCount + a.noExit));
  const rating = deptRating(days);
  const qs = `dan=${from}&gacha=${to}${selected ? `&bolim=${esc(selected)}` : ""}`;
  const rows = totals.slice(0, 200).map((t, i) => `<tr><td class="num">${i + 1}</td><td><b>${nt(t.name)}</b><div class="small mut">ID ${esc(t.employeeNo)}</div></td>
    <td>${esc(t.department ?? "—")}</td><td class="num">${t.workdays}</td><td class="num">${t.present}</td>
    <td class="num ${t.absent ? "bad" : ""}">${t.absent}</td><td class="num ${t.lateCount ? "warn" : ""}">${t.lateCount}${t.lateMin ? ` <span class="small mut">${humanDuration(t.lateMin * 60000)}</span>` : ""}</td>
    <td class="num">${t.earlyCount}</td><td class="num">${t.noExit}</td><td class="num">${t.leave}</td><td class="num">${hours(t.workedMs)}</td></tr>`).join("");
  const rrows = rating.map((r) => `<tr><td>${esc(r.department)}</td><td class="num">${r.people}</td>
    <td style="width:30%"><div class="st"><div class="bar ${r.rate >= 90 ? "rate-hi" : r.rate >= 75 ? "rate-mid" : "rate-lo"}" style="flex:1"><i style="width:${r.rate}%"></i></div><span class="num">${r.rate}%</span></div></td>
    <td class="num">${r.absent}</td><td class="num">${r.lateCount}</td><td class="num">${r.avgLateMin ? r.avgLateMin + " daq" : "—"}</td></tr>`).join("");
  return render(c, "Hisobotlar", "/hisobotlar", `
    <form class="f" method="get"><label>Dan <input type="date" name="dan" value="${from}"></label><label>Gacha <input type="date" name="gacha" value="${to}"></label>
      ${await deptSelect(c, selected)}<button>Ko'rsatish</button></form>
    <div class="box"><h2>Hisobotlar</h2><div class="f" style="margin:0">
      <a class="btn" href="/tabel?oy=${to.slice(0, 7)}${selected ? `&bolim=${esc(selected)}` : ""}">Oylik tabel (${to.slice(0, 7)})</a>
      ${can.export(c.user) ? `<a class="btn ghost" href="/davomat-davr.csv?${qs}">Keldi-ketdi jadvali (CSV)</a>
      <a class="btn ghost" href="/intizom.csv?${qs}">Intizom hisoboti (CSV)</a>` : ""}</div></div>
    <h2>Intizom bo'yicha e'tibor talab qiladiganlar · ${from} — ${to}</h2>
    <table><thead><tr><th>#</th><th>Xodim</th><th>Bo'lim</th><th>Ish kuni</th><th>Kelgan</th><th>Kelmagan</th><th>Kechikish</th><th>Erta ketish</th><th>Chiqish yo'q</th><th>Ta'til</th><th>Ishlagan</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="11" class="mut">Bu davrda qoidabuzarlik yo'q</td></tr>`}</tbody></table>
    <h2>Bo'limlar</h2>
    <table><thead><tr><th>Bo'lim</th><th>Xodim</th><th>Davomat</th><th>Kelmagan kunlar</th><th>Kechikishlar</th><th>O'rtacha kechikish</th></tr></thead>
    <tbody>${rrows || `<tr><td colspan="6" class="mut">Ma'lumot yo'q</td></tr>`}</tbody></table>`);
}

export async function disciplineCsv(c: Ctx): Promise<string> {
  const [from, to] = parsePeriod(c);
  const { ids } = await scope(c);
  const t = personTotals(await buildJournal(c.repo, c.admin, dateRange(from, to), { now: c.now, departmentIds: ids }));
  const lines = [["Davr", "ID", "F.I.Sh", "Bo'lim", "Ish kunlari", "Kelgan", "Kelmagan", "Kechikishlar", "Jami kechikish (daq)", "Erta ketish", "Jami erta ketish (daq)", "Chiqish yozilmagan", "Ta'til kunlari", "Ishlagan (soat)"].map(cell).join(";")];
  for (const x of t) lines.push([`${from} — ${to}`, x.employeeNo, x.name, x.department ?? "", x.workdays, x.present, x.absent, x.lateCount, x.lateMin, x.earlyCount, x.earlyMin, x.noExit, x.leave, (x.workedMs / 3600000).toFixed(1)].map(cell).join(";"));
  return "﻿" + lines.join("\r\n");
}

const CODE_CLASS: Record<string, string> = { K: "c-K", E: "c-E", KE: "c-KE", "—": "c-A", T: "c-T", D: "c-D", "?": "c-Q" };

async function tabelData(c: Ctx) {
  const today = localDate(c.now);
  const oy = /^\d{4}-\d{2}$/.test(c.q.get("oy") ?? "") ? c.q.get("oy")! : today.slice(0, 7);
  const dates = monthDates(oy);
  const { ids, selected } = await scope(c);
  const days = await buildJournal(c.repo, c.admin, dates.filter((d) => d <= today), { now: c.now, departmentIds: ids });
  return { oy, dates, ...buildTabel(days), selected };
}

export async function tabelPage(c: Ctx): Promise<string> {
  const { oy, dates, list, totals, selected } = await tabelData(c);
  const head = dates.map((d) => `<th>${Number(d.slice(8))}</th>`).join("");
  let lastDept: string | null | undefined;
  const rows = list.map(([emp, e]) => {
    const t = totals.get(emp)!;
    const deptRow = e.dept !== lastDept ? `<tr><td colspan="${dates.length + 5}" style="background:var(--bg);font-weight:600">${esc(e.dept ?? "Bo'limsiz")}</td></tr>` : "";
    lastDept = e.dept;
    return deptRow + `<tr><td><b>${nt(e.name)}</b> <span class="small mut">${esc(emp)}</span></td>${dates.map((d) => {
      const r = e.codes.get(d);
      const code = r ? STATUS_CODE[r.status] : "";
      return `<td class="${CODE_CLASS[code] ?? ""}" title="${r ? esc(`${d}: ${STATUS_NAMES[r.status]}${r.firstIn ? `, ${tm(r.firstIn)}–${r.stillInside ? "" : tm(r.lastOut)}` : ""}`) : ""}">${esc(code)}</td>`;
    }).join("")}<td class="num">${t.present}</td><td class="num">${t.absent}</td><td class="num">${t.lateCount}</td><td class="num">${(t.workedMs / 3600000).toFixed(0)}</td></tr>`;
  }).join("");
  return render(c, `Tabel · ${oy}`, "/hisobotlar", `
    <form class="f" method="get"><label>Oy <input type="month" name="oy" value="${oy}"></label>${await deptSelect(c, selected)}<button>Ko'rsatish</button>
      ${can.export(c.user) ? `<a class="btn ghost" href="/tabel.csv?oy=${oy}${selected ? `&bolim=${esc(selected)}` : ""}">Excel (CSV)</a>` : ""}</form>
    <p class="small mut">Belgilar: + ish kuni to'liq, K kech keldi, E erta ketdi, KE ikkalasi, ? chiqish yozilmagan, — kelmadi, T ta'til/kasallik, D dam olish.</p>
    <div style="overflow-x:auto"><table class="tabel"><thead><tr><th>Xodim</th>${head}<th>Keldi</th><th>Kelmadi</th><th>Kech</th><th>Soat</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="${dates.length + 5}" class="mut">Ma'lumot yo'q</td></tr>`}</tbody></table></div>`);
}

export async function tabelCsv(c: Ctx): Promise<string> {
  const d = await tabelData(c);
  return tabelCsvText(d.oy, d.dates, d);
}

// ---------- Mening davomatim ----------

export async function myPage(c: Ctx): Promise<string> {
  if (!c.user.employeeNo) return render(c, "Mening davomatim", "/men", `<p class="mut">Hisobingiz xodim raqamiga bog'lanmagan. Administratorga murojaat qiling.</p>`);
  const [from, to] = parsePeriod(c);
  const days = await buildJournal(c.repo, c.admin, dateRange(from, to), { now: c.now, employeeNo: c.user.employeeNo });
  const rows = days.flatMap((d) => d.rows).reverse();
  const t = personTotals(days)[0];
  return render(c, "Mening davomatim", "/men", `
    <form class="f" method="get"><label>Dan <input type="date" name="dan" value="${from}"></label><label>Gacha <input type="date" name="gacha" value="${to}"></label><button>Ko'rsatish</button></form>
    ${t ? `<div class="cards"><div class="card"><div class="n">${t.present} <span class="small mut">/ ${t.workdays}</span></div><div class="l">kelgan / ish kuni</div></div>
      <div class="card"><div class="n warn">${t.lateCount}</div><div class="l">kechikish${t.lateMin ? ` · jami ${humanDuration(t.lateMin * 60000)}` : ""}</div></div>
      <div class="card"><div class="n">${t.earlyCount}</div><div class="l">erta ketish</div></div>
      <div class="card"><div class="n">${hours(t.workedMs)}</div><div class="l">ichkarida bo'lgan vaqt</div></div></div>` : ""}
    <table><thead><tr><th>Sana</th><th>Holat</th><th>Keldi</th><th>Ketdi</th><th>Ichkarida</th><th>Kechikish</th><th>Erta ketish</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td class="num">${r.date}</td><td>${statusCell(r.status, r.note)}</td><td class="num">${tm(r.firstIn)}</td>
      <td class="num">${r.stillInside ? "ichkarida" : tm(r.lastOut)}</td><td class="num">${r.insideMs ? humanDuration(r.insideMs) : "—"}</td>
      <td class="num">${r.late ? mins(r.lateMin) : "—"}</td><td class="num">${r.early ? mins(r.earlyMin) : "—"}</td></tr>`).join("") || `<tr><td colspan="7" class="mut">Yozuv yo'q</td></tr>`}</tbody></table>`);
}

// ---------- Hodisalar ----------

export async function eventsPage(c: Ctx): Promise<string> {
  const date = parseDate(c);
  const [from, to] = localDayRange(date);
  const devices = await c.repo.listDevices();
  const devId = devices.find((d) => String(d.id) === c.q.get("qurilma"))?.id;
  const res = c.q.get("natija");
  const result = res === "PASS" || res === "FAIL" || res === "OTHER" ? res : undefined;
  const list = (await c.repo.events({ from, to, deviceId: devId, result })).reverse().slice(0, 1000);
  const rows = list.map((e: EventRow) => `<tr>
    <td class="num">${localTime(e.time, true)}</td><td>${esc(e.deviceName)}</td>
    <td class="${e.result === "PASS" ? "ok" : e.result === "FAIL" ? "bad" : "mut"}">${esc(e.label)}</td>
    <td>${e.direction ? DIR[e.direction] : "—"}</td>
    <td>${nt(e.name ?? "")}${e.employeeNo ? ` <span class="small mut">ID ${esc(e.employeeNo)}</span>` : ""}</td></tr>`).join("");
  return render(c, "Hodisalar", "/hodisalar", `
    <form class="f" method="get"><label>Sana <input type="date" name="sana" value="${esc(date)}"></label>
      <select name="qurilma"><option value="">Hamma terminallar</option>${devices.map((d) => `<option value="${d.id}" ${d.id === devId ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select>
      <select name="natija"><option value="">Hamma natijalar</option>
        <option value="PASS" ${result === "PASS" ? "selected" : ""}>O'tdi</option>
        <option value="FAIL" ${result === "FAIL" ? "selected" : ""}>Rad etildi</option>
        <option value="OTHER" ${result === "OTHER" ? "selected" : ""}>Boshqa</option></select>
      <button>Ko'rsatish</button></form>
    <table><thead><tr><th>Vaqt</th><th>Terminal</th><th>Hodisa</th><th>Yo'nalish</th><th>Xodim</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="5" class="mut">Hodisa yo'q</td></tr>`}</tbody></table>
    ${list.length === 1000 ? `<p class="small mut">Faqat oxirgi 1000 ta ko'rsatildi.</p>` : ""}`);
}

// ---------- Xodimlar ----------

export async function peoplePage(c: Ctx): Promise<string> {
  const { ids, selected } = await scope(c);
  const qs = c.q.get("q")?.trim().toLowerCase() ?? "";
  const showDismissed = c.q.get("boshagan") === "1";
  const onlyNoDept = c.q.get("bolimsiz") === "1";
  const [shifts, depts] = await Promise.all([c.admin.shifts(), c.admin.departments()]);
  const shiftName = new Map(shifts.map((s) => [s.id, s.name]));
  let list = await c.admin.people();
  if (ids) list = list.filter((p) => p.departmentId && ids.has(p.departmentId));
  if (!showDismissed) list = list.filter((p) => !p.dismissed);
  if (onlyNoDept) list = list.filter((p) => !p.departmentId);
  if (qs) list = list.filter((p) => `${p.name} ${p.employeeNo} ${p.position}`.toLowerCase().includes(qs));
  const edit = can.editPeople(c.user);
  const state = (p: Person) => p.dismissed ? `<span class="pill mut">ishdan bo'shagan</span>` : p.noTracking ? `<span class="pill mut">davomat yuritilmaydi</span>`
    : !p.onTerminal && !p.manual ? `<span class="pill warn">terminalda yo'q</span>` : p.manual ? `<span class="pill mut">qo'lda qo'shilgan</span>` : `<span class="pill ok">faol</span>`;
  const rows = list.map((p) => `<tr><td><b>${nt(p.name)}</b><div class="small mut">ID ${esc(p.employeeNo)}</div></td>
    <td>${esc(p.department ?? "—")}</td><td>${esc(p.position || "—")}</td><td>${esc(p.shiftId ? shiftName.get(p.shiftId) ?? "—" : "bo'lim bo'yicha")}</td>
    <td>${state(p)}</td><td>${edit ? `<a href="/xodim?id=${encodeURIComponent(p.employeeNo)}">Tahrirlash</a>` : ""}</td></tr>`).join("");
  const deptBox = edit ? `<div class="box"><h2>Bo'limlar (${depts.length})</h2>
    <form class="f" method="post" action="/bolim"><input name="nom" placeholder="Yangi bo'lim nomi" required><input type="hidden" name="amal" value="qosh"><button>Qo'shish</button></form>
    <table><tbody>${depts.map((d) => `<tr><td><form class="f" method="post" action="/bolim" style="margin:0"><input type="hidden" name="id" value="${esc(d.id)}">
      <input name="nom" value="${esc(d.name)}" style="min-width:280px"><button class="ghost" name="amal" value="nom">Saqlash</button>
      <button class="danger" name="amal" value="ochir" onclick="return confirm('Bo\\'limni o\\'chirasizmi? Xodimlar bo\\'limsiz qoladi.')">O'chirish</button></form></td></tr>`).join("") || `<tr><td class="mut">Hali bo'lim yo'q</td></tr>`}</tbody></table></div>` : "";
  const addBox = edit ? `<div class="box"><h2>Qo'lda xodim qo'shish</h2><p class="small mut" style="margin-top:0">Terminaldagi xodimlar o'zi qo'shiladi. Bu yerga terminalga hali yozilmagan xodimni kiriting: ID terminaldagi "Employee No" bilan bir xil bo'lishi kerak.</p>
    <form class="grid2" method="post" action="/xodim/yangi"><label>ID (Employee No)<input name="id" required pattern="[A-Za-z0-9_-]{1,32}"></label>
      <label>F.I.Sh<input name="ism" required maxlength="120"></label><label>Bo'lim${await deptSelect(c, "", "bolim", "—")}</label>
      <label>Lavozim<input name="lavozim" maxlength="120"></label><div><button>Qo'shish</button></div></form></div>` : "";
  return render(c, "Xodimlar", "/xodimlar", `
    <form class="f" method="get"><input name="q" placeholder="F.I.Sh, ID yoki lavozim" value="${esc(qs)}">${await deptSelect(c, selected)}
      <label class="small"><input type="checkbox" name="boshagan" value="1" ${showDismissed ? "checked" : ""}> ishdan bo'shaganlar ham</label>
      <label class="small"><input type="checkbox" name="bolimsiz" value="1" ${onlyNoDept ? "checked" : ""}> faqat bo'limsizlar</label><button>Qidirish</button></form>
    <table><thead><tr><th>F.I.Sh</th><th>Bo'lim</th><th>Lavozim</th><th>Smena</th><th>Holat</th><th></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="6" class="mut">Xodim topilmadi</td></tr>`}</tbody></table>
    <p class="small mut">Jami: ${list.length}</p>${addBox}${deptBox}`);
}

export async function personEditPage(c: Ctx): Promise<string | null> {
  const id = c.q.get("id") ?? "";
  const p = (await c.admin.people()).find((x) => x.employeeNo === id);
  if (!p) return null;
  const shifts = await c.admin.shifts();
  const leaves = (await c.admin.leaves()).filter((l) => l.employeeNo === id).sort((a, b) => b.from.localeCompare(a.from)).slice(0, 10);
  const types = new Map((await c.admin.leaveTypes()).map((t) => [t.id, t.name]));
  return render(c, p.name, "/xodimlar", `
    <form class="box grid2" method="post" action="/xodim"><input type="hidden" name="id" value="${esc(p.employeeNo)}">
      <label>ID<input value="${esc(p.employeeNo)}" disabled></label>
      <label>F.I.Sh${p.manual ? "" : " <span class='small'>(terminaldagi nom o'rniga)</span>"}<input name="ism" value="${esc(p.name)}" maxlength="120"></label>
      <label>Bo'lim${await deptSelect(c, p.departmentId ?? "", "bolim", "—")}</label>
      <label>Lavozim<input name="lavozim" value="${esc(p.position)}" maxlength="120"></label>
      <label>Smena<select name="smena">${opt("", "Bo'lim bo'yicha (yoki asosiy)", !p.shiftId)}${shifts.map((s) => opt(s.id, `${s.name} · ${hhmm(s.startMin)}–${hhmm(s.endMin)}`, s.id === p.shiftId)).join("")}</select></label>
      <label><span><input type="checkbox" name="yuritilmaydi" value="1" ${p.noTracking ? "checked" : ""}> davomati yuritilmaydi</span></label>
      <label><span><input type="checkbox" name="boshagan" value="1" ${p.dismissed ? "checked" : ""}> ishdan bo'shagan</span></label>
      <div><button>Saqlash</button> <a class="btn ghost" href="/xodimlar">Orqaga</a></div></form>
    <div class="box"><h2>Telegram bot</h2>${await (async () => {
      const l = (await botLinks(c.admin)).filter((x) => x.employeeNo === p.employeeNo);
      return `${l.length ? `<p class="small" style="margin-top:0">Ulangan: ${l.map((x) => `${nt(x.name)}${x.notify ? " · kirdi-chiqdi xabari yoqilgan" : ""}`).join(", ")}</p>` : `<p class="small mut" style="margin-top:0">Ulanmagan. Kod oling va xodimga bering: u botga kodni yuborsa, o'z davomatini /men buyrug'i bilan ko'radi va kirib-chiqqanda xabar oladi.</p>`}
      <form method="post" action="/telegram/kod" style="margin:0"><input type="hidden" name="xodim" value="${esc(p.employeeNo)}"><button class="ghost">Telegram ulash kodi olish</button></form>`;
    })()}</div>
    <h2>Ta'til va kasalliklar</h2>
    <table><thead><tr><th>Turi</th><th>Oraliq</th><th>Izoh</th></tr></thead><tbody>${leaves.map((l) => `<tr><td>${esc(types.get(l.typeId) ?? l.typeId)}</td><td class="num">${l.from} — ${l.to}</td><td>${esc(l.note ?? "")}</td></tr>`).join("") || `<tr><td colspan="3" class="mut">Yozuv yo'q</td></tr>`}</tbody></table>
    <p>${can.leaves(c.user) ? `<a href="/tatillar?xodim=${encodeURIComponent(p.employeeNo)}">Ta'til yoki kasallik qo'shish</a> · ` : ""}<a href="/davomat?q=${encodeURIComponent(p.employeeNo)}">Bugungi davomat</a></p>`);
}

// ---------- Smenalar ----------

const DAYS = ["Dush", "Sesh", "Chor", "Pay", "Juma", "Shan", "Yak"];

export async function shiftsPage(c: Ctx): Promise<string> {
  const [shifts, depts, deptShifts, people] = await Promise.all([c.admin.shifts(), c.admin.departments(), c.admin.deptShifts(), c.admin.people()]);
  const editId = c.q.get("tahrir");
  const ed = shifts.find((s) => s.id === editId);
  const usage = (id: string) => people.filter((p) => p.shiftId === id).length;
  const rows = shifts.map((s) => `<tr><td><b>${esc(s.name)}</b>${s.id === "asosiy" ? `<div class="small mut">asosiy, hamma uchun odatiy</div>` : ""}</td>
    <td class="num">${hhmm(s.startMin)} – ${hhmm(s.endMin)}${s.endMin <= s.startMin ? ` <span class="small mut">(ertasi kuni)</span>` : ""}</td>
    <td class="num">${s.saturdayEndMin != null ? hhmm(s.saturdayEndMin) : "—"}</td><td>${s.daysOff.map((d) => DAYS[d - 1]).join(", ") || "—"}</td>
    <td class="num">${s.graceMin ?? c.o.lateGraceMin} daq</td><td class="num">${usage(s.id)} xodim · ${Object.values(deptShifts).filter((x) => x === s.id).length} bo'lim</td>
    <td><a href="/smenalar?tahrir=${esc(s.id)}">Tahrirlash</a>${s.id !== "asosiy" ? ` <form method="post" action="/smena" style="display:inline"><input type="hidden" name="id" value="${esc(s.id)}"><button class="danger" name="amal" value="ochir" onclick="return confirm('Smenani o\\'chirasizmi?')">O'chirish</button></form>` : ""}</td></tr>`).join("");
  const v = ed ?? { id: "", name: "", startMin: 540, endMin: 1080, saturdayEndMin: null, daysOff: [7], graceMin: null };
  const form = `<form class="box" method="post" action="/smena"><h2>${ed ? `Smenani tahrirlash: ${esc(ed.name)}` : "Yangi smena"}</h2>
    <input type="hidden" name="id" value="${esc(v.id)}"><input type="hidden" name="amal" value="saqla">
    <div class="grid2"><label>Nomi<input name="nom" value="${esc(v.name)}" required maxlength="60"></label>
      <label>Boshlanish<input type="time" name="boshi" value="${hhmm(v.startMin)}" required></label>
      <label>Tugash<input type="time" name="oxiri" value="${hhmm(v.endMin)}" required></label>
      <label>Shanba tugash vaqti (ixtiyoriy)<input type="time" name="shanba" value="${v.saturdayEndMin != null ? hhmm(v.saturdayEndMin) : ""}"></label>
      <label>Kechikishga ruxsat, daq (bo'sh: ${c.o.lateGraceMin})<input type="number" min="0" max="180" name="ruxsat" value="${v.graceMin ?? ""}"></label></div>
    <p class="small mut" style="margin:10px 0 4px">Dam olish kunlari:</p><div class="f">${DAYS.map((d, i) => `<label class="small"><input type="checkbox" name="dam" value="${i + 1}" ${v.daysOff.includes(i + 1) ? "checked" : ""}> ${d}</label>`).join("")}</div>
    <p class="small mut">Tungi smena uchun tugash vaqtini boshlanishdan kichik qiling (masalan 20:00 – 08:00).</p>
    <button>${ed ? "Saqlash" : "Smena yaratish"}</button>${ed ? ` <a class="btn ghost" href="/smenalar">Bekor qilish</a>` : ""}</form>`;
  const assign = `<div class="box"><h2>Bo'lim bo'yicha biriktirish</h2><p class="small mut" style="margin-top:0">Xodim kartasida alohida smena tanlangan bo'lsa, o'shanisi ustun turadi.</p>
    <table><tbody>${depts.map((d) => `<tr><td>${esc(d.name)}</td><td><form class="f" method="post" action="/smena/bolim" style="margin:0"><input type="hidden" name="bolim" value="${esc(d.id)}">
      <select name="smena">${opt("", "Asosiy", !deptShifts[d.id])}${shifts.filter((s) => s.id !== "asosiy").map((s) => opt(s.id, s.name, deptShifts[d.id] === s.id)).join("")}</select><button class="ghost">Saqlash</button></form></td></tr>`).join("") || `<tr><td class="mut">Avval Xodimlar sahifasida bo'lim qo'shing</td></tr>`}</tbody></table></div>`;
  return render(c, "Smenalar", "/smenalar", `
    <table><thead><tr><th>Nomi</th><th>Vaqti</th><th>Shanba</th><th>Dam olish</th><th>Ruxsat</th><th>Kimga</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    ${form}${assign}`);
}

// ---------- Ta'til va bayramlar ----------

export async function leavesPage(c: Ctx): Promise<string> {
  const today = localDate(c.now);
  const [types, leaves, holidays, people] = await Promise.all([c.admin.leaveTypes(), c.admin.leaves(), c.admin.holidays(), c.admin.people()]);
  const typeName = new Map(types.map((t) => [t.id, t]));
  const nameOf = new Map(people.map((p) => [p.employeeNo, p]));
  const pre = c.q.get("xodim") ?? "";
  const recent = leaves.filter((l) => l.to >= shiftDate(today, -60)).sort((a, b) => b.from.localeCompare(a.from));
  const rows = recent.map((l) => {
    const p = nameOf.get(l.employeeNo);
    const now = l.from <= today && today <= l.to;
    return `<tr><td><b>${esc(p?.name ?? "ID " + l.employeeNo)}</b><div class="small mut">${esc(p?.department ?? "")}</div></td>
      <td>${esc(typeName.get(l.typeId)?.name ?? l.typeId)}</td><td class="num">${l.from} — ${l.to}${now ? ` <span class="pill ok">hozir</span>` : ""}</td><td>${esc(l.note ?? "")}</td>
      <td><form method="post" action="/tatil" style="margin:0"><input type="hidden" name="id" value="${esc(l.id)}"><button class="danger" name="amal" value="ochir" onclick="return confirm('Yozuvni o\\'chirasizmi?')">O'chirish</button></form></td></tr>`;
  }).join("");
  const peopleOpts = people.filter((p) => !p.dismissed).map((p) => opt(p.employeeNo, `${p.name} (${p.employeeNo})${p.department ? " · " + p.department : ""}`, p.employeeNo === pre)).join("");
  return render(c, "Ta'til va bayramlar", "/tatillar", `
    <form class="box" method="post" action="/tatil"><h2>Ta'til yoki kasallik qo'shish</h2><input type="hidden" name="amal" value="qosh">
      <div class="grid2"><label>Xodim<select name="xodim" required><option value="">— tanlang —</option>${peopleOpts}</select></label>
        <label>Turi<select name="tur">${types.map((t) => opt(t.id, t.name, false)).join("")}</select></label>
        <label>Boshlanish<input type="date" name="dan" value="${today}" required></label><label>Tugash<input type="date" name="gacha" value="${today}" required></label>
        <label>Izoh (ixtiyoriy)<input name="izoh" maxlength="200"></label><div><button>Qo'shish</button></div></div></form>
    <h2>Yozuvlar (oxirgi 60 kun va kelgusi)</h2>
    <table><thead><tr><th>Xodim</th><th>Turi</th><th>Oraliq</th><th>Izoh</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="mut">Yozuv yo'q</td></tr>`}</tbody></table>
    <div class="box"><h2>Bayram va qo'shimcha dam olish kunlari</h2><p class="small mut" style="margin-top:0">Bu kunlarda hech kim "kelmadi" yoki "kechikdi" hisoblanmaydi.</p>
      <form class="f" method="post" action="/bayram"><input type="hidden" name="amal" value="qosh"><input type="date" name="sana" required><input name="nom" placeholder="Nomi, masalan Mustaqillik kuni" required maxlength="80"><button>Qo'shish</button></form>
      <table><tbody>${holidays.filter((h) => h.date >= shiftDate(today, -365)).map((h) => `<tr><td class="num">${h.date}</td><td>${esc(h.name)}</td><td><form method="post" action="/bayram" style="margin:0"><input type="hidden" name="sana" value="${h.date}"><button class="danger" name="amal" value="ochir">O'chirish</button></form></td></tr>`).join("") || `<tr><td class="mut">Hali kiritilmagan</td></tr>`}</tbody></table></div>
    <div class="box"><h2>Turlari</h2>
      <form class="f" method="post" action="/tatil/tur"><input type="hidden" name="amal" value="qosh"><input name="nom" placeholder="Yangi tur, masalan Dekret ta'tili" required maxlength="60"><label class="small"><input type="checkbox" name="haq" value="1" checked> haq to'lanadi</label><button>Qo'shish</button></form>
      <table><thead><tr><th>Nomi</th><th>Haq to'lanadi</th><th></th></tr></thead><tbody>${types.map((t) => `<tr><td>${esc(t.name)}</td><td>${t.paid ? "ha" : "yo'q"}</td><td><form method="post" action="/tatil/tur" style="margin:0"><input type="hidden" name="id" value="${esc(t.id)}"><button class="danger" name="amal" value="ochir">O'chirish</button></form></td></tr>`).join("")}</tbody></table></div>`);
}

// ---------- Foydalanuvchilar va audit ----------

const ROLES: Role[] = ["admin", "kadrlar", "rahbar", "kuzatuvchi", "xodim"];

export async function usersPage(c: Ctx): Promise<string> {
  const [users, depts] = await Promise.all([c.admin.users(), c.admin.departments()]);
  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const deptChecks = (sel: string[]) => depts.map((d) => `<label class="small"><input type="checkbox" name="bolim" value="${esc(d.id)}" ${sel.includes(d.id) ? "checked" : ""}> ${esc(d.name)}</label>`).join(" ");
  const rows = users.map((u) => `<tr><td><b>${nt(u.name)}</b><div class="small mut">${nt(u.login)}</div></td><td>${esc(ROLE_NAMES[u.role])}</td>
    <td class="small">${u.role === "rahbar" ? esc((u.departmentIds ?? []).map((d) => deptName.get(d) ?? d).join(", ") || "—") : u.employeeNo ? `xodim ID ${esc(u.employeeNo)}` : "—"}</td>
    <td>${u.active ? `<span class="pill ok">faol</span>` : `<span class="pill mut">o'chirilgan</span>`}</td>
    <td><details><summary class="small" style="cursor:pointer">O'zgartirish</summary>
      <form method="post" action="/foydalanuvchi" class="grid2" style="margin-top:8px"><input type="hidden" name="login" value="${esc(u.login)}"><input type="hidden" name="amal" value="saqla">
        <label>Ism<input name="ism" value="${esc(u.name)}" required></label>
        <label>Rol<select name="rol">${ROLES.map((r) => opt(r, ROLE_NAMES[r], r === u.role)).join("")}</select></label>
        <label>Xodim ID (ixtiyoriy)<input name="xodim" value="${esc(u.employeeNo ?? "")}"></label>
        <label>Yangi parol (bo'sh: o'zgarmaydi)<input name="parol" type="password" minlength="8" autocomplete="new-password"></label>
        <div style="grid-column:1/-1">${depts.length ? `<span class="small mut">Bo'lim boshlig'i qaysi bo'limlarni ko'radi:</span><br>${deptChecks(u.departmentIds ?? [])}` : ""}</div>
        <div><button>Saqlash</button> <button class="${u.active ? "danger" : "ghost"}" name="amal" value="${u.active ? "ochir" : "yoq"}">${u.active ? "Faolsizlantirish" : "Qayta yoqish"}</button></div></form></details></td></tr>`).join("");
  return render(c, "Foydalanuvchilar", "/foydalanuvchilar", `
    <p class="small mut">.env dagi <b>${esc(c.o.user)}</b> foydalanuvchisi doim administrator sifatida kira oladi (bu ro'yxatda ko'rinmaydi). Kundalik ish uchun har bir odamga alohida hisob oching.</p>
    <table><thead><tr><th>Foydalanuvchi</th><th>Rol</th><th>Ko'radi</th><th>Holat</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="mut">Hali foydalanuvchi yo'q</td></tr>`}</tbody></table>
    <form class="box" method="post" action="/foydalanuvchi"><h2>Yangi foydalanuvchi</h2><input type="hidden" name="amal" value="yangi">
      <div class="grid2"><label>Login<input name="login" required pattern="[a-zA-Z0-9._-]{3,32}" autocomplete="off"></label><label>Ism<input name="ism" required maxlength="80"></label>
        <label>Rol<select name="rol">${ROLES.map((r) => opt(r, ROLE_NAMES[r], r === "rahbar")).join("")}</select></label>
        <label>Xodim ID (o'z davomatini ko'rishi uchun)<input name="xodim"></label>
        <label>Parol (kamida 8 belgi)<input name="parol" type="password" minlength="8" required autocomplete="new-password"></label></div>
      ${depts.length ? `<p class="small mut" style="margin:10px 0 4px">Bo'lim boshlig'i uchun bo'limlar:</p><div>${deptChecks([])}</div>` : ""}
      <p class="small mut">Rollar: administrator - hammasi; kadrlar - xodimlar, smenalar, ta'tillar, hisobotlar; bo'lim boshlig'i - faqat o'z bo'limi, o'zgartira olmaydi; kuzatuvchi - hamma bo'lim, faqat ko'rish; xodim - faqat o'z davomati.</p>
      <button>Yaratish</button></form>`);
}

export async function auditPage(c: Ctx): Promise<string> {
  const [from, to] = parsePeriod(c);
  const actor = c.q.get("kim") || undefined, q = c.q.get("q")?.trim() || undefined;
  const list = await c.repo.audit({ from: localDayRange(from)[0], to: localDayRange(to)[1], actor, q, limit: 500 });
  return render(c, "Audit jurnali", "/audit", `
    <form class="f" method="get"><label>Dan <input type="date" name="dan" value="${from}"></label><label>Gacha <input type="date" name="gacha" value="${to}"></label>
      <input name="kim" placeholder="Kim (login)" value="${esc(actor ?? "")}"><input name="q" placeholder="Qidiruv" value="${esc(q ?? "")}"><button>Ko'rsatish</button></form>
    <table><thead><tr><th>Vaqt</th><th>Kim</th><th>Amal</th><th>Obyekt</th><th>Tafsilot</th><th>Qayerdan</th></tr></thead>
    <tbody>${list.map((a) => `<tr><td class="num">${dt(a.at)}</td><td>${nt(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.object)}</td><td class="small">${esc(a.detail ?? "")}</td><td class="small mut">${esc(a.ip ?? "")}</td></tr>`).join("") || `<tr><td colspan="6" class="mut">Yozuv yo'q</td></tr>`}</tbody></table>
    ${list.length === 500 ? `<p class="small mut">Faqat oxirgi 500 ta ko'rsatildi.</p>` : ""}`);
}

// ---------- Ruxsatlar ----------

export async function permsPage(c: Ctx): Promise<string> {
  const m = await c.admin.rolePerms();
  const roles = Object.keys(m) as (keyof RolePerms)[];
  let group = "";
  const rows = PERMS.map((p) => {
    const g = p.group !== group ? `<tr><td colspan="${roles.length + 2}" style="background:var(--bg);font-weight:600">${esc(p.group)}</td></tr>` : "";
    group = p.group;
    return g + `<tr><td>${esc(p.name)}</td><td style="text-align:center"><input type="checkbox" checked disabled title="Administrator doim hamma narsaga ega"></td>
      ${roles.map((r) => `<td style="text-align:center"><input type="checkbox" name="p.${r}" value="${p.key}" ${m[r].includes(p.key) ? "checked" : ""} aria-label="${esc(ROLE_NAMES[r])}: ${esc(p.name)}"></td>`).join("")}</tr>`;
  }).join("");
  return render(c, "Ruxsatlar", "/ruxsatlar", `
    <p class="small mut">Har bir rol qaysi oynalarni ochishi va nimani o'zgartira olishini belgilang. Ruxsat berilmagan sahifa menyuda ko'rinmaydi va to'g'ridan-to'g'ri manzil bilan ham ochilmaydi.
    Administrator roli doim hamma narsaga ega. "Foydalanuvchilar" va "Ruxsatlar" faqat administratorga ochiq.
    "Mening davomatim" xodim ID si bog'langan har bir foydalanuvchiga ochiq.</p>
    <form method="post" action="/ruxsatlar"><table><thead><tr><th>Oyna yoki amal</th><th style="text-align:center">${esc(ROLE_NAMES.admin)}</th>${roles.map((r) => `<th style="text-align:center">${esc(ROLE_NAMES[r])}</th>`).join("")}</tr></thead>
    <tbody>${rows}</tbody></table><button>Saqlash</button></form>
    <p class="small mut">"Hamma bo'limlarni ko'radi" belgilanmagan rol faqat foydalanuvchiga biriktirilgan bo'lim(lar)ni ko'radi (Foydalanuvchilar sahifasida tanlanadi).</p>`);
}

// ---------- Qurilma kartasi ----------

export async function deviceEditPage(c: Ctx): Promise<string | null> {
  const code = c.q.get("kod");
  const list = (await c.admin.storedDevices()) ?? [];
  const d = code ? list.find((x) => x.code === code) : null;
  if (code && !d) return null;
  const pre = !d ? { name: c.q.get("nom") ?? "", host: c.q.get("host") ?? "", port: Number(c.q.get("port")) || 80 } : null;
  const v = d ? toConfig(d) : pre ? { name: pre.name, host: pre.host, port: pre.port } as Partial<ReturnType<typeof toConfig>> : null;
  const row = d ? (await c.repo.listDevices()).find((x) => x.code === d.code) : null;
  const nextCode = `FT-${list.length + 1}`;
  const dir = v?.direction ?? "IN";
  return render(c, d ? d.name : "Yangi qurilma", "/qurilmalar", `
    <form class="box" method="post" action="/qurilma"><input type="hidden" name="asl" value="${esc(d?.code ?? "")}">
      <div class="grid2">
        <label>Kod (noyob, keyin o'zgartirmang)<input name="kod" value="${esc(d?.code ?? nextCode)}" required pattern="[A-Za-z0-9_-]{1,32}" ${d ? "readonly" : ""}></label>
        <label>Nomi<input name="nom" value="${esc(v?.name ?? "")}" required maxlength="80" placeholder="Asosiy kirish"></label>
        <label>Joyi<input name="joy" value="${esc(v?.location ?? "")}" maxlength="120" placeholder="Bosh bino, 1-qavat"></label>
        <label>IP manzil<input name="host" value="${esc(v?.host ?? "")}" required placeholder="192.168.1.50"></label>
        <label>Port<input type="number" name="port" min="1" max="65535" value="${v?.port ?? 80}"></label>
        <label>Login (terminaldagi alohida foydalanuvchi)<input name="login" value="${esc(v?.username ?? "monitor")}" autocomplete="off"></label>
        <label>Parol ${d ? "(bo'sh qoldirilsa o'zgarmaydi)" : ""}<input type="password" name="parol" autocomplete="new-password" ${d ? "" : "required"}></label>
        <label>Yo'nalish<select name="yonalish">${(["IN", "OUT", "BOTH"] as const).map((x) => opt(x, x === "IN" ? "Kirish" : x === "OUT" ? "Chiqish" : "Kirish va chiqish (bitta terminal)", x === dir)).join("")}</select></label>
        <label>Kirish o'quvchisi raqami (faqat "kirish va chiqish" uchun)<input type="number" name="oquvchi" min="1" max="8" value="${v?.inReaderNo ?? 1}"></label>
        <label><span><input type="checkbox" name="https" value="1" ${v?.https ? "checked" : ""}> HTTPS orqali ulanish</span></label>
        <label><span><input type="checkbox" name="davomat" value="1" ${v?.attendance === false ? "" : "checked"}> ish davomatiga kiradi (yotoqxona uchun olib tashlang)</span></label>
        <label><span><input type="checkbox" name="faol" value="1" ${v?.enabled === false ? "" : "checked"}> nazoratda</span></label>
      </div>
      <p class="small mut">Tizim terminaldan faqat o'qiydi: holat, o'tishlar va xodimlar ro'yxati. Terminalda <b>admin</b> emas, alohida <b>monitor</b> foydalanuvchisini oching. Parol bazada shifrlangan holda saqlanadi.</p>
      <div class="f" style="margin:0"><button name="amal" value="saqla">Saqlash</button><button class="ghost" name="amal" value="tekshir">Ulanishni tekshirish</button>
        <a class="btn ghost" href="/qurilmalar">Orqaga</a>
        ${d ? `<button class="danger" name="amal" value="ochir" formnovalidate onclick="return confirm('Qurilmani ro\'yxatdan olib tashlaysizmi? O\'tishlar tarixi saqlanadi.')">Ro'yxatdan olib tashlash</button>` : ""}</div></form>
    ${row ? `<div class="box"><h2>Holati</h2><p style="margin:0">${row.state === "ONLINE" ? `<span class="ok">ishlayapti</span>` : row.state === "OFFLINE" ? `<span class="bad">o'chiq</span>` : "tekshirilmoqda"}
      · model: ${esc(row.model ?? "—")} ${esc(row.firmwareVersion ?? "")} · oxirgi javob: ${dt(row.lastOkAt)} · oxirgi o'tish: ${dt(row.lastEventAt)}${row.lastError ? `<br><span class="small mut">${esc(row.lastError)}</span>` : ""}</p></div>` : ""}`);
}

// ---------- Sozlamalar ----------

export async function settingsPage(c: Ctx): Promise<string> {
  const s = await c.admin.settings();
  const eff = await effectiveSettings(c.admin, c.env);
  const mode = s.dailyReportTime === "" ? "yoq" : s.dailyReportTime ? "vaqt" : "env";
  const envTime = c.env.dailyReportMin != null ? hhmm(c.env.dailyReportMin) : "yuborilmaydi";
  const mask = (t?: string) => (t ? `${t.split(":")[0]}:••••••${t.slice(-4)}` : "kiritilmagan");
  return render(c, "Sozlamalar", "/sozlamalar", `
    <form class="box" method="post" action="/sozlamalar"><input type="hidden" name="amal" value="saqla">
      <div class="grid2">
        <label>Tashkilot nomi (bo'sh: .env dagi "${esc(c.env.orgName || "—")}")<input name="tashkilot" value="${esc(s.orgName ?? "")}" maxlength="120"></label>
        <label>Telegram bot tokeni · hozirgi: ${esc(mask(eff.telegramToken))}${eff.telegramToken && !eff.tokenFromPanel ? " (.env dan)" : ""}<input name="token" type="password" autocomplete="off" placeholder="yangisini kiritsangiz almashadi"></label>
        <label>Telegram chat ID lari, vergul bilan (bo'sh: .env dagi)<input name="chatlar" value="${esc((s.telegramChatIds ?? []).join(", "))}" placeholder="${esc(c.env.telegramChatIds.join(", ") || "-1001234567890")}"></label>
        <label>Kunlik hisobot<select name="hisobot_rejim">${opt("env", `.env dagidek (${envTime})`, mode === "env")}${opt("vaqt", "Shu vaqtda yuborilsin", mode === "vaqt")}${opt("yoq", "Yuborilmasin", mode === "yoq")}</select></label>
        <label>Hisobot vaqti<input type="time" name="hisobot" value="${esc(s.dailyReportTime || "18:30")}"></label>
        <label>Interfeys tili (asosiy)<select name="til">${opt("uz", "O'zbekcha", s.lang !== "ru")}${opt("ru", "Русский", s.lang === "ru")}</select></label>
        ${eff.tokenFromPanel ? `<label><span><input type="checkbox" name="token_ochir" value="1"> paneldagi tokenni o'chirish (.env dagisi ishlatiladi)</span></label>` : ""}
      </div>
      <p class="small mut">Telegram'ga terminal o'chdi/tiklandi xabarlari va kunlik hisobot boradi. Token bazada shifrlangan holda saqlanadi. O'zgarish darhol kuchga kiradi, qayta ishga tushirish kerak emas.</p>
      <div class="f" style="margin:0"><button>Saqlash</button><button class="ghost" name="amal" value="sinov" formnovalidate>Sinov xabarini yuborish</button></div></form>
    ${await botBox(c)}
    ${can.users(c.user) ? `<div class="box"><h2>Zaxira nusxa</h2><p class="small mut" style="margin-top:0">Butun baza (xodimlar, o'tishlar, sozlamalar, foydalanuvchilar) bitta faylga yuklanadi. Uni xavfsiz joyda saqlang: ichida shaxsiy ma'lumotlar bor.
      Terminal parollari shifrlangan; ularni qayta tiklash uchun .env dagi SECRET_KEY yoki secret.key fayli ham kerak.</p><a class="btn ghost" href="/zaxira">Zaxira nusxani yuklab olish</a></div>` : ""}
    ${can.users(c.user) ? `<form class="box" method="post" action="/sozlamalar"><h2>Parolni unutganda yordam</h2>
      <p class="small mut" style="margin-top:0">Hamma administrator parolini unutsa: tizim o'rnatilgan kompyuterda Start → Face ID nazorati → Parolni tiklash (administrator ruxsati bilan).
      Servis kirishi yoqiq bo'lsa, dastur muallifi ham masofadan yordam bera oladi: kirish sahifasidagi so'rov kodiga u bir martalik javob kodini beradi (bir soatlik sessiya). Har bir servis kirishi audit jurnalga yoziladi va Telegram'ga xabar boradi.</p>
      <div class="stack"><label class="check"><input type="checkbox" name="servis" value="1"${s.serviceAccessOff ? "" : " checked"}> Dastur muallifining servis kirishiga ruxsat</label>
      <div class="actions"><button name="amal" value="servis">Saqlash</button></div></div></form>` : ""}
    <div class="box"><h2>Faqat .env faylida</h2><p class="small mut" style="margin:0">Ma'lumotlar bazasi, panel porti, <b>${esc(c.o.user)}</b> foydalanuvchisining paroli, terminallarni tekshirish oralig'i va asosiy ish vaqti (WORK_START, WORK_END, WORK_DAYS) .env faylida qoladi: ular o'zgarsa tizimni qayta ishga tushirish kerak. Asosiy smenani Smenalar sahifasida ham tahrirlash mumkin.</p></div>`);
}

/** O'z parolini almashtirish. Parol tiklangan bo'lsa (vaqtinchalik), panelning boshqa sahifalari shu yerga yo'naltiriladi. */
export async function passwordPage(c: Ctx): Promise<string> {
  const lock = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
  return render(c, "Parolni almashtirish", "", `
    ${c.user.mustChange ? `<div class="notice info">Parolingiz tiklangan. Davom etish uchun o'zingizning yangi parolingizni qo'ying.</div>` : ""}
    <div class="split">
      <form class="box stack" method="post" action="/parolim">
        <div class="lead"><span class="ico">${lock}</span><div><h2>Yangi parol</h2>
          <p class="small mut">${nt(c.user.name)} · ${nt(c.user.login)}</p></div></div>
        <label>Hozirgi parol${c.user.mustChange ? " (vaqtinchalik)" : ""}<input name="eski" type="password" data-pw autocomplete="current-password" required></label>
        <label>Yangi parol (kamida 8 belgi)<input name="yangi" type="password" data-pw autocomplete="new-password" minlength="8" required></label>
        <label>Yangi parol, takror<input name="takror" type="password" data-pw autocomplete="new-password" minlength="8" required></label>
        <label class="check"><input type="checkbox" onchange="this.form.querySelectorAll('[data-pw]').forEach(function(i){i.type=this.checked?'text':'password'},this)"> Parolni ko'rsatish</label>
        <div class="actions"><button>Saqlash</button>${c.user.mustChange ? "" : `<a class="btn ghost" href="/">Bekor qilish</a>`}</div>
      </form>
      <div class="box"><h2>Yaxshi parol</h2>
        <ul class="tips">
          <li>Kamida 8 belgi, yaxshisi 12 va undan ko'p.</li>
          <li>Harf, raqam va belgi aralash bo'lsin.</li>
          <li>Boshqa sayt yoki pochtadagi parolni ishlatmang.</li>
          <li>Parolni hech kimga aytmang: panel sizdan uni hech qachon so'ramaydi.</li>
        </ul>
        <p class="small mut" style="margin:14px 0 0">Parolni unutsangiz: boshqa administrator Foydalanuvchilar sahifasida almashtiradi yoki tizim o'rnatilgan kompyuterda Start → Face ID nazorati → Parolni tiklash.</p>
      </div>
    </div>`);
}

// ---------- Telegram bot ----------

async function botUsername(c: Ctx): Promise<string | null> {
  return (await c.repo.getDoc<{ username: string }>("botInfo"))?.username ?? null;
}

async function botBox(c: Ctx): Promise<string> {
  const [links, uname, eff] = await Promise.all([botLinks(c.admin), botUsername(c), effectiveSettings(c.admin, c.env)]);
  const rows = links.map((l) => `<tr><td>${nt(l.name)}</td><td class="small">${l.login ? `panel: ${nt(l.login)}` : ""}${l.employeeNo ? ` xodim ID ${esc(l.employeeNo)}` : ""}</td>
    <td class="small">${l.notify ? "kirdi-chiqdi xabari" : "—"}</td><td class="num small">${esc(l.linkedAt.slice(0, 10))}</td>
    <td><form method="post" action="/telegram/uzish" style="margin:0"><input type="hidden" name="chat" value="${l.chatId}"><input type="hidden" name="qayt" value="sozlama"><button class="danger">Uzish</button></form></td></tr>`).join("");
  return `<div class="box"><h2>Telegram bot: xodimlar va rahbarlar uchun</h2>
    <p class="small mut" style="margin-top:0">${eff.telegramToken ? uname ? `Bot: <b>@${esc(uname)}</b>.` : "Bot tokeni kiritilgan, kuzatuvchi ishga tushgach bot nomi shu yerda chiqadi." : "Avval yuqorida bot tokenini kiriting."}
    Har bir odam panelda bir martalik kod oladi (rahbarlar o'zi uchun: menyu → Telegram'ni ulash; xodimlar uchun: xodim kartasi → Telegram ulash kodi) va botga yuboradi.
    Xodim /men va /oy bilan o'z davomatini ko'radi va kirib-chiqqanda xabar oladi. Davomatni ko'rish ruxsati borlar /bugun, /kelmadi, /kech, /ichkarida bilan ro'yxat oladi (faqat o'z bo'limlari).</p>
    <table><thead><tr><th>Kim</th><th>Bog'langan</th><th>Xabarlar</th><th>Ulangan</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="mut">Hali hech kim ulanmagan</td></tr>`}</tbody></table></div>`;
}

export async function telegramPage(c: Ctx): Promise<string> {
  const [links, uname] = await Promise.all([botLinks(c.admin), botUsername(c)]);
  const mine = links.filter((l) => l.login === c.user.login);
  const code = /^\d{6}$/.test(c.q.get("kod") ?? "") ? c.q.get("kod")! : null;
  const deep = uname && code ? `https://t.me/${uname}?start=${code}` : null;
  return render(c, "Telegram'ni ulash", "/telegram", `
    ${code ? `<div class="box"><h2>Kodingiz: <span style="font-size:28px;letter-spacing:.12em">${code}</span></h2>
      <p style="margin:0">${deep ? `Telefonda shu havolani oching: <a href="${esc(deep)}">${esc(deep)}</a><br>yoki ` : ""}Telegram'da ${uname ? `<b>@${esc(uname)}</b>` : "botingizni"} oching va <b>/start ${code}</b> yuboring. Kod 24 soat amal qiladi va bir marta ishlatiladi.</p></div>` : ""}
    <div class="box"><h2>Bot orqali nima olasiz</h2><ul style="margin:0;padding-left:18px">
      ${c.user.employeeNo ? `<li>/men, /oy: o'z davomatingiz; /xabarlar: kirib-chiqqaningizda xabar</li>` : ""}
      ${can.seeJournal(c.user) ? `<li>/bugun, /kelmadi, /kech, /ichkarida: ${can.seeAll(c.user) ? "hamma bo'limlar" : "o'z bo'limlaringiz"} bo'yicha ro'yxat</li>` : ""}
      <li>/uzish: botni uzish</li></ul>
      ${uname ? "" : `<p class="small warn">Bot hali sozlanmagan: administrator Sozlamalar sahifasida bot tokenini kiritishi kerak.</p>`}
      <form method="post" action="/telegram/kod" style="margin:12px 0 0"><button>${code ? "Yangi kod olish" : "Ulash kodini olish"}</button></form></div>
    <h2>Ulangan chatlarim</h2>
    <table><thead><tr><th>Ism</th><th>Ulangan</th><th>Xabarlar</th><th></th></tr></thead><tbody>${mine.map((l) => `<tr><td>${nt(l.name)}</td><td class="num">${esc(l.linkedAt.slice(0, 10))}</td><td>${l.notify ? "yoqilgan" : "—"}</td>
      <td><form method="post" action="/telegram/uzish" style="margin:0"><input type="hidden" name="chat" value="${l.chatId}"><button class="danger">Uzish</button></form></td></tr>`).join("") || `<tr><td colspan="4" class="mut">Ulanmagan</td></tr>`}</tbody></table>`);
}

// ---------- Tarmoqdan qidirish ----------

export async function discoverPage(c: Ctx): Promise<string> {
  const nets = localNetworks();
  const rangeIn = (c.q.get("oraliq") ?? "").trim();
  const mode = c.q.get("usul");
  const known = new Map(((await c.admin.storedDevices()) ?? []).map((d) => [d.host, d]));
  let found: FoundDevice[] | null = null, err: string | null = null, took = 0, scanned = 0;
  if (mode === "sadp" || mode === "oraliq") {
    const t0 = Date.now();
    if (mode === "sadp") found = await sadpScan(3000);
    else {
      const ips = parseRange(rangeIn);
      if (typeof ips === "string") err = ips;
      else { scanned = ips.length; found = await httpScan(ips, { port: Number(c.q.get("port")) || 80 }); }
    }
    took = Math.round((Date.now() - t0) / 100) / 10;
    await c.admin.log(c.user.login, "Tarmoqdan qurilma qidirildi", mode === "sadp" ? "SADP" : rangeIn, err ?? `${found?.length ?? 0} ta topildi`);
  }
  const sug = nets.map((n) => n.address.replace(/\.\d+$/, ".0/24"));
  const net24 = (rangeIn.match(/^(\d+\.\d+\.\d+)\./)?.[1] ?? null);
  const port = esc(c.q.get("port") ?? "80");
  const tryLink = (v: string) => `<a href="/qurilmalar/qidirish?usul=oraliq&port=${port}&oraliq=${encodeURIComponent(v)}"><code>${esc(v)}</code></a>`;
  const examples = [...new Set([...(net24 ? [`${net24}.0/24`] : []), ...sug, "192.168.100.0/24", "192.168.100.70-80"])].slice(0, 5);
  const rows = (found ?? []).map((d) => {
    const k = known.get(d.ip);
    const kind = d.accessTerminal === true ? `<span class="pill ok">Face ID / kirish terminali</span>` : d.accessTerminal === false ? `<span class="pill mut">kamera yoki NVR</span>` : `<span class="pill mut">ISAPI qurilma</span>`;
    const add = k ? `<a href="/qurilma?kod=${encodeURIComponent(k.code)}">qo'shilgan: ${esc(k.name)}</a>`
      : d.activated === false ? `<span class="warn small">faollashtirilmagan: avval SADP Tool yoki iVMS-4200 da parol qo'ying</span>`
      : `<a class="btn" href="/qurilma?host=${encodeURIComponent(d.ip)}&port=${d.httpPort}&nom=${encodeURIComponent(d.model ?? "")}">Qo'shish</a>`;
    return `<tr><td class="num"><b>${esc(d.ip)}</b>${d.httpPort !== 80 ? `<span class="mut">:${d.httpPort}</span>` : ""}</td><td>${esc(d.model ?? "—")}<div class="small mut">${esc(d.serial ?? "")}</div></td>
      <td>${kind}</td><td class="small mut">${esc(d.mac ?? "")}</td><td>${add}</td></tr>`;
  }).join("");
  return render(c, "Tarmoqdan qurilma qidirish", "/qurilmalar", `
    <div class="box"><h2>1. Shu tarmoqda (SADP)</h2>
      <p class="small mut" style="margin-top:0">Hikvision'ning o'z qidiruv usuli. Bu kompyuter ulangan tarmoq ichidagi hamma Hikvision qurilmalarini 3 soniyada topadi: model, seriya raqami, faollashtirilganmi.
      Boshqa VLAN'dagi qurilmalar bu usulda ko'rinmaydi.${nets.length ? ` Tarmoq kartalari: ${nets.map((n) => `${esc(n.name)} ${esc(n.address)}`).join(", ")}.` : ""}</p>
      <form method="get" style="margin:0"><input type="hidden" name="usul" value="sadp"><button>Qidirish</button></form></div>
    <div class="box"><h2>2. IP oralig'i bo'yicha</h2>
      <p class="small mut" style="margin-top:0">Terminallar boshqa VLAN'da bo'lsa: ularning tarmog'ini yozing. Har bir manzilning 80-portiga ISAPI so'rovi yuboriladi (login qilinmaydi). Faqat ichki manzillar, ko'pi bilan 1024 ta.</p>
      <p class="small" style="margin:0 0 8px">Qanday yozish mumkin:
        <b>butun tarmoq</b> <code>192.168.100.0/24</code> (1–254),
        <b>oraliq</b> <code>192.168.100.70-80</code>,
        <b>bir nechta</b> <code>192.168.100.71, 72, 73</code>,
        <b>bitta</b> <code>192.168.100.71</code>.
        <br><span class="mut">Tez tanlash:</span> ${examples.map(tryLink).join(" · ")}</p>
      <form class="f" method="get" style="margin:0"><input type="hidden" name="usul" value="oraliq">
        <input name="oraliq" value="${esc(rangeIn || sug[0] || "192.168.1.0/24")}" style="min-width:300px" list="tarmoqlar" required placeholder="192.168.100.0/24">
        <datalist id="tarmoqlar">${sug.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
        <label>Port <input name="port" type="number" min="1" max="65535" value="${esc(c.q.get("port") ?? "80")}" style="width:90px"></label><button>Tekshirish</button></form></div>
    ${err ? `<div class="notice bad">${esc(err)}</div>` : ""}
    ${found ? `<h2>Natija: ${found.length} ta qurilma <span class="small mut">${scanned ? `${scanned} ta manzil tekshirildi, ` : ""}${took} soniya</span></h2>
      <table><thead><tr><th>IP</th><th>Model</th><th>Turi</th><th>MAC</th><th></th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5" class="mut">Hech narsa topilmadi. ${scanned === 1 && net24
        ? `Faqat <b>bitta</b> manzil (${esc(rangeIn)}) tekshirildi. Butun tarmoqni tekshirish: ${tryLink(`${net24}.0/24`)}`
        : "Terminal yoqilganini, shu tarmoqqa ulanganini va 80-port yopilmaganini tekshiring."}</td></tr>`}</tbody></table>
      <p class="small mut">"Qo'shish" bosilganda IP va model to'ldirilgan forma ochiladi: terminaldagi monitor foydalanuvchisining login va parolini kiritib, "Ulanishni tekshirish" ni bosing.</p>` : ""}`);
}

// ---------- Tizim holati ----------

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1)} GB`;
const mb = (b: number) => `${(b / 1024 ** 2).toFixed(1)} MB`;

export async function systemPage(c: Ctx): Promise<string> {
  const { existsSync, statSync, readFileSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const pkg = (() => { try { return JSON.parse(readFileSync("package.json", "utf8")).version as string; } catch { return "?"; } })();
  const rt = await c.repo.getDoc<{ startedAt: string; node: string; port: number }>("runtime");
  const last = await c.repo.getDoc<BackupInfo>("lastBackup");
  const dbFile = c.o.dbFile ? resolve(c.o.dbFile) : null;
  const dbSize = dbFile && existsSync(dbFile) ? statSync(dbFile).size : null;
  const disk = diskFree(dbFile ? resolve(dbFile, "..") : ".");
  const backupDir = resolve(c.o.backupDir ?? "./data/zaxira");
  const backups = listBackups(backupDir);
  const devices = (await c.repo.listDevices()).filter((d) => d.enabled);
  const lastEvent = devices.reduce<Date | null>((m, d) => (d.lastEventAt && (!m || d.lastEventAt > m) ? d.lastEventAt : m), null);
  const eff = await effectiveSettings(c.admin, c.env);
  const bot = await c.repo.getDoc<{ username: string }>("botInfo");
  const ok = (b: boolean) => (b ? `<span class="pill ok">joyida</span>` : `<span class="pill bad">e'tibor</span>`);
  const hoursSince = (d: Date | null) => (d ? (c.now.getTime() - d.getTime()) / 3600_000 : Infinity);
  const backupOk = !dbFile || (!!last?.ok && hoursSince(new Date(last.at)) < 36);
  const diskOk = !disk || disk.free > 2 * 1024 ** 3;
  const rows: [string, string, boolean | null][] = [
    ["Versiya", `faceid-monitor ${esc(pkg)} · Node.js ${esc(rt?.node ?? process.version)}`, null],
    ["Ishlayapti", rt ? `${dt(new Date(rt.startedAt))} dan beri (${humanDuration(c.now.getTime() - new Date(rt.startedAt).getTime())})` : "—", null],
    ["Panel manzili", `port ${esc(rt?.port ?? c.o.port)} · shu kompyuterda <a href="http://localhost:${esc(rt?.port ?? c.o.port)}/">http://localhost:${esc(rt?.port ?? c.o.port)}/</a>`, null],
    ["Baza", dbFile ? `SQLite · ${esc(dbFile)}${dbSize != null ? ` · ${mb(dbSize)}` : ""}` : "PostgreSQL", null],
    ["Diskda bo'sh joy", disk ? `${gb(disk.free)} / ${gb(disk.total)}` : "aniqlab bo'lmadi", diskOk],
    ["Oxirgi zaxira nusxa", !dbFile ? "PostgreSQL: pg_dump bilan oling" : last ? `${esc(last.at.replace("T", " "))} · ${last.ok ? mb(last.bytes) : `<span class="bad">xato: ${esc(last.error ?? "")}</span>`}` : "hali olinmagan (har kuni 02:30 da olinadi)", dbFile ? backupOk : null],
    ["Zaxira papkasi", `${esc(backupDir)} · ${backups.length} ta nusxa (oxirgi 30 kun saqlanadi)`, null],
    ["Terminallar", `${devices.filter((d) => d.state === "ONLINE").length} / ${devices.length} ishlayapti`, devices.every((d) => d.state !== "OFFLINE")],
    ["Oxirgi o'tish", lastEvent ? `${dt(lastEvent)} (${humanDuration(c.now.getTime() - lastEvent.getTime())} oldin)` : "hali yo'q", devices.length ? hoursSince(lastEvent) < 72 : null],
    ["Telegram", eff.telegramToken ? `${bot ? `@${esc(bot.username)}` : "token bor"}${eff.telegramChatIds.length ? ` · ogohlantirishlar: ${esc(eff.telegramChatIds.join(", "))}` : " · ogohlantirish chati kiritilmagan"}` : "sozlanmagan", null],
  ];
  return render(c, "Tizim holati", "/holat", `
    <table><tbody>${rows.map(([k, v, s]) => `<tr><td style="width:220px" class="mut">${k}</td><td>${v}</td><td style="width:110px">${s == null ? "" : ok(s)}</td></tr>`).join("")}</tbody></table>
    ${dbFile ? `<div class="box"><h2>Zaxira nusxalar</h2>
      <form method="post" action="/holat/zaxira" class="f"><button>Hozir zaxira olish</button><a class="btn ghost" href="/zaxira">Hozirgi bazani yuklab olish</a></form>
      <table><thead><tr><th>Fayl</th><th>Hajmi</th><th>Vaqti</th></tr></thead><tbody>${backups.slice(0, 10).map((b) => `<tr><td>${esc(b.name)}</td><td class="num">${mb(b.bytes)}</td><td class="num">${dt(b.at)}</td></tr>`).join("") || `<tr><td colspan="3" class="mut">Hali yo'q</td></tr>`}</tbody></table>
      <p class="small mut" style="margin:0">Tiklash: tizimni to'xtating, kerakli faylni <code>data\\faceid.db</code> o'rniga ko'chiring, qayta ishga tushiring. Kompyuter buzilishiga qarshi zaxira papkasini vaqti-vaqti bilan boshqa diskka yoki flesh-diskka ham ko'chiring.</p></div>` : ""}
    <p class="small mut">Kunlik zaxira olinmasa yoki diskda 2 GB dan kam joy qolsa, Sozlamalardagi Telegram chatiga xabar boradi.</p>`);
}

