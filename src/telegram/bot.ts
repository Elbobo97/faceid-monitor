// Telegram bot: xodimlar va rahbarlar davomatni bot orqali oladi.
//
// Ulanish: panelda (xodim kartasi yoki "Telegram'ni ulash" sahifasi) bir martalik kod olinadi,
// botga /start KOD yuboriladi. Shundan keyin bot shu chatni xodim yoki panel foydalanuvchisiga bog'laydi.
// Ulanmagan chatga bot hech qanday ma'lumot bermaydi.
//
// Asosiy ish tugmalar orqali: /menyu (yoki "Menyu" tugmasi) xabar ostida tugmali menyu ochadi, tugma bosilganda
// o'sha xabarning o'zi yangilanadi (chat to'lib ketmaydi). Rahbar uchun: sana va bo'lim tanlash, ro'yxatlar sahifalab,
// ism bo'yicha xodim qidirish, oylik tabel va kunlik jurnal Excel (CSV) fayl bo'lib keladi.
// Eski buyruqlar ham ishlaydi:
//   hamma ulanganlar:  /men, /oy, /xabarlar, /uzish
//   davomatni ko'rish huquqi borlar (rahbar, kadrlar ...): /bugun, /kelmadi, /kech, /ichkarida, /tabel, /qidir ISM
// Bot faqat Telegram'dan so'rov oladi (long polling), tashqaridan port ochish kerak emas.

import { randomInt } from "node:crypto";
import { permsOf } from "../admin/perms.ts";
import { effectiveSettings, type EnvSettings } from "../admin/settings.ts";
import type { Admin } from "../admin/store.ts";
import { buildJournal, dateRange, personTotals, shiftDate, STATUS_NAMES, type DayJournal, type JournalRow } from "../journal.ts";
import { buildTabel, journalCsv, monthDates, tabelCsv } from "../reports.ts";
import type { Repo } from "../repo/types.ts";
import { humanDuration, localDate, localTime, weekday } from "../time.ts";

export interface BotLink {
  chatId: number;
  /** Panel foydalanuvchisi (rahbar, kadrlar ...). */
  login?: string | null;
  /** Xodim raqami: o'z davomati va kirdi-chiqdi xabarlari uchun. */
  employeeNo?: string | null;
  name: string;
  /** Har bir o'tishda xabar yuborilsinmi. */
  notify: boolean;
  linkedAt: string;
}

export interface BotCode { code: string; login?: string | null; employeeNo?: string | null; name: string; expires: number }

interface View { text: string; buttons: [string, string][][] }
interface ChatState { date: string | null; dept: string | null; awaitSearch: boolean }
interface Access { user: unknown; journal: boolean; scope: Set<string> | null; employeeNo: string | null }

const CODE_TTL_MS = 24 * 3600_000;
const MAX_TRIES_PER_HOUR = 6;

export async function botLinks(admin: Admin): Promise<BotLink[]> { return (await admin.repo.getDoc<BotLink[]>("botLinks")) ?? []; }
export async function saveBotLinks(admin: Admin, v: BotLink[]) { await admin.repo.putDoc("botLinks", v); }

/** Bir martalik ulash kodi (6 raqam, 24 soat). Shu odamning eski kodi bekor bo'ladi. */
export async function newBotCode(admin: Admin, who: { login?: string | null; employeeNo?: string | null; name: string }, now = Date.now()): Promise<BotCode> {
  const list = ((await admin.repo.getDoc<BotCode[]>("botCodes")) ?? [])
    .filter((c) => c.expires > now && !((who.login && c.login === who.login) || (who.employeeNo && !who.login && c.employeeNo === who.employeeNo && !c.login)));
  let code: string;
  do code = String(randomInt(100000, 1000000)); while (list.some((c) => c.code === code));
  const c: BotCode = { code, login: who.login ?? null, employeeNo: who.employeeNo ?? null, name: who.name, expires: now + CODE_TTL_MS };
  await admin.repo.putDoc("botCodes", [...list, c]);
  return c;
}

const SEND_LIMIT = 4000;
const t = (d: Date | null) => (d ? localTime(d) : "—");

/** Kunlik qisqa xulosa (bot /bugun va kunlik hisobot uchun). */
export function daySummary(day: DayJournal, title: string): string {
  const k = day.counts;
  if (day.noData) return `${title}\nBu kunda terminallardan o'tish yozilmagan.`;
  const lines = [title];
  if (day.dayOff) lines.push(`Dam olish kuni${day.holiday ? ` (${day.holiday})` : ""}. Kelganlar: ${k.kelgan}`);
  else {
    lines.push(`Keldi: ${k.kelgan} / ${k.jami} (vaqtida ${k.kelgan - k.kech}, kech ${k.kech})`);
    lines.push(`Hali kelmadi: ${k.HALI_KELMADI}, kelmadi: ${k.KELMADI}, ta'tilda: ${k.TATIL}`);
    if (k.erta) lines.push(`Erta ketdi: ${k.erta}`);
    if (k.CHIQISH_YOQ) lines.push(`Ketgani yozilmagan: ${k.CHIQISH_YOQ}`);
  }
  if (k.ichkarida) lines.push(`Hozir ichkarida: ${k.ichkarida}`);
  if (day.unknown) lines.push(`Tanilmagan urinishlar: ${day.unknown}`);
  return lines.join("\n");
}

