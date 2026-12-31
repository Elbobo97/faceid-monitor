// Xotiradagi saqlash: demo rejimi va testlar uchun. Dastur to'xtasa ma'lumot yo'qoladi.

import type { AuditEntry, AuditFilter } from "../admin/types.ts";
import type { DeviceConfig, DeviceRow, DeviceState, EventRow, PersonInfo, PersonRow, StatusChange } from "../types.ts";
import type { EventFilter, NewEvent, Repo, StatusUpdate } from "./types.ts";

export class MemoryRepo implements Repo {
  devices: DeviceRow[] = [];
  log: (StatusChange & { id: number })[] = [];
  ev: EventRow[] = [];
  people = new Map<string, PersonRow>();
  private offTerminal = new Set<string>();
  docs = new Map<string, string>();
  auditLog: AuditEntry[] = [];
  private seq = 0;

  async init() {}
  async close() {}

  async syncDevices(cfgs: DeviceConfig[]) {
    // Ro'yxatdan olib tashlangan qurilma o'chirilmaydi, faqat nazoratdan chiqariladi (SQLite va PostgreSQL kabi).
    const codes = new Set(cfgs.map((c) => c.code));
    for (const d of this.devices) if (!codes.has(d.code)) d.enabled = false;
    for (const c of cfgs) {
      let d = this.devices.find((x) => x.code === c.code);
      if (!d) {
        d = {
          id: this.devices.length + 1, code: c.code, name: c.name, location: null, host: c.host,
          direction: c.direction, inReaderNo: 1, forAttendance: true, enabled: true, state: "UNKNOWN", failCount: 0,
          stateSince: null, lastCheckAt: null, lastOkAt: null, lastError: null, latencyMs: null,
          model: null, serialNumber: null, firmwareVersion: null, eventCursor: null, lastEventAt: null,
        };
        this.devices.push(d);
      }
      Object.assign(d, {
        name: c.name, location: c.location ?? null, host: c.host, direction: c.direction,
        inReaderNo: c.inReaderNo ?? 1, forAttendance: c.attendance ?? true, enabled: c.enabled ?? true,
      });
    }
    return this.listDevices();
  }

  async listDevices() { return this.devices.map((d) => ({ ...d })); }

  async updateStatus(id: number, u: StatusUpdate) {
    const d = this.devices.find((x) => x.id === id)!;
    if (d.state !== u.state) d.stateSince = u.checkedAt;
    d.state = u.state; d.failCount = u.failCount; d.lastCheckAt = u.checkedAt;
    d.lastError = u.error; d.latencyMs = u.latencyMs;
    if (u.ok) d.lastOkAt = u.checkedAt;
    if (u.info) {
      d.model = u.info.model ?? d.model;
      d.serialNumber = u.info.serialNumber ?? d.serialNumber;
      d.firmwareVersion = u.info.firmwareVersion ?? d.firmwareVersion;
    }
  }

  async logStatusChange(deviceId: number, at: Date, state: DeviceState, note: string | null) {
    const d = this.devices.find((x) => x.id === deviceId)!;
    this.log.push({ id: ++this.seq, deviceId, deviceCode: d.code, deviceName: d.name, at, state, note });
  }

  async statusChanges(limit: number, deviceId?: number) {
    return this.log.filter((l) => deviceId == null || l.deviceId === deviceId)
      .sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }

  async setEventCursor(id: number, cursor: Date, lastEventAt: Date | null) {
    const d = this.devices.find((x) => x.id === id)!;
    d.eventCursor = cursor;
    if (lastEventAt && (!d.lastEventAt || lastEventAt > d.lastEventAt)) d.lastEventAt = lastEventAt;
  }

  async insertEvents(deviceId: number, events: NewEvent[]) {
    const d = this.devices.find((x) => x.id === deviceId)!;
    let n = 0;
    for (const e of events) {
      const dup = this.ev.some((x) => x.deviceId === deviceId && x.serialNo === e.serialNo && x.time.getTime() === e.time.getTime());
      if (dup) continue;
      this.ev.push({ ...e, id: ++this.seq, deviceId, deviceCode: d.code, deviceName: d.name });
      n++;
    }
    return n;
  }

  async events(f: EventFilter) {
    return this.ev
      .filter((e) => e.time >= f.from && e.time < f.to
        && (f.deviceId == null || e.deviceId === f.deviceId)
        && (f.employeeNo == null || e.employeeNo === f.employeeNo)
        && (f.result == null || e.result === f.result))
      .sort((a, b) => a.time.getTime() - b.time.getTime())
      .slice(0, f.limit ?? 100_000);
  }

  async upsertPersons(list: PersonInfo[]) {
    for (const p of list) {
      const old = this.people.get(p.employeeNo);
      this.people.set(p.employeeNo, {
        employeeNo: p.employeeNo, name: p.name || old?.name || "",
        department: old?.department ?? null, active: old?.active ?? true,
      });
    }
  }

  async setPersonsOnTerminal(employeeNos: string[]) {
    const on = new Set(employeeNos);
    this.offTerminal = new Set([...this.people.keys()].filter((k) => !on.has(k)));
  }

  async listPersons() {
    return [...this.people.values()].map((p) => ({ ...p, active: p.active && !this.offTerminal.has(p.employeeNo) }))
     .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getDoc<T>(key: string): Promise<T | null> {
    const v = this.docs.get(key);
    return v == null ? null : JSON.parse(v) as T;
  }

  async putDoc(key: string, value: unknown) { this.docs.set(key, JSON.stringify(value)); }

  async appendAudit(a: AuditEntry) { this.auditLog.push({ ...a }); }

  async audit(f: AuditFilter) {
    const q = f.q?.toLowerCase();
    return this.auditLog
      .filter((a) => (!f.from || a.at >= f.from) && (!f.to || a.at < f.to) && (!f.actor || a.actor === f.actor)
        && (!q || `${a.action} ${a.object} ${a.detail ?? ""}`.toLowerCase().includes(q)))
      .sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, f.limit ?? 500);
  }
}
