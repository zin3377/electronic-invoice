-- 전자송장 · 인수증 — D1 스키마 (Cloudflare 무료 플랜: Workers + D1 단독, R2 불필요)
-- wrangler d1 execute electronic-invoice --file=schema.sql --remote
--
-- 저장 구조
--  · app_state : 앱 전체 상태 1행(JSON). 사진·서명 본문은 여기 넣지 않고 media 로 분리한다.
--                (D1 1행 한도 1MB 를 넘지 않게 하기 위함)
--  · media     : 압축된 사진/서명(base64) 1건 = 1행. id 는 내용 SHA-256 해시라 중복 저장이 없다.

PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS app_state (
  id         TEXT PRIMARY KEY,               -- 항상 'default'
  json       TEXT NOT NULL,                  -- 앱 상태 JSON (사진·서명은 mediaId 참조)
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
  id         TEXT PRIMARY KEY,               -- SHA-256(base64) 앞 40자 — 같은 사진은 한 번만 저장
  kind       TEXT NOT NULL DEFAULT 'photo',  -- photo | signature
  mime       TEXT NOT NULL DEFAULT 'image/jpeg',
  bytes      INTEGER NOT NULL DEFAULT 0,     -- 원본 바이트(추정)
  data       TEXT NOT NULL,                  -- base64 본문 (data URL 접두사 제외)
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_kind ON media(kind);
