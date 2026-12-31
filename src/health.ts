// Kunlik avtomatik zaxira nusxa va tizim holati (disk, zaxira, oxirgi o'tish). Muammo bo'lsa Telegram'ga xabar.

import { mkdirSync, readdirSync, rmSync, statfsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Notifier } from "./notify.ts";
import type { Repo } from "./repo/types.ts";
import { localDate, localMinutesOfDay } from "./time.ts";

export interface BackupInfo { at: string; file: string; bytes: number; ok: boolean; error?: string }

export interface HealthOptions {
  repo: Repo;
  notifier: Notifier;
  /** SQLite fayli (PostgreSQL bo'lsa null). */
  dbFile: string | null;
  backupDir?: string;
  keepDays?: number;
  /** Zaxira vaqti, sutka boshidan daqiqada (odatiy 02:30). */
  backupAtMin?: number;
  /** Diskda shundan kam joy qolsa ogohlantirish, bayt. */
  lowDiskBytes?: number;
  now?: () => Date;
}

export function diskFree(path: string): { free: number; total: number } | null {
  try { const s = statfsSync(path); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return null; }
}

export function listBackups(dir: string): { name: string; bytes: number; at: Date }[] {
  try {
    return readdirSync(dir).filter((f) => /^faceid-\d{4}-\d{2}-\d{2}\.db$/.test(f))
      .map((f) => { const st = statSync(join(dir, f)); return { name: f, bytes: st.size, at: st.mtime }; })
      .sort((a, b) => b.name.localeCompare(a.name));
  } catch { return []; }
}

export class Health {
  readonly backupDir: string;
  private warnedDiskOn: string | null = null;
  private readonly now: () => Date;
  constructor(private o: HealthOptions) {
    this.backupDir = resolve(o.backupDir ?? "./data/zaxira");
    this.now = o.now ?? (() => new Date());
  }

  async lastBackup(): Promise<BackupInfo | null> { return this.o.repo.getDoc<BackupInfo>("lastBackup"); }

  /** Bugun zaxira olinmagan va vaqti kelgan bo'lsa oladi. Eski nusxalarni o'chiradi. */
  async backupIfDue(): Promise<boolean> {
    if (!this.o.repo.backupTo || !this.o.dbFile) return false;
    const n = this.now(), today = localDate(n);
    if (localMinutesOfDay(n) < (this.o.backupAtMin ?? 150)) return false;
    const last = await this.lastBackup();
    if (last?.ok && last.at.slice(0, 10) === today) return false;
    if (last && !last.ok && last.at.slice(0, 10) === today && n.getTime() - new Date(last.at).getTime() < 3600_000) return false;
    return this.backupNow();
  }

  async backupNow(): Promise<boolean> {
    if (!this.o.repo.backupTo) return false;
    const n = this.now(), today = localDate(n);
    const file = join(this.backupDir, `faceid-${today}.db`);
    try {
      mkdirSync(this.backupDir, { recursive: true });
      rmSync(file, { force: true });
      await this.o.repo.backupTo(file);
      const bytes = statSync(file).size;
      await this.o.repo.putDoc("lastBackup", { at: `${today}T${n.toISOString().slice(11, 19)}`, file, bytes, ok: true } satisfies BackupInfo);
      const keep = this.o.keepDays ?? 30;
      for (const b of listBackups(this.backupDir).slice(keep)) rmSync(join(this.backupDir, b.name), { force: true });
      return true;
    } catch (e) {
      const error = (e as Error).message;
      await this.o.repo.putDoc("lastBackup", { at: `${today}T${n.toISOString().slice(11, 19)}`, file, bytes: 0, ok: false, error } satisfies BackupInfo);
      await this.o.notifier.send(`[ZAXIRA] Kunlik zaxira nusxa olinmadi\n${error}\nPapka: ${this.backupDir}`);
      return false;
    }
  }

  /** Diskda joy kam qolsa kuniga bir marta ogohlantiradi. */
  async checkDisk(): Promise<void> {
    const d = diskFree(this.o.dbFile ? resolve(this.o.dbFile, "..") : ".");
    const limit = this.o.lowDiskBytes ?? 2 * 1024 ** 3;
    const today = localDate(this.now());
    if (!d || d.free >= limit || this.warnedDiskOn === today) return;
    this.warnedDiskOn = today;
    await this.o.notifier.send(`[DISK] Kompyuterda joy kam qoldi: ${(d.free / 1024 ** 3).toFixed(1)} GB bo'sh.\nJoy tugasa o'tishlar yozilmay qoladi. Keraksiz fayllarni o'chiring.`);
  }
}
