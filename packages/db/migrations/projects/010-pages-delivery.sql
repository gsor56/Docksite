ALTER TABLE project_domains ADD COLUMN dns_mode TEXT CHECK (dns_mode = 'github-pages');
ALTER TABLE project_domains ADD COLUMN dns_retry_count INTEGER CHECK (dns_retry_count >= 0);
