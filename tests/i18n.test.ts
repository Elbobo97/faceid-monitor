// Rus tili: lug'at, sonli iboralar, foydalanuvchi ma'lumoti o'girilmasligi, CSV va til tanlash.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pickLang, plural, translateCsv, translateHtml, translateText } from "../src/i18n/index.ts";
import { nt, page } from "../src/web/html.ts";

test("o'zbekcha tanlansa matn o'zgarmaydi", () => {
  const h = `<html lang="uz"><b>Davomat jurnali</b>${nt("Juma")}</html>`;
  assert.equal(translateHtml(h, "uz"), `<html lang="uz"><b>Davomat jurnali</b>Juma</html>`);
});

test("ibora, katta-kichik harf va apostrof", () => {
  assert.equal(translateText("Davomat jurnali", "ru"), "Журнал посещаемости");
  assert.equal(translateText("Bo&#39;lim", "ru"), "Отдел");
  assert.equal(translateText("bo’lim bo'yicha", "ru"), "по отделу");
  // So'z ichidan qidirilmaydi: "Bo'limlar" "Bo'lim"+"lar" bo'lib bo'linmaydi.
  assert.equal(translateText("Bo'limlar", "ru"), "Отделы");
  // Bot buyrug'i o'girilmaydi.
  assert.equal(translateText("/bugun", "ru"), "/bugun");
  // Qatorga bo'lingan matn ham topiladi.
  assert.equal(translateText("Hozircha hammasi\n      joyida.", "ru"), "Пока всё в порядке.");
});

test("sonli iboralar va ruscha ko'plik", () => {
  assert.deepEqual([1, 2, 5, 11, 21, 104].map((n) => plural(n, "день", "дня", "дней")), ["день", "дня", "дней", "дней", "день", "дня"]);
  assert.equal(translateText("14 kunlik trend", "ru"), "тренд за 14 дней");
  assert.equal(translateText("2 soat 5 daq dan beri", "ru"), "уже 2 ч 5 мин");
  assert.equal(translateText("3 ta qurilma", "ru"), "3 устройства");
  assert.equal(translateText("Sahifa har 30 soniyada yangilanadi.", "ru"), "Страница обновляется каждые 30 сек.");
});

test("ism va login o'girilmaydi, kiritilgan qiymat va skript tegilmaydi", () => {
  const h = `<td>${nt("Juma")}</td><td>Juma</td><input value="Sana" placeholder="Qidiruv"><script>var a="Sana"</script>`;
  assert.equal(translateHtml(h, "ru"), `<td>Juma</td><td>Пт</td><input value="Sana" placeholder="Поиск"><script>var a="Sana"</script>`);
  assert.equal(translateHtml(`<button onclick="return confirm('Smenani o\\'chirasizmi?')">`, "ru"), `<button onclick="return confirm('Удалить смену?')">`);
});

test("to'liq sahifa: til atributi, menyu va almashtirgich", () => {
  const h = translateHtml(page("Bosh sahifa", "/", "<p>Saqlandi</p>", { org: "Juma maktabi" }), "ru");
  assert.match(h, /<html lang="ru"/);
  assert.match(h, /<title>Главная \| Juma maktabi \| Контроль Face ID<\/title>/);
  assert.match(h, /<small>Juma maktabi<\/small>/);
  assert.match(h, /href="\/til\?l=uz"/);
  assert.doesNotMatch(h, /[⁣⁤]/);
});

test("CSV: sarlavha va holat o'giriladi, ism qoladi", () => {
  const csv = `﻿"Sana";"F.I.Sh";"Holat"\r\n"2026-12-01";"Juma Karimov";"Kech keldi"`;
  assert.equal(translateCsv(csv, "ru"), `﻿"Дата";"Ф.И.О.";"Состояние"\r\n"2026-12-01";"Juma Karimov";"Опоздание"`);
});

test("til: cookie, keyin tashkilot sozlamasi", () => {
  assert.equal(pickLang("a=1; til=ru", null), "ru");
  assert.equal(pickLang("til=uz", "ru"), "uz");
  assert.equal(pickLang(undefined, "ru"), "ru");
  assert.equal(pickLang("til=en", "xx"), "uz");
});
