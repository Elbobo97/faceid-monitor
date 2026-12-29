// HTTP Digest autentifikatsiyasi (RFC 7616). Hikvision ISAPI shuni talab qiladi.
// Tashqi kutubxonasiz, Node'ning o'zidagi fetch va crypto bilan.

import { createHash, randomBytes } from "node:crypto";

export interface DigestOptions {
  username: string;
  password: string;
  method?: string;
  body?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

interface Challenge {
  realm: string; nonce: string; qop?: string; opaque?: string; algorithm: string;
  nc: number;
  stale: boolean;
}

// Har bir qurilma (origin) uchun oxirgi challenge, keyingi so'rovlar 401 siz o'tishi uchun.
const challenges = new Map<string, Challenge>();

function parseChallenge(header: string): Challenge | null {
  if (!/^\s*Digest\s/i.test(header)) return null;
  const params: Record<string, string> = {};
  const re = /(\w+)=(?:"([^"]*)"|([^,\s]*))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(header))) params[m[1].toLowerCase()] = m[2] ?? m[3];
  if (!params.realm || !params.nonce) return null;
  return {
    realm: params.realm, nonce: params.nonce, opaque: params.opaque,
    qop: params.qop, algorithm: (params.algorithm || "MD5").toUpperCase(), nc: 0,
    stale: params.stale?.toLowerCase() === "true",
  };
}

function hash(alg: string, s: string): string {
  const base = alg.startsWith("SHA-256") ? "sha256" : "md5";
  return createHash(base).update(s).digest("hex");
}

function authHeader(ch: Challenge, o: DigestOptions, uri: string): string {
  const method = (o.method ?? "GET").toUpperCase();
  const alg = ch.algorithm;
  const cnonce = randomBytes(8).toString("hex");
  ch.nc += 1;
  const nc = ch.nc.toString(16).padStart(8, "0");
  let ha1 = hash(alg, `${o.username}:${ch.realm}:${o.password}`);
  if (alg.endsWith("-SESS")) ha1 = hash(alg, `${ha1}:${ch.nonce}:${cnonce}`);
  const ha2 = hash(alg, `${method}:${uri}`);
  const qop = ch.qop?.split(",").map((q) => q.trim()).includes("auth") ? "auth" : undefined;
  const response = qop
    ? hash(alg, `${ha1}:${ch.nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : hash(alg, `${ha1}:${ch.nonce}:${ha2}`);
  const parts = [
    `username="${o.username}"`, `realm="${ch.realm}"`, `nonce="${ch.nonce}"`,
    `uri="${uri}"`, `algorithm=${alg}`, `response="${response}"`,
  ];
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  if (ch.opaque) parts.push(`opaque="${ch.opaque}"`);
  return `Digest ${parts.join(", ")}`;
}

async function send(url: URL, o: DigestOptions, auth?: string): Promise<Response> {
  const headers: Record<string, string> = { ...(o.headers ?? {}) };
  if (auth) headers.Authorization = auth;
  return fetch(url, {
    method: o.method ?? "GET",
    headers,
    body: o.body,
    signal: AbortSignal.timeout(o.timeoutMs ?? 8000),
  });
}

/** Digest bilan so'rov yuboradi. 401 kelsa, challenge'ni o'qib, bir marta qayta yuboradi. */
export async function digestFetch(urlStr: string, o: DigestOptions): Promise<Response> {
  const url = new URL(urlStr);
  const uri = url.pathname + url.search;
  const cached = challenges.get(url.origin);
  let res = await send(url, o, cached ? authHeader(cached, o, uri) : undefined);
  if (res.status !== 401) return res;

  const ch = parseChallenge(res.headers.get("www-authenticate") ?? "");
  await res.body?.cancel();
  if (!ch) return res; // Digest emas (masalan Basic o'chirilgan): 401 ni qaytaramiz
  // Yuborgan nonce hali amalda va "stale" emas: demak parolning o'zi rad etildi, qayta urinish faqat bloklanishni tezlashtiradi.
  if (cached && ch.nonce === cached.nonce && !ch.stale) return res;
  challenges.set(url.origin, ch);
  res = await send(url, o, authHeader(ch, o, uri));
  return res;
}

/** Testlar uchun. */
export function _resetDigestCache() { challenges.clear(); }
