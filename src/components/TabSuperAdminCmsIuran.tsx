import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  FilePlus2,
  Filter,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreErrors';
import { recordAdminActivity, type AdminAuditActor } from '../services/auditService';
import {
  buildTagihanDocId,
  createSingleTagihanIuran,
  deleteSuperAdminTagihanIuran,
  formatPeriodeBulan,
  generateMassalTagihanIuran,
  generateTagihanSusulanPosRutin,
  sanitizeTagihanIdSegment,
  updateSuperAdminTagihanIuran,
} from '../services/perumahanService';
import type {
  InvitedWarga,
  IuranSekaliBayar,
  Perumahan,
  PosIuranItem,
  RincianPosSnapshotItem,
  TagihanIuran,
  WargaDirectoryUser,
  WargaPrivatePii,
} from '../types/guyub';
import { formatRupiah, NAMA_BULAN_ID } from '../utils/imageCompressor';
import { buildUnifiedUsersForPerumahan, type UnifiedPerumahanUser } from './SuperAdminPerumahanDetailModal';

interface TabSuperAdminCmsIuranProps {
  perumahanList: Perumahan[];
  dirUsersByPerumahan: Record<string, WargaDirectoryUser[]>;
  invitedList: InvitedWarga[];
  adminUid: string;
  adminEmail?: string;
}

