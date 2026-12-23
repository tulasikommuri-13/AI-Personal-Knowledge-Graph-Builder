import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquarePlus, Network, Send } from 'lucide-react';
import type {
  ChatMessage,
  ChatSessionSummary,
  DocumentItem,
} from '../../api/assumedTypes';
import { AppApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import type { ChatSource } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  HangingQuote,
  StatusBadge,
} from '../../components/ui/Feedback';
import { TextAreaField } from '../../components/ui/Field';

export function ChatPage() {
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedSource, setSelectedSource] = useState<ChatSource | null>(null);
  const [latestNodeIds, setLatestNodeIds] = useState<string[]>([]);

  const [question, setQuestion] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sessRes, docsRes] = await Promise.all([
        api.getChatSessions(),
        api.listDocuments(),
      ]);
      setSessions(sessRes.sessions);
      setDocuments(docsRes.documents.filter((d) => d.status === 'ready'));
      if (sessRes.sessions[0]) {
        const first = await api.getChatSession(sessRes.sessions[0].id);
        setActiveSessionId(first.id);
        setMessages(first.messages);
        const lastAssistant = [...first.messages].reverse().find((m) => m.role === 'assistant');
        setLatestNodeIds(lastAssistant?.node_ids ?? []);
        setSelectedSource(lastAssistant?.sources?.[0] ?? null);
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
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const openSession = async (sessionId: string) => {
    setError(null);
    try {
      const detail = await api.getChatSession(sessionId);
      setActiveSessionId(detail.id);
      setMessages(detail.messages);
      const lastAssistant = [...detail.messages].reverse().find((m) => m.role === 'assistant');
      setLatestNodeIds(lastAssistant?.node_ids ?? []);
      setSelectedSource(lastAssistant?.sources?.[0] ?? null);
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not open this conversation. Try again.'
      );
    }
  };

  const startNewChat = () => {
    setActiveSessionId(null);
    setMessages([]);
    setSelectedSource(null);
    setLatestNodeIds([]);
    setQuestion('');
    setInputError(null);
    setError(null);
  };

  const toggleDocScope = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) {
      setInputError('Action needed: type a question before sending.');
      return;
    }

    setInputError(null);
    setError(null);
    setSending(true);

    const optimisticUserMsg: ChatMessage = {
      id: `local-u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setQuestion('');

    try {
      const res = await api.chat({
        question: trimmed,
        session_id: activeSessionId,
        document_ids: selectedDocIds,
      });

      const assistantMsg: ChatMessage = {
        id: `local-a-${Date.now()}`,
        role: 'assistant',
        content: res.answer,
        created_at: new Date().toISOString(),
        found: res.found,
        node_ids: res.node_ids,
        sources: res.sources,
      };
      setActiveSessionId(res.session_id);
      setMessages((prev) => [...prev, assistantMsg]);
      setLatestNodeIds(res.node_ids);
      setSelectedSource(res.sources[0] ?? null);

      // Refresh session list quietly
      api
        .getChatSessions()
        .then((s) => setSessions(s.sessions))
        .catch(() => undefined);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
      setQuestion(trimmed);
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not get an answer. Try again.'
      );
    } finally {
      setSending(false);
    }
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
        <Button variant="outline" size="sm" onClick={startNewChat}>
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
                        'w-full rounded-control px-3 py-2 text-left text-[14px] font-medium whitespace-normal leading-snug',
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
          <Card className="flex min-w-0 flex-col gap-4 p-5">
            <div className="flex min-h-[280px] flex-1 flex-col gap-4">
              {messages.length === 0 ? (
                <EmptyState
                  title="Ask your library a question"
                  description="Responses include numbered source citations and highlight related concepts in your graph."
                />
              ) : (
                messages.map((msg) => (
                  <article
                    key={msg.id}
                    className={[
                      'animate-message-enter min-w-0 rounded-card border p-4',
                      msg.role === 'user'
                        ? 'ml-auto w-full max-w-[90%] border-blue-200 bg-blue-100 text-blue-900'
                        : 'w-full border-blue-200 bg-blue-25 text-blue-900',
                    ].join(' ')}
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold text-blue-900">
                        {msg.role === 'user' ? 'You' : 'Knovi-AI'}
                      </span>
                      {msg.role === 'assistant' && msg.found === false ? (
                        <StatusBadge label="Not found in sources" tone="action" />
                      ) : null}
                    </div>
                    <p className="whitespace-pre-wrap text-[16px] leading-relaxed text-blue-900">
                      {msg.content}
                    </p>

                    {msg.sources && msg.sources.length > 0 ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {msg.sources.map((src) => (
                          <button
                            key={src.chunk_id}
                            type="button"
                            onClick={() => setSelectedSource(src)}
                            className={[
                              'inline-flex min-h-[34px] items-center gap-1 rounded-full border px-3 py-1 text-[14px] font-medium',
                              selectedSource?.chunk_id === src.chunk_id
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100',
                            ].join(' ')}
                          >
                            <span className="font-mono-num">[{src.ref}]</span>
                            <span>p.{src.page}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </article>
                ))
              )}

              {sending ? (
                <div aria-busy="true" aria-label="Generating cited answer">
                  <CardSkeleton lines={3} />
                </div>
              ) : null}
            </div>

            {latestNodeIds.length > 0 ? (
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
            ) : null}

            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3 border-t border-blue-100 pt-4">
              <TextAreaField
                id="chat-question-input"
                label="Ask a question"
                placeholder="How do dense embeddings connect my documents?"
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value);
                  if (inputError) setInputError(null);
                }}
                error={inputError}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[14px] text-blue-700">
                  {selectedDocIds.length === 0
                    ? 'Searching all ready documents'
                    : `Scoped to ${selectedDocIds.length} document(s)`}
                </span>
                <Button type="submit" loading={sending}>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Ask</span>
                </Button>
              </div>
            </form>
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
                    Score {selectedSource.score.toFixed(2)}
                  </span>
                </div>
                <p className="wrap-anywhere text-[15px] font-semibold text-blue-900">
                  {selectedSource.filename}
                </p>
                <p className="font-mono-num text-[14px] text-blue-700">
                  Page {selectedSource.page} · {selectedSource.chunk_id}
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
