import { Router } from 'express';
import { config } from '@docksite/config';
import { rateLimit } from 'express-rate-limit';
import { requireUser } from '@docksite/auth/roles';
import { formLimit } from '@docksite/auth/rate-limit';
import { idSchema, parse, slugSchema } from '@docksite/utils/validation';
import { HttpError } from '@docksite/utils/http';
import { projectInput } from '@docksite/utils/project-input';
import { validateRepository } from '@docksite/utils/project-network';
import { recordEvent } from '@docksite/db/repositories/analytics';
import { findTool } from '@docksite/db/repositories/tools';
import {
  acceptProjectToken,
  projectReports,
  projectsFor,
  ownedProject,
  requirePublishingAvailable,
  submitProject,
} from '@docksite/db/repositories/projects';
import { reportForm, report } from '../controllers/information.js';
import { publicReview } from '@docksite/db/repositories/repo-reviews';
import {
  submitRepository,
  verifyRepository,
  renewRepositoryProof,
  resyncRepository,
} from '@docksite/utils/volunteer-review';
import { archiveOwnedProject } from '@docksite/utils/project-publishing';

const router = Router();
const ipLimit = formLimit(8);
const userLimit = formLimit(5, (req) => String(req.user.id));
const verificationLimit = formLimit(30, (req) => String(req.user.id));
const abuseLimit = formLimit(8);
const privatePage = (req, res, next) => {
  res.locals.noindex = true;
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, follow' });
  next();
};

router.get('/projects', requireUser, privatePage, (req, res) =>
  res.render('projects/index', { title: 'Projects', projects: projectsFor(req.user.id) }),
);
router.get('/projects/submit', requireUser, privatePage, (req, res) => {
  requirePublishingAvailable();
  res.render('projects/submit', { title: 'Submit a project for review' });
});
router.post('/projects/submit', requireUser, privatePage, ipLimit, userLimit, async (req, res) => {
  requirePublishingAvailable();
  if (config.PROJECT_REPO_REVIEW_ENABLED) {
    const { project, token } = await submitRepository(
      req.body,
      req.user,
      req.app.locals.repoReviewServices,
    );
    return res.render('projects/status', {
      title: 'Verify your repository',
      project,
      review: publicReview(project.id),
      token,
    });
  }
  const input = projectInput(req.body);
  await validateRepository(input.repo_url);
  submitProject(input, req.user);
  req.session.flash = 'Your project is awaiting review.';
  res.redirect('/projects');
});

router.get('/projects/:id/status', requireUser, privatePage, (req, res) => {
  const project = ownedProject(parse(idSchema, req.params.id), req.user);
  res.render('projects/status', {
    title: project.name,
    project,
    review: publicReview(project.id),
    token: null,
  });
});
router.post(
  '/projects/:id/ownership',
  requireUser,
  privatePage,
  verificationLimit,
  async (req, res) => {
    const id = parse(idSchema, req.params.id);
    await verifyRepository(id, req.user, req.app.locals.repoReviewServices);
    req.session.flash = 'Repository verified. The operator can now review your submission.';
    res.redirect('/projects/' + id + '/status');
  },
);
router.post('/projects/:id/new-proof', requireUser, privatePage, verificationLimit, (req, res) => {
  const id = parse(idSchema, req.params.id);
  const token = renewRepositoryProof(id, req.user);
  res.render('projects/status', {
    title: 'Verify your repository',
    project: ownedProject(id, req.user),
    review: publicReview(id),
    token,
  });
});
router.post(
  '/projects/:id/resync',
  requireUser,
  privatePage,
  verificationLimit,
  async (req, res) => {
    const id = parse(idSchema, req.params.id);
    await resyncRepository(id, req.user, req.body, req.app.locals.repoReviewServices);
    res.redirect('/projects/' + id + '/status');
  },
);
router.post(
  '/projects/:id/withdraw',
  requireUser,
  privatePage,
  verificationLimit,
  async (req, res) => {
    const id = parse(idSchema, req.params.id);
    await archiveOwnedProject(id, req.user, req.app.locals.repoReviewServices?.provider);
    res.redirect('/projects');
  },
);

function activeListing(req) {
  const tool = findTool(parse(slugSchema, req.params.slug));
  if (!tool?.project_id) throw new HttpError(404, 'Project not found.');
  return tool;
}

router.get('/projects/:slug/open', privatePage, (req, res) => {
  const tool = activeListing(req);
  if (req.method !== 'HEAD')
    recordEvent(tool.id, req.user?.id ?? null, 'use', { action: 'directory.open' });
  res.set('Referrer-Policy', 'no-referrer').redirect(302, tool.url);
});

function reportedProject(req, res, next) {
  res.locals.reportProject = activeListing(req);
  next();
}

router.get('/projects/:slug/report', privatePage, reportedProject, reportForm);
router.post('/projects/:slug/report', privatePage, abuseLimit, reportedProject, report);

export const projectTokenApi = Router();
projectTokenApi.get(
  '/api/projects/:id/reports',
  rateLimit({ limit: 30, windowMs: 60000 }),
  (req, res) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
    });
    const id = idSchema.safeParse(req.params.id);
    const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!id.success || !acceptProjectToken(id.data, token))
      return res
        .status(401)
        .set('WWW-Authenticate', 'Bearer')
        .json({ error: 'Project token required.' });
    res.json(projectReports(id.data));
  },
);
export default router;
