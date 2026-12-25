import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isProductionMissingPassword,
  isAdminPasswordConfigured,
  verifyAdminPassword,
  signAdminToken,
  revokeAdminToken,
  extractAdminToken,
  setSessionCookie,
  clearSessionCookie,
  getAuthStatusForRequest,
  requireAdminAuth,
  checkLoginLockout,
  recordFailedLogin,
  clearFailedLogins,
  corsMiddleware,
  isIpAllowed,
  normalizeClientIp,
  securityHeadersMiddleware,
  parseCookies,
  signCustomerToken,
  verifyCustomerToken,
} from './auth.js';
import {
  DEFAULT_TEMPLATE,
  listApps,
  getAppById,
  getAppBySlug,
  findAppByApiKey,
  verifyAppApiKey,
  createApp,
  updateApp,
  createApiKeyForApp,
  revokeApiKeyForApp,
  rotateApiKey,
  deleteApp,
  recordAppStat,
  addLog,
  listLogs,
  getSummaryStats,
  getSettings,
  updateSettings,
  getSenderById,
} from './store.js';
import {
  normalizeCustomerPhone,
  createOrGetUser,
  getUserById,
  findUserByApiKey,
  sanitizeCustomer,
  listCustomers,
  updateCustomer,
  markUserLogin,
  reserveCustomerRequest,
  recordCustomerResult,
  createChallenge,
  consumeChallenge,
  addCustomerLog,
  listCustomerLogs,
  getCustomerStats,
  customerOtpHash,
  getCustomerOtpTtl,
  rotateCustomerApiKey,
  revokeCustomerApiKey,
} from './customer-store.js';
import {
  normalizePhone,
  generateOtp,
  renderOtpMessage,
  saveOtp,
  verifyOtp,
  checkRecipientCooldown,
  startRecipientCooldown,
} from './otp.js';
import {
  initWhatsApp,
  getWhatsAppStatus,
  getSenderPoolSnapshot,
  addAndPairSender,
  pairExistingSender,
  toggleSenderPause,
  updateSenderLabel,
  removeSender,
  sendWhatsAppMessage,
} from './whatsapp.js';
import { sendProviderOtp } from './provider-api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');

if (isProductionMissingPassword()) {
  console.warn('[SECURITY WARNING] NODE_ENV=production but ADMIN_PASSWORD is not set.');
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(corsMiddleware);
app.use(express.json({ limit: '128kb' }));
app.use(express.static(DIST_DIR));

function extractApiKey(req) {
  const direct = req.get('x-api-key');
  if (direct) return direct.trim();
  const auth = req.get('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function getBaseUrl(req) {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  return `${req.protocol}://${req.get('host')}`;
}

// Optional IP allowlist check for public API endpoints
function enforceApiIpAllowlist(req, res, next) {
  const settings = getSettings();
  if (!settings.ipAllowlistEnabled || settings.ipAllowlist.length === 0) {
    return next();
  }
  const clientIp = normalizeClientIp(req.ip || req.socket?.remoteAddress);
  if (!isIpAllowed(clientIp, settings.ipAllowlist)) {
    addLog({
      appName: 'Firewall',
      event: 'ip_blocked',
      status: 'err',
      detail: `Blocked IP ${clientIp}`,
    });
    return res.status(403).json({
      ok: false,
      error: 'Forbidden: client IP is not in the gateway allowlist.',
    });
  }
  return next();
}

// Rate limiters
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many login attempts. Please wait 15 minutes.' },
});

const sendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many OTP requests. Please try again later.' },
});

const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many verification attempts. Please try again later.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many pairing requests. Wait a moment and try again.' },
});

const ADMIN_PHONE = normalizeCustomerPhone(process.env.ADMIN_PHONE || '8930757407');
const SUPPORT_URL = process.env.SUPPORT_URL || 'mailto:support@freewaotp.com';

function extractCustomerToken(req) {
  const auth = req.get('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return parseCookies(req.headers?.cookie || '').freewa_customer_session || '';
}

function setCustomerCookie(res, session) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const maxAge = Math.floor(session.maxAgeMs / 1000);
  res.setHeader('Set-Cookie', `freewa_customer_session=${encodeURIComponent(session.token)}; Path=/; HttpOnly; SameSite=None; Max-Age=${maxAge}${secure}`);
}

