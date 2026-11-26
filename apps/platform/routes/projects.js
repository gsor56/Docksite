import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireUser } from '@docksite/auth/roles';
import { formLimit } from '@docksite/auth/rate-limit';
import { idSchema } from '@docksite/utils/validation';
import { projectInput } from '@docksite/utils/project-input';
import { validateRepository } from '@docksite/utils/project-network';
import {
  acceptProjectToken,
  projectReports,
  projectsFor,
  submitProject,
} from '@docksite/db/repositories/projects';

const router = Router();
const ipLimit = formLimit(8);
const userLimit = formLimit(5, (req) => String(req.user.id));
const privatePage = (req, res, next) => {
  res.locals.noindex = true;
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, follow' });
  next();
};

router.get('/projects', requireUser, privatePage, (req, res) =>
  res.render('projects/index', { title: 'Projects', projects: projectsFor(req.user.id) }),
);
router.get('/projects/submit', requireUser, privatePage, (req, res) =>
  res.render('projects/submit', { title: 'Submit a project for review' }),
);
router.post('/projects/submit', requireUser, privatePage, ipLimit, userLimit, async (req, res) => {
  const input = projectInput(req.body);
  await validateRepository(input.repo_url);
  submitProject(input, req.user);
  req.session.flash = 'Your project is awaiting review.';
  res.redirect('/projects');
});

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
