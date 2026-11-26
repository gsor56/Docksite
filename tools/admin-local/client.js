import {
  adminPrefixPattern,
  adminSecretPattern,
  operatorPattern,
  signAdminRequest,
} from '@docksite/utils/admin-protocol';
import { HttpError } from '@docksite/utils/http';

export function createAdminClient({
  endpoint = process.env.ADMIN_LOCAL_API_URL,
  secret = process.env.ADMIN_LOCAL_API_SECRET,
  request = fetch,
} = {}) {
  let base;
  try {
    base = new URL(endpoint);
  } catch {
    throw new Error('Set ADMIN_LOCAL_API_URL to the full admin API endpoint.');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
  if (
    (base.protocol !== 'https:' && !(loopback && base.protocol === 'http:')) ||
    !adminPrefixPattern.test(base.pathname) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new Error('Use HTTPS or a loopback HTTP address with the full admin API prefix.');
  if (!adminSecretPattern.test(secret || ''))
    throw new Error('Set ADMIN_LOCAL_API_SECRET to the server admin signing key.');

  return async (operator, path, data) => {
    if (
      typeof operator !== 'string' ||
      !operatorPattern.test(operator) ||
      !path.startsWith('/') ||
      path.includes('#')
    )
      throw new Error('Invalid admin request.');
    const url = new URL(base.href + path);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname + '/'))
      throw new Error('Invalid admin API path.');
    const method = data === undefined ? 'GET' : 'POST';
    const body = data === undefined ? '' : JSON.stringify(data);
    const headers = signAdminRequest(secret, method, url.pathname + url.search, operator, body);
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    let response, result;
    try {
      response = await request(url, {
        method,
        body: method === 'POST' ? body : undefined,
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      result = await response.json();
    } catch {
      throw new HttpError(502, 'The admin API could not be reached.');
    }
    if (response.status === 401)
      throw new HttpError(
        502,
        'The admin API refused the signature. Check the signing key and clocks.',
      );
    if (!response.ok)
      throw new HttpError(
        response.status,
        typeof result?.error === 'string'
          ? result.error.slice(0, 256)
          : 'The admin request failed.',
      );
    return result;
  };
}
