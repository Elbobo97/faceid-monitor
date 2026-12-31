// Asosiy kuzatuvchi: qurilmalar holatini tekshiradi, o'chsa yoki tiklansa xabar beradi,
// hodisalar jurnalini tortib bazaga yozadi va kunlik hisobot yuboradi.

import { buildAttendance } from "./attendance.ts";
import { classify, resolveDirection } from "./events.ts";
import type { Notifier } from "./notify.ts";
import type { NewEvent, Repo } from "./repo/types.ts";
import { humanDuration, localDate, localDayRange, localMinutesOfDay, localTime } from "./time.ts";
import type { AccessAdapter, DeviceRow } from "./types.ts";

export interface MonitorOptions {
  offlineAfterFails: number;
  backfillDays: number;
  workStartMin: number;
  workDays?: Set<number>;
  lateGraceMin: number;
  dailyReportMin: number | null;
  syncPersonsHours: number;
  /** Kunlik hisobot matni (berilmasa oddiy hisob). Panelda smena va ta'tillar bo'lsa, jurnal bo'yicha yoziladi. */
  summary?: (date: string) => Promise<string>;
}

const OVERLAP_MS = 2 * 60_000; // kechroq yozilgan hodisa ham tushib qolmasin
const PERSONS_RETRY_MS = 10 * 60_000; // ro'yxat to'liq olinmasa, qayta urinish oralig'i

export class Monitor {
  private lastReportDate: string | null = null;
  private nextPersonsSync = 0;
  private lastErrorSeen = new Map<number, string | null>();
  constructor(
    private repo: Repo,
    private adapters: Map<string, AccessAdapter>,
    private notifier: Notifier,
    private o: MonitorOptions,
    private now: () => Date = () => new Date(),
  ) {
    const n = this.now();
    if (o.dailyReportMin != null && localMinutesOfDay(n) >= o.dailyReportMin) this.lastReportDate = localDate(n);
  }

  /** Paneldagi sozlama o'zgarganda. Bugungi vaqt o'tib ketgan bo'lsa, bugun yuborilmaydi (darhol yuborib yubormasin). */
  setDailyReportMin(min: number | null) {
    if (min === this.o.dailyReportMin) return;
    this.o.dailyReportMin = min;
    const n = this.now();
    if (min != null && localMinutesOfDay(n) >= min) this.lastReportDate = localDate(n);
  }

  private where(d: DeviceRow) {
    return `${d.name}${d.location ? ` (${d.location})` : ""}, ${d.host}`;
  }

  /** Hamma qurilmalar holatini bir marta tekshiradi. */
  async checkStatusOnce(): Promise<void> {
    const devices = (await this.repo.listDevices()).filter((d) => d.enabled);
    await Promise.all(devices.map((d) => this.checkOne(d)));
  }

  private async checkOne(d: DeviceRow) {
    const a = this.adapters.get(d.code);
    if (!a) return;
    const at = this.now();
    const r = await a.getStatus();
    const reachable = r.online;
    const failCount = reachable ? 0 : d.failCount + 1;
    let state = d.state;
    if (reachable) state = "ONLINE";
    else if (failCount >= this.o.offlineAfterFails) state = "OFFLINE";

    await this.repo.updateStatus(d.id, {
      state, failCount, checkedAt: at, ok: reachable && !r.error,
      error: r.error ?? null, latencyMs: r.latencyMs ?? null, info: r.info,
    });

    if (state !== d.state) {
      await this.repo.logStatusChange(d.id, at, state, r.error ?? null);
      if (state === "OFFLINE") {
        const last = d.lastOkAt ? `${localDate(d.lastOkAt)} ${localTime(d.lastOkAt)}` : "noma'lum";
        await this.notifier.send(
          `[O'CHDI] Face ID terminal javob bermayapti\n${this.where(d)}\nSabab: ${r.error ?? "noma'lum"}\nOxirgi javob: ${last}`);
      } else if (state === "ONLINE" && d.state === "OFFLINE") {
        const down = d.stateSince ? humanDuration(at.getTime() - d.stateSince.getTime()) : "noma'lum";
        await this.notifier.send(
          `[TIKLANDI] Face ID terminal yana ishlayapti\n${this.where(d)}\nO'chiq turdi: ${down}\nUshbu vaqtdagi o'tishlar terminal xotirasidan tortib olinadi.`);
      }
    }

    // Qurilma javob beryapti, lekin login/parol xato yoki boshqa ISAPI xatosi: bir marta xabar beramiz.
    const prevErr = this.lastErrorSeen.has(d.id) ? this.lastErrorSeen.get(d.id)! : d.lastError;
    const curErr = reachable ? r.error ?? null : null;
    if (reachable && curErr && curErr !== prevErr) {
      await this.notifier.send(`[XATO] Terminal tarmoqda, lekin ma'lumot bermayapti\n${this.where(d)}\n${curErr}`);
    }
    this.lastErrorSeen.set(d.id, reachable ? curErr : prevErr);
  }

