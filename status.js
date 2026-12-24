import config from './web-config.js';

export const domain = 'crazydann.github.io';

// Public SDK endpoints only. Never send account data or forward Firebase errors to the page.
async function request(url, body) {
  try {
    const result = await fetch(url + '?key=' + encodeURIComponent(config.apiKey), {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(5000),
    });
    const data = await result.json();
    const error = Array.isArray(data) ? data.find((item) => item.error)?.error : data.error;
    if (result.ok && !error) return { code: 'ok', data };
    const reasons = error?.details?.map((item) => item.reason) || [];
    if (reasons.includes('SERVICE_DISABLED')) return { code: 'disabled' };
    if (reasons.some((reason) => reason?.startsWith('API_KEY_'))) return { code: 'key' };
    if (error?.message === 'CONFIGURATION_NOT_FOUND' || result.status === 404)
      return { code: 'missing' };
    if (error?.status === 'PERMISSION_DENIED') return { code: 'denied' };
    if (error?.status === 'RESOURCE_EXHAUSTED') return { code: 'quota' };
    if (error?.status === 'FAILED_PRECONDITION' && /index/i.test(error.message))
      return { code: 'index' };
    return { code: 'unknown' };
  } catch {
    return { code: 'network' };
  }
}

export async function checkAuth() {
  const { code, data } = await request('https://identitytoolkit.googleapis.com/v1/projects');
  if (code !== 'ok') return { auth: code, domain: 'unknown' };
  // This API lists authorized domains but does not guarantee Google sign-in is enabled.
  const domains = data?.authorizedDomains;
  if (!Array.isArray(domains)) return { auth: 'unknown', domain: 'unknown' };
  return { auth: 'ok', domain: domains.includes(domain) ? 'ok' : 'missing' };
}

export async function checkFeed(fields = []) {
  const url =
    'https://firestore.googleapis.com/v1/projects/' +
    config.projectId +
    '/databases/(default)/documents:runQuery';
  const { code, data } = await request(url, {
    structuredQuery: {
      select: { fields: [{ fieldPath: 'createdAt' }] },
      from: [{ collectionId: 'posts' }],
      where: {
        fieldFilter: { field: { fieldPath: 'deleted' }, op: 'EQUAL', value: { booleanValue: false } },
      },
      orderBy: fields.map((fieldPath) => ({ field: { fieldPath }, direction: 'DESCENDING' })),
      limit: 1,
    },
  });
  return code === 'ok' && !Array.isArray(data) ? 'unknown' : code;
}
