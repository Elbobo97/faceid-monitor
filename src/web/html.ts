// Oddiy server tomonida yig'iladigan HTML. Freymvork kerak emas.

import { ROLE_NAMES } from "../admin/types.ts";
import type { DayStatus } from "../journal.ts";
import { STATUS_NAMES } from "../journal.ts";
import { can, type SessionUser } from "./auth.ts";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const CSS = `
:root{color-scheme:light dark;--bg:#f4f6f9;--card:#fff;--tx:#172033;--mut:#5f6b7d;--bd:#e3e7ee;--soft:#f0f3f8;--ok:#12805c;--bad:#c4320a;--warn:#a85d00;
--acc:#2457c5;--acc-h:#1c47a6;--on-acc:#fff;--acc-soft:#e8effc;--shadow:0 1px 2px rgba(16,24,40,.06),0 1px 3px rgba(16,24,40,.08);
--s-ok:#1a9e6f;--s-late:#e0a21b;--s-early:#d9622b;--s-noexit:#8a94a6;--s-abs:#d1343a;--s-leave:#7b61c9;--s-off:#c9cfd8}
@media (prefers-color-scheme:dark){:root{--bg:#0f1318;--card:#171c23;--tx:#e6e9ef;--mut:#9aa4b4;--bd:#29313c;--soft:#1d232c;--ok:#3ccb8f;--bad:#ff7a59;--warn:#f5b84a;
--acc:#6ea8ff;--acc-h:#8dbbff;--on-acc:#0b1424;--acc-soft:#1c2a42;--shadow:0 1px 2px rgba(0,0,0,.4);
--s-ok:#34c38f;--s-late:#f0b93b;--s-early:#f0804a;--s-noexit:#7d8799;--s-abs:#f05a5f;--s-leave:#a08cf0;--s-off:#3a414c}}
*{box-sizing:border-box}a{color:var(--acc)}a:hover{color:var(--acc-h)}
body{margin:0;font:14.5px/1.5 system-ui,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--tx)}
:focus-visible{outline:2px solid var(--acc);outline-offset:2px}

/* --- Yuqori menyu --- */
header.top{position:sticky;top:0;z-index:20;background:var(--card);border-bottom:1px solid var(--bd);box-shadow:var(--shadow)}
.top .in{max-width:1280px;margin:0 auto;padding:0 20px;height:56px;display:flex;align-items:center;gap:6px}
.brand{display:flex;align-items:center;gap:10px;color:var(--tx);text-decoration:none;margin-right:14px;min-width:0}
.brand i{width:28px;height:28px;border-radius:8px;background:linear-gradient(135deg,var(--acc),#4fb3a9);flex:none;display:grid;place-items:center;color:#fff;font:700 13px/1 system-ui;font-style:normal}
.brand b{font-size:15px;white-space:nowrap}.brand small{display:block;color:var(--mut);font-size:12px;font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px}
nav.menu{display:flex;align-items:center;gap:2px;flex:1;min-width:0}
.menu>a,.dd>summary{display:flex;align-items:center;gap:6px;height:36px;padding:0 12px;border-radius:8px;color:var(--mut);text-decoration:none;font-weight:500;cursor:pointer;list-style:none;white-space:nowrap;user-select:none}
.dd>summary::-webkit-details-marker{display:none}
.dd>summary::after{content:"";width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg) translateY(-2px);opacity:.7}
.menu>a:hover,.dd>summary:hover{background:var(--soft);color:var(--tx)}
.menu>a.on,.dd.on>summary{color:var(--acc);background:var(--acc-soft)}
.dd{position:relative}
.dd .pop{position:absolute;top:42px;left:0;min-width:220px;background:var(--card);border:1px solid var(--bd);border-radius:10px;box-shadow:0 10px 30px rgba(16,24,40,.14);padding:6px;display:flex;flex-direction:column}
.dd .pop a{padding:8px 10px;border-radius:7px;color:var(--tx);text-decoration:none;white-space:nowrap}
.dd .pop a:hover{background:var(--soft)}.dd .pop a.on{color:var(--acc);background:var(--acc-soft);font-weight:600}
.me{margin-left:auto}.me .pop{left:auto;right:0}.me>summary{color:var(--tx)}
.me .who{padding:6px 10px 8px;border-bottom:1px solid var(--bd);margin-bottom:4px}.me .who div{font-size:12px;color:var(--mut)}
.me .pop button{width:100%;text-align:left;background:transparent;color:var(--bad);padding:8px 10px;border-radius:7px;font-weight:500}
.me .pop button:hover{background:var(--soft)}
.avatar{width:28px;height:28px;border-radius:50%;background:var(--acc-soft);color:var(--acc);display:grid;place-items:center;font-weight:700;font-size:12px}
.burger{display:none}
@media (max-width:900px){
  .top .in{height:auto;min-height:56px;flex-wrap:wrap;padding:8px 14px}
  .burger{display:block;margin-left:auto}.burger>summary::after{display:none}
  nav.menu{display:none;flex-basis:100%;flex-direction:column;align-items:stretch;padding:6px 0 10px}
  .burger[open]~nav.menu{display:flex}
  .dd .pop{position:static;box-shadow:none;border:0;padding:0 0 0 12px;min-width:0}
  .dd:not([open]) .pop{display:none}
  .me{margin-left:0}.brand small{max-width:160px}
}

/* --- Sahifa --- */
main{max-width:1280px;margin:0 auto;padding:22px 20px 40px}
h1.title{font-size:22px;font-weight:650;margin:0 0 16px;letter-spacing:-.01em}
h2{font-size:16px;font-weight:650;margin:24px 0 10px}
.small{font-size:13px}.ok{color:var(--ok)}.bad{color:var(--bad)}.warn{color:var(--warn)}.mut{color:var(--mut)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-bottom:20px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:16px;box-shadow:var(--shadow)}
.card .n{font-size:30px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.15}.card .l{color:var(--mut);font-size:13px;margin-top:2px}
.card .s{font-size:13px;margin-top:6px}
@media (max-width:600px){.cards{grid-template-columns:1fr 1fr;gap:10px}.card{padding:12px}.card .n{font-size:24px}}
a.card{color:inherit;text-decoration:none;transition:border-color .15s,transform .15s}a.card:hover{border-color:var(--acc);transform:translateY(-1px)}
.box{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:16px 18px;margin-bottom:20px;box-shadow:var(--shadow)}
.box h2{margin-top:0}
table{width:100%;border-collapse:separate;border-spacing:0;background:var(--card);border:1px solid var(--bd);border-radius:12px;overflow:hidden;margin-bottom:20px;box-shadow:var(--shadow)}
th,td{padding:9px 12px;border-bottom:1px solid var(--bd);text-align:left;vertical-align:top}
tbody tr:last-child td{border-bottom:0}tbody tr:hover td{background:var(--soft)}
th{font-size:11.5px;color:var(--mut);font-weight:600;text-transform:uppercase;letter-spacing:.04em;background:var(--soft)}
td.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.box table{box-shadow:none}
@media (max-width:800px){table{display:block;overflow-x:auto}}
.pill{display:inline-block;padding:1px 9px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid currentColor;white-space:nowrap}

/* --- Formalar --- */
form.f{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:16px}
form.f label{display:flex;align-items:center;gap:6px;color:var(--mut);font-size:13px}
input,select,textarea{font:inherit;height:34px;padding:0 10px;border:1px solid var(--bd);border-radius:8px;background:var(--card);color:var(--tx)}
textarea{height:auto;padding:8px 10px}input[type=checkbox]{height:auto;accent-color:var(--acc)}
input:focus,select:focus,textarea:focus{outline:0;border-color:var(--acc);box-shadow:0 0 0 3px var(--acc-soft)}
button,.btn{font:inherit;font-weight:500;height:34px;padding:0 14px;display:inline-flex;align-items:center;gap:6px;background:var(--acc);color:var(--on-acc);border:1px solid transparent;border-radius:8px;cursor:pointer;text-decoration:none;white-space:nowrap}
button:hover,.btn:hover{background:var(--acc-h);color:var(--on-acc)}
button.ghost,.btn.ghost{background:var(--card);color:var(--tx);border-color:var(--bd)}button.ghost:hover,.btn.ghost:hover{background:var(--soft);color:var(--tx)}
button.danger{background:var(--card);color:var(--bad);border-color:var(--bd)}button.danger:hover{background:var(--soft);color:var(--bad)}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px 18px;align-items:end}
.grid2 label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--mut)}
.grid2 label>span{display:flex;align-items:center;gap:6px;color:var(--tx);height:34px}
details>summary{cursor:pointer}
.notice{padding:11px 14px;border-radius:10px;border:1px solid var(--bd);border-left-width:4px;background:var(--card);margin-bottom:16px}
.notice.ok{border-left-color:var(--ok)}.notice.bad{border-left-color:var(--bad)}

/* --- Davomat elementlari --- */
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
.chip{display:inline-flex;gap:6px;align-items:center;height:32px;padding:0 12px;border:1px solid var(--bd);border-radius:999px;background:var(--card);color:var(--tx);text-decoration:none;font-size:13px}
.chip:hover{background:var(--soft);color:var(--tx)}.chip.on{border-color:var(--acc);background:var(--acc-soft);color:var(--acc);font-weight:600}.chip b{font-variant-numeric:tabular-nums}
.dot{width:9px;height:9px;border-radius:3px;display:inline-block;flex:none}
.st{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.bar{height:8px;border-radius:4px;background:var(--soft);overflow:hidden;min-width:80px}.bar i{display:block;height:100%;background:var(--s-ok);border-radius:4px}
.tabel td,.tabel th{padding:5px 5px;text-align:center;font-size:12px}.tabel td:first-child,.tabel th:first-child{text-align:left}
.c-K{color:var(--s-late);font-weight:700}.c-E,.c-KE{color:var(--s-early);font-weight:700}.c-A{color:var(--s-abs);font-weight:700}
.c-T{color:var(--s-leave);font-weight:700}.c-D{color:var(--mut)}.c-Q{color:var(--s-noexit);font-weight:700}
.chart{width:100%;height:auto;display:block}.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin:8px 0 0}

/* --- Kirish --- */
body.auth{min-height:100vh;display:grid;place-items:center;background:radial-gradient(1200px 600px at 10% -10%,var(--acc-soft),transparent),var(--bg)}
.login{width:min(380px,92vw);background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:28px;box-shadow:0 20px 50px rgba(16,24,40,.12)}
.login .brand{margin:0 0 20px}.login label{display:block;margin-bottom:12px;font-size:13px;color:var(--mut)}.login input{width:100%;margin-top:4px;height:40px}
.login button{width:100%;height:40px;justify-content:center;margin-top:6px}
`;

