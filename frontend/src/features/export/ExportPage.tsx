import { useState } from 'react';
import { Download } from 'lucide-react';
import type { GraphExportFormat } from '../../api/assumedTypes';
import { AppApiError } from '../../api/client';
import { api } from '../../api/endpoints';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorBanner, SuccessBanner } from '../../components/ui/Feedback';
import { useToast } from '../../hooks/useToast';

export function ExportPage() {
  const { notify } = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const downloadGraph = async (format: GraphExportFormat) => {
    setBusyKey(format);
    setError(null);
    setSuccess(null);
    try {
      const filename = await api.exportGraph(format);
      setSuccess(`Downloaded "${filename}".`);
      notify(`Exported ${format.toUpperCase()} graph.`, 'success');
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: export failed. Try again.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const downloadSummaries = async () => {
    setBusyKey('md');
    setError(null);
    setSuccess(null);
    try {
      const filename = await api.exportSummaries();
      setSuccess(`Downloaded "${filename}".`);
      notify('Exported Markdown summaries.', 'success');
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: summary export failed. Try again.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">Export</h1>
        <p className="max-w-prose text-[16px] text-blue-800">
          Download your knowledge graph and topic summaries using authenticated requests. All files
          save directly to your device.
        </p>
      </header>

      {error ? <ErrorBanner message={error} /> : null}
      {success ? <SuccessBanner message={success} /> : null}

      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <Card staggerIndex={0} className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-2">
            <h2 className="text-[19px] font-semibold text-blue-900">Graph as JSON</h2>
            <p className="text-[15px] text-blue-800">
              Full nodes and edges payload ideal for backups, scripts, or custom visualizations.
            </p>
          </div>
          <div>
            <Button
              loading={busyKey === 'json'}
              disabled={busyKey !== null}
              onClick={() => void downloadGraph('json')}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download JSON</span>
            </Button>
          </div>
        </Card>

        <Card staggerIndex={1} className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-2">
            <h2 className="text-[19px] font-semibold text-blue-900">Graph as CSV</h2>
            <p className="text-[15px] text-blue-800">
              Edge list table with source, relation, target, and confidence score for spreadsheets.
            </p>
          </div>
          <div>
            <Button
              variant="secondary"
              loading={busyKey === 'csv'}
              disabled={busyKey !== null}
              onClick={() => void downloadGraph('csv')}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download CSV</span>
            </Button>
          </div>
        </Card>

        <Card staggerIndex={2} className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-2">
            <h2 className="text-[19px] font-semibold text-blue-900">Graph as GraphML</h2>
            <p className="text-[15px] text-blue-800">
              Standard XML graph format compatible with Gephi, Cytoscape, and research tools.
            </p>
          </div>
          <div>
            <Button
              variant="secondary"
              loading={busyKey === 'graphml'}
              disabled={busyKey !== null}
              onClick={() => void downloadGraph('graphml')}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download GraphML</span>
            </Button>
          </div>
        </Card>

        <Card staggerIndex={3} className="flex flex-col justify-between gap-4 p-5">
          <div className="space-y-2">
            <h2 className="text-[19px] font-semibold text-blue-900">Topic summaries (Markdown)</h2>
            <p className="text-[15px] text-blue-800">
              Clean Markdown digest of all topic descriptions and generated summaries.
            </p>
          </div>
          <div>
            <Button
              variant="primary"
              loading={busyKey === 'md'}
              disabled={busyKey !== null}
              onClick={() => void downloadSummaries()}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download Markdown</span>
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
