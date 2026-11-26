import { randomBytes } from 'node:crypto';
import { accountsInstalled, db, now, projectsInstalled } from '../index.js';
import { audit, projectsFor, revokeTokens, tokenHistory, withdrawProject } from './projects.js';
import { findUser, preventLastOwnerRemoval, updateUser } from './users.js';
import { HttpError } from '@docksite/utils/http';

const sessionOwner = "json_extract(data, '$.userId')";
const sessionVersion = "COALESCE(json_extract(data, '$.sessionVersion'), 0)";

export function activeSessions(user, currentId) {
  return db
    .prepare(
      `SELECT app, created_at, updated_at, expires_at, (app='public' AND sid=?) AS current
    FROM sessions WHERE ${sessionOwner}=? AND ${sessionVersion}=? AND expires_at>? ORDER BY updated_at DESC`,
    )
    .all(currentId, user.id, user.session_version ?? 0, Date.now());
}

function clearSessions(id) {
  db.prepare(`DELETE FROM sessions WHERE ${sessionOwner}=?`).run(id);
}

export function currentCredentials(user) {
  const row = db
    .prepare('SELECT * FROM users WHERE id=? AND is_active=1 AND deleted_at IS NULL')
    .get(user.id);
  if (!row || (row.session_version ?? 0) !== (user.session_version ?? 0))
    throw new HttpError(401, 'Sign in again to manage this account.');
  return row;
}

function invalidateSessions(id) {
  db.prepare(
    'UPDATE users SET session_version=COALESCE(session_version,0)+1,updated_at=? WHERE id=?',
  ).run(now(), id);
  clearSessions(id);
}

export function renewAccountSession(user, newHash) {
  return db
    .transaction(() => {
      currentCredentials(user);
      if (newHash) db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(newHash, user.id);
      invalidateSessions(user.id);
      audit(
        user,
        newHash ? 'account.password_changed' : 'account.sessions_revoked',
        'user',
        user.id,
      );
      return findUser(user.id);
    })
    .immediate();
}

export function exportAccount(user, currentId) {
  return db.transaction(() => {
    const { id, username, email, role, created_at, updated_at } = currentCredentials(user);
    return {
      profile: { id, username, email, role, created_at, updated_at },
      sessions: activeSessions(user, currentId),
      projects: projectsFor(id).map((project) => ({
        ...project,
        domains: db
          .prepare(
            'SELECT type,hostname,verified_at,checked_at,check_error FROM project_domains WHERE project_id=?',
          )
          .all(project.id),
        tokens: tokenHistory(project.id),
      })),
      listings: db
        .prepare(
          'SELECT slug,name,tagline,description,subdomain,status,external_url,repository_url,created_at,updated_at FROM tools WHERE owner_id=?',
        )
        .all(id),
      submissions: db
        .prepare(
          'SELECT title,idea,project_url,repository_url,status,review_note,created_at,updated_at FROM tool_submissions WHERE submitted_by=?',
        )
        .all(id),
      short_links: db
        .prepare(
          'SELECT code,destination_url,expires_at,click_limit,click_count,is_active,deleted_at,created_at,updated_at FROM short_links WHERE user_id=?',
        )
        .all(id),
      uploads: db
        .prepare(
          'SELECT original_name,mime_type,size,expires_at,created_at FROM media WHERE owner_id=?',
        )
        .all(id),
    };
  })();
}

