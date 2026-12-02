import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import { GoogleGenAI, ThinkingLevel, Type, createPartFromUri } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 500 MB (supports 3+ hour meeting audio)
const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB per chunk (safely below Cloud Run 32 MB limit)
const MAX_CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 500_000;
const JOB_TTL_MS = 30 * 60 * 1000; // 30 minutes
const UPLOAD_DIR = path.resolve(os.tmpdir(), 'notula-uploads');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
  '.amr': 'audio/amr',
  '.3gp': 'audio/3gpp',
};

const ALLOWED_MIME_PREFIXES = ['audio/', 'video/mp4', 'video/webm'];

type SummaryDepth = 'ringkas' | 'lengkap' | 'mendalam';

interface UploadJob {
  id: string;
  filePath: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  title: string;
  context: string;
  depth: SummaryDepth;
  durationSeconds?: number;
  totalChunks: number;
  receivedChunks: number;
  receivedBytes: number;
  uploadComplete: boolean;
  createdAt: number;
  inProgress: boolean;
}

const pendingJobs = new Map<string, UploadJob>();

function isPathInsideUploadDir(targetPath: string): boolean {
  const resolved = path.resolve(targetPath);
  return resolved.startsWith(UPLOAD_DIR + path.sep);
}

async function safeUnlink(filePath: string): Promise<void> {
  if (!isPathInsideUploadDir(filePath)) return;
  try {
    await fs.promises.unlink(filePath);
  } catch {
    // Ignore already removed files
  }
}

// Reap stale uploaded files if client disconnects before starting analysis
setInterval(() => {
  const now = Date.now();
  for (const [id, job] of pendingJobs.entries()) {
    if (!job.inProgress && now - job.createdAt > JOB_TTL_MS) {
      pendingJobs.delete(id);
      void safeUnlink(job.filePath);
    }
  }
}, 5 * 60 * 1000).unref();

function normalizeMimeType(originalName: string, mimetype?: string): string | null {
  const ext = path.extname(originalName || '').toLowerCase();
  const mappedByExt = EXTENSION_MIME_MAP[ext];
  const rawMime = (mimetype || '').toLowerCase().split(';')[0].trim();

  if (rawMime === 'audio/x-m4a' || rawMime === 'audio/m4a') {
    return 'audio/mp4';
  }
  if (rawMime === 'audio/mp3') {
    return 'audio/mpeg';
  }
  if (ALLOWED_MIME_PREFIXES.some((prefix) => rawMime.startsWith(prefix))) {
    return rawMime;
  }
  if (mappedByExt) {
    return mappedByExt;
  }
  return null;
}

function parseDepth(input: unknown): SummaryDepth {
  if (input === 'ringkas' || input === 'lengkap' || input === 'mendalam') {
    return input;
  }
  return 'lengkap';
}

function formatDurationHHMMSS(seconds?: number): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY belum terkonfigurasi di lingkungan server. Silakan periksa panel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientGeminiError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const upper = raw.toUpperCase();
  return (
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED') ||
    upper.includes('500') ||
    upper.includes('INTERNAL') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT')
  );
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const upper = raw.toUpperCase();

  if (upper.includes('GEMINI_API_KEY')) {
    return { status: 500, message: raw };
  }
  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403')) {
    return {
      status: 403,
      message:
        'Akses API ditolak atau kunci API tidak valid. Periksa kunci API pada panel Settings > Secrets.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return {
      status: 429,
      message:
        'Kuota pemrosesan sedang penuh (429). Tunggu beberapa saat lalu coba lagi, atau periksa paket kunci API di Settings > Secrets.',
    };
  }
  if (
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED')
  ) {
    return {
      status: 503,
      message:
        'Server model AI sedang mengalami lonjakan trafik sementara (503) setelah beberapa kali percobaan otomatis. Tunggu 15–30 detik lalu klik Buat Ringkasan lagi.',
    };
  }
  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return {
      status: 404,
      message: 'Model atau sumber pemrosesan tidak ditemukan. Silakan muat ulang dan coba kembali.',
    };
  }
  return {
    status: 500,
    message: raw || 'Terjadi kesalahan saat memproses rekaman rapat. Silakan coba lagi.',
  };
}

