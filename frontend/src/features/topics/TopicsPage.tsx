import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Network, Pencil, Sparkles } from 'lucide-react';
import type { DocumentItem, TopicItem } from '../../api/assumedTypes';
import { AppApiError, isDemoMode } from '../../api/client';
import { api } from '../../api/endpoints';
import type { GraphNode } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  StatusBadge,
  SuccessBanner,
} from '../../components/ui/Feedback';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { useToast } from '../../hooks/useToast';
import { formatRelativeDate } from '../../utils/statusText';

export function TopicsPage() {
  const { notify } = useToast();
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [graphNodes, setGraphNodes] = useState<GraphNode[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [summarizingId, setSummarizingId] = useState<string | null>(null);
  const [focusedTopicId, setFocusedTopicId] = useState<string | null>(null);

  const [editing, setEditing] = useState<TopicItem | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadTopics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [topicsRes, graphRes, docsRes] = await Promise.all([
        api.getTopics(),
        api.getGraph({ limit: 200 }).catch(() => ({ nodes: [], edges: [], truncated: false })),
        api.listDocuments().catch(() => ({ documents: [] })),
      ]);
      setTopics(topicsRes.topics);
      setGraphNodes(graphRes.nodes);
      setDocuments(docsRes.documents);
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

  const docById = useMemo(() => {
    const map = new Map<string, DocumentItem>();
    for (const doc of documents) {
      map.set(doc.id, doc);
    }
    return map;
  }, [documents]);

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

  const jumpToTopic = (topicId: string) => {
    setFocusedTopicId(topicId);
    const el = document.getElementById(`topic-card-${topicId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">
            Topics and summaries
          </h1>
          {isDemoMode() ? (
            <StatusBadge label="Sample Data (Demo Mode)" tone="soft" />
          ) : null}
        </div>
        <p className="max-w-prose text-[16px] text-blue-800">
          Broader subjects identified from your uploaded documents and extracted entities. Explore
          linked concepts in the knowledge graph or generate a fresh synthesis anytime.
        </p>
      </header>

      {statusMessage ? <SuccessBanner message={statusMessage} /> : null}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <CardSkeleton lines={5} />
          <CardSkeleton lines={5} />
        </div>
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadTopics} />
      ) : topics.length === 0 ? (
        <EmptyState
          title="No topics yet"
          description="Topics appear automatically after your documents finish processing."
        />
      ) : (
        <div className="grid min-w-0 gap-5 md:grid-cols-2">
          {topics.map((topic, idx) => {
            const topicDocSet = new Set(topic.document_ids);
            const relatedEntities = graphNodes
              .filter((node) => node.document_ids.some((id) => topicDocSet.has(id)))
              .slice(0, 6);
            const relatedDocs = topic.document_ids
              .map((id) => docById.get(id))
              .filter((d): d is DocumentItem => Boolean(d));
            const relatedTopics = topics.filter(
              (other) =>
                other.id !== topic.id &&
                other.document_ids.some((id) => topicDocSet.has(id))
            );
            const highlightQuery = relatedEntities.map((e) => e.id).join(',');
            const graphHref = `/graph?topic_id=${encodeURIComponent(topic.id)}${
              highlightQuery ? `&highlight=${encodeURIComponent(highlightQuery)}` : ''
            }`;

            return (
              <Card
                key={topic.id}
                id={`topic-card-${topic.id}`}
                interactive
                staggerIndex={idx}
                className={[
                  'flex flex-col justify-between gap-4 p-5',
                  focusedTopicId === topic.id ? 'border-blue-500 ring-2 ring-blue-200' : '',
                ].join(' ')}
              >
                <div className="flex min-w-0 flex-col gap-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="wrap-anywhere text-[19px] font-semibold text-blue-900">
                      {topic.name}
                    </h2>
                    <span className="font-mono-num text-[14px] text-blue-700">
                      {topic.node_count} entities · {topic.document_ids.length} doc(s)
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

                  {relatedEntities.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <p className="text-[13px] font-semibold uppercase tracking-wide text-blue-700">
                        Related entities
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {relatedEntities.map((entity) => (
                          <Link
                            key={entity.id}
                            to={`/graph?topic_id=${encodeURIComponent(topic.id)}&highlight=${encodeURIComponent(entity.id)}`}
                            className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[13px] font-medium text-blue-900 transition-colors duration-150 hover:border-blue-400 hover:bg-blue-100"
                          >
                            {entity.label}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {relatedDocs.length > 0 ? (
                    <div className="flex flex-col gap-1">
                      <p className="text-[13px] font-semibold uppercase tracking-wide text-blue-700">
                        Associated documents
                      </p>
                      <ul className="flex flex-col gap-1">
                        {relatedDocs.map((doc) => (
                          <li key={doc.id}>
                            <Link
                              to={`/graph?document_id=${encodeURIComponent(doc.id)}`}
                              className="wrap-anywhere inline-flex items-center gap-1.5 text-[14px] font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{doc.filename}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {relatedTopics.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-blue-700">
                      <span className="font-semibold">Related topics:</span>
                      {relatedTopics.map((rel) => (
                        <button
                          key={rel.id}
                          type="button"
                          onClick={() => jumpToTopic(rel.id)}
                          className="rounded-control border border-blue-200 bg-white px-2 py-0.5 font-medium text-blue-800 transition-colors duration-150 hover:bg-blue-50 hover:text-blue-900"
                        >
                          {rel.name}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <p className="text-[13px] text-blue-700">
                    Updated {formatRelativeDate(topic.updated_at)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 border-t border-blue-100 pt-3">
                  <Link
                    to={graphHref}
                    className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control border border-blue-600 bg-blue-600 px-3 py-1.5 text-[14px] font-medium text-white transition-[transform,background-color,border-color] duration-150 ease-out hover:border-blue-700 hover:bg-blue-700 active:scale-[0.99]"
                  >
                    <Network className="h-4 w-4" aria-hidden="true" />
                    <span>Explore graph</span>
                  </Link>
                  <Button
                    variant="secondary"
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
            );
          })}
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
