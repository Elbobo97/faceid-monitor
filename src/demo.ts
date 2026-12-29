// Demo: haqiqiy qurilmasiz, xotirada 3 ta soxta terminal va 8 xodim bilan ishlaydi.
// npm run demo, keyin http://localhost:8090/ (login: admin, parol: demo)

import { DEMO_PEOPLE, MockAdapter } from "./adapters/mock.ts";
import { ConsoleNotifier } from "./notify.ts";
import { MemoryRepo } from "./repo/memory.ts";
import { Monitor } from "./monitor.ts";
import { localDate, localDayRange, localMinutesOfDay } from "./time.ts";
import type { DeviceConfig } from "./types.ts";
import { createWebServer } from "./web/server.ts";

const port = Number(process.env.WEB_PORT ?? 8090);
const cfgs: DeviceConfig[] = [
  { code: "FT-KPP-1", name: "Asosiy kirish KPP", location: "Bosh bino, 1-qavat", adapter: "mock", host: "192.0.2.51", direction: "IN" },
  { code: "FT-KPP-2", name: "Asosiy chiqish KPP", location: "Bosh bino, 1-qavat", adapter: "mock", host: "192.0.2.52", direction: "OUT" },
  { code: "FT-YOT-1", name: "1-yotoqxona", location: "Yotoqxona kirishi", adapter: "mock", host: "192.0.2.61", direction: "BOTH", inReaderNo: 1, attendance: false },
];
const adapters = new Map(cfgs.map((c) => [c.code, new MockAdapter(c)]));
const [kin, kout, yot] = cfgs.map((c) => adapters.get(c.code)!);
kin.people = DEMO_PEOPLE;

// Soxta o'tishlar: ko'pchilik 08:30-09:30 orasida keladi, 17:00 dan keyin ketadi.
// Hozir soat 19:10 dan oldin bo'lsa, kechagi kun olinadi (kelajakdagi o'tish bo'lmasin).
const nowD = new Date();
const demoDate = localMinutesOfDay(nowD) >= 19 * 60 + 10 ? localDate(nowD) : localDate(new Date(nowD.getTime() - 86_400_000));
const [dayStart] = localDayRange(demoDate);
const at = (h: number, m: number) => new Date(dayStart.getTime() + (h * 60 + m) * 60_000);
const plan: [number, number, number, number, number][] = [ // index, kirish soat/daq, chiqish soat/daq
  [0, 8, 41, 17, 12], [1, 8, 55, 18, 3], [2, 9, 23, 17, 40], [3, 8, 32, 0, 0], [4, 9, 4, 16, 58], [6, 10, 12, 0, 0],
];
for (const [i, ih, im, oh, om] of plan) {
  const p = DEMO_PEOPLE[i];
  kin.push({ time: at(ih, im), major: 5, minor: 0x4b, employeeNo: p.employeeNo, name: p.name, readerNo: 1 });
  if (oh) kout.push({ time: at(oh, om), major: 5, minor: 0x4b, employeeNo: p.employeeNo, name: p.name, readerNo: 1 });
}
kin.push({ time: at(9, 17), major: 5, minor: 0x4c, readerNo: 1 });
kin.push({ time: at(9, 18), major: 5, minor: 0x4c, readerNo: 1 });
yot.push({ time: at(7, 50), major: 5, minor: 0x4b, employeeNo: "1008", name: "Abdullayeva Shahnoza", readerNo: 2 });
yot.push({ time: at(19, 5), major: 5, minor: 0x4b, employeeNo: "1008", name: "Abdullayeva Shahnoza", readerNo: 1 });

const repo = new MemoryRepo();
await repo.syncDevices(cfgs);
const notifier = new ConsoleNotifier();
const monitor = new Monitor(repo, adapters, notifier, {
  offlineAfterFails: 2, backfillDays: 1, workStartMin: 9 * 60, lateGraceMin: 10, dailyReportMin: null, syncPersonsHours: 6,
});
await monitor.checkStatusOnce();
await monitor.pullEventsOnce();
await monitor.syncPersonsIfDue(true);

// Ko'rsatish uchun: yotoqxona terminali "o'chib qoladi", 2 daqiqadan keyin qaytadi.
yot.online = false;
setTimeout(() => { yot.online = true; }, 120_000);
setInterval(() => monitor.checkStatusOnce().catch(console.error), 10_000);
setInterval(() => monitor.pullEventsOnce().catch(console.error), 20_000);

createWebServer(repo, { port, orgName: process.env.ORG_NAME ?? "Namuna tashkilot", user: "admin", password: process.env.WEB_PASSWORD ?? "demo", workStartMin: 540, lateGraceMin: 10 })
  .listen(port, () => {
    console.log(`Demo panel: http://localhost:${port}/  (login: admin, parol: ${process.env.WEB_PASSWORD ?? "demo"})`);
    console.log(`Demo davomati: http://localhost:${port}/davomat?sana=${demoDate}`);
    console.log("Yotoqxona terminali 2 daqiqa o'chiq turadi, keyin qaytadi: xabarlar shu oynada chiqadi.");
  });
