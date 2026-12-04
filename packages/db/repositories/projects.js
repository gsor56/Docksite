import { createHash, createHmac, randomBytes } from 'node:crypto';
import { config } from '@docksite/config';
import { allowedLabel, domainInput } from '@docksite/utils/project-input';
import { HttpError } from '@docksite/utils/http';
import { db, now } from '../index.js';
import { findUser, grantDeveloperAccess } from './users.js';
import {
  repoReview,
  requireReviewApproval,
  requireActivation,
  reviewState,
  reviewNameReserved,
} from './repo-reviews.js';

export const projectById = (id) => db.prepare('SELECT * FROM projects WHERE id=?').get(id);
export const projectBySlug = (slug) => db.prepare('SELECT * FROM projects WHERE slug=?').get(slug);
export const projectsFor = (id) =>
  db.prepare('SELECT * FROM projects WHERE owner_id=? ORDER BY id DESC').all(id);
export const domainFor = (id) =>
  db.prepare('SELECT * FROM project_domains WHERE project_id=?').get(id);
export const listingFor = (id) =>
  db.prepare('SELECT id, slug, status FROM tools WHERE project_id=?').get(id);
export const hashToken = (value) => createHash('sha256').update(value).digest('hex');

export function audit(actor, action, entity, id, details = {}) {
  db.prepare(
    'INSERT INTO audit_log (actor_id,operator,action,entity_type,entity_id,details,created_at) VALUES (?,?,?,?,?,?,?)',
  ).run(
    actor?.id ?? null,
    actor?.operator ?? null,
    action,
    entity,
    id,
    JSON.stringify(details),
    now(),
  );
}

export function projectAudit(id, limit = 100) {
  return db
    .prepare(
      "SELECT * FROM audit_log WHERE entity_type='project' AND entity_id=? ORDER BY id DESC LIMIT ?",
    )
    .all(id, limit);
}

function requireProject(id) {
  const project = projectById(id);
  if (!project) throw new HttpError(404, 'Project not found.');
  return project;
}

export function ownedProject(id, actor) {
  const project = requireProject(id);
  if (project.owner_id !== actor.id) throw new HttpError(404, 'Project not found.');
  if (!findUser(actor.id)?.is_active) throw new HttpError(403, 'Account unavailable.');
  return project;
}

export function changeState(project, state, actor, reason = null) {
  if (state === project.state) return;
  if (
    !db
      .prepare('SELECT 1 FROM project_state_transitions WHERE from_state=? AND to_state=?')
      .get(project.state, state)
  )
    throw new HttpError(409, 'This action is unavailable in the current project state.');
  db.prepare('UPDATE projects SET state=?, review_reason=?, updated_at=? WHERE id=?').run(
    state,
    reason,
    now(),
    project.id,
  );
  audit(actor, 'project.' + state, 'project', project.id, { from: project.state });
  if (repoReview(project.id)) {
    const mapped = {
      live: 'live',
      suspended: 'suspended',
      rejected: 'declined',
      archived: 'archived',
      domain_chosen: 'domain_requested',
    }[state];
    if (mapped && repoReview(project.id).state !== mapped)
      reviewState(project.id, mapped, actor, reason);
  }
}

export function reservedProjectLabel(label) {
  return Boolean(db.prepare('SELECT 1 FROM reserved_slugs WHERE slug=?').get(label));
}

function listingSlug(name) {
  const base = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
    .replace(/-$/, '');
  const available = (slug) =>
    allowedLabel(slug) &&
    !reservedProjectLabel(slug) &&
    !projectBySlug(slug) &&
    !db.prepare('SELECT 1 FROM tools WHERE slug=?').get(slug);
  if (available(base)) return base;
  for (;;) {
    const suffix = '-' + randomBytes(5).toString('hex');
    const slug = (allowedLabel(base) ? base.slice(0, 29) : 'project') + suffix;
    if (available(slug)) return slug;
  }
}

