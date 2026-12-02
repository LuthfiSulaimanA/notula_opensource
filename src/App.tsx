import { useEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { CreateSummaryView } from './components/CreateSummaryView';
import { SummaryReaderView } from './components/SummaryReaderView';
import { SAMPLE_MEETING_SUMMARY } from './data/sampleMeeting';
import type { MeetingSummary, ProcessingState, SummaryDepth } from './types/meeting';
import { downloadMarkdownFile } from './utils/formatters';

const STORAGE_KEY = 'notula_meeting_summaries_v1';

function loadInitialSummaries(): MeetingSummary[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [SAMPLE_MEETING_SUMMARY];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [SAMPLE_MEETING_SUMMARY];
    }
    const hasSample = parsed.some((s: MeetingSummary) => s.id === SAMPLE_MEETING_SUMMARY.id);
    return hasSample ? parsed : [...parsed, SAMPLE_MEETING_SUMMARY];
  } catch {
    return [SAMPLE_MEETING_SUMMARY];
  }
}

export default function App() {
  const [summaries, setSummaries] = useState<MeetingSummary[]>(() => loadInitialSummaries());
  const [viewMode, setViewMode] = useState<'create' | 'read'>('create');
  const [activeSummaryId, setActiveSummaryId] = useState<string | null>(SAMPLE_MEETING_SUMMARY.id);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Local session audio object URLs keyed by summary ID for synchronized playback
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});

  const [processing, setProcessing] = useState<ProcessingState>({
    stage: 'idle',
    uploadProgress: 0,
    message: '',
  });

  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeUploadJobIdRef = useRef<string | null>(null);
  const uploadCancelledRef = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(summaries));
    } catch {
      // Ignore quota errors
    }
  }, [summaries]);

  useEffect(() => {
    return () => {
      uploadCancelledRef.current = true;
      xhrRef.current?.abort();
      eventSourceRef.current?.close();
      abortControllerRef.current?.abort();
    };
  }, []);

  const activeSummary =
    summaries.find((item) => item.id === activeSummaryId) ?? summaries[0] ?? null;

  function cancelActiveJobs() {
    uploadCancelledRef.current = true;
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (activeUploadJobIdRef.current) {
      const cleanupId = activeUploadJobIdRef.current;
      activeUploadJobIdRef.current = null;
      void fetch(`/api/meetings/upload/${encodeURIComponent(cleanupId)}`, {
        method: 'DELETE',
      }).catch(() => {});
    }
    setProcessing({ stage: 'idle', uploadProgress: 0, message: '' });
  }

  function handleSaveNewSummary(
    payload: Omit<MeetingSummary, 'id' | 'createdAt'>,
    attachedFile?: File
  ) {
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `rapat-${Date.now()}`;

    const newSummary: MeetingSummary = {
      ...payload,
      id,
      createdAt: new Date().toISOString(),
    };

    if (attachedFile) {
      const objectUrl = URL.createObjectURL(attachedFile);
      setAudioUrls((prev) => ({ ...prev, [id]: objectUrl }));
    }

    setSummaries((prev) => [newSummary, ...prev]);
    setActiveSummaryId(id);
    setViewMode('read');
    setProcessing({ stage: 'idle', uploadProgress: 0, message: '' });
  }

  function uploadSingleChunk(
    jobId: string,
    index: number,
    blob: Blob,
    onProgress: (loadedBytes: number) => void
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(event.loaded);
        }
      };

      xhr.onabort = () => {
        xhrRef.current = null;
        reject(new Error('ABORTED'));
      };

      xhr.onerror = () => {
        xhrRef.current = null;
        reject(new Error('Koneksi terputus saat mengunggah potongan audio.'));
      };

      xhr.onload = () => {
        xhrRef.current = null;
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
          return;
        }
        let errMessage = `Gagal mengunggah potongan audio (kode status ${xhr.status}).`;
        try {
          const body = JSON.parse(xhr.responseText || '{}') as { error?: string };
          if (body.error) errMessage = body.error;
        } catch {
          // Keep default status message
        }
        reject(new Error(errMessage));
      };

      xhr.open(
        'POST',
        `/api/meetings/upload/chunk/${encodeURIComponent(jobId)}?index=${index}`
      );
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.send(blob);
    });
  }

  async function handleStartAudioAnalysis(params: {
    file: File;
    title: string;
    context: string;
    depth: SummaryDepth;
    durationSeconds?: number;
  }) {
    cancelActiveJobs();
    uploadCancelledRef.current = false;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks (safe under Cloud Run 32 MB request limit)
    const totalChunks = Math.max(1, Math.ceil(params.file.size / CHUNK_SIZE));

    setProcessing({
      stage: 'uploading_server',
      uploadProgress: 0,
      message: 'Menyiapkan unggahan berkas audio...',
      fileName: params.file.name,
    });

    try {
      // 1. Initialize chunked upload session
      const initRes = await fetch('/api/meetings/upload/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          fileName: params.file.name,
          fileSize: params.file.size,
          mimeType: params.file.type,
          title: params.title,
          context: params.context,
          depth: params.depth,
          durationSeconds: params.durationSeconds
            ? Math.round(params.durationSeconds)
            : undefined,
          totalChunks,
        }),
      });

      const initData = (await initRes.json().catch(() => ({}))) as {
        jobId?: string;
        chunkSize?: number;
        error?: string;
      };

      if (!initRes.ok || !initData.jobId) {
        throw new Error(
          initData.error || `Gagal memulai unggahan berkas audio (kode status ${initRes.status}).`
        );
      }

      const jobId = initData.jobId;
      activeUploadJobIdRef.current = jobId;
      const effectiveChunkSize = initData.chunkSize || CHUNK_SIZE;
      const actualTotalChunks = Math.max(1, Math.ceil(params.file.size / effectiveChunkSize));

      // 2. Upload 4 MB chunks sequentially with automatic retry on transient failure
      let uploadedBytes = 0;
      for (let index = 0; index < actualTotalChunks; index += 1) {
        if (uploadCancelledRef.current) return;

        const start = index * effectiveChunkSize;
        const end = Math.min(params.file.size, start + effectiveChunkSize);
        const chunkBlob = params.file.slice(start, end);

        let attempt = 0;
        while (true) {
          try {
            await uploadSingleChunk(jobId, index, chunkBlob, (chunkLoaded) => {
              const totalLoaded = Math.min(params.file.size, uploadedBytes + chunkLoaded);
              const percent = Math.round((totalLoaded / params.file.size) * 100);
              setProcessing((prev) => ({
                ...prev,
                uploadProgress: percent,
                message:
                  percent < 100
                    ? `Mengunggah berkas audio (${percent}% · bagian ${index + 1}/${actualTotalChunks})...`
                    : 'Unggahan selesai. Menyiapkan pemrosesan audio...',
              }));
            });
            break;
          } catch (chunkErr) {
            if (uploadCancelledRef.current || (chunkErr as Error).message === 'ABORTED') {
              return;
            }
            attempt += 1;
            if (attempt >= 3) {
              throw chunkErr;
            }
            await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
          }
        }

        uploadedBytes = end;
        const percent = Math.round((uploadedBytes / params.file.size) * 100);
        setProcessing((prev) => ({
          ...prev,
          uploadProgress: percent,
          message:
            percent < 100
              ? `Mengunggah berkas audio (${percent}% · bagian ${index + 1}/${actualTotalChunks})...`
              : 'Unggahan selesai. Menyiapkan pemrosesan audio...',
        }));
      }

      if (uploadCancelledRef.current) return;

      // 3. Finalize chunked upload
      const completeRes = await fetch(
        `/api/meetings/upload/complete/${encodeURIComponent(jobId)}`,
        {
          method: 'POST',
          signal: controller.signal,
        }
      );
      const completeData = (await completeRes.json().catch(() => ({}))) as { error?: string };
      if (!completeRes.ok) {
        throw new Error(
          completeData.error ||
            `Gagal menyelesaikan unggahan berkas audio (kode status ${completeRes.status}).`
        );
      }

      activeUploadJobIdRef.current = null;
      abortControllerRef.current = null;

      // 4. Stream Gemini Files API upload, audio processing, and Indonesian summary generation
      setProcessing({
        stage: 'uploading_ai',
        uploadProgress: 100,
        message: 'Mengirim rekaman audio ke pemroses Gemini Files API...',
        fileName: params.file.name,
      });

      const es = new EventSource(`/api/meetings/analyze/${encodeURIComponent(jobId)}`);
      eventSourceRef.current = es;
      let finished = false;

      es.addEventListener('progress', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as {
            stage?: ProcessingState['stage'];
            message?: string;
          };
          setProcessing((prev) => ({
            ...prev,
            stage: data.stage || prev.stage,
            message: data.message || prev.message,
          }));
        } catch {
          // Ignore malformed progress packet
        }
      });

      es.addEventListener('complete', (event) => {
        finished = true;
        es.close();
        eventSourceRef.current = null;
        try {
          const data = JSON.parse((event as MessageEvent).data) as {
            summary: Omit<MeetingSummary, 'id' | 'createdAt'>;
          };
          handleSaveNewSummary(data.summary, params.file);
        } catch {
          setProcessing({
            stage: 'error',
            uploadProgress: 0,
            message: '',
            errorMessage: 'Gagal membaca hasil ringkasan dari server.',
          });
        }
      });

      es.addEventListener('error', (event) => {
        if (finished) return;
        finished = true;
        es.close();
        eventSourceRef.current = null;

        let serverMessage = 'Terjadi kendala saat menganalisis rekaman rapat. Silakan coba lagi.';
        if ('data' in event && typeof (event as MessageEvent).data === 'string') {
          try {
            const payload = JSON.parse((event as MessageEvent).data) as { message?: string };
            if (payload.message) serverMessage = payload.message;
          } catch {
            // Keep default message
          }
        }
        setProcessing({
          stage: 'error',
          uploadProgress: 0,
          message: '',
          errorMessage: serverMessage,
        });
      });
    } catch (err) {
      if (uploadCancelledRef.current || (err as Error).name === 'AbortError') return;
      if (activeUploadJobIdRef.current) {
        const cleanupId = activeUploadJobIdRef.current;
        activeUploadJobIdRef.current = null;
        void fetch(`/api/meetings/upload/${encodeURIComponent(cleanupId)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
      setProcessing({
        stage: 'error',
        uploadProgress: 0,
        message: '',
        errorMessage:
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah berkas audio. Silakan coba lagi.',
      });
    } finally {
      abortControllerRef.current = null;
    }
  }

  async function handleStartTranscriptAnalysis(params: {
    transcript: string;
    title: string;
    context: string;
    depth: SummaryDepth;
  }) {
    cancelActiveJobs();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setProcessing({
      stage: 'summarizing',
      uploadProgress: 100,
      message: 'Menyusun bab topik, poin pembahasan, istilah penting, dan kesimpulan utama...',
      fileName: params.title || 'Transkrip Rapat',
    });

    try {
      const response = await fetch('/api/meetings/summarize-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: controller.signal,
      });

      const data = (await response.json()) as {
        summary?: Omit<MeetingSummary, 'id' | 'createdAt'>;
        error?: string;
      };

      if (!response.ok || !data.summary) {
        throw new Error(data.error || 'Gagal menyusun ringkasan dari transkrip.');
      }

      handleSaveNewSummary(data.summary);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setProcessing({
        stage: 'error',
        uploadProgress: 0,
        message: '',
        errorMessage:
          err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses transkrip.',
      });
    } finally {
      abortControllerRef.current = null;
    }
  }

  function handleDeleteSummary(id: string) {
    if (audioUrls[id]) {
      URL.revokeObjectURL(audioUrls[id]);
      setAudioUrls((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }

    setSummaries((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (activeSummaryId === id) {
        const fallback = next[0] ?? null;
        setActiveSummaryId(fallback?.id ?? null);
        if (!fallback) setViewMode('create');
      }
      return next;
    });
  }

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] text-[#0F172A]">
      <Sidebar
        summaries={summaries}
        activeSummaryId={activeSummaryId}
        viewMode={viewMode}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onCreateNew={() => {
          setViewMode('create');
          if (processing.stage === 'error') {
            setProcessing({ stage: 'idle', uploadProgress: 0, message: '' });
          }
        }}
        onSelectSummary={(id) => {
          setActiveSummaryId(id);
          setViewMode('read');
        }}
        onDeleteSummary={handleDeleteSummary}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Contextual Workspace Top Bar — 3 clean zones, single-line controls */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Mobile drawer trigger + contextual breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka panel arsip"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 -ml-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <button
                type="button"
                onClick={() => setViewMode('create')}
                className="text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Ruang Kerja
              </button>
              <span className="text-slate-300 shrink-0" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-900 truncate">
                {viewMode === 'create'
                  ? 'Ringkasan Baru'
                  : activeSummary?.judul || 'Dokumen Ringkasan'}
              </span>
            </nav>
          </div>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Navigasi bagian"
            className="hidden md:flex items-center gap-6 text-sm text-slate-600 shrink-0"
          >
            {viewMode === 'read' && activeSummary ? (
              <>
                <a
                  href="#ringkasan-eksekutif"
                  className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  Ringkasan
                </a>
                <a
                  href="#pembahasan-bab"
                  className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  Bab Topik
                </a>
                <a
                  href="#istilah-penting"
                  className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  Istilah Penting
                </a>
                <a
                  href="#kesimpulan-utama"
                  className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  Kesimpulan
                </a>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSummaryId(SAMPLE_MEETING_SUMMARY.id);
                    setViewMode('read');
                  }}
                  className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  Contoh Hasil
                </button>
              </>
            )}
          </nav>

          {/* Zone 3: 1 primary contextual action */}
          <div className="shrink-0">
            {viewMode === 'read' && activeSummary ? (
              <button
                type="button"
                onClick={() => downloadMarkdownFile(activeSummary)}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Ekspor Markdown
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (activeSummary) {
                    setViewMode('read');
                  }
                }}
                disabled={!activeSummary}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                Buka Arsip Terakhir
              </button>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1">
          {viewMode === 'create' || !activeSummary ? (
            <CreateSummaryView
              processing={processing}
              onCancelProcessing={cancelActiveJobs}
              onStartAudioAnalysis={handleStartAudioAnalysis}
              onStartTranscriptAnalysis={handleStartTranscriptAnalysis}
              onOpenSample={() => {
                setActiveSummaryId(SAMPLE_MEETING_SUMMARY.id);
                setViewMode('read');
              }}
            />
          ) : (
            <SummaryReaderView
              summary={activeSummary}
              audioUrl={audioUrls[activeSummary.id]}
            />
          )}
        </main>
      </div>
    </div>
  );
}
