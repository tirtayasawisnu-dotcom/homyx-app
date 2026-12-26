import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  Presentation,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { HomyxLogo } from './HomyxLogo';
import { ThemeToggleButton, useTheme } from '../contexts/ThemeContext';
import {
  buildHomyxPresentationPdf,
  loadHomyxLogoDataUrl,
  PRESENTATION_PDF_FILENAME,
} from '../utils/presentationPdfGenerator';

interface PresentationPageProps {
  onNavigate?: (path: string) => void;
}

interface SlidePreviewItem {
  number: number;
  kicker: string;
  title: string;
  summary: string;
  highlights: string[];
  audience: 'Umum' | 'Warga' | 'Pengurus';
}

const SLIDE_OUTLINE: SlidePreviewItem[] = [
  {
    number: 1,
    kicker: 'Sampul Presentasi',
    title: 'HOMYX WARGA — Kelola Lingkungan Lebih Transparan, Tertib & Aman',
    summary:
      'Halaman pembuka resmi untuk sosialisasi ke warga dan pengurus RT/RW, dilengkapi agenda pemaparan dan legalitas PSE Komdigi.',
    highlights: [
      'Akses Web & PWA (Install langsung dari Chrome/Safari di HP Android & iPhone) — https://warga.homyx.id',
      'Terdaftar PSE Lingkup Privat Komdigi No. 120800032157600010001',
      'Penyimpanan privat yang aman & bebas iklan pihak ketiga',
    ],
    audience: 'Umum',
  },
  {
    number: 2,
    kicker: 'Latar Belakang',
    title: 'Mengapa Lingkungan Kita Membutuhkan Homyx Warga?',
    summary:
      'Perbandingan langsung antara kendala cara manual (bukti bayar tenggelam di grup WA, kas lambat, surat manual) dengan solusi digital Homyx Warga.',
    highlights: [
      'Tagihan & bukti bayar rapi per No. KK',
      'Buku kas RT/RW transparan real-time beserta nota',
      'Surat pengantar dari HP & tombol Darurat SOS',
    ],
    audience: 'Umum',
  },
  {
    number: 3,
    kicker: 'Struktur Akses',
    title: 'Satu Aplikasi dengan 3 Peran Pengguna yang Terjaga',
    summary:
      'Penjelasan batas kewenangan antara Pengurus RT/RW, Warga, dan Satpam/Keamanan demi privasi data keluarga.',
    highlights: [
      'Pengurus RT/RW: kelola warga, iuran, kas, surat, CCTV & reset PIN',
      'Warga: bayar iuran KK sendiri, pantau kas, ajukan surat & SOS',
      'Satpam: direktori nama/nomor rumah, CCTV & SOS (tanpa akses NIK/KK/kas)',
    ],
    audience: 'Umum',
  },
  {
    number: 4,
    kicker: 'Fungsi Fitur Aplikasi',
    title: '8 Fitur Utama Homyx Warga untuk Operasional Lingkungan',
    summary:
      'Ringkasan menyeluruh seluruh modul inti Homyx Warga dalam satu tampilan yang mudah dipahami peserta rapat.',
    highlights: [
      'Beranda & Pengumuman · Iuran Per KK · Kas Transparan · Surat Digital',
      'Data Warga & Impor Excel · Tombol Darurat SOS · CCTV Lingkungan',
      'Ganti PIN Mandiri, Lupa PIN Email, Reset PIN Pengurus & Hapus Akun',
    ],
    audience: 'Umum',
  },
  {
    number: 5,
    kicker: 'Panduan Warga (Bagian 1)',
    title: 'Cara Masuk & Pengaturan Awal bagi Warga',
    summary:
      'Alur 4 langkah dari membuka https://warga.homyx.id di browser HP lalu memasangnya sebagai aplikasi web (PWA) lewat "Tambahkan ke Layar Utama / Install App", login No. HP + PIN awal 123456, hingga mengganti PIN pribadi.',
    highlights: [
      'Pasang langsung sebagai aplikasi web (PWA) dari browser di https://warga.homyx.id ("Tambahkan ke Layar Utama / Install App")',
      'Login dengan Nomor HP / Email terdaftar + PIN awal 123456',
      'Segera ubah PIN lewat ikon Profil (pojok kanan atas) -> Ganti PIN',
      'Panduan jika lupa PIN (Lupa PIN Email / Reset PIN via Pengurus)',
    ],
    audience: 'Warga',
  },
  {
    number: 6,
    kicker: 'Panduan Warga (Bagian 2)',
    title: 'Cara Bayar Iuran, Cek Kas & Ajukan Surat Pengantar',
    summary:
      'Langkah praktis tiga aktivitas paling sering digunakan warga setiap bulan langsung dari ponsel.',
    highlights: [
      'Menu Iuran: salin rekening/QRIS RT, transfer & unggah bukti bayar',
      'Menu Kas RT/RW: pantau pemasukan, pengeluaran, nota & saldo akhir',
      'Menu Surat: ajukan surat pengantar online & unduh saat disetujui',
    ],
    audience: 'Warga',
  },
  {
    number: 7,
    kicker: 'Panduan Warga (Bagian 3)',
    title: 'Fitur Keamanan Lingkungan (SOS & CCTV) serta Privasi Data',
    summary:
      'Tata cara penggunaan tombol Darurat SOS secara bertanggung jawab serta jaminan perlindungan data pribadi warga.',
    highlights: [
      'SOS menampilkan nama & blok rumah pelapor ke Pengurus dan Satpam',
      'Lampiran dokumen disimpan di penyimpanan privat yang aman dengan tautan aman khusus akun berwenang',
      'Data khusus per lingkungan & hak Hapus Akun mandiri',
    ],
    audience: 'Warga',
  },
  {
    number: 8,
    kicker: 'Panduan Pengurus RT/RW (Bagian 1)',
    title: 'Langkah Persiapan Awal Lingkungan di Homyx Warga',
    summary:
      'Panduan 4 tahap bagi Ketua RT/RW untuk mendaftarkan lingkungan, atur rekening iuran, impor Excel warga, dan sosialisasi.',
    highlights: [
      'Daftar lingkungan baru & lengkapi kop surat, rekening/QRIS, dan nominal iuran',
      'Impor massal data warga dari Excel (Nama, No. KK, Blok Rumah, No. HP)',
      'Bagikan tautan https://warga.homyx.id (Web & PWA) agar warga langsung aktif',
    ],
    audience: 'Pengurus',
  },
  {
    number: 9,
    kicker: 'Panduan Pengurus RT/RW (Bagian 2)',
    title: 'Operasional Bulanan: Iuran, Buku Kas & Persuratan',
    summary:
      'Alur kerja ringkas untuk Bendahara, Sekretaris, dan Ketua RT dalam melayani warga tiap bulan.',
    highlights: [
      'Terbitkan tagihan massal 1 klik & verifikasi bukti bayar masuk',
      'Pemasukan iuran otomatis masuk buku kas; catat pengeluaran + nota',
      'Setujui surat pengantar berkop resmi & publikasi pengumuman Beranda',
    ],
    audience: 'Pengurus',
  },
  {
    number: 10,
    kicker: 'Panduan Pengurus RT/RW (Bagian 3)',
    title: 'Reset PIN Warga, Ganti Kontak & Kontrol Keamanan',
    summary:
      'Penjelasan tombol terpadu Reset PIN / Kontak di Data Warga serta manajemen Satpam, CCTV, SOS, dan Log Aktivitas.',
    highlights: [
      'Tab Reset PIN: buat PIN baru jika warga lupa (PIN lama otomatis hangus)',
      'Tab Ganti HP / Email: perbarui kontak warga tanpa hapus riwayat KK',
      'Kelola akun Satpam, tautan CCTV, respon SOS & audit Log Aktivitas',
    ],
    audience: 'Pengurus',
  },
  {
    number: 11,
    kicker: 'Kepercayaan & Transparansi',
    title: 'Keamanan Dana, Legalitas Resmi & Skema Berlangganan',
    summary:
      'Poin penenang untuk rapat warga: iuran 100% langsung masuk ke rekening/QRIS RT/RW tanpa potongan, uji coba gratis 30 hari, dilanjutkan Rp 300/KK/bulan atau Rp 3.000/KK/tahun dengan pembayaran otomatis via DOKU Virtual Account.',
    highlights: [
      'Iuran warga 100% langsung masuk ke rekening/QRIS RT/RW tanpa potongan',
      'Terdaftar PSE Komdigi & penyimpanan privat yang aman',
      'Uji coba gratis 30 hari, dilanjutkan Rp 300/KK/bulan atau Rp 3.000/KK/tahun via DOKU Virtual Account otomatis',
    ],
    audience: 'Umum',
  },
  {
    number: 12,
    kicker: 'Penutup',
    title: 'Mari Mulai Bersama & Sesi Tanya Jawab',
    summary:
      'Tiga langkah praktis seusai rapat warga beserta informasi kontak resmi PT Homyx Digital Indonesia.',
    highlights: [
      '1) Pendataan awal KK & No. HP ke Pengurus RT/RW',
      '2) Buka https://warga.homyx.id di browser lalu pilih "Tambahkan ke Layar Utama / Install App" (PWA) & ganti PIN pribadi',
      '3) Mulai gunakan layanan iuran, kas transparan, surat & SOS · Kontak: halo@homyx.id',
    ],
    audience: 'Umum',
  },
];

