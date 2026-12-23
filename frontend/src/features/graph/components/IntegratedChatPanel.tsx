import { MessageSquare } from 'lucide-react';
import type { ChatMessage } from '../../../api/assumedTypes';
import { isDemoMode } from '../../../api/client';
import type { ChatSource } from '../../../api/types';
import { ChatPanel } from '../../../components/chat/ChatPanel';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { ErrorBanner } from '../../../components/ui/Feedback';

type IntegratedChatPanelProps = {
  messages: ChatMessage[];
  sending: boolean;
  error: string | null;
  selectedSource: ChatSource | null;
  onSelectSource: (source: ChatSource) => void;
  onSend: (question: string) => Promise<boolean>;
  onClearChat: () => void;
  contextLabel: string | null;
  onClearContext: () => void;
  footerMeta: string;
  placeholder: string;
  className?: string;
};

export function IntegratedChatPanel({
  messages,
  sending,
  error,
  selectedSource,
  onSelectSource,
  onSend,
  onClearChat,
  contextLabel,
  onClearContext,
  footerMeta,
  placeholder,
  className = '',
}: IntegratedChatPanelProps) {
  return (
    <Card
      aria-label="Graph AI Chat Panel"
      className={`flex min-w-0 flex-col gap-3 p-4 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-blue-100 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-blue-600" aria-hidden="true" />
            <h2 className="text-[17px] font-semibold text-blue-900">Graph AI Chat</h2>
          </div>
          <p className="text-[12px] text-blue-700">
            {isDemoMode()
              ? 'Simulated demo responses from graph context'
              : 'Ask about nodes, edges & cited passages'}
          </p>
        </div>
        {messages.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={onClearChat}>
            Clear
          </Button>
        ) : null}
      </div>

      {error ? <ErrorBanner message={error} /> : null}

      <ChatPanel
        compact
        inputId="graph-chat-input"
        inputLabel="Ask about this graph"
        placeholder={placeholder}
        submitLabel="Send"
        emptyTitle="Explore with AI"
        emptyDescription="Select a node or ask a question about the concepts and relationships in this graph."
        messages={messages}
        sending={sending}
        selectedSource={selectedSource}
        onSelectSource={onSelectSource}
        onSend={onSend}
        contextLabel={contextLabel}
        onClearContext={onClearContext}
        footerMeta={footerMeta}
        belowMessages={
          selectedSource ? (
            <div className="surface-soft flex flex-col gap-1 p-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-2 font-semibold text-blue-900">
                <span className="truncate">
                  [{selectedSource.ref}] {selectedSource.filename}
                </span>
                <span className="font-mono-num shrink-0 text-blue-700">
                  p.{selectedSource.page}
                </span>
              </div>
              <p className="line-clamp-3 text-blue-800">{selectedSource.passage}</p>
            </div>
          ) : null
        }
      />
    </Card>
  );
}
