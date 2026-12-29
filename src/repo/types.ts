import type { AuditEntry, AuditFilter } from "../admin/types.ts";
import type { DeviceConfig, DeviceInfo, DeviceRow, DeviceState, EventRow, PersonInfo, PersonRow, StatusChange } from "../types.ts";

export interface NewEvent extends Omit<EventRow, "id" | "deviceId" | "deviceCode" | "deviceName"> {}

export interface StatusUpdate {
  state: DeviceState;
  failCount: number;
  checkedAt: Date;
  ok: boolean;
  error: string | null;
  latencyMs: number | null;
  info?: DeviceInfo;
}

export interface EventFilter {
  from: Date;
  to: Date;
  deviceId?: number;
  employeeNo?: string;
  result?: "PASS" | "FAIL" | "OTHER";
  limit?: number;
}

/** Saqlash qatlami. PostgreSQL (ishda) va xotira (demo/test) varianti bor. */
export interface Repo {
  init(): Promise<void>;
  syncDevices(cfgs: DeviceConfig[]): Promise<DeviceRow[]>;
  listDevices(): Promise<DeviceRow[]>;
  updateStatus(deviceId: number, u: StatusUpdate): Promise<void>;
  logStatusChange(deviceId: number, at: Date, state: DeviceState, note: string | null): Promise<void>;
  statusChanges(limit: number, deviceId?: number): Promise<StatusChange[]>;
  setEventCursor(deviceId: number, cursor: Date, lastEventAt: Date | null): Promise<void>;
  /** Takrorlarni (device + serialNo + time) tashlab yuboradi, yangi qo'shilganlar sonini qaytaradi. */
  insertEvents(deviceId: number, events: NewEvent[]): Promise<number>;
  events(f: EventFilter): Promise<EventRow[]>;
  upsertPersons(list: PersonInfo[]): Promise<void>;
  /** Terminallarda hozir bor xodimlar. Ro'yxatda yo'qlari o'chirilmaydi, faqat active=false bo'lib qaytadi. */
  setPersonsOnTerminal(employeeNos: string[]): Promise<void>;
  listPersons(): Promise<PersonRow[]>;
  /** Boshqaruv ma'lumotlari (bo'limlar, smenalar, foydalanuvchilar...) kalit bo'yicha JSON hujjat sifatida saqlanadi. */
  getDoc<T>(key: string): Promise<T | null>;
  putDoc(key: string, value: unknown): Promise<void>;
  appendAudit(a: AuditEntry): Promise<void>;
  /** Yangisi birinchi. */
  audit(f: AuditFilter): Promise<AuditEntry[]>;
  /** Ixtiyoriy: bazaning to'liq nusxasini faylga yozish (SQLite). */
  backupTo?(file: string): Promise<void>;
  close(): Promise<void>;
}
