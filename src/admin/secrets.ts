// Bazada saqlanadigan maxfiy qiymatlar (terminal parollari, Telegram tokeni) uchun shifrlash (AES-256-GCM).
// Kalit bazada emas: .env dagi SECRET_KEY dan yoki loyiha papkasidagi secret.key faylidan olinadi.
// Shunda baza nusxasini olgan odam parollarni o'qiy olmaydi.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";

let cached: Buffer | null = null;

/** Sinovlar uchun: kalitni qo'lda berish. */
export function _setKey(k: string | null) { cached = k == null ? null : createHash("sha256").update(k).digest(); }

function key(): Buffer {
  if (cached) return cached;
  const env = process.env.SECRET_KEY?.trim();
  if (env) return (cached = createHash("sha256").update(env).digest());
  const file = process.env.SECRET_KEY_FILE || "./secret.key";
  if (!existsSync(file)) {
    writeFileSync(file, randomBytes(32).toString("hex") + "\n", { mode: 0o600 });
    try { chmodSync(file, 0o600); } catch { /* Windows */ }
    console.warn(`Shifrlash kaliti yaratildi: ${file}. Zaxira nusxa olganda uni ham saqlang, aks holda terminal parollari qayta kiritiladi.`);
  }
  return (cached = createHash("sha256").update(readFileSync(file, "utf8").trim()).digest());
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${iv.toString("base64url")}:${c.getAuthTag().toString("base64url")}:${ct.toString("base64url")}`;
}

/** Kalit almashgan yoki qiymat buzilgan bo'lsa null. */
export function decrypt(enc: string | null | undefined): string | null {
  if (!enc) return null;
  const [v, iv, tag, ct] = enc.split(":");
  if (v !== "v1" || !iv || !tag || ct == null) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch { return null; }
}
