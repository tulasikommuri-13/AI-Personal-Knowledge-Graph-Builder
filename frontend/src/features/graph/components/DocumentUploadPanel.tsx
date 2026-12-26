import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { ChevronDown, ChevronUp, FileText, Network, Trash2, UploadCloud } from 'lucide-react';
import type { DocumentItem } from '../../../api/assumedTypes';
import { AppApiError } from '../../../api/client';
import { api } from '../../../api/endpoints';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import {
  ErrorBanner,
  StatusBadge,
  SuccessBanner,
  WarningBanner,
} from '../../../components/ui/Feedback';
import { useToast } from '../../../hooks/useToast';
import { describeDocStatus, formatBytes } from '../../../utils/statusText';

const GRAPH_ALLOWED_EXTENSIONS = ['pdf', 'docx', 'pptx', 'txt'] as const;
const MAX_GRAPH_FILE_BYTES = 10 * 1024 * 1024;

type QueuedFile = {
  localId: string;
  file: File;
  progress: number;
  statusText: string;
};

type DocumentUploadPanelProps = {
  documents: DocumentItem[];
  selectedDocIds: string[];
  onToggleDoc: (docId: string) => void;
  onSelectAll: (docIds: string[]) => void;
  onDocumentsUpdated: () => Promise<DocumentItem[]>;
  onGenerateGraph: (docIds: string[]) => Promise<void>;
  generating: boolean;
};

function getFileExtension(filename: string): string {
  const trimmed = filename.trim();
  return trimmed.includes('.') ? trimmed.split('.').pop()?.toLowerCase() ?? '' : '';
}

function validateGraphFile(file: File): string | null {
  const ext = getFileExtension(file.name);
  if (!GRAPH_ALLOWED_EXTENSIONS.includes(ext as (typeof GRAPH_ALLOWED_EXTENSIONS)[number])) {
    return `Action needed: "${file.name}" is not supported. Upload PDF, DOCX, PPTX, or TXT files.`;
  }
  if (file.size === 0) {
    return `Action needed: "${file.name}" is empty.`;
  }
  if (file.size > MAX_GRAPH_FILE_BYTES) {
    return `Action needed: "${file.name}" exceeds the 10 MB limit.`;
  }
  return null;
}

