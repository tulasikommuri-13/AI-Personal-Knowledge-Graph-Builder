import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { TOKEN_STORAGE_KEY } from '../api/client';
import { resetMockState } from '../mocks/handlers';
import { server } from './server';

// Minimal ResizeObserver polyfill for React Flow in jsdom
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof window !== 'undefined' && !('ResizeObserver' in window)) {
  (window as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
    ResizeObserverStub;
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetMockState();
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
});

afterAll(() => {
  server.close();
});
