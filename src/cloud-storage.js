const ACCOUNT_ID = String(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
const API_TOKEN = String(process.env.CLOUDFLARE_API_TOKEN || '').trim();
const BUCKET = String(process.env.CLOUDFLARE_R2_BUCKET || 'freewaotp-storage').trim();
const ENABLED = process.env.CLOUDFLARE_STORAGE_ENABLED === 'true' && Boolean(ACCOUNT_ID && API_TOKEN && BUCKET);
const BASE_URL = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/r2/buckets/${BUCKET}/objects`;

export function isCloudStorageEnabled() { return ENABLED; }

function objectUrl(key) {
  return `${BASE_URL}/${key.split('/').map(encodeURIComponent).join('/')}`;
}

export async function readRemoteJson(key) {
  if (!ENABLED) return null;
  const response = await fetch(objectUrl(key), { headers: { Authorization: `Bearer ${API_TOKEN}` } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Cloudflare R2 read failed (${response.status})`);
  return response.json();
}

export async function writeRemoteJson(key, value) {
  if (!ENABLED) return false;
  const response = await fetch(objectUrl(key), {
    method: 'PUT',
    headers: { Authorization: `Bearer ${API_TOKEN}`, 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(value, null, 2),
  });
  if (!response.ok) throw new Error(`Cloudflare R2 write failed (${response.status})`);
  return true;
}

export function persistRemoteJson(key, value) {
  if (!ENABLED) return;
  writeRemoteJson(key, value).catch((error) => console.error(`[Cloudflare storage] ${key}: ${error.message}`));
}
