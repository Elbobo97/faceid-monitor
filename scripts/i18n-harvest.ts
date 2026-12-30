// Rus tilida qolib ketgan o'zbekcha matnlarni topadi: ishlab turgan demo panelni (8090) ru tilida ochib,
// sahifalardagi lotin harfli matnlarni chiqaradi. Ishlatish: npm run demo, keyin npx tsx scripts/i18n-harvest.ts
import { translateHtml } from "../src/i18n/index.ts";
import { Admin } from "../src/admin/store.ts";
import { MemoryRepo } from "../src/repo/memory.ts";
import { PANEL_CSS } from "../src/web/html.ts";
import { SetupWizard } from "../src/web/setup-wizard.ts";

const BASE = process.env.BASE ?? "http://localhost:8090";
const IGNORE = /^(ID|CSV|Excel|Telegram|IP|ISAPI|SADP|NVR|HTTP|PostgreSQL|SQLite|SECRET_KEY|ms|Face ID|UZ|RU|.env|admin|rahbar|kadrlar|xodim|demo|FT-[\w-]+|DS-[\w-]+)$/i;

async function login(user: string, pass: string): Promise<string> {
  const r = await fetch(`${BASE}/kirish`, { method: "POST", redirect: "manual", body: new URLSearchParams({ login: user, parol: pass, next: "/" }),
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: BASE } });
  return (r.headers.get("set-cookie") ?? "").split(";")[0] + "; til=ru";
}

const found = new Map<string, Set<string>>();
function collect(where: string, html: string) {
  const body = html.replace(/<(script|style|textarea|code|pre)\b[\s\S]*?<\/\1>/gi, " ");
  const parts = [...body.matchAll(/>([^<]+)</g)].map((m) => m[1]);
  for (const m of body.matchAll(/\s(?:placeholder|title|aria-label)="([^"]*)"/g)) parts.push(m[1]);
  for (const m of body.matchAll(/confirm\('((?:\\.|[^'\\])*)'\)/g)) parts.push(m[1]);
  for (const raw of parts) {
    const s = raw.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    if (!/[a-zA-Z]{2}/.test(s) || IGNORE.test(s)) continue;
    if (!found.has(s)) found.set(s, new Set());
    found.get(s)!.add(where);
  }
}

const pages = (process.argv[2] ?? "").split(",").filter(Boolean);
const LIST = pages.length ? pages : ["/", "/davomat", "/davomat?holat=MUAMMO", "/hisobotlar", "/tabel", "/telegram", "/xodimlar", "/xodim?id=1001",
  "/xodim?id=1019", "/smenalar", "/tatillar", "/qurilmalar", "/qurilmalar?hammasi=1", "/qurilma?kod=FT-KPP-1", "/qurilma?kod=FT-YOT-1", "/qurilma",
  "/qurilmalar/qidirish", "/qurilmalar/qidirish?usul=oraliq&oraliq=192.0.2.50-52", "/hodisalar", "/hodisalar?natija=FAIL", "/sozlamalar",
  "/foydalanuvchilar", "/ruxsatlar", "/audit", "/holat", "/zaxira-yoq", "/davomat.csv", "/tabel.csv", "/intizom.csv"];

const admin = await login("admin", "demo");
for (const p of LIST) {
  const r = await fetch(BASE + p, { headers: { Cookie: admin }, redirect: "manual" });
  const t = await r.text();
  collect(p, p.endsWith(".csv") ? `>${t.split(/\r?\n/).slice(0, 3).join("<>").replace(/;/g, "<>")}<` : t);
}
for (const [u, p] of [["xodim", "/men"], ["rahbar", "/"], ["kadrlar", "/"]] as const) {
  const ck = await login(u, "demo1234");
  collect(`${u}${p}`, await (await fetch(BASE + p, { headers: { Cookie: ck } })).text());
}
collect("login", await (await fetch(BASE + "/", { headers: { Cookie: "til=ru" } })).text());
collect("login-xato", await (await fetch(`${BASE}/kirish`, { method: "POST", body: new URLSearchParams({ login: "x", parol: "y" }),
  headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: "til=ru" } })).text());
const wiz = new SetupWizard(new Admin(new MemoryRepo(), { workStartMin: 540, workEndMin: 1080, workDays: new Set([1, 2, 3, 4, 5]), graceMin: 10 }), false);
collect("ornatish", translateHtml(wiz.page(true, null, {}, PANEL_CSS), "ru"));
collect("ornatish-tashqi", translateHtml(wiz.page(false, "Xato", {}, PANEL_CSS), "ru"));

for (const [s, w] of [...found].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`${s}\t[${[...w].slice(0, 2).join(" ")}]`);
console.error(`jami: ${found.size}`);
