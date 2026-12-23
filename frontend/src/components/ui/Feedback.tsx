import type { ReactNode } from 'react';
import { Button } from './Button';

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-skeleton rounded-md bg-blue-100 ${className}`}
    />
  );
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="surface-card p-5" aria-busy="true" aria-label="Loading content">
      <Skeleton className="h-5 w-2/5" />
      <div className="mt-3 space-y-2.5">
        {Array.from({ length: lines }).map((_, idx) => (
          <Skeleton
            key={idx}
            className={`h-4 ${idx === lines - 1 ? 'w-3/5' : 'w-full'}`}
          />
        ))}
      </div>
    </div>
  );
}

export function StatusBadge({
  label,
  tone = 'soft',
  className = '',
}: {
  label: string;
  tone?: 'ready' | 'active' | 'action' | 'soft' | 'warning';
  className?: string;
}) {
  const tones = {
    ready: 'bg-green-100 text-green-900 border-green-200',
    active: 'bg-blue-50 text-blue-800 border-blue-200',
    action: 'bg-red-100 text-red-900 border-red-200',
    warning: 'bg-amber-100 text-amber-900 border-amber-200',
    soft: 'bg-blue-50 text-blue-800 border-blue-200',
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[14px] font-medium leading-snug ${tones[tone]} ${className}`}
    >
      {label}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="surface-soft flex min-w-0 flex-col items-start gap-3 p-6">
      <h2 className="text-[18px] font-semibold text-blue-900">{title}</h2>
      <p className="max-w-prose text-[16px] text-blue-800">{description}</p>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  actionLabel = 'Try again',
}: {
  message: string;
  onRetry?: () => void;
  actionLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="animate-message-enter flex min-w-0 flex-col gap-3 rounded-card border border-red-200 bg-red-50 p-4 text-red-900 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="min-w-0 text-[15px] font-medium leading-snug">{message}</p>
      {onRetry ? (
        <Button variant="danger" size="sm" onClick={onRetry}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

export function WarningBanner({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="animate-message-enter rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-[15px] font-medium text-amber-900"
    >
      {message}
    </div>
  );
}

export function SuccessBanner({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="animate-message-enter rounded-card border border-green-200 bg-green-50 px-4 py-3 text-[15px] font-medium text-green-900"
    >
      {message}
    </div>
  );
}

export function HangingQuote({
  children,
  className = '',
}: {
  children: string;
  className?: string;
}) {
  return (
    <blockquote
      className={`hanging-quote border-l-2 border-blue-300 pl-3 text-[15px] leading-relaxed text-blue-900 ${className}`}
    >
      “{children}”
    </blockquote>
  );
}

export function HighlightedText({
  text,
  terms,
}: {
  text: string;
  terms: string[];
}) {
  const cleaned = terms.map((t) => t.trim()).filter((t) => t.length >= 2);
  if (cleaned.length === 0) {
    return <>{text}</>;
  }

  const escaped = cleaned.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, idx) => {
        const isMatch = cleaned.some((term) => term.toLowerCase() === part.toLowerCase());
        return isMatch ? (
          <mark key={idx} className="knovi-highlight">
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        );
      })}
    </>
  );
}
