// Davomat jurnali (holatlar, smena, ta'til, bayram), rollar, kirish va audit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Admin, hashPassword } from "../src/admin/store.ts";
import { buildJournal, dateRange, deptRating, personTotals } from "../src/journal.ts";
import { MemoryRepo } from "../src/repo/memory.ts";
import type { NewEvent } from "../src/repo/types.ts";
import { localDayRange } from "../src/time.ts";
import { createWebServer } from "../src/web/server.ts";

// 2026-12-28 dushanba, 2026-12-27 yakshanba.
const at = (date: string, h: number, m = 0) => new Date(localDayRange(date)[0].getTime() + (h * 60 + m) * 60_000);
const defaults = { workStartMin: 540, workEndMin: 1080, saturdayEndMin: 840, workDays: new Set([1, 2, 3, 4, 5, 6]), graceMin: 10 };

async function world() {
  const repo = new MemoryRepo();
  const [kin, kout] = await repo.syncDevices([
    { code: "K1", name: "Kirish", adapter: "mock", host: "10.0.0.1", direction: "IN" },
    { code: "K2", name: "Chiqish", adapter: "mock", host: "10.0.0.2", direction: "OUT" },
    { code: "Y1", name: "Yotoqxona", adapter: "mock", host: "10.0.0.3", direction: "BOTH", attendance: false },
  ]);
  const people = ["Aniq", "Kech", "Erta", "Ikkalasi", "Chiqmagan", "Kelmagan", "Tatilda", "Qorovul", "Boshagan"];
  await repo.upsertPersons(people.map((name, i) => ({ employeeNo: String(i + 1), name })));
  const admin = new Admin(repo, defaults);
  await admin.saveDepartments([{ id: "a", name: "Buxgalteriya" }, { id: "b", name: "Kafedra" }]);
  await admin.saveShifts([{ id: "tun", name: "Tun", startMin: 1200, endMin: 480, daysOff: [], graceMin: 15 }]);
  for (let i = 1; i <= 9; i++) await admin.saveProfile({ employeeNo: String(i), departmentId: i <= 4 ? "a" : "b" });
  await admin.saveProfile({ employeeNo: "8", shiftId: "tun" });
  await admin.saveProfile({ employeeNo: "9", dismissed: true });
  await admin.saveLeaves([{ id: "x", employeeNo: "7", typeId: "kasallik", from: "2026-12-27", to: "2026-12-29" }]);
  let serial = 0;
  const ev = (deviceId: number, emp: string, time: Date, direction: "IN" | "OUT"): NewEvent => ({
    serialNo: ++serial, time, major: 5, minor: 75, result: "PASS", label: "Yuz", direction, employeeNo: emp, name: null, cardNo: null, readerNo: 1, verifyMode: null,
  });
  const d = "2026-12-28";
  await repo.insertEvents(kin.id, [ev(kin.id, "1", at(d, 8, 50), "IN"), ev(kin.id, "2", at(d, 9, 25), "IN"), ev(kin.id, "3", at(d, 8, 55), "IN"),
    ev(kin.id, "4", at(d, 9, 40), "IN"), ev(kin.id, "5", at(d, 8, 45), "IN"), ev(kin.id, "8", at(d, 19, 55), "IN")]);
  await repo.insertEvents(kout.id, [ev(kout.id, "1", at(d, 18, 5), "OUT"), ev(kout.id, "2", at(d, 18, 2), "OUT"), ev(kout.id, "3", at(d, 17, 10), "OUT"),
    ev(kout.id, "4", at(d, 16, 0), "OUT"), ev(kout.id, "8", at("2026-12-29", 8, 3), "OUT")]);
  return { repo, admin, kin, kout };
}

test("Jurnal: har bir holat, ta'til, bo'shagan va tungi smena", async () => {
  const { repo, admin } = await world();
  const [day] = await buildJournal(repo, admin, ["2026-12-28"], { now: at("2026-12-29", 12) });
  const st = Object.fromEntries(day.rows.map((r) => [r.name, r.status]));
  assert.deepEqual(st, {
    Aniq: "TOLIQ", Kech: "KECH", Erta: "ERTA", Ikkalasi: "TOLIQMAS", Chiqmagan: "CHIQISH_YOQ", Kelmagan: "KELMADI", Tatilda: "TATIL", Qorovul: "TOLIQ",
  });
  assert.ok(!("Boshagan" in st), "ishdan bo'shagan jurnalda yo'q");
  const q = day.rows.find((r) => r.name === "Qorovul")!;
  assert.equal(q.lastOut?.getTime(), at("2026-12-29", 8, 3).getTime(), "tungi smenaning ketishi ertasi kuni");
  assert.equal(q.late, false);
  const kech = day.rows.find((r) => r.name === "Kech")!;
  assert.equal(kech.lateMin, 25);
  assert.equal(day.rows.find((r) => r.name === "Erta")!.earlyMin, 50);
  assert.equal(day.counts.kelgan, 6);
});

