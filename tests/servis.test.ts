// Parolni unutganda: o'z parolini almashtirish, kompyuterda tiklangan parol (majburiy almashtirish) va servis kodi.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { Admin, hashPassword, verifyPassword } from "../src/admin/store.ts";
import { MemoryRepo } from "../src/repo/memory.ts";
import { parseRequest, ServiceDesk, signedText, verifyResponse } from "../src/servis/index.ts";
import { createWebServer } from "../src/web/server.ts";

const defaults = { workStartMin: 540, workEndMin: 1080, workDays: new Set([1, 2, 3, 4, 5, 6]), graceMin: 10 };
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pub = (publicKey.export({ format: "jwk" }) as { x: string }).x;
const answer = (req: string) => sign(null, Buffer.from(signedText(req)), privateKey).toString("base64url");

async function panel(withKey = true) {
  const repo = new MemoryRepo();
  const admin = new Admin(repo, defaults);
  await admin.saveUsers([
    { login: "boss", name: "Rahbar", role: "admin", departmentIds: [], employeeNo: null, passHash: hashPassword("eskiparol1"), active: true },
    { login: "kadr", name: "Kadr", role: "kadrlar", departmentIds: [], employeeNo: null, passHash: hashPassword("vaqtinchalik"), active: true, mustChange: true },
  ]);
  const srv = createWebServer(repo, { port: 0, orgName: "Sinov", user: "admin", password: "", workStartMin: 540, workEndMin: 1080, lateGraceMin: 10,
    env: { telegramChatIds: [], dailyReportMin: null }, servicePublicKey: withKey ? pub : "" });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const login = async (l: string, p: string) => (await fetch(base + "/kirish", { method: "POST", redirect: "manual", body: new URLSearchParams({ login: l, parol: p }) }))
    .headers.get("set-cookie")?.split(";")[0] ?? null;
  const post = (path: string, body: Record<string, string>, cookie?: string | null) =>
    fetch(base + path, { method: "POST", redirect: "manual", headers: cookie ? { cookie } : {}, body: new URLSearchParams(body) });
  return { repo, admin, srv, base, login, post };
}

test("So'rov va javob kodi: faqat maxfiy kalit bilan, faqat shu so'rovga, bir marta", () => {
  const desk = new ServiceDesk(pub);
  const now = new Date("2026-12-30T10:00:00Z");
  const req = desk.request("ABCDEFGH", now);
  assert.match(req, /^FID1-ABCDEFGH-[A-Z2-9]{8}-[0-9a-z]+$/);
  assert.equal(desk.request("ABCDEFGH", new Date(now.getTime() + 60_000)), req, "sahifa yangilansa kod o'zgarmaydi");
  assert.deepEqual(parseRequest(req.toLowerCase())?.installId, "ABCDEFGH", "kichik harf bilan yozilsa ham o'qiladi");
  const other = generateKeyPairSync("ed25519").privateKey;
  assert.equal(desk.redeem(sign(null, Buffer.from(signedText(req)), other).toString("base64url"), now), null, "boshqa kalit");
  assert.equal(desk.redeem(answer(req.replace(/.$/, "x")), now), null, "boshqa so'rov");
  assert.equal(verifyResponse(req, answer(req), pub), true);
  const late = new ServiceDesk(pub);
  const r2 = late.request("ABCDEFGH", now);
  assert.equal(late.redeem(answer(r2), new Date(now.getTime() + 61 * 60_000)), null, "1 soatdan keyin");
  const a = answer(req);
  assert.equal(desk.redeem(` ${a.slice(0, 40)}\n${a.slice(40)} `, now), req, "bo'shliq va qatorlar e'tiborsiz");
  assert.equal(desk.redeem(a, now), null, "bir martalik");
  assert.equal(new ServiceDesk("").available, false, "kalitsiz yig'ilmada servis yo'q");
});