  /** Ishlayotgan qurilmalardan yangi hodisalarni tortadi. O'chiq qurilma tiklanganda bo'shliq ham to'ldiriladi. */
  async pullEventsOnce(): Promise<number> {
    const devices = (await this.repo.listDevices()).filter((d) => d.enabled && d.state === "ONLINE");
    let total = 0;
    for (const d of devices) {
      const a = this.adapters.get(d.code);
      if (!a) continue;
      const to = this.now();
      const from = d.eventCursor
        ? new Date(d.eventCursor.getTime() - OVERLAP_MS)
        : new Date(to.getTime() - this.o.backfillDays * 86_400_000);
      try {
        const raw = await a.fetchEvents(from, to);
        const rows: NewEvent[] = raw.map((e) => {
          const c = classify(e);
          return {
            serialNo: e.serialNo, time: e.time, major: e.major, minor: e.minor,
            result: c.result, label: c.label,
            direction: c.result === "PASS" ? resolveDirection(e, d) : null,
            employeeNo: e.employeeNo ?? null, name: e.name ?? null, cardNo: e.cardNo ?? null,
            readerNo: e.readerNo ?? null, verifyMode: e.verifyMode ?? null,
          };
        });
        const n = await this.repo.insertEvents(d.id, rows);
        const people = new Map<string, string>();
        for (const e of raw) if (e.employeeNo) people.set(e.employeeNo, e.name ?? "");
        // Davomatga kirmaydigan terminal (yotoqxona) odamlari xodimlar ro'yxatiga qo'shilmaydi.
        if (people.size && d.forAttendance) await this.repo.upsertPersons([...people].map(([employeeNo, name]) => ({ employeeNo, name })));
        const latest = raw.reduce<Date | null>((m, e) => (!m || e.time > m ? e.time : m), null);
        // Kursor bizning soat emas, terminal yozgan oxirgi hodisa vaqti bo'yicha suriladi. Shunda terminal
        // soati orqada bo'lsa ham, bir tortishga sig'magan hodisalar qolsa ham, keyingi safar olinadi.
        if (latest && (!d.eventCursor || latest > d.eventCursor)) await this.repo.setEventCursor(d.id, latest, latest);
        total += n;
      } catch (e) {
        console.error(`[hodisalar] ${d.code}: ${(e as Error).message}`);
      }
    }
    return total;
  }

  /** Qurilmalardagi foydalanuvchilar ro'yxatini bazaga ko'chiradi (kelmaganlarni bilish uchun). */
  async syncPersonsIfDue(force = false): Promise<void> {
    const n = this.now().getTime();
    if (!force && n < this.nextPersonsSync) return;
    this.nextPersonsSync = n + Math.min(PERSONS_RETRY_MS, this.o.syncPersonsHours * 3_600_000);
    let complete = true;
    const seen = new Set<string>();
    for (const d of (await this.repo.listDevices()).filter((x) => x.enabled && x.forAttendance)) {
      const a = this.adapters.get(d.code);
      if (d.state !== "ONLINE" || !a?.listPersons) { complete = false; continue; }
      try {
        const list = await a.listPersons();
        await this.repo.upsertPersons(list);
        for (const p of list) seen.add(p.employeeNo);
      } catch (e) {
        complete = false;
        console.error(`[xodimlar] ${d.code}: ${(e as Error).message}`);
      }
    }
    if (!complete) return;
    this.nextPersonsSync = n + this.o.syncPersonsHours * 3_600_000;
    // Faqat hamma terminal ro'yxati to'liq olinganda: hech birida yo'q xodim "kelmadi" ro'yxatidan chiqadi.
    if (seen.size) await this.repo.setPersonsOnTerminal([...seen]);
  }

  /** Belgilangan vaqtda kuniga bir marta Telegram'ga qisqa hisobot. */
  async dailyReportIfDue(): Promise<boolean> {
    if (this.o.dailyReportMin == null) return false;
    const n = this.now();
    const today = localDate(n);
    if (this.lastReportDate === today || localMinutesOfDay(n) < this.o.dailyReportMin) return false;
    const text = this.o.summary ? await this.o.summary(today) : await this.dailySummary(today); // baza xatosi bo'lsa, keyingi aylanishda qayta uriniladi
    this.lastReportDate = today;
    await this.notifier.send(text);
    return true;
  }

  async dailySummary(date: string): Promise<string> {
    const [from, to] = localDayRange(date);
    const all = await this.repo.listDevices();
    const devices = all.filter((d) => d.enabled);
    const rep = buildAttendance(date, await this.repo.events({ from, to }), await this.repo.listPersons(),
      { workStartMin: this.o.workStartMin, graceMin: this.o.lateGraceMin, workDays: this.o.workDays,
        excludeDeviceIds: new Set(all.filter((d) => !d.forAttendance).map((d) => d.id)) });
    const off = devices.filter((d) => d.state === "OFFLINE");
    const lines = [
      `Face ID kunlik hisobot, ${date}`,
      `Terminallar: ${devices.length - off.length}/${devices.length} ishlayapti`,
      ...off.map((d) => `  o'chiq: ${d.name}`),
      rep.dayOff ? `Dam olish kuni. Kelganlar: ${rep.totals.present}`
        : `Keldi: ${rep.totals.present}, kechikdi: ${rep.totals.late}, kelmadi: ${rep.totals.absent}`,
      `Hali ichkarida: ${rep.totals.stillInside}`,
      `Tanilmagan urinishlar: ${rep.totals.failed}`,
    ];
    return lines.join("\n");
  }
}
