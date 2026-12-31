// Ruxsatlar jadvali, paneldan qurilma boshqarish (shifrlangan parol) va sozlamalar.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadDeviceConfigs } from "../src/admin/devices.ts";
import { _setKey, decrypt } from "../src/admin/secrets.ts";
import { effectiveSettings } from "../src/admin/settings.ts";
import { Admin, hashPassword } from "../src/admin/store.ts";
import { MemoryRepo } from "../src/repo/memory.ts";
import { createWebServer } from "../src/web/server.ts";

_setKey("sinov-kaliti");
const defaults = { workStartMin: 540, workEndMin: 1080, workDays: new Set([1, 2, 3, 4, 5, 6]), graceMin: 10 };

async function panel() {
  const repo = new MemoryRepo();
  const admin = new Admin(repo, defaults);
  await admin.saveUsers([
    { login: "kuz", name: "K", role: "kuzatuvchi", departmentIds: [], employeeNo: null, passHash: hashPassword("kuzatuvchi1"), active: true },
  ]);
  const srv = createWebServer(repo, { port: 0, orgName: "Env nomi", user: "admin", password: "p@ss", workStartMin: 540, workEndMin: 1080, lateGraceMin: 10,
    env: { telegramChatIds: [], dailyReportMin: 1110 } });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const cookie = async (l: string, p: string) => (await fetch(base + "/kirish", { method: "POST", redirect: "manual", body: new URLSearchParams({ login: l, parol: p }) }))
    .headers.get("set-cookie")!.split(";")[0];
  const A = { cookie: await cookie("admin", "p@ss") };
  const post = (path: string, body: Record<string, string | string[]>, h = A) => {
    const f = new URLSearchParams();
    for (const [k, v] of Object.entries(body)) for (const x of [v].flat()) f.append(k, x);
    return fetch(base + path, { method: "POST", redirect: "manual", headers: h, body: f });
  };
  const flash = (r: Response) => { const u = new URL(r.headers.get("location") ?? "/", base); return u.searchParams.get("xabar") ?? "XATO: " + u.searchParams.get("xato"); };
  return { repo, admin, srv, base, cookie, A, post, flash };
}

test("Ruxsatlar jadvali: rolga oyna ochiladi va yopiladi, admin doim hamma narsaga ega", async () => {
  const p = await panel();
  try {
    let K = { cookie: await p.cookie("kuz", "kuzatuvchi1") };
    assert.equal((await fetch(p.base + "/qurilmalar", { headers: K })).status, 200, "odatda kuzatuvchi qurilmalarni ko'radi");
    assert.equal((await fetch(p.base + "/smenalar", { headers: K })).status, 403);
    assert.equal((await fetch(p.base + "/ruxsatlar", { headers: K })).status, 403, "ruxsatlar faqat adminga");
    const r = await p.post("/ruxsatlar", { "p.kuzatuvchi": ["jurnal", "smena"], "p.kadrlar": ["jurnal"], "p.rahbar": [], "p.xodim": [] });
    assert.match(p.flash(r), /Saqlandi/);
    K = { cookie: await p.cookie("kuz", "kuzatuvchi1") };
    assert.equal((await fetch(p.base + "/qurilmalar", { headers: K })).status, 403, "olib tashlangan ruxsat");
    assert.equal((await fetch(p.base + "/smenalar", { headers: K })).status, 200, "berilgan ruxsat");
    const home = await (await fetch(p.base + "/", { headers: K })).text();
    assert.doesNotMatch(home, /href="\/qurilmalar"/, "menyuda ham ko'rinmaydi");
    assert.equal((await p.post("/smena", { amal: "saqla", nom: "Kechki", boshi: "14:00", oxiri: "22:00" }, K)).status, 303, "smena ruxsati bilan amal ham ochiq");
    assert.equal((await p.post("/bolim", { amal: "qosh", nom: "X" }, K)).status, 403);
    assert.equal((await fetch(p.base + "/qurilmalar", { headers: p.A })).status, 200, "admin har doim");
    assert.ok((await p.repo.audit({})).some((a) => a.action === "Ruxsatlar o'zgardi" && /\+smena/.test(a.detail ?? "")));
  } finally { p.srv.close(); }
});