test("Jurnal: bugun ish tugamaguncha 'hali kelmadi', yakshanba dam, bayram, ma'lumot yo'q kun", async () => {
  const { repo, admin } = await world();
  const [today] = await buildJournal(repo, admin, ["2026-12-28"], { now: at("2026-12-28", 12) });
  const by = (n: string) => today.rows.find((r) => r.name === n)!;
  assert.equal(by("Kelmagan").status, "HALI_KELMADI");
  assert.equal(by("Aniq").status, "ISHDA", "tushda hali ishda");
  const [sun] = await buildJournal(repo, admin, ["2026-12-27"], { now: at("2026-12-29", 12) });
  assert.equal(sun.noData, true, "o'tish bo'lmagan o'tgan kun hisobga olinmaydi");
  assert.equal(sun.rows.length, 0);
  await admin.saveHolidays([{ date: "2026-12-28", name: "Bayram" }]);
  const [hol] = await buildJournal(repo, admin, ["2026-12-28"], { now: at("2026-12-29", 12) });
  assert.equal(hol.dayOff, true);
  assert.equal(hol.rows.find((r) => r.name === "Kelmagan")!.status, "DAM");
  assert.equal(hol.rows.find((r) => r.name === "Kech")!.late, false, "bayramda kechikish yo'q");
});

test("Jurnal: bo'lim bo'yicha cheklov, smena bo'limga biriktirilganda, yig'indilar", async () => {
  const { repo, admin } = await world();
  const [only] = await buildJournal(repo, admin, ["2026-12-28"], { now: at("2026-12-29", 12), departmentIds: new Set(["a"]) });
  assert.deepEqual(only.rows.map((r) => r.name).sort(), ["Aniq", "Erta", "Ikkalasi", "Kech"]);
  await admin.saveShifts([{ id: "erta", name: "Erta smena", startMin: 480, endMin: 1020, daysOff: [7], graceMin: 0 }]);
  await admin.saveDeptShifts({ a: "erta" });
  const [d2] = await buildJournal(repo, admin, ["2026-12-28"], { now: at("2026-12-29", 12), departmentIds: new Set(["a"]) });
  assert.equal(d2.rows.find((r) => r.name === "Aniq")!.status, "KECH", "08:00 smenada 08:50 - kech");
  const days = await buildJournal(repo, admin, dateRange("2026-12-27", "2026-12-28"), { now: at("2026-12-29", 12) });
  const t = personTotals(days).find((x) => x.name === "Kelmagan")!;
  assert.equal(t.absent, 1);
  const r = deptRating(days);
  assert.equal(r[0].department, "Kafedra", "eng past davomat tepada");
});

test("Xotira: hujjatlar va audit (SQLite va PostgreSQL umumiy shartnomada tekshiriladi)", async () => {
  const r = new MemoryRepo();
  await r.putDoc("k", { a: 1 });
  assert.deepEqual(await r.getDoc("k"), { a: 1 });
  await r.appendAudit({ at: new Date(1000), actor: "a", action: "x", object: "o" });
  await r.appendAudit({ at: new Date(2000), actor: "b", action: "y", object: "Kafedra" });
  assert.deepEqual((await r.audit({})).map((x) => x.actor), ["b", "a"]);
  assert.equal((await r.audit({ q: "kafedra" })).length, 1);
});