/** Holat rangi (grafik va belgilar uchun bitta joyda). */
export const STATUS_COLOR: Record<DayStatus, string> = {
  TOLIQ: "var(--s-ok)", ISHDA: "var(--s-ok)", KECH: "var(--s-late)", ERTA: "var(--s-early)", TOLIQMAS: "var(--s-early)",
  CHIQISH_YOQ: "var(--s-noexit)", KELMADI: "var(--s-abs)", HALI_KELMADI: "var(--s-off)", TATIL: "var(--s-leave)", DAM: "var(--s-off)",
};

export const statusCell = (s: DayStatus, note?: string | null) =>
  `<span class="st"><span class="dot" style="background:${STATUS_COLOR[s]}"></span>${esc(STATUS_NAMES[s])}</span>${note ? `<div class="small mut">${esc(note)}</div>` : ""}`;

export interface PageOpts { refreshSec?: number; org?: string; user?: SessionUser | null; flash?: { ok: boolean; text: string } | null }

type NavItem = [href: string, label: string];
type NavGroup = { label: string; items: NavItem[] };

/** Rolga ochiq oynalar, guruhlab. Bo'sh guruh ko'rsatilmaydi. */
export function navGroups(user: SessionUser | null | undefined): NavGroup[] {
  if (!user) return [{ label: "", items: [["/", "Qurilmalar"], ["/davomat", "Davomat"], ["/hodisalar", "Hodisalar"]] }];
  const g = (label: string, items: (NavItem | false)[]): NavGroup => ({ label, items: items.filter(Boolean) as NavItem[] });
  return [
    g("", [can.seeJournal(user) && ["/", "Bosh sahifa"]]),
    g("Davomat", [can.seeJournal(user) && ["/davomat", "Davomat jurnali"], can.reports(user) && ["/hisobotlar", "Hisobotlar"],
      can.reports(user) && ["/tabel", "Oylik tabel"], !!user.employeeNo && ["/men", "Mening davomatim"]]),
    g("Xodimlar", [can.seePeople(user) && ["/xodimlar", "Xodimlar va bo'limlar"], can.shifts(user) && ["/smenalar", "Smenalar"],
      can.leaves(user) && ["/tatillar", "Ta'til va bayramlar"]]),
    g("Qurilmalar", [can.devices(user) && ["/qurilmalar", "Terminallar"], can.devices(user) && ["/hodisalar", "Hodisalar jurnali"]]),
    g("Tizim", [can.settings(user) && ["/sozlamalar", "Sozlamalar"], can.users(user) && ["/foydalanuvchilar", "Foydalanuvchilar"],
      can.users(user) && ["/ruxsatlar", "Ruxsatlar"], can.audit(user) && ["/audit", "Audit jurnali"]]),
  ].filter((x) => x.items.length);
}