test("Qurilmalar: paneldan qo'shish, parol shifrlanadi, tahrirlash parolni saqlaydi, olib tashlash tarixni saqlaydi", async () => {
  const p = await panel();
  try {
    const base = { asl: "", kod: "FT-9", nom: "Yangi kirish", joy: "", host: "127.0.0.1", port: "1", login: "monitor", yonalish: "IN", oquvchi: "1", davomat: "1", faol: "1" };
    assert.match(p.flash(await p.post("/qurilma", { ...base, amal: "saqla" })), /parol kiriting/);
    assert.match(p.flash(await p.post("/qurilma", { ...base, amal: "tekshir", parol: "Sir1!" })), /Javob yo'q/, "yopiq portga ulanish");
    assert.match(p.flash(await p.post("/qurilma", { ...base, amal: "saqla", parol: "Sir1!" })), /Saqlandi/);
    const raw = JSON.stringify(await p.admin.storedDevices());
    assert.doesNotMatch(raw, /Sir1!/, "parol ochiq holda saqlanmaydi");
    const [st] = (await p.admin.storedDevices())!;
    assert.equal(decrypt(st.passwordEnc), "Sir1!");
    assert.equal((await p.repo.listDevices()).find((d) => d.code === "FT-9")?.name, "Yangi kirish", "jadvalga darhol tushadi");
    assert.match(p.flash(await p.post("/qurilma", { ...base, kod: "FT-10", amal: "saqla", parol: "x" })), /boshqa qurilmada/, "bir IP ikki marta yozilmaydi");
    await p.post("/qurilma", { ...base, asl: "FT-9", nom: "Asosiy kirish", amal: "saqla" });
    const [st2] = (await p.admin.storedDevices())!;
    assert.equal(st2.name, "Asosiy kirish");
    assert.equal(decrypt(st2.passwordEnc), "Sir1!", "bo'sh parol eski parolni saqlaydi");
    await p.post("/qurilma", { ...base, asl: "FT-9", amal: "ochir" });
    assert.deepEqual(await p.admin.storedDevices(), []);
    assert.equal((await p.repo.listDevices()).find((d) => d.code === "FT-9")?.enabled, false, "bazadagi qator va tarix qoladi");
    const log = (await p.repo.audit({})).map((a) => a.action);
    for (const a of ["Qurilma qo'shildi", "Qurilma o'zgardi", "Qurilma ro'yxatdan olib tashlandi", "Qurilma ulanishi tekshirildi"]) assert.ok(log.includes(a), a);
  } finally { p.srv.close(); }
});

test("devices.json faqat birinchi marta bazaga ko'chiriladi", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fid-"));
  const file = join(dir, "devices.json");
  writeFileSync(file, JSON.stringify([{ code: "A", name: "Kirish", host: "10.0.0.1", username: "monitor", password: "p1", direction: "IN" }]));
  const admin = new Admin(new MemoryRepo(), defaults);
  const a = await loadDeviceConfigs(admin, file);
  assert.equal(a.imported, true); assert.equal(a.devices[0].password, "p1");
  writeFileSync(file, "[]");
  const b = await loadDeviceConfigs(admin, file);
  assert.equal(b.imported, false); assert.equal(b.devices.length, 1, "keyin fayl emas, baza ishlatiladi");
});

test("Sozlamalar: tashkilot nomi, shifrlangan token, hisobot vaqti; .env qiymati zaxira", async () => {
  const p = await panel();
  try {
    assert.match(await (await fetch(p.base + "/", { headers: p.A })).text(), /Env nomi/);
    const tok = "123456789:AAEhBP0av28RaSiR7R3XqjzAAEhBP0av28R";
    assert.match(p.flash(await p.post("/sozlamalar", { tashkilot: "Yangi nom", token: "yaroqsiz", chatlar: "", hisobot_rejim: "env" })), /BotFather/);
    assert.match(p.flash(await p.post("/sozlamalar", { tashkilot: "Yangi nom", token: tok, chatlar: "-1001234567890, 55555", hisobot_rejim: "vaqt", hisobot: "17:45" })), /Saqlandi/);
    assert.doesNotMatch(JSON.stringify(await p.admin.settings()), /AAEhBP0/, "token ochiq saqlanmaydi");
    const env = { orgName: "Env nomi", telegramChatIds: [], dailyReportMin: 1110 };
    const e = await effectiveSettings(p.admin, env);
    assert.deepEqual([e.orgName, e.telegramToken, e.telegramChatIds, e.dailyReportMin], ["Yangi nom", tok, ["-1001234567890", "55555"], 17 * 60 + 45]);
    const page = await (await fetch(p.base + "/sozlamalar", { headers: p.A })).text();
    assert.ok(page.includes("<small>Yangi nom</small>"), "tashkilot nomi sarlavhada"); assert.doesNotMatch(page, /AAEhBP0av28RaSiR/, "token sahifada ko'rinmaydi");
    await p.post("/sozlamalar", { tashkilot: "", token: "", chatlar: "", hisobot_rejim: "yoq" });
    const e2 = await effectiveSettings(p.admin, env);
    assert.deepEqual([e2.orgName, e2.telegramToken, e2.dailyReportMin], ["Env nomi", tok, null], "bo'sh nom .env ga qaytadi, token saqlanib qoladi");
    const K = { cookie: await p.cookie("kuz", "kuzatuvchi1") };
    assert.equal((await fetch(p.base + "/sozlamalar", { headers: K })).status, 403);
  } finally { p.srv.close(); }
});

