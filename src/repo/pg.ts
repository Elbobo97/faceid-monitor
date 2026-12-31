// PostgreSQL saqlash qatlami (Docker bilan o'rnatilganda).

import { readFile } from "node:fs/promises";
import pg from "pg";
import type { AuditEntry, AuditFilter } from "../admin/types.ts";
import type { DeviceConfig, DeviceRow, DeviceState, EventRow, PersonInfo, PersonRow, StatusChange } from "../types.ts";
import type { EventFilter, NewEvent, Repo, StatusUpdate } from "./types.ts";

const DEVICE_COLS = `id, code, name, location, host, direction, in_reader_no, for_attendance, enabled, state, fail_count,
  state_since, last_check_at, last_ok_at, last_error, latency_ms, model, serial_number, firmware_version,
  event_cursor, last_event_at`;

function toDevice(r: any): DeviceRow {
  return {
    id: r.id, code: r.code, name: r.name, location: r.location, host: r.host, direction: r.direction,
    inReaderNo: r.in_reader_no, forAttendance: r.for_attendance, enabled: r.enabled, state: r.state, failCount: r.fail_count,
    stateSince: r.state_since, lastCheckAt: r.last_check_at, lastOkAt: r.last_ok_at, lastError: r.last_error,
    latencyMs: r.latency_ms, model: r.model, serialNumber: r.serial_number, firmwareVersion: r.firmware_version,
    eventCursor: r.event_cursor, lastEventAt: r.last_event_at,
  };
}

function toEvent(r: any): EventRow {
  return {
    id: Number(r.id), deviceId: r.device_id, deviceCode: r.device_code, deviceName: r.device_name,
    serialNo: Number(r.serial_no), time: r.time, major: r.major, minor: r.minor, result: r.result,
    label: r.label, direction: r.direction, employeeNo: r.employee_no, name: r.name, cardNo: r.card_no,
    readerNo: r.reader_no, verifyMode: r.verify_mode,
  };
}

export class PgRepo implements Repo {
  private pool: pg.Pool;
  constructor(connectionString: string, private schemaPath = new URL("../../sql/schema.sql", import.meta.url)) {
    this.pool = new pg.Pool({ connectionString, max: 4 });
  }

  async init() {
    const sql = await readFile(this.schemaPath, "utf8");
    await this.pool.query(sql);
  }

  async close() { await this.pool.end(); }

  async syncDevices(cfgs: DeviceConfig[]) {
    for (const c of cfgs) {
      await this.pool.query(
        `INSERT INTO faceid_device (code, name, location, host, direction, in_reader_no, for_attendance, enabled)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name, location=EXCLUDED.location, host=EXCLUDED.host,
           direction=EXCLUDED.direction, in_reader_no=EXCLUDED.in_reader_no, for_attendance=EXCLUDED.for_attendance,
           enabled=EXCLUDED.enabled`,
        [c.code, c.name, c.location ?? null, c.host, c.direction, c.inReaderNo ?? 1, c.attendance ?? true, c.enabled ?? true],
      );
    }
    // Ro'yxatdan olib tashlangan qurilmalar o'chirilmaydi, faqat nazoratdan chiqariladi (tarix saqlanadi).
    await this.pool.query(`UPDATE faceid_device SET enabled = FALSE WHERE NOT (code = ANY($1::text[]))`, [cfgs.map((c) => c.code)]);
    return this.listDevices();
  }

  async listDevices() {
    const { rows } = await this.pool.query(`SELECT ${DEVICE_COLS} FROM faceid_device ORDER BY name`);
    return rows.map(toDevice);
  }

  async updateStatus(id: number, u: StatusUpdate) {
    await this.pool.query(
      `UPDATE faceid_device SET
         state_since = CASE WHEN state <> $2 THEN $4 ELSE state_since END,
         state = $2, fail_count = $3, last_check_at = $4,
         last_ok_at = CASE WHEN $5 THEN $4 ELSE last_ok_at END,
         last_error = $6, latency_ms = $7,
         model = COALESCE($8, model), serial_number = COALESCE($9, serial_number),
         firmware_version = COALESCE($10, firmware_version)
       WHERE id = $1`,
      [id, u.state, u.failCount, u.checkedAt, u.ok, u.error, u.latencyMs,
        u.info?.model ?? null, u.info?.serialNumber ?? null, u.info?.firmwareVersion ?? null],
    );
  }

  async logStatusChange(deviceId: number, at: Date, state: DeviceState, note: string | null) {
    await this.pool.query(`INSERT INTO faceid_status_log (device_id, at, state, note) VALUES ($1,$2,$3,$4)`, [deviceId, at, state, note]);
  }

