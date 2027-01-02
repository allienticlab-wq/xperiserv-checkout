// In-memory admin auth token manager & authenticated fetch helper.
// Never persists tokens to localStorage or sessionStorage.
// Never mutates window.fetch (which may be a getter-only property in sandboxed environments).

let currentAdminToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setInMemoryAdminToken(token: string | null) {
  currentAdminToken = token && token.trim() ? token.trim() : null;
}

export function getInMemoryAdminToken(): string | null {
  return currentAdminToken;
}

export function setOnAdminUnauthorized(cb: (() => void) | null) {
  onUnauthorizedCallback = cb;
}

function isSameOriginApiV1Url(input: RequestInfo | URL): string | null {
  try {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
    if (!rawUrl) return null;

    if (rawUrl.startsWith('/api/v1/')) {
      return rawUrl.split('?')[0];
    }

    if (typeof window !== 'undefined') {
      const parsed = new URL(rawUrl, window.location.origin);
      if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/v1/')) {
        return parsed.pathname;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function isPublicAuthPath(pathname: string): boolean {
  return (
    pathname.startsWith('/api/v1/auth/admin-login') ||
    pathname.startsWith('/api/v1/storefront') ||
    pathname.startsWith('/api/v1/checkout/email-verification') ||
    pathname.startsWith('/api/v1/pay/') ||
    pathname.startsWith('/api/v1/orders/track') ||
    pathname.startsWith('/api/v1/geo-currency') ||
    pathname === '/api/v1/policies' ||
    pathname.startsWith('/api/v1/health') ||
    pathname.startsWith('/api/v1/products/public')
  );
}

/**
 * Drop-in replacement for fetch() that attaches the active in-memory admin
 * Bearer token to same-origin /api/v1/ requests and triggers the unauthorized
 * callback when a protected admin endpoint responds with 401.
 */
export async function adminFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const apiPath = isSameOriginApiV1Url(input);
  if (!apiPath) {
    return globalThis.fetch(input, init);
  }

  const method = (
    init?.method ||
    (input instanceof Request ? input.method : 'GET')
  ).toUpperCase();

  const headers = new Headers(
    init?.headers || (input instanceof Request ? input.headers : undefined)
  );

  if (currentAdminToken && currentAdminToken !== 'cookie_session' && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${currentAdminToken}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'fetch');
  }

  const response = await globalThis.fetch(input, {
    ...init,
    credentials: init?.credentials || 'same-origin',
    headers,
  });

  if (
    response.status === 401 &&
    (currentAdminToken || apiPath === '/api/v1/platform/snapshot') &&
    apiPath !== '/api/v1/auth/admin-session' &&
    !isPublicAuthPath(apiPath) &&
    !(apiPath === '/api/v1/checkout-branding' && method === 'GET')
  ) {
    onUnauthorizedCallback?.();
  }

  return response;
}

/**
 * Deprecated no-op retained for backwards compatibility.
 * Callers should use adminFetch() directly instead of mutating window.fetch.
 */
export function installAdminFetchInterceptor() {
  // Intentionally does not overwrite window.fetch because some browsers and
  // sandboxed iframes define window.fetch as a getter-only property.
}

/**
 * Safely parses a fetch Response as JSON. If the server or reverse proxy
 * returned an HTML page (e.g. 502 Bad Gateway, 404, or SPA fallback), returns
 * a clear human-readable error object instead of throwing Unexpected token '<'.
 */
export async function safeParseJson<T = any>(
  response: Response
): Promise<T & { error?: string; __nonJson?: boolean }> {
  const rawText = await response.text();
  if (!rawText) {
    return {} as T & { error?: string; __nonJson?: boolean };
  }
  const trimmed = rawText.trim();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const looksHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html');

  if (!looksHtml) {
    try {
      return JSON.parse(rawText);
    } catch {
      // fall through to diagnostic error below
    }
  }

  let message =
    'Server returned an HTML page instead of a JSON API response. Verify your deployment is running the Express backend (server.ts) and redeploy.';
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    message = `Backend API is temporarily unreachable (HTTP ${response.status}). Check your Easypanel app logs and make sure the container is running on port 3000.`;
  } else if (response.status === 404) {
    message =
      'API endpoint was not found (HTTP 404). Make sure you deployed the latest code to Easypanel.';
  } else if (looksHtml && response.ok) {
    message =
      'Your hosting returned the frontend HTML page instead of the API. On Easypanel, make sure the app runs with Dockerfile / `npm start` (port 3000), not static-only hosting.';
  }

  return { error: message, __nonJson: true } as T & { error?: string; __nonJson?: boolean };
}