export function DocumentUploadPanel({
  documents,
  selectedDocIds,
  onToggleDoc,
  onSelectAll,
  onDocumentsUpdated,
  onGenerateGraph,
  generating,
}: DocumentUploadPanelProps) {
  const { notify } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [collapsed, setCollapsed] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setWarning(null);
    setSuccess(null);

    const nextQueued: QueuedFile[] = [];
    const errors: string[] = [];
    const duplicates: string[] = [];

    for (const file of Array.from(fileList)) {
      const err = validateGraphFile(file);
      if (err) {
        errors.push(err);
        continue;
      }

      const existsInLibrary = documents.some(
        (d) => d.filename.toLowerCase() === file.name.toLowerCase()
      );
      const existsInQueue = queuedFiles.some(
        (q) => q.file.name.toLowerCase() === file.name.toLowerCase()
      );
      if (existsInLibrary || existsInQueue) {
        duplicates.push(file.name);
      }

      nextQueued.push({
        localId: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        progress: 0,
        statusText: 'Ready to upload',
      });
    }

    if (errors.length > 0) {
      setError(errors[0] ?? 'Some files could not be added.');
      notify(errors[0] ?? 'Invalid file selected.', 'action');
    }

    if (duplicates.length > 0) {
      const warnMsg = `Warning: "${duplicates.join(', ')}" already exists in your library.`;
      setWarning(warnMsg);
      notify(warnMsg, 'warning');
    }

    if (nextQueued.length > 0) {
      setQueuedFiles((prev) => [...prev, ...nextQueued]);
      notify(`Added ${nextQueued.length} file(s) to queue.`, 'info');
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    addFiles(event.dataTransfer.files);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    addFiles(event.target.files);
    if (inputRef.current) inputRef.current.value = '';
  };

  const removeQueued = (localId: string) => {
    setQueuedFiles((prev) => prev.filter((item) => item.localId !== localId));
  };

  const pollUntilReady = async (docId: string, localId: string) => {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const doc = await api.getDocument(docId);
      const pct = Math.min(95, 25 + attempt * 15);
      setQueuedFiles((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? {
                ...item,
                progress: doc.status === 'completed' || doc.status === 'ready' ? 100 : pct,
                statusText: describeDocStatus(doc.status).label,
              }
            : item
        )
      );
      if (
        doc.status === 'completed'
        || doc.status === 'ready'
        || doc.status === 'failed'
      ) {
        return doc;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    return null;
  };

  const handleGenerate = async () => {
    setError(null);
    setSuccess(null);

    if (selectedDocIds.length === 0 && queuedFiles.length === 0) {
      const msg = 'Action needed: select or upload at least one document to generate a graph.';
      setError(msg);
      notify(msg, 'action');
      return;
    }

    setUploading(true);
    const newlyReadyIds: string[] = [];

    try {
      for (const item of queuedFiles) {
        setQueuedFiles((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? { ...q, progress: 15, statusText: 'Uploading…' }
              : q
          )
        );
        const uploaded = await api.uploadDocument(item.file);
        const finished = await pollUntilReady(uploaded.document_id, item.localId);
        if (!finished) {
          throw new Error(`Processing is still underway for "${item.file.name}". Try generating the graph again shortly.`);
        }
        if (finished?.status === 'failed') {
          throw new Error(`Processing failed for "${item.file.name}".`);
        }
        newlyReadyIds.push(uploaded.document_id);
      }

      if (queuedFiles.length > 0) {
        setQueuedFiles([]);
        await onDocumentsUpdated();
      }

      const combinedIds = Array.from(new Set([...selectedDocIds, ...newlyReadyIds]));
      onSelectAll(combinedIds);
      await onGenerateGraph(combinedIds);

      const okMsg = `Generated combined knowledge graph from ${combinedIds.length} document(s).`;
      setSuccess(okMsg);
      notify(okMsg, 'success');
    } catch (err) {
      const errMsg =
        err instanceof AppApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Action needed: could not generate knowledge graph.';
      setError(errMsg);
      notify(errMsg, 'action');
    } finally {
      setUploading(false);
    }
  };

  const allSelected = documents.length > 0 && selectedDocIds.length === documents.length;

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <UploadCloud className="h-5 w-5 text-blue-600" aria-hidden="true" />
          <div>
            <h2 className="text-[16px] font-semibold text-blue-900">
              Multi-Document Knowledge Graph Builder
            </h2>
            <p className="text-[13px] text-blue-700">
              Select or upload PDF, DOCX, or TXT files to build one combined knowledge graph.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono-num text-[13px] font-medium text-blue-800">
            {selectedDocIds.length + queuedFiles.length} selected
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
          >
            {collapsed ? (
              <>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                <span>Show sources</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
                <span>Hide</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {!collapsed ? (
        <div className="mt-4 flex flex-col gap-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={[
              'flex flex-col items-start justify-between gap-3 rounded-control border-2 border-dashed p-4 transition-colors duration-150 sm:flex-row sm:items-center',
              dragActive ? 'border-blue-600 bg-blue-50' : 'border-blue-200 bg-blue-25',
            ].join(' ')}
          >
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-blue-900">
                Drag and drop multiple files here, or browse
              </p>
              <p className="text-[13px] text-blue-700">
                Supported: PDF, DOCX, PPTX, TXT (max 10 MB each)
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.pptx,.txt"
                onChange={handleInputChange}
                className="sr-only"
                aria-label="Select multiple documents for knowledge graph"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => inputRef.current?.click()}
                disabled={uploading || generating}
              >
                Choose files
              </Button>
            </div>
          </div>

          {error ? <ErrorBanner message={error} /> : null}
          {warning ? <WarningBanner message={warning} /> : null}
          {success ? <SuccessBanner message={success} /> : null}

          {/* Queued files pending upload */}
          {queuedFiles.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-blue-700">
                Queued for upload ({queuedFiles.length})
              </p>
              <ul className="flex flex-col gap-2">
                {queuedFiles.map((item) => {
                  const ext = getFileExtension(item.file.name).toUpperCase();
                  return (
                    <li
                      key={item.localId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-blue-200 bg-blue-50 px-3 py-2"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
                        <span className="wrap-anywhere text-[14px] font-medium text-blue-900">
                          {item.file.name}
                        </span>
                        <StatusBadge label={ext} tone="soft" />
                        <span className="font-mono-num text-[12px] text-blue-700">
                          {formatBytes(item.file.size)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-blue-800">
                          {item.statusText}
                          {item.progress > 0 ? ` (${item.progress}%)` : ''}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={uploading}
                          onClick={() => removeQueued(item.localId)}
                          aria-label={`Remove ${item.file.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-700" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {/* Library documents selection */}
          {documents.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold uppercase tracking-wide text-blue-700">
                  Available documents ({documents.length})
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onSelectAll(allSelected ? [] : documents.map((d) => d.id))
                  }
                  className="text-[13px] font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-900"
                >
                  {allSelected ? 'Deselect all' : 'Select all'}
                </button>
              </div>
              <div className="grid max-h-[168px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {documents.map((doc) => {
                  const checked = selectedDocIds.includes(doc.id);
                  const ext = getFileExtension(doc.filename).toUpperCase() || 'DOC';
                  const statusMeta = describeDocStatus(doc.status);
                  return (
                    <label
                      key={doc.id}
                      className={[
                        'flex cursor-pointer items-center justify-between gap-2 rounded-control border px-3 py-2 text-[13px] transition-colors duration-150',
                        checked
                          ? 'border-blue-400 bg-blue-50 text-blue-900'
                          : 'border-blue-200 bg-white text-blue-800 hover:bg-blue-25',
                      ].join(' ')}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleDoc(doc.id)}
                          className="h-4 w-4 shrink-0 accent-[hsl(218_62%_44%)]"
                        />
                        <span className="truncate font-medium" title={doc.filename}>
                          {doc.filename}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono-num text-[11px] font-semibold text-blue-800">
                          {ext}
                        </span>
                        <span className="font-mono-num text-[11px] text-blue-700">
                          {formatBytes(doc.size_bytes)}
                        </span>
                        <StatusBadge label={statusMeta.label} tone={statusMeta.urgency} className="text-[11px]" />
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-blue-100 pt-3">
            <Button
              variant="primary"
              loading={uploading || generating}
              onClick={() => void handleGenerate()}
            >
              <Network className="h-4 w-4" aria-hidden="true" />
              <span>Generate Knowledge Graph</span>
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
