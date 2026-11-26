import session from 'express-session';
import { config } from '@docksite/config';
import { findUser } from '@docksite/db/repositories/users';
import { SQLiteSessionStore } from './session-store.js';

export function authentication(scope) {
  const cms = scope === 'cms';
  const sharedDomain =
    config.NODE_ENV === 'production' && config.URL_MODE === 'subdomain' && !cms
      ? `.${config.BASE_DOMAIN}`
      : undefined;
  return [
    session({
      name: cms ? 'docksite.cms.sid' : 'docksite.sid',
      secret: cms ? config.CMS_SESSION_SECRET : config.SESSION_SECRET,
      store: new SQLiteSessionStore(cms ? 'cms' : 'public'),
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: config.URL_SCHEME === 'https',
        sameSite: 'lax',
        maxAge: config.SESSION_TTL_SECONDS * 1000,
        path: '/',
        domain: sharedDomain,
      },
    }),
    (req, res, next) => {
      req.user = req.session.userId ? findUser(req.session.userId) : null;
      if (
        req.session.userId &&
        (!req.user?.is_active ||
          (req.user.session_version ?? 0) !== (req.session.sessionVersion ?? 0))
      ) {
        delete req.session.userId;
        delete req.session.sessionVersion;
        delete req.session.linkUnlocks;
        req.user = null;
      }
      res.locals.user = req.user;
      res.locals.flash = req.session.flash || null;
      delete req.session.flash;
      next();
    },
  ];
}
export const saveSession = (req) =>
  new Promise((resolve, reject) =>
    req.session.save((error) => (error ? reject(error) : resolve())),
  );
export const regenerateSession = (req) =>
  new Promise((resolve, reject) =>
    req.session.regenerate((error) => (error ? reject(error) : resolve())),
  );

export async function startUserSession(req, user) {
  await regenerateSession(req);
  req.session.userId = user.id;
  if (user.session_version) req.session.sessionVersion = user.session_version;
  await saveSession(req);
}

export async function endUserSession(req, res, scope) {
  await new Promise((resolve, reject) =>
    req.session.destroy((error) => (error ? reject(error) : resolve())),
  );
  res.clearCookie(scope === 'cms' ? 'docksite.cms.sid' : 'docksite.sid', {
    path: '/',
    domain:
      config.NODE_ENV === 'production' && config.URL_MODE === 'subdomain' && scope !== 'cms'
        ? `.${config.BASE_DOMAIN}`
        : undefined,
  });
}