export function assertSubmissionCapacity(actor) {
  requirePublishingAvailable();
  if (!findUser(actor.id)?.is_active) throw new HttpError(403, 'Account unavailable.');
  const count = db
    .prepare(
      "SELECT COUNT(*) AS count FROM projects WHERE owner_id=? AND state NOT IN ('archived','rejected')",
    )
    .get(actor.id).count;
  if (count >= config.PROJECT_LIMIT)
    throw new HttpError(409, 'This account has reached its project limit.');
}

export function submitProject(input, actor) {
  return db
    .transaction(() => {
      assertSubmissionCapacity(actor);
      const timestamp = now();
      const id = Number(
        db
          .prepare(
            'INSERT INTO projects (owner_id,name,slug,description,tagline,repo_url,tool_url,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
          )
          .run(
            actor.id,
            input.name,
            listingSlug(input.name),
            input.description,
            input.tagline,
            input.repo_url,
            input.tool_url,
            timestamp,
            timestamp,
          ).lastInsertRowid,
      );
      audit(actor, 'project.submitted', 'project', id);
      return projectById(id);
    })
    .immediate();
}

export function ensureReviewer(actor) {
  if (actor.operator) return;
  const user = findUser(actor.id);
  if (user?.role !== 'owner' || !user.is_active)
    throw new HttpError(403, 'Only the owner can review projects.');
}

export const publishingPaused = () =>
  db.prepare("SELECT value FROM settings WHERE key='managed_publishing_paused'").get()?.value ===
  '1';

export function requirePublishingAvailable() {
  if (publishingPaused()) throw new HttpError(409, 'Managed publishing is paused.');
}

export const managedDnsRecords = () =>
  db
    .prepare(
      `SELECT project_id,hostname,target,dns_record_id AS record_id,dns_action AS pending_action,check_error
      FROM project_domains WHERE type='subdomain' AND (dns_record_id IS NOT NULL OR dns_action IS NOT NULL)
      ORDER BY hostname`,
    )
    .all();