async function generateSummaryWithRetry(params: {
  ai: GoogleGenAI;
  contents: unknown;
  depth: SummaryDepth;
  onRetry?: (message: string) => void;
}) {
  const plan: { model: string; waitBeforeMs: number; label: string }[] = [
    { model: 'gemini-4-hydrogen', waitBeforeMs: 0, label: 'utama' },
    { model: 'gemini-4-hydrogen', waitBeforeMs: 4000, label: 'utama (percobaan 2)' },
    { model: 'gemini-4-hydrogen', waitBeforeMs: 8000, label: 'utama (percobaan 3)' },
    { model: 'gemini-3.1-flash-lite', waitBeforeMs: 2500, label: 'cadangan' },
    { model: 'gemini-3.1-flash-lite', waitBeforeMs: 6000, label: 'cadangan (percobaan 2)' },
  ];

  let lastError: unknown;
  for (let i = 0; i < plan.length; i += 1) {
    const step = plan[i];
    if (step.waitBeforeMs > 0) {
      const waitSec = Math.round(step.waitBeforeMs / 1000);
      params.onRetry?.(
        step.model === 'gemini-3.1-flash-lite'
          ? `Model utama sedang padat (503). Mengalihkan ke model ${step.label} dalam ${waitSec} detik...`
          : `Server model sedang padat (503). Mencoba ulang otomatis ${step.label} dalam ${waitSec} detik...`
      );
      await new Promise((resolve) => setTimeout(resolve, step.waitBeforeMs));
    }

    try {
      return await params.ai.models.generateContent({
        model: step.model,
        contents: params.contents as Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'],
        config: {
          systemInstruction: buildSystemInstruction(params.depth),
          responseMimeType: 'application/json',
          responseSchema: meetingSummarySchema,
          thinkingConfig: {
            thinkingLevel: getThinkingLevel(params.depth),
          },
        },
      });
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err)) {
        throw err;
      }
    }
  }

  throw lastError;
}

const meetingSummarySchema = {
  type: Type.OBJECT,
  required: [
    'judul',
    'durasiEstimasi',
    'ringkasanEksekutif',
    'bab',
    'istilahPenting',
    'kesimpulanUtama',
    'tindakLanjut',
  ],
  properties: {
    judul: {
      type: Type.STRING,
      description: 'Judul rapat yang ringkas, profesional, dan deskriptif dalam bahasa Indonesia.',
    },
    durasiEstimasi: {
      type: Type.STRING,
      description: 'Estimasi durasi rapat dalam format HH:MM:SS (contoh: 03:00:00 atau 00:45:10).',
    },
    ringkasanEksekutif: {
      type: Type.STRING,
      description:
        'Ringkasan eksekutif menyeluruh (1 paragraf padat terdiri dari 3–5 kalimat) dalam bahasa Indonesia baku yang menjelaskan konteks, pokok diskusi, dan capaian rapat.',
    },
    bab: {
      type: Type.ARRAY,
      description:
        'Daftar bab ringkasan yang dibagi secara sistematis berdasarkan topik utama yang dibahas dari awal hingga akhir rapat.',
      items: {
        type: Type.OBJECT,
        required: ['nomor', 'judul', 'rentangWaktu', 'ringkasanSingkat', 'poinPembahasan'],
        properties: {
          nomor: {
            type: Type.STRING,
            description: 'Nomor urut bab dua digit, seperti 01, 02, 03.',
          },
          judul: {
            type: Type.STRING,
            description: 'Judul bab topik utama dalam bahasa Indonesia (tanpa tanda komentar kode atau huruf kapital semua).',
          },
          rentangWaktu: {
            type: Type.STRING,
            description: 'Perkiraan rentang waktu pembahasan topik pada rekaman, format HH:MM – HH:MM atau MM:SS – MM:SS.',
          },
          ringkasanSingkat: {
            type: Type.STRING,
            description: 'Pengantar singkat 1–2 kalimat yang merangkum inti topik bab ini.',
          },
          poinPembahasan: {
            type: Type.ARRAY,
            description:
              'Poin-poin (bullet points) yang jelas, spesifik, faktual, dan terstruktur dalam bahasa Indonesia.',
            items: { type: Type.STRING },
          },
          keputusanBab: {
            type: Type.STRING,
            description:
              'Keputusan konkret atau kesepakatan yang diambil pada bab ini (kosongkan string jika belum ada keputusan eksplisit).',
          },
        },
      },
    },
    istilahPenting: {
      type: Type.ARRAY,
      description:
        'Sorotan istilah penting, akronim, metrik, kebijakan, atau konsep kunci yang muncul selama rapat beserta penjelasannya.',
      items: {
        type: Type.OBJECT,
        required: ['istilah', 'penjelasan', 'babTerkait'],
        properties: {
          istilah: {
            type: Type.STRING,
            description: 'Nama istilah penting, singkatan, atau konsep kunci.',
          },
          penjelasan: {
            type: Type.STRING,
            description: 'Penjelasan ringkas dan konteks penggunaannya dalam rapat ini.',
          },
          babTerkait: {
            type: Type.STRING,
            description: 'Nomor bab tempat istilah ini terutama dibahas, misalnya Bab 02.',
          },
        },
      },
    },
    kesimpulanUtama: {
      type: Type.ARRAY,
      description:
        'Kesimpulan utama rapat di bagian akhir dalam bentuk poin-poin tegas, menyeluruh, dan mudah dipindai.',
      items: { type: Type.STRING },
    },
    tindakLanjut: {
      type: Type.ARRAY,
      description: 'Daftar rencana tindak lanjut (action items) yang disepakati atau perlu ditindaklanjuti.',
      items: {
        type: Type.OBJECT,
        required: ['tugas', 'penanggungJawab', 'tenggat'],
        properties: {
          tugas: {
            type: Type.STRING,
            description: 'Deskripsi tindakan atau tugas konkret.',
          },
          penanggungJawab: {
            type: Type.STRING,
            description: 'Nama orang, peran, atau tim penanggung jawab (tulis "Belum ditentukan" jika tidak disebut).',
          },
          tenggat: {
            type: Type.STRING,
            description: 'Jadwal atau tenggat waktu (tulis "Menyusul" jika tidak disebut secara eksplisit).',
          },
        },
      },
    },
  },
};

