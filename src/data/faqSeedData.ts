import type { FaqPanduan } from '../types/guyub';

/**
 * Normalizes any Indonesian phone string (08xxx, +628xxx, 8xxx, 628xxx) into 628xxx format.
 */
export function normalizeWaPhone628(rawPhone?: string | null): string {
  if (!rawPhone) return '';
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

/**
 * Builds a https://wa.me/... link with an automatically URL-encoded prefilled message.
 * Returns null when phone number is missing or shorter than 9 digits.
 */
export function buildWhatsAppUrl(rawPhone?: string | null, message?: string): string | null {
  const digits = normalizeWaPhone628(rawPhone);
  if (digits.length < 9) return null;
  const base = `https://wa.me/${digits}`;
  if (!message || !message.trim()) return base;
  return `${base}?text=${encodeURIComponent(message.trim())}`;
}

/**
 * Comprehensive, up-to-date FAQ seed synchronized 100% with the actual GuyubYuk codebase features.
 * Deterministic IDs allow Super Admin to safely upsert/resync without wiping custom FAQs.
 */
export const BUILTIN_FAQS: FaqPanduan[] = [
  // ======================== WARGA ========================
  {
    id: 'faq_warga_01',
    target_role: 'warga',
    kategori: 'Akses & Login Portal',
    pertanyaan: 'Bagaimana cara warga masuk ke aplikasi GuyubYuk?',
    jawaban:
      'Warga tidak perlu mendaftar mandiri. Pengurus RT/RW mendaftarkan No. HP atau Email Anda terlebih dahulu di menu Data Warga (PIN awal bawaan: 123456). Setelah didaftarkan, buka halaman depan lalu klik "Masuk ke Portal Warga": pilih tab "Nomor HP / Email & PIN" (bisa menggunakan No. HP 08xxx/628xxx atau Email Gmail/Yahoo/Outlook/kantor) atau tab "Akun Google".',
    urutan: 1,
  },
  {
    id: 'faq_warga_02',
    target_role: 'warga',
    kategori: 'Data Keluarga & No. KK',
    pertanyaan: 'Apakah suami, istri, dan anak dalam satu rumah bisa memiliki akun masing-masing?',
    jawaban:
      'Ya. GuyubYuk mendukung arsitektur dua tingkat: beberapa anggota keluarga dapat didaftarkan dengan No. HP atau Email masing-masing menggunakan No. KK yang sama. Tagihan iuran lingkungan tetap diterbitkan hanya 1 kali per No. KK setiap bulan (tidak dobel), dan semua anggota keluarga dalam No. KK yang sama dapat memantau serta mengunggah bukti bayar tagihan rumah tangga tersebut.',
    urutan: 2,
  },
  {
    id: 'faq_warga_03',
    target_role: 'warga',
    kategori: 'Pembayaran Iuran',
    pertanyaan: 'Bagaimana cara membayar iuran bulanan atau beberapa bulan sekaligus?',
    jawaban:
      'Buka tab Beranda & Lapor (tekan "Bayar Iuran Bulan Ini") atau tab Iuran (tekan "Bayar Iuran" untuk memilih pembayaran 1 bulan atau beberapa bulan sekaligus). Pindai QRIS lingkungan, transfer ke rekening RT/RW, atau gunakan Payment Link yang tersedia, lalu unggah foto bukti transfer. Foto dikompresi otomatis di browser ke Cloudinary dan status berubah menjadi "Menunggu Verifikasi" hingga disetujui Bendahara/Pengurus.',
    urutan: 3,
  },
  {
    id: 'faq_warga_04',
    target_role: 'warga',
    kategori: 'Surat-Menyurat PDF',
    pertanyaan: 'Bagaimana cara mengajukan surat pengantar RT/RW secara online?',
    jawaban:
      'Buka tab Surat-Menyurat, pilih jenis surat atau template resmi perumahan Anda, lengkapi biodata (NIK, No. KK, TTL, Agama, Pekerjaan, Keperluan), dan unggah lampiran syarat (foto JPG/PNG/WebP atau PDF). Setelah disetujui Ketua RT atau Sekretaris, nomor surat terbit otomatis dan surat siap dicetak/disimpan sebagai PDF A4 lengkap dengan kop serta stempel RT.',
    urutan: 4,
  },
  {
    id: 'faq_warga_05',
    target_role: 'warga',
    kategori: 'Info, Keluhan & Nomor Penting',
    pertanyaan: 'Di mana warga melihat pengumuman terbaru, daftar nomor penting, dan mengirim keluhan?',
    jawaban:
      'Semua tersedia di tab Beranda & Lapor. Anda dapat melihat Info & Pengumuman resmi lingkungan maupun Info Sistem Global (termasuk gambar dan pengumuman yang disematkan), mengakses Daftar Nomor Penting (tombol Telepon & WhatsApp langsung), serta mengirim Laporan Keluhan / Keamanan beserta foto. Laporan berstatus "Baru" masih bisa diedit oleh pelapor sebelum ditanggapi pengurus.',
    urutan: 5,
  },
  {
    id: 'faq_warga_06',
    target_role: 'warga',
    kategori: 'Darurat SOS & CCTV',
    pertanyaan: 'Kapan saya boleh menekan tombol merah DARURAT SOS dan bagaimana cara melihat CCTV?',
    jawaban:
      'Gunakan tombol melayang "DARURAT SOS" di pojok kanan bawah hanya untuk keadaan darurat nyata (Keamanan/Pencurian, Kebakaran, Medis/Ambulans, atau Bencana). Sinyal langsung memicu banner merah real-time bagi warga, satpam, dan pengurus dengan jeda anti-spam 10 menit per rumah. Untuk memantau kamera lingkungan publik yang aktif, buka tab CCTV.',
    urutan: 6,
  },
  {
    id: 'faq_warga_07',
    target_role: 'warga',
    kategori: 'Bantuan & Lapor Bug',
    pertanyaan: 'Bagaimana jika tampilan bermasalah atau data iuran/profil tidak sesuai?',
    jawaban:
      'Tekan tombol "Lapor Bug" di pojok kanan atas atau isi formulir laporan bug di halaman Bantuan FAQ (dapat melampirkan screenshot). Anda juga dapat langsung menekan tombol WhatsApp "Hubungi Pengurus Lingkungan" atau "Hubungi Admin Pusat Aplikasi" di bagian bawah halaman ini.',
    urutan: 7,
  },

  // ======================== SATPAM / KEAMANAN ========================
  {
    id: 'faq_satpam_01',
    target_role: 'satpam',
    kategori: 'Akses Pos Keamanan',
    pertanyaan: 'Menu apa saja yang tersedia untuk akun Satpam / Keamanan?',
    jawaban:
      'Akun dengan peran Satpam / Security mendapat akses khusus operasional gerbang: (1) Beranda & Lapor (pengumuman, nomor penting, dan menindaklanjuti laporan keamanan), (2) Direktori Rumah (cari nama penghuni & nomor rumah), (3) CCTV (termasuk kamera khusus keamanan), dan (4) Bantuan FAQ. Demi privasi, menu keuangan (Iuran, Keuangan Kas), Surat-Menyurat, serta data NIK dan No. KK disembunyikan.',
    urutan: 8,
  },
  {
    id: 'faq_satpam_02',
    target_role: 'satpam',
    kategori: 'Penanganan Darurat SOS',
    pertanyaan: 'Apa yang harus dilakukan Satpam ketika sinyal DARURAT SOS berbunyi di layar?',
    jawaban:
      'Banner merah real-time akan muncul di bagian atas seluruh layar menampilkan jenis darurat, nomor rumah, nama pelapor, dan catatan singkat. Segera klik "Tangani Sekarang" saat petugas bergerak ke lokasi agar warga mengetahui respons cepat petugas, lalu klik "Selesai" setelah situasi aman terkendali.',
    urutan: 9,
  },
  {
    id: 'faq_satpam_03',
    target_role: 'satpam',
    kategori: 'Direktori Rumah & Tamu',
    pertanyaan: 'Bagaimana cara memverifikasi alamat rumah tamu atau kurir di pos satpam?',
    jawaban:
      'Buka tab Direktori Rumah dan ketik blok/nomor rumah atau nama penghuni pada kolom pencarian. Sistem hanya menampilkan nomor rumah, nama penghuni aktif, dan perannya tanpa membuka data kependudukan pribadi (NIK/No. KK).',
    urutan: 10,
  },
  {
    id: 'faq_satpam_04',
    target_role: 'satpam',
    kategori: 'CCTV & Tindak Lanjut Laporan',
    pertanyaan: 'Apakah Satpam bisa memantau kamera khusus petugas dan menanggapi laporan warga?',
    jawaban:
      'Ya. Di tab CCTV, Satpam dapat membuka semua titik kamera aktif termasuk kamera yang ditandai khusus pengelola/keamanan. Di tab Beranda & Lapor, Satpam juga dapat mengubah status laporan warga ("Baru" -> "Diproses" -> "Selesai") dan menambahkan catatan tindak lanjut.',
    urutan: 11,
  },

  // ======================== PENGURUS RT/RW ========================
  {
    id: 'faq_pengurus_01',
    target_role: 'pengurus',
    kategori: 'Pendaftaran Lingkungan Baru',
    pertanyaan: 'Bagaimana cara mendaftarkan perumahan/RT baru dengan uji coba gratis 30 hari?',
    jawaban:
      'Di halaman depan, klik "Coba Gratis 30 Hari (Daftar Lingkungan Baru)". Pada Langkah 1 tersedia 3 metode autentikasi: (1) Akun Google, (2) Email & Password (Gmail, Yahoo, Outlook, dll.), atau (3) Nomor HP & PIN/Password (gratis tanpa SMS). Setelah mengisi data lingkungan di Langkah 2, Anda otomatis menjadi Ketua RT dengan tarif iuran awal Rp 0 dan seluruh fitur aktif selama masa uji coba.',
    urutan: 12,
  },
  {
    id: 'faq_pengurus_02',
    target_role: 'pengurus',
    kategori: 'Data Warga & Import Excel/CSV',
    pertanyaan: 'Bagaimana cara import data warga via Excel (.xlsx) atau CSV tanpa data ganda?',
    jawaban:
      'Buka tab Data Warga -> klik "Import Excel / CSV" -> unduh Template Excel (.xlsx) 8 kolom (Nama Lengkap, Blok/No. Rumah, No. KK, NIK, No. HP, Email, PIN, Peran). Sistem otomatis menjaga angka 16 digit (NIK/KK) sebagai teks, mengisi PIN kosong dengan 123456, dan mendeteksi peran otomatis (RT, Sekretaris, Bendahara, Satpam, Warga). No. HP (format 628...) dan NIK yang sudah ada ditandai "Duplikat (Dilewati)", sedangkan anggota keluarga satu rumah tetap diizinkan berbagi No. KK yang sama.',
    urutan: 13,
  },
  {
    id: 'faq_pengurus_03',
    target_role: 'pengurus',
    kategori: 'Mutasi, Jabatan & Arsip Warga',
    pertanyaan: 'Bagaimana cara ganti penghuni rumah, serah terima Ketua RT, atau memulihkan warga terhapus?',
    jawaban:
      'Di tab Data Warga: gunakan ikon "Ganti Penghuni Rumah" untuk mengarsipkan penghuni lama ke tab Alumni sambil mendaftarkan penghuni baru. Gunakan ikon "Serah Terima Jabatan" untuk memindahkan peran Ketua RT/Sekretaris/Bendahara ke pengurus baru (sistem memastikan minimal 1 Ketua RT selalu aktif). Penghapusan warga masuk ke "Arsip Terhapus" (soft-delete) dan dapat dipulihkan kapan saja.',
    urutan: 14,
  },
  {
    id: 'faq_pengurus_04',
    target_role: 'pengurus',
    kategori: 'Setting Iuran & Tagihan Per No. KK',
    pertanyaan: 'Bagaimana cara mengatur tarif iuran, menerbitkan tagihan massal, dan memverifikasi pembayaran?',
    jawaban:
      'Atur pos iuran rutin, tanggal jatuh tempo, dan rekening/QRIS/Payment Link di tab Pengaturan. Lalu buka tab Iuran dan klik "Generate Tagihan Massal 1 Bulan". Setiap tagihan memakai ID deterministik ${perumahan_id}_${no_kk}_${periode_bulan} sehingga 1 No. KK hanya menerima 1 tagihan per bulan. Pengurus dapat menerima bayar tunai langsung di matriks 12 bulan, memverifikasi bukti transfer (otomatis masuk Kas), atau melakukan Void ber-alasan.',
    urutan: 15,
  },
  {
    id: 'faq_pengurus_05',
    target_role: 'pengurus',
    kategori: 'Keuangan Kas & Audit 24 Jam',
    pertanyaan: 'Bagaimana aturan pembatalan (Void) dan penguncian 24 jam pada Keuangan Kas?',
    jawaban:
      'Verifikasi pembayaran iuran otomatis masuk ke tab Keuangan Kas sebagai pemasukan sah. Jika ada salah input, gunakan tombol "Void" dan wajib isi alasan pembatalan agar tercatat transparan. Untuk Bendahara, transaksi yang berusia lebih dari 24 jam terkunci otomatis dan hanya bisa diubah/di-void oleh Ketua RT atau Sekretaris. Semua aksi penting pengurus juga terekam di tab Log Aktivitas Admin.',
    urutan: 16,
  },
  {
    id: 'faq_pengurus_06',
    target_role: 'pengurus',
    kategori: 'Info & Pengumuman (CMS) & Surat',
    pertanyaan: 'Bagaimana mengelola Info & Pengumuman (CMS) dan Template Surat Perumahan?',
    jawaban:
      'Gunakan tab Info & Pengumuman untuk membuat artikel, agenda, tata tertib, atau banner utama perumahan (status Draft/Published, fitur Pin/Sematkan, dan upload foto ke Cloudinary). Untuk surat, masuk ke Pengaturan > 4. Surat & Stempel untuk mengunggah kop/stempel RT dan menambah Template Surat Perumahan—Anda bisa mengunggah file contoh .docx atau .pdf untuk diekstrak otomatis lalu menyisipkan variabel seperti {NAMA_WARGA}, {NIK}, {NO_KK}, dan {TANGGAL_SURAT}.',
    urutan: 17,
  },
  {
    id: 'faq_pengurus_07',
    target_role: 'pengurus',
    kategori: 'Langganan Perumahan GuyubYuk',
    pertanyaan: 'Bagaimana perhitungan biaya dan cara perpanjangan paket Langganan Perumahan GuyubYuk?',
    jawaban:
      'Buka tab Langganan. Jumlah KK aktif dihitung otomatis dari jumlah No. KK unik yang memiliki minimal 1 warga aktif di perumahan Anda (bukan total akun individu). Pilih Paket Bulanan (30 hari) atau Tahunan (365 hari), lakukan pembayaran ke QRIS/Rekening/Payment Link resmi Admin Guyub, lalu unggah bukti transfer untuk diverifikasi Super Admin.',
    urutan: 18,
  },

  // ======================== ADMIN GUYUB (SUPER ADMIN) ========================
  {
    id: 'faq_admin_01',
    target_role: 'admin_guyub',
    kategori: 'Verifikasi Langganan Atomik',
    pertanyaan: 'Apa yang terjadi setelah Super Admin menyetujui bukti bayar langganan?',
    jawaban:
      'Sistem menjalankan runTransaction Firestore di tab Verifikasi Langganan untuk menandai transaksi sebagai "lunas" sekaligus memperpanjang masa_aktif_hingga pada dokumen perumahan terkait secara atomik (+30 hari paket bulanan / +365 hari paket tahunan) dan mengaktifkan status_aktif.',
    urutan: 19,
  },
  {
    id: 'faq_admin_02',
    target_role: 'admin_guyub',
    kategori: 'Monitoring Perumahan & Tagihan',
    pertanyaan: 'Bagaimana Super Admin memantau data warga, setting iuran, dan tagihan tiap perumahan?',
    jawaban:
      'Di tab Daftar Perumahan, klik tombol "Detail Perumahan & Pengguna" pada salah satu perumahan untuk melihat jumlah pengurus aktif, warga aktif, KK aktif (No. KK unik), setting iuran & QRIS (mode baca), daftar pengguna aktif/nonaktif, hingga fitur Generate Tagihan Massal 1 Bulan deterministik per No. KK.',
    urutan: 20,
  },
  {
    id: 'faq_admin_03',
    target_role: 'admin_guyub',
    kategori: 'CMS Global, Tarif, WA Pusat & FAQ',
    pertanyaan: 'Bagaimana mengelola Konten Global (CMS), Nomor WA Admin Pusat, dan menyinkronkan FAQ?',
    jawaban:
      'Gunakan tab Konten Global (CMS) untuk menerbitkan pengumuman lintas perumahan (ALL) atau perumahan tertentu. Di tab Tarif & QRIS Perumahan, atur harga per KK, durasi trial, QRIS Perumahan (Cloudinary), dan Nomor WhatsApp Admin Pusat (format 628xxx). Di tab Kelola FAQ, gunakan tombol "Sinkronkan / Muat Ulang FAQ Terbaru" agar seluruh panduan terbaru tersimpan ke Firestore.',
    urutan: 21,
  },
];

export const PUBLIC_LANDING_FAQS: FaqPanduan[] = BUILTIN_FAQS.filter((f) =>
  ['faq_warga_01', 'faq_warga_02', 'faq_pengurus_01', 'faq_pengurus_02', 'faq_pengurus_04', 'faq_pengurus_07'].includes(
    f.id
  )
);
