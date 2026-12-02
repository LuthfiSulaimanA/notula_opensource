import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  FileAudio,
  FileText,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Square,
  Upload,
  X,
} from 'lucide-react';
import type { ProcessingState, SummaryDepth } from '../types/meeting';
import { formatFileSize, formatSecondsToTimecode } from '../utils/formatters';

type InputTab = 'upload' | 'record' | 'transcript';

interface CreateSummaryViewProps {
  processing: ProcessingState;
  onCancelProcessing: () => void;
  onStartAudioAnalysis: (params: {
    file: File;
    title: string;
    context: string;
    depth: SummaryDepth;
    durationSeconds?: number;
  }) => void;
  onStartTranscriptAnalysis: (params: {
    transcript: string;
    title: string;
    context: string;
    depth: SummaryDepth;
  }) => void;
  onOpenSample: () => void;
}

const DEPTH_OPTIONS: { value: SummaryDepth; label: string; description: string }[] = [
  {
    value: 'ringkas',
    label: 'Ringkas',
    description: '3–5 bab inti & keputusan utama',
  },
  {
    value: 'lengkap',
    label: 'Lengkap',
    description: '4–8 bab terstruktur, poin jelas & glosarium',
  },
  {
    value: 'mendalam',
    label: 'Mendalam (3 Jam)',
    description: '6–12 bab komprehensif, argumen & seluruh istilah',
  },
];

const ACCEPTED_AUDIO_EXTENSIONS =
  '.mp3,.m4a,.wav,.ogg,.opus,.flac,.aac,.webm,.mp4,.amr,audio/*,video/mp4,video/webm';

