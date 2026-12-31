import assert from "node:assert/strict";
import { test } from "node:test";
import { MockAdapter } from "../src/adapters/mock.ts";
import { buildAttendance } from "../src/attendance.ts";
import { classify, resolveDirection } from "../src/events.ts";
import { Monitor } from "../src/monitor.ts";
import { ConsoleNotifier } from "../src/notify.ts";
import { MemoryRepo } from "../src/repo/memory.ts";
import { localDayRange } from "../src/time.ts";
import type { DeviceConfig, EventRow } from "../src/types.ts";
import { createWebServer } from "../src/web/server.ts";

const [D0] = localDayRange("2026-12-28");
const at = (h: number, m: number) => new Date(D0.getTime() + (h * 60 + m) * 60_000);

test("Hodisa tasnifi va yo'nalish", () => {
  assert.equal(classify({ major: 5, minor: 75 }).result, "PASS");
  assert.equal(classify({ major: 5, minor: 76 }).result, "FAIL");
  assert.equal(classify({ major: 5, minor: 999 }).result, "OTHER");
  const both = { direction: "BOTH" as const, inReaderNo: 1 };
  assert.equal(resolveDirection({ readerNo: 1 }, both), "IN");
  assert.equal(resolveDirection({ readerNo: 2 }, both), "OUT");
  assert.equal(resolveDirection({ attendanceStatus: "checkOut", readerNo: 1 }, both), "OUT");
  assert.equal(resolveDirection({}, { direction: "OUT", inReaderNo: 1 }), "OUT");
  assert.equal(resolveDirection({}, both), null);
});

function ev(p: Partial<EventRow>): EventRow {
  return { id: 0, deviceId: 1, deviceCode: "K", deviceName: "KPP", serialNo: 0, time: at(9, 0), major: 5, minor: 75,
    result: "PASS", label: "", direction: null, employeeNo: null, name: null, cardNo: null, readerNo: null, verifyMode: null, ...p };
}

test("Davomat: keldi, ketdi, kechikdi, ichkarida, kelmadi", () => {
  const events = [
    ev({ employeeNo: "1", name: "Aziz", time: at(8, 50), direction: "IN" }),
    ev({ employeeNo: "1", name: "Aziz", time: at(13, 0), direction: "OUT" }),
    ev({ employeeNo: "1", name: "Aziz", time: at(14, 0), direction: "IN" }),
    ev({ employeeNo: "1", name: "Aziz", time: at(18, 0), direction: "OUT" }),
    ev({ employeeNo: "2", name: "Dilnoza", time: at(9, 25), direction: "IN" }),
    ev({ employeeNo: "3", name: "Bekzod", time: at(9, 5) }),          // yo'nalishsiz
    ev({ employeeNo: "3", name: "Bekzod", time: at(17, 5) }),
    ev({ result: "FAIL", minor: 76, time: at(9, 1) }),
  ];
  const persons = ["1", "2", "3", "4"].map((n) => ({ employeeNo: n, name: `P${n}`, department: null, active: true }));
  const r = buildAttendance("2026-12-28", events, persons, { workStartMin: 540, graceMin: 10 });
  const aziz = r.rows.find((x) => x.employeeNo === "1")!;
  assert.equal(aziz.insideMs, (4 * 60 + 10 + 4 * 60) * 60_000);
  assert.equal(aziz.late, false);
  assert.equal(aziz.stillInside, false);
  const dil = r.rows.find((x) => x.employeeNo === "2")!;
  assert.equal(dil.late, true);
  assert.equal(dil.lateMin, 25);
  assert.equal(dil.stillInside, true);
  const bek = r.rows.find((x) => x.employeeNo === "3")!;
  assert.equal(bek.late, false, "5 daqiqa kechikish ruxsat doirasida");
  assert.equal(bek.lastOut?.getTime(), at(17, 5).getTime());
  assert.equal(bek.insideMs, 8 * 3600_000);
  assert.deepEqual(r.absent.map((p) => p.employeeNo), ["4"]);
  assert.deepEqual(r.totals, { present: 3, late: 1, absent: 1, stillInside: 1, failed: 1 });

  // Yotoqxona terminali davomatga kirmaydi; kun chiqish bilan boshlansa kechikish yo'q.
  const r2 = buildAttendance("2026-12-28", [
    ev({ deviceId: 9, employeeNo: "5", time: at(7, 50), direction: "OUT" }),
    ev({ employeeNo: "6", time: at(7, 0), direction: "OUT" }),
    ev({ employeeNo: "6", time: at(19, 0), direction: "IN" }),
  ], [], { workStartMin: 540, graceMin: 10, excludeDeviceIds: new Set([9]) });
  assert.deepEqual(r2.rows.map((x) => x.employeeNo), ["6"]);
  assert.equal(r2.rows[0].late, false);
});