function requireCustomerAuth(req, res, next) {
  const claims = verifyCustomerToken(extractCustomerToken(req));
  if (!claims?.userId) return res.status(401).json({ ok: false, authRequired: true, error: 'Customer login required.' });
  const user = getUserById(claims.userId);
  if (!user) return res.status(401).json({ ok: false, authRequired: true, error: 'Customer account not found.' });
  req.customer = user;
  return next();
}

function authenticateCustomerApi(req, res, next) {
  const direct = req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const user = findUserByApiKey(direct.trim());
  if (!user) return res.status(401).json({ ok: false, error: 'Unauthorized: invalid or missing customer API key.' });
  req.customer = user;
  return next();
}

function clearCustomerCookie(res) {
  res.setHeader('Set-Cookie', 'freewa_customer_session=; Path=/; HttpOnly; SameSite=None; Max-Age=0');
}

async function issuePortalOtp(phone, purpose) {
  const otp = generateOtp(6);
  await sendProviderOtp({ phone, otp });
  createChallenge({ phone, purpose, hash: customerOtpHash(phone, otp), ttlSeconds: getCustomerOtpTtl() });
  return getCustomerOtpTtl();
}

async function handleSendOtpForApp(targetApp, rawPhone, res, { isAdminTest = false } = {}) {
  const phone = normalizePhone(rawPhone);
  if (phone.length < 10 || phone.length > 15) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a valid mobile number (e.g. 9876543210 or 919876543210).',
    });
  }

  const settings = getSettings();
  const cooldown = checkRecipientCooldown(phone, settings.recipientCooldownSeconds);
  if (cooldown.limited) {
    return res.status(429).json({
      ok: false,
      error: `Please wait ${cooldown.retryAfter}s before requesting another OTP for this number.`,
      retryAfter: cooldown.retryAfter,
    });
  }

  const otp = generateOtp(targetApp.otpLength);
  const text = renderOtpMessage({
    template: targetApp.messageTemplate,
    appName: targetApp.name,
    otp,
    ttlSeconds: targetApp.otpTtlSeconds,
    otpStyle: targetApp.otpStyle,
    boldOtp: targetApp.boldOtp,
    spintaxEnabled: settings.spintaxEnabled,
  });

  try {
    const result = await sendWhatsAppMessage({ to: phone, text, otp });
    saveOtp(targetApp.id, phone, otp, targetApp.otpTtlSeconds);
    startRecipientCooldown(phone, settings.recipientCooldownSeconds);
    recordAppStat(targetApp.id, 'sent');
    addLog({
      appId: targetApp.id,
      appName: targetApp.name,
      senderLabel: result.senderLabel || '',
      event: 'otp_sent',
      status: 'ok',
      phone,
      detail: `Expires in ${Math.round(targetApp.otpTtlSeconds / 60)}m`,
    });

    // Security: NEVER expose the OTP or sender phone number in responses
    return res.json({
      ok: true,
      app: targetApp.slug,
      message: `OTP sent to +${phone} on WhatsApp.`,
      expiresIn: targetApp.otpTtlSeconds,
      messageId: result.id,
      ...(isAdminTest && result.senderLabel ? { sender: result.senderLabel } : {}),
    });
  } catch (err) {
    const status = err?.status || 502;
    recordAppStat(targetApp.id, 'failed');
    addLog({
      appId: targetApp.id,
      appName: targetApp.name,
      event: 'send_failed',
      status: 'err',
      phone,
      detail: err?.message || 'Send error',
    });
    return res.status(status).json({
      ok: false,
      error: err?.message || 'Failed to send WhatsApp OTP.',
    });
  }
}

function handleVerifyOtpForApp(targetApp, rawPhone, rawOtp, res) {
  const phone = normalizePhone(rawPhone);
  const otp = String(rawOtp ?? '').replace(/\s+/g, '');

  if (!phone || !otp) {
    return res.status(400).json({ ok: false, error: 'Phone number and OTP are required.' });
  }

  const check = verifyOtp(targetApp.id, phone, otp);
  if (!check.ok) {
    recordAppStat(targetApp.id, 'failed');
    addLog({
      appId: targetApp.id,
      appName: targetApp.name,
      event: 'verify_failed',
      status: 'warn',
      phone,
      detail: check.error,
    });
    return res.status(check.status).json({
      ok: false,
      verified: false,
      error: check.error,
      ...(check.attemptsLeft !== undefined ? { attemptsLeft: check.attemptsLeft } : {}),
    });
  }

  recordAppStat(targetApp.id, 'verified');
  addLog({
    appId: targetApp.id,
    appName: targetApp.name,
    event: 'otp_verified',
    status: 'ok',
    phone,
    detail: 'Verified successfully',
  });
  return res.json({
    ok: true,
    app: targetApp.slug,
    verified: true,
    message: 'OTP verified successfully.',
  });
}

