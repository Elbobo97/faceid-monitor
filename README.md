# Face ID nazorati

Hikvision Face ID terminallarini kuzatadigan tizim. U ikki ish qiladi:

1. **Terminallar holati.** Har 30 soniyada har bir terminalga ulanadi. Ketma-ket 3 marta javob bo'lmasa, Telegram'ga "O'CHDI" xabari ketadi. Terminal qaytganda "TIKLANDI" xabari qancha vaqt o'chiq turgani bilan keladi. Login yoki parol xato bo'lsa ham alohida xabar beriladi.
2. **Kirish-chiqish davomati.** Har daqiqada terminallarning hodisalar jurnalidan yangi o'tishlarni oladi va bazaga yozadi. Veb panelda kunlik davomat chiqadi: kim qachon keldi va ketdi, kim kechikdi, kim kelmadi, ichkarida qancha bo'ldi. Jadvalni Excel uchun CSV qilib yuklab olish mumkin.

Terminal o'chib qolsa ham o'tishlar yo'qolmaydi. Terminal ularni o'z xotirasida saqlaydi, qaytganda tizim bo'shliqni o'zi to'ldiradi.

Tizim terminallardan **faqat o'qiydi**. Eshik ochmaydi, foydalanuvchi qo'shmaydi, sozlamani o'zgartirmaydi va yuz rasmlarini yuklab olmaydi.

## Tuzilishi

```
Face ID terminallar (Hikvision, ISAPI, port 80)
        │  holat: GET /ISAPI/System/deviceInfo        (har 30 s)
        │  o'tishlar: POST /ISAPI/AccessControl/AcsEvent (har 60 s)
        │  xodimlar: POST /ISAPI/AccessControl/UserInfo/Search (har 6 soatda)
        ▼
  faceid-monitor (Node.js, TypeScript)  ──►  Telegram: o'chdi / tiklandi / kunlik hisobot
        │
        ▼
  SQLite fayli yoki PostgreSQL  ──►  Veb panel :8090 (Qurilmalar, Davomat, Hodisalar, CSV)
```

- **Adapter.** Har bir terminal turi uchun alohida adapter yoziladi (`src/adapters/`). Hozir `hikvision` (haqiqiy) va `mock` (demo) bor. Boshqa brend qo'shish uchun `AccessAdapter` shartnomasidagi uchta funksiyani yozish kifoya: holat, hodisalar, xodimlar.
- **Mustaqil tizim.** O'z kodi, bazasi, porti va sozlamalari bor, boshqa tizimlarga bog'liq emas. Har bir tashkilotga alohida nusxa o'rnatiladi, nomi `ORG_NAME` da yoziladi.
- **Baza.** Odatda bitta SQLite fayli (`data/faceid.db`), alohida baza serveri kerak emas. `DATABASE_URL` berilsa yoki Docker bilan o'rnatilsa, PostgreSQL ishlatiladi.
- **Port.** 8090. Band bo'lsa, `docker-compose.yml` da o'zgartiring.

## Ishga tushirishdan oldin terminalda

1. **Alohida foydalanuvchi oching.** Terminalning veb sahifasida (Configuration → User Management) `monitor` nomli foydalanuvchi yarating, `admin` parolini tizimga bermang. Agar "Operator" yoki "User" darajasida hodisalarni o'qib bo'lmasa, keyin darajani oshirasiz.
2. **ISAPI yoqilganini tekshiring.** Ko'p modellarda u odatiy holda yoqiq bo'ladi (Network → Advanced → Integration Protocol → ISAPI).
3. **Vaqtni to'g'rilang.** Terminal soati noto'g'ri bo'lsa, davomat ham noto'g'ri chiqadi. NTP yoki qo'lda Toshkent vaqti (UTC+05:00) qo'ying.
4. **Yo'nalishni belgilang.** Har bir terminal kirish (`IN`), chiqish (`OUT`) yoki ikkalasi (`BOTH`) ekanini yozing. `BOTH` da odatda 1-o'quvchi kirish, 2-o'quvchi chiqish bo'ladi (`inReaderNo`). Terminalda davomat rejimi (Check In / Check Out) yoqilgan bo'lsa, tizim yo'nalishni undan oladi.

## O'rnatish: Windows kompyuter

