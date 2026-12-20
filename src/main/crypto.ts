/**
 * التشفير وأكواد الدعوة.
 * كل مشاركة ليها مفتاح AES-256 عشوائي. المفتاح بيتنقل جوه كود الدعوة بس،
 * والسيرفر عمره ما بيشوفه، فالسيرفر شايل بيانات مشفرة ميقدرش يقراها.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function newShareKey(): string {
  return randomBytes(32).toString('base64url');
}

export function encrypt(keyB64: string, aad: string, data: unknown): string {
  const key = Buffer.from(keyB64, 'base64url');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad));
  const plain = deflateRawSync(Buffer.from(JSON.stringify(data), 'utf8'));
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, ct, cipher.getAuthTag()]).toString('base64');
}

export function decrypt<T = unknown>(keyB64: string, aad: string, payload: string): T {
  const key = Buffer.from(keyB64, 'base64url');
  const buf = Buffer.from(payload, 'base64');
  if (buf.length < 29) throw new Error('payload too short');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const ct = buf.subarray(12, buf.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
  return JSON.parse(inflateRawSync(plain).toString('utf8')) as T;
}

export interface InvitePayload {
  shareId: string;
  memberId: string;
  inviteSecret: string;
  key: string;
}

const INVITE_PREFIX = 'HUE1-';

function uuidToBytes(id: string): Buffer {
  const hex = id.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error('bad uuid');
  return Buffer.from(hex, 'hex');
}

function bytesToUuid(b: Buffer): string {
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** كود الدعوة: نص واحد بيتنسخ ويتبعت (واتساب مثلاً) */
export function encodeInvite(p: InvitePayload): string {
  const secret = Buffer.from(p.inviteSecret, 'base64url');
  const key = Buffer.from(p.key, 'base64url');
  if (secret.length !== 18 || key.length !== 32) throw new Error('bad invite material');
  const buf = Buffer.concat([uuidToBytes(p.shareId), uuidToBytes(p.memberId), secret, key]);
  return INVITE_PREFIX + buf.toString('base64url');
}

export function decodeInvite(code: string): InvitePayload | null {
  const clean = code.replace(/\s+/g, '').trim();
  if (!clean.startsWith(INVITE_PREFIX)) return null;
  let buf: Buffer;
  try {
    buf = Buffer.from(clean.slice(INVITE_PREFIX.length), 'base64url');
  } catch {
    return null;
  }
  if (buf.length !== 16 + 16 + 18 + 32) return null;
  return {
    shareId: bytesToUuid(buf.subarray(0, 16)),
    memberId: bytesToUuid(buf.subarray(16, 32)),
    inviteSecret: buf.subarray(32, 50).toString('base64url'),
    key: buf.subarray(50).toString('base64url'),
  };
}

export function newInviteSecret(): string {
  return randomBytes(18).toString('base64url');
}
