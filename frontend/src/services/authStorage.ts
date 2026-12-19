import type { AuthSession } from '../types/api';

const AUTH_SESSION_STORAGE_KEY = 'tribunapay:auth:session:v1';

export function loadAuthSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.token || !parsed?.user?.role || !parsed?.expiresAt) {
      sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      return null;
    }
    if (Date.parse(parsed.expiresAt) <= Date.now()) {
      sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession): void {
  try {
    sessionStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAuthSession(): void {
  try {
    sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
