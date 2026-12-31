// Telegram bot: kod bilan ulash, xodim va rahbar buyruqlari, kirdi-chiqdi xabari. Soxta Telegram API bilan.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { _setKey, encrypt } from "../src/admin/secrets.ts";
import { Admin, hashPassword } from "../src/admin/store.ts";
import { MemoryRepo } from "../src/repo/memory.ts";
import type { NewEvent } from "../src/repo/types.ts";
import { botLinks, newBotCode, TelegramBot } from "../src/telegram/bot.ts";
import { localDayRange } from "../src/time.ts";

_setKey("bot-sinov");
const at = (h: number, m = 0) => new Date(localDayRange("2026-12-28")[0].getTime() + (h * 60 + m) * 60_000);

async function fakeTelegram() {
  const sent: { chat_id: number; text: string; kb?: { text: string; callback_data: string }[][]; edit?: boolean }[] = [];
  const files: { chat_id: number; body: string }[] = [];
  let queue: any[] = [];
  let uid = 0;
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const m = /\/bot([^/]+)\/(\w+)$/.exec(req.url ?? "");
      let j: any = {};
      try { j = body ? JSON.parse(body) : {}; } catch { j = { raw: body }; }
      const ok = (result: unknown) => res.end(JSON.stringify({ ok: true, result }));
      if (m?.[1] !== "123:TOKEN") { res.statusCode = 401; return res.end(JSON.stringify({ ok: false, description: "Unauthorized" })); }
      if (m[2] === "getMe") return ok({ username: "demo_bot" });
      if (m[2] === "sendMessage" || m[2] === "editMessageText") { sent.push({ chat_id: j.chat_id, text: j.text, kb: j.reply_markup?.inline_keyboard, edit: m[2] === "editMessageText" }); return ok({ message_id: sent.length }); }
      if (m[2] === "answerCallbackQuery" || m[2] === "setMyCommands") return ok(true);
      if (m[2] === "sendDocument") { const chat = /name="chat_id"\s+(-?\d+)/.exec(j.raw)?.[1]; files.push({ chat_id: Number(chat), body: j.raw }); return ok({}); }
      if (m[2] === "getUpdates") { const u = queue.filter((x) => x.update_id >= (j.offset ?? 0)); queue = []; return ok(u); }
      res.statusCode = 404; res.end("{}");
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const say = (chat: number, text: string, type = "private") => queue.push({ update_id: ++uid, message: { chat: { id: chat, type }, from: { first_name: "Test" }, text } });
  const press = (chat: number, data: string) => queue.push({ update_id: ++uid, callback_query: { id: `q${uid}`, data, message: { message_id: 7, chat: { id: chat, type: "private" } } } });
  return { srv, sent, files, say, press, base: `http://127.0.0.1:${(srv.address() as any).port}` };
}

