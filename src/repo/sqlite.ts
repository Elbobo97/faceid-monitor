// SQLite saqlash qatlami: bitta fayl, alohida baza serveri kerak emas (Node.js ning o'zidagi node:sqlite).
// Vaqtlar millisekundda (INTEGER) saqlanadi.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { AuditEntry, AuditFilter } from "../admin/types.ts";
import type { DeviceConfig, DeviceRow, DeviceState, EventRow, PersonInfo, PersonRow, StatusChange } from "../types.ts";
import type { EventFilter, NewEvent, Repo, StatusUpdate } from "./types.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS faceid_device (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, location TEXT, host TEXT NOT NULL,
  direction TEXT NOT NULL, in_reader_no INTEGER NOT NULL DEFAULT 1, for_attendance INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL DEFAULT 'UNKNOWN', fail_count INTEGER NOT NULL DEFAULT 0,
  state_since INTEGER, last_check_at INTEGER, last_ok_at INTEGER, last_error TEXT, latency_ms INTEGER,
  model TEXT, serial_number TEXT, firmware_version TEXT, event_cursor INTEGER, last_event_at INTEGER);
CREATE TABLE IF NOT EXISTS faceid_status_log (
  id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES faceid_device(id), at INTEGER NOT NULL, state TEXT NOT NULL, note TEXT);
