import { createApiClient } from '@workshop/api-client';

const TOKEN_KEY = 'sbg_mobile_token';
const REFRESH_KEY = 'sbg_mobile_refresh_token';

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setStoredRefreshToken(token: string | null) {
  if (token) localStorage.setItem(REFRESH_KEY, token);
  else localStorage.removeItem(REFRESH_KEY);
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

const configuredApiUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL;
const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);

export const API_BASE_URL = configuredApiUrl ||
  (isLocalHost ? '/api/v1' : 'https://gathoni-workshop-api.onrender.com/api/v1');

export const SOCKET_BASE_URL =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SOCKET_URL ||
  (isLocalHost ? undefined : 'https://gathoni-workshop-api.onrender.com');

export const api = createApiClient({
  baseUrl: API_BASE_URL,
  getToken: getStoredToken,
});
