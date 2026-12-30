// Oddiy server tomonida yig'iladigan HTML. Freymvork kerak emas.

import { ROLE_NAMES } from "../admin/types.ts";
import { NT_CLOSE, NT_OPEN } from "../i18n/index.ts";
import type { DayStatus } from "../journal.ts";
import { STATUS_NAMES } from "../journal.ts";
import { can, type SessionUser } from "./auth.ts";

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** Ism, login, tashkilot nomi: boshqa tilga o'girilmaydi (faqat matn ichida ishlating, atributda emas). */
export const nt = (s: unknown) => NT_OPEN + esc(s) + NT_CLOSE;

const CSS = `
:root{color-scheme:light;--bg:#f4f6f9;--card:#fff;--tx:#172033;--mut:#5f6b7d;--bd:#e3e7ee;--soft:#f0f3f8;--ok:#12805c;--bad:#c4320a;--warn:#a85d00;
--acc:#2457c5;--acc-h:#1c47a6;--on-acc:#fff;--acc-soft:#e8effc;--shadow:0 1px 2px rgba(16,24,40,.06),0 1px 3px rgba(16,24,40,.08);--pop-shadow:0 10px 30px rgba(16,24,40,.14);
--field:#fff;--s-ok:#1a9e6f;--s-late:#e0a21b;--s-early:#d9622b;--s-noexit:#8a94a6;--s-abs:#d1343a;--s-leave:#7b61c9;--s-off:#c9cfd8}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg:#0f1318;--card:#171c23;--tx:#e6e9ef;--mut:#9aa4b4;--bd:#29313c;--soft:#1d232c;--ok:#3ccb8f;--bad:#ff7a59;--warn:#f5b84a;
--acc:#6ea8ff;--acc-h:#8dbbff;--on-acc:#0b1424;--acc-soft:#1c2a42;--shadow:0 1px 2px rgba(0,0,0,.4);--pop-shadow:0 12px 34px rgba(0,0,0,.5);
--field:#12171d;--s-ok:#34c38f;--s-late:#f0b93b;--s-early:#f0804a;--s-noexit:#7d8799;--s-abs:#f05a5f;--s-leave:#a08cf0;--s-off:#3a414c}}
:root[data-theme=dark]{color-scheme:dark;--bg:#0f1318;--card:#171c23;--tx:#e6e9ef;--mut:#9aa4b4;--bd:#29313c;--soft:#1d232c;--ok:#3ccb8f;--bad:#ff7a59;--warn:#f5b84a;
--acc:#6ea8ff;--acc-h:#8dbbff;--on-acc:#0b1424;--acc-soft:#1c2a42;--shadow:0 1px 2px rgba(0,0,0,.4);--pop-shadow:0 12px 34px rgba(0,0,0,.5);
--field:#12171d;--s-ok:#34c38f;--s-late:#f0b93b;--s-early:#f0804a;--s-noexit:#7d8799;--s-abs:#f05a5f;--s-leave:#a08cf0;--s-off:#3a414c}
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
.dd .pop{position:absolute;top:42px;left:0;min-width:220px;background:var(--card);border:1px solid var(--bd);border-radius:10px;box-shadow:var(--pop-shadow);padding:6px;display:flex;flex-direction:column}
.dd .pop a{padding:8px 10px;border-radius:7px;color:var(--tx);text-decoration:none;white-space:nowrap}
.dd .pop a:hover{background:var(--soft)}.dd .pop a.on{color:var(--acc);background:var(--acc-soft);font-weight:600}
.me{margin-left:auto}.me .pop{left:auto;right:0}.me>summary{color:var(--tx)}
.me .who{padding:6px 10px 8px;border-bottom:1px solid var(--bd);margin-bottom:4px}.me .who div{font-size:12px;color:var(--mut)}
.me .pop button{width:100%;text-align:left;background:transparent;color:var(--bad);padding:8px 10px;border-radius:7px;font-weight:500}
.me .pop button:hover{background:var(--soft)}
.avatar{width:28px;height:28px;border-radius:50%;background:var(--acc-soft);color:var(--acc);display:grid;place-items:center;font-weight:700;font-size:12px}
.burger{display:none}
.prefs{display:inline-flex;gap:6px;margin-left:8px;flex:none;align-items:center}
.lang,.theme{display:inline-flex;border:1px solid var(--bd);border-radius:8px;overflow:hidden;flex:none}
.lang a{padding:4px 9px;font-size:12px;font-weight:600;color:var(--mut);text-decoration:none}.lang a:hover,.theme a:hover{background:var(--soft);color:var(--tx)}
.theme a{display:grid;place-items:center;width:28px;height:26px;color:var(--mut)}.theme svg{width:15px;height:15px}
html[lang=uz] .lang a[data-l=uz],html[lang=ru] .lang a[data-l=ru],
html:not([data-theme]) .theme a[data-m=auto],html[data-theme=light] .theme a[data-m=light],html[data-theme=dark] .theme a[data-m=dark]{background:var(--acc-soft);color:var(--acc)}
.me+.prefs,.prefs:only-child{margin-left:auto}nav.menu>.prefs:first-child{margin-left:auto}
.login .prefs{position:absolute;top:16px;right:16px;margin:0}.login{position:relative}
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
input,select,textarea{font:inherit;height:34px;padding:0 10px;border:1px solid var(--bd);border-radius:8px;background:var(--field);color:var(--tx)}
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
.notice.ok{border-left-color:var(--ok)}.notice.bad{border-left-color:var(--bad)}.notice.info{border-left-color:var(--acc)}
/* Ustma-ust (bir ustunli) forma: parol, servis va shunga o'xshash kichik formalar. */
.stack{display:grid;gap:14px}.stack label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--mut);font-weight:500}
.stack input:not([type=checkbox]),.stack select{height:40px;width:100%}.stack .check{flex-direction:row;align-items:center;gap:8px;color:var(--tx);font-weight:400}
.stack .actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:2px}
.split{display:grid;grid-template-columns:minmax(0,460px) minmax(0,1fr);gap:18px;align-items:start}
@media (max-width:860px){.split{grid-template-columns:1fr}}
.box .lead{display:flex;gap:12px;align-items:flex-start;margin-bottom:16px}.box .lead h2{margin:0 0 2px}.box .lead p{margin:0}
.ico{width:40px;height:40px;border-radius:12px;flex:none;display:grid;place-items:center;color:var(--acc);background:var(--acc-soft)}.ico svg{width:22px;height:22px}
.tips{margin:0;padding:0;list-style:none;display:grid;gap:10px}.tips li{display:flex;gap:10px;font-size:13.5px}
.tips li::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--s-ok);flex:none;margin-top:7px}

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

/* --- Rangli ko'rsatkichlar va dashboard --- */
header.top::before{content:"";display:block;height:3px;background:linear-gradient(90deg,#2457c5,#4fb3a9 45%,#e0a21b 75%,#d1343a)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:14px;margin-bottom:20px}
.kpi{--tone:var(--acc);position:relative;display:flex;gap:12px;align-items:flex-start;background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:16px;
  box-shadow:var(--shadow);color:inherit;text-decoration:none;overflow:hidden;transition:transform .15s,border-color .15s}
.kpi::before{content:"";position:absolute;inset:0 auto 0 0;width:4px;background:var(--tone)}
a.kpi:hover{transform:translateY(-1px);border-color:var(--tone);color:inherit}
.kpi .ic{width:38px;height:38px;border-radius:12px;flex:none;display:grid;place-items:center;color:var(--tone);background:color-mix(in srgb,var(--tone) 14%,transparent)}
.kpi .ic svg{width:22px;height:22px}
.kpi .n{font-size:28px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums}.kpi .n small{font-size:14px;color:var(--mut);font-weight:500}
.kpi .l{color:var(--mut);font-size:13px;margin-top:2px}.kpi .s{font-size:12.5px;margin-top:6px;display:flex;gap:10px;flex-wrap:wrap}
.kpi .meter{height:6px;border-radius:3px;background:var(--soft);margin-top:8px;overflow:hidden}.kpi .meter i{display:block;height:100%;background:var(--tone);border-radius:3px}
.t-ok{--tone:var(--s-ok)}.t-late{--tone:var(--s-late)}.t-abs{--tone:var(--s-abs)}.t-info{--tone:var(--acc)}.t-teal{--tone:#159a9c}.t-leave{--tone:var(--s-leave)}.t-early{--tone:var(--s-early)}
.dash{display:grid;grid-template-columns:minmax(280px,1fr) minmax(320px,1.6fr);gap:18px;margin-bottom:2px}
@media (max-width:900px){.dash{grid-template-columns:1fr}}
.donut{display:flex;gap:20px;align-items:center;flex-wrap:wrap}.donut svg{width:170px;height:170px;flex:none}
.donut ul{list-style:none;margin:0;padding:0;flex:1;min-width:150px}.donut li{display:flex;align-items:center;gap:8px;padding:4px 0;font-size:13.5px}
.donut li b{margin-left:auto;font-variant-numeric:tabular-nums}
.rate-hi i{background:var(--s-ok)}.rate-mid i{background:var(--s-late)}.rate-lo i{background:var(--s-abs)}
.box h2 .sub{font-size:12.5px;color:var(--mut);font-weight:400;margin-left:6px}

/* --- Kirish --- */
body.auth{min-height:100vh;display:grid;place-items:center;padding:28px 0;background:radial-gradient(1200px 600px at 10% -10%,var(--acc-soft),transparent),var(--bg)}
.login{width:min(380px,92vw);background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:28px;box-shadow:0 20px 50px rgba(16,24,40,.12)}
.login .brand{margin:0 0 20px}.login label{display:block;margin-bottom:12px;font-size:13px;color:var(--mut)}.login input:not([type=checkbox]){width:100%;margin-top:4px;height:40px}
.login .f label,.login .grid2 label{margin-bottom:0}.login .f label{display:inline-flex;color:var(--tx)}.login .grid2{margin-bottom:4px}.login textarea{margin-top:4px}
.login button{width:100%;height:40px;justify-content:center;margin-top:6px}
`;

