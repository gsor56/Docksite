import { config } from '@docksite/config';
import { platformUrl } from '@docksite/config/urls';
import { toolBySubdomain } from '@docksite/db/repositories/tools';

function requestHost(req) {
  const header = req.get('host');
  if (!header || !/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(header)) return null;
  try {
    return new URL(`http://${header}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function redirectLegacyPlatform(req, res, next) {
  if (requestHost(req) !== config.LEGACY_PLATFORM_HOST) return next();
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).set('Allow', 'GET, HEAD').end();
  const path = req.originalUrl.startsWith('/') ? req.originalUrl : '/';
  return res.redirect(302, platformUrl(path));
}

export function subdomainRouting(cms, shortener) {
  return (req, res, next) => {
    const host = requestHost(req);
    if (!host) return res.status(400).send('Invalid Host header.');
    if (host === config.BASE_DOMAIN || host === `www.${config.BASE_DOMAIN}`) return next();
    const suffix = `.${config.BASE_DOMAIN}`;
    if (!host.endsWith(suffix)) {
      req.unknownSubdomain = true;
      return next();
    }
    const subdomain = host.slice(0, -suffix.length);
    if (subdomain === 'cms') {
      req.gatewaySubdomain = subdomain;
      return cms(req, res, next);
    }
    const tool = toolBySubdomain(subdomain);
    if (tool?.module_key === 'link-shortener') {
      req.gatewaySubdomain = subdomain;
      return shortener(req, res, next);
    }
    if (tool?.external_url && !tool.project_id) return res.redirect(302, tool.external_url);
    req.unknownSubdomain = true;
    next();
  };
}
