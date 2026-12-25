import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { Trash2, UploadCloud } from 'lucide-react';
import type { DocumentItem, RelatedDocument } from '../../api/assumedTypes';
import { AppApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  StatusBadge,
  SuccessBanner,
  WarningBanner,
} from '../../components/ui/Feedback';
import { useToast } from '../../hooks/useToast';
import { describeDocStatus, formatBytes, formatRelativeDate } from '../../utils/statusText';
import { ACCEPT_ATTRIBUTE, validateUploadFile } from '../../utils/validation';

const POLL_INTERVAL_MS = 2000;

export function DocumentsPage() {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const timersRef = useRef<Map<string, number>>(new Map());
  const mountedRef = useRef(true);

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [relatedFor, setRelatedFor] = useState<DocumentItem | null>(null);
  const [relatedDocs, setRelatedDocs] = useState<RelatedDocument[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [relatedError, setRelatedError] = useState<string | null>(null);

  const stopPolling = useCallback((docId: string) => {
    const timer = timersRef.current.get(docId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(docId);
    }
  }, []);

  const pollDocument = useCallback(
    (docId: string) => {
      stopPolling(docId);
      const timer = window.setTimeout(async () => {
        if (!mountedRef.current) return;
        try {
          const updated = await api.getDocument(docId);
          if (!mountedRef.current) return;
          setDocuments((prev) => {
            const exists = prev.some((d) => d.id === updated.id);
            if (!exists) return [updated, ...prev];
            return prev.map((d) => (d.id === updated.id ? updated : d));
          });
          if (
            updated.status !== 'completed'
            && updated.status !== 'ready'
            && updated.status !== 'failed'
          ) {
            pollDocument(docId);
          } else {
            stopPolling(docId);
            if (updated.status === 'completed' || updated.status === 'ready') {
              notify(`Ready: "${updated.filename}" is indexed in your graph.`, 'success');
            }
          }
        } catch {
          if (!mountedRef.current) return;
          pollDocument(docId);
        }
      }, POLL_INTERVAL_MS);

      timersRef.current.set(docId, timer);
    },
    [notify, stopPolling]
  );

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.listDocuments();
      if (!mountedRef.current) return;
      setDocuments(response.documents);
      for (const doc of response.documents) {
        if (
          doc.status !== 'completed'
          && doc.status !== 'ready'
          && doc.status !== 'failed'
        ) {
          pollDocument(doc.id);
        }
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not load your documents. Try again.'
      );
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [pollDocument]);

  useEffect(() => {
    mountedRef.current = true;
    loadDocuments();
    return () => {
      mountedRef.current = false;
      for (const timer of timersRef.current.values()) {
        window.clearTimeout(timer);
      }
      timersRef.current.clear();
    };
  }, [loadDocuments]);

  const handleFiles = async (files: File[]) => {
    setUploadError(null);
    setUploadWarning(null);
    setUploadSuccess(null);

    const validFiles: File[] = [];
    const validationMessages: string[] = [];
    for (const file of files) {
      const validationMessage = validateUploadFile(file);
      if (validationMessage) {
        validationMessages.push(validationMessage);
        continue;
      }
      validFiles.push(file);
      const duplicate = documents.some(
        (doc) => doc.filename.toLowerCase() === file.name.toLowerCase()
      );
      if (duplicate) {
        const warnMsg = `Warning: "${file.name}" is already in your library. Uploading again will create another entry.`;
        setUploadWarning(warnMsg);
        notify(`Duplicate document: "${file.name}" already exists.`, 'warning');
      }
    }
    if (validationMessages.length > 0) {
      setUploadError(validationMessages.join(' '));
    }
    if (validFiles.length === 0) {
      return;
    }

    setUploading(true);
    try {
      const results = await Promise.allSettled(validFiles.map((file) => api.uploadDocument(file)));
      const accepted: DocumentItem[] = [];
      const failures: string[] = [];
      results.forEach((result, index) => {
        const file = validFiles[index];
        if (!file) return;
        if (result.status === 'fulfilled') {
          const uploaded = result.value;
          accepted.push({
            id: uploaded.document_id,
            filename: uploaded.filename,
            status: uploaded.status,
            size_bytes: file.size,
            page_count: 1,
            node_count: 0,
            chunk_count: 0,
            uploaded_at: new Date().toISOString(),
            summary: null,
          });
        } else {
          failures.push(
            result.reason instanceof AppApiError
              ? result.reason.message
              : `Upload failed for "${file.name}".`
          );
        }
      });
      setDocuments((prev) => [...accepted, ...prev]);
      if (accepted.length > 0) {
        setUploadSuccess(
          accepted.length === 1
            ? `Uploaded "${accepted[0]?.filename ?? 'document'}". Processing has started.`
            : `Uploaded ${accepted.length} documents. Processing has started.`
        );
        for (const doc of accepted) pollDocument(doc.id);
      }
      if (failures.length > 0) {
        setUploadError(failures.join(' '));
      }
    } catch (err) {
      setUploadError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: upload failed. Try again.'
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) {
      void handleFiles(files);
    }
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) {
      void handleFiles(files);
    }
  };

  const handleRetry = async (doc: DocumentItem) => {
    try {
      const retried = await api.retryDocument(doc.id);
      setDocuments((prev) =>
        prev.map((item) =>
          item.id === doc.id
            ? { ...item, status: retried.status, error_message: null }
            : item
        )
      );
      setUploadSuccess(`Retrying "${doc.filename}". Processing has started.`);
      pollDocument(doc.id);
    } catch (err) {
      notify(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: retry failed. Try again.',
        'action'
      );
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteDocument(deleteTarget.id);
      stopPolling(deleteTarget.id);
      setDocuments((prev) => prev.filter((d) => d.id !== deleteTarget.id));
      notify(`Deleted "${deleteTarget.filename}".`, 'success');
      if (relatedFor?.id === deleteTarget.id) {
        setRelatedFor(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      notify(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not delete document. Try again.',
        'action'
      );
    } finally {
      setDeleting(false);
    }
  };

  const openRelated = async (doc: DocumentItem) => {
    setRelatedFor(doc);
    setRelatedDocs([]);
    setRelatedError(null);
    setRelatedLoading(true);
    try {
      const res = await api.getRelatedDocuments(doc.id);
      setRelatedDocs(res.related);
    } catch (err) {
      setRelatedError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not load related documents. Try again.'
      );
    } finally {
      setRelatedLoading(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">Documents</h1>
        <p className="max-w-prose text-[16px] text-blue-800">
          Upload PDF, DOCX, PPTX, TXT, or MD files up to 10 MB. Knovi-AI extracts concepts,
          builds your graph, and indexes passages for search and cited answers.
        </p>
      </header>

      {/* Drag and drop upload zone */}
      <Card
        className={[
          'p-5 transition-[transform,opacity,border-color,background-color] duration-200 ease-out sm:p-6',
          dragActive ? 'border-2 border-blue-600 bg-blue-50' : '',
        ].join(' ')}
        onDragOver={(event) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
      >
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-blue-200 bg-blue-50 text-blue-600">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[18px] font-semibold text-blue-900">
                Drop a document here or browse
              </h2>
              <p className="mt-0.5 text-[14px] text-blue-700">
                Accepted: PDF, DOCX, PPTX, TXT, MD. Maximum size: <span className="font-mono-num">10 MB</span>.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPT_ATTRIBUTE}
              onChange={handleInputChange}
              className="sr-only"
              aria-label="Choose document to upload"
            />
            <Button
              variant="primary"
              loading={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              Choose file
            </Button>
          </div>
        </div>

        {uploadError ? (
          <div className="mt-4">
            <ErrorBanner message={uploadError} />
          </div>
        ) : null}

        {uploadWarning ? (
          <div className="mt-4">
            <WarningBanner message={uploadWarning} />
          </div>
        ) : null}

        {uploadSuccess ? (
          <div className="mt-4">
            <SuccessBanner message={uploadSuccess} />
          </div>
        ) : null}
      </Card>

      {/* Status list */}
      <section aria-labelledby="library-heading" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="library-heading" className="text-[20px] font-semibold text-blue-900">
            Your library
          </h2>
          {!loading && !error ? (
            <p className="text-[14px] text-blue-700">
              <span className="font-mono-num">{documents.length}</span>{' '}
              {documents.length === 1 ? 'document' : 'documents'}
            </p>
          ) : null}
        </div>

        {loading ? (
          <div className="grid gap-4">
            <CardSkeleton lines={3} />
            <CardSkeleton lines={3} />
            <CardSkeleton lines={2} />
          </div>
        ) : error ? (
          <ErrorBanner message={error} onRetry={loadDocuments} />
        ) : documents.length === 0 ? (
          <EmptyState
            title="No documents yet"
            description="Upload your first PDF, DOCX, PPTX, TXT, or MD file above to generate concepts and start exploring your knowledge graph."
            action={
              <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
                Upload first file
              </Button>
            }
          />
        ) : (
          <div className="grid gap-4">
            {documents.map((doc, idx) => {
              const info = describeDocStatus(doc.status);
              return (
                <Card key={doc.id} staggerIndex={idx} className="p-5">
                  <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="wrap-anywhere min-w-0 text-[18px] font-semibold text-blue-900">
                          {doc.filename}
                        </h3>
                        <StatusBadge label={info.label} tone={info.urgency} />
                      </div>

                      <p className="text-[15px] text-blue-800">
                        {doc.status === 'failed' && doc.error_message
                          ? `Action needed: ${doc.error_message}`
                          : info.detail}
                      </p>

                      {!info.terminal ? (
                        <div className="max-w-md pt-1">
                          <div
                            role="progressbar"
                            aria-valuenow={info.progress}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${doc.filename} processing progress`}
                            className="h-2 w-full overflow-hidden rounded-full bg-blue-100"
                          >
                            <div
                              className="h-full origin-left bg-blue-600 transition-transform duration-300 ease-out"
                              style={{ transform: `scaleX(${info.progress / 100})` }}
                            />
                          </div>
                        </div>
                      ) : null}

                      {doc.summary ? (
                        <p className="max-w-prose text-[15px] text-blue-800">{doc.summary}</p>
                      ) : null}

                      <dl className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-[14px] text-blue-700">
                        <div>
                          <dt className="inline">Size: </dt>
                          <dd className="font-mono-num inline">{formatBytes(doc.size_bytes)}</dd>
                        </div>
                        <div>
                          <dt className="inline">Location: </dt>
                          <dd className="font-mono-num inline">
                            {doc.page_count > 0 ? `${doc.page_count} pages` : doc.slide_count ? `${doc.slide_count} slides` : 'not available'}
                          </dd>
                        </div>
                        <div>
                          <dt className="inline">Concepts: </dt>
                          <dd className="font-mono-num inline">{doc.node_count}</dd>
                        </div>
                        <div>
                          <dt className="inline">Uploaded: </dt>
                          <dd className="inline">{formatRelativeDate(doc.uploaded_at)}</dd>
                        </div>
                      </dl>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
                      {doc.status === 'completed' || doc.status === 'ready' ? (
                        <>
                          <Link
                            to={`/graph?document_id=${encodeURIComponent(doc.id)}`}
                            className="inline-flex min-h-[36px] items-center whitespace-nowrap rounded-control border border-blue-300 bg-blue-25 px-3 py-1.5 text-[14px] font-medium text-blue-800 hover:bg-blue-50"
                          >
                            View graph
                          </Link>
                          <Button variant="outline" size="sm" onClick={() => openRelated(doc)}>
                            Related
                          </Button>
                        </>
                      ) : null}
                      {doc.status === 'failed' || doc.status === 'queued'
                        || doc.status === 'completed' || doc.status === 'ready' ? (
                        <Button variant="outline" size="sm" onClick={() => handleRetry(doc)}>
                          {doc.status === 'failed' || doc.status === 'queued' ? 'Retry' : 'Rebuild graph'}
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteTarget(doc)}
                        aria-label={`Delete ${doc.filename}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Related documents dialog */}
      <Dialog
        open={Boolean(relatedFor)}
        title="Related documents"
        description={
          relatedFor ? `Documents sharing concepts with ${relatedFor.filename}` : undefined
        }
        onClose={() => setRelatedFor(null)}
        footer={
          <Button variant="outline" onClick={() => setRelatedFor(null)}>
            Close
          </Button>
        }
      >
        {relatedLoading ? (
          <CardSkeleton lines={2} />
        ) : relatedError ? (
          <ErrorBanner message={relatedError} />
        ) : relatedDocs.length === 0 ? (
          <p className="text-[15px] text-blue-800">
            No related documents found yet. Upload more files to discover shared concepts.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {relatedDocs.map((rel) => (
              <div key={rel.document_id} className="surface-soft p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="wrap-anywhere text-[16px] font-semibold text-blue-900">
                    {rel.filename}
                  </p>
                  <span className="font-mono-num text-[14px] text-blue-700">
                    Score {rel.score.toFixed(2)}
                  </span>
                </div>
                <p className="mt-1.5 text-[14px] text-blue-800">
                  Shared concepts: {rel.shared_concepts.join(', ')}
                </p>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        title="Delete document?"
        description="This removes the document and its indexed passages from your Knovi-AI library."
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDelete} loading={deleting}>
              Delete document
            </Button>
          </>
        }
      >
        {deleteTarget ? (
          <p className="wrap-anywhere text-[16px] text-blue-900">{deleteTarget.filename}</p>
        ) : null}
      </Dialog>
    </div>
  );
}
