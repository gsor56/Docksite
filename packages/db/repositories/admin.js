import { db } from '../index.js';
import { HttpError } from '@docksite/utils/http';
import { projectStates } from '@docksite/utils/admin-protocol';
import { audit, publishingPaused } from './projects.js';
import { publicReview, reviewInstalled } from './repo-reviews.js';

const reviewFilter = `(p.state IN ('submitted','suspended') OR d.check_error IS NOT NULL OR EXISTS (
  SELECT 1 FROM abuse_reports r WHERE r.project_id=p.id AND r.status IN ('open','in-review'))) `;
const projectFields = `p.id,p.name,p.slug,p.description,p.repo_url,p.tool_url,p.approved_tool_url,p.state,p.review_reason,
  p.created_at,p.updated_at,u.username AS owner,d.hostname,d.verified_at,d.checked_at,d.check_error,d.dns_action,
  (SELECT COUNT(*) FROM abuse_reports r WHERE r.project_id=p.id AND r.status IN ('open','in-review')) AS open_reports`;
const projectSource =
  'projects p JOIN users u ON u.id=p.owner_id LEFT JOIN project_domains d ON d.project_id=p.id';
export const adminPageSize = 30;
const effectiveState = () =>
  reviewInstalled()
    ? 'COALESCE((SELECT state FROM project_repo_reviews v WHERE v.project_id=p.id),p.state)'
    : 'p.state';
const attention = () =>
  reviewInstalled()
    ? '(' +
      reviewFilter +
      " OR EXISTS (SELECT 1 FROM project_repo_reviews v WHERE v.project_id=p.id AND (v.repo_changed=1 OR v.state IN ('verified','in_review','awaiting_final_check') OR EXISTS (SELECT 1 FROM json_each(v.report_json,'$.items') j WHERE json_extract(j.value,'$.status')='fail'))))"
    : reviewFilter;
const fields = () =>
  projectFields.replace('p.state,', 'p.state AS legacy_state,' + effectiveState() + ' AS state,');

export function consumeAdminNonce({ nonce, expiresAt }) {
  return db
    .transaction(() => {
      db.prepare('DELETE FROM admin_api_nonces WHERE expires_at<?').run(
        Math.floor(Date.now() / 1000),
      );
      return (
        db
          .prepare('INSERT OR IGNORE INTO admin_api_nonces (nonce,expires_at) VALUES (?,?)')
          .run(nonce, expiresAt).changes === 1
      );
    })
    .immediate();
}

export function adminDashboard() {
  const projects = db
    .prepare(
      'SELECT ' +
        effectiveState() +
        ' AS state,COUNT(*) AS total FROM projects p GROUP BY ' +
        effectiveState(),
    )
    .all();
  const states = Object.fromEntries(projectStates.map((state) => [state, 0]));
  for (const { state, total } of projects) states[state] = total;
  const reports = db
    .prepare('SELECT status,COUNT(*) AS total FROM abuse_reports GROUP BY status ORDER BY status')
    .all();
  const queue = db
    .prepare(`SELECT COUNT(*) AS total FROM ${projectSource} WHERE ${attention()}`)
    .get().total;
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const weekly = db
    .prepare(
      `SELECT
        COUNT(CASE WHEN action='project.submitted' THEN 1 END) AS submitted,
        COUNT(CASE WHEN action='project.approved' THEN 1 END) AS approved,
        COUNT(CASE WHEN action='domain.check_failed' THEN 1 END) AS check_failures
      FROM audit_log WHERE created_at>=?`,
    )
    .get(since);
  weekly.reports = db
    .prepare('SELECT COUNT(*) AS total FROM abuse_reports WHERE created_at>=?')
    .get(since).total;
  return { states, queue, reports, weekly, publishingPaused: publishingPaused() };
}

export function adminProjects({ search, state, review, page, approved = false }) {
  const conditions = [];
  const params = [];
  if (search) {
    const contains = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    conditions.push(
      "(p.name LIKE ? ESCAPE '\\' OR p.slug LIKE ? ESCAPE '\\' OR d.hostname LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\')",
    );
    params.push(contains, contains, contains, contains);
  }
  if (state) {
    if (state === 'awaiting_review')
      conditions.push(effectiveState() + " IN ('submitted','verified','in_review')");
    else {
      conditions.push(effectiveState() + '=?');
      params.push(state);
    }
  }
  if (approved) conditions.push("p.state IN ('approved','domain_chosen','live')");
  if (review) conditions.push(attention());
  const from = `FROM ${projectSource} ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''}`;
  const total = db.prepare('SELECT COUNT(*) AS total ' + from).get(...params).total;
  const projects = db
    .prepare(`SELECT ${fields()} ${from} ORDER BY p.id DESC LIMIT ? OFFSET ?`)
    .all(...params, adminPageSize, (page - 1) * adminPageSize);
  return { projects, total, page, limit: adminPageSize };
}

export const adminRequests = (page) => ({
  waiting: adminProjects({ state: 'awaiting_review', page }),
  approved: adminProjects({ approved: true, page }),
});

export function adminProject(id) {
  const project = db.prepare(`SELECT ${fields()} FROM ${projectSource} WHERE p.id=?`).get(id);
  if (!project) throw new HttpError(404, 'Project not found.');
  return { ...project, review: publicReview(id) };
}

export function adminUsers(page) {
  const total = db
    .prepare('SELECT COUNT(*) AS total FROM users WHERE deleted_at IS NULL')
    .get().total;
  const users = db
    .prepare(
      'SELECT id,username,email,role,is_active,created_at FROM users WHERE deleted_at IS NULL ORDER BY id DESC LIMIT ? OFFSET ?',
    )
    .all(adminPageSize, (page - 1) * adminPageSize);
  return { users, total, page, limit: adminPageSize };
}

export function adminAudit(projectId, before) {
  return db
    .prepare(
      `SELECT id,actor_id,operator,action,entity_type,entity_id,details,created_at FROM audit_log
    WHERE (? IS NULL OR (entity_type='project' AND entity_id=?)) AND (? IS NULL OR id<?)
    ORDER BY id DESC LIMIT 100`,
    )
    .all(projectId, projectId, before, before);
}

export function withAdminAudit(actor, action, entity, id, operation) {
  return db
    .transaction(() => {
      const result = operation();
      audit(actor, 'admin.' + action, entity, id);
      return result;
    })
    .immediate();
}
