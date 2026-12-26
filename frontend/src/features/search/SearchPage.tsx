import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Search as SearchIcon } from 'lucide-react';
import type { DocumentItem, SearchResult } from '../../api/assumedTypes';
import { AppApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  HighlightedText,
} from '../../components/ui/Feedback';
import { SelectField, TextField } from '../../components/ui/Field';

export function SearchPage() {
  const [query, setQuery] = useState('');
  const [docId, setDocId] = useState('');
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listDocuments()
      .then((res) => setDocuments(res.documents))
      .catch(() => {
        // Non-blocking filter fetch
      });
  }, []);

  const runSearch = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setInputError('Action needed: enter a phrase or concept to search.');
      return;
    }

    setInputError(null);
    setError(null);
    setLoading(true);
    setHasSearched(true);
    setSubmittedQuery(trimmed);

    try {
      const response = await api.search(trimmed, 10, docId || undefined);
      setResults(response.results);
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: search failed. Try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">Search</h1>
        <p className="max-w-prose text-[16px] text-blue-800">
          Search across your uploaded documents by meaning, not only exact keywords.
        </p>
      </header>

      <Card className="p-5">
        <form onSubmit={runSearch} noValidate className="flex min-w-0 flex-col gap-4">
          <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
            <TextField
              id="semantic-search-input"
              label="Search query"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                if (inputError) setInputError(null);
              }}
              placeholder="e.g. dense embeddings or abstention policy"
              error={inputError}
            />
            <SelectField
              id="search-doc-filter"
              label="Document scope"
              value={docId}
              onChange={(event) => setDocId(event.target.value)}
            >
              <option value="">All documents</option>
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.filename}
                </option>
              ))}
            </SelectField>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" loading={loading}>
              <SearchIcon className="h-4 w-4" aria-hidden="true" />
              <span>Search library</span>
            </Button>
            {hasSearched ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setQuery('');
                  setResults([]);
                  setHasSearched(false);
                  setError(null);
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      {loading ? (
        <div className="grid gap-4">
          <CardSkeleton lines={3} />
          <CardSkeleton lines={3} />
        </div>
      ) : error ? (
        <ErrorBanner message={error} onRetry={() => void runSearch()} />
      ) : !hasSearched ? (
        <EmptyState
          title="Search by concept or question"
          description="Try searching for “entity resolution”, “semantic chunking”, or “citations” to inspect matching passages."
        />
      ) : results.length === 0 ? (
        <EmptyState
          title="No matching passages found"
          description={`No passages matched “${submittedQuery}”. Try broader terms or select All documents.`}
        />
      ) : (
        <section aria-label="Search results" className="flex flex-col gap-4">
          <p className="text-[14px] text-blue-700">
            Found <span className="font-mono-num">{results.length}</span> passage(s) for “
            {submittedQuery}”.
          </p>
          {results.map((item, idx) => (
            <Card key={item.chunk_id} staggerIndex={idx} className="p-5">
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                <h2 className="wrap-anywhere min-w-0 text-[17px] font-semibold text-blue-900">
                  {item.filename}
                </h2>
                <div className="flex shrink-0 items-center gap-3 text-[14px] text-blue-700">
                  {item.page ? <span className="font-mono-num">p.{item.page}</span> : item.slide ? <span className="font-mono-num">slide {item.slide}</span> : null}
                  {typeof item.score === 'number' ? <span className="font-mono-num">Score {item.score.toFixed(2)}</span> : null}
                </div>
              </div>
              <div className="mt-3">
                <blockquote className="hanging-quote border-l-2 border-blue-300 pl-3 text-[16px] leading-relaxed text-blue-900">
                  “<HighlightedText text={item.passage} terms={item.highlights} />”
                </blockquote>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Link
                  to={`/graph?document_id=${encodeURIComponent(item.document_id)}`}
                  className="text-[14px] font-semibold text-blue-600 underline underline-offset-4 hover:text-blue-800"
                >
                  Open in Graph Explorer
                </Link>
                <span className="font-mono-num text-[14px] text-blue-700">{item.chunk_id}</span>
              </div>
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}