async function setup(offlineAfterFails = 2) {
  let now = at(8, 0);
  const cfg: DeviceConfig = { code: "K1", name: "KPP kirish", location: "Bosh bino", adapter: "mock", host: "10.0.0.5", direction: "IN" };
  const mock = new MockAdapter(cfg);
  const repo = new MemoryRepo();
  await repo.syncDevices([cfg]);
  const notifier = new ConsoleNotifier();
  const mon = new Monitor(repo, new Map([["K1", mock]]), notifier,
    { offlineAfterFails, backfillDays: 1, workStartMin: 540, lateGraceMin: 10, dailyReportMin: 18 * 60, syncPersonsHours: 6 },
    () => now);
  return { mock, repo, notifier, mon, setNow: (d: Date) => { now = d; } };
}

test("O'chish va tiklanish: N marta javob bo'lmasa xabar, qaytganda davomiylik bilan xabar", async () => {
  const s = await setup(2);
  await s.mon.checkStatusOnce();
  assert.equal((await s.repo.listDevices())[0].state, "ONLINE");
  assert.equal(s.notifier.sent.length, 0, "birinchi ishga tushishda xabar yo'q");

  s.mock.online = false;
  s.setNow(at(8, 1)); await s.mon.checkStatusOnce();
  assert.equal((await s.repo.listDevices())[0].state, "ONLINE", "bitta xato hali o'chiq emas");
  s.setNow(at(8, 2)); await s.mon.checkStatusOnce();
  assert.equal((await s.repo.listDevices())[0].state, "OFFLINE");
  assert.equal(s.notifier.sent.length, 1);
  assert.match(s.notifier.sent[0], /O'CHDI/);
  assert.match(s.notifier.sent[0], /08:00/);
  s.setNow(at(8, 3)); await s.mon.checkStatusOnce();
  assert.equal(s.notifier.sent.length, 1, "takroriy xabar yo'q");

  // O'chiq paytida terminal xotirasiga o'tishlar yozilgan.
  s.mock.push({ time: at(8, 30), major: 5, minor: 75, employeeNo: "7", name: "Jasur" });
  s.mock.online = true;
  s.setNow(at(9, 32)); await s.mon.checkStatusOnce();
  assert.match(s.notifier.sent[1], /TIKLANDI/);
  assert.match(s.notifier.sent[1], /1 soat 30 daq/);
  const n = await s.mon.pullEventsOnce();
  assert.equal(n, 1, "bo'shliqdagi o'tish tortib olindi");
  const log = await s.repo.statusChanges(10);
  assert.deepEqual(log.map((l) => l.state), ["ONLINE", "OFFLINE", "ONLINE"]);
});

test("Hodisalar takrorlanmaydi va xodimlar ro'yxati to'ladi", async () => {
  const s = await setup();
  await s.mon.checkStatusOnce();
  s.mock.push({ time: at(8, 45), major: 5, minor: 75, employeeNo: "1", name: "Aziz" });
  s.setNow(at(8, 50));
  assert.equal(await s.mon.pullEventsOnce(), 1);
  s.mock.push({ time: at(8, 51), major: 5, minor: 76 });
  s.setNow(at(8, 52));
  assert.equal(await s.mon.pullEventsOnce(), 1, "ustma-ust oraliqdagi eski hodisa qayta yozilmaydi");
  const evs = await s.repo.events({ from: at(0, 0), to: at(23, 59) });
  assert.equal(evs.length, 2);
  assert.equal(evs[0].direction, "IN");
  assert.equal(evs[1].direction, null);
  assert.deepEqual((await s.repo.listPersons()).map((p) => p.name), ["Aziz"]);
});

test("Parol xatosi haqida bir marta xabar", async () => {
  const s = await setup();
  s.mock.getStatus = async () => ({ online: true, error: "Login yoki parol noto'g'ri (401)" });
  await s.mon.checkStatusOnce();
  await s.mon.checkStatusOnce();
  assert.equal(s.notifier.sent.filter((t) => t.includes("XATO")).length, 1);
});

test("Kunlik hisobot belgilangan vaqtda bir marta", async () => {
  const s = await setup();
  await s.mon.checkStatusOnce();
  s.mock.push({ time: at(9, 30), major: 5, minor: 75, employeeNo: "1", name: "Aziz" });
  s.setNow(at(10, 0)); await s.mon.pullEventsOnce();
  assert.equal(await s.mon.dailyReportIfDue(), false);
  s.setNow(at(18, 31));
  assert.equal(await s.mon.dailyReportIfDue(), true);
  assert.equal(await s.mon.dailyReportIfDue(), false);
  const rep = s.notifier.sent.at(-1)!;
  assert.match(rep, /1\/1 ishlayapti/);
  assert.match(rep, /Keldi: 1, kechikdi: 1/);
});

test("Veb panel: parolsiz kiritmaydi, sahifalar va CSV ishlaydi", async () => {
  const s = await setup();
  await s.mon.checkStatusOnce();
  s.mock.push({ time: at(8, 40), major: 5, minor: 75, employeeNo: "1", name: "Aziz <b>" });
  s.setNow(at(12, 0)); await s.mon.pullEventsOnce();
  const srv = createWebServer(s.repo, { port: 0, user: "admin", password: "p@ss", workStartMin: 540, lateGraceMin: 10, now: () => at(12, 0) });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const auth = { Authorization: "Basic " + Buffer.from("admin:p@ss").toString("base64") };
  try {
    assert.equal((await fetch(base + "/")).status, 401);
    assert.equal((await fetch(base + "/", { headers: { Authorization: "Basic " + Buffer.from("admin:x").toString("base64") } })).status, 401);
    assert.equal(await (await fetch(base + "/health")).text(), "ok");
    // Soat yonidagi belgi uchun holat: parolsiz, lekin faqat shu kompyuterdan (test 127.0.0.1 dan).
    const st = await (await fetch(base + "/health/holat")).json() as any;
    assert.equal(st.ok, true);
    assert.ok(st.jami >= 1);
    assert.equal(st.onlayn, st.jami);
    assert.deepEqual(st.oflayn, []);
    const home = await (await fetch(base + "/", { headers: auth })).text();
    assert.match(home, /KPP kirish/);
    assert.match(home, /ishlayapti/);
    const att = await (await fetch(base + "/davomat?sana=2026-12-28", { headers: auth })).text();
    assert.match(att, /Aziz &lt;b&gt;/, "HTML ekranlanadi");
    assert.match(att, /08:40/);
    const csv = await (await fetch(base + "/davomat.csv?sana=2026-12-28", { headers: auth })).text();
    assert.match(csv, /"2026-12-28";"1";"Aziz <b>"/);
    const evp = await fetch(base + "/hodisalar?sana=2026-12-28&natija=PASS", { headers: auth });
    assert.equal(evp.status, 200);
    const api = await (await fetch(base + "/api/davomat?sana=2026-12-28", { headers: auth })).json() as any;
    assert.equal(api.totals.present, 1);
  } finally { srv.close(); }
});
