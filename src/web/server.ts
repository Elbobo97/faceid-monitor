// Veb panel: bosh sahifa, davomat jurnali, hisobotlar, xodimlar, smenalar, ta'tillar, foydalanuvchilar,
// qurilmalar, hodisalar, CSV eksport va JSON API. Kirish: login sahifasi (cookie) yoki HTTP Basic.

import { createReadStream } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { effectiveSettings, type EnvSettings } from "../admin/settings.ts";
import { Admin } from "../admin/store.ts";
import { buildAttendance, type AttendanceReport } from "../attendance.ts";
import { buildJournal, dateRange } from "../journal.ts";
import type { Repo } from "../repo/types.ts";
import { localDate, localDayRange } from "../time.ts";
import { Forbidden, handlePost } from "./actions.ts";
import { Auth, can, COOKIE, LoginGuard, makeCookie, scopeOf, SERVICE_LOGIN, SERVICE_SESSION_MS, type SessionUser } from "./auth.ts";
import { isLang, LANG_COOKIE, pickLang, translateCsv, translateHtml, translateText, type Lang } from "../i18n/index.ts";
import { loginPage, nav, page, PANEL_CSS, pickTheme, servicePage, THEME_COOKIE, withTheme } from "./html.ts";
import { SetupWizard } from "./setup-wizard.ts";
import { ServiceDesk } from "../servis/index.ts";
import { SettingsNotifier } from "../admin/settings.ts";
import {
  auditPage, dashboardPage, deviceEditPage, devicesPage, discoverPage, systemPage, permsPage, settingsPage, telegramPage, disciplineCsv, eventsPage, journalCsvFor, journalPage, leavesPage, myPage,
  parseDate, parsePeriod, passwordPage, peoplePage, personEditPage, reportsPage, shiftsPage, tabelCsv, tabelPage, usersPage,
  type Ctx, type WebOptions,
} from "./pages.ts";

export type { WebOptions } from "./pages.ts";

const MAX_BODY = 64 * 1024;

function readBody(req: IncomingMessage): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error("too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(new URLSearchParams(Buffer.concat(chunks).toString("utf8"))));
    req.on("error", reject);
  });
}

/** Cookie bilan kelgan POST faqat shu saytning o'z sahifasidan bo'lishi kerak (CSRF). */
function sameOrigin(req: IncomingMessage): boolean {
  const src = req.headers.origin ?? req.headers.referer;
  if (!src) return true;
  try { return new URL(src).host === req.headers.host; } catch { return false; }
}

