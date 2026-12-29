// Telegram bot: xodimlar va rahbarlar davomatni bot orqali oladi.
//
// Ulanish: panelda (xodim kartasi yoki "Telegram'ni ulash" sahifasi) bir martalik kod olinadi,
// botga /start KOD yuboriladi. Shundan keyin bot shu chatni xodim yoki panel foydalanuvchisiga bog'laydi.
// Ulanmagan chatga bot hech qanday ma'lumot bermaydi.
//
// Buyruqlar:
//   hamma ulanganlar:  /men (bugun va oxirgi 7 kun), /oy (shu oy yig'indisi), /xabarlar (kirdi-chiqdi xabari yoq/o'chir), /uzish
//   davomatni ko'rish huquqi borlar (rahbar, kadrlar ...): /bugun, /kelmadi, /kech, /ichkarida
// Bot faqat Telegram'dan so'rov oladi (long polling), tashqaridan port ochish kerak emas.

import { randomInt } from "node:crypto";
import { permsOf } from "../admin/perms.ts";
import { effectiveSettings, type EnvSettings } from "../admin/settings.ts";
import type { Admin } from "../admin/store.ts";
import { buildJournal, dateRange, personTotals, shiftDate, STATUS_NAMES, type DayJournal } from "../journal.ts";
import type { Repo } from "../repo/types.ts";
import { humanDuration, localDate, localTime } from "../time.ts";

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
    const updates = await this.call<any[]>("getUpdates", { offset: this.offset, timeout: waitSec, allowed_updates: ["message"] }, (waitSec + 10) * 1000);
    for (const u of updates) {
      this.offset = u.update_id + 1;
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

  private menu(a: { journal: boolean; employeeNo: string | null }): string[][] {
    const rows: string[][] = [];
    if (a.employeeNo) rows.push(["/men", "/oy", "/xabarlar"]);
    if (a.journal) rows.push(["/bugun", "/kelmadi", "/kech", "/ichkarida"]);
    rows.push(["/yordam"]);
    return rows;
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
    switch (cmd) {
      case "/start": case "/yordam": case "/help":
        return this.send(chatId, this.help(a), this.menu(a));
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
    const l = ["Buyruqlar:"];
    if (a.employeeNo) l.push("/men - bugungi va oxirgi 7 kunlik davomatim", "/oy - shu oy yig'indisi", "/xabarlar - kirdi-chiqdi xabarini yoqish yoki o'chirish");
    if (a.journal) l.push("/bugun - bugungi umumiy holat", "/kelmadi - hali kelmaganlar", "/kech - kech kelganlar", "/ichkarida - hozir ichkaridagilar");
    l.push("/uzish - botni uzish");
    return l.join("\n");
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