test("Bot: kod bilan ulanadi, xodim /men, rahbar faqat o'z bo'limi, begonaga ma'lumot bermaydi", async () => {
  const tg = await fakeTelegram();
  const repo = new MemoryRepo();
  const [dev] = await repo.syncDevices([{ code: "K", name: "Kirish", adapter: "mock", host: "10.0.0.1", direction: "IN" }]);
  await repo.upsertPersons([{ employeeNo: "1", name: "Aziz" }, { employeeNo: "2", name: "Dilnoza" }, { employeeNo: "3", name: "Bekzod" }]);
  const admin = new Admin(repo, { workStartMin: 540, workEndMin: 1080, workDays: new Set([1, 2, 3, 4, 5, 6]), graceMin: 10 });
  await admin.saveDepartments([{ id: "a", name: "Buxgalteriya" }, { id: "b", name: "Kafedra" }]);
  await admin.saveProfile({ employeeNo: "1", departmentId: "a" }); await admin.saveProfile({ employeeNo: "2", departmentId: "a" });
  await admin.saveProfile({ employeeNo: "3", departmentId: "b" });
  await admin.saveUsers([{ login: "rahbar", name: "Rahbar", role: "rahbar", departmentIds: ["a"], employeeNo: null, passHash: hashPassword("x".repeat(8)), active: true }]);
  await admin.saveSettings({ telegramTokenEnc: encrypt("123:TOKEN") });
  let serial = 0;
  const ev = (emp: string, time: Date): NewEvent => ({ serialNo: ++serial, time, major: 5, minor: 75, result: "PASS", label: "Yuz", direction: "IN", employeeNo: emp, name: null, cardNo: null, readerNo: 1, verifyMode: null });
  await repo.insertEvents(dev.id, [ev("1", at(9, 25)), ev("3", at(8, 50))]);
  let now = at(12);
  const bot = new TelegramBot({ repo, admin, env: { orgName: "", telegramChatIds: [], dailyReportMin: null }, apiBase: tg.base, now: () => now, log: () => {} });
  const last = (chat: number) => tg.sent.filter((s) => s.chat_id === chat).at(-1)?.text ?? "";
  try {
    tg.say(500, "/bugun"); await bot.pollOnce();
    assert.doesNotMatch(last(500), /Keldi/, "ulanmagan chatga ma'lumot yo'q");
    tg.say(500, "/start 000000"); await bot.pollOnce();
    assert.match(last(500), /noto'g'ri/);
    tg.say(-900, "/bugun", "group"); await bot.pollOnce();
    assert.equal(last(-900), "", "guruhda buyruqqa javob yo'q");

    const kx = await newBotCode(admin, { employeeNo: "1", name: "Aziz" });
    tg.say(501, `/start ${kx.code}`); await bot.pollOnce();
    assert.match(last(501), /Ulandi: Aziz/);
    tg.say(502, kx.code); await bot.pollOnce();
    assert.match(last(502), /noto'g'ri yoki muddati/, "kod bir marta ishlaydi");
    tg.say(501, "/men"); await bot.pollOnce();
    assert.match(last(501), /Bugun: Kech keldi, keldi 09:25 \(25 daq kech\)/);
    tg.say(501, "/bugun"); await bot.pollOnce();
    assert.match(last(501), /ruxsatingiz yo'q/, "oddiy xodim umumiy ro'yxatni ko'rmaydi");

    const kr = await newBotCode(admin, { login: "rahbar", name: "Rahbar" });
    tg.say(600, `/start ${kr.code}`); await bot.pollOnce();
    tg.say(600, "/kelmadi"); await bot.pollOnce();
    assert.match(last(600), /Dilnoza/); assert.doesNotMatch(last(600), /Bekzod/, "rahbar faqat o'z bo'limi");
    tg.say(600, "/kech"); await bot.pollOnce();
    assert.match(last(600), /Aziz · Buxgalteriya · 09:25 \(25 daq\)/);
    tg.say(600, "/bugun"); await bot.pollOnce();
    assert.match(last(600), /Keldi: 1 \/ 2/);

    // Kirdi-chiqdi xabari: birinchi chaqiruv faqat eslab qoladi, keyingi yangi o'tish yuboriladi.
    await bot.notifyPasses();
    await repo.insertEvents(dev.id, [ev("1", at(12, 5))]);
    now = at(12, 6);
    await bot.notifyPasses();
    assert.match(last(501), /Kirdingiz: 12:05, Kirish/);
    tg.say(501, "/xabarlar"); await bot.pollOnce();
    await repo.insertEvents(dev.id, [ev("1", at(12, 7))]);
    await bot.notifyPasses();
    assert.match(last(501), /o'chirildi/, "xabar o'chirilgandan keyin yangi o'tish yuborilmaydi");

    // Tugmali menyu: rahbar.
    tg.say(600, "Menyu"); await bot.pollOnce();
    const menu = tg.sent.filter((x) => x.chat_id === 600).at(-1)!;
    const datas = menu.kb!.flat().map((b) => b.callback_data);
    for (const d of ["d", "l:abs:0", "l:late:0", "find", "dates", "depts", "xl"]) assert.ok(datas.includes(d), d);
    tg.press(600, "l:late:0"); await bot.pollOnce();
    const late = tg.sent.filter((x) => x.chat_id === 600).at(-1)!;
    assert.equal(late.edit, true, "tugma bosilganda xabar yangilanadi");
    assert.match(late.text, /Kech kelganlar, bugun: 1/); assert.ok(late.kb!.flat().some((b) => b.callback_data === "p:1"), "odam tugmasi");
    tg.press(600, "p:1"); await bot.pollOnce();
    assert.match(last(600), /^Aziz/); assert.match(last(600), /Bugun: Kech keldi/);
    tg.press(600, "p:3"); await bot.pollOnce();
    assert.match(last(600), /ruxsatingiz yo'q/, "boshqa bo'lim xodimi kartasi ochilmaydi");
    tg.press(600, "b:b"); await bot.pollOnce();
    assert.doesNotMatch(last(600), /Kafedra/, "ruxsatsiz bo'limni tanlab bo'lmaydi");
    tg.say(600, "dilno"); await bot.pollOnce();
    assert.match(last(600), /^Dilnoza/, "ism bo'yicha qidiruv, bitta natija darhol karta");
    tg.say(600, "bekzod"); await bot.pollOnce();
    assert.match(last(600), /topilmadi/, "o'z bo'limi tashqarisidagi odam qidiruvda chiqmaydi");
    tg.press(600, "x:t:2026-12"); await bot.pollOnce();
    const f = tg.files.at(-1)!;
    assert.equal(f.chat_id, 600); assert.match(f.body, /tabel-2026-12\.csv/); assert.match(f.body, /Aziz/); assert.doesNotMatch(f.body, /Bekzod/);
    tg.press(501, "l:abs:0"); await bot.pollOnce();
    assert.doesNotMatch(last(501), /Kelmagan/, "oddiy xodim rahbar tugmasini bosa olmaydi");
    tg.press(999, "d"); await bot.pollOnce();
    assert.equal(last(999), "", "ulanmagan chatga javob yo'q");
    assert.ok((await repo.audit({})).some((x) => x.action === "Eksport (Telegram)"));

    tg.say(501, "/uzish"); await bot.pollOnce();
    assert.deepEqual((await botLinks(admin)).map((l) => l.login), ["rahbar"]);
    assert.ok((await repo.audit({})).some((a) => a.action === "Telegram ulandi"));
  } finally { tg.srv.close(); }
});
