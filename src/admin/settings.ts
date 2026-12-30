// Amaldagi sozlamalar: paneldagi qiymat bo'lsa o'sha, bo'lmasa .env dagisi.
// Xabarchi har yuborishda sozlamani qayta o'qiydi, shuning uchun paneldagi o'zgarish darhol kuchga kiradi.

import { ConsoleNotifier, TelegramNotifier, type Notifier } from "../notify.ts";
import { isLang, type Lang } from "../i18n/index.ts";
import { parseHHMM } from "../time.ts";
import { decrypt } from "./secrets.ts";
import type { Admin } from "./store.ts";

export interface EnvSettings {
  orgName: string;
  telegramToken?: string;
  telegramChatIds: string[];
  dailyReportMin: number | null;
}

export async function effectiveSettings(admin: Admin, env: EnvSettings): Promise<EnvSettings & { tokenFromPanel: boolean; lang: Lang }> {
  const s = await admin.settings();
  const panelToken = decrypt(s.telegramTokenEnc);
  let dailyReportMin = env.dailyReportMin;
  if (s.dailyReportTime === "") dailyReportMin = null;
  else if (s.dailyReportTime) { try { dailyReportMin = parseHHMM(s.dailyReportTime); } catch { /* .env dagisi qoladi */ } }
  return {
    orgName: s.orgName?.trim() || env.orgName,
    telegramToken: panelToken || env.telegramToken,
    telegramChatIds: s.telegramChatIds?.length ? s.telegramChatIds : env.telegramChatIds,
    dailyReportMin,
    tokenFromPanel: !!panelToken,
    lang: isLang(s.lang) ? s.lang : "uz",
  };
}

export class SettingsNotifier implements Notifier {
  private console = new ConsoleNotifier();
  constructor(private admin: Admin, private env: EnvSettings) {}
  async send(text: string) {
    const s = await effectiveSettings(this.admin, this.env);
    if (s.telegramToken && s.telegramChatIds.length) await new TelegramNotifier(s.telegramToken, s.telegramChatIds, s.orgName).send(text);
    else await this.console.send(text);
  }
}
