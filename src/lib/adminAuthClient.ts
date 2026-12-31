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

  if (currentAdminToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${currentAdminToken}`);
  }

  const response = await globalThis.fetch(input, { ...init, headers });

  if (
    response.status === 401 &&
    currentAdminToken &&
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