export function deleteAccount(user) {
  return db
    .transaction(() => {
      const row = currentCredentials(user);
      preventLastOwnerRemoval(row);
      const identity = 'deleted-' + randomBytes(16).toString('hex');
      const timestamp = now();
      const projects = projectsFor(row.id);
      for (const project of projects) {
        if (project.state !== 'archived') withdrawProject(project, user, 'archived', null);
      }
      db.prepare(
        `UPDATE projects SET name='Archived project',description='',tagline=NULL,repo_url='',tool_url='',
      approved_tool_url=NULL,review_reason=NULL,updated_at=? WHERE owner_id=?`,
      ).run(timestamp, row.id);
      db.prepare(
        `UPDATE tools SET status='archived',featured=0,name='Archived listing',tagline='',description='',
      external_url=NULL,approved_url=NULL,repository_url=NULL,listed_url=NULL,updated_at=?
      WHERE owner_id=? AND module_key IS NULL`,
      ).run(timestamp, row.id);
      db.prepare('UPDATE tools SET owner_id=NULL WHERE owner_id=? AND module_key IS NOT NULL').run(
        row.id,
      );
      db.prepare(
        'DELETE FROM short_link_clicks WHERE short_link_id IN (SELECT id FROM short_links WHERE user_id=?)',
      ).run(row.id);
      db.prepare(
        'UPDATE short_link_clicks SET user_id=NULL,ip_hash=NULL,user_agent=NULL,referrer=NULL WHERE user_id=?',
      ).run(row.id);
      db.prepare(
        `UPDATE short_links SET destination_url='',password_hash=NULL,expires_at=NULL,click_limit=NULL,
      is_active=0,deleted_at=COALESCE(deleted_at,?),updated_at=? WHERE user_id=?`,
      ).run(timestamp, timestamp, row.id);
      db.prepare('UPDATE analytics_events SET user_id=NULL WHERE user_id=?').run(row.id);
      db.prepare(
        'DELETE FROM email_outbox WHERE submission_id IN (SELECT id FROM tool_submissions WHERE submitted_by=?) OR recipient=? COLLATE NOCASE',
      ).run(row.id, row.email);
      db.prepare(
        `UPDATE tool_submissions SET title='Archived submission',idea='',status='rejected',project_url=NULL,
      repository_url=NULL,review_note=NULL,updated_at=? WHERE submitted_by=?`,
      ).run(timestamp, row.id);
      db.prepare(
        'UPDATE abuse_reports SET reporter_email=NULL WHERE reporter_email=? COLLATE NOCASE',
      ).run(row.email);
      db.prepare('UPDATE releases SET created_by=NULL WHERE created_by=?').run(row.id);
      db.prepare('UPDATE settings SET updated_by=NULL WHERE updated_by=?').run(row.id);
      db.prepare(
        "UPDATE media SET expires_at=?,original_name='Removed upload' WHERE owner_id=?",
      ).run(timestamp, row.id);
      db.prepare(
        `UPDATE users SET username=?,email=?,password_hash='',role='user',is_active=0,developer_approved_at=NULL,
      deleted_at=?,updated_at=? WHERE id=?`,
      ).run(identity, identity + '@deleted.invalid', timestamp, timestamp, row.id);
      invalidateSessions(row.id);
      audit(user, 'account.deleted', 'user', row.id);
      return {
        projects: projects.map(({ id }) => id),
        uploads: db.prepare('SELECT id,stored_path FROM media WHERE owner_id=?').all(row.id),
      };
    })
    .immediate();
}

export function updateAccountAccess(actor, id, role, active) {
  return db
    .transaction(() => {
      updateUser(actor, id, role, active);
      if (active) return [];
      if (accountsInstalled()) invalidateSessions(id);
      else clearSessions(id);
      if (!projectsInstalled()) return [];
      for (const project of projectsFor(id)) {
        if (['approved', 'domain_chosen', 'live'].includes(project.state))
          withdrawProject(project, actor, 'suspended', 'Developer account disabled.');
        else revokeTokens(project.id, actor);
      }
      audit(actor, 'account.disabled', 'user', id);
      return db
        .prepare(
          `SELECT d.project_id FROM project_domains d JOIN projects p ON p.id=d.project_id
      WHERE p.owner_id=? AND d.dns_action='remove'`,
        )
        .all(id)
        .map(({ project_id }) => project_id);
    })
    .immediate();
}
