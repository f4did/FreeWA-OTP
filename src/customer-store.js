import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { generateApiKey, hashApiKey, maskApiKey, verifyApiKeyHash } from './store.js';
import { isCloudStorageEnabled, readRemoteJson, writeRemoteJson, persistRemoteJson } from './cloud-storage.js';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename), '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_PATH = path.join(DATA_DIR, 'customers.json');

const DEFAULT_DAILY_LIMIT = Math.max(1, Number(process.env.CUSTOMER_DEFAULT_DAILY_LIMIT || 50));
const DEFAULT_OTP_TTL = Math.max(60, Number(process.env.CUSTOMER_OTP_TTL_SECONDS || 300));
const MAX_OTP_ATTEMPTS = 5;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function emptyDb() {
  return { users: [], challenges: [], logs: [] };
}

async function loadDb() {
  ensureDir();
  if (isCloudStorageEnabled() && process.env.CLOUDFLARE_STORAGE_RESTORE !== 'false') {
    try {
      const remote = await readRemoteJson('snapshots/customers.json');
      if (remote) return remote;
    } catch (error) {
      console.error(`[Cloudflare storage] customer restore skipped: ${error.message}`);
    }
  }
  try {
    if (fs.existsSync(DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      const local = {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        challenges: Array.isArray(parsed.challenges) ? parsed.challenges : [],
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      };
      if (isCloudStorageEnabled()) await writeRemoteJson('snapshots/customers.json', local).catch(() => {});
      return local;
    }
  } catch {
    // Start fresh if the customer store is malformed.
  }
  const fresh = emptyDb();
  fs.writeFileSync(DB_PATH, JSON.stringify(fresh, null, 2), 'utf8');
  if (isCloudStorageEnabled()) await writeRemoteJson('snapshots/customers.json', fresh).catch(() => {});
  return fresh;
}

let db = await loadDb();

function saveDb() {
  ensureDir();
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_PATH);
  persistRemoteJson('snapshots/customers.json', db);
}

function cleanPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
}

function dayKey() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeUser(user) {
  if (!user) return null;
  if (user.limitDay !== dayKey()) {
    user.limitDay = dayKey();
    user.dailyCount = 0;
    saveDb();
  }
  return user;
}

function sanitizeUser(user) {
  if (!user) return null;
  normalizeUser(user);
  return {
    id: user.id,
    phone: user.phone,
    phoneMasked: `+${user.phone.slice(0, 2)} ••••••${user.phone.slice(-4)}`,
    status: user.status,
    banReason: user.banReason || null,
    dailyLimit: user.dailyLimit,
    dailyCount: user.dailyCount || 0,
    totalSent: user.totalSent || 0,
    totalVerified: user.totalVerified || 0,
    totalFailed: user.totalFailed || 0,
    apiKeyPrefix: user.apiKeyPrefix,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt || null,
    lastUsedAt: user.lastUsedAt || null,
  };
}

export function normalizeCustomerPhone(raw) {
  return cleanPhone(raw);
}

export function createOrGetUser(rawPhone) {
  const phone = cleanPhone(rawPhone);
  let user = db.users.find((entry) => entry.phone === phone);
  if (!user) {
    const apiKey = `fw_live_${crypto.randomBytes(24).toString('base64url')}`;
    user = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      phone,
      status: 'active',
      banReason: null,
      dailyLimit: DEFAULT_DAILY_LIMIT,
      dailyCount: 0,
      limitDay: dayKey(),
      totalSent: 0,
      totalVerified: 0,
      totalFailed: 0,
      apiKeyHash: hashApiKey(apiKey),
      apiKeyPrefix: maskApiKey(apiKey).replace('wa_live_', 'fw_live_'),
      apiKeyIssued: apiKey,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      lastUsedAt: null,
    };
    db.users.unshift(user);
    saveDb();
    return { user, apiKey };
  }
  return { user: normalizeUser(user), apiKey: null };
}

export function getUserById(id) {
  return normalizeUser(db.users.find((user) => user.id === id) || null);
}

export function findUserByApiKey(apiKey) {
  if (!apiKey) return null;
  return db.users.find((user) => verifyApiKeyHash(apiKey, user.apiKeyHash)) || null;
}

export function rotateCustomerApiKey(user) {
  const apiKey = `fw_live_${crypto.randomBytes(24).toString('base64url')}`;
  user.apiKeyHash = hashApiKey(apiKey);
  user.apiKeyPrefix = maskApiKey(apiKey).replace('wa_live_', 'fw_live_');
  saveDb();
  return { user: sanitizeUser(user), apiKey };
}

