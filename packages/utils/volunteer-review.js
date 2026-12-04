import { randomBytes } from 'node:crypto';
import { db, now } from '@docksite/db';
import { config } from '@docksite/config';
import {
  audit,
  approveProject,
  changeState,
  domainFor,
  editProject,
  ensureReviewer,
  ownedProject,
  projectById,
  queueProjectDns,
  requirePublishingAvailable,
  reviewProject,
  submitProject,
  assertSubmissionCapacity,
  withdrawProject,
} from '@docksite/db/repositories/projects';
import {
  assertRepositoryAllowed,
  publicReview,
  repoReview,
  reviewState,
  requireReviewApproval,
  saveReviewFacts,
} from '@docksite/db/repositories/repo-reviews';
import {
  buildReviewReport,
  createGitHubClient,
  matchesRepositoryProof,
  proofDigest,
} from './github-review.js';
import { nameAdvice } from './github-review.js';
import { HttpError } from './http.js';
import { repositorySubmission } from './project-input.js';
import { publishListing, reconcileProjectDns, restoreProject } from './project-publishing.js';

const github = createGitHubClient();

export async function submitRepository(body, actor, services = {}) {
  requirePublishingAvailable();
  const input = repositorySubmission(body);
  assertSubmissionCapacity(actor);
  assertRepositoryAllowed(input.repo_url);
  const facts = await (services.github || github).inspect(input.repo_url);
  const report = await buildReviewReport(facts, {
    name: input.name,
    checkSite: services.checkSite,
  });
  const token = randomBytes(32).toString('base64url');
  return db
    .transaction(() => {
      const key = assertRepositoryAllowed(input.repo_url);
      const project = submitProject({ ...input, tool_url: facts.derivedUrl || '' }, actor);
      db.prepare(
        `INSERT INTO project_repo_reviews(project_id,repo_key,proof_hash,proof_expires_at,pinned_commit,current_commit,derived_url,owner_created_at,report_json,checked_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        project.id,
        key,
        proofDigest(token),
        new Date(Date.now() + 7 * 86400000).toISOString(),
        facts.pinnedCommit,
        facts.pinnedCommit,
        facts.derivedUrl,
        facts.ownerCreatedAt,
        JSON.stringify(report),
        report.checkedAt,
      );
      return { project, token };
    })
    .immediate();
}

export async function runRepositoryChecks(id, actor, services = {}, { repin = false, name } = {}) {
  requirePublishingAvailable();
  const project = projectById(id);
  const entry = repoReview(id);
  if (!project || !entry) throw new HttpError(404, 'Repository submission not found.');
  if (!actor.operator && project.owner_id !== actor.id) ensureReviewer(actor);
  const facts = await (services.github || github).inspect(project.repo_url, { fresh: true });
  const report = await buildReviewReport(facts, {
    name: name || project.name,
    verified: Boolean(entry.verified_at),
    checkSite: services.checkSite,
  });
  return saveReviewFacts(id, { ...entry, repo_url: project.repo_url }, facts, report, actor, {
    repin,
  });
}

export async function verifyRepository(id, actor, services = {}) {
  requirePublishingAvailable();
  const project = ownedProject(id, actor);
  const entry = repoReview(id);
  if (!entry || entry.state !== 'submitted' || !entry.proof_hash)
    throw new HttpError(409, 'This ownership check is no longer available.');
  const value = await (services.github || github).proof(project.repo_url);
  if (!matchesRepositoryProof(value, entry.proof_hash, entry.proof_expires_at))
    throw new HttpError(
      422,
      'The matching docksite-verify.txt file was not found on the default branch, or the token expired.',
    );
  db.transaction(() => {
    const current = repoReview(id);
    if (
      current.version !== entry.version ||
      current.proof_hash !== entry.proof_hash ||
      !(Date.parse(current.proof_expires_at) > Date.now())
    )
      throw new HttpError(409, 'The ownership challenge changed. Try again.');
    db.prepare(
      'UPDATE project_repo_reviews SET verified_at=?,proof_hash=NULL,proof_expires_at=NULL WHERE project_id=?',
    ).run(now(), id);
    reviewState(id, 'verified', actor);
  }).immediate();
  await runRepositoryChecks(id, actor, services, { repin: true });
  return publicReview(id);
}

export function renewRepositoryProof(id, actor) {
  ownedProject(id, actor);
  requirePublishingAvailable();
  const token = randomBytes(32).toString('base64url');
  if (repoReview(id)?.state !== 'submitted')
    throw new HttpError(409, 'A new challenge is available only before ownership is verified.');
  db.prepare(
    'UPDATE project_repo_reviews SET proof_hash=?,proof_expires_at=?,version=version+1 WHERE project_id=?',
  ).run(proofDigest(token), new Date(Date.now() + 7 * 86400000).toISOString(), id);
  audit(actor, 'review.proof_renewed', 'project', id);
  return token;
}

export async function resyncRepository(id, actor, body, services = {}) {
  const project = ownedProject(id, actor);
  const input = repositorySubmission(body, true);
  if (input.repo_url !== project.repo_url)
    throw new HttpError(
      422,
      'A project keeps its repository. Submit a separate project for a different repository.',
    );
  const before = repoReview(id);
  if (!before || ['archived', 'suspended'].includes(before.state))
    throw new HttpError(409, 'This project cannot be resubmitted now.');
  await runRepositoryChecks(id, actor, services, { repin: true, name: input.name });
  const entry = repoReview(id);
  db.transaction(() => {
    if (['declined', 'changes_requested'].includes(entry.state)) {
      reviewState(id, 'submitted', actor);
      if (project.state !== 'submitted') changeState(project, 'submitted', actor);
      db.prepare(
        'UPDATE project_repo_reviews SET verified_at=NULL,proof_hash=NULL WHERE project_id=?',
      ).run(id);
      const report = JSON.parse(entry.report_json);
      report.items = report.items.map((item) =>
        item.key === 'ownership'
          ? { ...item, status: 'fail', message: 'Verify repository ownership again before review.' }
          : item,
      );
      db.prepare('UPDATE project_repo_reviews SET report_json=? WHERE project_id=?').run(
        JSON.stringify(report),
        id,
      );
    } else if (entry.repo_changed || entry.derived_url !== project.tool_url) {
      if (entry.state !== 'in_review' && entry.state !== 'submitted')
        reviewState(id, 'in_review', actor);
      const keepDomain =
        project.state === 'domain_chosen' &&
        entry.derived_url === project.tool_url &&
        domainFor(id)?.dns_action !== 'remove';
      if (project.state !== 'submitted' && !keepDomain)
        withdrawProject(
          project,
          actor,
          'submitted',
          'Repository or destination changed. Operator review is required.',
        );
      db.prepare(
        'UPDATE project_repo_reviews SET approved_commit=NULL,activation_authorized_at=NULL WHERE project_id=?',
      ).run(id);
    }
    editProject(id, actor, { ...input, tool_url: entry.derived_url || '' });
    audit(actor, 'review.resynced', 'project', id);
  }).immediate();
  await reconcileProjectDns(id, services.provider);
  return publicReview(id);
}

export async function operatorReview(id, action, actor, reason = '', services = {}) {
  ensureReviewer(actor);
  const entry = repoReview(id);
  if (!entry) throw new HttpError(404, 'Repository submission not found.');
  if (action === 'checks') {
    await runRepositoryChecks(id, actor, services);
    return publicReview(id);
  }
  if (action === 'activate') {
    requirePublishingAvailable();
    await runRepositoryChecks(id, actor, services);
    db.transaction(() => {
      const current = repoReview(id);
      const project = projectById(id);
      const domain = domainFor(id);
      const report = JSON.parse(current.report_json || '{}');
      const viewed = db
        .prepare(
          "SELECT json_extract(details,'$.commit') AS commit_sha FROM audit_log WHERE entity_type='project' AND entity_id=? AND action='review.tool_site_viewed' ORDER BY id DESC LIMIT 1",
        )
        .get(id);
      if (
        current.state !== 'awaiting_final_check' ||
        !domain?.verified_at ||
        !current.verified_at ||
        !current.approved_commit ||
        current.current_commit !== current.approved_commit ||
        current.repo_changed ||
        !current.derived_url ||
        current.derived_url !== project.approved_tool_url ||
        !current.site_viewed_at ||
        Date.now() - Date.parse(current.site_viewed_at) > 86400000 ||
        current.site_viewed_url !== current.derived_url ||
        viewed?.commit_sha !== current.approved_commit ||
        (domain.dns_mode !== 'github-pages' &&
          !report.items?.some((item) => item.key === 'https' && item.status === 'pass'))
      )
        throw new HttpError(
          409,
          'Final activation needs current ownership, the approved commit, working HTTPS, domain proof and a Tool site viewed note from the last 24 hours.',
        );
      assertRepositoryAllowed(project.repo_url, id);
      db.prepare(
        'UPDATE project_repo_reviews SET activation_authorized_at=? WHERE project_id=?',
      ).run(now(), id);
      audit(actor, 'review.activation_authorized', 'project', id);
      if (domain.type === 'custom') publishListing(project, domain, actor);
      else queueProjectDns(domain);
    }).immediate();
    await reconcileProjectDns(id, services.provider, services.pagesChecks);
    return publicReview(id);
  }
  db.transaction(() => {
    const project = projectById(id);
    if (action === 'viewed') {
      if (!entry.derived_url)
        throw new HttpError(409, 'No derived tool address is available to view.');
      db.prepare(
        'UPDATE project_repo_reviews SET site_viewed_at=?,site_viewed_by=?,site_viewed_url=?,version=version+1 WHERE project_id=?',
      ).run(now(), actor.operator || String(actor.id), entry.derived_url, id);
      audit(actor, 'review.tool_site_viewed', 'project', id, {
        note: reason,
        commit: entry.current_commit || entry.pinned_commit,
        url: entry.derived_url,
      });
    } else if (action === 'review') reviewState(id, 'in_review', actor);
    else if (action === 'approve') {
      if (project.state === 'domain_chosen' && entry.state === 'in_review') {
        if (
          !entry.current_commit ||
          !entry.derived_url ||
          entry.derived_url !== project.approved_tool_url
        )
          throw new HttpError(
            409,
            'Run current checks; a changed destination needs a full resubmission.',
          );
        db.prepare(
          'UPDATE project_repo_reviews SET pinned_commit=current_commit,approved_commit=current_commit,repo_changed=0,version=version+1 WHERE project_id=?',
        ).run(id);
        requireReviewApproval(id);
        reviewState(id, 'approved', actor);
        reviewState(id, 'domain_requested', actor);
        if (domainFor(id)?.verified_at) reviewState(id, 'awaiting_final_check', actor);
        audit(actor, 'review.commit_reapproved', 'project', id, { commit: entry.current_commit });
      } else approveProject(id, actor);
    } else if (['decline', 'reject', 'suspend', 'remove'].includes(action)) {
      if (['decline', 'reject'].includes(action) && !reason)
        throw new HttpError(422, 'Enter the reason the volunteer should see.');
      reviewProject(
        id,
        actor,
        { decline: 'rejected', reject: 'rejected', suspend: 'suspended', remove: 'archived' }[
          action
        ],
        reason,
      );
    } else if (action === 'request-changes') {
      if (!reason) throw new HttpError(422, 'Describe the changes needed.');
      reviewState(id, 'changes_requested', actor, reason);
      if (project.state !== 'submitted') withdrawProject(project, actor, 'submitted', reason);
      db.prepare('UPDATE projects SET review_reason=? WHERE id=?').run(reason, id);
    } else if (action === 'restore') {
      restoreProject(id, actor);
      if (!domainFor(id)) reviewState(id, 'approved', actor);
    } else throw new HttpError(422, 'Unknown review action.');
  }).immediate();
  await reconcileProjectDns(id, services.provider, services.pagesChecks);
  return publicReview(id);
}

export const reviewEnabled = () => config.PROJECT_REPO_REVIEW_ENABLED;
export { nameAdvice };
