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
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FilePlus2,
  Loader2,
  Power,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity, type AdminAuditActor } from '../services/auditService';
import {
  buildTagihanDocId,
  createSingleTagihanIuran,
  formatPeriodeBulan,
  generateMassalTagihanIuran,
} from '../services/perumahanService';
import type {
  InvitedWarga,
  Perumahan,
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
  no_hp: string;
  email: string;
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
      no_hp: pii?.no_hp || matchedInvite?.no_hp || '-',
      email: pii?.email || matchedInvite?.email || '-',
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
      no_hp: inv.no_hp || '-',
      email: inv.email || '-',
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
  adminUid: string;
  adminEmail?: string;
  onClose: () => void;
}

export function SuperAdminPerumahanDetailModal({
  perumahan,
  dirUsers,
  invitedList,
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

  const payCfg = perumahan.pengaturan_pembayaran;
  const activePengurusCount = pengurusList.filter((u) => u.isActive).length;
  const activeWargaCount = wargaList.filter((u) => u.isActive).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header Modal */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-4 shrink-0">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-400" />
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                {perumahan.nama_perumahan}
              </h2>
              <span className="px-2 py-0.5 text-[11px] font-mono bg-slate-800 text-emerald-300 rounded-md border border-slate-700">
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
            <p className="text-xs text-slate-300">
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
            className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer"
            title="Tutup Detail Perumahan"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Modal */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6 flex-1 bg-slate-50">
          {feedback && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs sm:text-sm text-emerald-900 flex items-center justify-between">
              <span>{feedback}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-emerald-700 hover:text-emerald-900 font-semibold ml-3 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {/* Ringkasan Cepat */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500">Nominal Iuran Bulanan</p>
                <p className="text-base font-bold font-mono text-slate-900">
                  {formatRupiah(perumahan.total_iuran_rutin || 0)}
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500">Jumlah Pengurus Aktif</p>
                <p className="text-base font-bold text-slate-900">
                  {activePengurusCount}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    dari {pengurusList.length} terdaftar
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500">Jumlah Warga Aktif (Individu)</p>
                <p className="text-base font-bold text-slate-900">
                  {activeWargaCount}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    dari {wargaList.length} terdaftar
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500">Jumlah KK Aktif (No. KK Unik)</p>
                <p className="text-base font-bold text-slate-900">
                  {uniqueActiveKkCount}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    KK (Dasar Tagihan & Perumahan)
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* BAGIAN A: Info Setting Iuran Lingkungan */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Bagian A — Info Setting Iuran Lingkungan (Mode Pantau)
                </h3>
              </div>
              <span className="text-[11px] font-medium text-slate-500">Read-Only</span>
            </div>

            <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Tarif & Jatuh Tempo */}
              <div className="space-y-3">
                <div>
                  <p className="text-xs text-slate-500">Total Iuran Rutin Bulanan</p>
                  <p className="text-lg font-bold font-mono text-emerald-700">
                    {formatRupiah(perumahan.total_iuran_rutin || 0)} / bulan
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
                  <Calendar className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>
                    Jatuh Tempo: <strong>Setiap Tanggal {perumahan.tanggal_jatuh_tempo || 10}</strong>
                  </span>
                </div>

                <div className="space-y-1.5 pt-1">
                  <p className="text-xs font-semibold text-slate-700">Rincian Pos Iuran Rutin:</p>
                  {perumahan.pos_iuran_rutin && perumahan.pos_iuran_rutin.length > 0 ? (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-slate-50/50">
                      {perumahan.pos_iuran_rutin.map((pos) => (
                        <div
                          key={pos.id}
                          className="px-3 py-1.5 flex items-center justify-between text-xs"
                        >
                          <span className="text-slate-700">{pos.nama}</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {formatRupiah(pos.nominal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">
                      Belum ada rincian pos iuran rutin.
                    </p>
                  )}
                </div>
              </div>

              {/* Rekening Tujuan & Metode Pembayaran */}
              <div className="space-y-3">
                <div>
                  <p className="text-xs text-slate-500">Metode Pembayaran Aktif</p>
                  <p className="text-xs font-semibold uppercase text-slate-800 mt-0.5">
                    {payCfg?.metode_aktif
                      ? payCfg.metode_aktif.replace('_', ' ')
                      : 'Belum Dikonfigurasi'}
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                  <p className="font-semibold text-slate-800">Rekening Tujuan Lingkungan</p>
                  <div className="space-y-1 text-slate-600">
                    <p>
                      Bank:{' '}
                      <span className="font-semibold text-slate-900">
                        {payCfg?.bank_nama || 'Belum diatur'}
                      </span>
                    </p>
                    <p>
                      No. Rekening:{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {payCfg?.bank_norek || 'Belum diatur'}
                      </span>
                    </p>
                    <p>
                      Atas Nama:{' '}
                      <span className="font-semibold text-slate-900">
                        {payCfg?.bank_atas_nama || 'Belum diatur'}
                      </span>
                    </p>
                  </div>
                </div>

                {payCfg?.payment_link_url && (
                  <div className="p-3 bg-blue-50/60 border border-blue-200 rounded-xl text-xs space-y-1">
                    <p className="font-semibold text-blue-900">
                      {payCfg.payment_link_label || 'Link Pembayaran Eksternal'}
                    </p>
                    <a
                      href={payCfg.payment_link_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 hover:underline break-all"
                    >
                      <span>{payCfg.payment_link_url}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                )}
              </div>

              {/* Pratinjau QRIS Lingkungan */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <QrCode className="w-4 h-4 text-slate-500" />
                  <span>Pratinjau QRIS Lingkungan</span>
                </div>
                {payCfg?.qris_image_url ? (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-col items-center text-center space-y-2">
                    <a
                      href={payCfg.qris_image_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Klik untuk memperbesar QRIS"
                    >
                      <img
                        src={payCfg.qris_image_url}
                        alt="QRIS Lingkungan"
                        className="max-h-40 rounded-lg border border-slate-200 object-contain bg-white p-1"
                      />
                    </a>
                    {payCfg.qris_nama_merchant && (
                      <p className="text-xs font-semibold text-slate-800">
                        Merchant: {payCfg.qris_nama_merchant}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="h-36 bg-slate-50 border border-dashed border-slate-300 rounded-xl flex flex-col items-center justify-center text-center p-4">
                    <QrCode className="w-6 h-6 text-slate-400 mb-1" />
                    <p className="text-xs text-slate-500">
                      Pengurus belum mengunggah gambar QRIS lingkungan.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* BAGIAN B: Daftar Pengurus Aktif */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Bagian B — Daftar Pengurus Lingkungan ({pengurusList.length})
                </h3>
              </div>
              <span className="text-xs text-slate-600">
                Aktif: <strong>{activePengurusCount}</strong>
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                    <th className="py-2.5 px-4 font-semibold">Nama Pengurus</th>
                    <th className="py-2.5 px-4 font-semibold">Jabatan</th>
                    <th className="py-2.5 px-4 font-semibold">Email</th>
                    <th className="py-2.5 px-4 font-semibold">No. HP</th>
                    <th className="py-2.5 px-4 font-semibold">Status Aktif</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pengurusList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                        Belum ada data pengurus terdaftar pada perumahan ini.
                      </td>
                    </tr>
                  ) : (
                    pengurusList.map((p) => (
                      <tr key={p.key} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{p.nama}</p>
                          <p className="text-[11px] text-slate-500">
                            Blok/Rumah: {p.no_rumah} ·{' '}
                            {p.isActivatedAuth ? 'Sudah Login' : 'Undangan Pending'}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                            {ROLE_LABELS[p.role] || p.role}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700">{p.email}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700">{p.no_hp}</td>
                        <td className="py-3 px-4">
                          {p.isActive ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Aktif</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Nonaktif</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            disabled={togglingKey === p.key}
                            onClick={() => void handleToggleUserStatus(p)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                              p.isActive
                                ? 'text-red-700 bg-red-50 hover:bg-red-100 border-red-200'
                                : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>{p.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* BAGIAN C: Daftar Warga Aktif */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-100/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Bagian C — Daftar Warga ({filteredWargaList.length} dari {wargaList.length})
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Filter Status */}
                <div className="inline-flex p-0.5 bg-slate-200/80 rounded-lg text-xs">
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
                      className={`px-2.5 py-1 font-semibold rounded-md cursor-pointer ${
                        wargaStatusFilter === val
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Kotak Pencarian */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={wargaSearch}
                    onChange={(e) => setWargaSearch(e.target.value)}
                    placeholder="Cari nama, No. KK, blok rumah..."
                    className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg w-56 sm:w-64"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                    <th className="py-2.5 px-4 font-semibold">Nama Warga</th>
                    <th className="py-2.5 px-4 font-semibold">No. KK</th>
                    <th className="py-2.5 px-4 font-semibold">Blok / Alamat Rumah</th>
                    <th className="py-2.5 px-4 font-semibold">No. HP</th>
                    <th className="py-2.5 px-4 font-semibold">Status Aktif</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredWargaList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                        Tidak ada data warga yang cocok dengan filter / pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredWargaList.map((w) => (
                      <tr key={w.key} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{w.nama}</p>
                          <p className="text-[11px] text-slate-500">
                            {w.email !== '-' ? `${w.email} · ` : ''}
                            {w.isActivatedAuth ? 'Akun Teraktivasi' : 'Undangan Terdaftar'}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700">{w.no_kk}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-xs text-slate-900">
                          {w.no_rumah}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700">{w.no_hp}</td>
                        <td className="py-3 px-4">
                          {w.isActive ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Aktif</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Nonaktif</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">

                            <button
                              type="button"
                              disabled={togglingKey === w.key}
                              onClick={() => void handleToggleUserStatus(w)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                                w.isActive
                                  ? 'text-red-700 bg-red-50 hover:bg-red-100 border-red-200'
                                  : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{w.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* BAGIAN D: Kelola & Generate Tagihan Iuran Deterministik (Super Admin) */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-100/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-700" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Bagian D — Tagihan Iuran Deterministik per No. KK ({perumahan.id})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Format ID Anti-Dobel (1 Tagihan per No. KK): <code className="font-mono">{`${perumahan.id}_\${no_kk}_${filteredPeriodKey}`}</code>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={filterBulanTagihan}
                  onChange={(e) => setFilterBulanTagihan(Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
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
                  className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Generate Tagihan Massal 1 Bulan</span>
                </button>


              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                    <th className="py-2.5 px-4 font-semibold">ID Dokumen Deterministik</th>
                    <th className="py-2.5 px-4 font-semibold">No. KK & Kepala Keluarga / Rumah</th>
                    <th className="py-2.5 px-4 font-semibold">Periode</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Nominal</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {periodTagihanList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
                        Belum ada dokumen tagihan iuran untuk periode{' '}
                        {NAMA_BULAN_ID[filterBulanTagihan - 1]} {filterTahunTagihan} ({filteredPeriodKey}) di perumahan{' '}
                        <code className="font-mono font-semibold">{perumahan.id}</code>.
                      </td>
                    </tr>
                  ) : (
                    periodTagihanList.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{t.id}</td>
                        <td className="py-2.5 px-4">
                          <span className="font-mono font-semibold text-slate-900">
                            {t.no_rumah}
                          </span>{' '}
                          · <span className="text-slate-800">{t.nama_warga}</span>
                          {t.no_kk && (
                            <span className="ml-1.5 text-[11px] font-mono text-slate-500">
                              (KK: {t.no_kk})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700">
                          {t.periode_bulan}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900">
                          {formatRupiah(t.nominal)}
                        </td>
                        <td className="py-2.5 px-4">
                          {t.status === 'lunas' ? (
                            <span className="px-2 py-0.5 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                              Lunas
                            </span>
                          ) : t.status === 'menunggu_verifikasi' ? (
                            <span className="px-2 py-0.5 text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded">
                              Menunggu Verifikasi
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300 rounded">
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
        <div className="px-6 py-3.5 bg-white border-t border-slate-200 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
          >
            Tutup Detail Perumahan
          </button>
        </div>
      </div>

      {/* Sub-modal: Super Admin Generate Tagihan Massal 1 Bulan */}
      {showMassalModal && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleGenerateMassalSuperAdmin}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Generate Tagihan Massal 1 Bulan ({perumahan.id})
                </h4>
                <p className="text-xs text-slate-500">
                  1 tagihan <code className="font-mono">belum_bayar</code> per <span className="font-semibold text-slate-700">No. KK unik</span> yang memiliki warga aktif ({uniqueActiveKkCount} KK).
                </p>
              </div>
              <button
                type="button"
                disabled={isGeneratingMassal}
                onClick={() => setShowMassalModal(false)}
                className="p-1 text-slate-400 hover:text-slate-800 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bulan</label>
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
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {NAMA_BULAN_ID.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun</label>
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
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nominal per No. KK (Rp)
              </label>
              <input
                type="number"
                min={0}
                required
                disabled={isGeneratingMassal}
                value={massalNominal}
                onChange={(e) => setMassalNominal(Math.max(0, Number(e.target.value)))}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Keterangan
              </label>
              <input
                type="text"
                disabled={isGeneratingMassal}
                value={massalKeterangan}
                onChange={(e) => setMassalKeterangan(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            {massalError && (
              <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                {massalError}
              </div>
            )}

            {massalResultMsg && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-lg text-xs text-emerald-950 font-semibold">
                {massalResultMsg}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isGeneratingMassal}
                onClick={() => setShowMassalModal(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={isGeneratingMassal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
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

    </div>
  );
}
