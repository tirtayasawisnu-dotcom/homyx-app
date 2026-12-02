import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { Bug, CheckCircle2, ImagePlus, Loader2, Send, Trash2 } from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import type { BugCategory, LaporanBug, UserRole } from '../types/guyub';
import { uploadToCloudinary } from '../utils/cloudinaryUploader';
import { formatDateTimeId } from '../utils/imageCompressor';

interface FormLaporanBugProps {
  userUid: string;
  userEmail?: string;
  pelaporNama: string;
  perumahanId: string;
  namaPerumahan?: string;
  noRumah?: string;
  role?: UserRole;
  onSubmitted?: () => void;
  compact?: boolean;
}

const BUG_CATEGORIES: BugCategory[] = [
  'Masalah UI / Tampilan',
  'Data Tidak Akurat',
  'Error / Bug Sistem',
  'Lainnya',
];

const HALAMAN_OPTIONS = [
  'Beranda & Lapor',
  'Data Warga / Direktori Rumah',
  'Iuran & Tunggakan',
  'Keuangan Kas',
  'Info & Pengumuman (CMS)',
  'Surat-Menyurat',
  'CCTV',
  'Pengaturan & Backup',
  'Langganan Perumahan',
  'Login / Profil Akun',
  'Lainnya',
];

