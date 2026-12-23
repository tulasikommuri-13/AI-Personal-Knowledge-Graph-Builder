import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { ChatPage } from './features/chat/ChatPage';
import { DocumentsPage } from './features/documents/DocumentsPage';
import { DuplicatesPage } from './features/duplicates/DuplicatesPage';
import { NotFoundPage } from './features/errors/NotFoundPage';
import { ExportPage } from './features/export/ExportPage';
import { GraphExplorerPage } from './features/graph/GraphExplorerPage';
import { SearchPage } from './features/search/SearchPage';
import { TopicsPage } from './features/topics/TopicsPage';
import { AuthProvider } from './hooks/useAuth';
import { ToastProvider } from './hooks/useToast';

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/" element={<Navigate to="/documents" replace />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />

              <Route element={<ProtectedRoute />}>
                <Route element={<AppShell />}>
                  <Route path="/documents" element={<DocumentsPage />} />
                  <Route path="/graph" element={<GraphExplorerPage />} />
                  <Route path="/search" element={<SearchPage />} />
                  <Route path="/chat" element={<ChatPage />} />
                  <Route path="/topics" element={<TopicsPage />} />
                  <Route path="/duplicates" element={<DuplicatesPage />} />
                  <Route path="/export" element={<ExportPage />} />
                </Route>
              </Route>

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