// ---------- Health Endpoints ----------
function healthHandler(_req, res) {
  const wa = getWhatsAppStatus();
  res.json({
    ok: true,
    service: 'freewa-otp',
    provider: wa.provider,
    whatsappReady: wa.ready,
    activeSenders: wa.activeCount,
    totalSenders: wa.totalCount,
    status: wa.status,
  });
}
app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

// ---------- Customer Portal Auth ----------
app.get('/api/portal/config', (_req, res) => {
  res.json({ ok: true, brand: 'FreeWA-OTP', supportUrl: SUPPORT_URL });
});

app.post('/api/auth/customer/request-otp', loginLimiter, async (req, res) => {
  const phone = normalizeCustomerPhone(req.body?.phone);
  if (phone.length < 10 || phone.length > 15) return res.status(400).json({ ok: false, error: 'Enter a valid phone number.' });
  try {
    const expiresIn = await issuePortalOtp(phone, `customer_login:${phone}`);
    res.json({ ok: true, expiresIn, message: 'Login OTP sent.' });
  } catch (err) {
    res.status(err.status || 502).json({ ok: false, error: err.message || 'Could not send login OTP.' });
  }
});

app.post('/api/auth/customer/verify-otp', verifyLimiter, (req, res) => {
  const phone = normalizeCustomerPhone(req.body?.phone);
  const otp = String(req.body?.otp || '').replace(/\s+/g, '');
  const check = consumeChallenge({ phone, purpose: `customer_login:${phone}`, hash: customerOtpHash(phone, otp) });
  if (!check.ok) return res.status(check.status).json({ ok: false, error: check.error });
  const result = createOrGetUser(phone);
  markUserLogin(result.user);
  const session = signCustomerToken(result.user.id);
  addCustomerLog({ userId: result.user.id, event: 'customer_login', status: 'ok', detail: 'Customer signed in with OTP.' });
  setCustomerCookie(res, session);
  res.json({ ok: true, authenticated: true, user: sanitizeCustomer(result.user), apiKey: result.apiKey, expiresAt: session.expiresAt });
});

app.get('/api/auth/customer/me', requireCustomerAuth, (req, res) => {
  res.json({ ok: true, user: sanitizeCustomer(req.customer), supportUrl: SUPPORT_URL });
});

app.post('/api/auth/customer/logout', (_req, res) => {
  clearCustomerCookie(res);
  res.json({ ok: true });
});

app.post('/api/customer/api-key/rotate', requireCustomerAuth, (req, res) => {
  const result = rotateCustomerApiKey(req.customer);
  addCustomerLog({ userId: req.customer.id, event: 'api_key_rotated', status: 'warn', detail: 'Customer rotated their API key.' });
  res.json({ ok: true, user: result.user, apiKey: result.apiKey });
});

app.post('/api/customer/api-key/revoke', requireCustomerAuth, (req, res) => {
  const user = revokeCustomerApiKey(req.customer);
  addCustomerLog({ userId: req.customer.id, event: 'api_key_revoked', status: 'warn', detail: 'Customer revoked their API key.' });
  res.json({ ok: true, user, message: 'API key revoked. Issue a new key before making API requests.' });
});

app.post('/api/customer/support/appeal', requireCustomerAuth, (req, res) => {
  addCustomerLog({ userId: req.customer.id, event: 'support_appeal', status: 'warn', detail: String(req.body?.message || 'Customer requested a review.').slice(0, 300) });
  res.json({ ok: true, message: 'Your review request has been recorded. Please contact support for follow-up.' });
});

