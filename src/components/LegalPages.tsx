import {
  ArrowLeft,
  Building2,
  Database,
  FileCheck2,
  Lock,
  Mail,
  MessageCircle,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { buildWhatsAppUrl } from '../data/faqSeedData';
import type { PlatformBillingConfig } from '../types/guyub';

export type LegalPageType = 'privacy' | 'terms';

interface LegalPagesProps {
  page: LegalPageType;
  billingConfig: PlatformBillingConfig;
  onNavigate: (path: string) => void;
}

export function LegalPages({ page, billingConfig, onNavigate }: LegalPagesProps) {
  const waPrivacyDeleteUrl = buildWhatsAppUrl(
    billingConfig.whatsapp_admin_pusat,
    'Halo Admin Pusat GuyubYuk, saya ingin mengajukan konsultasi privasi data atau permohonan penghapusan akun/data pribadi (UU PDP No. 27 Tahun 2022).'
  );

  const waSupportUrl = buildWhatsAppUrl(
    billingConfig.whatsapp_admin_pusat,
    'Halo Admin Pusat GuyubYuk, saya ingin bertanya mengenai Syarat & Ketentuan layanan GuyubYuk.'
  );

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-emerald-700 transition-colors"
          >
            GuyubYuk
          </a>
          <span aria-hidden="true" className="hidden sm:inline text-slate-300">
            /
          </span>
          <nav aria-label="Dokumen Legal" className="hidden sm:flex items-center gap-4 text-sm">
            <a
              href="/privacy-policy"
              onClick={(e) => handleLinkClick(e, '/privacy-policy')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                page === 'privacy'
                  ? 'font-semibold text-emerald-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kebijakan Privasi
            </a>
            <a
              href="/terms-of-service"
              onClick={(e) => handleLinkClick(e, '/terms-of-service')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                page === 'terms'
                  ? 'font-semibold text-emerald-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Syarat &amp; Ketentuan
            </a>
          </nav>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Kembali ke Beranda / Login</span>
        </button>
      </header>

      {/* Mobile Document Switcher */}
      <div className="sm:hidden bg-white border-b border-slate-200 px-4 py-2.5 flex items-center gap-2">
        <a
          href="/privacy-policy"
          onClick={(e) => handleLinkClick(e, '/privacy-policy')}
          className={`flex-1 text-center py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            page === 'privacy'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          Kebijakan Privasi
        </a>
        <a
          href="/terms-of-service"
          onClick={(e) => handleLinkClick(e, '/terms-of-service')}
          className={`flex-1 text-center py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            page === 'terms'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          Syarat &amp; Ketentuan
        </a>
      </div>

      {/* Main Document Body */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-8 py-8 sm:py-12">
        {page === 'privacy' ? (
          <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-10 space-y-8">
            {/* Document Header */}
            <header className="border-b border-slate-200 pb-6 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Dokumen Resmi · Kepatuhan UU PDP No. 27 Tahun 2022</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Kebijakan Privasi GuyubYuk
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                Kebijakan ini menjelaskan bagaimana GuyubYuk mengumpulkan, menyimpan, mengisolasi, dan melindungi data pribadi warga maupun pengurus lingkungan sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP).
              </p>
              <p className="text-xs text-slate-500">
                Terakhir diperbarui: November 2026 · Berlaku untuk seluruh perumahan dan RT/RW di platform GuyubYuk
              </p>
            </header>

            {/* Section 1: Identitas & Peran Layanan */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>1. Identitas &amp; Peran Layanan</span>
              </h2>
              <div className="text-sm text-slate-700 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  <strong>GuyubYuk</strong> adalah platform sistem digital berbasis multi-tenant yang menyediakan layanan manajemen administrasi warga, pencatatan keuangan &amp; iuran lingkungan, penerbitan surat pengantar digital, serta sistem keamanan lingkungan (direktori rumah, CCTV, dan sinyal darurat SOS) bagi pengurus RT/RW dan pengelola perumahan di Indonesia.
                </p>
                <p>
                  Dalam kerangka UU PDP No. 27 Tahun 2022, Pengurus Lingkungan (Ketua RT/RW atau pengelola perumahan terdaftar) bertindak sebagai <strong>Pengendali Data Pribadi</strong> di tingkat lingkungan masing-masing, sedangkan GuyubYuk bertindak sebagai <strong>Prosesor Data Pribadi</strong> yang menyediakan infrastruktur penyimpanan dan pemrosesan aplikasi secara terisolasi.
                </p>
              </div>
            </section>

            {/* Section 2: Data yang Dikumpulkan */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Database className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>2. Data Pribadi yang Dikumpulkan &amp; Diproses</span>
              </h2>
              <p className="text-sm text-slate-700 leading-relaxed max-w-3xl">
                Sesuai prinsip pembatasan pengumpulan data, GuyubYuk hanya memproses data yang relevan untuk kebutuhan administrasi warga dan operasional lingkungan:
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    a. Identitas Kependudukan
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Nama Lengkap, Nomor Induk Kependudukan (NIK), Nomor Kartu Keluarga (No. KK), Tempat &amp; Tanggal Lahir, Jenis Kelamin, Status Perkawinan, Kewarganegaraan, Agama, Pekerjaan, serta Blok / Alamat Rumah.
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    b. Akun &amp; Kontak Komunikasi
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Nomor HP / WhatsApp aktif, alamat Email (Gmail, Yahoo, Outlook, atau email kantor), peran pengguna (Warga, Pengurus, Satpam), serta PIN / Password yang disimpan secara terenkripsi.
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    c. Transaksi Iuran &amp; Persuratan
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Riwayat tagihan dan status pelunasan iuran per No. KK, foto bukti transfer pembayaran, catatan kas RT/RW, pengajuan surat pengantar, beserta lampiran dokumen pendukung surat.
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    d. Keamanan Lingkungan &amp; Audit
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Log aktivasi sinyal darurat (SOS) beserta kategori/lokasi rumah pelapor, akses tautan CCTV lingkungan sesuai hak akses peran, serta log aktivitas administratif pengurus.
                  </p>
                </div>
              </div>
            </section>

            {/* Section 3: Tujuan Pemrosesan & Isolasi Data */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Lock className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>3. Tujuan Pemrosesan &amp; Isolasi Data (perumahan_id)</span>
              </h2>
              <div className="text-sm text-slate-700 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Seluruh data pribadi hanya digunakan untuk mendukung operasional internal lingkungan setempat — meliputi verifikasi kependudukan warga, penagihan dan pelaporan kas iuran yang transparan, pembuatan surat pengantar RT/RW, serta koordinasi keamanan lingkungan. GuyubYuk <strong>tidak pernah menjual, menyewakan, atau memperdagangkan</strong> data warga kepada pihak ketiga mana pun.
                </p>
                <p>
                  Setiap dokumen dan koleksi data diisolasi secara ketat berdasarkan kode lingkungan unik (<span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">perumahan_id</span>) dan dilengkapi aturan akses berbasis peran (<span className="font-semibold">Firestore Security Rules</span>). Akun Satpam hanya dapat melihat direktori nama dan nomor rumah tanpa akses ke data kependudukan sensitif (NIK/No. KK) maupun laporan keuangan, sedangkan warga hanya dapat mengakses profil, surat, dan tagihan No. KK miliknya sendiri.
                </p>
                <p>
                  Data terstruktur dan autentikasi dijalankan di atas infrastruktur terenkripsi <strong>Google Firebase</strong>, sedangkan berkas lampiran gambar (bukti transfer, foto laporan, dan syarat surat) disimpan aman melalui layanan <strong>Cloudinary</strong>.
                </p>
              </div>
            </section>

            {/* Section 4: Hak Warga (Subjek Data) & Permintaan Hapus Akun */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>4. Hak Warga (Subjek Data) &amp; Permintaan Hapus Akun</span>
              </h2>
              <div className="text-sm text-slate-700 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Sesuai UU PDP No. 27 Tahun 2022, setiap warga sebagai Subjek Data berhak untuk:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Memeriksa &amp; Mengakses Data:</strong> Melihat data identitas, riwayat iuran, dan riwayat surat miliknya di portal warga.
                  </li>
                  <li>
                    <strong>Memperbaiki Data:</strong> Meminta pembaruan atau koreksi apabila terdapat kesalahan penulisan NIK, No. KK, alamat blok, atau kontak melalui Pengurus Lingkungan setempat.
                  </li>
                  <li>
                    <strong>Mengajukan Penghapusan Akun &amp; Data:</strong> Meminta penonaktifan atau penghapusan permanen data pribadi apabila sudah pindah domisili atau menarik persetujuan pemrosesan data, sepanjang tidak bertentangan dengan kewajiban administrasi/audit keuangan RT/RW yang sedang berjalan.
                  </li>
                </ul>
              </div>

              {/* Action Card with WhatsApp Admin Pusat Shortcut */}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                    Ajukan Pemeriksaan, Koreksi, atau Penghapusan Data
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-xl">
                    Anda dapat menghubungi Pengurus Lingkungan (RT/RW) setempat terlebih dahulu, atau menghubungi langsung Admin Pusat GuyubYuk melalui WhatsApp maupun email{' '}
                    <span className="font-mono text-xs text-slate-800">tirtayasawisnu@gmail.com</span>.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {waPrivacyDeleteUrl ? (
                    <a
                      href={waPrivacyDeleteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>WhatsApp Admin Pusat</span>
                    </a>
                  ) : (
                    <a
                      href="mailto:tirtayasawisnu@gmail.com?subject=Permohonan%20Privasi%20atau%20Hapus%20Akun%20GuyubYuk"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Mail className="w-4 h-4 shrink-0" />
                      <span>Email Admin Pusat</span>
                    </a>
                  )}
                </div>
              </div>
            </section>
          </article>
        ) : (
          <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-10 space-y-8">
            {/* Document Header */}
            <header className="border-b border-slate-200 pb-6 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 uppercase tracking-wider">
                <Scale className="w-4 h-4 shrink-0" />
                <span>Dokumen Resmi · Ketentuan Penggunaan Layanan</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Syarat &amp; Ketentuan Layanan GuyubYuk
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                Dengan mendaftarkan lingkungan baru atau mengakses portal GuyubYuk sebagai pengurus, satpam, maupun warga, Anda menyatakan telah membaca, memahami, dan menyetujui seluruh ketentuan berikut.
              </p>
              <p className="text-xs text-slate-500">
                Terakhir diperbarui: November 2026 · Berlaku bagi seluruh pengguna platform GuyubYuk
              </p>
            </header>

            {/* Section 1: Ketentuan Pendaftaran & Keakuratan Data */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>1. Ketentuan Pendaftaran &amp; Keakuratan Data</span>
              </h2>
              <div className="text-sm text-slate-700 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Pendaftaran lingkungan baru pada GuyubYuk hanya dapat dilakukan oleh Pengurus Lingkungan yang sah (Ketua RT/RW, Sekretaris, Bendahara, atau pengelola resmi perumahan/cluster).
                </p>
                <p>
                  Pengurus Lingkungan bertanggung jawab penuh atas keabsahan, akurasi, dan persetujuan pencatatan seluruh data kependudukan warga yang dimasukkan atau diimpor ke dalam sistem—termasuk Nama Lengkap, NIK, No. KK, alamat blok rumah, serta Nomor HP/Email warga. Pengurus wajib memastikan penggunaan data tersebut sejalan dengan tata tertib lingkungan dan peraturan perlindungan data yang berlaku.
                </p>
              </div>
            </section>

            {/* Section 2: Skema Langganan & Kebijakan Tanpa Pengembalian Dana (No-Refund) */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Scale className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>2. Skema Langganan &amp; Kebijakan Tanpa Pengembalian Dana (No-Refund)</span>
              </h2>
              <div className="text-sm text-slate-700 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Setiap lingkungan baru berhak memperoleh masa uji coba gratis sesuai durasi yang aktif pada sistem sebelum beralih ke paket berlangganan berbayar. Setelah masa uji coba gratis berakhir, biaya langganan (Paket Bulanan 30 hari atau Paket Tahunan 365 hari) dihitung berdasarkan <strong>jumlah Nomor Kartu Keluarga (No. KK) unik aktif</strong> yang terdaftar di perumahan tersebut—bukan berdasarkan jumlah akun individu anggota keluarga.
                </p>
                <p>
                  <strong>Kebijakan Tanpa Pengembalian Dana (No-Refund):</strong> Seluruh pembayaran langganan (baik paket bulanan maupun tahunan) yang telah dikonfirmasi bersifat final dan tidak dapat dikembalikan (<em>non-refundable</em>) secara penuh maupun sebagian apabila Pengurus Lingkungan membatalkan, menghentikan penggunaan, atau menonaktifkan lingkungan sebelum masa aktif berakhir.
                </p>
              </div>
            </section>

            {/* Section 3: Masa Tenggang (Grace Period) & Penonaktifan Akun Lingkungan */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>3. Masa Tenggang (Grace Period) &amp; Penonaktifan Akun Lingkungan</span>
              </h2>
              <div className="text-sm text-slate-700 leading-relaxed space-y-2.5 max-w-3xl">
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
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>4. Batasan Tanggung Jawab Keuangan Iuran</span>
              </h2>
              <div className="text-sm text-slate-700 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Seluruh pembayaran iuran rutin maupun sekali bayar dari warga ditransfer langsung oleh warga ke rekening bank, QRIS, atau Payment Link milik masing-masing Pengurus Lingkungan (<span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">perumahan_id</span>).
                </p>
                <p>
                  GuyubYuk tidak menampung, menghimpun, atau mengelola dana iuran kas warga, serta hanya bertindak sebagai penyedia sistem pencatatan digital, unggah bukti bayar, dan alat verifikasi pembukuan bagi Pengurus Lingkungan. Segala sengketa mengenai nominal iuran, mutasi kas, maupun kebenaran transfer dana menjadi tanggung jawab penuh antara warga dan Pengurus Lingkungan setempat.
                </p>
              </div>
            </section>

            {/* Section 5: Etika Penggunaan & Fitur Darurat (SOS) */}
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>5. Etika Penggunaan &amp; Fitur Darurat (SOS)</span>
              </h2>
              <div className="text-sm text-slate-700 leading-relaxed space-y-2.5 max-w-3xl">
                <p>
                  Demi kenyamanan dan ketertiban bersama, seluruh pengguna wajib mematuhi etika penggunaan berikut:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Penggunaan Fitur Darurat (SOS):</strong> Tombol DARURAT SOS hanya diperuntukkan bagi kondisi darurat nyata (keamanan/pencurian, kebakaran, medis/ambulans, atau bencana). Pengguna dilarang keras menyalahgunakan tombol SOS untuk laporan palsu, uji coba berulang yang mengganggu, atau keisengan (<em>prank</em>).
                  </li>
                  <li>
                    <strong>Larangan Penyebarluasan Data &amp; CCTV:</strong> Pengguna (warga, satpam, maupun pengurus) dilarang keras mengunduh, merekam ulang, atau menyebarluaskan siaran CCTV lingkungan maupun data pribadi warga lain (termasuk NIK, No. KK, No. HP, atau status iuran) ke media sosial atau pihak luar untuk tujuan di luar administrasi dan keamanan lingkungan resmi.
                  </li>
                </ul>
              </div>

              <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-slate-600">
                  Ada pertanyaan mengenai Syarat &amp; Ketentuan atau kerja sama lingkungan? Hubungi kami di{' '}
                  <span className="font-mono text-slate-800">tirtayasawisnu@gmail.com</span>.
                </p>
                {waSupportUrl && (
                  <a
                    href={waSupportUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Tanya Admin Pusat via WhatsApp</span>
                  </a>
                )}
              </div>
            </section>
          </article>
        )}
      </main>

      {/* Public Legal Footer */}
      <footer className="mt-auto bg-white border-t border-slate-200 px-4 sm:px-8 py-7">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900">GuyubYuk</span>
            <span aria-hidden="true">·</span>
            <span>tirtayasawisnu@gmail.com</span>
            <span aria-hidden="true">·</span>
            <span>© {new Date().getFullYear()} GuyubYuk</span>
          </div>
          <div className="flex items-center gap-4">
            <a
              href="/privacy-policy"
              onClick={(e) => handleLinkClick(e, '/privacy-policy')}
              className="font-medium text-slate-600 hover:text-emerald-700 hover:underline whitespace-nowrap"
            >
              Kebijakan Privasi
            </a>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <a
              href="/terms-of-service"
              onClick={(e) => handleLinkClick(e, '/terms-of-service')}
              className="font-medium text-slate-600 hover:text-emerald-700 hover:underline whitespace-nowrap"
            >
              Syarat &amp; Ketentuan
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
