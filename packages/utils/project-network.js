import { randomUUID } from 'node:crypto';
import { lookup, Resolver } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import ipaddr from 'ipaddr.js';
import { getDomain } from 'tldts';
import { config } from '@docksite/config';
import { HttpError } from './http.js';
import { githubPagesOrigin, githubRepository, httpsUrl } from './project-input.js';

const resolver = new Resolver({ timeout: 2500, tries: 2 });
const networkError = (cause) =>
  new HttpError(422, 'The public HTTPS host could not be reached.', { cause });
const globalV6 = ipaddr.parse('2000::');
const certificateErrors = new Set([
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_REVOKED',
  'CERT_UNTRUSTED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

export const githubPagesCertificateError =
  'GitHub Pages did not present a valid certificate for this hostname.';

export function publicAddress(address) {
  const ip = ipaddr.process(address);
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(globalV6, 3));
}

export function createPublicRequest({ resolve = lookup, transport = httpsRequest } = {}) {
  return async (url, limit) => {
    let addresses;
    try {
      addresses = await resolve(url.hostname, { all: true });
    } catch {
      throw networkError();
    }
    if (!addresses.length || addresses.some(({ address }) => !publicAddress(address)))
      throw new HttpError(422, 'The hostname must resolve only to public addresses.');
    const pinned = addresses[0];
    return new Promise((resolve, reject) => {
      const request = transport(
        url,
        {
          agent: false,
          signal: AbortSignal.timeout(7000),
          family: pinned.family,
          lookup: (hostname, options, callback) => {
            if (options.all) callback(null, [pinned]);
            else callback(null, pinned.address, pinned.family);
          },
          headers: { 'User-Agent': 'Docksite project verification', Accept: '*/*' },
        },
        (response) => {
          const status = response.statusCode;
          const location = response.headers.location;
          if (status !== 200 || limit === 0) {
            response.destroy();
            resolve({ status, location, body: '' });
            return;
          }
          let bytes = 0;
          const chunks = [];
          response.on('data', (chunk) => {
            bytes += chunk.length;
            if (bytes > limit)
              response.destroy(new HttpError(422, 'The verification response is too large.'));
            else chunks.push(chunk);
          });
          response.on('error', reject);
          response.on('end', () =>
            resolve({ status, location, body: Buffer.concat(chunks).toString('utf8') }),
          );
        },
      );
      request.on('error', (error) => reject(networkError(error)));
      request.end();
    });
  };
}

const publicRequest = createPublicRequest();

export async function siteResponse(address, { request = publicRequest, limit = 0 } = {}) {
  let url = httpsUrl(address);
  const registered = getDomain(url.hostname, { allowPrivateDomains: true });
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await request(url, limit);
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    if (!response.location || redirects === 3)
      throw new HttpError(422, 'The host returned too many redirects.');
    url = httpsUrl(new URL(response.location, url).href);
    if (getDomain(url.hostname, { allowPrivateDomains: true }) !== registered)
      throw new HttpError(422, 'The host redirects outside its approved registered domain.');
  }
}

export async function validateRepository(address, request) {
  const canonical = githubRepository(address);
  if (config.PROJECTS_DEMO) return;
  const result = await siteResponse('https://api.github.com/repos' + new URL(canonical).pathname, {
    request,
    limit: 32768,
  });
  if (result.status === 403 || result.status === 429)
    throw new HttpError(503, 'GitHub validation is temporarily unavailable. Try again shortly.');
  let repository;
  try {
    repository = JSON.parse(result.body);
  } catch {
    repository = null;
  }
  if (result.status !== 200 || repository?.private !== false || repository.disabled === true)
    throw new HttpError(422, 'GitHub did not confirm an available public repository.');
}

export function createProjectChecks({
  request,
  resolveTxt = (host) => resolver.resolveTxt(host),
  demo = false,
} = {}) {
  return async (project, domain) => {
    if (demo) return;
    if (domain.type === 'custom') {
      const records = await resolveTxt('_docksite.' + domain.hostname).catch(() => []);
      if (!records.some((record) => record.join('') === domain.verification_token))
        throw new HttpError(422, 'The matching DNS TXT record was not found.');
    }
    const proof = new URL('/.well-known/docksite.txt', project.approved_tool_url);
    const ownership = await siteResponse(proof.href, { request, limit: 4096 });
    if (ownership.status !== 200 || ownership.body.trim() !== domain.ownership_value)
      throw new HttpError(422, 'The tool host did not return the matching ownership file.');
    const response = await siteResponse(project.approved_tool_url, { request });
    if (response.status < 200 || response.status >= 300)
      throw new HttpError(422, 'The approved tool URL did not return a successful HTTPS response.');
  };
}

export function createGitHubPagesChecks({ request = publicRequest } = {}) {
  async function verifySite(url, domain) {
    const [proof, page] = await Promise.all([
      request(new URL('.well-known/docksite.txt', url), 4096),
      request(url, 0),
    ]);
    if (page.status !== 200)
      throw new HttpError(422, 'GitHub Pages did not serve the site directly over HTTPS.');
    if (proof.status !== 200 || proof.body.trim() !== domain.ownership_value)
      throw new HttpError(422, 'GitHub Pages did not serve the matching ownership file.');
  }

  return {
    async verifyOrigin(project, domain) {
      const url = githubPagesOrigin(project);
      await verifySite(url, domain);
    },
    async verifyBinding(project, domain) {
      const url = githubPagesOrigin(project);
      if (url.hostname !== domain.target)
        throw new HttpError(409, 'The approved Pages host does not match the DNS target.');
      const probe = '.well-known/docksite-binding-' + randomUUID();
      const { status, location } = await request(new URL(probe, url), 0);
      const destination = domain.hostname + '/' + probe;
      if (
        ![301, 308].includes(status) ||
        !['https://' + destination, 'http://' + destination].includes(location)
      )
        throw new HttpError(
          409,
          'Attach this exact hostname in the approved repository’s GitHub Pages settings.',
        );
    },
    async verifyHttps(domain) {
      try {
        await verifySite(httpsUrl('https://' + domain.hostname + '/'), domain);
      } catch (error) {
        if (certificateErrors.has(error?.cause?.code ?? error?.code))
          throw new HttpError(422, githubPagesCertificateError);
        throw error;
      }
    },
  };
}
