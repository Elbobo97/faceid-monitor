// Ishga tushirish: tsx src/main.ts [all|worker|web|check]
//   all    - kuzatuvchi va veb panel bitta jarayonda (odatiy)
//   worker - faqat kuzatuvchi
//   web    - faqat veb panel
//   check  - har bir terminalga bir marta ulanib, natijani chiqaradi (sozlashni tekshirish uchun)
//
// Qurilmalar bazada saqlanadi va paneldan boshqariladi. Baza bo'sh bo'lsa, devices.json bir marta ko'chiriladi.

import { existsSync } from "node:fs";
import { loadDeviceConfigs, toConfig } from "./admin/devices.ts";
import { effectiveSettings, SettingsNotifier, type EnvSettings } from "./admin/settings.ts";
import { Admin } from "./admin/store.ts";
import { makeAdapters, makeRepo } from "./build.ts";
import { loadConfig } from "./config.ts";
import { Health } from "./health.ts";
import { Monitor } from "./monitor.ts";
import { dailyText, TelegramBot } from "./telegram/bot.ts";
import { localDate, localTime } from "./time.ts";
import { createWebServer } from "./web/server.ts";

// Docker'siz ishga tushganda .env shu yerda o'qiladi. Muhitda bor o'zgaruvchilar ustun turadi.
if (existsSync(".env")) process.loadEnvFile(".env");

const mode = process.argv[2] ?? "all";
const cfg = loadConfig();
console.log(cfg.databaseUrl ? "Baza: PostgreSQL" : `Baza: ${cfg.dbFile}`);
const repo = makeRepo(cfg);
await repo.init();
const admin = new Admin(repo, { workStartMin: cfg.workStartMin, workEndMin: cfg.workEndMin, workDays: cfg.workDays, graceMin: cfg.lateGraceMin });
const env: EnvSettings = { orgName: cfg.orgName, telegramToken: cfg.telegramToken, telegramChatIds: cfg.telegramChatIds, dailyReportMin: cfg.dailyReportMin };

const loaded = await loadDeviceConfigs(admin, cfg.devicesFile);
let devices = loaded.devices;
if (loaded.imported) console.log(`${cfg.devicesFile} dagi ${devices.length} ta qurilma bazaga ko'chirildi. Endi qurilmalar paneldagi "Qurilmalar" sahifasida boshqariladi.`);
else if (!devices.length) console.log(`Qurilma yo'q: panelda "Qurilmalar" sahifasidan qo'shing.`);
const adapters = makeAdapters(devices.filter((d) => d.enabled !== false));

if (mode === "check") {
  if (!devices.length) {
    console.error(`Tekshiradigan qurilma yo'q. Panelda "Qurilmalar" sahifasida qo'shing yoki ${cfg.devicesFile} ni yozing (npm run setup).`);
    await repo.close(); process.exit(1);
  }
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
  await repo.close();
  process.exit(0);
}

await repo.syncDevices(devices);

if (mode === "all" || mode === "worker") {
  const notifier = new SettingsNotifier(admin, env);
  // Kunlik zaxira (SQLite: data/zaxira, 30 kun) va disk nazorati.
  const health = new Health({ repo, notifier, dbFile: cfg.databaseUrl ? null : cfg.dbFile, keepDays: Number(process.env.BACKUP_KEEP_DAYS) || 30 });
  const monitor = new Monitor(repo, adapters, notifier,
    { ...cfg, summary: (date) => dailyText(repo, admin, date, new Date()) });
  // Telegram bot: xodimlar va rahbarlar davomatni bot orqali oladi (token Sozlamalarda yoki .env da).
  const bot = new TelegramBot({ repo, admin, env, builtinLogin: cfg.webUser });
  void bot.run().catch((e) => console.error("[bot]", e));
  // Paneldan qurilma qo'shilsa yoki o'zgartirilsa, kuzatuvchi keyingi aylanishda yangi ro'yxat bilan ishlaydi.
  let devicesKey = JSON.stringify(await admin.storedDevices());
  const reload = async () => {
    const stored = await admin.storedDevices();
    const key = JSON.stringify(stored);
    if (key === devicesKey || !stored) return;
    devicesKey = key;
    devices = stored.map(toConfig);
    adapters.clear();
    for (const [k, v] of makeAdapters(devices.filter((d) => d.enabled !== false))) adapters.set(k, v);
    await repo.syncDevices(devices);
    console.log(`Qurilmalar ro'yxati yangilandi: ${adapters.size} ta nazoratda`);
  };
  let busyS = false, busyE = false;
  const statusTick = async () => {
    if (busyS) return; busyS = true;
    try {
      await reload();
      monitor.setDailyReportMin((await effectiveSettings(admin, env)).dailyReportMin);
      await monitor.checkStatusOnce(); await monitor.dailyReportIfDue();
      await health.backupIfDue(); await health.checkDisk();
    } catch (e) { console.error("[holat]", e); } finally { busyS = false; }
  };
  const eventsTick = async () => {
    if (busyE) return; busyE = true;
    try { await monitor.pullEventsOnce(); await bot.notifyPasses(); await monitor.syncPersonsIfDue(); }
    catch (e) { console.error("[hodisalar]", e); } finally { busyE = false; }
  };
  await statusTick();
  await eventsTick();
  setInterval(statusTick, cfg.statusIntervalSec * 1000);
  setInterval(eventsTick, cfg.eventsIntervalSec * 1000);
  console.log(`Kuzatuvchi ishga tushdi: ${adapters.size} ta terminal, holat har ${cfg.statusIntervalSec} s, hodisalar har ${cfg.eventsIntervalSec} s`);
}

if (mode === "all" || mode === "web") {
  if (!cfg.webPassword) console.log("WEB_PASSWORD bo'sh: .env dagi zaxira administrator o'chiq, panelga foydalanuvchilar hisobi bilan kiriladi.");
  createWebServer(repo, { port: cfg.webPort, orgName: cfg.orgName, user: cfg.webUser, password: cfg.webPassword,
    workStartMin: cfg.workStartMin, workEndMin: cfg.workEndMin, workDays: cfg.workDays, lateGraceMin: cfg.lateGraceMin, env,
    dbFile: cfg.databaseUrl ? null : cfg.dbFile })
    .listen(cfg.webPort, () => console.log(`Veb panel: http://0.0.0.0:${cfg.webPort}/`));
}

await repo.putDoc("runtime", { startedAt: new Date().toISOString(), mode, pid: process.pid, node: process.version, port: cfg.webPort });

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => { await repo.close(); process.exit(0); });