/** Tekis ro'yxat (birinchi ochiq oynani topish uchun). */
export function nav(user: SessionUser | null | undefined): NavItem[] {
  return navGroups(user).flatMap((x) => x.items);
}

function menuHtml(user: SessionUser | null | undefined, active: string): string {
  return navGroups(user).map((grp) => {
    if (!grp.label || grp.items.length === 1) {
      return grp.items.map(([h, t]) => `<a href="${h}" class="${active === h ? "on" : ""}">${esc(grp.label && grp.items.length === 1 ? grp.label : t)}</a>`).join("");
    }
    const on = grp.items.some(([h]) => h === active);
    return `<details class="dd${on ? " on" : ""}"><summary>${esc(grp.label)}</summary><div class="pop">${grp.items.map(([h, t]) => `<a href="${h}" class="${active === h ? "on" : ""}">${esc(t)}</a>`).join("")}</div></details>`;
  }).join("");
}

// Ochilgan menyu tashqariga bosilganda yoki Esc bosilganda yopiladi; bittasi ochilsa boshqasi yopiladi.
const MENU_JS = `<script>(()=>{const all=()=>document.querySelectorAll("header details");
document.addEventListener("click",e=>{for(const d of all())if(!d.contains(e.target)&&!d.classList.contains("burger"))d.open=false});
document.addEventListener("keydown",e=>{if(e.key==="Escape")for(const d of all())d.open=false});
for(const d of all())d.addEventListener("toggle",()=>{if(d.open&&!d.classList.contains("burger"))for(const x of all())if(x!==d&&!x.classList.contains("burger")&&!x.contains(d))x.open=false})})()</script>`;

