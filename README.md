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

## Yangi tashkilotga o'rnatish: qisqacha

To'liq qo'llanma (bormasdan oldingi ro'yxat, qadamlar, tekshirish, muammolar): [docs/qollanma.html](docs/qollanma.html). U paket ichida `QOLLANMA.html` bo'lib ham boradi.

### O'rnatuvchi: FaceID-Monitor-Setup.exe (tavsiya)

Eng oson yo'l. `npm run setup-exe` (yig'adigan kompyuterda [Inno Setup 6](https://jrsoftware.org/isdl.php) bo'lishi kerak) `dist\FaceID-Monitor-Setup-<versiya>.exe` ni yasaydi. Taxminan 27 MB, ichida Node.js va hamma narsa bor, internet kerak emas.

Tashkilot kompyuterida faylni ikki marta bosasiz, til tanlanadi (o'zbekcha yoki ruscha), keyin "Keyingi → O'rnatish → Tayyor". O'rnatuvchi:
- dasturni `C:\FaceID` ga qo'yadi (boshqa papka ham tanlash mumkin);
- **fon xizmatini** yoqadi: tizim Windows yonishi bilan, hech kim kirmagan bo'lsa ham ishlaydi va to'xtab qolsa qayta yonadi;
- **soat yonida holat belgisini** qo'yadi. Yashil: hammasi joyida. Sariq: terminal javob bermayapti yoki tizim sozlanmagan. Qizil: tizim ishlamayapti. Ikki marta bosilsa, panel ochiladi. Menyuda "Qayta ishga tushirish", zaxira papkasi, jurnal va qo'llanma bor;
- ish stolida va Start menyusida yorliqlar yaratadi;
- belgilansa, panelni ichki tarmoqqa ochadi (firewall'da port);
- `data` (baza, zaxiralar) va `.env` (shifrlash kaliti) ni faqat administratorlar o'qiy oladigan qiladi;
- oxirida brauzerda o'rnatish ustasini ochadi.

**Yangilash:** yangi versiyaning Setup.exe sini ishga tushirasiz. U tizimni to'xtatadi, bazaning nusxasini `data\zaxira` ga oladi, dastur fayllarini almashtiradi va qayta yoqadi. `.env`, `data` va `logs` ga tegmaydi.

**O'chirish:** "Parametrlar → Ilovalar" (yoki Boshqaruv paneli) dan "Face ID nazorati" ni o'chirasiz. Baza va sozlamalarni ham o'chirish-o'chirmaslik so'raladi, odatiy javob "Yo'q".

Imzo: hozircha .exe raqamli imzosiz. Birinchi ochishda Windows "Kompyuteringiz himoyalandi" deyishi mumkin: "Подробнее / Batafsil" → "Выполнить в любом случае / Baribir ishga tushirish".

### Internetsiz paket

O'z kompyuteringizda bir marta `npm run paket` buyrug'ini bering. `dist\faceid-monitor-<versiya>-windows.zip` (taxminan 37 MB) paydo bo'ladi: ichida dastur, Node.js va kerakli paketlar bor, shaxsiy ma'lumot va sozlama yo'q. Uni flesh-diskda olib borasiz: tashkilot kompyuterida internet ham, Node.js o'rnatish ham kerak emas.

Yangi versiyaga o'tish: yangi paketni boshqa papkaga oching va `YANGILASH.bat` ni bosing. U tizimni to'xtatadi, bazaning zaxirasini oladi, dastur fayllarini almashtiradi va qayta ishga tushiradi. `.env`, `data`, `secret.key` va `logs` ga tegmaydi.

### Qadamlar

1. Terminallarda alohida `monitor` foydalanuvchisini oching (yuqoridagi bo'lim).
2. Loyiha papkasini tizim turadigan kompyuterga ko'chiring va **`ORNATISH.bat`** ni oching.
3. Brauzerda **o'rnatish ustasi** ochiladi: tashkilot nomi, turi (idora, o'quv yurti, ishlab chiqarish, tibbiyot), ish vaqti, dam olish kunlari, bo'limlar va administrator hisobi.
4. **Qurilmalar → Tarmoqdan qidirish**: shu tarmoqdagi terminallar SADP orqali o'zi topiladi, boshqa VLAN'dagilar IP oralig'i bilan. "Qo'shish" → monitor login va paroli → "Ulanishni tekshirish".
5. Xodimlar terminallardan o'zi tushadi. **Xodimlar** sahifasida ularga bo'lim bering, **Foydalanuvchilar** sahifasida rahbarlarga hisob oching.
6. Telegram kerak bo'lsa: **Sozlamalar** da bot tokenini kiriting (quyida "Telegram bot").

Konsolda savol-javob yoki fayl tahrirlash kerak emas. Tashkilot turi faqat boshlang'ich bo'limlar va ish vaqtini taklif qiladi, hammasini keyin panelda o'zgartirish mumkin.

## O'rnatish: Windows kompyuter

Kerak: Node.js 22.13 yoki yangisi va o'rnatish paytida internet. Docker kerak emas.

1. Loyiha papkasini kompyuterga ko'chiring, masalan `C:\faceid-monitor`. Boshqa joydan ko'chirsangiz, eski `.env`, `secret.key`, `data` va `node_modules` ni olmang.
2. **`ORNATISH.bat`** ni oching. U:
   - Node.js borligini tekshiradi (yo'q bo'lsa, winget orqali o'rnatishni taklif qiladi);
   - kerakli paketlarni o'rnatadi;
   - tasodifiy shifrlash kaliti bilan `.env` yaratadi;
   - "Kompyuter yonganda o'zi ishga tushsinmi?" deb so'raydi (ha bo'lsa administrator ruxsati so'raladi);
   - brauzerda `http://localhost:8090/ornatish` ni ochadi.
3. O'rnatish ustasini to'ldiring, keyin Qurilmalar sahifasida terminallarni qo'shing.

Boshqa kompyuterdan o'rnatish ustasini ochsangiz, 6 raqamli o'rnatish kodi so'raladi: u tizim ishga tushganda konsolda va `logs\faceid.log` faylida chiqadi.

Avtostartni keyin yoqish yoki o'chirish: `windows\3-avtostart-yoqish.bat`, `windows\avtostart-ochirish.bat` (administrator sifatida; ma'lumotlar saqlanib qoladi). Kompyuter doim yoniq turishi va uyqu rejimiga o'tmasligi kerak. Eski usul (konsolda savol-javob): `windows\1-ornatish.bat`.

## O'rnatish: Linux yoki macOS, Docker'siz

```bash
npm ci --omit=dev
npm run setup     # savol-javob bilan .env va devices.json ni yozadi
npm run check     # terminallarga ulanishni tekshiradi
npm start
```

## Parolni unutganda

1. **Boshqa administrator** "Foydalanuvchilar" sahifasida parolni almashtiradi. Har kim o'z parolini menyudagi "Parolni almashtirish" da o'zgartiradi.
2. **Kompyuterda tiklash (internetsiz):** Start → Face ID nazorati → **Parolni tiklash** (ZIP: `windows\parol-tiklash.bat`). Administrator ruxsati so'raladi, foydalanuvchi tanlanadi va vaqtinchalik parol beriladi. Keyingi kirishda yangi parol qo'yish majburiy. O'chirilgan hisob qayta yoqiladi. Audit jurnalga yoziladi.
3. **Servis kodi (dastur muallifi orqali):** kirish sahifasida "Parolni unutdingizmi?" → `FID1-...` ko'rinishidagi so'rov kodi chiqadi. Tashkilot uni muallifga yuboradi. Muallif o'z kompyuterida quyidagi buyruqni beradi va javob kodini qaytaradi:

   ```
   npm run servis -- kod FID1-XXXXXXXX-XXXXXXXX-xxxxx
   ```

   Javob kodi kiritilsa, **bir soatlik** administrator sessiyasi ochiladi. Ekranda "Servis rejimi" degan yozuv turadi.

   Xavfsizlik:
   - Dasturda faqat **ochiq kalit** bor (`src/servis/kalit.ts`). Javob kodini faqat muallifdagi maxfiy kalit (`%USERPROFILE%\.faceid-servis\servis-kalit.pem`) yasay oladi.
   - Kod faqat shu o'rnatishning shu so'roviga mos keladi, bir marta va 1 soat ichida ishlaydi.
   - Har bir urinish audit jurnalga yoziladi, muvaffaqiyatli kirish Telegram'ga xabar qilinadi.
   - Tashkilot **Sozlamalar → Parolni unutganda yordam** bo'limida servis kirishini o'chira oladi. O'chirilsa, ochiq servis sessiyasi ham darhol yopiladi.

   Kalit bir marta `npm run servis -- init` bilan yaratiladi. Maxfiy kalitning zaxirasini oling (flesh-disk, parolli arxiv) va hech kimga bermang. U yo'qolsa, yangi kalit faqat yangi Setup.exe bilan o'rnatilganlarda ishlaydi. Berilgan kodlar `berilgan-kodlar.log` ga yoziladi (o'sha papkada).

## Zaxira nusxa va ko'chirish

Administrator **Sozlamalar → Zaxira nusxani yuklab olish** tugmasi bilan butun bazani bitta faylga oladi (SQLite; PostgreSQL uchun `pg_dump`).

Qo'lda ko'chirish:

Avval tizimni to'xtating, keyin `data` papkasi, `.env` va `secret.key` (bo'lsa) ni nusxalang. Yangi kompyuterda shu fayllarni joyiga qo'yib ishga tushirsangiz, tarix saqlanib qoladi. Terminal parollari bazada shifrlangan, kalit esa `.env` dagi `SECRET_KEY` yoki `secret.key` faylida: kalitsiz nusxadan parollarni o'qib bo'lmaydi, uni yo'qotsangiz terminal parollarini panelda qayta kiritasiz. `.env` ni ochiq joyga qo'ymang.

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

### Qurilmalar: panel va devices.json

Qurilmalar bazada saqlanadi va paneldagi **Qurilmalar** sahifasida qo'shiladi, tahrirlanadi va "Ulanishni tekshirish" tugmasi bilan sinab ko'riladi. Kuzatuvchi o'zgarishni bir daqiqa ichida qabul qiladi, qayta ishga tushirish kerak emas. Ro'yxatdan olib tashlangan qurilmaning o'tishlar tarixi saqlanadi.

`devices.json` faqat **birinchi ishga tushishda** (bazada qurilma hali yo'q bo'lsa) bazaga ko'chiriladi. Keyin fayl o'qilmaydi: o'zgarishlarni panelda qiling. Docker bilan o'rnatishda `.env` dagi `SECRET_KEY` ni albatta to'ldiring, aks holda konteyner qayta yaratilganda shifrlash kaliti yo'qoladi.

Fayl maydonlari (paneldagi maydonlar ham shular):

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

## Telegram bot

Bot ikki ishni bajaradi:
- **ogohlantirishlar:** terminal o'chdi yoki tiklandi, kunlik hisobot. Ular Sozlamalardagi chat(lar)ga, masalan IT guruhiga boradi;
- **davomat:** har bir xodim va rahbar o'z chatida oladi.

Sozlash:
1. @BotFather da bot yarating va tokenni **Sozlamalar** ga kiriting. Bot faqat Telegram'ga o'zi so'rov yuboradi, tashqaridan port ochish kerak emas.
2. Har bir odam bir martalik 6 raqamli kod bilan ulanadi:
   - rahbar va boshqa panel foydalanuvchilari: o'ng yuqoridagi menyu → **Telegram'ni ulash**;
   - xodimlar (panel hisobi yo'q): **xodim kartasi → Telegram ulash kodi** (kodni kadrlar bo'limi beradi).
3. Kodni botga `/start 123456` ko'rinishida yuboradi. Kod 24 soat amal qiladi va bir marta ishlatiladi.

Ulangandan keyin pastda **Menyu** tugmasi turadi. U xabar ostida tugmali menyu ochadi; tugma bosilganda o'sha xabarning o'zi yangilanadi, chat to'lib ketmaydi.

- **Xodim:** "Bugun va hafta", "Shu oy", kirdi-chiqdi xabarini yoqish/o'chirish.
- **Rahbar va davomatni ko'rish ruxsati borlar:** "Umumiy holat", "Kelmaganlar", "Kechikkanlar", "Erta ketganlar", "Ichkarida" (25 tadan sahifalab, ro'yxatdagi odamni bossangiz uning kartasi ochiladi); "Sanani tanlash" (oxirgi 8 kun), "Bo'limni tanlash" (faqat ruxsat berilgan bo'limlar); "Xodimni qidirish"; "Excel hisobotlar" (shu va o'tgan oy tabeli, tanlangan kun jurnali CSV fayl bo'lib keladi va audit jurnaliga yoziladi).
- **Qidirish:** rahbar xodimning ismini (yoki ID raqamini) shunchaki yozib yuboradi. Bitta odam topilsa darhol uning kartasi: bugun, oxirgi kunlar, shu oy yig'indisi. Faqat o'z bo'limlari ichida qidiriladi.

| Buyruq | Kimga | Nima |
|---|---|---|
| `/men` | xodim | bugungi holat va oxirgi 7 kun |
| `/oy` | xodim | shu oy: kelgan, kelmagan, kechikish, soat |
| `/xabarlar` | xodim | har bir kirib-chiqishda "Kirdingiz 08:52" xabarini yoqish yoki o'chirish |
| `/bugun` | davomatni ko'rish ruxsati borlar | bugungi umumiy holat |
| `/kelmadi`, `/kech`, `/ichkarida` | shu | ro'yxatlar (bo'lim boshlig'iga faqat o'z bo'limi) |
| `/menyu` | hamma | tugmali menyu |
| `/qidir ISM` | shu | xodimni qidirish |
| `/tabel` | shu | shu oy tabeli, Excel (CSV) fayl |
| `/bugun 2026-12-20` | shu | boshqa kun holati |
| `/uzish` | hamma | botni uzish |

Bot ulanmagan chatga hech qanday ma'lumot bermaydi va guruhlarda buyruqlarga javob bermaydi. Ulangan chatlar ro'yxati va "Uzish" tugmasi Sozlamalar sahifasida.

## Tarmoq

Server har bir terminalning 80-portiga ulana olishi kerak. Terminallar boshqa VLAN'da bo'lsa, tarmoq ekranida (firewall) serverdan o'sha tarmoqqa 80-port ruxsati bo'lishi kerak. Faqat server manzilidan ruxsat bering. `check` buyrug'i "JAVOB YO'Q" desa, avval shuni tekshiring:

```bash
ssh FOYDALANUVCHI@SERVER_IP 'curl -s -m 5 -o /dev/null -w "%{http_code}\n" http://TERMINAL_IP/ISAPI/System/deviceInfo'
```

`401` chiqsa, tarmoq joyida, faqat login kerak. Hech narsa chiqmasa, yo'l yopiq.

## Veb panel

Panelga login sahifasi orqali kiriladi. `.env` dagi `WEB_USER` / `WEB_PASSWORD` doim administrator bo'lib kiradi. Qolgan odamlarga **Foydalanuvchilar** sahifasida alohida hisob oching, har biriga rol bering.

| Rol | Nimani ko'radi va qila oladi |
|---|---|
| Administrator | Hammasi, foydalanuvchilar va audit jurnali ham |
| Kadrlar bo'limi | Xodim kartalari, bo'limlar, smenalar, ta'til va bayramlar, hamma hisobotlar |
| Bo'lim boshlig'i | Faqat o'ziga biriktirilgan bo'lim(lar): davomat, hisobot, xodimlar ro'yxati. O'zgartira olmaydi |
| Kuzatuvchi | Hamma bo'lim, faqat ko'rish |
| Xodim | Faqat "Mening davomatim" |

Qaysi rol qaysi oynani ochishini administrator **Ruxsatlar** sahifasida o'zgartiradi (jadvaldagi har bir katak: bitta oyna yoki amal). Yuqoridagi jadval odatiy holat. Administrator roli doim hamma narsaga ega, "Foydalanuvchilar" va "Ruxsatlar" faqat unga ochiq. Ruxsat berilmagan oyna menyuda ko'rinmaydi va manzil orqali ham ochilmaydi.

Sahifalar:

- **Bosh sahifa:** bugun nechta keldi (vaqtida va kech), hali kelmagan, ketgan, ichkarida, terminallar holati. "E'tibor kerak" ro'yxati: o'chiq terminal, tanilmagan urinishlar, kecha ketgani yozilmaganlar, 3 va undan ko'p ish kuni ketma-ket kelmaganlar, bo'limsiz xodimlar. 7/14/30 kunlik trend va bo'limlar reytingi (eng past davomat tepada).
- **Davomat jurnali:** kun, bo'lim va holat bo'yicha filtr. Holatlar: ish kuni to'liq, ishda, kech keldi, erta ketdi, ikkalasi, chiqish yozilmagan, kelmadi, hali kelmadi, ta'til/kasallik, dam olish. Kun va davr bo'yicha Excel (CSV).
- **Hisobotlar:** davr bo'yicha intizom (kelmagan, kechikish soni va jami daqiqasi, erta ketish, chiqish yozilmagan, ta'til, ishlagan soat), bo'limlar reytingi, **oylik tabel** (har kun bir belgi: + K E KE ? — T D) va uning Excel varianti.
- **Xodimlar:** qidiruv, bo'lim bo'yicha filtr, xodim kartasi (bo'lim, lavozim, smena, "ishdan bo'shagan", "davomati yuritilmaydi"). Terminalga hali yozilmagan xodimni qo'lda qo'shish. Bo'limlarni qo'shish, nomlash va o'chirish shu sahifada.
- **Smenalar:** ish boshlanishi va tugashi, shanba qisqa kuni, dam olish kunlari, kechikishga ruxsat. Tungi smena (masalan 20:00-08:00) ham bo'ladi: ketish ertasi kuni hisoblanadi. Smena bo'limga yoki bitta xodimga biriktiriladi. Birinchi "Asosiy" smena `.env` dagi `WORK_START`, `WORK_END`, `WORK_DAYS` dan olinadi.
- **Ta'til va bayramlar:** ta'til, kasallik, xizmat safari va o'zingiz qo'shgan turlar (haq to'lanadimi belgisi bilan). Bayram kunlari: bu kunlarda hech kim "kelmadi" yoki "kech" hisoblanmaydi.
- **Hodisalar:** hamma o'tishlar va rad etilgan urinishlar, terminal va natija bo'yicha filtr.
- **Qurilmalar:** terminal qo'shish, tahrirlash, "Ulanishni tekshirish", ro'yxatdan olib tashlash (parol bazada shifrlangan).
- **Sozlamalar:** tashkilot nomi, Telegram bot tokeni va chatlar, kunlik hisobot vaqti, "Sinov xabarini yuborish". Bo'sh qoldirilgan qiymat `.env` dan olinadi. Port, baza va asosiy ish vaqti `.env` da qoladi.
- **Ruxsatlar:** rollar va oynalar jadvali.
- **Tizim holati:** versiya, qancha vaqtdan beri ishlayapti, diskda bo'sh joy, oxirgi zaxira, terminallar, oxirgi o'tish. Har kuni 02:30 da baza `data\zaxira` ga avtomatik nusxalanadi (30 kunligi saqlanadi, `BACKUP_KEEP_DAYS`). Zaxira olinmasa yoki diskda 2 GB dan kam joy qolsa, Telegram'ga xabar boradi.
- **Audit jurnali:** kim qachon kirdi, kim nimani o'zgartirdi va qaysi hisobotni yuklab oldi.
- **Til:** panel o'zbekcha va ruscha. Har kim yuqoridagi **UZ | RU** tugmasi bilan o'zi uchun tanlaydi (brauzerda eslab qolinadi), tashkilotning asosiy tili **Sozlamalar → Interfeys tili** da. Excel (CSV) sarlavhalari va holatlar ham tanlangan tilda chiqadi. Xodim ismi, login va tashkilot nomi o'girilmaydi. Telegram bot hozircha o'zbekcha.

Hech bir terminaldan o'tish yozilmagan o'tgan kun (tizim hali ishlamagan yoki hamma terminallar o'chiq bo'lgan) hisobga olinmaydi, aks holda hamma "kelmadi" bo'lib chiqardi.

Tizim tashkilot turiga bog'lanmagan: bo'lim nomlari, smenalar, ta'til turlari va bayramlarni o'zingiz kiritasiz. Zavod, vazirlik, poliklinika, kollej yoki universitet (kafedralar bo'lim sifatida) bir xil ishlaydi.

- **API:** `/api/holat`, `/api/davomat?sana=2026-12-28` (eski shakl) va `/api/jurnal?sana=2026-12-28` (holatlar bilan) JSON qaytaradi. Boshqa tizimlar HTTP Basic bilan (`WEB_USER` va `WEB_PASSWORD` yoki panel foydalanuvchisi) ulanadi.

"Kelmaganlar" ro'yxati terminallardagi foydalanuvchilar va qo'lda qo'shilgan xodimlardan tuziladi. Yotoqxona kabi `attendance: false` terminallardagi o'tishlar ish davomatiga kirmaydi. Hamma davomat terminallaridan o'chirilgan xodim keyingi to'liq yangilanishda ro'yxatdan chiqadi, tarixi saqlanadi. Terminallardan biri javob bermasa, hech kim chiqarilmaydi.

## Demo (terminalsiz sinab ko'rish)

```bash
npm install
npm run demo
```

`http://localhost:8090/` ni oching, login `admin`, parol `demo`. 4 ta soxta terminal, 6 bo'lim va 23 xodim, oxirgi 3 haftalik o'tishlar bilan ishlaydi. Boshqa rollarni ko'rish uchun: `rahbar`, `kadrlar` yoki `xodim`, parol `demo1234`. Yotoqxona terminali 2 daqiqa "o'chib" turadi, keyin qaytadi, xabarlar konsolda chiqadi.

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
- **Xato parol.** Terminal parolni rad etsa, tizim 15 daqiqa qayta login qilmaydi, aks holda terminal foydalanuvchini bloklashi mumkin. Paneldagi Qurilmalar sahifasida parolni to'g'rilang, keyin "Ulanishni tekshirish" ni bosing.

## Fayllar

| Fayl | Nima qiladi |
|---|---|
| `src/adapters/hikvision.ts` | ISAPI: holat, hodisalar, xodimlar ro'yxati |
| `src/isapi/digest.ts` | HTTP Digest autentifikatsiyasi |
| `src/events.ts` | Hodisa kodlarini tasniflash, yo'nalishni aniqlash |
| `src/monitor.ts` | Holat kuzatuvi, ogohlantirishlar, hodisalarni tortish, kunlik hisobot |
| `src/attendance.ts` | Kunlik davomat hisobi |
| `src/web/server.ts` | Veb panel: yo'nalishlar, kirish, ruxsatlar, CSV va JSON API |
| `src/web/pages.ts`, `src/web/actions.ts` | Panel sahifalari va o'zgartiruvchi amallar |
| `src/web/auth.ts` | Login, cookie, rollar va ruxsatlar |
| `src/journal.ts` | Davomat jurnali: kun holatlari, smena, ta'til, bayram, tabel va reyting |
| `src/telegram/bot.ts` | Telegram bot: kod bilan ulash, /men, /oy, /bugun ..., kirdi-chiqdi xabarlari |
| `src/web/setup-wizard.ts`, `src/init.ts`, `ORNATISH.bat` | O'rnatish ustasi va Windows'da bir tugmali o'rnatish |
| `scripts/paket.ts`, `YANGILASH.bat`, `windows/yangilash.ps1` | Internetsiz paket va yangilash |
| `src/discover.ts` | Tarmoqdan terminal qidirish (SADP va IP oralig'i) |
| `src/health.ts` | Kunlik zaxira, disk nazorati |
| `docs/qollanma.html` | O'rnatuvchi uchun qo'llanma |
| `src/admin/` | Bo'limlar, smenalar, ta'tillar, xodim kartalari, foydalanuvchilar, ruxsatlar, qurilmalar, sozlamalar, shifrlash |
| `src/repo/sqlite.ts` | SQLite bazasi (odatiy) |
| `src/repo/pg.ts`, `sql/schema.sql` | PostgreSQL jadvallari va so'rovlar |
| `src/setup.ts` | Sozlash yordamchisi (`npm run setup`) |
| `windows/` | Windows'da o'rnatish va avtostart |
| `src/main.ts` | Ishga tushirish: `all`, `worker`, `web`, `check` |
| `src/demo.ts` | Terminalsiz demo |