export function TabSuperAdminCmsIuran({
  perumahanList,
  dirUsersByPerumahan,
  invitedList,
  adminUid,
  adminEmail,
}: TabSuperAdminCmsIuranProps) {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const auditActor: AdminAuditActor = useMemo(
    () => ({
      uid: adminUid,
      nama: adminEmail || 'Super Admin',
      email: adminEmail,
      role: 'super_admin',
    }),
    [adminUid, adminEmail]
  );

  // 1. Top Filters: Perumahan, Bulan (0 = Semua Bulan, 1..12), Tahun, Status, Search
  const [selectedPerumahanId, setSelectedPerumahanId] = useState<string>('ALL');
  const [filterBulan, setFilterBulan] = useState<number>(currentMonth);
  const [filterTahun, setFilterTahun] = useState<number>(currentYear);
  const [filterStatus, setFilterStatus] = useState<
    'semua' | 'lunas' | 'menunggu_verifikasi' | 'belum_bayar'
  >('semua');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Real-time Tagihan Iuran across all perumahan
  const [allTagihanList, setAllTagihanList] = useState<TagihanIuran[]>([]);
  const [isLoadingTagihan, setIsLoadingTagihan] = useState<boolean>(true);

  // Real-time PII & Once-Off Bills for selectedPerumahanId (when !== 'ALL')
  const [piiMapByPerumahan, setPiiMapByPerumahan] = useState<
    Record<string, Record<string, WargaPrivatePii>>
  >({});
  const [onceOffList, setOnceOffList] = useState<IuranSekaliBayar[]>([]);

  // Feedback banner
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 2. Master Pos & Tarif Iuran state (when selectedPerumahanId !== 'ALL')
  const selectedPerumahan = useMemo(
    () =>
      selectedPerumahanId !== 'ALL'
        ? perumahanList.find((p) => p.id === selectedPerumahanId) || null
        : null,
    [perumahanList, selectedPerumahanId]
  );

  const [posRutinDraft, setPosRutinDraft] = useState<PosIuranItem[]>([]);
  const [jatuhTempoDraft, setJatuhTempoDraft] = useState<number>(10);
  const [newPosRutinNama, setNewPosRutinNama] = useState<string>('');
  const [newPosRutinNominal, setNewPosRutinNominal] = useState<string>('');
  const [isSavingPosRutin, setIsSavingPosRutin] = useState<boolean>(false);
  const [newlyAddedPosIds, setNewlyAddedPosIds] = useState<string[]>([]);
  const [issuingSusulanPosId, setIssuingSusulanPosId] = useState<string | null>(null);

  // Pos Tagihan Sekali Bayar CRUD state
  const [newOnceJudul, setNewOnceJudul] = useState<string>('');
  const [newOnceNominal, setNewOnceNominal] = useState<string>('');
  const [newOnceKeterangan, setNewOnceKeterangan] = useState<string>('');
  const [editingOnceItem, setEditingOnceItem] = useState<IuranSekaliBayar | null>(null);
  const [editOnceJudul, setEditOnceJudul] = useState<string>('');
  const [editOnceNominal, setEditOnceNominal] = useState<string>('');
  const [editOnceKeterangan, setEditOnceKeterangan] = useState<string>('');
  const [editOnceAktif, setEditOnceAktif] = useState<boolean>(true);
  const [isSavingOnceOff, setIsSavingOnceOff] = useState<boolean>(false);

  // 3A. Modal Tambah Tagihan Manual (+ Buat Tagihan)
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [createPerumahanId, setCreatePerumahanId] = useState<string>('');
  const [createTargetKkKey, setCreateTargetKkKey] = useState<string>('');
  const [createBulan, setCreateBulan] = useState<number>(currentMonth);
  const [createTahun, setCreateTahun] = useState<number>(currentYear);
  const [createNominal, setCreateNominal] = useState<number>(0);
  const [createStatus, setCreateStatus] = useState<'belum_bayar' | 'lunas'>('belum_bayar');
  const [createKeterangan, setCreateKeterangan] = useState<string>('');
  const [isCreatingSingle, setIsCreatingSingle] = useState<boolean>(false);
  const [createModalError, setCreateModalError] = useState<string | null>(null);

  // 3B. Modal Generate Tagihan Massal 1 Bulan
  const [showMassalModal, setShowMassalModal] = useState<boolean>(false);
  const [massalPerumahanId, setMassalPerumahanId] = useState<string>('');
  const [massalBulan, setMassalBulan] = useState<number>(currentMonth);
  const [massalTahun, setMassalTahun] = useState<number>(currentYear);
  const [massalNominal, setMassalNominal] = useState<number>(0);
  const [massalKeterangan, setMassalKeterangan] = useState<string>('');
  const [isGeneratingMassal, setIsGeneratingMassal] = useState<boolean>(false);
  const [massalModalError, setMassalModalError] = useState<string | null>(null);
  const [massalResultMsg, setMassalResultMsg] = useState<string | null>(null);

  // 3C. Modal Edit Tagihan (per Baris)
  const [editingTagihan, setEditingTagihan] = useState<TagihanIuran | null>(null);
  const [editBulan, setEditBulan] = useState<number>(currentMonth);
  const [editTahun, setEditTahun] = useState<number>(currentYear);
  const [editNominal, setEditNominal] = useState<number>(0);
  const [editKeterangan, setEditKeterangan] = useState<string>('');
  const [editStatus, setEditStatus] = useState<'belum_bayar' | 'menunggu_verifikasi' | 'lunas'>(
    'belum_bayar'
  );
  const [editRincianPos, setEditRincianPos] = useState<RincianPosSnapshotItem[]>([]);
  const [isSavingEditTagihan, setIsSavingEditTagihan] = useState<boolean>(false);
  const [editTagihanError, setEditTagihanError] = useState<string | null>(null);

  // 3D. Modal Konfirmasi Hapus Tagihan (per Baris)
  const [deletingTagihan, setDeletingTagihan] = useState<TagihanIuran | null>(null);
  const [isDeletingTagihan, setIsDeletingTagihan] = useState<boolean>(false);

  // Quick Verify busy row ID
  const [verifyingDocId, setVerifyingDocId] = useState<string | null>(null);

  // Subscribe to all tagihan_iuran documents
  useEffect(() => {
    setIsLoadingTagihan(true);
    const unsub = onSnapshot(
      query(collection(db, 'tagihan_iuran')),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<TagihanIuran, 'id'>) }))
          .filter((t) => t.status !== 'dibatalkan' && t.status !== 'ditolak');
        setAllTagihanList(list);
        setIsLoadingTagihan(false);
      },
      (err) => {
        setIsLoadingTagihan(false);
        handleFirestoreError(err, OperationType.LIST, 'tagihan_iuran');
      }
    );
    return () => unsub();
  }, []);

  // Subscribe to PII for each perumahan so No. KK is always accurate
  useEffect(() => {
    if (perumahanList.length === 0) return;
    const unsubs = perumahanList.map((p) =>
      onSnapshot(
        collection(db, 'perumahan', p.id, 'users_pii'),
        (snap) => {
          const map: Record<string, WargaPrivatePii> = {};
          snap.docs.forEach((d) => {
            map[d.id] = d.data() as WargaPrivatePii;
          });
          setPiiMapByPerumahan((prev) => ({
            ...prev,
            [p.id]: map,
          }));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `perumahan/${p.id}/users_pii`)
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [perumahanList]);

  // Subscribe to iuran_sekali_bayar when a specific perumahan is selected
  useEffect(() => {
    if (!selectedPerumahan) {
      setOnceOffList([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'perumahan', selectedPerumahan.id, 'iuran_sekali_bayar'),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<IuranSekaliBayar, 'id'>),
        }));
        setOnceOffList(items);
      },
      (err) =>
        handleFirestoreError(
          err,
          OperationType.LIST,
          `perumahan/${selectedPerumahan.id}/iuran_sekali_bayar`
        )
    );
    return () => unsub();
  }, [selectedPerumahan?.id]);

  // Sync posRutinDraft whenever selectedPerumahan changes
  useEffect(() => {
    if (!selectedPerumahan) {
      setPosRutinDraft([]);
      setJatuhTempoDraft(10);
      setNewlyAddedPosIds([]);
      return;
    }
    setPosRutinDraft(
      Array.isArray(selectedPerumahan.pos_iuran_rutin)
        ? selectedPerumahan.pos_iuran_rutin.map((p) => ({ ...p }))
        : []
    );
    setJatuhTempoDraft(Number(selectedPerumahan.tanggal_jatuh_tempo || 10));
  }, [selectedPerumahan]);

  // Map perumahan_id -> Perumahan
  const perumahanById = useMemo(() => {
    const map = new Map<string, Perumahan>();
    for (const p of perumahanList) {
      map.set(p.id, p);
    }
    return map;
  }, [perumahanList]);

  // Helper: Active unique No. KK households for any perumahanId
  const getActiveKkHouseholdsForPerumahan = (targetPerumahanId: string): UnifiedPerumahanUser[] => {
    if (!targetPerumahanId || targetPerumahanId === 'ALL') return [];
    const dirUsers = dirUsersByPerumahan[targetPerumahanId] || [];
    const piiMap = piiMapByPerumahan[targetPerumahanId] || {};
    const unified = buildUnifiedUsersForPerumahan(
      targetPerumahanId,
      dirUsers,
      piiMap,
      invitedList
    );
    const active = unified.filter(
      (u) => u.isActive && u.role !== 'security' && u.role !== 'satpam'
    );
    const byKk = new Map<string, UnifiedPerumahanUser>();
    for (const u of active) {
      const rawKk = (u.no_kk || '').trim();
      const rawRumah = (u.no_rumah || '').trim();
      const effectiveKk =
        rawKk && rawKk !== '-'
          ? rawKk
          : rawRumah && rawRumah !== '-'
          ? rawRumah
          : u.uid || u.inviteId || u.key;
      const existing = byKk.get(effectiveKk);
      if (!existing || (!existing.uid && u.uid)) {
        byKk.set(effectiveKk, {
          ...u,
          no_kk: effectiveKk,
        });
      }
    }
    return Array.from(byKk.values()).sort((a, b) =>
      (a.no_rumah || '').localeCompare(b.no_rumah || '', 'id')
    );
  };

  // Filtered tagihan by Perumahan + Bulan/Tahun (before status & search, for 4 top summary cards)
  const periodScopedTagihan = useMemo(() => {
    return allTagihanList.filter((t) => {
      if (selectedPerumahanId !== 'ALL' && t.perumahan_id !== selectedPerumahanId) {
        return false;
      }
      if (Number(t.tahun) !== Number(filterTahun)) {
        return false;
      }
      if (filterBulan !== 0 && Number(t.bulan) !== Number(filterBulan)) {
        return false;
      }
      return true;
    });
  }, [allTagihanList, selectedPerumahanId, filterBulan, filterTahun]);

  // 4 Kartu Statistik di Bagian Atas
  const summaryStats = useMemo(() => {
    let totalTerbitCount = 0;
    let totalTerbitRp = 0;
    let totalLunasCount = 0;
    let totalLunasRp = 0;
    let menungguCount = 0;
    let menungguRp = 0;
    let tunggakanCount = 0;
    let tunggakanRp = 0;

    for (const t of periodScopedTagihan) {
      const nom = Math.max(0, Number(t.total_nominal ?? t.nominal ?? 0));
      totalTerbitCount += 1;
      totalTerbitRp += nom;

      if (t.status === 'lunas') {
        totalLunasCount += 1;
        totalLunasRp += nom;
      } else if (t.status === 'menunggu_verifikasi') {
        menungguCount += 1;
        menungguRp += nom;
      } else {
        tunggakanCount += 1;
        tunggakanRp += nom;
      }
    }

    return {
      totalTerbitCount,
      totalTerbitRp,
      totalLunasCount,
      totalLunasRp,
      menungguCount,
      menungguRp,
      tunggakanCount,
      tunggakanRp,
    };
  }, [periodScopedTagihan]);

  // Final filtered & sorted tagihan table rows
  const filteredTagihanRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodScopedTagihan
      .filter((t) => {
        if (filterStatus !== 'semua' && t.status !== filterStatus) {
          return false;
        }
        if (!q) return true;
        const perumahanName = perumahanById.get(t.perumahan_id)?.nama_perumahan || '';
        const haystack = `${t.id} ${t.perumahan_id} ${perumahanName} ${t.nama_warga} ${t.no_rumah} ${t.no_kk || ''} ${t.keterangan || ''}`.toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        if (a.tahun !== b.tahun) return b.tahun - a.tahun;
        if (a.bulan !== b.bulan) return b.bulan - a.bulan;
        if (a.perumahan_id !== b.perumahan_id) {
          return a.perumahan_id.localeCompare(b.perumahan_id, 'id');
        }
        return (a.no_rumah || '').localeCompare(b.no_rumah || '', 'id');
      });
  }, [periodScopedTagihan, filterStatus, searchQuery, perumahanById]);

  // ============================================================================
  // BAGIAN 2 HANDLERS: CRUD MASTER POS & TARIF IURAN PERUMAHAN
  // ============================================================================
  const totalPosRutinDraft = useMemo(
    () => posRutinDraft.reduce((sum, item) => sum + Math.max(0, Number(item.nominal || 0)), 0),
    [posRutinDraft]
  );

  const persistPosRutinToFirestore = async (
    nextList: PosIuranItem[],
    nextJatuhTempo: number,
    actionTitle: string,
    actionDetail: string,
    successBanner: string
  ) => {
    if (!selectedPerumahan) return;
    setIsSavingPosRutin(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const nextTotal = nextList.reduce(
        (sum, item) => sum + Math.max(0, Number(item.nominal || 0)),
        0
      );
      await updateDoc(doc(db, 'perumahan', selectedPerumahan.id), {
        pos_iuran_rutin: nextList,
        total_iuran_rutin: nextTotal,
        tanggal_jatuh_tempo: Math.min(28, Math.max(1, Number(nextJatuhTempo || 10))),
        updated_at: serverTimestamp(),
      });
      await recordAdminActivity(selectedPerumahan.id, auditActor, {
        kategori: 'Tagihan & Iuran',
        jenis_aktivitas: actionTitle,
        detail: actionDetail,
        target_info: `${selectedPerumahan.nama_perumahan} (${selectedPerumahan.id})`,
      });
      setFeedback(successBanner);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan pos iuran rutin.'
      );
      handleFirestoreError(err, OperationType.UPDATE, `perumahan/${selectedPerumahan.id}`);
    } finally {
      setIsSavingPosRutin(false);
    }
  };

  const handleAddPosRutin = async () => {
    if (!selectedPerumahan) return;
    const cleanNama = newPosRutinNama.trim();
    const cleanNominal = Math.max(0, Number(newPosRutinNominal || 0));
    if (!cleanNama) {
      setErrorMsg('Nama pos iuran rutin wajib diisi.');
      return;
    }

    const currentPeriodeStr = formatPeriodeBulan(currentYear, currentMonth);
    const nextMonthDate = new Date(currentYear, now.getMonth() + 1, 1);
    const nextPeriodeStr = formatPeriodeBulan(
      nextMonthDate.getFullYear(),
      nextMonthDate.getMonth() + 1
    );

    const newItem: PosIuranItem = {
      id: `pos_${Date.now().toString(36)}`,
      nama: cleanNama,
      nominal: cleanNominal,
      created_periode: currentPeriodeStr,
      berlaku_mulai: nextPeriodeStr,
    };

    const nextList = [...posRutinDraft, newItem];
    setPosRutinDraft(nextList);
    setNewlyAddedPosIds((prev) => [...prev, newItem.id]);
    setNewPosRutinNama('');
    setNewPosRutinNominal('');

    await persistPosRutinToFirestore(
      nextList,
      jatuhTempoDraft,
      'Tambah Pos Iuran Rutin (CMS Super Admin)',
      `Super Admin menambahkan pos iuran rutin "${cleanNama}" (${formatRupiah(cleanNominal)}/bulan) pada perumahan ${selectedPerumahan.nama_perumahan} (${selectedPerumahan.id})`,
      `Pos iuran rutin "${cleanNama}" (${formatRupiah(cleanNominal)}) berhasil ditambahkan ke ${selectedPerumahan.nama_perumahan}. Pos baru otomatis berlaku untuk tagihan massal bulan berikutnya tanpa mengubah tagihan bulan berjalan yang sudah terbit.`
    );
  };

  const handleDeletePosRutin = async (posId: string) => {
    if (!selectedPerumahan) return;
    const target = posRutinDraft.find((p) => p.id === posId);
    const nextList = posRutinDraft.filter((p) => p.id !== posId);
    setPosRutinDraft(nextList);

    await persistPosRutinToFirestore(
      nextList,
      jatuhTempoDraft,
      'Hapus Pos Iuran Rutin (CMS Super Admin)',
      `Super Admin menghapus pos iuran rutin "${target?.nama || posId}" (${formatRupiah(target?.nominal || 0)}) pada perumahan ${selectedPerumahan.nama_perumahan} (${selectedPerumahan.id})`,
      `Pos iuran rutin "${target?.nama || posId}" berhasil dihapus dari ${selectedPerumahan.nama_perumahan}.`
    );
  };

  const handleResetAllPosRutinToZero = async () => {
    if (!selectedPerumahan) return;
    const resetList = posRutinDraft.map((p) => ({ ...p, nominal: 0 }));
    setPosRutinDraft(resetList);

    await persistPosRutinToFirestore(
      resetList,
      jatuhTempoDraft,
      'Reset Tarif Pos Iuran ke Rp 0 (CMS Super Admin)',
      `Super Admin mereset seluruh nominal pos iuran rutin menjadi Rp 0 pada perumahan ${selectedPerumahan.nama_perumahan} (${selectedPerumahan.id})`,
      `Seluruh tarif pos iuran rutin di ${selectedPerumahan.nama_perumahan} berhasil direset menjadi Rp 0.`
    );
  };

  const handleSaveAllPosRutinChanges = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPerumahan) return;
    const sanitized = posRutinDraft
      .map((p) => ({
        ...p,
        nama: (p.nama || '').trim() || 'Pos Iuran',
        nominal: Math.max(0, Number(p.nominal || 0)),
      }))
      .filter((p) => p.nama.length > 0);
    setPosRutinDraft(sanitized);

    const nextTotal = sanitized.reduce((sum, item) => sum + item.nominal, 0);
    await persistPosRutinToFirestore(
      sanitized,
      jatuhTempoDraft,
      'Simpan Pengaturan Pos & Tarif Iuran (CMS Super Admin)',
      `Super Admin memperbarui ${sanitized.length} pos iuran rutin (Total: ${formatRupiah(nextTotal)}/bulan, Jatuh Tempo: Tgl ${jatuhTempoDraft}) pada perumahan ${selectedPerumahan.nama_perumahan} (${selectedPerumahan.id})`,
      `Perubahan nama & nominal pos iuran rutin untuk ${selectedPerumahan.nama_perumahan} berhasil disimpan (Total: ${formatRupiah(nextTotal)}/bulan).`
    );
  };

  const handleIssueSusulanFromCms = async (pos: PosIuranItem) => {
    if (!selectedPerumahan) return;
    setIssuingSusulanPosId(pos.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await generateTagihanSusulanPosRutin(
        selectedPerumahan.id,
        {
          pos_id: pos.id,
          nama_pos: pos.nama,
          nominal: pos.nominal,
          bulan: filterBulan === 0 ? currentMonth : filterBulan,
          tahun: filterTahun,
          created_by_uid: adminUid,
          created_by_nama: adminEmail || 'Super Admin',
        },
        auditActor
      );
      setFeedback(res.message);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menerbitkan tagihan susulan bulan berjalan.'
      );
    } finally {
      setIssuingSusulanPosId(null);
    }
  };

  // CRUD Pos Tagihan Sekali Bayar (Insidental)
  const handleAddOnceOffPos = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPerumahan || !newOnceJudul.trim()) return;
    setIsSavingOnceOff(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const cleanJudul = newOnceJudul.trim().slice(0, 160);
      const cleanNominal = Math.max(0, Number(newOnceNominal || 0));
      const cleanKet = newOnceKeterangan.trim().slice(0, 500);

      await addDoc(collection(db, 'perumahan', selectedPerumahan.id, 'iuran_sekali_bayar'), {
        perumahan_id: selectedPerumahan.id,
        judul: cleanJudul,
        nominal: cleanNominal,
        keterangan: cleanKet,
        aktif: true,
        created_by: adminUid,
        created_at: serverTimestamp(),
      });

      await recordAdminActivity(selectedPerumahan.id, auditActor, {
        kategori: 'Tagihan & Iuran',
        jenis_aktivitas: 'Tambah Pos Iuran Sekali Bayar (CMS Super Admin)',
        detail: `Super Admin menambahkan pos tagihan sekali bayar "${cleanJudul}" (${formatRupiah(cleanNominal)}) pada perumahan ${selectedPerumahan.nama_perumahan} (${selectedPerumahan.id})`,
        target_info: cleanJudul,
      });

      setNewOnceJudul('');
      setNewOnceNominal('');
      setNewOnceKeterangan('');
      setFeedback(
        `Pos Tagihan Sekali Bayar "${cleanJudul}" (${formatRupiah(cleanNominal)}) berhasil ditambahkan.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah pos sekali bayar.');
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `perumahan/${selectedPerumahan.id}/iuran_sekali_bayar`
      );
    } finally {
      setIsSavingOnceOff(false);
    }
  };

  const openEditOnceOffModal = (item: IuranSekaliBayar) => {
    setEditingOnceItem(item);
    setEditOnceJudul(item.judul);
    setEditOnceNominal(String(item.nominal ?? 0));
    setEditOnceKeterangan(item.keterangan || '');
    setEditOnceAktif(Boolean(item.aktif));
  };

  const handleSaveEditOnceOff = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPerumahan || !editingOnceItem || !editOnceJudul.trim()) return;
    setIsSavingOnceOff(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const cleanJudul = editOnceJudul.trim().slice(0, 160);
      const cleanNominal = Math.max(0, Number(editOnceNominal || 0));
      const cleanKet = editOnceKeterangan.trim().slice(0, 500);

      await updateDoc(
        doc(db, 'perumahan', selectedPerumahan.id, 'iuran_sekali_bayar', editingOnceItem.id),
        {
          perumahan_id: selectedPerumahan.id,
          judul: cleanJudul,
          nominal: cleanNominal,
          keterangan: cleanKet,
          aktif: editOnceAktif,
          created_by: editingOnceItem.created_by || adminUid,
          created_at: editingOnceItem.created_at,
        }
      );

      await recordAdminActivity(selectedPerumahan.id, auditActor, {
        kategori: 'Tagihan & Iuran',
        jenis_aktivitas: 'Edit Pos Iuran Sekali Bayar (CMS Super Admin)',
        detail: `Super Admin mengubah pos tagihan sekali bayar "${cleanJudul}" menjadi nominal ${formatRupiah(cleanNominal)} (${editOnceAktif ? 'Aktif' : 'Nonaktif'}) pada perumahan ${selectedPerumahan.nama_perumahan}`,
        target_info: cleanJudul,
      });

      setEditingOnceItem(null);
      setFeedback(`Pos sekali bayar "${cleanJudul}" berhasil diperbarui.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui pos sekali bayar.');
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `perumahan/${selectedPerumahan.id}/iuran_sekali_bayar/${editingOnceItem.id}`
      );
    } finally {
      setIsSavingOnceOff(false);
    }
  };

  const handleDeleteOnceOff = async (item: IuranSekaliBayar) => {
    if (!selectedPerumahan) return;
    setIsSavingOnceOff(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await deleteDoc(
        doc(db, 'perumahan', selectedPerumahan.id, 'iuran_sekali_bayar', item.id)
      );
      await recordAdminActivity(selectedPerumahan.id, auditActor, {
        kategori: 'Tagihan & Iuran',
        jenis_aktivitas: 'Hapus Pos Iuran Sekali Bayar (CMS Super Admin)',
        detail: `Super Admin menghapus pos tagihan sekali bayar "${item.judul}" (${formatRupiah(item.nominal)}) dari perumahan ${selectedPerumahan.nama_perumahan}`,
        target_info: item.judul,
      });
      setFeedback(`Pos tagihan sekali bayar "${item.judul}" berhasil dihapus.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus pos sekali bayar.');
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `perumahan/${selectedPerumahan.id}/iuran_sekali_bayar/${item.id}`
      );
    } finally {
      setIsSavingOnceOff(false);
    }
  };

  // ============================================================================
  // BAGIAN 3 HANDLERS: TAMBAH MANUAL, GENERATE MASSAL, EDIT, VERIFIKASI, & HAPUS TAGIHAN
  // ============================================================================

  const createModalHouseholds = useMemo(
    () => getActiveKkHouseholdsForPerumahan(createPerumahanId),
    [createPerumahanId, dirUsersByPerumahan, piiMapByPerumahan, invitedList]
  );

  const openCreateSingleModal = () => {
    const defaultPerumahanId =
      selectedPerumahanId !== 'ALL'
        ? selectedPerumahanId
        : perumahanList[0]?.id || '';
    const defaultPerumahan = perumahanById.get(defaultPerumahanId);
    const defaultBulan = filterBulan === 0 ? currentMonth : filterBulan;
    const defaultTahun = filterTahun;
    const households = getActiveKkHouseholdsForPerumahan(defaultPerumahanId);

    setCreatePerumahanId(defaultPerumahanId);
    setCreateTargetKkKey(households[0]?.key || '');
    setCreateBulan(defaultBulan);
    setCreateTahun(defaultTahun);
    setCreateNominal(Math.max(0, Number(defaultPerumahan?.total_iuran_rutin ?? 0)));
    setCreateStatus('belum_bayar');
    setCreateKeterangan(`Iuran Rutin ${NAMA_BULAN_ID[defaultBulan - 1]} ${defaultTahun}`);
    setCreateModalError(null);
    setShowCreateModal(true);
  };

  const handleCreatePerumahanChange = (nextPerumahanId: string) => {
    setCreatePerumahanId(nextPerumahanId);
    const p = perumahanById.get(nextPerumahanId);
    const households = getActiveKkHouseholdsForPerumahan(nextPerumahanId);
    setCreateTargetKkKey(households[0]?.key || '');
    setCreateNominal(Math.max(0, Number(p?.total_iuran_rutin ?? 0)));
  };

  const handleSubmitCreateSingle = async (e: FormEvent) => {
    e.preventDefault();
    if (!createPerumahanId) {
      setCreateModalError('Pilih perumahan terlebih dahulu.');
      return;
    }
    const targetHousehold = createModalHouseholds.find((h) => h.key === createTargetKkKey);
    if (!targetHousehold) {
      setCreateModalError('Pilih warga / Kepala Keluarga (No. KK) terlebih dahulu.');
      return;
    }
    setIsCreatingSingle(true);
    setCreateModalError(null);
    setFeedback(null);

    try {
      const targetPerumahan = perumahanById.get(createPerumahanId);
      const res = await createSingleTagihanIuran(
        createPerumahanId,
        {
          warga_id: targetHousehold.no_kk || targetHousehold.uid || targetHousehold.no_rumah,
          nama_warga: targetHousehold.nama,
          no_rumah: targetHousehold.no_rumah,
          no_kk: targetHousehold.no_kk,
          bulan: createBulan,
          tahun: createTahun,
          nominal: createNominal,
          rincian_pos: targetPerumahan?.pos_iuran_rutin?.map((p) => ({
            id: p.id,
            nama: p.nama,
            nominal: p.nominal,
          })),
          status: createStatus,
          keterangan:
            createKeterangan.trim() ||
            `Iuran Rutin ${NAMA_BULAN_ID[createBulan - 1]} ${createTahun}`,
          created_by_uid: adminUid,
          created_by_nama: adminEmail || 'Super Admin',
        },
        auditActor
      );
      setShowCreateModal(false);
      setFeedback(
        `Tagihan manual berhasil dibuat (ID Anti-Dobel: ${res.docId}) untuk ${res.nama_warga} (Blok ${res.no_rumah}).`
      );
    } catch (err) {
      setCreateModalError(
        err instanceof Error ? err.message : 'Gagal membuat tagihan manual.'
      );
    } finally {
      setIsCreatingSingle(false);
    }
  };

  // Generate Tagihan Massal 1 Bulan
  const openMassalModal = () => {
    const defaultPerumahanId =
      selectedPerumahanId !== 'ALL'
        ? selectedPerumahanId
        : perumahanList[0]?.id || '';
    const defaultPerumahan = perumahanById.get(defaultPerumahanId);
    const defaultBulan = filterBulan === 0 ? currentMonth : filterBulan;
    const defaultTahun = filterTahun;

    setMassalPerumahanId(defaultPerumahanId);
    setMassalBulan(defaultBulan);
    setMassalTahun(defaultTahun);
    setMassalNominal(Math.max(0, Number(defaultPerumahan?.total_iuran_rutin ?? 0)));
    setMassalKeterangan(`Tagihan Iuran Bulanan ${NAMA_BULAN_ID[defaultBulan - 1]} ${defaultTahun}`);
    setMassalModalError(null);
    setMassalResultMsg(null);
    setShowMassalModal(true);
  };

  const massalPreview = useMemo(() => {
    if (!massalPerumahanId) {
      return { totalActiveKk: 0, existingCount: 0, toCreateCount: 0, periodeKey: '' };
    }
    const households = getActiveKkHouseholdsForPerumahan(massalPerumahanId);
    const periodeKey = formatPeriodeBulan(massalTahun, massalBulan);
    let existingCount = 0;
    let toCreateCount = 0;

    for (const h of households) {
      const cleanKk = sanitizeTagihanIdSegment(h.no_kk || h.no_rumah || h.key);
      const deterministicId = buildTagihanDocId(massalPerumahanId, cleanKk, periodeKey);
      const exists = allTagihanList.some(
        (t) =>
          !t.is_susulan &&
          t.perumahan_id === massalPerumahanId &&
          t.periode_bulan === periodeKey &&
          (t.id === deterministicId ||
            (t.no_kk && t.no_kk.toLowerCase() === (h.no_kk || '').toLowerCase()))
      );
      if (exists) {
        existingCount += 1;
      } else {
        toCreateCount += 1;
      }
    }

    return {
      totalActiveKk: households.length,
      existingCount,
      toCreateCount,
      periodeKey,
    };
  }, [
    massalPerumahanId,
    massalBulan,
    massalTahun,
    allTagihanList,
    dirUsersByPerumahan,
    piiMapByPerumahan,
    invitedList,
  ]);

  const handleSubmitMassal = async (e: FormEvent) => {
    e.preventDefault();
    if (!massalPerumahanId) {
      setMassalModalError('Pilih perumahan terlebih dahulu.');
      return;
    }
    setIsGeneratingMassal(true);
    setMassalModalError(null);
    setMassalResultMsg(null);
    setFeedback(null);

    try {
      const res = await generateMassalTagihanIuran(
        massalPerumahanId,
        {
          bulan: massalBulan,
          tahun: massalTahun,
          nominal: massalNominal,
          keterangan:
            massalKeterangan.trim() ||
            `Tagihan Iuran Bulanan ${NAMA_BULAN_ID[massalBulan - 1]} ${massalTahun}`,
          created_by_uid: adminUid,
          created_by_nama: adminEmail || 'Super Admin',
        },
        auditActor
      );
      setMassalResultMsg(res.message);
      setFeedback(res.message);
      setFilterBulan(massalBulan);
      setFilterTahun(massalTahun);
    } catch (err) {
      setMassalModalError(
        err instanceof Error ? err.message : 'Gagal menerbitkan tagihan massal 1 bulan.'
      );
    } finally {
      setIsGeneratingMassal(false);
    }
  };

  // Edit Tagihan (per Baris)
  const openEditTagihanModal = (t: TagihanIuran) => {
    setEditingTagihan(t);
    setEditBulan(Number(t.bulan || currentMonth));
    setEditTahun(Number(t.tahun || currentYear));
    setEditNominal(Math.max(0, Number(t.total_nominal ?? t.nominal ?? 0)));
    setEditKeterangan(
      t.keterangan || `Iuran Rutin ${NAMA_BULAN_ID[(t.bulan || 1) - 1]} ${t.tahun}`
    );
    setEditStatus(
      t.status === 'lunas'
        ? 'lunas'
        : t.status === 'menunggu_verifikasi'
        ? 'menunggu_verifikasi'
        : 'belum_bayar'
    );
    setEditRincianPos(
      Array.isArray(t.rincian_pos) && t.rincian_pos.length > 0
        ? t.rincian_pos.map((rp) => ({ ...rp }))
        : []
    );
    setEditTagihanError(null);
  };

  const handleSaveEditTagihan = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTagihan) return;
    setIsSavingEditTagihan(true);
    setEditTagihanError(null);
    setFeedback(null);

    try {
      await updateSuperAdminTagihanIuran(
        editingTagihan.perumahan_id,
        editingTagihan,
        {
          nominal: editNominal,
          bulan: editBulan,
          tahun: editTahun,
          keterangan: editKeterangan,
          status: editStatus,
          rincian_pos: editRincianPos.length > 0 ? editRincianPos : undefined,
        },
        auditActor
      );
      setFeedback(
        `Tagihan ${editingTagihan.nama_warga} (${editingTagihan.no_rumah}) berhasil diperbarui (Nominal: ${formatRupiah(editNominal)}, Status: ${editStatus.replace('_', ' ').toUpperCase()}).`
      );
      setEditingTagihan(null);
    } catch (err) {
      setEditTagihanError(
        err instanceof Error ? err.message : 'Gagal menyimpan perubahan tagihan.'
      );
    } finally {
      setIsSavingEditTagihan(false);
    }
  };

  // Quick Verifikasi Lunas on Row
  const handleQuickVerifyLunas = async (t: TagihanIuran) => {
    setVerifyingDocId(t.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const nom = Math.max(0, Number(t.total_nominal ?? t.nominal ?? 0));
      await updateSuperAdminTagihanIuran(
        t.perumahan_id,
        t,
        {
          nominal: nom,
          bulan: t.bulan,
          tahun: t.tahun,
          keterangan: t.keterangan || `Iuran Rutin ${NAMA_BULAN_ID[(t.bulan || 1) - 1]} ${t.tahun}`,
          status: 'lunas',
          rincian_pos: t.rincian_pos,
        },
        auditActor
      );
      setFeedback(
        `Tagihan ${t.nama_warga} (Blok ${t.no_rumah}) periode ${t.periode_bulan} berhasil diverifikasi LUNAS.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memverifikasi lunas tagihan.');
    } finally {
      setVerifyingDocId(null);
    }
  };

  // Hapus Tagihan (per Baris)
  const handleConfirmDeleteTagihan = async () => {
    if (!deletingTagihan) return;
    setIsDeletingTagihan(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await deleteSuperAdminTagihanIuran(
        deletingTagihan.perumahan_id,
        deletingTagihan,
        auditActor
      );
      setFeedback(
        `Dokumen tagihan ${deletingTagihan.id} (${deletingTagihan.nama_warga} - Blok ${deletingTagihan.no_rumah}) berhasil dihapus permanen.`
      );
      setDeletingTagihan(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus dokumen tagihan.');
    } finally {
      setIsDeletingTagihan(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Pemilih Perumahan */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>CMS / Manajemen Iuran Khusus Super Admin</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 break-words">
              Pusat Kendali Pos Tarif & Tagihan Iuran Seluruh Perumahan
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 break-words">
              Kelola pengaturan pos iuran (rutin & sekali bayar), tambah/edit/hapus tagihan warga, verifikasi pembayaran, serta terbitkan tagihan massal anti-dobel lintas <code className="font-mono text-slate-800 dark:text-slate-200">perumahan_id</code>.
            </p>
          </div>

          {/* Dropdown Pemilih Perumahan & Filter Periode Utama */}
          <div className="w-full lg:w-auto flex flex-col sm:flex-row flex-wrap sm:items-center gap-2.5 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
              <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div className="flex flex-col min-w-0 flex-1 sm:flex-initial">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Pilih Perumahan (Tenant)
                </span>
                <select
                  value={selectedPerumahanId}
                  onChange={(e) => setSelectedPerumahanId(e.target.value)}
                  className="w-full sm:w-auto sm:min-w-[220px] min-h-[44px] sm:min-h-[38px] text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5"
                >
                  <option value="ALL">Semua Perumahan ({perumahanList.length} Terdaftar)</option>
                  {perumahanList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nama_perumahan} ({p.id})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="flex flex-col flex-1 sm:flex-initial min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Periode Bulan
                </span>
                <select
                  value={filterBulan}
                  onChange={(e) => setFilterBulan(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-[38px] text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5"
                >
                  <option value={0}>Semua Bulan</option>
                  {NAMA_BULAN_ID.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col flex-1 sm:flex-initial min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Tahun
                </span>
                <select
                  value={filterTahun}
                  onChange={(e) => setFilterTahun(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-[38px] text-xs sm:text-sm font-mono font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5"
                >
                  {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Feedback & Error Banner */}
        {feedback && (
          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs sm:text-sm text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="break-words">{feedback}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="min-h-[36px] px-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs sm:text-sm text-red-900 dark:text-red-200 flex flex-wrap items-start justify-between gap-2 overflow-hidden">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 mt-0.5 text-red-600 dark:text-red-400 shrink-0" />
              <span className="break-all sm:break-words min-w-0">{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="min-h-[36px] px-2 text-xs font-semibold text-red-800 dark:text-red-300 hover:underline cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* 1. Ringkasan 4 Kartu Statistik di Bagian Atas */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-4 flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Tagihan Terbit</p>
              <p className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 break-words">
                {summaryStats.totalTerbitCount} Tagihan
              </p>
              <p className="text-xs font-mono text-slate-600 dark:text-slate-300 break-words">
                Senilai {formatRupiah(summaryStats.totalTerbitRp)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-emerald-50/60 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">Total Lunas (Rp)</p>
              <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-300 break-words">
                {formatRupiah(summaryStats.totalLunasRp)}
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-400 break-words">
                {summaryStats.totalLunasCount} tagihan berstatus Lunas
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-amber-50/60 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl p-4 flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-medium text-amber-800 dark:text-amber-300">Menunggu Verifikasi</p>
              <p className="text-xl font-bold font-mono text-amber-700 dark:text-amber-300 break-words">
                {summaryStats.menungguCount} Tagihan
              </p>
              <p className="text-xs font-mono text-amber-800 dark:text-amber-400 break-words">
                Senilai {formatRupiah(summaryStats.menungguRp)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-red-50/60 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl p-4 flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-medium text-red-800 dark:text-red-300">Total Tunggakan (Rp)</p>
              <p className="text-xl font-bold font-mono text-red-700 dark:text-red-300 break-words">
                {formatRupiah(summaryStats.tunggakanRp)}
              </p>
              <p className="text-xs text-red-700 dark:text-red-400 break-words">
                {summaryStats.tunggakanCount} tagihan Belum Bayar
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
        </div>
      </div>

      {/* 2. Pengelola Master Pos & Tarif Iuran Perumahan (CRUD Setting Iuran) */}
      {selectedPerumahan ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
          <div className="px-4 sm:px-5 py-4 bg-slate-900 dark:bg-slate-950 border-b border-slate-800 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold break-words">
                  Pengaturan Pos & Tarif Iuran Lingkungan — {selectedPerumahan.nama_perumahan}
                </h3>
                <span className="px-2 py-0.5 text-[11px] font-mono bg-slate-800 text-emerald-300 rounded border border-slate-700 break-all">
                  perumahan/{selectedPerumahan.id}
                </span>
              </div>
              <p className="text-xs text-slate-300 break-words">
                Tambah, edit nominal/nama pos (termasuk mereset ke Rp 0), atau hapus pos iuran rutin maupun sekali bayar langsung di Firestore.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 font-mono text-xs sm:text-sm font-bold">
                Total Tarif Rutin: {formatRupiah(totalPosRutinDraft)} / bln
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Kolom Kiri: CRUD Pos Iuran Rutin Bulanan */}
            <form onSubmit={handleSaveAllPosRutinChanges} className="space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    A. Pos Iuran Rutin Bulanan
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 break-all">
                    Tersimpan pada dokumen <code className="font-mono">perumahan/{selectedPerumahan.id}</code>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>Jatuh Tempo Tgl:</span>
                    <input
                      type="number"
                      min={1}
                      max={28}
                      value={jatuhTempoDraft}
                      onChange={(e) => setJatuhTempoDraft(Number(e.target.value))}
                      className="w-16 min-h-[40px] sm:min-h-[34px] px-2 py-1 text-xs font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg text-center"
                    />
                  </label>
                </div>
              </div>

              {/* Daftar Pos Iuran Rutin yang dapat diedit/dihapus */}
              <div className="space-y-2.5">
                {posRutinDraft.length === 0 ? (
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada pos iuran rutin pada perumahan ini. Tambahkan pos baru di bawah.
                  </div>
                ) : (
                  posRutinDraft.map((pos, idx) => {
                    const isNewlyAdded = newlyAddedPosIds.includes(pos.id);
                    return (
                      <div
                        key={pos.id}
                        className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                          <div className="flex-1 min-w-0">
                            <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                              Nama Pos Rutin #{idx + 1}
                            </label>
                            <input
                              type="text"
                              value={pos.nama}
                              onChange={(e) => {
                                const val = e.target.value;
                                setPosRutinDraft((prev) =>
                                  prev.map((item) =>
                                    item.id === pos.id ? { ...item, nama: val } : item
                                  )
                                );
                              }}
                              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                              placeholder="Contoh: Iuran Warga / Keamanan"
                            />
                          </div>

                          <div className="sm:w-36">
                            <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                              Nominal (Rp)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={pos.nominal}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value || 0));
                                setPosRutinDraft((prev) =>
                                  prev.map((item) =>
                                    item.id === pos.id ? { ...item, nominal: val } : item
                                  )
                                );
                              }}
                              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 text-xs sm:text-sm font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                            />
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setPosRutinDraft((prev) =>
                                  prev.map((item) =>
                                    item.id === pos.id ? { ...item, nominal: 0 } : item
                                  )
                                );
                              }}
                              title="Reset nominal pos ini ke Rp 0"
                              className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 rounded-lg cursor-pointer"
                            >
                              Set 0
                            </button>
                            <button
                              type="button"
                              disabled={isSavingPosRutin}
                              onClick={() => void handleDeletePosRutin(pos.id)}
                              title="Hapus Pos Iuran Rutin"
                              aria-label="Hapus Pos Iuran Rutin"
                              className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] inline-flex items-center justify-center p-2 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {isNewlyAdded && pos.nominal > 0 && (
                          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 dark:border-slate-700 text-[11px] text-emerald-900 dark:text-emerald-300">
                            <span>
                              Pos baru berlaku otomatis bulan depan. Ingin menagih di bulan ini juga?
                            </span>
                            <button
                              type="button"
                              disabled={issuingSusulanPosId === pos.id}
                              onClick={() => void handleIssueSusulanFromCms(pos)}
                              className="min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-md cursor-pointer"
                            >
                              {issuingSusulanPosId === pos.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Sparkles className="w-3 h-3" />
                              )}
                              <span>Terbitkan Tagihan Susulan Bulan Ini</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Form Tambah Pos Rutin Baru */}
              <div className="p-3.5 bg-emerald-50/60 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl space-y-2.5">
                <p className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                  + Tambah Pos Iuran Rutin Baru
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={newPosRutinNama}
                    onChange={(e) => setNewPosRutinNama(e.target.value)}
                    placeholder="Nama pos (mis: Iuran Kebersihan)"
                    className="sm:col-span-6 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                  />
                  <input
                    type="number"
                    min={0}
                    value={newPosRutinNominal}
                    onChange={(e) => setNewPosRutinNominal(e.target.value)}
                    placeholder="Nominal (Rp)"
                    className="sm:col-span-3 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={isSavingPosRutin || !newPosRutinNama.trim()}
                    onClick={() => void handleAddPosRutin()}
                    className="sm:col-span-3 min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah</span>
                  </button>
                </div>
              </div>

              {/* Tombol Simpan Perubahan & Reset ke 0 */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSavingPosRutin || posRutinDraft.length === 0}
                  onClick={() => void handleResetAllPosRutinToZero()}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 rounded-xl cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Semua Tarif ke Rp 0</span>
                </button>

                <button
                  type="submit"
                  disabled={isSavingPosRutin}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {isSavingPosRutin ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>Simpan Perubahan Pos & Tarif Rutin</span>
                </button>
              </div>
            </form>

            {/* Kolom Kanan: CRUD Pos Tagihan Sekali Bayar (Insidental / THR / Renovasi) */}
            <div className="space-y-4 min-w-0">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  B. Pos Tagihan Sekali Bayar (Insidental / THR / Renovasi)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 break-all">
                  Tersimpan pada subkoleksi <code className="font-mono">perumahan/{selectedPerumahan.id}/iuran_sekali_bayar</code>
                </p>
              </div>

              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {onceOffList.length === 0 ? (
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada pos tagihan sekali bayar untuk perumahan ini.
                  </div>
                ) : (
                  onceOffList.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                            {item.judul}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[10px] font-semibold rounded shrink-0 ${
                              item.aktif
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {item.aktif ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <p className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {formatRupiah(item.nominal)}
                        </p>
                        {item.keterangan && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">{item.keterangan}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditOnceOffModal(item)}
                          className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSavingOnceOff}
                          onClick={() => void handleDeleteOnceOff(item)}
                          className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-2 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                          title="Hapus Pos Sekali Bayar"
                          aria-label="Hapus Pos Sekali Bayar"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Form Tambah Pos Sekali Bayar Baru */}
              <form
                onSubmit={handleAddOnceOffPos}
                className="p-3.5 bg-blue-50/50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl space-y-2.5"
              >
                <p className="text-xs font-bold text-blue-950 dark:text-blue-200">
                  + Tambah Pos Iuran Sekali Bayar Baru
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newOnceJudul}
                    onChange={(e) => setNewOnceJudul(e.target.value)}
                    placeholder="Judul pos (mis: Iuran THR Satpam)"
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                  />
                  <input
                    type="number"
                    min={0}
                    value={newOnceNominal}
                    onChange={(e) => setNewOnceNominal(e.target.value)}
                    placeholder="Nominal (Rp)"
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                  />
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newOnceKeterangan}
                    onChange={(e) => setNewOnceKeterangan(e.target.value)}
                    placeholder="Keterangan opsional..."
                    className="flex-1 min-w-0 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={isSavingOnceOff || !newOnceJudul.trim()}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Sekali Bayar</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Pengaturan Pos & Tarif Iuran Lingkungan (CRUD Setting Iuran)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Pilih salah satu perumahan di bawah atau melalui dropdown di atas untuk menambah, mengedit nominal/nama pos, mereset ke Rp 0, atau menghapus pos iuran:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {perumahanList.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPerumahanId(p.id)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-800 dark:hover:text-emerald-300 hover:border-emerald-300 dark:hover:border-emerald-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span className="truncate max-w-[180px]">{p.nama_perumahan}</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  ({formatRupiah(p.total_iuran_rutin || 0)})
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3. Manajemen Tagihan Iuran Warga (Tabel Lengkap + Tambah, Edit, Hapus, Verifikasi & Generate Massal) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 break-words">
                Daftar & Manajemen Tagihan Iuran Warga ({filteredTagihanRows.length} Tagihan)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                Format ID Anti-Dobel Level Rumah Tangga: <code className="font-mono break-all">{`\${perumahan_id}_\${no_kk}_\${periode_bulan}`}</code>
              </p>
            </div>

            {/* Tombol Aksi Utama: + Buat Tagihan & Generate Tagihan Massal 1 Bulan */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
              <button
                type="button"
                onClick={openCreateSingleModal}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-800 rounded-xl cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>+ Buat Tagihan</span>
              </button>

              <button
                type="button"
                onClick={openMassalModal}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 rounded-xl cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-emerald-400 dark:text-emerald-200 shrink-0" />
                <span>Generate Tagihan Massal 1 Bulan</span>
              </button>
            </div>
          </div>

          {/* Baris Filter Status Pembayaran & Pencarian Warga / Blok / No. KK */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 mr-1 shrink-0" />
              {(
                [
                  ['semua', 'Semua Status'],
                  ['lunas', 'Lunas'],
                  ['menunggu_verifikasi', 'Menunggu Verifikasi'],
                  ['belum_bayar', 'Belum Bayar'],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                    filterStatus === st
                      ? 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari Nama Warga / Blok Rumah / No. KK..."
                className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl"
              />
            </div>
          </div>
        </div>

        {/* Mobile / Tablet Card List (lg:hidden) */}
        <div className="lg:hidden divide-y divide-slate-200 dark:divide-slate-800">
          {isLoadingTagihan ? (
            <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Memuat data tagihan iuran seluruh perumahan...
            </p>
          ) : filteredTagihanRows.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Tidak ada dokumen tagihan iuran yang sesuai dengan filter perumahan, periode, atau pencarian saat ini.
            </p>
          ) : (
            filteredTagihanRows.map((t) => {
              const perumahanInfo = perumahanById.get(t.perumahan_id);
              const effectiveNom = Math.max(0, Number(t.total_nominal ?? t.nominal ?? 0));
              const rincianList = Array.isArray(t.rincian_pos) ? t.rincian_pos : [];

              return (
                <div key={t.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 break-words">
                        {perumahanInfo?.nama_perumahan || t.perumahan_id}
                      </p>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                        {t.nama_warga} <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">({t.no_rumah})</span>
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                        KK: {t.no_kk || t.warga_id || '-'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                        {formatRupiah(effectiveNom)}
                      </span>
                      {t.status === 'lunas' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Lunas</span>
                        </span>
                      ) : t.status === 'menunggu_verifikasi' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          <Clock className="w-3 h-3" />
                          <span>Menunggu Verifikasi</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                          <span>Belum Bayar</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {NAMA_BULAN_ID[(t.bulan || 1) - 1] || t.periode_bulan} {t.tahun}
                    </span>
                    {t.is_susulan && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-[10px] font-semibold text-purple-800 dark:text-purple-300">
                        Susulan
                      </span>
                    )}
                    {t.bukti_url && (
                      <a
                        href={t.bukti_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline ml-auto"
                      >
                        <span>Lihat Bukti Transfer</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  {rincianList.length > 0 && (
                    <div className="space-y-1">
                      {rincianList.map((rp, i) => (
                        <div
                          key={`${t.id}_pos_mob_${i}`}
                          className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 rounded px-2.5 py-1"
                        >
                          <span className="text-slate-700 dark:text-slate-300 break-words min-w-0">{rp.nama}</span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                            {formatRupiah(rp.nominal)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {t.keterangan && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">{t.keterangan}</p>
                  )}

                  <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 break-all">
                    ID: {t.id}
                  </p>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {t.status !== 'lunas' && (
                      <button
                        type="button"
                        disabled={verifyingDocId === t.id}
                        onClick={() => void handleQuickVerifyLunas(t)}
                        className="flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        {verifyingDocId === t.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Verifikasi Lunas</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditTagihanModal(t)}
                      className="flex-1 min-w-[100px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingTagihan(t)}
                      className="flex-1 min-w-[100px] min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Tabel Tagihan Iuran (Desktop lg+) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">Perumahan & ID Dokumen</th>
                <th className="py-3 px-4 font-semibold">Warga / Blok Rumah / No. KK</th>
                <th className="py-3 px-4 font-semibold">Periode & Catatan</th>
                <th className="py-3 px-4 font-semibold">Rincian Pos Snapshot</th>
                <th className="py-3 px-4 font-semibold text-right">Nominal</th>
                <th className="py-3 px-4 font-semibold">Status & Bukti</th>
                <th className="py-3 px-4 font-semibold text-right">Kelola Tagihan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {isLoadingTagihan ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Memuat data tagihan iuran seluruh perumahan...
                  </td>
                </tr>
              ) : filteredTagihanRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Tidak ada dokumen tagihan iuran yang sesuai dengan filter perumahan, periode, atau pencarian saat ini.
                  </td>
                </tr>
              ) : (
                filteredTagihanRows.map((t) => {
                  const perumahanInfo = perumahanById.get(t.perumahan_id);
                  const effectiveNom = Math.max(0, Number(t.total_nominal ?? t.nominal ?? 0));
                  const rincianList = Array.isArray(t.rincian_pos) ? t.rincian_pos : [];

                  return (
                    <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                      <td className="py-3 px-4 align-top">
                        <div className="space-y-0.5">
                          <p className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                            {perumahanInfo?.nama_perumahan || t.perumahan_id}
                          </p>
                          <p className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                            {t.perumahan_id}
                          </p>
                          <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500 break-all max-w-[200px]">
                            ID: {t.id}
                          </p>
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="space-y-0.5">
                          <p className="font-bold text-slate-900 dark:text-slate-100">{t.nama_warga}</p>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            Blok/Rumah:{' '}
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {t.no_rumah}
                            </span>
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                            No. KK: {t.no_kk || t.warga_id || '-'}
                          </p>
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="space-y-1">
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {NAMA_BULAN_ID[(t.bulan || 1) - 1] || t.periode_bulan} {t.tahun}
                          </span>
                          {t.is_susulan && (
                            <span className="ml-1 inline-flex items-center px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-[10px] font-semibold text-purple-800 dark:text-purple-300">
                              Susulan
                            </span>
                          )}
                          {t.keterangan && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[200px]">
                              {t.keterangan}
                            </p>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        {rincianList.length > 0 ? (
                          <div className="space-y-1">
                            {rincianList.map((rp, i) => (
                              <div
                                key={`${t.id}_pos_${i}`}
                                className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 rounded px-2 py-0.5"
                              >
                                <span className="text-slate-700 dark:text-slate-300">{rp.nama}</span>
                                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                  {formatRupiah(rp.nominal)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 italic">
                            Gabungan ({formatRupiah(effectiveNom)})
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                        {formatRupiah(effectiveNom)}
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="space-y-1.5">
                          {t.status === 'lunas' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Lunas</span>
                            </span>
                          ) : t.status === 'menunggu_verifikasi' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              <Clock className="w-3.5 h-3.5" />
                              <span>Menunggu Verifikasi</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                              <span>Belum Bayar</span>
                            </span>
                          )}

                          {t.bukti_url && (
                            <div>
                              <a
                                href={t.bukti_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                              >
                                <span>Lihat Bukti Transfer</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {t.status !== 'lunas' && (
                            <button
                              type="button"
                              disabled={verifyingDocId === t.id}
                              onClick={() => void handleQuickVerifyLunas(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                              title="Setujui / Verifikasi Lunas 1-Klik"
                            >
                              {verifyingDocId === t.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>Verifikasi Lunas</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditTagihanModal(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeletingTagihan(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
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

      {/* ========================================================================
          MODAL 1: TAMBAH TAGIHAN MANUAL (+ BUAT TAGIHAN)
         ======================================================================== */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto my-auto">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-900 dark:bg-slate-950 border-b border-slate-800 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FilePlus2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold break-words">Tambah Tagihan Manual (+ Buat Tagihan)</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCreateSingle} className="p-4 sm:p-5 space-y-4">
              {createModalError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-800 dark:text-red-200">
                  {createModalError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Pilih Perumahan (perumahan_id)
                </label>
                <select
                  value={createPerumahanId}
                  onChange={(e) => handleCreatePerumahanChange(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl font-semibold"
                >
                  {perumahanList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nama_perumahan} ({p.id}) — Tarif: {formatRupiah(p.total_iuran_rutin || 0)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Pilih Kepala Keluarga (No. KK / Rumah)
                </label>
                {createModalHouseholds.length === 0 ? (
                  <p className="text-xs text-amber-700 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl p-3">
                    Belum ada warga aktif pada perumahan ini.
                  </p>
                ) : (
                  <select
                    value={createTargetKkKey}
                    onChange={(e) => setCreateTargetKkKey(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  >
                    {createModalHouseholds.map((h) => (
                      <option key={h.key} value={h.key}>
                        Blok {h.no_rumah} — {h.nama} (No. KK: {h.no_kk})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Periode Bulan
                  </label>
                  <select
                    value={createBulan}
                    onChange={(e) => {
                      const nextM = Number(e.target.value);
                      setCreateBulan(nextM);
                      setCreateKeterangan(`Iuran Rutin ${NAMA_BULAN_ID[nextM - 1]} ${createTahun}`);
                    }}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  >
                    {NAMA_BULAN_ID.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Periode Tahun
                  </label>
                  <select
                    value={createTahun}
                    onChange={(e) => {
                      const nextY = Number(e.target.value);
                      setCreateTahun(nextY);
                      setCreateKeterangan(`Iuran Rutin ${NAMA_BULAN_ID[createBulan - 1]} ${nextY}`);
                    }}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  >
                    {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nominal Tagihan (Rp)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={createNominal}
                    onChange={(e) => setCreateNominal(Number(e.target.value))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Status Awal
                  </label>
                  <select
                    value={createStatus}
                    onChange={(e) =>
                      setCreateStatus(e.target.value as 'belum_bayar' | 'lunas')
                    }
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  >
                    <option value="belum_bayar">Belum Bayar</option>
                    <option value="lunas">Lunas (Otomatis Masuk Kas)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Catatan / Keterangan Tagihan
                </label>
                <input
                  type="text"
                  value={createKeterangan}
                  onChange={(e) => setCreateKeterangan(e.target.value)}
                  placeholder="Contoh: Iuran Rutin Bulanan"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isCreatingSingle || createModalHouseholds.length === 0}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {isCreatingSingle ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FilePlus2 className="w-4 h-4" />
                  )}
                  <span>Simpan & Terbitkan Tagihan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================
          MODAL 2: GENERATE TAGIHAN MASSAL 1 BULAN (ANTI-DOBEL)
         ======================================================================== */}
      {showMassalModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto my-auto">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-900 dark:bg-slate-950 border-b border-slate-800 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold break-words">Generate Tagihan Massal 1 Bulan (Anti-Dobel)</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowMassalModal(false)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitMassal} className="p-4 sm:p-5 space-y-4">
              {massalModalError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-800 dark:text-red-200">
                  {massalModalError}
                </div>
              )}

              {massalResultMsg && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-900 dark:text-emerald-200">
                  {massalResultMsg}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Pilih Perumahan Target
                </label>
                <select
                  value={massalPerumahanId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setMassalPerumahanId(nextId);
                    const p = perumahanById.get(nextId);
                    setMassalNominal(Math.max(0, Number(p?.total_iuran_rutin ?? 0)));
                  }}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                >
                  {perumahanList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nama_perumahan} ({p.id}) — Tarif Rutin: {formatRupiah(p.total_iuran_rutin || 0)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Bulan Tagihan
                  </label>
                  <select
                    value={massalBulan}
                    onChange={(e) => {
                      const nextM = Number(e.target.value);
                      setMassalBulan(nextM);
                      setMassalKeterangan(
                        `Tagihan Iuran Bulanan ${NAMA_BULAN_ID[nextM - 1]} ${massalTahun}`
                      );
                    }}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  >
                    {NAMA_BULAN_ID.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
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
                    onChange={(e) => {
                      const nextY = Number(e.target.value);
                      setMassalTahun(nextY);
                      setMassalKeterangan(
                        `Tagihan Iuran Bulanan ${NAMA_BULAN_ID[massalBulan - 1]} ${nextY}`
                      );
                    }}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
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
                  min={1}
                  value={massalNominal}
                  onChange={(e) => setMassalNominal(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Catatan / Keterangan
                </label>
                <input
                  type="text"
                  value={massalKeterangan}
                  onChange={(e) => setMassalKeterangan(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                />
              </div>

              {/* Pratinjau Anti-Dobel */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-1.5 text-xs">
                <p className="font-bold text-slate-900 dark:text-slate-100 break-words">
                  Pratinjau Proteksi Anti-Dobel ({massalPreview.periodeKey}):
                </p>
                <div className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-2 pt-1">
                  <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-center">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Total KK Aktif</p>
                    <p className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                      {massalPreview.totalActiveKk}
                    </p>
                  </div>
                  <div className="p-2 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg text-center">
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-300">Akan Diterbitkan</p>
                    <p className="text-sm font-bold font-mono text-emerald-700 dark:text-emerald-300">
                      {massalPreview.toCreateCount}
                    </p>
                  </div>
                  <div className="p-2 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg text-center">
                    <p className="text-[11px] text-amber-800 dark:text-amber-300">Sudah Ada (Skip)</p>
                    <p className="text-sm font-bold font-mono text-amber-700 dark:text-amber-300">
                      {massalPreview.existingCount}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowMassalModal(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={isGeneratingMassal}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {isGeneratingMassal ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                  )}
                  <span>Jalankan Generate Massal</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================
          MODAL 3: EDIT TAGIHAN (PER BARIS)
         ======================================================================== */}
      {editingTagihan && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto my-auto">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-900 dark:bg-slate-950 border-b border-slate-800 text-white flex items-start sm:items-center justify-between gap-2">
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <Edit3 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold">Edit Tagihan Warga</h3>
                  <p className="text-[11px] font-mono text-slate-300 break-all">{editingTagihan.id}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingTagihan(null)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditTagihan} className="p-4 sm:p-5 space-y-4">
              {editTagihanError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-800 dark:text-red-200">
                  {editTagihanError}
                </div>
              )}

              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-300 space-y-1">
                <p className="break-words">
                  Warga: <strong className="text-slate-900 dark:text-slate-100">{editingTagihan.nama_warga}</strong> (Blok{' '}
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{editingTagihan.no_rumah}</span>)
                </p>
                <p className="break-all">
                  No. KK:{' '}
                  <span className="font-mono">{editingTagihan.no_kk || editingTagihan.warga_id}</span>{' '}
                  · Perumahan: <span className="font-mono">{editingTagihan.perumahan_id}</span>
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Periode Bulan
                  </label>
                  <select
                    value={editBulan}
                    onChange={(e) => setEditBulan(Number(e.target.value))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  >
                    {NAMA_BULAN_ID.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Periode Tahun
                  </label>
                  <select
                    value={editTahun}
                    onChange={(e) => setEditTahun(Number(e.target.value))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  >
                    {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Total Nominal Tagihan (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editNominal}
                    onChange={(e) => setEditNominal(Math.max(0, Number(e.target.value || 0)))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Status Pembayaran
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(
                        e.target.value as 'belum_bayar' | 'menunggu_verifikasi' | 'lunas'
                      )
                    }
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                  >
                    <option value="belum_bayar">Belum Bayar</option>
                    <option value="menunggu_verifikasi">Menunggu Verifikasi</option>
                    <option value="lunas">Lunas</option>
                  </select>
                </div>
              </div>

              {/* Editor Rincian Pos Snapshot jika ada */}
              {editRincianPos.length > 0 && (
                <div className="space-y-2 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Snapshot Rincian Pos pada Tagihan Ini
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const sum = editRincianPos.reduce(
                          (acc, item) => acc + Math.max(0, Number(item.nominal || 0)),
                          0
                        );
                        setEditNominal(sum);
                      }}
                      className="min-h-[36px] text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Hitung Ulang Total ({formatRupiah(
                        editRincianPos.reduce((s, i) => s + Math.max(0, Number(i.nominal || 0)), 0)
                      )})
                    </button>
                  </div>
                  {editRincianPos.map((rp, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={rp.nama}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditRincianPos((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, nama: val } : item))
                          );
                        }}
                        className="col-span-7 min-h-[40px] sm:min-h-[34px] px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                      />
                      <input
                        type="number"
                        min={0}
                        value={rp.nominal}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value || 0));
                          const next = editRincianPos.map((item, i) =>
                            i === idx ? { ...item, nominal: val } : item
                          );
                          setEditRincianPos(next);
                          setEditNominal(
                            next.reduce((s, item) => s + Math.max(0, Number(item.nominal || 0)), 0)
                          );
                        }}
                        className="col-span-5 min-h-[40px] sm:min-h-[34px] px-2.5 py-1 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Catatan / Keterangan
                </label>
                <input
                  type="text"
                  value={editKeterangan}
                  onChange={(e) => setEditKeterangan(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingTagihan(null)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingEditTagihan}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {isSavingEditTagihan ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>Simpan Perubahan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================
          MODAL 4: KONFIRMASI HAPUS TAGIHAN (PER BARIS)
         ======================================================================== */}
      {deletingTagihan && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-2xl shadow-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto my-auto">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-red-600 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold break-words">Konfirmasi Hapus Tagihan</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingTagihan(null)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1 text-red-100 hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                Apakah Anda yakin ingin menghapus dokumen tagihan berikut secara permanen dari Firestore?
              </p>
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl text-xs space-y-1 text-red-950 dark:text-red-200">
                <p className="break-all">
                  ID Dokumen: <code className="font-mono font-bold">{deletingTagihan.id}</code>
                </p>
                <p className="break-words">
                  Warga: <strong>{deletingTagihan.nama_warga}</strong> (Blok{' '}
                  {deletingTagihan.no_rumah} / KK: <span className="break-all font-mono">{deletingTagihan.no_kk || '-'}</span>)
                </p>
                <p>
                  Periode: <strong>{deletingTagihan.periode_bulan}</strong> · Nominal:{' '}
                  <strong className="font-mono">
                    {formatRupiah(deletingTagihan.total_nominal ?? deletingTagihan.nominal ?? 0)}
                  </strong>
                </p>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setDeletingTagihan(null)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isDeletingTagihan}
                  onClick={() => void handleConfirmDeleteTagihan()}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {isDeletingTagihan ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>Ya, Hapus Tagihan</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          MODAL 5: EDIT POS TAGIHAN SEKALI BAYAR
         ======================================================================== */}
      {editingOnceItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto my-auto">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-900 dark:bg-slate-950 border-b border-slate-800 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Edit3 className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-sm font-bold break-words">Edit Pos Iuran Sekali Bayar</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingOnceItem(null)}
                className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] inline-flex items-center justify-center p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditOnceOff} className="p-4 sm:p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Judul Pos Sekali Bayar
                </label>
                <input
                  type="text"
                  value={editOnceJudul}
                  onChange={(e) => setEditOnceJudul(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nominal (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editOnceNominal}
                  onChange={(e) => setEditOnceNominal(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Keterangan
                </label>
                <input
                  type="text"
                  value={editOnceKeterangan}
                  onChange={(e) => setEditOnceKeterangan(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-xs sm:text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl"
                />
              </div>

              <label className="flex items-center gap-2.5 min-h-[44px] text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editOnceAktif}
                  onChange={(e) => setEditOnceAktif(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600"
                />
                <span>Pos Tagihan Sekali Bayar Aktif</span>
              </label>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingOnceItem(null)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingOnceOff}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {isSavingOnceOff ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>Simpan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
