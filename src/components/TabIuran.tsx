import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Home,
  Loader2,
  Lock,
  Plus,
  Printer,
  Receipt,
  Search,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { type AdminAuditActor } from '../services/auditService';
import { sanitizeSafeHttpUrl } from '../utils/urlSafety';
import {
  buildActiveWargaListForIuran,
  buildTagihanDocId,
  buildTagihanSusulanDocId,
  formatPeriodeBulan,
  generateMassalTagihanIuran,
  recordMultiMonthCashIuranPayment,
  resolveEffectiveRincianPos,
  submitMultiMonthWargaIuranProof,
  submitWargaIuranProof,
  verifyBatchWargaIuranPayments,
  voidIuranPayment,
} from '../services/perumahanService';
import type {
  InvitedWarga,
  IuranSekaliBayar,
  PembayaranIuran,
  Perumahan,
  PosIuranItem,
  RincianPosSnapshotItem,
  TagihanIuran,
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
  inviteList?: InvitedWarga[];
  iuranList: PembayaranIuran[];
  tagihanList?: TagihanIuran[];
  onceOffBills?: IuranSekaliBayar[];
}

export interface PeriodOption {
  key: string;
  bulan: number;
  tahun: number;
  label: string;
  shortLabel: string;
  category: 'tunggakan' | 'berjalan' | 'dimuka';
  nominal: number;
  rincian_pos?: RincianPosSnapshotItem[];
}

export interface MatrixPosItem {
  key: string;
  rawId: string;
  nama: string;
  nominal: number;
  tipe: 'rutin' | 'sekali_bayar';
  created_periode?: string;
  berlaku_mulai?: string;
  bulanTerbit?: number;
  tahunTerbit?: number;
  keterangan?: string;
}

export type MatrixCellStatus =
  | 'lunas'
  | 'tunggak'
  | 'menunggu_verifikasi'
  | 'belum_berlaku'
  | 'belum_bergabung';

export interface MatrixCellData {
  month: number;
  status: MatrixCellStatus;
  nominal: number;
}

export interface MatrixHouseholdRow {
  warga: WargaDirectoryUser;
  noKk: string;
  joinedLabel: string;
  cells: MatrixCellData[];
  totalTerbayar: number;
  totalTunggakan: number;
  totalMenunggu: number;
}

export interface MatrixPosSectionData {
  pos: MatrixPosItem;
  rows: MatrixHouseholdRow[];
  monthlyPaidTotals: number[];
  monthlyArrearsTotals: number[];
  grandTotalTerbayar: number;
  grandTotalTunggakan: number;
  grandTotalMenunggu: number;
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
  inviteList = [],
  iuranList,
  tagihanList = [],
  onceOffBills = [],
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
  const [selectedPosKey, setSelectedPosKey] = useState<string>('ALL');
  const [showPrintLpjModal, setShowPrintLpjModal] = useState(false);
  const [receiptTarget, setReceiptTarget] = useState<PembayaranIuran | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'semua' | 'lunas' | 'belum' | 'menunggu'>('semua');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Void Modal (Pengurus)
  const [voidTarget, setVoidTarget] = useState<PembayaranIuran | null>(null);
  const [voidReason, setVoidReason] = useState('');

  // Generate Tagihan Massal 1 Bulan Modal (Pengurus)
  const [showGenerateMassalModal, setShowGenerateMassalModal] = useState(false);
  const [massalBulan, setMassalBulan] = useState(currentMonth);
  const [massalTahun, setMassalTahun] = useState(currentYear);
  const [massalNominal, setMassalNominal] = useState<number>(
    Math.max(0, Number(perumahan.total_iuran_rutin ?? 0))
  );
  const [massalPosItems, setMassalPosItems] = useState<PosIuranItem[]>([]);
  const [massalKeterangan, setMassalKeterangan] = useState('');
  const [perbaruiBelumBayar, setPerbaruiBelumBayar] = useState(true);
  const [isGeneratingMassal, setIsGeneratingMassal] = useState(false);
  const [massalError, setMassalError] = useState<string | null>(null);
  const [massalResultMsg, setMassalResultMsg] = useState<string | null>(null);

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

  const tarifBulanan = Math.max(0, Number(perumahan.total_iuran_rutin ?? 0));

  // Resolve current resident's No. KK (falling back to no_rumah if no_kk wasn't filled separately)
  const currentUserNoKk = useMemo(() => {
    const dirKk = currentWarga?.no_kk && currentWarga.no_kk !== '-' ? currentWarga.no_kk.trim() : '';
    const piiKk = currentPii?.no_kk && currentPii.no_kk !== '-' ? currentPii.no_kk.trim() : '';
    return (dirKk || piiKk || currentWarga?.no_rumah || '').trim();
  }, [currentPii, currentWarga]);

  const getResidentNoKk = (w: WargaDirectoryUser): string => {
    const piiNoKk = piiMap[w.uid]?.no_kk;
    return (w.no_kk || piiNoKk || w.no_rumah || '').trim();
  };

  // Strict perumahan_id isolation & active household merge grouped by unique No. KK (1 Tagihan per No. KK)
  const mergedPerumahanResidents = useMemo(() => {
    return buildActiveWargaListForIuran(perumahan.id, wargaList, inviteList, piiMap);
  }, [perumahan.id, wargaList, inviteList, piiMap]);

  // Strict RBAC: If role === 'warga', only include household with matching no_kk
  const activeResidents = useMemo(() => {
    const list = mergedPerumahanResidents
      .filter((w) => !w.is_deleted && w.status_hunian === 'aktif')
      .filter((w) => !w.perumahan_id || w.perumahan_id === perumahan.id)
      .filter((w) => {
        if (isWarga) {
          const wNoKk = getResidentNoKk(w);
          return Boolean(currentUserNoKk && wNoKk === currentUserNoKk);
        }
        return true;
      })
      .sort((a, b) => a.no_rumah.localeCompare(b.no_rumah));

    if (isWarga && list.length === 0 && currentWarga) {
      return [
        {
          ...currentWarga,
          no_kk: currentUserNoKk || currentWarga.no_kk || currentWarga.no_rumah,
        },
      ];
    }
    return list;
  }, [mergedPerumahanResidents, perumahan.id, isWarga, currentUserNoKk, currentWarga, piiMap]);

  // Strict RBAC & tenant isolation on iuranList (pembayaran_iuran)
  const scopedIuranList = useMemo(() => {
    return iuranList.filter((p) => {
      if (p.perumahan_id !== perumahan.id) return false;
      if (!isWarga) return true;
      const pNoKk = (p.no_kk || p.no_rumah || '').trim();
      return Boolean((currentUserNoKk && pNoKk === currentUserNoKk) || p.uid_warga === userUid);
    });
  }, [iuranList, isWarga, currentUserNoKk, perumahan.id, userUid]);

  // Strict RBAC & tenant isolation on tagihanList (tagihan_iuran with deterministic IDs)
  const scopedTagihanList = useMemo(() => {
    return tagihanList.filter((t) => {
      if (t.perumahan_id !== perumahan.id) return false;
      if (!isWarga) return true;
      const tNoKk = (t.no_kk || t.no_rumah || '').trim();
      return Boolean(
        (currentUserNoKk && tNoKk === currentUserNoKk) ||
          t.warga_id === userUid ||
          t.uid_warga === userUid
      );
    });
  }, [tagihanList, isWarga, currentUserNoKk, perumahan.id, userUid]);

  // Returns deterministic MAIN monthly TagihanIuran record for household (No. KK) & month/year (excluding supplemental bills)
  const getTagihanForResidentMonth = (
    w: WargaDirectoryUser,
    month: number,
    year: number
  ): TagihanIuran | undefined => {
    const periodeKey = formatPeriodeBulan(year, month);
    const targetNoKk = getResidentNoKk(w);
    const deterministicId = buildTagihanDocId(
      perumahan.id,
      targetNoKk || w.uid,
      periodeKey
    );

    return scopedTagihanList.find((t) => {
      if (t.status === 'dibatalkan' || t.status === 'ditolak') return false;
      if (t.is_susulan || t.pos_id) return false;
      if (t.id === deterministicId) return true;
      const samePeriod =
        t.periode_bulan === periodeKey || (t.bulan === month && t.tahun === year);
      if (!samePeriod) return false;
      const tNoKk = (t.no_kk || t.no_rumah || '').trim();
      if (targetNoKk && tNoKk === targetNoKk) return true;
      if (t.warga_id === w.uid || t.uid_warga === w.uid) return true;
      if (isWarga) return false;
      return Boolean(w.no_rumah && t.no_rumah === w.no_rumah);
    });
  };

  // Returns settled or pending-verification MAIN monthly payment for resident & month/year (excluding supplemental bills)
  const getPaymentForResidentMonth = (w: WargaDirectoryUser, month: number, year: number) => {
    const targetNoKk = getResidentNoKk(w);
    const fromPembayaran = scopedIuranList.find((p) => {
      if (
        p.tipe !== 'rutin' ||
        p.is_susulan ||
        Boolean(p.pos_id) ||
        p.periode_bulan !== month ||
        p.periode_tahun !== year ||
        p.status === 'dibatalkan' ||
        p.status === 'ditolak' ||
        p.status === 'belum_bayar'
      ) {
        return false;
      }
      const pNoKk = (p.no_kk || p.no_rumah || '').trim();
      if (targetNoKk && pNoKk === targetNoKk) return true;
      if (isWarga) return false;
      return p.uid_warga === w.uid || p.no_rumah === w.no_rumah;
    });

    if (fromPembayaran) return fromPembayaran;

    // Fallback if tagihan_iuran document itself is already marked 'lunas' or 'menunggu_verifikasi'
    const tagihan = getTagihanForResidentMonth(w, month, year);
    if (tagihan && (tagihan.status === 'lunas' || tagihan.status === 'menunggu_verifikasi')) {
      return {
        id: tagihan.id,
        perumahan_id: tagihan.perumahan_id,
        batch_id: tagihan.batch_id,
        uid_warga: tagihan.uid_warga || tagihan.warga_id,
        nama_warga: tagihan.nama_warga,
        no_rumah: tagihan.no_rumah,
        no_kk: tagihan.no_kk,
        tipe: 'rutin' as const,
        tagihan_id: tagihan.id,
        periode_bulan: tagihan.bulan,
        periode_tahun: tagihan.tahun,
        nominal: tagihan.total_nominal ?? tagihan.nominal,
        total_nominal: tagihan.total_nominal ?? tagihan.nominal,
        rincian_pos: tagihan.rincian_pos,
        pos_id: tagihan.pos_id,
        is_susulan: tagihan.is_susulan,
        metode: tagihan.metode === 'tunai' ? ('tunai' as const) : ('transfer_qris' as const),
        bukti_url: tagihan.bukti_url,
        status: tagihan.status,
        verified_by: tagihan.verified_by,
        kas_id: tagihan.kas_id,
        created_at: tagihan.created_at,
        updated_at: tagihan.updated_at,
      } satisfies PembayaranIuran;
    }

    return undefined;
  };

  // Returns supplemental bill & payment (Tagihan Susulan Bulan Ini) for a specific routine pos in month/year
  const getSusulanForResidentMonthAndPos = (
    w: WargaDirectoryUser,
    month: number,
    year: number,
    posId: string,
    posNama: string
  ): { tagihan?: TagihanIuran; pay?: PembayaranIuran } => {
    const periodeKey = formatPeriodeBulan(year, month);
    const targetNoKk = getResidentNoKk(w);
    const deterministicSusulanId = buildTagihanSusulanDocId(
      perumahan.id,
      targetNoKk || w.uid,
      periodeKey,
      posId
    );
    const lowerPosNama = posNama.trim().toLowerCase();

    const tagihan = scopedTagihanList.find((t) => {
      if (t.status === 'dibatalkan' || t.status === 'ditolak') return false;
      if (!t.is_susulan && !t.pos_id) return false;
      if (t.id === deterministicSusulanId) return true;
      const samePeriod =
        t.periode_bulan === periodeKey || (t.bulan === month && t.tahun === year);
      if (!samePeriod) return false;
      const tNoKk = (t.no_kk || t.no_rumah || '').trim();
      const sameHousehold =
        (targetNoKk && tNoKk === targetNoKk) ||
        t.warga_id === w.uid ||
        t.uid_warga === w.uid ||
        (!isWarga && Boolean(w.no_rumah && t.no_rumah === w.no_rumah));
      if (!sameHousehold) return false;
      return (
        t.pos_id === posId ||
        (Array.isArray(t.rincian_pos) &&
          t.rincian_pos.some(
            (r) => r.id === posId || r.nama.trim().toLowerCase() === lowerPosNama
          ))
      );
    });

    const pay = scopedIuranList.find((p) => {
      if (p.status === 'dibatalkan' || p.status === 'ditolak' || p.status === 'belum_bayar') {
        return false;
      }
      if (!p.is_susulan && !p.pos_id && p.tagihan_id !== deterministicSusulanId) {
        return false;
      }
      if (p.tagihan_id === deterministicSusulanId || (tagihan && p.tagihan_id === tagihan.id)) {
        return true;
      }
      if (p.periode_bulan !== month || p.periode_tahun !== year) return false;
      const pNoKk = (p.no_kk || p.no_rumah || '').trim();
      const sameHousehold =
        (targetNoKk && pNoKk === targetNoKk) ||
        (!isWarga && (p.uid_warga === w.uid || p.no_rumah === w.no_rumah));
      if (!sameHousehold) return false;
      return (
        p.pos_id === posId ||
        (Array.isArray(p.rincian_pos) &&
          p.rincian_pos.some(
            (r) => r.id === posId || r.nama.trim().toLowerCase() === lowerPosNama
          ))
      );
    });

    return { tagihan, pay };
  };

  // Returns all supplemental bills (Tagihan Susulan) for a household in month/year
  const getSusulanListForResidentMonth = (
    w: WargaDirectoryUser,
    month: number,
    year: number
  ): Array<{ tagihan: TagihanIuran; pay?: PembayaranIuran }> => {
    const periodeKey = formatPeriodeBulan(year, month);
    const targetNoKk = getResidentNoKk(w);

    const susulanBills = scopedTagihanList.filter((t) => {
      if (t.status === 'dibatalkan' || t.status === 'ditolak') return false;
      if (!t.is_susulan && !t.pos_id) return false;
      const samePeriod =
        t.periode_bulan === periodeKey || (t.bulan === month && t.tahun === year);
      if (!samePeriod) return false;
      const tNoKk = (t.no_kk || t.no_rumah || '').trim();
      if (targetNoKk && tNoKk === targetNoKk) return true;
      if (t.warga_id === w.uid || t.uid_warga === w.uid) return true;
      if (isWarga) return false;
      return Boolean(w.no_rumah && t.no_rumah === w.no_rumah);
    });

    return susulanBills.map((t) => {
      const matchedPay = scopedIuranList.find(
        (p) =>
          p.status !== 'dibatalkan' &&
          p.status !== 'ditolak' &&
          (p.tagihan_id === t.id ||
            (p.is_susulan &&
              p.pos_id === t.pos_id &&
              p.periode_bulan === month &&
              p.periode_tahun === year &&
              (p.no_kk === t.no_kk || p.no_rumah === t.no_rumah)))
      );
      return { tagihan: t, pay: matchedPay };
    });
  };