function buildSystemInstruction(depth: SummaryDepth): string {
  const depthGuidance =
    depth === 'ringkas'
      ? 'Buat ringkasan padat dengan 3–5 bab utama dan 3–4 poin kunci paling esensial per bab.'
      : depth === 'mendalam'
        ? 'Buat ringkasan sangat mendalam dan komprehensif: bagi menjadi 6–12 bab sesuai alur diskusi panjang (termasuk rapat hingga 3 jam), cantumkan 5–8 poin pembahasan terperinci per bab beserta angka, argumen pro/kontra, dan keputusan, serta soroti 8–15 istilah penting dan 5–8 kesimpulan utama.'
        : 'Buat ringkasan lengkap dan seimbang: bagi menjadi 4–8 bab berdasarkan topik utama sepanjang rekaman, cantumkan 4–6 poin pembahasan yang jelas per bab, soroti 6–10 istilah penting, serta 4–6 kesimpulan utama di bagian akhir.';

  return [
    'Anda adalah notulis eksekutif dan analis rapat senior berbahasa Indonesia yang sangat teliti.',
    'Tugas Anda adalah mendengarkan keseluruhan rekaman rapat (termasuk rapat panjang berdurasi hingga 3 jam) atau membaca keseluruhan transkrip secara menyeluruh dari awal hingga akhir tanpa melewatkan bagian tengah maupun akhir.',
    'Seluruh keluaran HARUS ditulis dalam bahasa Indonesia yang baku, natural, jernih, objektif, dan profesional.',
    'Aturan penyusunan:',
    '1. Bagi ringkasan menjadi beberapa bab terstruktur berdasarkan topik utama yang dibahas, diurutkan secara kronologis dengan perkiraan rentang waktu yang konsisten.',
    '2. Gunakan poin-poin (bullet points) yang jelas, langsung pada inti persoalan, menyertakan angka, fakta, opsi yang dibandingkan, dan keputusan yang disepakati.',
    '3. Di bagian akhir, soroti istilah penting (akronim, konsep teknis, nama inisiatif, indikator kinerja) beserta penjelasan kontekstualnya.',
    '4. Sajikan kesimpulan utama yang tajam serta daftar tindak lanjut (action items) yang konkret.',
    '5. Jangan mengarang fakta yang tidak ada dalam rekaman. Jika penanggung jawab atau tenggat tidak disebutkan, tulis "Belum ditentukan" atau "Menyusul".',
    depthGuidance,
  ].join('\n');
}

