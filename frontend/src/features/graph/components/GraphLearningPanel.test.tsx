import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api/endpoints';
import { GraphLearningPanel } from './GraphLearningPanel';

const props = {
  documentIds: ['doc-1'],
  summary: 'Python connects to machine learning in the source graph.',
  summarySources: [{ document_id: 'doc-1', filename: 'notes.pdf' }],
  summaryLoading: false,
  summaryError: null,
  onGenerateSummary: vi.fn(),
};

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

function mockObjectUrls() {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:summary-audio') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
}

describe('GraphLearningPanel audio playback', () => {
  it('does not request audio until Play when auto-play is off', () => {
    const audioRequest = vi.spyOn(api, 'generateGraphSummaryAudio').mockResolvedValue(new Blob(['audio']));
    render(<GraphLearningPanel {...props} />);
    expect(audioRequest).not.toHaveBeenCalled();
  });

  it('starts playback once when auto-play is enabled', async () => {
    const audioRequest = vi.spyOn(api, 'generateGraphSummaryAudio').mockResolvedValue(new Blob(['audio']));
    mockObjectUrls();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    render(<GraphLearningPanel {...props} />);
    fireEvent.click(screen.getByLabelText('Auto-play'));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    expect(audioRequest).toHaveBeenCalledTimes(1);
  });

  it('Stop cancels pending audio so it cannot start playback later', async () => {
    let resolveAudio!: (blob: Blob) => void;
    const audioRequest = vi.spyOn(api, 'generateGraphSummaryAudio').mockImplementation(
      () => new Promise((resolve) => { resolveAudio = resolve; })
    );
    mockObjectUrls();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    render(<GraphLearningPanel {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(audioRequest).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    resolveAudio(new Blob(['audio']));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled());
    expect(play).not.toHaveBeenCalled();
  });

  it('Stop pauses again if an already-started play request resolves afterward', async () => {
    vi.spyOn(api, 'generateGraphSummaryAudio').mockResolvedValue(new Blob(['audio']));
    mockObjectUrls();
    let resolvePlay!: () => void;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(
      () => new Promise<void>((resolve) => { resolvePlay = resolve; })
    );
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    render(<GraphLearningPanel {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(resolvePlay).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    resolvePlay();
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled();
  });
});
