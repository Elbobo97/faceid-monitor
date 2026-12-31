// PostgreSQL qatlami testi. Faqat PG_TEST_URL berilganda ishlaydi:
// PG_TEST_URL=postgres://postgres@127.0.0.1:5432/faceid_test npm test
import { test } from "node:test";
import { PgRepo } from "../src/repo/pg.ts";
import { checkRepo } from "./repo-contract.ts";

const url = process.env.PG_TEST_URL;

test("PgRepo: sxema, qurilmalar, holat, hodisalar, xodimlar", { skip: !url && "PG_TEST_URL berilmagan" }, async () => {
  const repo = new PgRepo(url!);
  try {
    await repo.init();
    await repo.init(); // takroriy ishga tushirish xavfsiz
    const pool = (repo as any).pool;
    await pool.query("TRUNCATE faceid_event, faceid_status_log, faceid_person, faceid_device, faceid_doc, faceid_audit RESTART IDENTITY CASCADE");
    await checkRepo(repo);
  } finally { await repo.close(); }
});
