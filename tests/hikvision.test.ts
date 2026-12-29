import assert from "node:assert/strict";
import { test } from "node:test";
import { HikvisionAdapter } from "../src/adapters/hikvision.ts";
import { _resetDigestCache } from "../src/isapi/digest.ts";
import { startFakeIsapi } from "./fake-isapi.ts";

function makeEvents(n: number) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = new Date(Date.UTC(2026, 11, 28, 3, 30 + i)); // 08:30+ mahalliy
    const local = new Date(t.getTime() + 5 * 3600_000).toISOString().slice(0, 19) + "+05:00";
    out.push({ major: 5, minor: 75, time: local, serialNo: 100 + i, employeeNoString: String(1000 + (i % 7)),
      name: `Xodim ${i % 7}`, cardReaderNo: 1, doorNo: 1, currentVerifyMode: "face", mask: "no" });
  }
  return out;
}

test("Digest bilan ulanadi, deviceInfo va sahifalangan AcsEvent ni o'qiydi", async () => {
  _resetDigestCache();
  const fake = await startFakeIsapi({ user: "monitor", pass: "Sir!2026", events: makeEvents(45),
    users: [{ employeeNo: "1000", name: "Xodim 0" }, { employeeNo: "1001", name: "Xodim 1" }] });
  try {
    const a = new HikvisionAdapter({ code: "T1", name: "T1", adapter: "hikvision", host: "127.0.0.1", port: fake.port,
      username: "monitor", password: "Sir!2026", direction: "IN" });
    const s = await a.getStatus();
    assert.equal(s.online, true);
    assert.equal(s.error, undefined);
    assert.equal(s.info?.model, "DS-K1T343MX");
    assert.equal(s.info?.firmwareVersion, "V3.5.2");

    const ev = await a.fetchEvents(new Date(Date.UTC(2026, 11, 28, 0)), new Date(Date.UTC(2026, 11, 28, 12)));
    assert.equal(ev.length, 45);
    assert.equal(new Set(ev.map((e) => e.serialNo)).size, 45);
    assert.equal(ev[0].employeeNo, "1000");
    assert.equal(ev[0].time.toISOString(), "2026-12-28T03:30:00.000Z");
    const acs = fake.requests.filter((r) => r.url.includes("AcsEvent"));
    assert.equal(acs.length, 2, "45 ta hodisa 2 sahifada kelishi kerak");
    assert.equal(acs[0].body.AcsEventCond.startTime, "2026-12-28T05:00:00+05:00");
    assert.equal(acs[1].body.AcsEventCond.searchResultPosition, 30);

    const people = await a.listPersons();
    assert.deepEqual(people.map((p) => p.employeeNo), ["1000", "1001"]);
  } finally { await fake.close(); }
});

test("Parol xato bo'lsa: qurilma tarmoqda, lekin xato ko'rsatiladi", async () => {
  _resetDigestCache();
  const fake = await startFakeIsapi({ user: "monitor", pass: "togri", events: [] });
  try {
    const a = new HikvisionAdapter({ code: "T1", name: "T1", adapter: "hikvision", host: "127.0.0.1", port: fake.port,
      username: "monitor", password: "xato", direction: "IN" });
    const s = await a.getStatus();
    assert.equal(s.online, true);
    assert.match(s.error ?? "", /401/);
  } finally { await fake.close(); }
});

test("Yopiq port: qurilma o'chiq deb topiladi", async () => {
  const { createServer } = await import("node:net");
  const tmp = createServer(); await new Promise<void>((r) => tmp.listen(0, "127.0.0.1", r));
  const port = (tmp.address() as any).port; await new Promise((r) => tmp.close(r));
  const a = new HikvisionAdapter({ code: "T1", name: "T1", adapter: "hikvision", host: "127.0.0.1", port, direction: "IN" }, 1500);
  const s = await a.getStatus();
  assert.equal(s.online, false);
  assert.equal(s.error, "Ulanish rad etildi (port yopiq)");
});
