import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  ImagePlus,
  Loader2,
  Megaphone,
  MessageSquareWarning,
  PhoneCall,
  Pin,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity, type AdminAuditActor } from '../services/auditService';
import {
  buildTagihanDocId,
  formatPeriodeBulan,
  resolveEffectiveRincianPos,
  submitWargaIuranProof,
} from '../services/perumahanService';
import { sanitizeSafeHttpUrl } from '../utils/urlSafety';
import { sendHomyxPush } from '../utils/webPush';
import type {
  CmsContent,
  IuranSekaliBayar,
  LaporanWarga,
  PembayaranIuran,
  Pengumuman,
  Perumahan,
  RincianPosSnapshotItem,
  TagihanIuran,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { getOptimizedCloudinaryUrl, uploadToCloudinary } from '../utils/cloudinaryUploader';
import {
  formatDateTimeId,
  formatRupiah,
  NAMA_BULAN_ID,
} from '../utils/imageCompressor';

interface TabBerandaProps {
  perumahan: Perumahan;
  userUid: string;
  userEmail?: string;
  role: UserRole;
  currentWarga: WargaDirectoryUser | null;
  currentPii: WargaPrivatePii | null;
  pengumumanList: Pengumuman[];
  laporanList: LaporanWarga[];
  onceOffBills: IuranSekaliBayar[];
  iuranList: PembayaranIuran[];
  tagihanList?: TagihanIuran[];
}

export function TabBeranda({
  perumahan,
  userUid,
  userEmail,
  role,
  currentWarga,
  currentPii,
  pengumumanList,
  laporanList,
  onceOffBills,
  iuranList,
  tagihanList = [],
}: TabBerandaProps) {
  const isPengurus =
    role === 'ketua_rt' || role === 'sekretaris' || role === 'bendahara' || role === 'pengurus';
  const isSecurity = role === 'security' || role === 'satpam';
  const auditActor: AdminAuditActor | undefined = isPengurus
    ? { uid: userUid, nama: currentWarga?.nama || 'Pengurus', email: userEmail, role }
    : undefined;

  // Real-time listener for published CMS contents (cms_contents)
  const [cmsPublishedList, setCmsPublishedList] = useState<CmsContent[]>([]);

  useEffect(() => {
    const q = query(
      collection(db, 'cms_contents'),
      where('status', '==', 'published'),
      where('perumahan_id', 'in', ['ALL', perumahan.id]),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CmsContent, 'id'>),
          }))
          .filter(
            (item) =>
              item.status === 'published' &&
              (item.perumahan_id === 'ALL' || item.perumahan_id === perumahan.id)
          )
          .sort((a, b) => {
            if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
              return a.isPinned ? -1 : 1;
            }
            const ta = a.createdAt?.toMillis() ?? 0;
            const tb = b.createdAt?.toMillis() ?? 0;
            return tb - ta;
          });
        setCmsPublishedList(docs);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'cms_contents')
    );
    return () => unsub();
  }, [perumahan.id]);

  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const currentPeriodeStr = formatPeriodeBulan(currentYear, currentMonth);

  const currentHouse = currentWarga?.no_rumah || '';
  const dirNoKk = currentWarga?.no_kk && currentWarga.no_kk !== '-' ? currentWarga.no_kk.trim() : '';
  const piiNoKk = currentPii?.no_kk && currentPii.no_kk !== '-' ? currentPii.no_kk.trim() : '';
  const currentUserNoKk = (dirNoKk || piiNoKk || currentWarga?.no_rumah || '').trim();

  const currentMonthTagihan = useMemo(() => {
    const deterministicId = buildTagihanDocId(
      perumahan.id,
      currentUserNoKk || userUid,
      currentPeriodeStr
    );
    const candidates = tagihanList.filter((t) => {
      if (t.perumahan_id !== perumahan.id) return false;
      if (t.status === 'dibatalkan' || t.status === 'ditolak') return false;
      if (t.is_susulan || t.pos_id) return false;
      if (t.id === deterministicId) return true;
      const samePeriod =
        t.periode_bulan === currentPeriodeStr ||
        (t.bulan === currentMonth && t.tahun === currentYear);
      if (!samePeriod) return false;
      const tNoKk = (t.no_kk || t.no_rumah || '').trim();
      return Boolean(
        (currentUserNoKk && tNoKk === currentUserNoKk) ||
          t.warga_id === userUid ||
          t.uid_warga === userUid ||
          (currentHouse && t.no_rumah === currentHouse)
      );
    });
    if (candidates.length <= 1) return candidates[0];
    return [...candidates].sort((a, b) => {
      const rank = (s?: string) => (s === 'lunas' ? 3 : s === 'menunggu_verifikasi' ? 2 : 1);
      const rDiff = rank(b.status) - rank(a.status);
      if (rDiff !== 0) return rDiff;
      if (a.id === deterministicId) return -1;
      if (b.id === deterministicId) return 1;
      const ta = a.updated_at?.toMillis?.() ?? a.created_at?.toMillis?.() ?? 0;
      const tb = b.updated_at?.toMillis?.() ?? b.created_at?.toMillis?.() ?? 0;
      return tb - ta;
    })[0];
  }, [
    tagihanList,
    perumahan.id,
    currentUserNoKk,
    userUid,
    currentPeriodeStr,
    currentMonth,
    currentYear,
    currentHouse,
  ]);

  const currentMonthPayment = useMemo(() => {
    const matches = iuranList.filter(
      (p) =>
        (!p.perumahan_id || p.perumahan_id === perumahan.id) &&
        p.tipe === 'rutin' &&
        !p.is_susulan &&
        !p.pos_id &&
        p.periode_bulan === currentMonth &&
        p.periode_tahun === currentYear &&
        p.status !== 'dibatalkan' &&
        p.status !== 'ditolak' &&
        p.status !== 'belum_bayar' &&
        ((currentUserNoKk && (p.no_kk || p.no_rumah || '').trim() === currentUserNoKk) ||
          p.uid_warga === userUid ||
          (currentHouse && p.no_rumah === currentHouse))
    );
    if (matches.length <= 1) return matches[0];
    return [...matches].sort((a, b) => {
      const rank = (s?: string) => (s === 'lunas' ? 3 : s === 'menunggu_verifikasi' ? 2 : 1);
      const rDiff = rank(b.status) - rank(a.status);
      if (rDiff !== 0) return rDiff;
      const ta = a.updated_at?.toMillis?.() ?? a.created_at?.toMillis?.() ?? 0;
      const tb = b.updated_at?.toMillis?.() ?? b.created_at?.toMillis?.() ?? 0;
      return tb - ta;
    })[0];
  }, [iuranList, perumahan.id, currentMonth, currentYear, userUid, currentHouse, currentUserNoKk]);

  // Supplemental bills (Tagihan Susulan Bulan Ini) for the logged-in household
  const currentMonthSusulanBills = useMemo(() => {
    return tagihanList.filter((t) => {
      if (t.perumahan_id !== perumahan.id) return false;
      if (t.status === 'dibatalkan' || t.status === 'ditolak') return false;
      if (!t.is_susulan && !t.pos_id) return false;
      const samePeriod =
        t.periode_bulan === currentPeriodeStr ||
        (t.bulan === currentMonth && t.tahun === currentYear);
      if (!samePeriod) return false;
      const tNoKk = (t.no_kk || t.no_rumah || '').trim();
      return Boolean(
        (currentUserNoKk && tNoKk === currentUserNoKk) ||
          t.warga_id === userUid ||
          t.uid_warga === userUid ||
          (currentHouse && t.no_rumah === currentHouse)
      );
    });
  }, [
    tagihanList,
    perumahan.id,
    currentPeriodeStr,
    currentMonth,
    currentYear,
    currentUserNoKk,
    userUid,
    currentHouse,
  ]);

  // Past unpaid routine periods (tunggakan) for the logged-in household (works for Warga & Pengurus)
  const pastUnpaidPeriods = useMemo(() => {
    const tarif = Math.max(0, Number(perumahan.total_iuran_rutin ?? 0));
    const matchesHousehold = (noKk?: string, uid?: string, wargaId?: string, noRumah?: string) => {
      const cleanedKk = (noKk || noRumah || '').trim();
      return Boolean(
        (currentUserNoKk && cleanedKk === currentUserNoKk) ||
          uid === userUid ||
          wargaId === userUid ||
          (currentHouse && noRumah === currentHouse)
      );
    };

    const hasSettledOrPendingPayment = (m: number, y: number) =>
      iuranList.some(
        (p) =>
          (!p.perumahan_id || p.perumahan_id === perumahan.id) &&
          p.tipe === 'rutin' &&
          !p.is_susulan &&
          !p.pos_id &&
          p.periode_bulan === m &&
          p.periode_tahun === y &&
          p.status !== 'dibatalkan' &&
          p.status !== 'ditolak' &&
          p.status !== 'belum_bayar' &&
          matchesHousehold(p.no_kk, p.uid_warga, undefined, p.no_rumah)
      );

    const arrearsMap = new Map<
      string,
      {
        key: string;
        bulan: number;
        tahun: number;
        nominal: number;
        tagihanId?: string;
        rincian_pos?: RincianPosSnapshotItem[];
      }
    >();

    // 1. Explicit unpaid past tagihan_iuran documents (including months before bulan_masuk)
    for (const t of tagihanList) {
      if (t.perumahan_id !== perumahan.id) continue;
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

      const periodeStr = formatPeriodeBulan(tYear, tMonth);
      const deterministicId = buildTagihanDocId(
        perumahan.id,
        currentUserNoKk || userUid,
        periodeStr
      );
      if (
        t.id !== deterministicId &&
        !matchesHousehold(t.no_kk, t.uid_warga, t.warga_id, t.no_rumah)
      ) {
        continue;
      }
      if (hasSettledOrPendingPayment(tMonth, tYear)) continue;

      const nominal = Math.max(0, Number(t.total_nominal ?? t.nominal ?? tarif));
      if (nominal <= 0) continue;

      if (!arrearsMap.has(periodeStr)) {
        arrearsMap.set(periodeStr, {
          key: periodeStr,
          bulan: tMonth,
          tahun: tYear,
          nominal,
          tagihanId: t.id,
          rincian_pos: resolveEffectiveRincianPos(
            t.rincian_pos,
            nominal,
            perumahan.pos_iuran_rutin || [],
            periodeStr
          ),
        });
      }
    }

    // 2. Scan months from currentWarga.bulan_masuk up to (currentMonth - 1) in currentYear
    if (tarif > 0 && currentWarga) {
      let joinedYear = currentYear;
      let joinedMonth = currentMonth;
      if (currentWarga.bulan_masuk && /^\d{4}-\d{2}$/.test(currentWarga.bulan_masuk)) {
        const [yStr, mStr] = currentWarga.bulan_masuk.split('-');
        const bmY = Number(yStr);
        const bmM = Number(mStr);
        if (bmY >= 2020 && bmM >= 1 && bmM <= 12) {
          joinedYear = bmY;
          joinedMonth = bmM;
        }
      } else if (currentWarga.created_at && typeof currentWarga.created_at.toDate === 'function') {
        const dt = currentWarga.created_at.toDate();
        joinedYear = dt.getFullYear();
        joinedMonth = dt.getMonth() + 1;
      }
      const startYear = joinedYear < currentYear ? currentYear : joinedYear;
      const startMonth = joinedYear < currentYear ? 1 : joinedMonth;
      if (startYear <= currentYear) {
        for (let m = startMonth; m < currentMonth; m++) {
          const periodeStr = formatPeriodeBulan(currentYear, m);
          if (arrearsMap.has(periodeStr)) continue;
          if (hasSettledOrPendingPayment(m, currentYear)) continue;
          const settledBill = tagihanList.some(
            (t) =>
              t.perumahan_id === perumahan.id &&
              !t.is_susulan &&
              !t.pos_id &&
              (t.periode_bulan === periodeStr || (t.bulan === m && t.tahun === currentYear)) &&
              (t.status === 'lunas' || t.status === 'menunggu_verifikasi') &&
              matchesHousehold(t.no_kk, t.uid_warga, t.warga_id, t.no_rumah)
          );
          if (settledBill) continue;
          arrearsMap.set(periodeStr, {
            key: periodeStr,
            bulan: m,
            tahun: currentYear,
            nominal: tarif,
            rincian_pos: resolveEffectiveRincianPos(
              undefined,
              tarif,
              perumahan.pos_iuran_rutin || [],
              periodeStr
            ),
          });
        }
      }
    }

    return Array.from(arrearsMap.values()).sort((a, b) =>
      a.tahun !== b.tahun ? a.tahun - b.tahun : a.bulan - b.bulan
    );
  }, [
    tagihanList,
    iuranList,
    perumahan.id,
    perumahan.total_iuran_rutin,
    perumahan.pos_iuran_rutin,
    currentUserNoKk,
    userUid,
    currentHouse,
    currentWarga,
    currentMonth,
    currentYear,
  ]);

  // Payment modal state
  const [payModal, setPayModal] = useState<{
    tipe: 'rutin' | 'sekali_bayar';
    tagihanId?: string;
    judul: string;
    nominal: number;
    periode_bulan?: number;
    periode_tahun?: number;
    rincian_pos?: RincianPosSnapshotItem[];
    pos_id?: string;
    is_susulan?: boolean;
  } | null>(null);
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

  // Announcement form (Pengurus)
  const [infoJudul, setInfoJudul] = useState('');
  const [infoIsi, setInfoIsi] = useState('');
  const [infoPenting, setInfoPenting] = useState(false);
  const [isPostingInfo, setIsPostingInfo] = useState(false);

  // Complaint / Report form
  const [lapKategori, setLapKategori] = useState<LaporanWarga['kategori']>('Fasilitas');
  const [lapJudul, setLapJudul] = useState('');
  const [lapDeskripsi, setLapDeskripsi] = useState('');
  const [lapFile, setLapFile] = useState<File | null>(null);
  const [editingLap, setEditingLap] = useState<LaporanWarga | null>(null);
  const [isSubmittingLap, setIsSubmittingLap] = useState(false);
  const [lapFeedback, setLapFeedback] = useState<string | null>(null);

  // Pengurus / Security response state
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [responseText, setResponseText] = useState('');
  const [responseStatus, setResponseStatus] = useState<LaporanWarga['status']>('diproses');

  const handleUploadIuranProof = async (e: FormEvent) => {
    e.preventDefault();
    if (!payModal || !proofFile) {
      setPayMsg('Pilih foto bukti transfer / QRIS terlebih dahulu.');
      return;
    }
    setIsUploadingPay(true);
    setPayMsg(null);
    try {
      const secureUrl = await uploadToCloudinary(proofFile, 'guyubyuk/bukti_transfer');
      await submitWargaIuranProof(perumahan.id, {
        uid_warga: userUid,
        nama_warga: currentWarga?.nama || 'Warga',
        no_rumah: currentWarga?.no_rumah || '-',
        no_kk: currentUserNoKk,
        tipe: payModal.tipe,
        tagihan_id: payModal.tagihanId,
        periode_bulan: payModal.periode_bulan ?? currentMonth,
        periode_tahun: payModal.periode_tahun ?? currentYear,
        nominal: payModal.nominal,
        rincian_pos: payModal.rincian_pos,
        pos_id: payModal.pos_id,
        is_susulan: payModal.is_susulan,
        bukti_url: secureUrl,
      });
      setPayMsg('Bukti transfer berhasil diunggah & dikirim. Menunggu verifikasi Bendahara/Pengurus.');
      setProofFile(null);
      window.setTimeout(() => {
        setPayModal(null);
        setPayMsg(null);
      }, 1500);
    } catch (err) {
      setPayMsg(err instanceof Error ? err.message : 'Gagal mengunggah bukti pembayaran.');
    } finally {
      setIsUploadingPay(false);
    }
  };

  const handleCreateAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (!infoJudul.trim() || !infoIsi.trim()) return;
    setIsPostingInfo(true);
    try {
      const judulVal = infoJudul.trim();
      await addDoc(collection(db, 'perumahan', perumahan.id, 'pengumuman'), {
        judul: judulVal,
        isi: infoIsi.trim(),
        penting: infoPenting,
        author_uid: userUid,
        author_nama: currentWarga?.nama || 'Pengurus',
        created_at: serverTimestamp(),
      });
      await recordAdminActivity(perumahan.id, auditActor, {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: 'Buat Pengumuman Lingkungan',
        detail: `Menerbitkan pengumuman "${judulVal}"${infoPenting ? ' (Penting)' : ''}`,
        target_info: judulVal,
      });
      void sendHomyxPush({
        perumahanId: perumahan.id,
        target: 'warga',
        title: 'Pengumuman Baru',
        body: infoPenting ? `[Penting] ${judulVal} — ${infoIsi.trim().slice(0, 140)}` : `${judulVal} — ${infoIsi.trim().slice(0, 140)}`,
        tag: `homyx-pengumuman-${Date.now()}`,
        url: '/?tab=pengumuman',
      });
      setInfoJudul('');
      setInfoIsi('');
      setInfoPenting(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `perumahan/${perumahan.id}/pengumuman`);
    } finally {
      setIsPostingInfo(false);
    }
  };

  const handleDeleteAnnouncement = async (info: Pengumuman) => {
    try {
      await deleteDoc(doc(db, 'perumahan', perumahan.id, 'pengumuman', info.id));
      await recordAdminActivity(perumahan.id, auditActor, {
        kategori: 'Surat & Pengumuman',
        jenis_aktivitas: 'Hapus Pengumuman Lingkungan',
        detail: `Menghapus pengumuman "${info.judul}"`,
        target_info: info.judul,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `perumahan/${perumahan.id}/pengumuman/${info.id}`);
    }
  };

  const handleSubmitLaporan = async (e: FormEvent) => {
    e.preventDefault();
    if (!lapJudul.trim() || !lapDeskripsi.trim()) return;
    setIsSubmittingLap(true);
    setLapFeedback(null);
    try {
      let fotoUrl = editingLap?.foto_url || '';
      if (lapFile) {
        fotoUrl = await uploadToCloudinary(lapFile, 'guyubyuk/laporan');
      }

      if (editingLap) {
        await updateDoc(doc(db, 'perumahan', perumahan.id, 'laporan', editingLap.id), {
          kategori: lapKategori,
          judul: lapJudul.trim(),
          deskripsi: lapDeskripsi.trim(),
          foto_url: fotoUrl,
          updated_at: serverTimestamp(),
        });
        setLapFeedback('Laporan berhasil diperbarui.');
        setEditingLap(null);
      } else {
        await addDoc(collection(db, 'perumahan', perumahan.id, 'laporan'), {
          pelapor_uid: userUid,
          pelapor_nama: currentWarga?.nama || 'Warga',
          no_rumah: currentWarga?.no_rumah || '-',
          kategori: lapKategori,
          judul: lapJudul.trim(),
          deskripsi: lapDeskripsi.trim(),
          foto_url: fotoUrl,
          status: 'baru',
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
        void sendHomyxPush({
          perumahanId: perumahan.id,
          target: 'pengurus',
          title: 'Laporan Warga Baru',
          body: `${currentWarga?.nama || 'Warga'} (Rumah ${currentWarga?.no_rumah || '-'}) — [${lapKategori}] ${lapJudul.trim()}`,
          tag: `homyx-laporan-${Date.now()}`,
          url: '/?tab=laporan',
        });
        setLapFeedback('Laporan terkirim ke pengurus & keamanan.');
      }

      setLapJudul('');
      setLapDeskripsi('');
      setLapFile(null);
    } catch (err) {
      setLapFeedback(err instanceof Error ? err.message : 'Gagal mengirim laporan.');
    } finally {
      setIsSubmittingLap(false);
    }
  };

  const handleSaveResponse = async (laporanId: string) => {
    try {
      await updateDoc(doc(db, 'perumahan', perumahan.id, 'laporan', laporanId), {
        status: responseStatus,
        tanggapan_pengurus: responseText.trim(),
        updated_at: serverTimestamp(),
      });
      if (isPengurus) {
        const targetLap = laporanList.find((l) => l.id === laporanId);
        await recordAdminActivity(perumahan.id, auditActor, {
          kategori: 'Surat & Pengumuman',
          jenis_aktivitas: 'Tanggapi Laporan Warga',
          detail: `Mengubah status laporan "${targetLap?.judul || laporanId}" menjadi ${responseStatus}`,
          target_info: targetLap?.judul || laporanId,
        });
      }
      setRespondingId(null);
      setResponseText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `perumahan/${perumahan.id}/laporan/${laporanId}`);
    }
  };

  const activeOnceOff = onceOffBills.filter(
    (b) => b.aktif && (!b.perumahan_id || b.perumahan_id === perumahan.id)
  );
  const tarifRutin = Math.max(0, Number(perumahan.total_iuran_rutin ?? 0));

  const currentMonthEffectiveNominal = Math.max(
    0,
    Number(
      currentMonthPayment?.total_nominal ??
        currentMonthPayment?.nominal ??
        currentMonthTagihan?.total_nominal ??
        currentMonthTagihan?.nominal ??
        tarifRutin
    )
  );

  const currentMonthSnapshotPos = useMemo<RincianPosSnapshotItem[]>(() => {
    const rawSnapshot =
      currentMonthPayment?.rincian_pos && currentMonthPayment.rincian_pos.length > 0
        ? currentMonthPayment.rincian_pos
        : currentMonthTagihan?.rincian_pos;
    return resolveEffectiveRincianPos(
      rawSnapshot,
      currentMonthEffectiveNominal,
      perumahan.pos_iuran_rutin || [],
      currentPeriodeStr
    );
  }, [
    currentMonthPayment,
    currentMonthTagihan,
    currentMonthEffectiveNominal,
    perumahan.pos_iuran_rutin,
    currentPeriodeStr,
  ]);

  const isCurrentMonthPaid =
    currentMonthPayment?.status === 'lunas' || currentMonthTagihan?.status === 'lunas';
  const isCurrentMonthPending =
    !isCurrentMonthPaid &&
    (currentMonthPayment?.status === 'menunggu_verifikasi' ||
      currentMonthTagihan?.status === 'menunggu_verifikasi');

  return (
    <div className="space-y-6">
      {/* 1 Big Button: Bayar Iuran Bulan Ini (Hidden for Security) */}
      {!isSecurity && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-5">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
              Tagihan Iuran Rutin · {NAMA_BULAN_ID[currentMonth - 1]} {currentYear} · Jatuh Tempo Tgl{' '}
              <span className="font-mono tabular-nums">{perumahan.tanggal_jatuh_tempo}</span>
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatRupiah(currentMonthEffectiveNominal)}
            </h2>
            {currentMonthEffectiveNominal <= 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isPengurus
                  ? 'Tarif iuran bulanan masih Rp 0. Atur pos & nominal iuran di menu Pengaturan > Pos Iuran.'
                  : 'Tarif iuran bulanan belum diatur oleh pengurus (Rp 0). Belum ada tagihan bulan ini.'}
              </p>
            ) : (
              currentMonthSnapshotPos.length > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                  Rincian:{' '}
                  {currentMonthSnapshotPos
                    .map((pos) => `${pos.nama} (${formatRupiah(pos.nominal)})`)
                    .join(' · ')}
                </p>
              )
            )}
          </div>

          <div className="w-full md:w-auto shrink-0">
            {currentMonthEffectiveNominal <= 0 ? (
              <div className="w-full md:w-auto inline-flex items-center justify-center md:justify-start gap-2 px-4 sm:px-5 py-3.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl font-semibold text-sm text-center">
                <span>Belum Ada Tagihan (Rp 0)</span>
              </div>
            ) : isCurrentMonthPaid ? (
              <div className="bg-emerald-50/90 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100 rounded-xl p-3.5 sm:p-4 w-full md:w-auto md:min-w-[260px] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-bold text-xs sm:text-sm min-w-0">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Struk / Kuitansi Lunas</span>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-emerald-700 dark:bg-emerald-600 text-white rounded shrink-0">
                    LUNAS
                  </span>
                </div>
                {currentMonthSnapshotPos.length > 0 && (
                  <div className="pt-1.5 border-t border-emerald-200/80 dark:border-emerald-800/80 space-y-1 text-xs text-emerald-900 dark:text-emerald-200">
                    {currentMonthSnapshotPos.map((pos, idx) => (
                      <div
                        key={pos.id || `${pos.nama}_${idx}`}
                        className="flex items-center justify-between gap-4"
                      >
                        <span className="text-emerald-800 dark:text-emerald-300 min-w-0 break-words">{pos.nama}:</span>
                        <span className="font-mono tabular-nums font-medium shrink-0">
                          {formatRupiah(pos.nominal)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="pt-1.5 border-t border-emerald-300 dark:border-emerald-800 flex items-center justify-between gap-4 text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-100">
                  <span>Total Dibayar:</span>
                  <span className="font-mono tabular-nums shrink-0">
                    {formatRupiah(currentMonthEffectiveNominal)}
                  </span>
                </div>
              </div>
            ) : isCurrentMonthPending ? (
              <div className="w-full md:w-auto inline-flex items-center justify-center md:justify-start gap-2.5 px-4 sm:px-5 py-3.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100 rounded-xl font-semibold text-xs sm:text-sm text-center">
                <span>Bukti Terkirim · Menunggu Verifikasi Bendahara</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setPayModal({
                    tipe: 'rutin',
                    tagihanId: currentMonthTagihan?.id,
                    judul: `Iuran Rutin ${NAMA_BULAN_ID[currentMonth - 1]} ${currentYear}`,
                    nominal: currentMonthEffectiveNominal,
                    rincian_pos: currentMonthSnapshotPos,
                  })
                }
                className="w-full md:w-auto inline-flex items-center justify-center gap-2.5 px-5 sm:px-6 py-3.5 sm:py-4 min-h-[48px] text-sm sm:text-base font-bold text-white bg-emerald-700 dark:bg-emerald-600 rounded-xl hover:bg-emerald-800 dark:hover:bg-emerald-500 transition-colors cursor-pointer"
              >
                <CreditCard className="w-5 h-5 shrink-0" />
                <span>Bayar Iuran Bulan Ini</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Tunggakan Iuran Bulan Sebelumnya (Warga & Pengurus) */}
      {!isSecurity && pastUnpaidPeriods.length > 0 && (
        <section className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                Tunggakan Iuran Bulan Sebelumnya ({pastUnpaidPeriods.length} Bulan)
              </h3>
              <p className="text-xs text-amber-900 dark:text-amber-300 mt-0.5">
                {isPengurus
                  ? `Iuran pribadi rumah Anda (${currentHouse || '-'}) memiliki tagihan bulan lalu yang belum dibayar.`
                  : 'Rumah Anda memiliki tagihan iuran bulan sebelumnya yang belum dibayar.'}
              </p>
            </div>
          </div>
          <div className="divide-y divide-amber-200/80 dark:divide-amber-800/70">
            {pastUnpaidPeriods.map((item) => (
              <div
                key={item.key}
                className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                    Iuran Rutin {NAMA_BULAN_ID[item.bulan - 1]} {item.tahun}
                  </p>
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    Status: <span className="font-semibold text-red-700 dark:text-red-300">Menunggak</span>
                  </p>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <span className="font-mono tabular-nums font-bold text-sm text-amber-950 dark:text-amber-100">
                    {formatRupiah(item.nominal)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPayModal({
                        tipe: 'rutin',
                        tagihanId: item.tagihanId,
                        judul: `Tunggakan Iuran ${NAMA_BULAN_ID[item.bulan - 1]} ${item.tahun}`,
                        nominal: item.nominal,
                        periode_bulan: item.bulan,
                        periode_tahun: item.tahun,
                        rincian_pos: item.rincian_pos,
                      })
                    }
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer"
                  >
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                    <span>Bayar Tunggakan</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tagihan Susulan Bulan Ini (Jika Pengurus Menerbitkan Tagihan Susulan Pos Rutin Baru) */}
      {!isSecurity && currentMonthSusulanBills.length > 0 && (
        <section className="bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                Tagihan Susulan Bulan Ini ({NAMA_BULAN_ID[currentMonth - 1]} {currentYear})
              </h3>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Tagihan susulan pos iuran rutin baru (terpisah dari tagihan utama bulan berjalan).
              </p>
            </div>
          </div>
          <div className="divide-y divide-amber-200/80 dark:divide-amber-800/70">
            {currentMonthSusulanBills.map((sb) => {
              const matchedPay = iuranList.find(
                (p) =>
                  p.status !== 'dibatalkan' &&
                  p.status !== 'ditolak' &&
                  (p.tagihan_id === sb.id ||
                    (p.is_susulan &&
                      p.pos_id === sb.pos_id &&
                      p.periode_bulan === currentMonth &&
                      p.periode_tahun === currentYear &&
                      ((currentUserNoKk && (p.no_kk || p.no_rumah || '').trim() === currentUserNoKk) ||
                        p.uid_warga === userUid)))
              );
              const sbStatus = matchedPay?.status || sb.status;
              const sbNominal = sb.total_nominal ?? sb.nominal;
              const sbPosName =
                sb.rincian_pos?.[0]?.nama || sb.keterangan || 'Pos Iuran Rutin Susulan';

              return (
                <div
                  key={sb.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">{sbPosName}</p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">ID: {sb.id}</p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100">
                      {formatRupiah(sbNominal)}
                    </span>
                    {sbStatus === 'lunas' ? (
                      <span className="px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-800 rounded-md">
                        Lunas ✓
                      </span>
                    ) : sbStatus === 'menunggu_verifikasi' ? (
                      <span className="px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800 rounded-md">
                        Menunggu Verifikasi
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setPayModal({
                            tipe: 'rutin',
                            tagihanId: sb.id,
                            judul: `Tagihan Susulan: ${sbPosName} (${NAMA_BULAN_ID[currentMonth - 1]} ${currentYear})`,
                            nominal: sbNominal,
                            rincian_pos: sb.rincian_pos,
                            pos_id: sb.pos_id,
                            is_susulan: true,
                          })
                        }
                        className="w-full min-[420px]:w-auto px-3.5 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-white bg-amber-700 dark:bg-amber-600 rounded-lg hover:bg-amber-800 dark:hover:bg-amber-500 cursor-pointer"
                      >
                        Bayar Tagihan Susulan
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* One-off Bills if any */}
      {!isSecurity && activeOnceOff.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Tagihan Sekali Bayar / Khusus</h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {activeOnceOff.map((bill) => {
              const paid = iuranList.find(
                (p) =>
                  (!p.perumahan_id || p.perumahan_id === perumahan.id) &&
                  p.tipe === 'sekali_bayar' &&
                  p.tagihan_id === bill.id &&
                  p.status !== 'dibatalkan' &&
                  p.status !== 'ditolak' &&
                  (p.uid_warga === userUid || (currentHouse && p.no_rumah === currentHouse))
              );
              return (
                <div
                  key={bill.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">{bill.judul}</p>
                    {bill.keterangan && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">{bill.keterangan}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span className="font-mono tabular-nums font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {formatRupiah(bill.nominal)}
                    </span>
                    {paid?.status === 'lunas' ? (
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Lunas</span>
                    ) : paid?.status === 'menunggu_verifikasi' ? (
                      <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">Menunggu Verifikasi</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setPayModal({
                            tipe: 'sekali_bayar',
                            tagihanId: bill.id,
                            judul: bill.judul,
                            nominal: bill.nominal,
                          })
                        }
                        className="w-full min-[420px]:w-auto px-3.5 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 cursor-pointer"
                      >
                        Bayar Tagihan
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Papan Pengumuman & Nomor Penting */}
        <div className="lg:col-span-6 space-y-6 min-w-0">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Papan Pengumuman Lingkungan</span>
              </h3>
            </div>

            {isPengurus && (
              <form onSubmit={handleCreateAnnouncement} className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <input
                  type="text"
                  required
                  value={infoJudul}
                  onChange={(e) => setInfoJudul(e.target.value)}
                  placeholder="Judul pengumuman (misal: Kerja Bakti Minggu Pagi)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <textarea
                  rows={2}
                  required
                  value={infoIsi}
                  onChange={(e) => setInfoIsi(e.target.value)}
                  placeholder="Isi pengumuman untuk warga..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={infoPenting}
                      onChange={(e) => setInfoPenting(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 shrink-0"
                    />
                    <span>Tandai Penting (tampil di banner atas)</span>
                  </label>
                  <button
                    type="submit"
                    disabled={isPostingInfo}
                    className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 cursor-pointer"
                  >
                    {isPostingInfo ? 'Mengirim...' : 'Terbitkan'}
                  </button>
                </div>
              </form>
            )}

            {/* Konten CMS Real-Time (status == 'published', perumahan_id == 'ALL' ATAU perumahan.id, urut isPinned lalu createdAt terbaru) */}
            {cmsPublishedList.length > 0 && (
              <div className="space-y-4">
                {cmsPublishedList.map((item) => {
                  const optimizedImg = getOptimizedCloudinaryUrl(item.imageUrl);
                  const isGlobal = item.perumahan_id === 'ALL';
                  return (
                    <article
                      key={item.id}
                      className={`rounded-xl border overflow-hidden transition-shadow ${
                        item.isPinned
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      }`}
                    >
                      {optimizedImg ? (
                        <div className="w-full overflow-hidden bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800">
                          <img
                            src={optimizedImg}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full max-h-64 object-cover"
                          />
                        </div>
                      ) : null}

                      <div className="p-4 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span
                            className={`px-2 py-0.5 font-semibold rounded border ${
                              isGlobal
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800'
                                : 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-800'
                            }`}
                          >
                            {isGlobal ? 'Info Sistem' : 'Info Lingkungan'}
                          </span>
                          {item.isPinned && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800 rounded">
                              <Pin className="w-3 h-3" />
                              <span>Disematkan</span>
                            </span>
                          )}
                          <span className="px-2 py-0.5 font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 rounded">
                            {item.category}
                          </span>
                          {item.authorName && (
                            <>
                              <span className="text-slate-500 dark:text-slate-400">
                                Oleh <span className="font-medium text-slate-700 dark:text-slate-200">{item.authorName}</span>
                              </span>
                              <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">·</span>
                            </>
                          )}
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {formatDateTimeId(item.createdAt)}
                          </span>
                        </div>

                        <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 break-words">
                          {item.title}
                        </h4>
                        <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">
                          {item.content}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {cmsPublishedList.length === 0 && pengumumanList.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
                Belum ada pengumuman atau informasi terbaru di lingkungan ini.
              </p>
            ) : pengumumanList.length > 0 ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {pengumumanList.map((info) => (
                  <article key={info.id} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                          {info.penting ? 'Penting' : 'Informasi'}
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span>{info.author_nama}</span>
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span className="font-mono">{formatDateTimeId(info.created_at)}</span>
                        </p>
                        <h4 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">{info.judul}</h4>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words">{info.isi}</p>
                      </div>
                      {isPengurus && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteAnnouncement(info)}
                          className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-red-700 dark:hover:text-red-400 rounded-lg cursor-pointer shrink-0"
                          title="Hapus pengumuman"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
          </section>

          {/* Nomor Penting */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>Daftar Nomor Penting</span>
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {perumahan.nomor_penting?.map((np) => {
                const digits = np.nomor.replace(/\D/g, '');
                const waDigits = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
                return (
                  <div key={np.id} className="py-2.5 flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 break-words">{np.nama}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                        {np.kategori} · <span className="font-mono">{np.nomor}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <a
                        href={`tel:${np.nomor}`}
                        className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center px-3 py-1.5 min-h-[44px] sm:min-h-[36px] text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                      >
                        Telepon
                      </a>
                      {np.isWa && (
                        <a
                          href={`https://wa.me/${waDigits}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-[420px]:flex-none inline-flex items-center justify-center px-3 py-1.5 min-h-[44px] sm:min-h-[36px] text-xs font-medium text-white bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 rounded-lg"
                        >
                          WhatsApp
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Column: Form Lapor Keluhan + Foto & Riwayat Laporan */}
        <div className="lg:col-span-6 space-y-6 min-w-0">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <MessageSquareWarning className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>{editingLap ? 'Edit Laporan Anda (Status Baru)' : 'Lapor Keluhan / Keamanan'}</span>
            </h3>

            <form onSubmit={handleSubmitLaporan} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kategori</label>
                  <select
                    value={lapKategori}
                    onChange={(e) => setLapKategori(e.target.value as LaporanWarga['kategori'])}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Fasilitas">Fasilitas</option>
                    <option value="Keamanan">Keamanan</option>
                    <option value="Kebersihan">Kebersihan</option>
                    <option value="Sosial">Sosial</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Foto Bukti (Kompresi Otomatis)
                  </label>
                  <label className="min-h-[44px] sm:min-h-[40px] flex items-center gap-2 px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 bg-white dark:bg-slate-950 min-w-0">
                    <ImagePlus className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span className="truncate text-slate-600 dark:text-slate-300">
                      {lapFile ? lapFile.name : 'Pilih foto (maks 800px JPEG)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => setLapFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>
              </div>

              <input
                type="text"
                required
                maxLength={160}
                value={lapJudul}
                onChange={(e) => setLapJudul(e.target.value)}
                placeholder="Ringkasan keluhan (misal: Lampu jalan blok C mati)"
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <textarea
                rows={3}
                required
                maxLength={2000}
                value={lapDeskripsi}
                onChange={(e) => setLapDeskripsi(e.target.value)}
                placeholder="Jelaskan lokasi dan detail kejadian..."
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />

              {lapFeedback && <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">{lapFeedback}</p>}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
                {editingLap && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLap(null);
                      setLapJudul('');
                      setLapDeskripsi('');
                    }}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Batal Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSubmittingLap}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingLap ? 'Mengirim...' : editingLap ? 'Simpan Perubahan' : 'Kirim Laporan'}
                </button>
              </div>
            </form>

            <div
              id="daftar-laporan-warga"
              className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3 scroll-mt-20"
            >
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">Daftar Laporan Lingkungan</h4>
              {laporanList.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-2">Belum ada laporan warga.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {laporanList.map((lap) => {
                    const isOwnerBaru = lap.pelapor_uid === userUid && lap.status === 'baru';
                    return (
                      <div key={lap.id} className="py-3 first:pt-0 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                              <span>{lap.kategori}</span>
                              <span aria-hidden="true" className="mx-1.5">·</span>
                              <span
                                className={`font-semibold ${
                                  lap.status === 'selesai'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : lap.status === 'diproses'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {lap.status === 'baru'
                                  ? 'Baru'
                                  : lap.status === 'diproses'
                                  ? 'Diproses'
                                  : 'Selesai'}
                              </span>
                              <span aria-hidden="true" className="mx-1.5">·</span>
                              <span>
                                {lap.pelapor_nama} ({lap.no_rumah || '-'})
                              </span>
                            </p>
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 break-words">{lap.judul}</p>
                            <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5 break-words">{lap.deskripsi}</p>
                          </div>
                          {isOwnerBaru && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLap(lap);
                                setLapKategori(lap.kategori);
                                setLapJudul(lap.judul);
                                setLapDeskripsi(lap.deskripsi);
                              }}
                              className="min-h-[44px] sm:min-h-[32px] px-3 sm:px-2.5 py-1.5 sm:py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                            >
                              Edit
                            </button>
                          )}
                        </div>

                        {lap.foto_url && (
                          <a
                            href={lap.foto_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block"
                          >
                            <img
                              src={lap.foto_url}
                              alt={lap.judul}
                              referrerPolicy="no-referrer"
                              className="h-24 w-36 object-cover rounded-lg border border-slate-200 dark:border-slate-700"
                            />
                          </a>
                        )}

                        {lap.tanggapan_pengurus && (
                          <p className="text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-slate-700 dark:text-slate-300">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">Tanggapan Pengurus:</span>{' '}
                            {lap.tanggapan_pengurus}
                          </p>
                        )}

                        {(isPengurus || isSecurity) && (
                          <div>
                            {respondingId === lap.id ? (
                              <div className="space-y-2 pt-1">
                                <div className="flex flex-col sm:flex-row gap-2">
                                  <select
                                    value={responseStatus}
                                    onChange={(e) =>
                                      setResponseStatus(e.target.value as LaporanWarga['status'])
                                    }
                                    className="w-full sm:w-auto px-2.5 py-2 min-h-[44px] sm:min-h-[38px] text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                                  >
                                    <option value="baru">Baru</option>
                                    <option value="diproses">Diproses</option>
                                    <option value="selesai">Selesai</option>
                                  </select>
                                  <input
                                    type="text"
                                    value={responseText}
                                    onChange={(e) => setResponseText(e.target.value)}
                                    placeholder="Tulis tindak lanjut..."
                                    className="flex-1 min-w-0 px-2.5 py-2 min-h-[44px] sm:min-h-[38px] text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                                  />
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveResponse(lap.id)}
                                    className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] text-xs font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg cursor-pointer"
                                  >
                                    Simpan Tanggapan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setRespondingId(null)}
                                    className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setRespondingId(lap.id);
                                  setResponseStatus(lap.status);
                                  setResponseText(lap.tanggapan_pengurus || '');
                                }}
                                className="min-h-[36px] inline-flex items-center text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                              >
                                Tanggapi / Ubah Status
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Payment Modal (QRIS / Bank / Payment Link + Compressed Proof Upload) */}
      {payModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 my-auto max-h-[92dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 break-words">{payModal.judul}</h3>
                <p className="text-sm font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                  {formatRupiah(payModal.nominal)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayModal(null)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 sm:p-4 text-sm">
              {perumahan.pengaturan_pembayaran?.qris_image_url && (
                <div className="text-center space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 break-words">
                    Scan QRIS: {perumahan.pengaturan_pembayaran.qris_nama_merchant || perumahan.nama_perumahan}
                  </p>
                  <img
                    src={perumahan.pengaturan_pembayaran.qris_image_url}
                    alt="QRIS Iuran Warga"
                    referrerPolicy="no-referrer"
                    className="mx-auto max-h-52 max-w-full rounded-lg border border-slate-200 bg-white p-1"
                  />
                </div>
              )}

              {perumahan.pengaturan_pembayaran?.bank_norek && (
                <div className="min-w-0 break-words">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Transfer Rekening RT/RW</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {perumahan.pengaturan_pembayaran.bank_nama} ·{' '}
                    <span className="font-mono break-all">{perumahan.pengaturan_pembayaran.bank_norek}</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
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
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-500"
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
                    Pengurus belum mengunggah QRIS atau rekening tujuan. Anda dapat menyerahkan uang tunai langsung ke Bendahara atau tetap unggah foto kuitansi.
                  </p>
                )}
            </div>

            <form onSubmit={handleUploadIuranProof} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Unggah Bukti Transfer / QRIS (Otomatis dikompres)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  required={!proofFile}
                  onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                  className="block w-full max-w-full min-h-[44px] text-xs sm:text-sm text-slate-600 dark:text-slate-300 file:mr-3 file:py-2.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-900 dark:file:text-slate-100 hover:file:bg-slate-200 dark:hover:file:bg-slate-700"
                />
              </div>

              {proofPreviewUrl && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate min-w-0">
                      Pratinjau ({proofFile?.name})
                    </span>
                    <button
                      type="button"
                      onClick={() => setProofFile(null)}
                      disabled={isUploadingPay}
                      className="min-h-[36px] px-2 inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:text-red-700 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Foto</span>
                    </button>
                  </div>
                  <img
                    src={proofPreviewUrl}
                    alt="Pratinjau Bukti Transfer"
                    className="max-h-48 max-w-full mx-auto rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white p-1"
                  />
                </div>
              )}

              {isUploadingPay && (
                <div className="p-2.5 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-lg text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Mengompresi & mengunggah bukti transfer...</span>
                </div>
              )}

              {payMsg && <p className="text-xs text-slate-700 dark:text-slate-200 font-medium break-words">{payMsg}</p>}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayModal(null)}
                  className="w-full sm:w-auto px-4 py-2 min-h-[44px] text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isUploadingPay || !proofFile}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] text-sm font-semibold text-white bg-emerald-700 dark:bg-emerald-600 rounded-lg hover:bg-emerald-800 dark:hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  {isUploadingPay && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isUploadingPay ? 'Mengunggah bukti...' : 'Kirim Bukti Pembayaran'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
