import { Router } from 'express';
import { z } from 'zod';
import { config } from '@docksite/config';
import { requireRoles } from '@docksite/auth/roles';
import { formLimit } from '@docksite/auth/rate-limit';
import { HttpError } from '@docksite/utils/http';
import { idSchema, parse } from '@docksite/utils/validation';
import { projectInput } from '@docksite/utils/project-input';
import { createProjectChecks, validateRepository } from '@docksite/utils/project-network';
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
  verifySelection,
} from '@docksite/db/repositories/projects';

const router = Router();
const checkDomain = createProjectChecks({ demo: config.PROJECTS_DEMO });
const writeLimit = formLimit(15);
const projectId = (req) => parse(idSchema, req.params.id);
const route = (res, id) => res.locals.basePath + '/projects' + (id ? '/' + id : '');

router.get('/projects', (req, res) =>
  res.render('projects/index', { title: 'Projects', projects: projectsFor(req.user.id) }),
);
router.get('/projects/review', requireRoles('owner'), (req, res) =>
  res.render('projects/review', { title: 'Review projects', projects: reviewQueue() }),
);
router.post('/projects/:id/review', requireRoles('owner'), writeLimit, (req, res) => {
  const { action, reason } = parse(
    z.object({
      action: z.enum(['approved', 'rejected', 'suspended', 'archived']),
      reason: z.string().trim().max(500).default(''),
    }),
    req.body,
  );
  const id = projectId(req);
  if (action === 'approved') approveProject(id, req.user);
  else {
    if (action === 'rejected' && !reason)
      throw new HttpError(422, 'Enter a reason for rejecting this project.');
    reviewProject(id, req.user, action, reason);
  }
  req.session.flash = 'Project review saved.';
  res.redirect(route(res) + '/review');
});

router.get('/projects/:id', (req, res) => {
  const project = ownedProject(projectId(req), req.user);
  res.render('projects/show', {
    title: project.name,
    project,
    domain: domainFor(project.id),
    tokens: tokenHistory(project.id),
    listing: listingFor(project.id),
    suffix: config.PROJECT_DOMAIN_SUFFIX,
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
  const project = ownedProject(id, req.user);
  const domain = domainFor(id);
  if (project.state !== 'domain_chosen' || !domain)
    throw new HttpError(409, 'Choose a domain before verifying it.');
  await checkDomain(project, domain);
  verifySelection(id, req.user, project, domain);
  req.session.flash = 'Domain verified.';
  res.redirect(route(res, id));
});
router.post('/projects/:id/edit', writeLimit, async (req, res) => {
  const id = projectId(req);
  const project = ownedProject(id, req.user);
  const input = projectInput(req.body);
  if (input.repo_url !== project.repo_url) await validateRepository(input.repo_url);
  editProject(id, req.user, input, req.body.change_domain === 'on');
  req.session.flash = 'Project saved.';
  res.redirect(route(res, id));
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
