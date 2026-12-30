// Boshqaruv ma'lumotlarini o'qish va yozish. Har bir to'plam bitta JSON hujjat (faceid_doc) sifatida saqlanadi:
// ular kichik (yuzlab yozuv), shuning uchun har so'rovda o'qish yetarli tez.

import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { Repo } from "../repo/types.ts";
import { weekday } from "../time.ts";
import type { DeviceConfig, PersonRow } from "../types.ts";
import { DEFAULT_ROLE_PERMS, type RolePerms } from "./perms.ts";
import type { AuditEntry, Department, Holiday, Leave, LeaveType, Profile, Shift, User } from "./types.ts";

export interface AdminDefaults {
  workStartMin: number;
  workEndMin: number;
  saturdayEndMin?: number | null;
  workDays: Set<number>;
  graceMin: number;
}

/** Davomat hisobida ishlatiladigan xodim: terminal ma'lumoti + qo'lda yozilgan karta. */
export interface Person {
  employeeNo: string;
  name: string;
  departmentId: string | null;
  department: string | null;
  position: string;
  shiftId: string | null;
  /** Terminallarda bor (yoki qo'lda qo'shilgan). */
  onTerminal: boolean;
  manual: boolean;
  dismissed: boolean;
  noTracking: boolean;
  /** Davomat yuritiladi: ishlaydi, bo'shamagan, terminalda bor. */
  tracked: boolean;
}

export interface DaySchedule {
  workday: boolean;
  /** Ish kuni bo'lmasa sababi. */
  offReason?: "dam" | "bayram";
  holiday?: string;
  shift: Shift;
  /** Sutka boshidan daqiqalarda. Tungi smenada endMin 1440 dan katta bo'ladi. */
  startMin: number;
  endMin: number;
  graceMin: number;
}

export const DEFAULT_SHIFT_ID = "asosiy";

/** Bazada saqlanadigan qurilma: parol shifrlangan. */
export type StoredDevice = Omit<DeviceConfig, "password"> & { passwordEnc?: string | null };

/** Paneldan o'zgartiriladigan sozlamalar. Bo'sh qiymat: .env dagisi olinadi. */
export interface Settings {
  orgName?: string | null;
  telegramTokenEnc?: string | null;
  telegramChatIds?: string[] | null;
  /** "18:30"; "" - yuborilmaydi; null/yo'q - .env dagisi. */
  dailyReportTime?: string | null;
  /** Interfeys tili: "ru" yoki yo'q (o'zbekcha). */
  lang?: string | null;
  /** true: dastur muallifining servis kodi bilan kirishi o'chirilgan (odatda yoqiq). */
  serviceAccessOff?: boolean | null;
}

const DEFAULT_LEAVE_TYPES: LeaveType[] = [
  { id: "tatil", name: "Mehnat ta'tili", paid: true },
  { id: "kasallik", name: "Kasallik varaqasi", paid: true },
  { id: "safar", name: "Xizmat safari", paid: true },
  { id: "ozhisob", name: "O'z hisobidan ta'til", paid: false },
];

