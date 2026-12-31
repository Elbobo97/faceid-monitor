-- Face ID nazorati jadvallari. Hammasi "faceid_" bilan boshlanadi,
-- shuning uchun boshqa jadvallar bilan to'qnashmaydi.
-- Takroran ishga tushirsa bo'ladi (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS faceid_device (
  id               SERIAL PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  location         TEXT,
  host             TEXT NOT NULL,
  direction        TEXT NOT NULL DEFAULT 'BOTH' CHECK (direction IN ('IN','OUT','BOTH')),
  in_reader_no     INT  NOT NULL DEFAULT 1,
  enabled          BOOLEAN NOT NULL DEFAULT TRUE,
  state            TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (state IN ('UNKNOWN','ONLINE','OFFLINE')),
  fail_count       INT  NOT NULL DEFAULT 0,
  state_since      TIMESTAMPTZ,
  last_check_at    TIMESTAMPTZ,
  last_ok_at       TIMESTAMPTZ,
  last_error       TEXT,
  latency_ms       INT,
  model            TEXT,
  serial_number    TEXT,
  firmware_version TEXT,
  event_cursor     TIMESTAMPTZ,
  last_event_at    TIMESTAMPTZ
);

ALTER TABLE faceid_device ADD COLUMN IF NOT EXISTS for_attendance BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS faceid_status_log (
  id         BIGSERIAL PRIMARY KEY,
  device_id  INT NOT NULL REFERENCES faceid_device(id) ON DELETE CASCADE,
  at         TIMESTAMPTZ NOT NULL,
  state      TEXT NOT NULL,
  note       TEXT
);
CREATE INDEX IF NOT EXISTS faceid_status_log_at ON faceid_status_log (at DESC);

CREATE TABLE IF NOT EXISTS faceid_person (
  employee_no TEXT PRIMARY KEY,
  name        TEXT NOT NULL DEFAULT '',
  department  TEXT,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- active: qo'lda o'zgartiriladi. on_terminal: tizim o'zi yuritadi (xodim terminallar ro'yxatida bormi).
ALTER TABLE faceid_person ADD COLUMN IF NOT EXISTS on_terminal BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS faceid_event (
  id           BIGSERIAL PRIMARY KEY,
  device_id    INT NOT NULL REFERENCES faceid_device(id) ON DELETE CASCADE,
  serial_no    BIGINT NOT NULL,
  time         TIMESTAMPTZ NOT NULL,
  major        INT NOT NULL,
  minor        INT NOT NULL,
  result       TEXT NOT NULL CHECK (result IN ('PASS','FAIL','OTHER')),
  label        TEXT NOT NULL,
  direction    TEXT CHECK (direction IN ('IN','OUT')),
  employee_no  TEXT,
  name         TEXT,
  card_no      TEXT,
  reader_no    INT,
  verify_mode  TEXT,
  UNIQUE (device_id, serial_no, time)
);
CREATE INDEX IF NOT EXISTS faceid_event_time ON faceid_event (time);
CREATE INDEX IF NOT EXISTS faceid_event_emp_time ON faceid_event (employee_no, time);

-- Boshqaruv ma'lumotlari: bo'limlar, smenalar, ta'tillar, bayramlar, xodim kartalari, foydalanuvchilar.
CREATE TABLE IF NOT EXISTS faceid_doc (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Kim, qachon, nima qildi. Yozuvlar o'zgartirilmaydi va o'chirilmaydi.
CREATE TABLE IF NOT EXISTS faceid_audit (
  id      BIGSERIAL PRIMARY KEY,
  at      TIMESTAMPTZ NOT NULL,
  actor   TEXT NOT NULL,
  action  TEXT NOT NULL,
  object  TEXT NOT NULL,
  detail  TEXT,
  ip      TEXT
);
CREATE INDEX IF NOT EXISTS faceid_audit_at ON faceid_audit (at DESC);
