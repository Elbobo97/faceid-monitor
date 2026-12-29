// Ishga tushirish: tsx src/main.ts [all|worker|web|check]
//   all    - kuzatuvchi va veb panel bitta jarayonda (odatiy)
//   worker - faqat kuzatuvchi
//   web    - faqat veb panel
//   check  - har bir terminalga bir marta ulanib, natijani chiqaradi (sozlashni tekshirish uchun)

import { existsSync } from "node:fs";
import { makeAdapters, makeNotifier, makeRepo } from "./build.ts";
import { loadConfig, loadDevices } from "./config.ts";
import { Monitor } from "./monitor.ts";
import { localDate, localTime } from "./time.ts";
import { createWebServer } from "./web/server.ts";

// Docker'siz ishga tushganda .env shu yerda o'qiladi. Muhitda bor o'zgaruvchilar ustun turadi.
if (existsSync(".env")) process.loadEnvFile(".env");

const mode = process.argv[2] ?? "all";
const cfg = loadConfig();
if (!existsSync(cfg.devicesFile)) {
  console.error(`${cfg.devicesFile} topilmadi. Avval sozlang: npm run setup`);
  process.exit(1);
}
const devices = loadDevices(cfg.devicesFile);
const adapters = makeAdapters(devices.filter((d) => d.enabled !== false));

if (mode === "check") {
  for (const d of devices) {
    const a = adapters.get(d.code);
    if (!a) continue;
    const s = await a.getStatus();
    console.log(`${d.code} ${d.host}: ${s.online ? "tarmoqda" : "JAVOB YO'Q"}${s.latencyMs != null ? `, ${s.latencyMs} ms` : ""}` +
      `${s.info?.model ? `, ${s.info.model}` : ""}${s.info?.firmwareVersion ? ` ${s.info.firmwareVersion}` : ""}${s.error ? ` | ${s.error}` : ""}`);
    if (s.online && !s.error) {
      try {
        const to = new Date();
        const ev = await a.fetchEvents(new Date(to.getTime() - 3_600_000), to);
        console.log(`   oxirgi 1 soatda ${ev.length} ta hodisa${ev.length ? `, oxirgisi ${localDate(ev[ev.length - 1].time)} ${localTime(ev[ev.length - 1].time)}` : ""}`);
      } catch (e) { console.log(`   hodisalarni o'qib bo'lmadi: ${(e as Error).message}`); }
    }
  }
  process.exit(0);
}

console.log(cfg.databaseUrl ? "Baza: PostgreSQL" : `Baza: ${cfg.dbFile}`);
const repo = makeRepo(cfg);
await repo.init();
await repo.syncDevices(devices);

if (mode === "all" || mode === "worker") {
  const monitor = new Monitor(repo, adapters, makeNotifier(cfg), cfg);
  let busyS = false, busyE = false;
  const statusTick = async () => {
    if (busyS) return; busyS = true;
    try { await monitor.checkStatusOnce(); await monitor.dailyReportIfDue(); }
    catch (e) { console.error("[holat]", e); } finally { busyS = false; }
  };
  const eventsTick = async () => {
    if (busyE) return; busyE = true;
    try { await monitor.pullEventsOnce(); await monitor.syncPersonsIfDue(); }
    catch (e) { console.error("[hodisalar]", e); } finally { busyE = false; }
  };
  await statusTick();
  await eventsTick();
  setInterval(statusTick, cfg.statusIntervalSec * 1000);
  setInterval(eventsTick, cfg.eventsIntervalSec * 1000);
  console.log(`Kuzatuvchi ishga tushdi: ${devices.length} ta terminal, holat har ${cfg.statusIntervalSec} s, hodisalar har ${cfg.eventsIntervalSec} s`);
}

if (mode === "all" || mode === "web") {
  if (!cfg.webPassword) console.warn("WEB_PASSWORD bo'sh: veb panel hech kimni kiritmaydi. .env da parol qo'ying.");
  createWebServer(repo, { port: cfg.webPort, orgName: cfg.orgName, user: cfg.webUser, password: cfg.webPassword,
    workStartMin: cfg.workStartMin, workEndMin: cfg.workEndMin, workDays: cfg.workDays, lateGraceMin: cfg.lateGraceMin })
    .listen(cfg.webPort, () => console.log(`Veb panel: http://0.0.0.0:${cfg.webPort}/`));
}

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => { await repo.close(); process.exit(0); });
