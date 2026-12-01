import { createApiClient } from '@workshop/api-client';

const TOKEN_KEY = 'sbg_mobile_token';

export function getStoredToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

export const api = createApiClient({
  baseUrl: '/api/v1',
  getToken: getStoredToken,
});

