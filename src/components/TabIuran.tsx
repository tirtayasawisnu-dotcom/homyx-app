import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Home,
  Loader2,
  Lock,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { type AdminAuditActor } from '../services/auditService';
import {
  recordMultiMonthCashIuranPayment,
  submitMultiMonthWargaIuranProof,
  verifyBatchWargaIuranPayments,
  voidIuranPayment,
} from '../services/perumahanService';
import type {
  PembayaranIuran,
  Perumahan,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { uploadToCloudinary } from '../utils/cloudinaryUploader';
import {
  exportToCsv,
  formatDateTimeId,
  formatRupiah,
  NAMA_BULAN_ID,
} from '../utils/imageCompressor';

interface TabIuranProps {
  perumahan: Perumahan;
  userUid: string;
  userEmail?: string;
  role: UserRole;
  currentWarga: WargaDirectoryUser | null;
  currentPii?: WargaPrivatePii | null;
  piiMap?: Record<string, WargaPrivatePii>;
  wargaList: WargaDirectoryUser[];
  iuranList: PembayaranIuran[];
}

export interface PeriodOption {
  key: string;
  bulan: number;
  tahun: number;
  label: string;
  shortLabel: string;
  category: 'tunggakan' | 'berjalan' | 'dimuka';
}

interface PendingBundle {
  bundleId: string;
  nama_warga: string;
  no_rumah: string;
  no_kk: string;
  tipe: 'rutin' | 'sekali_bayar';
  payments: PembayaranIuran[];
  totalNominal: number;
  bukti_url?: string;
  created_at: PembayaranIuran['created_at'];
}

export function TabIuran({
  perumahan,
  userUid,
  userEmail,
  role,
  currentWarga,
  currentPii,
  piiMap = {},
  wargaList,
  iuranList,
}: TabIuranProps) {
  const isWarga = role === 'warga';
  const isPengurus =
    role === 'ketua_rt' || role === 'sekretaris' || role === 'bendahara' || role === 'pengurus';
  const auditActor: AdminAuditActor | undefined = isPengurus
    ? {
        uid: userUid,
        nama: currentWarga?.nama || 'Pengurus',
        email: userEmail,
        role,
      }
    : undefined;

  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [viewMode, setViewMode] = useState<'bulanan' | 'matriks'>('bulanan');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'semua' | 'lunas' | 'belum' | 'menunggu'>('semua');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Void Modal (Pengurus)
  const [voidTarget, setVoidTarget] = useState<PembayaranIuran | null>(null);
  const [voidReason, setVoidReason] = useState('');

  // Warga Self-Service Multi-Month FIFO Payment Modal
  const [showWargaPayModal, setShowWargaPayModal] = useState(false);
  const [wargaSelectedCount, setWargaSelectedCount] = useState(1);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [isUploadingPay, setIsUploadingPay] = useState(false);
  const [payMsg, setPayMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!proofFile) {
      setProofPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(proofFile);
    setProofPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [proofFile]);

  // Pengurus + Kasir (Multi-Month FIFO Cash Payment Modal)
  const [showKasirModal, setShowKasirModal] = useState(false);
  const [kasirTargetUid, setKasirTargetUid] = useState<string>('');
  const [kasirSelectedCount, setKasirSelectedCount] = useState(1);
  const [isSavingKasir, setIsSavingKasir] = useState(false);
  const [kasirMsg, setKasirMsg] = useState<string | null>(null);

  const tarifBulanan = perumahan.total_iuran_rutin || 20000;

  // Resolve current resident's No. KK (falling back to no_rumah if no_kk wasn't filled separately)
  const currentUserNoKk = useMemo(() => {
    return (currentPii?.no_kk || currentWarga?.no_kk || currentWarga?.no_rumah || '').trim();
  }, [currentPii, currentWarga]);

  const getResidentNoKk = (w: WargaDirectoryUser): string => {
    const piiNoKk = piiMap[w.uid]?.no_kk;
    return (w.no_kk || piiNoKk || w.no_rumah || '').trim();
  };

  // Strict RBAC: If role === 'warga', only include household members with matching no_kk
  const activeResidents = useMemo(() => {
    const list = wargaList
      .filter((w) => !w.is_deleted && w.status_hunian === 'aktif')
      .filter((w) => {
        if (isWarga) {
          const wNoKk = getResidentNoKk(w);
          return Boolean(currentUserNoKk && wNoKk === currentUserNoKk);
        }
        return true;
      })
      .sort((a, b) => a.no_rumah.localeCompare(b.no_rumah));

    if (isWarga && list.length === 0 && currentWarga) {
      return [currentWarga];
    }
    return list;
  }, [wargaList, isWarga, currentUserNoKk, currentWarga, piiMap]);

  // Strict RBAC on iuranList: If role === 'warga', only show payment records with matching no_kk
  const scopedIuranList = useMemo(() => {
    if (!isWarga) return iuranList;
    return iuranList.filter((p) => {
      const pNoKk = (p.no_kk || p.no_rumah || '').trim();
      return Boolean(currentUserNoKk && pNoKk === currentUserNoKk);
    });
  }, [iuranList, isWarga, currentUserNoKk]);

  const getPaymentForResidentMonth = (w: WargaDirectoryUser, month: number, year: number) => {
    const targetNoKk = getResidentNoKk(w);
    return scopedIuranList.find((p) => {
      if (
        p.tipe !== 'rutin' ||
        p.periode_bulan !== month ||
        p.periode_tahun !== year ||
        p.status === 'dibatalkan' ||
        p.status === 'ditolak'
      ) {
        return false;
      }
      const pNoKk = (p.no_kk || p.no_rumah || '').trim();
      if (targetNoKk && pNoKk === targetNoKk) return true;
      if (isWarga) return false;
      return p.uid_warga === w.uid || p.no_rumah === w.no_rumah;
    });
  };

  /**
   * Computes unpaid past arrears (tunggakan), current month status, and FIFO payable options
   * for any given resident household (`no_kk`).
   * Scans from January of the current year (or `bulan_masuk` if later in the current year)
   * up to the month before `currentMonth`.
   */
  const getHouseholdArrearsAndOptions = (w: WargaDirectoryUser) => {
    let startYear = currentYear;
    let startMonth = 1;

    if (w.bulan_masuk && /^\d{4}-\d{2}$/.test(w.bulan_masuk)) {
      const [yStr, mStr] = w.bulan_masuk.split('-');
      const bmYear = Number(yStr);
      const bmMonth = Number(mStr);
      if (bmYear === currentYear && bmMonth >= 1 && bmMonth <= 12) {
        startMonth = bmMonth;
      } else if (bmYear > currentYear) {
        startYear = bmYear;
        startMonth = bmMonth;
      }
    }

    const tunggakanList: PeriodOption[] = [];
    const fifoOptions: PeriodOption[] = [];

    // 1. Scan past months in current year up to (currentMonth - 1)
    if (startYear <= currentYear) {
      for (let m = startMonth; m < currentMonth; m++) {
        const pay = getPaymentForResidentMonth(w, m, currentYear);
        if (!pay) {
          const item: PeriodOption = {
            key: `${currentYear}-${String(m).padStart(2, '0')}`,
            bulan: m,
            tahun: currentYear,
            label: `${NAMA_BULAN_ID[m - 1]} ${currentYear}`,
            shortLabel: `${NAMA_BULAN_ID[m - 1].slice(0, 3)} ${currentYear}`,
            category: 'tunggakan',
          };
          tunggakanList.push(item);
          fifoOptions.push(item);
        }
      }
    }

    // 2. Check current month
    const currentPay = getPaymentForResidentMonth(w, currentMonth, currentYear);
    const isCurrentUnpaid = !currentPay;
    if (isCurrentUnpaid) {
      fifoOptions.push({
        key: `${currentYear}-${String(currentMonth).padStart(2, '0')}`,
        bulan: currentMonth,
        tahun: currentYear,
        label: `${NAMA_BULAN_ID[currentMonth - 1]} ${currentYear}`,
        shortLabel: `${NAMA_BULAN_ID[currentMonth - 1].slice(0, 3)} ${currentYear}`,
        category: 'berjalan',
      });
    }

    // 3. Add up to 3 upcoming advance months (opsi bayar di muka) that are not yet paid
    let advMonth = currentMonth;
    let advYear = currentYear;
    for (let i = 0; i < 3; i++) {
      advMonth += 1;
      if (advMonth > 12) {
        advMonth = 1;
        advYear += 1;
      }
      const advPay = getPaymentForResidentMonth(w, advMonth, advYear);
      if (!advPay) {
        fifoOptions.push({
          key: `${advYear}-${String(advMonth).padStart(2, '0')}`,
          bulan: advMonth,
          tahun: advYear,
          label: `${NAMA_BULAN_ID[advMonth - 1]} ${advYear}`,
          shortLabel: `${NAMA_BULAN_ID[advMonth - 1].slice(0, 3)} ${advYear}`,
          category: 'dimuka',
        });
      }
    }

    const totalTunggakan = tunggakanList.length * tarifBulanan;
    const tagihanBulanBerjalan = isCurrentUnpaid ? tarifBulanan : 0;
    const totalKewajibanSaatIni = totalTunggakan + tagihanBulanBerjalan;
    const defaultRequiredCount = Math.max(
      1,
      tunggakanList.length + (isCurrentUnpaid ? 1 : 0)
    );

    return {
      tunggakanList,
      fifoOptions,
      totalTunggakan,
      tagihanBulanBerjalan,
      totalKewajibanSaatIni,
      isCurrentUnpaid,
      defaultRequiredCount: Math.min(defaultRequiredCount, fifoOptions.length),
      startMonthInCurrentYear: startYear <= currentYear ? startMonth : 13,
    };
  };

  // Arrears map by resident uid
  const residentArrearsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getHouseholdArrearsAndOptions>>();
    for (const w of activeResidents) {
      map.set(w.uid, getHouseholdArrearsAndOptions(w));
    }
    return map;
  }, [activeResidents, scopedIuranList, tarifBulanan, currentMonth, currentYear]);

  // Current logged-in Warga household summary
  const currentWargaTarget = useMemo(() => {
    if (currentWarga) return currentWarga;
    return activeResidents[0] || null;
  }, [currentWarga, activeResidents]);

  const wargaArrearsInfo = useMemo(() => {
    if (!currentWargaTarget) return null;
    return (
      residentArrearsMap.get(currentWargaTarget.uid) ||
      getHouseholdArrearsAndOptions(currentWargaTarget)
    );
  }, [currentWargaTarget, residentArrearsMap]);

  // Group pending proofs by batch_id (or bukti_url + uid_warga fallback) for 1-click multi-month verification
  const pendingBundles = useMemo<PendingBundle[]>(() => {
    const pending = scopedIuranList.filter((p) => p.status === 'menunggu_verifikasi');
    const groups = new Map<string, PembayaranIuran[]>();

    for (const p of pending) {
      const key =
        p.batch_id ||
        (p.bukti_url ? `proof_${p.uid_warga || p.no_rumah}_${p.bukti_url.slice(-32)}` : p.id);
      const arr = groups.get(key) || [];
      arr.push(p);
      groups.set(key, arr);
    }

    const bundles: PendingBundle[] = [];
    groups.forEach((items, bundleId) => {
      const sorted = [...items].sort((a, b) => {
        if (a.periode_tahun !== b.periode_tahun) return a.periode_tahun - b.periode_tahun;
        return a.periode_bulan - b.periode_bulan;
      });
      const first = sorted[0];
      const totalNominal = sorted.reduce((sum, item) => sum + Number(item.nominal || 0), 0);
      bundles.push({
        bundleId,
        nama_warga: first.nama_warga,
        no_rumah: first.no_rumah,
        no_kk: first.no_kk || first.no_rumah,
        tipe: first.tipe,
        payments: sorted,
        totalNominal,
        bukti_url: first.bukti_url,
        created_at: first.created_at,
      });
    });

    return bundles;
  }, [scopedIuranList]);

  const filteredResidents = useMemo(() => {
    if (isWarga) {
      return activeResidents;
    }
    const q = search.trim().toLowerCase();
    return activeResidents.filter((w) => {
      const wNoKk = getResidentNoKk(w);
      if (q && !`${w.nama} ${w.no_rumah} ${wNoKk}`.toLowerCase().includes(q)) return false;
      if (viewMode === 'bulanan' && statusFilter !== 'semua') {
        const pay = getPaymentForResidentMonth(w, selectedMonth, selectedYear);
        if (statusFilter === 'lunas' && pay?.status !== 'lunas') return false;
        if (statusFilter === 'menunggu' && pay?.status !== 'menunggu_verifikasi') return false;
        if (statusFilter === 'belum' && pay) return false;
      }
      return true;
    });
  }, [
    activeResidents,
    isWarga,
    search,
    viewMode,
    statusFilter,
    selectedMonth,
    selectedYear,
    scopedIuranList,
    piiMap,
  ]);

  // Open Warga multi-month modal and pre-select all overdue + current month (FIFO)
  const openWargaMultiMonthModal = (minMonthToInclude?: number, minYearToInclude?: number) => {
    if (!wargaArrearsInfo) return;
    let count = wargaArrearsInfo.defaultRequiredCount;
    if (minMonthToInclude && minYearToInclude) {
      const idx = wargaArrearsInfo.fifoOptions.findIndex(
        (o) => o.bulan === minMonthToInclude && o.tahun === minYearToInclude
      );
      if (idx >= 0) {
        count = Math.max(count, idx + 1);
      }
    }
    setWargaSelectedCount(Math.max(1, count));
    setProofFile(null);
    setPayMsg(null);
    setShowWargaPayModal(true);
  };

  // Open Pengurus + Kasir modal for a specific resident or first resident
  const openKasirModalForResident = (w?: WargaDirectoryUser) => {
    const target = w || activeResidents[0];
    if (!target) return;
    const info = residentArrearsMap.get(target.uid) || getHouseholdArrearsAndOptions(target);
    setKasirTargetUid(target.uid);
    setKasirSelectedCount(Math.max(1, info.defaultRequiredCount));
    setKasirMsg(null);
    setShowKasirModal(true);
  };

  const kasirResident = useMemo(
    () => activeResidents.find((w) => w.uid === kasirTargetUid) || activeResidents[0] || null,
    [activeResidents, kasirTargetUid]
  );

  const kasirArrearsInfo = useMemo(() => {
    if (!kasirResident) return null;
    return (
      residentArrearsMap.get(kasirResident.uid) || getHouseholdArrearsAndOptions(kasirResident)
    );
  }, [kasirResident, residentArrearsMap]);

  useEffect(() => {
    if (kasirArrearsInfo) {
      setKasirSelectedCount(Math.max(1, kasirArrearsInfo.defaultRequiredCount));
    }
  }, [kasirTargetUid]);

  // FIFO checkbox toggle handler: clicking index `idx` selects prefix `0..idx` (or unchecks from `idx` onward)
  const handleFifoToggle = (
    idx: number,
    currentCount: number,
    setCount: (val: number) => void
  ) => {
    const isChecked = idx < currentCount;
    if (!isChecked) {
      // Only allow checking if all previous months are already checked (idx === currentCount) or auto-select prefix
      setCount(idx + 1);
    } else {
      // Unchecking a month also unchecks all newer months after it; keep at least 1 month selected
      setCount(Math.max(1, idx));
    }
  };

  const handleUploadWargaMultiMonthProof = async (e: FormEvent) => {
    e.preventDefault();
    if (!wargaArrearsInfo || !currentWargaTarget) return;
    const selectedPeriods = wargaArrearsInfo.fifoOptions.slice(0, wargaSelectedCount);
    if (selectedPeriods.length === 0) {
      setPayMsg('Tidak ada periode bulan yang dipilih.');
      return;
    }
    if (!proofFile) {
      setPayMsg('Pilih foto bukti transfer / QRIS terlebih dahulu.');
      return;
    }

    setIsUploadingPay(true);
    setPayMsg(null);
    try {
      const secureUrl = await uploadToCloudinary(proofFile, 'guyubyuk/bukti_transfer');
      await submitMultiMonthWargaIuranProof(perumahan.id, {
        uid_warga: userUid,
        nama_warga: currentWargaTarget.nama || 'Warga',
        no_rumah: currentWargaTarget.no_rumah || '-',
        no_kk: currentUserNoKk,
        periodes: selectedPeriods.map((p) => ({ bulan: p.bulan, tahun: p.tahun })),
        nominalPerBulan: tarifBulanan,
        bukti_url: secureUrl,
      });
      setPayMsg(
        `Bukti pembayaran ${selectedPeriods.length} bulan (${formatRupiah(
          selectedPeriods.length * tarifBulanan
        )}) berhasil diunggah ke Cloudinary & dikirim. Menunggu verifikasi Bendahara/Pengurus.`
      );
      setProofFile(null);
      window.setTimeout(() => {
        setShowWargaPayModal(false);
        setPayMsg(null);
      }, 1400);
    } catch (err) {
      setPayMsg(err instanceof Error ? err.message : 'Gagal mengunggah bukti pembayaran.');
    } finally {
      setIsUploadingPay(false);
    }
  };

  const handleSaveKasirMultiMonth = async (e: FormEvent) => {
    e.preventDefault();
    if (!kasirResident || !kasirArrearsInfo) return;
    const selectedPeriods = kasirArrearsInfo.fifoOptions.slice(0, kasirSelectedCount);
    if (selectedPeriods.length === 0) {
      setKasirMsg('Tidak ada periode bulan yang belum dibayar untuk warga ini.');
      return;
    }

    setIsSavingKasir(true);
    setKasirMsg(null);
    setFeedback(null);
    try {
      await recordMultiMonthCashIuranPayment(
        perumahan.id,
        {
          uid_warga: kasirResident.uid,
          nama_warga: kasirResident.nama,
          no_rumah: kasirResident.no_rumah,
          no_kk: getResidentNoKk(kasirResident),
          periodes: selectedPeriods.map((p) => ({ bulan: p.bulan, tahun: p.tahun })),
          nominalPerBulan: tarifBulanan,
          kasir_uid: userUid,
          kasir_nama: currentWarga?.nama || 'Bendahara',
        },
        auditActor
      );
      setShowKasirModal(false);
      setFeedback(
        `Pembayaran tunai ${kasirResident.nama} (${kasirResident.no_rumah}) untuk ${
          selectedPeriods.length
        } bulan (${selectedPeriods.map((p) => p.shortLabel).join(', ')}) sebesar ${formatRupiah(
          selectedPeriods.length * tarifBulanan
        )} berhasil dicatat LUNAS & masuk Keuangan Kas.`
      );
    } catch (err) {
      setKasirMsg(err instanceof Error ? err.message : 'Gagal mencatat pembayaran tunai.');
    } finally {
      setIsSavingKasir(false);
    }
  };

  const handleVerifyBundle = async (bundle: PendingBundle, decision: 'lunas' | 'ditolak') => {
    setBusyId(bundle.bundleId);
    setFeedback(null);
    try {
      await verifyBatchWargaIuranPayments(
        perumahan.id,
        bundle.payments,
        decision,
        userUid,
        currentWarga?.nama || 'Pengurus',
        auditActor
      );
      const monthsText = bundle.payments
        .map((p) => `${NAMA_BULAN_ID[p.periode_bulan - 1].slice(0, 3)} ${p.periode_tahun}`)
        .join(', ');
      setFeedback(
        decision === 'lunas'
          ? `Pembayaran ${bundle.nama_warga} (${bundle.no_rumah}) untuk ${bundle.payments.length} bulan (${monthsText}) disetujui LUNAS & masuk Keuangan Kas.`
          : `Pembayaran ${bundle.nama_warga} (${bundle.no_rumah}) ditolak.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal memverifikasi pembayaran.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setBusyId(voidTarget.id);
    setFeedback(null);
    try {
      await voidIuranPayment(
        perumahan.id,
        voidTarget,
        voidReason,
        currentWarga?.nama || 'Pengurus',
        auditActor
      );
      setVoidTarget(null);
      setVoidReason('');
      setFeedback('Pembayaran dibatalkan (Void) & saldo kas otomatis disesuaikan.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal membatalkan pembayaran.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = () => {
    exportToCsv(
      `laporan_iuran_${perumahan.id}_${selectedYear}_${selectedMonth}.csv`,
      [
        'No Rumah',
        'No KK',
        'Nama Warga',
        'Tunggakan (Bulan)',
        'Total Tunggakan',
        'Bulan Laporan',
        'Tahun',
        'Status Bulan Ini',
        'Nominal',
        'Metode',
      ],
      filteredResidents.map((w) => {
        const pay = getPaymentForResidentMonth(w, selectedMonth, selectedYear);
        const arr = residentArrearsMap.get(w.uid);
        return [
          w.no_rumah,
          getResidentNoKk(w),
          w.nama,
          arr?.tunggakanList.length || 0,
          arr?.totalTunggakan || 0,
          NAMA_BULAN_ID[selectedMonth - 1],
          selectedYear,
          pay ? pay.status : 'belum_bayar',
          pay ? pay.nominal : 0,
          pay ? pay.metode : '-',
        ];
      })
    );
  };

  const formatBundlePeriodSummary = (payments: PembayaranIuran[]) => {
    if (payments.length === 0) return '-';
    if (payments.length === 1) {
      const p = payments[0];
      return `1 Bulan (${NAMA_BULAN_ID[p.periode_bulan - 1]} ${p.periode_tahun})`;
    }
    const years = Array.from(new Set(payments.map((p) => p.periode_tahun)));
    if (years.length === 1) {
      const mNames = payments.map((p) => NAMA_BULAN_ID[p.periode_bulan - 1].slice(0, 4)).join(', ');
      return `${payments.length} Bulan (${mNames} ${years[0]})`;
    }
    const fullNames = payments
      .map((p) => `${NAMA_BULAN_ID[p.periode_bulan - 1].slice(0, 3)} ${p.periode_tahun}`)
      .join(', ');
    return `${payments.length} Bulan (${fullNames})`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            {isWarga ? 'Iuran & Riwayat Rumah Tangga Saya' : 'Laporan Iuran Bulanan & Tahunan'}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Tarif rutin saat ini:{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {formatRupiah(tarifBulanan)}
            </span>{' '}
            per bulan
            {isWarga && currentWargaTarget && (
              <>
                <span aria-hidden="true" className="mx-2">·</span>
                <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                  <Home className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Rumah {currentWargaTarget.no_rumah}</span>
                  {currentUserNoKk && (
                    <span className="font-mono text-xs text-slate-500">
                      (No. KK: {currentUserNoKk})
                    </span>
                  )}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('bulanan')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'bulanan' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {isWarga ? 'Status Bulanan' : 'Bulanan (+ Kasir)'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('matriks')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'matriks' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Matriks 12 Bulan
            </button>
          </div>

          {isPengurus && (
            <button
              type="button"
              onClick={() => openKasirModalForResident()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Kasir (Multi-Bulan)</span>
            </button>
          )}

          {!isWarga && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* Arrears Warning Banner & Obligation Summary for Role Warga */}
      {isWarga && wargaArrearsInfo && wargaArrearsInfo.tunggakanList.length > 0 && (
        <section className="bg-amber-50 border border-amber-300 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1 text-sm text-amber-950">
              <p className="font-semibold">
                Perhatian: Rumah Anda memiliki tunggakan {wargaArrearsInfo.tunggakanList.length}{' '}
                bulan (
                {wargaArrearsInfo.tunggakanList
                  .map((t) => NAMA_BULAN_ID[t.bulan - 1])
                  .join(', ')}{' '}
                {currentYear}) sebesar{' '}
                <span className="font-mono font-bold">
                  {formatRupiah(wargaArrearsInfo.totalTunggakan)}
                </span>
                .
              </p>
              <p className="text-xs sm:text-sm text-amber-900">
                Total kewajiban termasuk bulan ini ({NAMA_BULAN_ID[currentMonth - 1]} {currentYear}):{' '}
                <span className="font-mono font-bold text-amber-950">
                  {formatRupiah(wargaArrearsInfo.totalKewajibanSaatIni)}
                </span>
                . Pembayaran dilakukan berurutan mulai dari bulan tertua (FIFO).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openWargaMultiMonthModal()}
            className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer"
          >
            <CreditCard className="w-4 h-4" />
            <span>Lunasi Tunggakan & Bulan Ini</span>
          </button>
        </section>
      )}

      {/* Warga Quick Summary Card when no arrears */}
      {isWarga && wargaArrearsInfo && wargaArrearsInfo.tunggakanList.length === 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs text-slate-500">
              Status Kewajiban Rumah Tangga (No. KK: <span className="font-mono">{currentUserNoKk}</span>)
            </p>
            <p className="text-sm font-semibold text-slate-900">
              Tidak ada tunggakan bulan sebelumnya.{' '}
              {wargaArrearsInfo.isCurrentUnpaid ? (
                <span className="text-amber-700">
                  Tagihan bulan berjalan ({NAMA_BULAN_ID[currentMonth - 1]} {currentYear}):{' '}
                  <span className="font-mono">{formatRupiah(tarifBulanan)}</span>
                </span>
              ) : (
                <span className="text-emerald-700">
                  Iuran bulan {NAMA_BULAN_ID[currentMonth - 1]} {currentYear} sudah dibayar.
                </span>
              )}
            </p>
          </div>
          {wargaArrearsInfo.fifoOptions.length > 0 && (
            <button
              type="button"
              onClick={() => openWargaMultiMonthModal()}
              className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              <CreditCard className="w-4 h-4" />
              <span>
                {wargaArrearsInfo.isCurrentUnpaid
                  ? 'Bayar Iuran Bulan Ini / Multi-Bulan'
                  : 'Bayar Iuran di Muka'}
              </span>
            </button>
          )}
        </section>
      )}

      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900">
          {feedback}
        </div>
      )}

      {/* Pending Verification Queue for Pengurus (Grouped by Batch / Multi-Month Bundle) */}
      {isPengurus && pendingBundles.length > 0 && (
        <section className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-amber-950">
            Menunggu Verifikasi Pembayaran ({pendingBundles.length} Transaksi)
          </h3>
          <div className="divide-y divide-amber-200/80">
            {pendingBundles.map((bundle) => (
              <div
                key={bundle.bundleId}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-sm space-y-0.5">
                  <p className="font-semibold text-slate-900">
                    {bundle.no_rumah} ({bundle.nama_warga}) -{' '}
                    <span className="text-emerald-800">
                      {bundle.tipe === 'rutin'
                        ? formatBundlePeriodSummary(bundle.payments)
                        : 'Tagihan Sekali Bayar'}
                    </span>{' '}
                    -{' '}
                    <span className="font-mono tabular-nums font-bold">
                      {formatRupiah(bundle.totalNominal)}
                    </span>
                  </p>
                  <p className="text-xs text-slate-600">
                    No. KK: <span className="font-mono">{bundle.no_kk}</span>
                    <span aria-hidden="true" className="mx-1.5">·</span>
                    <span>Dikirim {formatDateTimeId(bundle.created_at)}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {bundle.bukti_url && (
                    <a
                      href={bundle.bukti_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <span>Lihat Bukti</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={busyId === bundle.bundleId}
                    onClick={() => void handleVerifyBundle(bundle, 'lunas')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {bundle.payments.length > 1
                        ? `Setujui (${bundle.payments.length} Bln)`
                        : 'Setujui'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === bundle.bundleId}
                    onClick={() => void handleVerifyBundle(bundle, 'ditolak')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Tolak</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        {viewMode === 'bulanan' && (
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            {NAMA_BULAN_ID.map((name, idx) => (
              <option key={name} value={idx + 1}>
                {name}
              </option>
            ))}
          </select>
        )}

        <select
          value={selectedYear}
          onChange={(e) => setSelectedYear(Number(e.target.value))}
          className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
        >
          {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
            <option key={yr} value={yr}>
              {yr}
            </option>
          ))}
        </select>

        {!isWarga && viewMode === 'bulanan' && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="semua">Semua Status</option>
            <option value="lunas">Lunas</option>
            <option value="menunggu">Menunggu Verifikasi</option>
            <option value="belum">Belum Bayar</option>
          </select>
        )}

        {!isWarga && (
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama warga, nomor rumah, atau No. KK..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        )}
      </div>

      {/* Table View */}
      {viewMode === 'bulanan' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                <th className="py-3 px-4 font-semibold">Rumah</th>
                <th className="py-3 px-4 font-semibold">Nama Warga</th>
                <th className="py-3 px-4 font-semibold">Info Tunggakan</th>
                <th className="py-3 px-4 font-semibold">
                  Status ({NAMA_BULAN_ID[selectedMonth - 1]})
                </th>
                <th className="py-3 px-4 font-semibold text-right">Nominal</th>
                <th className="py-3 px-4 font-semibold">Metode</th>
                <th className="py-3 px-4 font-semibold text-right">
                  {isPengurus ? 'Aksi Kasir' : 'Pembayaran'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredResidents.map((w) => {
                const pay = getPaymentForResidentMonth(w, selectedMonth, selectedYear);
                const arrears = residentArrearsMap.get(w.uid);
                const tunggakanCount = arrears?.tunggakanList.length || 0;
                const tunggakanMonthsText = arrears?.tunggakanList
                  .map((t) => NAMA_BULAN_ID[t.bulan - 1].slice(0, 3))
                  .join(', ');

                return (
                  <tr key={w.uid} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {w.no_rumah}
                    </td>
                    <td className="py-3 px-4 text-slate-900">{w.nama}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {tunggakanCount > 0 ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-md">
                            <span>{tunggakanCount} Bln Menunggak</span>
                            <span className="font-mono">
                              ({formatRupiah(arrears?.totalTunggakan || 0)})
                            </span>
                          </span>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {tunggakanMonthsText} {currentYear}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-emerald-700">
                          Tidak Ada Tunggakan
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {pay?.status === 'lunas' ? (
                        <span className="text-emerald-700 font-semibold">Lunas</span>
                      ) : pay?.status === 'menunggu_verifikasi' ? (
                        <span className="text-amber-700 font-semibold">Menunggu Verifikasi</span>
                      ) : selectedYear < currentYear ||
                        (selectedYear === currentYear && selectedMonth < currentMonth) ? (
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded">
                          Menunggak
                        </span>
                      ) : (
                        <span className="text-red-700 font-medium">Belum Bayar</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {pay ? formatRupiah(pay.nominal) : formatRupiah(tarifBulanan)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                      {pay ? (pay.metode === 'tunai' ? 'Tunai' : 'Transfer / QRIS') : '-'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isPengurus ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!pay && (
                            <button
                              type="button"
                              onClick={() => openKasirModalForResident(w)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>
                                {tunggakanCount > 0
                                  ? `+ Kasir (${tunggakanCount + 1} Bln)`
                                  : '+ Kasir Tunai'}
                              </span>
                            </button>
                          )}
                          {pay?.status === 'lunas' && (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidTarget(pay);
                                setVoidReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Batalkan (Void)</span>
                            </button>
                          )}
                        </div>
                      ) : isWarga ? (
                        !pay ? (
                          <button
                            type="button"
                            onClick={() =>
                              openWargaMultiMonthModal(selectedMonth, selectedYear)
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Bayar / Konfirmasi</span>
                          </button>
                        ) : pay.status === 'lunas' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Terverifikasi</span>
                          </span>
                        ) : (
                          <span className="text-xs text-amber-700 font-medium">
                            Diproses Bendahara
                          </span>
                        )
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="py-2.5 px-3 font-semibold sticky left-0 bg-slate-50">
                  Rumah / Warga
                </th>
                {!isWarga && (
                  <th className="py-2.5 px-2 font-semibold text-center">Tunggakan</th>
                )}
                {NAMA_BULAN_ID.map((m) => (
                  <th key={m} className="py-2.5 px-2 font-semibold text-center">
                    {m.slice(0, 3)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredResidents.map((w) => {
                const arrears = residentArrearsMap.get(w.uid);
                const tunggakanCount = arrears?.tunggakanList.length || 0;
                const startM = arrears?.startMonthInCurrentYear ?? 1;

                return (
                  <tr key={w.uid} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 sticky left-0 bg-white border-r border-slate-100 whitespace-nowrap">
                      <span className="font-mono font-semibold text-slate-900">{w.no_rumah}</span>{' '}
                      <span className="text-slate-600">· {w.nama}</span>
                    </td>
                    {!isWarga && (
                      <td className="py-2.5 px-2 text-center whitespace-nowrap">
                        {tunggakanCount > 0 ? (
                          <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded">
                            {tunggakanCount} Bln
                          </span>
                        ) : (
                          <span className="text-[10px] text-emerald-700 font-semibold">0</span>
                        )}
                      </td>
                    )}
                    {NAMA_BULAN_ID.map((monthName, idx) => {
                      const monthNum = idx + 1;
                      const pay = getPaymentForResidentMonth(w, monthNum, selectedYear);
                      const isPastOverdue =
                        !pay &&
                        (selectedYear < currentYear ||
                          (selectedYear === currentYear &&
                            monthNum < currentMonth &&
                            monthNum >= startM));

                      return (
                        <td key={idx} className="py-2.5 px-2 text-center font-mono">
                          {pay?.status === 'lunas' ? (
                            <span
                              className="inline-block px-1.5 py-0.5 text-[10px] font-sans font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded"
                              title="Lunas"
                            >
                              Lunas
                            </span>
                          ) : pay?.status === 'menunggu_verifikasi' ? (
                            <span
                              className="inline-block px-1.5 py-0.5 text-[10px] font-sans font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded"
                              title="Menunggu Verifikasi"
                            >
                              Proses
                            </span>
                          ) : isPastOverdue ? (
                            isWarga ? (
                              <button
                                type="button"
                                onClick={() => openWargaMultiMonthModal(monthNum, selectedYear)}
                                title={`Lunasi tunggakan ${monthName} ${selectedYear}`}
                                className="inline-block px-1.5 py-0.5 text-[10px] font-sans font-bold text-red-700 bg-red-50 border border-red-300 rounded hover:bg-red-100 cursor-pointer"
                              >
                                Menunggak
                              </button>
                            ) : (
                              <span
                                className="inline-block px-1.5 py-0.5 text-[10px] font-sans font-bold text-red-700 bg-red-50 border border-red-200 rounded"
                                title={`Menunggak ${monthName} ${selectedYear}`}
                              >
                                Menunggak
                              </span>
                            )
                          ) : isWarga ? (
                            <button
                              type="button"
                              onClick={() => openWargaMultiMonthModal(monthNum, selectedYear)}
                              title={`Bayar iuran ${monthName} ${selectedYear}`}
                              className="px-1.5 py-0.5 text-[10px] font-sans font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 cursor-pointer"
                            >
                              Bayar
                            </button>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Void Log (Audit Transparency - Pengurus Only, Hidden for Warga Biasa) */}
      {!isWarga && scopedIuranList.some((p) => p.status === 'dibatalkan') && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Log Pembatalan Iuran (Audit Transparan)
          </h3>
          <div className="divide-y divide-slate-200 text-xs">
            {scopedIuranList
              .filter((p) => p.status === 'dibatalkan')
              .map((p) => (
                <div
                  key={p.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="line-through text-slate-500">
                    {p.nama_warga} ({p.no_rumah}) · {NAMA_BULAN_ID[p.periode_bulan - 1]}{' '}
                    {p.periode_tahun} · <span className="font-mono">{formatRupiah(p.nominal)}</span>
                  </div>
                  <div className="text-red-700">
                    Dibatalkan oleh <span className="font-semibold">{p.dibatalkan_oleh}</span> — Alasan:{' '}
                    {p.alasan_batal}
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Warga Multi-Month FIFO Payment Modal */}
      {showWargaPayModal && wargaArrearsInfo && currentWargaTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Bayar Iuran Rumah Tangga (Multi-Bulan FIFO)
                </h3>
                <p className="text-xs text-slate-500">
                  Rumah {currentWargaTarget.no_rumah} · No. KK:{' '}
                  <span className="font-mono">{currentUserNoKk}</span> · Tarif{' '}
                  <span className="font-mono font-semibold">{formatRupiah(tarifBulanan)}</span>/bln
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWargaPayModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-900 rounded-lg cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* FIFO Month Selection List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800">
                  Pilih Bulan Pembayaran (Wajib Urut dari Bulan Tertua / FIFO)
                </label>
                <span className="text-xs font-mono text-emerald-700 font-semibold">
                  {wargaSelectedCount} Bulan dipilih
                </span>
              </div>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-56 overflow-y-auto">
                {wargaArrearsInfo.fifoOptions.map((opt, idx) => {
                  const checked = idx < wargaSelectedCount;
                  // Locked if previous month is not checked
                  const isLocked = idx > wargaSelectedCount;
                  return (
                    <label
                      key={opt.key}
                      className={`flex items-center justify-between px-3.5 py-2.5 text-xs sm:text-sm transition-colors ${
                        isLocked
                          ? 'bg-slate-50 text-slate-400 cursor-not-allowed'
                          : checked
                          ? 'bg-emerald-50/60 text-slate-900 cursor-pointer'
                          : 'bg-white text-slate-700 hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isLocked}
                          onChange={() =>
                            handleFifoToggle(idx, wargaSelectedCount, setWargaSelectedCount)
                          }
                          className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                        />
                        <span className="font-medium">{opt.label}</span>
                        {opt.category === 'tunggakan' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 rounded">
                            Menunggak
                          </span>
                        )}
                        {opt.category === 'berjalan' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded">
                            Bulan Ini
                          </span>
                        )}
                        {opt.category === 'dimuka' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-medium text-slate-600 bg-slate-100 rounded">
                            Bayar di Muka
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {isLocked && <Lock className="w-3.5 h-3.5 text-slate-400" />}
                        <span className="font-mono tabular-nums font-semibold">
                          {formatRupiah(tarifBulanan)}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500">
                * Sistem mengunci urutan bulan secara otomatis (FIFO) agar tunggakan bulan terlama dilunasi terlebih dahulu.
              </p>
            </div>

            {/* Real-time Total Calculation Banner */}
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between">
              <div>
                <p className="text-xs text-emerald-900 font-medium">
                  Total Pembayaran ({wargaSelectedCount} Bulan × {formatRupiah(tarifBulanan)})
                </p>
                <p className="text-[11px] text-emerald-800">
                  Periode:{' '}
                  {wargaArrearsInfo.fifoOptions
                    .slice(0, wargaSelectedCount)
                    .map((o) => o.shortLabel)
                    .join(', ')}
                </p>
              </div>
              <p className="text-lg font-mono tabular-nums font-bold text-emerald-900">
                {formatRupiah(wargaSelectedCount * tarifBulanan)}
              </p>
            </div>

            {/* QRIS / Bank / Payment Link Info */}
            <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm">
              {perumahan.pengaturan_pembayaran?.qris_image_url && (
                <div className="text-center space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700">
                    Scan QRIS:{' '}
                    {perumahan.pengaturan_pembayaran.qris_nama_merchant || perumahan.nama_perumahan}
                  </p>
                  <img
                    src={perumahan.pengaturan_pembayaran.qris_image_url}
                    alt="QRIS Iuran Warga"
                    referrerPolicy="no-referrer"
                    className="mx-auto max-h-48 rounded-lg border border-slate-200 bg-white p-1"
                  />
                </div>
              )}

              {perumahan.pengaturan_pembayaran?.bank_norek && (
                <div>
                  <p className="text-xs text-slate-500">Transfer Rekening RT/RW</p>
                  <p className="font-semibold text-slate-900">
                    {perumahan.pengaturan_pembayaran.bank_nama} ·{' '}
                    <span className="font-mono">{perumahan.pengaturan_pembayaran.bank_norek}</span>
                  </p>
                  <p className="text-xs text-slate-600">
                    a.n. {perumahan.pengaturan_pembayaran.bank_atas_nama}
                  </p>
                </div>
              )}

              {perumahan.pengaturan_pembayaran?.payment_link_url && (
                <a
                  href={perumahan.pengaturan_pembayaran.payment_link_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                >
                  <span>
                    {perumahan.pengaturan_pembayaran.payment_link_label || 'Bayar via Payment Link'}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}

              {!perumahan.pengaturan_pembayaran?.qris_image_url &&
                !perumahan.pengaturan_pembayaran?.bank_norek &&
                !perumahan.pengaturan_pembayaran?.payment_link_url && (
                  <p className="text-xs text-slate-600">
                    Pengurus belum mengunggah QRIS atau rekening tujuan. Anda dapat menyerahkan uang tunai ke Bendahara atau unggah foto bukti pembayaran di bawah.
                  </p>
                )}
            </div>

            <form onSubmit={handleUploadWargaMultiMonthProof} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Unggah 1 Bukti Transfer / QRIS untuk {wargaSelectedCount} Bulan Terpilih (Cloudinary · Otomatis dikompres maks 1080px)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  required={!proofFile}
                  onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                  className="w-full text-sm text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-900 hover:file:bg-slate-200"
                />
              </div>

              {proofPreviewUrl && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Pratinjau Bukti Transfer ({proofFile?.name})
                    </span>
                    <button
                      type="button"
                      onClick={() => setProofFile(null)}
                      disabled={isUploadingPay}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Foto</span>
                    </button>
                  </div>
                  <img
                    src={proofPreviewUrl}
                    alt="Pratinjau Bukti Transfer"
                    className="max-h-48 mx-auto rounded-lg border border-slate-200 object-contain bg-white p-1"
                  />
                </div>
              )}

              {isUploadingPay && (
                <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                  <span>Mengompresi & mengunggah bukti transfer ke Cloudinary...</span>
                </div>
              )}

              {payMsg && <p className="text-xs text-slate-700 font-medium">{payMsg}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWargaPayModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isUploadingPay || wargaSelectedCount < 1 || !proofFile}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  {isUploadingPay && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {isUploadingPay
                      ? 'Mengunggah ke Cloudinary...'
                      : `Kirim Bukti (${wargaSelectedCount} Bulan)`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pengurus + Kasir Multi-Month FIFO Cash Payment Modal */}
      {showKasirModal && isPengurus && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveKasirMultiMonth}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-700" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    + Kasir Pembayaran Tunai (Multi-Bulan FIFO)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Pilih rumah tangga (No. KK), cek tunggakan, dan catat pelunasan tunai sekaligus.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowKasirModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pilih Rumah / Warga (No. KK)
              </label>
              <select
                value={kasirResident?.uid || ''}
                onChange={(e) => setKasirTargetUid(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {activeResidents.map((w) => {
                  const arr = residentArrearsMap.get(w.uid);
                  const tCount = arr?.tunggakanList.length || 0;
                  return (
                    <option key={w.uid} value={w.uid}>
                      {w.no_rumah} — {w.nama} (KK: {getResidentNoKk(w)})
                      {tCount > 0 ? ` · Menunggak ${tCount} Bln` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            {kasirArrearsInfo && (
              <>
                {kasirArrearsInfo.tunggakanList.length > 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950">
                    <span className="font-semibold">
                      Tunggakan Terdeteksi ({kasirArrearsInfo.tunggakanList.length} Bulan):
                    </span>{' '}
                    {kasirArrearsInfo.tunggakanList.map((t) => t.label).join(', ')} — Total Tunggakan{' '}
                    <span className="font-mono font-bold">
                      {formatRupiah(kasirArrearsInfo.totalTunggakan)}
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-800">
                      Centang Bulan yang Dibayar Tunai (Urut FIFO dari Bulan Tertua)
                    </label>
                    <span className="text-xs font-mono text-emerald-700 font-semibold">
                      {kasirSelectedCount} Bulan dipilih
                    </span>
                  </div>

                  {kasirArrearsInfo.fifoOptions.length === 0 ? (
                    <p className="text-xs text-slate-500 p-3 bg-slate-50 rounded-lg">
                      Seluruh bulan berjalan dan 3 bulan ke depan untuk rumah ini sudah tercatat lunas.
                    </p>
                  ) : (
                    <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-56 overflow-y-auto">
                      {kasirArrearsInfo.fifoOptions.map((opt, idx) => {
                        const checked = idx < kasirSelectedCount;
                        const isLocked = idx > kasirSelectedCount;
                        return (
                          <label
                            key={opt.key}
                            className={`flex items-center justify-between px-3.5 py-2.5 text-xs sm:text-sm ${
                              isLocked
                                ? 'bg-slate-50 text-slate-400 cursor-not-allowed'
                                : checked
                                ? 'bg-emerald-50/60 text-slate-900 cursor-pointer'
                                : 'bg-white text-slate-700 hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isLocked}
                                onChange={() =>
                                  handleFifoToggle(idx, kasirSelectedCount, setKasirSelectedCount)
                                }
                                className="w-4 h-4 rounded border-slate-300 text-emerald-700"
                              />
                              <span className="font-medium">{opt.label}</span>
                              {opt.category === 'tunggakan' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 rounded">
                                  Menunggak
                                </span>
                              )}
                              {opt.category === 'berjalan' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded">
                                  Bulan Ini
                                </span>
                              )}
                              {opt.category === 'dimuka' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-medium text-slate-600 bg-slate-100 rounded">
                                  Bayar di Muka
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              {isLocked && <Lock className="w-3.5 h-3.5 text-slate-400" />}
                              <span className="font-mono tabular-nums font-semibold">
                                {formatRupiah(tarifBulanan)}
                              </span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between">
                  <div>
                    <p className="text-xs text-emerald-900 font-medium">
                      Total Diterima Kasir ({kasirSelectedCount} Bulan)
                    </p>
                    <p className="text-[11px] text-emerald-800">
                      Periode:{' '}
                      {kasirArrearsInfo.fifoOptions
                        .slice(0, kasirSelectedCount)
                        .map((o) => o.shortLabel)
                        .join(', ')}
                    </p>
                  </div>
                  <p className="text-lg font-mono tabular-nums font-bold text-emerald-900">
                    {formatRupiah(kasirSelectedCount * tarifBulanan)}
                  </p>
                </div>
              </>
            )}

            {kasirMsg && <p className="text-xs text-red-700 font-medium">{kasirMsg}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowKasirModal(false)}
                className="px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={
                  isSavingKasir ||
                  !kasirArrearsInfo ||
                  kasirArrearsInfo.fifoOptions.length === 0 ||
                  kasirSelectedCount < 1
                }
                className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {isSavingKasir
                  ? 'Menyimpan...'
                  : `Simpan Lunas (${kasirSelectedCount} Bulan)`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Void Reason Modal */}
      {voidTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Batalkan (Void) Pembayaran Iuran
            </h3>
            <p className="text-sm text-slate-600">
              Transaksi{' '}
              <span className="font-semibold">
                {voidTarget.nama_warga} ({voidTarget.no_rumah})
              </span>{' '}
              senilai <span className="font-mono font-semibold">{formatRupiah(voidTarget.nominal)}</span>{' '}
              akan dicoret (tidak dihapus) dan saldo kas otomatis terkoreksi.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Alasan Pembatalan (Wajib Diisi)
              </label>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Contoh: Salah input rumah / nominal ganda"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={voidReason.trim().length < 3 || busyId === voidTarget.id}
                onClick={() => void handleConfirmVoid()}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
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