/** Panel uslubi (o'rnatish ustasi ham ishlatadi). */
export const PANEL_CSS = CSS;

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
      can.users(user) && ["/ruxsatlar", "Ruxsatlar"], can.audit(user) && ["/audit", "Audit jurnali"], can.settings(user) && ["/holat", "Tizim holati"]]),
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

// Til almashtirgich. Qaysi biri tanlangani CSS orqali <html lang> dan aniqlanadi (sahifa o'zi tilni bilmaydi).
// Mavzu: avto (Windows sozlamasi), yorug', qorong'i. Tanlangani <html data-theme> dan (server cookie bo'yicha qo'yadi).
const SVG = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const THEME_SWITCH = `<span class="theme">`
  + `<a href="/mavzu?m=auto" data-m="auto" title="Avto (Windows sozlamasi)" aria-label="Avto (Windows sozlamasi)">${SVG('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>')}</a>`
  + `<a href="/mavzu?m=light" data-m="light" title="Yorug' mavzu" aria-label="Yorug' mavzu">${SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>')}</a>`
  + `<a href="/mavzu?m=dark" data-m="dark" title="Qorong'i mavzu" aria-label="Qorong'i mavzu">${SVG('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>')}</a></span>`;
const LANG_SWITCH = `<span class="prefs">${THEME_SWITCH}<span class="lang"><a href="/til?l=uz" data-l="uz">UZ</a><a href="/til?l=ru" data-l="ru">RU</a></span></span>`;
export const THEME_COOKIE = "mavzu";
export type Theme = "light" | "dark";
/** Cookie dagi mavzu (yo'q bo'lsa null: Windows sozlamasi). */
export function pickTheme(cookieHeader: string | undefined): Theme | null {
  const m = /(?:^|;\s*)mavzu=(light|dark)(?:;|$)/.exec(cookieHeader ?? "");
  return m ? (m[1] as Theme) : null;
}
/** Tayyor sahifaga mavzuni qo'yadi. */
export const withTheme = (html: string, t: Theme | null) => (t ? html.replace(/<html lang="([a-z]+)"/, `<html lang="$1" data-theme="${t}"`) : html);