// ---------- Customer API (documented for integration) ----------
app.post('/api/v1/customer/send-otp', enforceApiIpAllowlist, sendLimiter, authenticateCustomerApi, async (req, res) => {
  const phone = normalizeCustomerPhone(req.body?.phone);
  if (phone.length < 10 || phone.length > 15) return res.status(400).json({ ok: false, error: 'Provide a valid mobile number.' });
  const reservation = reserveCustomerRequest(req.customer);
  if (!reservation.ok) return res.status(reservation.status).json({ ok: false, error: reservation.error });
  const otp = generateOtp(6);
  try {
    const result = await sendWhatsAppMessage({
      to: phone,
      otp,
      text: `Your FreeWA-OTP verification code is ${otp}. It expires in 5 minutes.`,
      ownerId: req.customer.id,
    });
    createChallenge({ phone, purpose: `customer_api:${req.customer.id}:${phone}`, hash: customerOtpHash(phone, otp), ttlSeconds: getCustomerOtpTtl() });
    addCustomerLog({ userId: req.customer.id, event: 'api_otp_sent', status: 'ok', detail: `OTP sent to ${phone.slice(-4)}.` });
    res.json({ ok: true, message: 'OTP sent.', expiresIn: getCustomerOtpTtl(), messageId: result.id || null });
  } catch (err) {
    recordCustomerResult(req.customer, false);
    addCustomerLog({ userId: req.customer.id, event: 'api_send_failed', status: 'err', detail: err.message });
    res.status(err.status || 502).json({ ok: false, error: err.message || 'OTP provider failed.' });
  }
});

// Customer sender management is strictly scoped to the signed-in customer.
app.get('/api/customer/senders', requireCustomerAuth, (_req, res) => {
  res.json({ ok: true, pool: getSenderPoolSnapshot(_req.customer.id) });
});

app.post('/api/customer/senders', requireCustomerAuth, authLimiter, async (req, res) => {
  try {
    const result = await addAndPairSender({
      label: req.body?.label,
      phone: req.body?.phone,
      ownerId: req.customer.id,
    });
    addCustomerLog({ userId: req.customer.id, event: 'sender_added', status: 'ok', detail: `Customer linked sender ${result.phone}.` });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err?.message || 'Failed to add sender.' });
  }
});

app.post('/api/customer/senders/:id/pair', requireCustomerAuth, authLimiter, async (req, res) => {
  const sender = getSenderById(req.params.id);
  if (!sender || sender.ownerId !== req.customer.id) return res.status(404).json({ ok: false, error: 'Sender not found.' });
  try {
    const result = await pairExistingSender(req.params.id, req.body?.phone);
    res.json({ ok: true, ...result, pool: getSenderPoolSnapshot(req.customer.id) });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err?.message || 'Failed to pair sender.' });
  }
});

app.patch('/api/customer/senders/:id', requireCustomerAuth, async (req, res) => {
  const sender = getSenderById(req.params.id);
  if (!sender || sender.ownerId !== req.customer.id) return res.status(404).json({ ok: false, error: 'Sender not found.' });
  try {
    let pool = null;
    if (typeof req.body?.paused === 'boolean') pool = await toggleSenderPause(req.params.id, req.body.paused);
    if (req.body?.label !== undefined) pool = await updateSenderLabel(req.params.id, req.body.label);
    res.json({ ok: true, pool: getSenderPoolSnapshot(req.customer.id) || pool });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err?.message || 'Update failed.' });
  }
});

app.delete('/api/customer/senders/:id', requireCustomerAuth, async (req, res) => {
  const sender = getSenderById(req.params.id);
  if (!sender || sender.ownerId !== req.customer.id) return res.status(404).json({ ok: false, error: 'Sender not found.' });
  try {
    const pool = await removeSender(req.params.id);
    addCustomerLog({ userId: req.customer.id, event: 'sender_removed', status: 'warn', detail: `Customer removed sender ${sender.phone || sender.label}.` });
    res.json({ ok: true, pool: getSenderPoolSnapshot(req.customer.id) || pool });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err?.message || 'Delete failed.' });
  }
});

app.post('/api/v1/customer/verify-otp', verifyLimiter, authenticateCustomerApi, (req, res) => {
  const phone = normalizeCustomerPhone(req.body?.phone);
  const otp = String(req.body?.otp || '').replace(/\s+/g, '');
  const check = consumeChallenge({ phone, purpose: `customer_api:${req.customer.id}:${phone}`, hash: customerOtpHash(phone, otp) });
  if (!check.ok) {
    recordCustomerResult(req.customer, false);
    return res.status(check.status).json({ ok: false, verified: false, error: check.error });
  }
  recordCustomerResult(req.customer, true);
  addCustomerLog({ userId: req.customer.id, event: 'api_otp_verified', status: 'ok', detail: `OTP verified for ${phone.slice(-4)}.` });
  res.json({ ok: true, verified: true, message: 'OTP verified successfully.' });
});

