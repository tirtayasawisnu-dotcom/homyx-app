import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Ban,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FilePlus2,
  KeyRound,
  Loader2,
  Pencil,
  Power,
  QrCode,
  Search,
  ShieldBan,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  UserX,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { purgeResidentAccountBySuperAdmin } from '../services/accountDeletionService';
import { recordAdminActivity, type AdminAuditActor } from '../services/auditService';
import {
  buildTagihanDocId,
  createSingleTagihanIuran,
  formatPeriodeBulan,
  generateMassalTagihanIuran,
  updateWargaDataBySuperAdmin,
} from '../services/perumahanService';
import { setAccountRestriction } from '../services/securityAlertService';
import type {
  InvitedWarga,
  Perumahan,
  SecurityAccountControl,
  TagihanIuran,
  UserRole,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { formatDateId, formatRupiah, NAMA_BULAN_ID } from '../utils/imageCompressor';

export interface UnifiedPerumahanUser {
  key: string;
  uid?: string;
  inviteId?: string;
  perumahan_id: string;
  nama: string;
  role: UserRole;
  no_rumah: string;
  no_kk: string;
  nik: string;
  no_hp: string;
  email: string;
  bulan_masuk?: string;
  isActive: boolean;
  isActivatedAuth: boolean;
}

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  ketua_rt: 'Ketua RT / Lingkungan',
  sekretaris: 'Sekretaris',
  bendahara: 'Bendahara',
  pengurus: 'Pengurus Lingkungan',
  security: 'Keamanan / Security',
  satpam: 'Satpam / Keamanan',
  warga: 'Warga',
};

const PENGURUS_ROLES: UserRole[] = [
  'ketua_rt',
  'sekretaris',
  'bendahara',
  'pengurus',
  'security',
  'satpam',
];

export function buildUnifiedUsersForPerumahan(
  perumahanId: string,
  dirUsers: WargaDirectoryUser[],
  piiMap: Record<string, WargaPrivatePii>,
  invitedList: InvitedWarga[]
): UnifiedPerumahanUser[] {
  const result: UnifiedPerumahanUser[] = [];
  const matchedInviteIds = new Set<string>();

  for (const u of dirUsers) {
    const pii = piiMap[u.uid];
    // Find matching invited_warga doc if any
    const matchedInvite = invitedList.find(
      (inv) =>
        inv.perumahan_id === perumahanId &&
        (inv.activated_uid === u.uid ||
          (pii?.email && inv.email && inv.email.toLowerCase() === pii.email.toLowerCase()) ||
          (pii?.no_hp && inv.no_hp && inv.no_hp === pii.no_hp) ||
          (u.no_rumah &&
            inv.no_rumah &&
            inv.no_rumah.toLowerCase() === u.no_rumah.toLowerCase() &&
            inv.nama.toLowerCase() === u.nama.toLowerCase()))
    );

    if (matchedInvite) {
      matchedInviteIds.add(matchedInvite.id);
    }

    const isActive = !u.is_deleted && u.status_hunian !== 'alumni';

    result.push({
      key: `uid_${u.uid}`,
      uid: u.uid,
      inviteId: matchedInvite?.id,
      perumahan_id: perumahanId,
      nama: u.nama || matchedInvite?.nama || '-',
      role: u.role,
      no_rumah: u.no_rumah || matchedInvite?.no_rumah || '-',
      no_kk: u.no_kk || pii?.no_kk || matchedInvite?.no_kk || '-',
      nik: pii?.nik || matchedInvite?.nik || '-',
      no_hp: pii?.no_hp || matchedInvite?.no_hp || '-',
      email: pii?.email || matchedInvite?.email || '-',
      bulan_masuk: u.bulan_masuk || matchedInvite?.bulan_masuk || '',
      isActive,
      isActivatedAuth: true,
    });
  }

  for (const inv of invitedList) {
    if (inv.perumahan_id !== perumahanId) continue;
    if (matchedInviteIds.has(inv.id)) continue;
    if (inv.activated_uid && dirUsers.some((d) => d.uid === inv.activated_uid)) continue;

    const isActive = !inv.is_deleted && inv.status_hunian !== 'alumni';

    result.push({
      key: `inv_${inv.id}`,
      uid: inv.activated_uid,
      inviteId: inv.id,
      perumahan_id: perumahanId,
      nama: inv.nama || '-',
      role: inv.role,
      no_rumah: inv.no_rumah || '-',
      no_kk: inv.no_kk || '-',
      nik: inv.nik || '-',
      no_hp: inv.no_hp || '-',
      email: inv.email || '-',
      bulan_masuk: inv.bulan_masuk || '',
      isActive,
      isActivatedAuth: inv.status === 'active' || Boolean(inv.activated_uid),
    });
  }

  return result.sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
}

interface SuperAdminPerumahanDetailModalProps {
  perumahan: Perumahan;
  dirUsers: WargaDirectoryUser[];
  invitedList: InvitedWarga[];
  accountControls?: SecurityAccountControl[];
  adminUid: string;
  adminEmail?: string;
  onClose: () => void;
}

