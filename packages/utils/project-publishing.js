import { randomBytes } from 'node:crypto';
import { config } from '@docksite/config';
import { platformUrl } from '@docksite/config/urls';
import { db, now, projectsInstalled } from '@docksite/db';
import {
  audit,
  changeState,
  domainFor,
  ensureReviewer,
  listingFor,
  ownedProject,
  projectById,
  publishingPaused,
  queueProjectDns,
  requirePublishingAvailable,
  verifySelection,
  withdrawProject,
} from '@docksite/db/repositories/projects';
import { findUser } from '@docksite/db/repositories/users';
import { HttpError } from './http.js';
import { createProjectChecks } from './project-network.js';
import { createDnsProvider } from './dns-provider.js';

const dns = createDnsProvider();
const check = createProjectChecks({ demo: config.PROJECTS_DEMO });

export function publishListing(project, domain, actor) {
  if (
    project.state !== 'domain_chosen' ||
    !domain.verified_at ||
    !project.approved_tool_url ||
    project.approved_tool_url !== project.tool_url ||
    !findUser(project.owner_id)?.is_active
  )
    throw new HttpError(409, 'The project needs a current verification and an active owner.');
  const listing = listingFor(project.id);
  let subdomain = domain.hostname.split('.')[0];
  if (domain.type === 'custom') {
    subdomain = listing
      ? db.prepare('SELECT subdomain FROM tools WHERE id=?').get(listing.id).subdomain
      : project.slug;
    while (
      db
        .prepare('SELECT 1 FROM tools WHERE subdomain=? AND (project_id IS NULL OR project_id<>?)')
        .get(subdomain, project.id)
    )
      subdomain = 'project-' + randomBytes(6).toString('hex');
  }
  const destination = config.PROJECTS_DEMO
    ? platformUrl('/t/' + subdomain)
    : domain.type === 'subdomain'
      ? 'https://' + domain.hostname + '/'
      : project.approved_tool_url;
  const timestamp = now();
  const fields = [
    project.name,
    project.tagline || project.name,
    project.description,
    subdomain,
    project.approved_tool_url,
    project.approved_tool_url,
    project.repo_url,
    destination,
  ];
  if (listing) {
    db.prepare(
      `UPDATE tools SET name=?,tagline=?,description=?,subdomain=?,external_url=?,approved_url=?,repository_url=?,listed_url=?,
      status='published',published_at=COALESCE(published_at,?),updated_at=? WHERE id=?`,
    ).run(...fields, timestamp, timestamp, listing.id);
  } else {
    db.prepare(
      `INSERT INTO tools (slug,name,tagline,description,subdomain,external_url,approved_url,repository_url,listed_url,
      status,icon,owner_id,project_id,published_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'published','box',?,?,?,?,?)`,
    ).run(project.slug, ...fields, project.owner_id, project.id, timestamp, timestamp, timestamp);
  }
  changeState(project, 'live', actor);
}

function claimJob(projectId) {
  return db
    .transaction(() => {
      if (publishingPaused()) return null;
      const timestamp = Date.now();
      const entry = db
        .prepare(
          `SELECT * FROM project_domains WHERE dns_action IS NOT NULL AND project_id=?
      AND COALESCE(lease_until,0)<=? AND COALESCE(retry_at,0)<=?`,
        )
        .get(projectId, timestamp, timestamp);
      if (!entry) return null;
      entry.lease_until = timestamp + 120000;
      db.prepare('UPDATE project_domains SET lease_until=? WHERE id=?').run(
        entry.lease_until,
        entry.id,
      );
      return entry;
    })
    .immediate();
}

function finishJob(job, recordId) {
  db.transaction(() => {
    const current = domainFor(job.project_id);
    if (current?.id !== job.id || current.lease_until !== job.lease_until) return;
    const project = projectById(job.project_id);
    if (job.dns_action === 'remove') {
      audit(null, 'dns.removed', 'project', project.id, {
        hostname: job.hostname,
        record_id: current.dns_record_id,
      });
      if (['rejected', 'archived'].includes(project.state)) {
        db.prepare('DELETE FROM project_domains WHERE id=?').run(job.id);
        return;
      }
      db.prepare(
        'UPDATE project_domains SET dns_record_id=NULL,dns_action=NULL,lease_until=NULL,retry_at=NULL,check_error=NULL WHERE id=?',
      ).run(job.id);
      return;
    }
    if (!current.dns_record_id)
      audit(null, 'dns.created', 'project', project.id, {
        hostname: job.hostname,
        record_id: recordId,
      });
    if (current.dns_action === 'remove' || publishingPaused() || !config.PROJECTS_ENABLED) {
      db.prepare('UPDATE project_domains SET dns_record_id=?,lease_until=NULL WHERE id=?').run(
        recordId,
        job.id,
      );
      return;
    }
    publishListing(project, current, null);
    db.prepare(
      'UPDATE project_domains SET dns_record_id=?,dns_action=NULL,lease_until=NULL,retry_at=NULL,check_error=NULL WHERE id=?',
    ).run(recordId, job.id);
  }).immediate();
}

