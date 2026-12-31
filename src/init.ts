// O'rnatishning birinchi qadami: .env bo'lmasa, xavfsiz odatiy qiymatlar bilan yaratadi.
// Port band bo'lsa (masalan boshqa dastur 8090 ni egallagan), keyingi bo'sh portni tanlaydi.
// Qolgan hamma narsa (tashkilot nomi, ish vaqti, administrator, terminallar) brauzerdagi o'rnatish ustasida kiritiladi.
//
//   node --import tsx src/init.ts          .env ni yaratadi (bor bo'lsa tegmaydi)
//   node --import tsx src/init.ts --port   faqat portni chiqaradi (ORNATISH.bat uchun)

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";

function envPort(): number | null {
  if (!existsSync(".env")) return null;
  const m = /^WEB_PORT\s*=\s*(\d+)/m.exec(readFileSync(".env", "utf8"));
  return m ? Number(m[1]) : null;
}

const canListen = (port: number, host?: string) => new Promise<boolean>((resolve) => {
  const s = createServer();
  s.once("error", () => resolve(false));
  s.listen({ port, host, exclusive: true }, () => s.close(() => resolve(true)));
});
// Panel "::" (IPv4 va IPv6 birga) da tinglaydi; boshqa dastur faqat bittasini egallagan bo'lishi ham mumkin.
const free = async (port: number) => (await canListen(port)) && (await canListen(port, "0.0.0.0"));

if (process.argv.includes("--port")) {
  console.log(envPort() ?? 8090);
  process.exit(0);
}

mkdirSync("data", { recursive: true });
mkdirSync("logs", { recursive: true });
if (existsSync(".env")) {
  console.log(`.env bor, o'zgartirilmadi (port ${envPort() ?? 8090}).`);
} else {
  const want = process.argv[2] && /^\d+$/.test(process.argv[2]) ? Number(process.argv[2]) : 8090;
  let port = want;
  while (!(await free(port)) && port < want + 20) port++;
  if (port !== want) console.log(`${want}-port band, ${port} tanlandi.`);
  writeFileSync(".env", [
    "# Face ID nazorati sozlamalari. To'liq ro'yxat va izohlar: .env.example",
    "# Tashkilot nomi, ish vaqti, administrator va terminallar brauzerdagi o'rnatish ustasida kiritiladi.",
    `WEB_PORT=${port}`,
    "# Terminal parollari va Telegram tokenini bazada shifrlash kaliti. Yo'qotmang, zaxira nusxa bilan birga saqlang.",
    `SECRET_KEY=${randomBytes(32).toString("base64url")}`,
    "TZ_OFFSET_MIN=300",
    "",
  ].join("\n"), { mode: 0o600 });
  console.log(`.env yaratildi (port ${port}).`);
}
