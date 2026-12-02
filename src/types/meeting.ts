export type SummaryDepth = 'ringkas' | 'lengkap' | 'mendalam';

export interface MeetingChapter {
  nomor: string;
  judul: string;
  rentangWaktu: string;
  ringkasanSingkat: string;
  poinPembahasan: string[];
  keputusanBab?: string;
}

export interface KeyTerm {
  istilah: string;
  penjelasan: string;
  babTerkait: string;
}

export interface ActionItem {
  tugas: string;
  penanggungJawab: string;
  tenggat: string;
}

export interface MeetingSummary {
  id: string;
  createdAt: string;
  isSample?: boolean;
  sumberNama: string;
  sumberTipe: 'audio' | 'transcript';
  kedalaman: SummaryDepth;
  judul: string;
  durasiEstimasi: string;
  ringkasanEksekutif: string;
  bab: MeetingChapter[];
  istilahPenting: KeyTerm[];
  kesimpulanUtama: string[];
  tindakLanjut: ActionItem[];
}

export type ProcessingStage =
  | 'idle'
  | 'uploading_server'
  | 'uploading_ai'
  | 'processing_audio'
  | 'summarizing'
  | 'error';

export interface ProcessingState {
  stage: ProcessingStage;
  uploadProgress: number; // 0-100
  message: string;
  errorMessage?: string;
  fileName?: string;
}
