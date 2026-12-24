import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileWarning,
  Loader2,
  Send,
  ShieldAlert,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  cancelAccountDeletionRequest,
  executeSelfAccountDeletion,
  isUserGoogleProvider,
  needsRecentLoginReauth,
  submitAccountDeletionRequest,
  updateAccountDeletionStatus,
} from '../services/accountDeletionService';
import type {
  JenisPermohonanHapusAkun,
  PermohonanHapusAkun,
  Perumahan,
  StatusPermohonanHapusAkun,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { formatDateTimeId } from '../utils/imageCompressor';

interface TabHapusAkunProps {
  perumahan: Perumahan;
  role: UserRole;
  currentWarga: WargaDirectoryUser | null;
  currentPii: WargaPrivatePii | null;
  onNavigate?: (path: string) => void;
}

const STATUS_BADGE: Record<
  StatusPermohonanHapusAkun,
  { label: string; className: string }
> = {
  menunggu: {
    label: 'Menunggu Review',
    className:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  diproses: {
    label: 'Sedang Diproses',
    className:
      'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  },
  selesai: {
    label: 'Selesai Dihapus',
    className:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  ditolak: {
    label: 'Ditolak',
    className:
      'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800',
  },
  dibatalkan: {
    label: 'Dibatalkan',
    className:
      'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700',
  },
};

export function TabHapusAkun({
  perumahan,
  role,
  currentWarga,
  currentPii,
  onNavigate,
}: TabHapusAkunProps) {
  const { user } = useFirebase();
  const isPimpinan =
    role === 'ketua_rt' || role === 'sekretaris' || role === 'pengurus';

  const [jenisPermintaan, setJenisPermintaan] =
    useState<JenisPermohonanHapusAkun>('hapus_akun_permanen');
  const [alasan, setAlasan] = useState('');
  const [isSubmittingReq, setIsSubmittingReq] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [myRequests, setMyRequests] = useState<PermohonanHapusAkun[]>([]);
  const [tenantRequests, setTenantRequests] = useState<PermohonanHapusAkun[]>([]);
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  // Self-service permanent delete modal state
  const [showSelfDeleteModal, setShowSelfDeleteModal] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [selfDeleteReason, setSelfDeleteReason] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [isDeletingSelf, setIsDeletingSelf] = useState(false);
  const [selfDeleteError, setSelfDeleteError] = useState<string | null>(null);

  const isGoogle = isUserGoogleProvider(user);
  const requiresReauth = needsRecentLoginReauth(user);

  // Subscribe to own deletion requests
  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, 'permohonan_hapus_akun'),
      where('pemohon_uid', '==', user.uid),
      limit(25)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PermohonanHapusAkun, 'id'>),
          }))
          .sort((a, b) => (b.created_at?.toMillis() ?? 0) - (a.created_at?.toMillis() ?? 0));
        setMyRequests(docs);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'permohonan_hapus_akun')
    );
    return () => unsub();
  }, [user]);

  // Subscribe to tenant-wide deletion requests for Pimpinan (Ketua RT / Sekretaris / Pengurus)
  useEffect(() => {
    if (!user || !isPimpinan) {
      setTenantRequests([]);
      return;
    }
    const q = query(
      collection(db, 'permohonan_hapus_akun'),
      where('perumahan_id', '==', perumahan.id),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PermohonanHapusAkun, 'id'>),
          }))
          .sort((a, b) => (b.created_at?.toMillis() ?? 0) - (a.created_at?.toMillis() ?? 0));
        setTenantRequests(docs);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'permohonan_hapus_akun')
    );
    return () => unsub();
  }, [user, isPimpinan, perumahan.id]);

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setIsSubmittingReq(true);
    setFeedback(null);
    try {
      await submitAccountDeletionRequest({
        user,
        perumahanId: perumahan.id,
        namaPerumahan: perumahan.nama_perumahan,
        role,
        currentWarga,
        currentPii,
        jenisPermintaan,
        alasan,
      });
      setAlasan('');
      setFeedback({
        type: 'success',
        message:
          'Permohonan penghapusan akun/data berhasil dikirim ke Pengurus Lingkungan & Admin Pusat Homyx Warga. Anda dapat memantau statusnya di bawah.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal mengirim permohonan penghapusan akun.',
      });
    } finally {
      setIsSubmittingReq(false);
    }
  };

  const handleCancelRequest = async (reqId: string) => {
    setBusyReqId(reqId);
    setFeedback(null);
    try {
      await cancelAccountDeletionRequest(reqId);
      setFeedback({
        type: 'success',
        message: 'Permohonan penghapusan berhasil dibatalkan.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Gagal membatalkan permohonan.',
      });
    } finally {
      setBusyReqId(null);
    }
  };

  const handlePimpinanUpdateStatus = async (
    reqItem: PermohonanHapusAkun,
    nextStatus: 'diproses' | 'selesai' | 'ditolak'
  ) => {
    setBusyReqId(reqItem.id);
    setFeedback(null);
    try {
      const note =
        adminNotes[reqItem.id] ??
        reqItem.catatan_admin ??
        (nextStatus === 'selesai'
          ? 'Permohonan disetujui dan diproses oleh Pengurus Lingkungan.'
          : '');
      await updateAccountDeletionStatus(
        reqItem.id,
        nextStatus,
        note,
        `${currentWarga?.nama || 'Pengurus'} (${role})`
      );
      setFeedback({
        type: 'success',
        message: `Status permohonan milik ${reqItem.pemohon_nama} diperbarui menjadi "${STATUS_BADGE[nextStatus].label}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal memperbarui status permohonan.',
      });
    } finally {
      setBusyReqId(null);
    }
  };

  const handleConfirmSelfDelete = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSelfDeleteError(null);

    if (confirmPhrase.trim().toUpperCase() !== 'HAPUS AKUN') {
      setSelfDeleteError('Ketik kata konfirmasi "HAPUS AKUN" dengan tepat.');
      return;
    }

    if (!isGoogle && requiresReauth && !reauthPassword.trim()) {
      setSelfDeleteError(
        'Masukkan PIN atau Password login Anda saat ini untuk verifikasi keamanan.'
      );
      return;
    }

    setIsDeletingSelf(true);
    try {
      await executeSelfAccountDeletion({
        user,
        perumahanId: perumahan.id,
        namaPerumahan: perumahan.nama_perumahan,
        role,
        currentWarga,
        currentPii,
        alasan: selfDeleteReason,
        reauthPassword,
      });
      setShowSelfDeleteModal(false);
    } catch (err) {
      setSelfDeleteError(
        err instanceof Error ? err.message : 'Gagal menghapus akun secara permanen.'
      );
    } finally {
      setIsDeletingSelf(false);
    }
  };

  const openPublicPolicyPage = () => {
    if (onNavigate) {
      onNavigate('/hapus-akun');
    } else {
      window.history.pushState({}, '', '/hapus-akun');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <UserX className="w-5 h-5 text-red-600 dark:text-red-400" />
            <span>Privasi &amp; Penghapusan Akun</span>
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Kelola hak penghapusan akun dan data pribadi Anda di platform Homyx Warga sesuai UU PDP &amp; kebijakan Google Play.
          </p>
        </div>

        <button
          type="button"
          onClick={openPublicPolicyPage}
          className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shrink-0 cursor-pointer text-center"
        >
          <span>Halaman Publik /hapus-akun</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Transparansi Data Dihapus vs Dipertahankan */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span>Data yang Dihapus Permanen</span>
          </h3>
          <ul className="list-disc pl-5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
            <li>Kredensial masuk aplikasi (Firebase Auth Google / No. HP &amp; PIN).</li>
            <li>Pemetaan akses akun &amp; profil direktori warga lingkungan.</li>
            <li>Data identitas pribadi sensitif (NIK, No. KK, No. HP, Email, dan biodata surat).</li>
            <li>Entri daftar undangan warga pada lingkungan terkait.</li>
          </ul>
        </div>

        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileWarning className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>Data Audit yang Dipertahankan Sementara</span>
          </h3>
          <ul className="list-disc pl-5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
            <li>
              Riwayat transaksi kas, pembayaran iuran lunas, dan surat yang telah terbit dipertahankan dalam pembukuan RT/RW maksimal <strong>5 tahun</strong> untuk keperluan audit keuangan warga.
            </li>
            <li>
              Data yang dipertahankan tidak dapat lagi dipakai untuk masuk ke aplikasi.
            </li>
          </ul>
        </div>
      </div>

      {/* Main Action Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Card 1: Ajukan Permohonan ke Admin/Pengurus */}
        <form
          onSubmit={handleSubmitRequest}
          className="lg:col-span-7 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4"
        >
          <div className="space-y-1 border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Opsi 1: Ajukan Penghapusan Akun / Data ke Pengurus &amp; Admin Pusat
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Cocok jika Anda ingin pengurus RT/RW meninjau serah terima data rumah (pindah domisili) atau menghapus sebagian data pribadi terlebih dahulu. Diproses maksimal 3 x 24 jam.
            </p>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-300 space-y-0.5 break-words">
            <p>
              Akun Pemohon:{' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {currentWarga?.nama || user?.displayName || user?.email || 'Pengguna'}
              </strong>{' '}
              {currentWarga?.no_rumah ? `(Rumah ${currentWarga.no_rumah})` : ''}
            </p>
            <p>
              Lingkungan: <span className="font-medium">{perumahan.nama_perumahan}</span> ({perumahan.rt_rw})
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Jenis Permohonan
            </label>
            <select
              value={jenisPermintaan}
              onChange={(e) =>
                setJenisPermintaan(e.target.value as JenisPermohonanHapusAkun)
              }
              className="w-full min-h-[44px] px-3 py-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
            >
              <option value="hapus_akun_permanen">
                Hapus Akun Login &amp; Seluruh Data Pribadi
              </option>
              <option value="hapus_data_pribadi">
                Hapus / Bersihkan Sebagian Data Pribadi Saja (NIK / No. KK / Lampiran)
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Alasan / Keterangan Tambahan (Opsional)
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="Contoh: Sudah pindah rumah dari lingkungan ini / ingin menghapus data pribadi dari sistem..."
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmittingReq}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {isSubmittingReq ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>Kirim Permohonan Penghapusan</span>
            </button>
          </div>
        </form>

        {/* Card 2: Self-Service Instant Deletion */}
        <div className="lg:col-span-5 min-w-0 bg-red-50/60 dark:bg-red-950/30 border border-red-200 dark:border-red-900/80 rounded-xl p-4 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-red-700 dark:text-red-300 bg-red-100 dark:bg-red-950/80 border border-red-200 dark:border-red-800 rounded-md">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Zona Berbahaya · Penghapusan Instan</span>
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Opsi 2: Hapus Akun Saya Sekarang (Mandiri)
            </h3>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              Menghapus akun autentikasi, profil warga, dan seluruh data kependudukan pribadi (NIK, No. KK, No. HP, Email) Anda secara langsung dan permanen tanpa menunggu persetujuan admin.
            </p>
            <p className="text-xs text-red-800 dark:text-red-300 leading-relaxed">
              <strong>Perhatian:</strong> Tindakan ini tidak dapat dibatalkan. Setelah dihapus, Anda otomatis keluar dari aplikasi dan tidak dapat masuk kembali kecuali didaftarkan ulang oleh pengurus.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setConfirmPhrase('');
              setReauthPassword('');
              setSelfDeleteError(null);
              setShowSelfDeleteModal(true);
            }}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-xs cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Hapus Akun Permanen Sekarang</span>
          </button>
        </div>
      </div>

      {/* Riwayat Permohonan Saya */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
              Status Permohonan Penghapusan Saya ({myRequests.length})
            </h3>
          </div>
        </div>

        {myRequests.length === 0 ? (
          <p className="p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Anda belum pernah mengajukan permohonan penghapusan akun atau data.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {myRequests.map((reqItem) => {
              const badge = STATUS_BADGE[reqItem.status];
              return (
                <div
                  key={reqItem.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold border rounded-md ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 break-words">
                        {reqItem.jenis_permintaan === 'hapus_akun_permanen'
                          ? 'Hapus Akun & Data Permanen'
                          : 'Hapus Sebagian Data Pribadi'}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {formatDateTimeId(reqItem.created_at)}
                      </span>
                    </div>
                    {reqItem.alasan && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
                        Alasan: {reqItem.alasan}
                      </p>
                    )}
                    {reqItem.catatan_admin && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400 break-words">
                        Catatan Admin: {reqItem.catatan_admin}
                      </p>
                    )}
                  </div>

                  {reqItem.status === 'menunggu' && (
                    <button
                      type="button"
                      disabled={busyReqId === reqItem.id}
                      onClick={() => void handleCancelRequest(reqItem.id)}
                      className="w-full sm:w-auto px-3 py-2 min-h-[44px] sm:min-h-[36px] text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {busyReqId === reqItem.id ? 'Membatalkan...' : 'Batalkan Permohonan'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Pimpinan Section: Daftar Permohonan Warga di Perumahan Ini */}
      {isPimpinan && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
              Permohonan Penghapusan Akun Warga — {perumahan.nama_perumahan} ({tenantRequests.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Khusus Ketua RT / Sekretaris / Pengurus: tinjau permintaan warga yang ingin menghapus akun atau data. Anda juga dapat mengarsipkan/menghapus permanen data warga melalui tab Data Warga.
            </p>
          </div>

          {tenantRequests.length === 0 ? (
            <p className="p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Belum ada permohonan penghapusan akun dari warga di lingkungan ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {tenantRequests.map((reqItem) => {
                const badge = STATUS_BADGE[reqItem.status];
                return (
                  <div key={reqItem.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold border rounded-md ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {reqItem.pemohon_nama}
                          </span>
                          {reqItem.no_rumah && (
                            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                              Blok {reqItem.no_rumah}
                            </span>
                          )}
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            · {reqItem.role}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
                          {reqItem.jenis_permintaan === 'hapus_akun_permanen'
                            ? 'Permintaan: Hapus Akun & Data Permanen'
                            : 'Permintaan: Hapus Sebagian Data Pribadi'}
                          {' · '}
                          <span className="font-mono">{formatDateTimeId(reqItem.created_at)}</span>
                        </p>
                        {reqItem.alasan && (
                          <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 break-words">
                            {reqItem.alasan}
                          </p>
                        )}
                      </div>

                      {reqItem.status !== 'dibatalkan' && reqItem.tipe_proses !== 'mandiri_instan' && (
                        <div className="flex flex-col min-[420px]:flex-row flex-wrap items-stretch min-[420px]:items-center gap-2 shrink-0 w-full sm:w-auto">
                          <button
                            type="button"
                            disabled={busyReqId === reqItem.id}
                            onClick={() => void handlePimpinanUpdateStatus(reqItem, 'diproses')}
                            className="w-full min-[420px]:w-auto px-3 py-2 min-h-[44px] sm:min-h-[36px] text-xs font-semibold text-sky-800 dark:text-sky-200 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            Tandai Diproses
                          </button>
                          <button
                            type="button"
                            disabled={busyReqId === reqItem.id}
                            onClick={() => void handlePimpinanUpdateStatus(reqItem, 'selesai')}
                            className="w-full min-[420px]:w-auto px-3 py-2 min-h-[44px] sm:min-h-[36px] text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            Tandai Selesai
                          </button>
                          <button
                            type="button"
                            disabled={busyReqId === reqItem.id}
                            onClick={() => void handlePimpinanUpdateStatus(reqItem, 'ditolak')}
                            className="w-full min-[420px]:w-auto px-3 py-2 min-h-[44px] sm:min-h-[36px] text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            Tolak
                          </button>
                        </div>
                      )}
                    </div>

                    {reqItem.status !== 'dibatalkan' && reqItem.tipe_proses !== 'mandiri_instan' && (
                      <input
                        type="text"
                        value={adminNotes[reqItem.id] ?? reqItem.catatan_admin ?? ''}
                        onChange={(e) =>
                          setAdminNotes((prev) => ({
                            ...prev,
                            [reqItem.id]: e.target.value,
                          }))
                        }
                        placeholder="Catatan tindak lanjut pengurus sebelum klik Diproses / Selesai / Tolak..."
                        className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Modal Konfirmasi Penghapusan Permanen Mandiri */}
      {showSelfDeleteModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[92dvh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-red-600 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold truncate">Konfirmasi Hapus Akun Permanen</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSelfDeleteModal(false)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1 text-red-100 hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmSelfDelete} className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {selfDeleteError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-800 dark:text-red-200 break-words">
                  {selfDeleteError}
                </div>
              )}

              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/80 rounded-xl text-xs text-red-950 dark:text-red-200 space-y-1.5 leading-relaxed">
                <p>
                  Akun <strong>{currentWarga?.nama || user?.email}</strong> akan dihapus permanen beserta NIK, No. KK, No. HP, Email, dan akses login.
                </p>
                <p>
                  Catatan kas &amp; iuran yang sudah tercatat tetap disimpan untuk audit keuangan RT/RW.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Alasan Penghapusan (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={selfDeleteReason}
                  onChange={(e) => setSelfDeleteReason(e.target.value)}
                  placeholder="Contoh: Pindah rumah / tidak menggunakan aplikasi lagi"
                  className="w-full min-h-[44px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl"
                />
              </div>

              {!isGoogle && requiresReauth && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Masukkan PIN / Password Anda Saat Ini *
                  </label>
                  <input
                    type="password"
                    required
                    value={reauthPassword}
                    onChange={(e) => setReauthPassword(e.target.value)}
                    placeholder="Masukkan PIN / Password login"
                    className="w-full min-h-[44px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl"
                  />
                </div>
              )}

              {isGoogle && requiresReauth && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Saat menekan tombol konfirmasi, jendela verifikasi ulang Google akan muncul sebentar demi keamanan.
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ketik <span className="font-mono text-red-600 dark:text-red-400">HAPUS AKUN</span> untuk melanjutkan *
                </label>
                <input
                  type="text"
                  required
                  value={confirmPhrase}
                  onChange={(e) => setConfirmPhrase(e.target.value)}
                  placeholder="HAPUS AKUN"
                  className="w-full min-h-[44px] px-3 py-2 text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowSelfDeleteModal(false)}
                  className="w-full sm:w-auto px-4 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isDeletingSelf || confirmPhrase.trim().toUpperCase() !== 'HAPUS AKUN'}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {isDeletingSelf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>{isDeletingSelf ? 'Menghapus...' : 'Ya, Hapus Akun Saya'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