export async function reconcileProjectDns(projectId, provider = dns) {
  for (let operation = 0; operation < 2; operation++) {
    const job = claimJob(projectId);
    if (!job) return;
    try {
      let recordId = null;
      if (job.dns_action === 'publish') recordId = await provider.ensure(job);
      else await provider.remove(job);
      finishJob(job, recordId);
    } catch (error) {
      const message =
        error instanceof HttpError ? error.message : 'The DNS change could not be completed.';
      db.transaction(() => {
        const result = db
          .prepare(
            'UPDATE project_domains SET lease_until=NULL,retry_at=?,check_error=? WHERE id=? AND lease_until=?',
          )
          .run(Date.now() + 30000, message, job.id, job.lease_until);
        if (result.changes) audit(null, 'dns.retry', 'project', projectId);
      }).immediate();
      return;
    }
  }
}

export async function verifyAndPublish(id, actor, { verify = check, provider = dns } = {}) {
  requirePublishingAvailable();
  const project = ownedProject(id, actor);
  if (project.state === 'live') return project;
  const domain = domainFor(id);
  if (project.state !== 'domain_chosen' || !domain)
    throw new HttpError(409, 'Choose a domain before verifying it.');
  await verify(project, domain);
  db.transaction(() => {
    const verified = verifySelection(id, actor, project, domain);
    if (verified.type === 'custom') publishListing(projectById(id), verified, actor);
    else queueProjectDns(verified);
  }).immediate();
  await reconcileProjectDns(id, provider);
  return projectById(id);
}

export function restoreProject(id, actor) {
  return db
    .transaction(() => {
      ensureReviewer(actor);
      requirePublishingAvailable();
      const project = projectById(id);
      if (!project) throw new HttpError(404, 'Project not found.');
      if (project.state !== 'suspended' || !findUser(project.owner_id)?.is_active)
        throw new HttpError(409, 'Only a suspended project with an active owner can be restored.');
      const domain = domainFor(id);
      if (domain?.dns_action || domain?.dns_record_id)
        throw new HttpError(409, 'DNS cleanup is still pending.');
      changeState(project, domain ? 'domain_chosen' : 'approved', actor);
      return projectById(id);
    })
    .immediate();
}

export async function archiveOwnedProject(id, actor, provider = dns) {
  db.transaction(() =>
    withdrawProject(ownedProject(id, actor), actor, 'archived', null),
  ).immediate();
  await reconcileProjectDns(id, provider);
}

export async function checkLiveProject(id, verify = check) {
  if (publishingPaused()) return;
  const project = projectById(id);
  const domain = domainFor(id);
  if (project?.state !== 'live' || !domain) return;
  let error = null;
  try {
    await verify(project, domain);
  } catch (failure) {
    error =
      failure instanceof HttpError ? failure.message : 'The HTTPS tool could not be verified.';
  }
  db.transaction(() => {
    const current = domainFor(id);
    if (projectById(id)?.state !== 'live' || current?.ownership_value !== domain.ownership_value)
      return;
    db.prepare('UPDATE project_domains SET checked_at=?,check_error=? WHERE id=?').run(
      now(),
      error,
      domain.id,
    );
    if (error !== current.check_error)
      audit(null, error ? 'domain.check_failed' : 'domain.check_recovered', 'project', id);
  }).immediate();
}

export function startProjectWorker() {
  if (!projectsInstalled()) return;
  let busy = false;
  async function run() {
    if (busy || publishingPaused()) return;
    busy = true;
    try {
      const timestamp = Date.now();
      const jobs = db
        .prepare(
          `SELECT project_id FROM project_domains WHERE ${config.PROJECTS_ENABLED ? 'dns_action IS NOT NULL' : "dns_action='remove'"}
        AND COALESCE(lease_until,0)<=? AND COALESCE(retry_at,0)<=? ORDER BY id LIMIT 30`,
        )
        .all(timestamp, timestamp);
      for (const { project_id } of jobs) await reconcileProjectDns(project_id);
      if (!config.PROJECTS_ENABLED) return;
      const due = new Date(timestamp - config.PROJECT_CHECK_INTERVAL_SECONDS * 1000).toISOString();
      const live = db
        .prepare(
          `SELECT d.project_id FROM project_domains d JOIN projects p ON p.id=d.project_id
        WHERE p.state='live' AND (d.checked_at IS NULL OR d.checked_at<=?) ORDER BY d.checked_at LIMIT 30`,
        )
        .all(due);
      for (const { project_id } of live) await checkLiveProject(project_id);
    } catch {
      console.error('Project DNS and health checks could not finish.');
    } finally {
      busy = false;
    }
  }
  void run();
  const timer = setInterval(run, Math.min(30, config.PROJECT_CHECK_INTERVAL_SECONDS) * 1000);
  timer.unref();
}
