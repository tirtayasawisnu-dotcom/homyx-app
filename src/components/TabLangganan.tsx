import { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { Building2, CreditCard, Loader2, ShieldCheck } from 'lucide-react';
import { auth, db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import {
  calculateSubscriptionFee,
  createDokuWargaCheckout,
  DOKU_VA_ADMIN_FEE,
  ENABLE_DOKU_WARGA_CHECKOUT,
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
  const [history, setHistory] = useState<PembayaranLangganan[]>([]);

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

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Langganan & Tagihan Perumahan Homyx Warga</h2>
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
                  Subtotal (
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {calc.jumlahKk}
                  </span>{' '}
                  KK Aktif × <span className="font-mono tabular-nums">{formatRupiah(calc.tarifPerKk)}</span>)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  1 No. KK dihitung 1 rumah tangga meskipun memiliki beberapa akun anggota keluarga aktif.
                </p>
              </div>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                {formatRupiah(calc.totalTagihan)}
              </span>
            </div>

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
          </div>

          {/* Official Payment Method: Virtual Account DOKU (Auto-Verified) */}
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
                  Bayar melalui Virtual Account BCA, Mandiri, BRI, BNI, BSI, Permata, atau bank lainnya. Masa aktif perumahan langsung diperpanjang otomatis tanpa perlu unggah bukti transfer.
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
              disabled={isCreatingDoku || !ENABLE_DOKU_WARGA_CHECKOUT}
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
              Pembayaran diproses aman melalui gerbang pembayaran resmi DOKU dan langsung terverifikasi otomatis.
            </p>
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
