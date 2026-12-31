// Tarmoqdan Hikvision qurilmalarini topish.
//
// 1) SADP: Hikvision'ning o'z qidiruv usuli (UDP 37020, multicast 239.255.255.250). Faqat shu kompyuter
//    ulangan tarmoq (VLAN) ichida ishlaydi, lekin model, seriya raqami va faollashtirilganini ham aytadi.
// 2) IP oralig'i: berilgan oraliqdagi har bir manzilning 80-portiga ISAPI so'rovi. Boshqa VLAN'dagi
//    terminallarni ham topadi (router yo'l bersa). Faqat ichki (xususiy) manzillar tekshiriladi.
//
// Ikkalasi ham faqat o'qiydi: login qilmaydi, parol yubormaydi, qurilmada hech narsani o'zgartirmaydi.

import { randomUUID } from "node:crypto";
import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";

export interface FoundDevice {
  ip: string;
  httpPort: number;
  model: string | null;
  serial: string | null;
  mac: string | null;
  /** Faollashtirilmagan qurilmaga avval SADP Tool yoki iVMS orqali parol qo'yish kerak. */
  activated: boolean | null;
  /** Face ID / kirish terminali (DS-K...) ekani taxmin qilinadi. */
  accessTerminal: boolean | null;
  via: "sadp" | "http";
}

const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1]?.trim() || null;

/** Kirish terminallari: DS-K1T..., DS-K1A..., DS-K2... (kamera va NVR emas). */
export const isAccessModel = (m: string | null) => (m ? /^DS-K\d/i.test(m) : null);

export function parseSadp(xml: string): FoundDevice | null {
  if (!/<ProbeMatch/i.test(xml)) return null;
  const ip = tag(xml, "IPv4Address");
  if (!ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return null;
  const model = tag(xml, "DeviceDescription") ?? tag(xml, "DeviceType");
  const act = tag(xml, "Activated");
  return {
    ip, httpPort: Number(tag(xml, "HttpPort")) || 80, model, serial: tag(xml, "DeviceSN"), mac: tag(xml, "MAC"),
    activated: act == null ? null : act.toLowerCase() === "true", accessTerminal: isAccessModel(model), via: "sadp",
  };
}

/** Shu kompyuterning ichki IPv4 manzillari (Docker, VPN va loopback bundan mustasno emas, foydalanuvchiga ko'rsatiladi). */
export function localNetworks(): { name: string; address: string; cidr: string }[] {
  const out: { name: string; address: string; cidr: string }[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal && isPrivate(a.address)) out.push({ name, address: a.address, cidr: a.cidr ?? `${a.address}/24` });
  }
  return out;
}

/** SADP so'rovini har bir tarmoq kartasidan yuboradi va javoblarni yig'adi. */
export async function sadpScan(waitMs = 3000): Promise<FoundDevice[]> {
  const found = new Map<string, FoundDevice>();
  const nets = localNetworks();
  const probe = `<?xml version="1.0" encoding="utf-8"?><Probe><Uuid>${randomUUID().toUpperCase()}</Uuid><Types>inquiry</Types></Probe>`;
  await Promise.all((nets.length ? nets : [{ address: "0.0.0.0" }]).map((n) => new Promise<void>((resolve) => {
    const s = createSocket({ type: "udp4", reuseAddr: true });
    const done = () => { try { s.close(); } catch { /* yopilgan */ } resolve(); };
    s.on("error", done);
    s.on("message", (msg) => {
      const d = parseSadp(msg.toString("utf8"));
      if (d) found.set(d.ip, d);
    });
    s.bind(0, n.address === "0.0.0.0" ? undefined : n.address, () => {
      try {
        if (n.address !== "0.0.0.0") s.setMulticastInterface(n.address);
        s.setMulticastTTL(1);
        s.send(probe, 37020, "239.255.255.250");
        s.setBroadcast(true);
        s.send(probe, 37020, "255.255.255.255");
      } catch { /* bu kartadan yuborib bo'lmadi */ }
      setTimeout(done, waitMs);
    });
  })));
  return [...found.values()].sort((a, b) => ipNum(a.ip) - ipNum(b.ip));
}

const ipNum = (ip: string) => ip.split(".").reduce((a, x) => a * 256 + Number(x), 0);
const ipStr = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");

