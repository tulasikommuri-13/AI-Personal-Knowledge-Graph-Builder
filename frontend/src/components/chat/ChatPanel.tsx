import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Send, X } from 'lucide-react';
import type { ChatMessage } from '../../api/assumedTypes';
import { isDemoMode } from '../../api/client';
import type { ChatSource } from '../../api/types';
import { Button } from '../ui/Button';
import { CardSkeleton, EmptyState, StatusBadge } from '../ui/Feedback';
import { TextAreaField } from '../ui/Field';
import { MarkdownMessage } from './MarkdownMessage';

type ChatPanelProps = {
  messages: ChatMessage[];
  sending: boolean;
  selectedSource: ChatSource | null;
  onSelectSource: (source: ChatSource) => void;
  onSend: (question: string) => Promise<boolean>;
  emptyTitle?: string;
  emptyDescription?: string;
  inputId?: string;
  inputLabel?: string;
  placeholder?: string;
  submitLabel?: string;
  contextLabel?: string | null;
  onClearContext?: () => void;
  footerMeta?: string;
  belowMessages?: ReactNode;
  compact?: boolean;
  scrollContainerClassName?: string;
};

export function ChatPanel({
  messages,
  sending,
  selectedSource,
  onSelectSource,
  onSend,
  emptyTitle = 'Ask your library a question',
  emptyDescription = 'Responses include numbered source citations and highlight related concepts in your graph.',
  inputId = 'chat-question-input',
  inputLabel = 'Ask a question',
  placeholder = 'How do dense embeddings connect my documents?',
  submitLabel = 'Ask',
  contextLabel,
  onClearContext,
  footerMeta,
  belowMessages,
  compact = false,
  scrollContainerClassName = '',
}: ChatPanelProps) {
  const [question, setQuestion] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messages.length > 0 || sending) {
      bottomRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, sending]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) {
      setInputError('Action needed: type a question before sending.');
      return;
    }

    setInputError(null);
    setQuestion('');
    const ok = await onSend(trimmed);
    if (!ok) {
      setQuestion(trimmed);
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <div
        className={[
          'flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1',
          scrollContainerClassName,
        ].join(' ')}
      >
        {messages.length === 0 ? (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        ) : (
          messages.map((msg) => (
            <article
              key={msg.id}
              className={[
                'animate-message-enter min-w-0 rounded-card border',
                compact ? 'p-3' : 'p-4',
                msg.role === 'user'
                  ? 'ml-auto w-full max-w-[90%] border-blue-200 bg-blue-100 text-blue-900'
                  : 'w-full border-blue-200 bg-blue-25 text-blue-900',
              ].join(' ')}
            >
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-blue-900">
                    {msg.role === 'user' ? 'You' : 'Knovi-AI'}
                  </span>
                  {msg.role === 'assistant' && isDemoMode() ? (
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                      Simulated
                    </span>
                  ) : null}
                </div>
                {msg.role === 'assistant' && msg.found === false ? (
                  <StatusBadge label="Not found in sources" tone="warning" />
                ) : null}
              </div>

              {msg.role === 'assistant' ? (
                <div className={compact ? 'text-[14px]' : 'text-[16px]'}>
                  <MarkdownMessage content={msg.content} sources={msg.sources ?? []} onSelectSource={onSelectSource} />
                </div>
              ) : (
                <p className="whitespace-pre-wrap leading-relaxed text-blue-900">{msg.content}</p>
              )}

              {msg.sources && msg.sources.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {msg.sources.map((src) => (
                    <button
                      key={src.chunk_id}
                      type="button"
                      onClick={() => onSelectSource(src)}
                      className={[
                        'inline-flex items-center gap-1 rounded-full border font-medium transition-colors duration-150',
                        compact ? 'min-h-[28px] px-2.5 py-0.5 text-[12px]' : 'min-h-[34px] px-3 py-1 text-[14px]',
                        selectedSource?.chunk_id === src.chunk_id
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100',
                      ].join(' ')}
                    >
                      <span>{src.filename}</span>
                      {src.page ? <span className="font-mono-num">p.{src.page}</span> : src.slide ? <span className="font-mono-num">slide {src.slide}</span> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </article>
          ))
        )}

        {sending ? (
          <div role="status" aria-live="polite" aria-busy="true" aria-label="Generating cited answer" className="animate-message-enter">
            <p className="mb-2 text-sm font-medium text-blue-700">Searching your sources and preparing a cited answer…</p>
            <CardSkeleton lines={compact ? 2 : 3} />
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>

      {belowMessages}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-col gap-2.5 border-t border-blue-100 pt-3"
      >
        {contextLabel ? (
          <div className="flex items-center justify-between gap-2 rounded-control border border-blue-200 bg-blue-50 px-3 py-1.5 text-[13px] text-blue-900">
            <span className="truncate font-medium">Context: {contextLabel}</span>
            {onClearContext ? (
              <button
                type="button"
                onClick={onClearContext}
                aria-label="Clear node context"
                className="shrink-0 rounded p-0.5 text-blue-700 hover:bg-blue-100 hover:text-blue-900"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}

        <TextAreaField
          id={inputId}
          label={inputLabel}
          placeholder={placeholder}
          rows={compact ? 2 : 3}
          value={question}
          onChange={(event) => {
            setQuestion(event.target.value);
            if (inputError) setInputError(null);
          }}
          error={inputError}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] text-blue-700">{footerMeta}</span>
          <Button type="submit" size={compact ? 'sm' : 'md'} loading={sending}>
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>{submitLabel}</span>
          </Button>
        </div>
      </form>
    </div>
  );
}
