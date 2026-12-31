// Interfeys tili. Sahifalar o'zbekcha yoziladi; rus tili tanlansa tayyor HTML lug'at bo'yicha o'giriladi.
// Lug'atda yo'q matn o'zbekcha qoladi (hech narsa buzilmaydi), shuning uchun yangi sahifa qo'shilsa ham panel ishlaydi.
// Faqat matn, placeholder/title/aria-label va confirm('...') o'giriladi: <script>, <style>, <textarea>, <code>
// ichi va input qiymatlari (foydalanuvchi ma'lumoti) tegilmaydi.

import { RU_PATTERNS, RU_PHRASES } from "./ru.ts";

export type Lang = "uz" | "ru";
export const LANGS: Lang[] = ["uz", "ru"];
export const LANG_NAMES: Record<Lang, string> = { uz: "O'zbekcha", ru: "Русский" };
export const LANG_COOKIE = "til";

export const isLang = (s: unknown): s is Lang => s === "uz" || s === "ru";

/** Apostrofning har xil yozilishi bitta ko'rinishga keltiriladi (lug'at kaliti ham shunday). */
const normApos = (s: string) => s.replace(/&#39;|[’ʻʼ‘`]/g, "'");

const LETTER = "\\p{L}\\p{N}'";
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface Compiled { re: RegExp; map: Map<string, string> }
let compiled: Compiled | null = null;

function dict(): Compiled {
  if (compiled) return compiled;
  const map = new Map<string, string>();
  for (const [uz, ru] of RU_PHRASES) map.set(normApos(uz).toLowerCase().replace(/\s+/g, " "), ru);
  // HTML ichida matn qatorlarga bo'linib ketgan bo'lishi mumkin: har qanday bo'shliq bitta deb olinadi.
  const keys = [...map.keys()].sort((a, b) => b.length - a.length).map((k) => escRe(k).replace(/ /g, "\\s+"));
  // "/bugun" kabi bot buyruqlari va "@nom" o'girilmaydi.
  const re = new RegExp(`(?<![${LETTER}/@])(?:${keys.join("|")})(?![${LETTER}])`, "giu");
  return (compiled = { re, map });
}

/** Tarjimaning birinchi harfini asl matndagi kabi katta yoki kichik qiladi. */
function matchCase(src: string, out: string): string {
  const a = src[0], b = out[0];
  if (!a || !b) return out;
  const upper = a !== a.toLowerCase() && a === a.toUpperCase();
  return (upper ? b.toUpperCase() : b.toLowerCase()) + out.slice(1);
}

// Foydalanuvchi ma'lumoti (ism, login, tashkilot nomi) shu ko'rinmas belgilar orasida keladi va o'girilmaydi.
// Masalan "Juma" yoki "Sana" ismi hafta kuni yoki sana deb tarjima qilinmasligi uchun.
export const NT_OPEN = "⁣", NT_CLOSE = "⁤";
const NT_PART = /⁣[^⁤]*⁤/g;
export const stripMarks = (s: string) => s.replace(/[⁣⁤]/g, "");

/** Oddiy matnni o'giradi (HTML emas). */
export function translateText(text: string, lang: Lang): string {
  if (lang === "uz" || !text.trim()) return stripMarks(text);
  if (text.includes(NT_OPEN)) {
    let out = "", last = 0;
    for (const m of text.matchAll(NT_PART)) {
      out += translatePlain(text.slice(last, m.index), lang) + m[0];
      last = m.index! + m[0].length;
    }
    return stripMarks(out + translatePlain(text.slice(last), lang));
  }
  return translatePlain(text, lang);
}

function translatePlain(text: string, lang: Lang): string {
  if (!text.trim()) return text;
  let s = normApos(text);
  for (const [re, fn] of RU_PATTERNS) s = s.replace(re, fn as (...a: string[]) => string);
  const { re, map } = dict();
  return s.replace(re, (m) => {
    const ru = map.get(m.toLowerCase().replace(/\s+/g, " "));
    // Lotin harfi bilan boshlangan tarjima (Telegram, Excel, ID) o'zgarmaydi.
    return ru == null ? m : /^[A-Za-z]/.test(ru) ? ru : matchCase(m, ru);
  });
}

/**
 * CSV (Excel): sarlavha qatori to'liq o'giriladi, qolgan qatorlarda faqat lug'atdagi iboraga to'liq teng katak
 * (holat, ta'til turi va h.k.). Ism va izohlar o'zgarmaydi.
 */
export function translateCsv(body: string, lang: Lang): string {
  if (lang === "uz") return body;
  const { map } = dict();
  return body.split("\r\n").map((line, i) => i === 0 ? translatePlain(line, lang) : line.split(";").map((cell) => {
    const q = /^"(.*)"$/s.exec(cell);
    const v = normApos((q ? q[1] : cell).replace(/""/g, '"')).trim();
    const ru = v && map.get(v.toLowerCase());
    return ru ? (q ? `"${matchCase(v, ru).replace(/"/g, '""')}"` : matchCase(v, ru)) : cell;
  }).join(";")).join("\r\n");
}

const SKIP_TAGS =new Set(["script", "style", "textarea", "code", "pre"]);
const ATTRS = /\s(placeholder|title|aria-label)="([^"]*)"/g;
const CONFIRM = /confirm\('((?:\\.|[^'\\])*)'\)/g;

/** HTML sahifani o'giradi. */
export function translateHtml(html: string, lang: Lang): string {
  if (lang === "uz") return stripMarks(html);
  let out = "";
  let skip: string | null = null;
  const re = /<[^>]*>|[^<]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const tok = m[0];
    if (tok[0] === "<") {
      const name = /^<\/?\s*([a-zA-Z0-9]+)/.exec(tok)?.[1]?.toLowerCase() ?? "";
      if (skip) { if (tok.startsWith("</") && name === skip) skip = null; out += tok; continue; }
      if (!tok.startsWith("</") && SKIP_TAGS.has(name) && !tok.endsWith("/>")) skip = name;
      out += translateTag(tok, lang);
    } else out += skip ? tok : translateText(tok, lang);
  }
  return stripMarks(out).replace(/<html lang="uz"/, `<html lang="${lang}"`);
}

function translateTag(tag: string, lang: Lang): string {
  let t = tag.replace(ATTRS, (_, k: string, v: string) => ` ${k}="${translateText(v, lang)}"`);
  if (t.includes("confirm(")) {
    t = t.replace(CONFIRM, (_, v: string) => {
      const plain = v.replace(/\\'/g, "'").replace(/\\\\/g, "\\");
      return `confirm('${translateText(plain, lang).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}')`;
    });
  }
  return t;
}

/** Til: avval foydalanuvchi tanlagani (cookie), keyin tashkilot sozlamasi, bo'lmasa o'zbekcha. */
export function pickLang(cookieHeader: string | undefined, orgLang: string | null | undefined): Lang {
  const m = new RegExp(`(?:^|;\\s*)${LANG_COOKIE}=([a-z]{2})`).exec(cookieHeader ?? "");
  if (m && isLang(m[1])) return m[1];
  return isLang(orgLang) ? orgLang : "uz";
}

/** Rus tilida songa qarab so'z shakli: 1 устройство, 2 устройства, 5 устройств. */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}
