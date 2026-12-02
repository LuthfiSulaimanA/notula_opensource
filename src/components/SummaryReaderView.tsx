import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Pause,
  Play,
  Printer,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import type { MeetingSummary } from '../types/meeting';
import {
  downloadMarkdownFile,
  formatIndonesianDate,
  formatSecondsToTimecode,
  resolveChapterSeekSeconds,
  summaryToMarkdown,
} from '../utils/formatters';

interface SummaryReaderViewProps {
  summary: MeetingSummary;
  audioUrl?: string;
}

export function SummaryReaderView({ summary, audioUrl }: SummaryReaderViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [activeAnchor, setActiveAnchor] = useState('ringkasan-eksekutif');

  // Synchronized audio playback state (when session audio is attached)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  useEffect(() => {
    setSearchQuery('');
    setActiveAnchor('ringkasan-eksekutif');
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [summary.id]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
  }, [playbackRate, audioUrl]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredChapters = useMemo(() => {
    if (!normalizedQuery) return summary.bab;
    return summary.bab.filter(
      (b) =>
        b.judul.toLowerCase().includes(normalizedQuery) ||
        b.ringkasanSingkat.toLowerCase().includes(normalizedQuery) ||
        b.poinPembahasan.some((p) => p.toLowerCase().includes(normalizedQuery)) ||
        (b.keputusanBab && b.keputusanBab.toLowerCase().includes(normalizedQuery))
    );
  }, [summary.bab, normalizedQuery]);

  const filteredTerms = useMemo(() => {
    if (!normalizedQuery) return summary.istilahPenting;
    return summary.istilahPenting.filter(
      (t) =>
        t.istilah.toLowerCase().includes(normalizedQuery) ||
        t.penjelasan.toLowerCase().includes(normalizedQuery)
    );
  }, [summary.istilahPenting, normalizedQuery]);

  const filteredConclusions = useMemo(() => {
    if (!normalizedQuery) return summary.kesimpulanUtama;
    return summary.kesimpulanUtama.filter((c) => c.toLowerCase().includes(normalizedQuery));
  }, [summary.kesimpulanUtama, normalizedQuery]);

  async function handleCopyMarkdown() {
    try {
      await navigator.clipboard.writeText(summaryToMarkdown(summary));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard denied fallback
    }
  }

  function handleTogglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play();
    } else {
      audio.pause();
    }
  }

  function handleSeekToChapter(rentangWaktu: string) {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    const seconds = resolveChapterSeekSeconds(rentangWaktu, duration || undefined);
    if (seconds === null) return;
    const clamped = duration > 0 ? Math.min(seconds, Math.max(0, duration - 1)) : seconds;
    audio.currentTime = clamped;
    setCurrentTime(clamped);
    void audio.play();
  }

  function cyclePlaybackRate() {
    const rates = [1, 1.25, 1.5, 2];
    const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(next);
  }

  function scrollToSection(id: string) {
    setActiveAnchor(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const totalMatches =
    filteredChapters.length + filteredTerms.length + filteredConclusions.length;

  return (
    <div className="max-w-[1220px] mx-auto px-6 sm:px-8 py-8 sm:py-10">
      <div className="flex flex-col xl:flex-row gap-10 items-start">
        {/* Primary Editorial Document Sheet */}
        <article className="flex-1 min-w-0 w-full bg-white border border-slate-200 rounded-xl px-6 py-8 sm:px-10 sm:py-10">
          {/* Unboxed Metadata Line */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span className="font-mono tabular-nums text-slate-700 font-medium">
              {summary.durasiEstimasi}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{summary.bab.length} Bab Topik</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{summary.istilahPenting.length} Istilah Penting</span>
            <span aria-hidden="true">·</span>
            <span>{formatIndonesianDate(summary.createdAt)}</span>
            {summary.isSample && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#1D4ED8] font-medium">Contoh Arsip</span>
              </>
            )}
          </div>

          {/* Document Headline */}
          <h1 className="mt-3 text-2xl sm:text-[32px] font-semibold text-slate-900 leading-[1.2] tracking-tight [text-wrap:balance]">
            {summary.judul}
          </h1>

          <p className="mt-2 text-xs text-slate-500 font-mono truncate">
            Sumber: {summary.sumberNama}
          </p>

          {/* Action & In-Document Search Toolbar */}
          <div className="no-print mt-6 pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Saring bab, poin, atau istilah..."
                aria-label="Saring isi ringkasan"
                className="w-full h-9 pl-9 pr-8 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus kata kunci saringan"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => downloadMarkdownFile(summary)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh .md</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak</span>
              </button>
            </div>
          </div>

          {/* Synchronized Audio Player Strip (when audio is available in session) */}
          {audioUrl && (
            <div className="no-print mt-5 p-4 rounded-lg bg-slate-50 border border-slate-200">
              <audio
                ref={audioRef}
                src={audioUrl}
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
              />
              <div className="flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Jeda rekaman' : 'Putar rekaman'}
                  className="w-10 h-10 rounded-full bg-[#1D4ED8] text-white flex items-center justify-center hover:bg-[#1E40AF] transition-colors shrink-0"
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>

                <div className="flex-1 min-w-0">
                  <input
                    type="range"
                    min={0}
                    max={duration || 100}
                    step={1}
                    value={currentTime}
                    onChange={(e) => {
                      const nextTime = Number(e.target.value);
                      setCurrentTime(nextTime);
                      if (audioRef.current) {
                        audioRef.current.currentTime = nextTime;
                      }
                    }}
                    aria-label="Posisi pemutaran audio"
                    className="w-full accent-[#1D4ED8] cursor-pointer"
                  />
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    <span>{formatSecondsToTimecode(currentTime)}</span>
                    <span>{formatSecondsToTimecode(duration)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={cyclePlaybackRate}
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-mono tabular-nums text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
                >
                  {playbackRate}x
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500 flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                <span>Klik penanda waktu pada setiap bab untuk melompat langsung ke segmen audio.</span>
              </p>
            </div>
          )}

          {normalizedQuery && totalMatches === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-slate-900">
                Tidak ditemukan kecocokan untuk &ldquo;{searchQuery}&rdquo;
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-3 text-sm font-medium text-[#1D4ED8] hover:underline"
              >
                Tampilkan seluruh ringkasan
              </button>
            </div>
          ) : (
            <>
              {/* 1. Ringkasan Eksekutif */}
              {!normalizedQuery && (
                <section id="ringkasan-eksekutif" className="mt-8 scroll-mt-24">
                  <h2 className="text-sm font-semibold text-slate-500 tracking-wide">
                    Ringkasan Eksekutif
                  </h2>
                  <p className="mt-3 text-[15.5px] leading-[1.72] text-slate-800 max-w-[70ch]">
                    {summary.ringkasanEksekutif}
                  </p>
                </section>
              )}

              {/* 2. Pembahasan per Bab */}
              {filteredChapters.length > 0 && (
                <section
                  id="pembahasan-bab"
                  className="mt-10 pt-8 border-t border-slate-200 scroll-mt-24"
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 className="text-lg font-semibold text-slate-900">
                      Pembahasan Berdasarkan Topik Utama
                    </h2>
                    <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      {filteredChapters.length} bab
                    </span>
                  </div>

                  <div className="mt-6 divide-y divide-slate-200">
                    {filteredChapters.map((bab) => {
                      const chapterAnchor = `bab-${bab.nomor}`;
                      return (
                        <div
                          key={bab.nomor + bab.judul}
                          id={chapterAnchor}
                          className="py-7 first:pt-2 last:pb-0 scroll-mt-24"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                            <h3 className="text-lg font-semibold text-slate-900 leading-snug">
                              <span className="font-mono tabular-nums text-[#1D4ED8] mr-2.5">
                                {bab.nomor}.
                              </span>
                              {bab.judul}
                            </h3>

                            {audioUrl ? (
                              <button
                                type="button"
                                onClick={() => handleSeekToChapter(bab.rentangWaktu)}
                                title="Putar rekaman dari bab ini"
                                className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#1D4ED8] hover:text-[#1E40AF] hover:underline whitespace-nowrap shrink-0"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>{bab.rentangWaktu}</span>
                              </button>
                            ) : (
                              <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                                {bab.rentangWaktu}
                              </span>
                            )}
                          </div>

                          <p className="mt-2.5 text-[15px] leading-[1.68] text-slate-600 max-w-[68ch]">
                            {bab.ringkasanSingkat}
                          </p>

                          <ul className="mt-4 space-y-2.5 text-[15px] leading-[1.66] text-slate-800 max-w-[68ch]">
                            {bab.poinPembahasan.map((poin, idx) => (
                              <li key={idx} className="flex items-start gap-3">
                                <span
                                  className="w-1.5 h-1.5 rounded-full bg-slate-400 mt-[10px] shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{poin}</span>
                              </li>
                            ))}
                          </ul>

                          {bab.keputusanBab?.trim() && (
                            <div className="mt-4 px-4 py-3 rounded-lg bg-slate-50 border border-slate-200 text-sm leading-relaxed text-slate-800 max-w-[68ch]">
                              <span className="font-semibold text-slate-900">Keputusan Bab: </span>
                              <span>{bab.keputusanBab.trim()}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 3. Sorotan Istilah Penting */}
              {filteredTerms.length > 0 && (
                <section
                  id="istilah-penting"
                  className="mt-10 pt-8 border-t border-slate-200 scroll-mt-24"
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 className="text-lg font-semibold text-slate-900">
                      Sorotan Istilah Penting
                    </h2>
                    <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      {filteredTerms.length} istilah
                    </span>
                  </div>

                  <dl className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
                    {filteredTerms.map((item, idx) => (
                      <div key={idx} className="pb-5 border-b border-slate-200/80">
                        <dt className="flex items-baseline justify-between gap-3">
                          <span className="text-[15px] font-semibold text-slate-900">
                            {item.istilah}
                          </span>
                          <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                            {item.babTerkait}
                          </span>
                        </dt>
                        <dd className="mt-1.5 text-sm leading-[1.64] text-slate-600">
                          {item.penjelasan}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              {/* 4. Kesimpulan Utama */}
              {filteredConclusions.length > 0 && (
                <section
                  id="kesimpulan-utama"
                  className="mt-10 pt-8 border-t border-slate-200 scroll-mt-24"
                >
                  <h2 className="text-lg font-semibold text-slate-900">Kesimpulan Utama</h2>
                  <div className="mt-4 rounded-xl bg-[#F8FAFC] border border-slate-200 p-6">
                    <ol className="space-y-3.5 text-[15px] leading-[1.68] text-slate-800">
                      {filteredConclusions.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-3.5">
                          <span className="font-mono tabular-nums text-xs font-medium text-[#1D4ED8] mt-1 shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </section>
              )}

              {/* 5. Rencana Tindak Lanjut */}
              {!normalizedQuery && summary.tindakLanjut.length > 0 && (
                <section
                  id="tindak-lanjut"
                  className="mt-10 pt-8 border-t border-slate-200 scroll-mt-24"
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 className="text-lg font-semibold text-slate-900">Rencana Tindak Lanjut</h2>
                    <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      {summary.tindakLanjut.length} item
                    </span>
                  </div>

                  <div className="mt-4 overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <th className="py-3 px-4">Tindakan / Tugas</th>
                          <th className="py-3 px-4 whitespace-nowrap">Penanggung Jawab</th>
                          <th className="py-3 px-4 whitespace-nowrap text-right">Tenggat</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {summary.tindakLanjut.map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-4 text-slate-800 leading-snug">{row.tugas}</td>
                            <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                              {row.penanggungJawab}
                            </td>
                            <td className="py-3 px-4 text-slate-600 font-mono tabular-nums text-xs whitespace-nowrap text-right">
                              {row.tenggat}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </article>

        {/* Right Sticky Table of Contents Rail (Desktop) */}
        <aside className="no-print hidden xl:block w-60 shrink-0 sticky top-24">
          <p className="text-xs font-semibold text-slate-500 mb-3">Daftar Isi</p>
          <nav aria-label="Daftar isi ringkasan" className="space-y-1">
            <button
              type="button"
              onClick={() => scrollToSection('ringkasan-eksekutif')}
              className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors truncate ${
                activeAnchor === 'ringkasan-eksekutif'
                  ? 'text-[#1D4ED8] font-semibold bg-[#1D4ED8]/8'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              Ringkasan Eksekutif
            </button>

            <div className="pt-2 pb-1 px-2.5 text-[11px] font-medium text-slate-400">
              Bab Pembahasan
            </div>

            {summary.bab.map((bab) => {
              const id = `bab-${bab.nomor}`;
              const isActive = activeAnchor === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => scrollToSection(id)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors flex items-baseline gap-2 ${
                    isActive
                      ? 'text-[#1D4ED8] font-semibold bg-[#1D4ED8]/8'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <span className="font-mono tabular-nums text-[11px] opacity-75 shrink-0">
                    {bab.nomor}
                  </span>
                  <span className="truncate">{bab.judul}</span>
                </button>
              );
            })}

            <div className="pt-2 border-t border-slate-200 mt-2 space-y-1">
              <button
                type="button"
                onClick={() => scrollToSection('istilah-penting')}
                className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors truncate ${
                  activeAnchor === 'istilah-penting'
                    ? 'text-[#1D4ED8] font-semibold bg-[#1D4ED8]/8'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Sorotan Istilah Penting
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('kesimpulan-utama')}
                className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors truncate ${
                  activeAnchor === 'kesimpulan-utama'
                    ? 'text-[#1D4ED8] font-semibold bg-[#1D4ED8]/8'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Kesimpulan Utama
              </button>
              {summary.tindakLanjut.length > 0 && (
                <button
                  type="button"
                  onClick={() => scrollToSection('tindak-lanjut')}
                  className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors truncate ${
                    activeAnchor === 'tindak-lanjut'
                      ? 'text-[#1D4ED8] font-semibold bg-[#1D4ED8]/8'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  Rencana Tindak Lanjut
                </button>
              )}
            </div>
          </nav>
        </aside>
      </div>
    </div>
  );
}
