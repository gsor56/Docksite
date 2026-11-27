import { config } from '@docksite/config';
import { db } from '@docksite/db';

export function projectDomainGateway(req, res, next) {
  const host = req
    .get('host')
    ?.replace(/:\d{1,5}$/, '')
    .toLowerCase();
  if (!host?.endsWith('.' + config.PROJECT_DOMAIN_SUFFIX)) return next();
  const domain = db
    .prepare(
      `SELECT d.dns_record_id,p.approved_tool_url,p.state,u.is_active
    FROM project_domains d JOIN projects p ON p.id=d.project_id JOIN users u ON u.id=p.owner_id
    WHERE d.type='subdomain' AND d.dns_mode IS NULL AND d.hostname=?`,
    )
    .get(host);
  if (!domain) return next();
  res.set({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  if (domain.state !== 'live' || !domain.dns_record_id || !domain.is_active)
    return res.status(404).send('Tool unavailable.');
  if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).set('Allow', 'GET, HEAD').end();
  res.redirect(302, domain.approved_tool_url);
}
