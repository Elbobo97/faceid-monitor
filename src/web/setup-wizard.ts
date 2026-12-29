// Birinchi ishga tushishda panelda chiqadigan o'rnatish ustasi: tashkilot nomi, ish vaqti, bo'limlar va administrator hisobi.
// Tizim sozlanmagan bo'lsa (.env da WEB_PASSWORD yo'q va panelda hech bir foydalanuvchi yo'q) ochiladi.
// Kirish: shu kompyuterning o'zidan (localhost) yoki konsolda chiqqan o'rnatish kodi bilan.

import { randomInt } from "node:crypto";
import { DEFAULT_SHIFT_ID, hashPassword, newId, type Admin } from "../admin/store.ts";
import { parseHHMM } from "../time.ts";
import { esc } from "./html.ts";

export const ORG_TEMPLATES: Record<string, { name: string; depts: string[]; start: string; end: string; sat: string; off: number[] }> = {
  tashkilot: { name: "Tashkilot, idora", depts: ["Rahbariyat", "Buxgalteriya", "Kadrlar bo'limi", "Xo'jalik bo'limi"], start: "09:00", end: "18:00", sat: "", off: [6, 7] },
  talim: { name: "O'quv yurti (universitet, kollej, maktab)", depts: ["Rahbariyat", "O'quv bo'limi", "Buxgalteriya", "Kadrlar bo'limi", "Kafedra: ...", "Xo'jalik bo'limi"], start: "08:30", end: "17:30", sat: "13:00", off: [7] },
  ishlab: { name: "Ishlab chiqarish, smenali ish", depts: ["Ma'muriyat", "1-sex", "2-sex", "Ombor", "Qo'riqlash xizmati"], start: "08:00", end: "17:00", sat: "", off: [7] },
  tibbiyot: { name: "Tibbiyot muassasasi", depts: ["Bosh shifokor", "Qabulxona", "Terapiya bo'limi", "Laboratoriya", "Xo'jalik bo'limi"], start: "08:00", end: "17:00", sat: "13:00", off: [7] },
  boshqa: { name: "Boshqa", depts: [], start: "09:00", end: "18:00", sat: "", off: [7] },
};

const DAYS = ["Dush", "Sesh", "Chor", "Pay", "Juma", "Shan", "Yak"];

export class SetupWizard {
  /** Boshqa kompyuterdan o'rnatish uchun bir martalik kod (konsolga chiqariladi). */
  readonly code = String(randomInt(100000, 1000000));

  constructor(private admin: Admin, private hasEnvPassword: boolean) {}

  async needed(): Promise<boolean> {
    if (this.hasEnvPassword) return false;
    if ((await this.admin.users()).some((u) => u.active)) return false;
    return !(await this.admin.repo.getDoc<boolean>("setupDone"));
  }