  async statusChanges(limit: number, deviceId?: number): Promise<StatusChange[]> {
    const { rows } = await this.pool.query(
      `SELECT l.device_id, d.code, d.name, l.at, l.state, l.note FROM faceid_status_log l
       JOIN faceid_device d ON d.id = l.device_id
       WHERE ($2::int IS NULL OR l.device_id = $2) ORDER BY l.at DESC LIMIT $1`, [limit, deviceId ?? null]);
    return rows.map((r) => ({ deviceId: r.device_id, deviceCode: r.code, deviceName: r.name, at: r.at, state: r.state, note: r.note }));
  }

  async setEventCursor(id: number, cursor: Date, lastEventAt: Date | null) {
    await this.pool.query(
      `UPDATE faceid_device SET event_cursor = $2,
         last_event_at = GREATEST(last_event_at, $3) WHERE id = $1`, [id, cursor, lastEventAt]);
  }

  async insertEvents(deviceId: number, events: NewEvent[]) {
    let n = 0;
    for (const e of events) {
      const r = await this.pool.query(
        `INSERT INTO faceid_event (device_id, serial_no, time, major, minor, result, label, direction,
           employee_no, name, card_no, reader_no, verify_mode)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (device_id, serial_no, time) DO NOTHING`,
        [deviceId, e.serialNo, e.time, e.major, e.minor, e.result, e.label, e.direction,
          e.employeeNo, e.name, e.cardNo, e.readerNo, e.verifyMode]);
      n += r.rowCount ?? 0;
    }
    return n;
  }

  async events(f: EventFilter) {
    const { rows } = await this.pool.query(
      `SELECT e.*, d.code AS device_code, d.name AS device_name FROM faceid_event e
       JOIN faceid_device d ON d.id = e.device_id
       WHERE e.time >= $1 AND e.time < $2
         AND ($3::int IS NULL OR e.device_id = $3)
         AND ($4::text IS NULL OR e.employee_no = $4)
         AND ($5::text IS NULL OR e.result = $5)
       ORDER BY e.time LIMIT $6`,
      [f.from, f.to, f.deviceId ?? null, f.employeeNo ?? null, f.result ?? null, f.limit ?? 100000]);
    return rows.map(toEvent);
  }

  async upsertPersons(list: PersonInfo[]) {
    for (const p of list) {
      await this.pool.query(
        `INSERT INTO faceid_person (employee_no, name) VALUES ($1, $2)
         ON CONFLICT (employee_no) DO UPDATE SET
           name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE faceid_person.name END,
           updated_at = now()`, [p.employeeNo, p.name ?? ""]);
    }
  }

  async setPersonsOnTerminal(employeeNos: string[]) {
    await this.pool.query(
      `UPDATE faceid_person SET on_terminal = (employee_no = ANY($1::text[])), updated_at = now()
       WHERE on_terminal <> (employee_no = ANY($1::text[]))`, [employeeNos]);
  }

  async listPersons(): Promise<PersonRow[]> {
    const { rows } = await this.pool.query(`SELECT employee_no, name, department, active AND on_terminal AS active FROM faceid_person ORDER BY name`);
    return rows.map((r) => ({ employeeNo: r.employee_no, name: r.name, department: r.department, active: r.active }));
  }

  async getDoc<T>(key: string): Promise<T | null> {
    const { rows } = await this.pool.query("SELECT value FROM faceid_doc WHERE key = $1", [key]);
    return rows[0] ? rows[0].value as T : null;
  }

  async putDoc(key: string, value: unknown) {
    await this.pool.query(`INSERT INTO faceid_doc (key, value, updated_at) VALUES ($1, $2::jsonb, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, JSON.stringify(value)]);
  }

  async appendAudit(a: AuditEntry) {
    await this.pool.query("INSERT INTO faceid_audit (at, actor, action, object, detail, ip) VALUES ($1,$2,$3,$4,$5,$6)",
      [a.at, a.actor, a.action, a.object, a.detail ?? null, a.ip ?? null]);
  }

  async audit(f: AuditFilter): Promise<AuditEntry[]> {
    const { rows } = await this.pool.query(
      `SELECT at, actor, action, object, detail, ip FROM faceid_audit
       WHERE ($1::timestamptz IS NULL OR at >= $1) AND ($2::timestamptz IS NULL OR at < $2) AND ($3::text IS NULL OR actor = $3)
         AND ($4::text IS NULL OR (action || ' ' || object || ' ' || COALESCE(detail, '')) ILIKE '%' || $4 || '%')
       ORDER BY at DESC, id DESC LIMIT $5`,
      [f.from ?? null, f.to ?? null, f.actor ?? null, f.q ?? null, f.limit ?? 500]);
    return rows.map((r) => ({ at: r.at, actor: r.actor, action: r.action, object: r.object, detail: r.detail, ip: r.ip }));
  }
}
