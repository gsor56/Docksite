import { createHash } from 'node:crypto';
import { config } from '@docksite/config';
import {
  dnsJobDomain,
  recordedDnsOrigin,
  rememberCreatedDnsRecord,
  requirePublishingAvailable,
  reservedProjectLabel,
  projectById,
} from '@docksite/db/repositories/projects';
import { repoReview, requireActivation } from '@docksite/db/repositories/repo-reviews';
import { HttpError } from './http.js';
import { allowedLabel, githubPagesOrigin } from './project-input.js';

export function mockDnsProvider(records = new Map()) {
  return {
    async ensure(domain) {
      const id = 'mock-' + domain.id;
      records.set(domain.hostname, { id, target: domain.target });
      return id;
    },
    async remove(domain) {
      records.delete(domain.hostname);
    },
  };
}

export function cloudflareDnsProvider({
  zoneId = config.CLOUDFLARE_DNS_ZONE_ID,
  token = config.CLOUDFLARE_DNS_TOKEN,
  suffix = config.PROJECT_DOMAIN_SUFFIX,
  target = config.PROJECT_DNS_TARGET,
  allowedHostname = config.PROJECT_DNS_ALLOWED_HOSTNAME,
  request = fetch,
} = {}) {
  let matchingZone;
  const unavailable = () => new HttpError(503, 'Managed DNS is temporarily unavailable.');
  const collision = () => new HttpError(409, 'Another DNS record is using this hostname.');
  const untracked = () => new HttpError(409, 'The DNS record needs operator review.');
  const validId = (id) => typeof id === 'string' && /^[0-9a-f]{32}$/i.test(id);

  async function api(path, { signal, allowMissing, ...options }) {
    if (!validId(zoneId) || !token)
      throw new HttpError(503, 'Managed DNS has not been configured.');
    let result;
    try {
      const response = await request(
        'https://api.cloudflare.com/client/v4/zones/' + zoneId + path,
        {
          ...options,
          redirect: 'error',
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
            : AbortSignal.timeout(10000),
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        },
      );
      if (allowMissing && response.status === 404) return null;
      if (!response.ok) throw unavailable();
      result = await response.json();
    } catch {
      throw unavailable();
    }
    if (!result?.success) throw unavailable();
    return result.result;
  }

  function checkedJob(job, action) {
    requirePublishingAvailable();
    const domain = dnsJobDomain(job, [action]);
    if (action === 'publish') requireActivation(domain.project_id);
    const host = domain.hostname;
    const ending = '.' + suffix;
    const label = host.endsWith(ending) ? host.slice(0, -ending.length) : '';
    if (
      !allowedLabel(label) ||
      (allowedHostname && host !== allowedHostname) ||
      label === 'www' ||
      reservedProjectLabel(label) ||
      host === config.BASE_DOMAIN ||
      host === 'www.' + config.BASE_DOMAIN ||
      host === config.LEGACY_PLATFORM_HOST
    )
      throw new HttpError(409, 'The hostname is reserved or outside the managed DNS zone.');
    if (action === 'publish' && (!config.PROJECTS_ENABLED || !domain.verified_at))
      throw new HttpError(409, 'The project must be verified before DNS can be created.');
    return domain;
  }

  async function checkZone(signal) {
    matchingZone ??= api('', { signal })
      .then((zone) => zone?.name === suffix)
      .catch((error) => {
        matchingZone = undefined;
        throw error;
      });
    if (!(await matchingZone))
      throw new HttpError(503, 'The configured DNS zone does not match the project suffix.');
  }

  async function records(host, signal) {
    const result = await api(
      '/dns_records?' + new URLSearchParams({ name: host, per_page: '100' }),
      { signal },
    );
    if (!Array.isArray(result) || result.some((record) => record?.name !== host))
      throw unavailable();
    return result;
  }

  const marker = (domain) =>
    'docksite-project:' +
    domain.project_id +
    ':' +
    createHash('sha256').update(domain.ownership_value).digest('hex').slice(0, 24);
  const matchesRecord = (record, domain) =>
    validId(record?.id) &&
    record.name === domain.hostname &&
    record.type === 'CNAME' &&
    record.content === domain.target &&
    record.proxied === false &&
    record.comment === marker(domain);

  return {
    async ensure(job) {
      const domain = checkedJob(job, 'publish');
      requireActivation(domain.project_id);
      const expectedTarget =
        domain.dns_mode === 'github-pages' && repoReview(domain.project_id)
          ? githubPagesOrigin(projectById(domain.project_id)).hostname
          : target;
      if (!expectedTarget || domain.target !== expectedTarget)
        throw new HttpError(503, 'The managed DNS target needs operator configuration.');
      const signal = AbortSignal.timeout(35000);
      await checkZone(signal);
      const existing = await records(domain.hostname, signal);
      const current = checkedJob(job, 'publish');
      if (current.dns_record_id) {
        if (
          existing.length === 1 &&
          existing[0].id === current.dns_record_id &&
          recordedDnsOrigin(current, zoneId) &&
          matchesRecord(existing[0], current)
        )
          return current.dns_record_id;
        throw untracked();
      }
      if (existing.length) throw collision();
      const record = await api('/dns_records', {
        method: 'POST',
        signal,
        body: JSON.stringify({
          type: 'CNAME',
          name: domain.hostname,
          content: expectedTarget,
          proxied: false,
          ttl: 300,
          comment: marker(domain),
        }),
      });
      if (!matchesRecord(record, current)) throw untracked();
      rememberCreatedDnsRecord(job, record.id, zoneId);
      return record.id;
    },
    async remove(job) {
      const domain = checkedJob(job, 'remove');
      const signal = AbortSignal.timeout(35000);
      await checkZone(signal);
      const id = domain.dns_record_id;
      if (!id) {
        const existing = await records(domain.hostname, signal);
        if (existing.some((record) => record.comment === marker(domain))) throw untracked();
        return;
      }
      if (!validId(id) || !recordedDnsOrigin(domain, zoneId)) throw untracked();
      const path = '/dns_records/' + id;
      const record = await api(path, { signal, allowMissing: true });
      const current = checkedJob(job, 'remove');
      if (current.dns_record_id !== id) throw untracked();
      if (record === null) {
        const existing = await records(current.hostname, signal);
        if (existing.some((entry) => entry.id === id || entry.comment === marker(current)))
          throw untracked();
        return;
      }
      if (record.id !== id || !matchesRecord(record, current)) throw untracked();
      await api(path, { method: 'DELETE', signal });
    },
  };
}

export const createDnsProvider = () =>
  config.PROJECTS_DEMO ? mockDnsProvider() : cloudflareDnsProvider();
