import crypto from 'node:crypto';

const MEMORY_KIB = 65536;
const PASSES = 3;
const PARALLELISM = 1;
const TAG_LENGTH = 32;
const SALT_BYTES = 16;

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = crypto.argon2Sync('argon2id', {
    message: plain,
    nonce: salt,
    parallelism: PARALLELISM,
    tagLength: TAG_LENGTH,
    memory: MEMORY_KIB,
    passes: PASSES,
  });

  return `$argon2id$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split('$');
  // Expected: ['', 'argon2id', 'm=...,t=...,p=...', '<saltB64>', '<hashB64>']
  if (parts.length !== 5 || parts[1] !== 'argon2id') {
    return false;
  }

  const params = parseParams(parts[2]);
  if (!params) {
    return false;
  }

  const salt = Buffer.from(parts[3], 'base64');
  const expected = Buffer.from(parts[4], 'base64');
  if (salt.length === 0 || expected.length === 0) {
    return false;
  }

  const actual = crypto.argon2Sync('argon2id', {
    message: plain,
    nonce: salt,
    parallelism: params.p,
    tagLength: expected.length,
    memory: params.m,
    passes: params.t,
  });

  if (actual.length !== expected.length) {
    return false;
  }

  return crypto.timingSafeEqual(actual, expected);
}

function parseParams(raw: string): { m: number; t: number; p: number } | null {
  const map = new Map<string, number>();
  for (const segment of raw.split(',')) {
    const [k, v] = segment.split('=');
    const num = Number.parseInt(v || '', 10);
    if (!k || !Number.isInteger(num) || num <= 0) {
      return null;
    }
    map.set(k, num);
  }

  const m = map.get('m');
  const t = map.get('t');
  const p = map.get('p');
  if (!m || !t || !p) {
    return null;
  }
  return { m, t, p };
}