CREATE INDEX IF NOT EXISTS faceid_status_log_at ON faceid_status_log (at);
CREATE TABLE IF NOT EXISTS faceid_person (
  employee_no TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', department TEXT,
  active INTEGER NOT NULL DEFAULT 1, on_terminal INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS faceid_event (
  id INTEGER PRIMARY KEY, device_id INTEGER NOT NULL REFERENCES faceid_device(id), serial_no INTEGER NOT NULL,
  time INTEGER NOT NULL, major INTEGER NOT NULL, minor INTEGER NOT NULL, result TEXT NOT NULL, label TEXT NOT NULL,
  direction TEXT, employee_no TEXT, name TEXT, card_no TEXT, reader_no INTEGER, verify_mode TEXT,
  UNIQUE (device_id, serial_no, time));
CREATE INDEX IF NOT EXISTS faceid_event_time ON faceid_event (time);
CREATE INDEX IF NOT EXISTS faceid_event_emp_time ON faceid_event (employee_no, time);
CREATE TABLE IF NOT EXISTS faceid_doc (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS faceid_audit (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, object TEXT NOT NULL, detail TEXT, ip TEXT);
CREATE INDEX IF NOT EXISTS faceid_audit_at ON faceid_audit (at);
`;

const date = (v: unknown) => (v == null ? null : new Date(Number(v)));

function toDevice(r: any): DeviceRow {
  return {
    id: r.id, code: r.code, name: r.name, location: r.location, host: r.host, direction: r.direction,
    inReaderNo: r.in_reader_no, forAttendance: !!r.for_attendance, enabled: !!r.enabled, state: r.state, failCount: r.fail_count,
    stateSince: date(r.state_since), lastCheckAt: date(r.last_check_at), lastOkAt: date(r.last_ok_at), lastError: r.last_error,
    latencyMs: r.latency_ms, model: r.model, serialNumber: r.serial_number, firmwareVersion: r.firmware_version,
    eventCursor: date(r.event_cursor), lastEventAt: date(r.last_event_at),
  };
}

export class SqliteRepo implements Repo {
  private db: DatabaseSync;
  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  }

  private run(sql: string, ...p: SQLInputValue[]) { return this.db.prepare(sql).run(...p); }
  private all(sql: string, ...p: SQLInputValue[]): any[] { return this.db.prepare(sql).all(...p); }
  private tx(fn: () => void) {
    this.db.exec("BEGIN IMMEDIATE");
    try { fn(); this.db.exec("COMMIT"); } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }

  async init() { this.db.exec(SCHEMA); }
  async close() { this.db.close(); }

  /** Ishlab turgan bazadan izchil nusxa (VACUUM INTO). */
  async backupTo(file: string) { this.db.prepare("VACUUM INTO ?").run(file); }

  async syncDevices(cfgs: DeviceConfig[]) {
    this.tx(() => {
      // Ro'yxatdan olib tashlangan qurilma o'chirilmaydi, faqat nazoratdan chiqariladi (tarix saqlanadi).
      this.run("UPDATE faceid_device SET enabled = 0");
      for (const c of cfgs) {
        this.run(`INSERT INTO faceid_device (code, name, location, host, direction, in_reader_no, for_attendance, enabled)
          VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (code) DO UPDATE SET name=excluded.name, location=excluded.location, host=excluded.host,
          direction=excluded.direction, in_reader_no=excluded.in_reader_no, for_attendance=excluded.for_attendance, enabled=excluded.enabled`,
          c.code, c.name, c.location ?? null, c.host, c.direction, c.inReaderNo ?? 1, Number(c.attendance ?? true), Number(c.enabled ?? true));
      }
    });
    return this.listDevices();
  }

  async listDevices() { return this.all("SELECT * FROM faceid_device ORDER BY name").map(toDevice); }

  async updateStatus(id: number, u: StatusUpdate) {
    const at = u.checkedAt.getTime();
    this.run(`UPDATE faceid_device SET state_since = CASE WHEN state <> ? THEN ? ELSE state_since END, state = ?, fail_count = ?,
        last_check_at = ?, last_ok_at = CASE WHEN ? THEN ? ELSE last_ok_at END, last_error = ?, latency_ms = ?,
        model = COALESCE(?, model), serial_number = COALESCE(?, serial_number), firmware_version = COALESCE(?, firmware_version) WHERE id = ?`,
      u.state, at, u.state, u.failCount, at, Number(u.ok), at, u.error, u.latencyMs,
      u.info?.model ?? null, u.info?.serialNumber ?? null, u.info?.firmwareVersion ?? null, id);
  }

  async logStatusChange(deviceId: number, at: Date, state: DeviceState, note: string | null) {
    this.run("INSERT INTO faceid_status_log (device_id, at, state, note) VALUES (?,?,?,?)", deviceId, at.getTime(), state, note);
  }

  async statusChanges(limit: number, deviceId?: number): Promise<StatusChange[]> {
    const id = deviceId ?? null;
    return this.all(`SELECT l.*, d.code, d.name FROM faceid_status_log l JOIN faceid_device d ON d.id = l.device_id
      WHERE (? IS NULL OR l.device_id = ?) ORDER BY l.at DESC, l.id DESC LIMIT ?`, id, id, limit)
      .map((r) => ({ deviceId: r.device_id, deviceCode: r.code, deviceName: r.name, at: new Date(r.at), state: r.state, note: r.note }));
  }

  async setEventCursor(id: number, cursor: Date, lastEventAt: Date | null) {
    const t = lastEventAt?.getTime() ?? 0;
    this.run("UPDATE faceid_device SET event_cursor = ?, last_event_at = NULLIF(MAX(COALESCE(last_event_at, 0), ?), 0) WHERE id = ?", cursor.getTime(), t, id);
  }

  async insertEvents(deviceId: number, events: NewEvent[]) {
    let n = 0;
    const st = this.db.prepare(`INSERT INTO faceid_event (device_id, serial_no, time, major, minor, result, label, direction,
      employee_no, name, card_no, reader_no, verify_mode) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`);
    this.tx(() => {
      for (const e of events) n += Number(st.run(deviceId, e.serialNo, e.time.getTime(), e.major, e.minor, e.result, e.label, e.direction,
        e.employeeNo, e.name, e.cardNo, e.readerNo, e.verifyMode).changes);
    });
    return n;
  }

  async events(f: EventFilter): Promise<EventRow[]> {
    const dev = f.deviceId ?? null, emp = f.employeeNo ?? null, res = f.result ?? null;
    return this.all(`SELECT e.*, d.code AS device_code, d.name AS device_name FROM faceid_event e JOIN faceid_device d ON d.id = e.device_id
      WHERE e.time >= ? AND e.time < ? AND (? IS NULL OR e.device_id = ?) AND (? IS NULL OR e.employee_no = ?) AND (? IS NULL OR e.result = ?)
      ORDER BY e.time LIMIT ?`, f.from.getTime(), f.to.getTime(), dev, dev, emp, emp, res, res, f.limit ?? 100_000)
      .map((r) => ({
        id: r.id, deviceId: r.device_id, deviceCode: r.device_code, deviceName: r.device_name, serialNo: r.serial_no, time: new Date(r.time),
        major: r.major, minor: r.minor, result: r.result, label: r.label, direction: r.direction, employeeNo: r.employee_no, name: r.name,
        cardNo: r.card_no, readerNo: r.reader_no, verifyMode: r.verify_mode,
      }));
  }

  async upsertPersons(list: PersonInfo[]) {
    this.tx(() => {
      for (const p of list) this.run(`INSERT INTO faceid_person (employee_no, name) VALUES (?, ?) ON CONFLICT (employee_no) DO UPDATE SET
        name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE name END`, p.employeeNo, p.name ?? "");
    });
  }

  async setPersonsOnTerminal(employeeNos: string[]) {
    this.run("UPDATE faceid_person SET on_terminal = employee_no IN (SELECT value FROM json_each(?))", JSON.stringify(employeeNos));
  }

  async listPersons(): Promise<PersonRow[]> {
    return this.all("SELECT employee_no, name, department, active AND on_terminal AS active FROM faceid_person ORDER BY name")
      .map((r) => ({ employeeNo: r.employee_no, name: r.name, department: r.department, active: !!r.active }));
  }

  async getDoc<T>(key: string): Promise<T | null> {
    const r = this.all("SELECT value FROM faceid_doc WHERE key = ?", key)[0];
    return r ? JSON.parse(r.value) as T : null;
  }

  async putDoc(key: string, value: unknown) {
    this.run(`INSERT INTO faceid_doc (key, value, updated_at) VALUES (?,?,?)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, key, JSON.stringify(value), Date.now());
  }

  async appendAudit(a: AuditEntry) {
    this.run("INSERT INTO faceid_audit (at, actor, action, object, detail, ip) VALUES (?,?,?,?,?,?)",
      a.at.getTime(), a.actor, a.action, a.object, a.detail ?? null, a.ip ?? null);
  }

  async audit(f: AuditFilter): Promise<AuditEntry[]> {
    const q = f.q ? `%${f.q}%` : null, actor = f.actor ?? null;
    return this.all(`SELECT * FROM faceid_audit WHERE at >= ? AND at < ? AND (? IS NULL OR actor = ?)
      AND (? IS NULL OR action || ' ' || object || ' ' || COALESCE(detail, '') LIKE ?) ORDER BY at DESC, id DESC LIMIT ?`,
      f.from?.getTime() ?? 0, f.to?.getTime() ?? 8.64e15, actor, actor, q, q, f.limit ?? 500)
      .map((r) => ({ at: new Date(r.at), actor: r.actor, action: r.action, object: r.object, detail: r.detail, ip: r.ip }));
  }
}
