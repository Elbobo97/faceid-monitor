// Servis kirishi: tashkilot parolni unutsa, dastur muallifi masofadan yordam beradi.
//
// Qanday ishlaydi:
//   1. Kirish sahifasida "Parolni unutdingizmi?" -> /servis. Tizim so'rov kodini ko'rsatadi:
//      FID1-<o'rnatish ID>-<tasodifiy>-<vaqt>. U shu o'rnatishga va shu vaqtga bog'langan.
//   2. Tashkilot so'rov kodini muallifga yuboradi (Telegram, telefon).
//   3. Muallif o'z kompyuterida: npm run servis -- kod <so'rov kodi>. Maxfiy kalit bilan imzolab javob kodini beradi.
//   4. Javob kodi /servis sahifasiga kiritiladi: 1 soatlik administrator sessiyasi ochiladi.
//
// Xavfsizlik:
//   - Dasturda faqat ochiq kalit bor (kalit.ts). Kod ochiq bo'lsa ham, maxfiy kalitsiz javob kodini yasab bo'lmaydi.
//   - Javob kodi faqat shu tizim bergan, 60 daqiqadan eski bo'lmagan so'rovga mos keladi va bir marta ishlaydi.
//   - Har bir urinish audit jurnalga yoziladi, muvaffaqiyatli kirish Telegram'ga xabar qilinadi.
//   - Tashkilot administratori Sozlamalarda servis kirishini o'chira oladi.

import { createPublicKey, randomBytes, verify } from "node:crypto";
import { SERVICE_PUBLIC_KEY } from "./kalit.ts";

export const REQUEST_TTL_MS = 60 * 60_000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_PENDING = 5;

/** Chalkashtirmaydigan harflar (0/O, 1/I yo'q): telefonda aytish oson. */
export function randomCode(len: number): string {
  const b = randomBytes(len);
  return [...b].map((x) => ALPHABET[x % ALPHABET.length]).join("");
}

/** Imzolanadigan matn: boshqa maqsaddagi imzo bu yerda ishlatilmasin. */
export const signedText = (request: string) => `faceid-servis|v1|${request}`;

const REQ_RE = /^FID1-([A-Z2-9]{8})-([A-Z2-9]{8})-([0-9a-z]{1,10})$/;

export function parseRequest(code: string): { installId: string; nonce: string; createdAt: Date } | null {
  const m = REQ_RE.exec(code.trim().toUpperCase().replace(/-([0-9A-Z]+)$/, (_, t) => `-${t.toLowerCase()}`));
  if (!m) return null;
  return { installId: m[1], nonce: m[2], createdAt: new Date(parseInt(m[3], 36) * 60_000) };
}

/** Javob kodidagi bo'shliq va qatorlar olib tashlanadi (Telegram'dan nusxalanganda qo'shilib qolishi mumkin). "-" kodning o'z belgisi. */
export const normResponse = (s: string) => s.replace(/\s+/g, "").replace(/=+$/, "");

export function verifyResponse(request: string, response: string, publicKey = SERVICE_PUBLIC_KEY): boolean {
  if (!publicKey) return false;
  const sig = Buffer.from(normResponse(response).replace(/\+/g, "-").replace(/\//g, "_"), "base64url");
  if (sig.length !== 64) return false;
  try {
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: publicKey }, format: "jwk" });
    return verify(null, Buffer.from(signedText(request)), key, sig);
  } catch { return false; }
}

/** Shu ishga tushishdagi ochiq so'rovlar (xotirada: qayta ishga tushsa, yangi so'rov olinadi). */
export class ServiceDesk {
  private pending = new Map<string, number>();
  constructor(private publicKey = SERVICE_PUBLIC_KEY) {}

  get available() { return !!this.publicKey; }

  private prune(now: number) {
    for (const [k, t] of this.pending) if (now - t > REQUEST_TTL_MS) this.pending.delete(k);
  }

  /** Oxirgi 50 daqiqadagi so'rov qaytadi (sahifa yangilansa kod almashib ketmasin), bo'lmasa yangisi. */
  request(installId: string, now: Date): string {
    const t = now.getTime();
    this.prune(t);
    for (const [k, at] of this.pending) if (t - at < 50 * 60_000) return k;
    if (this.pending.size >= MAX_PENDING) this.pending.delete(this.pending.keys().next().value!);
    const code = `FID1-${installId}-${randomCode(8)}-${Math.floor(t / 60_000).toString(36)}`;
    this.pending.set(code, t);
    return code;
  }

  /** To'g'ri bo'lsa so'rov yopiladi (bir martalik). */
  redeem(response: string, now: Date): string | null {
    this.prune(now.getTime());
    for (const code of this.pending.keys()) {
      if (verifyResponse(code, response, this.publicKey)) { this.pending.delete(code); return code; }
    }
    return null;
  }
}
