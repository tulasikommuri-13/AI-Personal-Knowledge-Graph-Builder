import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { ChevronDown, ChevronRight, Database, FileText } from 'lucide-react';

export type MindMapNodeData = {
  label: string;
  subtitle: string;
  selected: boolean;
  highlighted: boolean;
  isExpanded: boolean;
  hasHiddenChildren: boolean;
  childCount: number;
  documentCount?: number;
  manual?: boolean;
};

export function RootNode({ data }: NodeProps<Node<MindMapNodeData>>) {
  return (
    <div
      className={[
        'animate-node-enter min-w-[200px] max-w-[250px] rounded-card border-2 px-4 py-3 text-left transition-[transform,box-shadow,border-color] duration-200 ease-out',
        data.selected
          ? 'scale-[1.03] border-blue-800 bg-blue-600 text-white shadow-lift'
          : 'border-blue-600 bg-blue-600 text-white shadow-soft hover:border-blue-700 hover:shadow-lift',
      ].join(' ')}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 shrink-0 text-blue-100" aria-hidden="true" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-100">
            Root
          </span>
        </div>
        {data.childCount > 0 ? (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-blue-700/80 px-2 py-0.5 text-[11px] font-semibold text-white">
            {data.isExpanded ? (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3 w-3" aria-hidden="true" />
            )}
            <span className="font-mono-num">{data.childCount}</span>
          </span>
        ) : null}
      </div>
      <p className="mt-1 line-clamp-2 text-[15px] font-semibold leading-snug text-white" title={data.label}>{data.label}</p>
      <p className="mt-0.5 text-[12px] text-blue-100">{data.subtitle}</p>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2.5 !w-2.5 !border-white !bg-blue-600"
      />
    </div>
  );
}

export function DocumentNode({ data }: NodeProps<Node<MindMapNodeData>>) {
  return (
    <div
      className={[
        'animate-node-enter w-[220px] rounded-card border border-l-4 px-3.5 py-2.5 text-left transition-[transform,box-shadow,border-color] duration-200 ease-out',
        data.selected
          ? 'scale-[1.03] border-blue-600 border-l-blue-600 bg-blue-50 shadow-lift'
          : 'border-blue-200 border-l-blue-500 bg-white shadow-soft hover:border-blue-400 hover:shadow-lift',
      ].join(' ')}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-blue-500 !bg-white"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-blue-700">
          <FileText className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
          Document
        </span>
        {data.childCount > 0 ? (
          <span className="inline-flex items-center gap-0.5 rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-800">
            {data.isExpanded ? (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3 w-3" aria-hidden="true" />
            )}
            <span className="font-mono-num">{data.childCount}</span>
          </span>
        ) : null}
      </div>
      <p className="mt-1 line-clamp-2 text-[14px] font-semibold leading-snug text-blue-900" title={data.label}>
        {data.label}
      </p>
      <p className="mt-0.5 text-[12px] text-blue-700">{data.subtitle}</p>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-blue-500 !bg-white"
      />
    </div>
  );
}
