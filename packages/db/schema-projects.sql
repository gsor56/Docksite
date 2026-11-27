CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL COLLATE NOCASE UNIQUE,
  description TEXT NOT NULL,
  tagline TEXT,
  repo_url TEXT NOT NULL,
  tool_url TEXT NOT NULL,
  approved_tool_url TEXT,
  state TEXT NOT NULL DEFAULT 'submitted'
    CHECK (state IN ('submitted','approved','domain_chosen','live','suspended','rejected','archived')),
  review_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE project_state_transitions (
  from_state TEXT NOT NULL,
  to_state TEXT NOT NULL,
  PRIMARY KEY (from_state, to_state)
);

INSERT INTO project_state_transitions VALUES
  ('submitted', 'approved'), ('submitted', 'rejected'), ('submitted', 'archived'),
  ('approved', 'domain_chosen'), ('approved', 'submitted'), ('approved', 'suspended'),
  ('approved', 'rejected'), ('approved', 'archived'),
  ('domain_chosen', 'live'), ('domain_chosen', 'submitted'), ('domain_chosen', 'suspended'),
  ('domain_chosen', 'rejected'), ('domain_chosen', 'archived'),
  ('live', 'submitted'), ('live', 'suspended'), ('live', 'rejected'), ('live', 'archived'),
  ('suspended', 'approved'), ('suspended', 'domain_chosen'), ('suspended', 'submitted'),
  ('suspended', 'rejected'), ('suspended', 'archived'),
  ('rejected', 'submitted'), ('rejected', 'archived');

CREATE TRIGGER enforce_project_transition
BEFORE UPDATE OF state ON projects
WHEN OLD.state <> NEW.state AND NOT EXISTS (
  SELECT 1 FROM project_state_transitions WHERE from_state=OLD.state AND to_state=NEW.state
)
BEGIN
  SELECT RAISE(ABORT, 'Invalid project state transition');
END;

CREATE TABLE project_tokens (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  last_used_at TEXT
);

CREATE TABLE project_domains (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL UNIQUE REFERENCES projects(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('subdomain','custom')),
  hostname TEXT NOT NULL COLLATE NOCASE UNIQUE,
  target TEXT NOT NULL,
  verification_token TEXT NOT NULL,
  ownership_value TEXT NOT NULL,
  verified_at TEXT,
  dns_record_id TEXT,
  dns_action TEXT CHECK (dns_action IN ('publish','remove')),
  lease_until INTEGER,
  retry_at INTEGER,
  checked_at TEXT,
  check_error TEXT
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  operator TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  details TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details)),
  created_at TEXT NOT NULL
);

CREATE TABLE reserved_slugs (
  slug TEXT PRIMARY KEY COLLATE NOCASE
);

INSERT INTO reserved_slugs VALUES
  ('www'), ('cms'), ('api'), ('admin'), ('login'), ('mail'), ('docs'), ('status'),
  ('register'), ('assets'), ('support'), ('help'), ('cdn'), ('ftp'), ('webmail'),
  ('autodiscover'), ('abuse'), ('dashboard'), ('tools'), ('project'), ('projects'),
  ('setup'), ('billing'), ('auth'), ('root'), ('staff'), ('ns'), ('ns1'), ('ns2'),
  ('dns'), ('mx'), ('security'), ('files'), ('app'), ('apps'), ('link'), ('account'),
  ('accounts'), ('static'), ('uploads');

ALTER TABLE tools ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE RESTRICT;
ALTER TABLE tools ADD COLUMN listed_url TEXT;
ALTER TABLE abuse_reports ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;

CREATE INDEX projects_owner ON projects(owner_id, state);
CREATE INDEX projects_review ON projects(state, updated_at);
CREATE UNIQUE INDEX project_active_token ON project_tokens(project_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX project_listing ON tools(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX project_abuse ON abuse_reports(project_id, status);
CREATE INDEX audit_entity ON audit_log(entity_type, entity_id, id);

ALTER TABLE users ADD COLUMN session_version INTEGER;
ALTER TABLE users ADD COLUMN deleted_at TEXT;

CREATE INDEX account_sessions ON sessions(json_extract(data, '$.userId'), expires_at);

CREATE TABLE admin_api_nonces (
  nonce TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
ALTER TABLE project_domains ADD COLUMN dns_mode TEXT CHECK (dns_mode = 'github-pages');
ALTER TABLE project_domains ADD COLUMN dns_retry_count INTEGER CHECK (dns_retry_count >= 0);

CREATE INDEX admin_nonce_expiry ON admin_api_nonces(expires_at);
