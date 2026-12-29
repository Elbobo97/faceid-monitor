// Demo va sinov uchun soxta terminal. Haqiqiy qurilmaga ulanmaydi.

import type { AccessAdapter, DeviceConfig, PersonInfo, RawAccessEvent, StatusResult } from "../types.ts";

export const DEMO_PEOPLE: PersonInfo[] = [
  { employeeNo: "1001", name: "Karimov Aziz" },
  { employeeNo: "1002", name: "Rahimova Dilnoza" },
  { employeeNo: "1003", name: "Toshmatov Bekzod" },
  { employeeNo: "1004", name: "Yusupova Malika" },
  { employeeNo: "1005", name: "Ergashev Sardor" },
  { employeeNo: "1006", name: "Qodirova Nilufar" },
  { employeeNo: "1007", name: "Xolmatov Jasur" },
  { employeeNo: "1008", name: "Abdullayeva Shahnoza" },
];

export class MockAdapter implements AccessAdapter {
  online = true;
  events: RawAccessEvent[] = [];
  people: PersonInfo[] = [];
  private serial = 0;
  constructor(public cfg: DeviceConfig) {}

  push(e: Omit<RawAccessEvent, "serialNo"> & { serialNo?: number }) {
    this.events.push({ ...e, serialNo: e.serialNo ?? ++this.serial });
  }

  async getStatus(): Promise<StatusResult> {
    if (!this.online) return { online: false, error: "Javob kelmadi (timeout)" };
    return { online: true, latencyMs: 12, info: { model: "DS-K1T343MX (demo)", serialNumber: `DEMO-${this.cfg.code}`, firmwareVersion: "V3.x demo" } };
  }

  async fetchEvents(from: Date, to: Date): Promise<RawAccessEvent[]> {
    if (!this.online) throw new Error("Javob kelmadi (timeout)");
    return this.events.filter((e) => e.time >= from && e.time <= to);
  }

  async listPersons(): Promise<PersonInfo[]> {
    if (!this.online) throw new Error("Javob kelmadi (timeout)");
    return this.people;
  }
}
