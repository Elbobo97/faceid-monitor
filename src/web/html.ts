// Oddiy server tomonida yig'iladigan HTML. Freymvork kerak emas.

import { ROLE_NAMES } from "../admin/types.ts";
import type { DayStatus } from "../journal.ts";
import { STATUS_NAMES } from "../journal.ts";
import { can, type SessionUser } from "./auth.ts";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const CSS = `
:root{--bg:#f6f7f9;--card:#fff;--tx:#1d2330;--mut:#667085;--bd:#e4e7ec;--ok:#12805c;--bad:#c4320a;--warn:#b54708;--acc:#1f5fbf;
--s-ok:#1a9e6f;--s-late:#e0a21b;--s-early:#d9622b;--s-noexit:#8a94a6;--s-abs:#d1343a;--s-leave:#7b61c9;--s-off:#c9cfd8}
@media (prefers-color-scheme:dark){:root{--bg:#111418;--card:#1a1f26;--tx:#e6e9ef;--mut:#98a2b3;--bd:#2b323c;--ok:#3ccb8f;--bad:#ff7a59;--warn:#f5b84a;--acc:#6ea8ff;
--s-ok:#34c38f;--s-late:#f0b93b;--s-early:#f0804a;--s-noexit:#7d8799;--s-abs:#f05a5f;--s-leave:#a08cf0;--s-off:#3a414c}}
*{box-sizing:border-box}a{color:var(--acc)}body{margin:0;font:15px/1.45 system-ui,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--tx)}
header{display:flex;gap:14px;align-items:center;padding:10px 22px;background:var(--card);border-bottom:1px solid var(--bd);flex-wrap:wrap}
header b{font-size:16px;margin-right:10px}header a{color:var(--mut);text-decoration:none;padding:4px 2px}header a.on{color:var(--acc);border-bottom:2px solid var(--acc)}
header .me{margin-left:auto;color:var(--mut);font-size:13px;display:flex;gap:10px;align-items:center}
main{max-width:1240px;margin:0 auto;padding:20px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:18px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:14px}
.card .n{font-size:28px;font-weight:600;font-variant-numeric:tabular-nums}.card .l{color:var(--mut);font-size:13px}
.card .s{font-size:13px;margin-top:4px}
a.card{color:inherit;text-decoration:none}a.card:hover{border-color:var(--acc)}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--bd);border-radius:10px;overflow:hidden;margin-bottom:20px}
th,td{padding:8px 10px;border-bottom:1px solid var(--bd);text-align:left;vertical-align:top}th{font-size:12px;color:var(--mut);font-weight:600;text-transform:uppercase;letter-spacing:.03em}
td.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.pill{display:inline-block;padding:1px 9px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid currentColor;white-space:nowrap}
.ok{color:var(--ok)}.bad{color:var(--bad)}.warn{color:var(--warn)}.mut{color:var(--mut)}
h2{font-size:17px;margin:22px 0 10px}form.f{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px}
input,select,button,textarea{font:inherit;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;background:var(--card);color:var(--tx)}
button,.btn{background:var(--acc);color:#fff;border:0;cursor:pointer;text-decoration:none;padding:6px 12px;border-radius:6px;display:inline-block}
button.ghost,.btn.ghost{background:transparent;color:var(--acc);border:1px solid var(--bd)}
button.danger{background:transparent;color:var(--bad);border:1px solid var(--bd)}
.small{font-size:13px}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.chip{display:inline-flex;gap:6px;align-items:center;padding:4px 10px;border:1px solid var(--bd);border-radius:999px;background:var(--card);color:var(--tx);text-decoration:none;font-size:13px}
.chip.on{border-color:var(--acc);color:var(--acc);font-weight:600}.chip b{font-variant-numeric:tabular-nums}
.dot{width:9px;height:9px;border-radius:2px;display:inline-block;flex:none}
.st{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.box{background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:14px 16px;margin-bottom:18px}
.box h2{margin-top:0}.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px 16px;align-items:end}
.grid2 label{display:flex;flex-direction:column;gap:3px;font-size:13px;color:var(--mut)}
.notice{padding:10px 14px;border-radius:8px;border:1px solid var(--bd);background:var(--card);margin-bottom:14px}
.notice.ok{border-color:var(--ok)}.notice.bad{border-color:var(--bad)}
.bar{height:8px;border-radius:4px;background:var(--bd);overflow:hidden;min-width:80px}.bar i{display:block;height:100%;background:var(--s-ok)}
.tabel td,.tabel th{padding:4px 5px;text-align:center;font-size:12px}.tabel td:first-child,.tabel th:first-child{text-align:left}
.c-K{color:var(--s-late);font-weight:700}.c-E,.c-KE{color:var(--s-early);font-weight:700}.c-A{color:var(--s-abs);font-weight:700}
.c-T{color:var(--s-leave);font-weight:700}.c-D{color:var(--mut)}.c-Q{color:var(--s-noexit);font-weight:700}
.chart{width:100%;height:auto;display:block}.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin:6px 0 0}
.login{max-width:360px;margin:9vh auto;background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:24px}
.login label{display:block;margin-bottom:10px;font-size:13px;color:var(--mut)}.login input{width:100%;margin-top:3px}
`;

/** Holat rangi (grafik va belgilar uchun bitta joyda). */
export const STATUS_COLOR: Record<DayStatus, string> = {
  TOLIQ: "var(--s-ok)", ISHDA: "var(--s-ok)", KECH: "var(--s-late)", ERTA: "var(--s-early)", TOLIQMAS: "var(--s-early)",
  CHIQISH_YOQ: "var(--s-noexit)", KELMADI: "var(--s-abs)", HALI_KELMADI: "var(--s-off)", TATIL: "var(--s-leave)", DAM: "var(--s-off)",
};

