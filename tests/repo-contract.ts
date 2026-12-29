// Har bir saqlash qatlami (PostgreSQL, SQLite) bajarishi shart bo'lgan talablar. Bo'sh bazada chaqiriladi.
import assert from "node:assert/strict";
import type { Repo } from "../src/repo/types.ts";
import { localDayRange } from "../src/time.ts";

export async function checkRepo(repo: Repo) {
  let devs = await repo.syncDevices([
    { code: "A", name: "Kirish", adapter: "hikvision", host: "10.0.0.1", direction: "IN" },
    { code: "B", name: "Chiqish", adapter: "hikvision", host: "10.0.0.2", direction: "OUT", attendance: false },
  ]);
  assert.equal(devs.length, 2);
  assert.equal(devs.find((d) => d.code === "B")!.forAttendance, false);
  devs = await repo.syncDevices([{ code: "A", name: "Kirish 1", adapter: "hikvision", host: "10.0.0.1", direction: "IN" }]);
  assert.equal(devs.find((d) => d.code === "B")!.enabled, false, "ro'yxatdan chiqqan qurilma o'chirilmaydi, nazoratdan chiqadi");
  const a = devs.find((d) => d.code === "A")!;
  assert.equal(a.name, "Kirish 1");

  const t = new Date("2026-12-28T04:00:00Z");
  await repo.updateStatus(a.id, { state: "OFFLINE", failCount: 3, checkedAt: t, ok: false, error: "timeout", latencyMs: null });
  await repo.updateStatus(a.id, { state: "ONLINE", failCount: 0, checkedAt: new Date(t.getTime() + 60_000), ok: true, error: null, latencyMs: 15,
    info: { model: "DS-K1T671M", firmwareVersion: "V3.2" } });
  await repo.logStatusChange(a.id, t, "OFFLINE", "timeout");
  const d1 = (await repo.listDevices()).find((d) => d.code === "A")!;
  assert.equal(d1.state, "ONLINE"); assert.equal(d1.model, "DS-K1T671M"); assert.equal(d1.latencyMs, 15);
  assert.equal(d1.stateSince?.getTime(), t.getTime() + 60_000);
  assert.equal((await repo.statusChanges(5))[0].note, "timeout");

  const e = { serialNo: 5, time: t, major: 5, minor: 75, result: "PASS" as const, label: "Yuz bilan o'tdi", direction: "IN" as const,
    employeeNo: "1001", name: "Aziz", cardNo: null, readerNo: 1, verifyMode: "face" };
  assert.equal(await repo.insertEvents(a.id, [e, { ...e, serialNo: 6, time: new Date(t.getTime() + 1000) }]), 2);
  assert.equal(await repo.insertEvents(a.id, [e]), 0, "takror yozilmaydi");
  await repo.setEventCursor(a.id, t, t);
  await repo.setEventCursor(a.id, t, null);
  assert.equal((await repo.listDevices()).find((d) => d.code === "A")!.lastEventAt?.getTime(), t.getTime());
  const [from, to] = localDayRange("2026-12-28");
  const evs = await repo.events({ from, to, employeeNo: "1001" });
  assert.equal(evs.length, 2); assert.equal(evs[0].deviceName, "Kirish 1");

  await repo.upsertPersons([{ employeeNo: "1001", name: "Aziz" }, { employeeNo: "1002", name: "Dilnoza" }]);
  await repo.upsertPersons([{ employeeNo: "1001", name: "" }]);
  assert.deepEqual((await repo.listPersons()).map((p) => p.name), ["Aziz", "Dilnoza"]);
  await repo.setPersonsOnTerminal(["1001"]);
  assert.deepEqual((await repo.listPersons()).map((p) => p.active), [true, false]);
  await repo.setPersonsOnTerminal(["1001", "1002"]);
  assert.deepEqual((await repo.listPersons()).map((p) => p.active), [true, true]);

  // Boshqaruv hujjatlari va audit
  assert.equal(await repo.getDoc("departments"), null);
  await repo.putDoc("departments", [{ id: "a", name: "Buxgalteriya" }]);
  await repo.putDoc("departments", [{ id: "a", name: "Buxgalteriya" }, { id: "b", name: "Kafedra" }]);
  assert.deepEqual(await repo.getDoc("departments"), [{ id: "a", name: "Buxgalteriya" }, { id: "b", name: "Kafedra" }]);
  await repo.appendAudit({ at: t, actor: "admin", action: "Kirdi", object: "panel", detail: null, ip: "127.0.0.1" });
  await repo.appendAudit({ at: new Date(t.getTime() + 1000), actor: "kadrlar", action: "Bo'lim qo'shildi", object: "Kafedra", detail: "x", ip: null });
  const au = await repo.audit({});
  assert.deepEqual(au.map((a) => a.actor), ["kadrlar", "admin"], "yangisi birinchi");
  assert.equal((await repo.audit({ actor: "admin" })).length, 1);
  assert.equal((await repo.audit({ q: "Kafedra" }))[0].actor, "kadrlar");
  assert.equal((await repo.audit({ from: new Date(t.getTime() + 500) })).length, 1);
}

