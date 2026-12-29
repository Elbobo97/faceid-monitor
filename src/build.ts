// Sozlamadan repo, adapterlar va xabarchini yig'ib beradi.

import { HikvisionAdapter } from "./adapters/hikvision.ts";
import { MockAdapter } from "./adapters/mock.ts";
import type { AppConfig } from "./config.ts";
import { ConsoleNotifier, TelegramNotifier, type Notifier } from "./notify.ts";
import { PgRepo } from "./repo/pg.ts";
import { SqliteRepo } from "./repo/sqlite.ts";
import type { Repo } from "./repo/types.ts";
import type { AccessAdapter, DeviceConfig } from "./types.ts";

export function makeRepo(cfg: AppConfig): Repo {
  return cfg.databaseUrl ? new PgRepo(cfg.databaseUrl) : new SqliteRepo(cfg.dbFile);
}

export function makeAdapters(devices: DeviceConfig[]): Map<string, AccessAdapter> {
  const m = new Map<string, AccessAdapter>();
  for (const d of devices) m.set(d.code, d.adapter === "mock" ? new MockAdapter(d) : new HikvisionAdapter(d));
  return m;
}

export function makeNotifier(cfg: AppConfig): Notifier {
  return cfg.telegramToken && cfg.telegramChatIds.length
    ? new TelegramNotifier(cfg.telegramToken, cfg.telegramChatIds, cfg.orgName)
    : new ConsoleNotifier();
}
