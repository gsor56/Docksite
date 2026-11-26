import { createHash } from 'node:crypto';
import { config } from '@docksite/config';
import { HttpError } from './http.js';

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
  request = fetch,
} = {}) {
  let matchingZone;
  const unavailable = () => new HttpError(503, 'Managed DNS is temporarily unavailable.');

  async function api(path = '', { signal, ...options } = {}) {
    if (!zoneId || !token) throw new HttpError(503, 'Managed DNS has not been configured.');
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
      if (!response.ok) throw unavailable();
      result = await response.json();
    } catch {
      throw unavailable();
    }
    if (!result?.success) throw unavailable();
    return result.result;
  }

  async function records(domain, signal) {
    const host = domain.hostname.toLowerCase();
    if (
      domain.type !== 'subdomain' ||
      !host.endsWith('.' + suffix) ||
      host.slice(0, -(suffix.length + 1)).includes('.')
    )
      throw new HttpError(409, 'The domain is outside the managed DNS zone.');
    matchingZone ??= api()
      .then((zone) => zone.name.toLowerCase() === suffix)
      .catch((error) => {
        matchingZone = undefined;
        throw error;
      });
    if (!(await matchingZone))
      throw new HttpError(503, 'The configured DNS zone does not match the project suffix.');
    const result = await api(
      '/dns_records?' + new URLSearchParams({ name: host, per_page: '100' }),
      { signal },
    );
    return result.filter((record) => record.name?.toLowerCase() === host);
  }

  const marker = (domain) =>
    'docksite-project:' +
    domain.project_id +
    ':' +
    createHash('sha256').update(domain.ownership_value).digest('hex').slice(0, 24);
  const owned = (record, domain) => record.type === 'CNAME' && record.comment === marker(domain);
  const validId = (id) => typeof id === 'string' && /^[0-9a-f]{32}$/i.test(id);

  return {
    async ensure(domain) {
      if (!target || domain.target !== target)
        throw new HttpError(503, 'The managed redirect target needs operator configuration.');
      const signal = AbortSignal.timeout(35000);
      const existing = await records(domain, signal);
      if (existing.length) {
        const [record] = existing;
        if (
          existing.length !== 1 ||
          !owned(record, domain) ||
          record.content !== target ||
          !validId(record.id)
        )
          throw new HttpError(409, 'Another DNS record is using this hostname.');
        return record.id;
      }
      const record = await api('/dns_records', {
        method: 'POST',
        signal,
        body: JSON.stringify({
          type: 'CNAME',
          name: domain.hostname,
          content: target,
          proxied: false,
          ttl: 300,
          comment: marker(domain),
        }),
      });
      if (!validId(record?.id)) throw unavailable();
      return record.id;
    },
    async remove(domain) {
      const signal = AbortSignal.timeout(35000);
      for (const record of await records(domain, signal)) {
        if (!owned(record, domain)) continue;
        if (!validId(record.id)) throw unavailable();
        await api('/dns_records/' + record.id, { method: 'DELETE', signal });
      }
    },
  };
}

export const createDnsProvider = () =>
  config.PROJECTS_DEMO ? mockDnsProvider() : cloudflareDnsProvider();
