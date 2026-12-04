import express from 'express';
import { config } from '@docksite/config';
import { configureApp, finishApp } from '@docksite/ui';
import { createCmsApp } from '../cms/app.js';
import { createLinkApp } from '../tools/link-shortener/app.js';
import { toolBySubdomain } from '@docksite/db/repositories/tools';
import { redirectLegacyPlatform, subdomainRouting } from './middleware/subdomains.js';
import auth from './routes/auth.js';
import pages from './routes/pages.js';
import tools from './routes/tools.js';
import api from './routes/api.js';
import seo from './routes/seo.js';
import information from './routes/information.js';
import projects, { projectTokenApi } from './routes/projects.js';
import account from './routes/account.js';
import { projectDomainGateway } from './middleware/project-domains.js';
import { createAdminApi } from './routes/admin-api.js';

export function createPlatformApp({ localGateway = true, repoReviewServices } = {}) {
  const app = express();
  app.locals.repoReviewServices = repoReviewServices;
  app.disable('x-powered-by');
  app.set('json spaces', 2);
  app.set('trust proxy', config.TRUST_PROXY);
  if (config.LEGACY_PLATFORM_HOST) app.use(redirectLegacyPlatform);
  if (config.PROJECTS_ENABLED) app.use(projectTokenApi);
  if (config.PROJECTS_ENABLED && !config.PROJECTS_DEMO) app.use(projectDomainGateway);
  if (config.ADMIN_API_ENABLED && !config.ADMIN_API_PORT)
    app.use(config.ADMIN_API_PREFIX, createAdminApi());
  if (localGateway) {
    const cms = createCmsApp({ repoReviewServices });
    const shortener = createLinkApp();
    app.use(subdomainRouting(cms, shortener));
    app.use('/cms', cms);
    app.use('/t/:subdomain', (req, res, next) => {
      const tool = toolBySubdomain(req.params.subdomain);
      if (tool?.module_key === 'link-shortener') return shortener(req, res, next);
      if (tool?.external_url && (!tool.project_id || config.PROJECTS_DEMO)) {
        if (tool.project_id)
          res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        return res.redirect(302, tool.external_url);
      }
      req.unknownSubdomain = true;
      next();
    });
  }
  configureApp(app, 'platform', new URL('./', import.meta.url));
  app.use((req, res, next) =>
    req.unknownSubdomain
      ? res
          .status(404)
          .render('errors/404', { title: 'Tool not found', error: 'This tool is unavailable.' })
      : next(),
  );
  if (config.PROJECTS_ENABLED) app.use(projects, account);
  app.use(auth, pages, tools, api, seo, information);
  finishApp(app);
  return app;
}
