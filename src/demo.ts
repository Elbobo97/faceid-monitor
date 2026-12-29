// Demo: haqiqiy qurilmasiz, xotirada soxta terminallar va 24 xodim bilan, oxirgi 3 haftalik o'tishlar bilan ishlaydi.
// npm run demo, keyin http://localhost:8090/ (login: admin, parol: demo)
// Boshqa rollar: rahbar / demo1234 (bitta bo'lim boshlig'i), kadrlar / demo1234, xodim / demo1234.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MockAdapter } from "./adapters/mock.ts";
import { toStored } from "./admin/devices.ts";
import { _setKey } from "./admin/secrets.ts";
import { SettingsNotifier } from "./admin/settings.ts";
import { Admin, hashPassword } from "./admin/store.ts";
import { shiftDate } from "./journal.ts";
import { Monitor } from "./monitor.ts";
import { TelegramBot } from "./telegram/bot.ts";
import { MemoryRepo } from "./repo/memory.ts";
import { localDate, localDayRange, weekday } from "./time.ts";
import type { DeviceConfig, PersonInfo } from "./types.ts";
import { createWebServer } from "./web/server.ts";

const port = Number(process.env.WEB_PORT ?? 8090);
const cfgs: DeviceConfig[] = [
  { code: "FT-KPP-1", name: "Asosiy kirish", location: "Bosh bino, 1-qavat", adapter: "mock", host: "192.0.2.51", direction: "IN" },
  { code: "FT-KPP-2", name: "Asosiy chiqish", location: "Bosh bino, 1-qavat", adapter: "mock", host: "192.0.2.52", direction: "OUT" },
  { code: "FT-HOV-1", name: "Hovli darvozasi", location: "Xo'jalik hovlisi", adapter: "mock", host: "192.0.2.53", direction: "BOTH", inReaderNo: 1 },
  { code: "FT-YOT-1", name: "1-yotoqxona", location: "Yotoqxona kirishi", adapter: "mock", host: "192.0.2.61", direction: "BOTH", inReaderNo: 1, attendance: false },
];
const adapters = new Map(cfgs.map((c) => [c.code, new MockAdapter(c)]));
const [kin, kout, hov, yot] = cfgs.map((c) => adapters.get(c.code)!);

// Soxta xodimlar. Bo'limlar ataylab umumiy: har qanday tashkilot yoki o'quv yurtiga mos.
const DEPTS = [
  { id: "rah", name: "Rahbariyat" },
  { id: "bux", name: "Buxgalteriya" },
  { id: "kad", name: "Kadrlar bo'limi" },
  { id: "oqu", name: "O'quv bo'limi" },
  { id: "xoj", name: "Xo'jalik bo'limi" },
  { id: "qor", name: "Qo'riqlash xizmati" },
];
type Demo = PersonInfo & { dept: string; pos: string; habit: "aniq" | "kech" | "erta" | "tartibsiz" | "qorovul"; shift?: string };
const PEOPLE: Demo[] = [
  { employeeNo: "1001", name: "Karimov Aziz", dept: "rah", pos: "Direktor", habit: "aniq" },
  { employeeNo: "1002", name: "Rahimova Dilnoza", dept: "rah", pos: "Direktor o'rinbosari", habit: "aniq" },
  { employeeNo: "1003", name: "Toshmatov Bekzod", dept: "bux", pos: "Bosh hisobchi", habit: "aniq" },
  { employeeNo: "1004", name: "Yusupova Malika", dept: "bux", pos: "Hisobchi", habit: "kech" },
  { employeeNo: "1005", name: "Ergashev Sardor", dept: "bux", pos: "Kassir", habit: "aniq" },
  { employeeNo: "1006", name: "Qodirova Nilufar", dept: "kad", pos: "Kadrlar bo'limi boshlig'i", habit: "aniq" },
  { employeeNo: "1007", name: "Xolmatov Jasur", dept: "kad", pos: "Inspektor", habit: "erta" },
  { employeeNo: "1008", name: "Abdullayeva Shahnoza", dept: "oqu", pos: "O'quv bo'limi boshlig'i", habit: "aniq" },
  { employeeNo: "1009", name: "Nazarov Otabek", dept: "oqu", pos: "Metodist", habit: "kech" },
  { employeeNo: "1010", name: "Saidova Gulnora", dept: "oqu", pos: "Dispetcher", habit: "aniq" },
  { employeeNo: "1011", name: "Mirzayev Doston", dept: "oqu", pos: "Metodist", habit: "tartibsiz" },
  { employeeNo: "1012", name: "Hasanova Zarina", dept: "oqu", pos: "Kotiba", habit: "aniq" },
  { employeeNo: "1013", name: "Islomov Farrux", dept: "xoj", pos: "Xo'jalik mudiri", habit: "erta" },
  { employeeNo: "1014", name: "Jo'rayev Sherzod", dept: "xoj", pos: "Elektrik", habit: "kech" },
  { employeeNo: "1015", name: "Umarova Feruza", dept: "xoj", pos: "Farrosh", habit: "aniq" },
  { employeeNo: "1016", name: "Rasulov Akmal", dept: "xoj", pos: "Santexnik", habit: "tartibsiz" },
  { employeeNo: "1017", name: "Tursunov Ilhom", dept: "xoj", pos: "Haydovchi", habit: "aniq" },
  { employeeNo: "1018", name: "Azimova Lola", dept: "bux", pos: "Iqtisodchi", habit: "aniq" },
  { employeeNo: "1019", name: "Bakirov Jamshid", dept: "qor", pos: "Qorovul", habit: "qorovul", shift: "tun" },
  { employeeNo: "1021", name: "Sobirova Madina", dept: "kad", pos: "Inspektor", habit: "aniq" },
  { employeeNo: "1022", name: "Ganiyev Ulug'bek", dept: "oqu", pos: "Metodist", habit: "aniq" },
  { employeeNo: "1023", name: "Po'latova Kamola", dept: "oqu", pos: "Laborant", habit: "kech" },
  { employeeNo: "1024", name: "Ahmedov Behruz", dept: "xoj", pos: "Ishchi", habit: "tartibsiz" },
];
kin.people = PEOPLE.map(({ employeeNo, name }) => ({ employeeNo, name }));