// ---------- Admin Auth Endpoints (Public) ----------
app.get('/api/admin/auth/status', (req, res) => {
  res.json({ ok: true, ...getAuthStatusForRequest(req) });
});

app.post('/api/admin/auth/login', loginLimiter, (req, res) => {
  if (isProductionMissingPassword()) {
    return res.status(503).json({
      ok: false,
      error: 'Server misconfigured: ADMIN_PASSWORD must be configured in production.',
    });
  }

  if (!isAdminPasswordConfigured()) {
    return res.json({ ok: true, required: false, authenticated: true });
  }

  const clientIp = normalizeClientIp(req.ip || req.socket?.remoteAddress);
  const lock = checkLoginLockout(clientIp);
  if (lock.locked) {
    return res.status(429).json({
      ok: false,
      error: `Account temporarily locked due to failed attempts. Retry in ${lock.retryAfterSeconds}s.`,
      retryAfter: lock.retryAfterSeconds,
    });
  }

  const password = req.body?.password || '';
  if (!verifyAdminPassword(password)) {
    recordFailedLogin(clientIp);
    addLog({
      appName: 'Admin Auth',
      event: 'admin_login_failed',
      status: 'err',
      detail: `Failed login from ${clientIp}`,
    });
    return res.status(401).json({ ok: false, error: 'Invalid admin password.' });
  }

  clearFailedLogins(clientIp);
  const session = signAdminToken();
  setSessionCookie(res, session.token, session.maxAgeMs);
  addLog({
    appName: 'Admin Auth',
    event: 'admin_login',
    status: 'ok',
    detail: `Signed in from ${clientIp}`,
  });

  return res.json({
    ok: true,
    authenticated: true,
    token: session.token,
    expiresAt: session.expiresAt,
  });
});

app.post('/api/admin/auth/request-otp', loginLimiter, async (req, res) => {
  try {
    const expiresIn = await issuePortalOtp(ADMIN_PHONE, `admin_login:${ADMIN_PHONE}`);
    res.json({ ok: true, expiresIn, message: 'Admin OTP sent.' });
  } catch (err) {
    res.status(err.status || 502).json({ ok: false, error: err.message || 'Could not send admin OTP.' });
  }
});

app.post('/api/admin/auth/verify-otp', verifyLimiter, (req, res) => {
  const otp = String(req.body?.otp || '').replace(/\s+/g, '');
  const check = consumeChallenge({ phone: ADMIN_PHONE, purpose: `admin_login:${ADMIN_PHONE}`, hash: customerOtpHash(ADMIN_PHONE, otp) });
  if (!check.ok) return res.status(check.status).json({ ok: false, error: check.error });
  const session = signAdminToken();
  setSessionCookie(res, session.token, session.maxAgeMs);
  addLog({ appName: 'Admin Auth', event: 'admin_otp_login', status: 'ok', detail: 'Admin signed in with OTP.' });
  res.json({ ok: true, authenticated: true, token: session.token, expiresAt: session.expiresAt });
});