export function revokeCustomerApiKey(user) {
  user.apiKeyHash = null;
  user.apiKeyPrefix = 'Revoked — issue a new key';
  saveDb();
  return sanitizeUser(user);
}

export function sanitizeCustomer(user) {
  return sanitizeUser(user);
}

export function listCustomers() {
  return db.users.map(sanitizeUser);
}

export function updateCustomer(id, patch = {}) {
  const user = getUserById(id);
  if (!user) return null;
  if (patch.status === 'active' || patch.status === 'banned') user.status = patch.status;
  if (patch.banReason !== undefined) user.banReason = String(patch.banReason || '').slice(0, 240) || null;
  if (patch.dailyLimit !== undefined) {
    const limit = Number(patch.dailyLimit);
    if (Number.isFinite(limit)) user.dailyLimit = Math.min(Math.max(Math.round(limit), 1), 100_000);
  }
  saveDb();
  return sanitizeUser(user);
}

export function markUserLogin(user) {
  user.lastLoginAt = new Date().toISOString();
  saveDb();
}

export function reserveCustomerRequest(user) {
  normalizeUser(user);
  if (user.status === 'banned') return { ok: false, error: 'Your account is suspended.', status: 403 };
  if ((user.dailyCount || 0) >= user.dailyLimit) {
    return { ok: false, error: 'Your daily OTP limit has been reached.', status: 429 };
  }
  user.dailyCount = (user.dailyCount || 0) + 1;
  user.totalSent = (user.totalSent || 0) + 1;
  user.lastUsedAt = new Date().toISOString();
  saveDb();
  return { ok: true };
}

export function recordCustomerResult(user, verified) {
  if (verified) user.totalVerified = (user.totalVerified || 0) + 1;
  else user.totalFailed = (user.totalFailed || 0) + 1;
  saveDb();
}

export function createChallenge({ phone, purpose, hash, ttlSeconds = DEFAULT_OTP_TTL }) {
  db.challenges = db.challenges.filter((item) => item.expiresAt > Date.now() && !(item.phone === phone && item.purpose === purpose));
  const challenge = {
    id: `ch_${crypto.randomBytes(8).toString('hex')}`,
    phone,
    purpose,
    hash,
    attempts: 0,
    expiresAt: Date.now() + ttlSeconds * 1000,
    createdAt: new Date().toISOString(),
  };
  db.challenges.push(challenge);
  saveDb();
  return challenge;
}

export function consumeChallenge({ phone, purpose, hash }) {
  const challenge = db.challenges.find((item) => item.phone === phone && item.purpose === purpose);
  if (!challenge) return { ok: false, status: 400, error: 'OTP not found. Request a new code.' };
  if (challenge.expiresAt <= Date.now()) return { ok: false, status: 400, error: 'OTP expired. Request a new code.' };
  if (challenge.attempts >= MAX_OTP_ATTEMPTS) return { ok: false, status: 429, error: 'Too many attempts. Request a new code.' };
  challenge.attempts += 1;
  if (challenge.hash !== hash) {
    saveDb();
    return { ok: false, status: 400, error: 'Invalid OTP.' };
  }
  db.challenges = db.challenges.filter((item) => item.id !== challenge.id);
  saveDb();
  return { ok: true };
}

export function addCustomerLog({ userId, event, status = 'info', detail = '' }) {
  db.logs.unshift({ id: crypto.randomUUID(), userId, event, status, detail: String(detail).slice(0, 300), createdAt: new Date().toISOString() });
  db.logs = db.logs.slice(0, 5000);
  saveDb();
}

export function listCustomerLogs(userId = null) {
  return db.logs.filter((log) => !userId || log.userId === userId).slice(0, 200);
}

export function getCustomerStats() {
  return {
    total: db.users.length,
    active: db.users.filter((user) => user.status === 'active').length,
    banned: db.users.filter((user) => user.status === 'banned').length,
    totalSent: db.users.reduce((sum, user) => sum + (user.totalSent || 0), 0),
  };
}

export function customerOtpHash(phone, otp) {
  return crypto.createHash('sha256').update(`freewa:${phone}:${otp}`).digest('hex');
}

export function getCustomerOtpTtl() {
  return DEFAULT_OTP_TTL;
}
