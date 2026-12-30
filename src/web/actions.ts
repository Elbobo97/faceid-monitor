// Paneldagi o'zgartiruvchi amallar (POST). Har biri ruxsatni tekshiradi, audit jurnaliga yozadi
// va qayerga qaytishni (xabar bilan) aytadi.

import { toConfig, toStored, validateDevice, type DeviceInput } from "../admin/devices.ts";
import { ALL_PERMS, type RolePerms } from "../admin/perms.ts";
import { encrypt } from "../admin/secrets.ts";
import { effectiveSettings } from "../admin/settings.ts";
import { DEFAULT_SHIFT_ID, hashPassword, newId, verifyPassword } from "../admin/store.ts";
import { makeAdapters } from "../build.ts";
import { TelegramNotifier } from "../notify.ts";
import { botLinks, newBotCode, saveBotLinks } from "../telegram/bot.ts";
import type { Direction } from "../types.ts";
import { ROLE_NAMES, type Role, type Shift, type User } from "../admin/types.ts";
import { parseHHMM } from "../time.ts";
import { can } from "./auth.ts";
import type { Ctx } from "./pages.ts";

export class Forbidden extends Error {}

const back = (path: string, ok: boolean, text: string) => {
  const [p, q = ""] = path.split("?");
  const s = new URLSearchParams(q);
  s.set(ok ? "xabar" : "xato", text);
  return `${p}?${s}`;
};

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
const clean = (s: string | null, max = 120) => (s ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const ROLES: Role[] = ["admin", "kadrlar", "rahbar", "kuzatuvchi", "xodim"];

export async function handlePost(c: Ctx, path: string, f: URLSearchParams, ip: string): Promise<string> {
  const a = c.admin;
  const log = (action: string, object: string, detail?: string) => a.log(c.user.login, action, object, detail, ip);
  const need = (ok: boolean) => { if (!ok) throw new Forbidden(); };
  // Formada yashirin "amal" va bosilgan tugmaning "amal" i bo'lishi mumkin: tugma keyin keladi, o'shanisi ustun.
  const amal = f.getAll("amal").at(-1) ?? "";

  switch (path) {
    case "/parolim": {
      if (c.user.builtin) return back("/", false, "Bu hisobning paroli .env faylida");
      const users = await a.users();
      const u = users.find((x) => x.login === c.user.login);
      if (!u) return back("/parolim", false, "Foydalanuvchi topilmadi");
      const yangi = f.get("yangi") ?? "";
      if (!verifyPassword(f.get("eski") ?? "", u.passHash)) {
        await log("Parolni almashtirish rad etildi", u.login, "hozirgi parol noto'g'ri");
        return back("/parolim", false, "Hozirgi parol noto'g'ri");
      }
      if (yangi.length < 8) return back("/parolim", false, "Yangi parol kamida 8 belgi");
      if (yangi !== (f.get("takror") ?? "")) return back("/parolim", false, "Yangi parol va takrori bir xil emas");
      if (yangi === f.get("eski")) return back("/parolim", false, "Yangi parol eskisidan farq qilsin");
      u.passHash = hashPassword(yangi);
      delete u.mustChange;
      await a.saveUsers(users);
      await log("Parol almashtirildi", u.login, "o'zi");
      return back("/", true, "Parol almashtirildi");
    }

    case "/bolim": {
      need(can.editPeople(c.user));
      const list = await a.departments();
      const nom = clean(f.get("nom"), 120);
      if (amal === "qosh") {
        if (!nom) return back("/xodimlar", false, "Bo'lim nomi bo'sh");
        if (list.some((d) => d.name.toLowerCase() === nom.toLowerCase())) return back("/xodimlar", false, "Bunday bo'lim bor");
        const d = { id: newId(), name: nom };
        await a.saveDepartments([...list, d].sort((x, y) => x.name.localeCompare(y.name)));
        await log("Bo'lim qo'shildi", nom);
        return back("/xodimlar", true, `"${nom}" bo'limi qo'shildi`);
      }
      const d = list.find((x) => x.id === f.get("id"));
      if (!d) return back("/xodimlar", false, "Bo'lim topilmadi");
      if (amal === "nom" && nom) {
        await log("Bo'lim nomi o'zgardi", d.name, `→ ${nom}`);
        d.name = nom;
        await a.saveDepartments(list);
        return back("/xodimlar", true, "Saqlandi");
      }
      if (amal === "ochir") {
        await a.saveDepartments(list.filter((x) => x.id !== d.id));
        const ds = await a.deptShifts(); delete ds[d.id]; await a.saveDeptShifts(ds);
        for (const p of (await a.profiles()).values()) if (p.departmentId === d.id) await a.saveProfile({ ...p, departmentId: null });
        await log("Bo'lim o'chirildi", d.name);
        return back("/xodimlar", true, `"${d.name}" o'chirildi`);
      }
      return back("/xodimlar", false, "Noma'lum amal");
    }

    case "/xodim/yangi": {
      need(can.editPeople(c.user));
      const id = clean(f.get("id"), 32), ism = clean(f.get("ism"));
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(id) || !ism) return back("/xodimlar", false, "ID va F.I.Sh to'g'ri kiritilmagan");
      if ((await a.people()).some((p) => p.employeeNo === id)) return back("/xodimlar", false, `ID ${id} allaqachon bor`);
      const dept = f.get("bolim") || null;
      await a.saveProfile({ employeeNo: id, name: ism, departmentId: dept && (await a.departments()).some((d) => d.id === dept) ? dept : null, position: clean(f.get("lavozim")) });
      await log("Xodim qo'shildi", `${ism} (${id})`);
      return back(`/xodim?id=${encodeURIComponent(id)}`, true, "Xodim qo'shildi");
    }

    case "/xodim": {
      need(can.editPeople(c.user));
      const id = f.get("id") ?? "";
      const p = (await a.people()).find((x) => x.employeeNo === id);
      if (!p) return back("/xodimlar", false, "Xodim topilmadi");
      const depts = await a.departments(), shifts = await a.shifts();
      const dept = f.get("bolim") || null, shift = f.get("smena") || null;
      const next = {
        employeeNo: id,
        name: clean(f.get("ism")) || undefined,
        departmentId: dept && depts.some((d) => d.id === dept) ? dept : null,
        position: clean(f.get("lavozim")),
        shiftId: shift && shifts.some((s) => s.id === shift) ? shift : null,
        dismissed: f.get("boshagan") === "1",
        noTracking: f.get("yuritilmaydi") === "1",
      };
      const changes: string[] = [];
      if (next.departmentId !== p.departmentId) changes.push(`bo'lim: ${depts.find((d) => d.id === next.departmentId)?.name ?? "—"}`);
      if (next.position !== p.position) changes.push(`lavozim: ${next.position || "—"}`);
      if (next.shiftId !== p.shiftId) changes.push(`smena: ${shifts.find((s) => s.id === next.shiftId)?.name ?? "bo'lim bo'yicha"}`);
      if (next.dismissed !== p.dismissed) changes.push(next.dismissed ? "ishdan bo'shadi" : "ishga qaytdi");
      if (next.noTracking !== p.noTracking) changes.push(next.noTracking ? "davomat yuritilmaydi" : "davomat yuritiladi");
      if (next.name && next.name !== p.name) changes.push(`ism: ${next.name}`);
      await a.saveProfile(next);
      await log("Xodim kartasi o'zgardi", `${p.name} (${id})`, changes.join("; ") || "o'zgarish yo'q");
      return back(`/xodim?id=${encodeURIComponent(id)}`, true, "Saqlandi");
    }

    case "/smena": {
      need(can.shifts(c.user));
      const list = await a.shifts();
      const id = f.get("id") ?? "";
      if (amal === "ochir") {
        if (id === DEFAULT_SHIFT_ID) return back("/smenalar", false, "Asosiy smenani o'chirib bo'lmaydi");
        const s = list.find((x) => x.id === id);
        if (!s) return back("/smenalar", false, "Smena topilmadi");
        await a.saveShifts(list.filter((x) => x.id !== id));
        const ds = await a.deptShifts();
        for (const k of Object.keys(ds)) if (ds[k] === id) delete ds[k];
        await a.saveDeptShifts(ds);
        for (const p of (await a.profiles()).values()) if (p.shiftId === id) await a.saveProfile({ ...p, shiftId: null });
        await log("Smena o'chirildi", s.name);
        return back("/smenalar", true, `"${s.name}" o'chirildi`);
      }
      let s: Shift;
      try {
        const sat = f.get("shanba")?.trim();
        const grace = f.get("ruxsat")?.trim();
        s = {
          id: id || newId(), name: clean(f.get("nom"), 60),
          startMin: parseHHMM(f.get("boshi") ?? ""), endMin: parseHHMM(f.get("oxiri") ?? ""),
          saturdayEndMin: sat ? parseHHMM(sat) : null,
          daysOff: f.getAll("dam").map(Number).filter((d) => d >= 1 && d <= 7),
          graceMin: grace ? Math.min(180, Math.max(0, Math.round(Number(grace)) || 0)) : null,
        };
      } catch { return back("/smenalar", false, "Vaqt HH:MM ko'rinishida bo'lishi kerak"); }
      if (!s.name) return back("/smenalar", false, "Smena nomi bo'sh");
      if (s.startMin === s.endMin) return back("/smenalar", false, "Boshlanish va tugash bir xil bo'lmasin");
      if (s.daysOff.length === 7) return back("/smenalar", false, "Hafta kunlarining hammasi dam olish bo'lmasin");
      const exists = list.some((x) => x.id === s.id);
      await a.saveShifts(exists ? list.map((x) => (x.id === s.id ? s : x)) : [...list, s]);
      await log(exists ? "Smena o'zgardi" : "Smena yaratildi", s.name,
        `${String(Math.floor(s.startMin / 60)).padStart(2, "0")}:${String(s.startMin % 60).padStart(2, "0")}-${String(Math.floor(s.endMin / 60)).padStart(2, "0")}:${String(s.endMin % 60).padStart(2, "0")}, dam: ${s.daysOff.join(",")}`);
      return back("/smenalar", true, "Saqlandi");
    }

    case "/smena/bolim": {
      need(can.shifts(c.user));
      const dept = (await a.departments()).find((d) => d.id === f.get("bolim"));
      if (!dept) return back("/smenalar", false, "Bo'lim topilmadi");
      const shift = (await a.shifts()).find((s) => s.id === f.get("smena"));
      const ds = await a.deptShifts();
      if (shift && shift.id !== DEFAULT_SHIFT_ID) ds[dept.id] = shift.id; else delete ds[dept.id];
      await a.saveDeptShifts(ds);
      await log("Bo'limga smena biriktirildi", dept.name, shift?.name ?? "Asosiy");
      return back("/smenalar", true, `${dept.name}: ${shift?.name ?? "Asosiy"}`);
    }

    case "/tatil": {
      need(can.leaves(c.user));
      const list = await a.leaves();
      if (amal === "ochir") {
        const l = list.find((x) => x.id === f.get("id"));
        if (!l) return back("/tatillar", false, "Yozuv topilmadi");
        await a.saveLeaves(list.filter((x) => x.id !== l.id));
        await log("Ta'til o'chirildi", `ID ${l.employeeNo}`, `${l.from} — ${l.to}`);
        return back("/tatillar", true, "O'chirildi");
      }
      const emp = f.get("xodim") ?? "", from = f.get("dan") ?? "", to = f.get("gacha") ?? "";
      const p = (await a.people()).find((x) => x.employeeNo === emp);
      const type = (await a.leaveTypes()).find((t) => t.id === f.get("tur"));
      if (!p || !type) return back("/tatillar", false, "Xodim va turni tanlang");
      if (!isDate(from) || !isDate(to) || to < from) return back("/tatillar", false, "Sanalar noto'g'ri");
      if (list.some((l) => l.employeeNo === emp && l.from <= to && from <= l.to)) return back("/tatillar", false, "Bu xodimda shu kunlarga yozuv bor");
      await a.saveLeaves([...list, { id: newId(), employeeNo: emp, typeId: type.id, from, to, note: clean(f.get("izoh"), 200) || undefined }]);
      await log("Ta'til qo'shildi", `${p.name} (${emp})`, `${type.name}: ${from} — ${to}`);
      return back("/tatillar", true, `${p.name}: ${type.name} qo'shildi`);
    }

    case "/tatil/tur": {
      need(can.leaves(c.user));
      const list = await a.leaveTypes();
      if (amal === "ochir") {
        const t = list.find((x) => x.id === f.get("id"));
        if (!t) return back("/tatillar", false, "Tur topilmadi");
        if ((await a.leaves()).some((l) => l.typeId === t.id)) return back("/tatillar", false, "Bu turdagi yozuvlar bor, avval ularni o'chiring");
        await a.saveLeaveTypes(list.filter((x) => x.id !== t.id));
        await log("Ta'til turi o'chirildi", t.name);
        return back("/tatillar", true, "O'chirildi");
      }
      const nom = clean(f.get("nom"), 60);
      if (!nom) return back("/tatillar", false, "Nomi bo'sh");
      await a.saveLeaveTypes([...list, { id: newId(), name: nom, paid: f.get("haq") === "1" }]);
      await log("Ta'til turi qo'shildi", nom);
      return back("/tatillar", true, "Qo'shildi");
    }

    case "/bayram": {
      need(can.leaves(c.user));
      const list = await a.holidays();
      const date = f.get("sana") ?? "";
      if (!isDate(date)) return back("/tatillar", false, "Sana noto'g'ri");
      if (amal === "ochir") {
        await a.saveHolidays(list.filter((h) => h.date !== date));
        await log("Bayram o'chirildi", date);
        return back("/tatillar", true, "O'chirildi");
      }
      const nom = clean(f.get("nom"), 80);
      if (!nom) return back("/tatillar", false, "Nomi bo'sh");
      await a.saveHolidays([...list.filter((h) => h.date !== date), { date, name: nom }]);
      await log("Bayram qo'shildi", date, nom);
      return back("/tatillar", true, `${date}: ${nom}`);
    }

    case "/foydalanuvchi": {
      need(can.users(c.user));
      const users = await a.users();
      const login = clean(f.get("login"), 32);
      const role = f.get("rol") as Role;
      const deptIds = f.getAll("bolim").filter(Boolean);
      const emp = clean(f.get("xodim"), 32) || null;
      const pw = f.get("parol") ?? "";
      if (amal === "yangi") {
        if (!/^[a-zA-Z0-9._-]{3,32}$/.test(login)) return back("/foydalanuvchilar", false, "Login 3-32 belgi: harf, raqam, . _ -");
        if (login === c.o.user || users.some((u) => u.login === login)) return back("/foydalanuvchilar", false, "Bu login band");
        if (!ROLES.includes(role)) return back("/foydalanuvchilar", false, "Rolni tanlang");
        if (pw.length < 8) return back("/foydalanuvchilar", false, "Parol kamida 8 belgi");
        if (role === "rahbar" && !deptIds.length) return back("/foydalanuvchilar", false, "Bo'lim boshlig'iga kamida bitta bo'lim belgilang");
        if (role === "xodim" && !emp) return back("/foydalanuvchilar", false, "Xodim roli uchun xodim ID kerak");
        const u: User = { login, name: clean(f.get("ism"), 80) || login, role, departmentIds: deptIds, employeeNo: emp, passHash: hashPassword(pw), active: true };
        await a.saveUsers([...users, u]);
        await log("Foydalanuvchi yaratildi", login, ROLE_NAMES[role]);
        return back("/foydalanuvchilar", true, `${login} yaratildi`);
      }
      const u = users.find((x) => x.login === login);
      if (!u) return back("/foydalanuvchilar", false, "Foydalanuvchi topilmadi");
      if (amal === "ochir" || amal === "yoq") {
        u.active = amal === "yoq";
        await a.saveUsers(users);
        await log(u.active ? "Foydalanuvchi yoqildi" : "Foydalanuvchi faolsizlantirildi", login);
        return back("/foydalanuvchilar", true, "Saqlandi");
      }
      if (!ROLES.includes(role)) return back("/foydalanuvchilar", false, "Rolni tanlang");
      if (role === "rahbar" && !deptIds.length) return back("/foydalanuvchilar", false, "Bo'lim boshlig'iga kamida bitta bo'lim belgilang");
      if (pw && pw.length < 8) return back("/foydalanuvchilar", false, "Parol kamida 8 belgi");
      const changes: string[] = [];
      if (u.role !== role) changes.push(`rol: ${ROLE_NAMES[role]}`);
      if (pw) changes.push("parol almashtirildi");
      Object.assign(u, { name: clean(f.get("ism"), 80) || u.name, role, departmentIds: deptIds, employeeNo: emp });
      if (pw) u.passHash = hashPassword(pw);
      await a.saveUsers(users);
      await log("Foydalanuvchi o'zgardi", login, changes.join("; ") || undefined);
      return back("/foydalanuvchilar", true, "Saqlandi");
    }

    case "/ruxsatlar": {
      need(can.users(c.user));
      const before = await a.rolePerms();
      const next = {} as RolePerms;
      const changes: string[] = [];
      for (const role of Object.keys(before) as (keyof RolePerms)[]) {
        const picked = new Set(f.getAll(`p.${role}`));
        next[role] = ALL_PERMS.filter((p) => picked.has(p));
        const added = next[role].filter((p) => !before[role].includes(p)), removed = before[role].filter((p) => !next[role].includes(p));
        if (added.length || removed.length) changes.push(`${ROLE_NAMES[role]}: ${[...added.map((x) => "+" + x), ...removed.map((x) => "-" + x)].join(" ")}`);
      }
      await a.saveRolePerms(next);
      await log("Ruxsatlar o'zgardi", "rollar", changes.join("; ") || "o'zgarish yo'q");
      return back("/ruxsatlar", true, changes.length ? "Saqlandi. Foydalanuvchilar keyingi sahifa ochilishida yangi ruxsat bilan ishlaydi." : "O'zgarish yo'q");
    }

    case "/qurilma": {
      need(can.editDevices(c.user));
      const list = (await a.storedDevices()) ?? [];
      const orig = f.get("asl") ?? "";
      const cur = list.find((d) => d.code === orig);
      if (amal === "ochir") {
        if (!cur) return back("/qurilmalar", false, "Qurilma topilmadi");
        const rest = list.filter((d) => d.code !== orig);
        await a.saveStoredDevices(rest);
        await c.repo.syncDevices(rest.map(toConfig));
        await log("Qurilma ro'yxatdan olib tashlandi", `${cur.name} (${cur.code})`, `${cur.host}; tarixi saqlanadi`);
        return back("/qurilmalar", true, `${cur.name} ro'yxatdan olib tashlandi. O'tishlar tarixi saqlanadi.`);
      }
      const input: DeviceInput = {
        code: clean(f.get("kod"), 32), name: clean(f.get("nom"), 80), location: clean(f.get("joy"), 120),
        host: clean(f.get("host"), 253), port: Number(f.get("port") || 80), https: f.get("https") === "1",
        username: clean(f.get("login"), 64) || "admin", password: f.get("parol") || null,
        direction: (f.get("yonalish") ?? "") as Direction, inReaderNo: Number(f.get("oquvchi") || 1),
        attendance: f.get("davomat") === "1", enabled: f.get("faol") === "1",
      };
      const back2 = cur ? `/qurilma?kod=${encodeURIComponent(cur.code)}` : "/qurilma";
      const err = validateDevice(input, list.filter((d) => d.code !== orig));
      if (err) return back(back2, false, err);
      if (!cur && !input.password) return back(back2, false, "Yangi qurilma uchun parol kiriting");
      const cfg = { ...input, adapter: cur?.adapter ?? "hikvision" as const, location: input.location || undefined,
        password: input.password ?? (cur ? toConfig(cur).password : "") };
      if (amal === "tekshir") {
        const ad = makeAdapters([cfg]).get(cfg.code)!;
        const st = await ad.getStatus();
        await log("Qurilma ulanishi tekshirildi", `${cfg.name} (${cfg.host})`, st.online ? (st.error ?? "tarmoqda") : (st.error ?? "javob yo'q"));
        const ok = st.online && !st.error;
        const text = ok ? `Ulandi: ${st.info?.model ?? "model noma'lum"}${st.info?.firmwareVersion ? " " + st.info.firmwareVersion : ""}, ${st.latencyMs ?? "?"} ms. Saqlash uchun "Saqlash" ni bosing.`
          : st.online ? `Terminal tarmoqda, lekin: ${st.error}` : `Javob yo'q: ${st.error ?? "tarmoq yopiq yoki IP noto'g'ri"}`;
        return back(back2, ok, text);
      }
      const stored = toStored(cfg);
      const next = cur ? list.map((d) => (d.code === orig ? stored : d)) : [...list, stored];
      await a.saveStoredDevices(next);
      await c.repo.syncDevices(next.map(toConfig));
      const changes: string[] = [];
      if (cur) {
        for (const k of ["name", "host", "port", "username", "direction", "inReaderNo", "attendance", "enabled", "location", "https"] as const) {
          if ((cur as any)[k] !== (stored as any)[k] && !((cur as any)[k] == null && !(stored as any)[k])) changes.push(`${k}: ${(stored as any)[k] ?? "—"}`);
        }
        if (input.password) changes.push("parol almashtirildi");
      }
      await log(cur ? "Qurilma o'zgardi" : "Qurilma qo'shildi", `${cfg.name} (${cfg.code})`, cur ? changes.join("; ") || "o'zgarish yo'q" : `${cfg.host}:${cfg.port}, ${cfg.direction}`);
      return back(`/qurilma?kod=${encodeURIComponent(cfg.code)}`, true, "Saqlandi. Kuzatuvchi bir daqiqa ichida yangi sozlama bilan ishlaydi.");
    }

    case "/sozlamalar": {
      need(can.settings(c.user));
      const cur = await a.settings();
      if (amal === "sinov") {
        const eff = await effectiveSettings(a, c.env);
        if (!eff.telegramToken || !eff.telegramChatIds.length) return back("/sozlamalar", false, "Telegram tokeni yoki chat ID kiritilmagan");
        const errors = await new TelegramNotifier(eff.telegramToken, eff.telegramChatIds, eff.orgName).trySend(`Sinov xabari: Face ID nazorati panelidan (${c.user.login}).`);
        await log("Telegram sinov xabari", eff.telegramChatIds.join(", "), errors.length ? `xato: ${errors.join("; ")}` : "yetkazildi");
        return errors.length ? back("/sozlamalar", false, `Yuborilmadi. ${errors.join(". ")}`)
          : back("/sozlamalar", true, "Sinov xabari yuborildi. Telegram'da kelganini tekshiring.");
      }
      if (amal === "servis") {
        need(can.users(c.user));
        const off = f.get("servis") !== "1";
        await a.saveSettings({ ...cur, serviceAccessOff: off || null });
        if (!!cur.serviceAccessOff !== off) await log(off ? "Servis kirishi o'chirildi" : "Servis kirishi yoqildi", "tizim");
        return back("/sozlamalar", true, off ? "Servis kirishi o'chirildi" : "Servis kirishi yoqildi");
      }
      const time = (f.get("hisobot") ?? "").trim();
      const mode = f.get("hisobot_rejim") ?? "env";
      if (mode === "vaqt" && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) return back("/sozlamalar", false, "Hisobot vaqti HH:MM ko'rinishida bo'lsin");
      const chats = (f.get("chatlar") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      if (chats.some((x) => !/^-?\d{3,20}$|^@[A-Za-z0-9_]{4,64}$/.test(x))) return back("/sozlamalar", false, "Chat ID raqam (masalan -1001234567890) yoki @kanal nomi bo'lsin");
      const token = (f.get("token") ?? "").trim();
      if (token && !/^\d{5,15}:[A-Za-z0-9_-]{30,64}$/.test(token)) return back("/sozlamalar", false, "Bot tokeni @BotFather bergan ko'rinishda emas");
      const next = {
        orgName: clean(f.get("tashkilot"), 120) || null,
        telegramTokenEnc: f.get("token_ochir") === "1" ? null : token ? encrypt(token) : cur.telegramTokenEnc ?? null,
        telegramChatIds: chats.length ? chats : null,
        dailyReportTime: mode === "vaqt" ? time : mode === "yoq" ? "" : null,
        lang: f.get("til") === "ru" ? "ru" : null,
        serviceAccessOff: cur.serviceAccessOff ?? null,
      };
      await a.saveSettings(next);
      const changes: string[] = [];
      if ((cur.orgName ?? null) !== next.orgName) changes.push(`tashkilot: ${next.orgName ?? ".env dagisi"}`);
      if ((cur.lang ?? null) !== next.lang) changes.push(`til: ${next.lang ?? "uz"}`);
      if (token) changes.push("bot tokeni almashtirildi");
      if (f.get("token_ochir") === "1") changes.push("paneldagi bot tokeni o'chirildi");
      if (JSON.stringify(cur.telegramChatIds ?? null) !== JSON.stringify(next.telegramChatIds)) changes.push(`chatlar: ${chats.join(", ") || ".env dagisi"}`);
      if ((cur.dailyReportTime ?? null) !== next.dailyReportTime) changes.push(`kunlik hisobot: ${next.dailyReportTime === "" ? "yuborilmaydi" : next.dailyReportTime ?? ".env dagisi"}`);
      await log("Sozlamalar o'zgardi", "tizim", changes.join("; ") || "o'zgarish yo'q");
      return back("/sozlamalar", true, "Saqlandi");
    }

    case "/telegram/kod": {
      const emp = f.get("xodim");
      if (emp) {
        need(can.editPeople(c.user));
        const p = (await a.people()).find((x) => x.employeeNo === emp);
        if (!p) return back("/xodimlar", false, "Xodim topilmadi");
        const code = await newBotCode(a, { employeeNo: p.employeeNo, name: p.name });
        await log("Telegram ulash kodi berildi", `${p.name} (${p.employeeNo})`);
        return back(`/xodim?id=${encodeURIComponent(emp)}`, true, `Telegram kodi: ${code.code} (24 soat amal qiladi, bir marta). Xodim botga /start ${code.code} yuborsin.`);
      }
      const code = await newBotCode(a, { login: c.user.login, employeeNo: c.user.employeeNo, name: c.user.name });
      await log("Telegram ulash kodi olindi", c.user.login);
      return `/telegram?kod=${code.code}`;
    }

    case "/telegram/uzish": {
      const chat = Number(f.get("chat"));
      const links = await botLinks(a);
      const l = links.find((x) => x.chatId === chat);
      if (!l) return back("/telegram", false, "Topilmadi");
      need(l.login === c.user.login || can.settings(c.user));
      await saveBotLinks(a, links.filter((x) => x !== l));
      await log("Telegram uzildi", l.name, `chat ${chat}`);
      return back(f.get("qayt") === "sozlama" ? "/sozlamalar" : "/telegram", true, `${l.name}: bot uzildi`);
    }

    case "/holat/zaxira": {
      need(can.settings(c.user));
      const { Health } = await import("../health.ts");
      if (!c.repo.backupTo || !c.o.dbFile) return back("/holat", false, "PostgreSQL ishlatilmoqda: zaxirani pg_dump bilan oling");
      const h = new Health({ repo: c.repo, notifier: { send: async () => {} }, dbFile: c.o.dbFile, backupDir: c.o.backupDir });
      const ok = await h.backupNow();
      await log("Zaxira nusxa olindi", "baza", ok ? "qo'lda" : "xato");
      return back("/holat", ok, ok ? "Zaxira nusxa olindi" : "Zaxira olinmadi, sababi jadvalda");
    }
  }
  throw new Forbidden();
}