function clip(lines: string[]): string {
  let out = "";
  for (const l of lines) {
    if (out.length + l.length + 1 > SEND_LIMIT - 40) return out + `\n... va yana ${lines.length - out.split("\n").length} ta (to'liq ro'yxat panelda)`;
    out += (out ? "\n" : "") + l;
  }
  return out;
}

export interface BotOptions {
  repo: Repo;
  admin: Admin;
  env: EnvSettings;
  now?: () => Date;
  /** Sinovlar uchun: Telegram API manzili. */
  apiBase?: string;
  log?: (...a: unknown[]) => void;
  /** .env dagi administrator logini (u foydalanuvchilar ro'yxatida yo'q, lekin hamma narsaga ega). */
  builtinLogin?: string;
}

export class TelegramBot {
  private offset = 0;
  private stopped = false;
  private token: string | null = null;
  private lastEventId = -1;
  private tries = new Map<number, number[]>();
  private readonly now: () => Date;
  private readonly api: string;
  private readonly log: (...a: unknown[]) => void;

  constructor(private o: BotOptions) {
    this.now = o.now ?? (() => new Date());
    this.api = o.apiBase ?? "https://api.telegram.org";
    this.log = o.log ?? ((...a) => console.log("[bot]", ...a));
  }

  private async call<T = any>(method: string, body: unknown, timeoutMs = 15000): Promise<T> {
    const r = await fetch(`${this.api}/bot${this.token}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    const j = await r.json() as { ok: boolean; result: T; description?: string };
    if (!j.ok) throw new Error(`${method}: ${j.description ?? r.status}`);
    return j.result;
  }

  async send(chatId: number, text: string, keyboard?: string[][]) {
    await this.call("sendMessage", {
      chat_id: chatId, text: text.slice(0, SEND_LIMIT), disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: { keyboard: keyboard.map((r) => r.map((x) => ({ text: x }))), resize_keyboard: true } } : {}),
    });
  }

  /** Tugmali xabar. edit berilsa, o'sha xabar yangilanadi (tugma bosilganda). */
  private async show(chatId: number, v: View, edit?: number) {
    const body = { chat_id: chatId, text: v.text.slice(0, SEND_LIMIT), disable_web_page_preview: true,
      reply_markup: { inline_keyboard: v.buttons.map((r) => r.map(([text, data]) => ({ text, callback_data: data }))) } };
    if (edit) {
      try { await this.call("editMessageText", { ...body, message_id: edit }); return; }
      catch (e) { if (/not modified/i.test((e as Error).message)) return; }
    }
    await this.call("sendMessage", body);
  }

  private async sendFile(chatId: number, name: string, content: string, caption: string) {
    const fd = new FormData();
    fd.set("chat_id", String(chatId));
    fd.set("caption", caption.slice(0, 1000));
    fd.set("document", new Blob([content], { type: "text/csv" }), name);
    const r = await fetch(`${this.api}/bot${this.token}/sendDocument`, { method: "POST", body: fd, signal: AbortSignal.timeout(60_000) });
    const j = await r.json() as { ok: boolean; description?: string };
    if (!j.ok) throw new Error(`sendDocument: ${j.description ?? r.status}`);
  }

  stop() { this.stopped = true; }

  /** Asosiy tsikl: token bo'lsa Telegram'dan xabar kutadi, bo'lmasa har daqiqada sozlamani qayta ko'radi. */
  async run() {
    while (!this.stopped) {
      const s = await effectiveSettings(this.o.admin, this.o.env).catch(() => null);
      const token = s?.telegramToken ?? null;
      if (token !== this.token) {
        this.token = token; this.offset = 0;
        if (token) {
          try {
            const me = await this.call<{ username: string }>("getMe", {});
            await this.o.repo.putDoc("botInfo", { username: me.username });
            await this.call("setMyCommands", { commands: [
              { command: "menyu", description: "Tugmali menyu" }, { command: "men", description: "Mening davomatim" },
              { command: "bugun", description: "Bugungi holat (rahbarlar)" }, { command: "qidir", description: "Xodimni qidirish (rahbarlar)" },
              { command: "tabel", description: "Oylik tabel, Excel (rahbarlar)" }, { command: "yordam", description: "Yordam" },
            ] }).catch(() => undefined);
            this.log(`@${me.username} ishga tushdi`);
          } catch (e) { this.log(`token ishlamadi: ${(e as Error).message}`); }
        }
      }
      if (!this.token) { await new Promise((r) => setTimeout(r, 60_000)); continue; }
      try { await this.pollOnce(25); } catch (e) {
        this.log(`xato: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  }

  /** Bir marta yangi xabarlarni oladi va javob beradi. */
  async pollOnce(waitSec = 0) {
    if (!this.token) {
      const s = await effectiveSettings(this.o.admin, this.o.env);
      this.token = s.telegramToken ?? null;
      if (!this.token) return;
    }
    const updates = await this.call<any[]>("getUpdates", { offset: this.offset, timeout: waitSec, allowed_updates: ["message", "callback_query"] }, (waitSec + 10) * 1000);
    for (const u of updates) {
      this.offset = u.update_id + 1;
      if (u.callback_query) {
        const q = u.callback_query;
        try { await this.onButton(q.message?.chat?.id, q.message?.message_id, String(q.data ?? ""), q.id); }
        catch (e) { this.log(`tugma: ${(e as Error).message}`); }
        continue;
      }
      const m = u.message;
      if (!m?.chat?.id || typeof m.text !== "string") continue;
      try { await this.handle(m.chat.id, m.chat.type, m.text.trim(), [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ")); }
      catch (e) { this.log(`javob berilmadi: ${(e as Error).message}`); }
    }
  }

  private async linkOf(chatId: number) { return (await botLinks(this.o.admin)).find((l) => l.chatId === chatId) ?? null; }

  /** Ulangan chat uchun ruxsatlar (panel foydalanuvchisi bo'lsa uning roli bo'yicha). */
  private async access(link: BotLink) {
    const builtin = !!link.login && link.login === this.o.builtinLogin;
    const user = builtin ? { login: link.login!, role: "admin" as const, departmentIds: [], employeeNo: null }
      : link.login ? (await this.o.admin.users()).find((u) => u.login === link.login && u.active) : null;
    const perms = user ? permsOf(user.role, await this.o.admin.rolePerms()) : new Set<string>();
    const employeeNo = link.employeeNo ?? user?.employeeNo ?? null;
    const scope = !user ? null : perms.has("hammabolim") ? null : new Set(user.departmentIds ?? []);
    return { user, journal: !!user && perms.has("jurnal"), scope, employeeNo };
  }

  /** Pastdagi doimiy tugmalar: menyuni ochish va (rahbarlar uchun) qidirish. */
  private menu(a: { journal: boolean; employeeNo: string | null }): string[][] {
    return a.journal ? [["Menyu", "Qidirish"]] : [["Menyu"]];
  }

  async handle(chatId: number, chatType: string, text: string, fromName: string) {
    const [cmd0, arg = ""] = text.split(/\s+/, 2);
    const cmd = cmd0.toLowerCase().replace(/@\w+$/, "");
    const link = await this.linkOf(chatId);

    // Ulash: /start KOD yoki shunchaki 6 raqam.
    const code = cmd === "/start" ? arg : /^\d{6}$/.test(cmd) ? cmd : "";
    if (!link) {
      if (chatType !== "private") return; // guruhlarda faqat ogohlantirishlar (Sozlamalar), buyruqlarga javob yo'q
      if (!code) return this.send(chatId, "Assalomu alaykum. Davomatingizni ko'rish uchun botni ulang: panelda \"Telegram'ni ulash\" bo'limidan 6 raqamli kod oling va shu yerga yuboring.");
      const n = this.now().getTime();
      const tries = (this.tries.get(chatId) ?? []).filter((x) => n - x < 3600_000);
      if (tries.length >= MAX_TRIES_PER_HOUR) return this.send(chatId, "Ko'p urinish bo'ldi. Bir soatdan keyin qayta urinib ko'ring.");
      this.tries.set(chatId, [...tries, n]);
      const codes = (await this.o.repo.getDoc<BotCode[]>("botCodes")) ?? [];
      const c = codes.find((x) => x.code === code && x.expires > n);
      if (!c) return this.send(chatId, "Kod noto'g'ri yoki muddati o'tgan. Panelda yangi kod oling.");
      await this.o.repo.putDoc("botCodes", codes.filter((x) => x !== c));
      const links = (await botLinks(this.o.admin)).filter((l) => !(c.login && l.login === c.login) && !(c.employeeNo && !c.login && l.employeeNo === c.employeeNo && !l.login));
      const nl: BotLink = { chatId, login: c.login, employeeNo: c.employeeNo, name: c.name, notify: !!c.employeeNo, linkedAt: this.now().toISOString() };
      await saveBotLinks(this.o.admin, [...links.filter((l) => l.chatId !== chatId), nl]);
      await this.o.admin.log(c.login ?? `xodim ${c.employeeNo}`, "Telegram ulandi", c.name, `${fromName || "?"} (chat ${chatId})`);
      const a = await this.access(nl);
      return this.send(chatId, `Ulandi: ${c.name}.\n${this.help(a)}`, this.menu(a));
    }

    const a = await this.access(link);
    const today = localDate(this.now());
    const st = this.state(chatId);
    // Qidiruv kutilayotgan bo'lsa yoki rahbar buyruqsiz matn yozsa: ism bo'yicha qidirish.
    const plain = !text.startsWith("/");
    if (plain && /^menyu$/i.test(text)) return this.show(chatId, await this.mainView(a, st));
    if (plain && /^qidirish$/i.test(text) && a.journal) { st.awaitSearch = true; return this.send(chatId, "Xodimning ismi, familiyasi yoki ID raqamini yozing."); }
    if ((plain && a.journal) || cmd === "/qidir") {
      const q = cmd === "/qidir" ? arg : text;
      st.awaitSearch = false;
      if (!q.trim()) { st.awaitSearch = true; return this.send(chatId, "Xodimning ismi, familiyasi yoki ID raqamini yozing."); }
      if (!a.journal) return this.send(chatId, "Bu buyruq uchun ruxsatingiz yo'q.");
      return this.show(chatId, await this.searchView(a, q));
    }
    switch (cmd) {
      case "/menyu": case "/menu":
        return this.show(chatId, await this.mainView(a, st));
      case "/tabel":
        if (!a.journal) return this.send(chatId, "Bu buyruq uchun ruxsatingiz yo'q.");
        return this.sendTabel(chatId, link, a, today.slice(0, 7));
      case "/start": case "/yordam": case "/help":
        await this.send(chatId, this.help(a), this.menu(a));
        return this.show(chatId, await this.mainView(a, st));
      case "/uzish":
        await saveBotLinks(this.o.admin, (await botLinks(this.o.admin)).filter((l) => l.chatId !== chatId));
        await this.o.admin.log(link.login ?? `xodim ${link.employeeNo}`, "Telegram uzildi", link.name, `chat ${chatId}`);
        return this.send(chatId, "Bot uzildi. Qayta ulash uchun panelda yangi kod oling.");
      case "/xabarlar": {
        if (!a.employeeNo) return this.send(chatId, "Hisobingiz xodim raqamiga bog'lanmagan.");
        const links = await botLinks(this.o.admin);
        const me = links.find((l) => l.chatId === chatId)!;
        me.notify = !me.notify;
        await saveBotLinks(this.o.admin, links);
        return this.send(chatId, me.notify ? "Har bir kirib-chiqishingizda xabar keladi." : "Kirdi-chiqdi xabarlari o'chirildi.");
      }
      case "/men": {
        if (!a.employeeNo) return this.send(chatId, "Hisobingiz xodim raqamiga bog'lanmagan.");
        const days = await buildJournal(this.o.repo, this.o.admin, dateRange(shiftDate(today, -6), today), { now: this.now(), employeeNo: a.employeeNo });
        const rows = days.flatMap((d) => d.rows).reverse();
        if (!rows.length) return this.send(chatId, "Ma'lumot topilmadi.");
        const r0 = rows[0];
        const lines = [`${r0.name}`, `Bugun: ${STATUS_NAMES[r0.status]}${r0.firstIn ? `, keldi ${t(r0.firstIn)}` : ""}${r0.lastOut && !r0.stillInside ? `, ketdi ${t(r0.lastOut)}` : ""}${r0.late ? ` (${r0.lateMin} daq kech)` : ""}`, "", "Oxirgi kunlar:"];
        for (const r of rows.slice(1)) lines.push(`${r.date.slice(8)}.${r.date.slice(5, 7)}  ${STATUS_NAMES[r.status]}${r.firstIn ? `  ${t(r.firstIn)}–${r.stillInside ? "" : t(r.lastOut)}` : ""}`);
        return this.send(chatId, lines.join("\n"));
      }
      case "/oy": {
        if (!a.employeeNo) return this.send(chatId, "Hisobingiz xodim raqamiga bog'lanmagan.");
        const days = await buildJournal(this.o.repo, this.o.admin, dateRange(`${today.slice(0, 7)}-01`, today), { now: this.now(), employeeNo: a.employeeNo });
        const x = personTotals(days)[0];
        if (!x) return this.send(chatId, "Bu oyda ma'lumot yo'q.");
        return this.send(chatId, [`${x.name}, ${today.slice(0, 7)}`, `Kelgan: ${x.present} / ${x.workdays} ish kuni`, `Kelmagan: ${x.absent}`,
          `Kechikish: ${x.lateCount}${x.lateMin ? ` (jami ${humanDuration(x.lateMin * 60000)})` : ""}`, `Erta ketish: ${x.earlyCount}`,
          `Ta'til/kasallik: ${x.leave} kun`, `Ichkarida bo'lgan: ${Math.round(x.workedMs / 3600000)} soat`].join("\n"));
      }
      case "/bugun": case "/kelmadi": case "/kech": case "/ichkarida": {
        if (!a.journal) return this.send(chatId, "Bu buyruq uchun ruxsatingiz yo'q.");
        if (cmd === "/bugun" && /^\d{4}-\d{2}-\d{2}$/.test(arg) && arg <= today) { st.date = arg === today ? null : arg; return this.show(chatId, await this.dayView(a, st)); }
        const [day] = await buildJournal(this.o.repo, this.o.admin, [today], { now: this.now(), departmentIds: a.scope });
        if (cmd === "/bugun") return this.send(chatId, daySummary(day, `Davomat, ${today}`));
        const pick = cmd === "/kelmadi" ? day.rows.filter((r) => r.status === "KELMADI" || r.status === "HALI_KELMADI")
          : cmd === "/kech" ? day.rows.filter((r) => r.late) : day.rows.filter((r) => r.stillInside);
        const head = cmd === "/kelmadi" ? "Hali kelmaganlar" : cmd === "/kech" ? "Kech kelganlar" : "Hozir ichkarida";
        if (!pick.length) return this.send(chatId, `${head}: yo'q`);
        return this.send(chatId, clip([`${head} (${pick.length}):`, ...pick.map((r, i) =>
          `${i + 1}. ${r.name}${r.department ? ` · ${r.department}` : ""}${cmd === "/kech" ? ` · ${t(r.firstIn)} (${r.lateMin} daq)` : cmd === "/ichkarida" ? ` · ${t(r.firstIn)} dan` : ""}`)]));
      }
      default:
        return this.send(chatId, this.help(a), this.menu(a));
    }
  }

  private help(a: { journal: boolean; employeeNo: string | null }): string {
    const l = ["Pastdagi \"Menyu\" tugmasini bosing: hamma narsa tugmalar bilan ochiladi."];
    if (a.journal) l.push("Xodimni topish uchun uning ismini yozib yuboring (yoki \"Qidirish\" tugmasi).");
    l.push("", "Buyruqlar ham ishlaydi:");
    if (a.employeeNo) l.push("/men - bugungi va oxirgi 7 kunlik davomatim", "/oy - shu oy yig'indisi", "/xabarlar - kirdi-chiqdi xabarini yoqish yoki o'chirish");
    if (a.journal) l.push("/bugun - bugungi umumiy holat", "/kelmadi, /kech, /ichkarida - ro'yxatlar", "/qidir ISM - xodimni qidirish", "/tabel - oylik tabel (Excel)");
    l.push("/uzish - botni uzish");
    return l.join("\n");
  }

  // ---------- Tugmali menyu ----------

  private states = new Map<number, ChatState>();
  private state(chatId: number): ChatState {
    let s = this.states.get(chatId);
    if (!s) this.states.set(chatId, s = { date: null, dept: null, awaitSearch: false });
    return s;
  }

  private async deptName(id: string | null) {
    if (!id) return null;
    return (await this.o.admin.departments()).find((d) => d.id === id)?.name ?? null;
  }

  /** Rahbar tanlagan bo'lim uning ruxsati ichida bo'lishi kerak. */
  private scopeFor(a: Access, st: ChatState): Set<string> | null {
    if (st.dept && (!a.scope || a.scope.has(st.dept))) return new Set([st.dept]);
    return a.scope;
  }

  private dateLabel(date: string) {
    const today = localDate(this.now());
    const wd = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"][weekday(date) - 1];
    return date === today ? "bugun" : date === shiftDate(today, -1) ? "kecha" : `${date.slice(8)}.${date.slice(5, 7)} ${wd}`;
  }

  async mainView(a: Access, st: ChatState): Promise<View> {
    const buttons: [string, string][][] = [];
    const lines: string[] = [];
    if (a.employeeNo) {
      lines.push("Mening davomatim:");
      buttons.push([["Bugun va hafta", "men"], ["Shu oy", "oy"]]);
      const me = (await botLinks(this.o.admin)).find((l) => l.employeeNo === a.employeeNo);
      buttons.push([[me?.notify ? "Kirdi-chiqdi xabari: yoqiq" : "Kirdi-chiqdi xabari: o'chiq", "xab"]]);
    }
    if (a.journal) {
      const date = st.date ?? localDate(this.now());
      const dn = await this.deptName(st.dept);
      lines.push(`${lines.length ? "\n" : ""}Davomat: ${this.dateLabel(date)}${dn ? `, ${dn}` : a.scope ? ", o'z bo'limlarim" : ", hamma bo'limlar"}`);
      buttons.push([["Umumiy holat", "d"], ["Kelmaganlar", "l:abs:0"]], [["Kechikkanlar", "l:late:0"], ["Erta ketganlar", "l:early:0"]],
        [["Ichkarida", "l:in:0"], ["Xodimni qidirish", "find"]], [["Sanani tanlash", "dates"], ["Bo'limni tanlash", "depts"]], [["Excel hisobotlar", "xl"]]);
    }
    if (!buttons.length) lines.push("Hisobingizga xodim raqami ham, davomatni ko'rish ruxsati ham bog'lanmagan. Administratorga murojaat qiling.");
    return { text: lines.join("\n"), buttons };
  }

  private back(): [string, string][] { return [["« Menyu", "m"]]; }

  async dayView(a: Access, st: ChatState): Promise<View> {
    const date = st.date ?? localDate(this.now());
    const [day] = await buildJournal(this.o.repo, this.o.admin, [date], { now: this.now(), departmentIds: this.scopeFor(a, st) });
    const dn = await this.deptName(st.dept);
    return { text: daySummary(day, `Davomat, ${this.dateLabel(date)} (${date})${dn ? `\n${dn}` : ""}`),
      buttons: [[["Kelmaganlar", "l:abs:0"], ["Kechikkanlar", "l:late:0"]], [["Yangilash", "d"], ...this.back()]] };
  }

  static readonly PAGE = 25;

  async listView(a: Access, st: ChatState, kind: string, page: number): Promise<View> {
    const date = st.date ?? localDate(this.now());
    const [day] = await buildJournal(this.o.repo, this.o.admin, [date], { now: this.now(), departmentIds: this.scopeFor(a, st) });
    const pick: Record<string, [string, (r: JournalRow) => boolean, (r: JournalRow) => string]> = {
      abs: [date === localDate(this.now()) ? "Hali kelmaganlar" : "Kelmaganlar", (r) => r.status === "KELMADI" || r.status === "HALI_KELMADI", () => ""],
      late: ["Kech kelganlar", (r) => r.late, (r) => ` · ${t(r.firstIn)} (${r.lateMin} daq)`],
      early: ["Erta ketganlar", (r) => r.early, (r) => ` · ${t(r.lastOut)} (${r.earlyMin} daq erta)`],
      in: ["Ichkarida", (r) => r.stillInside, (r) => ` · ${t(r.firstIn)} dan`],
    };
    const [head, f, extra] = pick[kind] ?? pick.abs;
    const rows = day.rows.filter(f);
    const pages = Math.max(1, Math.ceil(rows.length / TelegramBot.PAGE));
    const p = Math.min(Math.max(0, page), pages - 1);
    const part = rows.slice(p * TelegramBot.PAGE, (p + 1) * TelegramBot.PAGE);
    const lines = [`${head}, ${this.dateLabel(date)}: ${rows.length}${pages > 1 ? ` (${p + 1}/${pages}-bet)` : ""}`, ""];
    part.forEach((r, i) => lines.push(`${p * TelegramBot.PAGE + i + 1}. ${r.name}${r.department ? ` · ${r.department}` : ""}${extra(r)}`));
    if (!rows.length) lines.push("Yo'q");
    const nav: [string, string][] = [];
    if (p > 0) nav.push(["◀", `l:${kind}:${p - 1}`]);
    if (p < pages - 1) nav.push(["▶", `l:${kind}:${p + 1}`]);
    // Ro'yxatdagi har bir odam tugma: bosilsa uning kartasi (birinchi 8 ta).
    const people = part.slice(0, 8).map((r) => [[`${r.name}`.slice(0, 40), `p:${r.employeeNo}`]] as [string, string][]);
    return { text: lines.join("\n"), buttons: [...people, ...(nav.length ? [nav] : []), [["Yangilash", `l:${kind}:${p}`], ...this.back()]] };
  }

  datesView(st: ChatState): View {
    const today = localDate(this.now());
    const ds = Array.from({ length: 8 }, (_, i) => shiftDate(today, -i));
    const btn = (d: string): [string, string] => [`${(st.date ?? today) === d ? "• " : ""}${this.dateLabel(d)}`, `s:${d}`];
    return { text: "Qaysi kun? (boshqa sanani /bugun 2026-12-20 ko'rinishida yozish mumkin)", buttons: [[btn(ds[0]), btn(ds[1])], [btn(ds[2]), btn(ds[3]), btn(ds[4])], [btn(ds[5]), btn(ds[6]), btn(ds[7])], this.back()] };
  }

  async deptsView(a: Access, st: ChatState): Promise<View> {
    const all = (await this.o.admin.departments()).filter((d) => !a.scope || a.scope.has(d.id));
    const rows: [string, string][][] = [[[`${!st.dept ? "• " : ""}${a.scope ? "O'z bo'limlarim" : "Hamma bo'limlar"}`, "b:"]]];
    for (let i = 0; i < Math.min(all.length, 40); i += 2) rows.push(all.slice(i, i + 2).map((d) => [`${st.dept === d.id ? "• " : ""}${d.name}`.slice(0, 40), `b:${d.id}`] as [string, string]));
    rows.push(this.back());
    return { text: "Qaysi bo'lim?", buttons: rows };
  }

  /** Ruxsat doirasidagi xodimlar orasidan qidirish. */
  async searchView(a: Access, q: string): Promise<View> {
    const needle = q.trim().toLowerCase();
    const people = (await this.o.admin.people()).filter((p) => p.tracked && (!a.scope || (p.departmentId && a.scope.has(p.departmentId))));
    const words = needle.split(/\s+/).filter(Boolean);
    const hits = people.filter((p) => p.employeeNo.toLowerCase() === needle || words.every((w) => `${p.name} ${p.position}`.toLowerCase().includes(w)));
    if (hits.length === 1) return this.personView(a, hits[0].employeeNo);
    if (!hits.length) return { text: `"${q.trim()}" bo'yicha xodim topilmadi${a.scope ? " (faqat o'z bo'limlaringiz ichida qidiriladi)" : ""}.`, buttons: [[["Yana qidirish", "find"], ...this.back()]] };
    const list = hits.slice(0, 12).map((p) => [[`${p.name}${p.department ? ` · ${p.department}` : ""}`.slice(0, 60), `p:${p.employeeNo}`]] as [string, string][]);
    return { text: `Topildi: ${hits.length}${hits.length > 12 ? " (birinchi 12 tasi, aniqroq yozing)" : ""}. Kerakli odamni tanlang:`, buttons: [...list, this.back()] };
  }

  /** Bitta xodim: bugun, oxirgi 7 kun va shu oy. */
  async personView(a: Access, emp: string): Promise<View> {
    const p = (await this.o.admin.people()).find((x) => x.employeeNo === emp);
    const allowed = p && (emp === a.employeeNo || (a.journal && (!a.scope || (p.departmentId && a.scope.has(p.departmentId)))));
    if (!p || !allowed) return { text: "Bu xodim ma'lumotini ko'rish uchun ruxsatingiz yo'q.", buttons: [this.back()] };
    const today = localDate(this.now());
    const days = await buildJournal(this.o.repo, this.o.admin, dateRange(`${shiftDate(today, -6) < `${today.slice(0, 7)}-01` ? shiftDate(today, -6) : `${today.slice(0, 7)}-01`}`, today),
      { now: this.now(), employeeNo: emp });
    const rows = days.flatMap((d) => d.rows).reverse();
    const r0 = rows[0];
    const month = personTotals(days.filter((d) => d.date.startsWith(today.slice(0, 7))))[0];
    const lines = [`${p.name}`, [p.position, p.department].filter(Boolean).join(" · ") || "", ""];
    if (r0) lines.push(`Bugun: ${STATUS_NAMES[r0.status]}${r0.firstIn ? `, keldi ${t(r0.firstIn)}` : ""}${r0.lastOut && !r0.stillInside ? `, ketdi ${t(r0.lastOut)}` : ""}${r0.late ? ` (${r0.lateMin} daq kech)` : ""}`);
    lines.push("", "Oxirgi kunlar:");
    for (const r of rows.slice(1, 7)) lines.push(`${this.dateLabel(r.date)}  ${STATUS_NAMES[r.status]}${r.firstIn ? `  ${t(r.firstIn)}–${r.stillInside ? "" : t(r.lastOut)}` : ""}`);
    if (month) lines.push("", `Shu oy: keldi ${month.present}/${month.workdays}, kelmadi ${month.absent}, kech ${month.lateCount}${month.lateMin ? ` (${humanDuration(month.lateMin * 60000)})` : ""}, erta ketdi ${month.earlyCount}`);
    return { text: lines.filter((x, i) => x || i !== 1).join("\n"), buttons: [[["Yangilash", `p:${emp}`], ["Yana qidirish", "find"]], this.back()] };
  }

  xlView(st: ChatState): View {
    const today = localDate(this.now());
    const prev = shiftDate(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
    return { text: "Qaysi hisobot? Fayl Excel'da ochiladi (CSV). Tanlangan bo'lim hisobga olinadi.",
      buttons: [[[`Tabel ${today.slice(0, 7)}`, `x:t:${today.slice(0, 7)}`], [`Tabel ${prev}`, `x:t:${prev}`]],
        [[`Kunlik jurnal: ${this.dateLabel(st.date ?? today)}`, "x:j"]], this.back()] };
  }

  private async sendTabel(chatId: number, link: BotLink, a: Access, oy: string) {
    const st = this.state(chatId);
    const today = localDate(this.now());
    const dates = monthDates(oy);
    const days = await buildJournal(this.o.repo, this.o.admin, dates.filter((d) => d <= today), { now: this.now(), departmentIds: this.scopeFor(a, st) });
    const dn = await this.deptName(st.dept);
    await this.o.admin.log(link.login ?? `xodim ${link.employeeNo}`, "Eksport (Telegram)", `tabel ${oy}`, dn);
    await this.sendFile(chatId, `tabel-${oy}${st.dept ? `-${st.dept}` : ""}.csv`, tabelCsv(oy, dates, buildTabel(days)),
      `Tabel ${oy}${dn ? `, ${dn}` : ""}. Belgilar: + to'liq, K kech, E erta, ? chiqish yo'q, — kelmadi, T ta'til, D dam.`);
  }

  /** Tugma bosildi. */
  async onButton(chatId: number | undefined, messageId: number | undefined, data: string, queryId: string) {
    const answer = (text?: string) => this.call("answerCallbackQuery", { callback_query_id: queryId, ...(text ? { text } : {}) }).catch(() => undefined);
    if (!chatId) return answer();
    const link = await this.linkOf(chatId);
    if (!link) { await answer("Bot ulanmagan"); return; }
    const a = await this.access(link);
    const st = this.state(chatId);
    const [k, x, y] = data.split(":");
    const needJournal = ["d", "l", "dates", "depts", "s", "b", "find", "xl", "x"].includes(k);
    if (needJournal && !a.journal) { await answer("Ruxsat yo'q"); return; }
    await answer();
    let v: View | null = null;
    switch (k) {
      case "m": v = await this.mainView(a, st); break;
      case "men": case "oy": {
        await this.handle(chatId, "private", `/${k}`, "");
        return;
      }
      case "xab": {
        const links = await botLinks(this.o.admin);
        const me = links.find((l) => l.chatId === chatId);
        if (me && a.employeeNo) { me.notify = !me.notify; await saveBotLinks(this.o.admin, links); }
        v = await this.mainView(a, st); break;
      }
      case "d": v = await this.dayView(a, st); break;
      case "l": v = await this.listView(a, st, x, Number(y) || 0); break;
      case "dates": v = this.datesView(st); break;
      case "s": if (/^\d{4}-\d{2}-\d{2}$/.test(x ?? "") && x <= localDate(this.now())) st.date = x === localDate(this.now()) ? null : x; v = await this.mainView(a, st); break;
      case "depts": v = await this.deptsView(a, st); break;
      case "b": st.dept = x && (!a.scope || a.scope.has(x)) ? x : null; v = await this.mainView(a, st); break;
      case "find": st.awaitSearch = true; await this.send(chatId, "Xodimning ismi, familiyasi yoki ID raqamini yozing."); return;
      case "p": v = await this.personView(a, x ?? ""); break;
      case "xl": v = this.xlView(st); break;
      case "x":
        if (x === "t" && /^\d{4}-\d{2}$/.test(y ?? "")) await this.sendTabel(chatId, link, a, y);
        else if (x === "j") {
          const date = st.date ?? localDate(this.now());
          const days = await buildJournal(this.o.repo, this.o.admin, [date], { now: this.now(), departmentIds: this.scopeFor(a, st) });
          await this.o.admin.log(link.login ?? `xodim ${link.employeeNo}`, "Eksport (Telegram)", `davomat ${date}`, await this.deptName(st.dept));
          await this.sendFile(chatId, `davomat-${date}.csv`, journalCsv(days), `Davomat jurnali, ${date}`);
        }
        return;
      default: v = await this.mainView(a, st);
    }
    if (v) await this.show(chatId, v, messageId);
  }

  /** Yangi o'tishlar bo'yicha xodimga xabar ("Kirdingiz 08:52"). Kuzatuvchi har aylanishda chaqiradi. */
  async notifyPasses() {
    if (!this.token) return;
    const n = this.now();
    const events = await this.o.repo.events({ from: new Date(n.getTime() - 6 * 3600_000), to: new Date(n.getTime() + 60_000) });
    const maxId = events.reduce((m, e) => Math.max(m, e.id), 0);
    if (this.lastEventId < 0) { this.lastEventId = maxId; return; } // ishga tushganda eskilarini yubormaymiz
    const fresh = events.filter((e) => e.id > this.lastEventId && e.result === "PASS" && e.employeeNo);
    this.lastEventId = Math.max(this.lastEventId, maxId);
    if (!fresh.length) return;
    const links = (await botLinks(this.o.admin)).filter((l) => l.notify && l.employeeNo);
    const devices = new Map((await this.o.repo.listDevices()).map((d) => [d.id, d]));
    for (const e of fresh) {
      for (const l of links.filter((x) => x.employeeNo === e.employeeNo)) {
        const d = devices.get(e.deviceId);
        const what = e.direction === "IN" ? "Kirdingiz" : e.direction === "OUT" ? "Chiqdingiz" : "O'tdingiz";
        await this.send(l.chatId, `${what}: ${localTime(e.time)}, ${d?.name ?? e.deviceName}${d && !d.forAttendance ? " (davomatga kirmaydi)" : ""}`)
          .catch((err) => this.log(`xabar yuborilmadi: ${(err as Error).message}`));
      }
    }
  }
}

/** Bugungi kun uchun umumiy xulosa (kunlik hisobot). */
export async function dailyText(repo: Repo, admin: Admin, date: string, now: Date): Promise<string> {
  const [day] = await buildJournal(repo, admin, [date], { now });
  const devices = (await repo.listDevices()).filter((d) => d.enabled);
  const off = devices.filter((d) => d.state === "OFFLINE");
  return [`Face ID kunlik hisobot, ${date}`, `Terminallar: ${devices.length - off.length}/${devices.length} ishlayapti`,
    ...off.map((d) => `  o'chiq: ${d.name}`), daySummary(day, "").trim()].join("\n");
}
