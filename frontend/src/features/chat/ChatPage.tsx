import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquarePlus, Network } from 'lucide-react';
import type { ChatSessionSummary, DocumentItem } from '../../api/assumedTypes';
import { AppApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import { ChatPanel } from '../../components/chat/ChatPanel';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import {
  CardSkeleton,
  ErrorBanner,
  HangingQuote,
  StatusBadge,
} from '../../components/ui/Feedback';
import { useChatConversation } from '../../hooks/useChatConversation';

export function ChatPage() {
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const {
    activeSessionId,
    messages,
    selectedSource,
    latestNodeIds,
    sending,
    error,
    setError,
    setSelectedSource,
    applyMessages,
    openSession,
    resetConversation,
    sendQuestion,
  } = useChatConversation();

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sessRes, docsRes] = await Promise.all([
        api.getChatSessions(),
        api.listDocuments(),
      ]);
      setSessions(sessRes.sessions);
      setDocuments(
        docsRes.documents.filter(
          (d) => d.status === 'completed' || d.status === 'ready'
        )
      );
      if (sessRes.sessions[0]) {
        const first = await api.getChatSession(sessRes.sessions[0].id);
        applyMessages(first.messages, first.id);
      }
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not load chat history. Try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [applyMessages, setError]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const toggleDocScope = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleSend = async (trimmedQuestion: string): Promise<boolean> => {
    const ok = await sendQuestion({
      question: trimmedQuestion,
      documentIds: selectedDocIds,
    });
    if (ok) {
      api
        .getChatSessions()
        .then((s) => setSessions(s.sessions))
        .catch(() => undefined);
    }
    return ok;
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <header className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">Chat</h1>
          <p className="mt-1 max-w-prose text-[16px] text-blue-800">
            Ask questions across your documents and verify every answer against numbered citations.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={resetConversation}>
          <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
          <span>New chat</span>
        </Button>
      </header>

      {error ? <ErrorBanner message={error} onRetry={loadBootstrap} /> : null}

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)_300px]">
          <CardSkeleton lines={4} />
          <CardSkeleton lines={6} />
          <CardSkeleton lines={4} />
        </div>
      ) : (
        <div className="grid min-w-0 gap-5 xl:grid-cols-[230px_minmax(0,1fr)_300px]">
          {/* Session history */}
          <Card className="flex min-w-0 flex-col gap-3 p-4">
            <h2 className="text-[16px] font-semibold text-blue-900">History</h2>
            {sessions.length === 0 ? (
              <p className="text-[14px] text-blue-700">No conversations yet.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {sessions.map((sess) => (
                  <li key={sess.id}>
                    <button
                      type="button"
                      onClick={() => void openSession(sess.id)}
                      className={[
                        'w-full rounded-control px-3 py-2 text-left text-[14px] font-medium whitespace-normal leading-snug transition-colors duration-150',
                        activeSessionId === sess.id
                          ? 'bg-blue-100 text-blue-900'
                          : 'text-blue-800 hover:bg-blue-50',
                      ].join(' ')}
                    >
                      {sess.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {documents.length > 0 ? (
              <div className="mt-2 border-t border-blue-100 pt-3">
                <p className="mb-2 text-[14px] font-semibold text-blue-900">Scope documents</p>
                <div className="flex flex-col gap-1.5">
                  {documents.map((doc) => {
                    const checked = selectedDocIds.includes(doc.id);
                    return (
                      <label
                        key={doc.id}
                        className="flex min-w-0 cursor-pointer items-start gap-2 text-[14px] text-blue-800"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDocScope(doc.id)}
                          className="mt-1 h-4 w-4 shrink-0 accent-[hsl(218_62%_44%)]"
                        />
                        <span className="wrap-anywhere min-w-0">{doc.filename}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </Card>

          {/* Messages & composer */}
          <Card className="flex min-h-[420px] min-w-0 flex-col p-5">
            <ChatPanel
              messages={messages}
              sending={sending}
              selectedSource={selectedSource}
              onSelectSource={setSelectedSource}
              onSend={handleSend}
              footerMeta={
                selectedDocIds.length === 0
                  ? 'Searching all ready documents'
                  : `Scoped to ${selectedDocIds.length} document(s)`
              }
              belowMessages={
                latestNodeIds.length > 0 ? (
                  <div className="surface-soft flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <p className="text-[14px] font-medium text-blue-900">
                      <span className="font-mono-num">{latestNodeIds.length}</span> graph node(s)
                      linked to the latest answer.
                    </p>
                    <Link
                      to={`/graph?highlight=${encodeURIComponent(latestNodeIds.join(','))}`}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap text-[14px] font-semibold text-blue-600 underline underline-offset-4 hover:text-blue-800"
                    >
                      <Network className="h-4 w-4" aria-hidden="true" />
                      <span>Highlight in graph</span>
                    </Link>
                  </div>
                ) : null
              }
            />
          </Card>

          {/* Source passage panel */}
          <Card className="flex min-w-0 flex-col gap-3 p-5">
            <h2 className="text-[18px] font-semibold text-blue-900">Source passage</h2>
            {!selectedSource ? (
              <p className="text-[15px] text-blue-800">
                Select any numbered citation badge inside an answer to inspect the exact quoted
                passage and relevance score.
              </p>
            ) : (
              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge label={`Source [${selectedSource.ref}]`} tone="ready" />
                  <span className="font-mono-num text-[14px] text-blue-700">
                    {typeof selectedSource.score === 'number' ? `Score ${selectedSource.score.toFixed(2)}` : selectedSource.filename}
                  </span>
                </div>
                <p className="wrap-anywhere text-[15px] font-semibold text-blue-900">
                  {selectedSource.filename}
                </p>
                <p className="font-mono-num text-[14px] text-blue-700">
                  {selectedSource.page ? `Page ${selectedSource.page}` : selectedSource.slide ? `Slide ${selectedSource.slide}` : 'Source excerpt'} · {selectedSource.chunk_id}
                </p>
                <HangingQuote>{selectedSource.passage}</HangingQuote>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
