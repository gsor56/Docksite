import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const adminPrefixPattern = /^\/api\/ops-[a-f0-9]{32,64}$/;
export const adminSecretPattern = /^[a-f0-9]{64}$/;
export const operatorPattern = /^[a-z0-9][a-z0-9_-]{2,39}$/;
export const projectStates = [
  'submitted',
  'approved',
  'domain_chosen',
  'live',
  'suspended',
  'rejected',
  'archived',
  'verified',
  'in_review',
  'domain_requested',
  'awaiting_final_check',
  'declined',
  'changes_requested',
  'awaiting_review',
];

const windowSeconds = 30;
const seconds = () => Math.floor(Date.now() / 1000);

function signature(secret, method, target, timestamp, nonce, operator, body) {
  const digest = createHash('sha256').update(body).digest('hex');
  return createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(['docksite-admin-v1', method, target, timestamp, nonce, operator, digest].join('\n'))
    .digest('hex');
}

export function signAdminRequest(
  secret,
  method,
  target,
  operator,
  body = '',
  timestamp = seconds(),
) {
  const token = randomBytes(16).toString('hex');
  return {
    'x-docksite-time': String(timestamp),
    'x-docksite-nonce': token,
    'x-docksite-operator': operator,
    'x-docksite-signature': signature(secret, method, target, timestamp, token, operator, body),
  };
}

export function verifyAdminRequest(secret, method, target, headers, body) {
  const timestamp = headers['x-docksite-time'];
  const nonce = headers['x-docksite-nonce'];
  const operator = headers['x-docksite-operator'];
  const provided = headers['x-docksite-signature'];
  if (
    typeof operator !== 'string' ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(seconds() - Number(timestamp)) > windowSeconds ||
    !/^[a-f0-9]{32}$/.test(nonce) ||
    !operatorPattern.test(operator) ||
    !/^[a-f0-9]{64}$/.test(provided)
  )
    return null;
  const expected = signature(secret, method, target, timestamp, nonce, operator, body);
  if (!timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(provided, 'hex'))) return null;
  return { operator, nonce, expiresAt: Number(timestamp) + windowSeconds };
}
