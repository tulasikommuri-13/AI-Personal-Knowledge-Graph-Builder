import { useEffect, useRef, useState } from 'react';
import { BookOpenText, CircleHelp } from 'lucide-react';
import { AppApiError, isDemoMode } from '../../../api/client';
import { api } from '../../../api/endpoints';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { ErrorBanner } from '../../../components/ui/Feedback';
import { normalizeSpeechText } from '../../../utils/speechText';

type QuizQuestion = {
  question: string;
  options: string[];
  correct_answer: string;
  explanation: string;
  source_id: string;
  page: number | null;
};

type Props = {
  documentIds: string[];
  summary: string | null;
  summarySources: { document_id: string; filename: string }[];
  summaryLoading: boolean;
  summaryError: string | null;
  onGenerateSummary: () => void;
};

export function GraphLearningPanel({
  documentIds,
  summary,
  summarySources,
  summaryLoading,
  summaryError,
  onGenerateSummary,
}: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const summaryRef = useRef(summary);
  const audioUrlRef = useRef<string | null>(null);
  const pendingAudioRef = useRef<Promise<string> | null>(null);
  const pendingSummaryRef = useRef<string | null>(null);
  const playbackGenerationRef = useRef(0);
  const playRequestActiveRef = useRef(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [transcriptionError, setTranscriptionError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'notes' | 'quiz'>('notes');

  useEffect(() => () => {
    playbackGenerationRef.current += 1;
    const audio = audioRef.current;
    if (audio && (playRequestActiveRef.current || !audio.paused)) audio.pause();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
  }, []);

  const getAudioUrl = async (): Promise<string> => {
    if (audioUrlRef.current) return audioUrlRef.current;
    if (!summary) throw new Error('Generate a graph summary before requesting audio.');
    if (!pendingAudioRef.current || pendingSummaryRef.current !== summary) {
      const requestedSummary = summary;
      pendingSummaryRef.current = requestedSummary;
      const request = api.generateGraphSummaryAudio(normalizeSpeechText(requestedSummary))
        .then((blob) => {
          const url = URL.createObjectURL(blob);
          if (summaryRef.current === requestedSummary) audioUrlRef.current = url;
          else URL.revokeObjectURL(url);
          return url;
        })
        .finally(() => {
          if (pendingSummaryRef.current === requestedSummary) {
            pendingAudioRef.current = null;
            pendingSummaryRef.current = null;
          }
        });
      pendingAudioRef.current = request;
    }
    return pendingAudioRef.current;
  };

  const playSummary = async () => {
    if (!summary || playRequestActiveRef.current) return;
    const generation = ++playbackGenerationRef.current;
    playRequestActiveRef.current = true;
    setAudioError(null);
    setAudioLoading(true);
    try {
      const url = await getAudioUrl();
      if (generation !== playbackGenerationRef.current) return;
      const audio = audioRef.current;
      if (!audio) return;
      audio.src = url;
      await audio.play();
      if (generation === playbackGenerationRef.current) {
        setPlaying(true);
      } else {
        audio.pause();
        audio.currentTime = 0;
      }
    } catch (error) {
      if (generation === playbackGenerationRef.current) {
        setAudioError(error instanceof AppApiError ? error.message : 'Audio could not be played. Try again.');
        setPlaying(false);
      }
    } finally {
      if (generation === playbackGenerationRef.current) {
        playRequestActiveRef.current = false;
        setAudioLoading(false);
      }
    }
  };

  const stopAudio = () => {
    playbackGenerationRef.current += 1;
    const audio = audioRef.current;
    const shouldPause = playRequestActiveRef.current || Boolean(audio && !audio.paused);
    playRequestActiveRef.current = false;
    if (audio && shouldPause) {
      audio.pause();
      audio.currentTime = 0;
    }
    setAudioLoading(false);
    setPlaying(false);
    setAudioTime(0);
  };

  useEffect(() => {
    summaryRef.current = summary;
    stopAudio();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    pendingAudioRef.current = null;
    pendingSummaryRef.current = null;
    setAudioError(null);
  }, [summary]);

  useEffect(() => {
    if (autoPlay && summary) void playSummary();
  }, [autoPlay, summary]);

  const toggleAutoPlay = (enabled: boolean) => {
    setAutoPlay(enabled);
    if (!enabled) stopAudio();
  };

  const resumeAudio = async () => {
    const audio = audioRef.current;
    if (!audio || playRequestActiveRef.current) return;
    const generation = ++playbackGenerationRef.current;
    playRequestActiveRef.current = true;
    setAudioError(null);
    try {
      await audio.play();
      if (generation === playbackGenerationRef.current) setPlaying(true);
      else {
        audio.pause();
        audio.currentTime = 0;
      }
    } catch {
      if (generation === playbackGenerationRef.current) setAudioError('Audio could not be resumed. Try again.');
    } finally {
      if (generation === playbackGenerationRef.current) playRequestActiveRef.current = false;
    }
  };

  const generateQuiz = async () => {
    if (!documentIds.length || quizLoading) return;
    setQuizLoading(true);
    setQuizError(null);
    try {
      const result = await api.generateGraphQuiz(documentIds);
      setQuiz(result.questions);
      setRevealed({});
    } catch (error) {
      setQuizError(error instanceof AppApiError ? error.message : 'Quiz generation failed. Try again.');
    } finally {
      setQuizLoading(false);
    }
  };

  const transcribeFile = async (file?: File) => {
    if (!file || transcribing) return;
    setTranscribing(true);
    setTranscript(null);
    setTranscriptionError(null);
    try {
      const result = await api.transcribeAudio(file);
      setTranscript(result.text);
    } catch (error) {
      setTranscriptionError(error instanceof AppApiError ? error.message : 'Audio transcription failed. Try again.');
    } finally {
      setTranscribing(false);
    }
  };

  return (
    <Card className="min-w-0 overflow-hidden p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-blue-100 px-4 pt-4 sm:px-5">
        <div>
          <h2 className="text-lg font-semibold text-blue-900">Learn from your graph</h2>
          <p className="mt-1 pb-3 text-sm text-blue-700">Notes and questions grounded in your selected documents.</p>
        </div>
        <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800">
          {isDemoMode() ? 'Demo preview' : 'AI generated from sources'}
        </span>
      </div>

      <div role="tablist" aria-label="Graph learning tools" className="flex gap-1 overflow-x-auto border-b border-blue-100 bg-blue-50/70 px-3 py-2 sm:px-4">
        <button type="button" role="tab" aria-selected={activeTab === 'notes'} onClick={() => setActiveTab('notes')} className={`inline-flex min-h-10 items-center gap-2 rounded-control px-3 text-sm font-semibold transition-colors ${activeTab === 'notes' ? 'bg-white text-blue-900 shadow-sm ring-1 ring-blue-200' : 'text-blue-700 hover:bg-white/70 hover:text-blue-900'}`}>
          <BookOpenText className="h-4 w-4" aria-hidden="true" /> Notes &amp; audio
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'quiz'} onClick={() => setActiveTab('quiz')} className={`inline-flex min-h-10 items-center gap-2 rounded-control px-3 text-sm font-semibold transition-colors ${activeTab === 'quiz' ? 'bg-white text-blue-900 shadow-sm ring-1 ring-blue-200' : 'text-blue-700 hover:bg-white/70 hover:text-blue-900'}`}>
          <CircleHelp className="h-4 w-4" aria-hidden="true" /> Quiz
        </button>
      </div>

      <section role="tabpanel" aria-labelledby="graph-notes-title" hidden={activeTab !== 'notes'} className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="graph-notes-title" className="font-medium text-blue-900">Document notes</h3>
          {!summary ? <Button onClick={onGenerateSummary} loading={summaryLoading} disabled={!documentIds.length}>Generate summary</Button> : null}
        </div>
        {summaryLoading && !summary ? <p className="mt-3 text-sm text-blue-700">Building notes from extracted concepts and relationshipsâ€¦</p> : null}
        {summaryError ? <div className="mt-3"><ErrorBanner message={summaryError} /></div> : null}
        {summary ? (
          <>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-blue-800">{summary}</p>
            {summarySources.length ? <p className="mt-2 text-xs text-blue-600">Sources: {summarySources.map((source) => source.filename).join(', ')}</p> : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => void playSummary()} loading={audioLoading} disabled={audioLoading || !summary || isDemoMode()}>Play</Button>
              <Button size="sm" variant="outline" onClick={() => { audioRef.current?.pause(); setPlaying(false); }} disabled={!playing}>Pause</Button>
              <Button size="sm" variant="outline" onClick={() => void resumeAudio()} disabled={!audioUrlRef.current || playing || audioLoading || isDemoMode()}>Resume</Button>
              <Button size="sm" variant="outline" onClick={stopAudio} disabled={!playing && !audioLoading}>Stop</Button>
              <label className="ml-1 flex items-center gap-2 text-sm text-blue-800">
                <input type="checkbox" checked={autoPlay} disabled={isDemoMode()} onChange={(event) => toggleAutoPlay(event.target.checked)} />
                Auto-play
              </label>
              {audioDuration > 0 || playing ? (
                <span className="font-mono-num ml-auto text-[13px] text-blue-700">
                  {Math.floor(audioTime / 60)}:{String(Math.floor(audioTime % 60)).padStart(2, '0')} / {Math.floor(audioDuration / 60)}:{String(Math.floor(audioDuration % 60)).padStart(2, '0')}
                </span>
              ) : null}
            </div>
            {isDemoMode() ? <p className="mt-2 text-xs text-blue-700">Spoken playback is unavailable for seeded demo notes.</p> : null}
            <audio
              ref={audioRef}
              className="sr-only"
              onEnded={() => {
                setPlaying(false);
                setAudioTime(0);
              }}
              onPause={() => setPlaying(false)}
              onPlay={() => setPlaying(true)}
              onLoadedMetadata={(event) => setAudioDuration(event.currentTarget.duration || 0)}
              onTimeUpdate={(event) => setAudioTime(event.currentTarget.currentTime || 0)}
            />
            {audioError ? <div className="mt-3"><ErrorBanner message={audioError} /></div> : null}
          </>
        ) : null}
      </section>

      <section role="tabpanel" aria-labelledby="graph-quiz-title" hidden={activeTab !== 'quiz'} className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 id="graph-quiz-title" className="font-medium text-blue-900">Knowledge check</h3>
            <p className="mt-1 text-sm text-blue-700">Each answer is tied to a source chunk and page when available.</p>
          </div>
          <Button variant="outline" onClick={() => void generateQuiz()} loading={quizLoading} disabled={!documentIds.length || quizLoading}>Generate quiz</Button>
        </div>
        {quizError ? <div className="mt-3"><ErrorBanner message={quizError} /></div> : null}
        <div className="mt-3 space-y-3">
          {quiz.map((item, index) => (
            <article key={`${item.source_id}-${index}`} className="rounded-lg border border-blue-200 p-3">
              <p className="text-sm font-medium text-blue-900">{index + 1}. {item.question}</p>
              <ul className="mt-2 space-y-1 text-sm text-blue-800">{item.options.map((option) => <li key={option}>{option}</li>)}</ul>
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => setRevealed((current) => ({ ...current, [index]: !current[index] }))}>
                {revealed[index] ? 'Hide answer' : 'Show answer'}
              </Button>
              {revealed[index] ? <p className="mt-1 text-sm text-blue-800">Answer: {item.correct_answer}. {item.explanation}{item.page != null ? ` (page ${item.page})` : ''}</p> : null}
            </article>
          ))}
        </div>
      </section>

      <section className="mt-4 border-t border-blue-200 pt-4" aria-labelledby="audio-transcription-title">
        <h3 id="audio-transcription-title" className="font-medium text-blue-900">Audio transcription</h3>
        <p className="mt-1 text-sm text-blue-700">Transcribe an audio recording with the configured Groq speech service.</p>
        <input
          className="mt-3 block max-w-full text-sm text-blue-800 file:mr-3 file:rounded-control file:border file:border-blue-200 file:bg-blue-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-blue-800"
          type="file"
          accept=".flac,.mp3,.mp4,.mpeg,.mpga,.m4a,.ogg,.wav,.webm,audio/*"
          disabled={transcribing || isDemoMode()}
          onChange={(event) => void transcribeFile(event.target.files?.[0])}
          aria-label="Choose audio to transcribe"
        />
        {isDemoMode() ? <p className="mt-2 text-xs text-blue-600">Audio transcription is disabled in demo mode.</p> : null}
        {transcribing ? <p className="mt-2 text-sm text-blue-700">Transcribing audioâ€¦</p> : null}
        {transcriptionError ? <div className="mt-2"><ErrorBanner message={transcriptionError} /></div> : null}
        {transcript ? <p className="mt-3 whitespace-pre-wrap rounded-lg bg-blue-50 p-3 text-sm leading-6 text-blue-800">{transcript}</p> : null}
      </section>
    </Card>
  );
}

