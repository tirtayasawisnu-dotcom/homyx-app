import { createRemoteJWKSet, jwtVerify } from 'jose';

interface Env {
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_DATABASE_ID?: string;
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_ZONE_ID?: string;
}

interface CFPagesContext<E = Env> {
  request: Request;
  env: E;
}

const DEFAULT_PROJECT_ID = 'gen-lang-client-0221162068';
const DEFAULT_DATABASE_ID = 'ai-studio-9aed2c2a-ba31-46b2-ac32-e79fb9c5ae8d';
const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'tirtayasawisnu@gmail.com';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

async function verifySuperAdminCaller(
  token: string,
  projectId: string,
  databaseId: string
): Promise<{ uid: string; email: string }> {
  const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
  });

  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  const emailVerified = payload.email_verified === true;

  if (!uid || !emailVerified) {
    throw new Error('Token autentikasi tidak valid atau email belum terverifikasi.');
  }

  if (email === BOOTSTRAP_SUPER_ADMIN_EMAIL) {
    return { uid, email };
  }

  // Fallback: verify role in user_mappings using the caller's own Bearer token
  const mappingUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/user_mappings/${encodeURIComponent(uid)}`;

  const res = await fetch(mappingUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    throw new Error('Akses ditolak: akun bukan Super Admin.');
  }

  const docJson = (await res.json()) as {
    fields?: { role?: { stringValue?: string } };
  };
  const roleVal = docJson.fields?.role?.stringValue || '';
  if (roleVal !== 'super_admin' && roleVal !== 'superadmin') {
    throw new Error('Akses ditolak: hak Super Admin diperlukan.');
  }

  return { uid, email };
}

async function fetchCloudinaryTelemetry(env: Env) {
  const cloudName = (env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (env.CLOUDINARY_API_SECRET || '').trim();

  const missingVars: string[] = [];
  if (!cloudName) missingVars.push('CLOUDINARY_CLOUD_NAME');
  if (!apiKey) missingVars.push('CLOUDINARY_API_KEY');
  if (!apiSecret) missingVars.push('CLOUDINARY_API_SECRET');

  if (missingVars.length > 0) {
    return {
      configured: false,
      cloudName: cloudName || null,
      missingVars,
      error: null,
    };
  }

  try {
    const basicToken = btoa(`${apiKey}:${apiSecret}`);
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/usage`,
      {
        headers: {
          Authorization: `Basic ${basicToken}`,
          Accept: 'application/json',
        },
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return {
        configured: true,
        cloudName,
        missingVars: [],
        error: `Cloudinary API error (${res.status}): ${errText.slice(0, 180)}`,
      };
    }

    const data = (await res.json()) as Record<string, unknown>;
    const storage = (data.storage || {}) as Record<string, unknown>;
    const bandwidth = (data.bandwidth || {}) as Record<string, unknown>;
    const transformations = (data.transformations || {}) as Record<string, unknown>;
    const objects = (data.objects || {}) as Record<string, unknown>;
    const credits = (data.credits || {}) as Record<string, unknown>;

    return {
      configured: true,
      cloudName,
      missingVars: [],
      error: null,
      plan: typeof data.plan === 'string' ? data.plan : 'Free',
      lastUpdated: typeof data.last_updated === 'string' ? data.last_updated : null,
      storageBytes: asNumber(storage.usage),
      storageLimitBytes: asNumber(storage.limit),
      bandwidthBytes: asNumber(bandwidth.usage),
      bandwidthLimitBytes: asNumber(bandwidth.limit),
      transformationsUsage: asNumber(transformations.usage),
      transformationsLimit: asNumber(transformations.limit),
      objectsUsage: asNumber(objects.usage),
      objectsLimit: asNumber(objects.limit),
      creditsUsage: asNumber(credits.usage),
      creditsLimit: asNumber(credits.limit),
      creditsUsedPercent: asNumber(credits.used_percent),
      resourcesCount: asNumber(data.resources),
      derivedResourcesCount: asNumber(data.derived_resources),
    };
  } catch (err) {
    return {
      configured: true,
      cloudName,
      missingVars: [],
      error: err instanceof Error ? err.message : 'Gagal menghubungi API Cloudinary.',
    };
  }
}

