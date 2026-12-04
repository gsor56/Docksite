CREATE TABLE project_repo_reviews (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE RESTRICT,
  repo_key TEXT NOT NULL COLLATE NOCASE UNIQUE,
  state TEXT NOT NULL DEFAULT 'submitted' CHECK (state IN ('submitted','verified','in_review','approved','domain_requested','awaiting_final_check','live','declined','changes_requested','suspended','archived')),
  proof_hash TEXT,
  proof_expires_at TEXT,
  verified_at TEXT,
  pinned_commit TEXT,
  approved_commit TEXT,
  activated_commit TEXT,
  current_commit TEXT,
  repo_changed INTEGER NOT NULL DEFAULT 0 CHECK (repo_changed IN (0,1)),
  derived_url TEXT,
  owner_created_at TEXT,
  report_json TEXT CHECK (report_json IS NULL OR json_valid(report_json)),
  checked_at TEXT,
  site_viewed_at TEXT,
  site_viewed_by TEXT,
  site_viewed_url TEXT,
  activation_authorized_at TEXT,
  reason TEXT,
  version INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE project_review_transitions (
  from_state TEXT NOT NULL,
  to_state TEXT NOT NULL,
  PRIMARY KEY (from_state,to_state)
);
INSERT INTO project_review_transitions VALUES
('submitted','verified'),('submitted','declined'),('submitted','changes_requested'),('submitted','archived'),
('verified','in_review'),('verified','declined'),('verified','changes_requested'),('verified','archived'),
('in_review','approved'),('in_review','declined'),('in_review','changes_requested'),('in_review','archived'),
('approved','domain_requested'),('approved','in_review'),('approved','declined'),('approved','changes_requested'),('approved','suspended'),('approved','archived'),
('domain_requested','awaiting_final_check'),('domain_requested','in_review'),('domain_requested','declined'),('domain_requested','suspended'),('domain_requested','archived'),
('awaiting_final_check','live'),('awaiting_final_check','in_review'),('awaiting_final_check','declined'),('awaiting_final_check','changes_requested'),('awaiting_final_check','suspended'),('awaiting_final_check','archived'),
('live','in_review'),('live','suspended'),('live','declined'),('live','changes_requested'),('live','archived'),
('declined','submitted'),('declined','archived'),('changes_requested','submitted'),('changes_requested','archived'),
('suspended','approved'),('suspended','domain_requested'),('suspended','awaiting_final_check'),('suspended','in_review'),('suspended','declined'),('suspended','archived');
CREATE TRIGGER enforce_repo_review_transition BEFORE UPDATE OF state ON project_repo_reviews
WHEN OLD.state<>NEW.state AND NOT EXISTS (SELECT 1 FROM project_review_transitions WHERE from_state=OLD.state AND to_state=NEW.state)
BEGIN SELECT RAISE(ABORT,'Invalid repository review transition'); END;
CREATE TABLE project_repo_blocklist (
  entry TEXT PRIMARY KEY COLLATE NOCASE,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX repo_review_attention ON project_repo_reviews(state,repo_changed,checked_at);