test("Tugma bosilganda formadagi yashirin amal emas, tugmaning amali bajariladi", async () => {
  const p = await panel();
  try {
    const f = new URLSearchParams([["amal", "saqla"], ["tashkilot", "X"], ["amal", "sinov"]]);
    const r = await fetch(p.base + "/sozlamalar", { method: "POST", redirect: "manual", headers: p.A, body: f });
    assert.match(new URL(r.headers.get("location")!, p.base).searchParams.get("xato") ?? "", /tokeni yoki chat ID kiritilmagan/, "sinov ishladi, saqlash emas");
    await p.admin.saveUsers([...(await p.admin.users()), { login: "u1", name: "U", role: "kuzatuvchi", departmentIds: [], employeeNo: null, passHash: hashPassword("12345678"), active: true }]);
    const f2 = new URLSearchParams([["login", "u1"], ["amal", "saqla"], ["ism", "U"], ["rol", "kuzatuvchi"], ["amal", "ochir"]]);
    await fetch(p.base + "/foydalanuvchi", { method: "POST", redirect: "manual", headers: p.A, body: f2 });
    assert.equal((await p.admin.users()).find((u) => u.login === "u1")?.active, false, "faolsizlantirish ishlaydi");
  } finally { p.srv.close(); }
});

test("O'rnatish ustasi: sozlanmagan tizim ustaga yo'naltiradi, kod/localhost, keyin yopiladi; zaxira nusxa", async () => {
  const { SqliteRepo } = await import("../src/repo/sqlite.ts");
  const dir = mkdtempSync(join(tmpdir(), "fid-w-"));
  const repo = new SqliteRepo(join(dir, "db.sqlite")); await repo.init();
  const srv = createWebServer(repo, { port: 0, user: "admin", password: "", workStartMin: 540, lateGraceMin: 10 });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const form = (o: Record<string, string | string[]>) => { const f = new URLSearchParams(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };
  try {
    assert.equal((await fetch(base + "/davomat", { redirect: "manual" })).headers.get("location"), "/ornatish");
    const pg = await (await fetch(base + "/ornatish")).text();
    assert.match(pg, /Tizimni o'rnatish/); assert.doesNotMatch(pg, /O'rnatish kodi/, "shu kompyuterdan kod so'ralmaydi");
    const good = { nom: "5-poliklinika", tur: "tibbiyot", boshi: "08:00", oxiri: "17:00", shanba: "13:00", dam: ["7"], bolimlar: "Qabulxona\nLaboratoriya\nKafedra: ...",
      ism: "Bosh admin", login: "boss", parol: "uzun-parol-1", parol2: "uzun-parol-1" };
    const bad = await fetch(base + "/ornatish", { method: "POST", redirect: "manual", body: form({ ...good, parol2: "boshqa" }) });
    assert.equal(bad.status, 400); assert.match(await bad.text(), /bir xil emas/);
    const ok = await fetch(base + "/ornatish", { method: "POST", redirect: "manual", body: form(good) });
    assert.equal(ok.status, 303); assert.match(ok.headers.get("location") ?? "", /^\/qurilma/);
    const cookie = ok.headers.get("set-cookie")!.split(";")[0];
    assert.equal((await fetch(base + "/ornatish", { redirect: "manual" })).headers.get("location"), "/", "ikkinchi marta ochilmaydi");
    const admin = new Admin(repo, defaults);
    assert.deepEqual((await admin.departments()).map((d) => d.name), ["Laboratoriya", "Qabulxona"], "namuna qatori ('...') qo'shilmaydi");
    const [base0] = await admin.shifts();
    assert.deepEqual([base0.startMin, base0.endMin, base0.saturdayEndMin, base0.daysOff], [480, 1020, 780, [7]]);
    assert.equal((await effectiveSettings(admin, { orgName: "", telegramChatIds: [], dailyReportMin: null })).orgName, "5-poliklinika");
    const home = await fetch(base + "/", { headers: { cookie } });
    assert.equal(home.status, 200); assert.match(await home.text(), /5-poliklinika/);
    const z = await fetch(base + "/zaxira", { headers: { cookie } });
    assert.equal(z.status, 200);
    const bytes = Buffer.from(await z.arrayBuffer());
    assert.equal(bytes.subarray(0, 15).toString(), "SQLite format 3", "zaxira haqiqiy SQLite fayli");
  } finally { srv.close(); await repo.close(); }
});