export const statusCell = (s: DayStatus, note?: string | null) =>
  `<span class="st"><span class="dot" style="background:${STATUS_COLOR[s]}"></span>${esc(STATUS_NAMES[s])}</span>${note ? `<div class="small mut">${esc(note)}</div>` : ""}`;

export interface PageOpts { refreshSec?: number; org?: string; user?: SessionUser | null; flash?: { ok: boolean; text: string } | null }

export function nav(user: SessionUser | null | undefined): [string, string][] {
  if (!user) return [["/", "Qurilmalar"], ["/davomat", "Davomat"], ["/hodisalar", "Hodisalar"]];
  const n: [string, string][] = [];
  if (can.seeJournal(user)) n.push(["/", "Bosh sahifa"], ["/davomat", "Davomat jurnali"]);
  if (can.reports(user)) n.push(["/hisobotlar", "Hisobotlar"]);
  if (user.employeeNo) n.push(["/men", "Mening davomatim"]);
  if (can.seePeople(user)) n.push(["/xodimlar", "Xodimlar"]);
  if (can.shifts(user)) n.push(["/smenalar", "Smenalar"]);
  if (can.leaves(user)) n.push(["/tatillar", "Ta'til va bayramlar"]);
  if (can.devices(user)) n.push(["/qurilmalar", "Qurilmalar"], ["/hodisalar", "Hodisalar"]);
  if (can.settings(user)) n.push(["/sozlamalar", "Sozlamalar"]);
  if (can.users(user)) n.push(["/foydalanuvchilar", "Foydalanuvchilar"], ["/ruxsatlar", "Ruxsatlar"]);
  if (can.audit(user)) n.push(["/audit", "Audit"]);
  return n;
}

export function page(title: string, active: string, body: string, opts: PageOpts = {}): string {
  const u = opts.user;
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${opts.refreshSec ? `<meta http-equiv="refresh" content="${opts.refreshSec}">` : ""}
<title>${esc(title)} | ${opts.org ? esc(opts.org) + " | " : ""}Face ID nazorati</title><style>${CSS}</style></head><body>
<header><b>${opts.org ? esc(opts.org) + " · " : ""}Face ID nazorati</b>${nav(u).map(([h, t]) => `<a href="${h}" class="${active === h ? "on" : ""}">${t}</a>`).join("")}
${u ? `<span class="me">${esc(u.name)} · ${esc(ROLE_NAMES[u.role])}<form method="post" action="/chiqish" style="margin:0"><button class="ghost" style="padding:3px 9px">Chiqish</button></form></span>` : ""}</header>
<main>${opts.flash ? `<div class="notice ${opts.flash.ok ? "ok" : "bad"}">${esc(opts.flash.text)}</div>` : ""}<h1 style="font-size:21px;margin:0 0 14px">${esc(title)}</h1>${body}</main></body></html>`;
}

export function loginPage(org: string | undefined, error: string | null, next: string): string {
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kirish | Face ID nazorati</title><style>${CSS}</style></head><body>
<form class="login" method="post" action="/kirish"><h1 style="font-size:20px;margin:0 0 4px">Face ID nazorati</h1>
<div class="mut small" style="margin-bottom:16px">${esc(org || "")}</div>
${error ? `<div class="notice bad">${esc(error)}</div>` : ""}
<input type="hidden" name="next" value="${esc(next)}">
<label>Login<input name="login" autocomplete="username" required autofocus></label>
<label>Parol<input name="parol" type="password" autocomplete="current-password" required></label>
<button style="width:100%;margin-top:6px">Kirish</button></form></body></html>`;
}

/** Kunlar bo'yicha holatlar ustunli grafigi (SVG). Har bir ustun: bir kun, qatlamlar: holatlar. */
export function trendChart(days: { date: string; dayOff: boolean; parts: { status: DayStatus; n: number }[] }[]): string {
  const W = 760, H = 180, pad = 26;
  const max = Math.max(1, ...days.map((d) => d.parts.reduce((a, p) => a + p.n, 0)));
  const bw = (W - pad) / Math.max(1, days.length);
  const bars = days.map((d, i) => {
    let y = H - 18;
    const x = pad + i * bw + bw * 0.15, w = bw * 0.7;
    const rects = d.parts.filter((p) => p.n).map((p) => {
      const h = (p.n / max) * (H - 30);
      y -= h;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${STATUS_COLOR[p.status]}"><title>${d.date}: ${STATUS_NAMES[p.status]} ${p.n}</title></rect>`;
    }).join("");
    const label = i % Math.ceil(days.length / 10) === 0 ? `<text x="${(x + w / 2).toFixed(1)}" y="${H - 4}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".6">${d.date.slice(8, 10)}.${d.date.slice(5, 7)}</text>` : "";
    const off = d.dayOff ? `<rect x="${(pad + i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H - 18}" fill="var(--s-off)" opacity=".25"><title>${d.date}: dam olish</title></rect>` : "";
    return off + rects + label;
  }).join("");
  const axis = [0, 0.5, 1].map((f) => {
    const y = H - 18 - f * (H - 30);
    return `<line x1="${pad}" x2="${W}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".1"/><text x="0" y="${y + 3}" font-size="10" fill="currentColor" opacity=".6">${Math.round(max * f)}</text>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kunlar bo'yicha davomat">${axis}${bars}</svg>`;
}

export const legend = (items: DayStatus[]) =>
  `<div class="legend">${items.map((s) => `<span class="st"><span class="dot" style="background:${STATUS_COLOR[s]}"></span>${esc(STATUS_NAMES[s])}</span>`).join("")}</div>`;