const brand = (org?: string) => `<a class="brand" href="/"><i>ID</i><span><b>Face ID nazorati</b>${org ? `<small>${esc(org)}</small>` : ""}</span></a>`;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

export function page(title: string, active: string, body: string, opts: PageOpts = {}): string {
  const u = opts.user;
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${opts.refreshSec ? `<meta http-equiv="refresh" content="${opts.refreshSec}">` : ""}
<title>${esc(title)} | ${opts.org ? esc(opts.org) + " | " : ""}Face ID nazorati</title><style>${CSS}</style></head><body>
<header class="top"><div class="in">${brand(opts.org)}
<details class="dd burger"><summary aria-label="Menyu">&#9776; Menyu</summary></details>
<nav class="menu">${menuHtml(u, active)}
${u ? `<details class="dd me"><summary><span class="avatar">${esc(initials(u.name))}</span>${esc(u.name)}</summary><div class="pop">
  <div class="who"><b>${esc(u.name)}</b><div>${esc(ROLE_NAMES[u.role])} · ${esc(u.login)}</div></div>
  ${u.employeeNo ? `<a href="/men">Mening davomatim</a>` : ""}
  <form method="post" action="/chiqish" style="margin:0"><button>Chiqish</button></form></div></details>` : ""}</nav></div></header>
<main>${opts.flash ? `<div class="notice ${opts.flash.ok ? "ok" : "bad"}">${esc(opts.flash.text)}</div>` : ""}<h1 class="title">${esc(title)}</h1>${body}</main>${MENU_JS}</body></html>`;
}

export function loginPage(org: string | undefined, error: string | null, next: string): string {
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kirish | Face ID nazorati</title><style>${CSS}</style></head><body class="auth">
<form class="login" method="post" action="/kirish">${brand(org)}
<h1 style="font-size:19px;margin:0 0 4px">Tizimga kirish</h1><p class="mut small" style="margin:0 0 18px">Login va parolingizni kiriting</p>
${error ? `<div class="notice bad">${esc(error)}</div>` : ""}
<input type="hidden" name="next" value="${esc(next)}">
<label>Login<input name="login" autocomplete="username" required autofocus></label>
<label>Parol<input name="parol" type="password" autocomplete="current-password" required></label>
<button>Kirish</button></form></body></html>`;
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
