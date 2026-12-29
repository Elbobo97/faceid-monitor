// Sinov uchun soxta Hikvision ISAPI serveri: Digest (MD5, qop=auth), deviceInfo, AcsEvent, UserInfo.

import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";

const md5 = (s: string) => createHash("md5").update(s).digest("hex");

export interface FakeIsapi { server: Server; port: number; requests: any[]; events: any[]; close(): Promise<void>; }

export async function startFakeIsapi(opts: { user: string; pass: string; events: any[]; users?: any[] }): Promise<FakeIsapi> {
  const realm = "DS-K1T343MX", nonce = "abc123nonce";
  const requests: any[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const auth = req.headers.authorization ?? "";
      const p: Record<string, string> = {};
      for (const m of auth.matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g)) p[m[1]] = m[2] ?? m[3];
      const ha1 = md5(`${opts.user}:${realm}:${opts.pass}`);
      const ha2 = md5(`${req.method}:${p.uri}`);
      const ok = auth.startsWith("Digest ") && p.username === opts.user && p.uri === req.url
        && p.response === md5(`${ha1}:${p.nonce}:${p.nc}:${p.cnonce}:${p.qop}:${ha2}`);
      if (!ok) {
        res.writeHead(401, { "WWW-Authenticate": `Digest qop="auth", realm="${realm}", nonce="${nonce}", stale="FALSE"` });
        res.end(); return;
      }
      requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
      if (req.url === "/ISAPI/System/deviceInfo") {
        res.writeHead(200, { "Content-Type": "application/xml" });
        res.end(`<?xml version="1.0"?><DeviceInfo><deviceName>Kirish</deviceName><model>DS-K1T343MX</model>
          <serialNumber>DS-K1T343MX20231234</serialNumber><macAddress>bc:5e:33:00:11:22</macAddress>
          <firmwareVersion>V3.5.2</firmwareVersion></DeviceInfo>`);
        return;
      }
      if (req.url === "/ISAPI/AccessControl/AcsEvent?format=json") {
        const c = JSON.parse(body).AcsEventCond;
        const start = new Date(c.startTime), end = new Date(c.endTime);
        const match = opts.events.filter((e) => new Date(e.time) >= start && new Date(e.time) <= end);
        const slice = match.slice(c.searchResultPosition, c.searchResultPosition + Math.min(c.maxResults, 30));
        const more = c.searchResultPosition + slice.length < match.length;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ AcsEvent: { searchID: c.searchID, totalMatches: match.length,
          responseStatusStrg: match.length === 0 ? "NO MATCH" : more ? "MORE" : "OK", numOfMatches: slice.length, InfoList: slice } }));
        return;
      }
      if (req.url === "/ISAPI/AccessControl/UserInfo/Search?format=json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ UserInfoSearch: { responseStatusStrg: "OK", UserInfo: opts.users ?? [] } }));
        return;
      }
      res.writeHead(404); res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  return { server, port, requests, events: opts.events, close: () => new Promise((r) => server.close(() => r())) };
}
