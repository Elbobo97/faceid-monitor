// Windows o'rnatuvchisi: dist/FaceID-Monitor-Setup-<versiya>.exe
//   npm run setup-exe
// Avval internetsiz paket yig'iladi (scripts/paket.ts), keyin Inno Setup 6 (ISCC.exe) uni bitta .exe ga joylaydi.
// Inno Setup faqat yig'adigan kompyuterda kerak (https://jrsoftware.org/isdl.php), tashkilot kompyuterida emas.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const name = `faceid-monitor-${pkg.version}-windows`;
const src = join(root, "dist", name);

function findIscc(): string | null {
  const c = [
    process.env.ISCC,
    join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Inno Setup 6", "ISCC.exe"),
    join(process.env.ProgramFiles ?? "C:\\Program Files", "Inno Setup 6", "ISCC.exe"),
    join(process.env.LOCALAPPDATA ?? "", "Programs", "Inno Setup 6", "ISCC.exe"),
  ];
  return c.find((p) => p && existsSync(p)) ?? null;
}

const iscc = findIscc();
if (!iscc) {
  console.error("Inno Setup 6 topilmadi. https://jrsoftware.org/isdl.php dan o'rnating yoki ISCC muhit o'zgaruvchisiga ISCC.exe yo'lini yozing.");
  process.exit(1);
}

if (!process.argv.includes("--paketsiz")) {
  const p = spawnSync(process.execPath, ["--import", "tsx", join(root, "scripts", "paket.ts")], { cwd: root, stdio: "inherit" });
  if (p.status !== 0) process.exit(p.status ?? 1);
}
if (!existsSync(join(src, "node", "node.exe"))) { console.error(`Paket topilmadi: ${src}`); process.exit(1); }

const r = spawnSync(iscc, [`/DAppVer=${pkg.version}`, `/DSrc=${src}`, `/DOutDir=${join(root, "dist")}`, "/Qp",
  join(root, "installer", "faceid-monitor.iss")], { cwd: join(root, "installer"), stdio: "inherit" });
if (r.status !== 0) { console.error("ISCC xato bilan tugadi"); process.exit(r.status ?? 1); }
const exe = join(root, "dist", `FaceID-Monitor-Setup-${pkg.version}.exe`);
console.log(`\nTayyor: ${exe}  (${(statSync(exe).size / 1024 ** 2).toFixed(1)} MB)`);