  static isLocal(ip: string) { return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1"; }

  page(local: boolean, error: string | null, v: Record<string, string> = {}, css = ""): string {
    const tpl = ORG_TEMPLATES[v.tur ?? "tashkilot"] ?? ORG_TEMPLATES.tashkilot;
    const off = v.dam ? v.dam.split(",").map(Number) : tpl.off;
    const tplJson = JSON.stringify(Object.fromEntries(Object.entries(ORG_TEMPLATES).map(([k, t]) => [k, t]))).replace(/</g, "\\u003c");
    return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>O'rnatish | Face ID nazorati</title><style>${css}</style></head><body class="auth">
<form class="login" style="width:min(640px,94vw)" method="post" action="/ornatish">
<a class="brand" href="/ornatish"><i>ID</i><span><b>Face ID nazorati</b><small>Birinchi sozlash</small></span></a>
<h1 style="font-size:19px;margin:0 0 4px">Tizimni o'rnatish</h1>
<p class="mut small" style="margin:0 0 16px">Bir martalik sozlash. Keyin hammasini paneldagi Sozlamalar, Smenalar va Xodimlar sahifalarida o'zgartirish mumkin.</p>
${error ? `<div class="notice bad">${esc(error)}</div>` : ""}
${local ? "" : `<label>O'rnatish kodi (tizim ishga tushganda konsolda yoki logs\\faceid.log faylida chiqqan 6 raqam)<input name="kod" required inputmode="numeric" pattern="\\d{6}" value="${esc(v.kod ?? "")}"></label>`}
<div class="grid2">
  <label>Tashkilot nomi<input name="nom" required maxlength="120" value="${esc(v.nom ?? "")}" placeholder="Masalan: Toshkent shahar 5-poliklinikasi"></label>
  <label>Turi<select name="tur" id="tur">${Object.entries(ORG_TEMPLATES).map(([k, t]) => `<option value="${k}" ${k === (v.tur ?? "tashkilot") ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>
  <label>Ish boshlanishi<input type="time" name="boshi" id="boshi" required value="${esc(v.boshi ?? tpl.start)}"></label>
  <label>Ish tugashi<input type="time" name="oxiri" id="oxiri" required value="${esc(v.oxiri ?? tpl.end)}"></label>
  <label>Shanba qisqa kun, tugash (bo'sh: oddiy kun)<input type="time" name="shanba" id="shanba" value="${esc(v.shanba ?? tpl.sat)}"></label>
</div>
<p class="small mut" style="margin:12px 0 4px">Dam olish kunlari:</p>
<div class="f" id="dam">${DAYS.map((d, i) => `<label class="small"><input type="checkbox" name="dam" value="${i + 1}" ${off.includes(i + 1) ? "checked" : ""}> ${d}</label>`).join("")}</div>
<label>Bo'limlar (har qatorga bittasi; keyin Xodimlar sahifasida o'zgartiriladi)<textarea name="bolimlar" id="bolimlar" rows="5" style="width:100%">${esc(v.bolimlar ?? tpl.depts.join("\n"))}</textarea></label>
<h2 style="margin:18px 0 8px;font-size:15px">Administrator hisobi</h2>
<div class="grid2">
  <label>Ism<input name="ism" required maxlength="80" value="${esc(v.ism ?? "")}" placeholder="F.I.Sh"></label>
  <label>Login<input name="login" required pattern="[a-zA-Z0-9._-]{3,32}" value="${esc(v.login ?? "admin")}" autocomplete="username"></label>
  <label>Parol (kamida 8 belgi)<input name="parol" type="password" minlength="8" required autocomplete="new-password"></label>
  <label>Parol yana bir marta<input name="parol2" type="password" minlength="8" required autocomplete="new-password"></label>
</div>
<button style="margin-top:16px">O'rnatish va panelga kirish</button>
<p class="small mut" style="margin:12px 0 0">Keyingi qadam: Qurilmalar sahifasida Face ID terminallarini qo'shasiz (IP manzil va terminaldagi monitor foydalanuvchisi).</p>
</form>
<script>(()=>{const T=${tplJson};const s=document.getElementById("tur");s.addEventListener("change",()=>{const t=T[s.value];if(!t)return;
document.getElementById("boshi").value=t.start;document.getElementById("oxiri").value=t.end;document.getElementById("shanba").value=t.sat;
document.getElementById("bolimlar").value=t.depts.join("\\n");for(const c of document.querySelectorAll("#dam input"))c.checked=t.off.includes(Number(c.value))})})()</script>
</body></html>`;
  }

  /** Formani tekshiradi va saqlaydi. Xato bo'lsa matnini, muvaffaqiyatda administrator loginini qaytaradi. */
  async submit(f: URLSearchParams, local: boolean, ip: string): Promise<{ error: string } | { login: string; name: string }> {
    if (!(await this.needed())) return { error: "Tizim allaqachon o'rnatilgan" };
    if (!local && f.get("kod") !== this.code) return { error: "O'rnatish kodi noto'g'ri" };
    const nom = (f.get("nom") ?? "").trim().slice(0, 120);
    const login = (f.get("login") ?? "").trim(), ism = (f.get("ism") ?? "").trim().slice(0, 80);
    const pw = f.get("parol") ?? "";
    if (!nom) return { error: "Tashkilot nomini yozing" };
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(login)) return { error: "Login 3-32 belgi: harf, raqam, . _ -" };
    if (!ism) return { error: "Administrator ismini yozing" };
    if (pw.length < 8) return { error: "Parol kamida 8 belgi bo'lsin" };
    if (pw !== f.get("parol2")) return { error: "Parollar bir xil emas" };
    let startMin: number, endMin: number, sat: number | null;
    try {
      startMin = parseHHMM(f.get("boshi") ?? ""); endMin = parseHHMM(f.get("oxiri") ?? "");
      const s = (f.get("shanba") ?? "").trim(); sat = s ? parseHHMM(s) : null;
    } catch { return { error: "Vaqt HH:MM ko'rinishida bo'lsin" }; }
    if (startMin === endMin) return { error: "Ish boshlanishi va tugashi bir xil bo'lmasin" };
    const daysOff = f.getAll("dam").map(Number).filter((d) => d >= 1 && d <= 7);
    if (daysOff.length === 7) return { error: "Hamma kun dam olish bo'lmasin" };
    const depts = [...new Set((f.get("bolimlar") ?? "").split(/\r?\n/).map((x) => x.trim().slice(0, 120)).filter((x) => x && !x.endsWith("...")))];

    const a = this.admin;
    await a.saveSettings({ ...(await a.settings()), orgName: nom });
    const shifts = await a.shifts();
    await a.saveShifts([{ id: DEFAULT_SHIFT_ID, name: "Asosiy", startMin, endMin, saturdayEndMin: sat, daysOff, graceMin: null }, ...shifts.filter((s) => s.id !== DEFAULT_SHIFT_ID)]);
    if (depts.length && !(await a.departments()).length) await a.saveDepartments(depts.map((name) => ({ id: newId(), name })).sort((x, y) => x.name.localeCompare(y.name)));
    await a.saveUsers([...(await a.users()).filter((u) => u.login !== login),
      { login, name: ism, role: "admin", departmentIds: [], employeeNo: null, passHash: hashPassword(pw), active: true }]);
    await a.repo.putDoc("setupDone", true);
    await a.log(login, "Tizim o'rnatildi", nom, `${depts.length} ta bo'lim, ish vaqti ${f.get("boshi")}-${f.get("oxiri")}`, ip);
    return { login, name: ism };
  }
}