const brand = (org?: string) => `<a class="brand" href="/"><i>ID</i><span><b>Face ID nazorati</b>${org ? `<small>${nt(org)}</small>` : ""}</span></a>`;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

export function page(title: string, active: string, body: string, opts: PageOpts = {}): string {
  const u = opts.user;
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${opts.refreshSec ? `<meta http-equiv="refresh" content="${opts.refreshSec}">` : ""}
<title>${esc(title)} | ${opts.org ? nt(opts.org) + " | " : ""}Face ID nazorati</title><style>${CSS}</style></head><body>
<header class="top"><div class="in">${brand(opts.org)}
<details class="dd burger"><summary aria-label="Menyu">&#9776; Menyu</summary></details>
<nav class="menu">${menuHtml(u, active)}
${u ? `<details class="dd me"><summary><span class="avatar">${esc(initials(u.name))}</span>${nt(u.name)}</summary><div class="pop">
  <div class="who"><b>${nt(u.name)}</b><div>${esc(ROLE_NAMES[u.role])} · ${nt(u.login)}</div></div>
  ${u.employeeNo ? `<a href="/men">Mening davomatim</a>` : ""}<a href="/telegram">Telegram'ni ulash</a>${u.builtin ? "" : `<a href="/parolim">Parolni almashtirish</a>`}
  <form method="post" action="/chiqish" style="margin:0"><button>Chiqish</button></form></div></details>` : ""}${LANG_SWITCH}</nav></div></header>
<main>${u?.service ? `<div class="notice">Servis rejimi (dastur muallifi): sessiya bir soat. Barcha amallar audit jurnalga yoziladi.</div>` : ""}${opts.flash ? `<div class="notice ${opts.flash.ok ? "ok" : "bad"}">${esc(opts.flash.text)}</div>` : ""}<h1 class="title">${esc(title)}</h1>${body}</main>${MENU_JS}</body></html>`;
}

export function loginPage(org: string | undefined, error: string | null, next: string): string {
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kirish | Face ID nazorati</title><style>${CSS}</style></head><body class="auth">
<form class="login" method="post" action="/kirish">${LANG_SWITCH}${brand(org)}
<h1 style="font-size:19px;margin:0 0 4px">Tizimga kirish</h1><p class="mut small" style="margin:0 0 18px">Login va parolingizni kiriting</p>
${error ? `<div class="notice bad">${esc(error)}</div>` : ""}
<input type="hidden" name="next" value="${esc(next)}">
<label>Login<input name="login" autocomplete="username" required autofocus></label>
<label>Parol<input name="parol" type="password" autocomplete="current-password" required></label>
<button>Kirish</button>
<p class="small" style="margin:14px 0 0;text-align:center"><a href="/servis">Parolni unutdingizmi?</a></p></form></body></html>`;
}

