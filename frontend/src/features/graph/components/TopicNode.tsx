import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { ChevronDown, ChevronRight, Layers } from 'lucide-react';
import type { MindMapNodeData } from './DocumentNode';

export function TopicNode({ data }: NodeProps<Node<MindMapNodeData>>) {
  return (
    <div
      className={[
        'animate-node-enter min-w-[180px] max-w-[220px] rounded-2xl border px-3.5 py-2.5 text-left transition-[transform,box-shadow,border-color] duration-200 ease-out',
        data.selected
          ? 'scale-[1.03] border-2 border-blue-600 bg-blue-100 shadow-lift'
          : 'border-blue-300 bg-blue-50 shadow-soft hover:border-blue-500 hover:shadow-lift',
      ].join(' ')}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-blue-600 !bg-blue-50"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-blue-700">
          <Layers className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
          Topic
        </span>
        {data.childCount > 0 ? (
          <span className="inline-flex items-center gap-0.5 rounded-full border border-blue-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-blue-800">
            {data.isExpanded ? (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3 w-3" aria-hidden="true" />
            )}
            <span className="font-mono-num">{data.childCount}</span>
          </span>
        ) : null}
      </div>
      <p className="mt-1 line-clamp-2 text-[14px] font-semibold leading-snug text-blue-900" title={data.label}>{data.label}</p>
      <p className="mt-0.5 text-[12px] text-blue-700">{data.subtitle}</p>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-blue-600 !bg-blue-50"
      />
    </div>
  );
}