export function CreateSummaryView({
  processing,
  onCancelProcessing,
  onStartAudioAnalysis,
  onStartTranscriptAnalysis,
  onOpenSample,
}: CreateSummaryViewProps) {
  const [activeTab, setActiveTab] = useState<InputTab>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [audioDuration, setAudioDuration] = useState<number | undefined>(undefined);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Form options
  const [title, setTitle] = useState('');
  const [context, setContext] = useState('');
  const [depth, setDepth] = useState<SummaryDepth>('mendalam');
  const [transcript, setTranscript] = useState('');

  // Live microphone recording state
  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [recSeconds, setRecSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(24).fill(6));

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const isBusy =
    processing.stage === 'uploading_server' ||
    processing.stage === 'uploading_ai' ||
    processing.stage === 'processing_audio' ||
    processing.stage === 'summarizing';

  useEffect(() => {
    return () => {
      stopRecorderResources();
    };
  }, []);

  function stopRecorderResources() {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (animFrameRef.current !== null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }

  function inspectAudioDuration(file: File) {
    setAudioDuration(undefined);
    const objectUrl = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setAudioDuration(audio.duration);
      }
      URL.revokeObjectURL(objectUrl);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(objectUrl);
    };
    audio.src = objectUrl;
  }

  function handleSelectFile(file: File | undefined) {
    if (!file) return;
    setLocalError(null);
    if (file.size > 500 * 1024 * 1024) {
      setLocalError(
        'Ukuran berkas melebihi 500 MB. Untuk rekaman 3 jam, kompres ke format MP3 atau M4A (64–128 kbps).'
      );
      return;
    }
    setSelectedFile(file);
    inspectAudioDuration(file);
    if (!title.trim()) {
      const cleaned = file.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      if (cleaned) setTitle(cleaned);
    }
  }

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    handleSelectFile(e.target.files?.[0]);
    e.target.value = '';
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    handleSelectFile(e.dataTransfer.files?.[0]);
  }

  async function startRecording() {
    setLocalError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setLocalError('Peramban ini tidak mendukung perekaman audio langsung. Gunakan tab Unggah Audio.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      recordedChunksRef.current = [];

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const timestamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        const file = new File([blob], `Rekaman-Rapat-${timestamp}.${ext}`, { type: mimeType });
        setSelectedFile(file);
        setAudioDuration(recSeconds > 0 ? recSeconds : undefined);
        inspectAudioDuration(file);
        setActiveTab('upload');
        stopRecorderResources();
        setRecState('idle');
        setLevels(Array(24).fill(6));
      };

      // Live audio analyser for real microphone waveform levels
      const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const ctx = new AudioContextCtor();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateBars = () => {
          analyser.getByteFrequencyData(dataArray);
          const nextLevels = Array.from({ length: 24 }, (_, idx) => {
            const val = dataArray[idx] ?? 0;
            return Math.max(6, Math.min(100, Math.round((val / 255) * 100)));
          });
          setLevels(nextLevels);
          animFrameRef.current = window.requestAnimationFrame(updateBars);
        };
        animFrameRef.current = window.requestAnimationFrame(updateBars);
      }

      recorder.start(1000);
      setRecSeconds(0);
      setRecState('recording');
      timerIntervalRef.current = window.setInterval(() => {
        setRecSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      setLocalError(
        'Izin mikrofon ditolak atau perangkat mikrofon tidak ditemukan. Pastikan izin mikrofon aktif.'
      );
      stopRecorderResources();
    }
  }

  function togglePauseRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (recState === 'recording') {
      recorder.pause();
      setRecState('paused');
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    } else if (recState === 'paused') {
      recorder.resume();
      setRecState('recording');
      timerIntervalRef.current = window.setInterval(() => {
        setRecSeconds((prev) => prev + 1);
      }, 1000);
    }
  }

  function stopRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);

    if (activeTab === 'transcript') {
      if (transcript.trim().length < 40) {
        setLocalError('Tempel minimal beberapa kalimat transkrip rapat untuk diringkas.');
        return;
      }
      onStartTranscriptAnalysis({
        transcript: transcript.trim(),
        title: title.trim(),
        context: context.trim(),
        depth,
      });
      return;
    }

    if (!selectedFile) {
      setLocalError('Pilih atau rekam berkas audio rapat terlebih dahulu.');
      return;
    }

    onStartAudioAnalysis({
      file: selectedFile,
      title: title.trim(),
      context: context.trim(),
      depth,
      durationSeconds: audioDuration,
    });
  }

  const pipelineSteps = [
    { key: 'uploading_server', label: 'Mengunggah berkas audio' },
    { key: 'uploading_ai', label: 'Mengirim ke pemroses audio' },
    { key: 'processing_audio', label: 'Menganalisis saluran suara' },
    { key: 'summarizing', label: 'Menyusun bab, istilah & kesimpulan' },
  ] as const;

  const currentStageIndex = pipelineSteps.findIndex((s) => s.key === processing.stage);

  if (isBusy) {
    return (
      <div className="max-w-3xl mx-auto py-10 px-6 sm:px-8">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
                Memproses Rekaman Rapat
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">{processing.message}</p>
            </div>
            <button
              type="button"
              onClick={onCancelProcessing}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Batalkan
            </button>
          </div>

          {processing.fileName && (
            <div className="mt-5 flex items-center gap-2 text-xs text-slate-500">
              <FileAudio className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="truncate font-mono">{processing.fileName}</span>
            </div>
          )}

          {/* Real byte upload progress bar during server upload, indeterminate pulse bar after */}
          <div className="mt-6">
            <div className="flex items-center justify-between text-xs text-slate-600 mb-2">
              <span>Progres pemrosesan</span>
              <span className="font-mono tabular-nums">
                {processing.stage === 'uploading_server'
                  ? `${processing.uploadProgress}%`
                  : `Tahap ${Math.max(1, currentStageIndex + 1)} / ${pipelineSteps.length}`}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1D4ED8] rounded-full transition-all duration-300"
                style={{
                  width:
                    processing.stage === 'uploading_server'
                      ? `${Math.max(4, processing.uploadProgress)}%`
                      : `${Math.min(95, ((currentStageIndex + 1) / pipelineSteps.length) * 90)}%`,
                }}
              />
            </div>
          </div>

          {/* Pipeline step checklist */}
          <ol className="mt-7 space-y-3 border-t border-slate-200 pt-6">
            {pipelineSteps.map((step, index) => {
              const isDone = currentStageIndex > index;
              const isCurrent = currentStageIndex === index;
              return (
                <li key={step.key} className="flex items-center gap-3 text-sm">
                  <span
                    className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-mono shrink-0 ${
                      isDone
                        ? 'bg-[#16A34A]/12 text-[#16A34A]'
                        : isCurrent
                          ? 'bg-[#1D4ED8] text-white'
                          : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {isDone ? <Check className="w-3.5 h-3.5" /> : index + 1}
                  </span>
                  <span
                    className={
                      isDone
                        ? 'text-slate-500'
                        : isCurrent
                          ? 'font-medium text-slate-900'
                          : 'text-slate-400'
                    }
                  >
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>

          <p className="mt-6 text-xs text-slate-500 leading-relaxed">
            Untuk rekaman rapat berdurasi hingga 3 jam, proses mendengarkan dan penyusunan bab terstruktur
            biasanya memerlukan waktu 1–3 menit. Jangan tutup tab ini hingga ringkasan selesai.
          </p>
        </div>

        {/* Document skeleton matching final reader geometry */}
        <div className="mt-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6 animate-pulse">
          <div className="space-y-2.5">
            <div className="h-3.5 w-48 bg-slate-100 rounded" />
            <div className="h-7 w-3/4 bg-slate-200/70 rounded" />
          </div>
          <div className="space-y-2 border-t border-slate-100 pt-5">
            <div className="h-3.5 w-full bg-slate-100 rounded" />
            <div className="h-3.5 w-11/12 bg-slate-100 rounded" />
            <div className="h-3.5 w-4/5 bg-slate-100 rounded" />
          </div>
          <div className="space-y-3 border-t border-slate-100 pt-5">
            <div className="h-5 w-56 bg-slate-200/70 rounded" />
            <div className="h-3.5 w-full bg-slate-100 rounded" />
            <div className="h-3.5 w-5/6 bg-slate-100 rounded" />
          </div>
        </div>
      </div>
    );
  }

  const displayError = localError || (processing.stage === 'error' ? processing.errorMessage : null);

  return (
    <div className="max-w-5xl mx-auto py-8 sm:py-10 px-6 sm:px-8">
      {/* Editorial Intro */}
      <div className="max-w-2xl">
        <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight [text-wrap:balance]">
          Ringkas rekaman rapat panjang menjadi bab terstruktur
        </h1>
        <p className="mt-2.5 text-[15px] text-slate-600 leading-relaxed">
          Unggah rekaman rapat hingga 3 jam dalam format audio atau tempel transkrip. Ringkasan disusun
          otomatis dalam bahasa Indonesia lengkap dengan pembagian bab topik, poin pembahasan, sorotan
          istilah penting, dan kesimpulan utama.
        </p>
      </div>

      {/* Mode Switcher — Functional interactive segmented control */}
      <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div
          role="tablist"
          aria-label="Sumber materi rapat"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'upload'}
            onClick={() => {
              setActiveTab('upload');
              setLocalError(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'upload'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>Unggah Audio</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'record'}
            onClick={() => {
              setActiveTab('record');
              setLocalError(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'record'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span>Rekam Langsung</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'transcript'}
            onClick={() => {
              setActiveTab('transcript');
              setLocalError(null);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'transcript'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Tempel Transkrip</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSample}
          className="text-sm font-medium text-[#1D4ED8] hover:text-[#1E40AF] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
        >
          Lihat contoh ringkasan 3 jam
        </button>
      </div>

      {/* Error banner */}
      {displayError && (
        <div
          role="alert"
          className="mt-6 flex items-start gap-3 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-[#991B1B]"
        >
          <AlertCircle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-medium text-[#7F1D1D]">Pemrosesan belum berhasil</p>
            <p className="mt-0.5 leading-relaxed">{displayError}</p>
          </div>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            aria-label="Tutup pesan kesalahan"
            className="text-red-500 hover:text-red-800 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Form — Clean 2-column desktop split without nested cards */}
      <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Primary Focal Anchor (Dropzone / Recorder / Transcript) */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          {activeTab === 'upload' && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-slate-900">Berkas Rekaman Rapat</h2>
                <span className="text-xs text-slate-500 font-mono tabular-nums">Maks. 500 MB</span>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_AUDIO_EXTENSIONS}
                onChange={handleFileInputChange}
                className="hidden"
              />

              {!selectedFile ? (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`flex flex-col items-center justify-center text-center px-6 py-14 rounded-lg border-2 border-dashed cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                    isDragging
                      ? 'border-[#1D4ED8] bg-[#1D4ED8]/5'
                      : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-50'
                  }`}
                >
                  <div className="w-12 h-12 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 mb-4">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    Seret berkas audio rapat ke sini, atau klik untuk memilih
                  </p>
                  <p className="mt-2 text-xs text-slate-500 max-w-md leading-relaxed">
                    Mendukung rekaman panjang hingga 3+ jam dalam format MP3, M4A, WAV, OGG, FLAC, AAC,
                    WebM, atau MP4.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#1D4ED8] shrink-0">
                        <FileAudio className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {selectedFile.name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 font-mono tabular-nums">
                          <span>{formatFileSize(selectedFile.size)}</span>
                          {audioDuration && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Durasi {formatSecondsToTimecode(audioDuration)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        setAudioDuration(undefined);
                      }}
                      aria-label="Hapus berkas terpilih"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="mt-4 pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
                    <span className="text-xs text-slate-600">
                      Berkas siap dianalisis secara menyeluruh oleh pemroses audio.
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0"
                    >
                      Ganti berkas
                    </button>
                  </div>
                </div>
              )}

              {/* Concise output structure overview */}
              <div className="mt-6 pt-5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-slate-600">
                <div>
                  <p className="font-semibold text-slate-900">01. Bab Topik Utama</p>
                  <p className="mt-1 leading-relaxed">
                    Dibagi kronologis sesuai topik dengan penanda waktu per sesi.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-900">02. Poin Pembahasan</p>
                  <p className="mt-1 leading-relaxed">
                    Bullet points jernih yang merangkum fakta, argumen, dan keputusan.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-900">03. Istilah & Kesimpulan</p>
                  <p className="mt-1 leading-relaxed">
                    Glosarium istilah penting, kesimpulan utama, dan tindak lanjut di akhir.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'record' && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-slate-900">Rekam Rapat Langsung</h2>
                <span className="text-xs text-slate-500">Mikrofon perangkat</span>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-6 py-10 text-center">
                <div className="font-mono text-4xl font-medium tracking-tight text-slate-900 tabular-nums">
                  {formatSecondsToTimecode(recSeconds)}
                </div>

                <div className="mt-2 text-xs text-slate-600 min-h-[18px]">
                  {recState === 'recording' && (
                    <span className="inline-flex items-center gap-2 font-medium text-[#DC2626]">
                      <span className="w-2 h-2 rounded-full bg-[#DC2626]" aria-hidden="true" />
                      Sedang merekam suara
                    </span>
                  )}
                  {recState === 'paused' && (
                    <span className="font-medium text-[#D97706]">Perekaman dijeda</span>
                  )}
                  {recState === 'idle' && (
                    <span>Tekan tombol di bawah untuk mulai merekam diskusi rapat.</span>
                  )}
                </div>

                {/* Live microphone spectrum bars */}
                <div
                  className="mt-7 h-14 flex items-center justify-center gap-1.5"
                  aria-hidden="true"
                >
                  {levels.map((heightPct, idx) => (
                    <div
                      key={idx}
                      className={`w-1.5 rounded-full transition-all duration-75 ${
                        recState === 'recording' ? 'bg-[#1D4ED8]' : 'bg-slate-300'
                      }`}
                      style={{ height: `${Math.max(12, heightPct)}%` }}
                    />
                  ))}
                </div>

                <div className="mt-8 flex items-center justify-center gap-3">
                  {recState === 'idle' ? (
                    <button
                      type="button"
                      onClick={startRecording}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] transition-colors whitespace-nowrap"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Mulai Merekam</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={togglePauseRecording}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-100 transition-colors whitespace-nowrap"
                      >
                        {recState === 'recording' ? (
                          <>
                            <Pause className="w-4 h-4" />
                            <span>Jeda</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4" />
                            <span>Lanjutkan</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={stopRecording}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Selesai & Gunakan Rekaman</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'transcript' && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <label htmlFor="transcript-input" className="text-base font-semibold text-slate-900">
                  Transkrip atau Catatan Mentah Rapat
                </label>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {transcript.length.toLocaleString('id-ID')} karakter
                </span>
              </div>
              <textarea
                id="transcript-input"
                rows={12}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="Tempel seluruh transkrip rapat di sini (hingga 500.000 karakter untuk rapat 3 jam)..."
                className="w-full p-4 text-sm leading-relaxed text-slate-900 bg-slate-50 border border-slate-200 rounded-lg placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 transition-colors resize-y"
              />
              {transcript.length > 0 && (
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setTranscript('')}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Bersihkan teks</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Configuration & Submit */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="text-base font-semibold text-slate-900">Pengaturan Ringkasan</h2>

          <div>
            <label htmlFor="meeting-title" className="block text-sm font-medium text-slate-700 mb-1.5">
              Judul Rapat <span className="text-slate-400 font-normal">(opsional)</span>
            </label>
            <input
              id="meeting-title"
              type="text"
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Rapat Evaluasi Operasional Q4"
              className="w-full h-10 px-3.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 transition-colors"
            />
          </div>

          <div>
            <label htmlFor="meeting-context" className="block text-sm font-medium text-slate-700 mb-1.5">
              Konteks atau Fokus Khusus <span className="text-slate-400 font-normal">(opsional)</span>
            </label>
            <textarea
              id="meeting-context"
              rows={3}
              maxLength={1200}
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="Misalnya: daftar peserta utama, agenda khusus, atau istilah divisi yang perlu diperhatikan."
              className="w-full p-3.5 text-sm leading-relaxed bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 transition-colors resize-none"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700 mb-2">Kedalaman Ringkasan</span>
            <div className="space-y-2" role="radiogroup" aria-label="Kedalaman ringkasan">
              {DEPTH_OPTIONS.map((opt) => {
                const isActive = depth === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    onClick={() => setDepth(opt.value)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors ${
                      isActive
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/5'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-medium ${
                          isActive ? 'text-[#1E3A8A]' : 'text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          isActive ? 'border-[#1D4ED8]' : 'border-slate-300'
                        }`}
                      >
                        {isActive && <span className="w-2 h-2 rounded-full bg-[#1D4ED8]" />}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{opt.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={
                (activeTab === 'upload' && !selectedFile) ||
                activeTab === 'record' ||
                (activeTab === 'transcript' && transcript.trim().length < 40)
              }
              className="w-full py-3 px-5 rounded-lg bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2"
            >
              Buat Ringkasan Bahasa Indonesia
            </button>
            <p className="mt-2.5 text-xs text-slate-500 leading-relaxed">
              Berkas audio dihapus otomatis dari server segera setelah ringkasan selesai dibuat.
            </p>
          </div>
        </div>
      </form>
    </div>
  );
}
