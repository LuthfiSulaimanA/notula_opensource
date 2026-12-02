import type { MeetingSummary } from '../types/meeting';

export const SAMPLE_MEETING_SUMMARY: MeetingSummary = {
  id: 'contoh-rapat-3-jam-strategi-2026',
  createdAt: '2026-12-01T09:00:00.000Z',
  isSample: true,
  sumberNama: 'Contoh_Rapat_Tinjauan_Tahunan_3Jam.m4a',
  sumberTipe: 'audio',
  kedalaman: 'mendalam',
  judul: 'Tinjauan Kinerja Operasional & Peta Jalan Ekspansi Wilayah 2027',
  durasiEstimasi: '03:04:18',
  ringkasanEksekutif:
    'Rapat lintas divisi berdurasi tiga jam ini mengevaluasi capaian operasional sepanjang tahun berjalan sekaligus menetapkan prioritas ekspansi layanan ke tiga kota tier-2 pada 2027. Tim menyepakati peralihan ke arsitektur distribusi hub-and-spoke untuk menekan biaya logistik sebesar 14%, menyelaraskan target retensi pelanggan korporasi di atas 88%, serta mengesahkan pagu belanja modal infrastruktur sebesar Rp18,5 miliar dengan pengawasan bertahap per kuartal.',
  bab: [
    {
      nomor: '01',
      judul: 'Evaluasi Kinerja Kuartal IV & Realisasi Pendapatan',
      rentangWaktu: '00:00 – 00:34',
      ringkasanSingkat:
        'Direktur Keuangan membuka rapat dengan pemaparan realisasi pendapatan tahunan dan perbandingan margin kontribusi antar lini layanan.',
      poinPembahasan: [
        'Total pendapatan tahunan mencapai 104,2% dari target awal, didorong pertumbuhan kontrak langganan korporasi (B2B) sebesar 27% secara tahunan.',
        'Margin bersih pada segmen ritel tertekan 2,1 poin persentase akibat kenaikan tarif angkut antarpulau pada semester kedua.',
        'Tingkat perputaran piutang (Days Sales Outstanding) membaik dari 46 hari menjadi 34 hari setelah otomasi penagihan diterapkan pada Agustus.',
        'Divisi Keuangan merekomendasikan pencadangan kas operasional minimal 4,5 bulan sebelum memulai ekspansi fisik pada Kuartal II 2027.',
      ],
      keputusanBab:
        'Laporan kinerja kuartal IV disahkan sebagai baseline anggaran 2027 dengan batas minimum cadangan kas operasional 4,5 bulan.',
    },
    {
      nomor: '02',
      judul: 'Modernisasi Logistik & Skema Hub-and-Spoke',
      rentangWaktu: '00:34 – 01:12',
      ringkasanSingkat:
        'Tim Operasional memaparkan hasil uji coba konsolidasi gudang regional untuk memangkas waktu tunggu pengiriman dan biaya bahan bakar.',
      poinPembahasan: [
        'Pengiriman langsung dari gudang pusat ke titik akhir menyebabkan kapasitas armada hanya terisi rata-rata 61% per perjalanan.',
        'Uji coba skema hub-and-spoke di Jawa Tengah selama 90 hari berhasil menurunkan biaya kirim per unit sebesar 14,3% dan memangkas keterlambatan hingga 38%.',
        'Integrasi pemindaian kode batang real-time di tiga gudang satelit membutuhkan pembaruan perangkat genggam dan pelatihan 45 operator lapangan.',
        'Risiko kemacetan di titik transshipment akan dimitigasi dengan jadwal keberangkatan malam dan sistem pemesanan slot dermaga.',
      ],
      keputusanBab:
        'Skema hub-and-spoke disetujui untuk diterapkan penuh di seluruh wilayah Jawa mulai Maret 2027.',
    },
    {
      nomor: '03',
      judul: 'Peta Jalan Produk Digital & Stabilitas Platform',
      rentangWaktu: '01:12 – 01:51',
      ringkasanSingkat:
        'Kepala Teknologi membahas keandalan infrastruktur layanan, prioritas fitur portal pelanggan, serta rencana migrasi basis data.',
      poinPembahasan: [
        'Ketersediaan sistem (uptime) selama enam bulan terakhir tercatat 99,94%, namun lonjakan transaksi akhir bulan masih memicu latensi pada modul pelaporan.',
        'Portal pemesanan mandiri untuk klien korporasi akan dilengkapi fitur persetujuan berjenjang dan ekspor faktur pajak otomatis pada rilis Kuartal I.',
        'Tim Rekayasa mengusulkan pemisahan layanan pembacaan laporan ke replika basis data khusus agar transaksi inti tidak terganggu saat tutup buku.',
        'Audit keamanan tahunan dijadwalkan ulang ke Februari 2027 untuk menyertakan modul integrasi ERP pihak ketiga.',
      ],
      keputusanBab:
        'Pemisahan replika basis data pelaporan dan fitur persetujuan berjenjang diprioritaskan pada sprint Kuartal I 2027.',
    },
    {
      nomor: '04',
      judul: 'Strategi Retensi Pelanggan & Penyesuaian Struktur Harga',
      rentangWaktu: '01:51 – 02:26',
      ringkasanSingkat:
        'Divisi Komersial membedah penyebab churn pada pelanggan skala menengah dan mengusulkan paket berlangganan berbasis komitmen volume.',
      poinPembahasan: [
        'Analisis terhadap 38 akun yang berhenti berlangganan menunjukkan 62% disebabkan oleh waktu respons keluhan teknis yang melewati SLA 4 jam.',
        'Penyesuaian tarif layanan sebesar 5% hanya akan diterapkan pada skema transaksi satuan, sedangkan kontrak tahunan mendapat perlindungan harga.',
        'Program pendampingan akun khusus (Customer Success) akan diperluas untuk seluruh pelanggan dengan nilai kontrak di atas Rp150 juta per tahun.',
        'Target retensi pendapatan bersih (Net Revenue Retention) ditetapkan minimal 108% melalui paket tambah-layanan analitik persediaan.',
      ],
      keputusanBab:
        'Struktur tarif baru berlaku efektif 1 April 2027 dengan masa transisi 60 hari bagi pelanggan aktif.',
    },
    {
      nomor: '05',
      judul: 'Ekspansi Wilayah Tier-2 & Alokasi Belanja Modal',
      rentangWaktu: '02:26 – 03:04',
      ringkasanSingkat:
        'Sesi penutup membahas pemilihan tiga kota ekspansi baru, kesiapan SDM lokal, serta tata kelola pencairan belanja modal.',
      poinPembahasan: [
        'Berdasarkan kepadatan klien potensial dan kesiapan mitra transportasi, tiga kota prioritas yang dipilih adalah Makassar, Balikpapan, dan Palembang.',
        'Total pagu belanja modal (CapEx) ditetapkan sebesar Rp18,5 miliar, mencakup sewa fasilitas gudang satelit, perangkat TI, dan modal kerja awal.',
        'Pencairan anggaran tahap kedua (40%) hanya dapat dilakukan apabila cabang pertama mencapai titik impas operasional dalam 9 bulan.',
        'Perekrutan manajer operasional wilayah akan dimulai pertengahan Januari 2027 dengan masa orientasi enam minggu di kantor pusat.',
      ],
      keputusanBab:
        'Ekspansi tiga kota tier-2 disetujui dengan skema pencairan CapEx dua tahap berbasis pencapaian target operasional.',
    },
  ],
  istilahPenting: [
    {
      istilah: 'Hub-and-Spoke',
      penjelasan:
        'Model distribusi terpusat di mana barang dikonsolidasikan di gudang utama (hub) sebelum disalurkan ke gudang satelit (spoke) guna meningkatkan efisiensi muatan.',
      babTerkait: 'Bab 02',
    },
    {
      istilah: 'Days Sales Outstanding (DSO)',
      penjelasan:
        'Rata-rata jumlah hari yang dibutuhkan perusahaan untuk menagih pembayaran setelah penjualan kredit terjadi; berhasil ditekan menjadi 34 hari.',
      babTerkait: 'Bab 01',
    },
    {
      istilah: 'Service Level Agreement (SLA)',
      penjelasan:
        'Komitmen tingkat layanan tertulis kepada pelanggan, khususnya batas waktu respons keluhan teknis maksimal 4 jam.',
      babTerkait: 'Bab 04',
    },
    {
      istilah: 'Net Revenue Retention (NRR)',
      penjelasan:
        'Metrik pertumbuhan pendapatan bersih dari basis pelanggan eksisting setelah memperhitungkan ekspansi layanan dan pengurangan (churn); ditargetkan minimal 108%.',
      babTerkait: 'Bab 04',
    },
    {
      istilah: 'CapEx (Capital Expenditure)',
      penjelasan:
        'Belanja modal jangka panjang untuk pengadaan aset fisik dan infrastruktur, disahkan sebesar Rp18,5 miliar untuk ekspansi tiga kota baru.',
      babTerkait: 'Bab 05',
    },
    {
      istilah: 'Transshipment',
      penjelasan:
        'Proses pemindahan muatan antar armada di gudang perantara sebelum menuju tujuan akhir yang memerlukan penjadwalan slot ketat.',
      babTerkait: 'Bab 02',
    },
  ],
  kesimpulanUtama: [
    'Kinerja tahunan melampaui target pendapatan (104,2%) dengan arus kas lebih sehat, namun efisiensi logistik menjadi kunci utama menjaga margin pada 2027.',
    'Penerapan skema distribusi hub-and-spoke di seluruh Jawa ditargetkan memangkas biaya kirim hingga 14% dan menurunkan keterlambatan pengiriman.',
    'Investasi teknologi Kuartal I difokuskan pada stabilitas pelaporan melalui replika basis data terpisah serta fitur persetujuan berjenjang di portal B2B.',
    'Perbaikan kepatuhan SLA di bawah 4 jam dan program Customer Success menjadi fondasi utama menekan churn serta mencapai NRR minimal 108%.',
    'Ekspansi ke Makassar, Balikpapan, dan Palembang berjalan dengan anggaran CapEx Rp18,5 miliar yang dicairkan bertahap mengikuti gerbang evaluasi kuartalan.',
  ],
  tindakLanjut: [
    {
      tugas: 'Menyusun jadwal implementasi hub-and-spoke dan pengadaan 45 perangkat pemindai gudang',
      penanggungJawab: 'Divisi Operasional',
      tenggat: '20 Januari 2027',
    },
    {
      tugas: 'Menyelesaikan migrasi replika basis data pelaporan dan rilis portal persetujuan berjenjang',
      penanggungJawab: 'Tim Rekayasa Produk',
      tenggat: '15 Maret 2027',
    },
    {
      tugas: 'Mengirimkan surat pemberitahuan penyesuaian tarif dan paket komitmen tahunan ke klien aktif',
      penanggungJawab: 'Divisi Komersial',
      tenggat: '31 Januari 2027',
    },
    {
      tugas: 'Membuka seleksi manajer operasional wilayah Makassar, Balikpapan, dan Palembang',
      penanggungJawab: 'Tim SDM & Ekspansi',
      tenggat: '18 Januari 2027',
    },
  ],
};
