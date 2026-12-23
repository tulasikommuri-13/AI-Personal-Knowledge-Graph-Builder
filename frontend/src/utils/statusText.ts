import type { DocStatus } from '../api/types';

export const DOC_STATUS_ORDER: DocStatus[] = [
  'queued',
  'parsing',
  'extracting',
  'embedding',
  'graphing',
  'ready',
];

export function describeDocStatus(status: DocStatus): {
  label: string;
  detail: string;
  progress: number;
  terminal: boolean;
  urgency: 'ready' | 'active' | 'action';
} {
  switch (status) {
    case 'queued':
      return {
        label: 'Queued',
        detail: 'Queued, waiting to start reading your file.',
        progress: 12,
        terminal: false,
        urgency: 'active',
      };
    case 'parsing':
      return {
        label: 'Parsing',
        detail: 'Parsing, extracting clean text and pages.',
        progress: 30,
        terminal: false,
        urgency: 'active',
      };
    case 'extracting':
      return {
        label: 'Extracting',
        detail: 'Extracting concepts and relationships.',
        progress: 52,
        terminal: false,
        urgency: 'active',
      };
    case 'embedding':
      return {
        label: 'Embedding',
        detail: 'Embedding passages for semantic search.',
        progress: 72,
        terminal: false,
        urgency: 'active',
      };
    case 'graphing':
      return {
        label: 'Building graph',
        detail: 'Processing, about to build your graph.',
        progress: 90,
        terminal: false,
        urgency: 'active',
      };
    case 'ready':
      return {
        label: 'Ready',
        detail: 'Ready to explore, search, and chat.',
        progress: 100,
        terminal: true,
        urgency: 'ready',
      };
    case 'failed':
      return {
        label: 'Action needed',
        detail: 'Action needed: upload failed. Try again.',
        progress: 100,
        terminal: true,
        urgency: 'action',
      };
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function confidenceLabel(score: number): string {
  const pct = Math.round(score * 100);
  if (pct >= 85) return `High (${pct}%)`;
  if (pct >= 65) return `Medium (${pct}%)`;
  return `Low (${pct}%)`;
}
