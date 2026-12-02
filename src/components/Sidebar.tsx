import { useState } from 'react';
import { Plus, Search, Trash2, X } from 'lucide-react';
import type { MeetingSummary } from '../types/meeting';
import { formatIndonesianDate } from '../utils/formatters';

interface SidebarProps {
  summaries: MeetingSummary[];
  activeSummaryId: string | null;
  viewMode: 'create' | 'read';
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onCreateNew: () => void;
  onSelectSummary: (id: string) => void;
  onDeleteSummary: (id: string) => void;
}

export function Sidebar({
  summaries,
  activeSummaryId,
  viewMode,
  mobileOpen,
  onCloseMobile,
  onCreateNew,
  onSelectSummary,
  onDeleteSummary,
}: SidebarProps) {
  const [query, setQuery] = useState('');

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? summaries.filter(
        (item) =>
          item.judul.toLowerCase().includes(normalizedQuery) ||
          item.sumberNama.toLowerCase().includes(normalizedQuery) ||
          item.bab.some((b) => b.judul.toLowerCase().includes(normalizedQuery))
      )
    : summaries;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      {/* Brand header — single clean wordmark element */}
      <div className="flex items-center justify-between h-16 px-5 border-b border-slate-200 shrink-0">
        <button
          type="button"
          onClick={() => {
            onCreateNew();
            onCloseMobile();
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
        >
          Notula
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup panel arsip"
          className="lg:hidden inline-flex items-center justify-center w-10 h-10 -mr-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary create action & filter */}
      <div className="p-4 space-y-3 border-b border-slate-200 shrink-0">
        <button
          type="button"
          onClick={() => {
            onCreateNew();
            onCloseMobile();
          }}
          className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 ${
            viewMode === 'create'
              ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Ringkasan Baru</span>
        </button>

        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari arsip rapat..."
            aria-label="Cari arsip rapat"
            className="w-full h-10 pl-9 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 transition-colors"
          />
        </div>
      </div>

      {/* Archive list */}
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <div className="px-2 pb-2 flex items-center justify-between text-xs font-medium text-slate-500">
          <span>Arsip Ringkasan</span>
          <span className="font-mono tabular-nums">{filtered.length}</span>
        </div>

        {filtered.length === 0 ? (
          <div className="px-2 py-8 text-center">
            <p className="text-sm text-slate-500">
              {normalizedQuery
                ? 'Tidak ada arsip yang cocok dengan pencarian Anda.'
                : 'Belum ada ringkasan rapat tersimpan.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-1" role="list">
            {filtered.map((item) => {
              const isSelected = viewMode === 'read' && activeSummaryId === item.id;
              return (
                <li key={item.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSummary(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full text-left px-3 py-3 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                      isSelected
                        ? 'bg-[#1D4ED8]/8 text-slate-900'
                        : 'text-slate-700 hover:bg-slate-100/80'
                    }`}
                  >
                    <p
                      className={`text-sm leading-snug line-clamp-2 pr-6 ${
                        isSelected ? 'font-semibold text-[#1E3A8A]' : 'font-medium text-slate-900'
                      }`}
                    >
                      {item.judul}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">{item.durasiEstimasi}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.bab.length} bab</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.isSample ? 'Contoh' : formatIndonesianDate(item.createdAt)}</span>
                    </div>
                  </button>

                  {!item.isSample && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSummary(item.id);
                      }}
                      aria-label={`Hapus ringkasan ${item.judul}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute right-2 top-2.5 inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-400 hover:text-[#DC2626] hover:bg-red-50 transition-all"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Subtle footer note */}
      <div className="px-5 py-3.5 border-t border-slate-200 text-xs text-slate-500 shrink-0">
        Arsip tersimpan lokal di peramban ini.
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed rail */}
      <aside className="hidden lg:block w-[272px] shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[288px] max-w-[85vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
