import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import {
  Building2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { auth, db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  calculateSubscriptionFee,
  createDokuWargaCheckout,
  DOKU_VA_ADMIN_FEE,
  ENABLE_DOKU_WARGA_CHECKOUT,
  submitPembayaranLangganan,
} from '../services/billingService';
import { countUniqueActiveKkForPerumahan } from '../services/perumahanService';
import type {
  InvitedWarga,
  PembayaranLangganan,
  Perumahan,
  PlatformBillingConfig,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { uploadToCloudinary } from '../utils/cloudinaryUploader';
import {
  formatDateId,
  formatDateTimeId,
  formatRupiah,
} from '../utils/imageCompressor';
import { isAndroidPlayStoreCompanionMode } from '../utils/playStoreMode';
import { sanitizeSafeHttpUrl } from '../utils/urlSafety';

interface TabLanggananProps {
  perumahan: Perumahan;
  billingConfig: PlatformBillingConfig;
  wargaList: WargaDirectoryUser[];
  inviteList?: InvitedWarga[];
  piiMap?: Record<string, WargaPrivatePii>;
  currentWarga: WargaDirectoryUser | null;
  userEmail?: string;
}

export function TabLangganan({
  perumahan,
  billingConfig,
  wargaList,
  inviteList = [],
  piiMap = {},
  currentWarga,
  userEmail,
}: TabLanggananProps) {
  const isPlayStoreCompanion = useMemo(() => isAndroidPlayStoreCompanionMode(), []);
  const [paket, setPaket] = useState<'bulanan' | 'tahunan'>('bulanan');
  const [isCreatingDoku, setIsCreatingDoku] = useState(false);
  const [dokuError, setDokuError] = useState<string | null>(null);
  const [showManualFallback, setShowManualFallback] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [history, setHistory] = useState<PembayaranLangganan[]>([]);

  useEffect(() => {
    if (!proofFile) {
      setProofPreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(proofFile);
    setProofPreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [proofFile]);

  useEffect(() => {
    if (isPlayStoreCompanion) return;
    const q = query(
      collection(db, 'pembayaran_langganan'),
      where('perumahan_id', '==', perumahan.id),
      orderBy('created_at', 'desc'),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setHistory(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PembayaranLangganan, 'id'>) }))
        );
      },
      (err) => {
        // Fallback if composite index hasn't built yet
        if (err.message.includes('index')) {
          const simpleQ = query(
            collection(db, 'pembayaran_langganan'),
            where('perumahan_id', '==', perumahan.id),
            limit(20)
          );
          onSnapshot(simpleQ, (s2) => {
            setHistory(
              s2.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PembayaranLangganan, 'id'>) }))
            );
          });
          return;
        }
        handleFirestoreError(err, OperationType.LIST, 'pembayaran_langganan');
      }
    );
    return () => unsub();
  }, [perumahan.id, isPlayStoreCompanion]);

  const kkAktif = useMemo(
    () =>
      countUniqueActiveKkForPerumahan(perumahan.id, wargaList, inviteList, piiMap) || 1,
    [perumahan.id, wargaList, inviteList, piiMap]
  );

  // Defense-in-depth: keep subscription checkout hidden inside the Android Google Play companion app
  if (isPlayStoreCompanion) {
    return null;
  }

  const calc = calculateSubscriptionFee(kkAktif, paket, billingConfig);
  const totalWithDokuAdmin = calc.totalTagihan + DOKU_VA_ADMIN_FEE;

  const handleDokuCheckout = async () => {
    setIsCreatingDoku(true);
    setDokuError(null);
    setFeedback(null);
    try {
      const payerName =
        currentWarga?.nama?.trim() || auth.currentUser?.displayName?.trim() || 'Pengurus';
      const payerEmail =
        (userEmail || '').trim() ||
        (auth.currentUser?.email || '').trim() ||
        'pengurus@warga.homyx.id';

      const result = await createDokuWargaCheckout({
        perumahanId: perumahan.id,
        namaPerumahan: perumahan.nama_perumahan,
        paketDipilih: paket,
        jumlahKkAktif: calc.jumlahKk,
        payerName,
        payerEmail,
        returnOrigin: window.location.origin,
      });

      const safeUrl = sanitizeSafeHttpUrl(result.paymentUrl);
      if (!safeUrl || !safeUrl.startsWith('https://')) {
        throw new Error('Tautan pembayaran DOKU tidak valid.');
      }

      window.location.assign(safeUrl);
    } catch (err) {
      setDokuError(
        err instanceof Error
          ? err.message
          : 'Gagal memulai pembayaran Virtual Account DOKU. Silakan coba lagi.'
      );
      setIsCreatingDoku(false);
    }
  };

  const handleSubmitManual = async (e: FormEvent) => {
    e.preventDefault();
    if (!proofFile) {
      setFeedback('Unggah foto bukti transfer / QRIS terlebih dahulu.');
      return;
    }
    setIsSending(true);
    setFeedback(null);
    try {
      const secureUrl = await uploadToCloudinary(proofFile, 'guyubyuk/bukti_transfer');
      await submitPembayaranLangganan({
        perumahan_id: perumahan.id,
        nama_perumahan: perumahan.nama_perumahan,
        paket_dipilih: paket,
        jumlah_kk_aktif: calc.jumlahKk,
        tarif_per_kk: calc.tarifPerKk,
        total_tagihan: calc.totalTagihan,
        bukti_url: secureUrl,
        dibayar_oleh_nama: currentWarga?.nama || 'Pengurus',
      });
      setProofFile(null);
      setFeedback(
        'Bukti pembayaran langganan berhasil diunggah & dikirim. Masa aktif perumahan akan diperpanjang otomatis begitu diverifikasi Admin Homyx.'
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal mengirim pembayaran.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Langganan & Tagihan Perumahan Homyx</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Khusus Pengurus RT/RW. Biaya dihitung otomatis dari jumlah <span className="font-semibold text-slate-700 dark:text-slate-200">No. KK unik</span> yang memiliki minimal 1 warga aktif di perumahan ini (bukan total akun individu).
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">Status Paket Saat Ini</p>
              <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 uppercase break-words">
                {perumahan.paket_langganan} · s.d. {formatDateId(perumahan.masa_aktif_hingga)}
              </p>
            </div>
            <CreditCard className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setPaket('bulanan')}
              className={`p-4 rounded-xl border text-left cursor-pointer transition-colors ${
                paket === 'bulanan'
                  ? 'border-emerald-700 dark:border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/40'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <p className="text-xs text-slate-500 dark:text-slate-400">Paket Bulanan (30 Hari)</p>
              <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatRupiah(billingConfig.harga_per_kk_bulanan)} / KK
              </p>
            </button>
            <button
              type="button"
              onClick={() => setPaket('tahunan')}
              className={`p-4 rounded-xl border text-left cursor-pointer transition-colors ${
                paket === 'tahunan'
                  ? 'border-emerald-700 dark:border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/40'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">Paket Tahunan (365 Hari)</p>
              <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatRupiah(billingConfig.harga_per_kk_tahunan)} / KK
              </p>
            </button>
          </div>

          {/* Transparent Cost Breakdown */}
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-2.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="text-slate-600 dark:text-slate-300 min-w-0">
                <div>
                  Subtotal ({' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {calc.jumlahKk}
                  </span>{' '}
                  KK Aktif × <span className="font-mono tabular-nums">{formatRupiah(calc.tarifPerKk)}</span> )
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  1 No. KK dihitung 1 rumah tangga meskipun memiliki beberapa akun anggota keluarga aktif.
                </p>
              </div>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                {formatRupiah(calc.totalTagihan)}
              </span>
            </div>

            {ENABLE_DOKU_WARGA_CHECKOUT && (
              <>
                <div className="flex items-center justify-between gap-3 text-slate-600 dark:text-slate-300">
                  <span>Biaya Admin Virtual Account</span>
                  <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200 shrink-0">
                    {formatRupiah(DOKU_VA_ADMIN_FEE)}
                  </span>
                </div>
                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Total Bayar Virtual Account
                    </p>
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      Paket {paket === 'tahunan' ? 'Tahunan (365 Hari)' : 'Bulanan (30 Hari)'}
                    </p>
                  </div>
                  <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                    {formatRupiah(totalWithDokuAdmin)}
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Primary Payment Method: Virtual Account DOKU (Auto-Verified) */}
          {ENABLE_DOKU_WARGA_CHECKOUT && (
            <div className="p-4 sm:p-5 bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 rounded-xl space-y-3.5">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Building2 className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Virtual Account DOKU (Otomatis Terverifikasi)
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Bayar lewat Virtual Account BCA, Mandiri, BRI, BNI, BSI, Permata, atau bank lainnya. Masa aktif perumahan langsung diperpanjang otomatis tanpa perlu unggah bukti transfer.
                  </p>
                </div>
              </div>

              {dokuError && (
                <div className="p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-700 dark:text-red-300 font-medium break-words">
                  {dokuError}
                </div>
              )}

              <button
                type="button"
                disabled={isCreatingDoku}
                onClick={() => void handleDokuCheckout()}
                className="w-full min-h-[48px] py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg cursor-pointer inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
              >
                {isCreatingDoku ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Menyiapkan Virtual Account DOKU...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>
                      Bayar via Virtual Account DOKU — {formatRupiah(totalWithDokuAdmin)}
                    </span>
                  </>
                )}
              </button>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                Dikelola oleh PT Homyx Digital Indonesia melalui gerbang pembayaran resmi DOKU.
              </p>
            </div>
          )}

          {/* Secondary Fallback: Manual Transfer / QRIS Upload */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => setShowManualFallback((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 py-1 cursor-pointer"
            >
              <span>Metode Alternatif: Transfer Bank Manual / QRIS (Verifikasi Admin)</span>
              {showManualFallback ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>

            {showManualFallback && (
              <form onSubmit={handleSubmitManual} className="mt-4 space-y-4">
                <div className="space-y-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-4 text-sm">
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-200 dark:border-slate-700">
                    <span className="text-slate-600 dark:text-slate-300">Nominal Transfer Manual (Tanpa Biaya VA)</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {formatRupiah(calc.totalTagihan)}
                    </span>
                  </div>

                  {billingConfig.qris_image_url && (
                    <div className="text-center space-y-1.5">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        QRIS Resmi: {billingConfig.qris_nama_merchant || 'Homyx Perumahan'}
                      </p>
                      <img
                        src={billingConfig.qris_image_url}
                        alt="QRIS Admin Homyx"
                        referrerPolicy="no-referrer"
                        className="mx-auto max-h-48 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-1"
                      />
                    </div>
                  )}

                  {billingConfig.bank_norek && (
                    <div className="min-w-0 break-words">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Transfer Bank Admin Homyx</p>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {billingConfig.bank_nama} · <span className="font-mono break-all">{billingConfig.bank_norek}</span>
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">a.n. {billingConfig.bank_atas_nama}</p>
                    </div>
                  )}

                  {(() => {
                    const safeSubPayLink = sanitizeSafeHttpUrl(
                      paket === 'bulanan'
                        ? billingConfig.payment_link_bulanan_url
                        : billingConfig.payment_link_tahunan_url
                    );
                    if (!safeSubPayLink) return null;
                    return (
                      <a
                        href={safeSubPayLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 rounded-lg"
                      >
                        <span>Bayar via Payment Link</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    );
                  })()}
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Unggah Bukti Transfer / QRIS
                  </label>
                  <input
                    type="file"
                    accept="image/jpeg, image/png, image/webp"
                    required={!proofFile}
                    onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                    className="w-full max-w-full min-h-[44px] block text-xs sm:text-sm text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-900 dark:file:text-slate-100 hover:file:bg-slate-200 dark:hover:file:bg-slate-700"
                  />
                  {proofPreviewUrl && (
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate min-w-0">
                          Pratinjau Bukti Transfer ({proofFile?.name})
                        </span>
                        <button
                          type="button"
                          onClick={() => setProofFile(null)}
                          className="min-h-[36px] px-2 inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus Foto</span>
                        </button>
                      </div>
                      <img
                        src={proofPreviewUrl}
                        alt="Pratinjau Bukti Langganan"
                        className="max-h-44 max-w-full mx-auto rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white p-1"
                      />
                    </div>
                  )}
                </div>

                {feedback && (
                  <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium break-words">
                    {feedback}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSending || !proofFile}
                  className="w-full min-h-[44px] py-2.5 px-4 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  {isSending && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSending ? 'Mengunggah bukti...' : 'Kirim Konfirmasi Pembayaran Manual'}</span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Payment History */}
        <section className="lg:col-span-5 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Riwayat Pembayaran Langganan</h3>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Belum ada riwayat pembayaran langganan.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {history.map((h) => (
                <div key={h.id} className="py-3 first:pt-0 text-sm space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold capitalize text-slate-900 dark:text-slate-100">Paket {h.paket_dipilih}</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatRupiah(h.total_tagihan)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                    {h.jumlah_kk_aktif} KK · {formatDateTimeId(h.created_at)} ·{' '}
                    <span
                      className={`font-semibold ${
                        h.status === 'lunas'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : h.status === 'ditolak'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {h.status === 'lunas'
                        ? 'Lunas (Aktif Diperpanjang)'
                        : h.status === 'ditolak'
                        ? 'Ditolak'
                        : 'Menunggu Verifikasi'}
                    </span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
