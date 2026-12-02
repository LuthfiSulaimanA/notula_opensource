import type { MeetingSummary } from '../types/meeting';

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function formatSecondsToTimecode(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00:00';
  const sec = Math.floor(totalSeconds);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export function parseTimestampStartSeconds(rentangWaktu: string): number | null {
  if (!rentangWaktu) return null;
  const firstSegment = rentangWaktu.split(/[–—-]/)[0]?.trim() || '';
  const parts = firstSegment.split(':').map((p) => Number(p.trim()));
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    // Heuristic: if first part is >= 10 or total range suggests HH:MM vs MM:SS
    // Standard 3-hour meetings use HH:MM (e.g. 01:12 -> 72 min) when total duration >= 1h,
    // or MM:SS for shorter recordings. We interpret based on caller audio duration when available.
    return parts[0] * 60 + parts[1];
  }
  return null;
}

export function resolveChapterSeekSeconds(rentangWaktu: string, audioDuration?: number): number | null {
  if (!rentangWaktu) return null;
  const firstSegment = rentangWaktu.split(/[–—-]/)[0]?.trim() || '';
  const parts = firstSegment.split(':').map((p) => Number(p.trim()));
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null;

  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    const asHoursMinutes = parts[0] * 3600 + parts[1] * 60;
    const asMinutesSeconds = parts[0] * 60 + parts[1];
    if (audioDuration && audioDuration >= 3600 && asHoursMinutes <= audioDuration + 60) {
      return asHoursMinutes;
    }
    return asMinutesSeconds;
  }
  return null;
}

export function formatIndonesianDate(isoString: string): string {
  try {
    const date = new Date(isoString);
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return '';
  }
}

export function summaryToMarkdown(summary: MeetingSummary): string {
  const lines: string[] = [];

  lines.push(`# ${summary.judul}`);
  lines.push('');
  lines.push(
    `**Durasi:** ${summary.durasiEstimasi} | **Sumber:** ${summary.sumberNama} | **Tanggal:** ${formatIndonesianDate(summary.createdAt)}`
  );
  lines.push('');
  lines.push('## Ringkasan Eksekutif');
  lines.push('');
  lines.push(summary.ringkasanEksekutif);
  lines.push('');

  lines.push('## Pembahasan per Bab');
  lines.push('');
  for (const bab of summary.bab) {
    lines.push(`### ${bab.nomor}. ${bab.judul} (${bab.rentangWaktu})`);
    lines.push('');
    lines.push(bab.ringkasanSingkat);
    lines.push('');
    for (const poin of bab.poinPembahasan) {
      lines.push(`- ${poin}`);
    }
    if (bab.keputusanBab?.trim()) {
      lines.push('');
      lines.push(`> **Keputusan Bab ${bab.nomor}:** ${bab.keputusanBab.trim()}`);
    }
    lines.push('');
  }

  if (summary.istilahPenting.length > 0) {
    lines.push('## Sorotan Istilah Penting');
    lines.push('');
    for (const item of summary.istilahPenting) {
      lines.push(`- **${item.istilah}** (${item.babTerkait}): ${item.penjelasan}`);
    }
    lines.push('');
  }

  if (summary.kesimpulanUtama.length > 0) {
    lines.push('## Kesimpulan Utama');
    lines.push('');
    for (const kesimpulan of summary.kesimpulanUtama) {
      lines.push(`- ${kesimpulan}`);
    }
    lines.push('');
  }

  if (summary.tindakLanjut.length > 0) {
    lines.push('## Rencana Tindak Lanjut');
    lines.push('');
    lines.push('| Tugas | Penanggung Jawab | Tenggat |');
    lines.push('| --- | --- | --- |');
    for (const item of summary.tindakLanjut) {
      const safeTask = item.tugas.replace(/\|/g, '\\|');
      const safeOwner = item.penanggungJawab.replace(/\|/g, '\\|');
      const safeDue = item.tenggat.replace(/\|/g, '\\|');
      lines.push(`| ${safeTask} | ${safeOwner} | ${safeDue} |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadMarkdownFile(summary: MeetingSummary): void {
  const md = summaryToMarkdown(summary);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const slug = summary.judul
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${slug || 'ringkasan-rapat'}.md`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