async function fetchCloudflareTelemetry(env: Env) {
  const token = (env.CLOUDFLARE_API_TOKEN || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  const zoneId = (env.CLOUDFLARE_ZONE_ID || '').trim().replace(/^["']|["']$/g, '');

  const missingVars: string[] = [];
  if (!token) missingVars.push('CLOUDFLARE_API_TOKEN');
  if (!zoneId) missingVars.push('CLOUDFLARE_ZONE_ID');

  if (missingVars.length > 0) {
    return {
      configured: false,
      zoneId: zoneId || null,
      missingVars,
      error: null,
    };
  }

  const now = new Date();
  const since24h = new Date(now.getTime() - 24 * 3600 * 1000);
  const sinceDate = since24h.toISOString().slice(0, 10);
  const untilDate = now.toISOString().slice(0, 10);

  const trafficQuery = `
    query ZoneTraffic($zoneTag: string!, $sinceDate: Date!, $untilDate: Date!) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          httpRequests1dGroups(
            limit: 7
            filter: { date_geq: $sinceDate, date_leq: $untilDate }
            orderBy: [date_ASC]
          ) {
            dimensions { date }
            sum {
              requests
              cachedRequests
              bytes
              cachedBytes
              threats
              pageViews
            }
            uniq {
              uniques
            }
          }
        }
      }
    }
  `;

  try {
    const trafficRes = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: trafficQuery,
        variables: {
          zoneTag: zoneId,
          sinceDate,
          untilDate,
        },
      }),
    });

    if (!trafficRes.ok) {
      const errText = await trafficRes.text();
      const friendlyHint = errText.includes('9106')
        ? ' Pastikan CLOUDFLARE_API_TOKEN diisi Scoped API Token (bukan Global API Key / bukan Token ID) dari My Profile → API Tokens dengan izin Zone → Analytics → Read untuk domain homyx.id.'
        : '';
      return {
        configured: true,
        zoneId,
        missingVars: [],
        error: `Cloudflare API error (${trafficRes.status}): ${errText.slice(0, 180)}${friendlyHint}`,
      };
    }

    const trafficJson = (await trafficRes.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        viewer?: {
          zones?: Array<{
            httpRequests1dGroups?: Array<{
              dimensions?: { date?: string };
              sum?: {
                requests?: number;
                cachedRequests?: number;
                bytes?: number;
                cachedBytes?: number;
                threats?: number;
                pageViews?: number;
              };
              uniq?: { uniques?: number };
            }>;
          }>;
        };
      };
    };

    if (Array.isArray(trafficJson.errors) && trafficJson.errors.length > 0) {
      return {
        configured: true,
        zoneId,
        missingVars: [],
        error: trafficJson.errors.map((e) => e.message).filter(Boolean).join('; ') || 'Query GraphQL Cloudflare gagal.',
      };
    }

    const groups = trafficJson.data?.viewer?.zones?.[0]?.httpRequests1dGroups || [];
    let requestsTotal = 0;
    let cachedRequestsTotal = 0;
    let bytesTotal = 0;
    let cachedBytesTotal = 0;
    let threatsTotal = 0;
    let pageViewsTotal = 0;
    let uniquesTotal = 0;

    for (const g of groups) {
      requestsTotal += g.sum?.requests ?? 0;
      cachedRequestsTotal += g.sum?.cachedRequests ?? 0;
      bytesTotal += g.sum?.bytes ?? 0;
      cachedBytesTotal += g.sum?.cachedBytes ?? 0;
      threatsTotal += g.sum?.threats ?? 0;
      pageViewsTotal += g.sum?.pageViews ?? 0;
      uniquesTotal += g.uniq?.uniques ?? 0;
    }

    // Optional WAF events probe (adaptive dataset may require Pro/paid zone or Firewall Analytics scope)
    let wafAvailable = false;
    let wafNote: string | null = null;
    let wafEvents: Array<{ action: string; count: number }> = [];

    try {
      const wafQuery = `
        query ZoneWaf($zoneTag: string!, $sinceIso: Time!, $untilIso: Time!) {
          viewer {
            zones(filter: { zoneTag: $zoneTag }) {
              firewallEventsAdaptiveGroups(
                limit: 10
                filter: { datetime_geq: $sinceIso, datetime_leq: $untilIso }
              ) {
                count
                dimensions {
                  action
                }
              }
            }
          }
        }
      `;
      const wafRes = await fetch('https://api.cloudflare.com/client/v4/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query: wafQuery,
          variables: {
            zoneTag: zoneId,
            sinceIso: since24h.toISOString(),
            untilIso: now.toISOString(),
          },
        }),
      });
      if (wafRes.ok) {
        const wafJson = (await wafRes.json()) as {
          errors?: Array<{ message?: string }>;
          data?: {
            viewer?: {
              zones?: Array<{
                firewallEventsAdaptiveGroups?: Array<{
                  count?: number;
                  dimensions?: { action?: string };
                }>;
              }>;
            };
          };
        };
        if (Array.isArray(wafJson.errors) && wafJson.errors.length > 0) {
          wafNote =
            'Detail log blokir firewallEventsAdaptiveGroups tidak tersedia di paket Cloudflare Zone / token ini; metrik Threats harian tetap aktif.';
        } else {
          wafAvailable = true;
          const items = wafJson.data?.viewer?.zones?.[0]?.firewallEventsAdaptiveGroups || [];
          wafEvents = items.map((item) => ({
            action: item.dimensions?.action || 'unknown',
            count: item.count ?? 0,
          }));
        }
      }
    } catch {
      wafNote = 'Probe detail event WAF dilewati; ringkasan threats harian tetap ditampilkan.';
    }

    return {
      configured: true,
      zoneId,
      missingVars: [],
      error: null,
      windowLabel: `${sinceDate} s.d. ${untilDate}`,
      requestsTotal,
      cachedRequestsTotal,
      bytesTotal,
      cachedBytesTotal,
      threatsTotal,
      pageViewsTotal,
      uniquesTotal,
      wafAvailable,
      wafNote,
      wafEvents,
    };
  } catch (err) {
    return {
      configured: true,
      zoneId,
      missingVars: [],
      error: err instanceof Error ? err.message : 'Gagal menghubungi Cloudflare GraphQL Analytics.',
    };
  }
}

export async function onRequest(context: CFPagesContext<Env>): Promise<Response> {
  if (context.request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed. Use GET.' }, 405);
  }

  const authHeader = context.request.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return jsonResponse({ error: 'Header Authorization Bearer diperlukan.' }, 401);
  }

  const projectId = (context.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const databaseId = (context.env.FIREBASE_DATABASE_ID || DEFAULT_DATABASE_ID).trim();

  try {
    await verifySuperAdminCaller(match[1].trim(), projectId, databaseId);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Autentikasi gagal.' },
      403
    );
  }

  const [cloudinary, cloudflare] = await Promise.all([
    fetchCloudinaryTelemetry(context.env),
    fetchCloudflareTelemetry(context.env),
  ]);

  return jsonResponse({
    fetchedAt: new Date().toISOString(),
    cloudinary,
    cloudflare,
  });
}
