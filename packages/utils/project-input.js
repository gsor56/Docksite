import { domainToASCII } from 'node:url';
import { isIP } from 'node:net';
import { getDomain } from 'tldts';
import { z } from 'zod';
import { config } from '@docksite/config';
import { parse } from './validation.js';
import { HttpError } from './http.js';

const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const blocked = ['fuck', 'shit', 'bitch', 'asshole', 'cunt', 'whore', 'motherfucker'];

export function hostName(value) {
  const host = domainToASCII(value.trim().replace(/\.$/, '')).toLowerCase();
  if (
    !host ||
    host.length > 253 ||
    isIP(host) ||
    !host.split('.').every((label) => labelPattern.test(label)) ||
    !getDomain(host, { allowPrivateDomains: true })
  )
    throw new HttpError(422, 'Enter a public hostname.');
  return host;
}

export function httpsUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(422, 'Enter a valid HTTPS URL.');
  }
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hostname.endsWith('.')
  )
    throw new HttpError(422, 'Use an HTTPS URL on the standard port without credentials.');
  hostName(url.hostname);
  return url;
}

export function githubRepository(value) {
  const url = httpsUrl(value);
  const path = url.pathname.replace(/\/$/, '').replace(/\.git$/i, '');
  if (
    url.hostname !== 'github.com' ||
    url.search ||
    url.hash ||
    !/^\/[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(path)
  )
    throw new HttpError(422, 'Enter the URL of a public GitHub repository.');
  return 'https://github.com' + path;
}

export function githubPagesOrigin(project) {
  const [, owner, name] = new URL(githubRepository(project.repo_url)).pathname.split('/');
  const hostname = owner.toLowerCase() + '.github.io';
  const path = name.toLowerCase() === hostname ? '/' : '/' + name + '/';
  const tool = httpsUrl(project.approved_tool_url);
  if (tool.hostname !== hostname || tool.pathname !== path || tool.search || tool.hash)
    throw new HttpError(
      422,
      'Use the default GitHub Pages URL for the approved repository, including its trailing slash.',
    );
  return tool;
}

const projectSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(20).max(12000),
  tagline: z.string().trim().max(180).default(''),
  repo_url: z.string().trim().min(1).max(500),
  tool_url: z.string().trim().min(1).max(2048),
});

export function projectInput(body) {
  const input = parse(projectSchema, body);
  const url = httpsUrl(input.tool_url);
  if (
    [config.BASE_DOMAIN, config.PROJECT_DOMAIN_SUFFIX].some(
      (base) => url.hostname === base || url.hostname.endsWith('.' + base),
    )
  )
    throw new HttpError(422, 'Enter a tool URL on your own hosting.');
  return { ...input, tool_url: url.href, repo_url: githubRepository(input.repo_url) };
}

export function allowedLabel(label) {
  return (
    label.length >= 3 &&
    label.length <= 40 &&
    labelPattern.test(label) &&
    !blocked.some((word) => label.includes(word))
  );
}

export function domainInput(body, project) {
  const { type, address } = parse(
    z.object({
      type: z.enum(['subdomain', 'custom']),
      address: z.string().trim().min(1).max(253),
    }),
    body,
  );
  const toolHost = new URL(project.approved_tool_url).hostname;
  if (type === 'custom') {
    const hostname = hostName(address);
    if (hostname !== toolHost)
      throw new HttpError(422, 'Use the hostname of the approved tool URL for a custom domain.');
    return { type, hostname, target: toolHost };
  }
  const label = address.toLowerCase();
  if (!allowedLabel(label))
    throw new HttpError(
      422,
      'Choose a name with 3 to 40 letters, digits or hyphens and no prohibited words.',
    );
  const hostname = label + '.' + config.PROJECT_DOMAIN_SUFFIX;
  if (config.PROJECT_DNS_ALLOWED_HOSTNAME && hostname !== config.PROJECT_DNS_ALLOWED_HOSTNAME)
    throw new HttpError(409, 'This trial allows only its configured managed hostname.');
  if (config.PROJECT_DNS_MODE === 'github-pages') {
    const url = githubPagesOrigin(project);
    if (url.hostname !== config.PROJECT_DNS_TARGET)
      throw new HttpError(422, 'This trial uses the configured GitHub Pages account.');
    return { type, label, hostname, target: url.hostname, dnsMode: 'github-pages' };
  }
  return {
    type,
    label,
    hostname,
    target: config.PROJECT_DNS_TARGET || config.BASE_DOMAIN,
  };
}
