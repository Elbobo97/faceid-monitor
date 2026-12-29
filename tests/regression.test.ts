// Haqiqiy ishlatishda ma'lumot yo'qolishi yoki noto'g'ri hisobotga olib keladigan holatlar.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HikvisionAdapter } from "../src/adapters/hikvision.ts";
import { MockAdapter } from "../src/adapters/mock.ts";
import { loadConfig } from "../src/config.ts";
import { _resetDigestCache } from "../src/isapi/digest.ts";
import { Monitor } from "../src/monitor.ts";
import { ConsoleNotifier } from "../src/notify.ts";
import { MemoryRepo } from "../src/repo/memory.ts";
import { isapiTime, localDayRange } from "../src/time.ts";
import type { DeviceConfig } from "../src/types.ts";
import { createWebServer } from "../src/web/server.ts";
import { startFakeIsapi } from "./fake-isapi.ts";

const [D0] = localDayRange("2026-12-28");
const at = (h: number, m: number) => new Date(D0.getTime() + (h * 60 + m) * 60_000);

async function setup(cfgs: DeviceConfig[]) {
  let now = at(8, 0);
  const mocks = cfgs.map((c) => new MockAdapter(c));
  const repo = new MemoryRepo();
  await repo.syncDevices(cfgs);
  const mon = new Monitor(repo, new Map(cfgs.map((c, i) => [c.code, mocks[i]])), new ConsoleNotifier(),
    { offlineAfterFails: 2, backfillDays: 1, workStartMin: 540, lateGraceMin: 10, dailyReportMin: null, syncPersonsHours: 6 },
    () => now);
  await mon.checkStatusOnce();
  return { mocks, repo, mon, setNow: (d: Date) => { now = d; } };
}
const kpp: DeviceConfig = { code: "K1", name: "KPP", adapter: "mock", host: "10.0.0.1", direction: "IN" };
const yot: DeviceConfig = { code: "Y1", name: "Yotoqxona", adapter: "mock", host: "10.0.0.2", direction: "BOTH", attendance: false };
const activeIds = async (r: MemoryRepo) => (await r.listPersons()).filter((p) => p.active).map((p) => p.employeeNo).sort();

test("Terminal soati 10 daqiqa orqada bo'lsa ham o'tish yo'qolmaydi", async () => {
  const s = await setup([kpp]);
  s.mocks[0].push({ time: at(7, 40), major: 5, minor: 75, employeeNo: "1", name: "Aziz" });
  assert.equal(await s.mon.pullEventsOnce(), 1);
  s.setNow(at(8, 30));
  await s.mon.pullEventsOnce();
  // Haqiqiy vaqt 08:30:30, terminal esa 08:20 deb yozdi.
  s.mocks[0].push({ time: at(8, 20), major: 5, minor: 75, employeeNo: "2", name: "Dilnoza" });
  s.setNow(at(8, 31));
  assert.equal(await s.mon.pullEventsOnce(), 1);
});

test("Bir tortish chegarasidan (6000) ko'p hodisa keyingi tortishlarda to'liq olinadi", async () => {
  _resetDigestCache();
  const events = Array.from({ length: 6500 }, (_, i) => ({ major: 5, minor: 75, serialNo: i + 1, employeeNoString: "1",
    name: "A", time: isapiTime(new Date(at(0, 0).getTime() + i * 4000)) }));
  const fake = await startFakeIsapi({ user: "monitor", pass: "x", events });
  try {
    const cfg: DeviceConfig = { code: "H1", name: "H", adapter: "hikvision", host: "127.0.0.1", port: fake.port, username: "monitor", password: "x", direction: "IN" };
    const repo = new MemoryRepo(); await repo.syncDevices([cfg]);
    const mon = new Monitor(repo, new Map([["H1", new HikvisionAdapter(cfg)]]), new ConsoleNotifier(),
      { offlineAfterFails: 2, backfillDays: 1, workStartMin: 540, lateGraceMin: 10, dailyReportMin: null, syncPersonsHours: 6 }, () => at(12, 0));
    await mon.checkStatusOnce();
    await mon.pullEventsOnce(); await mon.pullEventsOnce();
    assert.equal(repo.ev.length, 6500);
  } finally { await fake.close(); }
});

test("Yotoqxona terminalidagilar ish davomatida 'kelmadi' bo'lib chiqmaydi", async () => {
  const s = await setup([kpp, yot]);
  s.mocks[0].people = [{ employeeNo: "1", name: "Xodim" }];
  s.mocks[1].people = [{ employeeNo: "900", name: "Talaba" }];
  s.mocks[1].push({ time: at(7, 0), major: 5, minor: 75, employeeNo: "901", name: "Talaba 2" });
  await s.mon.pullEventsOnce();
  await s.mon.syncPersonsIfDue(true);
  assert.deepEqual(await activeIds(s.repo), ["1"]);
});