function getThinkingLevel(depth: SummaryDepth): ThinkingLevel {
  if (depth === 'ringkas') return ThinkingLevel.LOW;
  if (depth === 'mendalam') return ThinkingLevel.HIGH;
  return ThinkingLevel.MEDIUM;
}

function buildUserPrompt(params: {
  title?: string;
  context?: string;
  knownDuration?: string | null;
  sourceLabel: 'audio' | 'transcript';
}): string {
  const lines: string[] = [];
  if (params.sourceLabel === 'audio') {
    lines.push(
      'Tolong dengarkan rekaman rapat ini secara menyeluruh dari awal hingga akhir dan buatkan ringkasan lengkap dalam bahasa Indonesia sesuai skema JSON yang ditentukan.'
    );
  } else {
    lines.push(
      'Tolong baca transkrip rapat ini secara menyeluruh dari awal hingga akhir dan buatkan ringkasan lengkap dalam bahasa Indonesia sesuai skema JSON yang ditentukan.'
    );
  }
  if (params.title?.trim()) {
    lines.push(`Judul/Nama Rapat yang diberikan pengguna: ${params.title.trim()}`);
  }
  if (params.knownDuration) {
    lines.push(`Durasi aktual rekaman: ${params.knownDuration} (gunakan durasi ini untuk durasiEstimasi dan skala rentangWaktu tiap bab).`);
  }
  if (params.context?.trim()) {
    lines.push(`Konteks atau fokus tambahan dari pengguna: ${params.context.trim()}`);
  }
  lines.push(
    'Pastikan ringkasan dibagi menjadi beberapa bab berdasarkan topik utama, menggunakan poin-poin yang jelas, serta menyoroti istilah penting dan kesimpulan utama di bagian akhir.'
  );
  return lines.join('\n');
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = EXTENSION_MIME_MAP[ext] ? ext : '.audio';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Step 1A: Initialize chunked audio upload session (avoids Cloud Run 32 MB single-request 413 limit)
  app.post('/api/meetings/upload/init', async (req: Request, res: Response) => {
    try {
      const fileName =
        typeof req.body?.fileName === 'string' && req.body.fileName.trim()
          ? req.body.fileName.trim().slice(0, 180)
          : 'rekaman-rapat.mp3';
      const fileSize = Number(req.body?.fileSize);
      const totalChunks = Number(req.body?.totalChunks);

      if (!Number.isFinite(fileSize) || fileSize <= 0) {
        res.status(400).json({ error: 'Ukuran berkas audio tidak valid.' });
        return;
      }
      if (fileSize > MAX_UPLOAD_BYTES) {
        res.status(413).json({
          error:
            'Ukuran berkas melebihi batas 500 MB. Kompres audio (misalnya MP3 64–128 kbps) untuk rekaman di atas 3 jam.',
        });
        return;
      }

      const maxExpectedChunks = Math.ceil(MAX_UPLOAD_BYTES / CHUNK_SIZE_BYTES) + 2;
      if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > maxExpectedChunks) {
        res.status(400).json({ error: 'Jumlah potongan unggahan tidak valid.' });
        return;
      }

      const mimeType = normalizeMimeType(
        fileName,
        typeof req.body?.mimeType === 'string' ? req.body.mimeType : undefined
      );
      if (!mimeType) {
        res.status(400).json({
          error:
            'Format berkas tidak didukung. Gunakan format audio MP3, M4A, WAV, OGG, FLAC, AAC, WebM, atau MP4.',
        });
        return;
      }

      const rawDuration = Number(req.body?.durationSeconds);
      const durationSeconds =
        Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration < 24 * 3600
          ? rawDuration
          : undefined;

      const jobId = crypto.randomUUID();
      const ext = path.extname(fileName).toLowerCase();
      const safeExt = EXTENSION_MIME_MAP[ext] ? ext : '.audio';
      const filePath = path.resolve(UPLOAD_DIR, `${jobId}${safeExt}`);

      if (!isPathInsideUploadDir(filePath)) {
        res.status(400).json({ error: 'Lokasi penyimpanan berkas tidak valid.' });
        return;
      }

      await fs.promises.writeFile(filePath, Buffer.alloc(0));

      const job: UploadJob = {
        id: jobId,
        filePath,
        originalName: fileName,
        mimeType,
        fileSize,
        title: typeof req.body?.title === 'string' ? req.body.title.slice(0, 160) : '',
        context: typeof req.body?.context === 'string' ? req.body.context.slice(0, 1200) : '',
        depth: parseDepth(req.body?.depth),
        durationSeconds,
        totalChunks,
        receivedChunks: 0,
        receivedBytes: 0,
        uploadComplete: false,
        createdAt: Date.now(),
        inProgress: false,
      };

      pendingJobs.set(jobId, job);

      res.json({
        jobId,
        chunkSize: CHUNK_SIZE_BYTES,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memulai sesi unggahan audio.',
      });
    }
  });

  // Step 1B: Receive individual binary chunk (<= 4 MB per request)
  app.post(
    '/api/meetings/upload/chunk/:jobId',
    express.raw({ type: 'application/octet-stream', limit: MAX_CHUNK_BYTES }),
    async (req: Request, res: Response) => {
      const jobId = String(req.params.jobId || '');
      const job = pendingJobs.get(jobId);

      if (!job) {
        res.status(404).json({
          error: 'Sesi unggahan tidak ditemukan atau kedaluwarsa. Silakan unggah ulang.',
        });
        return;
      }

      if (job.uploadComplete || job.inProgress) {
        res.status(409).json({ error: 'Sesi unggahan ini sudah selesai atau sedang diproses.' });
        return;
      }

      if (!isPathInsideUploadDir(job.filePath)) {
        pendingJobs.delete(jobId);
        res.status(400).json({ error: 'Lokasi berkas tidak valid.' });
        return;
      }

      const chunkIndex = Number(req.query.index);
      if (Number.isInteger(chunkIndex) && chunkIndex === job.receivedChunks - 1) {
        // Idempotent retry if client missed HTTP 200 on the immediately preceding chunk
        res.json({
          ok: true,
          alreadyReceived: true,
          receivedChunks: job.receivedChunks,
          receivedBytes: job.receivedBytes,
        });
        return;
      }
      if (!Number.isInteger(chunkIndex) || chunkIndex !== job.receivedChunks) {
        res.status(409).json({
          error: `Urutan potongan tidak sesuai (diharapkan ${job.receivedChunks}, diterima ${req.query.index}).`,
          expectedIndex: job.receivedChunks,
        });
        return;
      }

      const chunk = req.body;
      if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
        res.status(400).json({ error: 'Data potongan audio kosong atau tidak valid.' });
        return;
      }

      if (job.receivedBytes + chunk.length > MAX_UPLOAD_BYTES) {
        pendingJobs.delete(jobId);
        await safeUnlink(job.filePath);
        res.status(413).json({ error: 'Ukuran berkas melebihi batas maksimum 500 MB.' });
        return;
      }

      try {
        await fs.promises.appendFile(job.filePath, chunk);
        job.receivedChunks += 1;
        job.receivedBytes += chunk.length;
        job.createdAt = Date.now(); // Refresh TTL during long uploads

        res.json({
          ok: true,
          receivedChunks: job.receivedChunks,
          receivedBytes: job.receivedBytes,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Gagal menyimpan potongan berkas audio.',
        });
      }
    }
  );

  // Step 1C: Finalize chunked upload
  app.post('/api/meetings/upload/complete/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const job = pendingJobs.get(jobId);

    if (!job) {
      res.status(404).json({ error: 'Sesi unggahan tidak ditemukan.' });
      return;
    }

    if (job.receivedChunks !== job.totalChunks || job.receivedBytes === 0) {
      res.status(400).json({
        error: `Unggahan belum lengkap (${job.receivedChunks}/${job.totalChunks} bagian diterima).`,
      });
      return;
    }

    job.uploadComplete = true;
    job.createdAt = Date.now();
    res.json({ jobId, ready: true, fileSize: job.receivedBytes });
  });

  // Cancel/cleanup an in-flight upload
  app.delete('/api/meetings/upload/:jobId', async (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const job = pendingJobs.get(jobId);
    if (job && !job.inProgress) {
      pendingJobs.delete(jobId);
      await safeUnlink(job.filePath);
    }
    res.json({ ok: true });
  });

  // Legacy single-request upload fallback for small files (< 25 MB)
  app.post('/api/meetings/upload', (req: Request, res: Response) => {
    upload.single('audio')(req, res, async (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'Ukuran berkas melebihi batas 500 MB. Kompres audio (misalnya MP3 64–128 kbps) untuk rekaman di atas 3 jam.',
          });
          return;
        }
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menerima berkas audio.',
        });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Berkas audio tidak ditemukan. Pilih berkas rekaman terlebih dahulu.' });
        return;
      }

      const mimeType = normalizeMimeType(file.originalname, file.mimetype);
      if (!mimeType) {
        await safeUnlink(file.path);
        res.status(400).json({
          error: 'Format berkas tidak didukung. Gunakan format audio MP3, M4A, WAV, OGG, FLAC, AAC, WebM, atau MP4.',
        });
        return;
      }

      const rawDuration = Number(req.body?.durationSeconds);
      const durationSeconds =
        Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration < 24 * 3600
          ? rawDuration
          : undefined;

      const jobId = crypto.randomUUID();
      const job: UploadJob = {
        id: jobId,
        filePath: file.path,
        originalName: String(file.originalname || 'rekaman-rapat').slice(0, 180),
        mimeType,
        fileSize: file.size,
        title: typeof req.body?.title === 'string' ? req.body.title.slice(0, 160) : '',
        context: typeof req.body?.context === 'string' ? req.body.context.slice(0, 1200) : '',
        depth: parseDepth(req.body?.depth),
        durationSeconds,
        totalChunks: 1,
        receivedChunks: 1,
        receivedBytes: file.size,
        uploadComplete: true,
        createdAt: Date.now(),
        inProgress: false,
      };

      pendingJobs.set(jobId, job);

      res.json({
        jobId,
        fileName: job.originalName,
        fileSize: job.fileSize,
        mimeType: job.mimeType,
      });
    });
  });

  // Step 2: SSE endpoint to upload to Gemini Files API, wait until ACTIVE, and generate structured Indonesian summary
  app.get('/api/meetings/analyze/:jobId', async (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '');
    const job = pendingJobs.get(jobId);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    if (!job) {
      sendEvent('error', { message: 'Sesi unggahan tidak ditemukan atau sudah kedaluwarsa. Unggah ulang berkas Anda.' });
      res.end();
      return;
    }

    if (!job.uploadComplete) {
      sendEvent('error', { message: 'Unggahan berkas belum selesai. Silakan coba unggah kembali.' });
      res.end();
      return;
    }

    if (job.inProgress) {
      sendEvent('error', { message: 'Rekaman ini sedang diproses.' });
      res.end();
      return;
    }

    if (!isPathInsideUploadDir(job.filePath)) {
      pendingJobs.delete(jobId);
      sendEvent('error', { message: 'Lokasi berkas tidak valid.' });
      res.end();
      return;
    }

    job.inProgress = true;
    let uploadedFileName: string | null = null;
    let ai: GoogleGenAI | null = null;

    // Keep SSE connection alive during long 3-hour audio processing
    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 15_000);

    try {
      ai = getGeminiClient();

      sendEvent('progress', {
        stage: 'uploading_ai',
        message: 'Mengirim rekaman audio ke pemroses Gemini Files API...',
      });

      const uploaded = await ai.files.upload({
        file: job.filePath,
        config: {
          mimeType: job.mimeType,
          displayName: job.originalName,
        },
      });

      // Free local /tmp disk/RAM immediately once uploaded to Gemini Files API
      await safeUnlink(job.filePath);

      if (!uploaded.name) {
        throw new Error('Gagal memperoleh referensi berkas audio dari server pemrosesan.');
      }
      uploadedFileName = uploaded.name;

      sendEvent('progress', {
        stage: 'processing_audio',
        message: 'Memproses trek audio dan mengekstrak struktur percakapan...',
      });

      let currentFile = uploaded;
      const pollStartedAt = Date.now();
      const maxPollMs = 10 * 60 * 1000; // Up to 10 min for huge 3-hour recordings

      while (currentFile.state === 'PROCESSING') {
        if (Date.now() - pollStartedAt > maxPollMs) {
          throw new Error('Waktu pemrosesan audio melampaui batas. Coba format MP3/M4A yang lebih ringkas.');
        }
        await new Promise((resolve) => setTimeout(resolve, 2500));
        currentFile = await ai.files.get({ name: uploadedFileName });
      }

      if (currentFile.state === 'FAILED' || !currentFile.uri) {
        throw new Error('Berkas audio tidak dapat diproses. Pastikan berkas tidak rusak dan memiliki saluran suara yang jelas.');
      }

      sendEvent('progress', {
        stage: 'summarizing',
        message: 'Menyusun bab topik, poin pembahasan, istilah penting, dan kesimpulan utama...',
      });

      const knownDuration = formatDurationHHMMSS(job.durationSeconds);
      const userPrompt = buildUserPrompt({
        title: job.title,
        context: job.context,
        knownDuration,
        sourceLabel: 'audio',
      });

      const response = await generateSummaryWithRetry({
        ai,
        contents: [
          createPartFromUri(currentFile.uri, currentFile.mimeType || job.mimeType),
          userPrompt,
        ],
        depth: job.depth,
        onRetry: (retryMessage) => {
          sendEvent('progress', {
            stage: 'summarizing',
            message: retryMessage,
          });
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Model tidak mengembalikan hasil ringkasan. Silakan coba lagi.');
      }

      const parsed = JSON.parse(rawText);
      if (knownDuration && (!parsed.durasiEstimasi || parsed.durasiEstimasi === '00:00:00')) {
        parsed.durasiEstimasi = knownDuration;
      }

      sendEvent('complete', {
        summary: {
          ...parsed,
          sumberNama: job.originalName,
          sumberTipe: 'audio',
          kedalaman: job.depth,
        },
      });
    } catch (err) {
      const formatted = formatApiError(err);
      sendEvent('error', { message: formatted.message });
    } finally {
      clearInterval(keepAlive);
      pendingJobs.delete(jobId);
      await safeUnlink(job.filePath);
      if (ai && uploadedFileName) {
        try {
          await ai.files.delete({ name: uploadedFileName });
        } catch {
          // Best-effort remote cleanup
        }
      }
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Alternative route: Summarize pasted long-form meeting transcript
  app.post('/api/meetings/summarize-text', async (req: Request, res: Response) => {
    try {
      const transcript = typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
      if (transcript.length < 40) {
        res.status(400).json({
          error: 'Transkrip terlalu pendek. Tempel minimal beberapa kalimat catatan atau transkrip rapat.',
        });
        return;
      }
      if (transcript.length > MAX_TRANSCRIPT_CHARS) {
        res.status(413).json({
          error: `Transkrip melebihi batas ${MAX_TRANSCRIPT_CHARS.toLocaleString('id-ID')} karakter.`,
        });
        return;
      }

      const title = typeof req.body?.title === 'string' ? req.body.title.slice(0, 160) : '';
      const context = typeof req.body?.context === 'string' ? req.body.context.slice(0, 1200) : '';
      const depth = parseDepth(req.body?.depth);

      const ai = getGeminiClient();
      const userPrompt = buildUserPrompt({
        title,
        context,
        sourceLabel: 'transcript',
      });

      const response = await generateSummaryWithRetry({
        ai,
        contents: `${userPrompt}\n\n--- TRANSKRIP RAPAT ---\n${transcript}`,
        depth,
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Model tidak mengembalikan hasil ringkasan.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        summary: {
          ...parsed,
          sumberNama: title.trim() || 'Transkrip Teks Rapat',
          sumberTipe: 'transcript',
          kedalaman: depth,
        },
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (!IS_PRODUCTION) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Notula server listening on http://0.0.0.0:${PORT}`);
  });
  // Allow long-running 3-hour audio upload and summarization requests
  server.requestTimeout = 20 * 60 * 1000;
  server.headersTimeout = 65 * 1000;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
