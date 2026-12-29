// Umumiy turlar. Adapter (Hikvision, demo, kelajakda boshqa brend) shu shartnomaga moslashadi.

/** Qurilma qaysi yo'nalish uchun o'rnatilgan. BOTH: kirish va chiqish o'quvchisi bitta qurilmada. */
export type Direction = "IN" | "OUT" | "BOTH";

export interface DeviceConfig {
  /** Qisqa noyob kod, masalan "FT-KPP-1". Bazada shu bilan topiladi. */
  code: string;
  name: string;
  location?: string;
  adapter: "hikvision" | "mock";
  host: string;
  port?: number;
  https?: boolean;
  username?: string;
  password?: string;
  direction: Direction;
  /** BOTH bo'lsa: qaysi o'quvchi (cardReaderNo) kirish ekani. Odatda 1 - kirish, 2 - chiqish. */
  inReaderNo?: number;
  /** false bo'lsa (masalan yotoqxona), o'tishlar ish davomatiga kirmaydi, faqat jurnalda ko'rinadi. */
  attendance?: boolean;
  enabled?: boolean;
}

export interface DeviceInfo {
  deviceName?: string;
  model?: string;
  serialNumber?: string;
  firmwareVersion?: string;
  macAddress?: string;
}

export interface StatusResult {
  online: boolean;
  latencyMs?: number;
  info?: DeviceInfo;
  error?: string;
}

export interface RawAccessEvent {
  /** Qurilma ichidagi tartib raqami. Takrorni aniqlash uchun ishlatiladi. */
  serialNo: number;
  time: Date;
  major: number;
  minor: number;
  employeeNo?: string;
  name?: string;
  cardNo?: string;
  readerNo?: number;
  doorNo?: number;
  verifyMode?: string;
  /** Qurilmada davomat rejimi yoqilgan bo'lsa: checkIn / checkOut / breakOut ... */
  attendanceStatus?: string;
  mask?: string;
}

export interface PersonInfo {
  employeeNo: string;
  name: string;
}

/** Har qanday qurilma turi shu uchta amalni bajara olishi kerak. */
export interface AccessAdapter {
  getStatus(): Promise<StatusResult>;
  fetchEvents(from: Date, to: Date): Promise<RawAccessEvent[]>;
  /** Ixtiyoriy: qurilmadagi foydalanuvchilar ro'yxati (kelmaganlarni aniqlash uchun). */
  listPersons?(): Promise<PersonInfo[]>;
}

export type DeviceState = "UNKNOWN" | "ONLINE" | "OFFLINE";

export interface DeviceRow {
  id: number;
  code: string;
  name: string;
  location: string | null;
  host: string;
  direction: Direction;
  inReaderNo: number;
  forAttendance: boolean;
  enabled: boolean;
  state: DeviceState;
  failCount: number;
  stateSince: Date | null;
  lastCheckAt: Date | null;
  lastOkAt: Date | null;
  lastError: string | null;
  latencyMs: number | null;
  model: string | null;
  serialNumber: string | null;
  firmwareVersion: string | null;
  eventCursor: Date | null;
  lastEventAt: Date | null;
}

export type EventResult = "PASS" | "FAIL" | "OTHER";

export interface EventRow {
  id: number;
  deviceId: number;
  deviceCode: string;
  deviceName: string;
  serialNo: number;
  time: Date;
  major: number;
  minor: number;
  result: EventResult;
  label: string;
  direction: "IN" | "OUT" | null;
  employeeNo: string | null;
  name: string | null;
  cardNo: string | null;
  readerNo: number | null;
  verifyMode: string | null;
}

export interface StatusChange {
  deviceId: number;
  deviceCode: string;
  deviceName: string;
  at: Date;
  state: DeviceState;
  note: string | null;
}

export interface PersonRow {
  employeeNo: string;
  name: string;
  department: string | null;
  active: boolean;
}
