import { useCallback, useState } from 'react';
import type { ChatMessage } from '../api/assumedTypes';
import { AppApiError } from '../api/client';
import { api } from '../api/endpoints';
import type { ChatSource } from '../api/types';

export type SendQuestionParams = {
  question: string;
  documentIds: string[];
  nodeIds?: string[];
  contextPrefix?: string;
};

export function useChatConversation() {
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedSource, setSelectedSource] = useState<ChatSource | null>(null);
  const [latestNodeIds, setLatestNodeIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyMessages = useCallback((nextMessages: ChatMessage[], sessionId: string | null) => {
    setActiveSessionId(sessionId);
    setMessages(nextMessages);
    const lastAssistant = [...nextMessages].reverse().find((m) => m.role === 'assistant');
    setLatestNodeIds(lastAssistant?.node_ids ?? []);
    setSelectedSource(lastAssistant?.sources?.[0] ?? null);
  }, []);

  const openSession = useCallback(
    async (sessionId: string) => {
      setError(null);
      try {
        const detail = await api.getChatSession(sessionId);
        applyMessages(detail.messages, detail.id);
      } catch (err) {
        setError(
          err instanceof AppApiError
            ? err.message
            : 'Action needed: could not open this conversation. Try again.'
        );
      }
    },
    [applyMessages]
  );

  const resetConversation = useCallback(() => {
    setActiveSessionId(null);
    setMessages([]);
    setSelectedSource(null);
    setLatestNodeIds([]);
    setError(null);
  }, []);

  const sendQuestion = useCallback(
    async ({ question, documentIds, nodeIds, contextPrefix }: SendQuestionParams): Promise<boolean> => {
      const trimmed = question.trim();
      if (!trimmed) return false;

      setError(null);
      setSending(true);

      const optimisticUserMsg: ChatMessage = {
        id: `local-u-${Date.now()}`,
        role: 'user',
        content: trimmed,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUserMsg]);

      const payloadQuestion = contextPrefix && !nodeIds?.length
        ? `${contextPrefix}\n${trimmed}`
        : trimmed;

      try {
        const res = await api.chat({
          question: payloadQuestion,
          session_id: activeSessionId,
          document_ids: documentIds,
          node_ids: nodeIds ?? [],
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
        return true;
      } catch (err) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
        setError(
          err instanceof AppApiError
            ? err.message
            : 'Action needed: could not get an answer. Try again.'
        );
        return false;
      } finally {
        setSending(false);
      }
    },
    [activeSessionId]
  );

  return {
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
  };
}