app.post('/api/admin/auth/logout', (req, res) => {
  const token = extractAdminToken(req);
  if (token) revokeAdminToken(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ---------- Public Protected API v1 (Strictly requires x-api-key) ----------
function authenticateAppSlug(req, res, next) {
  const providedKey = extractApiKey(req);
  const targetApp = getAppBySlug(req.params.slug);
  const matchedKey = providedKey && targetApp ? verifyAppApiKey(targetApp, providedKey) : null;

  if (!matchedKey) {
    addLog({
      appId: targetApp?.id || null,
      appName: targetApp?.name || req.params.slug || 'Unknown',
      event: 'invalid_key',
      status: 'err',
      detail: providedKey ? 'Invalid API key' : 'Missing API key',
    });
    return res.status(401).json({
      ok: false,
      error: 'Unauthorized: invalid or missing API key for this endpoint.',
    });
  }

  req.targetApp = targetApp;
  req.matchedApiKey = matchedKey;
  return next();
}

function authenticateByKeyOnly(req, res, next) {
  const providedKey = extractApiKey(req);
  const targetApp = findAppByApiKey(providedKey);

  if (!targetApp) {
    addLog({
      appName: 'Gateway',
      event: 'invalid_key',
      status: 'err',
      detail: providedKey ? 'Invalid API key' : 'Missing API key',
    });
    return res.status(401).json({
      ok: false,
      error: 'Unauthorized: invalid or missing x-api-key.',
    });
  }

  req.targetApp = targetApp;
  return next();
}

app.post('/api/v1/apps/:slug/send-otp', enforceApiIpAllowlist, sendLimiter, authenticateAppSlug, (req, res) => {
  handleSendOtpForApp(req.targetApp, req.body?.phone, res);
});

app.post('/api/v1/apps/:slug/verify-otp', enforceApiIpAllowlist, verifyLimiter, authenticateAppSlug, (req, res) => {
  handleVerifyOtpForApp(req.targetApp, req.body?.phone, req.body?.otp, res);
});

app.post('/api/v1/send-otp', enforceApiIpAllowlist, sendLimiter, authenticateByKeyOnly, (req, res) => {
  handleSendOtpForApp(req.targetApp, req.body?.phone, res);
});

app.post('/api/v1/verify-otp', enforceApiIpAllowlist, verifyLimiter, authenticateByKeyOnly, (req, res) => {
  handleVerifyOtpForApp(req.targetApp, req.body?.phone, req.body?.otp, res);
});

// ---------- Protected Admin Dashboard API ----------
app.get('/api/admin/overview', requireAdminAuth, (req, res) => {
  res.json({
    ok: true,
    baseUrl: getBaseUrl(req),
    passwordProtected: isAdminPasswordConfigured(),
    defaultTemplate: DEFAULT_TEMPLATE,
    whatsapp: getWhatsAppStatus(),
    pool: getSenderPoolSnapshot(),
    settings: getSettings(),
    stats: getSummaryStats(),
    customers: getCustomerStats(),
    apps: listApps(),
    logs: listLogs(50),
  });
});

// Customer administration: the admin role can inspect, limit, suspend, and restore accounts.
app.get('/api/admin/customers', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, customers: listCustomers(), stats: getCustomerStats() });
});

app.get('/api/admin/customers/:id/logs', requireAdminAuth, (req, res) => {
  res.json({ ok: true, logs: listCustomerLogs(req.params.id) });
});

app.get('/api/admin/customer-logs', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, logs: listCustomerLogs() });
});

app.patch('/api/admin/customers/:id', requireAdminAuth, (req, res) => {
  const updated = updateCustomer(req.params.id, req.body || {});
  if (!updated) return res.status(404).json({ ok: false, error: 'Customer not found.' });
  addCustomerLog({ userId: req.params.id, event: 'admin_account_update', status: 'warn', detail: `Admin updated account: ${JSON.stringify(req.body || {})}` });
  addLog({ appName: 'Customer Admin', event: 'customer_updated', status: 'warn', detail: `Updated customer ${req.params.id}` });
  res.json({ ok: true, customer: updated });
});

// Multi-Sender Pool Management
app.get('/api/admin/senders', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, pool: getSenderPoolSnapshot(), whatsapp: getWhatsAppStatus() });
});

app.post('/api/admin/senders', requireAdminAuth, authLimiter, async (req, res) => {
  try {
    const result = await addAndPairSender({
      label: req.body?.label,
      phone: req.body?.phone,
    });
    res.status(201).json({ ok: true, ...result, whatsapp: getWhatsAppStatus() });
  } catch (err) {
    res.status(err.status || 500).json({
      ok: false,
      error: err?.message || 'Failed to add and pair sender.',
    });
  }
});

app.post('/api/admin/senders/:id/pair', requireAdminAuth, authLimiter, async (req, res) => {
  try {
    const result = await pairExistingSender(req.params.id, req.body?.phone);
    res.json({ ok: true, ...result, whatsapp: getWhatsAppStatus() });
  } catch (err) {
    res.status(err.status || 500).json({
      ok: false,
      error: err?.message || 'Failed to generate pairing code.',
    });
  }
});

