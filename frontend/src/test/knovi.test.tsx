import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, delay, http } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY } from '../api/client';
import { AuthProvider } from '../hooks/useAuth';
import { ToastProvider } from '../hooks/useToast';
import { LoginPage } from '../features/auth/LoginPage';
import { ChatPage } from '../features/chat/ChatPage';
import { DocumentsPage } from '../features/documents/DocumentsPage';
import { GraphExplorerPage } from '../features/graph/GraphExplorerPage';
import { SearchPage } from '../features/search/SearchPage';
import { validateUploadFile } from '../utils/validation';
import { server } from './server';

function renderWithProviders(ui: React.ReactElement, initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>
        <AuthProvider>{ui}</AuthProvider>
      </ToastProvider>
    </MemoryRouter>
  );
}

describe('Knovi-AI frontend', () => {
  it('renders chat messages, numbered citations, and source passage panel', async () => {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, 'test-token');
    const user = userEvent.setup();
    renderWithProviders(<ChatPage />, '/chat');

    // Loading skeletons appear first
    expect(screen.getAllByLabelText('Loading content').length).toBeGreaterThan(0);

    // Seeded assistant message & citation badges render
    await screen.findByText(/Dense embeddings serve two connected roles/i);
    expect(screen.getByText('[1]')).toBeInTheDocument();
    expect(screen.getByText('[2]')).toBeInTheDocument();

    // Switching citation updates the source passage panel
    await user.click(screen.getByRole('button', { name: /\[2\]/ }));
    await waitFor(() => {
      expect(screen.getByText(/Source \[2\]/)).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Entity resolution compares surface strings, aliases/i)
    ).toBeInTheDocument();
  });

  it('blocks empty input on Login, Search, and Chat', async () => {
    const user = userEvent.setup();

    // Login
    const { unmount: unmountLogin } = renderWithProviders(<LoginPage />, '/login');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByText(/Action needed: enter both your email address and password/i)
    ).toBeInTheDocument();
    unmountLogin();

    // Search
    window.localStorage.setItem(TOKEN_STORAGE_KEY, 'test-token');
    const { unmount: unmountSearch } = renderWithProviders(<SearchPage />, '/search');
    await user.click(screen.getByRole('button', { name: 'Search library' }));
    expect(
      await screen.findByText(/Action needed: enter a phrase or concept to search/i)
    ).toBeInTheDocument();
    unmountSearch();

    // Chat
    renderWithProviders(<ChatPage />, '/chat');
    await screen.findByLabelText('Ask a question');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(
      await screen.findByText(/Action needed: type a question before sending/i)
    ).toBeInTheDocument();
  });

  it('shows clear API errors when backend returns 503', async () => {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, 'test-token');
    server.use(
      http.get('*/documents', async () => {
        await delay(50);
        return HttpResponse.json(
          { error: { code: 'SERVICE_UNAVAILABLE', message: 'Server temporarily unavailable: retry shortly.' } },
          { status: 503 }
        );
      })
    );

    renderWithProviders(<DocumentsPage />, '/documents');
    expect(
      await screen.findByText(/Server temporarily unavailable: retry shortly/i)
    ).toBeInTheDocument();
  });

  it('calls POST /graph/nodes when adding a new node', async () => {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, 'test-token');
    const postSpy = vi.fn();

    server.use(
      http.post('*/graph/nodes', async ({ request }) => {
        const payload = await request.json();
        postSpy(payload);
        return HttpResponse.json(
          {
            id: 'n-hybrid-test',
            label: 'Hybrid Search',
            type: 'Method',
            document_ids: [],
            manual: true,
          },
          { status: 201 }
        );
      })
    );

    const user = userEvent.setup();
    renderWithProviders(<GraphExplorerPage />, '/graph');

    await screen.findByText(/Graph Explorer/);
    await user.click(await screen.findByRole('button', { name: 'Add node' }));

    await user.type(screen.getByLabelText('Concept label'), 'Hybrid Search');
    await user.clear(screen.getByLabelText('Concept type'));
    await user.type(screen.getByLabelText('Concept type'), 'Method');
    await user.click(screen.getByRole('button', { name: 'Create node' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith({
        label: 'Hybrid Search',
        type: 'Method',
      });
    });
  });

  it('validates allowed file types and 10 MB limit before upload', () => {
    const badType = new File(['abc'], 'archive.zip', { type: 'application/zip' });
    expect(validateUploadFile(badType)).toMatch(/not a supported file type/i);

    const tooLarge = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'huge.pdf', {
      type: 'application/pdf',
    });
    expect(validateUploadFile(tooLarge)).toMatch(/10 MB limit/i);

    const valid = new File(['hello notes'], 'notes.md', { type: 'text/markdown' });
    expect(validateUploadFile(valid)).toBeNull();
  });
});
