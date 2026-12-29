// Ogohlantirishlar: Telegram (token va chat berilgan bo'lsa) va har doim konsol logi.

export interface Notifier { send(text: string): Promise<void>; }

export class ConsoleNotifier implements Notifier {
  sent: string[] = [];
  async send(text: string) { this.sent.push(text); console.log(`[xabar] ${text.replace(/\n/g, " | ")}`); }
}

export class TelegramNotifier implements Notifier {
  constructor(private token: string, private chatIds: string[], private orgName = "") {}
  async send(text: string) {
    console.log(`[telegram] ${text.replace(/\n/g, " | ")}`);
    for (const chat_id of this.chatIds) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id, text: this.orgName ? `${this.orgName}\n${text}` : text, disable_web_page_preview: true }),
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) console.error(`[telegram] ${chat_id}: ${res.status} ${(await res.text()).slice(0, 200)}`);
      } catch (e) {
        console.error(`[telegram] yuborilmadi: ${(e as Error).message}`);
      }
    }
  }
}