app.patch('/api/admin/senders/:id', requireAdminAuth, async (req, res) => {
  try {
    let pool = null;
    if (typeof req.body?.paused === 'boolean') {
      pool = await toggleSenderPause(req.params.id, req.body.paused);
    }
    if (req.body?.label !== undefined) {
      pool = await updateSenderLabel(req.params.id, req.body.label);
    }
    res.json({ ok: true, pool: pool || getSenderPoolSnapshot(), whatsapp: getWhatsAppStatus() });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err?.message || 'Update failed.' });
  }
});

app.delete('/api/admin/senders/:id', requireAdminAuth, async (req, res) => {
  try {
    const pool = await removeSender(req.params.id);
    res.json({ ok: true, pool, whatsapp: getWhatsAppStatus() });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err?.message || 'Delete failed.' });
  }
});

// Settings (Anti-ban & Security)
app.get('/api/admin/settings', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, settings: getSettings() });
});

app.patch('/api/admin/settings', requireAdminAuth, (req, res) => {
  const settings = updateSettings(req.body || {});
  addLog({
    appName: 'Security',
    event: 'settings_updated',
    status: 'ok',
    detail: 'Updated anti-ban / security settings',
  });
  res.json({ ok: true, settings });
});

// Apps Management
app.get('/api/admin/apps', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, apps: listApps() });
});

app.post('/api/admin/apps', requireAdminAuth, (req, res) => {
  try {
    const result = createApp(req.body);
    addLog({
      appId: result.app.id,
      appName: result.app.name,
      event: 'app_created',
      status: 'ok',
      detail: `Endpoint /api/v1/apps/${result.app.slug}`,
    });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message });
  }
});

app.patch('/api/admin/apps/:id', requireAdminAuth, (req, res) => {
  try {
    const updated = updateApp(req.params.id, req.body);
    addLog({
      appId: updated.id,
      appName: updated.name,
      event: 'app_updated',
      status: 'ok',
      detail: 'Updated settings or message template',
    });
    res.json({ ok: true, app: updated });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/apps/:id/keys', requireAdminAuth, (req, res) => {
  try {
    const result = createApiKeyForApp(req.params.id, req.body?.name);
    addLog({
      appId: result.app.id,
      appName: result.app.name,
      event: 'key_created',
      status: 'ok',
      detail: `Created key "${result.key.name}"`,
    });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/apps/:id/keys/:keyId', requireAdminAuth, (req, res) => {
  try {
    const result = revokeApiKeyForApp(req.params.id, req.params.keyId);
    addLog({
      appId: result.app.id,
      appName: result.app.name,
      event: 'key_revoked',
      status: 'warn',
      detail: `Revoked key "${result.removedKey.name}"`,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/apps/:id/rotate-key', requireAdminAuth, (req, res) => {
  try {
    const result = rotateApiKey(req.params.id);
    addLog({
      appId: result.app.id,
      appName: result.app.name,
      event: 'key_rotated',
      status: 'warn',
      detail: 'Previous API key revoked',
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message });
  }
});

app.delete('/api/admin/apps/:id', requireAdminAuth, (req, res) => {
  try {
    const removed = deleteApp(req.params.id);
    addLog({
      appName: removed.name,
      event: 'app_deleted',
      status: 'warn',
      detail: `Removed /api/v1/apps/${removed.slug}`,
    });
    res.json({ ok: true, app: removed });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message });
  }
});

// Dashboard Test Console endpoints
app.post('/api/admin/apps/:id/test-send-otp', requireAdminAuth, sendLimiter, (req, res) => {
  const targetApp = getAppById(req.params.id);
  if (!targetApp) {
    return res.status(404).json({ ok: false, error: 'App not found.' });
  }
  handleSendOtpForApp(targetApp, req.body?.phone, res, { isAdminTest: true });
});

app.post('/api/admin/apps/:id/test-verify-otp', requireAdminAuth, verifyLimiter, (req, res) => {
  const targetApp = getAppById(req.params.id);
  if (!targetApp) {
    return res.status(404).json({ ok: false, error: 'App not found.' });
  }
  handleVerifyOtpForApp(targetApp, req.body?.phone, req.body?.otp, res);
});

app.get('/api/admin/logs', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, logs: listLogs(50), stats: getSummaryStats() });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'API route not found.' });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`FreeWA-OTP running on port ${PORT} (env: ${process.env.NODE_ENV || 'development'})`);
  initWhatsApp().catch((err) => console.error('WhatsApp startup failed:', err));
});