export function setPublishingPaused(actor, paused) {
  return db
    .transaction(() => {
      ensureReviewer(actor);
      if (publishingPaused() !== paused) {
        const timestamp = now();
        db.prepare(
          `INSERT INTO settings (key,value,updated_by,created_at,updated_at) VALUES ('managed_publishing_paused',?,?,?,?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
        ).run(paused ? '1' : '0', actor.id ?? null, timestamp, timestamp);
        audit(actor, paused ? 'publishing.paused' : 'publishing.resumed', 'admin', null);
      }
      return { paused, records: managedDnsRecords() };
    })
    .immediate();
}

export function dnsJobDomain(job, actions = [job.dns_action]) {
  const current = domainFor(job.project_id);
  if (
    !current ||
    current.type !== 'subdomain' ||
    current.id !== job.id ||
    current.hostname !== job.hostname ||
    current.target !== job.target ||
    current.dns_mode !== job.dns_mode ||
    current.ownership_value !== job.ownership_value ||
    current.lease_until !== job.lease_until ||
    !job.lease_until ||
    job.lease_until <= Date.now() ||
    !actions.includes(current.dns_action)
  )
    throw new HttpError(409, 'The managed DNS operation is no longer current.');
  return current;
}

export function rememberCreatedDnsRecord(job, recordId, zoneId) {
  db.transaction(() => {
    const domain = dnsJobDomain(job, ['publish', 'remove']);
    if (domain.dns_record_id)
      throw new HttpError(409, 'This project already has a tracked DNS record.');
    db.prepare('UPDATE project_domains SET dns_record_id=? WHERE id=?').run(recordId, domain.id);
    audit(null, 'dns.created', 'project', domain.project_id, {
      hostname: domain.hostname,
      zone_id: zoneId,
      record_id: recordId,
    });
  }).immediate();
}

export const recordedDnsOrigin = (domain, zoneId) =>
  Boolean(
    db
      .prepare(
        `SELECT 1 FROM audit_log WHERE entity_type='project' AND entity_id=? AND action='dns.created'
        AND json_extract(details,'$.record_id')=? AND json_extract(details,'$.hostname')=?
        AND json_extract(details,'$.zone_id')=?`,
      )
      .get(domain.project_id, domain.dns_record_id, domain.hostname, zoneId),
  );

export function queueProjectDns(domain) {
  requireActivation(domain.project_id);
  if (
    !domain.dns_record_id &&
    !domain.dns_action &&
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM project_domains WHERE type='subdomain' AND (dns_record_id IS NOT NULL OR dns_action IS NOT NULL)",
      )
      .get().count >= config.PROJECT_DNS_RECORD_LIMIT
  )
    throw new HttpError(409, 'The managed DNS record limit has been reached.');
  db.prepare("UPDATE project_domains SET dns_action='publish',retry_at=NULL WHERE id=?").run(
    domain.id,
  );
}

export function approveProject(id, actor) {
  return db
    .transaction(() => {
      ensureReviewer(actor);
      requirePublishingAvailable();
      const project = requireProject(id);
      requireReviewApproval(id);
      if (project.state !== 'submitted' && project.state !== 'approved')
        throw new HttpError(409, 'Only submitted projects can be approved.');
      if (!findUser(project.owner_id)?.is_active)
        throw new HttpError(409, 'The developer account is unavailable.');
      changeState(project, 'approved', actor);
      const review = repoReview(id);
      if (review) {
        if (review.state === 'verified') reviewState(id, 'in_review', actor);
        reviewState(id, 'approved', actor);
        db.prepare(
          'UPDATE project_repo_reviews SET approved_commit=pinned_commit,repo_changed=0 WHERE project_id=?',
        ).run(id);
        db.prepare('UPDATE projects SET tool_url=? WHERE id=?').run(review.derived_url || '', id);
      }
      db.prepare('UPDATE projects SET approved_tool_url=tool_url WHERE id=?').run(id);
      grantDeveloperAccess(project.owner_id);
      return projectById(id);
    })
    .immediate();
}

export function revokeTokens(id, actor) {
  const result = db
    .prepare('UPDATE project_tokens SET revoked_at=? WHERE project_id=? AND revoked_at IS NULL')
    .run(now(), id);
  if (result.changes) audit(actor, 'token.revoked', 'project', id);
}

function issueToken(id, actor) {
  revokeTokens(id, actor);
  const prefix = 'dspt_' + randomBytes(8).toString('hex');
  const token = prefix + '.' + randomBytes(32).toString('base64url');
  db.prepare(
    'INSERT INTO project_tokens (project_id,token_hash,prefix,created_at) VALUES (?,?,?,?)',
  ).run(id, hashToken(token), prefix, now());
  audit(actor, 'token.issued', 'project', id, { prefix });
  return token;
}

export const tokenHistory = (id) =>
  db
    .prepare(
      'SELECT prefix,created_at,revoked_at,last_used_at FROM project_tokens WHERE project_id=? ORDER BY id DESC LIMIT 25',
    )
    .all(id);

export function manageToken(id, actor, rotate) {
  return db
    .transaction(() => {
      const project = ownedProject(id, actor);
      if (!['domain_chosen', 'live'].includes(project.state))
        throw new HttpError(409, 'Choose or restore a project domain before managing tokens.');
      if (rotate) return issueToken(id, actor);
      revokeTokens(id, actor);
      return null;
    })
    .immediate();
}

export function acceptProjectToken(id, value) {
  if (typeof value !== 'string' || !/^dspt_[a-f0-9]{16}\.[A-Za-z0-9_-]{43}$/.test(value))
    return false;
  return (
    db
      .prepare(
        `UPDATE project_tokens SET last_used_at=?
    WHERE project_id=? AND token_hash=? AND revoked_at IS NULL AND EXISTS (
      SELECT 1 FROM projects p JOIN users u ON u.id=p.owner_id
      WHERE p.id=project_tokens.project_id AND p.state IN ('domain_chosen','live') AND u.is_active=1
    )`,
      )
      .run(now(), id, hashToken(value)).changes === 1
  );
}

export function chooseProjectDomain(id, actor, body) {
  return db
    .transaction(() => {
      requirePublishingAvailable();
      const project = ownedProject(id, actor);
      if (project.state !== 'approved')
        throw new HttpError(409, 'This project needs approval before choosing a domain.');
      const review = repoReview(id);
      if (review && (review.state !== 'approved' || !review.derived_url || review.repo_changed))
        throw new HttpError(
          409,
          'A current approval and a derived HTTPS tool address are required.',
        );
      const chosen = domainInput(body, { ...project, repository_review: Boolean(review) });
      if (
        chosen.label &&
        (reviewNameReserved(chosen.label) ||
          db
            .prepare(
              'SELECT 1 FROM tools WHERE subdomain=? AND (project_id IS NULL OR project_id<>?)',
            )
            .get(chosen.label, id))
      )
        throw new HttpError(409, 'That name is reserved or already in use.');
      if (
        db
          .prepare('SELECT 1 FROM project_domains WHERE hostname=? AND project_id<>?')
          .get(chosen.hostname, id)
      )
        throw new HttpError(409, 'That domain is already in use.');
      const current = domainFor(id);
      if (current?.dns_action || current?.dns_record_id)
        throw new HttpError(409, 'The previous DNS record is still being removed.');
      db.prepare('DELETE FROM project_domains WHERE project_id=?').run(id);
      const secret = randomBytes(32);
      const proof = createHmac('sha256', secret)
        .update(id + ':' + chosen.hostname)
        .digest('hex');
      db.prepare(
        'INSERT INTO project_domains (project_id,type,hostname,target,verification_token,ownership_value,dns_mode) VALUES (?,?,?,?,?,?,?)',
      ).run(
        id,
        chosen.type,
        chosen.hostname,
        chosen.target,
        'docksite=' + randomBytes(24).toString('hex'),
        'docksite-ownership=' + proof,
        chosen.dnsMode ?? null,
      );
      changeState(project, 'domain_chosen', actor);
      audit(actor, 'domain.chosen', 'project', id, {
        hostname: chosen.hostname,
        type: chosen.type,
      });
      return { token: issueToken(id, actor), domain: domainFor(id) };
    })
    .immediate();
}

export function withdrawProject(project, actor, state, reason) {
  changeState(project, state, actor, reason);
  db.prepare("UPDATE tools SET status='archived',featured=0,updated_at=? WHERE project_id=?").run(
    now(),
    project.id,
  );
  revokeTokens(project.id, actor);
  const domain = domainFor(project.id);
  if (!domain) return;
  const verifiedAt =
    state === 'suspended' && domain.dns_mode === 'github-pages' ? domain.verified_at : null;
  if (domain.type === 'subdomain' && (domain.dns_record_id || domain.dns_action))
    db.prepare(
      "UPDATE project_domains SET verified_at=?,dns_action='remove',retry_at=NULL,dns_retry_count=NULL WHERE id=?",
    ).run(verifiedAt, domain.id);
  else if (['archived', 'rejected'].includes(state))
    db.prepare('DELETE FROM project_domains WHERE id=?').run(domain.id);
  else db.prepare('UPDATE project_domains SET verified_at=? WHERE id=?').run(verifiedAt, domain.id);
}

export function reviewProject(id, actor, state, reason) {
  return db
    .transaction(() => {
      ensureReviewer(actor);
      if (!['rejected', 'archived', 'suspended'].includes(state))
        throw new HttpError(422, 'Unknown review action.');
      const project = requireProject(id);
      withdrawProject(project, actor, state, reason);
      return projectById(id);
    })
    .immediate();
}

export function editProject(id, actor, input, changeDomain = false) {
  return db
    .transaction(() => {
      const project = ownedProject(id, actor);
      if (project.state === 'archived') throw new HttpError(409, 'This project is archived.');
      const review = repoReview(id);
      if (
        review &&
        (input.repo_url !== project.repo_url || input.tool_url !== (review.derived_url || ''))
      )
        throw new HttpError(
          422,
          'Repository submissions use only their GitHub-derived tool address.',
        );
      const endpointChanged =
        input.tool_url !== project.tool_url || input.repo_url !== project.repo_url || changeDomain;
      if (project.state === 'suspended' && endpointChanged)
        throw new HttpError(409, 'Restore the project before changing its destination.');
      if (endpointChanged && project.state !== 'submitted') {
        withdrawProject(project, actor, 'submitted', 'Destination or domain change needs review.');
        db.prepare('UPDATE projects SET approved_tool_url=NULL WHERE id=?').run(id);
      }
      db.prepare(
        'UPDATE projects SET name=?,description=?,tagline=?,repo_url=?,tool_url=?,updated_at=? WHERE id=?',
      ).run(
        input.name,
        input.description,
        input.tagline,
        input.repo_url,
        input.tool_url,
        now(),
        id,
      );
      db.prepare(
        'UPDATE tools SET name=?,description=?,tagline=?,updated_at=? WHERE project_id=?',
      ).run(input.name, input.description, input.tagline || input.name, now(), id);
      audit(actor, 'project.edited', 'project', id, { endpointChanged });
      return projectById(id);
    })
    .immediate();
}

export function verifySelection(id, actor, snapshot, domain) {
  return db
    .transaction(() => {
      requirePublishingAvailable();
      const project = ownedProject(id, actor);
      const current = domainFor(id);
      if (
        project.state !== 'domain_chosen' ||
        !current ||
        current.ownership_value !== domain.ownership_value ||
        project.approved_tool_url !== snapshot.approved_tool_url ||
        current.dns_action === 'remove'
      )
        throw new HttpError(409, 'The domain selection changed. Open the workspace and try again.');
      db.prepare(
        'UPDATE project_domains SET verified_at=?,checked_at=?,check_error=NULL WHERE id=?',
      ).run(now(), now(), current.id);
      audit(actor, 'domain.verified', 'project', id, { hostname: current.hostname });
      return domainFor(id);
    })
    .immediate();
}

export function projectReports(id) {
  const traffic = db
    .prepare(
      `SELECT
    COUNT(CASE WHEN a.event='view' THEN 1 END) AS views,
    COUNT(CASE WHEN a.event='use' AND json_extract(a.metadata,'$.action')='directory.open' THEN 1 END) AS clicks
    FROM analytics_events a JOIN tools t ON t.id=a.tool_id WHERE t.project_id=?`,
    )
    .get(id);
  const abuse = db
    .prepare(
      'SELECT id,reason,status,created_at FROM abuse_reports WHERE project_id=? ORDER BY id DESC LIMIT 100',
    )
    .all(id);
  const domain = domainFor(id);
  return {
    ...traffic,
    abuse,
    check: domain
      ? {
          verified_at: domain.verified_at,
          checked_at: domain.checked_at,
          error: domain.check_error,
        }
      : null,
  };
}

export const reviewQueue = () =>
  db
    .prepare(
      `SELECT p.*, d.hostname, d.checked_at, d.check_error,
      (SELECT COUNT(*) FROM abuse_reports r WHERE r.project_id=p.id AND r.status IN ('open','in-review')) AS open_reports
  FROM projects p LEFT JOIN project_domains d ON d.project_id=p.id
  WHERE p.state IN ('submitted','suspended') OR d.check_error IS NOT NULL OR open_reports>0
  ORDER BY p.updated_at DESC LIMIT 100`,
    )
    .all();
