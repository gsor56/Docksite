CREATE TABLE admin_api_nonces (
  nonce TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX admin_nonce_expiry ON admin_api_nonces(expires_at);
