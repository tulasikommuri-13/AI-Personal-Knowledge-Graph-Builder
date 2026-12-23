import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Sparkles } from 'lucide-react';
import type { TopicItem } from '../../api/assumedTypes';
import { AppApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  SuccessBanner,
} from '../../components/ui/Feedback';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { useToast } from '../../hooks/useToast';
import { formatRelativeDate } from '../../utils/statusText';

export function TopicsPage() {
  const { notify } = useToast();
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [summarizingId, setSummarizingId] = useState<string | null>(null);

  const [editing, setEditing] = useState<TopicItem | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadTopics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTopics();
      setTopics(res.topics);
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not load topics. Try again.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTopics();
  }, [loadTopics]);

  const openEdit = (topic: TopicItem) => {
    setEditing(topic);
    setName(topic.name);
    setDescription(topic.description);
    setFormError(null);
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    if (!name.trim()) {
      setFormError('Action needed: enter a topic name.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const updated = await api.updateTopic(editing.id, {
        name: name.trim(),
        description: description.trim(),
      });
      setTopics((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setStatusMessage(`Updated topic "${updated.name}".`);
      notify(`Updated topic "${updated.name}".`, 'success');
      setEditing(null);
    } catch (err) {
      setFormError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not update topic. Try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const generateSummary = async (topic: TopicItem) => {
    setSummarizingId(topic.id);
    setStatusMessage(null);
    try {
      const res = await api.generateTopicSummary(topic.id);
      setTopics((prev) =>
        prev.map((t) =>
          t.id === topic.id ? { ...t, summary: res.summary, updated_at: res.updated_at } : t
        )
      );
      setStatusMessage(`Generated summary for "${topic.name}".`);
      notify(`Summary ready for "${topic.name}".`, 'success');
    } catch (err) {
      notify(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not generate summary. Try again.',
        'action'
      );
    } finally {
      setSummarizingId(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">
          Topics and summaries
        </h1>
        <p className="max-w-prose text-[16px] text-blue-800">
          Clusters of related concepts across your documents. Rename topics or generate a fresh
          synthesis anytime.
        </p>
      </header>

      {statusMessage ? <SuccessBanner message={statusMessage} /> : null}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <CardSkeleton lines={4} />
          <CardSkeleton lines={4} />
        </div>
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadTopics} />
      ) : topics.length === 0 ? (
        <EmptyState
          title="No topics yet"
          description="Topics appear automatically after your documents finish processing."
        />
      ) : (
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          {topics.map((topic, idx) => (
            <Card key={topic.id} staggerIndex={idx} className="flex flex-col justify-between gap-4 p-5">
              <div className="flex min-w-0 flex-col gap-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="wrap-anywhere text-[19px] font-semibold text-blue-900">
                    {topic.name}
                  </h2>
                  <span className="font-mono-num text-[14px] text-blue-700">
                    {topic.node_count} nodes
                  </span>
                </div>
                <p className="text-[15px] text-blue-800">{topic.description}</p>
                {topic.summary ? (
                  <div className="surface-soft p-3.5 text-[15px] leading-relaxed text-blue-900">
                    {topic.summary}
                  </div>
                ) : (
                  <p className="text-[14px] font-medium text-blue-700">
                    No summary generated yet. Use Generate summary to create one.
                  </p>
                )}
                <p className="text-[14px] text-blue-700">
                  <span className="font-mono-num">{topic.document_ids.length}</span> document(s) ·
                  Updated {formatRelativeDate(topic.updated_at)}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  loading={summarizingId === topic.id}
                  onClick={() => void generateSummary(topic)}
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{topic.summary ? 'Regenerate summary' : 'Generate summary'}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => openEdit(topic)}>
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  <span>Edit</span>
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={Boolean(editing)}
        title="Edit topic"
        onClose={() => setEditing(null)}
      >
        <form onSubmit={saveEdit} className="flex flex-col gap-4">
          {formError ? <ErrorBanner message={formError} /> : null}
          <TextField
            id="topic-name"
            label="Topic name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
          <TextAreaField
            id="topic-description"
            label="Description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save topic
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
