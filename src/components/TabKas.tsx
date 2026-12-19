import { useMemo, useState, type FormEvent } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Ban, Edit3, Loader2, Lock, Plus } from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity, type AdminAuditActor } from '../services/auditService';
import { createTransaksiKas, voidTransaksiKas } from '../services/perumahanService';
import type { TransaksiKas, UserRole, WargaDirectoryUser } from '../types/guyub';
import { uploadToCloudinary } from '../utils/cloudinaryUploader';
import { formatDateTimeId, formatRupiah } from '../utils/imageCompressor';

interface TabKasProps {
  perumahanId: string;
  userUid: string;
  userEmail?: string;
  role: UserRole;
  currentWarga: WargaDirectoryUser | null;
  kasList: TransaksiKas[];
}

export function TabKas({
  perumahanId,
  userUid,
  userEmail,
  role,
  currentWarga,
  kasList,
}: TabKasProps) {
  const isPengurus =
    role === 'ketua_rt' || role === 'sekretaris' || role === 'bendahara' || role === 'pengurus';
  const isPimpinan = role === 'ketua_rt' || role === 'sekretaris' || role === 'pengurus';
  const auditActor: AdminAuditActor | undefined = isPengurus
    ? {
        uid: userUid,
        nama: currentWarga?.nama || 'Pengurus',
        email: userEmail,
        role,
      }
    : undefined;

  const [jenis, setJenis] = useState<'masuk' | 'keluar'>('keluar');
  const [kategori, setKategori] = useState('Operasional Kebersihan');
  const [keterangan, setKeterangan] = useState('');
  const [nominal, setNominal] = useState('');
  const [notaFileBase64, setNotaFileBase64] = useState<string>('');
  const [isUploadingNota, setIsUploadingNota] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [editingKas, setEditingKas] = useState<TransaksiKas | null>(null);
  const [voidTarget, setVoidTarget] = useState<TransaksiKas | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const { totalMasuk, totalKeluar, saldoAkhir } = useMemo(() => {
    let masuk = 0;
    let keluar = 0;
    for (const k of kasList) {
      if (k.status !== 'sah') continue;
      if (k.jenis === 'masuk') masuk += k.nominal;
      else keluar += k.nominal;
    }
    return {
      totalMasuk: masuk,
      totalKeluar: keluar,
      saldoAkhir: masuk - keluar,
    };
  }, [kasList]);

  // Untuk warga, hilangkan rincian transaksi pembayaran iuran per nama warga demi privasi
  // (total nominal iuran tetap terhitung penuh pada Saldo Kas Masuk di atas)
  const visibleKasList = useMemo(() => {
    if (isPengurus) return kasList;
    return kasList.filter(
      (k) =>
        k.sumber !== 'iuran_otomatis' &&
        !/^iuran\b/i.test((k.kategori || '').trim())
    );
  }, [kasList, isPengurus]);

  const canModifyKas = (k: TransaksiKas): { allowed: boolean; lockedReason?: string } => {
    if (!isPengurus || k.status !== 'sah') return { allowed: false };
    if (isPimpinan) return { allowed: true };
    if (role === 'bendahara') {
      if (!k.created_at) return { allowed: true };
      const ageHours = (Date.now() - k.created_at.toMillis()) / (1000 * 3600);
      if (ageHours >= 24) {
        return { allowed: false, lockedReason: 'Terkunci >24 jam (Butuh Ketua RT/Sekretaris)' };
      }
      return { allowed: true };
    }
    return { allowed: false };
  };

  const handleSubmitKas = async (e: FormEvent) => {
    e.preventDefault();
    const num = Number(nominal);
    if (!keterangan.trim() || !num || num <= 0) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      if (editingKas) {
        const updatePayload: Record<string, unknown> = {
          jenis,
          kategori: kategori.trim(),
          keterangan: keterangan.trim(),
          nominal: num,
          updated_at: serverTimestamp(),
        };
        if (notaFileBase64) {
          updatePayload.bukti_url = notaFileBase64;
        }
        await updateDoc(doc(db, 'perumahan', perumahanId, 'transaksi_kas', editingKas.id), updatePayload);
        await recordAdminActivity(perumahanId, auditActor, {
          kategori: 'Keuangan Kas',
          jenis_aktivitas: 'Edit Transaksi Kas',
          detail: `Mengubah transaksi kas "${editingKas.keterangan}" -> "${keterangan.trim()}" (${kategori.trim()}) nominal Rp${num.toLocaleString('id-ID')}`,
          target_info: kategori.trim(),
        });
        setEditingKas(null);
        setFeedback('Transaksi kas berhasil diperbarui.');
      } else {
        await createTransaksiKas(
          perumahanId,
          {
            jenis,
            kategori,
            keterangan,
            nominal: num,
            bukti_url: notaFileBase64 || undefined,
            created_by_uid: userUid,
            created_by_nama: currentWarga?.nama || 'Pengurus',
          },
          auditActor
        );
        setFeedback('Transaksi kas baru berhasil dicatat.');
      }
      setKeterangan('');
      setNominal('');
      setNotaFileBase64('');
    } catch (err) {
      if (editingKas) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `perumahan/${perumahanId}/transaksi_kas/${editingKas.id}`
        );
      }
      setFeedback(err instanceof Error ? err.message : 'Gagal menyimpan transaksi kas.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      await voidTransaksiKas(
        perumahanId,
        voidTarget,
        voidReason,
        currentWarga?.nama || 'Pengurus',
        role,
        auditActor
      );
      setVoidTarget(null);
      setVoidReason('');
      setFeedback('Transaksi kas dibatalkan (Void) secara transparan.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal membatalkan transaksi.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Laporan Keuangan Kas Real-Time</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          {isPengurus
            ? 'Seluruh kas masuk (otomatis dari iuran maupun manual) dan kas keluar tercatat transparan. Transaksi dibatalkan tetap tampil dengan tanda coret audit.'
            : 'Ringkasan saldo kas masuk, saldo kas keluar, dan saldo kas akhir lingkungan secara real-time. Rincian nama warga pembayar iuran tidak ditampilkan demi menjaga privasi.'}
        </p>
      </div>

      {/* Summary Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isPengurus ? 'Total Kas Masuk (Sah)' : 'Saldo Kas Masuk'}
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatRupiah(totalMasuk)}
          </p>
        </div>
        <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isPengurus ? 'Total Kas Keluar (Sah)' : 'Saldo Kas Keluar'}
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
            {formatRupiah(totalKeluar)}
          </p>
        </div>
        <div className="min-w-0 bg-slate-900 dark:bg-slate-800 dark:border dark:border-slate-700 text-white rounded-xl p-4 sm:p-5">
          <p className="text-xs text-slate-300">Saldo Kas Akhir</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums">
            {formatRupiah(saldoAkhir)}
          </p>
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-sm text-emerald-900 dark:text-emerald-100 break-words">
          {feedback}
        </div>
      )}

      {/* Entry Form for Pengurus */}
      {isPengurus && (
        <form
          onSubmit={handleSubmitKas}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {editingKas ? 'Edit Transaksi Kas' : 'Catat Kas Masuk / Keluar Manual'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              value={jenis}
              onChange={(e) => setJenis(e.target.value as 'masuk' | 'keluar')}
              className="w-full min-w-0 min-h-[44px] sm:min-h-[42px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="keluar">Kas Keluar (Pengeluaran)</option>
              <option value="masuk">Kas Masuk (Donasi / Lainnya)</option>
            </select>
            <input
              type="text"
              required
              value={kategori}
              onChange={(e) => setKategori(e.target.value)}
              placeholder="Kategori (misal: Honor Satpam)"
              className="w-full min-w-0 min-h-[44px] sm:min-h-[42px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <input
              type="number"
              required
              min={1}
              value={nominal}
              onChange={(e) => setNominal(e.target.value)}
              placeholder="Nominal (Rp)"
              className="w-full min-w-0 min-h-[44px] sm:min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <input
              type="text"
              required
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder="Keterangan transaksi..."
              className="w-full min-w-0 min-h-[44px] sm:min-h-[42px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <input
                type="file"
                id="nota-kas-input"
                accept="image/*"
                onChange={async (e) => {
                  if (e.target.files && e.target.files[0]) {
                    setIsUploadingNota(true);
                    setFeedback(null);
                    try {
                      const secureUrl = await uploadToCloudinary(
                        e.target.files[0],
                        'guyubyuk/bukti_transfer'
                      );
                      setNotaFileBase64(secureUrl);
                      setFeedback('Nota/bukti kas berhasil diunggah.');
                    } catch (err) {
                      setFeedback(err instanceof Error ? err.message : 'Gagal mengunggah nota.');
                    } finally {
                      setIsUploadingNota(false);
                    }
                  }
                }}
                className="sr-only"
              />
              <label
                htmlFor="nota-kas-input"
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                {isUploadingNota && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400" />}
                <span>
                  {isUploadingNota
                    ? 'Mengunggah Nota...'
                    : notaFileBase64
                    ? 'Ganti Foto Nota / Bukti'
                    : 'Upload Foto Nota / Bukti (Opsional)'}
                </span>
              </label>
              {notaFileBase64 && (
                <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">✓ Nota terlampir</span>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row flex-wrap justify-end gap-2">
              {editingKas && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingKas(null);
                    setKeterangan('');
                    setNominal('');
                    setNotaFileBase64('');
                  }}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Batal Edit
                </button>
              )}
              <button
                type="submit"
                disabled={isSaving}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{editingKas ? 'Simpan Perubahan' : 'Simpan Catatan Kas'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Ledger: Mobile Cards + Desktop Table */}
      {(isPengurus || visibleKasList.length > 0) ? (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {!isPengurus && (
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Rincian Pengeluaran &amp; Transaksi Kas Umum
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Total penerimaan iuran warga terakumulasi otomatis pada Saldo Kas Masuk tanpa menampilkan nama pembayar perorangan.
            </p>
          </div>
        )}
        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
          {visibleKasList.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada catatan transaksi kas.
            </div>
          ) : (
            visibleKasList.map((k) => {
              const isVoid = k.status === 'dibatalkan';
              const mod = canModifyKas(k);
              return (
                <div
                  key={k.id}
                  className={`p-4 space-y-2 ${isVoid ? 'bg-slate-50/70 dark:bg-slate-800/30' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {formatDateTimeId(k.created_at)}
                      </p>
                      <p className="text-xs mt-0.5 break-words">
                        <span
                          className={`font-semibold ${
                            isVoid
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : k.jenis === 'masuk'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {k.jenis === 'masuk' ? 'Masuk' : 'Keluar'}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500 mx-1.5">·</span>
                        <span className={isVoid ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-700 dark:text-slate-300 font-medium'}>
                          {k.kategori}
                        </span>
                      </p>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-bold text-sm whitespace-nowrap shrink-0 ${
                        isVoid
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : k.jenis === 'masuk'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {k.jenis === 'masuk' ? '+' : '-'}
                      {formatRupiah(k.nominal)}
                    </span>
                  </div>

                  <p className={`text-sm break-words ${isVoid ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'}`}>
                    {k.keterangan}
                  </p>
                  {isVoid && (
                    <p className="text-xs text-red-700 dark:text-red-400 break-words">
                      Dibatalkan oleh {k.dibatalkan_oleh} — Alasan: {k.alasan_batal}
                    </p>
                  )}

                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">Oleh: {k.created_by_nama}</span>
                    {isPengurus && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isVoid ? (
                          <span className="text-xs text-slate-400 dark:text-slate-500">Voided</span>
                        ) : mod.allowed ? (
                          <>
                            {k.sumber === 'manual' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingKas(k);
                                  setJenis(k.jenis);
                                  setKategori(k.kategori);
                                  setKeterangan(k.keterangan);
                                  setNominal(String(k.nominal));
                                }}
                                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center p-1.5 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
                                title="Edit transaksi"
                                aria-label="Edit transaksi"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setVoidTarget(k);
                                setVoidReason('');
                              }}
                              className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Batalkan</span>
                            </button>
                          </>
                        ) : mod.lockedReason ? (
                          <span
                            className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500"
                            title={mod.lockedReason}
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>&gt;24j</span>
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-semibold">Tanggal</th>
              <th className="py-3 px-4 font-semibold">Jenis & Kategori</th>
              <th className="py-3 px-4 font-semibold">Keterangan</th>
              <th className="py-3 px-4 font-semibold text-right">Nominal</th>
              <th className="py-3 px-4 font-semibold">Dicatat Oleh</th>
              {isPengurus && <th className="py-3 px-4 font-semibold text-right">Audit / Aksi</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {visibleKasList.length === 0 ? (
              <tr>
                <td colSpan={isPengurus ? 6 : 5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                  Belum ada catatan transaksi kas.
                </td>
              </tr>
            ) : (
              visibleKasList.map((k) => {
                const isVoid = k.status === 'dibatalkan';
                const mod = canModifyKas(k);
                return (
                  <tr key={k.id} className={isVoid ? 'bg-slate-50/70 dark:bg-slate-800/30' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'}>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTimeId(k.created_at)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          isVoid
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : k.jenis === 'masuk'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {k.jenis === 'masuk' ? 'Masuk' : 'Keluar'}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500 mx-1.5">·</span>
                      <span className={isVoid ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-700 dark:text-slate-300'}>
                        {k.kategori}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <p className={isVoid ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'}>
                        {k.keterangan}
                      </p>
                      {isVoid && (
                        <p className="text-xs text-red-700 dark:text-red-400 mt-0.5">
                          Dibatalkan oleh {k.dibatalkan_oleh} — Alasan: {k.alasan_batal}
                        </p>
                      )}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        isVoid
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : k.jenis === 'masuk'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {k.jenis === 'masuk' ? '+' : '-'}
                      {formatRupiah(k.nominal)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {k.created_by_nama}
                    </td>
                    {isPengurus && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isVoid ? (
                          <span className="text-xs text-slate-400 dark:text-slate-500">Voided</span>
                        ) : mod.allowed ? (
                          <div className="inline-flex items-center gap-1.5">
                            {k.sumber === 'manual' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingKas(k);
                                  setJenis(k.jenis);
                                  setKategori(k.kategori);
                                  setKeterangan(k.keterangan);
                                  setNominal(String(k.nominal));
                                }}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer"
                                title="Edit transaksi"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setVoidTarget(k);
                                setVoidReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Batalkan</span>
                            </button>
                          </div>
                        ) : mod.lockedReason ? (
                          <span
                            className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500"
                            title={mod.lockedReason}
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>&gt;24j</span>
                          </span>
                        ) : null}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        </div>
      </div>
      ) : (
        <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs text-slate-500 dark:text-slate-400">
          Seluruh pemasukan iuran warga sudah terhitung pada <strong className="text-slate-700 dark:text-slate-200">Saldo Kas Masuk</strong> di atas. Rincian transaksi pengeluaran operasional akan tampil di sini saat dicatat oleh Pengurus.
        </div>
      )}

      {/* Void Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <div className="w-full max-w-md my-auto max-h-[90dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Batalkan (Void) Catatan Kas
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 break-words">
              Catatan <span className="font-semibold text-slate-900 dark:text-slate-100">{voidTarget.keterangan}</span> senilai{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{formatRupiah(voidTarget.nominal)}</span> akan ditandai dibatalkan untuk transparansi audit.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alasan Pembatalan (Wajib)
              </label>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Contoh: Salah ketik nominal / duplikat input"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={voidReason.trim().length < 3 || isSaving}
                onClick={() => void handleConfirmVoid()}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                Konfirmasi Void
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
