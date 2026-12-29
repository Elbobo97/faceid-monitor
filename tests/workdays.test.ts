import assert from "node:assert/strict";
import { test } from "node:test";
import { MockAdapter } from "../src/adapters/mock.ts";
import { loadConfig } from "../src/config.ts";
import { Monitor } from "../src/monitor.ts";
import { ConsoleNotifier } from "../src/notify.ts";
import { MemoryRepo } from "../src/repo/memory.ts";
import { localDayRange, parseWorkDays, weekday } from "../src/time.ts";
import type { DeviceConfig } from "../src/types.ts";
import { createWebServer } from "../src/web/server.ts";

test("WORK_DAYS o'qiladi, odatiy qiymat dushanba-shanba", () => {
  assert.deepEqual([...parseWorkDays("1-6")], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...parseWorkDays("1, 3,6-7")], [1, 3, 6, 7]);
  for (const bad of ["", "0-5", "6-1", "du-sha", "1-8"]) assert.throws(() => parseWorkDays(bad), /WORK_DAYS/);
  assert.equal(weekday("2026-12-26"), 6);
  assert.equal(weekday("2026-12-27"), 7);
  assert.equal(weekday("2026-12-28"), 1);
  delete process.env.WORK_DAYS;
  assert.deepEqual([...loadConfig().workDays], [1, 2, 3, 4, 5, 6]);
});

test("Shanba ish kuni, yakshanbada kechikish va 'kelmadi' yo'q (hisobot, panel, API, CSV)", async () => {
  const cfg: DeviceConfig = { code: "K", name: "KPP", adapter: "mock", host: "10.0.0.1", direction: "IN" };
  const workDays = parseWorkDays("1-6");
  const mock = new MockAdapter(cfg);
  mock.people = [{ employeeNo: "1", name: "Aziz" }, { employeeNo: "2", name: "Dilnoza" }];
  const repo = new MemoryRepo(); await repo.syncDevices([cfg]);
  const at = (date: string, h: number) => new Date(localDayRange(date)[0].getTime() + h * 3_600_000);
  for (const d of ["2026-12-26", "2026-12-27"]) mock.push({ time: at(d, 11), major: 5, minor: 75, employeeNo: "1", name: "Aziz" });
  const now = () => at("2026-12-27", 19);
  const mon = new Monitor(repo, new Map([["K", mock]]), new ConsoleNotifier(),
    { offlineAfterFails: 2, backfillDays: 3, workStartMin: 540, workDays, lateGraceMin: 10, dailyReportMin: null, syncPersonsHours: 6 }, now);
  await mon.checkStatusOnce(); await mon.pullEventsOnce(); await mon.syncPersonsIfDue(true);

  assert.match(await mon.dailySummary("2026-12-26"), /Keldi: 1, kechikdi: 1, kelmadi: 1/);
  const sun = await mon.dailySummary("2026-12-27");
  assert.match(sun, /Dam olish kuni\. Kelganlar: 1/);
  assert.doesNotMatch(sun, /kelmadi/);

  const srv = createWebServer(repo, { port: 0, user: "a", password: "b", workStartMin: 540, workDays, lateGraceMin: 10, now });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const get = async (p: string) => (await fetch(`http://127.0.0.1:${(srv.address() as any).port}${p}`,
    { headers: { Authorization: "Basic " + Buffer.from("a:b").toString("base64") } })).text();
  try {
    assert.match(await get("/davomat?sana=2026-12-27"), /Dam olish kuni/);
    assert.doesNotMatch(await get("/davomat?sana=2026-12-26"), /Dam olish kuni/);
    const api = JSON.parse(await get("/api/davomat?sana=2026-12-27"));
    assert.equal(api.dayOff, true);
    assert.deepEqual([api.totals.present, api.totals.late, api.totals.absent], [1, 0, 0]);
    assert.doesNotMatch(await get("/davomat.csv?sana=2026-12-27"), /kelmadi|kechikdi/);
  } finally { srv.close(); }
});