// Takrorlanadigan "tasodif": har ishga tushirishda bir xil manzara.
let seed = 20261229;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const jitter = (spread: number) => Math.round((rnd() - 0.5) * 2 * spread);

const now = new Date();
const today = localDate(now);
const leaveRange: [string, string] = [shiftDate(today, -8), shiftDate(today, 3)];
const sickRange: [string, string] = [shiftDate(today, -4), shiftDate(today, -2)];
const inRange = (d: string, r: [string, string]) => r[0] <= d && d <= r[1];

for (let back = 20; back >= 0; back--) {
  const date = shiftDate(today, -back);
  const [d0] = localDayRange(date);
  const at = (min: number) => new Date(d0.getTime() + min * 60_000);
  const wd = weekday(date);
  for (const p of PEOPLE) {
    if ((p.employeeNo === "1012" && inRange(date, leaveRange)) || (p.employeeNo === "1005" && inRange(date, sickRange))) continue;
    if (p.employeeNo === "1024" && back <= 4) continue; // oxirgi kunlarda kelmayapti: "e'tibor kerak" ro'yxatida chiqadi
    const ev = { major: 5, minor: 0x4b, employeeNo: p.employeeNo, name: p.name, readerNo: 1 };
    if (p.habit === "qorovul") {
      if (wd === 7) continue;
      hov.push({ ...ev, time: at(19 * 60 + 50 + jitter(8)), readerNo: 1 });
      hov.push({ ...ev, time: at(24 * 60 + 8 * 60 + 5 + jitter(6)), readerNo: 2 });
      continue;
    }
    if (wd === 7) continue;
    if (p.habit === "tartibsiz" && rnd() < 0.25) continue;
    if (rnd() < 0.03) continue;
    const startLate = p.habit === "kech" ? 15 + Math.abs(jitter(25)) : p.habit === "tartibsiz" ? jitter(30) : -10 + jitter(9);
    const end = wd === 6 ? 14 * 60 : 18 * 60;
    const leaveEarly = p.habit === "erta" ? -(20 + Math.abs(jitter(30))) : jitter(12) + 8;
    const viaYard = p.dept === "xoj" && rnd() < 0.5;
    if (viaYard) hov.push({ ...ev, time: at(9 * 60 + startLate), readerNo: 1 });
    else kin.push({ ...ev, time: at(9 * 60 + startLate) });
    if (p.habit !== "aniq" && rnd() < 0.08) continue; // chiqishda terminaldan o'tmagan
    if (rnd() < 0.3) { kout.push({ ...ev, time: at(13 * 60 + jitter(10)) }); kin.push({ ...ev, time: at(13 * 60 + 40 + jitter(10)) }); }
    if (viaYard) hov.push({ ...ev, time: at(end + leaveEarly), readerNo: 2 });
    else kout.push({ ...ev, time: at(end + leaveEarly) });
  }
  if (rnd() < 0.6) kin.push({ time: at(9 * 60 + jitter(40)), major: 5, minor: 0x4c, readerNo: 1 }); // tanilmagan yuz
}
for (const a of [kin, kout, hov]) a.events = a.events.filter((e) => e.time <= now);
yot.push({ time: new Date(now.getTime() - 3 * 3600_000), major: 5, minor: 0x4b, employeeNo: "1008", name: "Abdullayeva Shahnoza", readerNo: 2 });

