import { http, passthrough } from 'msw';
import { handleMockRequest, resetMockState } from './mockRouter';

export { resetMockState };

export const handlers = [
  http.all('*', async ({ request }) => {
    const response = await handleMockRequest(request);
    return response ?? passthrough();
  }),
];
