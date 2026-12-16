-- 전자송장 · 인수증 — D1 스키마 (Cloudflare Workers 백엔드 초안)
-- wrangler d1 execute electronic-invoice --file=worker/schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sites (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,          -- SITE-XXXX 참여 코드
  name        TEXT NOT NULL,
  address     TEXT DEFAULT '',
  memo        TEXT DEFAULT '',
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sites_code ON sites(code);

CREATE TABLE IF NOT EXISTS site_members (
  id        TEXT PRIMARY KEY,
  site_id   TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('origin','driver','dest')),
  name      TEXT NOT NULL,
  phone     TEXT DEFAULT '',
  email     TEXT DEFAULT '',
  vehicle   TEXT DEFAULT '',
  joined_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_members_site ON site_members(site_id);

CREATE TABLE IF NOT EXISTS invoices (
  id           TEXT PRIMARY KEY,
  no           TEXT NOT NULL,
  site_id      TEXT REFERENCES sites(id) ON DELETE SET NULL,
  site_code    TEXT DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','moving','waiting','done')),
  sign_code    TEXT NOT NULL,
  recipient_email TEXT DEFAULT '',
  total        INTEGER NOT NULL DEFAULT 0,
  payload      TEXT NOT NULL,                -- 송장 JSON (품목·기사·수취인·발송처 등)
  photo_key    TEXT DEFAULT '',              -- R2 객체 키 (송장 원본 사진)
  signature_key TEXT DEFAULT '',             -- R2 객체 키 (서명 PNG)
  signed_by    TEXT DEFAULT '',
  sign_memo    TEXT DEFAULT '',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  signed_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_invoices_site ON invoices(site_id);
CREATE INDEX IF NOT EXISTS idx_invoices_sign_code ON invoices(sign_code);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);

CREATE TABLE IF NOT EXISTS events (
  id         TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('start','arrive')),
  at         TEXT NOT NULL,
  label      TEXT DEFAULT '',
  lat        REAL,
  lng        REAL,
  accuracy   REAL
);
CREATE INDEX IF NOT EXISTS idx_events_invoice ON events(invoice_id);

-- 선택: 전체 상태 백업(로컬 → 클라우드 이관용)
CREATE TABLE IF NOT EXISTS app_state (
  id         TEXT PRIMARY KEY,               -- 항상 'default'
  json       TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