// Demo xotirada ishlaydi. Faqat Sozlamalar va Telegram bog'lanishlari qayta ishga tushganda ham saqlansin: data/demo-sozlamalar.json
const SETTINGS_FILE = "./data/demo-sozlamalar.json";
const PERSIST = ["settings", "botLinks", "botCodes", "botInfo"];
class DemoRepo extends MemoryRepo {
  async putDoc(key: string, value: unknown) {
    await super.putDoc(key, value);
    if (PERSIST.includes(key)) {
      mkdirSync("./data", { recursive: true });
      const all = existsSync(SETTINGS_FILE) ? JSON.parse(readFileSync(SETTINGS_FILE, "utf8")) : {};
      writeFileSync(SETTINGS_FILE, JSON.stringify({ ...all, [key]: value }), { mode: 0o600 });
    }
  }
}
const repo = new DemoRepo();
if (existsSync(SETTINGS_FILE)) {
  const saved = JSON.parse(readFileSync(SETTINGS_FILE, "utf8"));
  // Eski shakl: faqat sozlamalarning o'zi saqlangan.
  const docs = PERSIST.some((k) => k in saved) ? saved : { settings: saved };
  for (const [k, v] of Object.entries(docs)) await repo.putDoc(k, v);
}
await repo.syncDevices(cfgs);
const grace = 10;
const workDays = new Set([1, 2, 3, 4, 5, 6]);
const admin = new Admin(repo, { workStartMin: 540, workEndMin: 1080, saturdayEndMin: 840, workDays, graceMin: grace });
_setKey("demo"); // demoda kalit fayli yaratilmasin
await admin.saveStoredDevices(cfgs.map((c) => toStored({ ...c, username: "monitor", password: "demo" })));
await admin.saveDepartments(DEPTS);
await admin.saveShifts([
  { id: "asosiy", name: "Asosiy", startMin: 540, endMin: 1080, saturdayEndMin: 840, daysOff: [7], graceMin: null },
  { id: "tun", name: "Tungi navbatchilik", startMin: 1200, endMin: 480, saturdayEndMin: null, daysOff: [7], graceMin: 15 },
]);
for (const p of PEOPLE) await admin.saveProfile({ employeeNo: p.employeeNo, departmentId: p.dept, position: p.pos, shiftId: p.shift ?? null });
await admin.saveLeaves([
  { id: "l1", employeeNo: "1012", typeId: "tatil", from: leaveRange[0], to: leaveRange[1], note: "Yillik ta'til" },
  { id: "l2", employeeNo: "1005", typeId: "kasallik", from: sickRange[0], to: sickRange[1] },
]);
const nextYear = Number(today.slice(0, 4)) + (today.slice(5) === "01-01" ? 0 : 1);
await admin.saveHolidays([{ date: `${nextYear}-01-01`, name: "Yangi yil" }]);
await admin.saveUsers([
  { login: "rahbar", name: "Abdullayeva Shahnoza", role: "rahbar", departmentIds: ["oqu"], employeeNo: "1008", passHash: hashPassword("demo1234"), active: true },
  { login: "kadrlar", name: "Qodirova Nilufar", role: "kadrlar", departmentIds: [], employeeNo: "1006", passHash: hashPassword("demo1234"), active: true },
  { login: "xodim", name: "Nazarov Otabek", role: "xodim", departmentIds: [], employeeNo: "1009", passHash: hashPassword("demo1234"), active: true },
]);

// Paneldagi Sozlamalar (Telegram) demoda ham ishlaydi.
const notifier = new SettingsNotifier(admin, { orgName: process.env.ORG_NAME ?? "Namuna tashkilot", telegramChatIds: [], dailyReportMin: null });
const monitor = new Monitor(repo, adapters, notifier, {
  offlineAfterFails: 2, backfillDays: 22, workStartMin: 540, lateGraceMin: grace, dailyReportMin: null, syncPersonsHours: 6,
});
await monitor.checkStatusOnce();
await monitor.pullEventsOnce();
await monitor.syncPersonsIfDue(true);

// Ko'rsatish uchun: yotoqxona terminali "o'chib qoladi", 2 daqiqadan keyin qaytadi.
yot.online = false;
setTimeout(() => { yot.online = true; }, 120_000);
setInterval(() => monitor.checkStatusOnce().catch(console.error), 10_000);
// Sozlamalarda bot tokeni bo'lsa, demo ma'lumotlari bilan bot ham ishlaydi.
const bot = new TelegramBot({ repo, admin, env: { orgName: "", telegramChatIds: [], dailyReportMin: null }, builtinLogin: "admin" });
void bot.run().catch(console.error);
setInterval(() => monitor.pullEventsOnce().then(() => bot.notifyPasses()).catch(console.error), 20_000);

createWebServer(repo, {
  port, orgName: process.env.ORG_NAME ?? "Namuna tashkilot", user: "admin", password: process.env.WEB_PASSWORD ?? "demo",
  workStartMin: 540, workEndMin: 1080, workDays, lateGraceMin: grace,
}).listen(port, () => {
  console.log(`Demo panel: http://localhost:${port}/  (login: admin, parol: ${process.env.WEB_PASSWORD ?? "demo"})`);
  console.log("Boshqa rollar: rahbar / demo1234 (O'quv bo'limi boshlig'i), kadrlar / demo1234, xodim / demo1234");
  console.log("Yotoqxona terminali 2 daqiqa o'chiq turadi, keyin qaytadi: xabarlar shu oynada chiqadi.");
});