Kerak: Node.js 22.13 yoki yangisi (https://nodejs.org, LTS) va o'rnatish paytida internet. Docker kerak emas.

1. Loyiha papkasini kompyuterga ko'chiring, masalan `C:\faceid-monitor`. Eski `.env`, `devices.json`, `data` va `node_modules` ni birga ko'chirmang.
2. `windows\1-ornatish.bat` ni oching. U kerakli paketlarni o'rnatadi, tashkilot nomi, panel paroli, Telegram va terminallarni so'raydi, keyin ulanishni tekshiradi.
3. `windows\2-ishga-tushirish.bat` bilan sinab ko'ring: `http://localhost:8090/`, login `admin`.
4. Hammasi joyida bo'lsa, oynani yoping va `windows\3-avtostart-yoqish.bat` ni administrator sifatida oching. Tizim Windows yonganda o'zi ishga tushadi. Panel boshqa kompyuterlardan ham ochilishini xohlasangiz, 8090-portni ham ochib beradi.

O'chirish: `windows\avtostart-ochirish.bat` (ma'lumotlar saqlanib qoladi). Kompyuter doim yoniq turishi va uyqu rejimiga o'tmasligi kerak.

## O'rnatish: Linux yoki macOS, Docker'siz

```bash
npm ci --omit=dev
npm run setup     # savol-javob bilan .env va devices.json ni yozadi
npm run check     # terminallarga ulanishni tekshiradi
npm start
```

## Zaxira nusxa va ko'chirish

Avval tizimni to'xtating, keyin `data` papkasi, `.env` va `devices.json` ni nusxalang. Yangi kompyuterda shu fayllarni joyiga qo'yib ishga tushirsangiz, tarix saqlanib qoladi. `.env` va `devices.json` da parollar bor, ularni ochiq joyga qo'ymang.

## O'rnatish: Docker bilan (server)

```bash
# papkani serverga ko'chiring, masalan ~/faceid
cd ~/faceid
cp .env.example .env              # DB_PASSWORD, WEB_PASSWORD, TELEGRAM_* ni to'ldiring
cp devices.example.json devices.json   # terminallaringizni yozing
chmod 600 .env devices.json       # ichida parollar bor

# avval ulanishni tekshiring: har bir terminal uchun model va oxirgi 1 soatdagi o'tishlar soni chiqadi
docker compose run --rm faceid npx tsx src/main.ts check

# hammasi joyida bo'lsa
docker compose up -d --build
docker compose logs -f faceid
```

Panel: `http://SERVER_IP:8090/` (login `.env` dagi `WEB_USER` va `WEB_PASSWORD`).

Server qayta yoqilsa, tizim o'zi ishga tushadi (`restart: unless-stopped`).

### devices.json maydonlari

| Maydon | Majburiy | Ma'nosi |
|---|---|---|
| `code` | ha | Noyob qisqa kod, keyinroq o'zgartirmang |
| `name`, `location` | name ha | Panel va xabarlarda ko'rinadigan nom va joy |
| `host`, `port` | host ha | Terminal IP manzili, port odatda 80 |
| `username`, `password` | ha | Terminaldagi `monitor` foydalanuvchisi |
| `direction` | ha | `IN`, `OUT` yoki `BOTH` |
| `inReaderNo` | yo'q | `BOTH` uchun kirish o'quvchisi raqami (odatiy 1) |
| `attendance` | yo'q | `false` bo'lsa (masalan yotoqxona) o'tishlar ish davomatiga kirmaydi, faqat jurnalda ko'rinadi |
| `enabled` | yo'q | `false` bo'lsa terminal vaqtincha nazoratdan chiqariladi |

Ro'yxatdan olib tashlangan terminal bazadan o'chirilmaydi, uning tarixi saqlanib qoladi.

## Tarmoq

Server har bir terminalning 80-portiga ulana olishi kerak. Terminallar boshqa VLAN'da bo'lsa, tarmoq ekranida (firewall) serverdan o'sha tarmoqqa 80-port ruxsati bo'lishi kerak. Faqat server manzilidan ruxsat bering. `check` buyrug'i "JAVOB YO'Q" desa, avval shuni tekshiring:

```bash
ssh FOYDALANUVCHI@SERVER_IP 'curl -s -m 5 -o /dev/null -w "%{http_code}\n" http://TERMINAL_IP/ISAPI/System/deviceInfo'
```

`401` chiqsa, tarmoq joyida, faqat login kerak. Hech narsa chiqmasa, yo'l yopiq.

## Veb panel

- **Qurilmalar:** har bir terminalning holati, IP, model, proshivka, oxirgi javob va oxirgi o'tish vaqti, holat o'zgarishlari tarixi. Sahifa har 30 soniyada yangilanadi.
- **Davomat:** sana tanlanadi. Kelgan, kechikkan, kelmagan va hali ichkarida bo'lganlar ko'rinadi, CSV yuklab olinadi. Kechikish `WORK_START` va `LATE_GRACE_MIN` bo'yicha hisoblanadi. Ish kunlari `WORK_DAYS` da (odatiy `1-6`, dushanba–shanba). Dam olish kunida kelganlar ko'rinadi, kechikish va "kelmadi" hisoblanmaydi. Bayram kunlari hozircha hisobga olinmaydi.
- **Hodisalar:** kun bo'yicha hamma o'tishlar va rad etilgan urinishlar, terminal va natija bo'yicha filtr bilan.
- **API:** `/api/holat` va `/api/davomat?sana=2026-12-28` JSON qaytaradi. Boshqa ichki tizimlar shu yerdan ma'lumot olishi mumkin.

