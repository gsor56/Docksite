import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { endUserSession, startUserSession } from '@docksite/auth';
import { requireUser } from '@docksite/auth/roles';
import { formLimit } from '@docksite/auth/rate-limit';
import {
  activeSessions,
  currentCredentials,
  deleteAccount,
  exportAccount,
  renewAccountSession,
} from '@docksite/db/repositories/accounts';
import { projectsFor } from '@docksite/db/repositories/projects';
import { HttpError } from '@docksite/utils/http';
import { reconcileProjectDns } from '@docksite/utils/project-publishing';
import { removeStoredMedia } from '@docksite/utils/uploads';
import { loginSchema, parse, passwordSchema } from '@docksite/utils/validation';

const router = Router();
const accountWriteLimit = formLimit(6, (req) => String(req.user.id));
const currentPassword = loginSchema.shape.password;

router.use('/account', requireUser, (req, res, next) => {
  res.locals.noindex = true;
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, follow' });
  next();
});

router.get('/account', (req, res) =>
  res.render('account/index', {
    title: 'Account settings',
    sessions: activeSessions(req.user, req.sessionID),
    projects: projectsFor(req.user.id).filter(({ state }) =>
      ['domain_chosen', 'live'].includes(state),
    ),
  }),
);

router.get('/account/data', (req, res) =>
  res.attachment('docksite-account.json').json(exportAccount(req.user, req.sessionID)),
);

async function checkPassword(req, password) {
  const credentials = currentCredentials(req.user);
  if (!(await bcrypt.compare(password, credentials.password_hash)))
    throw new HttpError(401, 'The current password is incorrect.');
}

router.post('/account/password', accountWriteLimit, async (req, res) => {
  const input = parse(
    z.object({ current_password: currentPassword, new_password: passwordSchema }),
    req.body,
  );
  await checkPassword(req, input.current_password);
  const updated = renewAccountSession(req.user, await bcrypt.hash(input.new_password, 12));
  await startUserSession(req, updated);
  req.session.flash = 'Password changed. Other sessions have been signed out.';
  res.redirect(303, '/account');
});

router.post('/account/sessions', accountWriteLimit, async (req, res) => {
  const updated = renewAccountSession(req.user);
  await startUserSession(req, updated);
  req.session.flash = 'Other sessions have been signed out.';
  res.redirect(303, '/account');
});

router.post('/account/delete', accountWriteLimit, async (req, res) => {
  const input = parse(
    z.object({ current_password: currentPassword, confirmation: z.literal('DELETE') }),
    req.body,
  );
  await checkPassword(req, input.current_password);
  const { projects, uploads } = deleteAccount(req.user);
  await endUserSession(req, res, 'platform');
  for (const id of projects) await reconcileProjectDns(id);
  for (const upload of uploads) {
    try {
      await removeStoredMedia(upload);
    } catch {
      console.error('An expired account upload is queued for cleanup.');
    }
  }
  res.redirect(303, '/login');
});

export default router;