export interface ServicePageOpts {
  /** null: bu yig'ilmada servis kaliti yo'q. */
  request: string | null;
  disabled: boolean;
  error?: string | null;
}

/** "Parolni unutdingizmi?": kompyuterda tiklash va servis kodi. Kirishsiz ochiladi. */
export function servicePage(org: string | undefined, o: ServicePageOpts): string {
  const remote = o.disabled
    ? `<div class="notice">Bu tashkilotda servis kirishi Sozlamalarda o'chirilgan. Faqat kompyuterda tiklash mumkin.</div>`
    : o.request ? `<h2 style="font-size:16px;margin:22px 0 6px">2. Dastur muallifi orqali</h2>
<p class="small mut" style="margin:0 0 10px">Quyidagi so'rov kodini dastur muallifiga yuboring (Telegram yoki telefon). U javob kodini qaytaradi: uni pastga kiriting.
Kod faqat shu tizimda, bir marta va bir soat ichida ishlaydi. Kirish audit jurnalga yoziladi va Telegram'ga xabar boradi.</p>
<div class="reqcode" style="font:600 17px/1.4 ui-monospace,Consolas,monospace;letter-spacing:.04em;padding:10px 12px;border:1px dashed currentColor;border-radius:8px;user-select:all;word-break:break-all">${esc(o.request)}</div>
${o.error ? `<div class="notice bad" style="margin-top:12px">${esc(o.error)}</div>` : ""}
<form method="post" action="/servis" style="margin-top:12px">
<label style="display:block">Javob kodi<textarea name="javob" rows="3" required autocomplete="off" spellcheck="false" style="display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:8px 10px;border-radius:8px;font:14px/1.4 ui-monospace,Consolas,monospace;word-break:break-all"></textarea></label>
<button>Kirish</button></form>` : "";
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Parolni tiklash | Face ID nazorati</title><style>${CSS}</style></head><body class="auth">
<div class="login" style="max-width:560px">${LANG_SWITCH}${brand(org)}
<h1 style="font-size:19px;margin:0 0 4px">Parolni tiklash</h1>
<p class="small mut" style="margin:0 0 6px">Boshqa administrator bo'lsa, u "Foydalanuvchilar" sahifasida parolingizni almashtira oladi.</p>
<h2 style="font-size:16px;margin:18px 0 6px">1. Tizim o'rnatilgan kompyuterda</h2>
<p class="small" style="margin:0">Start menyusi → <b>${nt("Face ID nazorati")}</b> → <b>Parolni tiklash</b> (ZIP bilan o'rnatilgan bo'lsa: <code>windows\\parol-tiklash.bat</code>).
Administrator ruxsati so'raladi, foydalanuvchini tanlaysiz va vaqtinchalik parol olasiz. Internet kerak emas.</p>
${remote}
<p class="small" style="margin:20px 0 0;text-align:center"><a href="/">Kirish sahifasiga qaytish</a></p></div></body></html>`;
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

// --- Dashboard yordamchilari ---

const ICONS: Record<string, string> = {
  keldi: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/>',
  kech: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  yoq: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 8 5 5m0-5-5 5"/>',
  ketdi: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  ichkari: '<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/>',
  terminal: '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="9" r="3"/><path d="M8 17h8"/>',
  tatil: '<path d="M3 20h18"/><path d="M12 4a8 8 0 0 1 8 8H4a8 8 0 0 1 8-8Z"/><path d="M12 12v8"/>',
};

export interface Kpi { tone: string; icon: keyof typeof ICONS | string; n: string | number; of?: string | number; label: string; sub?: string; href?: string; meter?: number }

export function kpi(k: Kpi): string {
  const tag = k.href ? "a" : "div";
  return `<${tag} class="kpi t-${k.tone}"${k.href ? ` href="${k.href}"` : ""}><span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k.icon] ?? ""}</svg></span>
    <div style="flex:1;min-width:0"><div class="n">${k.n}${k.of != null ? ` <small>/ ${k.of}</small>` : ""}</div><div class="l">${esc(k.label)}</div>
    ${k.meter != null ? `<div class="meter"><i style="width:${Math.max(0, Math.min(100, k.meter))}%"></i></div>` : ""}${k.sub ? `<div class="s">${k.sub}</div>` : ""}</div></${tag}>`;
}

/** Bugungi holatlar halqasi (SVG) va izohi. */
export function donutChart(parts: { status: DayStatus; n: number }[], centerTop: string, centerBottom: string): string {
  const total = parts.reduce((a, p) => a + p.n, 0);
  const R = 70, C = 2 * Math.PI * R;
  let off = 0;
  const arcs = total ? parts.filter((p) => p.n).map((p) => {
    const len = (p.n / total) * C;
    const a = `<circle cx="90" cy="90" r="${R}" fill="none" stroke="${STATUS_COLOR[p.status]}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 90 90)"><title>${STATUS_NAMES[p.status]}: ${p.n}</title></circle>`;
    off += len;
    return a;
  }).join("") : `<circle cx="90" cy="90" r="${R}" fill="none" stroke="var(--soft)" stroke-width="22"/>`;
  return `<div class="donut"><svg viewBox="0 0 180 180" role="img" aria-label="Bugungi holatlar">${arcs}
    <text x="90" y="88" text-anchor="middle" font-size="28" font-weight="700" fill="currentColor">${esc(centerTop)}</text>
    <text x="90" y="110" text-anchor="middle" font-size="12" fill="currentColor" opacity=".6">${esc(centerBottom)}</text></svg>
    <ul>${parts.filter((p) => p.n).map((p) => `<li><span class="dot" style="background:${STATUS_COLOR[p.status]}"></span>${esc(STATUS_NAMES[p.status])}<b>${p.n}</b></li>`).join("") || `<li class="mut">Hali ma'lumot yo'q</li>`}</ul></div>`;
}

/** Kelish vaqtlari: 15 daqiqalik oraliqlarda nechta odam kelgani. Ish boshlanishi chiziq bilan, kechikkanlar sariq. */
export function arrivalChart(mins: number[], startMin: number, graceMin: number, prev: number[] = []): string {
  const from = Math.max(0, Math.floor((startMin - 90) / 15) * 15), to = Math.min(1440, from + 15 * 16);
  const bins = Array.from({ length: (to - from) / 15 }, (_, i) => from + i * 15);
  const count = (arr: number[]) => bins.map((b) => arr.filter((m) => m >= b && m < b + 15).length);
  const cur = count(mins), old = count(prev);
  const max = Math.max(1, ...cur, ...old);
  const W = 640, H = 170, pad = 24, bw = (W - pad) / bins.length;
  const hh = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const bars = bins.map((b, i) => {
    const x = pad + i * bw;
    const h = (cur[i] / max) * (H - 34), hp = (old[i] / max) * (H - 34);
    const late = b >= startMin + graceMin;
    return `${prev.length ? `<rect x="${(x + bw * 0.12).toFixed(1)}" y="${(H - 18 - hp).toFixed(1)}" width="${(bw * 0.76).toFixed(1)}" height="${hp.toFixed(1)}" fill="currentColor" opacity=".08"><title>Kecha ${hh(b)}–${hh(b + 15)}: ${old[i]}</title></rect>` : ""}
      <rect x="${(x + bw * 0.2).toFixed(1)}" y="${(H - 18 - h).toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${late ? "var(--s-late)" : "var(--s-ok)"}"><title>Bugun ${hh(b)}–${hh(b + 15)}: ${cur[i]}</title></rect>
      ${i % 2 === 0 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 4}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".6">${hh(b)}</text>` : ""}`;
  }).join("");
  const sx = pad + ((startMin - from) / 15) * bw;
  const line = startMin >= from && startMin <= to ? `<line x1="${sx.toFixed(1)}" x2="${sx.toFixed(1)}" y1="6" y2="${H - 18}" stroke="var(--acc)" stroke-dasharray="4 3"/><text x="${(sx + 4).toFixed(1)}" y="14" font-size="10.5" fill="var(--acc)">ish boshlanishi ${hh(startMin)}</text>` : "";
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kelish vaqtlari">${bars}${line}
    <line x1="${pad}" x2="${W}" y1="${H - 18}" y2="${H - 18}" stroke="currentColor" opacity=".15"/><text x="0" y="14" font-size="10" fill="currentColor" opacity=".6">${max}</text></svg>`;
}

