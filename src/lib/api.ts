const API_BASE = import.meta.env.VITE_API_BASE || '/api';

class ApiError extends Error {
  constructor(public status: number, message: string, public data?: any) {
    super(message);
    this.name = 'ApiError';
  }
}

type AuthScope = 'admin' | 'customer' | 'none';

/**
 * Session JWTs now live in HttpOnly cookies set by the API. Remove any tokens
 * left behind in localStorage by older builds so XSS payloads cannot read
 * them.
 */
function purgeLegacyStoredTokens() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('admin_auth_token');
  } catch {
    // Storage may be unavailable in private windows.
  }
}

if (typeof window !== 'undefined') {
  purgeLegacyStoredTokens();
}

function isAdminEndpoint(endpoint: string) {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  return (
    path.startsWith('/admin')
    || path.startsWith('/pos')
    || endpoint.startsWith('/auth?action=session')
    || endpoint.startsWith('/auth?action=admin')
  );
}

function resolveScope(endpoint: string, scopeOverride?: AuthScope | null): AuthScope {
  if (scopeOverride === null || scopeOverride === 'none') return 'none';
  if (scopeOverride === 'admin' || scopeOverride === 'customer') return scopeOverride;
  return isAdminEndpoint(endpoint) ? 'admin' : 'customer';
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  scopeOverride?: AuthScope | null,
): Promise<T> {
  purgeLegacyStoredTokens();

  // Passing null or 'none' explicitly requests a guest/public call that
  // ignores any ambient login cookies.
  const scope = resolveScope(endpoint, scopeOverride);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
    'X-Auth-Scope': scope,
  };

  const userId = localStorage.getItem('user_id');
  if (userId) {
    headers['x-user-id'] = userId;
  } else {
    let sessionId = localStorage.getItem('session_id');
    if (!sessionId) {
      sessionId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID()
        : 'sess_' + Math.random().toString(36).substring(2) + Date.now().toString(36);
      localStorage.setItem('session_id', sessionId);
    }
    headers['x-session-id'] = sessionId;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30_000); // 30 second timeout
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      // Respect normal HTTP caching for public reads. Sensitive authenticated
      // endpoints set their own private/no-store response policy server-side.
      cache: options.cache,
      headers,
      // Same-origin requests send the HttpOnly session cookies.
      credentials: 'same-origin',
      signal: controller.signal,
    });
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err?.name === 'AbortError') {
      throw new ApiError(408, 'Request timed out. Please check your connection and try again.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if ((response.status === 401 || response.status === 403) && typeof window !== 'undefined') {
      // A rejected admin session must not leave the administration UI looking
      // authenticated. Customer 403s intentionally retain their session.
      if (scope === 'admin') {
        localStorage.removeItem('admin_session');
        window.dispatchEvent(new CustomEvent('cr-auth-expired', { detail: { tokenKey: 'admin_auth_token' } }));
      } else if (scope === 'customer' && response.status === 401) {
        localStorage.removeItem('user_id');
        localStorage.removeItem('cr_user_profile');
        window.dispatchEvent(new CustomEvent('cr-auth-expired', { detail: { tokenKey: 'auth_token' } }));
      }
    }
    throw new ApiError(response.status, data.error || 'Request failed', data);
  }

  return data;
}

export const api = {
  get: <T>(endpoint: string, scope?: AuthScope | null) => request<T>(endpoint, { method: 'GET' }, scope),
  post: <T>(endpoint: string, body: any, scope?: AuthScope | null) => request<T>(endpoint, {
    method: 'POST',
    body: JSON.stringify(body),
  }, scope),
  patch: <T>(endpoint: string, body: any, scope?: AuthScope | null) => request<T>(endpoint, {
    method: 'PATCH',
    body: JSON.stringify(body),
  }, scope),
  delete: <T>(endpoint: string, scope?: AuthScope | null) => request<T>(endpoint, { method: 'DELETE' }, scope),
};

export { ApiError };
