import { useCallback, useEffect, useState } from 'react';
import type { DuplicatePair } from '../../api/assumedTypes';
import { AppApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  StatusBadge,
  SuccessBanner,
} from '../../components/ui/Feedback';
import { useToast } from '../../hooks/useToast';
import { confidenceLabel } from '../../utils/statusText';

export function DuplicatesPage() {
  const { notify } = useToast();
  const [duplicates, setDuplicates] = useState<DuplicatePair[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const loadDuplicates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDuplicates();
      setDuplicates(res.duplicates);
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not load duplicate suggestions. Try again.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDuplicates();
  }, [loadDuplicates]);

  const resolve = async (pair: DuplicatePair, action: 'merge' | 'dismiss') => {
    setResolvingId(pair.id);
    setStatusMessage(null);
    try {
      await api.resolveDuplicate(pair.id, { action });
      setDuplicates((prev) => prev.filter((item) => item.id !== pair.id));
      const msg =
        action === 'merge'
          ? `Merged "${pair.node_b.label}" into "${pair.node_a.label}".`
          : `Dismissed duplicate suggestion for "${pair.node_a.label}" and "${pair.node_b.label}".`;
      setStatusMessage(msg);
      notify(msg, 'success');
    } catch (err) {
      notify(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not resolve duplicate pair. Try again.',
        'action'
      );
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">Duplicates</h1>
        <p className="max-w-prose text-[16px] text-blue-800">
          Review concepts that may refer to the same idea across documents. Merge them to keep your
          graph clean, or dismiss if they are distinct.
        </p>
      </header>

      {statusMessage ? <SuccessBanner message={statusMessage} /> : null}

      {loading ? (
        <div className="grid gap-4">
          <CardSkeleton lines={4} />
          <CardSkeleton lines={4} />
        </div>
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadDuplicates} />
      ) : duplicates.length === 0 ? (
        <EmptyState
          title="No duplicate concepts found"
          description="Your knowledge graph is clear. New suggestions will appear here after future uploads."
        />
      ) : (
        <div className="grid gap-4">
          {duplicates.map((pair, idx) => (
            <Card key={pair.id} staggerIndex={idx} className="flex flex-col gap-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusBadge label={`Review · ${confidenceLabel(pair.confidence)}`} tone="active" />
                <span className="font-mono-num text-[14px] text-blue-700">{pair.id}</span>
              </div>

              <p className="text-[15px] text-blue-800">{pair.reason}</p>

              <div className="grid min-w-0 gap-3 md:grid-cols-2">
                <div className="surface-soft min-w-0 p-4">
                  <p className="text-[14px] font-medium text-blue-700">Primary concept</p>
                  <p className="wrap-anywhere mt-1 text-[17px] font-semibold text-blue-900">
                    {pair.node_a.label}
                  </p>
                  <p className="mt-1 text-[14px] text-blue-700">
                    {pair.node_a.type} ·{' '}
                    <span className="font-mono-num">{pair.node_a.mention_count}</span> mentions
                  </p>
                </div>

                <div className="surface-soft min-w-0 p-4">
                  <p className="text-[14px] font-medium text-blue-700">Candidate duplicate</p>
                  <p className="wrap-anywhere mt-1 text-[17px] font-semibold text-blue-900">
                    {pair.node_b.label}
                  </p>
                  <p className="mt-1 text-[14px] text-blue-700">
                    {pair.node_b.type} ·{' '}
                    <span className="font-mono-num">{pair.node_b.mention_count}</span> mentions
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  loading={resolvingId === pair.id}
                  onClick={() => void resolve(pair, 'merge')}
                >
                  Merge concepts
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={resolvingId === pair.id}
                  onClick={() => void resolve(pair, 'dismiss')}
                >
                  Dismiss
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
