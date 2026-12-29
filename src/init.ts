// O'rnatishning birinchi qadami: .env bo'lmasa, xavfsiz odatiy qiymatlar bilan yaratadi.
// Qolgan hamma narsa (tashkilot nomi, ish vaqti, administrator, terminallar) brauzerdagi o'rnatish ustasida kiritiladi.
// npm run init

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

mkdirSync("data", { recursive: true });
mkdirSync("logs", { recursive: true });
if (existsSync(".env")) {
  console.log(".env bor, o'zgartirilmadi.");
} else {
  const port = process.argv[2] && /^\d+$/.test(process.argv[2]) ? process.argv[2] : "8090";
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
