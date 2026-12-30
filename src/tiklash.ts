// Parolni kompyuterning o'zida tiklash (internetsiz). Start menyusi: Face ID nazorati -> Parolni tiklash.
// Administrator huquqi kerak (windows\parol-tiklash.ps1 so'raydi): kompyuterni boshqaradigan odam bazaga baribir ega.
//
//   node --import tsx src/tiklash.ts                  ro'yxatdan tanlash
//   node --import tsx src/tiklash.ts --login admin    shu foydalanuvchiga vaqtinchalik parol
//
// Vaqtinchalik parol beriladi; keyingi kirishda yangi parol qo'yish majburiy. Audit jurnalga yoziladi.

import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Admin, hashPassword } from "./admin/store.ts";
import { ROLE_NAMES, type User } from "./admin/types.ts";
import { makeRepo } from "./build.ts";
import { loadConfig } from "./config.ts";
import { randomCode } from "./servis/index.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const cfg = loadConfig();
const repo = makeRepo(cfg);
await repo.init();
const admin = new Admin(repo, { workStartMin: cfg.workStartMin, workEndMin: cfg.workEndMin, workDays: cfg.workDays, graceMin: cfg.lateGraceMin });

const rl = createInterface({ input: process.stdin, output: process.stdout });
const done = async (code: number) => { rl.close(); await repo.close(); process.exit(code); };
const argLogin = (() => { const i = process.argv.indexOf("--login"); return i > 0 ? process.argv[i + 1] : null; })();

console.log("\n  Face ID nazorati: parolni tiklash\n  =================================\n");
const users = await admin.users();
if (!users.length) {
  console.log("Panelda hali foydalanuvchi yo'q. Brauzerda panelni oching: o'rnatish ustasi administrator hisobini yaratadi.");
  await done(0);
}

let u: User | undefined;
if (argLogin) {
  u = users.find((x) => x.login === argLogin);
  if (!u) { console.log(`"${argLogin}" topilmadi.`); await done(1); }
} else {
  const list = [...users].sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin") || a.login.localeCompare(b.login));
  list.forEach((x, i) => console.log(`  ${String(i + 1).padStart(2)}. ${x.login.padEnd(20)} ${x.name}  (${ROLE_NAMES[x.role]}${x.active ? "" : ", o'chirilgan"})`));
  const a = (await rl.question("\nQaysi foydalanuvchi? Raqamini yozing (bo'sh: chiqish): ")).trim();
  if (!a) await done(0);
  u = list[Number(a) - 1];
  if (!u) { console.log("Bunday raqam yo'q."); await done(1); }
}

const temp = randomCode(10);
const all = await admin.users();
const target = all.find((x) => x.login === u!.login)!;
target.passHash = hashPassword(temp);
target.mustChange = true;
const wasOff = !target.active;
target.active = true;
await admin.saveUsers(all);
await admin.log("kompyuter", "Parol kompyuterda tiklandi", target.login, wasOff ? "hisob qayta yoqildi" : null, null);

console.log(`\nTayyor. ${target.login} uchun vaqtinchalik parol:\n\n      ${temp}\n`);
console.log("Panelga shu parol bilan kiring: tizim darhol yangi parol qo'yishni so'raydi.");
if (wasOff) console.log("Bu hisob o'chirilgan edi, endi yoqildi.");
await done(0);
