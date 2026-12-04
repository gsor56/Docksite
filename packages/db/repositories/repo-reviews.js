import { db, now } from '../index.js';
import {
  audit,
  ensureReviewer,
  projectById,
  requirePublishingAvailable,
  reservedProjectLabel,
} from './projects.js';
import { githubRepository } from '@docksite/utils/project-input';
import { HttpError } from '@docksite/utils/http';
import { nameAdvice, nameSkeleton } from '@docksite/utils/github-review';

export const reviewInstalled = () =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name='project_repo_reviews'").get());
export const repoReview = (id) =>
  reviewInstalled()
    ? db.prepare('SELECT * FROM project_repo_reviews WHERE project_id=?').get(id)
    : null;
export const publicReview = (id) => {
  const entry = repoReview(id);
  if (!entry) return null;
  const { proof_hash, ...safe } = entry;
  void proof_hash;
  return { ...safe, report: entry.report_json ? JSON.parse(entry.report_json) : null };
};

export function reviewState(id, state, actor, reason = null) {
  const current = repoReview(id);
  if (!current || current.state === state) return;
  if (
    !db
      .prepare('SELECT 1 FROM project_review_transitions WHERE from_state=? AND to_state=?')
      .get(current.state, state)
  )
    throw new HttpError(409, 'This review action is unavailable in the current state.');
  db.prepare(
    'UPDATE project_repo_reviews SET state=?,reason=?,version=version+1,activation_authorized_at=NULL WHERE project_id=?',
  ).run(state, reason, id);
  audit(actor, 'review.' + state, 'project', id, { from: current.state });
}

export function assertRepositoryAllowed(address, excludingId = 0) {
  const canonical = githubRepository(address);
  const key = new URL(canonical).pathname.slice(1).toLowerCase();
  if (
    db
      .prepare('SELECT 1 FROM project_repo_blocklist WHERE entry IN (?,?)')
      .get(key, key.split('/')[0])
  )
    throw new HttpError(422, 'This repository or owner is not accepting submissions.');
  if (
    db
      .prepare('SELECT 1 FROM project_repo_reviews WHERE repo_key=? AND project_id<>?')
      .get(key, excludingId)
  )
    throw new HttpError(409, 'This repository already has a project. Update that project instead.');
  if (
    db
      .prepare("SELECT 1 FROM projects WHERE lower(rtrim(repo_url,'/'))=? AND id<>?")
      .get(canonical.toLowerCase(), excludingId)
  )
    throw new HttpError(409, 'This repository already has a project.');
  return key;
}

export function blockRepository(entry, reason, actor, remove = false) {
  ensureReviewer(actor);
  if (typeof entry !== 'string' || !/^[a-z0-9-]+(?:\/[a-z0-9_.-]+)?$/i.test(entry) || !reason)
    throw new HttpError(422, 'Enter an owner or owner/repo and a reason.');
  if (remove) db.prepare('DELETE FROM project_repo_blocklist WHERE entry=?').run(entry);
  else
    db.prepare(
      'INSERT INTO project_repo_blocklist VALUES (?,?,?) ON CONFLICT(entry) DO UPDATE SET reason=excluded.reason',
    ).run(entry.toLowerCase(), reason, now());
  audit(actor, remove ? 'repository.unblocked' : 'repository.blocked', 'admin', null, {
    entry: entry.toLowerCase(),
    reason,
  });
}

export function saveReviewFacts(id, snapshot, facts, report, actor, { repin = false } = {}) {
  return db
    .transaction(() => {
      const current = repoReview(id);
      if (
        !current ||
        current.version !== snapshot.version ||
        projectById(id)?.repo_url !== snapshot.repo_url
      )
        throw new HttpError(409, 'The project changed during checks. Run them again.');
      const changed =
        current.approved_commit && facts.pinnedCommit
          ? current.approved_commit !== facts.pinnedCommit
          : Boolean(current.repo_changed);
      db.prepare(
        `UPDATE project_repo_reviews SET pinned_commit=CASE WHEN ? OR pinned_commit IS NULL THEN ? ELSE pinned_commit END,current_commit=?,
      derived_url=?,owner_created_at=?,report_json=?,checked_at=?,repo_changed=?,version=version+1,
      activation_authorized_at=CASE WHEN ? OR derived_url IS NOT ? THEN NULL ELSE activation_authorized_at END WHERE project_id=?`,
      ).run(
        repin ? 1 : 0,
        facts.pinnedCommit,
        facts.pinnedCommit,
        facts.derivedUrl,
        facts.ownerCreatedAt,
        JSON.stringify(report),
        report.checkedAt,
        changed ? 1 : 0,
        changed ? 1 : 0,
        facts.derivedUrl,
        id,
      );
      audit(actor, 'review.checks_run', 'project', id, { repo_changed: changed });
      return repoReview(id);
    })
    .immediate();
}

export function requireReviewApproval(id) {
  const entry = repoReview(id);
  if (!entry) return;
  if (!entry.verified_at || !['verified', 'in_review', 'approved'].includes(entry.state))
    throw new HttpError(409, 'Repository ownership must be verified before approval.');
  if (!entry.pinned_commit || entry.current_commit !== entry.pinned_commit)
    throw new HttpError(409, 'Run checks and pin the current repository commit before approval.');
  const report = JSON.parse(entry.report_json || '{}');
  if (!Array.isArray(report.items) || Date.now() - Date.parse(entry.checked_at) > 86400000)
    throw new HttpError(409, 'Run current repository checks before approval.');
  requirePublishingAvailable();
}

export function requireActivation(id) {
  const entry = repoReview(id);
  if (!entry) return;
  if (
    !entry.activation_authorized_at ||
    !['awaiting_final_check', 'live'].includes(entry.state) ||
    entry.repo_changed ||
    !entry.verified_at ||
    !entry.approved_commit ||
    entry.current_commit !== entry.approved_commit ||
    !entry.derived_url ||
    entry.site_viewed_url !== entry.derived_url
  )
    throw new HttpError(
      409,
      'The operator must complete the final check and activate this project.',
    );
}

export function reviewNameReserved(label) {
  const normalized = nameSkeleton(label);
  return (
    reservedProjectLabel(label) ||
    db
      .prepare('SELECT slug FROM reserved_slugs')
      .all()
      .some(({ slug }) => nameSkeleton(slug) === normalized) ||
    nameAdvice(label)
  );
}
