import type { ApiError } from './types';
import { handleMockRequest } from '../mocks/mockRouter';

export const TOKEN_STORAGE_KEY = 'knovi_ai_token';
export const DEMO_USER_STORAGE_KEY = 'knovi_ai_demo_user';
const SLOW_REQUEST_MS = 2800;

export function isDemoMode(): boolean {
  if (import.meta.env.MODE === 'test' && import.meta.env.VITE_FORCE_DEMO_IN_TEST !== 'true') {
    return false;
  }
  return import.meta.env.VITE_USE_MOCKS === 'true';
}

export class AppApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AppApiError';
    this.status = status;
    this.code = code;
  }
}

type UnauthorizedHandler = () => void;
type SlowStateHandler = (isWaking: boolean) => void;

let onUnauthorized: UnauthorizedHandler | null = null;
let onSlowState: SlowStateHandler | null = null;
let hasCompletedFirstRequest = false;
let activeSlowTimers = 0;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

export function setSlowStateHandler(handler: SlowStateHandler | null): void {
  onSlowState = handler;
}

export function resetWakeTracker(): void {
  hasCompletedFirstRequest = false;
  activeSlowTimers = 0;
  onSlowState?.(false);
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write failures in restricted environments
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL?.trim();
  if (!configured) {
    return import.meta.env.MODE === 'development' && !isDemoMode() ? '/api' : '';
  }
  if (configured === '/api') return '/api';
  return configured.replace(/\/+$/, '');
}

function buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const full = `${base}${normalizedPath}`;
  if (!query) return full;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${full}?${qs}` : full;
}

function statusFallbackMessage(status: number): string {
  switch (status) {
    case 400:
      return 'Action needed: the request was invalid. Review your input and try again.';
    case 401:
      return 'Action needed: your session has expired. Sign in again to continue.';
    case 404:
      return 'Not found: this item may have been moved or deleted. Refresh the page and try again.';
    case 409:
      return 'Conflict detected: this item already exists or was updated elsewhere. Refresh and try again.';
    case 413:
      return 'Action needed: the file is too large. Upload a file smaller than 10 MB.';
    case 415:
      return 'Action needed: unsupported file type. Upload a PDF, DOCX, PPTX, TXT, or MD file.';
    case 422:
      return 'Action needed: some fields could not be processed. Check the values and try again.';
    case 429:
      return 'Too many requests: please wait a moment before trying again.';
    case 503:
      return 'Server temporarily unavailable: it may be restarting. Wait a few seconds and retry.';
    default:
      if (status >= 500) {
        return 'Something went wrong on the server. Wait a moment and try again.';
      }
      return 'Request failed. Please try again.';
  }
}

async function parseErrorResponse(res: Response): Promise<AppApiError> {
  const fallback = statusFallbackMessage(res.status);
  try {
    const data = (await res.json()) as Partial<ApiError> & { detail?: string };
    if (data && data.error && typeof data.error.message === 'string') {
      return new AppApiError(res.status, data.error.code || `HTTP_${res.status}`, data.error.message);
    }
    if (typeof data?.detail === 'string') {
      return new AppApiError(res.status, `HTTP_${res.status}`, data.detail);
    }
  } catch {
    // Non-JSON error body
  }
  return new AppApiError(res.status, `HTTP_${res.status}`, fallback);
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  auth?: boolean;
  signal?: AbortSignal;
  isFormData?: boolean;
};

async function performFetch(path: string, options: RequestOptions = {}): Promise<Response> {
  const { method = 'GET', body, query, auth = true, signal, isFormData = false } = options;
  const headers = new Headers();

  if (auth) {
    const token = getStoredToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let fetchBody: BodyInit | undefined;
  if (body !== undefined) {
    if (isFormData && body instanceof FormData) {
      fetchBody = body;
    } else {
      headers.set('Content-Type', 'application/json');
      fetchBody = JSON.stringify(body);
    }
  }

  const shouldTrackWake = !hasCompletedFirstRequest;
  let slowTimer: number | undefined;
  let firedSlow = false;

  if (shouldTrackWake) {
    slowTimer = window.setTimeout(() => {
      firedSlow = true;
      activeSlowTimers += 1;
      onSlowState?.(true);
    }, SLOW_REQUEST_MS);
  }

  try {
    let response: Response;
    if (isDemoMode()) {
      const requestUrl = buildUrl(path, query);
      const absoluteUrl = requestUrl.startsWith('http')
        ? requestUrl
        : `${window.location.origin}${requestUrl}`;
      const mockRes = await handleMockRequest(
        new Request(absoluteUrl, {
          method,
          headers,
          body: fetchBody,
          signal,
        })
      );
      if (!mockRes) {
        throw new AppApiError(404, 'NOT_FOUND', 'Demo endpoint not found.');
      }
      response = mockRes;
    } else {
      response = await fetch(buildUrl(path, query), {
        method,
        headers,
        body: fetchBody,
        signal,
      });
    }

    hasCompletedFirstRequest = true;

    if (!response.ok) {
      const apiErr = await parseErrorResponse(response);
      if (response.status === 401 && auth) {
        setStoredToken(null);
        onUnauthorized?.();
      }
      throw apiErr;
    }

    return response;
  } catch (err) {
    if (err instanceof AppApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new AppApiError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the server. Check your internet connection or confirm the API is running, then try again.'
    );
  } finally {
    if (slowTimer !== undefined) {
      window.clearTimeout(slowTimer);
    }
    if (firedSlow) {
      activeSlowTimers = Math.max(0, activeSlowTimers - 1);
      if (activeSlowTimers === 0) {
        onSlowState?.(false);
      }
    } else if (hasCompletedFirstRequest) {
      onSlowState?.(false);
    }
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await performFetch(path, options);
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export async function apiRequestBlob(path: string, options: RequestOptions = {}): Promise<Blob> {
  const response = await performFetch(path, options);
  return response.blob();
}

export async function apiDownloadBlob(
  path: string,
  query: Record<string, string | number | undefined>,
  fallbackFilename: string
): Promise<string> {
  const response = await performFetch(path, { method: 'GET', query, auth: true });
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition');
  const match = disposition?.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}