test("Terminaldan o'chirilgan xodim 'kelmadi' ro'yxatidan chiqadi, terminal o'chiq bo'lsa hech kim chiqmaydi", async () => {
  const k2 = { ...kpp, code: "K2", name: "KPP 2", host: "10.0.0.3" };
  const s = await setup([kpp, k2]);
  s.mocks[0].people = [{ employeeNo: "1", name: "A" }, { employeeNo: "2", name: "B" }];
  s.mocks[1].people = [{ employeeNo: "3", name: "C" }];
  await s.mon.syncPersonsIfDue(true);
  assert.deepEqual(await activeIds(s.repo), ["1", "2", "3"]);

  s.mocks[0].people = [{ employeeNo: "1", name: "A" }];
  s.mocks[1].online = false;
  await s.mon.syncPersonsIfDue(true);
  assert.deepEqual(await activeIds(s.repo), ["1", "2", "3"], "ro'yxat to'liq emas, hech kim chiqarilmaydi");

  s.mocks[1].online = true;
  await s.mon.syncPersonsIfDue(true);
  assert.deepEqual(await activeIds(s.repo), ["1", "3"]);

  s.mocks[0].people.push({ employeeNo: "2", name: "B" });
  await s.mon.syncPersonsIfDue(true);
  assert.deepEqual(await activeIds(s.repo), ["1", "2", "3"], "qaytgan xodim yana hisobga olinadi");
});

test("Xodimlar ro'yxati olinmasa, 6 soat emas, 10 daqiqada qayta uriniladi", async () => {
  const s = await setup([kpp]);
  s.mocks[0].people = [{ employeeNo: "1", name: "A" }];
  s.mocks[0].online = false;
  await s.mon.syncPersonsIfDue();
  s.mocks[0].online = true;
  s.setNow(at(8, 11));
  await s.mon.syncPersonsIfDue();
  assert.deepEqual(await activeIds(s.repo), ["1"]);
});

test("Parol xato bo'lsa terminalga qayta-qayta login yuborilmaydi (hisob bloklanmasin)", async () => {
  _resetDigestCache();
  const fake = await startFakeIsapi({ user: "monitor", pass: "togri", events: [] });
  let logins = 0;
  fake.server.on("request", (r) => { if (r.headers.authorization) logins++; });
  try {
    const a = new HikvisionAdapter({ code: "T", name: "T", adapter: "hikvision", host: "127.0.0.1", port: fake.port,
      username: "monitor", password: "xato", direction: "IN" });
    for (let i = 0; i < 10; i++) {
      const s = await a.getStatus();
      assert.equal(s.online, true);
      assert.match(s.error ?? "", /401/);
      await a.fetchEvents(at(0, 0), at(1, 0)).catch(() => {});
    }
    assert.ok(logins <= 2, `10 aylanishda ${logins} ta login urinishi`);
  } finally { await fake.close(); }
});

test("Bo'sh yoki noto'g'ri oraliq sozlamasi ishga tushirmaydi", () => {
  const old = process.env.STATUS_INTERVAL_SEC;
  try {
    for (const v of ["", "abc", "0"]) {
      process.env.STATUS_INTERVAL_SEC = v;
      if (v === "") assert.equal(loadConfig().statusIntervalSec, 30, "bo'sh qiymat: odatiy 30");
      else assert.throws(() => loadConfig(), /STATUS_INTERVAL_SEC/);
    }
  } finally { if (old === undefined) delete process.env.STATUS_INTERVAL_SEC; else process.env.STATUS_INTERVAL_SEC = old; }
});

test("Panel: mavjud bo'lmagan sana va qurilma 500 bermaydi", async () => {
  const s = await setup([kpp]);
  const srv = createWebServer(s.repo, { port: 0, user: "a", password: "b", workStartMin: 540, lateGraceMin: 10, now: () => at(12, 0) });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const headers = { Authorization: "Basic " + Buffer.from("a:b").toString("base64") };
  try {
    const r = await fetch(base + "/api/davomat?sana=2026-13-45", { headers });
    assert.equal(r.status, 200);
    assert.equal((await r.json() as any).date, "2026-12-28");
    const h = await (await fetch(base + "/hodisalar?qurilma=abc", { headers })).text();
    assert.doesNotMatch(h, /NaN/);
  } finally { srv.close(); }
});
