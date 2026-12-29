// Hikvision Face ID terminallari (DS-K1T... seriyasi) uchun ISAPI adapteri.
// Faqat o'qiydi: qurilma ma'lumoti, hodisalar jurnali va foydalanuvchilar ro'yxati.
// Qurilmada hech narsani o'zgartirmaydi.

import { randomUUID } from "node:crypto";
import { digestFetch } from "../isapi/digest.ts";
import { isapiTime, parseDeviceTime } from "../time.ts";
import type { AccessAdapter, DeviceConfig, DeviceInfo, PersonInfo, RawAccessEvent, StatusResult } from "../types.ts";

const PAGE = 30;          // ko'p terminallar bir so'rovda 30 tadan ortiq bermaydi
const MAX_PAGES = 200;    // bitta tortishda ko'pi bilan 6000 hodisa, qolgani keyingi tortishda
const MAX_PERSON_PAGES = 2000;
const AUTH_RETRY_MS = 15 * 60_000; // parol rad etilsa, shu vaqtgacha qayta login qilinmaydi
const AUTH_ERROR = "Login yoki parol noto'g'ri (401)";

function tag(xml: string, name: string): string | undefined {
  const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
  return m?.[1]?.trim() || undefined;
}

export class HikvisionAdapter implements AccessAdapter {
  private base: string;
  private authBlockedUntil = 0;
  constructor(private cfg: DeviceConfig, private timeoutMs = 8000) {
    const scheme = cfg.https ? "https" : "http";
    const port = cfg.port ?? (cfg.https ? 443 : 80);
    this.base = `${scheme}://${cfg.host}:${port}`;
  }

  /**
   * Parol rad etilsa, AUTH_RETRY_MS davomida login yuborilmaydi: Hikvision ketma-ket
   * xato urinishlardan keyin foydalanuvchini yoki IP manzilni bloklaydi.
   */
  private async req(path: string, method = "GET", body?: unknown): Promise<Response> {
    if (Date.now() < this.authBlockedUntil) throw new Error(AUTH_ERROR);
    const res = await digestFetch(this.base + path, {
      username: this.cfg.username ?? "admin",
      password: this.cfg.password ?? "",
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      timeoutMs: this.timeoutMs,
    });
    if (res.status === 401) this.authBlockedUntil = Date.now() + AUTH_RETRY_MS;
    return res;
  }

  async getStatus(): Promise<StatusResult> {
    const t0 = Date.now();
    try {
      const path = "/ISAPI/System/deviceInfo";
      // Login to'xtatib turilganda ham terminal tarmoqdaligini parolsiz so'rov bilan bilamiz.
      const blocked = Date.now() < this.authBlockedUntil;
      const res = blocked ? await fetch(this.base + path, { signal: AbortSignal.timeout(this.timeoutMs) }) : await this.req(path);
      const text = await res.text();
      const latencyMs = Date.now() - t0;
      if (blocked || res.status === 401) return { online: true, latencyMs, error: AUTH_ERROR };
      if (!res.ok) return { online: true, latencyMs, error: `Qurilma ${res.status} javob berdi` };
      const info: DeviceInfo = {
        deviceName: tag(text, "deviceName"),
        model: tag(text, "model"),
        serialNumber: tag(text, "serialNumber"),
        firmwareVersion: tag(text, "firmwareVersion"),
        macAddress: tag(text, "macAddress"),
      };
      return { online: true, latencyMs, info };
    } catch (e) {
      const err = e as Error & { cause?: { code?: string; message?: string; errors?: { code?: string }[] } };
      const code = err.name === "TimeoutError" || err.name === "AbortError" ? "TimeoutError"
        : err.cause?.code ?? err.cause?.errors?.[0]?.code ?? "";
      const msg = code === "TimeoutError" ? "Javob kelmadi (timeout)"
        : code === "ECONNREFUSED" ? "Ulanish rad etildi (port yopiq)"
        : code === "EHOSTUNREACH" || code === "ENETUNREACH" ? "Tarmoqda topilmadi"
        : code === "ECONNRESET" ? "Ulanish uzildi"
        : `Ulanib bo'lmadi: ${err.cause?.message ?? err.message}`;
      return { online: false, error: msg };
    }
  }

  async fetchEvents(from: Date, to: Date): Promise<RawAccessEvent[]> {
    const searchID = randomUUID();
    const out: RawAccessEvent[] = [];
    let position = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await this.req("/ISAPI/AccessControl/AcsEvent?format=json", "POST", {
        AcsEventCond: {
          searchID,
          searchResultPosition: position,
          maxResults: PAGE,
          major: 5,
          minor: 0,
          startTime: isapiTime(from),
          endTime: isapiTime(to),
        },
      });
      if (!res.ok) throw new Error(`AcsEvent so'rovi ${res.status} qaytardi: ${(await res.text()).slice(0, 200)}`);
      const data = (await res.json()) as {
        AcsEvent?: { responseStatusStrg?: string; numOfMatches?: number; InfoList?: any[] };
      };
      const ae = data.AcsEvent ?? {};
      const list = ae.InfoList ?? [];
      for (const it of list) {
        if (it.time == null) continue;
        out.push({
          serialNo: Number(it.serialNo ?? 0),
          time: parseDeviceTime(String(it.time)),
          major: Number(it.major),
          minor: Number(it.minor),
          employeeNo: (it.employeeNoString ?? (it.employeeNo != null ? String(it.employeeNo) : undefined)) || undefined,
          name: it.name || undefined,
          cardNo: it.cardNo || undefined,
          readerNo: it.cardReaderNo != null ? Number(it.cardReaderNo) : undefined,
          doorNo: it.doorNo != null ? Number(it.doorNo) : undefined,
          verifyMode: it.currentVerifyMode || undefined,
          attendanceStatus: it.attendanceStatus || undefined,
          mask: it.mask || undefined,
        });
      }
      position += list.length;
      if (ae.responseStatusStrg !== "MORE" || list.length === 0) break;
    }
    return out;
  }

  async listPersons(): Promise<PersonInfo[]> {
    const searchID = randomUUID();
    const out: PersonInfo[] = [];
    let position = 0;
    for (let page = 0; ; page++) {
      if (page >= MAX_PERSON_PAGES) throw new Error("Xodimlar ro'yxati juda uzun, to'liq o'qilmadi");
      const res = await this.req("/ISAPI/AccessControl/UserInfo/Search?format=json", "POST", {
        UserInfoSearchCond: { searchID, searchResultPosition: position, maxResults: PAGE },
      });
      if (!res.ok) throw new Error(`UserInfo so'rovi ${res.status} qaytardi`);
      const data = (await res.json()) as { UserInfoSearch?: { responseStatusStrg?: string; UserInfo?: any[] } };
      const s = data.UserInfoSearch ?? {};
      const list = s.UserInfo ?? [];
      for (const u of list) if (u.employeeNo) out.push({ employeeNo: String(u.employeeNo), name: String(u.name ?? "") });
      position += list.length;
      if (s.responseStatusStrg !== "MORE" || list.length === 0) break;
    }
    return out;
  }
}