export const newId = () => randomUUID().replace(/-/g, "").slice(0, 10);

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${scryptSync(pw, salt, 32).toString("hex")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const a = scryptSync(pw, Buffer.from(salt, "hex"), 32), b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export class Admin {
  constructor(readonly repo: Repo, readonly defaults: AdminDefaults) {}

  private async list<T>(key: string, fallback: T[] = []): Promise<T[]> {
    return (await this.repo.getDoc<T[]>(key)) ?? fallback;
  }

  departments() { return this.list<Department>("departments"); }
  saveDepartments(v: Department[]) { return this.repo.putDoc("departments", v); }

  /** Birinchi smena doim "Asosiy" (.env dagi WORK_START/WORK_END/WORK_DAYS dan), o'chirib bo'lmaydi. */
  async shifts(): Promise<Shift[]> {
    const saved = await this.list<Shift>("shifts");
    const d = this.defaults;
    const base: Shift = {
      id: DEFAULT_SHIFT_ID, name: "Asosiy", startMin: d.workStartMin, endMin: d.workEndMin,
      saturdayEndMin: d.saturdayEndMin ?? null, daysOff: [1, 2, 3, 4, 5, 6, 7].filter((x) => !d.workDays.has(x)), graceMin: null,
    };
    const own = saved.find((s) => s.id === DEFAULT_SHIFT_ID);
    return [own ?? base, ...saved.filter((s) => s.id !== DEFAULT_SHIFT_ID)];
  }
  saveShifts(v: Shift[]) { return this.repo.putDoc("shifts", v); }

  /** Bo'lim bo'yicha smena: { departmentId: shiftId }. Xodimning o'z smenasi ustun turadi. */
  async deptShifts(): Promise<Record<string, string>> { return (await this.repo.getDoc<Record<string, string>>("deptShifts")) ?? {}; }
  saveDeptShifts(v: Record<string, string>) { return this.repo.putDoc("deptShifts", v); }

  leaveTypes() { return this.list<LeaveType>("leaveTypes", DEFAULT_LEAVE_TYPES); }
  saveLeaveTypes(v: LeaveType[]) { return this.repo.putDoc("leaveTypes", v); }
  leaves() { return this.list<Leave>("leaves"); }
  saveLeaves(v: Leave[]) { return this.repo.putDoc("leaves", v); }
  holidays() { return this.list<Holiday>("holidays"); }
  saveHolidays(v: Holiday[]) { return this.repo.putDoc("holidays", v.sort((a, b) => a.date.localeCompare(b.date))); }

  async profiles(): Promise<Map<string, Profile>> {
    return new Map((await this.list<Profile>("profiles")).map((p) => [p.employeeNo, p]));
  }
  async saveProfile(p: Profile) {
    const all = await this.profiles();
    all.set(p.employeeNo, { ...all.get(p.employeeNo), ...p });
    await this.repo.putDoc("profiles", [...all.values()]);
  }

  users() { return this.list<User>("users"); }
  saveUsers(v: User[]) { return this.repo.putDoc("users", v); }

  async rolePerms(): Promise<RolePerms> {
    return { ...DEFAULT_ROLE_PERMS, ...((await this.repo.getDoc<Partial<RolePerms>>("rolePerms")) ?? {}) };
  }
  saveRolePerms(v: RolePerms) { return this.repo.putDoc("rolePerms", v); }

  async settings(): Promise<Settings> { return (await this.repo.getDoc<Settings>("settings")) ?? {}; }
  saveSettings(v: Settings) { return this.repo.putDoc("settings", v); }

  /** null: qurilmalar hali bazaga ko'chirilmagan (devices.json dan olinadi). */
  storedDevices() { return this.repo.getDoc<StoredDevice[]>("devices"); }
  saveStoredDevices(v: StoredDevice[]) { return this.repo.putDoc("devices", v); }

  /** Sessiya cookie'lari uchun maxfiy kalit. Bir marta yaratiladi va bazada saqlanadi (qayta ishga tushganda ham amal qiladi). */
  async secret(): Promise<string> {
    const s = await this.repo.getDoc<string>("sessionSecret");
    if (s) return s;
    const n = randomBytes(32).toString("hex");
    await this.repo.putDoc("sessionSecret", n);
    return n;
  }

  /** O'rnatishning qisqa nomi (servis so'rov kodida). Bir marta yaratiladi, baza bilan birga ko'chadi. */
  async installId(): Promise<string> {
    const s = await this.repo.getDoc<string>("installId");
    if (s) return s;
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const n = [...randomBytes(8)].map((x) => alphabet[x % alphabet.length]).join("");
    await this.repo.putDoc("installId", n);
    return n;
  }

  /** Terminallardagi xodimlar + qo'lda qo'shilganlar, kartadagi bo'lim va smena bilan. */
  async people(): Promise<Person[]> {
    const [rows, profiles, depts] = await Promise.all([this.repo.listPersons(), this.profiles(), this.departments()]);
    const deptName = new Map(depts.map((d) => [d.id, d.name]));
    const byNo = new Map<string, PersonRow & { manual?: boolean }>(rows.map((r) => [r.employeeNo, r]));
    for (const p of profiles.values()) {
      if (!byNo.has(p.employeeNo) && p.name) byNo.set(p.employeeNo, { employeeNo: p.employeeNo, name: p.name, department: null, active: true, manual: true });
    }
    return [...byNo.values()].map((r) => {
      const p = profiles.get(r.employeeNo);
      const departmentId = p?.departmentId ?? null;
      const dismissed = !!p?.dismissed, noTracking = !!p?.noTracking;
      return {
        employeeNo: r.employeeNo,
        name: p?.name || r.name || `ID ${r.employeeNo}`,
        departmentId,
        // Bo'lim kartada tanlanmagan bo'lsa, bazadagi eski matnli bo'lim ko'rsatiladi.
        department: departmentId ? deptName.get(departmentId) ?? null : r.department,
        position: p?.position ?? "",
        shiftId: p?.shiftId ?? null,
        onTerminal: r.active,
        manual: !!r.manual,
        dismissed, noTracking,
        tracked: r.active && !dismissed && !noTracking,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Ma'lumotlarni bir marta o'qib, kun jadvalini tez hisoblaydigan funksiya qaytaradi. */
  async scheduler(): Promise<{ schedule: (p: Person, date: string) => DaySchedule; leaveOn: (employeeNo: string, date: string) => (Leave & { typeName: string; paid: boolean }) | null; holidays: Map<string, string> }> {
    const [shifts, deptShifts, holidays, leaves, types] = await Promise.all([
      this.shifts(), this.deptShifts(), this.holidays(), this.leaves(), this.leaveTypes()]);
    const byId = new Map(shifts.map((s) => [s.id, s]));
    const hol = new Map(holidays.map((h) => [h.date, h.name]));
    const typeById = new Map(types.map((t) => [t.id, t]));
    const leavesBy = new Map<string, Leave[]>();
    for (const l of leaves) (leavesBy.get(l.employeeNo) ?? leavesBy.set(l.employeeNo, []).get(l.employeeNo)!).push(l);
    const fallback = byId.get(DEFAULT_SHIFT_ID)!;
    const grace = this.defaults.graceMin;
    return {
      holidays: hol,
      schedule(p, date) {
        const shift = (p.shiftId && byId.get(p.shiftId)) || (p.departmentId && byId.get(deptShifts[p.departmentId])) || fallback;
        const wd = weekday(date);
        const endBase = wd === 6 && shift.saturdayEndMin != null ? shift.saturdayEndMin : shift.endMin;
        const endMin = endBase <= shift.startMin ? endBase + 1440 : endBase;
        const g = shift.graceMin ?? grace;
        const h = hol.get(date);
        if (h) return { workday: false, offReason: "bayram", holiday: h, shift, startMin: shift.startMin, endMin, graceMin: g };
        if (shift.daysOff.includes(wd)) return { workday: false, offReason: "dam", shift, startMin: shift.startMin, endMin, graceMin: g };
        return { workday: true, shift, startMin: shift.startMin, endMin, graceMin: g };
      },
      leaveOn(employeeNo, date) {
        const l = leavesBy.get(employeeNo)?.find((x) => x.from <= date && date <= x.to);
        if (!l) return null;
        const t = typeById.get(l.typeId);
        return { ...l, typeName: t?.name ?? l.typeId, paid: t?.paid ?? true };
      },
    };
  }

  async log(actor: string, action: string, object: string, detail?: string | null, ip?: string | null) {
    const e: AuditEntry = { at: new Date(), actor, action, object, detail: detail ?? null, ip: ip ?? null };
    await this.repo.appendAudit(e);
  }
}