"Kelmaganlar" ro'yxati terminallardagi foydalanuvchilar ro'yxatidan tuziladi. Yotoqxona kabi `attendance: false` terminallardagi odamlar bu ro'yxatga kirmaydi. Hamma davomat terminallaridan o'chirilgan xodim keyingi to'liq yangilanishda ro'yxatdan chiqadi, tarixi saqlanadi. Terminallardan biri javob bermasa, hech kim chiqarilmaydi. Bo'lim nomini `faceid_person.department` ustuniga yozsangiz, u panelda va CSV'da chiqadi.

## Demo (terminalsiz sinab ko'rish)

```bash
npm install
npm run demo
```

`http://localhost:8090/` ni oching, login `admin`, parol `demo`. 3 ta soxta terminal va 8 ta xodim bilan ishlaydi. Yotoqxona terminali 2 daqiqa "o'chib" turadi, keyin qaytadi, xabarlar konsolda chiqadi.

## Testlar

```bash
npm run typecheck
npm test
# PostgreSQL qatlami bilan birga:
PG_TEST_URL=postgres://postgres@127.0.0.1:5432/faceid_test npm test
```

Testlar soxta ISAPI serveri bilan ishlaydi: Digest autentifikatsiya, 45 ta hodisani sahifalab o'qish, parol xatosi, yopiq port, o'chish va tiklanish xabarlari, o'chiq paytdagi o'tishlarni keyin tortib olish, takrorlanmaslik, davomat hisobi, veb panel paroli va CSV.

## Cheklovlar va ehtiyot choralari

- **Haqiqiy terminalda hali sinalmagan.** Kod Hikvision ISAPI hujjati bo'yicha yozilgan va soxta server bilan tekshirilgan. Birinchi ishga tushirishda `check` natijasini ko'rib chiqing.
- **Hodisa kodlari.** Yuz bilan o'tish 75, yuz tanilmadi 76, karta 1, barmoq izi 38 deb olingan (`src/events.ts`). Boshqa proshivkada kod farq qilsa, hodisa "kod 5/xx" bo'lib chiqadi va jadvalga qo'shish kifoya.
- **HikCentral.** Terminallar HikCentral'ga ulangan bo'lsa ham, tizim ular bilan to'g'ridan-to'g'ri ishlay oladi. U faqat o'qigani uchun HikCentral ishiga xalaqit bermasligi kerak, lekin buni birinchi kunlari kuzatib boring. HikCentral OpenAPI orqali ishlaydigan adapter hali yozilmagan.
- **Shaxsiy ma'lumot.** Bazada xodimlarning ismi va o'tish vaqtlari saqlanadi. Panelni internetga (masalan Tailscale Funnel orqali) ochmang, faqat ichki tarmoqda ishlating.
- **Terminal soati.** Davomat terminal yozgan vaqt bo'yicha hisoblanadi. Soat orqada bo'lsa ham o'tishlar yo'qolmaydi, lekin vaqti noto'g'ri chiqadi.
- **Xato parol.** Terminal parolni rad etsa, tizim 15 daqiqa qayta login qilmaydi, aks holda terminal foydalanuvchini bloklashi mumkin. `devices.json` ni to'g'rilagach `docker compose restart faceid` qiling.

## Fayllar

| Fayl | Nima qiladi |
|---|---|
| `src/adapters/hikvision.ts` | ISAPI: holat, hodisalar, xodimlar ro'yxati |
| `src/isapi/digest.ts` | HTTP Digest autentifikatsiyasi |
| `src/events.ts` | Hodisa kodlarini tasniflash, yo'nalishni aniqlash |
| `src/monitor.ts` | Holat kuzatuvi, ogohlantirishlar, hodisalarni tortish, kunlik hisobot |
| `src/attendance.ts` | Kunlik davomat hisobi |
| `src/web/server.ts` | Veb panel, CSV va JSON API |
| `src/repo/sqlite.ts` | SQLite bazasi (odatiy) |
| `src/repo/pg.ts`, `sql/schema.sql` | PostgreSQL jadvallari va so'rovlar |
| `src/setup.ts` | Sozlash yordamchisi (`npm run setup`) |
| `windows/` | Windows'da o'rnatish va avtostart |
| `src/main.ts` | Ishga tushirish: `all`, `worker`, `web`, `check` |
| `src/demo.ts` | Terminalsiz demo |
