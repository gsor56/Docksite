import { createHash, timingSafeEqual } from 'node:crypto';
import { config } from '@docksite/config';
import { githubRepository, httpsUrl } from './project-input.js';
import { siteResponse } from './project-network.js';
import { HttpError } from './http.js';

export const proofDigest = (value) => createHash('sha256').update(value).digest('hex');

export function matchesRepositoryProof(value, hash, expires, clock = Date.now()) {
  if (
    typeof value !== 'string' ||
    value.length > 512 ||
    !/^[a-f0-9]{64}$/.test(hash || '') ||
    !(Date.parse(expires) > clock)
  )
    return false;
  return timingSafeEqual(Buffer.from(proofDigest(value.trim()), 'hex'), Buffer.from(hash, 'hex'));
}

export function deriveToolAddress(pages, repository) {
  if (
    typeof pages?.cname === 'string' &&
    pages.cname.toLowerCase().endsWith('.' + config.PROJECT_DOMAIN_SUFFIX) &&
    /^[-a-z0-9]+\/[a-z0-9_.-]+$/i.test(repository?.full_name || '')
  ) {
    const [owner, name] = repository.full_name.split('/');
    const host = owner.toLowerCase() + '.github.io';
    return 'https://' + host + (name.toLowerCase() === host ? '/' : '/' + name + '/');
  }
  for (const address of [pages?.html_url, repository?.homepage]) {
    if (typeof address !== 'string' || address.length > 2048) continue;
    try {
      const url = httpsUrl(address);
      if (url.hash) continue;
      if (
        [config.BASE_DOMAIN, config.PROJECT_DOMAIN_SUFFIX].some(
          (base) => url.hostname === base || url.hostname.endsWith('.' + base),
        )
      )
        continue;
      return url.href;
    } catch {
      continue;
    }
  }
  return null;
}