export function isPrivate(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export const MAX_HOSTS = 1024;

/**
 * "192.168.100.0/24", "192.168.100.10-60", "192.168.100.15" yoki vergul bilan bir nechtasi
 * ("192.168.100.71, 72, 74-80": qisqa qism oldingi manzilning boshini oladi) ni manzillar ro'yxatiga aylantiradi.
 * Faqat ichki manzillar va ko'pi bilan 1024 ta. Xato bo'lsa sababini qaytaradi.
 */
export function parseRange(input: string): string[] | string {
  const parts = input.split(/[,;\s]+/).filter(Boolean);
  if (parts.length === 0) return "Masalan: 192.168.100.0/24, 192.168.100.10-60 yoki bitta IP";
  const all = new Set<string>();
  let prefix: string | null = null;
  for (let p of parts) {
    p = p.replace(/[–—]/g, "-");
    if (/^\d+(-\d+)?$/.test(p)) {
      if (!prefix) return `"${p}" dan oldin to'liq IP yozing, masalan 192.168.100.${p}`;
      p = `${prefix}.${p}`;
    }
    const r = parseOne(p);
    if (typeof r === "string") return parts.length > 1 ? `${p}: ${r}` : r;
    for (const ip of r) all.add(ip);
    if (all.size > MAX_HOSTS) return `Ko'pi bilan ${MAX_HOSTS} ta manzil`;
    prefix = r[0].replace(/\.\d+$/, "");
  }
  return [...all].sort((a, b) => ipNum(a) - ipNum(b));
}

function parseOne(input: string): string[] | string {
  const s = input.trim();
  let from: number, to: number;
  let m: RegExpExecArray | null;
  if ((m = /^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/.exec(s))) {
    const bits = Number(m[2]);
    if (bits < 22 || bits > 32) return "Tarmoq /22 dan /32 gacha bo'lsin (ko'pi bilan 1024 manzil)";
    const base = ipNum(m[1]) & (bits === 32 ? -1 : ~((1 << (32 - bits)) - 1));
    from = base + (bits < 31 ? 1 : 0); to = base + 2 ** (32 - bits) - (bits < 31 ? 2 : 1);
  } else if ((m = /^(\d+\.\d+\.\d+)\.(\d+)\s*-\s*(?:\1\.)?(\d+)$/.exec(s))) {
    from = ipNum(`${m[1]}.${m[2]}`); to = ipNum(`${m[1]}.${m[3]}`);
  } else if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) {
    from = to = ipNum(s);
  } else return "Masalan: 192.168.100.0/24, 192.168.100.10-60 yoki bitta IP";
  if ([ipStr(from), ipStr(to)].some((x) => x.split(".").some((p) => Number(p) > 255))) return "IP manzil noto'g'ri";
  if (to < from) return "Oraliq oxiri boshidan kichik";
  if (to - from + 1 > MAX_HOSTS) return `Ko'pi bilan ${MAX_HOSTS} ta manzil`;
  if (!isPrivate(ipStr(from)) || !isPrivate(ipStr(to))) return "Faqat ichki tarmoq manzillari (10.x, 172.16-31.x, 192.168.x)";
  return Array.from({ length: to - from + 1 }, (_, i) => ipStr(from + i));
}

/** Bitta manzil: 80-portda ISAPI bormi. Login qilinmaydi: 401 (Digest) javobining o'zi yetarli belgi. */
async function probeHttp(ip: string, port: number, timeoutMs: number): Promise<FoundDevice | null> {
  try {
    const r = await fetch(`http://${ip}:${port}/ISAPI/System/deviceInfo`, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });
    const body = (await r.text()).slice(0, 4000);
    const auth = r.headers.get("www-authenticate") ?? "";
    const isapi = (r.status === 401 && /digest/i.test(auth)) || /<DeviceInfo/i.test(body);
    if (!isapi) return null;
    const model = tag(body, "model");
    return { ip, httpPort: port, model, serial: tag(body, "serialNumber"), mac: tag(body, "macAddress"), activated: null, accessTerminal: isAccessModel(model), via: "http" };
  } catch { return null; }
}

export async function httpScan(ips: string[], o: { port?: number; timeoutMs?: number; concurrency?: number } = {}): Promise<FoundDevice[]> {
  // Boshqa VLAN orqali (router/Kerio) javob sekinroq kelishi mumkin.
  const port = o.port ?? 80, timeoutMs = o.timeoutMs ?? 1500, conc = o.concurrency ?? 64;
  const out: FoundDevice[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(conc, ips.length) }, async () => {
    while (i < ips.length) {
      const ip = ips[i++];
      const d = await probeHttp(ip, port, timeoutMs);
      if (d) out.push(d);
    }
  }));
  return out.sort((a, b) => ipNum(a.ip) - ipNum(b.ip));
}
