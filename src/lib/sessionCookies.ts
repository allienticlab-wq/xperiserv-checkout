import type { Request, Response } from 'express';

export const ADMIN_SESSION_COOKIE = 'allientic_adm_session';
export const CUSTOMER_SESSION_COOKIE = 'allientic_cust_session';

export function parseCookieHeader(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function getCookieValue(req: Request, name: string): string | null {
  const cookies = parseCookieHeader(req);
  const val = cookies[name];
  return val && val.length > 0 ? val : null;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token === 'cookie_session') return null;
  return token;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  if (origin.startsWith('https://')) return true;
  return false;
}

export function setSessionCookie(
  req: Request,
  res: Response,
  name: string,
  value: string,
  maxAgeMs: number,
): void {
  const maxAgeSec = Math.max(0, Math.floor(maxAgeMs / 1000));
  const secure = isSecureRequest(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response, name: string): void {
  const secure = isSecureRequest(req);
  const parts = [`${name}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

/**
 * Lightweight CSRF safeguard for cookie-authenticated mutating requests.
 * Safe methods (GET/HEAD/OPTIONS) always pass.
 * For mutations, requires either:
 *   - an X-Requested-With header (cannot be set by cross-site form posts or simple requests without CORS), OR
 *   - an Origin / Referer header whose host matches the request Host / X-Forwarded-Host.
 */
export function passesCookieCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const xrw = req.headers['x-requested-with'];
  if (typeof xrw === 'string' && xrw.trim().length > 0) {
    return true;
  }
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!rawHost) return false;

  const originHeader = String(req.headers.origin || '').trim();
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (originHost === rawHost) return true;
    } catch {
      return false;
    }
    return false;
  }

  const refererHeader = String(req.headers.referer || '').trim();
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      if (refererHost === rawHost) return true;
    } catch {
      return false;
    }
    return false;
  }

  return false;
}
