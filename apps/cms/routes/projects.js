import { Router } from 'express';
import { z } from 'zod';
import { config } from '@docksite/config';
import { requireRoles } from '@docksite/auth/roles';
import { formLimit } from '@docksite/auth/rate-limit';
import { HttpError } from '@docksite/utils/http';
import { idSchema, parse } from '@docksite/utils/validation';
import { projectInput } from '@docksite/utils/project-input';
import { githubPagesCertificateError, validateRepository } from '@docksite/utils/project-network';
import { publicReview, repoReview } from '@docksite/db/repositories/repo-reviews';
import { resyncRepository } from '@docksite/utils/volunteer-review';
import {
  archiveOwnedProject,
  reconcileProjectDns,
  restoreProject,
  verifyAndPublish,
} from '@docksite/utils/project-publishing';
import {
  approveProject,
  chooseProjectDomain,
  domainFor,
  editProject,
  listingFor,
  manageToken,
  ownedProject,
  projectReports,
  projectsFor,
  reviewProject,
  reviewQueue,
  tokenHistory,
} from '@docksite/db/repositories/projects';

const router = Router();
const writeLimit = formLimit(30, (req) => String(req.user.id));
const projectId = (req) => parse(idSchema, req.params.id);
const route = (res, id) => res.locals.basePath + '/projects' + (id ? '/' + id : '');

router.get('/projects', (req, res) =>
  res.render('projects/index', { title: 'Projects', projects: projectsFor(req.user.id) }),
);
router.get('/projects/review', requireRoles('owner'), (req, res) =>
  res.render('projects/review', { title: 'Review projects', projects: reviewQueue() }),
);
router.post('/projects/:id/review', requireRoles('owner'), writeLimit, async (req, res) => {
  const { action, reason } = parse(
    z.object({
      action: z.enum(['approved', 'rejected', 'suspended', 'archived', 'restore']),
      reason: z.string().trim().max(500).default(''),
    }),
    req.body,
  );
  const id = projectId(req);
  if (repoReview(id))
    throw new HttpError(
      409,
      'Use the signed laptop CLI or operator panel to review repository submissions.',
    );
  if (action === 'approved') approveProject(id, req.user);
  else if (action === 'restore') restoreProject(id, req.user);
  else {
    if (action === 'rejected' && !reason)
      throw new HttpError(422, 'Enter a reason for rejecting this project.');
    reviewProject(id, req.user, action, reason);
    await reconcileProjectDns(id);
  }
  req.session.flash = 'Project review saved.';
  res.redirect(route(res) + '/review');
});

router.get('/projects/:id', (req, res) => {
  const project = ownedProject(projectId(req), req.user);
  const domain = domainFor(project.id);
  res.render('projects/show', {
    title: project.name,
    project,
    review: publicReview(project.id),
    domain,
    waitingForCertificate:
      domain?.dns_mode === 'github-pages' &&
      domain.dns_action === 'publish' &&
      Boolean(domain.dns_record_id) &&
      domain.check_error === githubPagesCertificateError,
    tokens: tokenHistory(project.id),
    listing: listingFor(project.id),
    suffix: config.PROJECT_DOMAIN_SUFFIX,
    dnsMode: config.PROJECT_DNS_MODE,
  });
});
router.get('/projects/:id/reports', (req, res) => {
  const project = ownedProject(projectId(req), req.user);
  res.render('projects/reports', {
    title: 'Project reports',
    project,
    reports: projectReports(project.id),
  });
});
router.post('/projects/:id/domain', writeLimit, (req, res) => {
  const id = projectId(req);
  const { token } = chooseProjectDomain(id, req.user, req.body);
  res.render('projects/token', { title: 'Project token', token, returnUrl: route(res, id) });
});
router.post('/projects/:id/verify', writeLimit, async (req, res) => {
  const id = projectId(req);
  const project = await verifyAndPublish(id, req.user, req.app.locals.repoReviewServices);
  const domain = domainFor(id);
  if (project.state === 'live') req.session.flash = 'Project published.';
  else if (domain?.dns_mode === 'github-pages' && !domain.dns_action)
    req.session.flash = 'Pages site verified. Add your custom hostname in GitHub Pages.';
  else if (domain?.check_error !== githubPagesCertificateError)
    req.session.flash = 'DNS and HTTPS activation are pending.';
  res.redirect(route(res, id));
});
router.post('/projects/:id/edit', writeLimit, async (req, res) => {
  const id = projectId(req);
  const project = ownedProject(id, req.user);
  if (repoReview(id)) {
    await resyncRepository(id, req.user, req.body, req.app.locals.repoReviewServices);
    return res.redirect(route(res, id));
  }
  const input = projectInput(req.body);
  if (input.repo_url !== project.repo_url) await validateRepository(input.repo_url);
  editProject(id, req.user, input, req.body.change_domain === 'on');
  await reconcileProjectDns(id);
  req.session.flash = 'Project saved.';
  res.redirect(route(res, id));
});
router.post('/projects/:id/archive', writeLimit, async (req, res) => {
  await archiveOwnedProject(projectId(req), req.user);
  req.session.flash = 'Project archived.';
  res.redirect(route(res));
});
router.post('/projects/:id/token', writeLimit, (req, res) => {
  const id = projectId(req);
  const action = parse(z.enum(['rotate', 'revoke']), req.body.action);
  const token = manageToken(id, req.user, action === 'rotate');
  if (token)
    return res.render('projects/token', {
      title: 'Project token',
      token,
      returnUrl: route(res, id),
    });
  req.session.flash = 'Project token revoked.';
  res.redirect(route(res, id));
});
export default router;
