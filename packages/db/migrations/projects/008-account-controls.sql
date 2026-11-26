ALTER TABLE users ADD COLUMN session_version INTEGER;
ALTER TABLE users ADD COLUMN deleted_at TEXT;

CREATE INDEX account_sessions ON sessions(json_extract(data, '$.userId'), expires_at);
