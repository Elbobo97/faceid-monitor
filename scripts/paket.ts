// Internetsiz o'rnatiladigan Windows paketi: dastur + Node.js (node.exe) + kerakli paketlar, bitta ZIP.
// npm run paket   ->   dist/faceid-monitor-<versiya>-windows.zip
//
// Paketni olib borilgan kompyuterda internet ham, Node.js o'rnatish ham, administrator huquqi ham kerak emas
// (avtostartdan tashqari). Ichida .env, baza, kalit va shaxsiy ma'lumot bo'lmaydi.

import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

if (process.platform !== "win32") {
  console.error("Paket Windows uchun: shu buyruqni Windows kompyuterda ishga tushiring (ichiga shu kompyuterdagi node.exe qo'yiladi).");
  process.exit(1);
}
const [maj, min] = process.versions.node.split(".").map(Number);
if (maj < 22 || (maj === 22 && min < 13)) { console.error("Node.js 22.13 yoki yangisi kerak"); process.exit(1); }

const root = resolve(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const name = `faceid-monitor-${pkg.version}-windows`;
const dist = join(root, "dist");
const out = join(dist, name);
const zip = join(dist, `${name}.zip`);

console.log(`Paket: ${name}`);
rmSync(out, { recursive: true, force: true });
rmSync(zip, { force: true });
mkdirSync(out, { recursive: true });

// 1. Dastur fayllari (shaxsiy va mahalliy fayllar olinmaydi: .env, data, logs, secret.key, devices.json).
const files = ["src", "sql", "windows", "docs", "ORNATISH.bat", "YANGILASH.bat", "package.json", "package-lock.json", "README.md", ".env.example", "devices.example.json", "tsconfig.json"];
for (const f of files) {
  const from = join(root, f);
  if (!existsSync(from)) continue;
  cpSync(from, join(out, f), { recursive: true });
}

// Qo'llanma alohida fayl sifatida ham ochilsin (brauzerga to'liq HTML sarlavha kerak).
const guide = join(out, "docs", "qollanma.html");
if (existsSync(guide)) {
  const g = readFileSync(guide, "utf8");
  if (!/^<!doctype/i.test(g)) writeFileSync(guide, `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${g}
</html>
`);
  copyFileSync(guide, join(out, "QOLLANMA.html"));
}

// 2. Node.js: shu kompyuterdagi node.exe (litsenziyasi MIT, ko'chirib tarqatish mumkin).
mkdirSync(join(out, "node"));
copyFileSync(process.execPath, join(out, "node", "node.exe"));
const lic = join(process.execPath, "..", "LICENSE");
if (existsSync(lic)) copyFileSync(lic, join(out, "node", "LICENSE"));
console.log(`Node.js ${process.version} qo'shildi`);

// 3. Faqat ishlash uchun kerakli paketlar (typescript va testlar kirmaydi).
const npm = spawnSync("npm ci --omit=dev --no-audit --no-fund --prefer-offline --ignore-scripts", [], { cwd: out, stdio: "inherit", shell: true });
if (npm.status !== 0) { console.error("npm ci bajarilmadi (internet yoki npm keshi kerak)"); process.exit(1); }
if (!existsSync(join(out, "node_modules", "@esbuild", "win32-x64"))) {
  console.error("Diqqat: @esbuild/win32-x64 topilmadi, paket boshqa kompyuterda ishlamasligi mumkin");
}

// 4. Versiya belgisi va ZIP.
writeFileSync(join(out, "VERSIYA.txt"), `faceid-monitor ${pkg.version}\nNode.js ${process.version}\nYasalgan: ${new Date().toISOString()}\n`);
// Windows'ning o'z tar.exe si (bsdtar) ZIP yasay oladi. Nisbiy yo'l: "F:\..." ni tarmoq manzili deb o'qimasin.
const winTar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
const tar = spawnSync(existsSync(winTar) ? winTar : "tar", ["-a", "-c", "-f", `${name}.zip`, name], { cwd: dist, stdio: "inherit" });
if (tar.status !== 0) { console.error("ZIP yasalmadi (Windows 10 dagi tar.exe kerak)"); process.exit(1); }
console.log(`\nTayyor: ${zip}  (${(statSync(zip).size / 1024 ** 2).toFixed(1)} MB)`);
console.log("Flesh-diskka yozing. Tashkilotda C:\\FaceID ga oching va ORNATISH.bat ni bosing.");