export function SuperAdminPerumahanDetailModal({
  perumahan,
  dirUsers,
  invitedList,
  accountControls = [],
  adminUid,
  adminEmail,
  onClose,
}: SuperAdminPerumahanDetailModalProps) {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const [piiMap, setPiiMap] = useState<Record<string, WargaPrivatePii>>({});
  const [tagihanList, setTagihanList] = useState<TagihanIuran[]>([]);
  const [wargaStatusFilter, setWargaStatusFilter] = useState<'semua' | 'aktif' | 'nonaktif'>('semua');
  const [wargaSearch, setWargaSearch] = useState('');
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Super Admin Generate Tagihan Massal 1 Bulan & + Tambah Iuran states (isolated to perumahan.id)
  const [filterBulanTagihan, setFilterBulanTagihan] = useState<number>(currentMonth);
  const [filterTahunTagihan, setFilterTahunTagihan] = useState<number>(currentYear);

  const [showMassalModal, setShowMassalModal] = useState(false);
  const [massalBulan, setMassalBulan] = useState<number>(currentMonth);
  const [massalTahun, setMassalTahun] = useState<number>(currentYear);
  const [massalNominal, setMassalNominal] = useState<number>(
    Math.max(0, Number(perumahan.total_iuran_rutin ?? 0))
  );
  const [massalKeterangan, setMassalKeterangan] = useState<string>(
    `Iuran Rutin ${NAMA_BULAN_ID[currentMonth - 1]} ${currentYear}`
  );
  const [isGeneratingMassal, setIsGeneratingMassal] = useState(false);
  const [massalError, setMassalError] = useState<string | null>(null);
  const [massalResultMsg, setMassalResultMsg] = useState<string | null>(null);

  // Edit / Koreksi Data Warga & Pengurus (UU PDP)
  const [editTarget, setEditTarget] = useState<UnifiedPerumahanUser | null>(null);
  const [editNama, setEditNama] = useState('');
  const [editRumah, setEditRumah] = useState('');
  const [editKk, setEditKk] = useState('');
  const [editNik, setEditNik] = useState('');
  const [editHp, setEditHp] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<Exclude<UserRole, 'super_admin'>>('warga');
  const [editBulanMasuk, setEditBulanMasuk] = useState('');
  const [editAlasan, setEditAlasan] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Security Account Control (Cabut Sesi / Blokir / Aktifkan Kembali)
  const [controlModal, setControlModal] = useState<{
    uid: string;
    nama: string;
    roleLabel: string;
    mode: 'revoke_session' | 'block' | 'unblock';
  } | null>(null);
  const [controlReason, setControlReason] = useState('');
  const [isSavingControl, setIsSavingControl] = useState(false);
  const [controlError, setControlError] = useState<string | null>(null);

  // Permanent total purge of a user & all data inside the housing complex / system
  const [purgeUserTarget, setPurgeUserTarget] = useState<UnifiedPerumahanUser | null>(null);
  const [purgeUserConfirmText, setPurgeUserConfirmText] = useState('');
  const [isPurgingUser, setIsPurgingUser] = useState(false);
  const [purgeUserError, setPurgeUserError] = useState<string | null>(null);

  const accountControlByUid = useMemo(() => {
    const map = new Map<string, SecurityAccountControl>();
    accountControls.forEach((ctrl) => {
      if (ctrl.uid) {
        map.set(ctrl.uid, ctrl);
      }
    });
    return map;
  }, [accountControls]);

  const superAdminAuditActor: AdminAuditActor = useMemo(
    () => ({
      uid: adminUid,
      nama: adminEmail || 'Super Admin',
      email: adminEmail,
      role: 'super_admin',
    }),
    [adminUid, adminEmail]
  );

  useEffect(() => {
    const unsubPii = onSnapshot(
      collection(db, 'perumahan', perumahan.id, 'users_pii'),
      (snap) => {
        const nextMap: Record<string, WargaPrivatePii> = {};
        snap.docs.forEach((d) => {
          nextMap[d.id] = d.data() as WargaPrivatePii;
        });
        setPiiMap(nextMap);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${perumahan.id}/users_pii`)
    );

    const unsubTagihan = onSnapshot(
      query(collection(db, 'tagihan_iuran'), where('perumahan_id', '==', perumahan.id)),
      (snap) => {
        setTagihanList(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<TagihanIuran, 'id'>) }))
            .filter((t) => t.perumahan_id === perumahan.id)
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tagihan_iuran')
    );

    return () => {
      unsubPii();
      unsubTagihan();
    };
  }, [perumahan.id]);

  const unifiedUsers = useMemo(
    () => buildUnifiedUsersForPerumahan(perumahan.id, dirUsers, piiMap, invitedList),
    [perumahan.id, dirUsers, piiMap, invitedList]
  );

  const pengurusList = useMemo(
    () => unifiedUsers.filter((u) => PENGURUS_ROLES.includes(u.role)),
    [unifiedUsers]
  );

  const wargaList = useMemo(
    () => unifiedUsers.filter((u) => u.role === 'warga'),
    [unifiedUsers]
  );

  const activeUnifiedUsers = useMemo(
    () => unifiedUsers.filter((u) => u.isActive && u.role !== 'security' && u.role !== 'satpam'),
    [unifiedUsers]
  );

  const getUnifiedUserWargaId = (u: UnifiedPerumahanUser) => u.uid || u.inviteId || u.key;
  const getUnifiedUserNoKk = (u: UnifiedPerumahanUser) => {
    const rawKk = (u.no_kk || '').trim();
    if (rawKk && rawKk !== '-') return rawKk;
    const rawRumah = (u.no_rumah || '').trim();
    if (rawRumah && rawRumah !== '-') return rawRumah;
    return getUnifiedUserWargaId(u);
  };

  // Group active residents by unique No. KK (1 household / bill per unique No. KK)
  const activeUniqueKkHouseholds = useMemo(() => {
    const byKk = new Map<string, UnifiedPerumahanUser>();
    for (const u of activeUnifiedUsers) {
      const kk = getUnifiedUserNoKk(u);
      const existing = byKk.get(kk);
      if (!existing || (!existing.uid && u.uid)) {
        byKk.set(kk, u);
      }
    }
    return Array.from(byKk.values()).sort((a, b) =>
      (a.no_rumah || '').localeCompare(b.no_rumah || '', 'id')
    );
  }, [activeUnifiedUsers]);

  const uniqueActiveKkCount = activeUniqueKkHouseholds.length;

  const filteredPeriodKey = useMemo(
    () => formatPeriodeBulan(filterTahunTagihan, filterBulanTagihan),
    [filterTahunTagihan, filterBulanTagihan]
  );

  const periodTagihanList = useMemo(
    () =>
      tagihanList
        .filter(
          (t) =>
            t.perumahan_id === perumahan.id &&
            (t.periode_bulan === filteredPeriodKey ||
              (t.bulan === filterBulanTagihan && t.tahun === filterTahunTagihan))
        )
        .sort((a, b) => (a.no_rumah || '').localeCompare(b.no_rumah || '', 'id')),
    [tagihanList, perumahan.id, filteredPeriodKey, filterBulanTagihan, filterTahunTagihan]
  );



  const handleOpenMassalModal = () => {
    setMassalBulan(filterBulanTagihan);
    setMassalTahun(filterTahunTagihan);
    setMassalNominal(Math.max(0, Number(perumahan.total_iuran_rutin ?? 0)));
    setMassalKeterangan(
      `Iuran Rutin ${NAMA_BULAN_ID[filterBulanTagihan - 1]} ${filterTahunTagihan}`
    );
    setMassalError(null);
    setMassalResultMsg(null);
    setShowMassalModal(true);
  };

  const handleGenerateMassalSuperAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (isGeneratingMassal) return;
    setIsGeneratingMassal(true);
    setMassalError(null);
    setMassalResultMsg(null);
    setFeedback(null);

    try {
      const res = await generateMassalTagihanIuran(
        perumahan.id,
        {
          bulan: massalBulan,
          tahun: massalTahun,
          nominal: massalNominal,
          keterangan:
            massalKeterangan.trim() ||
            `Iuran Rutin ${NAMA_BULAN_ID[massalBulan - 1]} ${massalTahun}`,
        },
        superAdminAuditActor
      );
      setMassalResultMsg(res.message);
      setFeedback(res.message);
      setFilterBulanTagihan(massalBulan);
      setFilterTahunTagihan(massalTahun);
    } catch (err) {
      setMassalError(
        err instanceof Error ? err.message : 'Gagal melakukan Generate Tagihan Massal 1 Bulan.'
      );
    } finally {
      setIsGeneratingMassal(false);
    }
  };



  const filteredWargaList = useMemo(() => {
    const q = wargaSearch.trim().toLowerCase();
    return wargaList.filter((w) => {
      if (wargaStatusFilter === 'aktif' && !w.isActive) return false;
      if (wargaStatusFilter === 'nonaktif' && w.isActive) return false;
      if (!q) return true;
      return (
        w.nama.toLowerCase().includes(q) ||
        w.no_kk.toLowerCase().includes(q) ||
        w.no_rumah.toLowerCase().includes(q) ||
        w.no_hp.toLowerCase().includes(q)
      );
    });
  }, [wargaList, wargaStatusFilter, wargaSearch]);

  const handleToggleUserStatus = async (target: UnifiedPerumahanUser) => {
    setTogglingKey(target.key);
    setFeedback(null);
    const nextActive = !target.isActive;
    const nextIsDeleted = !nextActive;
    const nextStatusHunian = nextActive ? 'aktif' : 'alumni';

    try {
      if (target.uid) {
        await updateDoc(doc(db, 'perumahan', perumahan.id, 'users', target.uid), {
          is_deleted: nextIsDeleted,
          status_hunian: nextStatusHunian,
          updated_at: serverTimestamp(),
        });
      }
      if (target.inviteId) {
        await updateDoc(doc(db, 'invited_warga', target.inviteId), {
          is_deleted: nextIsDeleted,
          status_hunian: nextStatusHunian,
          updated_at: serverTimestamp(),
        });
      }

      await recordAdminActivity(
        perumahan.id,
        {
          uid: adminUid,
          nama: adminEmail || 'Super Admin',
          email: adminEmail,
          role: 'super_admin',
        },
        {
          kategori: 'Data Warga',
          jenis_aktivitas: nextActive ? 'Aktifkan Akun Pengguna' : 'Nonaktifkan Akun Pengguna',
          detail: `Super Admin mengubah status akun ${target.nama} (${ROLE_LABELS[target.role]} - Blok ${target.no_rumah}) di ${perumahan.nama_perumahan} menjadi ${nextActive ? 'AKTIF' : 'NONAKTIF'}.`,
          target_info: `${target.nama} (${target.no_rumah})`,
        }
      );

      setFeedback(
        `Status akun "${target.nama}" berhasil diubah menjadi ${nextActive ? 'Aktif' : 'Nonaktif'}.`
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Gagal mengubah status aktif akun pengguna.'
      );
    } finally {
      setTogglingKey(null);
    }
  };

  const handleOpenEditUser = (target: UnifiedPerumahanUser) => {
    setEditTarget(target);
    setEditNama(target.nama === '-' ? '' : target.nama);
    setEditRumah(target.no_rumah === '-' ? '' : target.no_rumah);
    setEditKk(target.no_kk === '-' ? '' : target.no_kk);
    setEditNik(target.nik === '-' ? '' : target.nik);
    setEditHp(target.no_hp === '-' ? '' : target.no_hp);
    setEditEmail(target.email === '-' ? '' : target.email);
    setEditRole(target.role === 'super_admin' ? 'warga' : target.role);
    setEditBulanMasuk(target.bulan_masuk || '');
    setEditAlasan('');
    setEditError(null);
  };

  const handleSaveEditUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget || isSavingEdit) return;
    setIsSavingEdit(true);
    setEditError(null);
    setFeedback(null);

    try {
      await updateWargaDataBySuperAdmin(
        perumahan.id,
        {
          uid: editTarget.uid,
          inviteId: editTarget.inviteId,
          oldNama: editTarget.nama,
          oldRumah: editTarget.no_rumah,
          oldRole: editTarget.role,
        },
        {
          nama: editNama,
          no_rumah: editRumah,
          no_kk: editKk,
          nik: editNik,
          no_hp: editHp,
          email: editEmail,
          role: editRole,
          bulan_masuk: editBulanMasuk,
          alasan_koreksi: editAlasan,
        },
        superAdminAuditActor
      );
      setFeedback(`Data "${editNama.trim()}" berhasil dikoreksi & dicatat ke log audit.`);
      setEditTarget(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal menyimpan koreksi data warga.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleOpenControlModal = (
    target: UnifiedPerumahanUser,
    mode: 'revoke_session' | 'block' | 'unblock'
  ) => {
    if (!target.uid) return;
    setControlModal({
      uid: target.uid,
      nama: target.nama,
      roleLabel: ROLE_LABELS[target.role] || target.role,
      mode,
    });
    setControlReason(
      mode === 'revoke_session'
        ? 'Permintaan logout paksa seluruh perangkat aktif untuk verifikasi ulang.'
        : mode === 'block'
        ? 'Akun dibatasi sementara oleh Super Admin karena indikasi penyalahgunaan akses.'
        : 'Pemulihan akses akun setelah klarifikasi dan verifikasi selesai.'
    );
    setControlError(null);
  };

  const handleSubmitAccountControl = async (e: FormEvent) => {
    e.preventDefault();
    if (!controlModal || isSavingControl) return;
    if (controlReason.trim().length < 3) {
      setControlError('Alasan tindakan wajib diisi minimal 3 karakter.');
      return;
    }
    setIsSavingControl(true);
    setControlError(null);
    setFeedback(null);
    try {
      await setAccountRestriction({
        targetUid: controlModal.uid,
        targetLabel: `${controlModal.nama} (${controlModal.roleLabel})`,
        perumahanId: perumahan.id,
        mode: controlModal.mode,
        reason: controlReason,
        adminUid,
        adminEmail: adminEmail || 'Super Admin',
      });
      setFeedback(
        controlModal.mode === 'block'
          ? `Akun "${controlModal.nama}" berhasil DIBLOKIR & dikeluarkan dari semua sesi.`
          : controlModal.mode === 'revoke_session'
          ? `Sesi aktif "${controlModal.nama}" berhasil dicabut. Pengguna wajib login ulang.`
          : `Blokir akun "${controlModal.nama}" berhasil dibuka kembali.`
      );
      setControlModal(null);
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : 'Gagal menyimpan kontrol akses akun.'
      );
    } finally {
      setIsSavingControl(false);
    }
  };

  const handleOpenPurgeUserModal = (target: UnifiedPerumahanUser) => {
    setPurgeUserTarget(target);
    setPurgeUserConfirmText('');
    setPurgeUserError(null);
  };

  const handleConfirmPurgeUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!purgeUserTarget || isPurgingUser) return;
    if (purgeUserConfirmText.trim().toUpperCase() !== 'HAPUS TOTAL') {
      setPurgeUserError('Ketik kata konfirmasi "HAPUS TOTAL" dengan tepat untuk melanjutkan.');
      return;
    }
    setIsPurgingUser(true);
    setPurgeUserError(null);
    setFeedback(null);
    try {
      const result = await purgeResidentAccountBySuperAdmin({
        perumahanId: perumahan.id,
        namaPerumahan: perumahan.nama_perumahan,
        targetUid: purgeUserTarget.uid,
        targetInviteId: purgeUserTarget.inviteId,
        targetNama: purgeUserTarget.nama,
        targetNoRumah: purgeUserTarget.no_rumah,
        targetNoKk: purgeUserTarget.no_kk === '-' ? undefined : purgeUserTarget.no_kk,
        targetEmail: purgeUserTarget.email === '-' ? undefined : purgeUserTarget.email,
        targetNoHp: purgeUserTarget.no_hp === '-' ? undefined : purgeUserTarget.no_hp,
        targetRole: purgeUserTarget.role,
        adminActor: superAdminAuditActor,
      });
      setFeedback(
        `Akun & seluruh data "${purgeUserTarget.nama}" berhasil dihapus total (${result.deletedDocsCount} dokumen dibersihkan).`
      );
      setPurgeUserTarget(null);
    } catch (err) {
      setPurgeUserError(
        err instanceof Error ? err.message : 'Gagal menghapus total akun & data warga.'
      );
    } finally {
      setIsPurgingUser(false);
    }
  };

  const payCfg = perumahan.pengaturan_pembayaran;
  const activePengurusCount = pengurusList.filter((u) => u.isActive).length;
  const activeWargaCount = wargaList.filter((u) => u.isActive).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-6 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94dvh] sm:max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Header Modal */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-900 dark:bg-slate-950 text-white border-b border-slate-800 flex items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-400 shrink-0" />
              <h2 className="text-base sm:text-lg font-bold tracking-tight break-words">
                {perumahan.nama_perumahan}
              </h2>
              <span className="px-2 py-0.5 text-[11px] font-mono bg-slate-800 text-emerald-300 rounded-md border border-slate-700 break-all">
                {perumahan.id}
              </span>
              <span
                className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                  perumahan.status_aktif
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : 'bg-red-500/20 text-red-300 border border-red-500/30'
                }`}
              >
                {perumahan.status_aktif ? 'Lingkungan Aktif' : 'Lingkungan Nonaktif'}
              </span>
            </div>
            <p className="text-xs text-slate-300 break-words">
              {perumahan.rt_rw}
              {perumahan.kelurahan ? ` · Kel. ${perumahan.kelurahan}` : ''}
              {perumahan.kecamatan ? ` · Kec. ${perumahan.kecamatan}` : ''}
              {perumahan.kota ? ` · ${perumahan.kota}` : ''} · Paket{' '}
              <span className="uppercase font-semibold text-white">
                {perumahan.paket_langganan}
              </span>{' '}
              (Aktif s/d {formatDateId(perumahan.masa_aktif_hingga)})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer shrink-0"
            title="Tutup Detail Perumahan"
            aria-label="Tutup Detail Perumahan"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Modal */}
        <div className="p-3.5 sm:p-6 overflow-y-auto space-y-5 sm:space-y-6 flex-1 bg-slate-50 dark:bg-slate-950">
          {feedback && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs sm:text-sm text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words">{feedback}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="min-h-[36px] px-2 text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-100 font-semibold cursor-pointer shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {/* Ringkasan Cepat */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">Nominal Iuran Bulanan</p>
                <p className="text-base font-bold font-mono text-slate-900 dark:text-slate-100 break-words">
                  {formatRupiah(perumahan.total_iuran_rutin || 0)}
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-700 dark:text-blue-400 shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">Jumlah Pengurus Aktif</p>
                <p className="text-base font-bold text-slate-900 dark:text-slate-100 break-words">
                  {activePengurusCount}{' '}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    dari {pengurusList.length} terdaftar
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-400 shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">Jumlah Warga Aktif (Individu)</p>
                <p className="text-base font-bold text-slate-900 dark:text-slate-100 break-words">
                  {activeWargaCount}{' '}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    dari {wargaList.length} terdaftar
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-400 shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">Jumlah KK Aktif (No. KK Unik)</p>
                <p className="text-base font-bold text-slate-900 dark:text-slate-100 break-words">
                  {uniqueActiveKkCount}{' '}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    KK (Dasar Tagihan & Perumahan)
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* BAGIAN A: Info Setting Iuran Lingkungan */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 bg-slate-100/80 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CreditCard className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                  Bagian A — Info Setting Iuran Lingkungan (Mode Pantau)
                </h3>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">Read-Only</span>
            </div>

            <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Tarif & Jatuh Tempo */}
              <div className="space-y-3 min-w-0">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Iuran Rutin Bulanan</p>
                  <p className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 break-words">
                    {formatRupiah(perumahan.total_iuran_rutin || 0)} / bulan
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg px-3 py-2">
                  <Calendar className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span className="break-words">
                    Jatuh Tempo: <strong>Setiap Tanggal {perumahan.tanggal_jatuh_tempo || 10}</strong>
                  </span>
                </div>

                <div className="space-y-1.5 pt-1">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Rincian Pos Iuran Rutin:</p>
                  {perumahan.pos_iuran_rutin && perumahan.pos_iuran_rutin.length > 0 ? (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50/50 dark:bg-slate-800/40">
                      {perumahan.pos_iuran_rutin.map((pos) => (
                        <div
                          key={pos.id}
                          className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-slate-700 dark:text-slate-300 break-words min-w-0">{pos.nama}</span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                            {formatRupiah(pos.nominal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 dark:text-slate-500 italic">
                      Belum ada rincian pos iuran rutin.
                    </p>
                  )}
                </div>
              </div>

              {/* Rekening Tujuan & Metode Pembayaran */}
              <div className="space-y-3 min-w-0">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Metode Pembayaran Aktif</p>
                  <p className="text-xs font-semibold uppercase text-slate-800 dark:text-slate-200 mt-0.5 break-words">
                    {payCfg?.metode_aktif
                      ? payCfg.metode_aktif.replace('_', ' ')
                      : 'Belum Dikonfigurasi'}
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2 text-xs">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">Rekening Tujuan Lingkungan</p>
                  <div className="space-y-1 text-slate-600 dark:text-slate-400">
                    <p className="break-words">
                      Bank:{' '}
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {payCfg?.bank_nama || 'Belum diatur'}
                      </span>
                    </p>
                    <p className="break-words">
                      No. Rekening:{' '}
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                        {payCfg?.bank_norek || 'Belum diatur'}
                      </span>
                    </p>
                    <p className="break-words">
                      Atas Nama:{' '}
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {payCfg?.bank_atas_nama || 'Belum diatur'}
                      </span>
                    </p>
                  </div>
                </div>

                {payCfg?.payment_link_url && (
                  <div className="p-3 bg-blue-50/60 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-xl text-xs space-y-1">
                    <p className="font-semibold text-blue-900 dark:text-blue-200 break-words">
                      {payCfg.payment_link_label || 'Link Pembayaran Eksternal'}
                    </p>
                    <a
                      href={payCfg.payment_link_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline break-all"
                    >
                      <span>{payCfg.payment_link_url}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                )}
              </div>

              {/* Pratinjau QRIS Lingkungan */}
              <div className="space-y-2 min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <QrCode className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Pratinjau QRIS Lingkungan</span>
                </div>
                {payCfg?.qris_image_url ? (
                  <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl flex flex-col items-center text-center space-y-2">
                    <a
                      href={payCfg.qris_image_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Klik untuk memperbesar QRIS"
                      className="max-w-full"
                    >
                      <img
                        src={payCfg.qris_image_url}
                        alt="QRIS Lingkungan"
                        className="max-h-40 max-w-full rounded-lg border border-slate-200 object-contain bg-white p-1"
                      />
                    </a>
                    {payCfg.qris_nama_merchant && (
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 break-words">
                        Merchant: {payCfg.qris_nama_merchant}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="h-36 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl flex flex-col items-center justify-center text-center p-4">
                    <QrCode className="w-6 h-6 text-slate-400 dark:text-slate-500 mb-1" />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Pengurus belum mengunggah gambar QRIS lingkungan.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* BAGIAN B: Daftar Pengurus Aktif */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 bg-slate-100/80 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                  Bagian B — Daftar Pengurus Lingkungan ({pengurusList.length})
                </h3>
              </div>
              <span className="text-xs text-slate-600 dark:text-slate-400 shrink-0">
                Aktif: <strong className="text-slate-900 dark:text-slate-100">{activePengurusCount}</strong>
              </span>
            </div>

            {/* Mobile Card List (md:hidden) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {pengurusList.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada data pengurus terdaftar pada perumahan ini.
                </p>
              ) : (
                pengurusList.map((p) => {
                  const ctrl = p.uid ? accountControlByUid.get(p.uid) : undefined;
                  const isBlocked = Boolean(ctrl?.is_blocked);
                  const isRevoked = Boolean(ctrl && (ctrl.revoked_after_epoch_sec || 0) > 0);
                  const canControlAuth = Boolean(p.uid && p.uid !== adminUid);
                  return (
                  <div key={p.key} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">{p.nama}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                          Blok/Rumah: {p.no_rumah} ·{' '}
                          {p.isActivatedAuth ? 'Sudah Login' : 'Undangan Pending'}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                          {ROLE_LABELS[p.role] || p.role}
                        </span>
                        {p.isActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Aktif</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                            <XCircle className="w-3 h-3" />
                            <span>Nonaktif</span>
                          </span>
                        )}
                        {isBlocked ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800">
                            <Ban className="w-3 h-3" />
                            <span>Diblokir</span>
                          </span>
                        ) : isRevoked ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                            <KeyRound className="w-3 h-3" />
                            <span>Sesi Dicabut</span>
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5 font-mono">
                      <p className="break-all">Email: {p.email}</p>
                      <p className="break-all">HP: {p.no_hp}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEditUser(p)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        disabled={togglingKey === p.key}
                        onClick={() => void handleToggleUserStatus(p)}
                        className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                          p.isActive
                            ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border-red-200 dark:border-red-800'
                            : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{p.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                      </button>
                      {canControlAuth && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenControlModal(p, 'revoke_session')}
                            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border-amber-200 dark:border-amber-800 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Cabut Sesi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenControlModal(p, isBlocked ? 'unblock' : 'block')
                            }
                            className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                              isBlocked
                                ? 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800'
                                : 'text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            {isBlocked ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" />
                                <span>Buka Blokir</span>
                              </>
                            ) : (
                              <>
                                <Ban className="w-3.5 h-3.5" />
                                <span>Blokir Akun</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                      {p.role !== 'super_admin' && p.uid !== adminUid && (
                        <button
                          type="button"
                          onClick={() => handleOpenPurgeUserModal(p)}
                          className="col-span-2 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border text-white bg-red-600 hover:bg-red-700 border-red-700 cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Hapus Total Akun &amp; Data</span>
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Nama Pengurus</th>
                    <th className="py-2.5 px-4 font-semibold">Jabatan</th>
                    <th className="py-2.5 px-4 font-semibold">Email</th>
                    <th className="py-2.5 px-4 font-semibold">No. HP</th>
                    <th className="py-2.5 px-4 font-semibold">Status Aktif</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {pengurusList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        Belum ada data pengurus terdaftar pada perumahan ini.
                      </td>
                    </tr>
                  ) : (
                    pengurusList.map((p) => {
                      const ctrl = p.uid ? accountControlByUid.get(p.uid) : undefined;
                      const isBlocked = Boolean(ctrl?.is_blocked);
                      const isRevoked = Boolean(ctrl && (ctrl.revoked_after_epoch_sec || 0) > 0);
                      const canControlAuth = Boolean(p.uid && p.uid !== adminUid);
                      return (
                      <tr key={p.key} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{p.nama}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Blok/Rumah: {p.no_rumah} ·{' '}
                            {p.isActivatedAuth ? 'Sudah Login' : 'Undangan Pending'}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                            {ROLE_LABELS[p.role] || p.role}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 break-all">{p.email}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">{p.no_hp}</td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-1">
                            {p.isActive ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Aktif</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Nonaktif</span>
                              </span>
                            )}
                            {isBlocked ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800">
                                <Ban className="w-3 h-3" />
                                <span>Diblokir</span>
                              </span>
                            ) : isRevoked ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                                <KeyRound className="w-3 h-3" />
                                <span>Sesi Dicabut</span>
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditUser(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              disabled={togglingKey === p.key}
                              onClick={() => void handleToggleUserStatus(p)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                                p.isActive
                                  ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border-red-200 dark:border-red-800'
                                  : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800'
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{p.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                            </button>
                            {canControlAuth && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenControlModal(p, 'revoke_session')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border-amber-200 dark:border-amber-800 cursor-pointer"
                                  title="Paksa logout seluruh sesi login akun ini"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                  <span>Cabut Sesi</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenControlModal(p, isBlocked ? 'unblock' : 'block')
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                                    isBlocked
                                      ? 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800'
                                      : 'text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border-rose-200 dark:border-rose-800'
                                  }`}
                                >
                                  {isBlocked ? (
                                    <>
                                      <Unlock className="w-3.5 h-3.5" />
                                      <span>Buka Blokir</span>
                                    </>
                                  ) : (
                                    <>
                                      <Ban className="w-3.5 h-3.5" />
                                      <span>Blokir</span>
                                    </>
                                  )}
                                </button>
                              </>
                            )}
                            {p.role !== 'super_admin' && p.uid !== adminUid && (
                              <button
                                type="button"
                                onClick={() => handleOpenPurgeUserModal(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border text-white bg-red-600 hover:bg-red-700 border-red-700 cursor-pointer"
                                title="Hapus permanen akun & seluruh data pengguna ini"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus Total</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* BAGIAN C: Daftar Warga Aktif */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 bg-slate-100/80 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                  Bagian C — Daftar Warga ({filteredWargaList.length} dari {wargaList.length})
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                {/* Filter Status */}
                <div className="inline-flex p-0.5 bg-slate-200/80 dark:bg-slate-800 rounded-lg text-xs">
                  {(
                    [
                      ['semua', 'Semua'],
                      ['aktif', 'Aktif'],
                      ['nonaktif', 'Nonaktif'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setWargaStatusFilter(val)}
                      className={`min-h-[40px] sm:min-h-[32px] px-2.5 py-1 font-semibold rounded-md cursor-pointer ${
                        wargaStatusFilter === val
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Kotak Pencarian */}
                <div className="relative flex-1 sm:flex-initial min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={wargaSearch}
                    onChange={(e) => setWargaSearch(e.target.value)}
                    placeholder="Cari nama, No. KK, blok rumah..."
                    className="min-h-[44px] sm:min-h-[36px] pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg w-full sm:w-64"
                  />
                </div>
              </div>
            </div>

            {/* Mobile Card List (md:hidden) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {filteredWargaList.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada data warga yang cocok dengan filter / pencarian.
                </p>
              ) : (
                filteredWargaList.map((w) => {
                  const ctrl = w.uid ? accountControlByUid.get(w.uid) : undefined;
                  const isBlocked = Boolean(ctrl?.is_blocked);
                  const isRevoked = Boolean(ctrl && (ctrl.revoked_after_epoch_sec || 0) > 0);
                  const canControlAuth = Boolean(w.uid && w.uid !== adminUid);
                  return (
                  <div key={w.key} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">{w.nama}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                          {w.email !== '-' ? `${w.email} · ` : ''}
                          {w.isActivatedAuth ? 'Akun Teraktivasi' : 'Undangan Terdaftar'}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {w.isActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Aktif</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                            <XCircle className="w-3 h-3" />
                            <span>Nonaktif</span>
                          </span>
                        )}
                        {isBlocked ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800">
                            <Ban className="w-3 h-3" />
                            <span>Diblokir</span>
                          </span>
                        ) : isRevoked ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                            <KeyRound className="w-3 h-3" />
                            <span>Sesi Dicabut</span>
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono">
                      <div>
                        <span className="block text-[10px] font-sans uppercase text-slate-400">Blok / Rumah</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 break-words">{w.no_rumah}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] font-sans uppercase text-slate-400">No. HP</span>
                        <span className="break-all">{w.no_hp}</span>
                      </div>
                      <div className="col-span-2">
                        <span className="block text-[10px] font-sans uppercase text-slate-400">No. KK</span>
                        <span className="break-all">{w.no_kk}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEditUser(w)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        disabled={togglingKey === w.key}
                        onClick={() => void handleToggleUserStatus(w)}
                        className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                          w.isActive
                            ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border-red-200 dark:border-red-800'
                            : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{w.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                      </button>
                      {canControlAuth && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenControlModal(w, 'revoke_session')}
                            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border-amber-200 dark:border-amber-800 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Cabut Sesi</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenControlModal(w, isBlocked ? 'unblock' : 'block')
                            }
                            className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                              isBlocked
                                ? 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800'
                                : 'text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            {isBlocked ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" />
                                <span>Buka Blokir</span>
                              </>
                            ) : (
                              <>
                                <Ban className="w-3.5 h-3.5" />
                                <span>Blokir Akun</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                      {w.role !== 'super_admin' && w.uid !== adminUid && (
                        <button
                          type="button"
                          onClick={() => handleOpenPurgeUserModal(w)}
                          className="col-span-2 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border text-white bg-red-600 hover:bg-red-700 border-red-700 cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Hapus Total Akun &amp; Data</span>
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Nama Warga</th>
                    <th className="py-2.5 px-4 font-semibold">No. KK</th>
                    <th className="py-2.5 px-4 font-semibold">Blok / Alamat Rumah</th>
                    <th className="py-2.5 px-4 font-semibold">No. HP</th>
                    <th className="py-2.5 px-4 font-semibold">Status Aktif</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredWargaList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        Tidak ada data warga yang cocok dengan filter / pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredWargaList.map((w) => {
                      const ctrl = w.uid ? accountControlByUid.get(w.uid) : undefined;
                      const isBlocked = Boolean(ctrl?.is_blocked);
                      const isRevoked = Boolean(ctrl && (ctrl.revoked_after_epoch_sec || 0) > 0);
                      const canControlAuth = Boolean(w.uid && w.uid !== adminUid);
                      return (
                      <tr key={w.key} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{w.nama}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                            {w.email !== '-' ? `${w.email} · ` : ''}
                            {w.isActivatedAuth ? 'Akun Teraktivasi' : 'Undangan Terdaftar'}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 break-all">{w.no_kk}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-xs text-slate-900 dark:text-slate-100">
                          {w.no_rumah}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">{w.no_hp}</td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-1">
                            {w.isActive ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Aktif</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Nonaktif</span>
                              </span>
                            )}
                            {isBlocked ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800">
                                <Ban className="w-3 h-3" />
                                <span>Diblokir</span>
                              </span>
                            ) : isRevoked ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                                <KeyRound className="w-3 h-3" />
                                <span>Sesi Dicabut</span>
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditUser(w)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              disabled={togglingKey === w.key}
                              onClick={() => void handleToggleUserStatus(w)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                                w.isActive
                                  ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border-red-200 dark:border-red-800'
                                  : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800'
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{w.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                            </button>
                            {canControlAuth && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenControlModal(w, 'revoke_session')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border-amber-200 dark:border-amber-800 cursor-pointer"
                                  title="Paksa logout seluruh sesi login akun ini"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                  <span>Cabut Sesi</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenControlModal(w, isBlocked ? 'unblock' : 'block')
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                                    isBlocked
                                      ? 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200 dark:border-emerald-800'
                                      : 'text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border-rose-200 dark:border-rose-800'
                                  }`}
                                >
                                  {isBlocked ? (
                                    <>
                                      <Unlock className="w-3.5 h-3.5" />
                                      <span>Buka Blokir</span>
                                    </>
                                  ) : (
                                    <>
                                      <Ban className="w-3.5 h-3.5" />
                                      <span>Blokir</span>
                                    </>
                                  )}
                                </button>
                              </>
                            )}
                            {w.role !== 'super_admin' && w.uid !== adminUid && (
                              <button
                                type="button"
                                onClick={() => handleOpenPurgeUserModal(w)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border text-white bg-red-600 hover:bg-red-700 border-red-700 cursor-pointer"
                                title="Hapus permanen akun & seluruh data warga ini"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus Total</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* BAGIAN D: Kelola & Generate Tagihan Iuran Deterministik (Super Admin) */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 bg-slate-100/80 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                    Bagian D — Tagihan Iuran Deterministik per No. KK ({perumahan.id})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                    Format ID Anti-Dobel (1 Tagihan per No. KK): <code className="font-mono text-slate-700 dark:text-slate-300 break-all">{`${perumahan.id}_\${no_kk}_${filteredPeriodKey}`}</code>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <select
                  value={filterBulanTagihan}
                  onChange={(e) => setFilterBulanTagihan(Number(e.target.value))}
                  className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {NAMA_BULAN_ID.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>

                <select
                  value={filterTahunTagihan}
                  onChange={(e) => setFilterTahunTagihan(Number(e.target.value))}
                  className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleOpenMassalModal}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-200 shrink-0" />
                  <span>Generate Tagihan Massal 1 Bulan</span>
                </button>
              </div>
            </div>

            {/* Mobile Card List (md:hidden) */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {periodTagihanList.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 break-words">
                  Belum ada dokumen tagihan iuran untuk periode{' '}
                  {NAMA_BULAN_ID[filterBulanTagihan - 1]} {filterTahunTagihan} ({filteredPeriodKey}) di perumahan{' '}
                  <code className="font-mono font-semibold text-slate-700 dark:text-slate-300">{perumahan.id}</code>.
                </p>
              ) : (
                periodTagihanList.map((t) => (
                  <div key={t.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                          <span className="font-mono">{t.no_rumah}</span> · {t.nama_warga}
                        </p>
                        {t.no_kk && (
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                            KK: {t.no_kk}
                          </p>
                        )}
                      </div>
                      {t.status === 'lunas' ? (
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded shrink-0">
                          Lunas
                        </span>
                      ) : t.status === 'menunggu_verifikasi' ? (
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded shrink-0">
                          Menunggu Verifikasi
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded shrink-0">
                          Belum Bayar
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-600 dark:text-slate-300">{t.periode_bulan}</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {formatRupiah(t.nominal)}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                      ID: {t.id}
                    </p>
                  </div>
                ))
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">ID Dokumen Deterministik</th>
                    <th className="py-2.5 px-4 font-semibold">No. KK & Kepala Keluarga / Rumah</th>
                    <th className="py-2.5 px-4 font-semibold">Periode</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Nominal</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {periodTagihanList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        Belum ada dokumen tagihan iuran untuk periode{' '}
                        {NAMA_BULAN_ID[filterBulanTagihan - 1]} {filterTahunTagihan} ({filteredPeriodKey}) di perumahan{' '}
                        <code className="font-mono font-semibold text-slate-700 dark:text-slate-300">{perumahan.id}</code>.
                      </td>
                    </tr>
                  ) : (
                    periodTagihanList.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 break-all">{t.id}</td>
                        <td className="py-2.5 px-4">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {t.no_rumah}
                          </span>{' '}
                          · <span className="text-slate-800 dark:text-slate-200">{t.nama_warga}</span>
                          {t.no_kk && (
                            <span className="ml-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                              (KK: {t.no_kk})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {t.periode_bulan}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {formatRupiah(t.nominal)}
                        </td>
                        <td className="py-2.5 px-4">
                          {t.status === 'lunas' ? (
                            <span className="px-2 py-0.5 text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded">
                              Lunas
                            </span>
                          ) : t.status === 'menunggu_verifikasi' ? (
                            <span className="px-2 py-0.5 text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded">
                              Menunggu Verifikasi
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded">
                              Belum Bayar
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Footer Modal */}
        <div className="px-4 sm:px-6 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
          >
            Tutup Detail Perumahan
          </button>
        </div>
      </div>

      {/* Sub-modal: Super Admin Generate Tagihan Massal 1 Bulan */}
      {showMassalModal && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleGenerateMassalSuperAdmin}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 shadow-xl my-auto"
          >
            <div className="flex items-start sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                  Generate Tagihan Massal 1 Bulan ({perumahan.id})
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  1 tagihan <code className="font-mono">belum_bayar</code> per <span className="font-semibold text-slate-700 dark:text-slate-300">No. KK unik</span> yang memiliki warga aktif ({uniqueActiveKkCount} KK).
                </p>
              </div>
              <button
                type="button"
                disabled={isGeneratingMassal}
                onClick={() => setShowMassalModal(false)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Bulan</label>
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
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {NAMA_BULAN_ID.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Tahun</label>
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
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
                Nominal per No. KK (Rp)
              </label>
              <input
                type="number"
                min={0}
                required
                disabled={isGeneratingMassal}
                value={massalNominal}
                onChange={(e) => setMassalNominal(Math.max(0, Number(e.target.value)))}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Keterangan
              </label>
              <input
                type="text"
                disabled={isGeneratingMassal}
                value={massalKeterangan}
                onChange={(e) => setMassalKeterangan(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>

            {massalError && (
              <div className="p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-800 dark:text-red-300">
                {massalError}
              </div>
            )}

            {massalResultMsg && (
              <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 rounded-lg text-xs text-emerald-950 dark:text-emerald-200 font-semibold">
                {massalResultMsg}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isGeneratingMassal}
                onClick={() => setShowMassalModal(false)}
                className="w-full sm:w-auto min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={isGeneratingMassal}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isGeneratingMassal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isGeneratingMassal ? 'Memproses...' : 'Generate Tagihan Massal'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sub-modal: Edit / Koreksi Data Warga & Pengurus (UU PDP) */}
      {editTarget && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEditUser}
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 shadow-xl my-auto"
          >
            <div className="flex items-start sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Koreksi Data Warga / Pengurus (UU PDP)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Perubahan otomatis memperbarui direktori, data PII terisolasi, &amp; log audit admin.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditTarget(null)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Lengkap *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  disabled={isSavingEdit}
                  value={editNama}
                  onChange={(e) => setEditNama(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Blok / No. Rumah
                </label>
                <input
                  type="text"
                  maxLength={40}
                  disabled={isSavingEdit}
                  value={editRumah}
                  onChange={(e) => setEditRumah(e.target.value)}
                  placeholder="Contoh: A1 / 01"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Peran
                </label>
                <select
                  disabled={isSavingEdit}
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as Exclude<UserRole, 'super_admin'>)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                >
                  <option value="warga">Warga</option>
                  <option value="ketua_rt">Ketua RT / Lingkungan</option>
                  <option value="sekretaris">Sekretaris</option>
                  <option value="bendahara">Bendahara</option>
                  <option value="pengurus">Pengurus Lingkungan</option>
                  <option value="security">Keamanan / Security</option>
                  <option value="satpam">Satpam / Keamanan</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nomor KK
                </label>
                <input
                  type="text"
                  maxLength={32}
                  disabled={isSavingEdit}
                  value={editKk}
                  onChange={(e) => setEditKk(e.target.value)}
                  placeholder="16 digit No. KK"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  NIK
                </label>
                <input
                  type="text"
                  maxLength={32}
                  disabled={isSavingEdit}
                  value={editNik}
                  onChange={(e) => setEditNik(e.target.value)}
                  placeholder="16 digit NIK"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  No. HP / WhatsApp
                </label>
                <input
                  type="text"
                  maxLength={32}
                  disabled={isSavingEdit}
                  value={editHp}
                  onChange={(e) => setEditHp(e.target.value)}
                  placeholder="0812xxx / 62812xxx"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  maxLength={254}
                  disabled={isSavingEdit}
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Bulan Mulai Terdaftar (YYYY-MM)
                </label>
                <input
                  type="month"
                  disabled={isSavingEdit}
                  value={editBulanMasuk}
                  onChange={(e) => setEditBulanMasuk(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Catatan / Alasan Koreksi (Audit UU PDP)
                </label>
                <input
                  type="text"
                  maxLength={250}
                  disabled={isSavingEdit}
                  value={editAlasan}
                  onChange={(e) => setEditAlasan(e.target.value)}
                  placeholder="Contoh: Permintaan koreksi NIK & No. KK via email warga"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>
            </div>

            {editError && (
              <div className="p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-800 dark:text-red-300">
                {editError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditTarget(null)}
                className="w-full sm:w-auto min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isSavingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSavingEdit ? 'Menyimpan...' : 'Simpan Koreksi Data'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sub-modal: Kontrol Sesi & Blokir Akun */}
      {controlModal && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitAccountControl}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4 shadow-xl my-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <ShieldBan className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>
                    {controlModal.mode === 'block'
                      ? 'Blokir Akun Pengguna'
                      : controlModal.mode === 'revoke_session'
                      ? 'Cabut Sesi Login Aktif'
                      : 'Aktifkan Kembali Akun'}
                  </span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  Target: <strong className="text-slate-800 dark:text-slate-200">{controlModal.nama}</strong> ({controlModal.roleLabel})
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingControl}
                onClick={() => setControlModal(null)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {controlModal.mode === 'block'
                ? 'Akun akan langsung ditolak oleh aturan keamanan Firestore dan otomatis dikeluarkan dari aplikasi hingga blokir dibuka.'
                : controlModal.mode === 'revoke_session'
                ? 'Semua sesi login aktif akun ini dicabut seketika sehingga pengguna harus login ulang dengan kredensial baru.'
                : 'Pembatasan blokir akun dicabut dan akun dapat kembali mengakses perumahan seperti biasa.'}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Alasan Tindakan (Wajib, Tercatat di Audit Log) *
              </label>
              <textarea
                rows={3}
                required
                maxLength={500}
                disabled={isSavingControl}
                value={controlReason}
                onChange={(e) => setControlReason(e.target.value)}
                placeholder="Tuliskan alasan keamanan atau administrasi..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>

            {controlError && (
              <div className="p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-800 dark:text-red-300">
                {controlError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSavingControl}
                onClick={() => setControlModal(null)}
                className="w-full sm:w-auto min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSavingControl}
                className={`w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer ${
                  controlModal.mode === 'block'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : controlModal.mode === 'revoke_session'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {isSavingControl && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isSavingControl
                    ? 'Memproses...'
                    : controlModal.mode === 'block'
                    ? 'Konfirmasi Blokir Akun'
                    : controlModal.mode === 'revoke_session'
                    ? 'Konfirmasi Cabut Sesi'
                    : 'Konfirmasi Buka Blokir'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sub-modal: Hapus Total Akun & Data Warga / Pengurus */}
      {purgeUserTarget && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 dark:bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmPurgeUser}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-xl p-4 sm:p-6 space-y-4 shadow-xl my-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-red-700 dark:text-red-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Hapus Total Akun &amp; Data</span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  Target: <strong className="text-slate-800 dark:text-slate-200">{purgeUserTarget.nama}</strong> ({ROLE_LABELS[purgeUserTarget.role]} · Blok {purgeUserTarget.no_rumah})
                </p>
              </div>
              <button
                type="button"
                disabled={isPurgingUser}
                onClick={() => setPurgeUserTarget(null)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {purgeUserTarget.role === 'ketua_rt' &&
              pengurusList.filter((u) => u.role === 'ketua_rt' && u.isActive && u.key !== purgeUserTarget.key)
                .length === 0 && (
                <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-900 dark:text-amber-200">
                  <strong>Perhatian:</strong> Akun ini adalah satu-satunya Ketua RT aktif di {perumahan.nama_perumahan}. Pastikan ada pengurus pengganti agar lingkungan tidak kehilangan admin RT.
                </div>
              )}

            <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-950 dark:text-red-200 space-y-1.5 leading-relaxed">
              <p className="font-semibold">
                Semua data akun ini akan dihapus permanen dari {perumahan.nama_perumahan} &amp; sistem:
              </p>
              <ul className="list-disc pl-4 space-y-1">
                <li>Profil direktori warga, data PII (NIK, No. KK, No. HP, Email), undangan, &amp; akses login.</li>
                <li>Pengajuan surat, laporan/aduan, sinyal SOS, pembayaran iuran, tagihan personal/KK tunggal, laporan bug, &amp; event login.</li>
                <li>Tindakan ini tidak dapat dikembalikan.</li>
              </ul>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Ketik <span className="font-mono text-red-600 dark:text-red-400">HAPUS TOTAL</span> untuk konfirmasi *
              </label>
              <input
                type="text"
                required
                disabled={isPurgingUser}
                value={purgeUserConfirmText}
                onChange={(e) => setPurgeUserConfirmText(e.target.value)}
                placeholder="HAPUS TOTAL"
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>

            {purgeUserError && (
              <div className="p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-800 dark:text-red-300">
                {purgeUserError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isPurgingUser}
                onClick={() => setPurgeUserTarget(null)}
                className="w-full sm:w-auto min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isPurgingUser || purgeUserConfirmText.trim().toUpperCase() !== 'HAPUS TOTAL'}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isPurgingUser ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{isPurgingUser ? 'Menghapus...' : 'Ya, Hapus Total'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
