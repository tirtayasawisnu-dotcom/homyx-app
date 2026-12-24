import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  FileCheck2,
  FileWarning,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { ThemeToggleButton } from '../contexts/ThemeContext';
import { buildWhatsAppUrl } from '../data/faqSeedData';
import { submitAccountDeletionRequest } from '../services/accountDeletionService';
import type {
  JenisPermohonanHapusAkun,
  PlatformBillingConfig,
} from '../types/guyub';
import { HomyxLogo } from './HomyxLogo';

export type LegalPageType = 'privacy' | 'terms' | 'delete-account';

interface LegalPagesProps {
  page: LegalPageType;
  billingConfig: PlatformBillingConfig;
  onNavigate: (path: string) => void;
  onOpenInAppDelete?: () => void;
}

export function LegalPages({
  page,
  billingConfig,
  onNavigate,
  onOpenInAppDelete,
}: LegalPagesProps) {
  const { user, mapping, perumahan, currentWarga, currentPii, unregisteredUser } =
    useFirebase();
  const adminEmail = (billingConfig.email_admin_pusat || '').trim() || 'halo@homyx.id';

  const isLoggedInMember = Boolean(
    user && mapping && !unregisteredUser && mapping.role !== 'super_admin'
  );

  // Interactive public deletion form state
  const [reqNama, setReqNama] = useState(currentWarga?.nama || user?.displayName || '');
  const [reqKontak, setReqKontak] = useState(
    currentPii?.email || currentPii?.no_hp || user?.email || ''
  );
  const [reqPerumahan, setReqPerumahan] = useState(perumahan?.nama_perumahan || '');
  const [reqJenis, setReqJenis] =
    useState<JenisPermohonanHapusAkun>('hapus_akun_permanen');
  const [reqAlasan, setReqAlasan] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const waPrivacyDeleteUrl = buildWhatsAppUrl(
    billingConfig.whatsapp_admin_pusat,
    'Halo Admin Pusat Homyx Warga, saya ingin mengajukan konsultasi privasi data atau permohonan penghapusan akun/data pribadi (UU PDP No. 27 Tahun 2022).'
  );

  const waSupportUrl = buildWhatsAppUrl(
    billingConfig.whatsapp_admin_pusat,
    'Halo Admin Pusat Homyx Warga, saya ingin bertanya mengenai Syarat & Ketentuan layanan Homyx Warga.'
  );

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    onNavigate(path);
  };

  const buildStructuredDeleteText = () => {
    const jenisLabel =
      reqJenis === 'hapus_akun_permanen'
        ? 'Hapus Akun & Seluruh Data Pribadi Permanen'
        : 'Hapus / Koreksi Sebagian Data Pribadi';
    return [
      'Permohonan Penghapusan Akun / Data Homyx Warga',
      `Nama Lengkap: ${reqNama.trim() || '-'}`,
      `Email / No. HP Terdaftar: ${reqKontak.trim() || '-'}`,
      `Perumahan / RT-RW: ${reqPerumahan.trim() || '-'}`,
      `Jenis Permintaan: ${jenisLabel}`,
      `Alasan: ${reqAlasan.trim() || '-'}`,
    ].join('\n');
  };

  const handleLoggedInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !mapping) return;
    setIsSubmitting(true);
    setSubmitFeedback(null);
    try {
      await submitAccountDeletionRequest({
        user,
        perumahanId: mapping.perumahan_id,
        namaPerumahan: perumahan?.nama_perumahan || reqPerumahan,
        role: mapping.role,
        currentWarga,
        currentPii,
        jenisPermintaan: reqJenis,
        alasan: reqAlasan,
      });
      setReqAlasan('');
      setSubmitFeedback({
        type: 'success',
        message:
          'Permohonan penghapusan akun/data Anda telah tercatat resmi di sistem Homyx Warga dan diteruskan ke Pengurus Lingkungan serta Admin Pusat (diproses maksimal 3 x 24 jam sejak permohonan diterima).',
      });
    } catch (err) {
      setSubmitFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal mengirim permohonan penghapusan akun.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="inline-flex items-center min-h-[44px] sm:min-h-[36px] whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
          >
            <HomyxLogo size={24} wordmarkClassName="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors" />
          </a>
          <span aria-hidden="true" className="hidden sm:inline text-slate-300 dark:text-slate-700">
            /
          </span>
          <nav aria-label="Dokumen Legal" className="hidden sm:flex items-center gap-4 text-sm">
            <a
              href="/privacy-policy"
              onClick={(e) => handleLinkClick(e, '/privacy-policy')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                page === 'privacy'
                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Kebijakan Privasi
            </a>
            <a
              href="/terms-of-service"
              onClick={(e) => handleLinkClick(e, '/terms-of-service')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                page === 'terms'
                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Syarat &amp; Ketentuan
            </a>
            <a
              href="/hapus-akun"
              onClick={(e) => handleLinkClick(e, '/hapus-akun')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                page === 'delete-account'
                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Hapus Akun
            </a>
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <ThemeToggleButton variant="compact" />
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[44px] sm:min-h-[40px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">Beranda</span>
            <span className="hidden sm:inline">Kembali ke Beranda / Login</span>
          </button>
        </div>
      </header>

      {/* Mobile Document Switcher */}
      <div className="sm:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
        <a
          href="/privacy-policy"
          onClick={(e) => handleLinkClick(e, '/privacy-policy')}
          className={`flex-1 min-h-[44px] inline-flex items-center justify-center text-center py-2 px-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            page === 'privacy'
              ? 'bg-slate-900 dark:bg-emerald-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          Privasi
        </a>
        <a
          href="/terms-of-service"
          onClick={(e) => handleLinkClick(e, '/terms-of-service')}
          className={`flex-1 min-h-[44px] inline-flex items-center justify-center text-center py-2 px-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            page === 'terms'
              ? 'bg-slate-900 dark:bg-emerald-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          Ketentuan
        </a>
        <a
          href="/hapus-akun"
          onClick={(e) => handleLinkClick(e, '/hapus-akun')}
          className={`flex-1 min-h-[44px] inline-flex items-center justify-center text-center py-2 px-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            page === 'delete-account'
              ? 'bg-slate-900 dark:bg-emerald-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          Hapus Akun
        </a>
      </div>

      {/* Main Document Body */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-3 sm:px-8 py-6 sm:py-12 min-w-0">
        {page === 'privacy' ? (
          <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-10 space-y-8 min-w-0">
            {/* Document Header */}
            <header className="border-b border-slate-200 dark:border-slate-800 pb-6 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Dokumen Resmi · Kepatuhan UU PDP No. 27 Tahun 2022 &amp; Google Play</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
                Kebijakan Privasi Homyx Warga
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                Kebijakan ini menjelaskan bagaimana Homyx Warga mengumpulkan, menyimpan, mengisolasi, dan melindungi data pribadi warga maupun pengurus lingkungan sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP).
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                Terakhir diperbarui: 23 Desember 2026 · Pengembang: PT Homyx Digital Indonesia · Terdaftar PSE Lingkup Privat Komdigi No.{' '}
                <span className="font-mono text-slate-700 dark:text-slate-300">120800032157600010001</span> · Kontak Resmi Privasi:{' '}
                <span className="font-mono text-slate-700 dark:text-slate-300 break-all">{adminEmail}</span> · Berlaku untuk seluruh perumahan dan RT/RW di platform Homyx Warga
              </p>
            </header>

            {/* Section 1: Identitas, Peran Layanan & Batasan Usia */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>1. Identitas, Peran Layanan &amp; Batasan Usia Pengguna</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  <strong>Homyx Warga</strong> adalah platform sistem digital berbasis multi-tenant dari <strong>PT Homyx Digital Indonesia</strong> yang menyediakan layanan manajemen administrasi warga, pencatatan keuangan &amp; iuran lingkungan, penerbitan surat pengantar digital, serta sistem keamanan lingkungan (direktori rumah, CCTV, dan sinyal darurat SOS) bagi pengurus RT/RW dan pengelola perumahan di Indonesia.
                </p>
                <p>
                  Homyx Warga diselenggarakan secara mandiri (swasta) oleh PT Homyx Digital Indonesia dan telah terdaftar sebagai Penyelenggara Sistem Elektronik (PSE) Lingkup Privat pada Kementerian Komunikasi dan Digital Republik Indonesia (Komdigi) dengan Nomor Tanda Daftar{' '}
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">120800032157600010001</span>.
                </p>
                <p>
                  Dalam kerangka UU PDP No. 27 Tahun 2022, Pengurus Lingkungan (Ketua RT/RW atau pengelola perumahan terdaftar) bertindak sebagai <strong>Pengendali Data Pribadi</strong> di tingkat lingkungan masing-masing, sedangkan Homyx Warga bertindak sebagai <strong>Prosesor Data Pribadi</strong> yang menyediakan infrastruktur penyimpanan dan pemrosesan aplikasi secara terisolasi.
                </p>
                <p>
                  Aplikasi dan akun pengguna Homyx Warga ditujukan khusus untuk pengguna dewasa berusia <strong>18 tahun ke atas</strong> (Pengurus Lingkungan, Kepala Keluarga/Wali yang sah, serta Petugas Keamanan) dan tidak ditujukan untuk dioperasikan oleh anak-anak di bawah umur.
                </p>
              </div>
            </section>

            {/* Section 2: Data yang Dikumpulkan */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Database className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>2. Data Pribadi yang Dikumpulkan &amp; Diproses</span>
              </h2>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-3xl">
                Sesuai prinsip pembatasan pengumpulan data, Homyx Warga hanya memproses data yang relevan untuk kebutuhan administrasi warga dan operasional lingkungan:
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-4 bg-slate-50/70 dark:bg-slate-800/60 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    a. Identitas Kependudukan
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Nama Lengkap, Nomor Induk Kependudukan (NIK), Nomor Kartu Keluarga (No. KK), Tempat &amp; Tanggal Lahir, Jenis Kelamin, Status Perkawinan, Kewarganegaraan, Agama, Pekerjaan, serta Blok / Alamat Rumah. (Penginputan data anggota keluarga di bawah umur hanya dilakukan oleh kepala keluarga atau orang tua/wali yang sah).
                  </p>
                </div>

                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-4 bg-slate-50/70 dark:bg-slate-800/60 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    b. Akun &amp; Kontak Komunikasi
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Nomor HP / WhatsApp aktif, alamat Email, tautan autentikasi Akun Google (OAuth), peran pengguna (Warga, Pengurus, Satpam), PIN / Password yang dikelola secara terenkripsi, serta kode sidik kriptografi satu arah (<em>hash</em> SHA-256) tanpa memuat nomor HP mentah yang digunakan khusus untuk sinkronisasi versi keamanan saat reset PIN.
                  </p>
                </div>

                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-4 bg-slate-50/70 dark:bg-slate-800/60 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    c. Transaksi Iuran &amp; Persuratan
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Riwayat tagihan dan status pelunasan iuran per No. KK, foto bukti transfer pembayaran, catatan kas RT/RW, pengajuan surat pengantar, beserta lampiran dokumen pendukung surat.
                  </p>
                </div>

                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-4 bg-slate-50/70 dark:bg-slate-800/60 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    d. Keamanan Lingkungan &amp; Audit
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Log aktivasi sinyal darurat (SOS) beserta kategori/lokasi rumah pelapor, foto laporan keluhan/keamanan warga, akses tautan CCTV lingkungan sesuai hak akses peran, catatan permohonan penghapusan akun, serta log aktivitas administratif dan keamanan akun oleh pengurus (seperti reset PIN atau pembaruan kontak warga).
                  </p>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                Homyx Warga <strong>tidak menampilkan iklan pihak ketiga</strong>, <strong>tidak menggunakan pelacak periklanan (Advertising ID)</strong>, dan hanya mengakses kamera atau galeri foto perangkat apabila pengguna memilih secara aktif untuk mengunggah foto bukti transfer, laporan lingkungan, atau lampiran surat.
              </p>
            </section>

            {/* Section 3: Tujuan Pemrosesan, Isolasi Data & Infrastruktur */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Lock className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>3. Tujuan Pemrosesan, Isolasi Data (perumahan_id) &amp; Infrastruktur</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Seluruh data pribadi hanya digunakan untuk mendukung operasional internal lingkungan setempat — meliputi verifikasi kependudukan warga, penagihan dan pelaporan kas iuran yang transparan, pembuatan surat pengantar RT/RW, serta koordinasi keamanan lingkungan. Homyx Warga <strong>tidak pernah menjual, menyewakan, atau memperdagangkan</strong> data warga kepada pihak ketiga mana pun.
                </p>
                <p>
                  Setiap dokumen dan koleksi data diisolasi secara ketat berdasarkan kode lingkungan unik (<span className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">perumahan_id</span>) dan dilengkapi aturan akses berbasis peran (<span className="font-semibold">Firestore Security Rules</span>). Akun Satpam hanya dapat melihat direktori nama dan nomor rumah tanpa akses ke data kependudukan sensitif (NIK/No. KK) maupun laporan keuangan, sedangkan warga hanya dapat mengakses profil, surat, dan tagihan No. KK miliknya sendiri.
                </p>
                <p>
                  Seluruh pertukaran data antara perangkat pengguna dan server dienkripsi selama transmisi menggunakan protokol <strong>HTTPS/TLS</strong>. Antarmuka aplikasi disajikan melalui jaringan pengiriman konten (CDN) terenkripsi (<strong>Cloudflare</strong>), data terstruktur dan autentikasi diproses pada infrastruktur <strong>Google Firebase</strong>, serta seluruh berkas media dan lampiran disimpan pada layanan penyimpanan objek <strong>Cloudflare R2</strong>. Setiap unggahan berkas divalidasi secara ketat menggunakan autentikasi akun pengguna, dan khusus dokumen lampiran surat pengantar disimpan secara privat serta hanya dapat diakses oleh pihak berwenang melalui tautan sementara yang berlaku selama <strong>15 menit</strong>.
                </p>
                <p>
                  Khusus untuk pemrosesan pembayaran langganan pengurus lingkungan melalui portal web, Homyx Warga bekerja sama dengan mitra gerbang pembayaran resmi <strong>DOKU</strong>. Pemrosesan transaksi dilakukan langsung pada sistem DOKU, dan Homyx Warga <strong>tidak menyimpan data sensitif perbankan</strong> (seperti nomor kartu, PIN, atau kredensial rekening) pada server Homyx Warga. Karena lokasi pusat data penyedia layanan cloud global tersebut dapat berada di luar wilayah Republik Indonesia, PT Homyx Digital Indonesia memastikan seluruh transfer dan penyimpanan data lintas negara memenuhi standar keamanan informasi internasional yang setara dengan ketentuan UU PDP.
                </p>
              </div>
            </section>

            {/* Section 4: Jangka Waktu Penyimpanan (Retensi) Data */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Clock className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>4. Jangka Waktu Penyimpanan (Retensi) Data</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Data pribadi warga disimpan selama akun dan status kependudukan warga masih aktif pada lingkungan terdaftar. Apabila warga pindah domisili atau mengajukan penghapusan akun melalui Pengurus/Admin, data identitas kependudukan akan dihapus atau dianonimkan secara permanen paling lambat <strong>3 x 24 jam</strong> setelah permohonan diterima dan diverifikasi (atau <strong>seketika/instan</strong> apabila pengguna memakai fitur hapus akun mandiri di dalam aplikasi).
                </p>
                <p>
                  Khusus untuk catatan riwayat transaksi iuran, kas RT/RW, dan arsip nomor surat pengantar, data tetap disimpan selama <strong>5 (lima) tahun</strong> untuk kepentingan audit keuangan dan akuntabilitas administrasi lingkungan. Sementara itu, apabila satu lingkungan/perumahan dinonaktifkan karena masa berlangganan berakhir, data cadangan lingkungan disimpan maksimal <strong>30 (tiga puluh) hari kalender</strong> sebelum dijadwalkan untuk penghapusan permanen.
                </p>
              </div>
            </section>

            {/* Section 5: Hak Warga (Subjek Data) & Permintaan Hapus Akun */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>5. Hak Warga (Subjek Data) &amp; Permintaan Hapus Akun</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Sesuai UU PDP No. 27 Tahun 2022, setiap warga sebagai Subjek Data berhak untuk:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Memeriksa &amp; Mengakses Data:</strong> Melihat data identitas, riwayat iuran, dan riwayat surat miliknya di portal warga.
                  </li>
                  <li>
                    <strong>Memperbaiki Data:</strong> Meminta pembaruan atau koreksi apabila terdapat kesalahan penulisan NIK, No. KK, alamat blok, atau kontak melalui Pengurus Lingkungan setempat maupun Admin Pusat Homyx Warga.
                  </li>
                  <li>
                    <strong>Mengajukan Penghapusan Akun &amp; Data:</strong> Meminta penonaktifan atau penghapusan permanen data pribadi apabila sudah pindah domisili atau menarik persetujuan pemrosesan data, sepanjang tidak bertentangan dengan kewajiban administrasi/audit keuangan RT/RW yang sedang berjalan.
                  </li>
                </ul>
                <p>
                  Untuk mengajukan pemeriksaan, koreksi, atau penghapusan data, warga dapat menghubungi Pengurus Lingkungan (RT/RW) setempat, langsung menghubungi Admin Pusat Homyx Warga melalui WhatsApp maupun email{' '}
                  <span className="font-mono text-xs text-slate-800 dark:text-slate-100">{adminEmail}</span>, atau melalui halaman resmi{' '}
                  <a
                    href="/hapus-akun"
                    onClick={(e) => handleLinkClick(e, '/hapus-akun')}
                    className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    Penghapusan Akun &amp; Data Homyx Warga
                  </a>
                  . Seluruh permohonan akan diverifikasi dan ditindaklanjuti dalam waktu maksimal <strong>3 x 24 jam</strong> sejak permintaan diterima.
                </p>
              </div>

              {/* Action Card with Delete Account Link & WhatsApp/Email Admin Pusat */}
              <div className="bg-emerald-50/70 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                    Ajukan Pemeriksaan, Koreksi, atau Penghapusan Data
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl break-words">
                    Anda dapat menghubungi Pengurus Lingkungan (RT/RW) setempat, membuka halaman penghapusan akun resmi, atau menghubungi langsung Admin Pusat Homyx Warga melalui WhatsApp maupun email{' '}
                    <span className="font-mono text-xs text-slate-800 dark:text-slate-100 break-all">{adminEmail}</span>.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
                  <a
                    href="/hapus-akun"
                    onClick={(e) => handleLinkClick(e, '/hapus-akun')}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                  >
                    <UserX className="w-4 h-4 shrink-0" />
                    <span>Halaman Hapus Akun</span>
                  </a>
                  {waPrivacyDeleteUrl ? (
                    <a
                      href={waPrivacyDeleteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>WhatsApp Admin Pusat</span>
                    </a>
                  ) : (
                    <a
                      href={`mailto:${adminEmail}?subject=Permohonan%20Privasi%20atau%20Hapus%20Akun%20Homyx%20Warga`}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Mail className="w-4 h-4 shrink-0" />
                      <span>Email Admin Pusat</span>
                    </a>
                  )}
                </div>
              </div>
            </section>

            {/* Section 6: Penanganan Insiden Kebocoran Data & Pembaruan Kebijakan */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>6. Penanganan Insiden Kebocoran Data &amp; Pembaruan Kebijakan</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <ul className="list-disc pl-5 space-y-2">
                  <li>
                    <strong>Notifikasi Kegagalan Pelindungan Data:</strong> Apabila terjadi insiden keamanan yang mengakibatkan akses tidak sah atau kebocoran data pribadi, Homyx Warga wajib memberitahukan secara tertulis kepada Pengurus Lingkungan (selaku Pengendali Data), warga terdampak, dan otoritas pengawas terkait paling lambat <strong>3 x 24 jam</strong> sejak insiden terdeteksi, disertai langkah mitigasi yang dilakukan.
                  </li>
                  <li>
                    <strong>Perubahan Kebijakan Privasi:</strong> Homyx Warga dapat memperbarui Kebijakan Privasi ini sewaktu-waktu menyesuaikan perkembangan fitur atau regulasi. Setiap perubahan substansial akan diinformasikan melalui notifikasi di dalam aplikasi atau email terdaftar sebelum kebijakan baru mulai berlaku.
                  </li>
                </ul>
              </div>
            </section>
          </article>
        ) : page === 'terms' ? (
          <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-10 space-y-8 min-w-0">
            {/* Document Header */}
            <header className="border-b border-slate-200 dark:border-slate-800 pb-6 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                <Scale className="w-4 h-4 shrink-0" />
                <span>Dokumen Resmi · Ketentuan Penggunaan Layanan</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
                Syarat &amp; Ketentuan Layanan Homyx Warga
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                Dengan mendaftarkan lingkungan baru atau mengakses portal Homyx Warga sebagai pengurus, satpam, maupun warga, Anda menyatakan telah membaca, memahami, dan menyetujui seluruh ketentuan berikut.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                Terakhir diperbarui: 23 Desember 2026 · Portal Resmi:{' '}
                <span className="font-mono text-slate-700 dark:text-slate-300">https://warga.homyx.id</span> · Kontak Resmi:{' '}
                <span className="font-mono text-slate-700 dark:text-slate-300 break-all">{adminEmail}</span> · Berlaku bagi seluruh pengguna platform Homyx Warga
              </p>
            </header>

            {/* Section 1: Ketentuan Pendaftaran & Keakuratan Data */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>1. Ketentuan Pendaftaran &amp; Keakuratan Data</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Pendaftaran lingkungan baru pada Homyx Warga hanya dapat dilakukan oleh Pengurus Lingkungan yang sah (Ketua RT/RW, Sekretaris, Bendahara, atau pengelola resmi perumahan/cluster).
                </p>
                <p>
                  Pengurus Lingkungan bertanggung jawab penuh atas keabsahan, akurasi, dan persetujuan pencatatan seluruh data kependudukan warga yang dimasukkan atau diimpor ke dalam sistem—termasuk Nama Lengkap, NIK, No. KK, alamat blok rumah, serta Nomor HP/Email warga. Pengurus wajib memastikan penggunaan data tersebut sejalan dengan tata tertib lingkungan dan peraturan perlindungan data yang berlaku.
                </p>
              </div>
            </section>

            {/* Section 2: Skema Langganan & Kebijakan Tanpa Pengembalian Dana (No-Refund) */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Scale className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>2. Skema Langganan &amp; Kebijakan Tanpa Pengembalian Dana (No-Refund)</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Setiap lingkungan baru berhak memperoleh masa uji coba gratis sesuai durasi yang aktif pada sistem sebelum beralih ke paket berlangganan berbayar. Setelah masa uji coba gratis berakhir, biaya langganan (Paket Bulanan 30 hari atau Paket Tahunan 365 hari) dihitung berdasarkan <strong>jumlah Nomor Kartu Keluarga (No. KK) unik aktif</strong> yang terdaftar di perumahan tersebut—bukan berdasarkan jumlah akun individu anggota keluarga.
                </p>
                <p>
                  <strong>Pembayaran Langganan Portal Web:</strong> Pembayaran langganan pengurus melalui portal web resmi Homyx Warga (<span className="font-mono text-xs text-slate-800 dark:text-slate-100">https://warga.homyx.id</span>) dapat diproses secara otomatis menggunakan <strong>Virtual Account DOKU</strong>. Untuk transaksi Virtual Account DOKU berlaku rincian <strong>biaya admin transaksi sebesar Rp 4.500</strong> yang ditampilkan secara transparan bersama subtotal tagihan sebelum pengurus melanjutkan pembayaran.
                </p>
                <p>
                  <strong>Kebijakan Tanpa Pengembalian Dana (No-Refund):</strong> Seluruh pembayaran langganan (baik paket bulanan maupun tahunan) yang telah dikonfirmasi bersifat final dan tidak dapat dikembalikan (<em>non-refundable</em>) secara penuh maupun sebagian apabila Pengurus Lingkungan membatalkan, menghentikan penggunaan, atau menonaktifkan lingkungan sebelum masa aktif berakhir.
                </p>
              </div>
            </section>

            {/* Section 3: Masa Tenggang (Grace Period) & Penonaktifan Akun Lingkungan */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>3. Masa Tenggang (Grace Period) &amp; Penonaktifan Akun Lingkungan</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Apabila masa aktif uji coba atau masa berlangganan telah habis dan belum diperpanjang, lingkungan otomatis memasuki <strong>Masa Tenggang (Grace Period) selama 7 (tujuh) hari kalender</strong>:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Mode Baca (Read-Only) 7 Hari:</strong> Selama masa tenggang, pengurus dan warga tetap dapat masuk dan melihat data historis (daftar warga, riwayat kas, dan arsip tagihan/surat), namun fitur operasional tulis seperti <em>menerbitkan tagihan massal baru</em>, <em>mencatat/verifikasi pembayaran baru</em>, dan <em>mencetak surat pengantar</em> dibatasi sementara.
                  </li>
                  <li>
                    <strong>Penonaktifan Sementara &amp; Retensi Data 30 Hari:</strong> Jika melewati 7 hari kalender tanpa konfirmasi perpanjangan, akses operasional akun lingkungan akan dinonaktifkan sementara hingga pembayaran perpanjangan dikonfirmasi oleh Admin Pusat. Seluruh data lingkungan tetap tersimpan aman selama <strong>30 (tiga puluh) hari kalender</strong> sebelum dijadwalkan untuk penghapusan permanen dari sistem.
                  </li>
                </ul>
              </div>
            </section>

            {/* Section 4: Batasan Tanggung Jawab Keuangan Iuran */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>4. Batasan Tanggung Jawab Keuangan Iuran</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Seluruh pembayaran iuran rutin maupun sekali bayar dari warga ditransfer langsung oleh warga ke rekening bank, QRIS, atau Payment Link milik masing-masing Pengurus Lingkungan (<span className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">perumahan_id</span>).
                </p>
                <p>
                  Homyx Warga tidak menampung, menghimpun, atau mengelola dana iuran kas warga, serta hanya bertindak sebagai penyedia sistem pencatatan digital, unggah bukti bayar, dan alat verifikasi pembukuan bagi Pengurus Lingkungan. Segala sengketa mengenai nominal iuran, mutasi kas, maupun kebenaran transfer dana menjadi tanggung jawab penuh antara warga dan Pengurus Lingkungan setempat.
                </p>
              </div>
            </section>

            {/* Section 5: Keamanan Akun, Etika Penggunaan & Fitur Darurat (SOS) */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>5. Keamanan Akun, Etika Penggunaan &amp; Fitur Darurat (SOS)</span>
              </h2>
              <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Demi keamanan akun, kenyamanan, dan ketertiban bersama, seluruh pengguna wajib mematuhi ketentuan berikut:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Kerahasiaan Akun, Ganti PIN &amp; Reset PIN:</strong> Setiap pengguna bertanggung jawab penuh menjaga kerahasiaan PIN/password akunnya dan diimbau segera mengganti PIN awal melalui menu <strong>Ganti PIN</strong> di dalam aplikasi. Untuk akun berbasis Email, pemulihan PIN dilakukan secara mandiri melalui fitur <strong>Lupa PIN?</strong> ke email terdaftar. Khusus akun warga berbasis Nomor HP, apabila lupa PIN atau mengganti kontak (HP/Email), Pengurus Lingkungan yang sah berwenang melakukan <strong>Reset PIN / Pembaruan Kontak</strong> setelah memverifikasi identitas warga yang bersangkutan; tindakan reset otomatis menonaktifkan PIN lama tanpa menghapus riwayat iuran keluarga.
                  </li>
                  <li>
                    <strong>Penggunaan Fitur Darurat (SOS):</strong> Tombol DARURAT SOS hanya diperuntukkan bagi kondisi darurat nyata (keamanan/pencurian, kebakaran, medis/ambulans, atau bencana). Pengguna dilarang keras menyalahgunakan tombol SOS untuk laporan palsu, uji coba berulang yang mengganggu, atau keisengan (<em>prank</em>).
                  </li>
                  <li>
                    <strong>Larangan Penyebarluasan Data &amp; CCTV:</strong> Pengguna (warga, satpam, maupun pengurus) dilarang keras mengunduh, merekam ulang, atau menyebarluaskan siaran CCTV lingkungan maupun data pribadi warga lain (termasuk NIK, No. KK, No. HP, atau status iuran) ke media sosial atau pihak luar untuk tujuan di luar administrasi dan keamanan lingkungan resmi.
                  </li>
                </ul>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-slate-600 dark:text-slate-300 min-w-0 break-words">
                  Ada pertanyaan mengenai Syarat &amp; Ketentuan atau kerja sama lingkungan di{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-100">https://warga.homyx.id</span>? Hubungi kami di{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-100 break-all">{adminEmail}</span>.
                </p>
                {waSupportUrl && (
                  <a
                    href={waSupportUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Tanya Admin Pusat via WhatsApp</span>
                  </a>
                )}
              </div>
            </section>
          </article>
        ) : (
          <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-10 space-y-8 min-w-0">
            {/* Document Header (Google Play Account Deletion Compliance) */}
            <header className="border-b border-slate-200 dark:border-slate-800 pb-6 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-400 uppercase tracking-wider">
                <UserX className="w-4 h-4 shrink-0" />
                <span>Informasi Resmi · Kebijakan Penghapusan Akun &amp; Data Homyx Warga</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
                Permohonan Penghapusan Akun &amp; Data Pribadi — Homyx Warga
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                Halaman ini disediakan secara resmi oleh PT Homyx Digital Indonesia selaku pengembang aplikasi <strong>Homyx Warga</strong> untuk memfasilitasi warga, petugas keamanan (satpam), maupun pengurus RT/RW yang ingin menghapus akun atau data pribadi mereka sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP) dan kebijakan Keamanan Data Google Play.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                Pengembang: PT Homyx Digital Indonesia · Kontak Resmi Privasi: <span className="font-mono text-slate-700 dark:text-slate-300 break-all">{adminEmail}</span>
              </p>
            </header>

            {/* Section 1: Cara Menghapus Akun (In-App & Web) */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>1. Cara Menghapus Akun di Aplikasi Homyx Warga</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 bg-slate-50/70 dark:bg-slate-800/60 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Metode A: Langsung di Dalam Aplikasi (Instan / Terlacak)
                  </h3>
                  <ol className="list-decimal pl-5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
                    <li>Masuk (Login) ke aplikasi <strong>Homyx Warga</strong> menggunakan Akun Google atau Nomor HP &amp; PIN Anda.</li>
                    <li>Buka menu <strong>Hapus Akun</strong> di navigasi samping (desktop) atau melalui tombol <strong>Menu</strong> di pojok kiri atas (HP).</li>
                    <li>Pilih <strong>Opsi 1: Ajukan Penghapusan</strong> ke Pengurus/Admin, atau <strong>Opsi 2: Hapus Akun Permanen Sekarang</strong> untuk menghapus akun secara mandiri dan seketika.</li>
                  </ol>
                  {isLoggedInMember && onOpenInAppDelete && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={onOpenInAppDelete}
                        className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Buka Menu Hapus Akun di Aplikasi</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 bg-slate-50/70 dark:bg-slate-800/60 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Metode B: Melalui Halaman Publik Web Ini (Tanpa Login)
                  </h3>
                  <ol className="list-decimal pl-5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
                    <li>Jika Anda sudah tidak memiliki akses login atau perangkat sebelumnya, isi formulir permohonan di bagian bawah halaman ini.</li>
                    <li>Kirimkan detail akun terdaftar (Nama, No. HP / Email, dan Nama Perumahan / RT-RW) melalui WhatsApp atau Email resmi Admin Pusat.</li>
                    <li>Tim Admin Pusat akan memverifikasi kepemilikan data bersama Pengurus RT/RW setempat dan memproses penghapusan maksimal <strong>3 x 24 jam</strong> sejak permintaan diterima.</li>
                  </ol>
                </div>
              </div>
            </section>

            {/* Section 2: Jenis Data yang Dihapus vs Dipertahankan */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Database className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>2. Rincian Data yang Dihapus &amp; Retensi Audit</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-red-200 dark:border-red-900/70 rounded-xl p-4 bg-red-50/50 dark:bg-red-950/30 space-y-2">
                  <h3 className="text-sm font-semibold text-red-900 dark:text-red-300 flex items-center gap-2">
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>Data yang Dihapus Permanen</span>
                  </h3>
                  <ul className="list-disc pl-5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 space-y-1.5 leading-relaxed">
                    <li>Kredensial akun autentikasi Firebase (Email, No. HP sintetis, dan tautan Google Login).</li>
                    <li>Dokumen pemetaan tenant (<span className="font-mono text-xs">user_mappings</span>) dan profil direktori (<span className="font-mono text-xs">users</span>).</li>
                    <li>Seluruh data identitas kependudukan sensitif (<span className="font-mono text-xs">users_pii</span>): NIK, No. KK, No. HP/WhatsApp, Email, TTL, pekerjaan, serta biodata surat.</li>
                    <li>Catatan undangan akses warga (<span className="font-mono text-xs">invited_warga</span>) yang terkait dengan akun Anda.</li>
                  </ul>
                </div>

                <div className="border border-amber-200 dark:border-amber-900/70 rounded-xl p-4 bg-amber-50/50 dark:bg-amber-950/30 space-y-2">
                  <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-2">
                    <FileWarning className="w-4 h-4 shrink-0" />
                    <span>Data yang Dipertahankan Sementara (Audit)</span>
                  </h3>
                  <ul className="list-disc pl-5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 space-y-1.5 leading-relaxed">
                    <li>
                      <strong>Catatan Pembukuan Keuangan Kas &amp; Iuran:</strong> Riwayat tagihan, kuitansi lunas, dan buku kas RT/RW tetap disimpan di arsip lingkungan maksimal <strong>5 tahun</strong> untuk keperluan audit &amp; pertanggungjawaban keuangan bersama warga.
                    </li>
                    <li>
                      <strong>Log Aktivitas &amp; Surat Terbit:</strong> Riwayat nomor surat pengantar dan log audit administratif dipertahankan untuk integritas administrasi RT/RW dan tidak dapat digunakan untuk masuk kembali.
                    </li>
                  </ul>
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong>Waktu Pemrosesan:</strong> Penghapusan mandiri melalui menu di dalam aplikasi diproses <strong>seketika (instan)</strong>. Permohonan melalui formulir admin diproses maksimal <strong>3 x 24 jam</strong> sejak permintaan diterima. Untuk penutupan satu lingkungan/perumahan penuh, data cadangan lingkungan dipertahankan maksimal <strong>30 hari kalender</strong> sebelum penghapusan permanen.
                </span>
              </div>
            </section>

            {/* Section 3: Formulir Permohonan Penghapusan Akun */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Send className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>3. Formulir Permohonan Penghapusan Akun / Data</span>
              </h2>

              {submitFeedback && (
                <div
                  className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 ${
                    submitFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitFeedback.message}</span>
                </div>
              )}

              {isLoggedInMember ? (
                <form
                  onSubmit={handleLoggedInSubmit}
                  className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 sm:p-5 bg-slate-50/70 dark:bg-slate-800/50 space-y-4"
                >
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 break-words">
                    Anda sedang login sebagai{' '}
                    <strong className="break-all">{currentWarga?.nama || user?.email}</strong> (
                    {perumahan?.nama_perumahan || mapping?.perumahan_id}). Permohonan dari formulir ini akan tercatat langsung ke sistem Homyx Warga.
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Jenis Permintaan Penghapusan
                    </label>
                    <select
                      value={reqJenis}
                      onChange={(e) =>
                        setReqJenis(e.target.value as JenisPermohonanHapusAkun)
                      }
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                    >
                      <option value="hapus_akun_permanen">
                        Hapus Akun Login &amp; Seluruh Data Pribadi Permanen
                      </option>
                      <option value="hapus_data_pribadi">
                        Hapus / Bersihkan Sebagian Data Pribadi Saja
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Alasan / Catatan Tambahan (Opsional)
                    </label>
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={reqAlasan}
                      onChange={(e) => setReqAlasan(e.target.value)}
                      placeholder="Contoh: Sudah pindah domisili / ingin menghapus data pribadi dari sistem..."
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
                    {onOpenInAppDelete && (
                      <button
                        type="button"
                        onClick={onOpenInAppDelete}
                        className="min-h-[44px] sm:min-h-[36px] inline-flex items-center text-left text-xs font-semibold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                      >
                        Ingin hapus akun secara instan? Buka Menu Hapus Akun Mandiri →
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg cursor-pointer disabled:opacity-50 sm:ml-auto"
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      <span>Kirim Permohonan ke Sistem</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 sm:p-5 bg-slate-50/70 dark:bg-slate-800/50 space-y-4">
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Lengkapi data akun yang ingin dihapus di bawah ini, lalu kirimkan permohonan langsung melalui WhatsApp atau Email resmi Admin Pusat Homyx Warga. (Jika Anda masih bisa login, Anda juga dapat menghapus akun secara instan dari menu <strong>Hapus Akun</strong> di dalam aplikasi).
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Nama Lengkap Terdaftar
                      </label>
                      <input
                        type="text"
                        value={reqNama}
                        onChange={(e) => setReqNama(e.target.value)}
                        placeholder="Contoh: Budi Santoso"
                        className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Email atau Nomor HP / WhatsApp Terdaftar
                      </label>
                      <input
                        type="text"
                        value={reqKontak}
                        onChange={(e) => setReqKontak(e.target.value)}
                        placeholder="Contoh: 0812xxxx atau nama@gmail.com"
                        className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Nama Perumahan / RT-RW
                      </label>
                      <input
                        type="text"
                        value={reqPerumahan}
                        onChange={(e) => setReqPerumahan(e.target.value)}
                        placeholder="Contoh: Griya Harmoni Asri RT 04"
                        className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Jenis Permohonan
                      </label>
                      <select
                        value={reqJenis}
                        onChange={(e) =>
                          setReqJenis(e.target.value as JenisPermohonanHapusAkun)
                        }
                        className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                      >
                        <option value="hapus_akun_permanen">
                          Hapus Akun &amp; Seluruh Data Pribadi Permanen
                        </option>
                        <option value="hapus_data_pribadi">
                          Hapus Sebagian Data Pribadi Saja
                        </option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Alasan / Keterangan (Opsional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={reqAlasan}
                      onChange={(e) => setReqAlasan(e.target.value)}
                      placeholder="Contoh: Sudah pindah domisili / tidak lagi menggunakan aplikasi..."
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 pt-1">
                    {(() => {
                      const waCustomUrl = buildWhatsAppUrl(
                        billingConfig.whatsapp_admin_pusat,
                        buildStructuredDeleteText()
                      );
                      const mailtoHref = `mailto:${adminEmail}?subject=${encodeURIComponent(
                        'Permohonan Hapus Akun / Data Homyx Warga'
                      )}&body=${encodeURIComponent(buildStructuredDeleteText())}`;
                      return (
                        <>
                          {waCustomUrl && (
                            <a
                              href={waCustomUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg text-center break-words transition-colors"
                            >
                              <MessageCircle className="w-4 h-4 shrink-0" />
                              <span>Kirim via WhatsApp Admin Pusat</span>
                            </a>
                          )}
                          <a
                            href={mailtoHref}
                            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-center break-all transition-colors"
                          >
                            <Mail className="w-4 h-4 shrink-0" />
                            <span>Kirim via Email ({adminEmail})</span>
                          </a>
                        </>
                      );
                    })()}
                  </div>
                </div>
              )}
            </section>
          </article>
        )}
      </main>

      {/* Public Legal Footer */}
      <footer className="mt-auto bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-4 sm:px-8 py-7">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-slate-900 dark:text-slate-100">Homyx Warga</span>
            <span aria-hidden="true">·</span>
            <span>PSE Privat Komdigi No. <span className="font-mono">120800032157600010001</span></span>
            <span aria-hidden="true">·</span>
            <span className="break-all">{adminEmail}</span>
            <span aria-hidden="true">·</span>
            <span>© {new Date().getFullYear()} PT Homyx Digital Indonesia</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href="/privacy-policy"
              onClick={(e) => handleLinkClick(e, '/privacy-policy')}
              className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Kebijakan Privasi
            </a>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <a
              href="/terms-of-service"
              onClick={(e) => handleLinkClick(e, '/terms-of-service')}
              className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Syarat &amp; Ketentuan
            </a>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <a
              href="/hapus-akun"
              onClick={(e) => handleLinkClick(e, '/hapus-akun')}
              className="inline-flex items-center min-h-[44px] sm:min-h-[36px] py-1 font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Hapus Akun
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
