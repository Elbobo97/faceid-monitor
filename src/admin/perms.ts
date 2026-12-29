// Rollar bo'yicha ruxsatlar. Administrator paneldagi "Ruxsatlar" sahifasida har bir rolga nimalar ochilishini belgilaydi.
// Administrator rolining o'zi doim hamma narsaga ega (o'zini o'zi qulflab qo'ymasligi uchun),
// "Foydalanuvchilar" va "Ruxsatlar" sahifalari ham faqat administratorga.

import type { Role } from "./types.ts";

export const PERMS = [
  { key: "jurnal", name: "Bosh sahifa va davomat jurnali", group: "Davomat" },
  { key: "hisobot", name: "Hisobotlar va oylik tabel", group: "Davomat" },
  { key: "eksport", name: "Excel (CSV) yuklab olish", group: "Davomat" },
  { key: "hammabolim", name: "Hamma bo'limlarni ko'radi (belgilanmasa faqat o'ziga biriktirilgan bo'limlar)", group: "Davomat" },
  { key: "xodim.korish", name: "Xodimlar ro'yxati", group: "Xodimlar" },
  { key: "xodim.ozgartirish", name: "Xodim kartasi va bo'limlarni o'zgartirish", group: "Xodimlar" },
  { key: "smena", name: "Smenalar", group: "Xodimlar" },
  { key: "tatil", name: "Ta'til, kasallik va bayramlar", group: "Xodimlar" },
  { key: "qurilma.korish", name: "Qurilmalar va hodisalar jurnali", group: "Qurilmalar" },
  { key: "qurilma.ozgartirish", name: "Qurilma qo'shish, tahrirlash, ulanishni tekshirish", group: "Qurilmalar" },
  { key: "sozlama", name: "Sozlamalar (tashkilot nomi, Telegram, kunlik hisobot)", group: "Tizim" },
  { key: "audit", name: "Audit jurnali", group: "Tizim" },
] as const;

export type Perm = (typeof PERMS)[number]["key"];
export const ALL_PERMS: Perm[] = PERMS.map((p) => p.key);
export type RolePerms = Record<Exclude<Role, "admin">, Perm[]>;

export const DEFAULT_ROLE_PERMS: RolePerms = {
  kadrlar: ["jurnal", "hisobot", "eksport", "hammabolim", "xodim.korish", "xodim.ozgartirish", "smena", "tatil", "qurilma.korish"],
  rahbar: ["jurnal", "hisobot", "eksport", "xodim.korish"],
  kuzatuvchi: ["jurnal", "hisobot", "eksport", "hammabolim", "xodim.korish", "qurilma.korish"],
  xodim: [],
};

export function permsOf(role: Role, matrix: RolePerms): Set<Perm> {
  if (role === "admin") return new Set(ALL_PERMS);
  const known = new Set<string>(ALL_PERMS);
  return new Set((matrix[role] ?? []).filter((p) => known.has(p)));
}