export function PresentationPage({ onNavigate }: PresentationPageProps) {
  const { isDark } = useTheme();
  const [activeIndex, setActiveIndex] = useState(0);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isGeneratingPreview, setIsGeneratingPreview] = useState(true);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);

  const currentSlide = SLIDE_OUTLINE[activeIndex];

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    const buildPreview = async () => {
      setIsGeneratingPreview(true);
      setPdfError(null);
      try {
        const logoDataUrl = await loadHomyxLogoDataUrl();
        const doc = buildHomyxPresentationPdf(logoDataUrl);
        const blob = doc.output('blob');
        createdUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(createdUrl);
          return;
        }
        setPdfBlobUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return createdUrl;
        });
      } catch (err) {
        if (!cancelled) {
          setPdfError(
            err instanceof Error
              ? err.message
              : 'Gagal menyusun pratinjau PDF di browser.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsGeneratingPreview(false);
        }
      }
    };

    void buildPreview();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [previewNonce]);

  const handleDownloadPdf = async () => {
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const logoDataUrl = await loadHomyxLogoDataUrl();
      const doc = buildHomyxPresentationPdf(logoDataUrl);
      doc.save(PRESENTATION_PDF_FILENAME);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleBack = () => {
    if (onNavigate) {
      onNavigate('/');
    } else {
      window.history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#047857] text-white border-b border-emerald-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Kembali</span>
            </button>
            <div className="h-5 w-px bg-white/20 hidden sm:block" />
            <HomyxLogo
              variant="dark"
              size={24}
              wordmarkClassName="font-bold text-white tracking-tight"
            />
            <span className="hidden md:inline text-xs text-emerald-100/90 truncate">
              · Materi Presentasi Sosialisasi (12 Slide PDF)
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggleButton className="bg-white/10 hover:bg-white/20 text-white border-white/20" />
            <button
              type="button"
              disabled={isDownloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg bg-white text-emerald-900 hover:bg-emerald-50 disabled:opacity-60 text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer"
            >
              {isDownloadingPdf ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              ) : (
                <Download className="w-4 h-4 shrink-0" />
              )}
              <span>{isDownloadingPdf ? 'Menyiapkan PDF...' : 'Unduh PDF (12 Slide)'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Hero Intro & Quick Actions */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <Presentation className="w-4 h-4" />
              <span>Deck Presentasi Resmi · Format 16:9 Siap Proyektor &amp; WhatsApp</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Presentasi Perkenalan &amp; Panduan Aplikasi Homyx Warga
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Berisi 12 halaman presentasi lengkap untuk pemaparan saat rapat warga atau pengurus RT/RW:
              latar belakang, peran pengguna, 8 fitur utama, cara pakai langkah demi langkah untuk Warga dan Pengurus, hingga transparansi kas &amp; legalitas.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isDownloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {isDownloadingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {isDownloadingPdf
                  ? 'Membuat PDF Terbaru...'
                  : 'Download Presentasi-Homyx-Warga.pdf'}
              </span>
            </button>
            {pdfBlobUrl ? (
              <a
                href={pdfBlobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors"
              >
                <FileText className="w-4 h-4" />
                <span>Buka PDF di Tab Baru</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold opacity-70 cursor-not-allowed"
              >
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Menyiapkan Pratinjau PDF...</span>
              </button>
            )}
          </div>
        </section>

        {/* Interactive Slide Navigator + Preview */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Active Slide Spotlight Card */}
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
              <div className="h-1.5 bg-[#047857]" />
              <div className="p-6 sm:p-8 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    Slide {currentSlide.number} / {SLIDE_OUTLINE.length} · {currentSlide.kicker}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Fokus Audiens: <strong className="text-slate-700 dark:text-slate-200">{currentSlide.audience}</strong>
                  </span>
                </div>

                <div className="space-y-2">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50 leading-snug">
                    {currentSlide.title}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {currentSlide.summary}
                  </p>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-4 sm:p-5 space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Poin Utama di Slide Ini
                  </p>
                  <ul className="space-y-2">
                    {currentSlide.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 mt-2 shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={activeIndex === 0}
                    onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Slide Sebelumnya</span>
                  </button>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {currentSlide.number} dari {SLIDE_OUTLINE.length}
                  </span>
                  <button
                    type="button"
                    disabled={activeIndex === SLIDE_OUTLINE.length - 1}
                    onClick={() => setActiveIndex((i) => Math.min(SLIDE_OUTLINE.length - 1, i + 1))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    <span>Slide Berikutnya</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Embedded PDF Preview (Desktop-friendly, generated live in browser) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Pratinjau Dokumen PDF Langsung (Otomatis Versi Terbaru)
                </span>
                <button
                  type="button"
                  disabled={isDownloadingPdf}
                  onClick={() => void handleDownloadPdf()}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-60 cursor-pointer"
                >
                  {isDownloadingPdf ? 'Menyiapkan...' : 'Simpan PDF ke Perangkat'}
                </button>
              </div>
              {isGeneratingPreview ? (
                <div className="w-full h-[420px] sm:h-[520px] bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-600 dark:text-emerald-400" />
                  <p className="text-xs font-medium">Menyusun 12 slide PDF terbaru di browser...</p>
                </div>
              ) : pdfError || !pdfBlobUrl ? (
                <div className="w-full h-[320px] bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {pdfError || 'Pratinjau PDF belum tersedia.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPreviewNonce((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Muat Ulang Pratinjau</span>
                  </button>
                </div>
              ) : (
                <iframe
                  src={`${pdfBlobUrl}#view=FitH`}
                  title="Pratinjau PDF Presentasi Homyx Warga"
                  className="w-full h-[420px] sm:h-[520px] bg-slate-100 dark:bg-slate-950"
                />
              )}
            </div>
          </div>

          {/* Slide Index Sidebar */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-2 pb-1">
                Daftar 12 Slide Presentasi
              </h3>
              <div className="space-y-1 max-h-[540px] overflow-y-auto pr-1">
                {SLIDE_OUTLINE.map((slide, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={slide.number}
                      type="button"
                      onClick={() => setActiveIndex(idx)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100'
                          : 'bg-transparent border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`w-6 h-6 rounded-md text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                            isActive
                              ? 'bg-emerald-700 text-white'
                              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {slide.number}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold leading-snug line-clamp-2">{slide.title}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {slide.kicker}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 space-y-3">
              <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                Cocok Digunakan Untuk:
              </p>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Rapat sosialisasi warga RT/RW &amp; cluster</span>
                </div>
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Pemaparan transparansi iuran &amp; buku kas</span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span>Panduan dibagikan langsung ke grup WhatsApp</span>
                </div>
              </div>
            </div>
          </aside>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-5 px-4 sm:px-6 mt-6">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <HomyxLogo variant={isDark ? 'dark' : 'light'} size={18} wordmarkClassName="font-semibold text-slate-800 dark:text-slate-100" />
            <span>· Materi Presentasi Resmi Homyx Warga · PT Homyx Digital Indonesia</span>
          </div>
          <span>https://warga.homyx.id · halo@homyx.id · PSE Komdigi No. 120800032157600010001</span>
        </div>
      </footer>
    </div>
  );
}