export function FormLaporanBug({
  userUid,
  userEmail,
  pelaporNama,
  perumahanId,
  namaPerumahan,
  noRumah,
  role,
  onSubmitted,
  compact = false,
}: FormLaporanBugProps) {
  const [kategori, setKategori] = useState<BugCategory>('Masalah UI / Tampilan');
  const [halamanFitur, setHalamanFitur] = useState<string>('Iuran & Tunggakan');
  const [judul, setJudul] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [screenshotBase64, setScreenshotBase64] = useState<string>('');
  const [screenshotName, setScreenshotName] = useState<string>('');
  const [isUploadingScreenshot, setIsUploadingScreenshot] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [myReports, setMyReports] = useState<LaporanBug[]>([]);

  useEffect(() => {
    if (!userUid) return;
    const q = query(
      collection(db, 'laporan_bug'),
      where('pelapor_uid', '==', userUid),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<LaporanBug, 'id'>) }))
          .sort((a, b) => (b.created_at?.toMillis() ?? 0) - (a.created_at?.toMillis() ?? 0));
        setMyReports(docs);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'laporan_bug');
      }
    );
    return () => unsub();
  }, [userUid]);

  const handleScreenshotChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setIsUploadingScreenshot(true);
    try {
      const secureUrl = await uploadToCloudinary(file, 'guyubyuk/laporan_bug');
      setScreenshotBase64(secureUrl);
      setScreenshotName(file.name);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah gambar screenshot.');
    } finally {
      setIsUploadingScreenshot(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!judul.trim() || !deskripsi.trim()) {
      setErrorMsg('Judul masalah dan deskripsi wajib diisi.');
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const payload: Record<string, unknown> = {
        pelapor_uid: userUid,
        pelapor_nama: (pelaporNama || 'Warga').trim().slice(0, 120),
        perumahan_id: perumahanId || 'umum',
        kategori,
        halaman_fitur: halamanFitur,
        judul: judul.trim().slice(0, 160),
        deskripsi: deskripsi.trim().slice(0, 2000),
        status: 'baru',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };

      if (userEmail && userEmail.trim()) {
        payload.pelapor_email = userEmail.trim().slice(0, 254);
      }
      if (namaPerumahan && namaPerumahan.trim()) {
        payload.nama_perumahan = namaPerumahan.trim().slice(0, 160);
      }
      if (noRumah && noRumah.trim()) {
        payload.no_rumah = noRumah.trim().slice(0, 40);
      }
      if (role) {
        payload.role = role;
      }
      if (screenshotBase64) {
        payload.screenshot_url = screenshotBase64;
      }

      await addDoc(collection(db, 'laporan_bug'), payload);

      setJudul('');
      setDeskripsi('');
      setScreenshotBase64('');
      setScreenshotName('');
      setFeedback('Terima kasih! Laporan bug Anda berhasil dikirim dan akan segera ditinjau.');
      onSubmitted?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim laporan bug.');
      handleFirestoreError(err, OperationType.CREATE, 'laporan_bug');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={handleSubmit}
        className={
          compact
            ? 'space-y-4'
            : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4'
        }
      >
        {!compact && (
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Bug className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              <span>Laporkan Masalah UI atau Data Tidak Akurat</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Temukan tampilan terpotong, tombol tidak merespons, atau angka iuran/data yang tidak sesuai? Kirim laporan langsung ke tim pengelola.
            </p>
          </div>
        )}

        {feedback && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs sm:text-sm text-emerald-900 dark:text-emerald-100 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs sm:text-sm text-red-900 dark:text-red-100">
            {errorMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Jenis Masalah *
            </label>
            <select
              value={kategori}
              onChange={(e) => setKategori(e.target.value as BugCategory)}
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {BUG_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Halaman / Fitur Terkait *
            </label>
            <select
              value={halamanFitur}
              onChange={(e) => setHalamanFitur(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {HALAMAN_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            Judul Masalah *
          </label>
          <input
            type="text"
            required
            maxLength={160}
            value={judul}
            onChange={(e) => setJudul(e.target.value)}
            placeholder="Contoh: Status iuran bulan lalu masih tertulis menunggak padahal sudah lunas"
            className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            Deskripsi Detail *
          </label>
          <textarea
            rows={3}
            required
            maxLength={2000}
            value={deskripsi}
            onChange={(e) => setDeskripsi(e.target.value)}
            placeholder="Jelaskan langkah kejadian atau data apa yang tidak sesuai (misal: periode bulan, nominal, atau tampilan di HP/desktop)..."
            className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            Screenshot Tampilan (Opsional)
          </label>
          {!screenshotBase64 ? (
            <label className="flex items-center justify-center gap-2 min-h-[44px] px-3 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
              {isUploadingScreenshot ? (
                <Loader2 className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin" />
              ) : (
                <ImagePlus className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              )}
              <span>
                {isUploadingScreenshot
                  ? 'Mengunggah Screenshot ke Cloudinary...'
                  : 'Pilih Gambar Screenshot (Cloudinary)'}
              </span>
              <input
                type="file"
                accept="image/*"
                disabled={isUploadingScreenshot}
                onChange={(e) => void handleScreenshotChange(e)}
                className="sr-only"
              />
            </label>
          ) : (
            <div className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <img
                  src={screenshotBase64}
                  alt="Preview Screenshot"
                  className="w-10 h-10 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0"
                />
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                  {screenshotName || 'Screenshot terlampir'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setScreenshotBase64('');
                  setScreenshotName('');
                }}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded cursor-pointer shrink-0"
                title="Hapus screenshot"
                aria-label="Hapus screenshot"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 min-w-0 break-words">
            Pelapor: <span className="font-medium text-slate-700 dark:text-slate-200">{pelaporNama}</span>
            {noRumah ? ` (${noRumah})` : ''}
          </p>
          <button
            type="submit"
            disabled={isSubmitting || !judul.trim() || !deskripsi.trim()}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSubmitting ? 'Mengirim...' : 'Kirim Laporan Bug'}</span>
          </button>
        </div>
      </form>

      {myReports.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
          <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200 uppercase tracking-wide">
            Riwayat Laporan Bug Anda ({myReports.length})
          </h4>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {myReports.map((item) => (
              <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                <div className="flex flex-col min-[420px]:flex-row items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                      <span className="font-medium text-slate-700 dark:text-slate-200">{item.kategori}</span>
                      <span className="mx-1.5">·</span>
                      <span>{item.halaman_fitur}</span>
                      <span className="mx-1.5">·</span>
                      <span className="font-mono">{formatDateTimeId(item.created_at)}</span>
                    </p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 break-words">{item.judul}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 ${
                      item.status === 'selesai'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : item.status === 'ditinjau'
                        ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {item.status === 'selesai'
                      ? 'Selesai'
                      : item.status === 'ditinjau'
                      ? 'Sedang Ditinjau'
                      : 'Baru'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 break-words">{item.deskripsi}</p>
                {item.catatan_admin && (
                  <p className="text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-md p-2 text-slate-700 dark:text-slate-200 break-words">
                    <span className="font-semibold">Tanggapan Tim:</span> {item.catatan_admin}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
