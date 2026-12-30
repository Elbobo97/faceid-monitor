// Panelga kirish: login sahifasi va imzolangan cookie. Eski usul (HTTP Basic) ham ishlaydi:
// boshqa tizimlar /api/... manzillaridan shu bilan ma'lumot oladi.
//
// .env dagi WEB_USER / WEB_PASSWORD doim "admin" rolida kiradi (birinchi kirish va favqulodda holat uchun).
// Qolgan foydalanuvchilar paneldagi "Foydalanuvchilar" sahifasida ochiladi.

import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { verifyPassword, type Admin } from "../admin/store.ts";
import { permsOf, type Perm } from "../admin/perms.ts";
import type { Role, User } from "../admin/types.ts";

export interface SessionUser {
  login: string;
  name: string;
  role: Role;
  departmentIds: string[];
  employeeNo: string | null;
  /** .env dagi foydalanuvchi. */
  builtin: boolean;
  /** Rol bo'yicha ruxsatlar (Ruxsatlar sahifasida sozlanadi). */
  perms: Set<Perm>;
  /** Parol tiklangan: avval yangi parol qo'yilishi kerak. */
  mustChange?: boolean;
  /** Dastur muallifining servis kirishi (servis kodi bilan, 1 soat). */
  service?: boolean;
}

/** Servis kirishining sessiya logini. Oddiy login bo'la olmaydi (@ belgisi taqiqlangan). */
export const SERVICE_LOGIN = "@servis";
export const SERVICE_SESSION_MS = 3600_000;

export const COOKIE = "fid_sess";
const SESSION_MS = 12 * 3600_000;

function safeEq(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const sign = (secret: string, v: string) => createHmac("sha256", secret).update(v).digest("base64url");

export function makeCookie(secret: string, login: string, now: Date, ms = SESSION_MS): string {
  const v = `${Buffer.from(login).toString("base64url")}.${now.getTime() + ms}`;
  return `${v}.${sign(secret, v)}`;
}

function readCookie(req: IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

/** Bir IP dan ko'p xato urinishni sekinlashtirish: 15 daqiqada 8 ta xato - 15 daqiqa kutish. */
export class LoginGuard {
  private fails = new Map<string, number[]>();
  blocked(ip: string, now: number): boolean {
    const l = (this.fails.get(ip) ?? []).filter((t) => now - t < 15 * 60_000);
    this.fails.set(ip, l);
    return l.length >= 8;
  }
  fail(ip: string, now: number) { (this.fails.get(ip) ?? this.fails.set(ip, []).get(ip)!).push(now); }
  ok(ip: string) { this.fails.delete(ip); }
}

export interface AuthConfig { user: string; password: string }

export class Auth {
  constructor(private admin: Admin, private cfg: AuthConfig) {}

  private async session(u: Pick<User, "login" | "name" | "role" | "departmentIds" | "employeeNo" | "mustChange">, builtin: boolean): Promise<SessionUser> {
    return { login: u.login, name: u.name, role: u.role, departmentIds: u.departmentIds ?? [], employeeNo: u.employeeNo ?? null, builtin,
      perms: permsOf(u.role, await this.admin.rolePerms()), mustChange: !!u.mustChange };
  }

  private builtinUser() {
    return this.session({ login: this.cfg.user, name: "Administrator", role: "admin", departmentIds: [], employeeNo: null }, true);
  }

  /** Login va parolni tekshiradi. To'g'ri bo'lsa foydalanuvchini qaytaradi. */
  async check(login: string, password: string): Promise<SessionUser | null> {
    if (this.cfg.password && safeEq(login, this.cfg.user) && safeEq(password, this.cfg.password)) return this.builtinUser();
    const u = (await this.admin.users()).find((x) => x.login === login && x.active);
    if (!u || !verifyPassword(password, u.passHash)) return null;
    return this.session(u, false);
  }

  private async byLogin(login: string): Promise<SessionUser | null> {
    // Servis sessiyasi faqat server o'zi bergan (imzolangan, 1 soatlik) cookie bilan keladi.
    // Tashkilot Sozlamalarda servis kirishini o'chirsa, ochiq servis sessiyalari ham darhol yopiladi.
    if (login === SERVICE_LOGIN) {
      if ((await this.admin.settings()).serviceAccessOff) return null;
      return { ...(await this.session({ login, name: "Servis (dastur muallifi)", role: "admin", departmentIds: [], employeeNo: null }, true)), service: true };
    }
    if (this.cfg.password && login === this.cfg.user) return this.builtinUser();
    const u = (await this.admin.users()).find((x) => x.login === login && x.active);
    return u ? this.session(u, false) : null;
  }

  /** So'rovdagi cookie yoki Basic sarlavhasidan foydalanuvchini aniqlaydi. */
  async fromRequest(req: IncomingMessage, now: Date): Promise<{ user: SessionUser; via: "cookie" | "basic" } | null> {
    const c = readCookie(req, COOKIE);
    if (c) {
      const [l, exp, sig] = c.split(".");
      const v = `${l}.${exp}`;
      if (l && exp && sig && safeEq(sig, sign(await this.admin.secret(), v)) && Number(exp) > now.getTime()) {
        const user = await this.byLogin(Buffer.from(l, "base64url").toString());
        if (user) return { user, via: "cookie" };
      }
    }
    const h = req.headers.authorization ?? "";
    if (h.startsWith("Basic ")) {
      const [u, ...pw] = Buffer.from(h.slice(6), "base64").toString().split(":");
      const user = await this.check(u ?? "", pw.join(":"));
      if (user) return { user, via: "basic" };
    }
    return null;
  }
}

// --- Ruxsatlar ---

const has = (p: Perm) => (u: SessionUser) => u.perms.has(p);

export const can = {
  /** Hamma bo'limlarni ko'radi. */
  seeAll: has("hammabolim"),
  /** Bosh sahifa va davomat jurnali (hammabolim bo'lmasa, faqat o'z bo'limlari). */
  seeJournal: has("jurnal"),
  reports: has("hisobot"),
  export: has("eksport"),
  seePeople: has("xodim.korish"),
  editPeople: has("xodim.ozgartirish"),
  shifts: has("smena"),
  leaves: has("tatil"),
  devices: has("qurilma.korish"),
  editDevices: has("qurilma.ozgartirish"),
  settings: has("sozlama"),
  audit: has("audit"),
  /** Foydalanuvchilar va ruxsatlar: faqat administrator roli (o'zgartirib bo'lmaydi). */
  users: (u: SessionUser) => u.role === "admin",
};

/** Hamma bo'limni ko'rmaydiganlar uchun ko'rinadigan bo'limlar; boshqalar uchun null (cheklovsiz). */
export function scopeOf(u: SessionUser): Set<string> | null {
  return can.seeAll(u) ? null : new Set(u.departmentIds);
}