test("Panel: servis kodi bilan 1 soatlik kirish, audit, o'chirilsa ishlamaydi", async () => {
  const p = await panel();
  try {
    const page = await (await fetch(p.base + "/servis")).text();
    const req = /FID1-[A-Z2-9]{8}-[A-Z2-9]{8}-[0-9a-z]+/.exec(page)?.[0];
    assert.ok(req, "so'rov kodi ko'rsatiladi");
    assert.match(page, /Parolni tiklash/);
    assert.equal((await p.post("/servis", { javob: "notogri" })).status, 401);
    const ok = await p.post("/servis", { javob: answer(req!) });
    assert.equal(ok.status, 303);
    const cookie = ok.headers.get("set-cookie")!;
    assert.match(cookie, /Max-Age=3600/);
    const S = cookie.split(";")[0];
    const users = await fetch(p.base + "/foydalanuvchilar", { headers: { cookie: S } });
    assert.equal(users.status, 200);
    assert.match(await users.text(), /Servis rejimi/);
    assert.equal((await p.post("/servis", { javob: answer(req!) })).status, 401, "ikkinchi marta ishlamaydi");
    const audit = await p.repo.audit({});
    assert.ok(audit.some((a) => a.action === "Servis kirishi" && a.actor === "@servis"));
    assert.ok(audit.some((a) => a.action === "Servis kodi rad etildi"));
    // Servis orqali administratorning parolini almashtirish.
    const r = await p.post("/foydalanuvchi", { amal: "saqla", login: "boss", rol: "admin", ism: "Rahbar", parol: "yangiparol9" }, S);
    assert.equal(r.status, 303);
    assert.ok(await p.login("boss", "yangiparol9"));
    // Tashkilot servis kirishini o'chiradi: ochiq servis sessiyasi ham yopiladi.
    const B = await p.login("boss", "yangiparol9");
    await p.post("/sozlamalar", { amal: "servis" }, B);
    assert.equal((await p.admin.settings()).serviceAccessOff, true);
    assert.equal((await fetch(p.base + "/foydalanuvchilar", { headers: { cookie: S }, redirect: "manual" })).status, 401);
    assert.doesNotMatch(await (await fetch(p.base + "/servis")).text(), /FID1-/);
    assert.equal((await p.post("/servis", { javob: "x" })).status, 403);
    await p.post("/sozlamalar", { amal: "servis", servis: "1" }, B);
    assert.equal((await p.admin.settings()).serviceAccessOff, null);
  } finally { p.srv.close(); }
});

test("Servis kaliti bo'lmasa faqat kompyuterda tiklash yo'riqnomasi", async () => {
  const p = await panel(false);
  try {
    const page = await (await fetch(p.base + "/servis")).text();
    assert.match(page, /Parolni tiklash/);
    assert.doesNotMatch(page, /FID1-/);
    assert.equal((await p.post("/servis", { javob: "x" })).status, 403);
  } finally { p.srv.close(); }
});

test("Mavzu: yorug'/qorong'i cookie, avto cookie'ni o'chiradi", async () => {
  const p = await panel();
  try {
    const dark = await fetch(p.base + "/mavzu?m=dark", { redirect: "manual" });
    assert.match(dark.headers.get("set-cookie")!, /^mavzu=dark;.*Max-Age=31536000/);
    assert.match(await (await fetch(p.base + "/kirish", { headers: { cookie: "mavzu=dark" } })).text(), /<html lang="uz" data-theme="dark"/);
    assert.match(await (await fetch(p.base + "/kirish", { headers: { cookie: "til=ru; mavzu=light" } })).text(), /<html lang="ru" data-theme="light"/);
    assert.match(await (await fetch(p.base + "/kirish", { headers: { cookie: "mavzu=<x>" } })).text(), /<html lang="uz"><head>/, "noma'lum qiymat: avto");
    assert.match((await fetch(p.base + "/mavzu?m=auto", { redirect: "manual" })).headers.get("set-cookie")!, /^mavzu=;.*Max-Age=0/);
  } finally { p.srv.close(); }
});

test("Tiklangan parol: kirgach yangi parol qo'ymaguncha boshqa sahifa ochilmaydi", async () => {
  const p = await panel();
  try {
    const K = await p.login("kadr", "vaqtinchalik");
    assert.ok(K);
    const home = await fetch(p.base + "/", { headers: { cookie: K! }, redirect: "manual" });
    assert.equal(home.status, 303);
    assert.equal(home.headers.get("location"), "/parolim");
    assert.match(await (await fetch(p.base + "/parolim", { headers: { cookie: K! } })).text(), /Parolingiz tiklangan/);
    const bad = await p.post("/parolim", { eski: "xato", yangi: "yangi12345", takror: "yangi12345" }, K);
    assert.match(bad.headers.get("location")!, /xato=/);
    const diff = await p.post("/parolim", { eski: "vaqtinchalik", yangi: "yangi12345", takror: "boshqa1234" }, K);
    const msg = (r: Response) => { const u = new URL(r.headers.get("location")!, p.base); return u.searchParams.get("xabar") ?? u.searchParams.get("xato"); };
    assert.match(msg(diff)!, /bir xil emas/);
    const ok = await p.post("/parolim", { eski: "vaqtinchalik", yangi: "yangi12345", takror: "yangi12345" }, K);
    assert.equal(msg(ok), "Parol almashtirildi");
    const u = (await p.admin.users()).find((x) => x.login === "kadr")!;
    assert.equal(u.mustChange, undefined);
    assert.ok(verifyPassword("yangi12345", u.passHash));
    assert.equal((await fetch(p.base + "/", { headers: { cookie: K! }, redirect: "manual" })).status, 200, "endi panel ochiladi");
  } finally { p.srv.close(); }
});