const safeNext = (s: string | null) => (s && s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/kirish") ? s : "/");

export function createWebServer(repo: Repo, o: WebOptions): Server {
  const now = o.now ?? (() => new Date());
  const workDays = o.workDays ?? new Set([1, 2, 3, 4, 5, 6, 7]);
  const admin = new Admin(repo, {
    workStartMin: o.workStartMin, workEndMin: o.workEndMin ?? 18 * 60, workDays, graceMin: o.lateGraceMin,
  });
  const auth = new Auth(admin, { user: o.user, password: o.password });
  const env: EnvSettings = {
    orgName: o.orgName ?? "", telegramToken: o.env?.telegramToken, telegramChatIds: o.env?.telegramChatIds ?? [],
    dailyReportMin: o.env?.dailyReportMin ?? null,
  };
  const guard = new LoginGuard();
  const wizard = new SetupWizard(admin, !!o.password);
  void wizard.needed().then((n) => {
    if (n) console.log(`Tizim hali sozlanmagan. Brauzerda /ornatish sahifasini oching. Boshqa kompyuterdan o'rnatish kodi: ${wizard.code}`);
  }).catch(() => undefined);
  const cookieFor = async (login: string) => `${COOKIE}=${makeCookie(await admin.secret(), login, now())}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${12 * 3600}`;
  const desk = new ServiceDesk(o.servicePublicKey);
  const serviceGuard = new LoginGuard();

  /** Eski JSON (/api/davomat) shakli o'zgarmaydi: boshqa tizimlar unga tayanishi mumkin. */
  async function attendance(date: string): Promise<AttendanceReport> {
    const [from, to] = localDayRange(date);
    const excluded = new Set((await repo.listDevices()).filter((d) => !d.forAttendance).map((d) => d.id));
    return buildAttendance(date, await repo.events({ from, to }), await repo.listPersons(),
      { workStartMin: o.workStartMin, graceMin: o.lateGraceMin, workDays: o.workDays, excludeDeviceIds: excluded });
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname;
    const ip = req.socket.remoteAddress ?? "";
    let lang: Lang = "uz";
    const theme = pickTheme(req.headers.cookie);
    const html = (s: string, status = 200) => { res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); res.end(withTheme(translateHtml(s, lang), theme)); };
    const text = (status: number, s: string) => { res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }); res.end(translateText(s, lang)); };
    const json = (v: unknown) => { res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(v)); };
    const redirect = (to: string, headers: Record<string, string> = {}) => { res.writeHead(303, { Location: to, ...headers }); res.end(); };
    const csv = (name: string, body: string) => {
      res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` });
      res.end(translateCsv(body, lang));
    };

    if (path === "/health") { res.end("ok"); return; }
    // Soat yonidagi belgi (tray) uchun qisqa holat. Faqat shu kompyuterdan: tarmoqqa terminal nomlari chiqmaydi.
    if (path === "/health/holat") {
      if (!SetupWizard.isLocal(ip)) return text(403, "Taqiqlangan");
      const devs = (await repo.listDevices()).filter((d) => d.enabled);
      const off = devs.filter((d) => d.state !== "ONLINE");
      return json({ ok: true, sozlangan: !(await wizard.needed()), jami: devs.length, onlayn: devs.length - off.length,
        oflayn: off.map((d) => d.name) });
    }
    const eff = await effectiveSettings(admin, env);
    const org = eff.orgName;
    lang = pickLang(req.headers.cookie, eff.lang);
    const oo: WebOptions = { ...o, orgName: org };

    // Til almashtirish: cookie bir yilga, keyin oldingi sahifaga qaytadi.
    if (path === "/til") {
      const l = url.searchParams.get("l");
      let back = "/";
      try { const r = new URL(req.headers.referer ?? ""); if (r.host === req.headers.host) back = safeNext(r.pathname + r.search); } catch { /* bosh sahifa */ }
      return redirect(back, isLang(l) ? { "Set-Cookie": `${LANG_COOKIE}=${l}; Path=/; SameSite=Lax; Max-Age=${365 * 24 * 3600}` } : {});
    }
    // Mavzu: yorug' / qorong'i cookie bir yilga, "auto" cookie'ni o'chiradi (Windows sozlamasi).
    if (path === "/mavzu") {
      const m = url.searchParams.get("m");
      let back = "/";
      try { const r = new URL(req.headers.referer ?? ""); if (r.host === req.headers.host) back = safeNext(r.pathname + r.search); } catch { /* bosh sahifa */ }
      const cookie = m === "light" || m === "dark" ? `${THEME_COOKIE}=${m}; Path=/; SameSite=Lax; Max-Age=${365 * 24 * 3600}`
        : `${THEME_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`;
      return redirect(back, { "Set-Cookie": cookie });
    }

    if (path === "/ornatish") {
      const local = SetupWizard.isLocal(ip);
      if (!(await wizard.needed())) return redirect("/");
      if (req.method !== "POST") return html(wizard.page(local, null, {}, PANEL_CSS));
      if (!sameOrigin(req)) return text(403, "Taqiqlangan");
      const f = await readBody(req);
      const r = await wizard.submit(f, local, ip);
      if ("error" in r) {
        const v = Object.fromEntries([...f.entries()].filter(([k]) => !k.startsWith("parol")));
        v.dam = f.getAll("dam").join(",");
        return html(wizard.page(local, r.error, v, PANEL_CSS), 400);
      }
      return redirect("/qurilma?xabar=" + encodeURIComponent(`Tizim o'rnatildi. Endi birinchi Face ID terminalini qo'shing.`), { "Set-Cookie": await cookieFor(r.login) });
    }

    // Parolni unutganda: kompyuterda tiklash yo'riqnomasi va servis kodi (kirishsiz).
    if (path === "/servis") {
      const off = !!(await admin.settings()).serviceAccessOff;
      const pageOf = async (error: string | null = null, status = 200) =>
        html(servicePage(org, { request: desk.available && !off ? desk.request(await admin.installId(), now()) : null, disabled: off, error }), status);
      if (req.method !== "POST") return pageOf();
      if (!desk.available || off) return pageOf(null, 403);
      if (!sameOrigin(req)) return text(403, "Taqiqlangan");
      const t = now().getTime();
      if (serviceGuard.blocked(ip, t)) return pageOf("Ko'p xato urinish. 15 daqiqadan keyin qayta urinib ko'ring.", 429);
      const f = await readBody(req);
      const code = desk.redeem(f.get("javob") ?? "", now());
      if (!code) {
        serviceGuard.fail(ip, t);
        await admin.log("servis", "Servis kodi rad etildi", "panel", null, ip);
        return pageOf("Javob kodi noto'g'ri yoki muddati o'tgan. Yangi so'rov kodi bilan qayta urinib ko'ring.", 401);
      }
      serviceGuard.ok(ip);
      await admin.log(SERVICE_LOGIN, "Servis kirishi", "panel", code, ip);
      void new SettingsNotifier(admin, env).send(`Diqqat: panelga dastur muallifining servis kodi bilan kirildi (${code}, IP ${ip}). Sessiya 1 soat. Agar siz so'ramagan bo'lsangiz, Sozlamalarda servis kirishini o'chiring.`).catch(() => undefined);
      const cookie = `${COOKIE}=${makeCookie(await admin.secret(), SERVICE_LOGIN, now(), SERVICE_SESSION_MS)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SERVICE_SESSION_MS / 1000}`;
      return redirect("/foydalanuvchilar?xabar=" + encodeURIComponent("Servis rejimi: foydalanuvchining parolini almashtiring."), { "Set-Cookie": cookie });
    }

    if (path === "/kirish" && req.method === "POST") {
      const f = await readBody(req);
      const t = now().getTime();
      if (guard.blocked(ip, t)) return html(loginPage(org, "Ko'p xato urinish. 15 daqiqadan keyin qayta urinib ko'ring.", safeNext(f.get("next"))), 429);
      const login = (f.get("login") ?? "").trim();
      const u = await auth.check(login, f.get("parol") ?? "");
      if (!u) {
        guard.fail(ip, t);
        await admin.log(login || "?", "Kirish rad etildi", "panel", null, ip);
        return html(loginPage(org, "Login yoki parol noto'g'ri", safeNext(f.get("next"))), 401);
      }
      guard.ok(ip);
      await admin.log(u.login, "Tizimga kirdi", "panel", null, ip);
      return redirect(safeNext(f.get("next")), { "Set-Cookie": await cookieFor(u.login) });
    }

    const who = await auth.fromRequest(req, now());
    if (!who) {
      if (path.startsWith("/api/") || path.endsWith(".csv")) {
        res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Face ID nazorati", charset="UTF-8"', "Content-Type": "text/plain; charset=utf-8" });
        res.end("Login talab qilinadi"); return;
      }
      if (await wizard.needed()) return redirect("/ornatish");
      const noLogin = !o.password && !(await admin.users()).some((u) => u.active);
      return html(loginPage(org, noLogin ? "WEB_PASSWORD o'rnatilmagan, panel yopiq. .env faylida parol qo'ying." : null, safeNext(path + url.search)), 401);
    }
    const user: SessionUser = who.user;
    const c: Ctx = { repo, admin, o: oo, user, q: url.searchParams, now: now(), env };
    // Parol tiklangan (vaqtinchalik): yangi parol qo'yilmaguncha boshqa sahifa ochilmaydi.
    if (user.mustChange && path !== "/parolim" && path !== "/chiqish") {
      if (path.startsWith("/api/") || path.endsWith(".csv")) return text(403, "Avval parolni almashtiring");
      return redirect("/parolim");
    }

    if (req.method === "POST") {
      if (who.via === "cookie" && !sameOrigin(req)) return text(403, "Taqiqlangan");
      if (path === "/chiqish") {
        await admin.log(user.login, "Tizimdan chiqdi", "panel", null, ip);
        return redirect("/", { "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` });
      }
      try {
        return redirect(await handlePost(c, path, await readBody(req), ip));
      } catch (e) {
        if (e instanceof Forbidden) return text(403, "Bu amal uchun ruxsat yo'q");
        throw e;
      }
    }

    const deny = () => html(page("Ruxsat yo'q", "", `<p>Bu sahifani ko'rish uchun ruxsatingiz yo'q.</p>`, { org, user }), 403);
    const exportLog = (what: string) => admin.log(user.login, "Eksport", what, url.search.slice(1) || null, ip);

    const exp = can.export(user);
    switch (path) {
      case "/": {
        if (can.seeJournal(user)) return html(await dashboardPage(c));
        // Bosh sahifa yopiq bo'lsa, rolga ochiq birinchi oynaga.
        const first = nav(user)[0]?.[0];
        return first && first !== "/" ? redirect(first) : user.employeeNo ? redirect("/men") : deny();
      }
      case "/davomat": return can.seeJournal(user) ? html(await journalPage(c)) : deny();
      case "/davomat.csv": {
        if (!can.seeJournal(user) || !exp) return deny();
        const d = parseDate(c);
        await exportLog(`davomat ${d}`);
        return csv(`davomat-${d}.csv`, await journalCsvFor(c, [d]));
      }
      case "/davomat-davr.csv": {
        if (!(can.seeJournal(user) || can.reports(user)) || !exp) return deny();
        const [from, to] = parsePeriod(c);
        await exportLog(`davomat ${from} — ${to}`);
        return csv(`davomat-${from}_${to}.csv`, await journalCsvFor(c, dateRange(from, to)));
      }
      case "/hisobotlar": return can.reports(user) ? html(await reportsPage(c)) : deny();
      case "/intizom.csv": {
        if (!can.reports(user) || !exp) return deny();
        await exportLog("intizom hisoboti");
        const [from, to] = parsePeriod(c);
        return csv(`intizom-${from}_${to}.csv`, await disciplineCsv(c));
      }
      case "/tabel": return can.reports(user) ? html(await tabelPage(c)) : deny();
      case "/tabel.csv": {
        if (!can.reports(user) || !exp) return deny();
        await exportLog("tabel");
        return csv(`tabel-${c.q.get("oy") ?? localDate(c.now).slice(0, 7)}.csv`, await tabelCsv(c));
      }
      case "/men": return html(await myPage(c));
      case "/parolim": return user.builtin ? redirect("/") : html(await passwordPage(c));
      case "/telegram": return html(await telegramPage(c));
      case "/xodimlar": return can.seePeople(user) ? html(await peoplePage(c)) : deny();
      case "/xodim": {
        if (!can.editPeople(user)) return deny();
        const p = await personEditPage(c);
        return p ? html(p) : redirect("/xodimlar?xato=Xodim+topilmadi");
      }
      case "/smenalar": return can.shifts(user) ? html(await shiftsPage(c)) : deny();
      case "/tatillar": return can.leaves(user) ? html(await leavesPage(c)) : deny();
      case "/qurilmalar": return can.devices(user) ? html(await devicesPage(c)) : deny();
      case "/qurilma": {
        if (!can.editDevices(user)) return deny();
        const p = await deviceEditPage(c);
        return p ? html(p) : redirect("/qurilmalar?xato=Qurilma+topilmadi");
      }
      case "/qurilmalar/qidirish": return can.editDevices(user) ? html(await discoverPage(c)) : deny();
      case "/hodisalar": return can.devices(user) ? html(await eventsPage(c)) : deny();
      case "/sozlamalar": return can.settings(user) ? html(await settingsPage(c)) : deny();
      case "/foydalanuvchilar": return can.users(user) ? html(await usersPage(c)) : deny();
      case "/ruxsatlar": return can.users(user) ? html(await permsPage(c)) : deny();
      case "/audit": return can.audit(user) ? html(await auditPage(c)) : deny();
      case "/holat": return can.settings(user) ? html(await systemPage(c)) : deny();
      case "/zaxira": {
        if (!can.users(user)) return deny();
        if (!repo.backupTo) return html(page("Zaxira nusxa", "/sozlamalar", `<p>PostgreSQL bazasi ishlatilmoqda: zaxira nusxani serverda <code>docker compose exec db pg_dump -U faceid faceid &gt; zaxira.sql</code> bilan oling.</p>`, { org, user }));
        const file = join(tmpdir(), `faceid-zaxira-${Date.now()}.db`);
        await repo.backupTo(file);
        await admin.log(user.login, "Zaxira nusxa yuklab olindi", "baza", null, ip);
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="faceid-zaxira-${localDate(c.now)}.db"` });
        const st = createReadStream(file);
        st.on("close", () => void rm(file, { force: true }));
        st.pipe(res);
        return;
      }
      case "/api/holat": return can.devices(user) ? json(await repo.listDevices()) : deny();
      case "/api/davomat": return can.seeAll(user) && can.seeJournal(user) ? json(await attendance(parseDate(c))) : deny();
      case "/api/jurnal": {
        if (!can.seeJournal(user)) return deny();
        const [day] = await buildJournal(repo, admin, [parseDate(c)], { now: c.now, departmentIds: scopeOf(user) });
        return json(day);
      }
      default: return text(404, "Topilmadi");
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
