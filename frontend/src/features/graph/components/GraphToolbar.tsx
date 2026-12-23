import {
  ChevronsDownUp,
  ChevronsUpDown,
  Crosshair,
  Download,
  Maximize,
  Maximize2,
  Minimize,
  RotateCcw,
  Scan,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export type GraphViewMode = 'embedded' | 'expanded' | 'fullscreen';

type GraphToolbarProps = {
  viewMode: GraphViewMode;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  onCenterGraph: () => void;
  onResetLayout: () => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onToggleExpandedView: () => void;
  onToggleFullscreen: () => void;
  onExportSvg: () => void;
};

type ToolbarButtonProps = {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
};

function ToolbarButton({ label, onClick, active = false, children }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={[
        'inline-flex h-8 w-8 items-center justify-center rounded-lg border text-blue-800 transition-colors duration-150',
        active
          ? 'border-blue-600 bg-blue-600 text-white'
          : 'border-blue-200 bg-white/95 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-900',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

export function GraphToolbar({
  viewMode,
  onZoomIn,
  onZoomOut,
  onFitView,
  onCenterGraph,
  onResetLayout,
  onExpandAll,
  onCollapseAll,
  onToggleExpandedView,
  onToggleFullscreen,
  onExportSvg,
}: GraphToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Graph controls"
      className="flex flex-wrap items-center gap-1 rounded-card border border-blue-200 bg-blue-25/95 p-1.5 shadow-sm backdrop-blur-sm"
    >
      <ToolbarButton label="Zoom in" onClick={onZoomIn}>
        <ZoomIn className="h-4 w-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Zoom out" onClick={onZoomOut}>
        <ZoomOut className="h-4 w-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Fit graph to screen" onClick={onFitView}>
        <Scan className="h-4 w-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Center graph" onClick={onCenterGraph}>
        <Crosshair className="h-4 w-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Reset layout" onClick={onResetLayout}>
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
      </ToolbarButton>

      <span className="mx-0.5 h-5 w-px bg-blue-200" aria-hidden="true" />

      <ToolbarButton label="Expand all branches" onClick={onExpandAll}>
        <ChevronsUpDown className="h-4 w-4" aria-hidden="true" />
      </ToolbarButton>
      <ToolbarButton label="Collapse all branches" onClick={onCollapseAll}>
        <ChevronsDownUp className="h-4 w-4" aria-hidden="true" />
      </ToolbarButton>

      <span className="mx-0.5 h-5 w-px bg-blue-200" aria-hidden="true" />

      <ToolbarButton label="Export graph as SVG" onClick={onExportSvg}>
        <Download className="h-4 w-4" aria-hidden="true" />
      </ToolbarButton>
      {viewMode !== 'fullscreen' ? (
        <ToolbarButton
          label={viewMode === 'expanded' ? 'Standard workspace' : 'Expand workspace'}
          active={viewMode === 'expanded'}
          onClick={onToggleExpandedView}
        >
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
        </ToolbarButton>
      ) : null}
      <ToolbarButton
        label={viewMode === 'fullscreen' ? 'Exit full screen' : 'Full screen graph'}
        active={viewMode === 'fullscreen'}
        onClick={onToggleFullscreen}
      >
        {viewMode === 'fullscreen' ? (
          <Minimize className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Maximize className="h-4 w-4" aria-hidden="true" />
        )}
      </ToolbarButton>
    </div>
  );
}
