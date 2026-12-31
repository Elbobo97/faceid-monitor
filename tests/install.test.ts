// Yangi kompyuterga o'rnatish yo'li: sozlash, SQLite, qayta ishga tushish.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SqliteRepo } from "../src/repo/sqlite.ts";
import { checkRepo } from "./repo-contract.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const run = (cwd: string, file: string, args: string[], input = "") => {
  const env = { ...process.env }; for (const k of ["ORG_NAME", "WEB_PASSWORD", "DEVICES_FILE", "DATABASE_URL"]) delete env[k];
  return spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(root, "src", file), ...args], { cwd, input, env, encoding: "utf8", timeout: 30_000 });
};

test("SqliteRepo: PostgreSQL bilan bir xil ishlaydi va qayta ochilganda ma'lumot saqlanadi", async () => {
  const dir = mkdtempSync(join(tmpdir(), "faceid-"));
  try {
    const file = join(dir, "ichki papka", "faceid.db");
    const a = new SqliteRepo(file); await a.init(); await a.init(); await checkRepo(a); await a.close();
    const b = new SqliteRepo(file); await b.init();
    assert.equal((await b.listPersons()).length, 2);
    assert.equal((await b.events({ from: new Date(0), to: new Date("2027-01-01") })).length, 2);
    await b.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("Sozlash yordamchisi: xato javobni qayta so'raydi, eski sozlamani nusxalaydi", () => {
  const dir = mkdtempSync(join(tmpdir(), "faceid-"));
  try {
    const none = run(dir, "main.ts", ["check"]);
    assert.equal(none.status, 1); assert.match(none.stderr, /npm run setup/);

    const answers = ["Yangi Tashkilot #1", "qisqa", "Parol $1 #x", "25", "08:30", "17:30", "1-5", "",
      "Kirish", "http://1.2.3.4", "127.0.0.1", "1", "", "Sir'\"!", "1", "", "yo'q"];
    const r = run(dir, "setup.ts", [], answers.join("\n") + "\n");
    assert.equal(r.status, 0, r.stderr);
    const dev = JSON.parse(readFileSync(join(dir, "devices.json"), "utf8"));
    assert.deepEqual(dev, [{ code: "FT-1", name: "Kirish", adapter: "hikvision", host: "127.0.0.1", port: 1, username: "monitor", password: "Sir'\"!", direction: "IN", attendance: true }]);
    const read = spawnSync(process.execPath, ["-e", "process.loadEnvFile('.env');console.log(JSON.stringify([process.env.ORG_NAME,process.env.WEB_PASSWORD,process.env.WORK_START,process.env.WORK_END,process.env.WORK_DAYS]))"],
      { cwd: dir, encoding: "utf8", env: {} });
    assert.deepEqual(JSON.parse(read.stdout), ["Yangi Tashkilot #1", "Parol $1 #x", "08:30", "17:30", "1-5"]);
    assert.match(run(dir, "main.ts", ["check"]).stdout, /FT-1 127\.0\.0\.1: JAVOB YO'Q/);

    const before = readFileSync(join(dir, ".env"), "utf8");
    run(dir, "setup.ts", [], "\n");
    assert.equal(readFileSync(join(dir, ".env"), "utf8"), before, "Enter: eski sozlama qoladi");
    run(dir, "setup.ts", [], ["ha", ...answers].join("\n") + "\n");
    assert.equal(readdirSync(dir).filter((f) => f.endsWith(".bak")).length, 2);
    assert.ok(existsSync(join(dir, ".env")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
