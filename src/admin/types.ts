// Boshqaruv ma'lumotlari: bo'limlar, smenalar, ta'tillar, bayramlar, xodim kartasi, foydalanuvchilar, audit.
// Hammasi tashkilot turiga bog'liq emas: zavod ham, universitet ham, poliklinika ham shu tuzilma bilan ishlaydi.

export interface Department {
  id: string;
  name: string;
}

/**
 * Ish vaqti jadvali. Daqiqalarda, sutka boshidan (09:00 = 540).
 * Tungi smena (masalan 20:00-08:00) uchun endMin < startMin bo'ladi: ketish ertasi kuni hisoblanadi.
 */
export interface Shift {
  id: string;
  name: string;
  startMin: number;
  endMin: number;
  /** Shanba qisqa kun bo'lsa: shanba kuni ketish vaqti. */
  saturdayEndMin?: number | null;
  /** Dam olish kunlari: 1 dushanba ... 7 yakshanba. */
  daysOff: number[];
  /** Necha daqiqagacha kechikish va erta ketish hisoblanmaydi. Berilmasa umumiy qiymat olinadi. */
  graceMin?: number | null;
}

export interface LeaveType {
  id: string;
  name: string;
  /** Haq to'lanadimi (tabel va oylik hisobi uchun belgi). */
  paid: boolean;
}

export interface Leave {
  id: string;
  employeeNo: string;
  typeId: string;
  /** Mahalliy sana, ikkalasi ham kiradi. */
  from: string;
  to: string;
  note?: string;
}

export interface Holiday {
  date: string;
  name: string;
}

/** Terminaldan kelgan xodim ustiga qo'lda yoziladigan ma'lumotlar. */
export interface Profile {
  employeeNo: string;
  /** Terminalda yo'q, qo'lda qo'shilgan xodim uchun ism. */
  name?: string;
  departmentId?: string | null;
  position?: string;
  shiftId?: string | null;
  /** Ishdan bo'shagan: davomatdan chiqadi, tarixi qoladi. */
  dismissed?: boolean;
  /** Davomati yuritilmaydi (masalan rahbar yoki ijarachi). */
  noTracking?: boolean;
}

/**
 * Rollar:
 *   admin     - hammasi, foydalanuvchilar va audit ham
 *   kadrlar   - xodimlar, smenalar, ta'tillar, hisobotlar (foydalanuvchilarni boshqarmaydi)
 *   rahbar    - faqat o'z bo'limi: davomat, hisobot, xodimlar ro'yxati (o'zgartirmaydi)
 *   kuzatuvchi - hamma bo'lim, faqat ko'rish
 *   xodim     - faqat o'z davomati
 */
export type Role = "admin" | "kadrlar" | "rahbar" | "kuzatuvchi" | "xodim";

export const ROLE_NAMES: Record<Role, string> = {
  admin: "Administrator",
  kadrlar: "Kadrlar bo'limi",
  rahbar: "Bo'lim boshlig'i",
  kuzatuvchi: "Kuzatuvchi",
  xodim: "Xodim",
};

export interface User {
  login: string;
  name: string;
  role: Role;
  /** rahbar uchun: qaysi bo'lim(lar)ni ko'radi. */
  departmentIds?: string[];
  /** xodim uchun: qaysi xodim raqamiga bog'langan. */
  employeeNo?: string | null;
  /** scrypt$tuz$xesh */
  passHash: string;
  active: boolean;
  /** Parol tiklangan (vaqtinchalik): keyingi kirishda yangi parol qo'yish majburiy. */
  mustChange?: boolean;
}

export interface AuditEntry {
  at: Date;
  actor: string;
  action: string;
  object: string;
  detail?: string | null;
  ip?: string | null;
}

export interface AuditFilter {
  from?: Date;
  to?: Date;
  actor?: string;
  q?: string;
  limit?: number;
}
