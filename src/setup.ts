// Yangi joyga o'rnatish yordamchisi: savol-javob bilan .env va devices.json ni yozadi.
// npm run setup

import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseHHMM, parseWorkDays } from "./time.ts";
import type { DeviceConfig, Direction } from "./types.ts";

const rl = createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();

async function ask(q: string, def = "", check?: (v: string) => void): Promise<string> {
  for (;;) {
    process.stdout.write(`${q}${def ? ` [${def}]` : ""}: `);
    const r = await lines.next();
    if (r.done) throw new Error("Sozlash to'xtatildi, hech narsa yozilmadi.");
    const v = r.value.trim() || def;
    try { check?.(v); return v; } catch (e) { console.log(`  ${(e as Error).message}`); }
  }
}
const required = (v: string) => { if (!v) throw new Error("Bo'sh bo'lmasin"); };
const yes = async (q: string, def: "ha" | "yo'q") => /^(h|y$|yes|1)/i.test(await ask(`${q} (ha/yo'q)`, def));
const noQuote = (v: string) => { if (v.includes("'")) throw new Error("' belgisi ishlatilmasin"); };
const line = (k: string, v: string) => `${k}=${/^[\w.,:-]*$/.test(v) ? v : `'${v}'`}`;

function save(file: string, text: string) {
  if (existsSync(file)) {
    const bak = `${file}.${new Date().toISOString().replace(/[:.]/g, "-")}.bak`;
    copyFileSync(file, bak);
    console.log(`Eski ${file} saqlab qo'yildi: ${bak}`);
  }
  writeFileSync(file, text, { mode: 0o600 });
}

console.log("Face ID nazorati: sozlash. Enter bosilsa, qavsdagi qiymat olinadi.\n");
if (existsSync(".env") || existsSync("devices.json")) {
  if (!await yes("Sozlamalar allaqachon bor. Yangidan yozilsinmi? Eskisi nusxalanadi", "yo'q")) process.exit(0);
}
const org = await ask("Tashkilot nomi", "", (v) => { required(v); noQuote(v); });
const generated = randomBytes(9).toString("base64url");
const webPassword = await ask("Panel paroli (kamida 8 belgi, Enter: tasodifiy)", generated, (v) => {
  noQuote(v); if (v.length < 8) throw new Error("Kamida 8 belgi bo'lsin");
});
const start = await ask("Ish boshlanishi", "09:00", (v) => { parseHHMM(v); });
const end = await ask("Ish tugashi", "18:00", (v) => { parseHHMM(v); });
const days = await ask("Ish kunlari (1 dushanba, 7 yakshanba)", "1-6", (v) => { parseWorkDays(v); });
const token = await ask("Telegram bot tokeni (kerak bo'lmasa Enter)", "", noQuote);
const chat = token ? await ask("Telegram chat ID", "", (v) => { required(v); noQuote(v); }) : "";

const devices: DeviceConfig[] = [];
do {
  console.log(`\n${devices.length + 1}-terminal`);
  const name = await ask("  Nomi (masalan Asosiy kirish)", "", required);
  const host = await ask("  IP manzili", "", (v) => {
    if (!/^[A-Za-z0-9.-]+$/.test(v)) throw new Error("Faqat IP manzil yoki nom yozing, http:// kerak emas");
  });
  const port = Number(await ask("  Port", "80", (v) => { if (!/^\d+$/.test(v) || +v < 1 || +v > 65535) throw new Error("Port 1-65535"); }));
  const username = await ask("  Terminal logini", "monitor");
  const password = await ask("  Terminal paroli", "", required);
  const d = await ask("  Yo'nalish: 1 kirish, 2 chiqish, 3 ikkalasi", "3", (v) => { if (!/^[123]$/.test(v)) throw new Error("1, 2 yoki 3"); });
  const attendance = await yes("  Ish davomatiga kirsinmi", "ha");
  devices.push({ code: `FT-${devices.length + 1}`, name, adapter: "hikvision", host, port, username, password,
    direction: (["IN", "OUT", "BOTH"] as Direction[])[+d - 1], attendance });
} while (await yes("Yana terminal bormi", "yo'q"));

save(".env", [
  line("ORG_NAME", org), line("WEB_USER", "admin"), line("WEB_PASSWORD", webPassword),
  line("WORK_START", start), line("WORK_END", end), line("WORK_DAYS", days), line("TELEGRAM_BOT_TOKEN", token), line("TELEGRAM_CHAT_ID", chat),
  "# Qolgan sozlamalar va izohlar: .env.example",
  "# Terminal parollari va Telegram tokenini bazada shifrlash kaliti. Yo'qotmang:", line("SECRET_KEY", randomBytes(32).toString("base64url")),
  "# Faqat Docker uchun (baza paroli):", line("DB_PASSWORD", randomBytes(18).toString("base64url")), "",
].join("\n"));
save("devices.json", JSON.stringify(devices, null, 2) + "\n");
console.log(`\nTayyor. Panel logini: admin, paroli: ${webPassword}\nTekshirish: npm run check\nIshga tushirish: npm start`);
rl.close();