test("Panel: login sahifasi, rollar, bo'lim cheklovi, CSRF va audit", async () => {
  const { repo, admin } = await world();
  await admin.saveUsers([
    { login: "rahbar", name: "R", role: "rahbar", departmentIds: ["a"], employeeNo: null, passHash: hashPassword("rahbar-parol"), active: true },
    { login: "xodim", name: "X", role: "xodim", departmentIds: [], employeeNo: "2", passHash: hashPassword("xodim-parol"), active: true },
    { login: "eski", name: "E", role: "admin", departmentIds: [], employeeNo: null, passHash: hashPassword("eski-parol"), active: false },
  ]);
  const srv = createWebServer(repo, { port: 0, user: "admin", password: "p@ss", workStartMin: 540, workEndMin: 1080, workDays: defaults.workDays, lateGraceMin: 10, now: () => at("2026-12-29", 12) });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const login = async (l: string, p: string) => {
    const r = await fetch(base + "/kirish", { method: "POST", redirect: "manual", body: new URLSearchParams({ login: l, parol: p, next: "/davomat?sana=2026-12-28" }) });
    return { status: r.status, cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "", loc: r.headers.get("location") };
  };
  try {
    const home = await fetch(base + "/");
    assert.equal(home.status, 401);
    assert.match(await home.text(), /name="parol"/, "login sahifasi");
    assert.equal((await login("rahbar", "xato")).status, 401);
    assert.equal((await login("eski", "eski-parol")).status, 401, "faolsizlantirilgan foydalanuvchi kirmaydi");

    const r = await login("rahbar", "rahbar-parol");
    assert.equal(r.status, 303); assert.equal(r.loc, "/davomat?sana=2026-12-28");
    const H = { cookie: r.cookie };
    const j = await (await fetch(base + "/davomat?sana=2026-12-28&bolim=b", { headers: H })).text();
    assert.match(j, /Ikkalasi/); assert.doesNotMatch(j, /Kelmagan/, "rahbar boshqa bo'limni ko'rmaydi (?bolim=b bo'lsa ham)");
    assert.equal((await fetch(base + "/smenalar", { headers: H })).status, 403);
    assert.equal((await fetch(base + "/foydalanuvchilar", { headers: H })).status, 403);
    assert.equal((await fetch(base + "/bolim", { method: "POST", headers: H, body: new URLSearchParams({ amal: "qosh", nom: "X" }) })).status, 403);

    const x = await login("xodim", "xodim-parol");
    const XH = { cookie: x.cookie };
    assert.equal((await fetch(base + "/", { headers: XH, redirect: "manual" })).headers.get("location"), "/men");
    assert.equal((await fetch(base + "/davomat", { headers: XH })).status, 403);
    assert.match(await (await fetch(base + "/men?dan=2026-12-28&gacha=2026-12-28", { headers: XH })).text(), /Kech keldi/);

    const a = await login("admin", "p@ss");
    const AH = { cookie: a.cookie };
    const bad = await fetch(base + "/bolim", { method: "POST", redirect: "manual", headers: { ...AH, origin: "http://evil.example" }, body: new URLSearchParams({ amal: "qosh", nom: "X" }) });
    assert.equal(bad.status, 403, "boshqa saytdan kelgan POST rad etiladi");
    const ok = await fetch(base + "/bolim", { method: "POST", redirect: "manual", headers: { ...AH, origin: base }, body: new URLSearchParams({ amal: "qosh", nom: "Kafedra <b>" }) });
    assert.equal(ok.status, 303);
    assert.ok((await admin.departments()).some((d) => d.name === "Kafedra <b>"));
    assert.match(await (await fetch(base + "/xodimlar", { headers: AH })).text(), /Kafedra &lt;b&gt;/);
    const nu = await fetch(base + "/foydalanuvchi", { method: "POST", redirect: "manual", headers: AH,
      body: new URLSearchParams({ amal: "yangi", login: "kad", ism: "Kadr", rol: "kadrlar", parol: "qisqa" }) });
    assert.match(new URL(nu.headers.get("location") ?? "", base).searchParams.get("xato") ?? "", /kamida 8/);
    const csv = await (await fetch(base + "/davomat-davr.csv?dan=2026-12-28&gacha=2026-12-28", { headers: AH })).text();
    assert.match(csv, /"2026-12-28";"2";"Kech";"Buxgalteriya"/);
    const log = await repo.audit({});
    for (const act of ["Kirish rad etildi", "Tizimga kirdi", "Bo'lim qo'shildi", "Eksport"]) assert.ok(log.some((l) => l.action === act), act);
    assert.equal((await fetch(base + "/api/davomat?sana=2026-12-28", { headers: { Authorization: "Basic " + Buffer.from("admin:p@ss").toString("base64") } })).status, 200, "Basic API uchun ishlaydi");
  } finally { srv.close(); }
});
