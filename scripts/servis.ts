// Dastur muallifining servis vositasi. Faqat muallif kompyuterida ishlatiladi.
//
//   npm run servis -- init               bir marta: kalit juftligi yaratiladi
//   npm run servis -- kod FID1-...       tashkilot yuborgan so'rov kodiga javob kodi
//
// Maxfiy kalit: %USERPROFILE%\.faceid-servis\servis-kalit.pem (yoki FACEID_SERVIS_KALIT).
// U repoga tushmaydi. Ochiq kalit src/servis/kalit.ts ga yoziladi va dastur bilan tarqatiladi.
// MAXFIY KALITNI YO'QOTMANG va hech kimga bermang: u bilan barcha o'rnatishlarga servis kirishi mumkin.

import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseRequest, REQUEST_TTL_MS, signedText } from "../src/servis/index.ts";

const keyFile = process.env.FACEID_SERVIS_KALIT || join(homedir(), ".faceid-servis", "servis-kalit.pem");
const pubFile = resolve(import.meta.dirname, "..", "src", "servis", "kalit.ts");
const [cmd, arg] = process.argv.slice(2);

if (cmd === "init") {
  if (existsSync(keyFile)) { console.error(`Kalit allaqachon bor: ${keyFile}\nYangisi kerak bo'lsa, eskisini o'zingiz boshqa joyga oling (eski o'rnatishlar faqat eski kalitni taniydi).`); process.exit(1); }
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  const x = (publicKey.export({ format: "jwk" }) as { x: string }).x;
  writeFileSync(pubFile, `// Servis kirishining ochiq kaliti (npm run servis -- init yozadi). Maxfiy qismi faqat dastur muallifida.
// Bo'sh bo'lsa, servis kirishi o'chiq: faqat kompyuterda parolni tiklash ishlaydi.
export const SERVICE_PUBLIC_KEY = ${JSON.stringify(x)};
`);
  console.log(`Kalit yaratildi.\n  Maxfiy (o'zingizda saqlang, zaxira oling): ${keyFile}\n  Ochiq (dastur ichida): ${pubFile}`);
  console.log("Endi yangi Setup.exe yig'ing: shu versiyadan boshlab o'rnatishlar servis kodini taniydi.");
  process.exit(0);
}

if (cmd === "kod" && arg) {
  const req = parseRequest(arg);
  if (!req) { console.error("So'rov kodi noto'g'ri. Ko'rinishi: FID1-XXXXXXXX-XXXXXXXX-xxxxx"); process.exit(1); }
  if (!existsSync(keyFile)) { console.error(`Maxfiy kalit topilmadi: ${keyFile}`); process.exit(1); }
  const code = arg.trim().toUpperCase().replace(/-([0-9A-Z]+)$/, (_, t: string) => `-${t.toLowerCase()}`);
  const age = Date.now() - req.createdAt.getTime();
  if (age > REQUEST_TTL_MS) console.warn(`Diqqat: so'rov ${Math.round(age / 60_000)} daqiqa oldin berilgan, muddati o'tgan. Tashkilotdan yangisini so'rang.`);
  const sig = sign(null, Buffer.from(signedText(code)), createPrivateKey(readFileSync(keyFile))).toString("base64url");
  appendFileSync(join(dirname(keyFile), "berilgan-kodlar.log"), `${new Date().toISOString()}\t${req.installId}\t${code}\n`);
  console.log(`O'rnatish: ${req.installId}, so'rov vaqti: ${req.createdAt.toLocaleString()}`);
  console.log(`\nJavob kodi (tashkilotga yuboring, 1 soat ichida bir marta ishlaydi):\n\n${sig}\n`);
  process.exit(0);
}

console.log("Foydalanish:\n  npm run servis -- init\n  npm run servis -- kod FID1-XXXXXXXX-XXXXXXXX-xxxxx");
process.exit(cmd ? 1 : 0);
