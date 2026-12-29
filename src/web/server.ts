// Veb panel: qurilmalar holati, kunlik davomat, hodisalar jurnali, CSV eksport va JSON API.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { buildAttendance, type AttendanceReport } from "../attendance.ts";
import type { Repo } from "../repo/types.ts";
import { humanDuration, localDate, localDayRange, localTime } from "../time.ts";
import type { DeviceRow, EventRow } from "../types.ts";
import { esc, page } from "./html.ts";

export interface WebOptions {
  port: number;
  orgName?: string;
  user: string;
  password: string;
  workStartMin: number;
  workDays?: Set<number>;
  lateGraceMin: number;
  now?: () => Date;
}

function safeEq(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const dt = (d: Date | null) => (d ? `${localDate(d)} ${localTime(d)}` : "—");
const tm = (d: Date | null) => (d ? localTime(d) : "—");
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

function stateCell(d: DeviceRow): string {
  if (!d.enabled) return `<span class="pill mut">nazoratda emas</span>`;
  if (d.state === "ONLINE" && d.lastError) return `<span class="pill warn">xato</span>`;
  if (d.state === "ONLINE") return `<span class="pill ok">ishlayapti</span>`;
  if (d.state === "OFFLINE") return `<span class="pill bad">o'chiq</span>`;
  return `<span class="pill mut">tekshirilmoqda</span>`;
}

const DIR: Record<string, string> = { IN: "kirish", OUT: "chiqish" };

export function createWebServer(repo: Repo, o: WebOptions): Server {
  const now = o.now ?? (() => new Date());

  async function attendance(date: string): Promise<AttendanceReport> {
    const [from, to] = localDayRange(date);
    const excluded = new Set((await repo.listDevices()).filter((d) => !d.forAttendance).map((d) => d.id));
    return buildAttendance(date, await repo.events({ from, to }), await repo.listPersons(),
      { workStartMin: o.workStartMin, graceMin: o.lateGraceMin, workDays: o.workDays, excludeDeviceIds: excluded });
  }

  function parseDate(q: URLSearchParams): string {
    const s = q.get("sana");
    if (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(localDayRange(s)[0].getTime())) return s;
    return localDate(now());
  }

  async function devicesPage(): Promise<string> {
    const devices = await repo.listDevices();
    const changes = await repo.statusChanges(30);
    const active = devices.filter((d) => d.enabled);
    const on = active.filter((d) => d.state === "ONLINE" && !d.lastError).length;
    const off = active.filter((d) => d.state === "OFFLINE").length;
    const rep = await attendance(localDate(now()));
    const rows = devices.map((d) => `<tr>
      <td><b>${esc(d.name)}</b><div class="small mut">${esc(d.code)}${d.location ? " · " + esc(d.location) : ""}</div></td>
      <td>${stateCell(d)}${d.state === "OFFLINE" && d.stateSince ? `<div class="small bad">${now().getTime() - d.stateSince.getTime() < 60_000 ? "hozirgina o'chdi" : humanDuration(now().getTime() - d.stateSince.getTime()) + " dan beri"}</div>` : ""}
        ${d.lastError ? `<div class="small mut">${esc(d.lastError)}</div>` : ""}</td>
      <td class="num">${esc(d.host)}<div class="small mut">${d.latencyMs != null ? d.latencyMs + " ms" : ""}</div></td>
      <td>${esc(d.model ?? "—")}<div class="small mut">${esc(d.firmwareVersion ?? "")}</div></td>
      <td class="num">${dt(d.lastOkAt)}</td>
      <td class="num">${dt(d.lastEventAt)}</td>
      <td>${esc(d.direction === "BOTH" ? "kirish va chiqish" : DIR[d.direction])}${d.forAttendance ? "" : `<div class="small mut">davomatga kirmaydi</div>`}</td></tr>`).join("");
    const log = changes.map((c) => `<tr><td class="num">${dt(c.at)}</td><td>${esc(c.deviceName)}</td>
      <td>${c.state === "ONLINE" ? `<span class="ok">ishga tushdi</span>` : c.state === "OFFLINE" ? `<span class="bad">o'chdi</span>` : esc(c.state)}</td>
      <td class="small mut">${esc(c.note ?? "")}</td></tr>`).join("");
    return page("Qurilmalar", "/", `
      <div class="cards">
        <div class="card"><div class="n ok">${on}</div><div class="l">ishlayotgan terminal</div></div>
        <div class="card"><div class="n ${off ? "bad" : ""}">${off}</div><div class="l">o'chiq terminal</div></div>
        <div class="card"><div class="n">${rep.totals.present}</div><div class="l">bugun kelganlar</div></div>
        <div class="card"><div class="n">${rep.totals.stillInside}</div><div class="l">hozir ichkarida (taxminan)</div></div>
      </div>
      <table><thead><tr><th>Terminal</th><th>Holat</th><th>IP</th><th>Model</th><th>Oxirgi javob</th><th>Oxirgi o'tish</th><th>Yo'nalish</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="7" class="mut">devices.json da qurilma yo'q</td></tr>`}</tbody></table>
      <h2>Holat o'zgarishlari</h2>
      <table><thead><tr><th>Vaqt</th><th>Terminal</th><th>Hodisa</th><th>Izoh</th></tr></thead>
      <tbody>${log || `<tr><td colspan="4" class="mut">Hali o'zgarish yo'q</td></tr>`}</tbody></table>
      <p class="small mut">Sahifa har 30 soniyada yangilanadi.</p>`, { refreshSec: 30, org: o.orgName });
  }

  async function attendancePage(q: URLSearchParams): Promise<string> {
    const date = parseDate(q);
    const rep = await attendance(date);
    const rows = rep.rows.map((r, i) => `<tr>
      <td class="num">${i + 1}</td><td><b>${esc(r.name)}</b><div class="small mut">ID ${esc(r.employeeNo)}${r.department ? " · " + esc(r.department) : ""}</div></td>
      <td class="num ${r.late ? "warn" : ""}">${tm(r.firstIn)}${r.late ? `<div class="small">${r.lateMin} daq kech</div>` : ""}</td>
      <td class="num">${r.stillInside ? `<span class="ok">ichkarida</span>` : tm(r.lastOut)}</td>
      <td class="num">${r.insideMs ? humanDuration(r.insideMs) : "—"}</td>
      <td class="num">${r.passes}</td><td class="small">${esc(r.devices.join(", "))}</td></tr>`).join("");
    const absent = rep.absent.map((p) => `<tr><td><b>${esc(p.name || "ID " + p.employeeNo)}</b></td><td class="num">${esc(p.employeeNo)}</td><td>${esc(p.department ?? "")}</td></tr>`).join("");
    return page("Davomat", "/davomat", `
      <form class="f" method="get"><label>Sana <input type="date" name="sana" value="${esc(date)}"></label>
        <button>Ko'rsatish</button>
        <a class="btn" href="/davomat.csv?sana=${esc(date)}">Excel (CSV) yuklab olish</a></form>
      ${rep.dayOff ? `<p class="warn">Dam olish kuni: kechikish va kelmaganlar hisoblanmaydi.</p>` : ""}
      <div class="cards">
        <div class="card"><div class="n">${rep.totals.present}</div><div class="l">keldi</div></div>
        <div class="card"><div class="n warn">${rep.totals.late}</div><div class="l">kechikdi (${hhmm(o.workStartMin)} + ${o.lateGraceMin} daq)</div></div>
        <div class="card"><div class="n">${rep.totals.absent}</div><div class="l">kelmadi</div></div>
        <div class="card"><div class="n">${rep.totals.failed}</div><div class="l">tanilmagan urinish</div></div>
      </div>
      <table><thead><tr><th>#</th><th>Xodim</th><th>Keldi</th><th>Ketdi</th><th>Ichkarida</th><th>O'tishlar</th><th>Terminal</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="7" class="mut">Bu sanada o'tish yo'q</td></tr>`}</tbody></table>
      <h2>Kelmaganlar (${rep.absent.length})</h2>
      <table><thead><tr><th>Xodim</th><th>ID</th><th>Bo'lim</th></tr></thead>
      <tbody>${absent || `<tr><td colspan="3" class="mut">${rep.dayOff ? "Dam olish kuni" : "Ro'yxatdagi hamma keldi yoki xodimlar ro'yxati hali yuklanmagan"}</td></tr>`}</tbody></table>`, { org: o.orgName });
  }

  async function eventsPage(q: URLSearchParams): Promise<string> {
    const date = parseDate(q);
    const [from, to] = localDayRange(date);
    const devices = await repo.listDevices();
    const devId = devices.find((d) => String(d.id) === q.get("qurilma"))?.id;
    const res = q.get("natija");
    const result = res === "PASS" || res === "FAIL" || res === "OTHER" ? res : undefined;
    const list = (await repo.events({ from, to, deviceId: devId, result })).reverse().slice(0, 1000);
    const rows = list.map((e: EventRow) => `<tr>
      <td class="num">${localTime(e.time, true)}</td><td>${esc(e.deviceName)}</td>
      <td class="${e.result === "PASS" ? "ok" : e.result === "FAIL" ? "bad" : "mut"}">${esc(e.label)}</td>
      <td>${e.direction ? DIR[e.direction] : "—"}</td>
      <td>${esc(e.name ?? "")}${e.employeeNo ? ` <span class="small mut">ID ${esc(e.employeeNo)}</span>` : ""}</td></tr>`).join("");
    return page("Hodisalar", "/hodisalar", `
      <form class="f" method="get"><label>Sana <input type="date" name="sana" value="${esc(date)}"></label>
        <select name="qurilma"><option value="">Hamma terminallar</option>${devices.map((d) => `<option value="${d.id}" ${d.id === devId ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select>
        <select name="natija"><option value="">Hamma natijalar</option>
          <option value="PASS" ${result === "PASS" ? "selected" : ""}>O'tdi</option>
          <option value="FAIL" ${result === "FAIL" ? "selected" : ""}>Rad etildi</option>
          <option value="OTHER" ${result === "OTHER" ? "selected" : ""}>Boshqa</option></select>
        <button>Ko'rsatish</button></form>
      <table><thead><tr><th>Vaqt</th><th>Terminal</th><th>Hodisa</th><th>Yo'nalish</th><th>Xodim</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5" class="mut">Hodisa yo'q</td></tr>`}</tbody></table>
      ${list.length === 1000 ? `<p class="small mut">Faqat oxirgi 1000 ta ko'rsatildi.</p>` : ""}`, { org: o.orgName });
  }

  async function attendanceCsv(q: URLSearchParams): Promise<string> {
    const rep = await attendance(parseDate(q));
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Sana", "ID", "F.I.Sh", "Bo'lim", "Keldi", "Ketdi", "Ichkarida (daq)", "Kechikish (daq)", "O'tishlar", "Holat"].map(cell).join(";")];
    for (const r of rep.rows) lines.push([rep.date, r.employeeNo, r.name, r.department ?? "", tm(r.firstIn),
      r.stillInside ? "" : tm(r.lastOut), Math.round(r.insideMs / 60000), r.late ? r.lateMin : 0, r.passes,
      r.late ? "kechikdi" : "keldi"].map(cell).join(";"));
    for (const p of rep.absent) lines.push([rep.date, p.employeeNo, p.name, p.department ?? "", "", "", 0, 0, 0, "kelmadi"].map(cell).join(";"));
    return "\uFEFF" + lines.join("\r\n"); // BOM: Excel o'zbek/kirill harflarini to'g'ri ochadi
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/health") { res.end("ok"); return; }

    const auth = req.headers.authorization ?? "";
    const [, b64] = auth.split(" ");
    const [u, ...pw] = Buffer.from(b64 ?? "", "base64").toString().split(":");
    if (!o.password || !safeEq(u ?? "", o.user) || !safeEq(pw.join(":"), o.password)) {
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Face ID nazorati", charset="UTF-8"', "Content-Type": "text/plain; charset=utf-8" });
      res.end(o.password ? "Login talab qilinadi" : "WEB_PASSWORD o'rnatilmagan, panel yopiq");
      return;
    }

    const html = (s: string) => { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(s); };
    const json = (v: unknown) => { res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(v)); };
    const q = url.searchParams;
    switch (url.pathname) {
      case "/": return html(await devicesPage());
      case "/davomat": return html(await attendancePage(q));
      case "/hodisalar": return html(await eventsPage(q));
      case "/davomat.csv": {
        const d = parseDate(q);
        res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="davomat-${d}.csv"` });
        res.end(await attendanceCsv(q)); return;
      }
      case "/api/holat": return json(await repo.listDevices());
      case "/api/davomat": return json(await attendance(parseDate(q)));
      default: res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Topilmadi");
    }
  }

  return createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error("[web]", e);
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Ichki xato");
    });
  });
}