  /**
   * Computes unpaid past arrears (tunggakan), current month status, and FIFO payable options
   * for any given resident household (`no_kk`).
   * Already-issued monthly bills preserve their locked `total_nominal` / `nominal` & `rincian_pos` snapshot.
   */
  const getHouseholdArrearsAndOptions = (w: WargaDirectoryUser) => {
    let joinedYear = currentYear;
    let joinedMonth = currentMonth;

    if (w.bulan_masuk && /^\d{4}-\d{2}$/.test(w.bulan_masuk)) {
      const [yStr, mStr] = w.bulan_masuk.split('-');
      const bmYear = Number(yStr);
      const bmMonth = Number(mStr);
      if (bmYear >= 2020 && bmMonth >= 1 && bmMonth <= 12) {
        joinedYear = bmYear;
        joinedMonth = bmMonth;
      }
    } else if (w.created_at && typeof w.created_at.toDate === 'function') {
      const createdDate = w.created_at.toDate();
      joinedYear = createdDate.getFullYear();
      joinedMonth = createdDate.getMonth() + 1;
    }

    const startYear = joinedYear < currentYear ? currentYear : joinedYear;
    const startMonth =
      joinedYear < currentYear ? 1 : joinedYear === currentYear ? joinedMonth : joinedMonth;

    const targetNoKk = getResidentNoKk(w);
    const tunggakanMap = new Map<string, PeriodOption>();

    // 1a. Include ALL explicit unpaid main routine tagihan_iuran documents strictly before currentMonth/currentYear
    // (handles bills issued before bulan_masuk / created_at as well as previous-year arrears)
    for (const t of scopedTagihanList) {
      if (
        t.status === 'dibatalkan' ||
        t.status === 'ditolak' ||
        t.status === 'lunas' ||
        t.status === 'menunggu_verifikasi'
      ) {
        continue;
      }
      if (t.is_susulan || t.pos_id || (t.tipe && t.tipe !== 'rutin')) continue;

      let tYear = Number(t.tahun || 0);
      let tMonth = Number(t.bulan || 0);
      if ((!tYear || !tMonth) && t.periode_bulan && /^\d{4}-\d{2}$/.test(t.periode_bulan)) {
        const [yStr, mStr] = t.periode_bulan.split('-');
        tYear = Number(yStr);
        tMonth = Number(mStr);
      }
      if (tYear < 2020 || tMonth < 1 || tMonth > 12) continue;

      const isStrictlyPast =
        tYear < currentYear || (tYear === currentYear && tMonth < currentMonth);
      if (!isStrictlyPast) continue;

      const tNoKk = (t.no_kk || t.no_rumah || '').trim();
      const deterministicId = buildTagihanDocId(
        perumahan.id,
        targetNoKk || w.uid,
        formatPeriodeBulan(tYear, tMonth)
      );
      const matchesHousehold =
        t.id === deterministicId ||
        Boolean(targetNoKk && tNoKk === targetNoKk) ||
        t.warga_id === w.uid ||
        t.uid_warga === w.uid ||
        (!isWarga && Boolean(w.no_rumah && t.no_rumah === w.no_rumah));
      if (!matchesHousehold) continue;

      // Skip if household already has a settled or pending-verification payment for this period
      if (getPaymentForResidentMonth(w, tMonth, tYear)) continue;

      const lockedNominal =
        Number(t.total_nominal ?? t.nominal) > 0
          ? Number(t.total_nominal ?? t.nominal)
          : tarifBulanan;
      if (lockedNominal <= 0) continue;

      const key = `${tYear}-${String(tMonth).padStart(2, '0')}`;
      if (!tunggakanMap.has(key)) {
        tunggakanMap.set(key, {
          key,
          bulan: tMonth,
          tahun: tYear,
          label: `${NAMA_BULAN_ID[tMonth - 1]} ${tYear}`,
          shortLabel: `${NAMA_BULAN_ID[tMonth - 1].slice(0, 3)} ${tYear}`,
          category: 'tunggakan',
          nominal: lockedNominal,
          rincian_pos: t.rincian_pos,
        });
      }
    }

    // 1b. Scan past months in current year from bulan_masuk up to (currentMonth - 1) when tarifBulanan > 0
    if (tarifBulanan > 0 && startYear <= currentYear) {
      for (let m = startMonth; m < currentMonth; m++) {
        const key = `${currentYear}-${String(m).padStart(2, '0')}`;
        if (tunggakanMap.has(key)) continue;
        const pay = getPaymentForResidentMonth(w, m, currentYear);
        if (!pay) {
          const existingBill = getTagihanForResidentMonth(w, m, currentYear);
          const lockedNominal =
            existingBill && Number(existingBill.total_nominal ?? existingBill.nominal) > 0
              ? Number(existingBill.total_nominal ?? existingBill.nominal)
              : tarifBulanan;
          tunggakanMap.set(key, {
            key,
            bulan: m,
            tahun: currentYear,
            label: `${NAMA_BULAN_ID[m - 1]} ${currentYear}`,
            shortLabel: `${NAMA_BULAN_ID[m - 1].slice(0, 3)} ${currentYear}`,
            category: 'tunggakan',
            nominal: lockedNominal,
            rincian_pos: existingBill?.rincian_pos,
          });
        }
      }
    }

    const tunggakanList: PeriodOption[] = Array.from(tunggakanMap.values()).sort((a, b) =>
      a.tahun !== b.tahun ? a.tahun - b.tahun : a.bulan - b.bulan
    );
    const fifoOptions: PeriodOption[] = [...tunggakanList];

    // 2. Check current month (if resident is already registered by currentMonth OR has an explicit current bill)
    const currentPay = getPaymentForResidentMonth(w, currentMonth, currentYear);
    const currentTagihan = getTagihanForResidentMonth(w, currentMonth, currentYear);
    const isJoinedByCurrentMonth =
      joinedYear < currentYear ||
      (joinedYear === currentYear && joinedMonth <= currentMonth) ||
      Boolean(currentTagihan);
    const currentLockedNominal =
      currentTagihan && Number(currentTagihan.total_nominal ?? currentTagihan.nominal) > 0
        ? Number(currentTagihan.total_nominal ?? currentTagihan.nominal)
        : tarifBulanan;
    const isCurrentUnpaid = isJoinedByCurrentMonth && !currentPay && currentLockedNominal > 0;
    if (isCurrentUnpaid) {
      fifoOptions.push({
        key: `${currentYear}-${String(currentMonth).padStart(2, '0')}`,
        bulan: currentMonth,
        tahun: currentYear,
        label: `${NAMA_BULAN_ID[currentMonth - 1]} ${currentYear}`,
        shortLabel: `${NAMA_BULAN_ID[currentMonth - 1].slice(0, 3)} ${currentYear}`,
        category: 'berjalan',
        nominal: currentLockedNominal,
        rincian_pos: currentTagihan?.rincian_pos,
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
        const advTagihan = getTagihanForResidentMonth(w, advMonth, advYear);
        const advLockedNominal =
          advTagihan && Number(advTagihan.total_nominal ?? advTagihan.nominal) > 0
            ? Number(advTagihan.total_nominal ?? advTagihan.nominal)
            : tarifBulanan;
        if (advLockedNominal > 0) {
          fifoOptions.push({
            key: `${advYear}-${String(advMonth).padStart(2, '0')}`,
            bulan: advMonth,
            tahun: advYear,
            label: `${NAMA_BULAN_ID[advMonth - 1]} ${advYear}`,
            shortLabel: `${NAMA_BULAN_ID[advMonth - 1].slice(0, 3)} ${advYear}`,
            category: 'dimuka',
            nominal: advLockedNominal,
            rincian_pos: advTagihan?.rincian_pos,
          });
        }
      }
    }

    const totalTunggakan = tunggakanList.reduce((sum, item) => sum + item.nominal, 0);
    const tagihanBulanBerjalan = isCurrentUnpaid ? currentLockedNominal : 0;
    const totalKewajibanSaatIni = totalTunggakan + tagihanBulanBerjalan;
    const defaultRequiredCount =
      fifoOptions.length === 0
        ? 0
        : Math.max(1, tunggakanList.length + (isCurrentUnpaid ? 1 : 0));

    return {
      tunggakanList,
      fifoOptions,
      totalTunggakan,
      tagihanBulanBerjalan,
      totalKewajibanSaatIni,
      isCurrentUnpaid,
      defaultRequiredCount: Math.min(defaultRequiredCount, fifoOptions.length),
      startMonthInCurrentYear: startYear <= currentYear ? startMonth : 13,
      joinedYear,
      joinedMonth,
    };
  };

  // Arrears map by resident uid
  const residentArrearsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getHouseholdArrearsAndOptions>>();
    for (const w of activeResidents) {
      map.set(w.uid, getHouseholdArrearsAndOptions(w));
    }
    return map;
  }, [activeResidents, scopedIuranList, scopedTagihanList, tarifBulanan, currentMonth, currentYear]);

  // Current logged-in household summary (works for both Warga and Pengurus)
  const currentWargaTarget = useMemo(() => {
    if (currentWarga) {
      const matchedActive = activeResidents.find(
        (w) =>
          w.uid === currentWarga.uid ||
          (currentUserNoKk && getResidentNoKk(w) === currentUserNoKk) ||
          (currentWarga.no_rumah &&
            currentWarga.no_rumah !== '-' &&
            w.no_rumah.trim().toLowerCase() === currentWarga.no_rumah.trim().toLowerCase())
      );
      if (matchedActive) return matchedActive;
      return {
        ...currentWarga,
        no_kk: currentUserNoKk || currentWarga.no_kk || currentWarga.no_rumah,
      };
    }
    return isWarga ? activeResidents[0] || null : null;
  }, [currentWarga, activeResidents, currentUserNoKk, isWarga, piiMap]);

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

  // Open Generate Tagihan Massal 1 Bulan modal (strictly locked to perumahan.id)
  const openGenerateMassalModal = () => {
    setMassalBulan(selectedMonth);
    setMassalTahun(selectedYear);
    const initialPos = routinePosBreakdown.map((item) => ({ ...item }));
    const initialPosSum = initialPos.reduce(
      (sum, item) => sum + Math.max(0, Number(item.nominal || 0)),
      0
    );
    setMassalPosItems(initialPos);
    setMassalNominal(tarifBulanan > 0 ? tarifBulanan : initialPosSum);
    setMassalKeterangan(
      `Iuran Rutin ${NAMA_BULAN_ID[selectedMonth - 1]} ${selectedYear}`
    );
    setPerbaruiBelumBayar(true);
    setMassalError(null);
    setMassalResultMsg(null);
    setShowGenerateMassalModal(true);
  };

  const handleMassalPosNominalChange = (idx: number, rawValue: string) => {
    const nextNominal = Math.max(0, Number(rawValue || 0));
    const updated = massalPosItems.map((item, i) =>
      i === idx ? { ...item, nominal: nextNominal } : item
    );
    const nextTotal = updated.reduce(
      (sum, item) => sum + Math.max(0, Number(item.nominal || 0)),
      0
    );
    setMassalPosItems(updated);
    setMassalNominal(nextTotal);
    setMassalResultMsg(null);
  };

  const handleResetMassalPos = () => {
    const resetPos = routinePosBreakdown.map((item) => ({ ...item }));
    const resetSum = resetPos.reduce(
      (sum, item) => sum + Math.max(0, Number(item.nominal || 0)),
      0
    );
    setMassalPosItems(resetPos);
    setMassalNominal(tarifBulanan > 0 ? tarifBulanan : resetSum);
    setMassalResultMsg(null);
  };

  const massalPosSum = useMemo(() => {
    return massalPosItems.reduce(
      (sum, item) => sum + Math.max(0, Number(item.nominal || 0)),
      0
    );
  }, [massalPosItems]);

  const massalEffectiveRincianPos = useMemo<RincianPosSnapshotItem[]>(() => {
    if (massalNominal <= 0) return [];
    const activeEdited = massalPosItems
      .filter((item) => item && item.nama && Number(item.nominal) > 0)
      .map((item) => ({
        id: item.id,
        nama: item.nama,
        nominal: Math.max(0, Number(item.nominal)),
      }));
    const sumEdited = activeEdited.reduce((sum, item) => sum + item.nominal, 0);

    if (activeEdited.length > 0 && sumEdited === massalNominal) {
      return activeEdited;
    }
    if (activeEdited.length > 0 && massalNominal > sumEdited) {
      return [
        ...activeEdited,
        {
          id: 'penyesuaian_tarif',
          nama: 'Penyesuaian Tarif Rutin',
          nominal: massalNominal - sumEdited,
        },
      ];
    }
    return [
      {
        id: 'rutin_default',
        nama: 'Iuran Rutin Bulanan',
        nominal: massalNominal,
      },
    ];
  }, [massalPosItems, massalNominal]);

  // Live preview stats for Generate Tagihan Massal 1 Bulan
  const massalPreviewStats = useMemo(() => {
    const periodeKey = formatPeriodeBulan(massalTahun, massalBulan);
    let existingCount = 0;
    let existingUnpaidCount = 0;
    let existingProtectedCount = 0;
    let toCreateCount = 0;

    for (const w of activeResidents) {
      const existingTagihan = getTagihanForResidentMonth(w, massalBulan, massalTahun);
      const existingPay = getPaymentForResidentMonth(w, massalBulan, massalTahun);
      if (existingTagihan || existingPay) {
        existingCount += 1;
        const isProtected =
          existingTagihan?.status === 'lunas' ||
          existingTagihan?.status === 'menunggu_verifikasi' ||
          existingPay?.status === 'lunas' ||
          existingPay?.status === 'menunggu_verifikasi';
        if (isProtected) {
          existingProtectedCount += 1;
        } else {
          existingUnpaidCount += 1;
        }
      } else {
        toCreateCount += 1;
      }
    }

    return {
      periodeKey,
      totalActive: activeResidents.length,
      existingCount,
      existingUnpaidCount,
      existingProtectedCount,
      toCreateCount,
    };
  }, [activeResidents, massalBulan, massalTahun, scopedTagihanList, scopedIuranList]);

  const handleGenerateMassalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isGeneratingMassal) return;
    setIsGeneratingMassal(true);
    setMassalError(null);
    setMassalResultMsg(null);
    setFeedback(null);

    try {
      const result = await generateMassalTagihanIuran(
        perumahan.id,
        {
          bulan: massalBulan,
          tahun: massalTahun,
          nominal: massalNominal,
          rincian_pos:
            massalEffectiveRincianPos.length > 0 ? massalEffectiveRincianPos : undefined,
          keterangan:
            massalKeterangan.trim() ||
            `Iuran Rutin ${NAMA_BULAN_ID[massalBulan - 1]} ${massalTahun}`,
          perbarui_belum_bayar: perbaruiBelumBayar,
        },
        auditActor
      );
      setMassalResultMsg(result.message);
      setFeedback(result.message);
      setSelectedMonth(massalBulan);
      setSelectedYear(massalTahun);
    } catch (err) {
      setMassalError(
        err instanceof Error ? err.message : 'Gagal melakukan Generate Tagihan Massal 1 Bulan.'
      );
    } finally {
      setIsGeneratingMassal(false);
    }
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
        no_kk: getResidentNoKk(currentWargaTarget) || currentUserNoKk,
        periodes: selectedPeriods.map((p) => ({
          bulan: p.bulan,
          tahun: p.tahun,
          nominal: p.nominal,
          rincian_pos: p.rincian_pos,
        })),
        nominalPerBulan: tarifBulanan,
        bukti_url: secureUrl,
      });
      const totalSelectedNominal = selectedPeriods.reduce((sum, p) => sum + p.nominal, 0);
      setPayMsg(
        `Bukti pembayaran ${selectedPeriods.length} bulan (${formatRupiah(
          totalSelectedNominal
        )}) berhasil diunggah & dikirim. Menunggu verifikasi Bendahara/Pengurus.`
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
      const totalSelectedNominal = selectedPeriods.reduce((sum, p) => sum + p.nominal, 0);
      setShowKasirModal(false);
      setFeedback(
        `Pembayaran tunai ${kasirResident.nama} (${kasirResident.no_rumah}) untuk ${
          selectedPeriods.length
        } bulan (${selectedPeriods.map((p) => p.shortLabel).join(', ')}) sebesar ${formatRupiah(
          totalSelectedNominal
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
        'ID Tagihan Deterministik',
        'Perumahan ID',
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
        const tagihan = getTagihanForResidentMonth(w, selectedMonth, selectedYear);
        const arr = residentArrearsMap.get(w.uid);
        const periodeKey = formatPeriodeBulan(selectedYear, selectedMonth);
        return [
          tagihan?.id || buildTagihanDocId(perumahan.id, w.uid, periodeKey),
          perumahan.id,
          w.no_rumah,
          getResidentNoKk(w),
          w.nama,
          arr?.tunggakanList.length || 0,
          arr?.totalTunggakan || 0,
          NAMA_BULAN_ID[selectedMonth - 1],
          selectedYear,
          pay ? pay.status : tagihan ? tagihan.status : 'belum_bayar',
          pay ? pay.nominal : tagihan ? tagihan.nominal : 0,
          pay ? pay.metode : '-',
        ];
      })
    );
  };

  // Routine Pos breakdown from '3. Pos Iuran & Sekali Bayar' (strictly isolated to perumahan.id)
  const routinePosBreakdown = useMemo<PosIuranItem[]>(() => {
    const list = (perumahan.pos_iuran_rutin || []).filter(
      (item) => item && item.nama && Number(item.nominal) >= 0
    );
    if (list.length > 0) {
      return list;
    }
    if (tarifBulanan > 0) {
      return [
        {
          id: 'rutin_default',
          nama: 'Iuran Rutin Bulanan',
          nominal: tarifBulanan,
        },
      ];
    }
    return [];
  }, [perumahan.pos_iuran_rutin, tarifBulanan]);

  // Auto-generate monthly routine bills for active KKs once per period when Pengurus opens TabIuran
  const autoBillExecutedKeyRef = useRef<string | null>(null);
  const autoBillInFlightRef = useRef(false);

  useEffect(() => {
    if (isWarga || !isPengurus || !perumahan?.id || perumahan.id === 'global_admin') {
      return;
    }
    if (activeResidents.length === 0) {
      return;
    }

    const nowDate = new Date();
    const curMonth = nowDate.getMonth() + 1;
    const curYear = nowDate.getFullYear();
    const curPeriodeKey = formatPeriodeBulan(curYear, curMonth);
    const guardKey = `homyx_autobill_${perumahan.id}_${curYear}_${curMonth}`;

    if (autoBillExecutedKeyRef.current === guardKey || autoBillInFlightRef.current) {
      return;
    }

    try {
      if (
        window.sessionStorage.getItem(guardKey) === '1' ||
        window.localStorage.getItem(guardKey) === '1'
      ) {
        autoBillExecutedKeyRef.current = guardKey;
        return;
      }
    } catch {
      // Ignore storage access restrictions in private/embedded webviews
    }

    const applicablePos = routinePosBreakdown.filter(
      (item) =>
        item &&
        item.nama &&
        Number(item.nominal) > 0 &&
        (!item.berlaku_mulai || item.berlaku_mulai <= curPeriodeKey)
    );
    const applicablePosSum = applicablePos.reduce(
      (sum, item) => sum + Math.max(0, Number(item.nominal || 0)),
      0
    );
    const effectiveNominal =
      applicablePosSum > 0
        ? applicablePosSum
        : tarifBulanan > 0
        ? tarifBulanan
        : Math.max(0, Number(massalNominal || 0));

    if (effectiveNominal <= 0) {
      return;
    }

    const hasMissingBillForCurrentPeriod = activeResidents.some((w) => {
      const existingTagihan = getTagihanForResidentMonth(w, curMonth, curYear);
      const existingPay = getPaymentForResidentMonth(w, curMonth, curYear);
      return !existingTagihan && !existingPay;
    });

    const markGuardDone = () => {
      autoBillExecutedKeyRef.current = guardKey;
      try {
        window.sessionStorage.setItem(guardKey, '1');
        window.localStorage.setItem(guardKey, '1');
      } catch {
        // Ignore storage write errors
      }
    };

    if (!hasMissingBillForCurrentPeriod) {
      markGuardDone();
      return;
    }

    const effectiveRincianPos: RincianPosSnapshotItem[] =
      applicablePos.length > 0 && applicablePosSum === effectiveNominal
        ? applicablePos.map((item) => ({
            id: item.id,
            nama: item.nama,
            nominal: Math.max(0, Number(item.nominal)),
          }))
        : resolveEffectiveRincianPos(
            undefined,
            effectiveNominal,
            routinePosBreakdown,
            curPeriodeKey
          );

    const monthName = NAMA_BULAN_ID[curMonth - 1];
    let cancelled = false;

    // Brief settle delay so initial Firestore snapshots for tagihanList/iuranList populate first
    const timerId = window.setTimeout(() => {
      if (cancelled || autoBillInFlightRef.current || autoBillExecutedKeyRef.current === guardKey) {
        return;
      }
      autoBillInFlightRef.current = true;
      autoBillExecutedKeyRef.current = guardKey;

      void generateMassalTagihanIuran(
        perumahan.id,
        {
          bulan: curMonth,
          tahun: curYear,
          nominal: effectiveNominal,
          rincian_pos: effectiveRincianPos.length > 0 ? effectiveRincianPos : undefined,
          keterangan: `Iuran Rutin ${monthName} ${curYear}`,
          perbarui_belum_bayar: false,
        },
        auditActor
      )
        .then((result) => {
          markGuardDone();
          if (!cancelled && result.createdCount > 0) {
            setFeedback(
              `Tagihan iuran bulan ${monthName} ${curYear} otomatis diterbitkan untuk ${result.createdCount} KK.`
            );
          }
        })
        .catch(() => {
          // Keep in-memory ref guarded for this session to avoid retry loops; manual button remains available
        })
        .finally(() => {
          autoBillInFlightRef.current = false;
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [
    isWarga,
    isPengurus,
    perumahan?.id,
    activeResidents,
    routinePosBreakdown,
    tarifBulanan,
    massalNominal,
    scopedTagihanList,
    scopedIuranList,
  ]);

  // Reads rincian_pos snapshot from a bill/payment document (plus any paid supplemental bills for that month)
  const getReceiptRincianPos = (
    payDoc?: PembayaranIuran | null,
    tagihanDoc?: TagihanIuran | null,
    residentForSusulan?: WargaDirectoryUser | null
  ): RincianPosSnapshotItem[] => {
    if (!payDoc && !tagihanDoc) return [];
    const periodeBulanNum = payDoc?.periode_bulan ?? tagihanDoc?.bulan ?? selectedMonth;
    const periodeTahunNum = payDoc?.periode_tahun ?? tagihanDoc?.tahun ?? selectedYear;
    const periodeStr = formatPeriodeBulan(periodeTahunNum, periodeBulanNum);
    const docNominal = Number(
      payDoc?.total_nominal ?? payDoc?.nominal ?? tagihanDoc?.total_nominal ?? tagihanDoc?.nominal ?? 0
    );
    const snapshot = resolveEffectiveRincianPos(
      payDoc?.rincian_pos && payDoc.rincian_pos.length > 0
        ? payDoc.rincian_pos
        : tagihanDoc?.rincian_pos,
      docNominal,
      routinePosBreakdown,
      periodeStr
    );

    if (payDoc?.is_susulan || tagihanDoc?.is_susulan) {
      return snapshot;
    }

    // Include any paid supplemental bills (tagihan susulan) for that same household & month
    if (residentForSusulan) {
      const susulanList = getSusulanListForResidentMonth(
        residentForSusulan,
        periodeBulanNum,
        periodeTahunNum
      );
      const merged = [...snapshot];
      for (const s of susulanList) {
        const isPaid = s.pay?.status === 'lunas' || s.tagihan.status === 'lunas';
        if (isPaid) {
          const sItems =
            s.pay?.rincian_pos && s.pay.rincian_pos.length > 0
              ? s.pay.rincian_pos
              : s.tagihan.rincian_pos && s.tagihan.rincian_pos.length > 0
              ? s.tagihan.rincian_pos
              : [
                  {
                    id: s.tagihan.pos_id,
                    nama: s.tagihan.keterangan || 'Tagihan Susulan',
                    nominal: s.tagihan.total_nominal ?? s.tagihan.nominal,
                  },
                ];
          for (const item of sItems) {
            const exists = merged.some(
              (m) =>
                (item.id && m.id === item.id) ||
                m.nama.trim().toLowerCase() === item.nama.trim().toLowerCase()
            );
            if (!exists) {
              merged.push({
                id: item.id,
                nama: `${item.nama} (Susulan)`,
                nominal: item.nominal,
              });
            }
          }
        }
      }
      return merged;
    }

    return snapshot;
  };

  // Scoped once-off bills for this perumahan_id
  const scopedOnceOffBills = useMemo<IuranSekaliBayar[]>(() => {
    return (onceOffBills || []).filter(
      (b) => !b.perumahan_id || b.perumahan_id === perumahan.id
    );
  }, [onceOffBills, perumahan.id]);

  // All Pos Iuran (Rutin + Sekali Bayar) for 'Laporan Matriks Tahunan' dropdown
  const allPosIuranList = useMemo<MatrixPosItem[]>(() => {
    const items: MatrixPosItem[] = [];

    for (const pos of routinePosBreakdown) {
      items.push({
        key: `rutin:${pos.id}`,
        rawId: pos.id,
        nama: pos.nama,
        nominal: Math.max(0, Number(pos.nominal || 0)),
        tipe: 'rutin',
        created_periode: pos.created_periode,
        berlaku_mulai: pos.berlaku_mulai,
      });
    }

    for (const bill of scopedOnceOffBills) {
      let bulanTerbit = currentMonth;
      let tahunTerbit = currentYear;
      if (bill.created_at && typeof bill.created_at.toDate === 'function') {
        const dt = bill.created_at.toDate();
        bulanTerbit = dt.getMonth() + 1;
        tahunTerbit = dt.getFullYear();
      }
      items.push({
        key: `sekali:${bill.id}`,
        rawId: bill.id,
        nama: bill.judul,
        nominal: Math.max(0, Number(bill.nominal || 0)),
        tipe: 'sekali_bayar',
        bulanTerbit,
        tahunTerbit,
        keterangan: bill.keterangan,
      });
    }

    return items;
  }, [routinePosBreakdown, scopedOnceOffBills, currentMonth, currentYear]);

  // Ensure selectedPosKey stays valid if pos list changes
  useEffect(() => {
    if (
      selectedPosKey !== 'ALL' &&
      !allPosIuranList.some((p) => p.key === selectedPosKey)
    ) {
      setSelectedPosKey('ALL');
    }
  }, [allPosIuranList, selectedPosKey]);

  // Helper to resolve once-off bill payment/tagihan for a household (No. KK / Rumah)
  const getOnceOffStatusForResident = (
    w: WargaDirectoryUser,
    pos: MatrixPosItem
  ): 'lunas' | 'menunggu_verifikasi' | 'belum_bayar' => {
    const targetNoKk = getResidentNoKk(w);

    const fromPay = scopedIuranList.find((p) => {
      if (
        p.tipe !== 'sekali_bayar' ||
        p.status === 'dibatalkan' ||
        p.status === 'ditolak'
      ) {
        return false;
      }
      const matchBill =
        p.tagihan_id === pos.rawId ||
        (pos.bulanTerbit &&
          pos.tahunTerbit &&
          p.periode_bulan === pos.bulanTerbit &&
          p.periode_tahun === pos.tahunTerbit);
      if (!matchBill) return false;
      const pNoKk = (p.no_kk || p.no_rumah || '').trim();
      if (targetNoKk && pNoKk === targetNoKk) return true;
      if (isWarga) return false;
      return p.uid_warga === w.uid || p.no_rumah === w.no_rumah;
    });

    if (fromPay?.status === 'lunas') return 'lunas';
    if (fromPay?.status === 'menunggu_verifikasi') return 'menunggu_verifikasi';

    const fromTagihan = scopedTagihanList.find((t) => {
      if (
        t.tipe !== 'sekali_bayar' ||
        t.status === 'dibatalkan' ||
        t.status === 'ditolak'
      ) {
        return false;
      }
      const matchBill =
        t.id.includes(pos.rawId) ||
        t.keterangan?.toLowerCase().includes(pos.nama.toLowerCase());
      if (!matchBill) return false;
      const tNoKk = (t.no_kk || t.no_rumah || '').trim();
      if (targetNoKk && tNoKk === targetNoKk) return true;
      if (t.warga_id === w.uid || t.uid_warga === w.uid) return true;
      if (isWarga) return false;
      return Boolean(w.no_rumah && t.no_rumah === w.no_rumah);
    });

    if (fromTagihan?.status === 'lunas') return 'lunas';
    if (fromTagihan?.status === 'menunggu_verifikasi') return 'menunggu_verifikasi';

    return 'belum_bayar';
  };

  // Evaluate 1 cell (month 1..12 in selectedYear) for a given resident & Pos Iuran
  // strictly reading from rincian_pos snapshots stored on bill/payment documents (plus supplemental bills)
  const evaluateMatrixCell = (
    w: WargaDirectoryUser,
    pos: MatrixPosItem,
    monthNum: number,
    yearNum: number
  ): MatrixCellData => {
    const arrears = residentArrearsMap.get(w.uid);
    const joinedYear = arrears?.joinedYear ?? currentYear;
    const joinedMonth = arrears?.joinedMonth ?? currentMonth;

    const isBeforeJoin =
      yearNum < joinedYear || (yearNum === joinedYear && monthNum < joinedMonth);

    if (pos.nominal <= 0) {
      return {
        month: monthNum,
        status: 'belum_bergabung',
        nominal: 0,
      };
    }

    if (pos.tipe === 'rutin') {
      const cellPeriode = formatPeriodeBulan(yearNum, monthNum);
      const pay = getPaymentForResidentMonth(w, monthNum, yearNum);
      const tagihan = getTagihanForResidentMonth(w, monthNum, yearNum);
      const susulan = getSusulanForResidentMonthAndPos(
        w,
        monthNum,
        yearNum,
        pos.rawId,
        pos.nama
      );
      const lowerPosNama = pos.nama.trim().toLowerCase();

      // Rules: Tanggal Bergabung Warga -> bulan sebelum warga terdaftar ditandai '-'
      // KECUALI jika memang sudah ada tagihan/pembayaran eksplisit yang diterbitkan pada bulan tersebut
      if (isBeforeJoin && !pay && !tagihan && !susulan.pay && !susulan.tagihan) {
        return {
          month: monthNum,
          status: 'belum_bergabung',
          nominal: 0,
        };
      }

      // 1. If main monthly bill or payment exists for this month, inspect its rincian_pos snapshot
      if (pay || tagihan) {
        const docNominal = Number(
          pay?.total_nominal ?? pay?.nominal ?? tagihan?.total_nominal ?? tagihan?.nominal ?? 0
        );
        const snapshotPosList = resolveEffectiveRincianPos(
          pay?.rincian_pos && pay.rincian_pos.length > 0
            ? pay.rincian_pos
            : tagihan?.rincian_pos,
          docNominal,
          routinePosBreakdown,
          cellPeriode
        );

        const matchedSnapshotPos = snapshotPosList.find(
          (item) =>
            (item.id && item.id === pos.rawId) ||
            item.nama.trim().toLowerCase() === lowerPosNama
        );

        if (matchedSnapshotPos) {
          const snapshotNominal = Math.max(0, Number(matchedSnapshotPos.nominal ?? pos.nominal));
          if (pay?.status === 'lunas' || tagihan?.status === 'lunas') {
            return {
              month: monthNum,
              status: 'lunas',
              nominal: snapshotNominal,
            };
          }
          if (
            pay?.status === 'menunggu_verifikasi' ||
            tagihan?.status === 'menunggu_verifikasi'
          ) {
            return {
              month: monthNum,
              status: 'menunggu_verifikasi',
              nominal: snapshotNominal,
            };
          }
          return {
            month: monthNum,
            status: 'tunggak',
            nominal: snapshotNominal,
          };
        }

        // Pos is NOT in rincian_pos of the main bill for this month!
        // Check if a separate supplemental bill (Tagihan Susulan) was issued for this pos in this month:
        if (susulan.pay || susulan.tagihan) {
          const susulanNominal = Math.max(
            0,
            Number(
              susulan.pay?.total_nominal ??
                susulan.pay?.nominal ??
                susulan.tagihan?.total_nominal ??
                susulan.tagihan?.nominal ??
                pos.nominal
            )
          );
          if (susulan.pay?.status === 'lunas' || susulan.tagihan?.status === 'lunas') {
            return {
              month: monthNum,
              status: 'lunas',
              nominal: susulanNominal,
            };
          }
          if (
            susulan.pay?.status === 'menunggu_verifikasi' ||
            susulan.tagihan?.status === 'menunggu_verifikasi'
          ) {
            return {
              month: monthNum,
              status: 'menunggu_verifikasi',
              nominal: susulanNominal,
            };
          }
          return {
            month: monthNum,
            status: 'tunggak',
            nominal: susulanNominal,
          };
        }

        // Neither in main bill's rincian_pos nor has a supplemental bill -> '-' (Belum Berlaku)
        return {
          month: monthNum,
          status: 'belum_berlaku',
          nominal: 0,
        };
      }

      // 2. If no main bill exists yet for this month, check if a supplemental bill exists for this pos
      if (susulan.pay || susulan.tagihan) {
        const susulanNominal = Math.max(
          0,
          Number(
            susulan.pay?.total_nominal ??
              susulan.pay?.nominal ??
              susulan.tagihan?.total_nominal ??
              susulan.tagihan?.nominal ??
              pos.nominal
          )
        );
        if (susulan.pay?.status === 'lunas' || susulan.tagihan?.status === 'lunas') {
          return {
            month: monthNum,
            status: 'lunas',
            nominal: susulanNominal,
          };
        }
        if (
          susulan.pay?.status === 'menunggu_verifikasi' ||
          susulan.tagihan?.status === 'menunggu_verifikasi'
        ) {
          return {
            month: monthNum,
            status: 'menunggu_verifikasi',
            nominal: susulanNominal,
          };
        }
        return {
          month: monthNum,
          status: 'tunggak',
          nominal: susulanNominal,
        };
      }

      // 3. If this routine pos has a berlaku_mulai / created_periode after this cell's month, mark as '-' (Belum Berlaku)
      if (
        (pos.berlaku_mulai && cellPeriode < pos.berlaku_mulai) ||
        (pos.created_periode && cellPeriode <= pos.created_periode)
      ) {
        return {
          month: monthNum,
          status: 'belum_berlaku',
          nominal: 0,
        };
      }

      const isPastOrCurrentMonth =
        yearNum < currentYear || (yearNum === currentYear && monthNum <= currentMonth);

      if (isPastOrCurrentMonth) {
        return {
          month: monthNum,
          status: 'tunggak',
          nominal: pos.nominal,
        };
      }

      return {
        month: monthNum,
        status: 'belum_bergabung',
        nominal: 0,
      };
    }

    // Pos Tagihan Sekali Bayar (Insidental / THR / Renovasi): hanya aktif pada bulan & tahun penerbitannya
    if (isBeforeJoin || pos.tahunTerbit !== yearNum || pos.bulanTerbit !== monthNum) {
      return {
        month: monthNum,
        status: 'belum_bergabung',
        nominal: 0,
      };
    }

    const onceStatus = getOnceOffStatusForResident(w, pos);
    if (onceStatus === 'lunas') {
      return {
        month: monthNum,
        status: 'lunas',
        nominal: pos.nominal,
      };
    }
    if (onceStatus === 'menunggu_verifikasi') {
      return {
        month: monthNum,
        status: 'menunggu_verifikasi',
        nominal: pos.nominal,
      };
    }
    return {
      month: monthNum,
      status: 'tunggak',
      nominal: pos.nominal,
    };
  };

  // Compute full 12-month matrix sections for each Pos Iuran
  const allMatrixSections = useMemo<MatrixPosSectionData[]>(() => {
    return allPosIuranList.map((pos) => {
      const monthlyPaidTotals = Array<number>(12).fill(0);
      const monthlyArrearsTotals = Array<number>(12).fill(0);
      let grandTotalTerbayar = 0;
      let grandTotalTunggakan = 0;
      let grandTotalMenunggu = 0;

      const rows: MatrixHouseholdRow[] = filteredResidents.map((w) => {
        const arrears = residentArrearsMap.get(w.uid);
        const joinedYear = arrears?.joinedYear ?? currentYear;
        const joinedMonth = arrears?.joinedMonth ?? currentMonth;
        const joinedLabel = `${NAMA_BULAN_ID[Math.max(0, joinedMonth - 1)].slice(0, 3)} ${joinedYear}`;

        const cells: MatrixCellData[] = [];
        let totalTerbayar = 0;
        let totalTunggakan = 0;
        let totalMenunggu = 0;

        for (let m = 1; m <= 12; m++) {
          const cell = evaluateMatrixCell(w, pos, m, selectedYear);
          cells.push(cell);
          if (cell.status === 'lunas') {
            totalTerbayar += cell.nominal;
            monthlyPaidTotals[m - 1] += cell.nominal;
          } else if (cell.status === 'tunggak') {
            totalTunggakan += cell.nominal;
            monthlyArrearsTotals[m - 1] += cell.nominal;
          } else if (cell.status === 'menunggu_verifikasi') {
            totalMenunggu += cell.nominal;
          }
        }

        grandTotalTerbayar += totalTerbayar;
        grandTotalTunggakan += totalTunggakan;
        grandTotalMenunggu += totalMenunggu;

        return {
          warga: w,
          noKk: getResidentNoKk(w),
          joinedLabel,
          cells,
          totalTerbayar,
          totalTunggakan,
          totalMenunggu,
        };
      });

      return {
        pos,
        rows,
        monthlyPaidTotals,
        monthlyArrearsTotals,
        grandTotalTerbayar,
        grandTotalTunggakan,
        grandTotalMenunggu,
      };
    });
  }, [
    allPosIuranList,
    filteredResidents,
    residentArrearsMap,
    selectedYear,
    scopedIuranList,
    scopedTagihanList,
    currentMonth,
    currentYear,
  ]);

  const displayedMatrixSections = useMemo<MatrixPosSectionData[]>(() => {
    if (selectedPosKey === 'ALL') return allMatrixSections;
    return allMatrixSections.filter((sec) => sec.pos.key === selectedPosKey);
  }, [allMatrixSections, selectedPosKey]);

  // Export Matriks Excel (.xlsx) with sheets per Pos Iuran
  const handleExportMatrixExcel = () => {
    if (displayedMatrixSections.length === 0) return;
    const wb = XLSX.utils.book_new();
    const usedSheetNames = new Set<string>();

    displayedMatrixSections.forEach((sec, idx) => {
      const sheetRows: (string | number)[][] = [
        [
          `LAPORAN MATRIKS TAHUNAN POS IURAN — ${perumahan.nama_perumahan.toUpperCase()} (${perumahan.rt_rw})`,
        ],
        [
          `Pos Iuran: ${sec.pos.nama} (${
            sec.pos.tipe === 'rutin' ? 'Iuran Rutin Bulanan' : 'Tagihan Sekali Bayar / Insidental'
          })`,
        ],
        [
          `Tarif Pos: ${formatRupiah(sec.pos.nominal)} | Tahun: ${selectedYear} | Isolasi Perumahan ID: ${perumahan.id}`,
        ],
        [],
        [
          'Blok / No. Rumah',
          'Nama Kepala Keluarga',
          'No. KK',
          'Mulai Bergabung',
          ...NAMA_BULAN_ID.map((m) => m.slice(0, 3)),
          'Total Terbayar (Rp)',
          'Total Tunggakan (Rp)',
        ],
      ];

      sec.rows.forEach((row) => {
        const monthValues = row.cells.map((c) => {
          if (c.status === 'lunas') return `✓ ${formatRupiah(c.nominal)}`;
          if (c.status === 'tunggak') return `✗ (${formatRupiah(c.nominal)})`;
          if (c.status === 'menunggu_verifikasi') return `⏳ (${formatRupiah(c.nominal)})`;
          return '-';
        });

        sheetRows.push([
          row.warga.no_rumah,
          row.warga.nama,
          row.noKk,
          row.joinedLabel,
          ...monthValues,
          row.totalTerbayar,
          row.totalTunggakan,
        ]);
      });

      // Footer row summing paid income per month & total per pos
      sheetRows.push([
        'TOTAL PEMASUKAN LUNAS',
        `Pos: ${sec.pos.nama}`,
        '',
        '',
        ...sec.monthlyPaidTotals,
        sec.grandTotalTerbayar,
        sec.grandTotalTunggakan,
      ]);

      const ws = XLSX.utils.aoa_to_sheet(sheetRows);
      ws['!cols'] = [
        { wch: 16 },
        { wch: 24 },
        { wch: 18 },
        { wch: 15 },
        ...NAMA_BULAN_ID.map(() => ({ wch: 14 })),
        { wch: 18 },
        { wch: 18 },
      ];

      const cleanBase = sec.pos.nama
        .replace(/[\\/?*[\]:]/g, ' ')
        .trim()
        .slice(0, 25);
      let sheetName = cleanBase || `Pos_${idx + 1}`;
      if (usedSheetNames.has(sheetName)) {
        sheetName = `${sheetName.slice(0, 22)}_${idx + 1}`;
      }
      usedSheetNames.add(sheetName);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
    });

    const posSlug =
      selectedPosKey === 'ALL'
        ? 'Semua_Pos'
        : (displayedMatrixSections[0]?.pos.nama || 'Pos').replace(/\s+/g, '_');

    XLSX.writeFile(
      wb,
      `Laporan_Matriks_Tahunan_${perumahan.id}_${selectedYear}_${posSlug}.xlsx`
    );
  };

  // Current resident's paid receipt for selectedMonth & selectedYear (for quick Struk / Kuitansi Lunas card)
  const currentWargaPaidMonthReceipt = useMemo(() => {
    if (!isWarga || !currentWargaTarget) return null;
    const paySelected = getPaymentForResidentMonth(
      currentWargaTarget,
      selectedMonth,
      selectedYear
    );
    if (paySelected?.status === 'lunas') return paySelected;
    const payCurrent = getPaymentForResidentMonth(
      currentWargaTarget,
      currentMonth,
      currentYear
    );
    if (payCurrent?.status === 'lunas') return payCurrent;
    return null;
  }, [
    isWarga,
    currentWargaTarget,
    selectedMonth,
    selectedYear,
    currentMonth,
    currentYear,
    scopedIuranList,
    scopedTagihanList,
  ]);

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
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              {isWarga ? 'Iuran & Riwayat Rumah Tangga Saya' : 'Laporan Iuran Bulanan & Tahunan'}
            </h2>
            {!isWarga && (
              <span className="px-2 py-0.5 text-[11px] font-mono font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-md">
                Isolasi: {perumahan.id}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Tarif rutin saat ini:{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {formatRupiah(tarifBulanan)}
            </span>{' '}
            per bulan
            {isWarga && currentWargaTarget && (
              <>
                <span aria-hidden="true" className="mx-2">·</span>
                <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                  <Home className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>Rumah {currentWargaTarget.no_rumah}</span>
                  {currentUserNoKk && (
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      (No. KK: {currentUserNoKk})
                    </span>
                  )}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
          <div className="flex flex-wrap sm:inline-flex gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-full sm:w-auto max-w-full">
            <button
              type="button"
              onClick={() => setViewMode('bulanan')}
              className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer text-center ${
                viewMode === 'bulanan'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {isWarga ? 'Status Bulanan' : 'Bulanan (+ Kasir)'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('matriks')}
              className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer text-center ${
                viewMode === 'matriks'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Laporan Matriks Tahunan
            </button>
          </div>

          {isPengurus && (
            <>
              <button
                type="button"
                onClick={openGenerateMassalModal}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-200 shrink-0" />
                <span>Generate Tagihan Massal 1 Bulan</span>
              </button>

              <button
                type="button"
                disabled={tarifBulanan <= 0}
                onClick={() => openKasirModalForResident()}
                title={tarifBulanan <= 0 ? 'Atur tarif iuran bulanan terlebih dahulu di Pengaturan' : undefined}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>+ Kasir (Multi-Bulan)</span>
              </button>
            </>
          )}

          {!isWarga && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Export CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* Info Notice when Monthly Tariff is Rp 0 */}
      {tarifBulanan <= 0 && (
        <section className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 text-sm text-slate-700 dark:text-slate-300">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            Tarif Iuran Rutin Belum Ditetapkan (Rp 0)
          </p>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isPengurus
              ? 'Tarif iuran bulanan perumahan saat ini Rp 0. Riwayat dan tagihan warga dimulai dari 0 sampai Anda mengisi Pos & Nominal Iuran di menu Pengaturan > 3. Pos Iuran & Sekali Bayar.'
              : 'Pengurus lingkungan belum menetapkan nominal iuran bulanan (saat ini Rp 0). Riwayat kewajiban tagihan Anda saat ini kosong (Rp 0).'}
          </p>
        </section>
      )}

      {/* Arrears Warning Banner & Obligation Summary for Personal Household (Warga & Pengurus) */}
      {(isWarga || isPengurus) &&
        currentWargaTarget &&
        wargaArrearsInfo &&
        wargaArrearsInfo.tunggakanList.length > 0 && (
          <section className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-sm text-amber-950 dark:text-amber-200">
                {isPengurus && (
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                    Iuran Pribadi Pengurus · Rumah {currentWargaTarget.no_rumah} (No. KK:{' '}
                    <span className="font-mono">{getResidentNoKk(currentWargaTarget) || currentUserNoKk}</span>)
                  </p>
                )}
                <p className="font-semibold">
                  Perhatian: Rumah Anda memiliki tunggakan {wargaArrearsInfo.tunggakanList.length}{' '}
                  bulan (
                  {wargaArrearsInfo.tunggakanList
                    .map((t) => `${NAMA_BULAN_ID[t.bulan - 1]} ${t.tahun}`)
                    .join(', ')}
                  ) sebesar{' '}
                  <span className="font-mono font-bold">
                    {formatRupiah(wargaArrearsInfo.totalTunggakan)}
                  </span>
                  .
                </p>
                <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-300">
                  {wargaArrearsInfo.isCurrentUnpaid ? (
                    <>
                      Total kewajiban termasuk bulan ini ({NAMA_BULAN_ID[currentMonth - 1]} {currentYear}):{' '}
                      <span className="font-mono font-bold text-amber-950 dark:text-amber-100">
                        {formatRupiah(wargaArrearsInfo.totalKewajibanSaatIni)}
                      </span>
                      . Pembayaran dilakukan berurutan mulai dari bulan tertua (FIFO).
                    </>
                  ) : (
                    <>
                      Iuran bulan berjalan ({NAMA_BULAN_ID[currentMonth - 1]} {currentYear}) sudah tercatat. Pembayaran tunggakan dilakukan berurutan mulai dari bulan tertua (FIFO).
                    </>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openWargaMultiMonthModal()}
              className="w-full md:w-auto shrink-0 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer"
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>
                {wargaArrearsInfo.isCurrentUnpaid
                  ? 'Lunasi Tunggakan & Bulan Ini'
                  : 'Lunasi Tunggakan Sekarang'}
              </span>
            </button>
          </section>
        )}

      {/* Personal Household Quick Summary Card when no arrears (Warga & Pengurus) */}
      {(isWarga || isPengurus) &&
        currentWargaTarget &&
        wargaArrearsInfo &&
        wargaArrearsInfo.tunggakanList.length === 0 && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isPengurus
                  ? `Iuran Pribadi Pengurus · Rumah ${currentWargaTarget.no_rumah}`
                  : 'Status Kewajiban Rumah Tangga'}{' '}
                (No. KK:{' '}
                <span className="font-mono break-all">
                  {getResidentNoKk(currentWargaTarget) || currentUserNoKk}
                </span>
                )
              </p>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tidak ada tunggakan bulan sebelumnya.{' '}
                {tarifBulanan <= 0 && !wargaArrearsInfo.isCurrentUnpaid ? (
                  <span className="text-slate-600 dark:text-slate-400">
                    Belum ada tagihan iuran rutin (tarif lingkungan saat ini Rp 0).
                  </span>
                ) : wargaArrearsInfo.isCurrentUnpaid ? (
                  <span className="text-amber-700 dark:text-amber-400">
                    Tagihan bulan berjalan ({NAMA_BULAN_ID[currentMonth - 1]} {currentYear}):{' '}
                    <span className="font-mono">
                      {formatRupiah(wargaArrearsInfo.tagihanBulanBerjalan)}
                    </span>
                  </span>
                ) : (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Iuran bulan {NAMA_BULAN_ID[currentMonth - 1]} {currentYear} sudah dibayar.
                  </span>
                )}
              </p>
            </div>
            {wargaArrearsInfo.fifoOptions.length > 0 && (
              <button
                type="button"
                onClick={() => openWargaMultiMonthModal()}
                className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                <CreditCard className="w-4 h-4 shrink-0" />
                <span>
                  {wargaArrearsInfo.isCurrentUnpaid
                    ? isPengurus
                      ? 'Bayar Iuran Pribadi'
                      : 'Bayar Iuran Bulan Ini / Multi-Bulan'
                    : 'Bayar Iuran di Muka'}
                </span>
              </button>
            )}
          </section>
        )}

      {/* Struk / Kuitansi Pembayaran Lunas Warga dengan Rincian Item Pos Penyusun dari Snapshot rincian_pos */}
      {isWarga &&
        currentWargaPaidMonthReceipt &&
        (() => {
          const matchedTagihan = currentWargaTarget
            ? getTagihanForResidentMonth(
                currentWargaTarget,
                currentWargaPaidMonthReceipt.periode_bulan,
                currentWargaPaidMonthReceipt.periode_tahun
              )
            : undefined;
          const snapshotPosItems = getReceiptRincianPos(
            currentWargaPaidMonthReceipt,
            matchedTagihan,
            currentWargaTarget
          );
          const totalReceiptNominal =
            currentWargaPaidMonthReceipt.total_nominal ??
            currentWargaPaidMonthReceipt.nominal ??
            tarifBulanan;

          return (
            <section className="bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-2 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-700 rounded-md">
                    <Receipt className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-300" />
                    <span>
                      Struk / Kuitansi Lunas —{' '}
                      {NAMA_BULAN_ID[currentWargaPaidMonthReceipt.periode_bulan - 1]}{' '}
                      {currentWargaPaidMonthReceipt.periode_tahun}
                    </span>
                  </span>
                  <span className="text-xs text-slate-600 dark:text-slate-300 font-mono break-all">
                    Rumah {currentWargaPaidMonthReceipt.no_rumah} · No. KK:{' '}
                    {currentWargaPaidMonthReceipt.no_kk || currentUserNoKk}
                  </span>
                </div>

                {snapshotPosItems.length > 0 && (
                  <div className="bg-white/90 dark:bg-slate-900/90 border border-emerald-200/90 dark:border-emerald-800 rounded-lg p-3 w-full max-w-md space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Rincian Pos Iuran Rutin Bulanan (Snapshot Tagihan):
                    </p>
                    {snapshotPosItems.map((pos, idx) => (
                      <div
                        key={pos.id || `${pos.nama}_${idx}`}
                        className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300"
                      >
                        <span className="min-w-0 break-words">{pos.nama}:</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 shrink-0">
                          {formatRupiah(pos.nominal)}
                        </span>
                      </div>
                    ))}
                    <div className="pt-1.5 mt-1 border-t border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2 text-xs font-semibold text-emerald-950 dark:text-emerald-200">
                      <span>Total Nominal Dibayarkan</span>
                      <span className="font-mono tabular-nums text-sm font-bold text-emerald-800 dark:text-emerald-300 shrink-0">
                        {formatRupiah(totalReceiptNominal)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="w-full md:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setReceiptTarget(currentWargaPaidMonthReceipt)}
                    className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <span>Lihat / Cetak Kuitansi Lunas</span>
                  </button>
                </div>
              </section>
            );
          })()}

      {feedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-sm text-emerald-900 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {/* Pending Verification Queue for Pengurus (Grouped by Batch / Multi-Month Bundle) */}
      {isPengurus && pendingBundles.length > 0 && (
        <section className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
            Menunggu Verifikasi Pembayaran ({pendingBundles.length} Transaksi)
          </h3>
          <div className="divide-y divide-amber-200/80 dark:divide-amber-800/70">
            {pendingBundles.map((bundle) => (
              <div
                key={bundle.bundleId}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-sm space-y-0.5 min-w-0 break-words">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {bundle.no_rumah} ({bundle.nama_warga}) -{' '}
                    <span className="text-emerald-800 dark:text-emerald-300">
                      {bundle.tipe === 'rutin'
                        ? formatBundlePeriodSummary(bundle.payments)
                        : 'Tagihan Sekali Bayar'}
                    </span>{' '}
                    -{' '}
                    <span className="font-mono tabular-nums font-bold">
                      {formatRupiah(bundle.totalNominal)}
                    </span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 break-all">
                    No. KK: <span className="font-mono">{bundle.no_kk}</span>
                    <span aria-hidden="true" className="mx-1.5">·</span>
                    <span>Dikirim {formatDateTimeId(bundle.created_at)}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                  {bundle.bukti_url && (
                    <a
                      href={bundle.bukti_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <span>Lihat Bukti</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={busyId === bundle.bundleId}
                    onClick={() => void handleVerifyBundle(bundle, 'lunas')}
                    className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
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
                    className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 flex-1 min-w-0">
            {viewMode === 'bulanan' && (
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {NAMA_BULAN_ID.map((name, idx) => (
                  <option key={name} value={idx + 1}>
                    {name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">Tahun:</label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="flex-1 sm:flex-none max-w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            {viewMode === 'matriks' && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 w-full sm:w-auto min-w-0">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">Pos Iuran:</label>
                <select
                  value={selectedPosKey}
                  onChange={(e) => setSelectedPosKey(e.target.value)}
                  className="w-full sm:w-auto sm:min-w-[230px] max-w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm font-medium border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="ALL">
                    Semua Pos Iuran ({allPosIuranList.length} Pos)
                  </option>
                  {allPosIuranList.some((p) => p.tipe === 'rutin') && (
                    <optgroup label="Pos Iuran Rutin Bulanan">
                      {allPosIuranList
                        .filter((p) => p.tipe === 'rutin')
                        .map((pos) => (
                          <option key={pos.key} value={pos.key}>
                            [Rutin] {pos.nama} ({formatRupiah(pos.nominal)}/bln)
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {allPosIuranList.some((p) => p.tipe === 'sekali_bayar') && (
                    <optgroup label="Pos Tagihan Sekali Bayar (Insidental)">
                      {allPosIuranList
                        .filter((p) => p.tipe === 'sekali_bayar')
                        .map((pos) => (
                          <option key={pos.key} value={pos.key}>
                            [Sekali Bayar] {pos.nama} ({formatRupiah(pos.nominal)})
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>
            )}

            {!isWarga && viewMode === 'bulanan' && (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="w-full sm:w-auto max-w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="semua">Semua Status</option>
                <option value="lunas">Lunas</option>
                <option value="menunggu">Menunggu Verifikasi</option>
                <option value="belum">Belum Bayar</option>
              </select>
            )}

            {!isWarga && (
              <div className="relative w-full sm:flex-1 min-w-0 sm:min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama kepala keluarga, blok/no. rumah, atau No. KK..."
                  className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>
            )}
          </div>

          {/* Export Excel & Cetak PDF LPJ buttons in top-right of Laporan Matriks Tahunan */}
          {viewMode === 'matriks' && (
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportMatrixExcel}
                disabled={displayedMatrixSections.length === 0}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span>Export Matriks Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPrintLpjModal(true)}
                disabled={displayedMatrixSections.length === 0}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-200" />
                <span>Cetak / Simpan PDF LPJ</span>
              </button>
            </div>
          )}
        </div>

        {/* Quick Pos Tabs and Status Legend when in Laporan Matriks Tahunan */}
        {viewMode === 'matriks' && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedPosKey('ALL')}
                className={`min-h-[38px] sm:min-h-[32px] px-2.5 py-1 rounded-md font-medium border cursor-pointer ${
                  selectedPosKey === 'ALL'
                    ? 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                Semua Pos Iuran ({allPosIuranList.length})
              </button>
              {allPosIuranList.map((pos) => (
                <button
                  key={pos.key}
                  type="button"
                  onClick={() => setSelectedPosKey(pos.key)}
                  className={`min-h-[38px] sm:min-h-[32px] px-2.5 py-1 rounded-md font-medium border cursor-pointer text-left ${
                    selectedPosKey === pos.key
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{pos.nama}</span>{' '}
                  <span className="font-mono text-[11px] opacity-85">
                    ({formatRupiah(pos.nominal)})
                  </span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-bold">
                  ✓
                </span>
                <span>Lunas (+ Nominal Pos)</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300 font-bold">
                  ✗
                </span>
                <span>Tunggak</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold">
                  ⏳
                </span>
                <span>Menunggu Verifikasi</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                  -
                </span>
                <span>Belum Bergabung / Belum Berlaku</span>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Table View */}
      {viewMode === 'bulanan' ? (
        <>
          {/* Mobile Cards View (<768px) */}
          <div className="md:hidden space-y-3">
            {filteredResidents.map((w) => {
              const pay = getPaymentForResidentMonth(w, selectedMonth, selectedYear);
              const tagihan = getTagihanForResidentMonth(w, selectedMonth, selectedYear);
              const arrears = residentArrearsMap.get(w.uid);
              const tunggakanCount = arrears?.tunggakanList.length || 0;
              const tunggakanMonthsText = arrears?.tunggakanList
                .map((t) => `${NAMA_BULAN_ID[t.bulan - 1].slice(0, 3)} ${t.tahun}`)
                .join(', ');
              const kasirDefaultCount = arrears?.defaultRequiredCount || 1;
              const isOwnRow = Boolean(
                currentWargaTarget &&
                  (w.uid === currentWargaTarget.uid ||
                    (currentUserNoKk && getResidentNoKk(w) === currentUserNoKk))
              );
              const isSelectedPeriodPast =
                selectedYear < currentYear ||
                (selectedYear === currentYear && selectedMonth < currentMonth);
              const joinedYear = arrears?.joinedYear ?? currentYear;
              const joinedMonth = arrears?.joinedMonth ?? currentMonth;
              const isBeforeJoin =
                selectedYear < joinedYear ||
                (selectedYear === joinedYear && selectedMonth < joinedMonth);
              const effectiveNominal = pay
                ? pay.nominal
                : tagihan
                ? tagihan.nominal
                : isBeforeJoin || tarifBulanan <= 0
                ? 0
                : tarifBulanan;
              const rowPosSnapshot =
                pay || tagihan ? getReceiptRincianPos(pay, tagihan, w) : [];

              return (
                <div
                  key={w.uid}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-block font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100">
                        {w.no_rumah}
                      </span>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 break-words">
                        {w.nama}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                        No. KK: {getResidentNoKk(w)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      {pay?.status === 'lunas' ? (
                        <span className="inline-block text-xs px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 font-semibold">
                          Lunas
                        </span>
                      ) : pay?.status === 'menunggu_verifikasi' ? (
                        <span className="inline-block text-xs px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 font-semibold">
                          Menunggu Verifikasi
                        </span>
                      ) : tagihan?.status === 'belum_bayar' ? (
                        isSelectedPeriodPast ? (
                          <span className="inline-block text-[11px] px-2 py-0.5 font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded">
                            Menunggak
                          </span>
                        ) : (
                          <span className="inline-block text-[11px] px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded">
                            Belum Bayar
                          </span>
                        )
                      ) : tarifBulanan <= 0 ? (
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                          Belum Ada Tagihan
                        </span>
                      ) : isBeforeJoin ? (
                        <span className="text-xs text-slate-400 dark:text-slate-500">
                          Belum Bergabung
                        </span>
                      ) : isSelectedPeriodPast ? (
                        <span className="inline-block text-[11px] px-2 py-0.5 font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded">
                          Menunggak
                        </span>
                      ) : (
                        <span className="text-xs text-red-700 dark:text-red-400 font-medium">
                          Belum Bayar
                        </span>
                      )}
                      <p className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100 mt-1">
                        {formatRupiah(effectiveNominal)}
                      </p>
                    </div>
                  </div>

                  {tunggakanCount > 0 && (
                    <div className="p-2.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg text-xs">
                      <span className="font-semibold text-red-800 dark:text-red-300">
                        {tunggakanCount} Bln Menunggak ({formatRupiah(arrears?.totalTunggakan || 0)})
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 ml-1">
                        · {tunggakanMonthsText}
                      </span>
                    </div>
                  )}

                  {(pay?.status === 'lunas' || tagihan) && rowPosSnapshot.length > 0 && (
                    <div className="bg-slate-50 dark:bg-slate-800/60 rounded-lg p-2.5 space-y-1 text-xs">
                      {rowPosSnapshot.map((pos, idx) => (
                        <div
                          key={pos.id || `${pos.nama}_${idx}`}
                          className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300"
                        >
                          <span className="min-w-0 break-words">{pos.nama}</span>
                          <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 shrink-0">
                            {formatRupiah(pos.nominal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">
                      Metode:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {pay
                          ? pay.metode === 'tunai'
                            ? 'Tunai'
                            : 'Transfer / QRIS'
                          : tagihan
                          ? 'Tagihan Terdaftar'
                          : '-'}
                      </strong>
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5 w-full min-[420px]:w-auto">
                      {isPengurus ? (
                        <>
                          {!pay &&
                            (tarifBulanan > 0 || Boolean(tagihan)) &&
                            (!isBeforeJoin || Boolean(tagihan)) && (
                              <>
                                {isOwnRow && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openWargaMultiMonthModal(selectedMonth, selectedYear)
                                    }
                                    className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold text-amber-950 dark:text-amber-100 bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700 rounded-lg hover:bg-amber-200 dark:hover:bg-amber-900 cursor-pointer"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    <span>Bayar Pribadi</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openKasirModalForResident(w)}
                                  className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>
                                    {tunggakanCount > 0
                                      ? `+ Kasir (${kasirDefaultCount} Bln)`
                                      : '+ Kasir Tunai'}
                                  </span>
                                </button>
                              </>
                            )}
                          {pay?.status === 'lunas' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setReceiptTarget(pay)}
                                className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>Struk</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidTarget(pay);
                                  setVoidReason('');
                                }}
                                className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Void</span>
                              </button>
                            </>
                          )}
                        </>
                      ) : isWarga ? (
                        !pay ? (
                          (tarifBulanan > 0 || Boolean(tagihan)) &&
                          (!isBeforeJoin || Boolean(tagihan)) ? (
                            <button
                              type="button"
                              onClick={() => openWargaMultiMonthModal(selectedMonth, selectedYear)}
                              className="w-full min-[420px]:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Bayar / Konfirmasi</span>
                            </button>
                          ) : null
                        ) : pay.status === 'lunas' ? (
                          <button
                            type="button"
                            onClick={() => setReceiptTarget(pay)}
                            className="w-full min-[420px]:w-auto inline-flex items-center justify-center gap-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                          >
                            <Receipt className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                            <span>Lihat Kuitansi</span>
                          </button>
                        ) : (
                          <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                            Diproses Bendahara
                          </span>
                        )
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">Rumah</th>
                <th className="py-3 px-4 font-semibold">Nama Warga</th>
                <th className="py-3 px-4 font-semibold">Info Tunggakan</th>
                <th className="py-3 px-4 font-semibold">
                  Status ({NAMA_BULAN_ID[selectedMonth - 1]})
                </th>
                <th className="py-3 px-4 font-semibold text-right">Nominal & Rincian Pos</th>
                <th className="py-3 px-4 font-semibold">Metode</th>
                <th className="py-3 px-4 font-semibold text-right">
                  {isPengurus ? 'Aksi Kasir' : 'Pembayaran / Kuitansi'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredResidents.map((w) => {
                const pay = getPaymentForResidentMonth(w, selectedMonth, selectedYear);
                const tagihan = getTagihanForResidentMonth(w, selectedMonth, selectedYear);
                const arrears = residentArrearsMap.get(w.uid);
                const tunggakanCount = arrears?.tunggakanList.length || 0;
                const tunggakanMonthsText = arrears?.tunggakanList
                  .map((t) => `${NAMA_BULAN_ID[t.bulan - 1].slice(0, 3)} ${t.tahun}`)
                  .join(', ');
                const kasirDefaultCount = arrears?.defaultRequiredCount || 1;
                const isOwnRow = Boolean(
                  currentWargaTarget &&
                    (w.uid === currentWargaTarget.uid ||
                      (currentUserNoKk && getResidentNoKk(w) === currentUserNoKk))
                );
                const isSelectedPeriodPast =
                  selectedYear < currentYear ||
                  (selectedYear === currentYear && selectedMonth < currentMonth);
                const joinedYear = arrears?.joinedYear ?? currentYear;
                const joinedMonth = arrears?.joinedMonth ?? currentMonth;
                const isBeforeJoin =
                  selectedYear < joinedYear ||
                  (selectedYear === joinedYear && selectedMonth < joinedMonth);
                const effectiveNominal = pay
                  ? pay.nominal
                  : tagihan
                  ? tagihan.nominal
                  : isBeforeJoin || tarifBulanan <= 0
                  ? 0
                  : tarifBulanan;

                return (
                  <tr key={w.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {w.no_rumah}
                    </td>
                    <td className="py-3 px-4 text-slate-900 dark:text-slate-100">
                      <p className="font-medium">{w.nama}</p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        No. KK: {getResidentNoKk(w)}
                      </p>
                      {tagihan && (
                        <p
                          className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-0.5 truncate max-w-[240px]"
                          title={`ID Dokumen Deterministik: ${tagihan.id}`}
                        >
                          ID: {tagihan.id}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {tunggakanCount > 0 ? (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-md">
                            <span>{tunggakanCount} Bln Menunggak</span>
                            <span className="font-mono">
                              ({formatRupiah(arrears?.totalTunggakan || 0)})
                            </span>
                          </span>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {tunggakanMonthsText}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          Tidak Ada Tunggakan
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {pay?.status === 'lunas' ? (
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Lunas</span>
                      ) : pay?.status === 'menunggu_verifikasi' ? (
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">Menunggu Verifikasi</span>
                      ) : tagihan?.status === 'belum_bayar' ? (
                        isSelectedPeriodPast ? (
                          <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded">
                            Menunggak · Tagihan Terbit
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded">
                            Tagihan Terbit · Belum Bayar
                          </span>
                        )
                      ) : tarifBulanan <= 0 ? (
                        <span className="text-slate-500 dark:text-slate-400 font-medium">Belum Ada Tagihan</span>
                      ) : isBeforeJoin ? (
                        <span className="text-slate-400 dark:text-slate-500">Belum Bergabung (-)</span>
                      ) : isSelectedPeriodPast ? (
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded">
                          Menunggak
                        </span>
                      ) : (
                        <span className="text-red-700 dark:text-red-400 font-medium">Belum Bayar</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-900 dark:text-slate-100">
                      {/* Rincian Otomatis Item Pos Penyusun dari Snapshot rincian_pos pada dokumen tagihan / pembayaran */}
                      {(() => {
                        const rowPosSnapshot =
                          pay || tagihan ? getReceiptRincianPos(pay, tagihan, w) : [];
                        return (
                          <>
                            {(pay?.status === 'lunas' || tagihan) && rowPosSnapshot.length > 0 && (
                              <div className="mb-1 pb-1 border-b border-slate-200/80 dark:border-slate-700 space-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                {rowPosSnapshot.map((pos, idx) => (
                                  <div
                                    key={pos.id || `${pos.nama}_${idx}`}
                                    className="flex items-center justify-end gap-2 whitespace-nowrap"
                                  >
                                    <span>{pos.nama}:</span>
                                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                      {formatRupiah(pos.nominal)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                              {formatRupiah(effectiveNominal)}
                            </div>
                          </>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {pay
                        ? pay.metode === 'tunai'
                          ? 'Tunai'
                          : 'Transfer / QRIS'
                        : tagihan
                        ? 'Tagihan Terdaftar'
                        : '-'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isPengurus ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!pay &&
                            (tarifBulanan > 0 || Boolean(tagihan)) &&
                            (!isBeforeJoin || Boolean(tagihan)) && (
                              <>
                                {isOwnRow && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openWargaMultiMonthModal(selectedMonth, selectedYear)
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-950 dark:text-amber-100 bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700 rounded-lg hover:bg-amber-200 dark:hover:bg-amber-900 cursor-pointer"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    <span>Bayar Pribadi</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openKasirModalForResident(w)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>
                                    {tunggakanCount > 0
                                      ? `+ Kasir (${kasirDefaultCount} Bln)`
                                      : '+ Kasir Tunai'}
                                  </span>
                                </button>
                              </>
                            )}
                          {pay?.status === 'lunas' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setReceiptTarget(pay)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>Struk</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidTarget(pay);
                                  setVoidReason('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Batalkan (Void)</span>
                              </button>
                            </>
                          )}
                        </div>
                      ) : isWarga ? (
                        !pay ? (
                          (tarifBulanan > 0 || Boolean(tagihan)) &&
                          (!isBeforeJoin || Boolean(tagihan)) ? (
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
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">-</span>
                          )
                        ) : pay.status === 'lunas' ? (
                          <div className="inline-flex items-center justify-end gap-2">
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Lunas</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setReceiptTarget(pay)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                            >
                              <Receipt className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                              <span>Kuitansi</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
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
        </>
      ) : (
        <div className="space-y-6">
          {displayedMatrixSections.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Belum Ada Pos Iuran Rutin maupun Sekali Bayar
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Tambahkan Pos Iuran Rutin (misal: Iuran Warga, Iuran Keamanan) atau Tagihan Sekali Bayar pada menu Pengaturan &gt; 3. Pos Iuran &amp; Sekali Bayar untuk melihat Laporan Matriks Tahunan per Pos.
              </p>
            </div>
          ) : (
            displayedMatrixSections.map((sec) => (
              <section
                key={sec.pos.key}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-2xs"
              >
                {/* Section Header per Pos Iuran */}
                <div className="px-4 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
                          sec.pos.tipe === 'rutin'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        }`}
                      >
                        {sec.pos.tipe === 'rutin'
                          ? 'Pos Iuran Rutin Bulanan'
                          : `Tagihan Sekali Bayar (${
                              sec.pos.bulanTerbit
                                ? `${NAMA_BULAN_ID[sec.pos.bulanTerbit - 1]} ${sec.pos.tahunTerbit}`
                                : 'Insidental'
                            })`}
                      </span>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                        {sec.pos.nama}
                      </h3>
                      <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded">
                        Tarif Pos: {formatRupiah(sec.pos.nominal)}
                        {sec.pos.tipe === 'rutin' ? '/bulan' : ''}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {sec.pos.tipe === 'rutin'
                        ? `Pemecahan otomatis dari tagihan rutin gabungan (${formatRupiah(
                            tarifBulanan
                          )}/bln) ke pos ${sec.pos.nama} (${formatRupiah(
                            sec.pos.nominal
                          )}/bln) · Tahun ${selectedYear}`
                        : `Laporan matriks tagihan sekali bayar untuk pos ${sec.pos.nama} pada bulan penerbitannya · Tahun ${selectedYear}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
                    <div className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg">
                      <span className="text-emerald-800 dark:text-emerald-300">Total Pemasukan Lunas: </span>
                      <span className="font-mono font-bold text-emerald-950 dark:text-emerald-200">
                        {formatRupiah(sec.grandTotalTerbayar)}
                      </span>
                    </div>
                    <div className="px-3 py-1.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg">
                      <span className="text-red-800 dark:text-red-300">Total Tunggakan Pos: </span>
                      <span className="font-mono font-bold text-red-900 dark:text-red-200">
                        {formatRupiah(sec.grandTotalTunggakan)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 12-Month Matrix Table (Jan - Des) */}
                <p className="md:hidden px-4 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
                  Geser tabel ke samping untuk melihat bulan Jan–Des →
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        <th className="py-2.5 px-3 font-semibold md:sticky md:left-0 z-20 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 min-w-[110px]">
                          Blok / No. Rumah
                        </th>
                        <th className="py-2.5 px-3 font-semibold md:sticky md:left-[110px] z-20 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 min-w-[180px]">
                          Nama Kepala Keluarga
                        </th>
                        {NAMA_BULAN_ID.map((m) => (
                          <th
                            key={m}
                            className="py-2.5 px-2 font-semibold text-center border-r border-slate-200/70 dark:border-slate-700/70 min-w-[82px]"
                          >
                            {m.slice(0, 3)}
                          </th>
                        ))}
                        <th className="py-2.5 px-3 font-semibold text-right bg-emerald-50/70 dark:bg-emerald-950/60 text-emerald-950 dark:text-emerald-200 border-l border-slate-200 dark:border-slate-700 min-w-[125px]">
                          Total Terbayar
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-right bg-red-50/70 dark:bg-red-950/60 text-red-950 dark:text-red-200 border-l border-slate-200 dark:border-slate-700 min-w-[125px]">
                          Total Tunggakan
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {sec.rows.map((row) => (
                        <tr key={row.warga.uid} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/80 group">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-slate-100 md:sticky md:left-0 z-10 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                            {row.warga.no_rumah}
                          </td>
                          <td className="py-2.5 px-3 md:sticky md:left-[110px] z-10 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{row.warga.nama}</p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                              KK: {row.noKk} · Masuk: {row.joinedLabel}
                            </p>
                          </td>
                          {row.cells.map((cell) => {
                            const monthName = NAMA_BULAN_ID[cell.month - 1];
                            return (
                              <td
                                key={cell.month}
                                className="py-2 px-1.5 text-center border-r border-slate-100 dark:border-slate-800 whitespace-nowrap align-middle"
                              >
                                {cell.status === 'lunas' ? (
                                  <div
                                    className="inline-flex flex-col items-center justify-center px-1.5 py-1 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 min-w-[68px]"
                                    title={`Lunas · ${sec.pos.nama} (${monthName} ${selectedYear}): ${formatRupiah(
                                      cell.nominal
                                    )}`}
                                  >
                                    <span className="text-[11px] font-bold leading-none text-emerald-700 dark:text-emerald-300">
                                      ✓ Lunas
                                    </span>
                                    <span className="font-mono text-[10px] font-semibold mt-0.5">
                                      {formatRupiah(cell.nominal)}
                                    </span>
                                  </div>
                                ) : cell.status === 'tunggak' ? (
                                  (isWarga ||
                                    (isPengurus &&
                                      Boolean(
                                        currentWargaTarget &&
                                          (row.warga.uid === currentWargaTarget.uid ||
                                            (currentUserNoKk && row.noKk === currentUserNoKk))
                                      ))) &&
                                  sec.pos.tipe === 'rutin' ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openWargaMultiMonthModal(cell.month, selectedYear)
                                      }
                                      title={`Tunggak ${monthName} ${selectedYear} (${formatRupiah(
                                        cell.nominal
                                      )}) — Klik untuk bayar`}
                                      className="inline-flex flex-col items-center justify-center px-1.5 py-1 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/60 min-w-[68px] cursor-pointer"
                                    >
                                      <span className="text-xs font-bold leading-none">✗</span>
                                      <span className="font-mono text-[10px] mt-0.5">
                                        {formatRupiah(cell.nominal)}
                                      </span>
                                    </button>
                                  ) : (
                                    <div
                                      className="inline-flex flex-col items-center justify-center px-1.5 py-1 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 min-w-[68px]"
                                      title={`Tunggak / Belum Bayar · ${sec.pos.nama} (${monthName} ${selectedYear}): ${formatRupiah(
                                        cell.nominal
                                      )}`}
                                    >
                                      <span className="text-xs font-bold leading-none">✗</span>
                                      <span className="font-mono text-[10px] mt-0.5">
                                        {formatRupiah(cell.nominal)}
                                      </span>
                                    </div>
                                  )
                                ) : cell.status === 'menunggu_verifikasi' ? (
                                  <div
                                    className="inline-flex flex-col items-center justify-center px-1.5 py-1 rounded bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 min-w-[68px]"
                                    title={`Menunggu Verifikasi · ${sec.pos.nama} (${monthName} ${selectedYear}): ${formatRupiah(
                                      cell.nominal
                                    )}`}
                                  >
                                    <span className="text-xs font-bold leading-none">⏳</span>
                                    <span className="font-mono text-[10px] mt-0.5">
                                      {formatRupiah(cell.nominal)}
                                    </span>
                                  </div>
                                ) : cell.status === 'belum_berlaku' ? (
                                  <span
                                    className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800 font-mono text-xs"
                                    title={`Belum Berlaku (-): Pos "${sec.pos.nama}" belum ada di rincian_pos tagihan ${monthName} ${selectedYear}`}
                                  >
                                    -
                                  </span>
                                ) : (
                                  <span
                                    className="inline-flex items-center justify-center w-6 h-6 rounded text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800 font-mono text-xs"
                                    title="Belum Bergabung / Tidak Ada Tagihan (-)"
                                  >
                                    -
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50/30 dark:bg-emerald-950/30 border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                            {formatRupiah(row.totalTerbayar)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-red-700 dark:text-red-300 bg-red-50/30 dark:bg-red-950/30 border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                            {formatRupiah(row.totalTunggakan)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 font-semibold text-slate-900 dark:text-slate-100">
                        <td
                          colSpan={2}
                          className="py-3 px-3 md:sticky md:left-0 z-10 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700 whitespace-nowrap"
                        >
                          Total Pemasukan Lunas ({sec.pos.nama})
                        </td>
                        {sec.monthlyPaidTotals.map((mTotal, idx) => (
                          <td
                            key={idx}
                            className="py-3 px-1.5 text-center font-mono tabular-nums text-[11px] text-emerald-900 dark:text-emerald-300 border-r border-slate-200/80 dark:border-slate-700 whitespace-nowrap"
                          >
                            {formatRupiah(mTotal)}
                          </td>
                        ))}
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-bold text-emerald-900 dark:text-emerald-200 bg-emerald-100/80 dark:bg-emerald-950/70 border-l border-slate-300 dark:border-slate-700 whitespace-nowrap">
                          {formatRupiah(sec.grandTotalTerbayar)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-bold text-red-800 dark:text-red-200 bg-red-100/70 dark:bg-red-950/70 border-l border-slate-300 dark:border-slate-700 whitespace-nowrap">
                          {formatRupiah(sec.grandTotalTunggakan)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>
            ))
          )}
        </div>
      )}

      {/* Void Log (Audit Transparency - Pengurus Only, Hidden for Warga Biasa) */}
      {!isWarga && scopedIuranList.some((p) => p.status === 'dibatalkan') && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3 min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Log Pembatalan Iuran (Audit Transparan)
          </h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {scopedIuranList
              .filter((p) => p.status === 'dibatalkan')
              .map((p) => (
                <div
                  key={p.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="line-through text-slate-500 dark:text-slate-400 break-words">
                    {p.nama_warga} ({p.no_rumah}) · {NAMA_BULAN_ID[p.periode_bulan - 1]}{' '}
                    {p.periode_tahun} · <span className="font-mono">{formatRupiah(p.nominal)}</span>
                  </div>
                  <div className="text-red-700 dark:text-red-400 break-words">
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
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Bayar Iuran Rumah Tangga (Multi-Bulan FIFO)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                  Rumah {currentWargaTarget.no_rumah} · No. KK:{' '}
                  <span className="font-mono break-all">{currentUserNoKk}</span> · Tarif{' '}
                  <span className="font-mono font-semibold">{formatRupiah(tarifBulanan)}</span>/bln
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWargaPayModal(false)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* FIFO Month Selection List */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Pilih Bulan Pembayaran (Wajib Urut dari Bulan Tertua / FIFO)
                </label>
                <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 font-semibold shrink-0">
                  {wargaSelectedCount} Bulan dipilih
                </span>
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
                {wargaArrearsInfo.fifoOptions.map((opt, idx) => {
                  const checked = idx < wargaSelectedCount;
                  // Locked if previous month is not checked
                  const isLocked = idx > wargaSelectedCount;
                  return (
                    <label
                      key={opt.key}
                      className={`min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 text-xs sm:text-sm transition-colors ${
                        isLocked
                          ? 'bg-slate-50 dark:bg-slate-950/60 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                          : checked
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/50 text-slate-900 dark:text-slate-100 cursor-pointer'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isLocked}
                          onChange={() =>
                            handleFifoToggle(idx, wargaSelectedCount, setWargaSelectedCount)
                          }
                          className="w-4 h-4 shrink-0 rounded border-slate-300 dark:border-slate-600 text-emerald-700 focus:ring-emerald-600"
                        />
                        <span className="font-medium">{opt.label}</span>
                        {opt.category === 'tunggakan' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded">
                            Menunggak
                          </span>
                        )}
                        {opt.category === 'berjalan' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded">
                            Bulan Ini
                          </span>
                        )}
                        {opt.category === 'dimuka' && (
                          <span className="px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded">
                            Bayar di Muka
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isLocked && <Lock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-600" />}
                        <span className="font-mono tabular-nums font-semibold">
                          {formatRupiah(opt.nominal)}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                * Sistem mengunci urutan bulan secara otomatis (FIFO) dan menjaga nominal tagihan yang sudah terbit sesuai snapshot rincian pos.
              </p>
            </div>

            {/* Real-time Total Calculation Banner */}
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-emerald-900 dark:text-emerald-200 font-medium">
                  Total Pembayaran ({wargaSelectedCount} Bulan Terpilih)
                </p>
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 break-words">
                  Periode:{' '}
                  {wargaArrearsInfo.fifoOptions
                    .slice(0, wargaSelectedCount)
                    .map((o) => o.shortLabel)
                    .join(', ')}
                </p>
              </div>
              <p className="text-lg font-mono tabular-nums font-bold text-emerald-900 dark:text-emerald-200 shrink-0">
                {formatRupiah(
                  wargaArrearsInfo.fifoOptions
                    .slice(0, wargaSelectedCount)
                    .reduce((sum, o) => sum + o.nominal, 0)
                )}
              </p>
            </div>

            {/* QRIS / Bank / Payment Link Info */}
            <div className="space-y-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-4 text-sm">
              {perumahan.pengaturan_pembayaran?.qris_image_url && (
                <div className="text-center space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 break-words">
                    Scan QRIS:{' '}
                    {perumahan.pengaturan_pembayaran.qris_nama_merchant || perumahan.nama_perumahan}
                  </p>
                  <img
                    src={perumahan.pengaturan_pembayaran.qris_image_url}
                    alt="QRIS Iuran Warga"
                    referrerPolicy="no-referrer"
                    className="mx-auto max-h-48 max-w-full rounded-lg border border-slate-200 bg-white p-1"
                  />
                </div>
              )}

              {perumahan.pengaturan_pembayaran?.bank_norek && (
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Transfer Rekening RT/RW</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                    {perumahan.pengaturan_pembayaran.bank_nama} ·{' '}
                    <span className="font-mono break-all">{perumahan.pengaturan_pembayaran.bank_norek}</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
                    a.n. {perumahan.pengaturan_pembayaran.bank_atas_nama}
                  </p>
                </div>
              )}

              {(() => {
                const safePayLink = sanitizeSafeHttpUrl(
                  perumahan.pengaturan_pembayaran?.payment_link_url
                );
                if (!safePayLink) return null;
                return (
                  <a
                    href={safePayLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600"
                  >
                    <span>
                      {perumahan.pengaturan_pembayaran?.payment_link_label || 'Bayar via Payment Link'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                );
              })()}

              {!perumahan.pengaturan_pembayaran?.qris_image_url &&
                !perumahan.pengaturan_pembayaran?.bank_norek &&
                !perumahan.pengaturan_pembayaran?.payment_link_url && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Pengurus belum mengunggah QRIS atau rekening tujuan. Anda dapat menyerahkan uang tunai ke Bendahara atau unggah foto bukti pembayaran di bawah.
                  </p>
                )}
            </div>

            <form onSubmit={handleUploadWargaMultiMonthProof} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Unggah 1 Bukti Transfer / QRIS untuk {wargaSelectedCount} Bulan Terpilih (Otomatis dikompres)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  required={!proofFile}
                  onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                  className="w-full max-w-full min-h-[44px] text-xs sm:text-sm text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-900 dark:file:text-slate-100 hover:file:bg-slate-200 dark:hover:file:bg-slate-700"
                />
              </div>

              {proofPreviewUrl && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 break-all">
                      Pratinjau Bukti Transfer ({proofFile?.name})
                    </span>
                    <button
                      type="button"
                      onClick={() => setProofFile(null)}
                      disabled={isUploadingPay}
                      className="min-h-[36px] inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-700 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Foto</span>
                    </button>
                  </div>
                  <img
                    src={proofPreviewUrl}
                    alt="Pratinjau Bukti Transfer"
                    className="max-h-48 max-w-full mx-auto rounded-lg border border-slate-200 object-contain bg-white p-1"
                  />
                </div>
              )}

              {isUploadingPay && (
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-lg text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Mengompresi & mengunggah bukti transfer...</span>
                </div>
              )}

              {payMsg && <p className="text-xs text-slate-700 dark:text-slate-300 font-medium break-words">{payMsg}</p>}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWargaPayModal(false)}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isUploadingPay || wargaSelectedCount < 1 || !proofFile}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  {isUploadingPay && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {isUploadingPay
                      ? 'Mengunggah bukti...'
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
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveKasirMultiMonth}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-start gap-2 min-w-0">
                <Wallet className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    + Kasir Pembayaran Tunai (Multi-Bulan FIFO)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pilih rumah tangga (No. KK), cek tunggakan, dan catat pelunasan tunai sekaligus.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowKasirModal(false)}
                aria-label="Tutup kasir"
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Pilih Rumah / Warga (No. KK)
              </label>
              <select
                value={kasirResident?.uid || ''}
                onChange={(e) => setKasirTargetUid(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-950 dark:text-amber-200 break-words">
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
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Centang Bulan yang Dibayar Tunai (Urut FIFO dari Bulan Tertua)
                    </label>
                    <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 font-semibold shrink-0">
                      {kasirSelectedCount} Bulan dipilih
                    </span>
                  </div>

                  {kasirArrearsInfo.fifoOptions.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg">
                      Seluruh bulan berjalan dan 3 bulan ke depan untuk rumah ini sudah tercatat lunas.
                    </p>
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
                      {kasirArrearsInfo.fifoOptions.map((opt, idx) => {
                        const checked = idx < kasirSelectedCount;
                        const isLocked = idx > kasirSelectedCount;
                        return (
                          <label
                            key={opt.key}
                            className={`min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 text-xs sm:text-sm ${
                              isLocked
                                ? 'bg-slate-50 dark:bg-slate-950/60 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                                : checked
                                ? 'bg-emerald-50/60 dark:bg-emerald-950/50 text-slate-900 dark:text-slate-100 cursor-pointer'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isLocked}
                                onChange={() =>
                                  handleFifoToggle(idx, kasirSelectedCount, setKasirSelectedCount)
                                }
                                className="w-4 h-4 shrink-0 rounded border-slate-300 dark:border-slate-600 text-emerald-700"
                              />
                              <span className="font-medium">{opt.label}</span>
                              {opt.category === 'tunggakan' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded">
                                  Menunggak
                                </span>
                              )}
                              {opt.category === 'berjalan' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded">
                                  Bulan Ini
                                </span>
                              )}
                              {opt.category === 'dimuka' && (
                                <span className="px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded">
                                  Bayar di Muka
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isLocked && <Lock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-600" />}
                              <span className="font-mono tabular-nums font-semibold">
                                {formatRupiah(opt.nominal)}
                              </span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-emerald-900 dark:text-emerald-200 font-medium">
                      Total Diterima Kasir ({kasirSelectedCount} Bulan)
                    </p>
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-300 break-words">
                      Periode:{' '}
                      {kasirArrearsInfo.fifoOptions
                        .slice(0, kasirSelectedCount)
                        .map((o) => o.shortLabel)
                        .join(', ')}
                    </p>
                  </div>
                  <p className="text-lg font-mono tabular-nums font-bold text-emerald-900 dark:text-emerald-200 shrink-0">
                    {formatRupiah(
                      kasirArrearsInfo.fifoOptions
                        .slice(0, kasirSelectedCount)
                        .reduce((sum, o) => sum + o.nominal, 0)
                    )}
                  </p>
                </div>
              </>
            )}

            {kasirMsg && <p className="text-xs text-red-700 dark:text-red-400 font-medium break-words">{kasirMsg}</p>}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowKasirModal(false)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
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
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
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
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Batalkan (Void) Pembayaran Iuran
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 break-words">
              Transaksi{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {voidTarget.nama_warga} ({voidTarget.no_rumah})
              </span>{' '}
              senilai <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{formatRupiah(voidTarget.nominal)}</span>{' '}
              akan dicoret (tidak dihapus) dan saldo kas otomatis terkoreksi.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Alasan Pembatalan (Wajib Diisi)
              </label>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Contoh: Salah input rumah / nominal ganda"
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={voidReason.trim().length < 3 || busyId === voidTarget.id}
                onClick={() => void handleConfirmVoid()}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                Konfirmasi Void
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generate Tagihan Massal 1 Bulan Modal (Pengurus - Locked to perumahan.id) */}
      {showGenerateMassalModal && isPengurus && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleGenerateMassalSubmit}
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-start gap-2 min-w-0">
                <Sparkles className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Generate Tagihan Massal 1 Bulan
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Sistem ID deterministik anti-dobel & isolasi otomatis perumahan_id.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isGeneratingMassal}
                onClick={() => setShowGenerateMassalModal(false)}
                aria-label="Tutup modal tagihan massal"
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Locked perumahan_id badge */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-slate-500 dark:text-slate-400">Target Perumahan (Terkunci Otomatis):</span>
                <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded break-all">
                  {perumahan.id}
                </span>
              </div>
              <p className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                {perumahan.nama_perumahan} ({perumahan.rt_rw})
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                Format ID Dokumen (1 Tagihan per No. KK):{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200 break-all">{`${perumahan.id}_\${no_kk}_${massalPreviewStats.periodeKey}`}</code>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Bulan Tagihan
                </label>
                <select
                  value={massalBulan}
                  disabled={isGeneratingMassal}
                  onChange={(e) => {
                    const nextM = Number(e.target.value);
                    setMassalBulan(nextM);
                    setMassalKeterangan(
                      `Iuran Rutin ${NAMA_BULAN_ID[nextM - 1]} ${massalTahun}`
                    );
                    setMassalResultMsg(null);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {NAMA_BULAN_ID.map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tahun Tagihan
                </label>
                <select
                  value={massalTahun}
                  disabled={isGeneratingMassal}
                  onChange={(e) => {
                    const nextY = Number(e.target.value);
                    setMassalTahun(nextY);
                    setMassalKeterangan(
                      `Iuran Rutin ${NAMA_BULAN_ID[massalBulan - 1]} ${nextY}`
                    );
                    setMassalResultMsg(null);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nominal Tagihan per KK (Rp)
              </label>
              <input
                type="number"
                min={0}
                required
                disabled={isGeneratingMassal}
                value={massalNominal}
                onChange={(e) => {
                  setMassalNominal(Math.max(0, Number(e.target.value)));
                  setMassalResultMsg(null);
                }}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Default mengikuti tarif iuran rutin lingkungan saat ini ({formatRupiah(tarifBulanan)}).
              </p>
            </div>

            {massalPosItems.length > 0 && (
              <div className="p-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Atur Nominal per Pos (Khusus Bulan Ini)
                  </span>
                  <button
                    type="button"
                    disabled={isGeneratingMassal}
                    onClick={handleResetMassalPos}
                    className="min-h-[36px] text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
                  >
                    Reset ke Pengaturan
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Ubah nominal tiap pos di bawah (tidak mengubah Pengaturan permanen). Isi <strong>0</strong> jika pos belum berlaku pada bulan ini.
                </p>
                <div className="space-y-1.5">
                  {massalPosItems.map((pos, idx) => (
                    <div
                      key={`${pos.id || pos.nama}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5"
                    >
                      <span className="text-xs font-medium text-slate-800 dark:text-slate-200 min-w-0 break-words">
                        {pos.nama}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Rp</span>
                        <input
                          type="number"
                          min={0}
                          disabled={isGeneratingMassal}
                          value={pos.nominal}
                          onChange={(e) => handleMassalPosNominalChange(idx, e.target.value)}
                          className="w-28 min-h-[38px] px-2 py-1 text-xs font-mono text-right bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {massalNominal !== massalPosSum && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium break-words">
                    Nominal Tagihan per KK ({formatRupiah(massalNominal)}) berbeda dengan total pos di atas ({formatRupiah(massalPosSum)}). Tagihan akan disimpan sesuai preview rincian di bawah.
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Keterangan Tagihan
              </label>
              <input
                type="text"
                disabled={isGeneratingMassal}
                value={massalKeterangan}
                onChange={(e) => setMassalKeterangan(e.target.value)}
                placeholder={`Iuran Rutin ${NAMA_BULAN_ID[massalBulan - 1]} ${massalTahun}`}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>

            {/* Live Pre-check Summary + Rincian Pos Snapshot Preview */}
            <div className="p-3.5 bg-emerald-50/80 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs space-y-2">
              <p className="font-semibold text-emerald-950 dark:text-emerald-200">
                Pengecekan Otomatis Periode {massalPreviewStats.periodeKey} ({NAMA_BULAN_ID[massalBulan - 1]} {massalTahun}):
              </p>
              <ul className="space-y-1 text-emerald-900 dark:text-emerald-200">
                <li>
                  • Total Kepala Keluarga (No. KK) aktif di <span className="font-mono font-semibold break-all">{perumahan.id}</span>:{' '}
                  <strong>{massalPreviewStats.totalActive} KK</strong>
                </li>
                <li>
                  • Akan dibuatkan tagihan baru (<code className="font-mono">belum_bayar</code>):{' '}
                  <strong className="text-emerald-800 dark:text-emerald-300">{massalPreviewStats.toCreateCount} KK</strong>
                </li>
                <li>
                  • Tagihan Belum Bayar yang sudah ada:{' '}
                  <strong className="text-blue-800 dark:text-blue-300">{massalPreviewStats.existingUnpaidCount} KK</strong>
                </li>
                <li>
                  • Sudah Lunas / Menunggu Verifikasi (tetap dilindungi):{' '}
                  <strong className="text-amber-800 dark:text-amber-300">{massalPreviewStats.existingProtectedCount} KK</strong>
                </li>
              </ul>

              {massalPreviewStats.existingUnpaidCount > 0 && (
                <label className="flex items-start gap-2.5 pt-2 border-t border-emerald-200/80 dark:border-emerald-800 cursor-pointer select-none min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={perbaruiBelumBayar}
                    disabled={isGeneratingMassal}
                    onChange={(e) => setPerbaruiBelumBayar(e.target.checked)}
                    className="w-4 h-4 mt-0.5 shrink-0 rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600 cursor-pointer"
                  />
                  <span className="text-[11px] leading-relaxed text-emerald-950 dark:text-emerald-100">
                    <strong>Perbarui {massalPreviewStats.existingUnpaidCount} tagihan Belum Bayar</strong> ke tarif baru{' '}
                    <span className="font-mono font-bold">{formatRupiah(massalNominal)}</span> (tagihan yang sudah Lunas atau Menunggu Verifikasi tidak akan diubah).
                  </span>
                </label>
              )}

              {massalEffectiveRincianPos.length > 0 && (
                <div className="pt-2 border-t border-emerald-200/80 dark:border-emerald-800 space-y-1">
                  <p className="text-[11px] font-semibold text-emerald-950 dark:text-emerald-200">
                    Snapshot <code className="font-mono">rincian_pos</code> yang disimpan ke dokumen tagihan:
                  </p>
                  <div className="bg-white/90 dark:bg-slate-900/90 border border-emerald-200 dark:border-emerald-800 rounded-md p-2 space-y-0.5">
                    {massalEffectiveRincianPos.map((pos, idx) => (
                      <div key={`${pos.id || pos.nama}-${idx}`} className="flex items-center justify-between gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                        <span className="min-w-0 break-words">{pos.nama}</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                          {formatRupiah(pos.nominal)}
                        </span>
                      </div>
                    ))}
                    <div className="pt-1 mt-1 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-900 dark:text-emerald-300">
                      <span>total_nominal</span>
                      <span className="font-mono shrink-0">{formatRupiah(massalNominal)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {massalError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-800 dark:text-red-200 font-medium break-words">
                {massalError}
              </div>
            )}

            {massalResultMsg && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-lg text-xs text-emerald-950 dark:text-emerald-200 font-semibold break-words">
                {massalResultMsg}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isGeneratingMassal}
                onClick={() => setShowGenerateMassalModal(false)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={isGeneratingMassal || activeResidents.length === 0}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-700 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isGeneratingMassal && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isGeneratingMassal
                    ? 'Memproses Tagihan Massal...'
                    : `Generate Tagihan (${NAMA_BULAN_ID[massalBulan - 1]} ${massalTahun})`}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Struk / Kuitansi Pembayaran Warga Modal (dengan Rincian Otomatis Item Pos Penyusun) */}
      {receiptTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white text-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto print-only-sheet print:max-h-none print:overflow-visible">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3 no-print">
              <div className="flex items-center gap-2 min-w-0">
                <Receipt className="w-5 h-5 text-emerald-700 shrink-0" />
                <h3 className="text-base font-semibold text-slate-900 truncate">
                  Struk / Kuitansi Pembayaran Iuran
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReceiptTarget(null)}
                aria-label="Tutup struk"
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-900 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-3.5 sm:p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2 border-b border-emerald-200/80 pb-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 break-words">
                    {perumahan.nama_perumahan}
                  </p>
                  <p className="text-slate-600 break-words">{perumahan.rt_rw}</p>
                </div>
                <span className="px-2.5 py-0.5 text-[11px] font-bold bg-emerald-700 text-white rounded-md shrink-0">
                  LUNAS ✓
                </span>
              </div>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 text-slate-700">
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">Blok / No. Rumah</p>
                  <p className="font-mono font-bold text-slate-900 break-words">{receiptTarget.no_rumah}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">Nama Kepala Keluarga</p>
                  <p className="font-semibold text-slate-900 break-words">{receiptTarget.nama_warga}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">No. KK</p>
                  <p className="font-mono text-slate-800 break-all">
                    {receiptTarget.no_kk || receiptTarget.no_rumah}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">Periode Iuran</p>
                  <p className="font-semibold text-slate-900">
                    {NAMA_BULAN_ID[receiptTarget.periode_bulan - 1]} {receiptTarget.periode_tahun}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">Metode Pembayaran</p>
                  <p className="font-medium text-slate-800">
                    {receiptTarget.metode === 'tunai' ? 'Tunai (Kasir)' : 'Transfer / QRIS'}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500">Waktu Tercatat</p>
                  <p className="text-slate-800">{formatDateTimeId(receiptTarget.created_at)}</p>
                </div>
              </div>

              {/* Rincian Otomatis Pos Penyusun dari Snapshot rincian_pos tepat di atas Total Nominal yang Dibayarkan */}
              {receiptTarget.tipe === 'rutin' &&
                (() => {
                  const targetResident =
                    activeResidents.find(
                      (w) =>
                        getResidentNoKk(w) === (receiptTarget.no_kk || receiptTarget.no_rumah) ||
                        w.uid === receiptTarget.uid_warga ||
                        w.no_rumah === receiptTarget.no_rumah
                    ) || null;
                  const targetTagihan = targetResident
                    ? getTagihanForResidentMonth(
                        targetResident,
                        receiptTarget.periode_bulan,
                        receiptTarget.periode_tahun
                      )
                    : undefined;
                  const modalSnapshotItems = getReceiptRincianPos(
                    receiptTarget,
                    targetTagihan,
                    targetResident
                  );

                  if (modalSnapshotItems.length === 0) return null;
                  return (
                    <div className="pt-2.5 border-t border-emerald-200 space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Rincian Pos Iuran Rutin Bulanan (Snapshot Tagihan):
                      </p>
                      <div className="bg-white border border-emerald-200/80 rounded-lg p-2.5 space-y-1">
                        {modalSnapshotItems.map((pos, idx) => (
                          <div
                            key={pos.id || `${pos.nama}_${idx}`}
                            className="flex items-center justify-between gap-2 text-xs text-slate-700"
                          >
                            <span className="min-w-0 break-words">{pos.nama}:</span>
                            <span className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                              {formatRupiah(pos.nominal)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

              <div className="pt-2.5 border-t-2 border-emerald-300 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">
                  Total Nominal Dibayarkan
                </span>
                <span className="text-base font-mono tabular-nums font-bold text-emerald-800 shrink-0">
                  {formatRupiah(
                    receiptTarget.total_nominal ?? receiptTarget.nominal ?? tarifBulanan
                  )}
                </span>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-2 no-print">
              <button
                type="button"
                onClick={() => setReceiptTarget(null)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak / Simpan PDF Kuitansi</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cetak / Simpan PDF LPJ Laporan Matriks Tahunan Modal */}
      {showPrintLpjModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-6xl bg-white text-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3 sm:p-6 space-y-5 my-auto max-h-[94dvh] overflow-y-auto print-only-sheet print:max-h-none print:overflow-visible">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4 no-print">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 break-words">
                  Pratinjau Cetak / Simpan PDF LPJ — Laporan Matriks Tahunan per Pos Iuran
                </h3>
                <p className="text-xs text-slate-500">
                  Klik &ldquo;Cetak / Simpan PDF&rdquo; lalu pilih &ldquo;Save as PDF&rdquo; pada dialog cetak browser Anda.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Cetak / Simpan PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintLpjModal(false)}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>

            {/* Formal LPJ Document Header */}
            <div className="text-center border-b-2 border-slate-900 pb-3 space-y-1">
              <p className="text-xs font-mono uppercase tracking-widest text-slate-500">
                Laporan Pertanggungjawaban (LPJ) Matriks Iuran Tahunan
              </p>
              <h4 className="text-lg font-bold text-slate-900 uppercase">
                {perumahan.nama_perumahan} — {perumahan.rt_rw}
              </h4>
              <p className="text-xs text-slate-600">
                Tahun Anggaran: <strong>{selectedYear}</strong> · Isolasi Perumahan ID:{' '}
                <span className="font-mono">{perumahan.id}</span> · Dicetak:{' '}
                {new Date().toLocaleDateString('id-ID', {
                  day: '2-digit',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
            </div>

            <div className="space-y-6">
              {displayedMatrixSections.map((sec) => (
                <div key={sec.pos.key} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100 px-3 py-2 rounded border border-slate-300 text-xs">
                    <div>
                      <span className="font-bold text-slate-900">
                        Pos Iuran: {sec.pos.nama}
                      </span>{' '}
                      <span className="text-slate-600">
                        ({sec.pos.tipe === 'rutin' ? 'Rutin Bulanan' : 'Tagihan Sekali Bayar'} · Tarif{' '}
                        {formatRupiah(sec.pos.nominal)})
                      </span>
                    </div>
                    <div className="font-mono">
                      <span className="text-emerald-800 font-bold">
                        Total Terbayar: {formatRupiah(sec.grandTotalTerbayar)}
                      </span>
                      {' | '}
                      <span className="text-red-700 font-bold">
                        Total Tunggakan: {formatRupiah(sec.grandTotalTunggakan)}
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[10px] border border-slate-300">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-300 text-slate-700">
                          <th className="py-1.5 px-2 border-r border-slate-300">Rumah</th>
                          <th className="py-1.5 px-2 border-r border-slate-300">
                            Kepala Keluarga
                          </th>
                          {NAMA_BULAN_ID.map((m) => (
                            <th
                              key={m}
                              className="py-1.5 px-1 text-center border-r border-slate-300"
                            >
                              {m.slice(0, 3)}
                            </th>
                          ))}
                          <th className="py-1.5 px-2 text-right border-r border-slate-300">
                            Total Terbayar
                          </th>
                          <th className="py-1.5 px-2 text-right">Total Tunggakan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {sec.rows.map((row) => (
                          <tr key={row.warga.uid}>
                            <td className="py-1.5 px-2 font-mono font-bold border-r border-slate-200">
                              {row.warga.no_rumah}
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-200">
                              {row.warga.nama}
                            </td>
                            {row.cells.map((cell) => (
                              <td
                                key={cell.month}
                                className="py-1 px-1 text-center font-mono border-r border-slate-200"
                              >
                                {cell.status === 'lunas'
                                  ? `✓ ${formatRupiah(cell.nominal)}`
                                  : cell.status === 'tunggak'
                                  ? '✗'
                                  : cell.status === 'menunggu_verifikasi'
                                  ? '⏳'
                                  : '-'}
                              </td>
                            ))}
                            <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-800 border-r border-slate-200">
                              {formatRupiah(row.totalTerbayar)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono font-bold text-red-700">
                              {formatRupiah(row.totalTunggakan)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-400 bg-slate-100 font-bold">
                          <td colSpan={2} className="py-1.5 px-2 border-r border-slate-300">
                            Total Pemasukan Lunas ({sec.pos.nama})
                          </td>
                          {sec.monthlyPaidTotals.map((mTotal, idx) => (
                            <td
                              key={idx}
                              className="py-1.5 px-1 text-center font-mono border-r border-slate-300"
                            >
                              {formatRupiah(mTotal)}
                            </td>
                          ))}
                          <td className="py-1.5 px-2 text-right font-mono text-emerald-900 border-r border-slate-300">
                            {formatRupiah(sec.grandTotalTerbayar)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-red-800">
                            {formatRupiah(sec.grandTotalTunggakan)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
