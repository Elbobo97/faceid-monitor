// Tarmoqdan qidirish: SADP javobini o'qish, IP oralig'i, ISAPI ni HTTP orqali aniqlash.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { httpScan, parseRange, parseSadp } from "../src/discover.ts";

test("SADP javobi o'qiladi, kirish terminali kameradan ajratiladi", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><ProbeMatch><Uuid>X</Uuid><Types>inquiry</Types><DeviceType>134283</DeviceType>
    <DeviceDescription>DS-K1T341AMF</DeviceDescription><DeviceSN>DS-K1T341AMF20220101AAWRJ12345678</DeviceSN><CommandPort>8000</CommandPort>
    <HttpPort>80</HttpPort><MAC>a4-d5-c2-11-22-33</MAC><IPv4Address>192.168.100.51</IPv4Address><Activated>true</Activated></ProbeMatch>`;
  const d = parseSadp(xml)!;
  assert.deepEqual([d.ip, d.model, d.accessTerminal, d.activated, d.httpPort], ["192.168.100.51", "DS-K1T341AMF", true, true, 80]);
  const cam = parseSadp(xml.replace("DS-K1T341AMF</DeviceDescription>", "DS-2CD2143G2-I</DeviceDescription>").replace("<Activated>true", "<Activated>false"))!;
  assert.deepEqual([cam.accessTerminal, cam.activated], [false, false]);
  assert.equal(parseSadp("<Probe>salom</Probe>"), null);
});

test("IP oralig'i: CIDR, oraliq, bitta IP; tashqi manzil va katta oraliq rad etiladi", () => {
  const a = parseRange("192.168.100.0/24") as string[];
  assert.equal(a.length, 254); assert.equal(a[0], "192.168.100.1"); assert.equal(a.at(-1), "192.168.100.254");
  assert.deepEqual(parseRange("10.14.25.18-20"), ["10.14.25.18", "10.14.25.19", "10.14.25.20"]);
  assert.deepEqual(parseRange("172.16.0.5"), ["172.16.0.5"]);
  assert.match(parseRange("8.8.8.0/24") as string, /ichki/);
  assert.match(parseRange("10.0.0.0/16") as string, /1024/);
  assert.match(parseRange("salom") as string, /Masalan/);
  // Bir nechta manzil: qisqa qism oldingi manzilning boshini oladi.
  assert.deepEqual(parseRange("192.168.100.71, 72 73;74"), ["192.168.100.71", "192.168.100.72", "192.168.100.73", "192.168.100.74"]);
  assert.deepEqual(parseRange("192.168.100.70–72, 10.0.0.5"), ["10.0.0.5", "192.168.100.70", "192.168.100.71", "192.168.100.72"]);
  assert.equal((parseRange("192.168.100.1, 74-80") as string[]).length, 8);
  assert.match(parseRange("72, 73") as string, /to'liq IP/);
});

test("HTTP qidiruv: Digest 401 qaytargan qurilma topiladi, oddiy sayt topilmaydi", async () => {
  const isapi = createServer((_, res) => { res.writeHead(401, { "WWW-Authenticate": 'Digest realm="DS-K1T", nonce="x"' }); res.end(); });
  const web = createServer((_, res) => { res.end("<html>salom</html>"); });
  await Promise.all([isapi, web].map((s) => new Promise<void>((r) => s.listen(0, "127.0.0.1", r))));
  try {
    const [a] = await httpScan(["127.0.0.1"], { port: (isapi.address() as any).port });
    assert.equal(a?.ip, "127.0.0.1");
    assert.equal((await httpScan(["127.0.0.1"], { port: (web.address() as any).port })).length, 0);
  } finally { isapi.close(); web.close(); }
});
