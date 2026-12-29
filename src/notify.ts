// Ogohlantirishlar: Telegram (token va chat berilgan bo'lsa) va har doim konsol logi.

export interface Notifier { send(text: string): Promise<void>; }

export class ConsoleNotifier implements Notifier {
  sent: string[] = [];
  async send(text: string) { this.sent.push(text); console.log(`[xabar] ${text.replace(/\n/g, " | ")}`); }
}

export class TelegramNotifier implements Notifier {
  constructor(private token: string, private chatIds: string[], private orgName = "") {}

  async send(text: string) { await this.trySend(text); }

  /** Yuboradi va har bir chat bo'yicha xatolarni qaytaradi (bo'sh ro'yxat: hammasi yetdi). */
  async trySend(text: string): Promise<string[]> {
    console.log(`[telegram] ${text.replace(/\n/g, " | ")}`);
    const errors: string[] = [];
    for (const chat_id of this.chatIds) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id, text: this.orgName ? `${this.orgName}\n${text}` : text, disable_web_page_preview: true }),
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
          const body = await res.text();
          let desc = body.slice(0, 200);
          try { desc = String(JSON.parse(body).description ?? desc); } catch { /* matn qoladi */ }
          errors.push(`${chat_id}: ${explain(res.status, desc)}`);
          console.error(`[telegram] ${chat_id}: ${res.status} ${desc}`);
        }
      } catch (e) {
        errors.push(`${chat_id}: Telegram serveriga ulanib bo'lmadi (${(e as Error).message})`);
        console.error(`[telegram] yuborilmadi: ${(e as Error).message}`);
      }
    }
    return errors;
  }
}

/** Telegram javobini tushunarli qiladi. */
function explain(status: number, desc: string): string {
  if (status === 401) return "bot tokeni noto'g'ri (Unauthorized)";
  if (/chat not found/i.test(desc)) return "chat topilmadi: chat ID ni tekshiring; shaxsiy chat bo'lsa avval botga /start yozing, guruh bo'lsa botni guruhga qo'shing";
  if (/bot was blocked/i.test(desc)) return "foydalanuvchi botni bloklagan";
  if (/not enough rights|have no rights/i.test(desc)) return "botda bu guruh yoki kanalga yozish huquqi yo'q";
  if (/bots can't send messages to bots/i.test(desc)) return "chat ID botning o'ziniki: o'zingizning ID ingizni yozing";
  return `${status} ${desc}`;
}