export function createGitHubClient({
  request = fetch,
  token = config.GITHUB_READ_TOKEN,
  clock = Date.now,
  maxKB = config.GITHUB_REPO_MAX_KB,
} = {}) {
  const cache = new Map();
  let blockedUntil = 0;
  async function api(path, fresh = false) {
    const saved = cache.get(path);
    if (!fresh && saved?.until > clock()) return saved.result;
    if (blockedUntil > clock()) return { status: 429, data: null, retryAt: blockedUntil };
    let response;
    try {
      response = await request('https://api.github.com' + path, {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Docksite repository review',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if ([403, 429].includes(response.status)) {
        const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
        const retry = Number(response.headers.get('retry-after')) * 1000;
        blockedUntil = Math.max(
          clock() + 60000,
          Number.isFinite(reset) ? reset : 0,
          clock() + (Number.isFinite(retry) ? retry : 0),
        );
        return { status: 429, data: null, retryAt: blockedUntil };
      }
      if (response.status >= 300 && response.status < 400)
        return { status: response.status, data: null };
      let bytes = 0;
      const chunks = [];
      for await (const chunk of response.body || []) {
        bytes += chunk.length;
        if (bytes > 1048576) throw new Error('Response limit');
        chunks.push(chunk);
      }
      let data = null;
      try {
        data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        data = null;
      }
      const result = { status: response.status, data };
      if ([200, 404].includes(response.status)) {
        if (cache.size >= 256) cache.delete(cache.keys().next().value);
        cache.set(path, { result, until: clock() + 300000 });
      }
      return result;
    } catch {
      return { status: 503, data: null };
    }
  }
  return {
    async inspect(address, { fresh = false } = {}) {
      const canonical = githubRepository(address);
      const path = new URL(canonical).pathname;
      const repository = await api('/repos' + path, fresh);
      const items = [
        { key: 'format', status: 'pass', message: 'Repository address has the required format.' },
      ];
      const add = (key, pass, message, fail = 'warn') =>
        items.push({ key, status: pass ? 'pass' : fail, message });
      if (repository.status !== 200 || !repository.data) {
        add(
          'repository',
          false,
          repository.status === 429
            ? 'GitHub rate limit reached. Try checks again after the reset.'
            : 'GitHub could not confirm this public repository.',
          'fail',
        );
        return {
          items,
          pinnedCommit: null,
          derivedUrl: null,
          ownerCreatedAt: null,
          retryAt: repository.retryAt || null,
        };
      }
      const repo = repository.data;
      if (repo.full_name?.toLowerCase() !== path.slice(1).toLowerCase()) {
        add(
          'repository',
          false,
          'The repository moved. Submit its exact current GitHub address.',
          'fail',
        );
        return { items, pinnedCommit: null, derivedUrl: null, ownerCreatedAt: null };
      }
      add(
        'public',
        repo.private === false && repo.disabled !== true,
        'Repository must be public and available.',
        'fail',
      );
      if (repo.private !== false || repo.disabled === true)
        return { items, pinnedCommit: null, derivedUrl: null, ownerCreatedAt: null };
      add(
        'archived',
        repo.archived === false,
        repo.archived ? 'Repository is archived.' : 'Repository is active.',
        'fail',
      );
      add(
        'size',
        Number.isFinite(repo.size) && repo.size <= maxKB,
        'Repository size limit is ' + maxKB + ' KB.',
      );
      const branch = typeof repo.default_branch === 'string' ? repo.default_branch : '';
      const [head, readme, owner, root, pages] = await Promise.all([
        branch
          ? api('/repos' + path + '/commits/' + encodeURIComponent(branch), fresh)
          : { status: 404 },
        api('/repos' + path + '/readme', fresh),
        api('/users/' + encodeURIComponent(path.split('/')[1]), fresh),
        api('/repos' + path + '/contents', fresh),
        api('/repos' + path + '/pages', fresh),
      ]);
      const sha = /^[a-f0-9]{40,64}$/.test(head.data?.sha || '') ? head.data.sha : null;
      add(
        'head',
        Boolean(sha),
        sha
          ? 'Default branch commit pinned.'
          : 'Repository is empty or the default branch could not be read.',
        'fail',
      );
      add(
        'readme',
        readme.status === 200 && readme.data?.size > 0,
        'A nonempty README is expected.',
      );
      add(
        'license',
        Boolean(repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'),
        'Check that a suitable license is present.',
      );
      const created = Date.parse(owner.data?.created_at);
      const age = Number.isFinite(created)
        ? Math.max(0, Math.floor((clock() - created) / 86400000))
        : null;
      add(
        'owner_age',
        age !== null && age >= 30,
        age === null
          ? 'Owner account age is unavailable.'
          : 'Owner account is ' + age + ' days old.',
      );
      const files = Array.isArray(root.data) ? root.data : [];
      const suspicious = files.some((file) =>
        /\.(exe|msi|dll|bat|cmd|com|scr|zip|rar|7z|tar|gz|iso|apk|dmg)$/i.test(file.name || ''),
      );
      add(
        'root_files',
        root.status === 200 && !suspicious,
        suspicious
          ? 'Executable or archive in repository root. Inspect it manually.'
          : root.status === 200
            ? 'No obvious root executables or archives found.'
            : 'Root files could not be checked.',
      );
      const derivedUrl = deriveToolAddress(pages.status === 200 ? pages.data : null, repo);
      add(
        'destination',
        Boolean(derivedUrl),
        derivedUrl
          ? 'Tool address was found in GitHub metadata.'
          : 'No HTTPS tool address found. Review is possible; activation is blocked.',
      );
      return {
        items,
        pinnedCommit: sha,
        derivedUrl,
        ownerCreatedAt: Number.isFinite(created) ? new Date(created).toISOString() : null,
      };
    },
    async proof(address) {
      const path = new URL(githubRepository(address)).pathname;
      const repo = await api('/repos' + path, true);
      if (
        repo.status !== 200 ||
        repo.data?.private !== false ||
        repo.data?.full_name?.toLowerCase() !== path.slice(1).toLowerCase() ||
        !repo.data?.default_branch
      )
        return null;
      const result = await api(
        '/repos' +
          path +
          '/contents/docksite-verify.txt?ref=' +
          encodeURIComponent(repo.data.default_branch),
        true,
      );
      if (
        result.status !== 200 ||
        result.data?.type !== 'file' ||
        result.data?.encoding !== 'base64' ||
        result.data?.size > 512 ||
        typeof result.data?.content !== 'string' ||
        result.data.content.length > 1024
      )
        return null;
      return Buffer.from(result.data.content, 'base64').toString('utf8');
    },
  };
}

export function nameSkeleton(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replaceAll('0', 'o')
    .replace(/[1i]/g, 'l')
    .replaceAll('3', 'e')
    .replaceAll('5', 's');
}

export function nameAdvice(name) {
  if (/[^\x20-\x7e]/.test(name)) return true;
  const normalized = nameSkeleton(name);
  return [
    'docksite',
    'github',
    'google',
    'cloudflare',
    'microsoft',
    'paypal',
    'admin',
    'support',
    'login',
  ].some((brand) => normalized.includes(nameSkeleton(brand)));
}

export async function buildReviewReport(
  facts,
  { verified = false, name, checkSite = siteResponse, clock = Date.now } = {},
) {
  const items = [
    ...facts.items,
    {
      key: 'ownership',
      status: verified ? 'pass' : 'fail',
      message: verified
        ? 'Repository ownership verified.'
        : 'Commit docksite-verify.txt and select Check now before review.',
    },
    {
      key: 'name',
      status: nameAdvice(name || '') ? 'warn' : 'pass',
      message: nameAdvice(name || '')
        ? 'Name resembles a reserved name or brand. Inspect manually.'
        : 'No basic brand imitation flag.',
    },
  ];
  if (facts.derivedUrl) {
    try {
      const response = await checkSite(facts.derivedUrl);
      items.push({
        key: 'https',
        status: response.status >= 200 && response.status < 300 ? 'pass' : 'fail',
        message:
          response.status >= 200 && response.status < 300
            ? 'Tool responds over public HTTPS; redirects remain on the same registered domain.'
            : 'Tool did not return a successful HTTPS response.',
      });
    } catch (error) {
      items.push({
        key: 'https',
        status: 'fail',
        message: error instanceof HttpError ? error.message : 'Tool HTTPS check could not finish.',
      });
    }
  }
  return { checkedAt: new Date(clock()).toISOString(), advisoryOnly: true, items };
}
