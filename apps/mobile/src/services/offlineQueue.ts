import { API_BASE_URL, getStoredToken } from './api.js';

export interface OfflineMutation {
  id: string;
  method: 'POST' | 'PATCH';
  path: string;
  body: unknown;
  createdAt: string;
  attempts: number;
  kind?: 'json' | 'attachment';
  file?: { name: string; type: string; base64: string };
}

const KEY = 'sbg_mobile_mutation_queue';

export function listOfflineMutations(): OfflineMutation[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]') as OfflineMutation[];
  } catch {
    return [];
  }
}

export function enqueueMutation(method: OfflineMutation['method'], path: string, body: unknown) {
  const mutation: OfflineMutation = {
    id: crypto.randomUUID(),
    method,
    path,
    body,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  const mutations = listOfflineMutations();
  mutations.push(mutation);
  localStorage.setItem(KEY, JSON.stringify(mutations));
  return mutation;
}

export function enqueueAttachment(path: string, file: { name: string; type: string; base64: string }) {
  const mutations = listOfflineMutations();
  mutations.push({
    id: crypto.randomUUID(),
    method: 'POST',
    path,
    body: null,
    createdAt: new Date().toISOString(),
    attempts: 0,
    kind: 'attachment',
    file,
  });
  localStorage.setItem(KEY, JSON.stringify(mutations));
}

export async function flushOfflineMutations(): Promise<{ sent: number; remaining: number }> {
  const remaining: OfflineMutation[] = [];
  const queued = listOfflineMutations();
  let sent = 0;

  for (const mutation of queued) {
    try {
      const token = getStoredToken();
      let init: RequestInit;
      if (mutation.kind === 'attachment' && mutation.file) {
        const binary = atob(mutation.file.base64);
        const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
        const form = new FormData();
        form.append('file', new Blob([bytes], { type: mutation.file.type }), mutation.file.name);
        init = {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        };
      } else {
        init = {
          method: mutation.method,
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(mutation.body),
        };
      }
      const response = await fetch(`${API_BASE_URL}${mutation.path}`, init);
      if (!response.ok) throw new Error(`Mutation failed (${response.status})`);
      sent += 1;
    } catch {
      remaining.push({ ...mutation, attempts: mutation.attempts + 1 });
    }
  }

  localStorage.setItem(KEY, JSON.stringify(remaining));
  return { sent, remaining: remaining.length };
}
