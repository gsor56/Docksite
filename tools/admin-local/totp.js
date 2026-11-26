import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret() {
  const bytes = randomBytes(20);
  let bits = 0;
  let buffer = 0;
  let secret = '';
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      secret += alphabet[(buffer >> bits) & 31];
    }
  }
  return secret;
}

export function totpCode(secret, step) {
  const bytes = [];
  let bits = 0;
  let buffer = 0;
  for (const symbol of secret) {
    buffer = (buffer << 5) | alphabet.indexOf(symbol);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 255);
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const offset = hash.at(-1) & 15;
  const code = (hash.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(code).padStart(6, '0');
}

export function matchingTotpStep(secret, code, timestamp) {
  if (!/^\d{6}$/.test(code)) return null;
  const provided = Buffer.from(code);
  const step = Math.floor(timestamp / 30000);
  for (const candidate of [step, step - 1, step + 1])
    if (candidate >= 0 && timingSafeEqual(Buffer.from(totpCode(secret, candidate)), provided))
      return candidate;
  return null;
}
